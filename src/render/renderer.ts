/** Draws the game state each frame (main.py's _draw, _draw_header, _draw_panel and overlays). */
import type { Graphics, Texture } from "pixi.js";
import { C, HEADER_H, ISO_HH, ISO_HW, PANEL_X, SH, SW, TOTAL_WAVES, TOWER_DEFS, type RGB, type TowerKind } from "../core/config";
import { Airship, type Enemy, type Projectile, type Tower } from "../core/entities";
import type { Game } from "../core/game";
import { gridToPixel, isPath, rangeEllipse } from "../core/iso";
import { MUTE_BTN, OVERLAY_MAIN, OVERLAY_SECOND, PAUSE_BTN, type Rect, TOWER_BTNS, WAVE_BTN } from "../core/layout";
import { ENEMY_FRAMES, hex, mix, shade } from "./art";
import { type Art, SCALE } from "./atlas";
import { Painter } from "./painter";
import { TEXT_SCALE, type TextImage, type TextOpts, TextRenderer } from "./text";

type Area = [number, number, number, number];
const WHOLE: Area = [0, 0, SW, SH];
const TAU = Math.PI * 2;

/** Draw with PixiJS v8 without stray lines: start every arc at its own first point. */
export function arcStroke(g: Graphics, x: number, y: number, r: number, a0: number, a1: number, style: { width: number; color: number; alpha?: number }): void {
  g.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r).arc(x, y, r, a0, a1).stroke(style);
}

export class Renderer {
  readonly p = new Painter();
  readonly text = new TextRenderer();
  touch = false;
  /** wall-clock seconds, for little animations that run even when the game is paused */
  clock = 0;

  constructor(
    private arts: Map<string, Art>,
    private board: Texture,
    private chrome: Texture,
  ) {}

  art(name: string): Art {
    const a = this.arts.get(name);
    if (!a) throw new Error(`no sprite called ${name}`);
    return a;
  }

  /** Place a sprite by its anchor point. */
  put(name: string, x: number, y: number, o: { alpha?: number; scale?: number; scaleX?: number; scaleY?: number; rot?: number; tint?: number; blend?: "add" | "normal" } = {}) {
    const a = this.art(name);
    const s = o.scale ?? 1;
    return this.p.sprite(a.tex, x, y, {
      anchor: [a.ox / a.w, a.oy / a.h],
      scaleX: ((o.scaleX ?? 1) * s) / SCALE,
      scaleY: ((o.scaleY ?? 1) * s) / SCALE,
      rot: o.rot,
      alpha: o.alpha,
      tint: o.tint,
      blend: o.blend,
    });
  }

  /** Text at (x, y) placed by `align` (0 = left, 0.5 = centre, 1 = right) and top. */
  label(s: string, x: number, y: number, size: number, o: TextOpts & { align?: number; alpha?: number } = {}): TextImage {
    const t = this.text.render(s, size, o);
    const ax = o.align ?? 0;
    this.p.sprite(t.tex, Math.round(x - t.w * ax), Math.round(y), { scale: 1 / TEXT_SCALE, alpha: o.alpha });
    return t;
  }

  draw(game: Game, dt = 1 / 60): void {
    this.clock += dt;
    const p = this.p;
    p.begin();
    // free text images retired last frame (never mid-frame: the frame's sprites may still use them)
    this.text.collect();
    p.sprite(this.board, 0, 0, { scale: 1 / SCALE });
    this.drawGround(game);
    this.drawObjects(game);
    this.drawEffects(game);
    this.drawAirships(game);
    this.drawBars(game);
    this.drawFloaters(game);
    p.sprite(this.chrome, 0, 0, { scale: 1 / SCALE });
    this.drawHeader(game);
    this.drawPanel(game);
    this.drawMessages(game);
    this.drawOverlay(game);
  }

  // --- the field ----------------------------------------------------------------------
  private drawGround(game: Game): void {
    for (const s of game.fx.scorches) this.put("scorch", s.x, s.y, { scale: s.r / 24, alpha: Math.min(1, s.t / 1.5) * 0.9 });
    // ground rings (artillery blasts)
    for (const r of game.fx.rings) {
      if (!r.ground) continue;
      const k = 1 - r.t / r.dur;
      const [rx, ry] = rangeEllipse(r.maxR * (0.3 + 0.7 * k));
      const g = this.p.gfx([r.x - rx - 4, r.y - ry - 4, rx * 2 + 8, ry * 2 + 8]);
      g.ellipse(r.x, r.y, rx, ry).fill({ color: hex(r.color), alpha: 0.18 * (1 - k) });
      g.ellipse(r.x, r.y, rx, ry).stroke({ width: 3, color: hex(r.color), alpha: 0.85 * (1 - k) });
    }
    this.drawHover(game);
    // shadows of everything on or above the ground
    for (const e of game.enemies) {
      const lift = Math.max(0, e.lift);
      const k = Math.max(0.25, 1 - lift / 40);
      const sw = Math.max(6, e.radius * 3.5 * k);
      // on the middle of the road, under the feet
      this.put("shadow", e.x, e.y + 2, { scaleX: sw / 64, scaleY: (sw / 3) / 24, alpha: 0.5 * k + 0.15 });
    }
    for (const a of game.airships) this.put("shadow", a.x, a.y + 6, { scaleX: 38 / 64, scaleY: 14 / 24, alpha: 0.45 });
  }

  private drawHover(game: Game): void {
    if (game.state !== "build" && game.state !== "playing") return;
    const cell = this.touch ? game.armed : game.hover[0] >= 0 ? game.hover : null;
    if (!cell) return;
    const [col, row] = cell;
    const [cx, cy] = gridToPixel(col, row);
    const kind = game.selected;
    const def = TOWER_DEFS[kind];
    const diamond = [cx, cy - ISO_HH, cx + ISO_HW, cy, cx, cy + ISO_HH, cx - ISO_HW, cy];
    const pulse = 0.75 + 0.25 * Math.sin(this.clock * 6);
    if (isPath(col, row)) {
      this.p.gfx([cx - ISO_HW, cy - ISO_HH, ISO_HW * 2, ISO_HH * 2]).poly(diamond).fill({ color: 0xff3232, alpha: 0.35 });
      return;
    }
    const here = game.groundTowerAt(col, row);
    if (here && kind !== "airship") {
      this.p.gfx([cx - ISO_HW, cy - ISO_HH, ISO_HW * 2, ISO_HH * 2]).poly(diamond).fill({ color: 0xc83232, alpha: 0.32 });
      this.rangeRing(here.x, here.y, here.def.range, here.def.color, 0.6);
      const [, ty] = here.muzzle();
      this.label(`${here.def.name}: ${here.kills} ${here.kills === 1 ? "kill" : "kills"}`, cx, ty - 34, 12, { align: 0.5, bold: true, outline: 2, color: [235, 235, 245] });
      return;
    }
    const afford = game.gold >= def.cost;
    this.p.gfx([cx - ISO_HW, cy - ISO_HH, ISO_HW * 2, ISO_HH * 2]).poly(diamond).fill({ color: 0xffffff, alpha: (this.touch ? 0.45 * pulse : 0.32) });
    this.rangeRing(cx, cy, def.range, afford ? def.color : [200, 70, 70], 1);
    const ghost = { alpha: afford ? 0.6 : 0.4, tint: afford ? 0xffffff : 0xff8080 };
    if (kind === "airship") this.put("airship", cx, cy - Airship.FLY_HEIGHT, ghost);
    else this.put(`tower_${kind}`, cx, cy, ghost);
    if (this.touch) this.label(afford ? "Tap again to build" : `Need ${def.cost - game.gold} more gold`, cx, cy + 16, 12, { align: 0.5, bold: true, outline: 2 });
  }

  private rangeRing(x: number, y: number, range: number, c: RGB, k: number): void {
    const [rx, ry] = rangeEllipse(range);
    const g = this.p.gfx([x - rx, y - ry, rx * 2, ry * 2]);
    g.ellipse(x, y, rx, ry).fill({ color: hex(c), alpha: 0.12 * k });
    g.ellipse(x, y, rx, ry).stroke({ width: 1.5, color: hex(mix(c, [255, 255, 255], 0.3)), alpha: 0.6 * k });
  }

  /** Towers and walking goblins, back to front. */
  private drawObjects(game: Game): void {
    const items: { y: number; draw: () => void }[] = [];
    for (const t of game.towers) if (!t.flying) items.push({ y: t.y + 6, draw: () => this.drawTower(t) });
    for (const e of game.enemies) if (e.kind === "walker") items.push({ y: e.y, draw: () => this.drawEnemy(e) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
    // flyers are high up: above everything on the ground
    const flyers = game.enemies.filter((e) => e.kind === "flyer").sort((a, b) => a.y - b.y);
    for (const e of flyers) this.drawEnemy(e);
  }

  private drawTower(t: Tower): void {
    // pop up when built
    const a = Math.min(1, t.age / 0.28);
    const pop = a < 1 ? 0.6 + 0.4 * a + Math.sin(a * Math.PI) * 0.12 : 1;
    this.put(`tower_${t.kind}`, t.x, t.y, { scaleY: pop, scaleX: a < 1 ? 1 + (1 - pop) * 0.3 : 1 });
    if (a < 1) return;
    const [mx, my] = t.muzzle();
    if (t.kind === "elf_archer") {
      const glow = Math.max(0, 1 - t.sinceShot / 0.35);
      this.put("weapon_elf_archer", mx, my + 1 + ISO_HH * 0.5, { scale: 1 + glow * 0.5 });
      if (glow > 0) this.put("glow", mx, my + 1 + ISO_HH * 0.5, { scale: 0.25 + glow * 0.2, blend: "add", alpha: glow * 0.8, tint: 0xa0ff80 });
      return;
    }
    const aim = t.sinceShot > 50 ? 0.45 : t.aim;
    const kick = t.sinceShot < 0.12 ? (1 - t.sinceShot / 0.12) * (t.kind === "artillery" ? 3 : 1.5) : 0;
    const flip = Math.cos(aim) < 0 ? -1 : 1;
    this.put(`weapon_${t.kind}`, mx - Math.cos(aim) * kick, my - 2 - Math.sin(aim) * kick, { rot: aim, scaleY: flip });
  }

  private drawEnemy(e: Enemy): void {
    const flyer = e.kind === "flyer";
    const look = flyer ? (e.bomber ? "flyBomber" : "flyer") : e.bomber ? "bomber" : e.laser ? "laser" : "goblin";
    const phase = flyer ? e.walkPhase * 2.2 : e.walkPhase;
    const f = Math.floor((((phase % TAU) + TAU) % TAU) / TAU * ENEMY_FRAMES) % ENEMY_FRAMES;
    const name = `${look}_${f}`;
    this.put(name, e.x, e.visualY);
    if (e.hitFlash > 0) this.put(name, e.x, e.visualY, { blend: "add", alpha: (e.hitFlash / 0.12) * 0.6 });
    if (e.bomber) {
      const r = e.radius + 5 + Math.sin(e.pulsePhase) * 3;
      const al = (160 + Math.sin(e.pulsePhase) * 80) / 255;
      const g = this.p.gfx([e.x - r - 2, e.visualY - r - 2, r * 2 + 4, r * 2 + 4]);
      g.circle(e.x, e.visualY, r).stroke({ width: 2, color: hex(C.bomber), alpha: al });
    }
  }

  // --- effects --------------------------------------------------------------------------
  private drawEffects(game: Game): void {
    for (const s of game.projectiles) this.drawShot(s);
    const fx = game.fx;
    for (const q of fx.p) {
      const life = Math.max(0, q.life / q.max);
      const x = q.x;
      const y = q.y - q.z;
      switch (q.kind) {
        case "puff": {
          const grow = 1 + (1 - life) * 1.4;
          this.put("puff", x, y, { scale: (q.size / 24) * grow, alpha: life * 0.55, tint: hex(q.color) });
          break;
        }
        case "spark":
        case "ember":
          this.put("glow", x, y, { scale: (q.size / 32) * (q.kind === "ember" ? 1.6 : 1.2), alpha: life, tint: hex(q.color), blend: "add" });
          break;
        case "debris":
          this.put("feather", x, y, { scaleX: q.size / 6, scaleY: q.size / 4, rot: q.life * 9, alpha: Math.min(1, life * 2), tint: hex(shade(q.color, 0.9)) });
          break;
        case "feather":
          this.put("feather", x, y, { scale: q.size / 3, rot: Math.sin(q.life * 6) * 0.8, alpha: Math.min(1, life * 2), tint: hex(q.color) });
          break;
      }
    }
    for (const f of fx.flashes) {
      const k = f.t / f.dur;
      this.put("glow", f.x, f.y, { scale: (f.size / 32) * (0.7 + 0.5 * (1 - k)), alpha: k, tint: hex(f.color), blend: "add" });
    }
    for (const r of fx.rings) {
      if (r.ground) continue;
      const k = 1 - r.t / r.dur;
      const rad = r.maxR * k;
      const al = r.t / r.dur;
      if (rad < 1) continue;
      this.put("glow", r.x, r.y, { scale: (r.maxR / 32) * 0.8 * (1 - k * 0.5), alpha: al * 0.5, tint: hex(r.color), blend: "add" });
      const g = this.p.gfx([r.x - rad - 4, r.y - rad - 4, rad * 2 + 8, rad * 2 + 8]);
      g.circle(r.x, r.y, rad).stroke({ width: 4, color: hex(r.color), alpha: al * 0.86 });
      if (rad > 10) g.circle(r.x, r.y, rad - 8).stroke({ width: 2.5, color: hex(r.inner), alpha: Math.min(1, al + 0.2) });
    }
    for (const b of fx.beams) {
      const k = b.t / b.dur;
      const g = this.p.gfx([Math.min(b.sx, b.tx) - 6, Math.min(b.sy, b.ty) - 6, Math.abs(b.tx - b.sx) + 12, Math.abs(b.ty - b.sy) + 12]);
      g.moveTo(b.sx, b.sy).lineTo(b.tx, b.ty).stroke({ width: 5, color: 0x5affff, alpha: 0.3 * k, cap: "round" });
      g.moveTo(b.sx, b.sy).lineTo(b.tx, b.ty).stroke({ width: 2, color: 0xd8ffff, alpha: 0.95 * k, cap: "round" });
      this.put("glow", b.tx, b.ty, { scale: b.hit ? 0.5 : 0.3, alpha: k, tint: 0x80ffff, blend: "add" });
      this.put("glow", b.sx, b.sy, { scale: 0.22, alpha: k, tint: 0x80ffff, blend: "add" });
    }
  }

  private drawShot(s: Projectile): void {
    const ang = s.pierce ? Math.atan2(s.vy, s.vx) : Math.atan2(s.aimY - s.y, s.aimX - s.x);
    this.put(`shot_${s.kind}`, s.x, s.y, { rot: s.kind === "artillery" || s.kind === "airship" ? 0 : ang });
  }

  private drawAirships(game: Game): void {
    const ships = [...game.airships].sort((a, b) => a.visualY - b.visualY);
    for (const a of ships) {
      const pop = Math.min(1, a.age / 0.3);
      this.put("airship", a.x, a.visualY, { scale: 0.7 + 0.3 * pop });
      const c = TOWER_DEFS.airship.color;
      const g = this.p.gfx([a.x - 34, a.visualY - 26, 68, 28]);
      for (const side of [-1, 1]) {
        const px = a.x + side * 20;
        const py = a.visualY - 12;
        g.ellipse(px, py, 9, 4).fill({ color: 0xffffff, alpha: 0.12 });
        for (const off of [0, Math.PI / 2]) {
          const an = a.propAngle * side + off;
          const dx = Math.cos(an) * 9;
          const dy = Math.sin(an) * 4;
          g.moveTo(px - dx, py - dy).lineTo(px + dx, py + dy).stroke({ width: 2, color: hex(shade(c, 0.9)), cap: "round" });
        }
        g.circle(px, py, 2.6).fill(hex(shade(c, 0.45)));
      }
    }
  }

  /** Health bars and bomber warnings, on top of everything on the field. */
  private drawBars(game: Game): void {
    if (!game.enemies.length) return;
    const g = this.p.gfx([0, HEADER_H - 60, PANEL_X + 40, SH - HEADER_H + 60]);
    for (const e of game.enemies) {
      const r = e.radius;
      const bw = r * 2 + 4;
      const bx = e.x - r - 2;
      const by = e.visualY - r - 12;
      const k = e.hp / e.maxHp;
      g.roundRect(bx - 1, by - 1, bw + 2, 6, 2).fill({ color: 0x140c10, alpha: 0.8 });
      g.rect(bx, by, bw, 4).fill(0xb82828);
      const col: RGB = k > 0.5 ? mix([240, 220, 60], [60, 210, 60], (k - 0.5) * 2) : mix([235, 70, 40], [240, 220, 60], k * 2);
      if (k > 0) g.rect(bx, by, bw * k, 4).fill(hex(col));
      if (e.bomber) this.put("bang", e.x, by - 5);
    }
  }

  private drawFloaters(game: Game): void {
    for (const f of game.fx.floaters) {
      const k = f.t / f.dur;
      this.label(f.text, f.x, f.y - (1 - k) * 22, 13, { align: 0.5, bold: true, color: f.color, outline: 2, alpha: Math.min(1, k * 2.5) });
    }
  }

  // --- header and panel -----------------------------------------------------------------
  private drawHeader(game: Game): void {
    this.put("coin", 24, 25);
    this.label(`${game.gold}`, 38, 14, 19, { bold: true, color: C.gold });
    this.put("heart", 184, 25);
    this.label(`${game.lives}`, 198, 14, 19, { bold: true, color: C.lives });
    this.put("head", 342, 25);
    this.label(`${game.score}`, 358, 14, 19, { bold: true, color: C.cyan });
    const cx = SW / 2;
    if (game.state === "build" || (game.state === "paused" && game.pausedFrom === "build")) {
      if (game.wave < TOTAL_WAVES) {
        const hot = game.state === "build";
        this.button(WAVE_BTN, `Start Wave ${game.wave + 1}${this.touch ? "" : "  [Space]"}`, [36, 170, 54], hot ? 0.75 + 0.25 * Math.sin(this.clock * 4) : 0, 16);
      }
    } else {
      this.label(`Wave ${game.wave} / ${TOTAL_WAVES}`, cx, 6, 24, { align: 0.5, bold: true });
      if (game.state === "playing" || game.state === "paused") {
        const cfg = game.waveCfg;
        const total = cfg ? cfg.count : 1;
        const left = game.remaining;
        const g = this.p.gfx([cx - 62, 36, 124, 8]);
        g.roundRect(cx - 60, 38, 120, 5, 2.5).fill({ color: 0x000000, alpha: 0.5 });
        g.roundRect(cx - 60, 38, 120 * (left / total), 5, 2.5).fill(hex(C.orange));
        this.label(`${left} left`, cx + 66, 33, 11, { color: C.orange });
      }
    }
    this.iconButton(PAUSE_BTN, "pause", game.state === "paused");
    this.iconButton(MUTE_BTN, game.muted ? "muted" : "sound", game.muted);
  }

  private button(r: Rect, text: string, c: RGB, glow: number, size: number): void {
    const g = this.p.gfx([r.x - 6, r.y - 6, r.w + 12, r.h + 12]);
    if (glow > 0) g.roundRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 9).fill({ color: hex(c), alpha: 0.25 * glow });
    g.roundRect(r.x, r.y, r.w, r.h, 7).fill(hex(shade(c, 0.75)));
    g.roundRect(r.x, r.y, r.w, r.h - 3, 7).fill(hex(c));
    g.roundRect(r.x + 3, r.y + 2, r.w - 6, (r.h - 3) / 2 - 1, 5).fill({ color: 0xffffff, alpha: 0.18 });
    g.roundRect(r.x, r.y, r.w, r.h, 7).stroke({ width: 1.5, color: 0xffffff, alpha: 0.85 });
    const t = this.text.render(text, size, { bold: true, outline: 1, outlineColor: shade(c, 0.4) });
    this.p.sprite(t.tex, Math.round(r.x + r.w / 2 - t.w / 2), Math.round(r.y + (r.h - 3) / 2 - t.h / 2 + 1), { scale: 1 / TEXT_SCALE });
  }

  private iconButton(r: Rect, icon: "pause" | "sound" | "muted", on: boolean): void {
    const g = this.p.gfx([r.x - 2, r.y - 2, r.w + 4, r.h + 4]);
    g.roundRect(r.x, r.y, r.w, r.h, 8).fill({ color: on ? 0x3c3c78 : 0x22224a });
    g.roundRect(r.x, r.y, r.w, r.h, 8).stroke({ width: 1.2, color: 0xb4b4d2, alpha: 0.6 });
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const col = icon === "muted" ? 0xffb0b0 : 0xffffff;
    if (icon === "pause") {
      g.roundRect(cx - 6, cy - 7, 4, 14, 1).fill(col);
      g.roundRect(cx + 2, cy - 7, 4, 14, 1).fill(col);
      return;
    }
    g.poly([cx - 9, cy - 3, cx - 5, cy - 3, cx, cy - 8, cx, cy + 8, cx - 5, cy + 3, cx - 9, cy + 3]).fill(col);
    if (icon === "muted") {
      g.moveTo(cx + 3, cy - 4).lineTo(cx + 10, cy + 4).stroke({ width: 2, color: col, cap: "round" });
      g.moveTo(cx + 10, cy - 4).lineTo(cx + 3, cy + 4).stroke({ width: 2, color: col, cap: "round" });
    } else {
      arcStroke(g, cx + 1, cy, 5, -0.9, 0.9, { width: 1.8, color: col });
      arcStroke(g, cx + 1, cy, 9, -0.9, 0.9, { width: 1.8, color: col });
    }
  }

  private drawPanel(game: Game): void {
    for (const { kind, r } of TOWER_BTNS) this.towerCard(game, kind, r);
    const lines = this.touch
      ? ["Tap a tower, then tap a tile twice", "to build it there."]
      : ["Click the grass to build.", "1-6 pick a tower, Space starts", "a wave, P pauses, M sound."];
    let y = TOWER_BTNS[TOWER_BTNS.length - 1].r.y + TOWER_BTNS[0].r.h + 8;
    for (const l of lines) {
      this.label(l, PANEL_X + 10, y, 12, { color: [150, 150, 175] });
      y += 16;
    }
  }

  private towerCard(game: Game, kind: TowerKind, r: Rect): void {
    const d = TOWER_DEFS[kind];
    const sel = game.selected === kind;
    const can = game.gold >= d.cost;
    const g = this.p.gfx([r.x - 3, r.y - 3, r.w + 6, r.h + 6]);
    if (sel) g.roundRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 7).fill({ color: hex(d.color), alpha: 0.25 });
    g.roundRect(r.x, r.y, r.w, r.h, 6).fill(sel ? 0x2d2d55 : 0x1c1c34);
    g.roundRect(r.x, r.y, r.w, r.h, 6).stroke({ width: sel ? 2 : 1.5, color: sel ? 0xffffff : can ? 0x78788c : 0x46464e });
    // picture of the tower, with its key
    const dim = can ? 1 : 0.45;
    const tint = can ? 0xffffff : 0x808080;
    if (kind === "airship") this.put("airship", r.x + 26, r.y + 50, { scale: 0.85, alpha: dim + 0.2, tint });
    else this.put(`tower_${kind}`, r.x + 26, r.y + 70, { scale: 0.68, alpha: dim + 0.2, tint });
    g.circle(r.x + 11, r.y + 12, 8).fill(sel ? 0xffffff : 0x3a3a60);
    this.label(d.key, r.x + 11, r.y + 5, 12, { align: 0.5, bold: true, color: sel ? [30, 30, 60] : [230, 230, 240] });
    const tx = r.x + 54;
    this.label(d.name, tx, r.y + 5, 14, { bold: true, color: can ? C.white : [130, 130, 140] });
    this.put("coin", tx + 6, r.y + 30, { scale: 0.7 });
    this.label(`${d.cost}`, tx + 14, r.y + 23, 13, { bold: true, color: can ? C.gold : [230, 90, 90] });
    const lines = this.wrap(d.desc, 12, r.x + r.w - tx - 4);
    lines.slice(0, 2).forEach((l, i) => this.label(l, tx, r.y + 41 + i * 14, 12, { color: can ? C.lightGray : C.gray }));
    const kills = game.killsByKind[kind];
    this.label(`Dmg ${d.damage}  Rng ${d.range}`, tx, r.y + 71, 12, { color: can ? C.cyan : [70, 130, 130] });
    if (kills) {
      // goblins this kind of tower has slain (a head and a number, right-aligned)
      const t = this.label(`${kills}`, r.x + r.w - 6, r.y + 71, 12, { align: 1, bold: true, color: [200, 230, 200] });
      this.put("head", r.x + r.w - 12 - t.w, r.y + 78, { scale: 0.5 });
    }
  }

  /** Break text into lines that fit `width` pixels (by words, unlike the original's fixed cut). */
  wrap(s: string, size: number, width: number): string[] {
    const out: string[] = [];
    let line = "";
    for (const w of s.split(" ")) {
      const next = line ? `${line} ${w}` : w;
      if (line && this.text.measure(next, size) > width) {
        out.push(line);
        line = w;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  // --- messages and overlays ---------------------------------------------------------------
  private drawMessages(game: Game): void {
    if (game.state === "build" && game.wave === 0 && game.towers.length < 2) {
      const lines = this.touch
        ? ["1. Tap a tower on the right.", "2. Tap a grass tile twice to build.", "3. Tap Start Wave."]
        : ["1. Pick a tower on the right (or press 1-6).", "2. Click a grass tile to build it.", "3. Press Start Wave (or Space)."];
      const g = this.p.gfx([8, 56, 304, 76]);
      g.roundRect(10, 58, 300, 72, 8).fill({ color: 0x0c0c1e, alpha: 0.78 });
      g.roundRect(10, 58, 300, 72, 8).stroke({ width: 1, color: 0xffffff, alpha: 0.25 });
      this.label("Stop the goblins reaching the gate!", 20, 63, 13, { bold: true, color: C.gold });
      lines.forEach((l, i) => this.label(l, 20, 83 + i * 15, 12, { color: [220, 220, 235] }));
    }
    if (game.banner) {
      const b = game.banner;
      const a = Math.min(1, b.t * 3, (game.stateT + 0.05) * 6);
      this.label(b.text, PANEL_X / 2, 64, 22, { align: 0.5, bold: true, color: b.color, outline: 3, alpha: a });
    }
    if (game.toast) {
      const a = Math.min(1, game.toast.t * 3);
      const t = this.text.render(game.toast.text, 15, { bold: true, color: [255, 210, 210] });
      const x = PANEL_X / 2 - t.w / 2;
      const g = this.p.gfx([x - 14, SH - 46, t.w + 28, 34]);
      g.roundRect(x - 12, SH - 44, t.w + 24, 30, 8).fill({ color: 0x280c14, alpha: 0.85 * a });
      this.p.sprite(t.tex, Math.round(x), SH - 39, { scale: 1 / TEXT_SCALE, alpha: a });
    }
  }

  private drawOverlay(game: Game): void {
    const s = game.state;
    if (s !== "paused" && s !== "gameover" && s !== "victory") return;
    const fade = s === "paused" ? 1 : Math.min(1, game.stateT * 2.5);
    const g = this.p.gfx(WHOLE);
    g.rect(0, 0, SW, SH).fill({ color: 0x000000, alpha: 0.62 * fade });
    const cx = SW / 2;
    const cy = SH / 2;
    if (s === "paused") {
      this.label("Paused", cx, cy - 110, 56, { align: 0.5, bold: true, outline: 4, shadow: true });
      this.label(`Wave ${game.wave} of ${TOTAL_WAVES}, ${game.lives} lives left`, cx, cy - 30, 20, { align: 0.5, color: C.lightGray });
      this.button(OVERLAY_MAIN, this.touch ? "Resume" : "Resume  [P]", [36, 170, 54], 0, 18);
      this.button(OVERLAY_SECOND, this.touch ? "Restart" : "Restart  [R]", [90, 90, 140], 0, 15);
      return;
    }
    const win = s === "victory";
    const title = win ? "VICTORY!" : "GAME OVER";
    const col = win ? C.gold : C.lives;
    const drop = (1 - Math.min(1, game.stateT * 3)) * -30;
    this.label(title, cx, cy - 130 + drop, 64, { align: 0.5, bold: true, color: col, outline: 4, shadow: true, alpha: fade });
    this.label(win ? `All ${TOTAL_WAVES} goblin waves defeated!` : "The goblins broke through!", cx, cy - 40, 26, { align: 0.5, bold: true, alpha: fade });
    this.label(`Goblins slain: ${game.score}`, cx, cy + 2, 24, { align: 0.5, bold: true, color: C.gold, alpha: fade });
    this.label(win ? `Lives left: ${game.lives} of 20` : `You reached wave ${game.wave} of ${TOTAL_WAVES}`, cx, cy + 34, 18, { align: 0.5, color: C.lightGray, alpha: fade });
    if (game.stateT > 0.5) this.button(OVERLAY_MAIN, this.touch ? "Play again" : "Play again  [R]", win ? [200, 150, 30] : [36, 170, 54], 0.6 + 0.4 * Math.sin(this.clock * 3), 18);
    if (win) for (let i = 0; i < 3; i++) this.put("glow", cx + Math.sin(this.clock * 1.3 + i * 2.1) * 230, cy - 130 + Math.cos(this.clock * 1.7 + i) * 40, { scale: 0.6, blend: "add", alpha: 0.5, tint: 0xffe080 });
  }
}

