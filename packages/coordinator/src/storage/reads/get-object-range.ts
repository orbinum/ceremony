/**
 * A span of an object, only while it is still the version `etag` names: else its metadata only,
 * no body (it was replaced meanwhile). A bucket failure is a `StorageError`.
 */
import { guarded } from "../guarded";
import type { Bucket, ByteRange } from "../types";

export const getObjectRange = (bucket: Bucket, key: string, range: ByteRange, etag: string) =>
  guarded(`get ${key}`, () => bucket.get(key, { range, onlyIf: { etagMatches: etag } }));
