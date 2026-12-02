/**
 * A newer build is live: says so under the header, with a reload. A hidden page reloads on its
 * own; this is for the one in view. While a turn computes or signs, the reload waits for it.
 */
import { Button } from "../button";
import { reloadIfStale } from "./reload-if-stale";
import { useUpdateState } from "./use-update-state";

export function UpdateBanner() {
  const { stale, held } = useUpdateState();
  if (!stale) return null;
  return (
    <div role="status" className="border-t border-border bg-surface">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2 text-xs">
        <p className="text-text">
          A new version of this page is out.
          {held && <span className="text-muted"> It reloads when your turn ends.</span>}
        </p>
        <Button variant="secondary" size="compact" disabled={held} onClick={() => reloadIfStale()}>
          Reload
        </Button>
      </div>
    </div>
  );
}
