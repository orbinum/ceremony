/**
 * Hands the session's receipt to the browser as a file the contributor keeps: their records, each
 * with its chain value. It is downloaded from the coordinator's own URL (served as an attachment),
 * not built in the page as a `blob:`: in-app browsers (a wallet's, a social app's) ignore the
 * `download` attribute and try to open a `blob:` URL, which fails. `receiptUrl` serves it to view,
 * for a browser that does not download at all.
 */
import type { Receipt } from "@orbinum-ceremony/core";
import { receiptFileName } from "./receipt-file-name";

export const receiptUrl = (seq: number) => `/api/receipt/${seq}`;

export function saveReceipt(r: Pick<Receipt, "ceremony_id" | "seq">): void {
  const a = Object.assign(document.createElement("a"), {
    href: `${receiptUrl(r.seq)}/download`,
    download: receiptFileName(r),
  });
  a.click();
}
