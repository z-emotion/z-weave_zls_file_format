import { ZLS_NULL_UUID, zlsUuidFromJson } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsSceneObjects } from "./sceneObjects";

// `objects.materials.<uuid>` (FORMAT.md section 6).
export interface ZlsMaterial {
  baseColorFactor: [number, number, number];
  // objects.materials.<uuid>.alpha -- a designer-set opacity slider, independent of any texture.
  // Ports ZlsMaterial.h's own `alpha` field exactly: sourced from this scalar (Z-Weave's own
  // zwGltfExporterImpl.cpp `materialData->alpha`), NOT basecolor's own 4th/w component (present in
  // scene.zls but never read by Z-Weave's own exporter either). 1.0 (fully opaque) if missing. Below
  // 1.0 alone is enough to make this material translucent, regardless of what any texture looks like
  // -- see Viewport3D.tsx's transparency check, which mirrors ZlsGltfExport.cpp's CreateMaterial.
  alpha: number;
  width: number; // fabric physical tile width, cm -- feeds transformUvs
  height: number;
  // objects.materials.<uuid>.textures.assetUuid -- null (zlsUuidIsNull) if this material has no
  // texture. No basecolor/normal *path* here anymore: scene.zls's own cached copies of those
  // (objects.materials.<uuid>.textures.basecolor/normal) were found to sometimes drift out of sync
  // with where a fabric bundle actually lives and how it's laid out internally (see
  // textureAsset.ts's readBundleManifests). zlsLoadTextureImages resolves entirely from this uuid
  // instead, via each candidate bundle's own asset.json + <name>.u3m -- so those cached paths would
  // just be dead weight here.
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

  // Only rgb -- basecolor's own 4th (alpha) component is intentionally not read, see
  // ZlsMaterial.alpha's own doc comment.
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
