/**
 * The receipt to open and read, under "Download the receipt": for a browser that does not
 * download files (some in-app browsers), the same JSON in a new tab.
 */
import { receiptUrl } from "../../../attestation";

export function ReceiptViewLink({ seq }: { seq: number }) {
  return (
    <a
      href={receiptUrl(seq)}
      target="_blank"
      rel="noopener"
      className="block text-xs text-muted underline underline-offset-2 hover:text-text"
    >
      Can't download it? View the receipt
    </a>
  );
}
