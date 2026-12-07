import { unzipSync } from "fflate";
import { BinaryReader } from "./binaryReader";
import { zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsHasEntry, zlsReadEntry } from "./zlsFile";

export interface ZlsAvatarSubmesh {
  uvSetName: string;
  texcoords: Float32Array;
  // Same index space as both bodyRestPositions and the posed simWorldData positions.
  pointIndices: Int32Array;
  texcoordIndices: Int32Array;
  textureImageBytes: Uint8Array | null;
}

export interface ZlsAvatarRigidPart {
  name: string;
  restPositions: Float32Array; // same space as bodyRestPositions
  texcoords: Float32Array;
  pointIndices: Int32Array;
  texcoordIndices: Int32Array;
  textureImageBytes: Uint8Array | null;
}

export interface ZlsAvatarAsset {
  submeshes: ZlsAvatarSubmesh[];
  bodyRestPositions: Float32Array;
  rigidParts: ZlsAvatarRigidPart[];
}

const BODY_PART_KEYWORDS = ["face", "body", "leg", "arm"];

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
  restPositions: Float32Array;
  submeshes: ZlsAvatarSubmesh[];
}

// spec/1.x/README.md section 10. A raw struct dump, so unlike the other records it has padding.
function parseMeshZMesh(bytes: Uint8Array): ParsedZMesh {
  const r = new BinaryReader(bytes);

  r.readInt32(); // version
  const numInfluenceBones = r.readInt32();
  const numVertices = r.readInt32();
  const numNormals = r.readInt32();
  const numSubmeshes = r.readInt32();
  r.readInt32(); // numBones

  const restPositions = new Float32Array(numVertices * 3);
  for (let i = 0; i < numVertices; i++) {
    restPositions[i * 3] = r.readFloat32();
    restPositions[i * 3 + 1] = r.readFloat32();
    restPositions[i * 3 + 2] = r.readFloat32();
    r.skip(numInfluenceBones * 8);
  }

  r.skip(numNormals * 12);

  const submeshes: ZlsAvatarSubmesh[] = [];
  for (let s = 0; s < numSubmeshes; s++) {
    const rawName = r.readUtf8String(50);
    const nullIdx = rawName.indexOf("\0");
    const uvSetName = nullIdx >= 0 ? rawName.slice(0, nullIdx) : rawName;
    r.skip(2); // padding

    const numUVs = r.readInt32();
    const numIndices = r.readInt32();

    const texcoords = new Float32Array(numUVs * 2);
    for (let i = 0; i < numUVs; i++) {
      const u = r.readFloat32();
      const v = r.readFloat32();
      texcoords[i * 2] = u;
      // mesh.zmesh uses a bottom-left origin.
      texcoords[i * 2 + 1] = 1 - v;
    }

    const pointIndices = new Int32Array(numIndices);
    const texcoordIndices = new Int32Array(numIndices);
    for (let i = 0; i < numIndices; i++) {
      pointIndices[i] = r.readInt32();
      r.readInt32(); // normalIndex
      texcoordIndices[i] = r.readInt32();
    }

    submeshes.push({ uvSetName, texcoords, pointIndices, texcoordIndices, textureImageBytes: null });
  }

  return { restPositions, submeshes };
}

const EMPTY_ASSET: ZlsAvatarAsset = { submeshes: [], bodyRestPositions: new Float32Array(0), rigidParts: [] };

// spec/1.x/README.md section 9. Returns an empty asset, not an error, if the bundle is missing.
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
    return EMPTY_ASSET;
  }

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
        // skip this part
      }
    }
  }

  // The bundle can be hundreds of MB: decompress only the textures we need.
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
      // render without textures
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
  }

  return { submeshes, bodyRestPositions, rigidParts };
}
