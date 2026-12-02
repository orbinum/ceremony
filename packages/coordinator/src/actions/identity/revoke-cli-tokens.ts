/**
 * Revokes every CLI token of an identity (on sign-out): a token pasted somewhere stops working
 * then, not only when it expires. An object still on a release without revocation skips it.
 */
import { ceremony, lacksMethod } from "../../durable";

export const revokeCliTokens = (env: Env, githubId: number): Promise<void> =>
  ceremony(env)
    .replaceCliToken(githubId, null)
    .catch((error: unknown) => (lacksMethod(error) ? undefined : Promise.reject(error)));
