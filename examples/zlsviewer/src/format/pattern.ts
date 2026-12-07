import { zlsUuidFromJson, zlsUuidIsNull } from "./uuid";
import type { ZlsSceneObjects } from "./sceneObjects";

// Reverse-engineered from Z-Weave's own source (ztDesignSurface.cpp/.h, ztDesignBoundaryCurve.cpp/.h,
// ztDesignCubicBezierCurve.cpp, ztDesignVertex.cpp) -- not yet in FORMAT.md. `scene.zls`'s `objects`
// map (FORMAT.md section 6) has several more top-level keys than currently documented there:
// `vertices`, `bezierCurves`, `boundaryCurves`, and `surfaces` together hold the 2D flat pattern
// piece Z-Weave's own 2D pattern editor pane displays -- entirely separate from `simWorldData`'s
// draped 3D mesh (section 7), which carries no 2D pattern authoring data at all (its own `uvs` are
// just a copy of rest-pose local positions, not this).
//
// Correlation chain: `objects.clothPatterns.<uuid>.surface` (a uuid string) points into
// `objects.surfaces`; that `clothPatterns` uuid is the same one `simWorldData`'s cloth entries carry
// (FORMAT.md section 7.2), so a flat 2D piece and its corresponding draped 3D mesh share one uuid,
// one hop apart via `surface`.

interface Vertex2DJson {
  position: [number, number]; // cm, local to the piece's own boundary-curve chain
}

interface BezierCurveJson {
  controlVertices: [string, string, string, string]; // uuid refs into objects.vertices: P0,P1,P2,P3
  isLine: boolean; // true: P1/P2 are meaningless, this is really just a straight P0->P3 segment
}

interface BoundaryCurveJson {
  curves: string[]; // ordered chain of bezierCurve uuid refs
  boundaryType: number; // bitmask -- see BoundaryType below
}

// ztBoundaryType (ztDesignBoundaryCurve.h). A single boundary curve can carry more than one role at
// once (e.g. Outer|Sewline when there's no separate seam allowance drawn) -- only Outer/Hole are
// rendered for now (the piece's actual cut silhouette); Sewline/Grain/SeamAllowance curves that don't
// also carry Outer or Hole are skipped, matching the "minimal first" scope agreed for this viewer.
const BOUNDARY_TYPE_OUTER = 1;
const BOUNDARY_TYPE_HOLE = 4;

interface SurfaceTransformJson {
  translateX: number;
  translateY: number;
  rotation: number; // degrees, around rotationCenter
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
  // One closed outline per rendered boundary curve (index 0: outer silhouette; any further entries:
  // holes), in pattern-board space (the surface's own transform already applied). Each outline is a
  // flat control-point array ready to feed straight into `Konva.Line`'s `bezier: true` mode --
  // `[x0, y0, cp1x, cp1y, cp2x, cp2y, x1, y1, cp1x, cp1y, cp2x, cp2y, x2, y2, ...]`, i.e. the same
  // grouping canvas's own `bezierCurveTo` expects: a leading start point, then 3 coordinate pairs
  // (control 1, control 2, end) per curve segment. A straight ("isLine") segment is encoded as a
  // degenerate cubic (both control points collapsed onto its own endpoints) rather than tessellated,
  // since `bezierCurveTo` draws a straight line when its control points lie on the line anyway --
  // this keeps one uniform representation instead of mixing curve/line primitives per piece.
  // Units: cm, matching FORMAT.md section 12.4's convention elsewhere in this format.
  outlines: number[][];
}

function distance(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Walks one boundary curve's ordered bezier-curve chain into a single continuous control-point chain
// (see ZlsPatternPiece.outlines' doc comment for the exact array shape). Each curve is emitted
// starting from whichever of its own endpoints (P0 or P3) is closest to the previous curve's last
// emitted point -- real files were found (see the samples this was verified against) to already store
// each chain pre-oriented head-to-tail, but this is a cheap, defensive check rather than trusting that
// blindly.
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

// Reads every flat 2D pattern piece belonging to a cloth pattern that's actually part of the
// simulation (`joinInSimulation` -- matches simWorldMesh.ts's own skip condition for the
// corresponding 3D mesh, so the pieces shown here line up with the meshes shown in the 3D view).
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
