/**
 * Step 5 once the contribution is recorded and the page was reloaded since: the receipt is no
 * longer in the page, so it is fetched again for the signed-in account and saved on click.
 */
import { useState } from "react";
import { getOwnReceipt } from "../../../api";
import { saveReceipt } from "../../../attestation";
import { Button, Notice } from "../../../ui";
import { errorText } from "../text";

export function ReceiptDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      saveReceipt(await getOwnReceipt());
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
      {error !== undefined && <Notice tone="error">{errorText(error)}</Notice>}
    </>
  );
}
