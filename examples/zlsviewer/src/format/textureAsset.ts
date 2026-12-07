import { unzipSync } from "fflate";
import { zlsUuidFromJson, zlsUuidIsNull, zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsListEntries, zlsReadEntry } from "./zlsFile";
import type { ZlsMaterial } from "./material";

// FORMAT.md section 8 documents three of these (Zest/scene/ztAssetManager.cpp's GetFabricRoot);
// `fabric_preset/` is a fourth, found empirically -- it's where the built-in "Default" fabric lives
// in several real samples, and isn't reachable by trying only the documented three.
const FABRIC_PREFIXES = ["fabric_custom/", "fabric_infile/", "fabric/", "fabric_preset/"];

// Fabric textures in real files reach 7221x3197 (23 megapixels, ~92 MB as RGBA). Decoding at that
// size is pure waste for a viewport, so images are downsampled during decode. Aspect ratio is
// preserved -- unlike the headless exporter's --max-texture-size, which clamps each dimension
// independently to match Z-Weave's own export option, this is only a rendering budget.
const MAX_TEXTURE_SIZE = 2048;

export interface ZlsTextureImages {
  baseColor: ImageBitmap | null;
  normal: ImageBitmap | null;
  roughness: ImageBitmap | null;
  metalness: ImageBitmap | null;
  // A separate opacity/alpha map (u3m's own "alpha" channel) -- only set (non-null) if it's present
  // AND "meaningful" (see hasAnyNonWhitePixel's doc comment); an all-white map means "fully opaque
  // everywhere" and is dropped rather than wired up as a wasted extra texture sample. Meant for
  // Babylon's PBRMaterial.opacityTexture with getAlphaFromRGB -- these maps are grayscale luminance
  // images (no real alpha channel of their own), the same convention Z-Weave's own CompositeAlphaMap
  // reads them by (ZlsGltfExport.cpp).
  opacity: ImageBitmap | null;
  // Babylon's PBRMaterial.roughness/metallic each double as a multiplier on their own texture's
  // samples when one is present (matching Z-Weave's own u3m: `<channel>.texture.factor`), and as the
  // flat value when there's no texture (`<channel>.constant`) -- so these two numbers are exactly
  // what those two properties want either way. Default to fully rough (1) and non-metallic (0) if the
  // fabric's u3m has no data for a channel at all, since nearly every real fabric this viewer shows is
  // a matte, non-metallic surface.
  roughnessScalar: number;
  metalnessScalar: number;
  // True if baseColor's own alpha channel has at least one non-opaque pixel (see
  // hasAnyTransparentPixel) -- needed at the call site to decide whether the base color texture's OWN
  // alpha should drive transparency (Texture.hasAlpha + PBRMaterial.useAlphaFromAlbedoTexture), as
  // opposed to a separate opacity map.
  baseColorHasOwnAlpha: boolean;
  // Ports ZlsGltfExport.cpp's ResolveAlpha (the texture half only -- the material's own `alpha`
  // scalar, ZlsMaterial.alpha, is a separate, simpler check the caller applies itself, exactly like
  // CreateMaterial's `transparent = transparent || texIndices.textureIndicatesTransparency`). True if
  // baseColorHasOwnAlpha, or a separate opacity map is present and meaningful.
  transparent: boolean;
}

// Where one fabric bundle's own base color/normal/roughness/metalness images actually live, relative
// to the bundle's own root -- read once from that bundle's own <name>.u3m when the index is built,
// never from scene.zls's separately-cached (and sometimes stale) copy of the same paths.
interface FabricBundleLocation {
  outerEntry: string; // e.g. "fabric_custom/Leather_Pitone_Yellow_Base" -- this bundle's own top-level zip entry
  internalPrefix: string; // e.g. "fabric_infile/Leather_Pitone_Yellow_Base/" -- this bundle's own root inside itself
  baseColorRelPath: string; // relative to internalPrefix; "" if this asset has no base color texture
  normalRelPath: string;
  alphaRelPath: string; // separate opacity map, same "" convention
  roughnessRelPath: string;
  roughnessScalar: number;
  metalnessRelPath: string;
  metalnessScalar: number;
}

interface U3mImage {
  path?: string;
}
interface U3mTexture {
  factor?: number; // only roughness/metalness's own factor is read (plain scalars); basecolor/normal don't need theirs yet
  image?: U3mImage;
}
interface U3mChannel {
  constant?: number; // only roughness/metalness's own constant is read; basecolor's is a {r,g,b} object, not needed here
  texture?: U3mTexture | null;
}
interface U3mFront {
  basecolor?: U3mChannel;
  normal?: U3mChannel;
  alpha?: U3mChannel; // path-only, same shape as basecolor/normal -- no constant/factor scalar
  roughness?: U3mChannel;
  metalness?: U3mChannel;
}
interface U3mFile {
  material?: { front?: U3mFront };
}

// Z-Weave's own convention (matching the real .u3m samples this was verified against): when a
// channel has a texture, its scalar comes from `texture.factor` (a multiplier on the map, not a
// fallback); only a texture-less channel falls back to the flat `constant`. Only usable for
// roughness/metalness, whose constant/factor are plain numbers -- basecolor's are {r,g,b} objects, a
// different shape this project doesn't need to generalize for yet.
function u3mScalarChannel(front: U3mFront, channelName: "roughness" | "metalness", defaultScalar: number): { relPath: string; scalar: number } {
  const channel = front[channelName];
  if (!channel) {
    return { relPath: "", scalar: defaultScalar };
  }
  const relPath = channel.texture?.image?.path ?? "";
  const scalar = relPath ? (channel.texture?.factor ?? defaultScalar) : (channel.constant ?? defaultScalar);
  return { relPath, scalar };
}

// The fabric folder name an asset.json's own path implies -- e.g. "fabric_infile/1x1 Rib Copy (4)/"
// -> "1x1 Rib Copy (4)" -- which is also, by Z-Weave's own naming convention confirmed against real
// samples, the basename (sans extension) of that same fabric's .u3m file. Empty if `internalPrefix`
// doesn't have an enclosing folder to name one after.
function fabricFolderName(internalPrefix: string): string {
  if (internalPrefix.length < 2) {
    return "";
  }
  const folderEnd = internalPrefix.length - 1; // index of the trailing '/'
  const folderStart = internalPrefix.lastIndexOf("/", folderEnd - 1);
  const nameStart = folderStart < 0 ? 0 : folderStart + 1;
  return internalPrefix.slice(nameStart, folderEnd);
}

// Opens one fabric bundle and reads every fabric manifest inside it: in every real sample this
// project has seen, that's exactly one (one asset.json, one <name>.u3m, both directly inside the
// bundle's single top-level folder) -- but nothing in the format actually guarantees a bundle can't
// hold more than one asset.json (e.g. several sub-fabrics bundled together), so every asset.json
// found is treated as its own independent candidate rather than only the first (or, as an earlier
// version of this code did without meaning to, whichever one simply happened to be enumerated last).
//
// Each candidate's identity comes from its own asset.json's uuid (the one Z-Weave's own asset manager
// actually keys bundles by; u3m carries a redundant "id" field too, but the two have been observed to
// disagree, so u3m's is never trusted for identity), and its texture locations come from the .u3m
// file named after its own containing folder -- e.g. "fabric_infile/1x1 Rib Copy (4)/asset.json"
// pairs only with "fabric_infile/1x1 Rib Copy (4)/1x1 Rib Copy (4).u3m", never a same-named file
// sitting in some other candidate's folder. If either half is missing or fails to parse, that whole
// candidate is dropped -- no partial manifest with guessed or empty texture paths.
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
      continue; // malformed asset.json -- ignore this candidate
    }

    const u3mBytes = entries[internalPrefix + folderName + ".u3m"];
    if (!u3mBytes) {
      continue; // asset.json parsed fine, but its own u3m is missing -- ignore this candidate entirely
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
      continue; // u3m exists but doesn't parse -- ignore this candidate entirely
    }

    results.push([zlsUuidKey(assetUuid), { outerEntry, internalPrefix, baseColorRelPath, normalRelPath, alphaRelPath, roughnessRelPath, roughnessScalar, metalnessRelPath, metalnessScalar }]);
  }

  return results;
}

// Indexes every fabric bundle in the file by its own asset.json uuid, in one pass, before resolving
// any material. Deliberately not incremental/per-material: real files were measured to hold only a
// handful of distinct fabric bundles (single digits to low tens), and the outer .zls container is
// stored uncompressed, so reading all of them costs little more than a guess-a-path-then-fall-back
// approach would pay in its own worst case -- except this way every lookup is a plain map lookup,
// with no path-guessing and no per-material scanning.
function buildFabricIndex(file: ZlsFile): Map<string, FabricBundleLocation> {
  const index = new Map<string, FabricBundleLocation>();

  for (const entryName of zlsListEntries(file)) {
    if (!FABRIC_PREFIXES.some((prefix) => entryName.startsWith(prefix))) {
      continue;
    }

    try {
      for (const [uuidKey, location] of readBundleManifests(zlsReadEntry(file, entryName), entryName)) {
        // A duplicated fabric (e.g. a "Copy (1)" folder, confirmed on real files to carry the
        // identical asset.json uuid as its original) is expected to collide here -- keep whichever
        // one was found first and leave the rest alone, which is fine since they're the same fabric
        // by construction.
        if (!index.has(uuidKey)) {
          index.set(uuidKey, location);
        }
      }
    } catch {
      // One corrupt/unreadable fabric entry shouldn't cost every other material its textures.
    }
  }

  return index;
}

// Extracts the actual image bytes for one already-indexed fabric, using the bundle's own u3m-derived
// paths. Matched case-insensitively: on a real preset bundle, the u3m's own recorded path
// ("textures/Default_Base_Color.png") and the actual zip entry ("textures/Default_base_color.png")
// differed only in case -- zip entry names and JS object keys are both case-sensitive, so an
// exact-match lookup silently missed a file the u3m itself pointed at. The `filter` still matters for
// cost: a bundle carries other, sometimes much larger files (alternate resolutions, roughness/AO
// maps, a preview thumbnail) that would otherwise be decompressed for nothing.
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

// Reads pixel dimensions from the file header without decoding any pixels, so an aspect-preserving
// downscale target can be picked before decoding. PNG: IHDR at a fixed offset. JPEG: first SOF0/SOF2.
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

// Exported for avatarAsset.ts's reuse -- avatar body textures are decoded (and size-capped) exactly
// the same way fabric textures are.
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
    // A corrupt or unsupported embedded image shouldn't cost the whole garment its other textures.
    return null;
  }
}

// Reads an ImageBitmap's own pixels back via a throwaway canvas -- the only way to get at them once
// decoded this way. Can legitimately fail (canvas 2D context unavailable, a tainted/unusual bitmap in
// some browser); callers treat that as "no signal" rather than propagating the error.
function readPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2d context unavailable");
  }
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

// Ports ZlsGltfExport.cpp's HasAnyTransparentPixel (zwGltfExporterImpl::IsTransparent) -- true if any
// pixel's alpha channel isn't fully opaque (255). Not a coverage/percentage threshold -- a single
// non-opaque pixel anywhere in the image is enough.
function hasAnyTransparentPixel(bitmap: ImageBitmap): boolean {
  try {
    const data = readPixels(bitmap);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 255) {
        return true;
      }
    }
  } catch {
    // Can't read pixels back -- treat as opaque rather than fail the whole material.
  }
  return false;
}

// Ports ZlsGltfExport.cpp's HasAnyNonWhitePixel (zwGltfExporterImpl's own opacity-map scan, minus its
// known 1-byte-per-pixel misalignment bug -- this checks every channel of every pixel, matching the
// evident *intent* of a real opacity map rather than reproducing that bug). True if any pixel isn't
// essentially pure white (any channel below 252/255, Z-Weave's own near-white tolerance) -- an
// all-white opacity map means "fully opaque everywhere", i.e. not actually meaningful.
function hasAnyNonWhitePixel(bitmap: ImageBitmap): boolean {
  const WHITE_THRESHOLD = 252; // 255 - 3, Z-Weave's own tolerance constant
  try {
    const data = readPixels(bitmap);
    for (let i = 0; i < data.length; i++) {
      if (i % 4 === 3) {
        continue; // alpha channel -- this check is about color/luminance, not opacity
      }
      if (data[i] < WHITE_THRESHOLD) {
        return true;
      }
    }
  } catch {
    // Can't read pixels back -- treat as not meaningful rather than fail the whole material.
  }
  return false;
}

// Loads every distinct fabric texture referenced by `materials`, in one pass, fully decoded before
// returning -- the caller keeps the UI blocked until this resolves, so nothing renders half-textured
// and no live Babylon material is ever mutated after the fact.
//
// Keyed by the fabric's own assetUuid rather than materialUuid: distinct materials routinely point
// at the exact same underlying fabric asset (FORMAT.md section 8), so this decodes each image once
// no matter how many patterns use it.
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
      rawOpacity.close(); // an all-white map -- nothing downstream will ever reference this bitmap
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
