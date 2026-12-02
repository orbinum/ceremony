/**
 * What a receipt says, whatever its checks found: its ceremony and session, who contributed (the
 * GitHub account and wallet its contributions name), and each contribution's circuit, place in the
 * chain and hash.
 */
import type { ContributionRecord, Receipt } from "@orbinum-ceremony/core";

export function ReceiptSummary({ receipt }: { receipt: Receipt }) {
  const contributions = receipt.records.filter(
    (r): r is Extract<typeof r, ContributionRecord> => r.type === "contribution",
  );
  const who = contributions.find((c) => c.identity)?.identity;
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-[10px] font-medium uppercase tracking-widest text-muted">Ceremony</dt>
          <dd className="mt-1 text-sm wrap-break-word text-text">{receipt.ceremony_id}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-medium uppercase tracking-widest text-muted">Session</dt>
          <dd className="mt-1 text-sm text-text">#{receipt.seq}</dd>
        </div>
        {who && (
          <div className="col-span-2 min-w-0">
            <dt className="text-[10px] font-medium uppercase tracking-widest text-muted">
              Contributor
            </dt>
            <dd className="mt-1 text-sm wrap-break-word text-text">
              @{who.github_login} · {who.account}
            </dd>
          </div>
        )}
      </dl>
      <ul className="space-y-1 text-xs">
        {contributions.map((c) => (
          <li key={c.chain} className="break-all text-muted">
            <span className="text-text">
              {c.circuit} #{c.index}
            </span>{" "}
            {c.contribution_hash}
          </li>
        ))}
      </ul>
    </div>
  );
}
