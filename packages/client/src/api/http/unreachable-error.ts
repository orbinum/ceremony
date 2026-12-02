/**
 * The coordinator could not be reached at all (no network, a dropped connection, a phone that
 * suspended the page): the browser's own fetch failure, whose wording differs by browser, as one
 * error the page can name.
 */
export class UnreachableError extends Error {
  override readonly name = "UnreachableError";

  constructor(cause: unknown) {
    super("Could not reach the ceremony server.", { cause });
  }
}
