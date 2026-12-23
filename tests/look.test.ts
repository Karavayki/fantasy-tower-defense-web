/**
 * Where things are drawn relative to the board (two things An spotted on the live game):
 * the gate stood along the road instead of across it, and walking goblins' feet landed half a
 * tile towards the viewer, off the middle of the road.
 */
import { describe, expect, it } from "vitest";
import { ISO_HH, ISO_HW, ISO_X0, ISO_Y0, PATH_WAYPOINTS } from "../src/core/config";
import { Enemy, WALKER_BODY } from "../src/core/entities";
import { gatePosts, isPath } from "../src/core/iso";
import { Rng } from "../src/core/rng";
import { drawWalker, LOOKS } from "../src/render/art";

/** Fractional grid position of a screen point (the inverse of gridToPixel). */
function toGrid(x: number, y: number): [number, number] {
  const dx = (x - ISO_X0) / ISO_HW;
  const dy = (y - ISO_Y0) / ISO_HH;
  return [(dx + dy) / 2, (dy - dx) / 2];
}

/** A stand-in canvas that only records the points drawn, to find a picture's lowest point. */
function recorder() {
  const pts: [number, number][] = [];
  let tx = 0;
  let ty = 0;
  const stack: [number, number][] = [];
  const grad = { addColorStop() {} };
  const api: Record<string, unknown> = {
    save: () => stack.push([tx, ty]),
    restore: () => ([tx, ty] = stack.pop() ?? [0, 0]),
    translate: (x: number, y: number) => {
      tx += x;
      ty += y;
    },
    moveTo: (x: number, y: number) => pts.push([x + tx, y + ty]),
    lineTo: (x: number, y: number) => pts.push([x + tx, y + ty]),
    ellipse: (x: number, y: number, _rx: number, ry: number) => pts.push([x + tx, y + ty + ry]),
    arc: (x: number, y: number, r: number) => pts.push([x + tx, y + ty + r]),
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
  };
  const g = new Proxy(api, {
    get: (o, k: string) => (k in o ? o[k] : () => undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return { g, lowest: () => Math.max(...pts.map((p) => p[1])) };
}

describe("the gate", () => {
  it("stands across the road where it leaves the board, a post on each side", () => {
    const n = PATH_WAYPOINTS.length;
    const [ac, ar] = PATH_WAYPOINTS[n - 2];
    const [bc, br] = PATH_WAYPOINTS[n - 1];
    const along: [number, number] = [Math.sign(bc - ac), Math.sign(br - ar)];
    const across: [number, number] = [-along[1], along[0]];
    const { x, y, posts } = gatePosts();
    const [gc, gr] = toGrid(x, y);
    // on the edge between the last road tile on the board and the one beyond it
    expect(isPath(Math.round(gc - along[0] * 0.5), Math.round(gr - along[1] * 0.5))).toBe(true);
    const off = posts.map(([px, py]) => {
      const [c, r] = toGrid(px, py);
      return [(c - gc) * along[0] + (r - gr) * along[1], (c - gc) * across[0] + (r - gr) * across[1]];
    });
    for (const [a, s] of off) {
      expect(Math.abs(a)).toBeLessThan(1e-9); // not along the road: that was the 90 degree turn
      expect(Math.abs(s)).toBeGreaterThanOrEqual(0.5); // outside the road's edge
    }
    expect(Math.sign(off[0][1])).toBe(-Math.sign(off[1][1])); // one on each side
    expect(posts[0][1]).toBeLessThanOrEqual(posts[1][1]); // back post first, so it is drawn behind
  });
});

describe("walking goblins", () => {
  it("stand with their feet on the middle of the road", () => {
    const e = new Enemy({ hp: 10, speed: 0, reward: 1 }, new Rng(1));
    expect(e.y - e.visualY).toBe(WALKER_BODY); // the body is drawn above the spot on the road
    for (const look of LOOKS.filter((l) => l !== "flyer" && l !== "flyBomber")) {
      for (let f = 0; f < 16; f++) {
        const r = recorder();
        drawWalker(r.g, look, (f / 16) * Math.PI * 2);
        // how far below the spot on the road the lowest boot reaches
        const feet = r.lowest() - WALKER_BODY;
        expect(feet).toBeGreaterThan(-2);
        expect(feet).toBeLessThan(ISO_HH / 2); // within the middle half of the road tile
      }
    }
  });
});
