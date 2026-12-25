/**
 * Keeps repeated sounds from being identical: each play picks one of a sound's recorded takes,
 * never the one that played last, and nudges its pitch and level a little. Pure logic, so it is
 * tested in node.
 */
export interface Variation {
  /** which take, 0-based */
  take: number;
  /** playback rate (pitch): inside the sound's range */
  rate: number;
  /** level multiplier, 0.85..1 */
  level: number;
}

export class Variety {
  private last = new Map<string, number>();

  constructor(private rnd: () => number = Math.random) {}

  /** True with probability p. */
  chance(p: number): boolean {
    return this.rnd() < p;
  }

  /** A take other than the last one (when there is more than one), a pitch and a level. */
  next(key: string, takes: number, rate: readonly [number, number]): Variation {
    const prev = this.last.get(key);
    let take = Math.floor(this.rnd() * takes) % Math.max(1, takes);
    if (takes > 1 && take === prev) take = (take + 1 + Math.floor(this.rnd() * (takes - 1))) % takes;
    this.last.set(key, take);
    const [lo, hi] = rate;
    return { take, rate: lo + (hi - lo) * this.rnd(), level: 0.85 + 0.15 * this.rnd() };
  }
}
