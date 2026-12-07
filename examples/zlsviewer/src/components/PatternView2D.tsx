import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Stage, Layer, Line, Circle } from "react-konva";
import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import type { ZlsPatternPiece } from "../format/pattern";

interface PatternView2DProps {
  pieces: ZlsPatternPiece[] | null;
}

const ZOOM_SCALE_BY = 1.05;
const MIN_SCALE = 0.05;
const MAX_SCALE = 50;

const GRID_SPACING_STEPS_CM = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
const GRID_TARGET_SPACING_PX = 60;
const GRID_LINE_COLOR = "#3f3f46";
const AXIS_LINE_COLOR = "#71717a";
const OUTLINE_STROKE_WIDTH_PX = 1.5;
const VERTEX_DOT_DIAMETER_PX = 4;
const VERTEX_DOT_COLOR = "#e4e4e77a";

interface ViewTransform {
  scaleX: number;
  scaleY: number;
  x: number;
  y: number;
}

interface GridLine {
  key: string;
  points: number[];
  stroke: string;
  strokeWidth: number;
}

function pickGridSpacing(pxPerCm: number): number {
  for (const step of GRID_SPACING_STEPS_CM) {
    if (step * pxPerCm >= GRID_TARGET_SPACING_PX) {
      return step;
    }
  }
  return GRID_SPACING_STEPS_CM[GRID_SPACING_STEPS_CM.length - 1];
}

function computeGridLines(view: ViewTransform, width: number, height: number): GridLine[] | null {
  const { scaleX, scaleY, x, y } = view;
  if (!scaleX || !scaleY || width === 0 || height === 0) {
    return null;
  }

  const pxPerCm = Math.abs(scaleX);
  const spacing = pickGridSpacing(pxPerCm);

  const worldX0 = (0 - x) / scaleX;
  const worldX1 = (width - x) / scaleX;
  const worldY0 = (0 - y) / scaleY;
  const worldY1 = (height - y) / scaleY;
  const minX = Math.min(worldX0, worldX1);
  const maxX = Math.max(worldX0, worldX1);
  const minY = Math.min(worldY0, worldY1);
  const maxY = Math.max(worldY0, worldY1);

  const strokeWidth = 1 / pxPerCm;
  const axisStrokeWidth = 1.5 / pxPerCm;
  const halfSpacing = spacing / 2;

  const lines: GridLine[] = [];

  const firstX = Math.floor(minX / spacing) * spacing;
  for (let gx = firstX; gx <= maxX; gx += spacing) {
    const isAxis = Math.abs(gx) < halfSpacing;
    lines.push({
      key: `v${gx}`,
      points: [gx, minY, gx, maxY],
      stroke: isAxis ? AXIS_LINE_COLOR : GRID_LINE_COLOR,
      strokeWidth: isAxis ? axisStrokeWidth : strokeWidth,
    });
  }

  const firstY = Math.floor(minY / spacing) * spacing;
  for (let gy = firstY; gy <= maxY; gy += spacing) {
    const isAxis = Math.abs(gy) < halfSpacing;
    lines.push({
      key: `h${gy}`,
      points: [minX, gy, maxX, gy],
      stroke: isAxis ? AXIS_LINE_COLOR : GRID_LINE_COLOR,
      strokeWidth: isAxis ? axisStrokeWidth : strokeWidth,
    });
  }

  return lines;
}

function extractVertices(outline: number[]): number[] {
  const vertices = [outline[0], outline[1]];
  for (let i = 2; i < outline.length; i += 6) {
    vertices.push(outline[i + 4], outline[i + 5]);
  }
  return vertices;
}

function computeBoundingBox(pieces: ZlsPatternPiece[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const piece of pieces) {
    for (const outline of piece.outlines) {
      for (let i = 0; i < outline.length; i += 2) {
        minX = Math.min(minX, outline[i]);
        maxX = Math.max(maxX, outline[i]);
        minY = Math.min(minY, outline[i + 1]);
        maxY = Math.max(maxY, outline[i + 1]);
      }
    }
  }

  return isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

export function PatternView2D({ pieces }: PatternView2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Konva mutates the stage directly on drag/zoom; syncView copies it here for the grid.
  const [view, setView] = useState<ViewTransform>({ scaleX: 1, scaleY: -1, x: 0, y: 0 });

  const syncView = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    setView({ scaleX: stage.scaleX(), scaleY: stage.scaleY(), x: stage.x(), y: stage.y() });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The board is Y-up and the canvas Y-down, so scaleY is always -scaleX.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !pieces || size.width === 0 || size.height === 0) {
      return;
    }

    const bbox = computeBoundingBox(pieces);
    if (!bbox) {
      return;
    }

    const paddingPx = 40;
    const contentWidth = Math.max(bbox.maxX - bbox.minX, 1);
    const contentHeight = Math.max(bbox.maxY - bbox.minY, 1);
    const fitScale = Math.min((size.width - paddingPx * 2) / contentWidth, (size.height - paddingPx * 2) / contentHeight);

    const centerX = (bbox.minX + bbox.maxX) / 2;
    const centerY = (bbox.minY + bbox.maxY) / 2;

    stage.scale({ x: fitScale, y: -fitScale });
    stage.position({ x: size.width / 2 - centerX * fitScale, y: size.height / 2 + centerY * fitScale });
    stage.batchDraw();
    syncView();
  }, [pieces, size.width, size.height, syncView]);

  const onWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    const pointer = stage.getPointerPosition();
    if (!pointer) {
      return;
    }

    // Use each axis's own signed scale: Y is flipped, and sharing one makes zoom drift off the cursor.
    const oldScaleX = stage.scaleX();
    const oldScaleY = stage.scaleY();
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const factor = direction > 0 ? ZOOM_SCALE_BY : 1 / ZOOM_SCALE_BY;
    const newMagnitude = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.abs(oldScaleX) * factor));
    const newScaleX = Math.sign(oldScaleX) * newMagnitude;
    const newScaleY = Math.sign(oldScaleY) * newMagnitude;

    const worldPoint = { x: (pointer.x - stage.x()) / oldScaleX, y: (pointer.y - stage.y()) / oldScaleY };

    stage.scale({ x: newScaleX, y: newScaleY });
    stage.position({ x: pointer.x - worldPoint.x * newScaleX, y: pointer.y - worldPoint.y * newScaleY });
    stage.batchDraw();
    syncView();
  };

  const gridLines = useMemo(() => computeGridLines(view, size.width, size.height), [view, size.width, size.height]);

  // Not a zero-length round-cap line with strokeScaleEnabled: Chromium doesn't draw those.
  const vertexDots = useMemo(() => {
    if (!pieces) {
      return [];
    }
    const pxPerCm = Math.abs(view.scaleX);
    if (!pxPerCm) {
      return [];
    }
    const radius = VERTEX_DOT_DIAMETER_PX / 2 / pxPerCm;
    const dots: { key: string; x: number; y: number; radius: number }[] = [];
    pieces.forEach((piece, pieceIndex) => {
      piece.outlines.forEach((outline, outlineIndex) => {
        const vertices = extractVertices(outline);
        for (let i = 0; i < vertices.length; i += 2) {
          dots.push({ key: `${pieceIndex}-${outlineIndex}-${i / 2}`, x: vertices[i], y: vertices[i + 1], radius });
        }
      });
    });
    return dots;
  }, [pieces, view.scaleX]);

  const scaleBar = useMemo(() => {
    const pxPerCm = Math.abs(view.scaleX);
    if (!pxPerCm) {
      return null;
    }
    const spacingCm = pickGridSpacing(pxPerCm);
    return { widthPx: spacingCm * pxPerCm, cm: spacingCm };
  }, [view.scaleX]);

  return (
    <div ref={containerRef} style={{ width: "100%", height: "100%", background: "#1c1c1e", position: "relative" }}>
      {!pieces ? (
        <div className="empty-pane">
          <span>No pattern pieces loaded</span>
        </div>
      ) : (
        <>
          <Stage ref={stageRef} width={size.width} height={size.height} draggable onWheel={onWheel} onDragMove={syncView}>
            <Layer listening={false}>
              {gridLines?.map((line) => <Line key={line.key} points={line.points} stroke={line.stroke} strokeWidth={line.strokeWidth} />)}
            </Layer>
            <Layer>
              {pieces.map((piece, pieceIndex) =>
                piece.outlines.map((outline, outlineIndex) => (
                  <Line
                    key={`${pieceIndex}-${outlineIndex}`}
                    points={outline}
                    bezier
                    closed
                    fill={outlineIndex === 0 ? "rgba(200,200,210,0.08)" : undefined}
                    stroke="#c8c8d288"
                    strokeWidth={OUTLINE_STROKE_WIDTH_PX}
                    strokeScaleEnabled={false}
                  />
                )),
              )}
            </Layer>
            <Layer listening={false}>
              {vertexDots.map((dot) => (
                <Circle key={dot.key} x={dot.x} y={dot.y} radius={dot.radius} fill={VERTEX_DOT_COLOR} />
              ))}
            </Layer>
          </Stage>
          {scaleBar ? (
            <div className="pattern-scale-bar">
              <div className="pattern-scale-bar-track" style={{ width: scaleBar.widthPx }}>
                <div className="pattern-scale-bar-tick" style={{ left: 0 }} />
                <div className="pattern-scale-bar-tick" style={{ right: 0 }} />
              </div>
              <span>{Number.isInteger(scaleBar.cm) ? scaleBar.cm : scaleBar.cm.toFixed(1)} cm</span>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
