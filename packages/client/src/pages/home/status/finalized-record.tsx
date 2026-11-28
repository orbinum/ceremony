/**
 * In place of the contribution steps once the ceremony is finalized: nobody can contribute any
 * more, and its transcript hash is what anyone compares with the one Orbinum publishes. The
 * Archive keeps the record and says how to verify it.
 */
import { Link } from "react-router";
import { getTranscriptSha256 } from "../../../api";
import { usePoll } from "../../../hooks";
import { Skeleton, TranscriptHash } from "../../../ui";

export function FinalizedRecord() {
  const { data: sha256, error } = usePoll(getTranscriptSha256, 3_600_000);
  return (
    <section className="glass-card min-w-0 space-y-4 self-start p-4 sm:p-8">
      <h2 className="text-[10px] font-medium uppercase tracking-widest text-muted">
        Ceremony finalized
      </h2>
      <p className="text-sm leading-relaxed text-text">
        This ceremony has finished and its keys are sealed. Thank you to everyone who contributed.
      </p>
      {sha256 ? (
        <TranscriptHash sha256={sha256} />
      ) : error === undefined ? (
        <Skeleton lines={1} label="Loading the transcript hash" />
      ) : (
        <p className="text-sm text-muted">The transcript could not be loaded. Try again later.</p>
      )}
      <p className="text-xs text-muted">
        Its record stays in the{" "}
        <Link to="/archive" className="text-text underline underline-offset-4 hover:text-accent">
          Archive
        </Link>
        , with how to verify it yourself.
      </p>
    </section>
  );
}
