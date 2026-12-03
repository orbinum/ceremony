/**
 * Parses `publish-init` argv; a bad option is a `UsageError`. A public (https) coordinator lists the
 * ceremony in this checkout's `announcements.json` unless `--announcements` names another file; a
 * local one lists it only in a file `--announcements` names.
 */
import { join } from "node:path";
import { endpointOption, parseOptions, pathOption, required } from "../../args";
import type { PublishInitOptions } from "./types";

const REPOSITORY_LIST = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "announcements.json",
);

export function parsePublishInitOptions(argv: string[]): PublishInitOptions {
  const values = parseOptions(argv, {
    dir: { type: "string" },
    coordinator: { type: "string" },
    ptau: { type: "string" },
    announcements: { type: "string" },
  });
  const coordinator = new URL(
    endpointOption(required(values.coordinator, "coordinator"), "coordinator"),
  );
  const announcements =
    values.announcements !== undefined
      ? pathOption(values.announcements)
      : coordinator.protocol === "https:"
        ? REPOSITORY_LIST
        : undefined;
  return {
    dir: pathOption(required(values.dir, "dir")),
    coordinator: coordinator.origin,
    ptau: pathOption(required(values.ptau, "ptau")),
    ...(announcements ? { announcements } : {}),
  };
}
