/**
 * A file of this ceremony's public folder, if it exists, as its reader asked: no body if the
 * reader's ETag is current, the rest of it when resuming.
 */
import { publicBucket } from "../../storage";
import { readArtifact } from "./read-artifact";
import type { ArtifactRequest } from "./types";

export const publicArtifact = (env: Env, key: string, request?: ArtifactRequest) =>
  readArtifact(publicBucket(env), key, request);
