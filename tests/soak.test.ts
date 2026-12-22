/**
 * Soak / invariant tests: whole games played headless by different bots and by a random
 * "monkey" that presses keys and clicks anywhere, with every frame checked.
 *
 *   npm test                     a few seeds per bot
 *   SOAK=long npm run test:soak  many more seeds, and longer monkey runs
 */
import { describe, expect, it } from "vitest";
import { COLS, PANEL_X, ROWS, SH, SW, STARTING_LIVES, TOTAL_WAVES, TOWER_KEYS, type TowerKind } from "../src/core/config";
import { Bot } from "../src/core/bot";
import { MAX_PARTICLES } from "../src/core/fx";
import { Game, MAX_AIRSHIPS } from "../src/core/game";
import { PATH_LEN, cellKey, isPath, pixelToGrid } from "../src/core/iso";
import { Rng } from "../src/core/rng";
import { DT } from "./helpers";

const LONG = process.env.SOAK === "long";

const finite = (...v: number[]) => v.every((x) => Number.isFinite(x));

/** A bot that builds random towers on random free tiles. */
class RandomBot extends Bot {
  r: Rng;
  constructor(seed: number) {
    super([], 0.3);
    this.r = new Rng(seed * 7 + 1);
  }
  override control(game: Game, dt: number): void {
    if (game.state !== "build" && game.state !== "playing") return;
    const kind = this.r.choice(TOWER_KEYS) as TowerKind;
    if (this.r.random() < 0.05) game.tryPlace(this.r.randint(-1, COLS), this.r.randint(-1, ROWS), kind);
    super.control(game, dt);
  }
}

const BOTS: Record<string, (seed: number) => Bot> = {
  smart: () => new Bot(undefined, 0.5),
  random: (seed) => new RandomBot(seed),
  airships: () => new Bot(["airship", "rifleman", "airship", "elf_archer"], 0.5),
  artillery: () => new Bot(["artillery", "machine_gun", "artillery", "crossbow"], 0.5),
  idle: () => new Bot([], 0.5),
};

interface Tracker {
  born: Map<number, number>;
  lastProgress: Map<number, number>;
  lastState: string;
  lastWave: number;
  lastShips?: number;
  /** seconds spent in the "playing" state (goblins only move then) */
  playT?: number;
  lastBought?: number;
}

function check(g: Game, tr: Tracker, where: string, fails: string[]): void {
  if (g.state === "playing") tr.playT = (tr.playT ?? 0) + DT;
  const now = tr.playT ?? 0;
  const add = (m: string) => {
    if (fails.length < 20) fails.push(`${where}: ${m}`);
  };
  if (!Number.isInteger(g.gold) || g.gold < 0) add(`gold ${g.gold}`);
  if (g.lives < 0 || g.lives > STARTING_LIVES) add(`lives ${g.lives}`);
  if (g.wave < 0 || g.wave > TOTAL_WAVES) add(`wave ${g.wave}`);
  const kindSum = Object.values(g.killsByKind).reduce((a, b) => a + b, 0);
  if (kindSum !== g.score) add(`kills by kind ${kindSum} != score ${g.score}`);
  if (g.wave < tr.lastWave || g.wave > tr.lastWave + 1) add(`wave jumped ${tr.lastWave} -> ${g.wave}`);
  if (tr.lastState === "gameover" && g.state !== "gameover") add("left the game-over screen by itself");
  if (g.state === "gameover" && g.lives !== 0) add("game over with lives left");
  if (g.state === "victory" && g.wave !== TOTAL_WAVES) add("victory before the last wave");
  tr.lastWave = g.wave;
  tr.lastState = g.state;

  const cells = new Set<number>();
  let ships = 0;
  for (const t of g.towers) {
    if (!t.alive) add("dead tower still listed");
    if (t.flying) {
      ships++;
      if (!finite(t.x, t.y) || t.x < 0 || t.x > PANEL_X || t.y < 60 || t.y > SH) add(`airship out of the field ${t.x},${t.y}`);
      continue;
    }
    if (isPath(t.col, t.row)) add("tower on the road");
    const k = cellKey(t.col, t.row);
    if (cells.has(k)) add("two towers on one tile");
    cells.add(k);
  }
  // copies stop at six ships; only buying more can go past that
  if (tr.lastShips !== undefined && ships > tr.lastShips && g.airshipsBought === tr.lastBought && ships > MAX_AIRSHIPS) add(`copied up to ${ships} airships`);
  tr.lastShips = ships;
  tr.lastBought = g.airshipsBought;

  for (const e of g.enemies) {
    if (!e.alive) add("dead goblin still listed");
    if (!finite(e.x, e.y, e.visualY, e.hp, e.progress)) add("goblin numbers not finite");
    if (e.hp <= 0 || e.hp > e.maxHp) add(`goblin hp ${e.hp}/${e.maxHp}`);
    if (e.x < 150 || e.x > 760 || e.y < 80 || e.y > 560) add(`goblin off the map ${e.x | 0},${e.y | 0}`);
    if (e.progress > PATH_LEN + 1e-6) add("goblin past the end");
    const prev = tr.lastProgress.get(e.id);
    if (prev !== undefined && e.progress < prev - 1e-9) add("goblin went backwards along the road");
    tr.lastProgress.set(e.id, e.progress);
    if (!tr.born.has(e.id)) tr.born.set(e.id, now);
    // nobody lingers: the road plus a few detours at the goblin's speed
    if (now - tr.born.get(e.id)! > PATH_LEN / e.speed + 30) add(`goblin stuck for ${(now - tr.born.get(e.id)!).toFixed(0)} s`);
    if (e.kind === "walker") {
      const [c, r] = pixelToGrid(e.x, e.y);
      if (c >= 0 && !isPath(c, r)) {
        let near = false;
        for (let dc = -2; dc <= 2 && !near; dc++) for (let dr = -2; dr <= 2 && !near; dr++) if (isPath(c + dc, r + dr)) near = true;
        if (!near) add("walker wandered far from the road");
      }
    }
  }
  for (const p of g.projectiles) if (!finite(p.x, p.y) || p.x < -60 || p.x > SW || p.y < -60 || p.y > SH + 60) add(`shot out of bounds ${p.x},${p.y}`);
  if (g.projectiles.length > 400) add(`${g.projectiles.length} shots in flight`);
  if (g.fx.p.length > MAX_PARTICLES) add("particle cap broken");
}

function playGame(seed: number, bot: Bot, maxMinutes = 25) {
  const g = new Game(seed);
  g.bot = bot;
  g.autoplay = true;
  const tr: Tracker = { born: new Map(), lastProgress: new Map(), lastState: g.state, lastWave: 0 };
  const fails: string[] = [];
  let n = 0;
  while (g.state !== "gameover" && g.state !== "victory" && n < maxMinutes * 3600) {
    g.update(DT);
    g.sounds.length = 0;
    check(g, tr, `seed ${seed} t=${g.t.toFixed(1)} wave ${g.wave}`, fails);
    n++;
  }
  return { g, fails };
}

describe("whole games, every frame checked", () => {
  const seeds = LONG ? 25 : 2;
  for (const [name, make] of Object.entries(BOTS)) {
    it(`${name} bot, ${seeds} seeds`, () => {
      for (let seed = 1; seed <= seeds; seed++) {
        const { g, fails } = playGame(seed + 100, make(seed));
        expect(fails).toEqual([]);
        expect(["gameover", "victory"]).toContain(g.state);
        if (name === "idle") expect(g.state).toBe("gameover");
      }
    });
  }
});

describe("a monkey at the keyboard and mouse", () => {
  it(`random keys, clicks and taps for ${LONG ? 30 : 6} minutes of game time`, () => {
    const keys = ["Space", "Enter", "Escape", "KeyP", "KeyR", "KeyM", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Numpad3", "KeyQ", "Tab"];
    for (let seed = 1; seed <= (LONG ? 6 : 2); seed++) {
      const g = new Game(seed);
      const r = new Rng(seed + 99);
      const tr: Tracker = { born: new Map(), lastProgress: new Map(), lastState: g.state, lastWave: 0 };
      const fails: string[] = [];
      let restarts = 0;
      for (let i = 0; i < (LONG ? 30 : 6) * 3600; i++) {
        const before = g.wave;
        const roll = r.random();
        if (roll < 0.01) g.handleKey(r.choice(keys));
        else if (roll < 0.03) g.pointerDown(r.uniform(-20, SW + 20), r.uniform(-20, SH + 20), r.random() < 0.5);
        else if (roll < 0.05) g.pointerMove(r.uniform(0, SW), r.uniform(0, SH));
        if (g.state === "build" && r.random() < 0.002) g.gold += 100; // let it afford things now and then
        g.update(DT);
        g.sounds.length = 0;
        if (g.wave < before) {
          restarts++;
          tr.lastWave = 0;
          tr.lastState = g.state;
        }
        if (tr.lastState === "gameover" && g.state === "build") tr.lastState = "build"; // restarted
        check(g, tr, `monkey ${seed} t=${g.t.toFixed(1)}`, fails);
      }
      expect(fails).toEqual([]);
      expect(restarts + g.wave).toBeGreaterThan(0);
    }
  });
});
