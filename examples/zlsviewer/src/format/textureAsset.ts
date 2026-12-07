import { unzipSync } from "fflate";
import { zlsUuidFromJson, zlsUuidIsNull, zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsListEntries, zlsReadEntry } from "./zlsFile";
import type { ZlsMaterial } from "./material";

// fabric_preset/ is not in the spec, but real files keep the built-in "Default" fabric there.
const FABRIC_PREFIXES = ["fabric_custom/", "fabric_infile/", "fabric/", "fabric_preset/"];

// Real fabric textures reach 7221x3197; downsample on decode.
const MAX_TEXTURE_SIZE = 2048;

export interface ZlsTextureImages {
  baseColor: ImageBitmap | null;
  normal: ImageBitmap | null;
  roughness: ImageBitmap | null;
  metalness: ImageBitmap | null;
  // Grayscale, no alpha channel. null if missing or all white.
  opacity: ImageBitmap | null;
  roughnessScalar: number;
  metalnessScalar: number;
  baseColorHasOwnAlpha: boolean;
  // The texture half of spec/1.x/README.md section 13.1; the caller also checks material.alpha.
  transparent: boolean;
}

interface FabricBundleLocation {
  outerEntry: string;
  internalPrefix: string; // bundle root inside the nested zip
  baseColorRelPath: string; // relative to internalPrefix; "" if none
  normalRelPath: string;
  alphaRelPath: string;
  roughnessRelPath: string;
  roughnessScalar: number;
  metalnessRelPath: string;
  metalnessScalar: number;
}

interface U3mImage {
  path?: string;
}
interface U3mTexture {
  factor?: number;
  image?: U3mImage;
}
interface U3mChannel {
  constant?: number;
  texture?: U3mTexture | null;
}
interface U3mFront {
  basecolor?: U3mChannel;
  normal?: U3mChannel;
  alpha?: U3mChannel;
  roughness?: U3mChannel;
  metalness?: U3mChannel;
}
interface U3mFile {
  material?: { front?: U3mFront };
}

// A textured channel's scalar is texture.factor (a multiplier); only an untextured one uses constant.
function u3mScalarChannel(front: U3mFront, channelName: "roughness" | "metalness", defaultScalar: number): { relPath: string; scalar: number } {
  const channel = front[channelName];
  if (!channel) {
    return { relPath: "", scalar: defaultScalar };
  }
  const relPath = channel.texture?.image?.path ?? "";
  const scalar = relPath ? (channel.texture?.factor ?? defaultScalar) : (channel.constant ?? defaultScalar);
  return { relPath, scalar };
}

// The .u3m is named after its folder: "fabric_infile/X/" -> "X".
function fabricFolderName(internalPrefix: string): string {
  if (internalPrefix.length < 2) {
    return "";
  }
  const folderEnd = internalPrefix.length - 1;
  const folderStart = internalPrefix.lastIndexOf("/", folderEnd - 1);
  const nameStart = folderStart < 0 ? 0 : folderStart + 1;
  return internalPrefix.slice(nameStart, folderEnd);
}

// A bundle may hold several asset.json files; each pairs only with the .u3m in its own folder.
// Identity comes from asset.json: the u3m "id" can disagree with it.
function readBundleManifests(bundleBytes: Uint8Array, outerEntry: string): Array<[string, FabricBundleLocation]> {
  const results: Array<[string, FabricBundleLocation]> = [];
  if (bundleBytes.length === 0) {
    return results;
  }

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bundleBytes, { filter: (entry) => entry.name.endsWith("asset.json") || entry.name.endsWith(".u3m") });
  } catch {
    return results;
  }

  const assetJsonNames = Object.keys(entries).filter((name) => name.endsWith("asset.json"));

  for (const assetJsonName of assetJsonNames) {
    const internalPrefix = assetJsonName.slice(0, assetJsonName.length - "asset.json".length);
    const folderName = fabricFolderName(internalPrefix);
    if (!folderName) {
      continue;
    }

    let assetUuid: ZlsUuid;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(entries[assetJsonName])) as { uuid?: string };
      if (!parsed.uuid) {
        continue;
      }
      assetUuid = zlsUuidFromJson(parsed.uuid);
    } catch {
      continue;
    }

    const u3mBytes = entries[internalPrefix + folderName + ".u3m"];
    if (!u3mBytes) {
      continue;
    }

    let baseColorRelPath: string;
    let normalRelPath: string;
    let alphaRelPath: string;
    let roughnessRelPath: string;
    let roughnessScalar: number;
    let metalnessRelPath: string;
    let metalnessScalar: number;
    try {
      const u3m = JSON.parse(new TextDecoder().decode(u3mBytes)) as U3mFile;
      const front = u3m.material?.front;
      if (!front) {
        continue;
      }
      baseColorRelPath = front.basecolor?.texture?.image?.path ?? "";
      normalRelPath = front.normal?.texture?.image?.path ?? "";
      alphaRelPath = front.alpha?.texture?.image?.path ?? "";
      ({ relPath: roughnessRelPath, scalar: roughnessScalar } = u3mScalarChannel(front, "roughness", 1));
      ({ relPath: metalnessRelPath, scalar: metalnessScalar } = u3mScalarChannel(front, "metalness", 0));
    } catch {
      continue;
    }

    results.push([zlsUuidKey(assetUuid), { outerEntry, internalPrefix, baseColorRelPath, normalRelPath, alphaRelPath, roughnessRelPath, roughnessScalar, metalnessRelPath, metalnessScalar }]);
  }

  return results;
}

function buildFabricIndex(file: ZlsFile): Map<string, FabricBundleLocation> {
  const index = new Map<string, FabricBundleLocation>();

  for (const entryName of zlsListEntries(file)) {
    if (!FABRIC_PREFIXES.some((prefix) => entryName.startsWith(prefix))) {
      continue;
    }

    try {
      for (const [uuidKey, location] of readBundleManifests(zlsReadEntry(file, entryName), entryName)) {
        // "Copy (1)" folders share the original's uuid; keep the first.
        if (!index.has(uuidKey)) {
          index.set(uuidKey, location);
        }
      }
    } catch {
      // skip a corrupt bundle
    }
  }

  return index;
}

// Case-insensitive: u3m paths and zip entry names were seen to differ in case.
function readTextureBytes(file: ZlsFile, location: FabricBundleLocation): { baseColor: Uint8Array | null; normal: Uint8Array | null; alpha: Uint8Array | null; roughness: Uint8Array | null; metalness: Uint8Array | null } {
  const baseColorPath = location.baseColorRelPath ? location.internalPrefix + location.baseColorRelPath : "";
  const normalPath = location.normalRelPath ? location.internalPrefix + location.normalRelPath : "";
  const alphaPath = location.alphaRelPath ? location.internalPrefix + location.alphaRelPath : "";
  const roughnessPath = location.roughnessRelPath ? location.internalPrefix + location.roughnessRelPath : "";
  const metalnessPath = location.metalnessRelPath ? location.internalPrefix + location.metalnessRelPath : "";
  if (!baseColorPath && !normalPath && !alphaPath && !roughnessPath && !metalnessPath) {
    return { baseColor: null, normal: null, alpha: null, roughness: null, metalness: null };
  }

  const baseColorLower = baseColorPath.toLowerCase();
  const normalLower = normalPath.toLowerCase();
  const alphaLower = alphaPath.toLowerCase();
  const roughnessLower = roughnessPath.toLowerCase();
  const metalnessLower = metalnessPath.toLowerCase();

  let entries: Record<string, Uint8Array>;
  try {
    const bundleBytes = zlsReadEntry(file, location.outerEntry);
    entries = unzipSync(bundleBytes, {
      filter: (entry) => {
        const lower = entry.name.toLowerCase();
        return lower === baseColorLower || lower === normalLower || lower === alphaLower || lower === roughnessLower || lower === metalnessLower;
      },
    });
  } catch {
    return { baseColor: null, normal: null, alpha: null, roughness: null, metalness: null };
  }

  let baseColor: Uint8Array | null = null;
  let normal: Uint8Array | null = null;
  let alpha: Uint8Array | null = null;
  let roughness: Uint8Array | null = null;
  let metalness: Uint8Array | null = null;
  for (const [name, bytes] of Object.entries(entries)) {
    const lower = name.toLowerCase();
    if (baseColorPath && lower === baseColorLower) {
      baseColor = bytes;
    }
    if (normalPath && lower === normalLower) {
      normal = bytes;
    }
    if (alphaPath && lower === alphaLower) {
      alpha = bytes;
    }
    if (roughnessPath && lower === roughnessLower) {
      roughness = bytes;
    }
    if (metalnessPath && lower === metalnessLower) {
      metalness = bytes;
    }
  }

  return { baseColor, normal, alpha, roughness, metalness };
}

// From the PNG IHDR or the first JPEG SOF0/SOF2, so the downscale size is known before decoding.
function readImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length > 24) {
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
  }

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        return { height: view.getUint16(offset + 5, false), width: view.getUint16(offset + 7, false) };
      }
      offset += 2 + view.getUint16(offset + 2, false);
    }
  }

  return null;
}

export async function decodeImage(bytes: Uint8Array | null): Promise<ImageBitmap | null> {
  if (!bytes || bytes.length === 0) {
    return null;
  }

  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const blob = new Blob([bytes as BlobPart], { type: isPng ? "image/png" : "image/jpeg" });
  const dimensions = readImageDimensions(bytes);

  try {
    const scale = dimensions ? Math.min(1, MAX_TEXTURE_SIZE / Math.max(dimensions.width, dimensions.height)) : 1;
    if (dimensions && scale < 1) {
      return await createImageBitmap(blob, { resizeWidth: Math.round(dimensions.width * scale), resizeHeight: Math.round(dimensions.height * scale), resizeQuality: "medium" });
    }
    return await createImageBitmap(blob);
  } catch {
    // skip a corrupt image
    return null;
  }
}

function readPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2d context unavailable");
  }
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

// spec/1.x/README.md section 13.1
function hasAnyTransparentPixel(bitmap: ImageBitmap): boolean {
  try {
    const data = readPixels(bitmap);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 255) {
        return true;
      }
    }
  } catch {
    // treat as opaque
  }
  return false;
}

// spec/1.x/README.md section 13.1. z-weave's own scan steps 1 byte per pixel by mistake; this
// checks every channel of every pixel instead.
function hasAnyNonWhitePixel(bitmap: ImageBitmap): boolean {
  const WHITE_THRESHOLD = 252;
  try {
    const data = readPixels(bitmap);
    for (let i = 0; i < data.length; i++) {
      if (i % 4 === 3) {
        continue; // skip alpha
      }
      if (data[i] < WHITE_THRESHOLD) {
        return true;
      }
    }
  } catch {
    // treat as all white
  }
  return false;
}

// Keyed by assetUuid: many materials share one fabric.
export async function zlsLoadTextureImages(file: ZlsFile, materials: Map<string, ZlsMaterial>): Promise<Map<string, ZlsTextureImages>> {
  const wanted = new Map<string, ZlsMaterial>();
  for (const material of materials.values()) {
    if (zlsUuidIsNull(material.textureAssetUuid)) {
      continue;
    }
    const assetKey = zlsUuidKey(material.textureAssetUuid);
    if (!wanted.has(assetKey)) {
      wanted.set(assetKey, material);
    }
  }

  const loaded = new Map<string, ZlsTextureImages>();
  if (wanted.size === 0) {
    return loaded;
  }

  const index = buildFabricIndex(file);

  for (const assetKey of wanted.keys()) {
    const location = index.get(assetKey);
    const bytes = location ? readTextureBytes(file, location) : { baseColor: null, normal: null, alpha: null, roughness: null, metalness: null };
    const [baseColor, normal, rawOpacity, roughness, metalness] = await Promise.all([decodeImage(bytes.baseColor), decodeImage(bytes.normal), decodeImage(bytes.alpha), decodeImage(bytes.roughness), decodeImage(bytes.metalness)]);

    const baseColorHasOwnAlpha = baseColor ? hasAnyTransparentPixel(baseColor) : false;
    const opacityIsMeaningful = rawOpacity ? hasAnyNonWhitePixel(rawOpacity) : false;
    if (rawOpacity && !opacityIsMeaningful) {
      rawOpacity.close();
    }

    loaded.set(assetKey, {
      baseColor,
      normal,
      opacity: opacityIsMeaningful ? rawOpacity : null,
      roughness,
      metalness,
      roughnessScalar: location?.roughnessScalar ?? 1,
      metalnessScalar: location?.metalnessScalar ?? 0,
      baseColorHasOwnAlpha,
      transparent: baseColorHasOwnAlpha || opacityIsMeaningful,
    });
  }

  return loaded;
}
