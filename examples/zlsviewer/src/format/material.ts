import { ZLS_NULL_UUID, zlsUuidFromJson } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsSceneObjects } from "./sceneObjects";

// `objects.materials.<uuid>` (spec/1.x/README.md section 6.2).
export interface ZlsMaterial {
  baseColorFactor: [number, number, number];
  // From `alpha`, not basecolor[3], which z-weave ignores.
  alpha: number;
  width: number; // cm
  height: number;
  // Textures are resolved from this uuid only: the texture paths cached in scene.zls can be stale.
  textureAssetUuid: ZlsUuid;
}

const DEFAULT_MATERIAL: ZlsMaterial = {
  baseColorFactor: [1, 0.9, 0.9],
  alpha: 1,
  width: 10,
  height: 10,
  textureAssetUuid: ZLS_NULL_UUID,
};

export function zlsReadMaterial(sceneObjects: ZlsSceneObjects, materialUuid: ZlsUuid): ZlsMaterial {
  const materials = sceneObjects.materials as Record<string, Record<string, unknown>> | undefined;
  const data = materials?.[`${materialUuid.a}/${materialUuid.b}`];
  if (!data) {
    return DEFAULT_MATERIAL;
  }

  const basecolor = Array.isArray(data.basecolor) && data.basecolor.length === 4 ? (data.basecolor as number[]) : null;
  const textures = (data.textures ?? {}) as Record<string, unknown>;
  const assetUuid = typeof textures.assetUuid === "string" ? textures.assetUuid : "";

  return {
    baseColorFactor: basecolor ? [basecolor[0], basecolor[1], basecolor[2]] : DEFAULT_MATERIAL.baseColorFactor,
    alpha: typeof data.alpha === "number" ? data.alpha : DEFAULT_MATERIAL.alpha,
    width: typeof data.width === "number" ? data.width : DEFAULT_MATERIAL.width,
    height: typeof data.height === "number" ? data.height : DEFAULT_MATERIAL.height,
    textureAssetUuid: assetUuid ? zlsUuidFromJson(assetUuid) : ZLS_NULL_UUID,
  };
}
