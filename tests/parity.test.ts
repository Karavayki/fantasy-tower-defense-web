/**
 * The port against the original's own numbers (tests/fixtures/original.json, written by
 * tools/export_original_fixture.py from the Python source): waves, towers, the road and the grid.
 */
import { describe, expect, it } from "vitest";
import fixture from "./fixtures/original.json";
import { PATH_WAYPOINTS, SPAWN_INTERVAL, STARTING_GOLD, STARTING_LIVES, TOTAL_WAVES, TOWER_DEFS, TOWER_KEYS, waveConfig } from "../src/core/config";
import { Airship } from "../src/core/entities";
import { PATH_CELLS, cellKey, gridToPixel, pixelToGrid } from "../src/core/iso";

describe("same numbers as the original", () => {
  it("wave stats for every wave", () => {
    for (let n = 1; n <= TOTAL_WAVES; n++) {
      const o = (fixture.waves as Record<string, Record<string, number>>)[String(n)];
      const w = waveConfig(n);
      expect(w.count).toBe(o.count);
      expect(w.hp).toBe(o.hp);
      expect(w.speed).toBe(o.speed);
      expect(w.reward).toBe(o.reward);
      expect(w.flyerRatio).toBeCloseTo(o.flyer_ratio, 12);
      expect(w.laserRatio).toBeCloseTo(o.laser_ratio, 12);
      expect(w.flyerSpeedMult).toBeCloseTo(o.flyer_speed_mult, 12);
      expect(w.walkerSpeedMult).toBeCloseTo(o.walker_speed_mult, 12);
      expect(w.walkerJumpMult).toBeCloseTo(o.walker_jump_mult, 12);
    }
  });

  it("tower stats, names, prices and keys", () => {
    expect([...TOWER_KEYS]).toEqual(fixture.tower_keys);
    const towers = fixture.towers as Record<string, Record<string, unknown>>;
    for (const k of TOWER_KEYS) {
      const o = towers[k];
      const d = TOWER_DEFS[k];
      expect([d.name, d.cost, d.fireRate, d.damage, d.range, d.projSpeed, d.splash, d.pierce, d.key, d.desc, d.blockH]).toEqual([
        o.name, o.cost, o.fire_rate, o.damage, o.range, o.proj_speed, o.splash, o.pierce, o.key, o.desc, o.block_h,
      ]);
      expect([...d.color]).toEqual(o.color);
      expect([...d.projColor]).toEqual(o.proj_color);
    }
  });

  it("game settings and the airship's numbers", () => {
    expect([STARTING_GOLD, STARTING_LIVES, TOTAL_WAVES, SPAWN_INTERVAL]).toEqual([fixture.game.gold, fixture.game.lives, fixture.game.waves, fixture.game.spawn_interval]);
    expect([Airship.FLY_HEIGHT, Airship.FLY_BOB, Airship.PATROL_SPEED, Airship.COLL_RADIUS, Airship.EXPL_RADIUS, Airship.EXPL_DAMAGE]).toEqual([
      fixture.airship.FLY_HEIGHT, fixture.airship.FLY_BOB, fixture.airship.PATROL_SPEED, fixture.airship.COLL_RADIUS, fixture.airship.EXPL_RADIUS, fixture.airship.EXPL_DAMAGE,
    ]);
  });

  it("the road: same corners and the same 40 road tiles", () => {
    expect(PATH_WAYPOINTS.map((p) => [...p])).toEqual(fixture.path_waypoints);
    const mine = [...PATH_CELLS].map((k) => [Math.floor(k / 100), k % 100]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(mine).toEqual(fixture.path_cells);
    expect(PATH_CELLS.size).toBe(40);
  });

  it("grid to screen for every tile (and the off-board start)", () => {
    for (const [c, r, x, y] of fixture.grid_to_pixel) expect(gridToPixel(c, r)).toEqual([x, y]);
  });

  it("screen to grid on a 7 x 5 pixel lattice over the whole field (16k points)", () => {
    let bad = 0;
    for (const [x, y, c, r] of fixture.pixel_to_grid) {
      const [mc, mr] = pixelToGrid(x, y);
      if (mc !== c || mr !== r) bad++;
    }
    expect(bad).toBe(0);
  });

  it("road tiles are keyed consistently", () => {
    for (const [c, r] of fixture.path_cells) expect(PATH_CELLS.has(cellKey(c, r))).toBe(true);
  });
});
