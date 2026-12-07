import { zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsHasEntry, zlsReadJsonEntry } from "./zlsFile";

// FORMAT.md section 6: `scene.zls` is plain JSON; only the top-level `objects` section is read.
// Kept as loosely-typed JSON here (not a fully-typed interface) since only a couple of subsections
// are actually consumed so far -- see zlsReadClothPatternFlags below for the one this project reads
// today. Read once per draping item and shared, mirroring ZlsReadSceneObjects's own doc comment
// about the real, measured cost of re-parsing this (potentially multi-MB) JSON per consumer.
export type ZlsSceneObjects = Record<string, unknown>;

interface SceneZlsFile {
  version?: string;
  objects?: ZlsSceneObjects;
}

function sceneEntryPath(drapingItemUuid: ZlsUuid): string {
  return `drapingBoard/${zlsUuidKey(drapingItemUuid)}/scene.zls`;
}

export function zlsReadSceneObjects(file: ZlsFile, drapingItemUuid: ZlsUuid): ZlsSceneObjects {
  const scene = zlsReadJsonEntry<SceneZlsFile>(file, sceneEntryPath(drapingItemUuid));
  return scene.objects ?? {};
}

/** The top-level `version` ("major.minor.patch"), which decides binary layouts elsewhere. "" if missing. */
export function zlsReadSceneVersion(file: ZlsFile, drapingItemUuid: ZlsUuid): string {
  const entryPath = sceneEntryPath(drapingItemUuid);
  if (!zlsHasEntry(file, entryPath)) {
    return "";
  }
  return zlsReadJsonEntry<SceneZlsFile>(file, entryPath).version ?? "";
}
