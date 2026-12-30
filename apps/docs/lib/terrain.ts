// The contour map behind the hero and the closing call: a few hills on a
// height field, drawn as contour lines by marching squares. The hills drift
// slowly, a pointer raises a hill of its own, and a new seed moves the hills
// to a new landscape, the way changing a provider changes what lies beneath
// the same calls.

export interface Hill {
  x: number;
  y: number;
  /** Height at the summit. */
  height: number;
  /** Spread, in pixels. */
  spread: number;
}

/** Deterministic randomness, so a seed always draws the same landscape. */
const mulberry32 = (seed: number) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * One main summit, up and to the right where the hero has open paper, and
 * three lower hills around it. Positions are fractions of the drawing, so the same seed
 * fits any size.
 */
export const landscape = (seed: number): Hill[] => {
  const random = mulberry32(seed * 7919 + 17);

  const main: Hill = {
    height: 1.25,
    spread: 0.11 + random() * 0.03,
    x: 0.6 + (random() - 0.5) * 0.14,
    y: 0.34 + (random() - 0.5) * 0.12,
  };

  const others = Array.from({ length: 3 }, (_, index): Hill => {
    const angle = (index / 3) * Math.PI * 2 + random() * 1.4;
    const reach = 0.3 + random() * 0.14;

    return {
      height: 0.55 + random() * 0.35,
      spread: 0.06 + random() * 0.04,
      x: main.x + Math.cos(angle) * reach,
      y: main.y + Math.sin(angle) * reach * 0.8,
    };
  });

  return [main, ...others];
};

export const lerpHills = (from: Hill[], to: Hill[], p: number): Hill[] =>
  to.map((hill, index) => {
    const start = from[index] ?? hill;

    return {
      height: start.height + (hill.height - start.height) * p,
      spread: start.spread + (hill.spread - start.spread) * p,
      x: start.x + (hill.x - start.x) * p,
      y: start.y + (hill.y - start.y) * p,
    };
  });

export interface FieldInput {
  hills: Hill[];
  width: number;
  height: number;
  /** Seconds since the drawing started, for the drift. */
  time: number;
  /** The pointer's hill, in pixels, or none. */
  pointer: { x: number; y: number; height: number } | null;
}

/** Spacing between samples of the field, in CSS pixels. */
export const CELL = 9;

/** Contour interval, in the field's units. Every fourth line is an index contour. */
export const INTERVAL = 0.085;

/**
 * Samples the height field on a grid. Each hill falls off as 1 / (1 + r²/s²),
 * a sharp summit with long slopes, so the rings space out evenly instead of
 * crowding the flanks of a flat top. A gentle warp of the coordinates bends
 * the rings so they read as ground, not as circles.
 */
export const sampleField = ({
  height,
  hills,
  pointer,
  time,
  width,
}: FieldInput) => {
  const columns = Math.ceil(width / CELL) + 1;
  const rows = Math.ceil(height / CELL) + 1;
  const values = new Float32Array(columns * rows);
  const scale = Math.max(width, height);

  const placed = hills.map((hill, index) => {
    // Each hill wanders on its own slow loop, a few pixels at a time.
    const phase = index * 1.7;

    return {
      height: hill.height,
      spread2: (hill.spread * scale) ** 2,
      x: hill.x * width + Math.sin(time * 0.05 + phase) * scale * 0.018,
      y: hill.y * height + Math.cos(time * 0.04 + phase * 1.3) * scale * 0.014,
    };
  });

  const pointerSpread2 = (scale * 0.05) ** 2;

  for (let row = 0; row < rows; row += 1) {
    const py = row * CELL;

    for (let column = 0; column < columns; column += 1) {
      const px = column * CELL;
      const wx = px + Math.sin(py / 97 + time * 0.03) * 16;
      const wy = py + Math.cos(px / 113 - time * 0.025) * 14;
      let value = 0;

      for (const hill of placed) {
        const dx = wx - hill.x;
        const dy = wy - hill.y;
        value += hill.height / (1 + (dx * dx + dy * dy) / hill.spread2);
      }

      if (pointer !== null && pointer.height > 0.001) {
        const dx = px - pointer.x;
        const dy = py - pointer.y;
        value += pointer.height / (1 + (dx * dx + dy * dy) / pointerSpread2);
      }

      values[row * columns + column] = value;
    }
  }

  return { columns, rows, values };
};

type Segment = [number, number, number, number];

/**
 * The edges each marching-squares case joins, in pairs: 0 top, 1 right,
 * 2 bottom, 3 left. The two saddles, 5 and 10, join all four.
 */
const CASES: readonly (readonly number[])[] = [
  [],
  [3, 2],
  [2, 1],
  [3, 1],
  [0, 1],
  [3, 0, 2, 1],
  [0, 2],
  [3, 0],
  [3, 0],
  [0, 2],
  [0, 1, 3, 2],
  [0, 1],
  [3, 1],
  [2, 1],
  [3, 2],
  [],
];

/**
 * The contour segments at one level, by marching squares with linear
 * interpolation along each cell edge.
 */
export const contourSegments = (
  { columns, rows, values }: ReturnType<typeof sampleField>,
  level: number
): Segment[] => {
  const segments: Segment[] = [];

  const at = (column: number, row: number) =>
    values[row * columns + column] ?? 0;

  const cross = (a: number, b: number) => (level - a) / (b - a);

  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const tl = at(column, row);
      const tr = at(column + 1, row);
      const br = at(column + 1, row + 1);
      const bl = at(column, row + 1);

      const code =
        (tl > level ? 8 : 0) |
        (tr > level ? 4 : 0) |
        (br > level ? 2 : 0) |
        (bl > level ? 1 : 0);

      const pairs = CASES[code] ?? [];
      const x = column * CELL;
      const y = row * CELL;

      // Where the level crosses each edge: top, right, bottom, left.
      const edges = [
        x + cross(tl, tr) * CELL,
        y,
        x + CELL,
        y + cross(tr, br) * CELL,
        x + cross(bl, br) * CELL,
        y + CELL,
        x,
        y + cross(tl, bl) * CELL,
      ];

      for (let index = 0; index < pairs.length; index += 2) {
        const from = (pairs[index] ?? 0) * 2;
        const to = (pairs[index + 1] ?? 0) * 2;
        segments.push([
          edges[from] ?? 0,
          edges[from + 1] ?? 0,
          edges[to] ?? 0,
          edges[to + 1] ?? 0,
        ]);
      }
    }
  }

  return segments;
};
