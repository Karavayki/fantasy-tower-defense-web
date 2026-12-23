/** The game rules and state machine (from the Game class in main.py, minus the drawing). */
import { Bot } from "./bot";
import {
  BOMBER_BLAST_RADIUS,
  BOMBER_EVERY,
  C,
  PANEL_X,
  PACE,
  STARTING_GOLD,
  STARTING_LIVES,
  TOTAL_WAVES,
  TOWER_DEFS,
  TOWER_KEYS,
  type TowerKind,
  type WaveConfig,
  waveConfig,
  waveNews,
} from "./config";
import { Airship, Enemy, type Projectile, Tower } from "./entities";
import { Fx } from "./fx";
import { cellKey, inGrid, isPath, pixelToGrid } from "./iso";
import { FIELD, MUTE_BTN, OVERLAY_MAIN, OVERLAY_SECOND, PAUSE_BTN, TOWER_BTNS, WAVE_BTN, inRect } from "./layout";
import { Rng } from "./rng";
import { MAX_QUEUED, type SoundCue, type SoundName } from "./sounds";

export type State = "build" | "playing" | "paused" | "gameover" | "victory";

/** Most airships the cloning can make (copies stop at more than 5). */
export const MAX_AIRSHIPS = 6;

const DIGITS: Record<string, number> = {};
for (let i = 0; i < 6; i++) {
  DIGITS[`Digit${i + 1}`] = i;
  DIGITS[`Numpad${i + 1}`] = i;
}

export class Game {
  rng: Rng;
  seed: number;
  state: State = "build";
  /** the state to go back to after a pause */
  pausedFrom: "build" | "playing" = "build";
  gold = STARTING_GOLD;
  lives = STARTING_LIVES;
  wave = 0;
  score = 0;
  killsByKind: Record<TowerKind, number> = { machine_gun: 0, elf_archer: 0, crossbow: 0, rifleman: 0, artillery: 0, airship: 0 };
  towers: Tower[] = [];
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  fx = new Fx();
  sounds: SoundCue[] = [];

  selected: TowerKind = TOWER_KEYS[0];
  hover: [number, number] = [-1, -1];
  /** touch screens: the first tap on a tile only aims, a second tap on the same tile builds */
  armed: [number, number] | null = null;
  waveCfg: WaveConfig | null = null;
  toSpawn = 0;
  spawnTimer = 0;
  spawnCount = 0;
  /** game time in seconds, and time in the current state */
  t = 0;
  stateT = 0;
  banner: { text: string; t: number; color: readonly [number, number, number] } | null = null;
  toast: { text: string; t: number } | null = null;
  lostThisWave = 0;
  /** airships bought (not copied) this game */
  airshipsBought = 0;
  autoplay = false;
  bot = new Bot();
  /** set by main.ts each frame: whether the sound is off (drawn on the header button) */
  muted = false;
  /** frame timings [update ms, draw ms, fps] for the debug line */
  perf: [number, number, number] = [0, 0, 60];
  /** asks main.ts to toggle the sound (the header button) */
  wantMute = false;

  constructor(seed?: number) {
    this.seed = seed ?? Math.floor(Math.random() * 2 ** 31);
    this.rng = new Rng(this.seed);
  }

  reset(): void {
    this.state = "build";
    this.gold = STARTING_GOLD;
    this.lives = STARTING_LIVES;
    this.wave = 0;
    this.score = 0;
    for (const k of TOWER_KEYS) this.killsByKind[k] = 0;
    this.towers = [];
    this.enemies = [];
    this.projectiles = [];
    this.fx.clear();
    this.waveCfg = null;
    this.toSpawn = 0;
    this.spawnTimer = 0;
    this.spawnCount = 0;
    this.stateT = 0;
    this.banner = null;
    this.toast = null;
    this.armed = null;
    this.airshipsBought = 0;
    this.bot = new Bot();
  }

  // --- sound --------------------------------------------------------------------
  sound(name: SoundName, x = PANEL_X / 2, step = 0): void {
    if (this.sounds.length >= MAX_QUEUED) return;
    this.sounds.push({ name, pan: Math.max(-1, Math.min(1, (x / PANEL_X) * 2 - 1)) * 0.6, step });
  }

  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
  }

  // --- input ----------------------------------------------------------------------
  handleKey(code: string): void {
    if (code in DIGITS) {
      this.select(TOWER_KEYS[DIGITS[code]]);
      return;
    }
    switch (this.state) {
      case "build":
        if (code === "Space" || code === "Enter" || code === "NumpadEnter") this.startNextWave();
        else if (code === "KeyP" || code === "Escape") this.pause();
        break;
      case "playing":
        if (code === "KeyP" || code === "Escape") this.pause();
        break;
      case "paused":
        if (code === "KeyP" || code === "Escape" || code === "Space" || code === "Enter" || code === "NumpadEnter") this.resume();
        else if (code === "KeyR") this.restart();
        break;
      case "gameover":
      case "victory":
        if (code === "KeyR" || ((code === "Enter" || code === "Space") && this.stateT > 0.8)) this.restart();
        break;
    }
  }

  select(kind: TowerKind): void {
    if (this.selected !== kind) this.sound("select");
    this.selected = kind;
  }

  pointerMove(x: number, y: number): void {
    this.hover = inRect(FIELD, x, y) ? pixelToGrid(x, y) : [-1, -1];
  }

  /** A click or tap at screen point (x, y). */
  pointerDown(x: number, y: number, touch = false): void {
    if (inRect(MUTE_BTN, x, y)) {
      this.wantMute = true;
      return;
    }
    if (this.state === "paused") {
      if (inRect(OVERLAY_MAIN, x, y)) this.resume();
      else if (inRect(OVERLAY_SECOND, x, y)) this.restart();
      return;
    }
    if (this.state === "gameover" || this.state === "victory") {
      if (inRect(OVERLAY_MAIN, x, y) && this.stateT > 0.5) this.restart();
      return;
    }
    if (inRect(PAUSE_BTN, x, y)) {
      this.pause();
      return;
    }
    if (this.state === "build" && this.wave < TOTAL_WAVES && inRect(WAVE_BTN, x, y)) {
      this.startNextWave();
      return;
    }
    if (x >= PANEL_X) {
      for (const b of TOWER_BTNS) if (inRect(b.r, x, y)) this.select(b.kind);
      return;
    }
    if (!inRect(FIELD, x, y)) return;
    const [col, row] = pixelToGrid(x, y);
    if (col < 0) {
      this.armed = null;
      return;
    }
    this.hover = [col, row];
    if (touch && !(this.armed && this.armed[0] === col && this.armed[1] === row)) {
      this.armed = [col, row]; // first tap: show where it goes and how far it reaches
      return;
    }
    this.armed = null;
    this.tryPlace(col, row);
  }

  // --- building ------------------------------------------------------------------
  groundTowerAt(col: number, row: number): Tower | null {
    for (const t of this.towers) if (!t.flying && t.col === col && t.row === row) return t;
    return null;
  }

  /** Why a tower can't go here, or null if it can. */
  placeProblem(col: number, row: number, kind = this.selected): string | null {
    if (!inGrid(col, row)) return "off the board";
    if (isPath(col, row)) return "That's the goblins' road";
    // ground towers can't share a tile; airships can (they fly off)
    if (kind !== "airship" && this.groundTowerAt(col, row)) return "There's a tower here";
    if (this.gold < TOWER_DEFS[kind].cost) return `Need ${TOWER_DEFS[kind].cost - this.gold} more gold`;
    return null;
  }

  tryPlace(col: number, row: number, kind = this.selected): boolean {
    const why = this.placeProblem(col, row, kind);
    if (why) {
      if (why !== "off the board") {
        this.toast = { text: why, t: 1.6 };
        this.sound("nope");
      }
      return false;
    }
    this.gold -= TOWER_DEFS[kind].cost;
    const t = kind === "airship" ? new Airship(col, row, this.rng) : new Tower(col, row, kind);
    if (kind === "airship") this.airshipsBought++;
    this.towers.push(t);
    this.sound("build", t.x);
    this.fx.burst("puff", t.x, t.y, 2, 8, [200, 190, 170], 60, 30, 0.6, 7);
    return true;
  }

  // --- waves ------------------------------------------------------------------------
  startNextWave(): void {
    if (this.state !== "build" || this.wave >= TOTAL_WAVES) return;
    this.wave += 1;
    this.waveCfg = waveConfig(this.wave);
    this.toSpawn = this.waveCfg.count;
    this.spawnTimer = 0;
    this.lostThisWave = 0;
    this.setState("playing");
    const news = waveNews(this.wave);
    this.banner = { text: news ?? `Wave ${this.wave}`, t: news ? 3.2 : 1.6, color: news ? C.orange : C.white };
    this.sound("waveStart", PANEL_X / 2, this.wave);
  }

  pause(): void {
    if (this.state !== "build" && this.state !== "playing") return;
    this.pausedFrom = this.state;
    this.setState("paused");
    this.sound("pause");
  }

  resume(): void {
    if (this.state !== "paused") return;
    this.setState(this.pausedFrom);
    this.sound("unpause");
  }

  restart(): void {
    this.reset();
    this.sound("select");
  }

  // --- update ------------------------------------------------------------------------
  update(dt: number): void {
    this.t += dt;
    this.stateT += dt;
    if (this.banner && (this.banner.t -= dt) <= 0) this.banner = null;
    if (this.toast && (this.toast.t -= dt) <= 0) this.toast = null;
    if (this.state === "paused") return;
    if (this.towers.some((t) => !t.alive)) this.towers = this.towers.filter((t) => t.alive);
    if (this.autoplay) this.bot.control(this, dt);
    if (this.state === "playing") this.step(dt);
    this.fx.update(dt);
    if (this.state !== "playing") for (const t of this.towers) t.idle(dt);
  }

  private spawn(): void {
    const cfg = this.waveCfg!;
    this.spawnCount++;
    const bomber = this.spawnCount % BOMBER_EVERY === 0;
    let e: Enemy;
    if (this.rng.random() < cfg.flyerRatio) {
      e = new Enemy({ hp: Math.trunc(cfg.hp * 0.8), speed: Math.trunc(cfg.speed * cfg.flyerSpeedMult) * PACE.goblinSpeed, reward: cfg.reward + 2, kind: "flyer", bomber }, this.rng);
    } else {
      const laser = !bomber && this.rng.random() < cfg.laserRatio;
      e = new Enemy(
        { hp: cfg.hp, speed: Math.trunc(cfg.speed * cfg.walkerSpeedMult) * PACE.goblinSpeed, reward: cfg.reward + (laser ? 2 : 0), jumpFreqMult: cfg.walkerJumpMult, bomber, laser },
        this.rng,
      );
    }
    this.enemies.push(e);
  }

  /** One logic step of a wave in progress (main.py's _update). */
  step(dt: number): void {
    // 1. spawn
    if (this.toSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawn();
        this.toSpawn--;
        this.spawnTimer = PACE.spawnInterval;
      }
    }

    // 2. goblins move; the ones that reach the end cost a life
    const towerCells = new Set<number>();
    for (const t of this.towers) if (!t.flying) towerCells.add(cellKey(t.col, t.row));
    for (const e of this.enemies) {
      e.update(dt, towerCells, this.rng);
      if (e.reachedEnd && e.alive) {
        e.alive = false;
        this.lives = Math.max(0, this.lives - 1);
        this.lostThisWave++;
        this.sound("leak", e.x);
        this.fx.floater(e.x - 30, e.visualY - 20, "-1 life", C.lives);
        if (e.bomber) this.bomberExplode(e);
        if (this.lives === 0) {
          this.enemies = this.enemies.filter((g) => g.alive);
          this.setState("gameover");
          this.banner = null;
          this.sound("gameover");
          return;
        }
      }
    }
    this.enemies = this.enemies.filter((e) => e.alive);

    // 3. laser goblins zap towers now and then
    for (const e of this.enemies) {
      const shot = e.tryLaserShot(dt, this.towers, this.rng);
      if (!shot) continue;
      this.fx.beam(shot.beam.sx, shot.beam.sy, shot.beam.tx, shot.beam.ty, shot.beam.hit);
      this.sound("laser", e.x);
      if (shot.victim) this.destroyTower(shot.victim);
    }
    this.towers = this.towers.filter((t) => t.alive);

    // 4. towers shoot; airships patrol and sometimes copy themselves
    const newShips: Airship[] = [];
    let ships = this.towers.filter((t) => t.flying).length;
    for (const t of this.towers) {
      let shot: Projectile | null;
      if (t instanceof Airship) {
        const r = t.fly(dt, this.enemies, this.rng);
        shot = r.shot;
        if (r.clone) {
          // fewer airships copy faster: 2 copies up to 3 ships, 1 up to 5, none after that
          const copies = ships <= 3 ? 2 : ships <= 5 ? 1 : 0;
          for (let i = 0; i < copies; i++) {
            const c = new Airship(t.col, t.row, this.rng);
            c.x = t.x + this.rng.uniform(-30, 30);
            c.y = t.y + this.rng.uniform(-20, 20);
            c.visualY = c.y - Airship.FLY_HEIGHT;
            newShips.push(c);
          }
          ships += copies;
          if (copies) {
            this.sound("airshipClone", t.x);
            this.fx.burst("spark", t.x, t.visualY, 0, 14, [255, 230, 120], 90, 40, 0.6, 3);
          }
        }
      } else {
        shot = t.update(dt, this.enemies);
      }
      if (shot) {
        this.projectiles.push(shot);
        this.onShot(t, shot);
      }
    }
    this.towers.push(...newShips);

    // 5. airships that a goblin touches explode
    for (const t of this.towers) {
      if (!(t instanceof Airship) || !t.alive) continue;
      if (!t.touchedBy(this.enemies)) continue;
      const kills = t.explode(this.enemies);
      this.fx.ring(t.x, t.visualY, Airship.EXPL_RADIUS, 0.55, [255, 160, 40], [255, 240, 180]);
      this.fx.burst("ember", t.x, t.visualY, 0, 26, [255, 190, 70], 170, 120, 0.9, 3);
      this.fx.burst("debris", t.x, t.y, Airship.FLY_HEIGHT, 10, [150, 120, 50], 110, 160, 1.1, 3);
      this.fx.burst("puff", t.x, t.visualY, 0, 10, [90, 80, 70], 50, 25, 1.0, 12);
      this.sound("airshipBoom", t.x);
      for (const e of kills) this.onKill(e, t);
    }
    this.towers = this.towers.filter((t) => t.alive);

    // 6. shots
    for (const p of this.projectiles) {
      const kills = p.update(dt, this.enemies);
      if (!p.alive) this.onShotEnd(p);
      for (const e of kills) this.onKill(e, p.firedBy);
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
    this.enemies = this.enemies.filter((e) => e.alive);
    this.towers = this.towers.filter((t) => t.alive);

    // 7. wave over?
    if (this.toSpawn === 0 && this.enemies.length === 0) {
      if (this.wave >= TOTAL_WAVES) {
        this.setState("victory");
        this.banner = null;
        this.sound("victory");
      } else {
        this.setState("build");
        this.banner = { text: this.lostThisWave ? `Wave ${this.wave} complete!` : `Wave ${this.wave} complete, no goblin got through!`, t: 2.2, color: [180, 255, 140] };
        this.sound("waveClear", PANEL_X / 2, this.wave);
      }
    }
  }

  private onShot(t: Tower, p: Projectile): void {
    const names: Record<TowerKind, SoundName> = {
      machine_gun: "shotMg",
      elf_archer: "shotArrow",
      crossbow: "shotBolt",
      rifleman: "shotRifle",
      artillery: "shotCannon",
      airship: "shotAirship",
    };
    this.sound(names[t.kind], t.x);
    const big = t.kind === "artillery";
    this.fx.flash(p.x, p.y, big ? 14 : t.kind === "machine_gun" ? 7 : 9, big ? [255, 180, 90] : [255, 240, 190], big ? 0.12 : 0.07);
    if (big) this.fx.burst("puff", p.x, p.y, 0, 4, [150, 140, 130], 30, 20, 0.7, 6);
  }

  private onShotEnd(p: Projectile): void {
    if (p.end === "boom") {
      this.fx.ring(p.groundX, p.groundY, p.splash, 0.5, [255, 160, 40], [255, 240, 180], true);
      this.fx.burst("ember", p.x, p.y, 0, 18, [255, 170, 60], 150, 110, 0.7, 3);
      this.fx.burst("puff", p.x, p.y, 0, 8, [110, 100, 90], 45, 30, 0.9, 10);
      this.fx.scorch(p.groundX, p.groundY, 20);
      this.sound("boom", p.x);
    } else if (p.end === "hit") {
      this.fx.burst("spark", p.x, p.y, 0, 4, p.color, 80, 50, 0.25, 2);
      this.sound("hit", p.x);
    } else if (p.end === "fizzle") {
      this.fx.burst("puff", p.x, p.y, 0, 2, [180, 180, 170], 20, 10, 0.35, 4);
    }
  }

  private onKill(e: Enemy, by: Tower | null): void {
    this.gold += e.reward;
    this.score += 1;
    if (by) {
      by.kills += 1;
      this.killsByKind[by.kind] += 1;
    }
    const body = e.bomber ? C.bomber : e.kind === "flyer" ? C.flyer : e.laser ? C.laser : C.goblin;
    this.fx.burst("puff", e.x, e.visualY, 0, 6, [200, 210, 190], 40, 25, 0.6, 7);
    this.fx.burst(e.kind === "flyer" ? "feather" : "spark", e.x, e.visualY, 0, 8, body, 90, 90, 0.7, 3);
    this.fx.floater(e.x, e.visualY - 16, `+${e.reward}`, C.gold);
    this.sound("pop", e.x, this.score);
    if (e.bomber) this.bomberExplode(e);
  }

  /** A falling (or escaping) bomber destroys at most one tower in its own or a neighbouring tile. */
  bomberExplode(b: Enemy): void {
    this.fx.ring(b.x, b.visualY, BOMBER_BLAST_RADIUS, 0.65, C.bomber, [255, 200, 220]);
    this.fx.burst("ember", b.x, b.visualY, 0, 20, [255, 120, 150], 160, 100, 0.8, 3);
    this.sound("bomberBlast", b.x);
    const [bc, br] = pixelToGrid(b.x, b.y);
    if (bc < 0) return; // off the board (at the far end): nothing to hit
    let victim: Tower | null = null;
    let best = Infinity;
    for (const t of this.towers) {
      if (!t.alive) continue;
      const [tc, tr] = t.cell();
      if (tc < 0 || Math.abs(tc - bc) > 1 || Math.abs(tr - br) > 1) continue;
      const d = Math.hypot(t.x - b.x, t.y - b.y);
      if (d < best) {
        best = d;
        victim = t;
      }
    }
    if (victim) this.destroyTower(victim);
  }

  destroyTower(t: Tower): void {
    if (!t.alive) return;
    t.alive = false;
    const [ax, ay] = t.aimPoint();
    this.fx.burst("debris", t.x, t.y, t.y - ay, 14, t.def.color, 120, 170, 1.0, 3);
    this.fx.burst("debris", t.x, t.y, 4, 8, C.stone, 90, 130, 1.0, 3);
    this.fx.burst("puff", ax, ay, 0, 10, [120, 110, 100], 45, 30, 1.0, 11);
    this.fx.floater(t.x - 20, ay - 24, `${t.def.name} lost`, [255, 140, 140]);
    this.sound("towerLost", t.x);
  }

  // --- views for drawing and tests ---------------------------------------------------
  get airships(): Airship[] {
    return this.towers.filter((t): t is Airship => t instanceof Airship);
  }

  get remaining(): number {
    return this.enemies.length + this.toSpawn;
  }
}
