/**
 * Step 5 once the contribution is recorded and the page was reloaded since: the receipt is no
 * longer in the page, so it is fetched again for the signed-in account and saved on click; then a
 * link to view it, for a browser that does not download.
 */
import { useState } from "react";
import { getOwnReceipt } from "../../../api";
import { saveReceipt } from "../../../attestation";
import { Button, Notice } from "../../../ui";
import { errorText } from "../text";
import { ReceiptViewLink } from "./receipt-view-link";

export function ReceiptDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [seq, setSeq] = useState<number>();
  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const receipt = await getOwnReceipt();
      setSeq(receipt.seq);
      saveReceipt(receipt);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button wide variant="secondary" disabled={busy} onClick={() => void download()}>
        Download the receipt
      </Button>
      {seq !== undefined && <ReceiptViewLink seq={seq} />}
      {error !== undefined && <Notice tone="error">{errorText(error)}</Notice>}
    </>
  );
}
