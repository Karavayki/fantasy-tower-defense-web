/** Cached text images (DejaVu Sans, regular and bold), optionally outlined like the puppy game's titles. */
import { Texture } from "pixi.js";
import type { RGB } from "../core/config";

export const FONT = "TDSans";
export const FONT_BOLD = "TDSansBold";

export interface TextImage {
  tex: Texture;
  /** size in game pixels */
  w: number;
  h: number;
}

export interface TextOpts {
  color?: RGB;
  bold?: boolean;
  /** dark outline width in game pixels (0 = none) */
  outline?: number;
  outlineColor?: RGB;
  /** a soft drop shadow */
  shadow?: boolean;
}

/** Text is drawn at this many canvas pixels per game pixel, so it stays sharp when scaled up. */
export const TEXT_SCALE = 2;

export class TextRenderer {
  private cache = new Map<string, TextImage>();
  private retired: Texture[] = [];
  private m = document.createElement("canvas").getContext("2d")!;

  measure(s: string, size: number, bold = false): number {
    this.m.font = `${size}px ${bold ? FONT_BOLD : FONT}`;
    return this.m.measureText(s).width;
  }

  render(s: string, size: number, o: TextOpts = {}): TextImage {
    const key = `${s}|${size}|${o.color ?? ""}|${o.bold ? 1 : 0}|${o.outline ?? 0}|${o.outlineColor ?? ""}|${o.shadow ? 1 : 0}`;
    let t = this.cache.get(key);
    if (t) return t;
    const k = TEXT_SCALE;
    const ow = o.outline ?? 0;
    const font = `${size * k}px ${o.bold ? FONT_BOLD : FONT}`;
    this.m.font = font;
    const tw = Math.ceil(this.m.measureText(s).width / k);
    const asc = Math.ceil(size * 0.93);
    const desc = Math.ceil(size * 0.25);
    const w = tw + ow * 2 + (o.shadow ? 2 : 0) + 1;
    const h = asc + desc + ow * 2 + (o.shadow ? 2 : 0);
    const c = document.createElement("canvas");
    c.width = Math.max(1, w * k);
    c.height = Math.max(1, h * k);
    const g = c.getContext("2d")!;
    g.font = font;
    g.textBaseline = "alphabetic";
    g.lineJoin = "round";
    const x = ow * k;
    const y = (ow + asc) * k;
    const col = o.color ?? [255, 255, 255];
    if (o.shadow) {
      g.fillStyle = "rgba(0,0,0,0.45)";
      if (ow) {
        g.strokeStyle = "rgba(0,0,0,0.45)";
        g.lineWidth = ow * 2 * k;
        g.strokeText(s, x + 2 * k, y + 2 * k);
      }
      g.fillText(s, x + 2 * k, y + 2 * k);
    }
    if (ow) {
      const oc = o.outlineColor ?? [20, 16, 30];
      g.strokeStyle = `rgb(${oc[0]},${oc[1]},${oc[2]})`;
      g.lineWidth = ow * 2 * k;
      g.strokeText(s, x, y);
    }
    g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
    g.fillText(s, x, y);
    t = { tex: Texture.from(c, true), w, h };
    if (this.cache.size > 500) {
      for (const v of this.cache.values()) this.retired.push(v.tex);
      this.cache.clear();
    }
    this.cache.set(key, t);
    return t;
  }

  /** Free textures dropped from the cache; call between frames, never mid-frame. */
  collect(): void {
    for (const t of this.retired) t.destroy(true);
    this.retired = [];
  }
}

export async function loadFonts(base: string): Promise<void> {
  for (const [name, file] of [
    [FONT, "DejaVuSans.ttf"],
    [FONT_BOLD, "DejaVuSans-Bold.ttf"],
  ]) {
    const face = new FontFace(name, `url(${base}fonts/${file})`);
    await face.load();
    document.fonts.add(face);
  }
}
