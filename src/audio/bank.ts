/**
 * The recorded takes (public/sfx, see tools/build_sfx.py and public/sfx/CREDITS.md), loaded
 * after the first tap or key press, and played with a little variety each time. Until a sound's
 * takes have loaded (or if they fail to), the game plays its built-in synthesized version.
 */
import type { SoundName } from "../core/sounds";
import { SAMPLES } from "./samples";
import { Variety } from "./variety";

export type Fetcher = (url: string) => Promise<ArrayBuffer>;

const fetchBytes: Fetcher = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
};

export class SampleBank {
  /** decoded takes by file name */
  buffers = new Map<string, AudioBuffer>();
  variety: Variety;
  /** the last take played of each sound (for tests and the curious) */
  lastPlayed = new Map<string, { file: string; rate: number; level: number }>();
  private loading: Promise<void> | null = null;

  constructor(
    private base = "sfx/",
    rnd: () => number = Math.random,
    private fetcher: Fetcher = fetchBytes,
  ) {
    this.variety = new Variety(rnd);
  }

  /** Start loading every take (once); resolves when all have been tried. */
  load(ctx: BaseAudioContext): Promise<void> {
    if (!this.loading) {
      const files = [...new Set(Object.values(SAMPLES).flatMap((s) => s.files))];
      this.loading = Promise.all(
        files.map(async (f) => {
          try {
            const bytes = await this.fetcher(this.base + f);
            this.buffers.set(f, await ctx.decodeAudioData(bytes));
          } catch {
            /* this take stays out; the sound uses the other takes or its synthesized version */
          }
        }),
      ).then(() => undefined);
    }
    return this.loading;
  }

  /** Has this sound got at least one take ready? */
  has(name: string): boolean {
    return (SAMPLES[name]?.files ?? []).some((f) => this.buffers.has(f));
  }

  /** Play a take of `name` at time t into `out`; returns its length in seconds, or 0 if none is ready. */
  play(ctx: BaseAudioContext, out: AudioNode, name: SoundName | string, t: number, pan: number): number {
    const spec = SAMPLES[name];
    if (!spec) return 0;
    const ready = spec.files.filter((f) => this.buffers.has(f));
    if (!ready.length) return 0;
    const v = this.variety.next(name, ready.length, spec.rate);
    const file = ready[v.take];
    const buf = this.buffers.get(file)!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = v.rate;
    const g = ctx.createGain();
    g.gain.value = spec.gain * v.level;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g).connect(p).connect(out);
    src.start(t);
    this.lastPlayed.set(name, { file, rate: v.rate, level: v.level });
    let len = buf.duration / v.rate;
    // now and then a second sound rides along (spent casings after a machine-gun burst)
    if (spec.extra && this.variety.chance(spec.extra.chance)) len = Math.max(len, 0.05 + this.play(ctx, out, spec.extra.key, t + 0.05, pan * 0.8));
    return len;
  }
}
