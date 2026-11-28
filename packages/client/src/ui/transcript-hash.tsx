/**
 * A finalized ceremony's transcript SHA-256, 0x-prefixed: the one hash that pins its whole record,
 * to compare with the one Orbinum publishes on its own channels. It breaks anywhere, so it never
 * widens a narrow screen.
 */
export function TranscriptHash({ sha256 }: { sha256: string }) {
  return (
    <div className="min-w-0 border border-border bg-surface p-3 sm:p-4">
      <p className="text-[10px] font-medium uppercase tracking-widest text-muted">
        Transcript SHA-256 hash
      </p>
      <code className="mt-1 block select-all break-all text-xs text-text sm:text-sm">
        0x{sha256}
      </code>
    </div>
  );
}
