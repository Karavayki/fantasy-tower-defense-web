/** A simple player for the autoplay demo, the soak tests and balance checks. */
import { COLS, ROWS, TOWER_DEFS, type TowerKind } from "./config";
import type { Game } from "./game";
import { PATH_PX, gridToPixel, groundDist, isPath } from "./iso";

/** Points every few pixels along the road (excluding the part off the board). */
const ROAD: [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let i = 1; i < PATH_PX.length; i++) {
    const [ax, ay] = PATH_PX[i - 1];
    const [bx, by] = PATH_PX[i];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 8);
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out.slice(4);
})();

export const DEFAULT_PLAN: readonly TowerKind[] = [
  "rifleman",
  "machine_gun",
  "elf_archer",
  "rifleman",
  "crossbow",
  "artillery",
  "elf_archer",
  "machine_gun",
  "airship",
  "crossbow",
  "artillery",
  "elf_archer",
];

export class Bot {
  plan: readonly TowerKind[];
  next = 0;
  /** seconds to wait in the build phase before starting the next wave */
  pauseBeforeWave: number;
  wait = 0;
  /** stop buying after this many towers (weaker play, for balance checks) */
  maxBuys: number;

  constructor(plan: readonly TowerKind[] = DEFAULT_PLAN, pauseBeforeWave = 1.0, maxBuys = Infinity) {
    this.plan = plan;
    this.pauseBeforeWave = pauseBeforeWave;
    this.maxBuys = maxBuys;
  }

  /** How much road a tower of this kind would cover from this tile. */
  static coverage(kind: TowerKind, col: number, row: number): number {
    const [x, y] = gridToPixel(col, row);
    const r = TOWER_DEFS[kind].range;
    let n = 0;
    for (const [px, py] of ROAD) if (groundDist(px - x, py - y) <= r) n++;
    return n;
  }

  bestSpot(game: Game, kind: TowerKind): [number, number] | null {
    let best: [number, number] | null = null;
    let bestScore = 0;
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++) {
        if (isPath(c, r) || game.groundTowerAt(c, r)) continue;
        // a little spread: prefer tiles away from other towers
        let crowd = 0;
        for (const t of game.towers) if (!t.flying && Math.abs(t.col - c) <= 1 && Math.abs(t.row - r) <= 1) crowd++;
        const s = Bot.coverage(kind, c, r) - crowd * 3;
        if (s > bestScore) {
          bestScore = s;
          best = [c, r];
        }
      }
    return best;
  }

  control(game: Game, dt: number): void {
    if (game.state !== "build" && game.state !== "playing") return;
    if (this.plan.length) {
      for (let guard = 0; guard < 4 && this.next < this.maxBuys; guard++) {
        const kind = this.plan[this.next % this.plan.length];
        if (game.gold < TOWER_DEFS[kind].cost) break;
        const spot = this.bestSpot(game, kind);
        if (!spot) break;
        game.select(kind);
        if (game.tryPlace(spot[0], spot[1], kind)) this.next++;
        else break;
      }
    }
    if (game.state === "build") {
      this.wait += dt;
      if (this.wait >= this.pauseBeforeWave) {
        this.wait = 0;
        game.startNextWave();
      }
    }
  }
}
