/**
 * A receipt's text, checked: read as a receipt (any other JSON, or text that is not JSON, says
 * what it lacks), then checked against the transcript this site publishes for its ceremony. A
 * ceremony this network never ran, or a transcript that cannot be read now, is an error with a
 * message to show.
 */
import {
  checkReceipt,
  FormatError,
  parseJsonText,
  type Receipt,
  type ReceiptCheck,
  validateReceipt,
} from "@orbinum-ceremony/core";
import { getPublishedTranscript } from "../../api";

export interface CheckedReceipt {
  receipt: Receipt;
  checks: ReceiptCheck[];
}

export async function runReceiptCheck(text: string): Promise<CheckedReceipt> {
  let receipt: Receipt;
  try {
    receipt = validateReceipt(parseJsonText(text.trim(), "receipt"));
  } catch (error) {
    if (!(error instanceof FormatError)) throw error;
    throw new Error(`This is not a ceremony receipt (${error.message}).`, { cause: error });
  }
  let published;
  try {
    published = await getPublishedTranscript(receipt.ceremony_id);
  } catch (error) {
    throw new Error("The transcript could not be loaded. Try again later.", { cause: error });
  }
  if (!published) {
    throw new Error(`This network has no ceremony ${receipt.ceremony_id}: try the other network.`);
  }
  return { receipt, checks: checkReceipt(receipt, published) };
}
