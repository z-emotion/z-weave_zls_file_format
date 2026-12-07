import { BinaryReader } from "./binaryReader";
import { ZLS_NULL_UUID, zlsUuidFromJson, zlsUuidKey } from "./uuid";
import type { ZlsUuid } from "./uuid";
import type { ZlsFile } from "./zlsFile";
import { zlsReadEntry } from "./zlsFile";
import type { ZlsSceneObjects } from "./sceneObjects";

// Ports ZlsSimWorldMesh.cpp's SimWorldReader to TypeScript. Mirrors ZELUS::zsSimWorldReaderCompactBinary
// (see FORMAT.md section 7 and PLAN.md for the full traced byte layout) closely enough to read what
// this viewer needs -- draped garment geometry -- and skip the rest without misreading. Every
// `minor >= N` / `minor <= N` check below mirrors the C++ reader's own version gates exactly; keeping
// them (rather than hardcoding the one layout this project's own sample files happen to use) matters
// because a user can drag in a file saved by any Z-Weave version.

const COMPACT_BINARY_SIGNATURE = 0xc0f329c8426a4b6fn; // ZELUS_SERIALIZE_SIGNATURE_FOR_COMPACT
const SIM_TYPE_DYNAMIC_BIT = 1 << 0; // ZS_SIMULATION_OBJECT_TYPE bitmask -- see FORMAT.md section 7.4

// Fabric Placer settings (`objects.clothPatterns.<uuid>.patternUV_*`, FORMAT.md section 6) -- turns
// `uvs` (local pattern-space, not yet a texture coordinate) into an actual texture coordinate,
// combined with the resolved material's physical tile size (see geometry.ts's transformUvs).
export interface ZlsUVPlacement {
  posX: number;
  posY: number;
  angleDegrees: number;
  scaleX: number;
  scaleY: number;
}

export interface ZlsClothMesh {
  uuid: ZlsUuid;
  positions: Float32Array; // xyz triples, draped world-space, cm
  indices: Int32Array; // triangle list, local vertex ids into `positions`
  uvs: Float32Array; // uv pairs, parallel to positions -- local pattern-space, see ZlsUVPlacement
  enableCreaseAngle: boolean;
  materialUuid: ZlsUuid; // null (zlsUuidIsNull) if this pattern has no resolved front material
  uvPlacement: ZlsUVPlacement;
}

// The avatar/mannequin's own posed body mesh -- Z-Weave inserts it into the physics world as a
// KINEMATIC "cloth" carrying the avatar's own design uuid, so it's decoded from simWorldData by the
// exact same reader as garment cloth patterns, just filtered the other way (see
// zlsReadSimWorldMeshes below). Already posed/deformed -- like cloth, this is a static snapshot, not
// a skeleton+bind-mesh pair.
export interface ZlsAvatarMesh {
  uuid: ZlsUuid;
  positions: Float32Array; // xyz triples, already posed
  indices: Int32Array; // triangle list, 3 per triangle

  // objects.mannequins.<uuid>.meterialColor (Zeta avatars only) -- the flat fallback color used when
  // this avatar's real body mesh/textures (avatarAsset.ts) can't be resolved. {1,1,1,1} if this
  // avatar has no such field (e.g. a legacy Mannequin-subtype avatar).
  baseColorFactor: [number, number, number, number];

  // objects.mannequins.<uuid>.assetUuid -- identifies this avatar's shared body asset library
  // (zlsReadAvatarAsset, avatarAsset.ts), which has the real per-body-part mesh topology/UVs/textures
  // this struct itself never does. Null (zlsUuidIsNull) if missing.
  assetUuid: ZlsUuid;

  // objects.mannequins.<uuid>.roughness/metallic. 0.5/false if this avatar has no such field.
  roughness: number;
  metallic: boolean;
}

export interface ZlsSimWorldMeshes {
  cloths: ZlsClothMesh[];
  avatars: ZlsAvatarMesh[]; // avatars with "Include in Simulation" off are excluded entirely
}

interface QuantizerAxis {
  bits: number;
  min: number;
  multDequant: number;
}

interface Quantizer3 {
  bits: number;
  axis: QuantizerAxis[];
}

// zsQuantizer3::Dequantize (zsQuantizer.h) -- bit layout/shift amounts and magic numbers ported
// verbatim from FORMAT.md section 7.6 (Z-Weave's own source has no named constants for these either).
function dequantize(q: Quantizer3, packed: number): [number, number, number] {
  let qx: number, qy: number, qz: number;
  if (q.bits === 8) {
    qz = packed & 0xff;
    qy = (packed >>> 8) & 0xff;
    qx = (packed >>> 16) & 0xff;
  } else if (q.bits === 10) {
    qz = packed & 0x3ff;
    qy = (packed >>> 10) & 0x3ff;
    qx = (packed >>> 20) & 0x3ff;
  } else if (q.bits === 11) {
    qz = packed & 0x3ff;
    qy = (packed >>> 10) & 0x7ff;
    qx = (packed >>> 21) & 0x7ff;
  } else {
    throw new Error(`zls: simWorldData: unsupported quantizer bit width: ${q.bits}`);
  }

  return [q.axis[0].multDequant * qx + q.axis[0].min, q.axis[1].multDequant * qy + q.axis[1].min, q.axis[2].multDequant * qz + q.axis[2].min];
}

interface MeshInfoInCloth {
  firstVertexIndex: number;
  countVertices: number;
}

interface ClothTopology {
  uuid: ZlsUuid;
  simType: number;
  vertexCount: number;
  indices: Int32Array;
  uvs: Float32Array;
}

// Mirrors ZlsSimWorldMesh.cpp's SimWorldReader class one-to-one so it stays easy to cross-check
// against the C++ source (and, transitively, against Zelus/serialize/zsSimWorldReaderCompactBinary.h).
class SimWorldReader {
  private r: BinaryReader;
  private minor: number;

  constructor(r: BinaryReader, minor: number) {
    this.r = r;
    this.minor = minor;
  }

  private skipVec3(): void {
    this.r.skip(4 * 3);
  }

  skipPhysicsDesc(): void {
    this.skipVec3(); // gravity
    this.skipVec3(); // wind
    this.r.readUint8(); // useWind
    this.r.readUint8(); // useAirResistance
    this.r.readFloat32(); // timestep
    this.r.readInt32(); // subSteps
    this.r.readUint8(); // adaptiveTimeType
    this.r.readFloat32(); // adaptiveMaxDistance
    if (this.minor >= 92) {
      this.r.readFloat32(); // adaptiveMinDeltaTime
    }
  }

  skipWorldDesc(): void {
    this.r.readUint8(); // stretchSpringMethod / useLinearStretch
    if (this.minor <= 41) {
      this.r.readUint8(); // useDataDrivenStretch
    }
    this.r.readUint8(); // bendSpringMethod / useAngularBending
    this.r.readUint8(); // useGroundPlane
    this.r.readUint8(); // staticCouplingMethod
    if (this.minor >= 35) {
      this.r.readUint8(); // dynamicCouplingMethod
    }
    this.r.readUint8(); // useParallelCollisionResolver
    this.r.readUint8(); // useClampDynVertexSpeed
    this.r.readUint8(); // solverType
    if (this.minor >= 31) {
      this.r.readUint8(); // linearSolverType
      this.r.readUint8(); // linearSolverPreconditioner
    }
    this.skipVec3(); // groundPlaneNormal
    this.skipVec3(); // groundPlanePoint
    this.r.readFloat32(); // groundMargin
    this.r.readFloat32(); // groundCollisionRelaxation
    this.r.readFloat32(); // groundFriction
    this.r.readFloat32(); // maxClampDynVertexSpeed
    if (this.minor >= 61) {
      this.r.readUint8(); // pinchStabilizationMethod
    }
  }

  skipCollisionSolverDesc(): void {
    this.r.readUint8(); // collisionMethod
    if (this.minor < 55) {
      this.r.readUint8(); // collisionType (1 byte)
    } else {
      this.r.skip(2); // collisionType (2 bytes)
    }
    this.r.readInt32(); // numIterationsFullDCD
    this.r.readInt32(); // numIterationsPartialDCD
    this.r.readInt32(); // numIterationsFullCCD
    this.r.readInt32(); // numIterationsPartialCCD
  }

  readClothes(): ClothTopology[] {
    const count = this.r.readInt32();
    const clothes: ClothTopology[] = [];
    for (let i = 0; i < count; i++) {
      clothes.push(this.readOneCloth());
    }
    return clothes;
  }

  private readOneCloth(): ClothTopology {
    const simType = this.r.readUint8(); // mSimType
    this.r.readUint8(); // mEnable

    if (this.minor >= 59) {
      this.r.readFloat32(); // mActivationTime
    }
    if (this.minor <= 56) {
      this.r.skip(4 * 6); // legacy zsSimMeshInfoInCloth
    }

    this.r.readFloat32(); // mWindLift
    this.r.readFloat32(); // mWindDrag
    this.r.readFloat32(); // mAirPressure

    if (this.minor >= 45) {
      this.r.readUint8(); // mCollision
    }
    this.r.readUint8(); // mSelfCollision

    // zsTriMesh mInputMesh
    const vertexCount = this.r.readInt32();
    this.r.skip(vertexCount * 4 * 3); // rest-pose vertices -- draped positions come from zsSimMesh instead

    const indexCount = this.r.readInt32();
    const indices = new Int32Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
      indices[i] = this.r.readInt32();
    }

    const uvCount = this.r.readInt32();
    const uvs = new Float32Array(uvCount * 2); // not a texture coordinate yet (FORMAT.md 7.5) -- see ZlsUVPlacement
    for (let i = 0; i < uvCount * 2; i++) {
      uvs[i] = this.r.readFloat32();
    }

    if (this.minor >= 93) {
      const tetraIndexCount = this.r.readInt32();
      this.r.skip(tetraIndexCount * 4);
    }

    if (this.minor <= 57) {
      // Legacy rest-mesh block: another full zsTriMesh, then a bool.
      const restVertexCount = this.r.readInt32();
      this.r.skip(restVertexCount * 4 * 3);
      const restIndexCount = this.r.readInt32();
      this.r.skip(restIndexCount * 4);
      const restUvCount = this.r.readInt32();
      this.r.skip(restUvCount * 4 * 2);
      this.r.readUint8(); // mRestMeshExists
    }

    const uuidA = this.r.readBigInt64();
    const uuidB = this.r.readBigInt64();

    if (this.minor >= 40) {
      this.r.readInt32(); // mLayer
    }
    if (this.minor >= 46) {
      this.r.readUint8(); // mFrozen
    }
    if (this.minor >= 48) {
      this.r.readUint8(); // mUseConvexHull
    }
    if (this.minor === 81) {
      this.r.skip(4 * 4); // legacy zsMatrix22 mFabricMatrix
    }

    return { uuid: { a: uuidA, b: uuidB }, simType, vertexCount, indices, uvs };
  }

  readMeshInfoClothes(): MeshInfoInCloth[] {
    const count = this.r.readInt32();
    const infos: MeshInfoInCloth[] = [];
    for (let i = 0; i < count; i++) {
      const firstVertexIndex = this.r.readInt32();
      const countVertices = this.r.readInt32();
      if (this.minor <= 56) {
        this.r.skip(4 * 4); // legacy firstEdgeIndex/countEdges/firstTriangleIndex/countTriangles
      }
      infos.push({ firstVertexIndex, countVertices });
    }
    return infos;
  }

  private readQuantizerAxis(): QuantizerAxis {
    const bits = this.r.readUint8();
    const min = this.r.readFloat32();
    this.r.readFloat32(); // size -- writer-only
    this.r.readFloat32(); // multQuant -- writer-only
    const multDequant = this.r.readFloat32();
    return { bits, min, multDequant };
  }

  private readQuantizer3(): Quantizer3 {
    const bits = this.r.readUint8();
    const arraySize = this.r.readInt64AsNumber(); // zsULong size-prefix, always 3 in practice
    const axis: QuantizerAxis[] = [];
    for (let i = 0; i < arraySize && i < 3; i++) {
      axis.push(this.readQuantizerAxis());
    }
    return { bits, axis };
  }

  // Decodes the quantized global vertex positions for every cloth, returning a flat array indexed
  // exactly as `meshInfos`' firstVertexIndex/countVertices ranges describe.
  readQuantizedPositions(meshInfos: MeshInfoInCloth[]): Float32Array {
    let totalVertices = 0;
    for (const info of meshInfos) {
      totalVertices = Math.max(totalVertices, info.firstVertexIndex + info.countVertices);
    }

    const positions = new Float32Array(totalVertices * 3);

    for (const info of meshInfos) {
      const quantizer = this.readQuantizer3();
      const packedCount = this.r.readInt32();
      const n = Math.min(info.countVertices, packedCount);

      // Read every packed value (even beyond `n`) to keep the cursor correctly positioned for the
      // next mesh info's own quantizer block -- mirrors ZlsSimWorldMesh.cpp's ReadUInt32Array, which
      // always reads the full declared count.
      for (let vi = 0; vi < packedCount; vi++) {
        const packed = this.r.readUint32();
        if (vi < n) {
          const [x, y, z] = dequantize(quantizer, packed);
          const base = (info.firstVertexIndex + vi) * 3;
          positions[base] = x;
          positions[base + 1] = y;
          positions[base + 2] = z;
        }
      }
    }

    return positions;
  }
}

interface ClothPatternFlags {
  joinInSimulation: boolean;
  enableCreaseAngle: boolean;
  materialUuid: ZlsUuid;
  uvPlacement: ZlsUVPlacement;
}

const DEFAULT_UV_PLACEMENT: ZlsUVPlacement = { posX: 0, posY: 0, angleDegrees: 0, scaleX: 1, scaleY: 1 };

function readClothPatternFlags(sceneObjects: ZlsSceneObjects): Map<string, ClothPatternFlags> {
  const flags = new Map<string, ClothPatternFlags>();
  const patterns = sceneObjects.clothPatterns as Record<string, Record<string, unknown>> | undefined;
  if (!patterns) {
    return flags;
  }

  for (const [key, value] of Object.entries(patterns)) {
    const frontMaterial = typeof value.frontMaterial === "string" ? value.frontMaterial : "";
    const uvPos = Array.isArray(value.patternUV_pos) && value.patternUV_pos.length === 2 ? (value.patternUV_pos as [number, number]) : null;

    flags.set(zlsUuidKey(zlsUuidFromJson(key)), {
      joinInSimulation: value.joinInSimulation !== false,
      enableCreaseAngle: value.enableCreaseAngle === true,
      materialUuid: frontMaterial ? zlsUuidFromJson(frontMaterial) : ZLS_NULL_UUID,
      uvPlacement: {
        posX: uvPos ? uvPos[0] : DEFAULT_UV_PLACEMENT.posX,
        posY: uvPos ? uvPos[1] : DEFAULT_UV_PLACEMENT.posY,
        angleDegrees: typeof value.patternUV_angle === "number" ? value.patternUV_angle : DEFAULT_UV_PLACEMENT.angleDegrees,
        scaleX: typeof value.patternUV_scaleX === "number" ? value.patternUV_scaleX : DEFAULT_UV_PLACEMENT.scaleX,
        scaleY: typeof value.patternUV_scaleY === "number" ? value.patternUV_scaleY : DEFAULT_UV_PLACEMENT.scaleY,
      },
    });
  }

  return flags;
}

// Per-avatar design-time data that isn't part of simWorldData at all -- the GUI's own "include
// avatar in simulation" toggle and, for Zeta avatars, its flat fallback color/asset reference. Lives
// in scene.zls under objects.mannequins.<uuid>, keyed by the same uuid Z-Weave stamps onto that
// avatar's posed body mesh in simWorldData -- this is also the actual discriminator for "is this
// non-DYNAMIC cloth entry the avatar" (simType alone can't tell it apart from zipper hardware or an
// accessory mesh).
interface AvatarFlags {
  joinInSimulation: boolean;
  baseColorFactor: [number, number, number, number];
  assetUuid: ZlsUuid;
  roughness: number;
  metallic: boolean;
}

function readAvatarFlags(sceneObjects: ZlsSceneObjects): Map<string, AvatarFlags> {
  const flags = new Map<string, AvatarFlags>();
  const mannequins = sceneObjects.mannequins as Record<string, Record<string, unknown>> | undefined;
  if (!mannequins) {
    return flags;
  }

  for (const [key, value] of Object.entries(mannequins)) {
    const color = Array.isArray(value.meterialColor) && value.meterialColor.length === 4 ? (value.meterialColor as number[]) : null;
    const assetUuidStr = typeof value.assetUuid === "string" ? value.assetUuid : "";

    flags.set(zlsUuidKey(zlsUuidFromJson(key)), {
      joinInSimulation: value.joinInSimulation !== false,
      baseColorFactor: color ? [color[0], color[1], color[2], color[3]] : [1, 1, 1, 1],
      assetUuid: assetUuidStr ? zlsUuidFromJson(assetUuidStr) : ZLS_NULL_UUID,
      roughness: typeof value.roughness === "number" ? value.roughness : 0.5,
      metallic: value.metallic === true,
    });
  }

  return flags;
}

// Reads drapingBoard/<drapingItemUuid>/simWorldData and decodes every cloth pattern's and avatar's
// simulated mesh -- only as far as the cloth topology and the global simulated vertex positions;
// everything after that (springs, sewing, collision contacts, frame/time) is never reached.
export function zlsReadSimWorldMeshes(file: ZlsFile, drapingItemUuid: ZlsUuid, sceneObjects: ZlsSceneObjects): ZlsSimWorldMeshes {
  const entryPath = `drapingBoard/${zlsUuidKey(drapingItemUuid)}/simWorldData`;
  const bytes = zlsReadEntry(file, entryPath);
  const r = new BinaryReader(bytes);

  r.readInt32(); // ztBinaryWriter::From's own blob length prefix

  r.readInt32(); // ZelusVersion.major
  const minor = r.readInt32(); // ZelusVersion.minor
  r.readInt32(); // ZelusVersion.build
  r.skip(4 * 6); // ZelusCommonVersion + ZelusSerializeVersion (identical, unused)

  const signature = r.readBigUint64();
  if (signature !== COMPACT_BINARY_SIGNATURE) {
    throw new Error("zls: simWorldData is not in the expected COMPACT_BINARY format (unrecognized signature)");
  }

  if (minor < 30) {
    throw new Error(`zls: simWorldData format is too old to read (Zelus minor version ${minor} < 30)`);
  }

  const reader = new SimWorldReader(r, minor);
  reader.skipPhysicsDesc();
  reader.skipWorldDesc();
  reader.skipCollisionSolverDesc();

  const clothes = reader.readClothes();

  let meshInfos: MeshInfoInCloth[];
  let globalPositions: Float32Array;

  if (minor >= 67) {
    meshInfos = reader.readMeshInfoClothes();
    globalPositions = reader.readQuantizedPositions(meshInfos);
    // Velocities/frictions/masses/etc follow, not read -- everything needed is already decoded.
  } else {
    // Pre-67: plain non-quantized positions, no meshInfoClothes array at all -- vertex ranges are
    // derived directly from each cloth's own vertexCount, in cloth order.
    let total = 0;
    for (const cloth of clothes) {
      total += cloth.vertexCount;
    }

    const arrayCount = r.readInt32();
    if (arrayCount !== total) {
      throw new Error("zls: simWorldData: unexpected vertex count in pre-67 position array");
    }

    globalPositions = new Float32Array(arrayCount * 3);
    for (let i = 0; i < arrayCount; i++) {
      globalPositions[i * 3] = r.readFloat32();
      globalPositions[i * 3 + 1] = r.readFloat32();
      globalPositions[i * 3 + 2] = r.readFloat32();
    }

    meshInfos = [];
    let offset = 0;
    for (const cloth of clothes) {
      meshInfos.push({ firstVertexIndex: offset, countVertices: cloth.vertexCount });
      offset += cloth.vertexCount;
    }
  }

  if (meshInfos.length !== clothes.length) {
    throw new Error("zls: simWorldData: cloth count does not match vertex-range count");
  }

  const patternFlags = readClothPatternFlags(sceneObjects);
  const avatarFlags = readAvatarFlags(sceneObjects);

  const cloths: ZlsClothMesh[] = [];
  const avatars: ZlsAvatarMesh[] = [];

  for (let i = 0; i < clothes.length; i++) {
    const cloth = clothes[i];
    const info = meshInfos[i];
    const positions = globalPositions.subarray(info.firstVertexIndex * 3, (info.firstVertexIndex + info.countVertices) * 3);

    if ((cloth.simType & SIM_TYPE_DYNAMIC_BIT) !== 0) {
      // A simulated garment panel candidate.
      const flags = patternFlags.get(zlsUuidKey(cloth.uuid)) ?? { joinInSimulation: true, enableCreaseAngle: false, materialUuid: ZLS_NULL_UUID, uvPlacement: DEFAULT_UV_PLACEMENT };
      if (!flags.joinInSimulation) {
        continue;
      }

      cloths.push({
        uuid: cloth.uuid,
        positions,
        indices: cloth.indices,
        uvs: cloth.uvs,
        enableCreaseAngle: flags.enableCreaseAngle,
        materialUuid: flags.materialUuid,
        uvPlacement: flags.uvPlacement,
      });
      continue;
    }

    // Not DYNAMIC: only recognized as the avatar's own posed body mesh if its uuid appears in
    // scene.zls's objects.mannequins map (see readAvatarFlags' doc comment for why simType alone
    // isn't a reliable enough discriminator). Anything else non-DYNAMIC (zipper hardware, accessory
    // meshes under their own uuid, ...) is silently skipped -- not needed for this viewer.
    const avatarFlag = avatarFlags.get(zlsUuidKey(cloth.uuid));
    if (!avatarFlag || !avatarFlag.joinInSimulation) {
      continue;
    }

    avatars.push({
      uuid: cloth.uuid,
      positions,
      indices: cloth.indices,
      baseColorFactor: avatarFlag.baseColorFactor,
      assetUuid: avatarFlag.assetUuid,
      roughness: avatarFlag.roughness,
      metallic: avatarFlag.metallic,
    });
  }

  return { cloths, avatars };
}
