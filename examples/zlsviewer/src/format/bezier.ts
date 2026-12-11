export type Point2 = [number, number];

export interface Bezier {
  points: [Point2, Point2, Point2, Point2];
  /** Straight from P0 to P3; P1/P2 carry no meaning. */
  isLine: boolean;
}

const ARC_SAMPLES = 64;

export function bezierEvaluate({ points: [p0, p1, p2, p3], isLine }: Bezier, t: number): Point2 {
  if (isLine) {
    return [p0[0] + (p3[0] - p0[0]) * t, p0[1] + (p3[1] - p0[1]) * t];
  }
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function bezierDerivative({ points: [p0, p1, p2, p3], isLine }: Bezier, t: number): Point2 {
  if (isLine) {
    return [p3[0] - p0[0], p3[1] - p0[1]];
  }
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  return [a * (p1[0] - p0[0]) + b * (p2[0] - p1[0]) + c * (p3[0] - p2[0]), a * (p1[1] - p0[1]) + b * (p2[1] - p1[1]) + c * (p3[1] - p2[1])];
}

/** The tangent turned +90°, unit length. */
export function bezierNormal(bezier: Bezier, t: number): Point2 {
  const [dx, dy] = bezierDerivative(bezier, t);
  const length = Math.hypot(dx, dy) || 1;
  return [-dy / length, dx / length];
}

/** Arc length from P0 at each of ARC_SAMPLES + 1 evenly spaced parameters. */
function arcTable(bezier: Bezier): number[] {
  const table = [0];
  let previous = bezierEvaluate(bezier, 0);
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const point = bezierEvaluate(bezier, i / ARC_SAMPLES);
    table.push(table[i - 1] + Math.hypot(point[0] - previous[0], point[1] - previous[1]));
    previous = point;
  }
  return table;
}

const arcTables = new WeakMap<Bezier, number[]>();

function cachedArcTable(bezier: Bezier): number[] {
  let table = arcTables.get(bezier);
  if (!table) {
    table = arcTable(bezier);
    arcTables.set(bezier, table);
  }
  return table;
}

export function bezierLength(bezier: Bezier): number {
  const table = cachedArcTable(bezier);
  return table[table.length - 1];
}

/** Bézier parameter at an arc-length fraction from P0. */
export function bezierParamAtFraction(bezier: Bezier, fraction: number): number {
  if (bezier.isLine || fraction <= 0 || fraction >= 1) {
    return Math.min(1, Math.max(0, fraction));
  }
  const table = cachedArcTable(bezier);
  const target = fraction * table[table.length - 1];
  let lo = 0;
  let hi = table.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid] < target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const span = table[hi] - table[lo];
  const r = span > 0 ? (target - table[lo]) / span : 0;
  return (lo + r) / ARC_SAMPLES;
}

function lerp(a: Point2, b: Point2, t: number): Point2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The piece between two parameters, in the order given. */
export function bezierCut(bezier: Bezier, t0: number, t1: number): Bezier {
  if (bezier.isLine) {
    const [p0, , , p3] = bezier.points;
    const a = lerp(p0, p3, t0);
    const b = lerp(p0, p3, t1);
    return { points: [a, a, b, b], isLine: true };
  }
  // de Casteljau: keep the tail from t0, then the head of that up to t1.
  const [p0, p1, p2, p3] = bezier.points;
  const splitTail = (q0: Point2, q1: Point2, q2: Point2, q3: Point2, t: number): [Point2, Point2, Point2, Point2] => {
    const a = lerp(q0, q1, t);
    const b = lerp(q1, q2, t);
    const c = lerp(q2, q3, t);
    const d = lerp(a, b, t);
    const e = lerp(b, c, t);
    return [lerp(d, e, t), e, c, q3];
  };
  const splitHead = (q0: Point2, q1: Point2, q2: Point2, q3: Point2, t: number): [Point2, Point2, Point2, Point2] => {
    const a = lerp(q0, q1, t);
    const b = lerp(q1, q2, t);
    const c = lerp(q2, q3, t);
    const d = lerp(a, b, t);
    const e = lerp(b, c, t);
    return [q0, a, d, lerp(d, e, t)];
  };
  const lo = Math.min(t0, t1);
  const hi = Math.max(t0, t1);
  const tail = splitTail(p0, p1, p2, p3, lo);
  const head = lo < 1 ? splitHead(...tail, (hi - lo) / (1 - lo)) : tail;
  const points: [Point2, Point2, Point2, Point2] = t0 <= t1 ? head : [head[3], head[2], head[1], head[0]];
  return { points, isLine: false };
}
