import { useEffect, useRef } from "react";
import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HDRCubeTexture, HemisphericLight, Material, Mesh, MeshBuilder, PBRMaterial, Scene, ShadowGenerator, Texture, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import type { ZlsClothMesh } from "../format/simWorldMesh";
import { computeNormals, splitTrianglesForCreaseAngle, transformUvs } from "../format/geometry";
import type { ZlsMaterial } from "../format/material";
import type { ZlsTextureImages } from "../format/textureAsset";
import type { ZlsResolvedAvatar } from "../format/avatarMesh";
import { zlsUuidIsNull, zlsUuidKey } from "../format/uuid";

// Z-Weave's native units are centimeters (FORMAT.md section 12.4); Babylon has no inherent unit, so
// this just picks meters as the scene's working unit -- same convention the headless glTF exporter
// uses (a root scale of 0.01), so numbers here line up with anything cross-checked against a glTF
// export.
const CM_TO_M = 0.01;

// Babylon keys its loaded-texture cache on the url string (BaseTexture._getFromCache): a second
// texture built with a url it has already seen is handed the FIRST one's pixels and its buffer is
// never looked at. So every texture needs its own url even though a decoded buffer is supplied and
// nothing is ever fetched -- reusing one name made every garment piece render with whichever fabric
// happened to load first. The extension still has to be a real image one, since that is what Babylon
// uses to pick a texture loader.
let textureSerial = 0;

// Anisotropic filtering matters more here than in most scenes: garment UVs tile the fabric image
// many times over a panel (a pleated skirt reaches ~23 repeats across its width), so at normal
// viewing distance each tile covers only a few pixels. With plain trilinear filtering that lands
// deep in the mip chain, where a patterned fabric averages out to a single flat colour -- a tartan
// turns into muddy brown. Sampling anisotropically keeps the weave and the pattern legible.
// `gammaSpace` must be off for roughness/metalness maps (and any other single-channel data texture):
// they're not colour, so sRGB-decoding their raw bytes on sample would skew every value away from
// what the u3m itself encoded. Base color stays gamma-encoded (the default), matching how it's
// authored.
function textureFromBitmap(bitmap: ImageBitmap, label: string, scene: Scene, gammaSpace = true): Texture {
  const texture = new Texture(`${label}-${textureSerial++}.png`, scene, undefined, undefined, undefined, null, null, bitmap, true);
  texture.anisotropicFilteringLevel = 8; // Babylon clamps this to the engine's own maximum
  texture.gammaSpace = gammaSpace;
  return texture;
}

interface Viewport3DProps {
  cloths: ZlsClothMesh[] | null;
  materials: Map<string, ZlsMaterial> | null;
  textures: Map<string, ZlsTextureImages> | null;
  avatars: ZlsResolvedAvatar[] | null;
}

export function Viewport3D({ cloths, materials, textures, avatars }: Viewport3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<Scene | null>(null);
  const rootRef = useRef<TransformNode | null>(null);
  const shadowGeneratorRef = useRef<ShadowGenerator | null>(null);
  // Everything this component created, so the next rebuild disposes exactly what it owns. Textures
  // are tracked separately from materials because several materials share one texture -- disposing
  // via each material would dispose the same texture repeatedly.
  const createdMaterialsRef = useRef<PBRMaterial[]>([]);
  const createdTexturesRef = useRef<(Texture | null)[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const engine = new Engine(canvas, true);
    // Z-Weave's own data (positions, winding) is right-handed Y-up, matching glTF's convention
    // (FORMAT.md section 12.4) -- Babylon defaults to left-handed, so match the data instead of
    // mirroring every mesh.
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0.12, 0.12, 0.13, 1);
    scene.useOrderIndependentTransparency = true;
    sceneRef.current = scene;

    const camera = new ArcRotateCamera("camera", Math.PI / 2, Math.PI / 2.3, 2.2, new Vector3(0, 0.9, 0), scene);
    camera.attachControl(canvas, true);

    // The scene works in meters (CM_TO_M above), where a garment is only 1-2 units tall, but
    // Babylon's default clip planes assume a much larger world (minZ = 1, i.e. a full metre) -- that
    // near plane slices straight through the garment as soon as you zoom in. Both planes are sized to
    // this scene instead: 1cm near is close enough to inspect a weave, and 100m far keeps the
    // near:far ratio small enough for the depth buffer to stay precise.
    camera.minZ = 0.01;
    camera.maxZ = 100;

    // Zoom range: no closer than 5cm (past that you are inside the fabric) and no further than 10m
    // (past that the garment is a speck). wheelDeltaPercentage makes each wheel tick move a
    // percentage of the current distance rather than a fixed amount, so zooming stays equally
    // controllable up close and far out -- with a fixed step, the last few cm are unusably coarse.
    camera.lowerRadiusLimit = 0.05;
    camera.upperRadiusLimit = 10;
    camera.wheelDeltaPercentage = 0.02;

    // The same "Studio_01" HDR environment Z-Weave's own app ships and renders its own viewport
    // with (copied from the local install: appdata/assets/environments/Studio_01/skybox.hdr) --
    // used here only for lighting (scene.environmentTexture drives PBR ambient + specular
    // reflections), not as a visible background. Only the raw .hdr is used; Z-Weave's own
    // pre-filtered sibling files (specular.lm, sphericalHarmonics.txt) are in a proprietary format
    // this project doesn't parse -- Babylon prefilters the raw HDR into the same kind of data
    // itself, at load time, via `prefilterOnLoad`/`generateHarmonics` below.
    const environmentTexture = new HDRCubeTexture("/environments/studio-01.hdr", scene, 256, false, true, false, true);
    scene.environmentTexture = environmentTexture;

    const light = new HemisphericLight("light", new Vector3(0, 1, 0.3), scene);
    light.intensity = 0.2;
    light.groundColor = new Color3(0.35, 0.35, 0.38);

    // A directional "key" light purely to anchor a shadow map -- HemisphericLight (the ambient fill
    // above) can't cast shadows at all in Babylon (ShadowGenerator only works with a Directional/Spot/
    // Point light). Angled down and slightly to the side, like an overhead studio light, rather than
    // straight down, so the shadow falls to one side instead of hiding directly under the garment.
    const shadowLight = new DirectionalLight("shadowLight", new Vector3(-0.4, -1, -0.3), scene);
    shadowLight.position = new Vector3(2, 4, 1.5);
    shadowLight.intensity = 0.9;

    const shadowGenerator = new ShadowGenerator(2048, shadowLight);
    // Contact-hardening shadows (a form of PCSS) render sharp right at the point of contact and
    // soften with distance from the caster -- exactly the two cases this scene needs at once: a
    // sleeve resting directly against an arm (near-zero gap -- a uniform blur kernel, tried first,
    // smoothed this down to invisible) and the avatar's full-body shadow on the ground a metre below
    // (genuinely far, wants to stay soft). A flat blur radius can't serve both; this can.
    shadowGenerator.useContactHardeningShadow = true;
    shadowGenerator.contactHardeningLightSizeUVRatio = 0.06;
    shadowGeneratorRef.current = shadowGenerator;

    const root = new TransformNode("root", scene);
    root.scaling.setAll(CM_TO_M);
    rootRef.current = root;

    // A static 10m x 10m floor reference at world y=0 -- NOT parented to `root` (which is scaled down
    // to Z-Weave's own cm-based data): its size is already given directly in the scene's own working
    // unit (meters), and `MeshBuilder.CreateGround` already lies flat on the XZ-plane centered at the
    // origin, exactly where it's wanted. Built with Babylon's own ground builder rather than hand-built
    // VertexData, so (unlike every other material in this file) it does NOT need an explicit
    // sideOrientation override -- see defaultMaterial's own comment below for why hand-built meshes do.
    const groundMaterial = new PBRMaterial("ground", scene);
    const groundTexture = new Texture("/textures/gradation.png", scene);
    groundTexture.hasAlpha = true; // required alongside useAlphaFromAlbedoTexture below -- Babylon
    // never auto-detects an alpha channel from the loaded image, see the avatar eyelash material's
    // own comment further down for the same gotcha.
    groundMaterial.albedoTexture = groundTexture;
    groundMaterial.useAlphaFromAlbedoTexture = true;
    groundMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    groundMaterial.metallic = 0;
    groundMaterial.roughness = 1;
    const ground = MeshBuilder.CreateGround("ground", { width: 10, height: 10 }, scene);
    ground.material = groundMaterial;
    ground.receiveShadows = true;

    engine.runRenderLoop(() => scene.render());

    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      engine.dispose();
      sceneRef.current = null;
      rootRef.current = null;
      shadowGeneratorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const root = rootRef.current;
    if (!scene || !root) {
      return;
    }

    // Meshes are disposed without `disposeMaterialAndTextures`, since materials are shared between
    // meshes and disposed explicitly below -- otherwise the same material would be disposed once per
    // mesh using it. Explicitly dropped as a shadow caster first too -- the shadow generator's render
    // list holds its own direct mesh references, which a plain dispose() doesn't clean up on its own.
    for (const child of root.getChildMeshes()) {
      shadowGeneratorRef.current?.removeShadowCaster(child);
      child.dispose(false, false);
    }
    for (const material of createdMaterialsRef.current) {
      material.dispose();
    }
    createdMaterialsRef.current = [];
    for (const texture of createdTexturesRef.current) {
      texture?.dispose();
    }
    createdTexturesRef.current = [];

    if (!cloths) {
      return;
    }

    // Matches Z-Weave's own default (SaveInternal's `{1.0, 0.9, 0.9, 1.0}`), used for any pattern
    // with no resolved material. Every real Z-Weave cloth material is double-sided.
    //
    // `.toLinearSpace()`: Babylon's PBRMaterial.albedoColor is uploaded to the shader completely
    // unconverted (confirmed in Babylon's own source -- `ubo.updateColor4("vAlbedoColor",
    // this._albedoColor, ...)`, no gamma handling anywhere in that path), so it's expected to already
    // be linear. Every basecolor value this project reads -- this hardcoded default included, and the
    // per-material one below -- comes from a designer-facing colour picker (Z-Weave's own Fabric
    // panel), which stores/displays sRGB like virtually every colour picker does. Skipping this
    // conversion was producing visibly wrong (too dark/saturated) tinted fabrics.
    const defaultMaterial = new PBRMaterial("defaultMaterial", scene);
    defaultMaterial.albedoColor = Color3.FromHexString("#e6cccc").toLinearSpace(true);
    defaultMaterial.metallic = 0;
    defaultMaterial.roughness = 1; // fabric isn't a mirror -- see the roughness comment below
    defaultMaterial.backFaceCulling = false;
    defaultMaterial.twoSidedLighting = true;
    // Every mesh here is built from raw VertexData with Z-Weave's own right-handed/CCW-outward
    // winding (matching glTF's convention). Babylon's own Mesh constructor auto-picks
    // ClockWiseSideOrientation whenever scene.useRightHandedSystem is true -- a default that's
    // correct for meshes built via Babylon's own loaders/builders (which compensate elsewhere), but
    // wrong for a plain hand-built VertexData mesh like these: it culls the true outward faces
    // instead of the true inward ones. Verified by hand against Babylon's actual
    // LookAtRH/PerspectiveFovRH matrices (a CCW-outward triangle projects to positive/CCW signed
    // area on screen, which needs frontFace left at GL's own default CCW, i.e. no reversal) --
    // invisible on cloth (backFaceCulling=false hides which side is "front"), but visible as
    // inside-out geometry on anything single-sided, like the avatar materials below.
    defaultMaterial.sideOrientation = Material.CounterClockWiseSideOrientation;
    createdMaterialsRef.current.push(defaultMaterial);

    // One Babylon material per distinct .zls material, built up front -- several patterns commonly
    // share one fabric, so this is keyed by material uuid rather than created per mesh. Textures are
    // already decoded by the time this runs (see readDrapingItemScene), so each material is complete
    // the moment it's created -- nothing here is filled in later.
    // One Babylon texture per distinct fabric asset, shared by every material that uses it. Building
    // a texture per material instead would re-upload the same image once per pattern that references
    // it (15 times over, for this file's shirt fabric) and, since the decoded bitmap is handed over
    // with deleteBuffer set, only the first of those uploads would even have a live buffer to read.
    const texturesByAsset = new Map<string, { baseColor: Texture | null; normal: Texture | null; opacity: Texture | null; roughness: Texture | null; metalness: Texture | null }>();
    const resolveTextures = (assetKey: string, images: ZlsTextureImages) => {
      let entry = texturesByAsset.get(assetKey);
      if (!entry) {
        entry = {
          baseColor: images.baseColor ? textureFromBitmap(images.baseColor, `fabric-${assetKey}-base`, scene) : null,
          normal: images.normal ? textureFromBitmap(images.normal, `fabric-${assetKey}-normal`, scene) : null,
          // Opacity maps are grayscale luminance, not colour, same reasoning as roughness/metalness
          // below -- gammaSpace off so Babylon doesn't sRGB-decode the raw bytes before reading them.
          opacity: images.opacity ? textureFromBitmap(images.opacity, `fabric-${assetKey}-opacity`, scene, false) : null,
          // Roughness/metalness are single-channel data, not colour -- gammaSpace must be off, or
          // Babylon sRGB-decodes the raw grayscale bytes and skews every value away from the u3m's own.
          roughness: images.roughness ? textureFromBitmap(images.roughness, `fabric-${assetKey}-roughness`, scene, false) : null,
          metalness: images.metalness ? textureFromBitmap(images.metalness, `fabric-${assetKey}-metalness`, scene, false) : null,
        };
        texturesByAsset.set(assetKey, entry);
        createdTexturesRef.current.push(entry.baseColor, entry.normal, entry.opacity, entry.roughness, entry.metalness);
      }
      return entry;
    };

    const materialsByKey = new Map<string, PBRMaterial>();
    if (materials) {
      for (const [key, zlsMaterial] of materials) {
        const babylonMaterial = new PBRMaterial(`material-${key}`, scene);
        babylonMaterial.backFaceCulling = false;
        babylonMaterial.twoSidedLighting = true;
        babylonMaterial.sideOrientation = Material.CounterClockWiseSideOrientation; // see defaultMaterial's comment above
        // sRGB -> linear -- see the defaultMaterial's own doc comment above for why.
        babylonMaterial.albedoColor = new Color3(zlsMaterial.baseColorFactor[0], zlsMaterial.baseColorFactor[1], zlsMaterial.baseColorFactor[2]).toLinearSpace(true);

        // scene.zls's own material entries carry no roughness/metallic of their own (unlike avatar
        // materials, which do) -- these defaults are only the fallback for a fabric whose u3m has no
        // roughness/metalness data at all. Fully rough, non-metallic matches nearly every real fabric
        // this viewer shows; PBRMaterial's own defaults (roughness left unset, meaning the legacy
        // specular-glossiness path) rendered every garment with an unwanted glossy highlight instead,
        // as if every fabric were satin.
        babylonMaterial.metallic = 0;
        babylonMaterial.roughness = 1;

        // Ports ZlsGltfExport.cpp's CreateMaterial transparency decision: the material's own opacity
        // scalar alone is enough (Z-Weave's own GetBlendType scalar short-circuit), regardless of what
        // any texture looks like -- the texture-driven half (baseColor's own alpha, or a separate
        // opacity map) is folded in below once the texture asset is actually resolved.
        babylonMaterial.alpha = zlsMaterial.alpha;
        let transparent = zlsMaterial.alpha < 1;

        if (!zlsUuidIsNull(zlsMaterial.textureAssetUuid)) {
          const assetKey = zlsUuidKey(zlsMaterial.textureAssetUuid);
          const images = textures?.get(assetKey);
          if (images) {
            const resolved = resolveTextures(assetKey, images);
            if (resolved.baseColor) {
              babylonMaterial.albedoTexture = resolved.baseColor;
              if (images.baseColorHasOwnAlpha) {
                // The base color image's own alpha channel is meaningful -- read it, same gotcha as
                // the avatar eyelash material (Babylon never auto-detects an alpha channel from the
                // decoded image; both hasAlpha and useAlphaFromAlbedoTexture are required).
                resolved.baseColor.hasAlpha = true;
                babylonMaterial.useAlphaFromAlbedoTexture = true;
              }
            }
            if (resolved.normal) {
              babylonMaterial.bumpTexture = resolved.normal;
            }
            if (resolved.opacity) {
              // A separate opacity map (u3m's own "alpha" channel) is a grayscale luminance image, not
              // a real alpha channel -- getAlphaFromRGB tells Babylon to read it that way, mirroring
              // Z-Weave's own CompositeAlphaMap (ZlsGltfExport.cpp), which bakes the same map's
              // luminance into an alpha channel rather than reading one that was never there.
              resolved.opacity.getAlphaFromRGB = true;
              babylonMaterial.opacityTexture = resolved.opacity;
            }

            transparent = transparent || images.transparent;

            babylonMaterial.roughness = images.roughnessScalar;
            babylonMaterial.metallic = images.metalnessScalar;

            if (resolved.roughness) {
              // A standalone grayscale map, not packed with metalness the way glTF's own
              // metallicRoughnessTexture would be -- microSurfaceTexture is Babylon's PBRMaterial
              // property for exactly that: an independent roughness map, still multiplied by the
              // `roughness` scalar above (matching the u3m's own `texture.factor` semantics).
              babylonMaterial.microSurfaceTexture = resolved.roughness;
            }
            if (resolved.metalness) {
              // Similarly standalone: metallicTexture normally expects glTF-style G=roughness/B=metallic
              // packing, but by default Babylon reads metalness from its RED channel alone (a plain
              // grayscale image has R=G=B, so that's exactly this map) -- disabling
              // useRoughnessFromMetallicTextureAlpha (Babylon's own default is `true`) keeps this
              // texture from also overriding the independently-set roughness above via its alpha
              // channel.
              babylonMaterial.metallicTexture = resolved.metalness;
              babylonMaterial.useRoughnessFromMetallicTextureAlpha = false;
            }
          }
        }

        if (transparent) {
          babylonMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        }

        materialsByKey.set(key, babylonMaterial);
        createdMaterialsRef.current.push(babylonMaterial);
      }
    }

    for (const cloth of cloths) {
      const materialKey = zlsUuidIsNull(cloth.materialUuid) ? null : zlsUuidKey(cloth.materialUuid);
      const zlsMaterial = materialKey ? materials?.get(materialKey) : undefined;

      const split = cloth.enableCreaseAngle ? splitTrianglesForCreaseAngle(cloth.positions, cloth.indices, cloth.uvs) : { positions: cloth.positions, indices: cloth.indices, uvs: cloth.uvs };
      const normals = computeNormals(split.positions, split.indices);

      const mesh = new Mesh("cloth", scene);
      mesh.parent = root;
      const vertexData = new VertexData();
      vertexData.positions = split.positions;
      vertexData.indices = split.indices;
      vertexData.normals = normals;

      if (zlsMaterial && split.uvs.length / 2 === split.positions.length / 3) {
        vertexData.uvs = transformUvs(split.uvs, cloth.uvPlacement, zlsMaterial.width, zlsMaterial.height);
      }

      vertexData.applyToMesh(mesh);
      mesh.material = (materialKey ? materialsByKey.get(materialKey) : undefined) ?? defaultMaterial;
      mesh.receiveShadows = true; // e.g. a skirt shadowing the legs beneath it
      shadowGeneratorRef.current?.addShadowCaster(mesh);
    }

    // Avatar meshes get their own, much simpler material recipe than garment cloth: single-sided
    // (real bodies have no reason to be seen from the inside), never a tangent/normal map (Z-Weave's
    // own avatar export hardcodes no normal mapping regardless of texture), and roughness/metallic
    // sourced from the avatar's own scene.zls flags rather than a fabric's u3m.
    if (avatars) {
      for (const avatar of avatars) {
        for (const part of avatar.parts) {
          const avatarMaterial = new PBRMaterial(`avatar-${zlsUuidKey(avatar.uuid)}-${part.name}`, scene);
          avatarMaterial.backFaceCulling = true;
          avatarMaterial.sideOrientation = Material.CounterClockWiseSideOrientation; // see defaultMaterial's comment above -- this is the material where it actually matters
          avatarMaterial.metallic = avatar.metallic ? 1 : 0;
          avatarMaterial.roughness = avatar.roughness;

          const mesh = new Mesh(`avatar-${part.name}`, scene);
          mesh.parent = root;
          const vertexData = new VertexData();
          vertexData.positions = part.positions;
          vertexData.indices = part.indices;
          vertexData.normals = computeNormals(part.positions, part.indices);

          if (part.kind === "textured") {
            // baseColorFactor is always white here (matching Z-Weave's own avatar export): the
            // texture is shown as-is, with no tint multiplied on top of it.
            avatarMaterial.albedoColor = Color3.White();
            if (part.baseColorTexture) {
              const texture = textureFromBitmap(part.baseColorTexture, `avatar-${part.name}`, scene);
              avatarMaterial.albedoTexture = texture;
              createdTexturesRef.current.push(texture);
            }
            if (part.uvs.length / 2 === part.positions.length / 3) {
              vertexData.uvs = part.uvs;
            }
          } else if (part.kind === "rigid") {
            // Eye components (eyeball/cornea/pupil/eyelashes) get their own per-part material recipe
            // (getEyeMaterialRecipe, avatarMesh.ts) instead of the avatar's own roughness/metallic --
            // see that function's doc comment for why (mirrors Z-Weave's own GetBodySubMaterials).
            avatarMaterial.roughness = part.roughness;
            avatarMaterial.metallic = part.metallic;
            // sRGB -> linear, same reasoning as the cloth materials above -- baseColorFactor here is
            // always either pure white (eyeball/eyelashes, texture shown as-is) or pure black
            // (pupil/cornea, no texture), so linear conversion is a no-op either way, but kept for
            // consistency with every other baseColorFactor use in this file.
            avatarMaterial.albedoColor = new Color3(part.baseColorFactor[0], part.baseColorFactor[1], part.baseColorFactor[2]).toLinearSpace(true);
            avatarMaterial.alpha = part.baseColorFactor[3];
            if (part.alphaMode === "BLEND") {
              avatarMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
            }
            if (part.baseColorTexture) {
              const texture = textureFromBitmap(part.baseColorTexture, `avatar-${part.name}`, scene);
              avatarMaterial.albedoTexture = texture;
              if (part.alphaMode === "BLEND") {
                // The eyelashes' own texture carries its real alpha mask (Z-Weave's "_alp" file) --
                // Babylon needs BOTH flags to actually read it: `hasAlpha` (off by default -- Babylon
                // never auto-detects an alpha channel from the decoded image) tells the texture its
                // alpha channel is meaningful at all, and `useAlphaFromAlbedoTexture` tells the
                // material to multiply that per-pixel alpha into the surface's own. Without `hasAlpha`
                // specifically, the eyelashes rendered as a solid opaque quad instead of just their
                // drawn strands, even with useAlphaFromAlbedoTexture and BLEND mode already set.
                texture.hasAlpha = true;
                avatarMaterial.useAlphaFromAlbedoTexture = true;
              }
              createdTexturesRef.current.push(texture);
            }
            if (part.uvs.length / 2 === part.positions.length / 3) {
              vertexData.uvs = part.uvs;
            }
          } else {
            // Flat whole-body fallback -- sRGB -> linear, same reasoning as the cloth materials above.
            avatarMaterial.albedoColor = new Color3(part.baseColorFactor[0], part.baseColorFactor[1], part.baseColorFactor[2]).toLinearSpace(true);
          }

          vertexData.applyToMesh(mesh);
          mesh.material = avatarMaterial;
          mesh.receiveShadows = true; // e.g. an arm shadowing the torso beneath it
          shadowGeneratorRef.current?.addShadowCaster(mesh);
          createdMaterialsRef.current.push(avatarMaterial);
        }
      }
    }
  }, [cloths, materials, textures, avatars]);

  return <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block", touchAction: "none", outline: "none" }} />;
}
