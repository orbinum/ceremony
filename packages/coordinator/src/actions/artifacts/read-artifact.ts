/**
 * A public file as its reader asked: the rest of it from `range` when that span exists and the file
 * is still the version `If-Range` names (or no version was named), else the whole file, or nothing
 * if the reader's copy is current. A file replaced between its metadata and its span is read whole.
 */
import { type Bucket, getObjectIfChanged, getObjectRange, headObject } from "../../storage";
import type { ArtifactRequest } from "./types";

export async function readArtifact(bucket: Bucket, key: string, request: ArtifactRequest = {}) {
  const { range, ifRange } = request;
  if (!range) return getObjectIfChanged(bucket, key, request.ifNoneMatch);
  const head = await headObject(bucket, key);
  if (!head) return null;
  if ((ifRange !== undefined && ifRange !== head.httpEtag) || range.offset >= head.size) {
    return getObjectIfChanged(bucket, key);
  }
  const length = Math.min(range.length ?? head.size, head.size - range.offset);
  const part = await getObjectRange(bucket, key, { offset: range.offset, length }, head.etag);
  return part && "body" in part ? part : getObjectIfChanged(bucket, key);
}
