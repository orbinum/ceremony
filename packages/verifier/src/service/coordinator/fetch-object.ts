/**
 * Streams the object of a pending job from the coordinator to `dest`, refusing anything but
 * exactly `size` bytes. `false` on 404: the coordinator no longer has it (a stale job), so there
 * is nothing to report. A body cut short, or stalled past the request's timeout, is a failure of
 * the moment and not of the upload: the whole download starts again, up to `MAX_ATTEMPTS` times
 * while `signal` (the job's deadline) allows, since an `infra` report pauses the ceremony. A body
 * longer than declared is refused at once, and an existing `dest` is never written nor removed.
 */
import { rm } from "node:fs/promises";
import { INTERNAL_PATHS, type JobId } from "@orbinum-ceremony/core";
import { cappedToFile } from "../../files";
import { MAX_ATTEMPTS } from "./constants";
import { refusalError } from "./refusal-error";
import { retriedRequest } from "./retried-request";
import type { Endpoint } from "./types";

class BodyCut extends Error {}

async function download(
  ep: Endpoint,
  job: JobId,
  size: number,
  dest: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const response = await retriedRequest(ep, "GET", INTERNAL_PATHS.object(job), "", signal);
  if (response.status === 404) {
    await response.body?.cancel();
    return false;
  }
  if (response.status !== 200 || !response.body) throw await refusalError("object fetch", response);
  if (response.headers.get("content-length") !== String(size)) {
    await response.body.cancel();
    throw new Error("object fetch: unexpected length");
  }
  let written: number;
  try {
    written = await cappedToFile(response.body, dest, size);
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    if (e?.code === "EEXIST" || e?.message === `more than ${size} bytes`) throw error;
    throw new BodyCut(`object fetch: ${(error as Error)?.message ?? String(error)}`, {
      cause: error,
    });
  }
  if (written !== size) throw new BodyCut("object fetch: shorter than declared");
  return true;
}

export async function fetchObject(
  ep: Endpoint,
  job: JobId,
  size: number,
  dest: string,
  signal?: AbortSignal,
): Promise<boolean> {
  for (let i = 1; ; i++) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      return await download(ep, job, size, dest, signal);
    } catch (error) {
      if (!(error instanceof BodyCut) || i >= MAX_ATTEMPTS || signal?.aborted) throw error;
      // oxlint-disable-next-line no-await-in-loop
      await rm(dest, { force: true });
    }
  }
}
