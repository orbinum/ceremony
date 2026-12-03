/**
 * The verifier container's only way out: its HTTPS to the coordinator's host is intercepted here
 * and handed to this Worker's own routes, so it reaches the coordinator without public DNS or the
 * internet (an outage of the domain cannot cut the verifier off). The edge never saw the request,
 * so it carries no client address: the container counts as `EGRESS_ADDRESS`.
 */
import { WorkerEntrypoint } from "cloudflare:workers";
import { EGRESS_ADDRESS } from "./constants";

export class VerifierEgress extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    const headers = new Headers(request.headers);
    headers.set("cf-connecting-ip", EGRESS_ADDRESS);
    return this.ctx.exports.default.fetch(new Request(request, { headers }));
  }
}
