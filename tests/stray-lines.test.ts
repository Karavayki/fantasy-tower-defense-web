/**
 * PixiJS starts the next path at a stale "last point" after fill()/stroke(), so a bare arc()
 * draws a straight line from somewhere else on screen to the arc's start (seen in the puppy
 * port as "ugly across-screen lines"). arcStroke() moves to the arc's start first; this checks
 * it and that the renderer has no bare arc. The browser tests also audit every Graphics' bounds
 * on every drawn frame (?audit=1).
 */
import { Graphics } from "pixi.js";
import { describe, expect, it } from "vitest";
import { arcStroke } from "../src/render/renderer";

describe("no stray lines from arcs", () => {
  it("a bare arc() after other shapes really does draw a long stray line (the trap)", () => {
    const bare = new Graphics();
    bare.circle(900, 600, 10).fill(0xff0000);
    bare.arc(100, 100, 20, -0.9, 0.9).stroke({ width: 5, color: 0xffaa00 });
    const b = bare.getLocalBounds();
    expect(b.maxX - b.minX).toBeGreaterThan(300);
  });

  it("arcStroke keeps each arc inside its own box", () => {
    const g = new Graphics();
    g.circle(900, 600, 10).fill(0xff0000);
    g.poly([20, 20, 60, 20, 40, 50]).stroke({ width: 2, color: 0x00ff00 });
    const before = g.getLocalBounds().clone();
    arcStroke(g, 300, 200, 20, -0.9, 0.9, { width: 2, color: 0xffffff });
    const only = new Graphics();
    arcStroke(only, 300, 200, 20, -0.9, 0.9, { width: 2, color: 0xffffff });
    const ob = only.getLocalBounds();
    expect(ob.minX).toBeGreaterThan(300 - 4);
    expect(ob.maxX).toBeLessThan(300 + 24);
    const b = g.getLocalBounds();
    expect(b.minX).toBeCloseTo(Math.min(before.minX, ob.minX), 3);
    expect(b.maxY).toBeCloseTo(Math.max(before.maxY, ob.maxY), 3);
  });

  it("no plain .arc( call in the renderer without a moveTo just before it", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/render/renderer.ts", "utf8");
    const bare: string[] = [];
    for (const m of src.matchAll(/\.arc\(/g)) {
      const before = src.slice(Math.max(0, m.index - 120), m.index);
      if (!/moveTo\([^;]*$/.test(before)) bare.push(src.slice(m.index, m.index + 40));
    }
    expect(bare).toEqual([]);
  });
});
