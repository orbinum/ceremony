/**
 * One contributor, as the browser or CLI client acts: GitHub identity (the local development
 * header), a wallet linked by EIP-712, a session, a contribution per circuit, and the attestation
 * at the end. A contributor can also join a line, wait for its turn and claim it, as one does
 * behind others. Each step can also be sent altered, for the attack flows. Requests are retried when
 * wrangler dev's ProxyWorker drops its connection (a plain-text 500, never a coordinator answer;
 * production has no ProxyWorker). A `flip` tamper changes a byte of the new entry's transcript,
 * which h_k covers but which is no curve point (the pre-checks would refuse an off-curve one), and
 * claims the changed h_k: the upload passes the pre-checks and only snarkjs's verify can refuse it.
 */
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type AttestationPayload,
  attestationTypedData,
  buildAttestationPayload,
  buildLinkPayload,
  type Chained,
  type CircuitName,
  CLAIM_HEADER,
  DEV_IDENTITY_HEADERS,
  ethersTypedData,
  type LinkPayload,
  linkTypedData,
  readMpcParams,
  sha256Hex,
} from "@orbinum-ceremony/core";
import { contribute } from "@orbinum-ceremony/verifier";
import { Wallet } from "ethers";

const SNARKJS = join(import.meta.dirname, "..", "..", "node_modules", ".bin", "snarkjs");
const CLIENT = { name: "orbinum-ceremony-e2e", version: "0.0.0", commit: "0e2e0e2" };
const RESULT_TIMEOUT_MS = 10 * 60_000;

async function send(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init);
    const proxyLost =
      response.status === 500 &&
      !response.headers.get("content-type")?.includes("json") &&
      (await response.clone().text()).includes("Network connection lost");
    if (!proxyLost || attempt === 3) return response;
  }
}

export interface Answer {
  status: number;
  body: Record<string, any>;
}

export interface Tamper {
  flip?: boolean;
  wrongOutputHash?: boolean;
}

export class Contributor {
  readonly wallet = Wallet.createRandom();
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    private readonly base: string,
    private readonly ceremonyId: string,
    readonly githubId: number,
    readonly method: "browser" | "cli",
    private readonly work: string,
    private readonly diagnose: () => string = () => "",
  ) {}

  private get login() {
    return `user-${this.githubId}`;
  }

  private get identity() {
    return {
      [DEV_IDENTITY_HEADERS.id]: String(this.githubId),
      [DEV_IDENTITY_HEADERS.login]: this.login,
    };
  }

  async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> {
    const response = await send(`${this.base}${path}`, {
      method,
      headers: {
        ...this.identity,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  }

  async call(method: string, path: string, body?: unknown): Promise<Record<string, any>> {
    const { status, body: json } = await this.request(method, path, body);
    if (status >= 400) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json)}`);
    return json;
  }

  async linkPayload(change: Partial<LinkPayload> = {}): Promise<LinkPayload> {
    const { nonce } = await this.call("POST", "/api/link/nonce");
    return {
      ...buildLinkPayload({
        ceremonyId: this.ceremonyId,
        githubId: this.githubId,
        githubLogin: this.login,
        account: this.wallet.address,
        nonce,
        now: Date.now(),
      }),
      ...change,
    };
  }

  async sendLink(payload: LinkPayload): Promise<Answer> {
    const signature = await this.wallet.signTypedData(...ethersTypedData(linkTypedData(payload)));
    return this.request("POST", "/api/link", { scheme: "eip712", payload, signature });
  }

  async link(): Promise<void> {
    const { status, body } = await this.sendLink(await this.linkPayload());
    if (status >= 400) throw new Error(`link: ${status} ${JSON.stringify(body)}`);
  }

  async start(): Promise<number> {
    await this.call("POST", "/api/queue/join");
    const me = await this.me();
    if (!me.slot) throw new Error("no slot after joining an empty queue");
    return this.claim();
  }

  async me(): Promise<Record<string, any>> {
    return this.call("GET", "/api/queue/me");
  }

  async waitForTurn(timeoutMs: number): Promise<Record<string, any>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const me = await this.me();
      if (me.slot) return me;
      if (Date.now() > deadline) {
        throw new Error(
          `${this.login}: no turn after ${timeoutMs / 1000} s (${JSON.stringify(me)})`,
        );
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async claim(): Promise<number> {
    const me = await this.me();
    if (!me.slot) throw new Error(`${this.login}: no slot to claim`);
    await this.call("POST", "/api/session/claim");
    this.heartbeat = setInterval(() => {
      this.call("POST", "/api/session/heartbeat").catch(() => this.end());
    }, 15_000);
    return me.slot.seq as number;
  }

  async head(circuit: CircuitName): Promise<{ sha256: string; bytes: Uint8Array }> {
    const head = await this.call("GET", `/api/session/head/${circuit}`);
    const bytes = new Uint8Array(await (await fetch(`${this.base}${head.url}`)).arrayBuffer());
    if (sha256Hex(bytes) !== head.output_sha256)
      throw new Error("the head does not match its hash");
    return { sha256: head.output_sha256, bytes };
  }

  async contribution(circuit: CircuitName, tamper: Tamper = {}) {
    const head = await this.head(circuit);
    const inPath = join(this.work, `${this.githubId}-${circuit}-in.zkey`);
    const outPath = join(this.work, `${this.githubId}-${circuit}-out.zkey`);
    await writeFile(inPath, head.bytes);
    const name = `contributor-${this.githubId}`;
    const entropy = `${this.githubId}-${circuit}-${crypto.randomUUID()}`;
    if (this.method === "cli") {
      await promisify(execFile)(SNARKJS, [
        "zkey",
        "contribute",
        inPath,
        outPath,
        `--name=${name}`,
        `-e=${entropy}`,
      ]);
    } else {
      await contribute(inPath, outPath, name, entropy);
    }
    const output = new Uint8Array(await readFile(outPath));
    if (tamper.flip) {
      const at = output.length - (2 + new TextEncoder().encode(name).length) - 8 - 32;
      output[at] = (output[at] ?? 0) ^ 1;
    }
    const claim = {
      inputSha256: head.sha256,
      outputSha256: tamper.wrongOutputHash ? "00".repeat(32) : sha256Hex(output),
      contributionHash: readMpcParams(output).entries.at(-1)?.hash as string,
      method: this.method,
      client: CLIENT,
    };
    return { output, claim };
  }

  async upload(circuit: CircuitName, output: Uint8Array, claim: unknown): Promise<Answer> {
    const upload = await send(`${this.base}/api/session/upload/${circuit}`, {
      method: "PUT",
      headers: { ...this.identity, [CLAIM_HEADER]: JSON.stringify(claim) },
      body: output,
    });
    return { status: upload.status, body: (await upload.json()) as Record<string, any> };
  }

  async contributeTo(circuit: CircuitName, tamper: Tamper = {}): Promise<Record<string, any>> {
    const { output, claim } = await this.contribution(circuit, tamper);
    const upload = await this.upload(circuit, output, claim);
    if (upload.status !== 202) {
      throw new Error(`upload ${circuit}: ${upload.status} ${JSON.stringify(upload.body)}`);
    }
    const deadline = Date.now() + RESULT_TIMEOUT_MS;
    let result: Record<string, any> = {};
    while (Date.now() < deadline) {
      result = await this.call("GET", `/api/session/result/${circuit}`);
      if (result.status !== "pending") return result;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(
      `${circuit}: no verdict after ${RESULT_TIMEOUT_MS / 1000} s (job ${JSON.stringify(result)})\n${this.diagnose()}`,
    );
  }

  attestation(seq: number, records: Chained[]): AttestationPayload {
    return buildAttestationPayload({
      ceremonyId: this.ceremonyId,
      githubId: this.githubId,
      account: this.wallet.address,
      seq,
      records,
      client: CLIENT,
    });
  }

  async sendAttestation(
    payload: AttestationPayload,
    signer: Pick<Wallet, "signTypedData"> = this.wallet,
  ): Promise<Answer> {
    const signature = await signer.signTypedData(...ethersTypedData(attestationTypedData(payload)));
    return this.request("POST", "/api/session/attest", { payload, signature });
  }

  async attest(seq: number, records: Chained[]): Promise<void> {
    const { status, body } = await this.sendAttestation(this.attestation(seq, records));
    if (status >= 400) throw new Error(`attest: ${status} ${JSON.stringify(body)}`);
  }

  async finish(): Promise<void> {
    await this.call("POST", "/api/session/finish");
  }

  end(): void {
    clearInterval(this.heartbeat);
  }
}
