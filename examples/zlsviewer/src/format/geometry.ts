import type { ZlsUVPlacement } from "./simWorldMesh";

export interface SplitMesh {
  positions: Float32Array;
  indices: Int32Array;
  uvs: Float32Array;
}

// spec/1.x/README.md section 12.2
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

// spec/1.x/README.md section 11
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

// For the face submesh only: it has small disconnected eyelid islands, modeled closed, that cover
// the eyes. The .zls has no data to open them, so drop them.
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

// rotation: row-major 3x3
export interface RigidTransform {
  rotation: number[];
  translation: number[];
}

// Horn's closed-form absolute orientation (https://doi.org/10.1364/JOSAA.4.000629). The largest
// eigenvector is found by power iteration on the 4x4 matrix shifted by a Gershgorin bound: the
// unshifted matrix has trace 0, so plain power iteration can converge to the most negative one.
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

// Returns null if an index is out of range, i.e. the mesh's point order doesn't match `positions`.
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

    // Assumes texcoordIdx < 2^20.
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

// spec/1.x/README.md section 12.1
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
