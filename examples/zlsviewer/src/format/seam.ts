import type { ZlsSceneObjects } from "./sceneObjects";
import { bezierCut, bezierEvaluate, bezierLength, bezierNormal, bezierParamAtFraction } from "./bezier";
import type { Bezier, Point2 } from "./bezier";
import { compareUuidStrings } from "./pattern";
import type { ZlsPatternCurve, ZlsPatternPiece } from "./pattern";

// spec/1.x/README.md section 6.5. The drawing follows z-weave's 2D pattern view.

interface SeamPartJson {
  curve: string;
  t0: number;
  t1: number;
}

interface SeamJson {
  seam?: [SeamPartJson[][], SeamPartJson[][]];
}

/** z-weave does not store seam colors: it deals them from this table, in UUID order, as it loads a scene. */
const SEAM_COLORS: [number, number, number][] = [
  [217, 105, 105], [201, 77, 68], [192, 64, 66], [250, 128, 46], [170, 80, 38], [232, 195, 46],
  [182, 165, 49], [187, 209, 107], [123, 188, 99], [77, 152, 85], [68, 170, 158], [0, 171, 184],
  [81, 84, 238], [81, 84, 238], [61, 113, 182], [94, 101, 240], [61, 61, 211], [206, 132, 162],
  [186, 94, 131], [133, 52, 85], [156, 137, 175], [138, 103, 173], [109, 68, 105],
];

const MIN_PART_LENGTH_CM = 0.01;
const ARROW_POSITION = 0.2;

interface SeamPart {
  curve: ZlsPatternCurve;
  /** Arc-length fractions from P0; `t0 > t1` runs backwards. */
  t0: number;
  t1: number;
}

export interface ZlsSeamArrow {
  at: Point2;
  /** The curve's normal there; the wings are it turned ±45° and ±135°. */
  normal: Point2;
  reversed: boolean;
}

export interface ZlsSeamGroup {
  parts: Bezier[];
  arrow: ZlsSeamArrow | null;
  ends: [Point2, Point2];
}

export interface ZlsSeam {
  uuid: string;
  color: [number, number, number];
  /** Where the two sides meet, drawn as dashed lines. */
  links: [Point2, Point2][];
  groups: ZlsSeamGroup[];
}

function partPoint({ curve, t0, t1 }: SeamPart, r: number): Point2 {
  return bezierEvaluate(curve.bezier, bezierParamAtFraction(curve.bezier, t0 + (t1 - t0) * r));
}

function partLength({ curve, t0, t1 }: SeamPart): number {
  return bezierLength(curve.bezier) * Math.abs(t1 - t0);
}

function seamGroup(parts: SeamPart[]): ZlsSeamGroup {
  const beziers = parts.map(({ curve, t0, t1 }) => bezierCut(curve.bezier, bezierParamAtFraction(curve.bezier, t0), bezierParamAtFraction(curve.bezier, t1)));

  // One part: 20% along it in Bézier parameter. Several: the part at 20% of the group's length.
  let arrowPart = parts[0];
  let ratio = ARROW_POSITION;
  if (parts.length > 1) {
    const lengths = parts.map(partLength);
    const target = lengths.reduce((sum, length) => sum + length, 0) * ARROW_POSITION;
    let before = 0;
    for (let k = 0; k < parts.length; k++) {
      if (before + lengths[k] > target) {
        arrowPart = parts[k];
        ratio = (target - before) / lengths[k];
        break;
      }
      before += lengths[k];
    }
  }
  const { curve, t0, t1 } = arrowPart;
  const reversed = t0 > t1;
  const st = bezierParamAtFraction(curve.bezier, t0);
  const et = bezierParamAtFraction(curve.bezier, t1);
  const t = reversed ? et + (1 - ratio) * (st - et) : st + ratio * (et - st);
  const arrow: ZlsSeamArrow = { at: bezierEvaluate(curve.bezier, t), normal: bezierNormal(curve.bezier, t), reversed };

  return { parts: beziers, arrow, ends: [partPoint(parts[0], 0), partPoint(parts[parts.length - 1], 1)] };
}

interface Side {
  parts: SeamPart[];
  /** Per part, the index of its group. */
  groups: number[];
  /** Cumulative length fractions: 0, then the end of each part. */
  divisions: number[];
  total: number;
}

function sideOf(groups: SeamPart[][]): Side {
  const side: Side = { parts: [], groups: [], divisions: [0], total: 0 };
  groups.forEach((group, groupIndex) => {
    for (const part of group) {
      const length = partLength(part);
      if (length <= MIN_PART_LENGTH_CM) {
        continue;
      }
      side.parts.push(part);
      side.groups.push(groupIndex);
      side.total += length;
      side.divisions.push(side.total);
    }
  });
  side.divisions = side.divisions.map((d) => (side.total > 0 ? d / side.total : 0));
  return side;
}

/** Adds to each list the divisions of the other it has nothing close to. */
function commonDivisions(list1: number[], list2: number[], tolerance: number): void {
  const mapLR = new Map<number, number>([[0, 0], [list1.length - 1, list2.length - 1]]);
  const mapRL = new Map<number, number>([[0, 0], [list2.length - 1, list1.length - 1]]);

  const findClose = (list: number[], map: Map<number, number>, value: number): number => {
    let found = -1;
    let minGap = 0;
    for (let i = 0; i < list.length; i++) {
      const gap = Math.abs(list[i] - value);
      if (map.has(i) || gap >= tolerance) {
        continue;
      }
      if (found === -1 || gap < minGap) {
        found = i;
        minGap = gap;
      }
    }
    return found;
  };

  for (const [l1, l2, m1, m2] of [[list1, list2, mapLR, mapRL], [list2, list1, mapRL, mapLR]] as const) {
    for (let k = 0; k < l1.length; k++) {
      if (m1.has(k)) {
        continue;
      }
      let index = findClose(l2, m2, l1[k]);
      if (index === -1) {
        l2.push(l1[k]);
        index = l2.length - 1;
      }
      m1.set(k, index);
      m2.set(index, k);
    }
  }

  list1.sort((a, b) => a - b);
  list2.sort((a, b) => a - b);
}

function pointAtFraction(side: Side, fraction: number): { point: Point2; group: number } {
  for (let i = 0; i < side.parts.length; i++) {
    const from = side.divisions[i];
    const to = side.divisions[i + 1];
    if (fraction <= to || i === side.parts.length - 1) {
      const r = to > from ? (fraction - from) / (to - from) : 0;
      return { point: partPoint(side.parts[i], Math.min(1, Math.max(0, r))), group: side.groups[i] };
    }
  }
  return { point: [0, 0], group: 0 };
}

/**
 * Both sides are split at the same length fractions and linked at each split, but a split inside one group on
 * both sides is dropped: what is left is the two ends and every group boundary.
 */
function seamLinks(groups0: SeamPart[][], groups1: SeamPart[][]): [Point2, Point2][] {
  const side0 = sideOf(groups0);
  const side1 = sideOf(groups1);
  if (side0.divisions.length < 2 || side1.divisions.length < 2) {
    return [];
  }

  const divisions0 = [...side0.divisions];
  const divisions1 = [...side1.divisions];
  commonDivisions(divisions0, divisions1, Math.min(0.1, 0.5 / Math.min(side0.total, side1.total)));
  if (divisions0.length !== divisions1.length) {
    return [];
  }

  const segmentGroup = (side: Side, divisions: number[], k: number) => pointAtFraction(side, (divisions[k] + divisions[k + 1]) / 2).group;
  const links: [Point2, Point2][] = [];
  const last = divisions0.length - 1;
  for (let k = 0; k <= last; k++) {
    const keep =
      k === 0 ||
      k === last ||
      segmentGroup(side0, divisions0, k - 1) !== segmentGroup(side0, divisions0, k) ||
      segmentGroup(side1, divisions1, k - 1) !== segmentGroup(side1, divisions1, k);
    if (keep) {
      links.push([pointAtFraction(side0, divisions0[k]).point, pointAtFraction(side1, divisions1[k]).point]);
    }
  }
  return links;
}

/** In the order z-weave draws them. */
export function zlsReadSeams(sceneObjects: ZlsSceneObjects, pieces: ZlsPatternPiece[]): ZlsSeam[] {
  const seamsJson = (sceneObjects.seams ?? {}) as Record<string, SeamJson>;
  const curves = new Map<string, ZlsPatternCurve>();
  for (const piece of pieces) {
    for (const boundary of piece.boundaries) {
      for (const curve of boundary.curves) {
        curves.set(curve.uuid, curve);
      }
    }
  }

  const resolve = (groups: SeamPartJson[][] | undefined): SeamPart[][] =>
    (groups ?? [])
      .map((group) =>
        (group ?? []).flatMap((part) => {
          const curve = curves.get(part.curve);
          return curve ? [{ curve, t0: part.t0, t1: part.t1 }] : [];
        }),
      )
      .filter((group) => group.length > 0);

  const seams: ZlsSeam[] = [];
  Object.keys(seamsJson)
    .sort(compareUuidStrings)
    .forEach((uuid, index) => {
      const [side0, side1] = seamsJson[uuid].seam ?? [];
      const groups0 = resolve(side0);
      const groups1 = resolve(side1);
      seams.push({
        uuid,
        color: SEAM_COLORS[index % SEAM_COLORS.length],
        links: seamLinks(groups0, groups1),
        groups: [...groups0, ...groups1].map(seamGroup),
      });
    });

  return seams.reverse();
}
