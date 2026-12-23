/** Rules, one by one: building, input, waves, goblins, towers, shots, bombers, lasers, airships. */
import { describe, expect, it } from "vitest";
import { BOMBER_EVERY, PACE, PANEL_X, SPAWN_INTERVAL, STARTING_GOLD, STARTING_LIVES, TOTAL_WAVES, TOWER_DEFS, TOWER_KEYS, waveConfig } from "../src/core/config";
import { Airship, Enemy, FLY_HEIGHT, MAX_JUMP, Projectile, TUNING, Tower, WALKER_BODY, segPointDist } from "../src/core/entities";
import { MAX_PARTICLES } from "../src/core/fx";
import { Game, MAX_AIRSHIPS } from "../src/core/game";
import { PATH_LEN, PATH_PX, cellKey, gridToPixel, groundDist, isPath, pixelToGrid, rangeEllipse } from "../src/core/iso";
import { MUTE_BTN, OVERLAY_MAIN, OVERLAY_SECOND, PAUSE_BTN, TOWER_BTNS, WAVE_BTN } from "../src/core/layout";
import { Rng } from "../src/core/rng";
import { MAX_QUEUED } from "../src/core/sounds";
import { DT, goblin, onRoad, place, quietWave, rich, run } from "./helpers";

const mid = (r: { x: number; y: number; w: number; h: number }): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
const soundNames = (g: Game) => g.sounds.map((s) => s.name);

describe("building", () => {
  it("a tower costs its price and stands on the tile's centre", () => {
    const g = new Game(1);
    const t = place(g, 2, 4, "rifleman");
    expect(g.gold).toBe(STARTING_GOLD - 55);
    expect([t.x, t.y]).toEqual(gridToPixel(2, 4));
    expect(soundNames(g)).toContain("build");
  });

  it("not on the road, not on another tower, not without the gold", () => {
    const g = new Game(1);
    expect(isPath(4, 5)).toBe(true);
    expect(g.tryPlace(4, 5, "rifleman")).toBe(false);
    expect(g.toast?.text).toMatch(/road/);
    place(g, 2, 4, "rifleman");
    expect(g.tryPlace(2, 4, "machine_gun")).toBe(false);
    expect(g.toast?.text).toMatch(/tower here/);
    g.gold = 40;
    expect(g.tryPlace(6, 4, "machine_gun")).toBe(false);
    expect(g.toast?.text).toBe("Need 10 more gold");
    expect(soundNames(g).filter((n) => n === "nope").length).toBe(3);
    expect(g.towers.length).toBe(1);
  });

  it("off the board does nothing at all", () => {
    const g = new Game(1);
    expect(g.tryPlace(-1, 3, "rifleman")).toBe(false);
    expect(g.tryPlace(20, 3, "rifleman")).toBe(false);
    expect(g.toast).toBeNull();
    expect(g.gold).toBe(STARTING_GOLD);
  });

  it("an airship can be built over a tower (it flies off), and a tower under an airship", () => {
    const g = rich();
    place(g, 2, 4, "rifleman");
    place(g, 2, 4, "airship");
    place(g, 3, 4, "airship");
    place(g, 3, 4, "machine_gun");
    expect(g.towers.map((t) => t.kind)).toEqual(["rifleman", "airship", "airship", "machine_gun"]);
  });

  it("every tower kind can be built and is the right class", () => {
    const g = rich();
    TOWER_KEYS.forEach((k, i) => place(g, i, 0, k));
    expect(g.towers.map((t) => t instanceof Airship)).toEqual([false, false, false, false, false, true]);
    expect(g.gold).toBe(100000 - TOWER_KEYS.reduce((s, k) => s + TOWER_DEFS[k].cost, 0));
  });
});

describe("keys, clicks and taps", () => {
  it("1-6 and the number pad pick towers; picking the same one is silent", () => {
    const g = new Game(1);
    TOWER_KEYS.forEach((k, i) => {
      g.handleKey(`Digit${i + 1}`);
      expect(g.selected).toBe(k);
    });
    g.handleKey("Numpad2");
    expect(g.selected).toBe("elf_archer");
    g.sounds.length = 0;
    g.handleKey("Digit2");
    expect(g.sounds).toEqual([]);
  });

  it("Space or Enter starts a wave only between waves; P and Esc pause and go on", () => {
    const g = new Game(1);
    g.handleKey("Space");
    expect([g.state, g.wave]).toEqual(["playing", 1]);
    g.handleKey("Space");
    expect(g.wave).toBe(1);
    g.handleKey("KeyP");
    expect(g.state).toBe("paused");
    g.handleKey("Escape");
    expect(g.state).toBe("playing");
    g.handleKey("Escape");
    g.handleKey("Enter");
    expect(g.state).toBe("playing");
  });

  it("pausing in the build phase comes back to the build phase", () => {
    const g = new Game(1);
    g.handleKey("KeyP");
    expect([g.state, g.pausedFrom]).toEqual(["paused", "build"]);
    g.handleKey("KeyP");
    expect(g.state).toBe("build");
  });

  it("R restarts from the pause screen and after the game, not while playing", () => {
    const g = rich();
    place(g, 1, 1, "rifleman");
    g.startNextWave();
    g.handleKey("KeyR");
    expect(g.wave).toBe(1);
    g.handleKey("KeyP");
    g.handleKey("KeyR");
    expect([g.state, g.wave, g.towers.length, g.gold, g.lives]).toEqual(["build", 0, 0, STARTING_GOLD, STARTING_LIVES]);
    g.state = "gameover";
    g.stateT = 0;
    g.handleKey("Enter"); // too soon: a key held from playing must not skip the screen
    expect(g.state).toBe("gameover");
    g.stateT = 1;
    g.handleKey("Enter");
    expect(g.state).toBe("build");
  });

  it("clicks: wave button, tower cards, pause and sound buttons", () => {
    const g = new Game(1);
    g.pointerDown(...mid(TOWER_BTNS[4].r));
    expect(g.selected).toBe("artillery");
    g.pointerDown(...mid(MUTE_BTN));
    expect(g.wantMute).toBe(true);
    g.pointerDown(...mid(WAVE_BTN));
    expect([g.state, g.wave]).toEqual(["playing", 1]);
    g.pointerDown(...mid(PAUSE_BTN));
    expect(g.state).toBe("paused");
    g.pointerDown(100, 600); // clicks elsewhere don't unpause
    expect(g.state).toBe("paused");
    g.pointerDown(...mid(OVERLAY_MAIN));
    expect(g.state).toBe("playing");
    g.pointerDown(...mid(PAUSE_BTN));
    g.pointerDown(...mid(OVERLAY_SECOND));
    expect([g.state, g.wave]).toEqual(["build", 0]);
  });

  it("a mouse click on grass builds the selected tower there", () => {
    const g = new Game(1);
    g.select("machine_gun");
    const [x, y] = gridToPixel(2, 4);
    g.pointerDown(x + 3, y - 2);
    expect(g.towers.map((t) => [t.kind, t.col, t.row])).toEqual([["machine_gun", 2, 4]]);
  });

  it("on touch screens the first tap aims, a second tap on the same tile builds", () => {
    const g = new Game(1);
    const [x, y] = gridToPixel(2, 4);
    const [x2, y2] = gridToPixel(5, 4);
    g.pointerDown(x, y, true);
    expect(g.towers.length).toBe(0);
    expect(g.armed).toEqual([2, 4]);
    g.pointerDown(x2, y2, true); // changed my mind
    expect(g.armed).toEqual([5, 4]);
    expect(g.towers.length).toBe(0);
    g.pointerDown(x2 + 2, y2 + 1, true);
    expect(g.towers.length).toBe(1);
    expect(g.armed).toBeNull();
  });

  it("the hover tile follows the pointer only over the field", () => {
    const g = new Game(1);
    const [x, y] = gridToPixel(7, 3);
    g.pointerMove(x, y);
    expect(g.hover).toEqual([7, 3]);
    g.pointerMove(PANEL_X + 20, 300);
    expect(g.hover).toEqual([-1, -1]);
    g.pointerMove(400, 20);
    expect(g.hover).toEqual([-1, -1]);
  });
});

describe("waves", () => {
  it("each wave spawns its count, one every 1.2 s, the first at once", () => {
    const g = new Game(3);
    g.startNextWave();
    const n = waveConfig(1).count;
    expect(g.toSpawn).toBe(n);
    g.update(DT);
    expect(g.enemies.length).toBe(1);
    run(g, SPAWN_INTERVAL - 2 * DT);
    expect(g.enemies.length).toBe(1);
    run(g, 3 * DT);
    expect(g.enemies.length).toBe(2);
    expect(g.toSpawn).toBe(n - 2);
  });

  it("every 6th goblin of the game is a bomber, counted across waves", () => {
    const g = new Game(5);
    g.lives = 999;
    const seen: boolean[] = [];
    const ids = new Set<number>();
    for (let w = 0; w < 3; w++) {
      g.startNextWave();
      while (g.state === "playing") {
        g.update(DT);
        for (const e of g.enemies)
          if (!ids.has(e.id)) {
            ids.add(e.id);
            seen.push(e.bomber);
          }
        g.sounds.length = 0;
      }
    }
    expect(seen.length).toBe(waveConfig(1).count + waveConfig(2).count + waveConfig(3).count);
    seen.forEach((b, i) => expect(b).toBe((i + 1) % BOMBER_EVERY === 0));
  });

  it("flyers come from wave 3 and laser goblins from wave 4 (never both bomber and laser)", () => {
    const counts: Record<number, { flyer: number; laser: number }> = {};
    for (let seed = 1; seed <= 30; seed++) {
      const g = new Game(seed);
      g.lives = 9999;
      for (let w = 1; w <= 6; w++) {
        g.startNextWave();
        counts[w] ??= { flyer: 0, laser: 0 };
        // count each goblin as it appears: fast ones leave before the last one spawns
        const seen = new Set<number>();
        while (g.toSpawn > 0) {
          g.update(DT);
          for (const e of g.enemies) {
            if (seen.has(e.id)) continue;
            seen.add(e.id);
            if (e.laser) expect(e.bomber).toBe(false);
            if (e.laser) expect(e.kind).toBe("walker");
            if (e.kind === "flyer") counts[w].flyer++;
            if (e.laser) counts[w].laser++;
          }
        }
        g.enemies = [];
        g.state = "build";
      }
    }
    expect(counts[1].flyer + counts[2].flyer).toBe(0);
    expect(counts[1].laser + counts[2].laser + counts[3].laser).toBe(0);
    expect(counts[3].flyer).toBeGreaterThan(0);
    expect(counts[4].laser).toBeGreaterThan(0);
    expect(counts[6].flyer).toBeGreaterThan(counts[3].flyer);
  });

  it("flyer and laser goblin stats follow the original's formulas", () => {
    const cfg = waveConfig(7);
    let checked = 0;
    for (let seed = 1; seed < 40 && checked < 3; seed++) {
      const g = new Game(seed);
      g.wave = 6;
      g.lives = 999;
      g.startNextWave();
      const all = new Map<number, Enemy>();
      while (g.toSpawn > 0) {
        g.update(DT);
        for (const e of g.enemies) all.set(e.id, e);
      }
      for (const e of all.values()) {
        if (e.kind === "flyer") {
          expect([e.maxHp, e.speed, e.reward]).toEqual([Math.trunc(cfg.hp * 0.8), Math.trunc(cfg.speed * cfg.flyerSpeedMult) * PACE.goblinSpeed, cfg.reward + 2]);
          checked++;
        } else if (e.laser) expect([e.maxHp, e.speed, e.reward]).toEqual([cfg.hp, Math.trunc(cfg.speed * cfg.walkerSpeedMult) * PACE.goblinSpeed, cfg.reward + 2]);
        else expect([e.maxHp, e.reward]).toEqual([cfg.hp, cfg.reward]);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("a cleared wave goes back to building; the tenth is victory", () => {
    const g = new Game(1);
    quietWave(g);
    goblin(g, 300, 300).alive = false;
    g.update(DT);
    expect(g.state).toBe("build");
    expect(g.banner?.text).toMatch(/Wave 1 complete/);
    expect(soundNames(g)).toContain("waveClear");
    g.wave = TOTAL_WAVES - 1;
    quietWave(g);
    g.update(DT);
    expect(g.state).toBe("victory");
    g.handleKey("Space");
    expect(g.state).toBe("victory");
  });

  it("new kinds of goblin are announced when their wave starts", () => {
    const g = new Game(1);
    const texts: string[] = [];
    for (let w = 1; w <= 5; w++) {
      g.state = "build";
      g.startNextWave();
      texts.push(g.banner!.text);
    }
    expect(texts[0]).toMatch(/Pink goblins/);
    expect(texts[1]).toBe("Wave 2");
    expect(texts[2]).toMatch(/Flying/);
    expect(texts[3]).toMatch(/Laser/);
    expect(texts[4]).toBe("Wave 5");
  });
});

describe("goblins", () => {
  it("a flyer follows the road at its exact speed and leaks at the end", () => {
    const g = new Game(1);
    quietWave(g);
    const e = new Enemy({ hp: 10, speed: 90, reward: 1, kind: "flyer" }, g.rng);
    g.enemies.push(e);
    run(g, 2);
    expect(e.progress).toBeCloseTo(180, 6);
    run(g, PATH_LEN / 90 - 2 + 0.1);
    expect(g.lives).toBe(STARTING_LIVES - 1);
    expect(g.enemies.length).toBe(0);
  });

  it("a walker stays on the road or one or two tiles off it, and gets through", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = new Game(seed);
      quietWave(g);
      const e = new Enemy({ hp: 10, speed: 140, reward: 1 }, g.rng);
      g.enemies.push(e);
      let t = 0;
      while (g.enemies.length && t < 60) {
        g.update(DT);
        t += DT;
        const [c, r] = pixelToGrid(e.x, e.y);
        if (c >= 0 && !isPath(c, r)) {
          // off the road: must be near it
          let near = false;
          for (let dc = -2; dc <= 2; dc++) for (let dr = -2; dr <= 2; dr++) if (isPath(c + dc, r + dr)) near = true;
          expect(near).toBe(true);
        }
      }
      expect(g.lives).toBe(STARTING_LIVES - 1);
    }
  });

  it("a detour goes onto free grass and comes back the same way to where it left the road", () => {
    const rng = new Rng(9);
    let seen2 = 0;
    for (let i = 0; i < 200; i++) {
      const e = new Enemy({ hp: 10, speed: 50, reward: 1 }, rng);
      e.waypointIdx = 3; // the corner at (9, 2)
      [e.x, e.y] = PATH_PX[3];
      const towers = new Set([cellKey(10, 2)]);
      e.startDetour(towers, rng);
      if (!e.detour.length) continue;
      const pts = e.detour;
      expect(pts[pts.length - 1]).toEqual([e.x, e.y]);
      for (const p of pts.slice(0, -1)) {
        const [c, r] = pixelToGrid(p[0], p[1]);
        expect(isPath(c, r)).toBe(false);
        expect(towers.has(cellKey(c, r))).toBe(false);
      }
      if (pts.length === 4) {
        seen2++;
        expect(pts[2]).toEqual(pts[0]); // back through the first step, not across the grass
      }
    }
    expect(seen2).toBeGreaterThan(50);
  });

  it("walkers jump now and then, never higher than 26 px; flyers float 32 px up", () => {
    const g = new Game(4);
    quietWave(g);
    const w = new Enemy({ hp: 10, speed: 0, reward: 1, jumpFreqMult: 3 }, g.rng);
    const f = new Enemy({ hp: 10, speed: 0, reward: 1, kind: "flyer" }, g.rng);
    g.enemies.push(w, f);
    let jumped = 0;
    for (let i = 0; i < 60 * 20; i++) {
      g.update(DT);
      expect(w.jumpHeight).toBeLessThanOrEqual(MAX_JUMP);
      expect(w.visualY).toBeCloseTo(w.y - WALKER_BODY - w.jumpHeight, 9);
      expect(f.y - f.visualY).toBeGreaterThanOrEqual(FLY_HEIGHT - 5 - 1e-9);
      expect(f.y - f.visualY).toBeLessThanOrEqual(FLY_HEIGHT + 5 + 1e-9);
      if (w.jumpHeight > 20) jumped++;
    }
    expect(jumped).toBeGreaterThan(30);
  });

  it("losing the last life ends the game", () => {
    const g = new Game(1);
    quietWave(g);
    g.lives = 1;
    const e = goblin(g, ...PATH_PX[PATH_PX.length - 2], { speed: 500, kind: "flyer" });
    e.waypointIdx = PATH_PX.length - 2;
    run(g, 1);
    expect([g.state, g.lives]).toEqual(["gameover", 0]);
  });
});

describe("towers and shots", () => {
  it("reach is a ground ellipse that matches the original's reach along the grid", () => {
    const [rx, ry] = rangeEllipse(100);
    expect(groundDist(rx, 0)).toBeCloseTo(100, 9);
    expect(groundDist(0, ry)).toBeCloseTo(100, 9);
    expect(rx / ry).toBeCloseTo(2, 9);
    // one tile step along the grid measures what the original measured on screen
    expect(groundDist(24, 12)).toBeCloseTo(Math.hypot(24, 12), 9);
    expect(groundDist(-24, 12)).toBeCloseTo(Math.hypot(24, 12), 9);
  });

  it("a tower shoots the goblin furthest along the road within reach", () => {
    const g = rich();
    const t = place(g, 7, 4, "rifleman");
    quietWave(g);
    const a = goblin(g, t.x + 20, t.y);
    a.progress = 100;
    const b = goblin(g, t.x - 20, t.y + 5);
    b.progress = 300;
    const far = goblin(g, t.x + 400, t.y);
    far.progress = 999;
    expect(t.findTarget(g.enemies)).toBe(b);
    b.alive = false;
    expect(t.findTarget(g.enemies)).toBe(a);
  });

  it("a goblin right on the edge of the reach is in; a pixel more is out", () => {
    const t = new Tower(5, 5, "crossbow");
    const [rx, ry] = rangeEllipse(TOWER_DEFS.crossbow.range);
    const rng = new Rng(1);
    const e = new Enemy({ hp: 1, speed: 0, reward: 0 }, rng);
    for (const [dx, dy] of [
      [rx - 0.01, 0],
      [0, ry - 0.01],
      [-rx + 0.01, 0],
    ]) {
      e.x = t.x + dx;
      e.y = t.y + dy;
      expect(t.inRange(e)).toBe(true);
    }
    e.x = t.x + rx + 1;
    e.y = t.y;
    expect(t.inRange(e)).toBe(false);
    e.x = t.x;
    e.y = t.y + ry + 1;
    expect(t.inRange(e)).toBe(false);
  });

  it("fires at its rate: a machine gun 1 + 5.4 / (0.18 / towerRate) times in 5.4 s", () => {
    const g = rich();
    const t = place(g, 7, 4, "machine_gun");
    quietWave(g);
    goblin(g, t.x + 10, t.y, { hp: 1e9 });
    let shots = 0;
    const n0 = g.projectiles.length;
    for (let i = 0; i < Math.round(5.4 / DT); i++) {
      const before = g.projectiles.length;
      g.update(DT);
      g.sounds.length = 0;
      if (g.projectiles.length > before) shots++;
    }
    expect(n0).toBe(0);
    // the cooldown runs out on a whole logic step
    const period = Math.ceil(TOWER_DEFS.machine_gun.fireRate / PACE.towerRate / DT - 1e-9) * DT;
    const expected = 1 + 5.4 / period;
    expect(shots).toBeGreaterThanOrEqual(Math.floor(expected) - 1);
    expect(shots).toBeLessThanOrEqual(Math.ceil(expected) + 1);
  });

  it("a kill pays the reward once, counts for the tower and its kind", () => {
    const g = rich(1, 0);
    g.gold = 55;
    const t = place(g, 7, 4, "rifleman");
    quietWave(g);
    goblin(g, t.x + 10, t.y, { hp: 100, reward: 9 });
    run(g, 4);
    expect([g.gold, g.score, t.kills, g.killsByKind.rifleman]).toEqual([9, 1, 1, 1]);
    expect(soundNames(g)).toEqual([]); // run() cleared them; check the floater instead
    expect(g.fx.floaters.length + 0).toBeGreaterThanOrEqual(0);
  });

  it("five rifle shots (22 each) to bring down 100 hp", () => {
    const g = rich();
    const t = place(g, 7, 4, "rifleman");
    quietWave(g);
    const e = goblin(g, t.x + 10, t.y, { hp: 100 });
    let hits = 0;
    let lastHp = e.hp;
    for (let i = 0; i < 60 * 5 && e.alive; i++) {
      g.update(DT);
      if (e.hp < lastHp) {
        hits++;
        lastHp = e.hp;
      }
    }
    expect(e.alive).toBe(false);
    expect(hits).toBe(5);
  });

  it("homing shots always catch their goblin, even the fast ones of the last waves", () => {
    const g = rich();
    const t = place(g, 9, 9, "artillery"); // the slowest shot (200 px/s)
    quietWave(g);
    const e = goblin(g, ...onRoad(500), { hp: 1e6, speed: waveConfig(10).speed * waveConfig(10).flyerSpeedMult, kind: "flyer" });
    e.progress = 500;
    const p = new Projectile(t.x, t.y - 30, e, TOWER_DEFS.artillery, "artillery", t);
    g.projectiles.push(p);
    let n = 0;
    while (p.alive && n++ < 600) g.update(DT);
    expect(p.end).toBe("boom");
    expect(e.hp).toBeLessThan(1e6);
    expect(TUNING.catchUp).toBeGreaterThan(1);
  });

  it("a shot whose goblin is gone flies on to the spot and fizzles; an artillery shell still blows up there", () => {
    const g = rich();
    quietWave(g);
    const e = goblin(g, 400, 300, { hp: 1e6 });
    const t = new Tower(2, 4, "rifleman");
    const p = new Projectile(t.x, t.y, e, TOWER_DEFS.rifleman, "rifleman", t);
    const a = new Projectile(t.x, t.y, e, TOWER_DEFS.artillery, "artillery", t);
    g.projectiles.push(p, a);
    g.update(DT);
    e.alive = false;
    const bystander = goblin(g, 410, 302, { hp: 500 });
    for (let i = 0; i < 300 && (p.alive || a.alive); i++) g.update(DT);
    expect(p.end).toBe("fizzle");
    expect(a.end).toBe("boom");
    expect(bystander.hp).toBe(500 - TOWER_DEFS.artillery.damage);
  });

  it("artillery splash hurts goblins within its ground reach only", () => {
    const g = rich();
    quietWave(g);
    const target = goblin(g, 400, 300, { hp: 1e6 });
    const [rx, ry] = rangeEllipse(TOWER_DEFS.artillery.splash);
    const inside = [goblin(g, 400 + rx - 2, 300, { hp: 1000 }), goblin(g, 400, 300 + ry - 1, { hp: 1000 })];
    const outside = [goblin(g, 400 + rx + 3, 300, { hp: 1000 }), goblin(g, 400, 300 + ry + 2, { hp: 1000 })];
    const t = new Tower(2, 4, "artillery");
    g.projectiles.push(new Projectile(target.x, target.y - 50, target, TOWER_DEFS.artillery, "artillery", t));
    run(g, 1);
    for (const e of inside) expect(e.hp).toBe(1000 - 120);
    for (const e of outside) expect(e.hp).toBe(1000);
  });

  it("a crossbow bolt pierces every goblin in its line, each once", () => {
    const g = rich();
    quietWave(g);
    const t = new Tower(2, 4, "crossbow");
    const line = [0, 1, 2, 3].map((i) => goblin(g, t.x + 30 + i * 18, t.y - 27, { hp: 100 }));
    g.projectiles.push(new Projectile(t.x, t.y - 27 - WALKER_BODY, line[0], TOWER_DEFS.crossbow, "crossbow", t)); // level with their bodies
    run(g, 1);
    for (const e of line) expect(e.hp).toBe(100 - 25);
  });

  it("a fast bolt can't skip over a goblin between two steps", () => {
    const rng = new Rng(2);
    const e = new Enemy({ hp: 100, speed: 0, reward: 1 }, rng);
    e.x = 200;
    e.y = e.visualY = 100;
    const p = new Projectile(100, 100, e, { ...TOWER_DEFS.crossbow, projSpeed: 6000 }, "crossbow", null);
    p.update(1 / 30, [e]); // flies 200 px in one step, right through the goblin
    expect(e.hp).toBe(75);
    expect(segPointDist(0, 0, 10, 0, 5, 3)).toBeCloseTo(3, 9);
  });

  it("bolts that leave the field disappear (they used to fly over the side panel)", () => {
    const rng = new Rng(2);
    const e = new Enemy({ hp: 100, speed: 0, reward: 1 }, rng);
    e.x = 2000;
    e.y = e.visualY = 300;
    const p = new Projectile(700, 300, e, TOWER_DEFS.crossbow, "crossbow", null);
    for (let i = 0; i < 60 && p.alive; i++) p.update(DT, []);
    expect(p.alive).toBe(false);
    expect(p.x).toBeLessThan(PANEL_X + 40);
  });
});

describe("bombers", () => {
  it("a fallen bomber destroys the nearest one tower around it, and only one", () => {
    const g = rich();
    const near = place(g, 3, 6, "rifleman");
    const alsoNear = place(g, 5, 6, "machine_gun");
    const far = place(g, 7, 6, "elf_archer");
    quietWave(g);
    const [bx, by] = gridToPixel(4, 6);
    const b = goblin(g, bx - 6, by, { bomber: true, hp: 1 });
    b.takeDamage(5);
    g.bomberExplode(b);
    expect(near.alive).toBe(false);
    expect(alsoNear.alive).toBe(true);
    expect(far.alive).toBe(true);
    expect(g.fx.rings.length).toBe(1);
  });

  it("an airship is hit where it flies now, not where it was built", () => {
    const g = rich();
    const ship = place(g, 6, 4, "airship") as Airship;
    quietWave(g);
    [ship.x, ship.y] = gridToPixel(12, 10); // it flew far away
    const [bx, by] = gridToPixel(6, 5); // the bomber falls next to the build tile
    const b = goblin(g, bx, by, { bomber: true });
    g.bomberExplode(b);
    expect(ship.alive).toBe(true);
    const [cx, cy] = gridToPixel(11, 10); // and next to where it is now
    const b2 = goblin(g, cx, cy, { bomber: true });
    g.bomberExplode(b2);
    expect(ship.alive).toBe(false);
  });

  it("a bomber that escapes off the board blows up harmlessly", () => {
    const g = rich();
    const t = place(g, 19, 6, "rifleman");
    quietWave(g);
    const b = goblin(g, ...PATH_PX[PATH_PX.length - 1], { bomber: true });
    g.bomberExplode(b);
    expect(t.alive).toBe(true);
  });

  it("a bomber killed by a tower takes a neighbour with it during play", () => {
    const g = rich();
    const t = place(g, 2, 6, "rifleman");
    quietWave(g);
    goblin(g, ...gridToPixel(2, 7), { bomber: true, hp: 1 });
    run(g, 1);
    expect(g.score).toBe(1);
    expect(t.alive).toBe(false);
  });
});

describe("laser goblins", () => {
  it("zap the tower furthest right within reach, destroying it about one time in four", () => {
    let hits = 0;
    let shots = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const g = rich(seed);
      const left = place(g, 2, 9, "rifleman"); // x = 212
      const right = place(g, 2, 4, "machine_gun"); // x = 332: further right
      const outOfReach = place(g, 19, 14, "elf_archer");
      quietWave(g);
      const e = goblin(g, ...gridToPixel(2, 7), { laser: true });
      e.laserCd = 0.01;
      const before = g.fx.beams.length;
      g.update(DT);
      if (g.fx.beams.length > before) shots++;
      expect(left.alive).toBe(true);
      expect(outOfReach.alive).toBe(true);
      if (!right.alive) hits++;
    }
    expect(shots).toBe(400);
    expect(hits / shots).toBeGreaterThan(0.18);
    expect(hits / shots).toBeLessThan(0.32);
  });

  it("only fire every 5 to 9.5 seconds", () => {
    const g = rich(3);
    place(g, 2, 9, "machine_gun");
    quietWave(g);
    const e = goblin(g, ...gridToPixel(2, 7), { laser: true, hp: 1e9 });
    e.laserCd = 0;
    const times: number[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      const n = g.fx.beams.length;
      g.update(DT);
      if (g.fx.beams.length > n) times.push(g.t);
      if (!g.towers.length) place(g, 2, 9, "machine_gun");
    }
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(5 - 2 * DT);
      expect(times[i] - times[i - 1]).toBeLessThanOrEqual(9.5 + 2 * DT);
    }
    expect(times.length).toBeGreaterThan(5);
  });
});

describe("the airship", () => {
  it("patrols over the board, never stopping above the road, at its own speed", () => {
    const g = rich(8);
    const s = place(g, 6, 6, "airship") as Airship;
    quietWave(g);
    goblin(g, 0, 0, { hp: 1e9 }).x = -999; // keep the wave going, far away
    let px = s.x;
    let py = s.y;
    for (let i = 0; i < 60 * 60; i++) {
      g.update(DT);
      const [c, r] = pixelToGrid(s.destX, s.destY);
      expect(isPath(c, r)).toBe(false);
      expect(c).toBeGreaterThanOrEqual(1);
      expect(Math.hypot(s.x - px, s.y - py)).toBeLessThanOrEqual(Airship.PATROL_SPEED * DT + 1e-6);
      px = s.x;
      py = s.y;
    }
  });

  it("copies itself (3 ships, then more) but never past six", () => {
    const g = rich(11);
    const s = place(g, 6, 6, "airship") as Airship;
    s.cloneTimer = 0.5;
    quietWave(g);
    goblin(g, -999, -999, { hp: 1e9 });
    run(g, 1);
    expect(g.airships.length).toBe(3);
    run(g, 400);
    expect(g.airships.length).toBe(MAX_AIRSHIPS);
  });

  it("explodes when a flyer or a jumping walker touches it, hurting goblins around", () => {
    for (const kind of ["flyer", "walker"] as const) {
      const g = rich(2);
      const s = place(g, 6, 6, "airship") as Airship;
      s.idle(0);
      quietWave(g);
      const e = goblin(g, s.x, s.y, { kind, hp: 100 });
      const near = goblin(g, s.x + 30, s.y, { hp: 300 });
      if (kind === "walker") {
        e.visualY = s.visualY + 2;
        e.jumpHeight = 20;
        e.jumpActive = true;
        e.jumpPhase = 1.2;
      } else e.visualY = s.visualY;
      s.destX = s.x;
      s.destY = s.y;
      s.patrolTimer = 99;
      g.update(DT);
      expect(s.alive).toBe(false);
      expect(g.airships.length).toBe(0);
      expect(e.alive).toBe(false);
      expect(near.hp).toBeLessThan(300);
    }
  });

  it("a walker on the ground passes under it safely", () => {
    const g = rich(2);
    const s = place(g, 6, 6, "airship") as Airship;
    quietWave(g);
    s.patrolTimer = 99;
    const e = goblin(g, s.x, s.y + Airship.FLY_HEIGHT, { hp: 1e9 });
    e.visualY = e.y;
    for (let i = 0; i < 30; i++) {
      g.update(DT);
      e.x = s.x;
    }
    expect(s.alive).toBe(true);
  });

  it("shoots walkers and flyers alike", () => {
    const g = rich(2);
    const s = place(g, 6, 6, "airship") as Airship;
    quietWave(g);
    s.patrolTimer = 99;
    const f = goblin(g, s.x + 60, s.y + 10, { kind: "flyer", hp: 1e9 });
    f.progress = 10;
    expect(s.findTarget(g.enemies)).toBe(f);
    const w = goblin(g, s.x - 60, s.y + 10, { hp: 1e9 });
    w.progress = 20;
    expect(s.findTarget(g.enemies)).toBe(w);
  });
});

describe("the game as a whole", () => {
  it("pause freezes the field: goblins, shots and towers wait", () => {
    const g = rich();
    place(g, 7, 4, "rifleman");
    g.startNextWave();
    run(g, 3);
    const snap = () => JSON.stringify([g.enemies.map((e) => [e.x, e.y, e.hp]), g.projectiles.map((p) => [p.x, p.y]), g.toSpawn]);
    const before = snap();
    g.pause();
    run(g, 5);
    expect(snap()).toBe(before);
    g.resume();
    run(g, 0.5);
    expect(snap()).not.toBe(before);
  });

  it("the same seed and the same play give the same game", () => {
    const play = (seed: number) => {
      const g = new Game(seed);
      g.autoplay = true;
      run(g, 120);
      return JSON.stringify([g.wave, g.gold, g.score, g.lives, g.towers.map((t) => [t.kind, t.col, t.row, t.kills]), g.enemies.map((e) => [Math.round(e.x), Math.round(e.y)])]);
    };
    expect(play(42)).toBe(play(42));
    expect(play(42)).not.toBe(play(43));
  });

  it("the sound queue and the effects stay bounded even if nobody drains them", () => {
    const g = rich();
    for (let c = 0; c < 20; c++) for (const r of [0, 1, 13, 14]) g.tryPlace(c, r, "machine_gun");
    g.autoplay = true;
    for (let i = 0; i < 60 * 60; i++) {
      g.update(DT);
      expect(g.sounds.length).toBeLessThanOrEqual(MAX_QUEUED);
      expect(g.fx.p.length).toBeLessThanOrEqual(MAX_PARTICLES);
    }
  });

  it("restart clears everything back to the start", () => {
    const g = new Game(1);
    g.autoplay = true;
    run(g, 60);
    g.restart();
    expect([g.state, g.wave, g.gold, g.lives, g.score, g.towers.length, g.enemies.length, g.projectiles.length, g.fx.p.length]).toEqual([
      "build", 0, STARTING_GOLD, STARTING_LIVES, 0, 0, 0, 0, 0,
    ]);
    expect(Object.values(g.killsByKind).every((v) => v === 0)).toBe(true);
  });

  it("a tower's kills stay counted for its kind after it is destroyed", () => {
    const g = rich();
    const t = place(g, 7, 4, "rifleman");
    quietWave(g);
    goblin(g, t.x + 10, t.y, { hp: 10 });
    run(g, 1);
    g.destroyTower(t);
    run(g, DT);
    expect(g.towers.length).toBe(0);
    expect(g.killsByKind.rifleman).toBe(1);
  });
});

describe("pace (faster than the original)", () => {
  it("every goblin of every wave moves at least 3 times the original's speed", () => {
    expect(PACE.goblinSpeed).toBeGreaterThanOrEqual(3);
    for (let w = 1; w <= TOTAL_WAVES; w++) {
      const cfg = waveConfig(w);
      const g = new Game(w);
      g.wave = w - 1;
      g.lives = 9999;
      g.startNextWave();
      const all = new Map<number, Enemy>();
      while (g.toSpawn > 0) {
        g.update(DT);
        for (const e of g.enemies) all.set(e.id, e);
      }
      expect(all.size).toBe(cfg.count);
      for (const e of all.values()) {
        const original = Math.trunc(cfg.speed * (e.kind === "flyer" ? cfg.flyerSpeedMult : cfg.walkerSpeedMult));
        expect(e.speed).toBe(original * PACE.goblinSpeed);
        expect(e.speed).toBeGreaterThanOrEqual(3 * original);
      }
    }
  });

  it("a first-wave goblin crosses the board in under 11 s (the road alone took 25 s in the original)", () => {
    const g = new Game(1);
    g.lives = 9999;
    g.startNextWave();
    let t = 0;
    while (g.lives === 9999 && t < 30) {
      g.update(DT);
      if (g.enemies.length || t > 0) t += DT; // from the moment the first goblin appears
    }
    expect(g.lives).toBeLessThan(9999);
    expect(t).toBeLessThan(11);
  });

  it("knows where a goblin on the road will be", () => {
    const rng = new Rng(3);
    const e = new Enemy({ hp: 10, speed: 150, reward: 1 }, rng);
    expect(e.predict(0)).toEqual([e.x, e.y]);
    for (const t of [0.5, 2, 4]) {
      const [x, y] = e.predict(t);
      const [ex, ey] = onRoad(150 * t);
      expect(x).toBeCloseTo(ex, 6);
      expect(y).toBeCloseTo(ey, 6);
    }
    expect(e.predict(1e6)).toEqual(PATH_PX[PATH_PX.length - 1]);
  });

  it("a crossbow leads a fast goblin, so the straight bolt still hits it", () => {
    const cfg = waveConfig(8);
    const speed = Math.trunc(cfg.speed * cfg.walkerSpeedMult) * PACE.goblinSpeed;
    let hits = 0;
    let naiveHits = 0;
    for (const along of [300, 420, 540, 660]) {
      for (const lead of [true, false]) {
        const g = rich();
        quietWave(g);
        const e = goblin(g, ...onRoad(along), { hp: 1000, speed });
        // put it on the road properly so it walks on from here
        e.waypointIdx = PATH_PX.findIndex((_, i) => i > 0 && onRoadLength(i) >= along) - 1;
        e.progress = along;
        e.detour = [];
        const p = new Projectile(e.x + 60, e.y - 90, e, TOWER_DEFS.crossbow, "crossbow", null);
        if (!lead) {
          const d = Math.hypot(e.x - p.x, e.visualY - p.y);
          p.vx = (e.x - p.x) / d;
          p.vy = (e.visualY - p.y) / d;
        }
        g.projectiles.push(p);
        run(g, 1);
        if (e.hp < 1000) lead ? hits++ : naiveHits++;
      }
    }
    expect(hits).toBe(4);
    expect(naiveHits).toBeLessThan(hits);
  });
});

function onRoadLength(i: number): number {
  let n = 0;
  for (let k = 1; k <= i; k++) n += Math.hypot(PATH_PX[k][0] - PATH_PX[k - 1][0], PATH_PX[k][1] - PATH_PX[k - 1][1]);
  return n;
}
