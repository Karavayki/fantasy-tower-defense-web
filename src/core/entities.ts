/** Goblins, shots, towers and the airship: rules only, no drawing (from entities.py). */
import { COLS, HEADER_H, PACE, PANEL_X, PATH_WAYPOINTS, ROWS, SH, TOWER_DEFS, type RGB, type TowerDef, type TowerKind } from "./config";
import { type Cell, PATH_LEN_AT, PATH_PX, gridToPixel, groundDist, inGrid, isPath, pixelToGrid } from "./iso";
import type { Rng } from "./rng";

// --- goblins -------------------------------------------------------------------
export const FLY_HEIGHT = 32; // flyers float this far above the road
/**
 * A walker's body centre is this far above the spot on the road it stands on, so its feet
 * touch the middle of the road (the original drew the body there, which put the feet half a
 * tile towards the viewer).
 */
export const WALKER_BODY = 22;
export const FLY_BOB = 5;
export const MAX_JUMP = 26; // walker jump height
export const JUMP_SPEED = 5.5; // rad/s, a jump takes about 0.57 s
export const LASER_RANGE = 165;
/** a jump higher than this can hit an airship */
export const JUMP_HITS_AIRSHIP = 8;

export type EnemyKind = "walker" | "flyer";

let nextId = 1;

export interface EnemyOpts {
  hp: number;
  speed: number;
  reward: number;
  kind?: EnemyKind;
  jumpFreqMult?: number;
  bomber?: boolean;
  laser?: boolean;
}

export class Enemy {
  readonly id = nextId++;
  maxHp: number;
  hp: number;
  speed: number;
  reward: number;
  kind: EnemyKind;
  jumpFreqMult: number;
  bomber: boolean;
  laser: boolean;
  radius: number;
  x: number;
  y: number;
  /** where the goblin is drawn (above the ground when jumping or flying) */
  visualY: number;
  waypointIdx = 0;
  alive = true;
  reachedEnd = false;
  /** distance travelled along the road, for "first in line" targeting */
  progress = 0;

  walkPhase: number;
  pulsePhase: number;
  jumpHeight = 0;
  jumpPhase = 0;
  jumpActive = false;
  jumpTimer: number;
  flyPhase: number;
  /** off-road detour: the points still to walk, ending back on the road */
  detour: [number, number][] = [];
  laserCd: number;
  /** seconds left of the white flash after a hit (drawing only) */
  hitFlash = 0;

  constructor(o: EnemyOpts, rng: Rng) {
    this.maxHp = o.hp;
    this.hp = o.hp;
    this.speed = o.speed;
    this.reward = o.reward;
    this.kind = o.kind ?? "walker";
    this.jumpFreqMult = o.jumpFreqMult ?? 1;
    this.bomber = o.bomber ?? false;
    this.laser = (o.laser ?? false) && this.kind === "walker";
    this.radius = this.kind === "flyer" ? 9 : 10;
    this.pulsePhase = rng.uniform(0, Math.PI * 2);
    [this.x, this.y] = PATH_PX[0];
    this.visualY = this.y - WALKER_BODY;
    this.walkPhase = rng.uniform(0, Math.PI * 2);
    this.jumpTimer = rng.uniform(3.5, 9.0) / this.jumpFreqMult;
    this.flyPhase = rng.uniform(0, Math.PI * 2);
    this.laserCd = this.laser ? rng.uniform(4.5, 9.0) : 0;
    if (this.kind === "flyer") this.visualY = this.y - FLY_HEIGHT - Math.sin(this.flyPhase) * FLY_BOB;
  }

  get wandering(): boolean {
    return this.detour.length > 0;
  }

  /** The height the original measured airship touches at (ground minus lift), so they work as before. */
  get airY(): number {
    return this.y - this.lift;
  }

  /** How high above the ground the goblin is right now. */
  get lift(): number {
    return this.kind === "walker" ? this.jumpHeight : FLY_HEIGHT + Math.sin(this.flyPhase) * FLY_BOB;
  }

  update(dt: number, towerCells: ReadonlySet<number>, rng: Rng): void {
    if (!this.alive || this.reachedEnd) return;
    let step = this.speed * dt;

    // walk: first any detour off the road, then on along the road
    while (step > 0 && this.detour.length) {
      const [tx, ty] = this.detour[0];
      const d = Math.hypot(tx - this.x, ty - this.y);
      if (step >= d) {
        this.x = tx;
        this.y = ty;
        this.detour.shift();
        step -= d;
      } else {
        this.x += ((tx - this.x) / d) * step;
        this.y += ((ty - this.y) / d) * step;
        step = 0;
      }
    }
    while (step > 0 && !this.detour.length && this.waypointIdx + 1 < PATH_PX.length) {
      const [tx, ty] = PATH_PX[this.waypointIdx + 1];
      const d = Math.hypot(tx - this.x, ty - this.y);
      if (step >= d) {
        this.x = tx;
        this.y = ty;
        this.waypointIdx++;
        this.progress = PATH_LEN_AT[this.waypointIdx];
        step -= d;
        if (this.waypointIdx + 1 >= PATH_PX.length) {
          this.reachedEnd = true;
          break;
        }
        // at a corner a walker may wander off the road for a step or two
        if (this.kind === "walker" && rng.random() < 0.2) this.startDetour(towerCells, rng);
      } else {
        this.x += ((tx - this.x) / d) * step;
        this.y += ((ty - this.y) / d) * step;
        this.progress += step;
        step = 0;
      }
    }

    // steps quicken with the faster pace, but not all the way, so legs don't blur
    this.walkPhase += dt * 5.2 * Math.sqrt(PACE.goblinSpeed);
    this.pulsePhase += dt * 4.0;
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);

    if (this.kind === "walker") {
      // the timer is divided by jumpFreqMult, so later waves jump more often
      if (!this.jumpActive) {
        this.jumpTimer -= dt;
        if (this.jumpTimer <= 0) {
          this.jumpActive = true;
          this.jumpPhase = 0;
          this.jumpTimer = rng.uniform(3.5, 9.0) / this.jumpFreqMult;
        }
      } else {
        this.jumpPhase += JUMP_SPEED * dt;
        this.jumpHeight = Math.sin(this.jumpPhase) * MAX_JUMP;
        if (this.jumpPhase >= Math.PI) {
          this.jumpActive = false;
          this.jumpHeight = 0;
        }
      }
      this.visualY = this.y - WALKER_BODY - this.jumpHeight;
    } else {
      this.flyPhase += dt * 1.6;
      this.visualY = this.y - FLY_HEIGHT - Math.sin(this.flyPhase) * FLY_BOB;
    }
  }

  /** Plan one or two steps onto free grass next to the current corner, then the same way back. */
  /**
   * Where this goblin's feet will be after `t` seconds if it keeps to the road (a detour or
   * a jump can make that wrong; it is only for aiming).
   */
  predict(t: number): [number, number] {
    if (this.detour.length || this.reachedEnd) return [this.x, this.y];
    let x = this.x;
    let y = this.y;
    let left = this.speed * t;
    for (let i = this.waypointIdx + 1; i < PATH_PX.length && left > 0; i++) {
      const [tx, ty] = PATH_PX[i];
      const d = Math.hypot(tx - x, ty - y);
      if (left >= d) {
        x = tx;
        y = ty;
        left -= d;
      } else {
        x += ((tx - x) / d) * left;
        y += ((ty - y) / d) * left;
        left = 0;
      }
    }
    return [x, y];
  }

  startDetour(towerCells: ReadonlySet<number>, rng: Rng): void {
    const [col, row] = PATH_WAYPOINTS[this.waypointIdx];
    const free = (c: number, r: number): Cell[] => {
      const out: Cell[] = [];
      for (const [dc, dr] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        const nc = c + dc;
        const nr = r + dr;
        if (inGrid(nc, nr) && !isPath(nc, nr) && !towerCells.has(nc * 100 + nr)) out.push([nc, nr]);
      }
      return out;
    };
    const first = free(col, row);
    if (!first.length) return;
    const c1 = rng.choice(first);
    const out: [number, number][] = [gridToPixel(c1[0], c1[1])];
    const second = free(c1[0], c1[1]);
    if (second.length) {
      const c2 = rng.choice(second);
      out.push(gridToPixel(c2[0], c2[1]), gridToPixel(c1[0], c1[1]));
    }
    out.push([this.x, this.y]);
    this.detour = out;
  }

  takeDamage(dmg: number): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlash = 0.12;
    if (this.hp === 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  /** Now and then a laser goblin fires at a tower: 25% of shots destroy it, the rest miss. */
  tryLaserShot(dt: number, towers: readonly Tower[], rng: Rng): { victim: Tower | null; beam: Beam } | null {
    if (!this.laser || !this.alive || this.reachedEnd) return null;
    this.laserCd -= dt;
    if (this.laserCd > 0) return null;
    this.laserCd = rng.uniform(5.0, 9.5);
    const inRange = towers.filter((t) => t.alive && groundDist(t.x - this.x, t.y - this.y) <= LASER_RANGE);
    if (!inRange.length) return null;
    // prefer towers further along the road (to the right)
    let target = inRange[0];
    for (const t of inRange) if (t.x > target.x) target = t;
    let [tx, ty] = target.aimPoint();
    const hit = rng.random() < 0.25;
    if (!hit) {
      tx += rng.uniform(-26, 26);
      ty += rng.uniform(-18, 18);
    }
    return { victim: hit ? target : null, beam: { sx: this.x, sy: this.visualY - this.radius * 0.25, tx, ty, hit } };
  }
}

export interface Beam {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  hit: boolean;
}

// --- shots ---------------------------------------------------------------------------
/** A homing shot is always at least this much faster than its target, so it can catch it. */
export const TUNING = { catchUp: 1.25 };

export class Projectile {
  x: number;
  y: number;
  target: Enemy | null;
  /** where the shot is heading: the target's last seen spot, drawn (aim) and on the ground */
  aimX: number;
  aimY: number;
  groundX: number;
  groundY: number;
  damage: number;
  speed: number;
  color: RGB;
  splash: number;
  pierce: boolean;
  kind: TowerKind;
  firedBy: Tower | null;
  alive = true;
  radius: number;
  hit = new Set<number>();
  lifetime = 2.0;
  vx = 0;
  vy = 0;
  /** set when the shot ended: "hit" (on an enemy), "boom" (splash) or "fizzle" (target gone) */
  end: "hit" | "boom" | "fizzle" | null = null;

  constructor(sx: number, sy: number, target: Enemy, def: TowerDef, kind: TowerKind, firedBy: Tower | null) {
    this.x = sx;
    this.y = sy;
    this.target = target;
    this.aimX = target.x;
    this.aimY = target.visualY;
    this.groundX = target.x;
    this.groundY = target.y;
    this.damage = def.damage;
    this.speed = def.projSpeed;
    this.color = def.projColor;
    this.splash = def.splash;
    this.pierce = def.pierce;
    this.kind = kind;
    this.firedBy = firedBy;
    this.radius = this.splash > 0 ? 5 : 3;
    if (this.pierce) {
      // a straight bolt can't turn, so aim where the goblin will be when the bolt gets there
      const lift = target.y - target.visualY;
      for (let i = 0, t = 0; i < 4; i++) {
        t = Math.hypot(this.aimX - sx, this.aimY - sy) / this.speed;
        const [px, py] = target.predict(t);
        this.aimX = px;
        this.aimY = py - lift;
      }
      const d = Math.hypot(this.aimX - sx, this.aimY - sy) || 1;
      this.vx = (this.aimX - sx) / d;
      this.vy = (this.aimY - sy) / d;
    }
  }

  /** Move; returns the goblins this shot killed. */
  update(dt: number, enemies: readonly Enemy[]): Enemy[] {
    if (!this.alive) return [];
    return this.pierce ? this.updatePierce(dt, enemies) : this.updateHoming(dt, enemies);
  }

  private updatePierce(dt: number, enemies: readonly Enemy[]): Enemy[] {
    const kills: Enemy[] = [];
    const x0 = this.x;
    const y0 = this.y;
    this.x += this.vx * this.speed * dt;
    this.y += this.vy * this.speed * dt;
    this.lifetime -= dt;
    // test the whole stretch flown this step, so a fast bolt can't skip over a goblin
    for (const e of enemies) {
      if (!e.alive || this.hit.has(e.id)) continue;
      if (segPointDist(x0, y0, this.x, this.y, e.x, e.visualY) < e.radius + this.radius) {
        this.hit.add(e.id);
        if (e.takeDamage(this.damage)) kills.push(e);
      }
    }
    if (this.lifetime <= 0 || this.x < -50 || this.x > PANEL_X + 30 || this.y < HEADER_H - 30 || this.y > SH + 50) {
      this.alive = false;
      this.end = "fizzle";
    }
    return kills;
  }

  private updateHoming(dt: number, enemies: readonly Enemy[]): Enemy[] {
    const t = this.target;
    let speed = this.speed;
    if (t && t.alive) {
      this.aimX = t.x;
      this.aimY = t.visualY;
      this.groundX = t.x;
      this.groundY = t.y;
      speed = Math.max(speed, t.speed * TUNING.catchUp);
    } else if (t) {
      this.target = null; // gone: fly on to where it was
    }
    const dx = this.aimX - this.x;
    const dy = this.aimY - this.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;
    if (step < dist) {
      this.x += (dx / dist) * step;
      this.y += (dy / dist) * step;
      return [];
    }
    this.x = this.aimX;
    this.y = this.aimY;
    this.alive = false;
    const kills: Enemy[] = [];
    if (this.splash > 0) {
      this.end = "boom";
      for (const e of enemies) {
        if (!e.alive) continue;
        if (groundDist(e.x - this.groundX, e.y - this.groundY) <= this.splash && e.takeDamage(this.damage)) kills.push(e);
      }
    } else if (this.target) {
      this.end = "hit";
      if (this.target.takeDamage(this.damage)) kills.push(this.target);
    } else {
      this.end = "fizzle";
    }
    return kills;
  }
}

/** Distance from point (px, py) to the segment a-b. */
export function segPointDist(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let k = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  k = Math.max(0, Math.min(1, k));
  return Math.hypot(ax + vx * k - px, ay + vy * k - py);
}

// --- towers --------------------------------------------------------------------------------
export const BASE_H = 5; // stone plinth height
export const TWR_HW = 13;
export const TWR_HH = 6;

export class Tower {
  readonly id = nextId++;
  readonly flying: boolean = false;
  kind: TowerKind;
  def: TowerDef;
  col: number;
  row: number;
  x: number;
  y: number;
  cooldown = 0;
  kills = 0;
  alive = true;
  /** seconds since the last shot (drawing: muzzle flash, recoil) */
  sinceShot = 99;
  /** direction of the last shot, screen radians (drawing) */
  aim = 0;
  /** seconds since the tower was built (drawing: pop-in) */
  age = 0;

  constructor(col: number, row: number, kind: TowerKind) {
    this.kind = kind;
    this.def = TOWER_DEFS[kind];
    this.col = col;
    this.row = row;
    [this.x, this.y] = gridToPixel(col, row);
  }

  /** Between waves: only the looks move on (the pop-in, an airship's bobbing and propellers). */
  idle(dt: number): void {
    this.age += dt;
    this.sinceShot += dt;
  }

  /** Where shots leave the tower. */
  muzzle(): [number, number] {
    return [this.x, this.y - BASE_H - this.def.blockH];
  }

  /** Where a laser aims: the middle of the tower. */
  aimPoint(): [number, number] {
    return [this.x, this.y - BASE_H - this.def.blockH / 2];
  }

  /** The cell under the tower right now. */
  cell(): Cell {
    return [this.col, this.row];
  }

  inRange(e: Enemy): boolean {
    return groundDist(e.x - this.x, e.y - this.y) <= this.def.range;
  }

  /** The goblin furthest along the road within reach. */
  findTarget(enemies: readonly Enemy[]): Enemy | null {
    let best: Enemy | null = null;
    for (const e of enemies) if (e.alive && !e.reachedEnd && this.inRange(e) && (!best || e.progress > best.progress)) best = e;
    return best;
  }

  /** Cool down and fire at the best target; returns the new shot, if any. */
  update(dt: number, enemies: readonly Enemy[]): Projectile | null {
    this.age += dt;
    this.sinceShot += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.cooldown > 0) return null;
    const target = this.findTarget(enemies);
    if (!target) return null;
    this.cooldown = this.def.fireRate / PACE.towerRate;
    return this.fire(target);
  }

  protected fire(target: Enemy): Projectile {
    const [mx, my] = this.muzzle();
    this.sinceShot = 0;
    this.aim = Math.atan2(target.visualY - my, target.x - mx);
    return new Projectile(mx, my, target, this.def, this.kind, this);
  }
}

/** The golden airship: patrols the board, shoots everything, and explodes when a goblin touches it. */
export class Airship extends Tower {
  override readonly flying = true;
  static readonly FLY_HEIGHT = 30;
  static readonly FLY_BOB = 6;
  static readonly PATROL_SPEED = 58;
  static readonly COLL_RADIUS = 20;
  static readonly EXPL_RADIUS = 72;
  static readonly EXPL_DAMAGE = 220;
  static readonly CLONE_MIN = 18;
  static readonly CLONE_MAX = 35;

  flyPhase: number;
  destX: number;
  destY: number;
  patrolTimer = 0;
  visualY: number;
  propAngle = 0;
  cloneTimer: number;
  /** -1 / 1: which way the ship faces (drawing) */
  facing = 1;

  constructor(col: number, row: number, rng: Rng) {
    super(col, row, "airship");
    this.flyPhase = rng.uniform(0, Math.PI * 2);
    this.destX = this.x;
    this.destY = this.y;
    this.visualY = this.y - Airship.FLY_HEIGHT;
    this.cloneTimer = rng.uniform(Airship.CLONE_MIN, Airship.CLONE_MAX);
  }

  override idle(dt: number): void {
    super.idle(dt);
    this.flyPhase += dt * 1.8;
    this.propAngle += dt * 6.0;
    this.visualY = this.y - Airship.FLY_HEIGHT + Math.sin(this.flyPhase) * Airship.FLY_BOB;
  }

  override muzzle(): [number, number] {
    return [this.x, this.visualY];
  }

  override aimPoint(): [number, number] {
    return [this.x, this.visualY];
  }

  /** The tile the airship is flying over (not the one it was built on). */
  override cell(): Cell {
    return pixelToGrid(this.x, this.y);
  }

  /** Returns the shot fired (if any) and whether it is time to make copies of itself. */
  fly(dt: number, enemies: readonly Enemy[], rng: Rng): { shot: Projectile | null; clone: boolean } {
    this.age += dt;
    this.sinceShot += dt;
    this.flyPhase += dt * 1.8;
    this.propAngle += dt * 6.0;
    let clone = false;
    this.cloneTimer -= dt;
    if (this.cloneTimer <= 0) {
      clone = true;
      this.cloneTimer = rng.uniform(Airship.CLONE_MIN, Airship.CLONE_MAX);
    }
    this.patrolTimer -= dt;
    if (this.patrolTimer <= 0) {
      this.pickDest(rng);
      this.patrolTimer = rng.uniform(2.5, 5.5);
    }
    const dx = this.destX - this.x;
    const dy = this.destY - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 2) {
      const step = Math.min(Airship.PATROL_SPEED * dt, dist);
      this.x += (dx / dist) * step;
      this.y += (dy / dist) * step;
      if (Math.abs(dx) > 4) this.facing = dx > 0 ? 1 : -1;
    }
    this.visualY = this.y - Airship.FLY_HEIGHT + Math.sin(this.flyPhase) * Airship.FLY_BOB;

    this.cooldown = Math.max(0, this.cooldown - dt);
    let shot: Projectile | null = null;
    if (this.cooldown === 0) {
      const target = this.findTarget(enemies);
      if (target) {
        shot = this.fire(target);
        this.cooldown = this.def.fireRate / PACE.towerRate;
      }
    }
    return { shot, clone };
  }

  pickDest(rng: Rng): void {
    for (let i = 0; i < 30; i++) {
      const col = rng.randint(1, COLS - 2);
      const row = rng.randint(1, ROWS - 2);
      if (!isPath(col, row)) {
        [this.destX, this.destY] = gridToPixel(col, row);
        return;
      }
    }
  }

  /** A flyer, or a walker in mid-jump, touching the airship sets it off. */
  touchedBy(enemies: readonly Enemy[]): Enemy | null {
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.kind === "walker" && e.jumpHeight <= JUMP_HITS_AIRSHIP) continue;
      if (Math.hypot(e.x - this.x, e.airY - this.visualY) < Airship.COLL_RADIUS) return e;
    }
    return null;
  }

  /** Blow up: damage every goblin in the blast (in the air, so measured on screen). Returns the killed. */
  explode(enemies: readonly Enemy[]): Enemy[] {
    this.alive = false;
    const kills: Enemy[] = [];
    for (const e of enemies)
      if (e.alive && Math.hypot(e.x - this.x, e.airY - this.visualY) < Airship.EXPL_RADIUS && e.takeDamage(Airship.EXPL_DAMAGE)) kills.push(e);
    return kills;
  }
}
