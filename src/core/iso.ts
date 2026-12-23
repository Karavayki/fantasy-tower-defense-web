/** Isometric grid maths and the road (from the helpers at the top of entities.py). */
import { COLS, ISO_HH, ISO_HW, ISO_X0, ISO_Y0, PATH_WAYPOINTS, ROWS } from "./config";

export type Cell = readonly [number, number];

/** Screen position of a tile's centre (top face). */
export function gridToPixel(col: number, row: number): [number, number] {
  return [ISO_X0 + (col - row) * ISO_HW, ISO_Y0 + (col + row) * ISO_HH];
}

/** The tile under a screen point, or [-1, -1] off the board. */
export function pixelToGrid(px: number, py: number): [number, number] {
  const dx = (px - ISO_X0) / ISO_HW;
  const dy = (py - ISO_Y0) / ISO_HH;
  const col = pyRound((dx + dy) / 2);
  const row = pyRound((dy - dx) / 2);
  if (col >= 0 && col < COLS && row >= 0 && row < ROWS) return [col, row];
  return [-1, -1];
}

/** Python's round(): halves go to the even neighbour. */
export function pyRound(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export const inGrid = (c: number, r: number) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
export const cellKey = (c: number, r: number) => c * 100 + r;

/**
 * Distance on the ground between two screen points. A circle on the ground looks like an
 * ellipse twice as wide as tall in this projection, so vertical screen offsets count double.
 * The scale is chosen so that a tower reaches exactly as many tiles along the grid lines
 * (where the road runs) as the original game's screen-space circle did: one tile step,
 * (24, 12) pixels, measures sqrt(24^2 + 12^2) = 26.8, as before.
 */
const GX = 0.625; // (24^2 + 12^2) / (24^2 + 4 * 12^2)
export function groundDist(dx: number, dy: number): number {
  return Math.sqrt(GX * dx * dx + 4 * GX * dy * dy);
}

/** Half-width and half-height on screen of the ground ellipse with reach r. */
export function rangeEllipse(r: number): [number, number] {
  return [r / Math.sqrt(GX), r / Math.sqrt(4 * GX)];
}

export function computePathCells(waypoints: readonly Cell[]): Set<number> {
  const cells = new Set<number>();
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [c1, r1] = waypoints[i];
    const [c2, r2] = waypoints[i + 1];
    if (c1 === c2) {
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) if (inGrid(c1, r)) cells.add(cellKey(c1, r));
    } else {
      for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) if (inGrid(c, r1)) cells.add(cellKey(c, r1));
    }
  }
  return cells;
}

export const PATH_CELLS = computePathCells(PATH_WAYPOINTS);
export const isPath = (c: number, r: number) => PATH_CELLS.has(cellKey(c, r));

/** Waypoints in screen pixels. */
export const PATH_PX: readonly (readonly [number, number])[] = PATH_WAYPOINTS.map(([c, r]) => gridToPixel(c, r));

/** Length of the whole road in pixels, and how far along it each waypoint is. */
export const PATH_LEN_AT: readonly number[] = (() => {
  const out = [0];
  for (let i = 1; i < PATH_PX.length; i++) out.push(out[i - 1] + Math.hypot(PATH_PX[i][0] - PATH_PX[i - 1][0], PATH_PX[i][1] - PATH_PX[i - 1][1]));
  return out;
})();
export const PATH_LEN = PATH_LEN_AT[PATH_LEN_AT.length - 1];

/**
 * The gate the goblins head for: it stands on the board's edge where the road leaves it, with a
 * post on each side of the road (back post first), so the goblins walk through it.
 */
export function gatePosts(): { x: number; y: number; posts: [[number, number], [number, number]] } {
  const n = PATH_WAYPOINTS.length;
  const [ac, ar] = PATH_WAYPOINTS[n - 2];
  const [bc, br] = PATH_WAYPOINTS[n - 1];
  const dc = Math.sign(bc - ac);
  const dr = Math.sign(br - ar);
  // the middle of the edge between the last road tile on the board and the first one off it
  const ec = bc - dc * 0.5;
  const er = br - dr * 0.5;
  const [x, y] = gridToPixel(ec, er);
  // across the road is a quarter turn on the grid; the posts stand just outside its edges
  const k = 0.55;
  const a = gridToPixel(ec - dr * k, er + dc * k);
  const b = gridToPixel(ec + dr * k, er - dc * k);
  const posts: [[number, number], [number, number]] = a[1] <= b[1] ? [a, b] : [b, a];
  return { x, y, posts };
}
