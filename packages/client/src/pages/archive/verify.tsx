/**
 * How to check an archived ceremony oneself: mirror it from here with the CLI and verify the copy.
 * The command carries the hashes this site serves, the announcement's (`ceremony.json`) and, once
 * finalized, the transcript's, ready to copy from beside the summary, open or not. They anchor
 * every check, so the page asks to compare them with the ones Orbinum publishes on its own
 * channels: a site that lied would lie in both.
 */
import type { ArchivedCeremony } from "../../api";
import { CopyButton } from "../../ui";

export function Verify({ c, origin }: { c: ArchivedCeremony; origin: string }) {
  const announcement = c.announcementSha256 ? `0x${c.announcementSha256}` : "<announcement-sha256>";
  const command = `pnpm ceremony download --from ${origin}/archive/${c.id} --dir ${c.id} --announcement-sha256 ${announcement}${
    c.transcriptSha256 ? ` --transcript-sha256 0x${c.transcriptSha256}` : ""
  }`;
  return (
    <div className="relative">
      <div className="absolute top-0 right-0 flex h-7 items-center">
        <CopyButton value={command} label="Copy command" />
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer pr-32 leading-7 text-text">Verify it yourself</summary>
        <div className="mt-3 space-y-2">
          <textarea
            readOnly
            aria-label="Command"
            value={command}
            onFocus={(e) => e.currentTarget.select()}
            className="h-80 w-full border border-border bg-surface p-2 text-base break-all text-text sm:h-24 sm:text-xs"
          />
          <p>
            Run it from a clone of the ceremony repository. The download checks every file against
            these hashes; then run <code className="text-text">orbinum-ceremony verify</code> on the
            copy. The hashes come from this site: check that they match the ones Orbinum published
            on its own channels.
          </p>
        </div>
      </details>
    </div>
  );
}
