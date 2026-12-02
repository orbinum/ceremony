/** The Access service token of the verifier's Tunnel, when one is set, over https only. */
export function accessHeaders(env: Env, url: URL): Record<string, string> {
  const id = env.VERIFIER_ACCESS_CLIENT_ID;
  const secret = env.VERIFIER_ACCESS_CLIENT_SECRET;
  if (url.protocol !== "https:" || !id || !secret) return {};
  return { "cf-access-client-id": id, "cf-access-client-secret": secret };
}
