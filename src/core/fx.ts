/**
 * Visual effects: explosion rings, laser beams, sparks, smoke, floating gold.
 * Pure data and simulation (no drawing); uses its own random numbers so that effects
 * never change the game itself.
 */
import type { RGB } from "./config";
import { Rng } from "./rng";

export type ParticleKind = "spark" | "puff" | "debris" | "ember" | "feather";

export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  /** height above (x, y); particles fall back to their ground line */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  color: RGB;
}

export interface Ring {
  x: number;
  y: number;
  /** drawn flat on the ground (an ellipse) or upright in the air (a circle) */
  ground: boolean;
  maxR: number;
  t: number;
  dur: number;
  color: RGB;
  inner: RGB;
}

export interface BeamFx {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
  hit: boolean;
}

export interface Floater {
  x: number;
  y: number;
  text: string;
  color: RGB;
  t: number;
  dur: number;
}

export interface Flash {
  x: number;
  y: number;
  t: number;
  dur: number;
  size: number;
  color: RGB;
}

export interface Scorch {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
}

export const MAX_PARTICLES = 500;

export class Fx {
  p: Particle[] = [];
  rings: Ring[] = [];
  beams: BeamFx[] = [];
  floaters: Floater[] = [];
  flashes: Flash[] = [];
  scorches: Scorch[] = [];
  rng = new Rng(12345);

  clear(): void {
    this.p.length = 0;
    this.rings.length = 0;
    this.beams.length = 0;
    this.floaters.length = 0;
    this.flashes.length = 0;
    this.scorches.length = 0;
  }

  private add(p: Particle): void {
    if (this.p.length >= MAX_PARTICLES) this.p.shift();
    this.p.push(p);
  }

  burst(kind: ParticleKind, x: number, y: number, z: number, n: number, color: RGB, speed: number, up: number, life: number, size: number): void {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const a = r.uniform(0, Math.PI * 2);
      const s = speed * r.uniform(0.35, 1);
      const l = life * r.uniform(0.6, 1.1);
      this.add({ kind, x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.5, vz: up * r.uniform(0.4, 1.1), life: l, max: l, size: size * r.uniform(0.7, 1.2), color });
    }
  }

  ring(x: number, y: number, maxR: number, dur: number, color: RGB, inner: RGB, ground = false): void {
    this.rings.push({ x, y, ground, maxR, t: dur, dur, color, inner });
  }

  beam(sx: number, sy: number, tx: number, ty: number, hit: boolean): void {
    this.beams.push({ sx, sy, tx, ty, t: 0.18, dur: 0.18, hit });
  }

  floater(x: number, y: number, text: string, color: RGB): void {
    if (this.floaters.length > 40) this.floaters.shift();
    this.floaters.push({ x, y, text, color, t: 0.9, dur: 0.9 });
  }

  flash(x: number, y: number, size: number, color: RGB, dur = 0.07): void {
    if (this.flashes.length > 60) this.flashes.shift();
    this.flashes.push({ x, y, t: dur, dur, size, color });
  }

  scorch(x: number, y: number, r: number): void {
    if (this.scorches.length > 24) this.scorches.shift();
    this.scorches.push({ x, y, r, t: 6, dur: 6 });
  }

  update(dt: number): void {
    for (const q of this.p) {
      q.life -= dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      if (q.kind === "puff") {
        q.z += q.vz * dt; // smoke rises and slows
        q.vz *= 1 - 1.5 * dt;
        q.vx *= 1 - 2 * dt;
        q.vy *= 1 - 2 * dt;
      } else if (q.kind === "feather") {
        q.vz -= 60 * dt;
        q.vz = Math.max(q.vz, -25);
        q.z += q.vz * dt;
        q.vx *= 1 - 1.2 * dt;
      } else {
        q.vz -= 420 * dt;
        q.z += q.vz * dt;
        if (q.z < 0) {
          q.z = 0;
          q.vz *= -0.35;
          q.vx *= 0.6;
          q.vy *= 0.6;
        }
      }
    }
    this.p = this.p.filter((q) => q.life > 0);
    for (const list of [this.rings, this.beams, this.floaters, this.flashes, this.scorches]) for (const e of list) e.t -= dt;
    this.rings = this.rings.filter((e) => e.t > 0);
    this.beams = this.beams.filter((e) => e.t > 0);
    this.floaters = this.floaters.filter((e) => e.t > 0);
    this.flashes = this.flashes.filter((e) => e.t > 0);
    this.scorches = this.scorches.filter((e) => e.t > 0);
  }
}
