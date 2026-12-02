/**
 * Types the storage calls share: the calls the ceremony makes on a bucket, with keys relative to
 * one ceremony's folder, how a write ended (`conflict`: the key holds other bytes, and published
 * files never change), and a span of an object's bytes (to its end when no length is given).
 */
export type Bucket = Pick<R2Bucket, "head" | "get" | "put" | "delete">;

export interface ByteRange {
  offset: number;
  length?: number;
}

export type WriteResult = "stored" | "exists" | "conflict";
