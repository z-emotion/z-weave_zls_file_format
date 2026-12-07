import { applyRigidTransform, buildDedupedMesh, fitHeadTransform, keepLargestConnectedComponent } from "./geometry";
import type { ZlsAvatarAsset } from "./avatarAsset";
import { zlsReadAvatarAsset } from "./avatarAsset";
import { decodeImage } from "./textureAsset";
import { zlsUuidIsNull, zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import type { ZlsAvatarMesh } from "./simWorldMesh";

// One renderable piece of an avatar -- a real body-part submesh with its own UVs and (maybe) a
// decoded diffuse texture, a rigid eye component (eyeball/cornea/pupil/eyelashes, positioned by a
// single fitted head transform, see fitHeadTransform), or the single flat-colored whole-body
// fallback mesh used when no real submesh could be built at all.
export type ZlsResolvedAvatarPart =
  | { kind: "textured"; name: string; positions: Float32Array; indices: Int32Array; uvs: Float32Array; baseColorTexture: ImageBitmap | null }
  | { kind: "rigid"; name: string; positions: Float32Array; indices: Int32Array; uvs: Float32Array; baseColorTexture: ImageBitmap | null; baseColorFactor: [number, number, number, number]; alphaMode: "OPAQUE" | "BLEND"; roughness: number; metallic: number }
  | { kind: "flat"; name: string; positions: Float32Array; indices: Int32Array; baseColorFactor: [number, number, number, number] };

interface EyeMaterialRecipe {
  baseColorFactor: [number, number, number, number];
  alphaMode: "OPAQUE" | "BLEND";
  roughness: number;
  metallic: number;
}

// Ports ZlsGltfExport.cpp's GetEyeMaterialRecipe -- mirrors ztDesignZeta::GetBodySubMaterials
// (Zest/design/ztDesignZeta.cpp) exactly: the eyeball gets its real diffuse texture at full opacity
// (baseColorFactor left at {1,1,1,1} so the texture shows unmodified); the pupil is flat opaque
// black; the cornea and eyelashes are both alpha-blended at 0.5. `metallic` is 0 across every part --
// skin/eye materials are never metallic. `roughness` is the one real per-part value the source sets
// explicitly: cornea is 0.01 (near-mirror glossy) -- other parts fall back to the body's own
// roughness since the source doesn't set anything more specific for them.
function getEyeMaterialRecipe(partName: string, bodyRoughness: number): EyeMaterialRecipe {
  if (partName.includes("pupil")) {
    return { baseColorFactor: [0, 0, 0, 1], alphaMode: "OPAQUE", roughness: bodyRoughness, metallic: 0 };
  }
  if (partName.includes("cornea")) {
    return { baseColorFactor: [0, 0, 0, 0.5], alphaMode: "BLEND", roughness: 0.01, metallic: 0 };
  }
  if (partName.includes("eyelashes")) {
    return { baseColorFactor: [1, 1, 1, 0.5], alphaMode: "BLEND", roughness: bodyRoughness, metallic: 0 };
  }
  return { baseColorFactor: [1, 1, 1, 1], alphaMode: "OPAQUE", roughness: bodyRoughness, metallic: 0 }; // eyeball
}

export interface ZlsResolvedAvatar {
  uuid: ZlsUuid;
  roughness: number;
  metallic: boolean;
  parts: ZlsResolvedAvatarPart[];
}

// Ports ZlsGltfExport.cpp's avatar export loop: try the avatar's own real body mesh/UVs/textures
// first (avatarAsset.ts), deduplicating each submesh's (pointIndex, texcoordIndex) pairs against the
// avatar's own posed positions (geometry.ts's buildDedupedMesh, which mirrors BuildDedupedMesh
// exactly); then, if the body resolved, add its eye components (eyeball/cornea/pupil/eyelashes),
// positioned by a single rigid transform fitted from the face submesh's rest-vs-posed correspondence
// (geometry.ts's fitHeadTransform/applyRigidTransform, mirroring FitHeadTransform/
// ApplyRigidTransform); fall back to one flat-colored whole-body mesh (the avatar's raw, unmapped
// simWorldData positions/indices) only if zero submeshes were successfully built.
//
// Fully decoded before returning, matching this project's established blocking-load convention
// (zlsLoadTextureImages) -- nothing renders half-textured, and no live Babylon material is ever
// mutated after the fact.
export async function zlsLoadAvatarMeshes(file: ZlsFile, avatars: ZlsAvatarMesh[]): Promise<ZlsResolvedAvatar[]> {
  const resolved: ZlsResolvedAvatar[] = [];

  for (const avatar of avatars) {
    if (avatar.positions.length === 0 || avatar.indices.length === 0) {
      continue;
    }

    let asset: ZlsAvatarAsset = { submeshes: [], bodyRestPositions: new Float32Array(0), rigidParts: [] };
    if (!zlsUuidIsNull(avatar.assetUuid)) {
      asset = zlsReadAvatarAsset(file, avatar.assetUuid);
    }

    const parts: ZlsResolvedAvatarPart[] = [];
    let faceSubmesh: ZlsAvatarAsset["submeshes"][number] | undefined;
    for (const submesh of asset.submeshes) {
      const isFaceSubmesh = submesh.uvSetName.includes("face");
      if (isFaceSubmesh) {
        faceSubmesh = submesh;
      }

      // Only the face submesh gets its disconnected-island (eyelid) filter applied -- see
      // keepLargestConnectedComponent's doc comment; body/leg/arm submeshes have no such quirk.
      const { pointIndices, texcoordIndices } = isFaceSubmesh ? keepLargestConnectedComponent(submesh.pointIndices, submesh.texcoordIndices) : submesh;

      const built = buildDedupedMesh(pointIndices, texcoordIndices, submesh.texcoords, avatar.positions);
      if (!built) {
        continue; // mesh.zmesh's point order didn't line up with this file's simWorldData -- skip
      }

      const baseColorTexture = await decodeImage(submesh.textureImageBytes);
      parts.push({ kind: "textured", name: submesh.uvSetName, positions: built.positions, indices: built.indices, uvs: built.uvs, baseColorTexture });
    }

    // Eye components are positioned via a single rigid transform fitted from the body's own face
    // submesh (rest vs. posed correspondence) -- only attempted when the textured body path above
    // actually succeeded, since that's what supplies both the face correspondence and the
    // confirmation that this file's point-order assumption holds.
    if (parts.length > 0 && faceSubmesh) {
      const headTransform = fitHeadTransform(faceSubmesh.pointIndices, asset.bodyRestPositions, avatar.positions);
      if (headTransform) {
        for (const part of asset.rigidParts) {
          const posedPositions = applyRigidTransform(headTransform, part.restPositions);
          const built = buildDedupedMesh(part.pointIndices, part.texcoordIndices, part.texcoords, posedPositions);
          if (!built) {
            continue;
          }

          const recipe = getEyeMaterialRecipe(part.name, avatar.roughness);
          const baseColorTexture = await decodeImage(part.textureImageBytes);
          parts.push({
            kind: "rigid",
            name: part.name,
            positions: built.positions,
            indices: built.indices,
            uvs: built.uvs,
            baseColorTexture,
            baseColorFactor: recipe.baseColorFactor,
            alphaMode: recipe.alphaMode,
            roughness: recipe.roughness,
            metallic: recipe.metallic,
          });
        }
      }
    }

    if (parts.length === 0) {
      parts.push({ kind: "flat", name: `avatar:${zlsUuidKey(avatar.uuid)}`, positions: avatar.positions, indices: avatar.indices, baseColorFactor: avatar.baseColorFactor });
    }

    resolved.push({ uuid: avatar.uuid, roughness: avatar.roughness, metallic: avatar.metallic, parts });
  }

  return resolved;
}
