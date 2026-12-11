import { zlsUuidFromJson, zlsUuidIsNull } from "./uuid";
import type { ZlsSceneObjects } from "./sceneObjects";
import type { Bezier, Point2 } from "./bezier";

// spec/1.x/README.md section 6.4

interface Vertex2DJson {
  position: [number, number];
  type?: number;
  layer?: number;
}

interface BezierCurveJson {
  controlVertices: [string, string, string, string];
  isLine?: boolean;
  isStitch?: boolean;
  isLogo?: boolean;
  isActivate?: boolean;
  angle?: number;
  hasElastic?: boolean;
  hasWire?: boolean;
}

interface BoundaryCurveJson {
  curves: string[];
  boundaryType: number;
}

interface SurfaceTransformJson {
  translateX: number;
  translateY: number;
  rotation: number; // radians
  rotationCenter: [number, number];
  scaleX: number;
  scaleY: number;
}

interface SurfaceJson {
  name: string;
  boundaryCurves: string[] | null;
  transform: SurfaceTransformJson;
  smoothVertices?: string[] | null;
  uuidMirroredSurface?: string;
  uuidUnfoldVertexStart?: string;
  uuidUnfoldVertexEnd?: string;
  myZipper?: string;
}

interface ClothPatternJson {
  surface?: string;
}

// A bitmask: one curve can carry several roles.
export const BOUNDARY_TYPE_OUTER = 1;
export const BOUNDARY_TYPE_INNER = 2;
export const BOUNDARY_TYPE_HOLE = 4;
export const BOUNDARY_TYPE_SEWLINE = 8;
export const BOUNDARY_TYPE_GRAIN = 16;
export const BOUNDARY_TYPE_SEAM_ALLOWANCE = 32;

const VERTEX_TYPE_HANDLE = 1;
const VERTEX_LAYER_TURN_POINT = 2;

export interface ZlsPatternVertex {
  uuid: string;
  /** Board-space cm. */
  position: Point2;
  isTurnPoint: boolean;
  isSmooth: boolean;
}

export interface ZlsPatternCurve {
  uuid: string;
  /** Board-space cm, P0 to P3 as stored. */
  bezier: Bezier;
  start: ZlsPatternVertex;
  end: ZlsPatternVertex;
  isStitch: boolean;
  isLogo: boolean;
  isActivate: boolean;
  /** Fold angle, degrees. */
  angle: number;
  hasElastic: boolean;
  hasWire: boolean;
}

export interface ZlsPatternBoundary {
  type: number;
  curves: ZlsPatternCurve[];
  /** Board-space cm, chained head to tail, in `Konva.Line` bezier form: `[x0, y0, (cp1x, cp1y, cp2x, cp2y, x, y)...]`. */
  outline: number[];
}

export interface ZlsPatternPiece {
  uuid: string;
  name: string;
  /** Has a cloth pattern, so it is filled. */
  hasCloth: boolean;
  isMirrored: boolean;
  isUnfolded: boolean;
  isZipperBand: boolean;
  boundaries: ZlsPatternBoundary[];
}

function isNullUuid(value: string | undefined): boolean {
  return !value || zlsUuidIsNull(zlsUuidFromJson(value));
}

/** The order z-weave keeps UUIDs in: the counter, then the clock reading. */
export function compareUuidStrings(x: string, y: string): number {
  const a = zlsUuidFromJson(x);
  const b = zlsUuidFromJson(y);
  if (a.b !== b.b) {
    return a.b < b.b ? -1 : 1;
  }
  return a.a < b.a ? -1 : a.a > b.a ? 1 : 0;
}

function surfaceTransformer(transform: SurfaceTransformJson): (p: [number, number]) => Point2 {
  const cos = Math.cos(transform.rotation);
  const sin = Math.sin(transform.rotation);
  const [pivotX, pivotY] = transform.rotationCenter;
  return ([x, y]) => {
    const dx = x - pivotX;
    const dy = y - pivotY;
    const rx = dx * cos - dy * sin + pivotX;
    const ry = dx * sin + dy * cos + pivotY;
    return [rx * transform.scaleX + transform.translateX, ry * transform.scaleY + transform.translateY];
  };
}

function chainOutline(curves: ZlsPatternCurve[]): number[] {
  const outline: number[] = [];
  let lastPoint: Point2 | null = null;

  for (const { bezier } of curves) {
    const [p0, p1, p2, p3] = bezier.points;
    const reversed: boolean = lastPoint !== null && Math.hypot(lastPoint[0] - p3[0], lastPoint[1] - p3[1]) < Math.hypot(lastPoint[0] - p0[0], lastPoint[1] - p0[1]);
    const start = reversed ? p3 : p0;
    const end: Point2 = reversed ? p0 : p3;
    const ctrl1 = bezier.isLine ? start : reversed ? p2 : p1;
    const ctrl2 = bezier.isLine ? end : reversed ? p1 : p2;

    if (outline.length === 0) {
      outline.push(start[0], start[1]);
    }
    outline.push(ctrl1[0], ctrl1[1], ctrl2[0], ctrl2[1], end[0], end[1]);
    lastPoint = end;
  }

  return outline;
}

/** Every surface, in the order z-weave draws them. */
export function zlsReadPatternPieces(sceneObjects: ZlsSceneObjects): ZlsPatternPiece[] {
  const clothPatterns = (sceneObjects.clothPatterns ?? {}) as Record<string, ClothPatternJson>;
  const surfaces = (sceneObjects.surfaces ?? {}) as Record<string, SurfaceJson>;
  const boundaryCurves = (sceneObjects.boundaryCurves ?? {}) as Record<string, BoundaryCurveJson>;
  const bezierCurves = (sceneObjects.bezierCurves ?? {}) as Record<string, BezierCurveJson>;
  const vertices = (sceneObjects.vertices ?? {}) as Record<string, Vertex2DJson>;

  const clothSurfaces = new Set(Object.values(clothPatterns).flatMap((pattern) => (pattern.surface ? [pattern.surface] : [])));
  const pieces: ZlsPatternPiece[] = [];

  for (const surfaceUuid of Object.keys(surfaces).sort(compareUuidStrings)) {
    const surface = surfaces[surfaceUuid];
    const transform = surfaceTransformer(surface.transform);
    const smoothVertices = new Set(surface.smoothVertices ?? []);

    const vertexAt = (uuid: string): ZlsPatternVertex | null => {
      const vertex = vertices[uuid];
      if (!vertex) {
        return null;
      }
      return {
        uuid,
        position: transform(vertex.position),
        isTurnPoint: vertex.type !== VERTEX_TYPE_HANDLE && vertex.layer === VERTEX_LAYER_TURN_POINT,
        isSmooth: smoothVertices.has(uuid),
      };
    };

    const boundaries: ZlsPatternBoundary[] = [];
    for (const boundaryUuid of surface.boundaryCurves ?? []) {
      const boundary = boundaryCurves[boundaryUuid];
      if (!boundary) {
        continue;
      }

      const curves: ZlsPatternCurve[] = [];
      for (const curveUuid of boundary.curves ?? []) {
        const curve = bezierCurves[curveUuid];
        if (!curve) {
          continue;
        }
        const controlVertices = curve.controlVertices.map(vertexAt);
        const [v0, v1, v2, v3] = controlVertices;
        if (!v0 || !v1 || !v2 || !v3) {
          continue;
        }
        curves.push({
          uuid: curveUuid,
          bezier: { points: [v0.position, v1.position, v2.position, v3.position], isLine: curve.isLine === true },
          start: v0,
          end: v3,
          isStitch: curve.isStitch === true,
          isLogo: curve.isLogo === true,
          isActivate: curve.isActivate !== false,
          angle: curve.angle ?? 180,
          hasElastic: curve.hasElastic === true,
          hasWire: curve.hasWire === true,
        });
      }

      if (curves.length > 0) {
        boundaries.push({ type: boundary.boundaryType, curves, outline: chainOutline(curves) });
      }
    }

    if (boundaries.length > 0) {
      pieces.push({
        uuid: surfaceUuid,
        name: surface.name,
        hasCloth: clothSurfaces.has(surfaceUuid),
        isMirrored: !isNullUuid(surface.uuidMirroredSurface),
        isUnfolded: !isNullUuid(surface.uuidUnfoldVertexStart) && !isNullUuid(surface.uuidUnfoldVertexEnd),
        isZipperBand: !isNullUuid(surface.myZipper),
        boundaries,
      });
    }
  }

  return pieces;
}
