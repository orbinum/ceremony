/** The SHA-256 of the transcript as served here, once the ceremony is finalized. */
import { CEREMONY_LAYOUT, sha256Hex } from "@orbinum-ceremony/core";
import { getBytes } from "../http";

export const getTranscriptSha256 = async () =>
  sha256Hex(await getBytes(`/artifacts/${CEREMONY_LAYOUT.transcript}`));
