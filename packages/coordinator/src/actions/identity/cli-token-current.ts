/**
 * Whether a CLI token (by its MAC) is still the one its identity may use: not replaced by a newer
 * token, not revoked by a sign-out. An object still on a release without this check accepts it,
 * as that release did.
 */
import { ceremony, lacksMethod } from "../../durable";

export const cliTokenCurrent = (env: Env, githubId: number, mac: string): Promise<boolean> =>
  ceremony(env)
    .cliTokenCurrent(githubId, mac)
    .catch((error: unknown) => (lacksMethod(error) ? true : Promise.reject(error)));
