/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Every sound is short (under 1.5 s) and soft; small random changes in pitch keep repeats fresh.
 */
import type { SoundName } from "../core/sounds";

export interface Voice {
  ctx: BaseAudioContext;
  /** where this sound goes (a stereo panner into the master chain) */
  out: AudioNode;
  /** start time, in the context's clock */
  t: number;
  /** pitch factor, around 1 */
  pitch: number;
  /** wave number or kill count */
  step: number;
  rnd: () => number;
}

/** Each recipe schedules its sound at v.t and returns how long it lasts, in seconds. */
export type Recipe = (v: Voice) => number;

/** Loudest a single layer may be (the tests hold every recipe to this). */
export const MAX_LAYER_GAIN = 0.25;
/** Longest any sound may last. */
export const MAX_LENGTH = 1.5;

const T = 0.0001; // "silent" for exponential ramps

function envelope(v: Voice, start: number, peak: number, attack: number, dur: number, dest: AudioNode): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(T, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(T, start + dur);
  g.connect(dest);
  return g;
}

interface OscOpts {
  /** only soft, round waveforms: no square or sawtooth (no 8-bit / arcade timbres) */
  type?: "sine" | "triangle";
  /** pitch curve: [seconds from start, Hz], exponential between points */
  f: [number, number][];
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  vibrato?: [rate: number, depthHz: number];
  /** a filter between the oscillator and its envelope */
  filter?: { type: BiquadFilterType; f: [number, number][]; q?: number };
  dest?: AudioNode;
}

function osc(v: Voice, o: OscOpts): OscillatorNode {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const n = ctx.createOscillator();
  n.type = o.type ?? "sine";
  n.frequency.setValueAtTime(o.f[0][1], t0);
  for (const [dt, hz] of o.f.slice(1)) n.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  const env = envelope(v, t0, o.peak, o.attack ?? 0.01, o.dur, o.dest ?? v.out);
  let into: AudioNode = env;
  if (o.filter) {
    const bq = ctx.createBiquadFilter();
    bq.type = o.filter.type;
    bq.Q.value = o.filter.q ?? 1;
    bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
    for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
    bq.connect(env);
    into = bq;
  }
  n.connect(into);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[0];
    depth.gain.value = o.vibrato[1];
    lfo.connect(depth).connect(n.frequency);
    lfo.start(t0);
    lfo.stop(t0 + o.dur + 0.02);
  }
  n.start(t0);
  n.stop(t0 + o.dur + 0.02);
  return n;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff - 1) * 0.9;
    }
    noiseBuffers.set(ctx, b);
  }
  return b;
}

interface NoiseOpts {
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  filter: { type: BiquadFilterType; f: [number, number][]; q?: number };
}

function noise(v: Voice, o: NoiseOpts): void {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = o.filter.type;
  bq.Q.value = o.filter.q ?? 1;
  bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
  for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  src.connect(bq).connect(envelope(v, t0, o.peak, o.attack ?? 0.008, o.dur, v.out));
  src.start(t0, v.rnd() * 0.3);
  src.stop(t0 + o.dur + 0.02);
}

/** A soft bell: a sine with two quieter overtones that fade faster. */
function bell(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.006 });
  // overtones only while they stay mellow (nothing shrill up top)
  if (hz * 2.76 < 4500) osc(v, { f: [[0, hz * 2.76]], start, dur: dur * 0.45, peak: peak * 0.16, attack: 0.005 });
  if (hz * 5.4 < 4500) osc(v, { f: [[0, hz * 5.4]], start, dur: dur * 0.2, peak: peak * 0.05, attack: 0.004 });
}

/** A soft wooden mallet note (like a marimba): a sine with a quick, quiet fourth harmonic. */
function mallet(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.005 });
  if (hz * 4 < 4500) osc(v, { f: [[0, hz * 4]], start, dur: dur * 0.18, peak: peak * 0.18, attack: 0.003 });
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

/**
 * The recipes. Rules for every sound (An's brief: gentle, polished, smooth, not arcade, no 8-bit):
 * only sine and triangle tones and filtered noise; soft attacks; no wobbling vibrato; small
 * pitch glides at most; the sounds that repeat a lot (shots, hits) are the quietest and shortest.
 */
export const RECIPES: Record<SoundName, Recipe> = {
  shotMg(v) {
    // a muted little "tk", like a pebble on wood
    noise(v, { dur: 0.05, peak: 0.04, attack: 0.004, filter: { type: "bandpass", f: [[0, 1700 * v.pitch]], q: 1.4 } });
    osc(v, { f: [[0, 520 * v.pitch], [0.05, 430 * v.pitch]], dur: 0.055, peak: 0.03, attack: 0.004 });
    return 0.06;
  },
  shotArrow(v) {
    // a soft bowstring pluck and the breath of the arrow
    osc(v, { type: "triangle", f: [[0, 330 * v.pitch]], dur: 0.2, peak: 0.05, attack: 0.004, filter: { type: "lowpass", f: [[0, 1400], [0.2, 600]] } });
    noise(v, { start: 0.015, dur: 0.17, peak: 0.035, attack: 0.04, filter: { type: "bandpass", f: [[0, 1300], [0.17, 2400]], q: 0.9 } });
    return 0.2;
  },
  shotBolt(v) {
    // a wooden "thock" and a low whoosh
    noise(v, { dur: 0.06, peak: 0.06, attack: 0.004, filter: { type: "bandpass", f: [[0, 850 * v.pitch]], q: 2.5 } });
    osc(v, { f: [[0, 190 * v.pitch], [0.1, 150 * v.pitch]], dur: 0.11, peak: 0.06, attack: 0.005 });
    noise(v, { start: 0.02, dur: 0.15, peak: 0.028, attack: 0.04, filter: { type: "lowpass", f: [[0, 1600]], q: 0.7 } });
    return 0.17;
  },
  shotRifle(v) {
    // a muffled, round "pof"
    noise(v, { dur: 0.1, peak: 0.065, attack: 0.005, filter: { type: "lowpass", f: [[0, 1300], [0.1, 300]], q: 0.7 } });
    osc(v, { f: [[0, 210 * v.pitch], [0.09, 120 * v.pitch]], dur: 0.09, peak: 0.05, attack: 0.005 });
    return 0.1;
  },
  shotCannon(v) {
    // a deep, soft thump
    osc(v, { f: [[0, 92 * v.pitch], [0.32, 50 * v.pitch]], dur: 0.36, peak: 0.13, attack: 0.008 });
    noise(v, { dur: 0.3, peak: 0.055, attack: 0.008, filter: { type: "lowpass", f: [[0, 520], [0.3, 140]], q: 0.7 } });
    return 0.36;
  },
  shotAirship(v) {
    // a breathy puff from up high, with a faint warm tone
    noise(v, { dur: 0.13, peak: 0.04, attack: 0.02, filter: { type: "bandpass", f: [[0, 1100 * v.pitch]], q: 0.8 } });
    osc(v, { f: [[0, 620 * v.pitch]], dur: 0.12, peak: 0.018, attack: 0.015 });
    return 0.13;
  },
  hit(v) {
    // a tiny soft tap
    osc(v, { f: [[0, 880 * v.pitch], [0.04, 780 * v.pitch]], dur: 0.05, peak: 0.032, attack: 0.004 });
    return 0.05;
  },
  boom(v) {
    // a rounded, distant rumble
    noise(v, { dur: 0.6, peak: 0.09, attack: 0.012, filter: { type: "lowpass", f: [[0, 900], [0.6, 120]], q: 0.6 } });
    osc(v, { f: [[0, 70 * v.pitch], [0.5, 42 * v.pitch]], dur: 0.5, peak: 0.11, attack: 0.01 });
    return 0.6;
  },
  pop(v) {
    // a goblin falls: a soft "poof" and one warm mallet note from a gentle scale
    noise(v, { dur: 0.15, peak: 0.04, attack: 0.012, filter: { type: "lowpass", f: [[0, 1500], [0.15, 400]], q: 0.7 } });
    mallet(v, semis(523, PENTA[v.step % 5]) * v.pitch, 0.01, 0.28, 0.045);
    return 0.29;
  },
  bomberBlast(v) {
    // a soft, heavy "whump" with a low glow of a bell
    noise(v, { dur: 0.55, peak: 0.09, attack: 0.012, filter: { type: "lowpass", f: [[0, 1100], [0.55, 180]], q: 0.7 } });
    osc(v, { f: [[0, 105 * v.pitch], [0.4, 56 * v.pitch]], dur: 0.42, peak: 0.12, attack: 0.01 });
    bell(v, 659, 0.04, 0.45, 0.025);
    return 0.55;
  },
  laser(v) {
    // a thin shimmer of light, not a "pew"
    noise(v, { dur: 0.24, peak: 0.035, attack: 0.035, filter: { type: "bandpass", f: [[0, 3000], [0.24, 1700]], q: 2 } });
    osc(v, { f: [[0, 1180 * v.pitch], [0.22, 990 * v.pitch]], dur: 0.22, peak: 0.022, attack: 0.03 });
    return 0.24;
  },
  towerLost(v) {
    // stones tumbling down, softly
    noise(v, { dur: 0.55, peak: 0.08, attack: 0.015, filter: { type: "bandpass", f: [[0, 800], [0.55, 200]], q: 1.2 } });
    for (let i = 0; i < 4; i++) noise(v, { start: 0.06 + i * 0.1, dur: 0.06, peak: 0.05 - i * 0.008, filter: { type: "bandpass", f: [[0, 500 + v.rnd() * 400]], q: 3 } });
    osc(v, { f: [[0, 100], [0.3, 62]], dur: 0.32, peak: 0.08, attack: 0.01 });
    return 0.55;
  },
  airshipBoom(v) {
    noise(v, { dur: 0.7, peak: 0.1, attack: 0.015, filter: { type: "lowpass", f: [[0, 1300], [0.7, 140]], q: 0.6 } });
    osc(v, { f: [[0, 82 * v.pitch], [0.55, 40 * v.pitch]], dur: 0.6, peak: 0.13, attack: 0.01 });
    return 0.7;
  },
  airshipClone(v) {
    // a little sparkle of soft bells
    for (let k = 0; k < 4; k++) bell(v, semis(784, PENTA[k + 1]), k * 0.07, 0.4, 0.035);
    return 0.21 + 0.4;
  },
  leak(v) {
    // a goblin got through: two low mallet notes, going down
    mallet(v, 392, 0, 0.3, 0.07);
    mallet(v, 294, 0.16, 0.42, 0.07);
    return 0.58;
  },
  build(v) {
    // a wooden knock and a small warm bell
    noise(v, { dur: 0.05, peak: 0.08, attack: 0.004, filter: { type: "bandpass", f: [[0, 1100]], q: 3 } });
    osc(v, { f: [[0, 220], [0.1, 180]], dur: 0.11, peak: 0.07, attack: 0.005 });
    bell(v, 988, 0.07, 0.38, 0.035);
    return 0.45;
  },
  nope(v) {
    // two soft low taps
    mallet(v, 262, 0, 0.12, 0.06);
    mallet(v, 233, 0.11, 0.16, 0.06);
    return 0.27;
  },
  select(v) {
    osc(v, { f: [[0, 1046]], dur: 0.07, peak: 0.032, attack: 0.004 });
    return 0.06;
  },
  waveStart(v) {
    // a far-off horn: two mellow notes, a fifth apart, swelling in and out
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 520], [0.35, 900], [0.8, 500]] as [number, number][], q: 0.7 };
    osc(v, { type: "triangle", f: [[0, 196]], dur: 0.85, peak: 0.08, attack: 0.12, filter: lp });
    osc(v, { type: "triangle", f: [[0, 294]], start: 0.06, dur: 0.79, peak: 0.05, attack: 0.12, filter: lp });
    return 0.85;
  },
  waveClear(v) {
    [784, 988, 1175, 1568].forEach((hz, i) => bell(v, hz, i * 0.1, i === 3 ? 0.7 : 0.4, 0.05));
    return 0.3 + 0.7;
  },
  pause(v) {
    mallet(v, 659, 0, 0.14, 0.04);
    mallet(v, 523, 0.07, 0.18, 0.04);
    return 0.25;
  },
  unpause(v) {
    mallet(v, 523, 0, 0.14, 0.04);
    mallet(v, 659, 0.07, 0.18, 0.04);
    return 0.25;
  },
  gameover(v) {
    // a gentle "oh well", not a fail buzzer
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 1300]] as [number, number][] };
    [392, 330, 262].forEach((hz, i) => osc(v, { type: "triangle", f: [[0, hz]], start: i * 0.24, dur: i === 2 ? 0.7 : 0.34, peak: 0.08, attack: 0.03, filter: lp }));
    return 0.48 + 0.7;
  },
  victory(v) {
    // a warm, rising run of bells
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((hz, i) => bell(v, hz, i * 0.11, i === notes.length - 1 ? 0.85 : 0.4, 0.055));
    return 0.44 + 0.85;
  },
};

/** How much each sound's pitch may wander between plays (a little keeps repeats from grating). */
export function pitchSpread(name: SoundName): number {
  switch (name) {
    case "shotMg":
    case "shotArrow":
    case "shotBolt":
    case "shotRifle":
    case "shotCannon":
    case "shotAirship":
    case "hit":
    case "boom":
    case "laser":
    case "towerLost":
    case "airshipBoom":
    case "bomberBlast":
      return 0.04;
    default:
      return 0; // tunes stay in tune
  }
}

/** A short, soft room for the sounds to sit in: decaying noise as an impulse response. */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.9);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 7;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff - 1) * (1 - i / len) ** 3;
    }
  }
  return b;
}

/** The shared output: master volume, a gentle compressor and a soft top end. */
export function masterChain(ctx: BaseAudioContext, volume: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 6000;
  master.connect(comp);
  // a touch of room: everything sounds softer and less "in your face"
  const room = ctx.createConvolver();
  room.buffer = roomImpulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  master.connect(room).connect(wet).connect(comp);
  comp.connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(ctx: BaseAudioContext, master: AudioNode, name: SoundName, opts: { t: number; pan: number; step: number; rnd: () => number; pitch?: number }): number {
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(master);
  const spread = pitchSpread(name);
  const pitch = opts.pitch ?? 1 + (opts.rnd() * 2 - 1) * spread;
  return RECIPES[name]({ ctx, out: panner, t: opts.t, pitch, step: opts.step, rnd: opts.rnd });
}
