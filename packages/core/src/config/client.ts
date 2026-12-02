/**
 * How a contributor's client (the page and the CLI) paces one circuit:
 * - `circuitLimitMs`: from asking for the head until the upload lands (download, contribution,
 *   checks, upload). Past it the client ends the turn, so one slow circuit never holds the line
 *   until the queue's 20-minute cap; what was accepted counts, and the rest can be done in a new
 *   turn.
 * - `downloadStallMs`: a download that receives nothing this long is dropped and resumed from the
 *   next byte on a new connection.
 * - `downloadTries`: resumed connections in a row that bring no byte before the download fails.
 */
export const CLIENT_TIMING = {
  circuitLimitMs: 6 * 60_000,
  downloadStallMs: 20_000,
  downloadTries: 5,
} as const;
