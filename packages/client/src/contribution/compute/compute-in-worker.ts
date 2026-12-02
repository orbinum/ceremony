/**
 * Runs one contribution in a fresh module worker (`worker.ts`) and ends that worker whatever
 * happens: nothing of one circuit's run survives into the next. Resolves with the output and its
 * h_k, as snarkjs reports it (hex); `signal` ends the worker at once and rejects with its reason.
 */
import type { Compute, WorkerReply, WorkerRequest } from "../types";

export const computeInWorker: Compute = (input, name, text, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", stop, { once: true });
    const end = () => {
      signal?.removeEventListener("abort", stop);
      worker.terminate();
    };
    worker.addEventListener(
      "message",
      ({ data }: MessageEvent<WorkerReply>) => {
        end();
        if (data.ok) resolve({ output: data.output, contributionHash: data.contributionHash });
        else reject(new Error(`the contribution failed: ${data.message}`));
      },
      { once: true },
    );
    worker.addEventListener(
      "error",
      (event) => {
        end();
        reject(new Error(`the contribution worker failed: ${event.message || "unknown error"}`));
      },
      { once: true },
    );
    const request: WorkerRequest = { input: input.slice(), name, text };
    worker.postMessage(request, [request.input.buffer]);
  });
