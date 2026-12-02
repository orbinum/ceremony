/** `fetch`, with a failure to reach the coordinator at all turned into an `UnreachableError`. */
import { UnreachableError } from "./unreachable-error";

export async function reach(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (error) {
    throw new UnreachableError(error);
  }
}
