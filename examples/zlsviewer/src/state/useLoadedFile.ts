import { useCallback, useState } from "react";
import type { ZlsFile } from "../format/zlsFile";
import { zlsOpen } from "../format/zlsFile";
import type { ZlsDrapingItemInfo } from "../format/drapingItem";
import { zlsListDrapingItems } from "../format/drapingItem";
import type { ZlsUuid } from "../format/uuid";
import { zlsUuidIsNull, zlsUuidKey } from "../format/uuid";
import type { ZlsMaterial } from "../format/material";
import { zlsReadMaterial } from "../format/material";
import type { ZlsTextureImages } from "../format/textureAsset";
import { zlsLoadTextureImages } from "../format/textureAsset";
import { zlsReadSceneObjects } from "../format/sceneObjects";
import type { ZlsClothMesh } from "../format/simWorldMesh";
import { zlsReadSimWorldMeshes } from "../format/simWorldMesh";
import type { ZlsPatternPiece } from "../format/pattern";
import { zlsReadPatternPieces } from "../format/pattern";
import type { ZlsResolvedAvatar } from "../format/avatarMesh";
import { zlsLoadAvatarMeshes } from "../format/avatarMesh";

export interface LoadedDrapingItemScene {
  cloths: ZlsClothMesh[];
  patternPieces: ZlsPatternPiece[];
  materials: Map<string, ZlsMaterial>; // keyed by zlsUuidKey(cloth.materialUuid)
  textures: Map<string, ZlsTextureImages>; // keyed by zlsUuidKey(material.textureAssetUuid)
  avatars: ZlsResolvedAvatar[];
}

export interface LoadedFileState {
  fileName: string | null;
  items: ZlsDrapingItemInfo[];
  selectedItemKey: string | null;
  scene: LoadedDrapingItemScene | null;
  error: string | null;
  isLoadingFile: boolean;
  isLoadingItem: boolean;
}

export interface LoadedFileActions {
  openFile: (file: File) => Promise<void>;
  loadItem: (uuid: ZlsUuid) => Promise<void>;
  closeFile: () => void;
}

// Shared by both loadItem (an explicit card click) and openFile's own auto-load of the active item
// -- kept a plain function taking `file` explicitly, rather than a hook closing over `zlsFile` state,
// because openFile needs to load an item using the just-opened file within the same synchronous
// try block, before the `setZlsFile` state update it just queued has actually landed.
async function readDrapingItemScene(file: ZlsFile, uuid: ZlsUuid): Promise<LoadedDrapingItemScene> {
  const sceneObjects = zlsReadSceneObjects(file, uuid);
  const { cloths, avatars: avatarMeshes } = zlsReadSimWorldMeshes(file, uuid, sceneObjects);
  const patternPieces = zlsReadPatternPieces(sceneObjects);

  // Pure JSON lookups (colors and fabric tile sizes) -- no image data is touched here.
  const materials = new Map<string, ZlsMaterial>();
  for (const cloth of cloths) {
    if (zlsUuidIsNull(cloth.materialUuid)) {
      continue;
    }
    const key = zlsUuidKey(cloth.materialUuid);
    if (!materials.has(key)) {
      materials.set(key, zlsReadMaterial(sceneObjects, cloth.materialUuid));
    }
  }

  // Every texture is extracted and decoded before this resolves, so a scene handed to the renderer
  // is always complete. Callers keep the UI blocked until then (isLoadingFile/isLoadingItem) rather
  // than showing a half-textured garment and filling it in afterward.
  const textures = await zlsLoadTextureImages(file, materials);
  const avatars = await zlsLoadAvatarMeshes(file, avatarMeshes);

  return { cloths, patternPieces, materials, textures, avatars };
}

export function useLoadedFile(): LoadedFileState & LoadedFileActions {
  const [zlsFile, setZlsFile] = useState<ZlsFile | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [items, setItems] = useState<ZlsDrapingItemInfo[]>([]);
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [scene, setScene] = useState<LoadedDrapingItemScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isLoadingItem, setIsLoadingItem] = useState(false);

  const openFile = useCallback(async (file: File) => {
    setIsLoadingFile(true);
    setError(null);
    setScene(null);
    setSelectedItemKey(null);

    try {
      const opened = await zlsOpen(file);
      const listedItems = zlsListDrapingItems(opened);
      setZlsFile(opened);
      setFileName(file.name);
      setItems(listedItems);

      // Mirrors Z-Weave's own app: whichever item drapingBoardHeader marks active
      // (ZlsDrapingItemInfo.isActive) is the one a user would see first there too.
      const activeItem = listedItems.find((item) => item.isActive);
      if (activeItem) {
        setSelectedItemKey(zlsUuidKey(activeItem.uuid));
        try {
          setScene(await readDrapingItemScene(opened, activeItem.uuid));
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    } catch (e) {
      setZlsFile(null);
      setFileName(null);
      setItems([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsLoadingFile(false);
    }
  }, []);

  const loadItem = useCallback(
    async (uuid: ZlsUuid) => {
      if (!zlsFile) {
        return;
      }

      setIsLoadingItem(true);
      setError(null);
      setSelectedItemKey(zlsUuidKey(uuid));

      try {
        setScene(await readDrapingItemScene(zlsFile, uuid));
      } catch (e) {
        setScene(null);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setIsLoadingItem(false);
      }
    },
    [zlsFile],
  );

  // Back to the exact pre-openFile state -- no explicit resource to release on ZlsFile itself (a
  // plain in-memory zip reader over an ArrayBuffer), so this is just resetting React state.
  const closeFile = useCallback(() => {
    setZlsFile(null);
    setFileName(null);
    setItems([]);
    setSelectedItemKey(null);
    setScene(null);
    setError(null);
  }, []);

  return { fileName, items, selectedItemKey, scene, error, isLoadingFile, isLoadingItem, openFile, loadItem, closeFile };
}
