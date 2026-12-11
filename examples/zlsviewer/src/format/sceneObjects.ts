import { zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsHasEntry, zlsReadJsonEntry } from "./zlsFile";

// spec/1.x/README.md section 6. Parse once per draping item and share: the JSON can be several MB.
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
