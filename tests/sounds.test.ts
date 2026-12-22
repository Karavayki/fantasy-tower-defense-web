/**
 * Sound effects: the game queues the right cue for each event; the board mutes, spaces out
 * repeats and caps crowds; every sound is short, soft and fades out (checked on a fake
 * Web Audio context, so it runs in Node).
 */
import { describe, expect, it } from "vitest";
import { COOLDOWN, CROWD_MAX, CROWD_WINDOW, type MuteStore, PRIORITY, SoundBoard } from "../src/audio/board";
import { MAX_LAYER_GAIN, MAX_LENGTH, RECIPES, pitchSpread, playRecipe } from "../src/audio/synth";
import { PANEL_X } from "../src/core/config";
import { Game } from "../src/core/game";
import { gridToPixel } from "../src/core/iso";
import { MAX_QUEUED, SOUND_NAMES, type SoundCue, type SoundName } from "../src/core/sounds";
import { DT, goblin, place, quietWave, rich } from "./helpers";

function collect(g: Game, seconds: number): SoundCue[] {
  const out: SoundCue[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    g.update(DT);
    out.push(...g.sounds);
    g.sounds.length = 0;
  }
  return out;
}
const names = (c: SoundCue[]) => c.map((x) => x.name);

describe("the game queues a sound for each event", () => {
  it("building, a refused build and picking a tower", () => {
    const g = new Game(1);
    g.tryPlace(2, 4, "rifleman");
    g.tryPlace(4, 4, "rifleman");
    g.handleKey("Digit3");
    expect(names(g.sounds)).toEqual(["build", "nope", "select"]);
  });

  it("each tower kind has its own shot sound, panned to where it stands", () => {
    const g = rich();
    const kinds = ["machine_gun", "elf_archer", "crossbow", "rifleman", "artillery"] as const;
    kinds.forEach((k, i) => place(g, 2 + i * 3, 14, k));
    quietWave(g);
    for (const t of g.towers) goblin(g, t.x + 8, t.y - 6, { hp: 1e9 });
    const cues = collect(g, 0.05);
    for (const n of ["shotMg", "shotArrow", "shotBolt", "shotRifle", "shotCannon"] as const) expect(names(cues)).toContain(n);
    const mg = cues.find((c) => c.name === "shotMg")!;
    const art = cues.find((c) => c.name === "shotCannon")!;
    expect(mg.pan).toBeLessThan(art.pan);
    for (const c of cues) expect(Math.abs(c.pan)).toBeLessThanOrEqual(1);
  });

  it("hits, kills, splashes, a bomber, a lost tower and a leak", () => {
    const g = rich();
    const t = place(g, 2, 6, "rifleman");
    place(g, 8, 5, "artillery");
    quietWave(g);
    goblin(g, ...gridToPixel(2, 7), { bomber: true, hp: 30 });
    goblin(g, ...gridToPixel(8, 4), { hp: 400 });
    const cues = names(collect(g, 4));
    for (const n of ["shotRifle", "hit", "pop", "bomberBlast", "towerLost", "boom"]) expect(cues).toContain(n);
    expect(t.alive).toBe(false);
    const g2 = new Game(1);
    quietWave(g2);
    goblin(g2, 600, 400, { kind: "flyer", speed: 400 }).waypointIdx = 8;
    expect(names(collect(g2, 2))).toContain("leak");
  });

  it("laser goblins zap, airships copy themselves and blow up", () => {
    const g = rich(3);
    place(g, 2, 9, "machine_gun");
    const s = place(g, 12, 3, "airship") as import("../src/core/entities").Airship;
    s.cloneTimer = 0.1;
    quietWave(g);
    goblin(g, ...gridToPixel(2, 7), { laser: true, hp: 1e9 }).laserCd = 0;
    const cues = names(collect(g, 0.5));
    expect(cues).toContain("laser");
    expect(cues).toContain("airshipClone");
    const f = goblin(g, s.x, s.y, { kind: "flyer", hp: 1e9 });
    f.visualY = s.visualY;
    expect(names(collect(g, 0.1))).toContain("airshipBoom");
  });

  it("wave start, wave clear, pause, go on, game over and victory", () => {
    const g = new Game(1);
    g.startNextWave();
    g.pause();
    g.resume();
    expect(names(g.sounds)).toEqual(["waveStart", "pause", "unpause"]);
    g.sounds.length = 0;
    g.toSpawn = 0;
    expect(names(collect(g, 0.1))).toContain("waveClear");
    g.wave = 9;
    g.startNextWave();
    g.toSpawn = 0;
    expect(names(collect(g, 0.1))).toContain("victory");
    const g2 = new Game(1);
    quietWave(g2);
    g2.lives = 1;
    goblin(g2, 600, 400, { kind: "flyer", speed: 400 }).waypointIdx = 8;
    expect(names(collect(g2, 2))).toContain("gameover");
  });

  it("a whole game with the bot makes most of the sounds, and never more than the queue holds", () => {
    const seen = new Set<SoundName>();
    for (let seed = 1; seed <= 3; seed++) {
      const g = new Game(seed);
      g.autoplay = true;
      for (let i = 0; i < 60 * 60 * 6 && g.state !== "victory" && g.state !== "gameover"; i++) {
        g.update(DT);
        expect(g.sounds.length).toBeLessThanOrEqual(MAX_QUEUED);
        for (const c of g.sounds) seen.add(c.name);
        g.sounds.length = 0;
      }
    }
    for (const n of ["shotMg", "shotArrow", "shotBolt", "shotRifle", "shotCannon", "shotAirship", "hit", "boom", "pop", "bomberBlast", "build", "waveStart", "waveClear", "select"] as const)
      expect(seen.has(n), n).toBe(true);
  });

  it("the sound cue's pan follows the field: left edge -0.6, right edge +0.6", () => {
    const g = new Game(1);
    g.sound("hit", 0);
    g.sound("hit", PANEL_X);
    g.sound("hit", PANEL_X / 2);
    expect(g.sounds.map((c) => c.pan)).toEqual([-0.6, 0.6, 0]);
  });
});

describe("the sound board", () => {
  const cue = (name: SoundName): SoundCue => ({ name, pan: 0, step: 0 });

  it("every sound has a cooldown, a recipe and a pitch spread", () => {
    for (const n of SOUND_NAMES) {
      expect(COOLDOWN[n], n).toBeGreaterThanOrEqual(0);
      expect(typeof RECIPES[n], n).toBe("function");
      expect(pitchSpread(n)).toBeGreaterThanOrEqual(0);
    }
    expect(Object.keys(COOLDOWN).sort()).toEqual([...SOUND_NAMES].sort());
  });

  it("muted: nothing plays, and the choice is remembered", () => {
    let stored: string | null = null;
    const store: MuteStore = { get: () => stored, set: (v) => (stored = v) };
    const b = new SoundBoard(store);
    expect(b.muted).toBe(false);
    b.toggle();
    expect(stored).toBe("1");
    expect(b.accept(cue("pop"), 1)).toBe(false);
    expect(new SoundBoard(store).muted).toBe(true);
    b.toggle();
    expect(stored).toBe("0");
    expect(b.accept(cue("pop"), 2)).toBe(true);
  });

  it("the same sound waits for its cooldown", () => {
    const b = new SoundBoard();
    expect(b.accept(cue("shotMg"), 1)).toBe(true);
    expect(b.accept(cue("shotMg"), 1 + COOLDOWN.shotMg / 2)).toBe(false);
    expect(b.accept(cue("shotMg"), 1 + COOLDOWN.shotMg + 0.001)).toBe(true);
  });

  it("at most a few sounds start together, but big moments always get through", () => {
    const b = new SoundBoard();
    const many: SoundName[] = ["shotMg", "shotArrow", "shotBolt", "shotRifle", "shotCannon", "shotAirship", "hit", "boom", "pop", "laser"];
    const ok = many.filter((n) => b.accept(cue(n), 5)).length;
    expect(ok).toBe(CROWD_MAX);
    expect(b.accept(cue("waveClear"), 5)).toBe(true);
    expect(PRIORITY.has("waveClear")).toBe(true);
    expect(b.accept(cue("hit"), 5 + CROWD_WINDOW + 0.01)).toBe(true);
  });

  it("a machine gun firing flat out is spaced out to under 10 sounds a second", () => {
    const b = new SoundBoard();
    let n = 0;
    for (let t = 0; t < 10; t += 0.18 / 4) if (b.accept(cue("shotMg"), t)) n++; // four guns
    expect(n / 10).toBeLessThan(10);
  });
});

class FakeParam {
  value = 0;
  targets: number[] = [];
  /** [value, time] of every scheduled point */
  points: [number, number][] = [];
  last = 0;
  setValueAtTime(v: number, t: number) {
    this.value = v;
    this.targets.push(v);
    this.points.push([v, t]);
    return this;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.targets.push(v);
    this.points.push([v, t]);
    this.last = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number, _t: number) {
    expect(v).toBeGreaterThan(0); // exponential ramps can't reach 0
    this.targets.push(v);
    this.last = v;
    return this;
  }
}
class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
}
class FakeCtx {
  sampleRate = 8000;
  currentTime = 0;
  gains: FakeParam[] = [];
  freqs: number[] = [];
  stops: number[] = [];
  sources = 0;
  oscs: { type: string }[] = [];
  private src() {
    this.sources++;
    const ctx = this;
    return Object.assign(new FakeNode(), {
      start() {},
      stop(t: number) {
        ctx.stops.push(t);
      },
    });
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam() });
    this.gains.push(g.gain);
    return g;
  }
  createOscillator() {
    const f = new FakeParam();
    const orig = f.setValueAtTime.bind(f);
    f.setValueAtTime = (v: number, t: number) => {
      this.freqs.push(v);
      return orig(v, t);
    };
    const o = Object.assign(this.src(), { type: "sine", frequency: f });
    this.oscs.push(o);
    return o;
  }
  createBufferSource() {
    return Object.assign(this.src(), { buffer: null, loop: false });
  }
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n);
    return { getChannelData: () => d };
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: "lowpass", Q: new FakeParam(), frequency: new FakeParam() });
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(), { pan: new FakeParam() });
  }
}

function render(name: SoundName, step = 3, rnd: () => number = () => 0.5) {
  const ctx = new FakeCtx();
  const master = new FakeNode();
  const length = playRecipe(ctx as unknown as BaseAudioContext, master as unknown as AudioNode, name, { t: 1, pan: 0, step, rnd });
  return { ctx, length };
}

describe("every sound is short, soft and ends", () => {
  for (const name of SOUND_NAMES) {
    it(name, () => {
      for (const rnd of [() => 0, () => 0.5, () => 0.999]) {
        const { ctx, length } = render(name, 5, rnd);
        expect(length).toBeGreaterThan(0.02);
        expect(length).toBeLessThanOrEqual(MAX_LENGTH);
        expect(ctx.sources).toBeGreaterThan(0);
        for (const s of ctx.stops) expect(s).toBeLessThanOrEqual(1 + MAX_LENGTH + 0.05);
        for (const gp of ctx.gains) for (const v of gp.targets) expect(v).toBeLessThanOrEqual(MAX_LAYER_GAIN + 1e-9);
        // every envelope fades back to (near) silence
        for (const gp of ctx.gains) if (gp.targets.length > 1) expect(gp.last).toBeLessThan(0.01);
        for (const f of ctx.freqs) expect(f).toBeLessThan(6000);
      }
    });
  }
});

describe("gentle, not arcade (An's brief: no 8-bit, smooth, not nauseating)", () => {
  it("only round waveforms: every tone is a sine or a triangle, never square or sawtooth", () => {
    for (const name of SOUND_NAMES) {
      const { ctx } = render(name);
      for (const o of ctx.oscs) expect(["sine", "triangle"], `${name} uses ${o.type}`).toContain(o.type);
    }
  });

  it("no hard starts: every layer takes at least 3 ms to rise", () => {
    for (const name of SOUND_NAMES) {
      const { ctx } = render(name);
      for (const gp of ctx.gains) {
        if (gp.points.length < 2) continue;
        const [[, t0], [peak, t1]] = gp.points;
        if (peak > 0.001) expect(t1 - t0, name).toBeGreaterThanOrEqual(0.003 - 1e-9);
      }
    }
  });

  it("no wobble: no vibrato and no wide pitch sweeps in any recipe", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/audio/synth.ts", "utf8");
    const body = src.slice(src.indexOf("export const RECIPES"), src.indexOf("export function pitchSpread"));
    expect(body).not.toMatch(/vibrato|square|sawtooth/);
    for (const name of SOUND_NAMES) {
      const { ctx } = render(name);
      // tones may glide a little (a thump settling), never sweep like a laser "pew"
      for (const o of ctx.oscs as unknown as { frequency: FakeParam }[]) {
        const hz = o.frequency.points.map((p) => p[0]);
        expect(Math.max(...hz) / Math.min(...hz), name).toBeLessThan(2.1);
      }
    }
  });

  it("the sounds that repeat a lot are the quietest", () => {
    const peak = (n: SoundName) => Math.max(...render(n).ctx.gains.flatMap((g) => g.targets));
    for (const n of ["shotMg", "hit", "select", "shotAirship", "laser"] as const) expect(peak(n), n).toBeLessThanOrEqual(0.04);
    for (const n of ["shotMg", "hit"] as const) expect(peak(n)).toBeLessThan(peak("waveClear"));
  });

  it("pitch only wanders a little between plays", () => {
    for (const n of SOUND_NAMES) expect(pitchSpread(n)).toBeLessThanOrEqual(0.05);
  });
});
