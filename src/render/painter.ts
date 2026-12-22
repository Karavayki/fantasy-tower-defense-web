/**
 * A small immediate-mode layer over PixiJS (shared with puppy-home-web), so the draw code can
 * read like pygame's "blit this here, now draw that". Every frame the root container is rebuilt
 * from pooled sprites and graphics in draw order; PixiJS then batches them on the GPU.
 */
import { type BLEND_MODES, Container, type Filter, Graphics, Sprite, type Texture } from "pixi.js";

export interface SpriteOpts {
  alpha?: number;
  blend?: BLEND_MODES;
  tint?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  /** rotation in radians about the anchor */
  rot?: number;
  /** anchor as a fraction of the texture size; x, y is then where the anchor goes (not rounded) */
  anchor?: readonly [number, number];
  filters?: Filter[] | null;
}

export class Painter {
  readonly root = new Container();
  private sprites: Sprite[] = [];
  private graphics: Graphics[] = [];
  private nSprites = 0;
  private nGraphics = 0;
  private group: Container | null = null;
  private groups: Container[] = [];
  private nGroups = 0;

  begin(): void {
    this.root.removeChildren();
    for (const c of this.groups) c.removeChildren();
    this.nSprites = 0;
    this.nGraphics = 0;
    this.nGroups = 0;
    this.group = null;
  }

  private target(): Container {
    return this.group ?? this.root;
  }

  /** Draw a texture with its top-left at (x, y), pygame-style. Positions are truncated to whole pixels. */
  sprite(tex: Texture, x: number, y: number, o?: SpriteOpts): Sprite {
    let s = this.sprites[this.nSprites];
    if (!s) this.sprites.push((s = new Sprite()));
    this.nSprites++;
    s.texture = tex;
    s.alpha = o?.alpha ?? 1;
    s.blendMode = o?.blend ?? "normal";
    s.tint = o?.tint ?? 0xffffff;
    const sx = o?.scaleX ?? o?.scale ?? 1;
    const sy = o?.scaleY ?? o?.scale ?? 1;
    s.scale.set(sx, sy);
    if (o?.anchor) {
      s.anchor.set(o.anchor[0], o.anchor[1]);
      s.rotation = o.rot ?? 0;
      s.position.set(x, y);
    } else if (o?.rot !== undefined) {
      s.anchor.set(0.5, 0.5);
      s.rotation = o.rot;
      s.position.set(x, y);
    } else {
      s.anchor.set(0, 0);
      s.rotation = 0;
      s.position.set(Math.trunc(x), Math.trunc(y));
    }
    s.filters = o?.filters ?? null;
    this.target().addChild(s);
    return s;
  }

  /** Expected area of each Graphics drawn this frame (screen px), for audit(); null = not checked. */
  private areas: ([number, number, number, number] | null)[] = [];

  /** A cleared Graphics placed at the current point of the draw order.
   * `area`, when given, is where everything drawn into it must stay; audit() checks that. */
  gfx(area?: [number, number, number, number]): Graphics {
    let g = this.graphics[this.nGraphics];
    if (!g) this.graphics.push((g = new Graphics()));
    this.areas[this.nGraphics] = area ?? null;
    this.nGraphics++;
    g.clear();
    g.alpha = 1;
    g.blendMode = "normal";
    g.position.set(0, 0);
    this.target().addChild(g);
    return g;
  }

  /** Start a group that is drawn with one alpha / filter as a whole (pygame surface.set_alpha). */
  beginGroup(alpha = 1, filters: Filter[] | null = null): Container {
    let c = this.groups[this.nGroups];
    if (!c) this.groups.push((c = new Container()));
    this.nGroups++;
    c.alpha = alpha;
    c.filters = filters;
    this.root.addChild(c);
    this.group = c;
    return c;
  }

  endGroup(): void {
    this.group = null;
  }

  /** Graphics of this frame whose drawing reaches outside the area declared for them. */
  audit(slack = 4): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.nGraphics; i++) {
      const a = this.areas[i];
      if (!a) continue;
      const b = this.graphics[i].getLocalBounds();
      if (b.width === 0 && b.height === 0) continue;
      if (b.x < a[0] - slack || b.y < a[1] - slack || b.x + b.width > a[0] + a[2] + slack || b.y + b.height > a[1] + a[3] + slack)
        out.push(`graphics ${i}: drew [${b.x | 0},${b.y | 0} ${b.width | 0}x${b.height | 0}] outside [${a.map((v) => v | 0).join(",")}]`);
    }
    return out;
  }

  stats(): { sprites: number; graphics: number } {
    return { sprites: this.nSprites, graphics: this.nGraphics };
  }
}
