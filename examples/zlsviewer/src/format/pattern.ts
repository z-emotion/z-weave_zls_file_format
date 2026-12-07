import { zlsUuidFromJson, zlsUuidIsNull } from "./uuid";
import type { ZlsSceneObjects } from "./sceneObjects";

// spec/1.x/README.md section 6.4

interface Vertex2DJson {
  position: [number, number];
}

interface BezierCurveJson {
  controlVertices: [string, string, string, string];
  isLine: boolean; // P1/P2 are meaningless
}

interface BoundaryCurveJson {
  curves: string[];
  boundaryType: number;
}

// A bitmask: one curve can carry several roles.
const BOUNDARY_TYPE_OUTER = 1;
const BOUNDARY_TYPE_HOLE = 4;

interface SurfaceTransformJson {
  translateX: number;
  translateY: number;
  rotation: number; // degrees
  rotationCenter: [number, number];
  scaleX: number;
  scaleY: number;
  scaleFactor: number;
}

interface SurfaceJson {
  name: string;
  boundaryCurves: string[];
  transform: SurfaceTransformJson;
}

interface ClothPatternJson {
  surface?: string;
  joinInSimulation?: boolean;
}

export interface ZlsPatternPiece {
  name: string;
  /** Board-space cm, in `Konva.Line` bezier form: `[x0, y0, (cp1x, cp1y, cp2x, cp2y, x, y)...]`. Lines are degenerate cubics. */
  outlines: number[][];
}

function distance(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function buildBoundaryCurveOutline(boundaryCurve: BoundaryCurveJson, bezierCurves: Record<string, BezierCurveJson>, vertices: Record<string, Vertex2DJson>): number[] {
  const outline: number[] = [];
  let lastPoint: [number, number] | null = null;

  for (const curveUuid of boundaryCurve.curves) {
    const curve = bezierCurves[curveUuid];
    if (!curve) {
      continue;
    }

    const [p0u, p1u, p2u, p3u] = curve.controlVertices;
    const p0 = vertices[p0u]?.position;
    const p1 = vertices[p1u]?.position;
    const p2 = vertices[p2u]?.position;
    const p3 = vertices[p3u]?.position;
    if (!p0 || !p1 || !p2 || !p3) {
      continue;
    }

    const reversed: boolean = lastPoint !== null && distance(lastPoint, p3) < distance(lastPoint, p0);

    const start: [number, number] = reversed ? p3 : p0;
    const end: [number, number] = reversed ? p0 : p3;
    const ctrl1: [number, number] = curve.isLine ? start : reversed ? p2 : p1;
    const ctrl2: [number, number] = curve.isLine ? end : reversed ? p1 : p2;

    if (outline.length === 0) {
      outline.push(start[0], start[1]);
    }

    outline.push(ctrl1[0], ctrl1[1], ctrl2[0], ctrl2[1], end[0], end[1]);
    lastPoint = end;
  }

  return outline;
}

function applySurfaceTransform(points: number[], transform: SurfaceTransformJson): number[] {
  const rotationRad = (transform.rotation * Math.PI) / 180;
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const [pivotX, pivotY] = transform.rotationCenter;
  const sx = transform.scaleX * transform.scaleFactor;
  const sy = transform.scaleY * transform.scaleFactor;

  const transformed = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 2) {
    const localX = (points[i] - pivotX) * sx;
    const localY = (points[i + 1] - pivotY) * sy;
    transformed[i] = localX * cos - localY * sin + pivotX + transform.translateX;
    transformed[i + 1] = localX * sin + localY * cos + pivotY + transform.translateY;
  }
  return transformed;
}

export function zlsReadPatternPieces(sceneObjects: ZlsSceneObjects): ZlsPatternPiece[] {
  const clothPatterns = (sceneObjects.clothPatterns ?? {}) as Record<string, ClothPatternJson>;
  const surfaces = (sceneObjects.surfaces ?? {}) as Record<string, SurfaceJson>;
  const boundaryCurves = (sceneObjects.boundaryCurves ?? {}) as Record<string, BoundaryCurveJson>;
  const bezierCurves = (sceneObjects.bezierCurves ?? {}) as Record<string, BezierCurveJson>;
  const vertices = (sceneObjects.vertices ?? {}) as Record<string, Vertex2DJson>;

  const pieces: ZlsPatternPiece[] = [];

  for (const pattern of Object.values(clothPatterns)) {
    if (pattern.joinInSimulation === false || !pattern.surface) {
      continue;
    }

    const surfaceUuid = zlsUuidFromJson(pattern.surface);
    if (zlsUuidIsNull(surfaceUuid)) {
      continue;
    }

    const surface = surfaces[pattern.surface];
    if (!surface) {
      continue;
    }

    const outlines: number[][] = [];
    for (const boundaryCurveUuid of surface.boundaryCurves ?? []) {
      const boundaryCurve = boundaryCurves[boundaryCurveUuid];
      if (!boundaryCurve || (boundaryCurve.boundaryType & (BOUNDARY_TYPE_OUTER | BOUNDARY_TYPE_HOLE)) === 0) {
        continue;
      }

      const localOutline = buildBoundaryCurveOutline(boundaryCurve, bezierCurves, vertices);
      if (localOutline.length >= 4) {
        outlines.push(applySurfaceTransform(localOutline, surface.transform));
      }
    }

    if (outlines.length > 0) {
      pieces.push({ name: surface.name, outlines });
    }
  }

  return pieces;
}
