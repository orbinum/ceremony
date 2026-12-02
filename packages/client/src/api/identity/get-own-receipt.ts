/** `GET /api/link/receipt`: the receipt of the signed-in account's latest session, to save again. */
import type { Receipt } from "@orbinum-ceremony/core";
import { call } from "../http";

export const getOwnReceipt = () => call<Receipt>("GET", "/api/link/receipt");
