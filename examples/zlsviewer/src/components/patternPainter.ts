import type { Bezier, Point2 } from "../format/bezier";
import { bezierNormal } from "../format/bezier";
import type { ZlsPatternBoundary, ZlsPatternCurve, ZlsPatternPiece } from "../format/pattern";
import { BOUNDARY_TYPE_GRAIN, BOUNDARY_TYPE_HOLE, BOUNDARY_TYPE_INNER, BOUNDARY_TYPE_SEAM_ALLOWANCE, BOUNDARY_TYPE_SEWLINE } from "../format/pattern";
import type { ZlsSeam, ZlsSeamArrow } from "../format/seam";

// z-weave's 2D pattern view in its default look, nothing hovered or selected. Sizes are screen px.

type Rgba = [number, number, number, number];

const COLOR = {
  surface: [102, 102, 102, 0.5],
  curve: [172, 172, 172, 1],
  curveMirrored: [74, 132, 255, 1],
  curveUnfolded: [255, 73, 76, 1],
  innerFlat: [62, 136, 158, 179 / 255],
  // Named the other way around in z-weave.
  innerBelow180: [158, 116, 83, 179 / 255],
  innerAbove180: [191, 70, 223, 180 / 255],
  innerDeactivated: [116, 116, 116, 1],
  zipper: [145, 0, 126, 0.54],
  grain: [0, 137, 123, 1],
  seamAllowance: [150, 119, 255, 1],
  stitch: [37, 214, 134, 1],
  logo: [172, 172, 172, 1],
  elastic: [60, 150, 120, 1],
  wire: [229, 91, 60, 1],
  vertex: [172, 172, 172, 1],
  vertexSmooth: [255, 46, 241, 221 / 255],
  mirrorBorder: [69, 136, 67, 0.34],
} satisfies Record<string, Rgba>;

const CURVE_WIDTH = 1.2;
const GRAIN_WIDTH = 1.5;
const SEAM_ALLOWANCE_WIDTH = 1;
const MIRROR_BORDER_WIDTH = 9;
const ARROW_WING = 8.4852813; // 6·√2

// Pattern endpoints are scaled by the selection toolbar mode; the default is the surface mode.
const VERTEX_SCALE = 0.7;
const VERTEX_SIZE = 4;
// Drawn as a square with half this side.
const TURN_POINT_SIZE = 8;
const MIN_PX_PER_CM_FOR_VERTICES = 2.5;

const SEAM = {
  linkWidth: 0.8,
  linkDash: 8,
  linkDashRatio: 0.5,
  partWidth: 2,
  partOpacity: 0.7,
  arrowWidth: 1,
  arrowOpacity: 0.54,
  endDiameter: 6,
  endRingWidth: 1,
};

function css([r, g, b, a]: Rgba): string {
  return `rgba(${r},${g},${b},${a})`;
}

function rotate([x, y]: Point2, degrees: number): Point2 {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [x * cos - y * sin, x * sin + y * cos];
}

class Painter {
  readonly ctx: CanvasRenderingContext2D;
  /** cm per screen px. */
  readonly px: number;

  constructor(ctx: CanvasRenderingContext2D, pxPerCm: number) {
    this.ctx = ctx;
    this.px = 1 / pxPerCm;
  }

  bezierPath({ points: [p0, p1, p2, p3], isLine }: Bezier): void {
    this.ctx.moveTo(p0[0], p0[1]);
    if (isLine) {
      this.ctx.lineTo(p3[0], p3[1]);
    } else {
      this.ctx.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
    }
  }

  stroke(color: Rgba, widthPx: number, draw: () => void, dash?: [number, number]): void {
    const { ctx } = this;
    ctx.beginPath();
    draw();
    ctx.strokeStyle = css(color);
    ctx.lineWidth = widthPx * this.px;
    ctx.setLineDash(dash ? [dash[0] * this.px, dash[1] * this.px] : []);
    ctx.stroke();
  }

  line(a: Point2, b: Point2, color: Rgba, widthPx: number, dash?: [number, number]): void {
    this.stroke(
      color,
      widthPx,
      () => {
        this.ctx.moveTo(a[0], a[1]);
        this.ctx.lineTo(b[0], b[1]);
      },
      dash,
    );
  }

  disc(at: Point2, color: Rgba, diameterPx: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(at[0], at[1], (diameterPx / 2) * this.px, 0, Math.PI * 2);
    ctx.fillStyle = css(color);
    ctx.fill();
  }

  square(at: Point2, color: Rgba, sidePx: number): void {
    const half = (sidePx / 2) * this.px;
    this.ctx.fillStyle = css(color);
    this.ctx.fillRect(at[0] - half, at[1] - half, half * 2, half * 2);
  }

  ring(at: Point2, color: Rgba, radiusPx: number, widthPx: number): void {
    this.stroke(color, widthPx, () => this.ctx.arc(at[0], at[1], radiusPx * this.px, 0, Math.PI * 2));
  }

  /** Two wings from `at`, `normal` turned by each angle. */
  arrow(at: Point2, normal: Point2, angles: [number, number], color: Rgba, widthPx: number): void {
    for (const angle of angles) {
      const [x, y] = rotate(normal, angle);
      this.line(at, [at[0] + x * ARROW_WING * this.px, at[1] + y * ARROW_WING * this.px], color, widthPx);
    }
  }
}

function curveColor(piece: ZlsPatternPiece, type: number, curve: ZlsPatternCurve): Rgba {
  if (type & BOUNDARY_TYPE_GRAIN) {
    return COLOR.grain;
  }
  if (type & BOUNDARY_TYPE_SEAM_ALLOWANCE) {
    return COLOR.seamAllowance;
  }
  let color: Rgba = piece.isUnfolded ? COLOR.curveUnfolded : piece.isMirrored ? COLOR.curveMirrored : COLOR.curve;
  if (type & (BOUNDARY_TYPE_INNER | BOUNDARY_TYPE_SEWLINE)) {
    const activated = curve.isActivate && isPieceActivated(piece);
    color = !activated ? COLOR.innerDeactivated : curve.angle === 180 ? COLOR.innerFlat : curve.angle < 180 ? COLOR.innerBelow180 : COLOR.innerAbove180;
  } else if (piece.isZipperBand) {
    color = COLOR.zipper;
  }
  if (curve.isStitch) {
    color = COLOR.stitch;
  }
  if (curve.isLogo) {
    color = COLOR.logo;
  }
  if (curve.hasElastic) {
    color = COLOR.elastic;
  }
  if (curve.hasWire) {
    color = COLOR.wire;
  }
  return color;
}

/** z-weave reads it from the first curve of the outline. */
function isPieceActivated(piece: ZlsPatternPiece): boolean {
  return piece.boundaries[0]?.curves[0]?.isActivate ?? true;
}

function paintMirrorBorder(painter: Painter, piece: ZlsPatternPiece): void {
  const outline = piece.boundaries[0];
  if (!piece.isMirrored || !outline) {
    return;
  }
  for (const curve of outline.curves) {
    painter.disc(curve.start.position, COLOR.mirrorBorder, MIRROR_BORDER_WIDTH);
    painter.stroke(COLOR.mirrorBorder, MIRROR_BORDER_WIDTH, () => painter.bezierPath(curve.bezier));
  }
}

function outlinePath(ctx: CanvasRenderingContext2D, { outline }: ZlsPatternBoundary): void {
  ctx.moveTo(outline[0], outline[1]);
  for (let i = 2; i + 5 < outline.length; i += 6) {
    ctx.bezierCurveTo(outline[i], outline[i + 1], outline[i + 2], outline[i + 3], outline[i + 4], outline[i + 5]);
  }
  ctx.closePath();
}

function paintFill(painter: Painter, piece: ZlsPatternPiece): void {
  const [outer, ...rest] = piece.boundaries;
  if (!piece.hasCloth || !outer) {
    return;
  }
  const { ctx } = painter;
  ctx.beginPath();
  outlinePath(ctx, outer);
  for (const boundary of rest) {
    if (boundary.type & BOUNDARY_TYPE_HOLE) {
      outlinePath(ctx, boundary);
    }
  }
  ctx.fillStyle = css(COLOR.surface);
  ctx.fill("evenodd");
}

function paintGrainLine(painter: Painter, curve: ZlsPatternCurve, color: Rgba): void {
  const start = curve.start.position;
  const end = curve.end.position;
  painter.arrow(start, bezierNormal(curve.bezier, 0), [-45, -135], color, GRAIN_WIDTH);
  painter.arrow(end, bezierNormal(curve.bezier, 1), [45, 135], color, GRAIN_WIDTH);
  painter.line(start, end, color, GRAIN_WIDTH);
}

function paintCurves(painter: Painter, piece: ZlsPatternPiece, showVertices: boolean): void {
  for (const boundary of piece.boundaries) {
    const { type } = boundary;
    for (const curve of boundary.curves) {
      const color = curveColor(piece, type, curve);
      const path = () => painter.bezierPath(curve.bezier);

      if (curve.bezier.isLine) {
        if (curve.isStitch) {
          painter.stroke(color, CURVE_WIDTH, path, [8 * 0.7, 8 * 0.3]);
        } else if (type & BOUNDARY_TYPE_GRAIN) {
          paintGrainLine(painter, curve, color);
        } else if (type & BOUNDARY_TYPE_SEAM_ALLOWANCE) {
          painter.stroke(color, SEAM_ALLOWANCE_WIDTH, path);
        } else if (type & BOUNDARY_TYPE_SEWLINE) {
          painter.stroke(color, CURVE_WIDTH, path, [4 * 0.7, 4 * 0.3]);
        } else {
          painter.stroke(color, CURVE_WIDTH, path);
        }
      } else if (curve.isStitch || type & BOUNDARY_TYPE_SEWLINE) {
        painter.stroke(color, CURVE_WIDTH, path, [16, 16]);
      } else if (type & BOUNDARY_TYPE_SEAM_ALLOWANCE) {
        painter.stroke(color, SEAM_ALLOWANCE_WIDTH, path);
      } else {
        painter.stroke(color, CURVE_WIDTH, path);
      }

      if (type & BOUNDARY_TYPE_SEAM_ALLOWANCE || piece.isZipperBand || !showVertices) {
        continue;
      }

      const isPatternBoundary = (type & BOUNDARY_TYPE_GRAIN) === 0 && (type & BOUNDARY_TYPE_SEWLINE) === 0;
      const scale = isPatternBoundary && !curve.isStitch ? VERTEX_SCALE : 1;
      for (const vertex of [curve.start, curve.end]) {
        const vertexColor = vertex.isSmooth ? COLOR.vertexSmooth : COLOR.vertex;
        if (vertex.isTurnPoint) {
          painter.square(vertex.position, vertexColor, (TURN_POINT_SIZE * scale) / 2);
        } else {
          painter.disc(vertex.position, vertexColor, VERTEX_SIZE * scale);
        }
      }
    }
  }
}

function paintSeamArrow(painter: Painter, { at, normal, reversed }: ZlsSeamArrow, color: Rgba): void {
  painter.arrow(at, normal, reversed ? [-45, -135] : [45, 135], color, SEAM.arrowWidth);
}

function paintSeam(painter: Painter, seam: ZlsSeam): void {
  const [r, g, b] = seam.color;
  const dashOn = SEAM.linkDash * SEAM.linkDashRatio;
  for (const [a, c] of seam.links) {
    painter.line(a, c, [r, g, b, 1], SEAM.linkWidth, [dashOn, SEAM.linkDash - dashOn]);
  }

  for (const group of seam.groups) {
    for (const part of group.parts) {
      painter.stroke([r, g, b, SEAM.partOpacity], SEAM.partWidth, () => painter.bezierPath(part));
    }
    if (group.arrow) {
      paintSeamArrow(painter, group.arrow, [r, g, b, SEAM.arrowOpacity]);
    }
    // Unhighlighted seams swap the end colors: a white dot in a ring of the seam color.
    for (const end of group.ends) {
      painter.disc(end, [255, 255, 255, 1], SEAM.endDiameter);
      painter.ring(end, [r, g, b, 1], SEAM.endDiameter / 2, SEAM.endRingWidth);
    }
  }
}

export function paintPatterns(ctx: CanvasRenderingContext2D, pxPerCm: number, pieces: ZlsPatternPiece[], seams: ZlsSeam[]): void {
  const painter = new Painter(ctx, pxPerCm);
  ctx.save();
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";

  const showVertices = pxPerCm >= MIN_PX_PER_CM_FOR_VERTICES;
  for (const piece of pieces) {
    paintMirrorBorder(painter, piece);
    paintFill(painter, piece);
    paintCurves(painter, piece, showVertices);
  }
  for (const seam of seams) {
    paintSeam(painter, seam);
  }

  ctx.restore();
}
