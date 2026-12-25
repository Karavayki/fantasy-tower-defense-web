/**
 * Recorded sound takes (public/sfx, built by tools/build_sfx.py): every sound has them, they are
 * valid files with credited sources, and repeats vary (a different take, pitch and level).
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { SampleBank } from "../src/audio/bank";
import { SAMPLES } from "../src/audio/samples";
import { Variety } from "../src/audio/variety";
import { SOUND_NAMES } from "../src/core/sounds";
import { Rng } from "../src/core/rng";

const REPEATED = ["shotMg", "shotArrow", "shotBolt", "shotRifle", "shotCannon", "shotAirship", "hit", "boom", "pop"] as const;

describe("the recorded takes", () => {
  it("every sound has takes, and every take is a small mono WAV in public/sfx", () => {
    for (const n of SOUND_NAMES) {
      const s = SAMPLES[n];
      expect(s, n).toBeDefined();
      expect(s.files.length).toBeGreaterThan(0);
      expect(s.gain).toBeGreaterThan(0);
      expect(s.gain).toBeLessThan(0.5);
      for (const f of s.files) {
        const b = fs.readFileSync(`public/sfx/${f}`);
        expect(b.toString("ascii", 0, 4)).toBe("RIFF");
        expect(b.toString("ascii", 8, 12)).toBe("WAVE");
        expect(b.readUInt16LE(22)).toBe(1); // mono
        expect(b.readUInt32LE(24)).toBe(22050);
        expect(b.readUInt16LE(34)).toBe(16);
        expect(b.length).toBeLessThan(200_000);
      }
    }
    // nothing left over in the folder
    const used = new Set(Object.values(SAMPLES).flatMap((s) => s.files));
    for (const f of fs.readdirSync("public/sfx").filter((f) => f.endsWith(".wav"))) expect(used.has(f), f).toBe(true);
  });

  it("the sources and their licences are credited", () => {
    const c = fs.readFileSync("public/sfx/CREDITS.md", "utf8");
    expect(c).toContain('"Oculus Audio Pack 01" by Oculus VR, LLC');
    expect(c).toContain("CC BY 4.0");
    expect(c).toContain("VCSL");
    expect(c).toContain("CC0");
    expect(fs.readFileSync("README.md", "utf8")).toContain("public/sfx/CREDITS.md");
  });

  it("sounds that repeat a lot have at least three takes; every sound can vary", () => {
    for (const n of REPEATED) expect(SAMPLES[n].files.length, n).toBeGreaterThanOrEqual(3);
    for (const n of SOUND_NAMES) {
      const s = SAMPLES[n];
      const spread = s.rate[1] - s.rate[0];
      expect(s.files.length > 1 || spread >= 0.05, `${n} varies`).toBe(true);
      expect(s.rate[0]).toBeGreaterThan(0.5);
      expect(s.rate[1]).toBeLessThan(2);
    }
  });
});

describe("variety", () => {
  it("never plays the same take twice in a row, uses them all, and nudges pitch and level", () => {
    const r = new Rng(5);
    const v = new Variety(() => r.random());
    const seen = new Set<number>();
    let last = -1;
    for (let i = 0; i < 300; i++) {
      const x = v.next("hit", 6, [0.9, 1.2]);
      expect(x.take).not.toBe(last);
      expect(x.take).toBeGreaterThanOrEqual(0);
      expect(x.take).toBeLessThan(6);
      expect(x.rate).toBeGreaterThanOrEqual(0.9);
      expect(x.rate).toBeLessThanOrEqual(1.2);
      expect(x.level).toBeGreaterThanOrEqual(0.85);
      expect(x.level).toBeLessThanOrEqual(1);
      seen.add(x.take);
      last = x.take;
    }
    expect(seen.size).toBe(6);
    // a one-take sound still changes pitch from play to play
    const rates = new Set(Array.from({ length: 20 }, () => v.next("nope", 1, [0.95, 1.05]).rate.toFixed(4)));
    expect(rates.size).toBeGreaterThan(15);
  });
});

/** Just enough of an AudioContext to see what the bank plays. */
function fakeCtx() {
  const started: { buffer: unknown; rate: number; gain: number; t: number }[] = [];
  const node = () => ({ connect: (n: unknown) => n, gain: { value: 1 }, pan: { value: 0 } });
  const ctx = {
    started,
    decodeAudioData: async (b: ArrayBuffer) => ({ duration: new Uint8Array(b)[0] / 10, tag: new Uint8Array(b)[1] }),
    createGain: node,
    createStereoPanner: node,
    createBufferSource() {
      const s = { ...node(), buffer: null as unknown, playbackRate: { value: 1 }, g: 0, start: (t: number) => started.push({ buffer: s.buffer, rate: s.playbackRate.value, gain: 0, t }) };
      return s;
    },
  };
  return ctx as unknown as BaseAudioContext & { started: typeof started };
}

describe("the sample bank", () => {
  it("plays a different loaded take each time, and nothing (so the synth plays) before loading", async () => {
    let n = 0;
    const bank = new SampleBank("sfx/", Math.random, async () => new Uint8Array([3, n++]).buffer);
    const ctx = fakeCtx();
    expect(bank.has("hit")).toBe(false);
    expect(bank.play(ctx, {} as AudioNode, "hit", 0, 0)).toBe(0);
    await bank.load(ctx);
    expect(bank.has("hit")).toBe(true);
    let prev = "";
    for (let i = 0; i < 30; i++) {
      expect(bank.play(ctx, {} as AudioNode, "hit", i, 0)).toBeGreaterThan(0);
      const file = bank.lastPlayed.get("hit")!.file;
      expect(file).not.toBe(prev);
      prev = file;
    }
  });

  it("a take that fails to load is left out; a sound with none falls back to the synth", async () => {
    const bank = new SampleBank("sfx/", Math.random, async (url) => {
      if (url.includes("hit_") || url.endsWith("pop_1.wav")) throw new Error("404");
      return new Uint8Array([3, 0]).buffer;
    });
    const ctx = fakeCtx();
    await bank.load(ctx);
    expect(bank.has("hit")).toBe(false);
    expect(bank.play(ctx, {} as AudioNode, "hit", 0, 0)).toBe(0);
    for (let i = 0; i < 20; i++) {
      bank.play(ctx, {} as AudioNode, "pop", i, 0);
      expect(bank.lastPlayed.get("pop")!.file).not.toBe("pop_1.wav");
    }
  });
});
