/**
 * What a reader of a public file asked for: the ETag of its copy (`If-None-Match`), a span to
 * resume from (`Range`, parsed) and the version that span must come from (`If-Range`).
 */
import type { ByteRange } from "../../storage";

export interface ArtifactRequest {
  ifNoneMatch?: string;
  range?: ByteRange | null;
  ifRange?: string;
}
