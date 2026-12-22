/**
 * All sprites are drawn once at start-up with the 2D canvas (at twice the screen size, so they
 * stay crisp on sharp screens) and packed into a few big sheets, so PixiJS can batch them.
 */
import { Rectangle, Texture, type TextureSource } from "pixi.js";

/** Drawing scale of the sprite sheets: one game pixel is SCALE sheet pixels. */
export const SCALE = 2;

export interface Art {
  tex: Texture;
  /** size in game pixels */
  w: number;
  h: number;
  /** the anchor point (in game pixels from the top-left) that is placed at the sprite's position */
  ox: number;
  oy: number;
}

type Draw = (g: CanvasRenderingContext2D) => void;

interface Pending {
  name: string;
  w: number;
  h: number;
  ox: number;
  oy: number;
  draw: Draw;
  x?: number;
  y?: number;
  sheet?: number;
}

const SHEET = 2048;
const PAD = 2;

export class AtlasBuilder {
  private items: Pending[] = [];

  /** Queue a picture `w` x `h` game pixels; `draw` paints it with (0, 0) at the anchor (ox, oy). */
  add(name: string, w: number, h: number, ox: number, oy: number, draw: Draw): void {
    this.items.push({ name, w: Math.ceil(w), h: Math.ceil(h), ox, oy, draw });
  }

  /** Pack, paint and upload. */
  build(): { arts: Map<string, Art>; sheets: HTMLCanvasElement[] } {
    // shelf packing, tallest first
    const order = [...this.items].sort((a, b) => b.h - a.h);
    const sheets: { x: number; y: number; shelf: number }[] = [{ x: 0, y: 0, shelf: 0 }];
    for (const it of order) {
      const w = it.w * SCALE + PAD * 2;
      const h = it.h * SCALE + PAD * 2;
      if (w > SHEET || h > SHEET) throw new Error(`sprite ${it.name} is too big for a sheet`);
      let s = sheets[sheets.length - 1];
      if (s.x + w > SHEET) {
        s.x = 0;
        s.y += s.shelf;
        s.shelf = 0;
      }
      if (s.y + h > SHEET) {
        s = { x: 0, y: 0, shelf: 0 };
        sheets.push(s);
      }
      it.x = s.x + PAD;
      it.y = s.y + PAD;
      it.sheet = sheets.length - 1;
      s.x += w;
      s.shelf = Math.max(s.shelf, h);
    }
    const canvases = sheets.map((s) => {
      const c = document.createElement("canvas");
      c.width = SHEET;
      c.height = Math.min(SHEET, nextPow2(s.y + s.shelf));
      return c;
    });
    for (const it of order) {
      const g = canvases[it.sheet!].getContext("2d")!;
      g.save();
      g.translate(it.x!, it.y!);
      g.beginPath();
      g.rect(0, 0, it.w * SCALE, it.h * SCALE);
      g.clip();
      g.scale(SCALE, SCALE);
      g.translate(it.ox, it.oy);
      it.draw(g);
      g.restore();
    }
    const sources: TextureSource[] = canvases.map((c) => Texture.from(c).source);
    for (const src of sources) src.style.scaleMode = "linear";
    const arts = new Map<string, Art>();
    for (const it of order) {
      const tex = new Texture({ source: sources[it.sheet!], frame: new Rectangle(it.x!, it.y!, it.w * SCALE, it.h * SCALE) });
      arts.set(it.name, { tex, w: it.w, h: it.h, ox: it.ox, oy: it.oy });
    }
    return { arts, sheets: canvases };
  }
}

function nextPow2(v: number): number {
  let p = 64;
  while (p < v) p *= 2;
  return p;
}
