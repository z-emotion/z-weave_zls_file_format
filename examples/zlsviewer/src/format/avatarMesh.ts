import { applyRigidTransform, buildDedupedMesh, fitHeadTransform, keepLargestConnectedComponent } from "./geometry";
import type { ZlsAvatarAsset } from "./avatarAsset";
import { zlsReadAvatarAsset } from "./avatarAsset";
import { decodeImage } from "./textureAsset";
import { zlsUuidIsNull, zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import type { ZlsAvatarMesh } from "./simWorldMesh";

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

// spec/1.x/README.md section 13.2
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

      const { pointIndices, texcoordIndices } = isFaceSubmesh ? keepLargestConnectedComponent(submesh.pointIndices, submesh.texcoordIndices) : submesh;

      const built = buildDedupedMesh(pointIndices, texcoordIndices, submesh.texcoords, avatar.positions);
      if (!built) {
        continue; // mesh.zmesh point order doesn't match simWorldData
      }

      const baseColorTexture = await decodeImage(submesh.textureImageBytes);
      parts.push({ kind: "textured", name: submesh.uvSetName, positions: built.positions, indices: built.indices, uvs: built.uvs, baseColorTexture });
    }

    // Eye parts are not in simWorldData; place them with a rigid fit of the face. See spec section 9.1.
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
