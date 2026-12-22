/** Seedable random numbers with the helpers the game uses from Python's `random`. */
export class Rng {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;

  constructor(seed?: number) {
    this.seed(seed ?? Math.floor(Math.random() * 2 ** 32));
  }

  seed(seed: number): void {
    // splitmix32 to spread the seed over the sfc32 state
    let s = seed >>> 0;
    const next = () => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = next();
    for (let i = 0; i < 12; i++) this.random();
  }

  /** Uniform float in [0, 1). */
  random(): number {
    // sfc32
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) >>> 0;
    return t / 4294967296;
  }

  uniform(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random();
  }

  /** Integer in [lo, hi], both ends included (Python's randint). */
  randint(lo: number, hi: number): number {
    return lo + Math.floor(this.random() * (hi - lo + 1));
  }

  /** Integer in [0, n) (Python's randrange with one argument). */
  randrange(n: number): number {
    return Math.floor(this.random() * n);
  }

  choice<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error("choice from an empty list");
    return arr[this.randrange(arr.length)];
  }

  shuffle<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.randrange(i + 1);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
  }
}

/** Unseeded helpers for cosmetic effects (Python used the global `random` there). */
export const fxRandom = {
  uniform: (lo: number, hi: number) => lo + (hi - lo) * Math.random(),
  randrange: (n: number) => Math.floor(Math.random() * n),
  choice<T>(arr: readonly T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
  },
};
