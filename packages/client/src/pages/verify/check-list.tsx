/** Each check of a receipt as a row: passed, failed, or not applicable, with its reason. */
import type { ReceiptCheck } from "@orbinum-ceremony/core";

const TITLE: Record<ReceiptCheck["id"], string> = {
  ceremony: "Same ceremony",
  intact: "Receipt unchanged",
  transcript: "Transcript intact",
  included: "Recorded in the transcript",
  session: "Whole session",
  wallet: "Wallet link",
  attestation: "Wallet signature",
};

const MARK = (ok: boolean | null) =>
  ok === null
    ? { sign: "–", look: "text-muted", label: "Does not apply" }
    : ok
      ? { sign: "✓", look: "text-success", label: "Passed" }
      : { sign: "✗", look: "text-error", label: "Failed" };

export function CheckList({ checks }: { checks: ReceiptCheck[] }) {
  return (
    <ul className="divide-y divide-border">
      {checks.map((c) => {
        const mark = MARK(c.ok);
        return (
          <li key={c.id} className="flex gap-3 py-3">
            <span className={`w-4 shrink-0 font-bold ${mark.look}`} aria-label={mark.label}>
              {mark.sign}
            </span>
            <div className="min-w-0">
              <p className="text-sm text-text">{TITLE[c.id]}</p>
              <p className="mt-0.5 text-xs wrap-break-word text-muted">{c.detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
