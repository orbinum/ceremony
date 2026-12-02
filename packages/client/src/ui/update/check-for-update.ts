/**
 * Asks which build is live (`version.json`, written by each build with its commit) and marks the
 * page stale when it is not this one. A page in the background reloads at once; a visible one when
 * it can. Offline or mid-deploy, nothing changes and the next check asks again.
 */
import { VERSION_PATH } from "./constants";
import { reloadIfStale } from "./reload-if-stale";
import { updateState } from "./update-state";

export async function checkForUpdate(fetchImpl: typeof fetch = fetch): Promise<void> {
  if (updateState.stale) return;
  try {
    const res = await fetchImpl(`${VERSION_PATH}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { commit } = (await res.json()) as { commit?: unknown };
    if (typeof commit !== "string" || commit === ORBINUM_CLIENT_COMMIT) return;
  } catch {
    return;
  }
  updateState.stale = true;
  updateState.changed();
  if (document.hidden) reloadIfStale();
}
