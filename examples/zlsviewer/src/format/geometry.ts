import type { ZlsUVPlacement } from "./simWorldMesh";

// Ports FORMAT.md section 11/12.1/12.2's UV-transform and normal-generation formulas exactly, so
// this viewer's 3D rendering matches Z-Weave's own glTF export rather than just "a" valid
// interpretation of the mesh.

export interface SplitMesh {
  positions: Float32Array;
  indices: Int32Array;
  uvs: Float32Array;
}

// "Enable Crease Angle" on a pattern doesn't do angle-threshold blending at all by the time it
// reaches export -- its only lasting effect is splitting every triangle into 3 unshared corners,
// which then makes the plain area-weighted normal formula below trivially collapse into each
// triangle's own flat face normal. See FORMAT.md section 12.2.
export function splitTrianglesForCreaseAngle(positions: Float32Array, indices: Int32Array, uvs: Float32Array): SplitMesh {
  const triCount = indices.length / 3;
  const splitPositions = new Float32Array(triCount * 3 * 3);
  const splitUvs = new Float32Array(uvs.length === 0 ? 0 : triCount * 3 * 2);
  const splitIndices = new Int32Array(triCount * 3);

  for (let corner = 0; corner < triCount * 3; corner++) {
    const srcVertex = indices[corner];
    splitPositions[corner * 3] = positions[srcVertex * 3];
    splitPositions[corner * 3 + 1] = positions[srcVertex * 3 + 1];
    splitPositions[corner * 3 + 2] = positions[srcVertex * 3 + 2];
    if (splitUvs.length > 0) {
      splitUvs[corner * 2] = uvs[srcVertex * 2];
      splitUvs[corner * 2 + 1] = uvs[srcVertex * 2 + 1];
    }
    splitIndices[corner] = corner;
  }

  return { positions: splitPositions, indices: splitIndices, uvs: splitUvs };
}

// Turns a cloth pattern's local pattern-space `uvs` (ZlsClothMesh.uvs) into an actual texture
// coordinate, using that pattern's own Fabric Placer settings and the resolved material's physical
// tile size. FORMAT.md section 11 -- verified to ~1e-7 residual against two real Z-Weave references.
export function transformUvs(uvs: Float32Array, placement: ZlsUVPlacement, materialWidth: number, materialHeight: number): Float32Array {
  const angleRad = (placement.angleDegrees * Math.PI) / 180;
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const uDenom = placement.scaleX * materialWidth;
  const vDenom = placement.scaleY * materialHeight;

  const result = new Float32Array(uvs.length);
  for (let i = 0; i + 1 < uvs.length; i += 2) {
    const dx = uvs[i] - placement.posX;
    const dy = uvs[i + 1] - placement.posY;
    result[i] = (ca * dx + sa * dy) / uDenom;
    result[i + 1] = (sa * dx - ca * dy) / vDenom;
  }
  return result;
}

export interface FilteredSubmeshIndices {
  pointIndices: Int32Array;
  texcoordIndices: Int32Array;
}

// Ports ZlsGltfExport.cpp's KeepLargestConnectedComponent. The face submesh's own topology has, in
// every real sample checked (both body-type libraries), exactly one large connected component (the
// actual face skin: forehead/cheeks/nose/mouth/chin) plus a couple of small, fully disconnected
// islands sitting almost exactly on top of the separate eyeball meshes -- Z-Weave's own eyelid
// patches, modeled in a near-closed position by default, with no bone/blend data recoverable from a
// .zls file to open them (the same category of gap as the eye components this viewer already skips
// entirely, see avatarAsset.ts's doc comment).
//
// Keeps only the triangle corners belonging to the largest connected component (by shared point
// index) -- this works because the face skin proper is one single connected mesh and the eyelid
// patches are topologically disconnected from it, not because of any distance/position heuristic.
// Only call this for the face submesh -- body/leg/arm submeshes have no such quirk to work around.
export function keepLargestConnectedComponent(pointIndices: Int32Array, texcoordIndices: Int32Array): FilteredSubmeshIndices {
  const parent = new Map<number, number>();

  const find = (x: number): number => {
    while (parent.get(x) !== x) {
      const grandparent = parent.get(parent.get(x)!)!;
      parent.set(x, grandparent);
      x = grandparent;
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent.set(ra, rb);
    }
  };

  const triangleCount = pointIndices.length / 3;
  for (const p of pointIndices) {
    if (!parent.has(p)) {
      parent.set(p, p);
    }
  }
  for (let t = 0; t < triangleCount; t++) {
    union(pointIndices[t * 3], pointIndices[t * 3 + 1]);
    union(pointIndices[t * 3 + 1], pointIndices[t * 3 + 2]);
  }

  const componentSize = new Map<number, number>();
  for (const v of parent.keys()) {
    const root = find(v);
    componentSize.set(root, (componentSize.get(root) ?? 0) + 1);
  }

  let largestRoot = -1;
  let largestSize = 0;
  for (const [root, size] of componentSize) {
    if (size > largestSize) {
      largestSize = size;
      largestRoot = root;
    }
  }

  const outPoints: number[] = [];
  const outTexcoords: number[] = [];
  for (let t = 0; t < triangleCount; t++) {
    if (find(pointIndices[t * 3]) !== largestRoot) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      outPoints.push(pointIndices[t * 3 + k]);
      outTexcoords.push(texcoordIndices[t * 3 + k]);
    }
  }

  return { pointIndices: new Int32Array(outPoints), texcoordIndices: new Int32Array(outTexcoords) };
}

// A rigid rotation+translation, row-major 3x3 rotation (9 entries) + xyz translation.
export interface RigidTransform {
  rotation: number[];
  translation: number[];
}

// Ports ZlsGltfExport.cpp's FitRigidTransform: Horn's closed-form absolute-orientation method (Horn,
// "Closed-form solution of absolute orientation using unit quaternions", 1987), found by power
// iteration on a positive-shifted copy of Horn's 4x4 symmetric matrix -- the shift (a Gershgorin-
// circle bound) is needed because the unshifted matrix always has trace 0, so plain power iteration
// could converge to its most-negative eigenvalue instead of the most-positive one this method needs.
// Finds the best-fit rigid rotation+translation mapping `restPoints` onto `posedPoints` (equal-length
// parallel xyz-triple arrays) in a least-squares sense. Returns null if there aren't enough paired
// points to fit (mirrors RigidTransform::valid).
//
// Used to approximate the avatar's head-region rigid transform for eye components (eyeball/cornea/
// pupil/eyelashes) -- see avatarAsset.ts's ZlsAvatarRigidPart doc comment for why an approximation is
// needed at all (Z-Weave's own exact per-eye matrix depends on live gaze-target state that's never
// serialized into a .zls file).
export function fitRigidTransform(restPoints: Float32Array, posedPoints: Float32Array): RigidTransform | null {
  const n = restPoints.length / 3;
  if (n === 0 || posedPoints.length !== restPoints.length) {
    return null;
  }

  const restCentroid = [0, 0, 0];
  const posedCentroid = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      restCentroid[c] += restPoints[i * 3 + c];
      posedCentroid[c] += posedPoints[i * 3 + c];
    }
  }
  for (let c = 0; c < 3; c++) {
    restCentroid[c] /= n;
    posedCentroid[c] /= n;
  }

  // Cross-covariance matrix s[a][b] = sum (rest_a - restCentroid_a) * (posed_b - posedCentroid_b).
  const s = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < n; i++) {
    const rp = [0, 0, 0];
    const pp = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      rp[c] = restPoints[i * 3 + c] - restCentroid[c];
      pp[c] = posedPoints[i * 3 + c] - posedCentroid[c];
    }
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) {
        s[a][b] += rp[a] * pp[b];
      }
    }
  }

  // Horn's 4x4 symmetric matrix built from s's elements.
  const n4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  n4[0][0] = s[0][0] + s[1][1] + s[2][2];
  n4[0][1] = n4[1][0] = s[1][2] - s[2][1];
  n4[0][2] = n4[2][0] = s[2][0] - s[0][2];
  n4[0][3] = n4[3][0] = s[0][1] - s[1][0];
  n4[1][1] = s[0][0] - s[1][1] - s[2][2];
  n4[1][2] = n4[2][1] = s[0][1] + s[1][0];
  n4[1][3] = n4[3][1] = s[2][0] + s[0][2];
  n4[2][2] = -s[0][0] + s[1][1] - s[2][2];
  n4[2][3] = n4[3][2] = s[1][2] + s[2][1];
  n4[3][3] = -s[0][0] - s[1][1] + s[2][2];

  let shift = 0;
  for (let a = 0; a < 4; a++) {
    let rowSum = 0;
    for (let b = 0; b < 4; b++) {
      rowSum += Math.abs(n4[a][b]);
    }
    shift = Math.max(shift, rowSum);
  }
  for (let a = 0; a < 4; a++) {
    n4[a][a] += shift;
  }

  let q = [1, 0, 0, 0];
  for (let iter = 0; iter < 200; iter++) {
    const next = [0, 0, 0, 0];
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        next[a] += n4[a][b] * q[b];
      }
    }

    const len = Math.hypot(next[0], next[1], next[2], next[3]);
    if (len < 1e-12) {
      break;
    }

    let diff = 0;
    for (let a = 0; a < 4; a++) {
      next[a] /= len;
      diff += (next[a] - q[a]) * (next[a] - q[a]);
    }
    q = next;
    if (diff < 1e-16) {
      break;
    }
  }

  const [w, x, y, z] = q;
  const rot = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];

  const rotation = new Array<number>(9);
  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      rotation[a * 3 + b] = rot[a][b];
    }
  }

  const translation = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    translation[a] = posedCentroid[a] - (rot[a][0] * restCentroid[0] + rot[a][1] * restCentroid[1] + rot[a][2] * restCentroid[2]);
  }

  return { rotation, translation };
}

export function applyRigidTransform(xf: RigidTransform, points: Float32Array): Float32Array {
  const out = new Float32Array(points.length);
  const r = xf.rotation;
  const t = xf.translation;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i];
    const y = points[i + 1];
    const z = points[i + 2];
    out[i] = r[0] * x + r[1] * y + r[2] * z + t[0];
    out[i + 1] = r[3] * x + r[4] * y + r[5] * z + t[1];
    out[i + 2] = r[6] * x + r[7] * y + r[8] * z + t[2];
  }
  return out;
}

// Ports ZlsGltfExport.cpp's FitHeadTransform: fits the head-region rigid transform (see
// fitRigidTransform) from the body's own "face" submesh -- its point indices (deduplicated, since a
// submesh's pointIndices has one entry per triangle corner and so references the same point many
// times), paired between `bodyRestPositions` (mesh.zmesh's own rest pose,
// ZlsAvatarAsset.bodyRestPositions) and `avatarPosedPositions` (simWorldData's already-posed
// positions, ZlsAvatarMesh.positions) -- both in the same point-index space.
export function fitHeadTransform(facePointIndices: Int32Array, bodyRestPositions: Float32Array, avatarPosedPositions: Float32Array): RigidTransform | null {
  const uniqueIndices = Array.from(new Set(facePointIndices)).sort((a, b) => a - b);

  const restCount = bodyRestPositions.length / 3;
  const posedCount = avatarPosedPositions.length / 3;

  const restPts: number[] = [];
  const posedPts: number[] = [];
  for (const idx of uniqueIndices) {
    if (idx < 0 || idx >= restCount || idx >= posedCount) {
      continue;
    }
    for (let c = 0; c < 3; c++) {
      restPts.push(bodyRestPositions[idx * 3 + c]);
      posedPts.push(avatarPosedPositions[idx * 3 + c]);
    }
  }

  return fitRigidTransform(new Float32Array(restPts), new Float32Array(posedPts));
}

export interface DedupedMesh {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Int32Array;
}

// Ports ZlsGltfExport.cpp's BuildDedupedMesh: collapses a submesh's (pointIndex, texcoordIndex)
// triangle-corner pairs (glTF-style indexed UVs -- a uv seam duplicates a texcoord for the same
// position, so the two arrays aren't parallel to each other) into a compact vertex list, position
// sourced from `positions` at pointIndex and uv from `texcoords` at texcoordIndex. Returns null if
// any index is out of bounds -- meaning the source mesh's point order didn't actually line up with
// `positions`' own (e.g. an avatar's mesh.zmesh vs. its simWorldData positions) -- so the caller can
// fall back to an untextured mesh instead of building a corrupt one.
export function buildDedupedMesh(pointIndices: Int32Array, texcoordIndices: Int32Array, texcoords: Float32Array, positions: Float32Array): DedupedMesh | null {
  const vertexCount = positions.length / 3;
  const texcoordCount = texcoords.length / 2;

  const vertexCache = new Map<number, number>();
  const outPositions: number[] = [];
  const outUvs: number[] = [];
  const outIndices = new Int32Array(pointIndices.length);

  for (let i = 0; i < pointIndices.length; i++) {
    const pointIdx = pointIndices[i];
    const texcoordIdx = texcoordIndices[i];
    if (pointIdx < 0 || pointIdx >= vertexCount || texcoordIdx < 0 || texcoordIdx >= texcoordCount) {
      return null;
    }

    // Pack both indices into one numeric key (safe well under Number.MAX_SAFE_INTEGER for any real
    // vertex/texcoord count) rather than a string key, to keep this reasonably fast on a full body mesh.
    const key = pointIdx * 0x100000 + texcoordIdx;
    let localIdx = vertexCache.get(key);
    if (localIdx === undefined) {
      localIdx = outPositions.length / 3;
      outPositions.push(positions[pointIdx * 3], positions[pointIdx * 3 + 1], positions[pointIdx * 3 + 2]);
      outUvs.push(texcoords[texcoordIdx * 2], texcoords[texcoordIdx * 2 + 1]);
      vertexCache.set(key, localIdx);
    }
    outIndices[i] = localIdx;
  }

  return { positions: new Float32Array(outPositions), uvs: new Float32Array(outUvs), indices: outIndices };
}

// Plain area-weighted per-vertex normals: accumulate each triangle's unnormalized face
// cross-product onto its 3 vertices, normalize at the end. The only formula that reaches a real
// Z-Weave glTF export (FORMAT.md section 12.1) -- no angle-weighting.
export function computeNormals(positions: Float32Array, indices: Int32Array): Float32Array {
  const vertexCount = positions.length / 3;
  const normals = new Float32Array(vertexCount * 3);

  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];

    const ax = positions[i1 * 3] - positions[i0 * 3];
    const ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
    const az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3] - positions[i0 * 3];
    const by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
    const bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];

    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;

    for (const i of [i0, i1, i2]) {
      normals[i * 3] += cx;
      normals[i * 3 + 1] += cy;
      normals[i * 3 + 2] += cz;
    }
  }

  for (let v = 0; v < vertexCount; v++) {
    const x = normals[v * 3];
    const y = normals[v * 3 + 1];
    const z = normals[v * 3 + 2];
    const len = Math.hypot(x, y, z);
    if (len > 1e-12) {
      normals[v * 3] = x / len;
      normals[v * 3 + 1] = y / len;
      normals[v * 3 + 2] = z / len;
    }
  }

  return normals;
}
