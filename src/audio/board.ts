/**
 * Which sounds may play right now: mute, a short cooldown per sound so fast repeats don't
 * stack up, and a cap on how many start together. Pure logic, no Web Audio (tested in node).
 */
import type { SoundCue, SoundName } from "../core/sounds";

/** Seconds before the same sound may play again. */
export const COOLDOWN: Record<SoundName, number> = {
  shotMg: 0.11,
  shotArrow: 0.12,
  shotBolt: 0.12,
  shotRifle: 0.1,
  shotCannon: 0.25,
  shotAirship: 0.15,
  hit: 0.08,
  boom: 0.2,
  pop: 0.06,
  bomberBlast: 0.3,
  laser: 0.2,
  towerLost: 0.3,
  airshipBoom: 0.3,
  airshipClone: 0.5,
  leak: 0.4,
  build: 0.05,
  nope: 0.25,
  select: 0.04,
  waveStart: 0.5,
  waveClear: 0.5,
  pause: 0.1,
  unpause: 0.1,
  gameover: 1,
  victory: 1,
};

/** Sounds that always get through the crowd cap (screen changes and big moments). */
export const PRIORITY: ReadonlySet<SoundName> = new Set<SoundName>([
  "towerLost",
  "airshipBoom",
  "bomberBlast",
  "leak",
  "build",
  "nope",
  "select",
  "waveStart",
  "waveClear",
  "pause",
  "unpause",
  "gameover",
  "victory",
]);

/** At most this many sounds may start inside CROWD_WINDOW seconds. */
export const CROWD_MAX = 6;
export const CROWD_WINDOW = 0.4;

export interface MuteStore {
  get(): string | null;
  set(v: string): void;
}

export const MUTE_KEY = "fantasy-td-muted";

export const localMuteStore = (): MuteStore => ({
  get: () => {
    try {
      return localStorage.getItem(MUTE_KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      localStorage.setItem(MUTE_KEY, v);
    } catch {
      /* private mode: the choice lasts for this visit only */
    }
  },
});

export class SoundBoard {
  muted: boolean;
  private last = new Map<SoundName, number>();
  private recent: number[] = [];

  constructor(private store: MuteStore | null = null) {
    this.muted = store?.get() === "1";
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.store?.set(m ? "1" : "0");
  }

  toggle(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** May this cue play at time `now` (seconds)? Records it when yes. */
  accept(cue: SoundCue, now: number): boolean {
    if (this.muted) return false;
    const prev = this.last.get(cue.name);
    if (prev !== undefined && now - prev < COOLDOWN[cue.name]) return false;
    this.recent = this.recent.filter((t) => now - t < CROWD_WINDOW);
    if (this.recent.length >= CROWD_MAX && !PRIORITY.has(cue.name)) return false;
    this.last.set(cue.name, now);
    this.recent.push(now);
    return true;
  }
}
