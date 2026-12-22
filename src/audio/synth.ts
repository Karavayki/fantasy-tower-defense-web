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
  type?: OscillatorType;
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
  const env = envelope(v, t0, o.peak, o.attack ?? 0.006, o.dur, o.dest ?? v.out);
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
  src.connect(bq).connect(envelope(v, t0, o.peak, o.attack ?? 0.004, o.dur, v.out));
  src.start(t0, v.rnd() * 0.3);
  src.stop(t0 + o.dur + 0.02);
}

/** A soft bell: a sine with two quieter overtones that fade faster. */
function bell(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.004 });
  // overtones only while they stay mellow (nothing shrill up top)
  if (hz * 2.76 < 5000) osc(v, { f: [[0, hz * 2.76]], start, dur: dur * 0.5, peak: peak * 0.22, attack: 0.003 });
  if (hz * 5.4 < 5000) osc(v, { f: [[0, hz * 5.4]], start, dur: dur * 0.25, peak: peak * 0.07, attack: 0.002 });
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

export const RECIPES: Record<SoundName, Recipe> = {
  shotMg(v) {
    // a soft "tk": the machine gun fires a lot, so it stays tiny
    noise(v, { dur: 0.035, peak: 0.07, filter: { type: "bandpass", f: [[0, 2600 * v.pitch]], q: 2.5 } });
    osc(v, { f: [[0, 900 * v.pitch], [0.03, 480 * v.pitch]], dur: 0.035, peak: 0.05 });
    return 0.04;
  },
  shotArrow(v) {
    // a bowstring twang and a little whoosh
    osc(v, { type: "triangle", f: [[0, 440 * v.pitch], [0.12, 300 * v.pitch]], dur: 0.14, peak: 0.12, vibrato: [32, 14], filter: { type: "lowpass", f: [[0, 2200]] } });
    noise(v, { start: 0.02, dur: 0.12, peak: 0.04, attack: 0.03, filter: { type: "bandpass", f: [[0, 1800], [0.12, 4200]], q: 1.2 } });
    return 0.15;
  },
  shotBolt(v) {
    // a wooden "thunk" and a heavier whoosh
    osc(v, { type: "square", f: [[0, 180 * v.pitch], [0.06, 95 * v.pitch]], dur: 0.07, peak: 0.06, filter: { type: "lowpass", f: [[0, 700]], q: 3 } });
    noise(v, { start: 0.015, dur: 0.14, peak: 0.05, attack: 0.03, filter: { type: "bandpass", f: [[0, 1200], [0.14, 2600]], q: 1 } });
    return 0.16;
  },
  shotRifle(v) {
    // a soft "pop"
    noise(v, { dur: 0.08, peak: 0.1, filter: { type: "lowpass", f: [[0, 2400], [0.08, 500]], q: 0.8 } });
    osc(v, { f: [[0, 320 * v.pitch], [0.06, 130 * v.pitch]], dur: 0.07, peak: 0.08 });
    return 0.09;
  },
  shotCannon(v) {
    // a round, muffled "boomf"
    osc(v, { f: [[0, 130 * v.pitch], [0.3, 48 * v.pitch]], dur: 0.32, peak: 0.2, attack: 0.004 });
    noise(v, { dur: 0.22, peak: 0.08, filter: { type: "lowpass", f: [[0, 900], [0.22, 200]], q: 0.7 } });
    return 0.32;
  },
  shotAirship(v) {
    // a bright little "pew"
    osc(v, { type: "triangle", f: [[0, 980 * v.pitch], [0.1, 520 * v.pitch]], dur: 0.11, peak: 0.1, filter: { type: "lowpass", f: [[0, 3000]] } });
    return 0.11;
  },
  hit(v) {
    osc(v, { f: [[0, 1300 * v.pitch], [0.04, 850 * v.pitch]], dur: 0.045, peak: 0.05 });
    return 0.05;
  },
  boom(v) {
    noise(v, { dur: 0.55, peak: 0.13, attack: 0.005, filter: { type: "lowpass", f: [[0, 1400], [0.55, 180]], q: 0.7 } });
    osc(v, { f: [[0, 95 * v.pitch], [0.4, 38 * v.pitch]], dur: 0.45, peak: 0.16, attack: 0.004 });
    return 0.55;
  },
  pop(v) {
    // a goblin falls: a cute "bloop", a touch higher now and then
    const k = v.pitch * (1 + ((v.step % 5) * 0.03));
    osc(v, { f: [[0, 420 * k], [0.07, 980 * k]], dur: 0.09, peak: 0.12, attack: 0.004 });
    bell(v, 1568 * k, 0.05, 0.14, 0.025);
    return 0.19;
  },
  bomberBlast(v) {
    // a big pink "fwump" with a sparkle on top
    noise(v, { dur: 0.5, peak: 0.12, filter: { type: "lowpass", f: [[0, 1800], [0.5, 250]], q: 0.9 } });
    osc(v, { f: [[0, 160 * v.pitch], [0.35, 55 * v.pitch]], dur: 0.38, peak: 0.15 });
    bell(v, 1319, 0.03, 0.3, 0.035);
    return 0.5;
  },
  laser(v) {
    // a quick downward zap, kept soft with a band filter
    osc(v, { type: "sawtooth", f: [[0, 1900 * v.pitch], [0.17, 420 * v.pitch]], dur: 0.18, peak: 0.07, filter: { type: "bandpass", f: [[0, 1600]], q: 1.4 } });
    osc(v, { f: [[0, 2400 * v.pitch], [0.15, 700 * v.pitch]], dur: 0.15, peak: 0.03 });
    return 0.18;
  },
  towerLost(v) {
    // stones tumbling down
    noise(v, { dur: 0.5, peak: 0.1, attack: 0.01, filter: { type: "bandpass", f: [[0, 900], [0.5, 220]], q: 1.4 } });
    for (let i = 0; i < 4; i++) noise(v, { start: 0.06 + i * 0.09, dur: 0.05, peak: 0.07 - i * 0.012, filter: { type: "bandpass", f: [[0, 600 + v.rnd() * 500]], q: 4 } });
    osc(v, { f: [[0, 110], [0.3, 60]], dur: 0.3, peak: 0.1 });
    return 0.5;
  },
  airshipBoom(v) {
    noise(v, { dur: 0.7, peak: 0.14, attack: 0.005, filter: { type: "lowpass", f: [[0, 2000], [0.7, 160]], q: 0.7 } });
    osc(v, { f: [[0, 110 * v.pitch], [0.5, 36 * v.pitch]], dur: 0.55, peak: 0.17 });
    return 0.7;
  },
  airshipClone(v) {
    // magic: a sparkly rising run
    for (let k = 0; k < 5; k++) bell(v, semis(1047, PENTA[k + 1]), k * 0.05, 0.3, 0.05);
    return 0.2 + 0.3;
  },
  leak(v) {
    // a goblin got through: a soft low "uh-oh"
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 1400]] as [number, number][] };
    osc(v, { type: "triangle", f: [[0, 392]], dur: 0.13, peak: 0.12, attack: 0.01, filter: lp });
    osc(v, { type: "triangle", f: [[0, 294], [0.2, 280]], start: 0.15, dur: 0.24, peak: 0.12, attack: 0.01, filter: lp });
    return 0.39;
  },
  build(v) {
    // a wooden knock and a small bright bell
    noise(v, { dur: 0.04, peak: 0.12, filter: { type: "bandpass", f: [[0, 1300]], q: 4 } });
    osc(v, { f: [[0, 240], [0.08, 160]], dur: 0.09, peak: 0.1 });
    bell(v, 1175, 0.06, 0.3, 0.05);
    return 0.36;
  },
  nope(v) {
    osc(v, { type: "triangle", f: [[0, 260]], dur: 0.07, peak: 0.09, filter: { type: "lowpass", f: [[0, 1200]] } });
    osc(v, { type: "triangle", f: [[0, 220]], start: 0.09, dur: 0.09, peak: 0.09, filter: { type: "lowpass", f: [[0, 1200]] } });
    return 0.18;
  },
  select(v) {
    osc(v, { f: [[0, 1100], [0.03, 1250]], dur: 0.04, peak: 0.06 });
    return 0.04;
  },
  waveStart(v) {
    // a short goblin horn
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 600], [0.2, 1500], [0.6, 700]] as [number, number][], q: 2 };
    osc(v, { type: "sawtooth", f: [[0, 196], [0.05, 220]], dur: 0.62, peak: 0.07, attack: 0.05, vibrato: [5, 3], filter: lp });
    osc(v, { type: "sawtooth", f: [[0, 293], [0.05, 330]], start: 0.02, dur: 0.6, peak: 0.04, attack: 0.05, filter: lp });
    return 0.64;
  },
  waveClear(v) {
    [784, 988, 1175, 1568].forEach((hz, i) => bell(v, hz, i * 0.08, i === 3 ? 0.55 : 0.3, 0.065));
    return 0.24 + 0.55;
  },
  pause(v) {
    osc(v, { f: [[0, 660], [0.08, 440]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
  unpause(v) {
    osc(v, { f: [[0, 440], [0.08, 660]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
  gameover(v) {
    // a gentle "oh well", not a fail buzzer
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 1800]] as [number, number][] };
    [392, 330, 262].forEach((hz, i) =>
      osc(v, { type: "triangle", f: [[0, hz]], start: i * 0.22, dur: i === 2 ? 0.6 : 0.3, peak: 0.1, attack: 0.02, vibrato: i === 2 ? [5, 4] : undefined, filter: lp }),
    );
    return 0.44 + 0.6;
  },
  victory(v) {
    // a happy fanfare
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((hz, i) => bell(v, hz, i * 0.1, i === notes.length - 1 ? 0.8 : 0.3, 0.07));
    return 0.6 + 0.8;
  },
};

/** How much each sound's pitch may wander between plays. */
export function pitchSpread(name: SoundName): number {
  switch (name) {
    case "waveStart":
    case "waveClear":
    case "pause":
    case "unpause":
    case "gameover":
    case "victory":
    case "airshipClone":
    case "leak":
    case "build":
    case "nope":
    case "select":
      return 0; // tunes stay in tune
    case "shotMg":
      return 0.12;
    default:
      return 0.07;
  }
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
  soft.frequency.value = 7000;
  master.connect(comp).connect(soft).connect(ctx.destination);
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
