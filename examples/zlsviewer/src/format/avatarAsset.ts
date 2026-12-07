import { unzipSync } from "fflate";
import { BinaryReader } from "./binaryReader";
import { zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsHasEntry, zlsReadEntry } from "./zlsFile";

// Ports ZlsAvatarAsset.h/.cpp's mesh.zmesh parsing, eye-component reading, and keyword-based texture
// lookup to TypeScript. zpose is still out of scope for this viewer -- posed vertex positions for the
// body come from simWorldData (simWorldMesh.ts), not from here; only the head-region rigid transform
// used to place the eye components is computed in this project (geometry.ts's fitHeadTransform).
export interface ZlsAvatarSubmesh {
  uvSetName: string; // e.g. "man_face_set" -- matched against a body-part keyword by substring
  texcoords: Float32Array; // uv pairs, indexed by texcoordIndices below
  pointIndices: Int32Array; // one per triangle corner -- indexes into the avatar's own posed
  // positions (ZlsAvatarMesh.positions, simWorldMesh.ts) AND into ZlsAvatarAsset.bodyRestPositions
  // below (same point-index space). mesh.zmesh's point order is guaranteed identical to
  // simWorldData's: shaping/posing only ever moves points in place, never adds, removes, or
  // reorders them.
  texcoordIndices: Int32Array; // one per triangle corner -- indexes into texcoords
  textureImageBytes: Uint8Array | null; // raw PNG/JPEG bytes; null if no matching texture was found
}

// A small, effectively-rigid mesh attached near the head (eyeball/cornea/pupil/eyelashes) -- Z-Weave
// positions these via a single world matrix (the head bone's current transform), not per-vertex
// skinning like the body (confirmed by these .zmesh files declaring numBones == 0). That exact matrix
// isn't recoverable from a saved .zls file (it depends on live gaze-target state, never serialized)
// -- see geometry.ts's fitRigidTransform for how this project approximates it instead, by fitting a
// rigid rotation+translation from the body's own "face" submesh (rest positions here, posed positions
// from simWorldData).
export interface ZlsAvatarRigidPart {
  name: string; // "eyeball_l"/"eyeball_r", "cornea_l"/"cornea_r", "pupil_l"/"pupil_r",
  // "eyelashes_l"/"eyelashes_r" -- matches the file it was read from. avatarMesh.ts dispatches its
  // material recipe off this name, mirroring Z-Weave's own per-part recipe
  // (ztDesignZeta::GetBodySubMaterials): eyeball opaque+textured, pupil flat opaque black, cornea and
  // eyelashes both alpha-blended.
  restPositions: Float32Array; // xyz triples, in this component's own local rest space -- the SAME
  // space as ZlsAvatarAsset.bodyRestPositions, so the one fitted rigid transform applies to both directly.
  texcoords: Float32Array; // uv pairs, indexed by texcoordIndices below
  pointIndices: Int32Array; // one per triangle corner -- indexes into restPositions
  texcoordIndices: Int32Array; // one per triangle corner -- indexes into texcoords
  textureImageBytes: Uint8Array | null; // empty for untextured parts (pupil, cornea)
}

export interface ZlsAvatarAsset {
  submeshes: ZlsAvatarSubmesh[]; // empty if the asset bundle wasn't found or didn't parse

  // The body mesh's own rest-pose positions (xyz triples), in the exact same point-index space as
  // `submeshes`' pointIndices and simWorldData's already-posed positions -- needed to fit the rigid
  // head transform applied to `rigidParts` below. Empty if `submeshes` is (nothing to fit a transform from).
  bodyRestPositions: Float32Array;

  rigidParts: ZlsAvatarRigidPart[]; // eyeball/cornea/pupil/eyelashes x2 -- empty if the asset bundle has none
}

const BODY_PART_KEYWORDS = ["face", "body", "leg", "arm"];

// Fixed file layout inside the asset bundle (Z-Weave's own convention, same idea as "mesh.zmesh"
// itself being a hardcoded name) -- confirmed against real samples across two different body-type
// libraries ("man" and "woman").
const EYE_PARTS: { entryPath: string; name: string }[] = [
  { entryPath: "eye/eyeball_l.zmesh", name: "eyeball_l" },
  { entryPath: "eye/eyeball_r.zmesh", name: "eyeball_r" },
  { entryPath: "eye/cornea_l.zmesh", name: "cornea_l" },
  { entryPath: "eye/cornea_r.zmesh", name: "cornea_r" },
  { entryPath: "eye/pupil_l.zmesh", name: "pupil_l" },
  { entryPath: "eye/pupil_r.zmesh", name: "pupil_r" },
  { entryPath: "eye/eyelashes_l.zmesh", name: "eyelashes_l" },
  { entryPath: "eye/eyelashes_r.zmesh", name: "eyelashes_r" },
];

// Mirrors Z-Weave's own ztBaseMesh::GetSubMeshIndexByUVSetName: matches a uv-set name against a
// body-part keyword by loose substring containment, not exact equality.
function bodyPartKeyword(uvSetName: string): string | null {
  const lower = uvSetName.toLowerCase();
  return BODY_PART_KEYWORDS.find((keyword) => lower.includes(keyword)) ?? null;
}

function findTexture(entries: Record<string, Uint8Array>, requiredSubstrings: string[]): Uint8Array | null {
  for (const [name, bytes] of Object.entries(entries)) {
    const lower = name.toLowerCase();
    if (!lower.startsWith("texture/")) {
      continue;
    }
    if (requiredSubstrings.every((needle) => lower.includes(needle))) {
      return bytes;
    }
  }
  return null;
}

interface ParsedZMesh {
  restPositions: Float32Array; // xyz triples, this file's own rest-pose skin points
  submeshes: ZlsAvatarSubmesh[]; // 4 for the body, 1 for an eye component
}

// mesh.zmesh's raw fwrite(&struct, ...)-style binary layout (ztSkinnedMesh::Load) -- unlike
// simWorldData/drapingItemHeader (explicit field-by-field writers with no implicit padding), this
// format is a straight struct dump, so its fixed-size records carry ordinary C struct alignment
// padding (see the 2-byte skip after the 50-byte name field below). See FORMAT.md section 10 /
// ZlsAvatarAsset.cpp for the full byte-for-byte trace this was verified against. The eye component
// files (eye/eyeball_l.zmesh etc.) use the exact same format with numSubmeshes == 1 and numBones == 0.
function parseMeshZMesh(bytes: Uint8Array): ParsedZMesh {
  const r = new BinaryReader(bytes);

  r.readInt32(); // version -- 1 in every sample seen
  const numInfluenceBones = r.readInt32(); // 9 (kMaxNumInfluences)
  const numVertices = r.readInt32();
  const numNormals = r.readInt32(); // == numVertices in practice
  const numSubmeshes = r.readInt32(); // 4 for the body (one per body part), 1 for an eye component
  r.readInt32(); // numBones -- bone records aren't read, see below

  // Skin points: pos[3] (12B) + numInfluenceBones * {int32 boneIndex; float weight} (8B each) --
  // bone weights themselves aren't read (this project sources posed positions from simWorldData for
  // the body, and from a single fitted rigid transform for eye components, rather than performing
  // skinning itself).
  const restPositions = new Float32Array(numVertices * 3);
  for (let i = 0; i < numVertices; i++) {
    restPositions[i * 3] = r.readFloat32();
    restPositions[i * 3 + 1] = r.readFloat32();
    restPositions[i * 3 + 2] = r.readFloat32();
    r.skip(numInfluenceBones * 8);
  }

  r.skip(numNormals * 12); // float[3] normals -- recomputed per mesh instead

  const submeshes: ZlsAvatarSubmesh[] = [];
  for (let s = 0; s < numSubmeshes; s++) {
    const rawName = r.readUtf8String(50);
    const nullIdx = rawName.indexOf("\0");
    const uvSetName = nullIdx >= 0 ? rawName.slice(0, nullIdx) : rawName;
    r.skip(2); // struct alignment padding after the 50-byte (non-4-aligned) name field

    const numUVs = r.readInt32();
    const numIndices = r.readInt32(); // corner count, i.e. triangleCount * 3

    const texcoords = new Float32Array(numUVs * 2);
    for (let i = 0; i < numUVs; i++) {
      const u = r.readFloat32();
      const v = r.readFloat32();
      texcoords[i * 2] = u;
      // mesh.zmesh's v is bottom-left-origin (OpenGL-style); this project's glTF-style/canvas
      // texture convention is top-left-origin, so it's flipped here -- matching
      // ZlsAvatarAsset.cpp's ParseMeshZMesh (verified there against real vertex-height/v
      // correlation).
      texcoords[i * 2 + 1] = 1 - v;
    }

    const pointIndices = new Int32Array(numIndices);
    const texcoordIndices = new Int32Array(numIndices);
    for (let i = 0; i < numIndices; i++) {
      pointIndices[i] = r.readInt32();
      r.readInt32(); // normalIndex -- unused, normals are recomputed from final positions
      texcoordIndices[i] = r.readInt32();
    }

    submeshes.push({ uvSetName, texcoords, pointIndices, texcoordIndices, textureImageBytes: null });
  }

  // Bone records follow the body's own submeshes (parentId/rot/pos/scale/name, 94+2 bytes each) --
  // not read; eye components have numBones == 0, nothing to skip. Posing is already baked into
  // simWorldData's positions, and this project doesn't skin anything itself.
  return { restPositions, submeshes };
}

const EMPTY_ASSET: ZlsAvatarAsset = { submeshes: [], bodyRestPositions: new Float32Array(0), rigidParts: [] };

// Reads a Zeta avatar's base body mesh topology/UVs/rest-positions, its eye components, and their
// per-region textures from the nested advance_avatar_custom/<assetUuid> zip-within-zip bundle
// (assetUuid = scene.zls objects.mannequins.<uuid>.assetUuid). Returns an empty result (not an error)
// if the bundle isn't present -- an older file, or an avatar whose asset isn't stored this way --
// callers should fall back to a flat-colored single mesh (ZlsAvatarMesh.baseColorFactor,
// simWorldMesh.ts) instead of treating this as fatal.
export function zlsReadAvatarAsset(file: ZlsFile, assetUuid: ZlsUuid): ZlsAvatarAsset {
  const outerEntry = `advance_avatar_custom/${zlsUuidKey(assetUuid)}`;
  if (!zlsHasEntry(file, outerEntry)) {
    return EMPTY_ASSET;
  }

  const bundleBytes = zlsReadEntry(file, outerEntry);

  let meshEntries: Record<string, Uint8Array>;
  try {
    meshEntries = unzipSync(bundleBytes, { filter: (entry) => entry.name === "mesh.zmesh" || EYE_PARTS.some((p) => p.entryPath === entry.name) });
  } catch {
    return EMPTY_ASSET;
  }

  const meshBytes = meshEntries["mesh.zmesh"];
  if (!meshBytes) {
    return EMPTY_ASSET;
  }

  let submeshes: ZlsAvatarSubmesh[];
  let bodyRestPositions: Float32Array;
  try {
    const parsed = parseMeshZMesh(meshBytes);
    submeshes = parsed.submeshes;
    bodyRestPositions = parsed.restPositions;
  } catch {
    return EMPTY_ASSET; // unexpected mesh.zmesh layout -- not fatal, caller falls back
  }

  // Eye components are only useful alongside a resolved body (fitHeadTransform needs the body's
  // rest/posed correspondence) -- skip them entirely if that failed.
  const rigidParts: ZlsAvatarRigidPart[] = [];
  if (submeshes.length > 0) {
    for (const def of EYE_PARTS) {
      const bytes = meshEntries[def.entryPath];
      if (!bytes) {
        continue;
      }
      try {
        const parsed = parseMeshZMesh(bytes);
        const submesh = parsed.submeshes[0];
        if (!submesh) {
          continue;
        }
        rigidParts.push({
          name: def.name,
          restPositions: parsed.restPositions,
          texcoords: submesh.texcoords,
          pointIndices: submesh.pointIndices,
          texcoordIndices: submesh.texcoordIndices,
          textureImageBytes: null,
        });
      } catch {
        // Unexpected file layout -- skip this one component rather than fail the whole avatar.
      }
    }
  }

  // Each body-part submesh needs the one texture/ entry whose path contains both its own keyword
  // ("face"/"body"/"leg"/"arm", from uvSetName) and "dif"; the eyeball needs "eye"+"dif", the
  // eyelashes need "eyelash"+"alp" (an alpha mask) -- decompressed in a second, filtered pass so
  // unrelated bundle contents (alt resolutions, other maps, a preview thumbnail) aren't touched.
  const neededKeywords = submeshes.map((s) => bodyPartKeyword(s.uvSetName)).filter((k): k is string => k !== null);
  const hasEyeball = rigidParts.some((p) => p.name.includes("eyeball"));
  const hasEyelashes = rigidParts.some((p) => p.name.includes("eyelashes"));

  let textureEntries: Record<string, Uint8Array> = {};
  if (neededKeywords.length > 0 || hasEyeball || hasEyelashes) {
    try {
      textureEntries = unzipSync(bundleBytes, {
        filter: (entry) => {
          const lower = entry.name.toLowerCase();
          if (!lower.startsWith("texture/")) {
            return false;
          }
          if (lower.includes("dif") && neededKeywords.some((keyword) => lower.includes(keyword))) {
            return true;
          }
          if (hasEyeball && lower.includes("eye") && lower.includes("dif")) {
            return true;
          }
          if (hasEyelashes && lower.includes("eyelash") && lower.includes("alp")) {
            return true;
          }
          return false;
        },
      });
    } catch {
      // Fall through with no textures resolved -- not fatal, caller falls back to flat color.
    }
  }

  for (const submesh of submeshes) {
    const keyword = bodyPartKeyword(submesh.uvSetName);
    submesh.textureImageBytes = keyword ? findTexture(textureEntries, [keyword, "dif"]) : null;
  }

  for (const part of rigidParts) {
    if (part.name.includes("eyeball")) {
      part.textureImageBytes = findTexture(textureEntries, ["eye", "dif"]);
    } else if (part.name.includes("eyelashes")) {
      part.textureImageBytes = findTexture(textureEntries, ["eyelash", "alp"]);
    }
    // pupil/cornea: no texture -- flat materials, see ZlsAvatarRigidPart's doc comment.
  }

  return { submeshes, bodyRestPositions, rigidParts };
}
