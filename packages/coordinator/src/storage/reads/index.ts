/**
 * Guarded bucket reads: an object, a span of it, its metadata, or nothing if the reader's copy is
 * current.
 */
export { getObject } from "./get-object";
export { getObjectIfChanged } from "./get-object-if-changed";
export { getObjectRange } from "./get-object-range";
export { headObject } from "./head-object";
