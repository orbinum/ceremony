/** The receipt's file name: the ceremony and the session. */
import type { Receipt } from "@orbinum-ceremony/core";

export const receiptFileName = (r: Pick<Receipt, "ceremony_id" | "seq">) =>
  `${r.ceremony_id}-session-${r.seq}-receipt.json`;
