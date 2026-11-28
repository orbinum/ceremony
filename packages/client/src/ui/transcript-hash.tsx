/**
 * A finalized ceremony's transcript SHA-256, 0x-prefixed: the one hash that pins its whole record,
 * to compare with the one Orbinum publishes on its own channels, or to pass as `--transcript-sha256`.
 * It breaks anywhere, so it never widens a narrow screen.
 */
import { CopyButton } from "./copy-button";

export function TranscriptHash({ sha256 }: { sha256: string }) {
  return (
    <div className="min-w-0 border border-border bg-surface p-3 sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-medium uppercase tracking-widest text-muted">
          Transcript SHA-256 hash
        </p>
        <CopyButton value={`0x${sha256}`} />
      </div>
      <code className="mt-1 block select-all break-all text-xs text-text sm:text-sm">
        0x{sha256}
      </code>
    </div>
  );
}
