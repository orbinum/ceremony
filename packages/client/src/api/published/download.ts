/**
 * The bytes of a file a head names (`Head.url`), resuming a stalled download instead of starting
 * over; `control` stops it and follows its progress.
 */
import { type DownloadControl, getBytesResumable } from "../http";

export const download = (url: string, control?: DownloadControl) => getBytesResumable(url, control);
