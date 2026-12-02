/** A download that stopped bringing bytes: its connections stalled or failed, try after try. */
export class DownloadStalled extends Error {
  override readonly name = "DownloadStalled";
}
