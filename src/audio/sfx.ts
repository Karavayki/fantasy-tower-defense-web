/** Glue between the game's sound cues and the speakers. */
import { SOUND_NAMES, type SoundCue, type SoundName } from "../core/sounds";
import { SampleBank } from "./bank";
import { type MuteStore, SoundBoard } from "./board";
import { SAMPLES } from "./samples";
import { masterChain, playRecipe } from "./synth";

/** overall level: sounds should sit under the game, never on top of it */
export const VOLUME = 1.0;

export class Sfx {
  board: SoundBoard;
  /** recorded takes; sounds whose takes haven't loaded use the synthesized versions */
  bank = new SampleBank();
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** names of the sounds that were let through, newest last (for tests and the curious) */
  played: string[] = [];

  constructor(store: MuteStore | null) {
    this.board = new SoundBoard(store);
  }

  /** Browsers only allow sound after the player has pressed or tapped something. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = masterChain(this.ctx, VOLUME);
        void this.bank.load(this.ctx);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null; // no audio on this device: play on in silence
    }
  }

  get muted(): boolean {
    return this.board.muted;
  }

  toggleMute(): boolean {
    return this.board.toggle();
  }

  /** Play (or drop) the cues the game queued this frame, and empty the queue. */
  drain(cues: SoundCue[]): void {
    const now = performance.now() / 1000;
    for (const cue of cues) {
      if (!this.board.accept(cue, now)) continue;
      this.played.push(cue.name);
      if (this.played.length > 300) this.played.splice(0, 100);
      if (this.ctx && this.master && this.ctx.state === "running") {
        const t = this.ctx.currentTime + 0.005;
        if (!this.bank.play(this.ctx, this.master, cue.name, t, cue.pan)) playRecipe(this.ctx, this.master, cue.name, { t, pan: cue.pan, step: cue.step, rnd: Math.random });
      }
    }
    cues.length = 0;
  }
}

const measureBank = new SampleBank("sfx/", () => 0.5);

export interface SoundMeasure {
  peak: number;
  rms: number;
  /** seconds until the sound falls silent */
  audible: number;
  length: number;
  /** "sample" for a recorded take, "synth" for the built-in version */
  source: "sample" | "synth";
}

/**
 * Render one sound offline and measure it (used by the browser tests). With `synth`, the
 * built-in synthesized version; otherwise a recorded take (the middle one), as the game plays it.
 */
export async function measureSound(name: SoundName, step = 1, synth = false): Promise<SoundMeasure> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, rate * 5, rate);
  const master = masterChain(ctx, VOLUME);
  let length = 0;
  let source: "sample" | "synth" = "synth";
  if (!synth && SAMPLES[name]) {
    await measureBank.load(ctx); // decoded once; AudioBuffers work in any context
    length = measureBank.play(ctx, master, name, 0.01, 0);
    if (length) source = "sample";
  }
  if (!length) length = playRecipe(ctx, master, name, { t: 0.01, pan: 0, step, rnd: () => 0.5, pitch: 1 });
  const buf = await ctx.startRendering();
  const d = buf.getChannelData(0);
  let peak = 0;
  let sum = 0;
  let lastLoud = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    sum += a * a;
    if (a > 0.003) lastLoud = i;
  }
  return { peak, rms: Math.sqrt(sum / d.length), audible: lastLoud / rate, length, source };
}

export { SOUND_NAMES };
