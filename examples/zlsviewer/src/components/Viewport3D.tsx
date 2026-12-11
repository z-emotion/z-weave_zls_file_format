import { useEffect, useRef } from "react";
import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HDRCubeTexture, ImageProcessingConfiguration, Material, Mesh, MeshBuilder, PBRMaterial, Scene, ShadowGenerator, Texture, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import type { ZlsClothMesh } from "../format/simWorldMesh";
import { computeNormals, splitTrianglesForCreaseAngle, transformUvs } from "../format/geometry";
import type { ZlsMaterial } from "../format/material";
import type { ZlsTextureImages } from "../format/textureAsset";
import type { ZlsResolvedAvatar } from "../format/avatarMesh";
import { zlsUuidIsNull, zlsUuidKey } from "../format/uuid";

const CM_TO_M = 0.01;

// The desktop app's light rig, as z-one reproduces it: two white directional lights and the HDR at a turn.
const DESKTOP_LIGHTS = [
  { intensity: 2.0, towardLight: [-0.53289, 0.55919, 0.63508] },
  { intensity: 1.5, towardLight: [0.56837, 0.62932, -0.53001] },
] as const;
// Turns the generated studio (scripts/generate_assets.py) so its key soft box sits front left of the avatar.
const ENVIRONMENT_ROTATION_Y = ((43 + 90) * Math.PI) / 180;

// Babylon caches textures by url, so each one needs a unique url or it gets another texture's pixels.
let textureSerial = 0;

// Fabric tiles many times per panel; without anisotropic filtering, patterns blur to a flat color.
// Pass gammaSpace = false for data maps (roughness, metalness, opacity).
function textureFromBitmap(bitmap: ImageBitmap, label: string, scene: Scene, gammaSpace = true): Texture {
  const texture = new Texture(`${label}-${textureSerial++}.png`, scene, undefined, undefined, undefined, null, null, bitmap, true);
  texture.anisotropicFilteringLevel = 8;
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
  const shadowGeneratorsRef = useRef<ShadowGenerator[]>([]);
  // Tracked apart from materials because materials share textures.
  const createdMaterialsRef = useRef<PBRMaterial[]>([]);
  const createdTexturesRef = useRef<(Texture | null)[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = Color4.FromHexString("#2B2B2BFF");
    scene.useOrderIndependentTransparency = true;
    sceneRef.current = scene;

    const camera = new ArcRotateCamera("camera", Math.PI / 2, Math.PI / 2.3, 2.2, new Vector3(0, 0.9, 0), scene);
    camera.attachControl(canvas, true);

    // Babylon's default near plane (1 m) cuts through the garment when zoomed in.
    camera.minZ = 0.01;
    camera.maxZ = 100;

    camera.lowerRadiusLimit = 0.05;
    camera.upperRadiusLimit = 10;
    camera.wheelDeltaPercentage = 0.02;

    const environmentTexture = new HDRCubeTexture("/environments/studio.hdr", scene, 256, false, true, false, true);
    environmentTexture.rotationY = ENVIRONMENT_ROTATION_Y;
    scene.environmentTexture = environmentTexture;
    // Must fit inside camera.maxZ, or the skybox is clipped away.
    const skybox = scene.createDefaultSkybox(environmentTexture, true, 50);
    // The skybox gets a clone of the texture, and clone() drops rotationY.
    const skyboxTexture = (skybox?.material as PBRMaterial | undefined)?.reflectionTexture as HDRCubeTexture | null | undefined;
    if (skyboxTexture) {
      skyboxTexture.rotationY = ENVIRONMENT_ROTATION_Y;
    }

    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    scene.imageProcessingConfiguration.exposure = 1.2;

    const shadowGenerators = DESKTOP_LIGHTS.map(({ intensity, towardLight }, i) => {
      const toward = new Vector3(...towardLight);
      const light = new DirectionalLight(`light${i}`, toward.negate(), scene);
      light.position = toward.scale(5);
      light.intensity = intensity;
      const shadowGenerator = new ShadowGenerator(2048, light);
      // Sharp where cloth touches the body, soft on the floor; a uniform blur hid the contact shadows.
      shadowGenerator.useContactHardeningShadow = true;
      shadowGenerator.contactHardeningLightSizeUVRatio = 0.06;
      return shadowGenerator;
    });
    shadowGeneratorsRef.current = shadowGenerators;

    const root = new TransformNode("root", scene);
    root.scaling.setAll(CM_TO_M);
    rootRef.current = root;

    // Not under `root`: its size is already in meters.
    const groundMaterial = new PBRMaterial("ground", scene);
    const groundTexture = new Texture("/textures/floor.png", scene);
    groundTexture.hasAlpha = true; // Babylon never detects alpha on its own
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
      shadowGeneratorsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const root = rootRef.current;
    if (!scene || !root) {
      return;
    }

    // Materials are shared, so they are disposed once below, not per mesh. dispose() doesn't remove shadow casters.
    for (const child of root.getChildMeshes()) {
      for (const shadowGenerator of shadowGeneratorsRef.current) {
        shadowGenerator.removeShadowCaster(child);
      }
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

    // albedoColor must be linear, but z-weave colors are sRGB: always call toLinearSpace().
    const defaultMaterial = new PBRMaterial("defaultMaterial", scene);
    defaultMaterial.albedoColor = Color3.FromHexString("#e6cccc").toLinearSpace(true);
    defaultMaterial.metallic = 0;
    defaultMaterial.roughness = 1;
    defaultMaterial.backFaceCulling = false;
    defaultMaterial.twoSidedLighting = true;
    // With useRightHandedSystem, Babylon defaults hand-built meshes to clockwise, which turns
    // z-weave's CCW-outward meshes inside out. Set CCW on every material.
    defaultMaterial.sideOrientation = Material.CounterClockWiseSideOrientation;
    createdMaterialsRef.current.push(defaultMaterial);

    // One texture per fabric asset: bitmaps are passed with deleteBuffer, so they can be uploaded only once.
    const texturesByAsset = new Map<string, { baseColor: Texture | null; normal: Texture | null; opacity: Texture | null; roughness: Texture | null; metalness: Texture | null }>();
    const resolveTextures = (assetKey: string, images: ZlsTextureImages) => {
      let entry = texturesByAsset.get(assetKey);
      if (!entry) {
        entry = {
          baseColor: images.baseColor ? textureFromBitmap(images.baseColor, `fabric-${assetKey}-base`, scene) : null,
          normal: images.normal ? textureFromBitmap(images.normal, `fabric-${assetKey}-normal`, scene) : null,
          opacity: images.opacity ? textureFromBitmap(images.opacity, `fabric-${assetKey}-opacity`, scene, false) : null,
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
        babylonMaterial.sideOrientation = Material.CounterClockWiseSideOrientation;
        babylonMaterial.albedoColor = new Color3(zlsMaterial.baseColorFactor[0], zlsMaterial.baseColorFactor[1], zlsMaterial.baseColorFactor[2]).toLinearSpace(true);

        // Without explicit values, Babylon renders every fabric glossy.
        babylonMaterial.metallic = 0;
        babylonMaterial.roughness = 1;

        // spec/1.x/README.md section 13.1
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
                // Babylon needs both flags to read texture alpha.
                resolved.baseColor.hasAlpha = true;
                babylonMaterial.useAlphaFromAlbedoTexture = true;
              }
            }
            if (resolved.normal) {
              babylonMaterial.bumpTexture = resolved.normal;
            }
            if (resolved.opacity) {
              // Grayscale map, no alpha channel.
              resolved.opacity.getAlphaFromRGB = true;
              babylonMaterial.opacityTexture = resolved.opacity;
            }

            transparent = transparent || images.transparent;

            babylonMaterial.roughness = images.roughnessScalar;
            babylonMaterial.metallic = images.metalnessScalar;

            if (resolved.roughness) {
              // Not packed with metalness as in glTF.
              babylonMaterial.microSurfaceTexture = resolved.roughness;
            }
            if (resolved.metalness) {
              // Read metalness from R only, so this map's alpha doesn't override roughness.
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
      mesh.receiveShadows = true;
      for (const shadowGenerator of shadowGeneratorsRef.current) {
        shadowGenerator.addShadowCaster(mesh);
      }
    }

    // Avatars are single-sided and have no normal maps, like z-weave's export.
    if (avatars) {
      for (const avatar of avatars) {
        for (const part of avatar.parts) {
          const avatarMaterial = new PBRMaterial(`avatar-${zlsUuidKey(avatar.uuid)}-${part.name}`, scene);
          avatarMaterial.backFaceCulling = true;
          avatarMaterial.sideOrientation = Material.CounterClockWiseSideOrientation;
          avatarMaterial.metallic = avatar.metallic ? 1 : 0;
          avatarMaterial.roughness = avatar.roughness;

          const mesh = new Mesh(`avatar-${part.name}`, scene);
          mesh.parent = root;
          const vertexData = new VertexData();
          vertexData.positions = part.positions;
          vertexData.indices = part.indices;
          vertexData.normals = computeNormals(part.positions, part.indices);

          if (part.kind === "textured") {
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
            avatarMaterial.roughness = part.roughness;
            avatarMaterial.metallic = part.metallic;
            avatarMaterial.albedoColor = new Color3(part.baseColorFactor[0], part.baseColorFactor[1], part.baseColorFactor[2]).toLinearSpace(true);
            avatarMaterial.alpha = part.baseColorFactor[3];
            if (part.alphaMode === "BLEND") {
              avatarMaterial.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
            }
            if (part.baseColorTexture) {
              const texture = textureFromBitmap(part.baseColorTexture, `avatar-${part.name}`, scene);
              avatarMaterial.albedoTexture = texture;
              if (part.alphaMode === "BLEND") {
                // Babylon needs both flags to read texture alpha.
                texture.hasAlpha = true;
                avatarMaterial.useAlphaFromAlbedoTexture = true;
              }
              createdTexturesRef.current.push(texture);
            }
            if (part.uvs.length / 2 === part.positions.length / 3) {
              vertexData.uvs = part.uvs;
            }
          } else {
            avatarMaterial.albedoColor = new Color3(part.baseColorFactor[0], part.baseColorFactor[1], part.baseColorFactor[2]).toLinearSpace(true);
          }

          vertexData.applyToMesh(mesh);
          mesh.material = avatarMaterial;
          mesh.receiveShadows = true;
          for (const shadowGenerator of shadowGeneratorsRef.current) {
        shadowGenerator.addShadowCaster(mesh);
      }
          createdMaterialsRef.current.push(avatarMaterial);
        }
      }
    }
  }, [cloths, materials, textures, avatars]);

  return <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block", touchAction: "none", outline: "none" }} />;
}
