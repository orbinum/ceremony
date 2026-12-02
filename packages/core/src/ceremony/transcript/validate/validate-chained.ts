/** One record as the transcript holds it: valid by the schema of its type, with its two chain values. */
import { asHex, asObject } from "../../../primitives/schema";
import type { Chained } from "../types";
import { validateRecord } from "./validate-record";

export function validateChained(v: unknown, p: string): Chained {
  const { prev_chain, chain, ...record } = asObject(v, p);
  return {
    ...validateRecord(record, p),
    prev_chain: asHex(prev_chain, `${p}.prev_chain`, 32),
    chain: asHex(chain, `${p}.chain`, 32),
  };
}
