/**
 * `publish-init` options: the ceremony directory, the coordinator's origin (its `/admin/*` routes
 * are behind Cloudflare Access), the ptau to mirror and the `announcements.json` to list the
 * ceremony in (none: not listed); and that list, each announced ceremony's site and the SHA-256 of
 * its announcement, keyed by ceremony id.
 */

export interface PublishInitOptions {
  dir: string;
  coordinator: string;
  ptau: string;
  announcements?: string;
}

export interface AnnouncementEntry {
  site: string;
  announcement_sha256: string;
}

export type Announcements = Record<string, AnnouncementEntry>;
