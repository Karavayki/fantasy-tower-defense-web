import { STEP, type TowerKind } from "../src/core/config";
import { Enemy, type EnemyOpts, WALKER_BODY } from "../src/core/entities";
import { Game } from "../src/core/game";
import { PATH_PX } from "../src/core/iso";

export const DT = STEP;

/** A game with plenty of gold, in the build phase. */
export function rich(seed = 1, gold = 100000): Game {
  const g = new Game(seed);
  g.gold = gold;
  return g;
}

/** Put the game into a wave with nothing left to spawn, so tests control every goblin. */
export function quietWave(g: Game): void {
  g.startNextWave();
  g.toSpawn = 0;
  g.sounds.length = 0;
}

/** A goblin standing still at screen point (x, y) on the ground. */
export function goblin(g: Game, x: number, y: number, o: Partial<EnemyOpts> = {}): Enemy {
  const e = new Enemy({ hp: 100, speed: 0, reward: 7, ...o }, g.rng);
  e.x = x;
  e.y = y;
  e.visualY = e.kind === "flyer" ? y - 32 : y - WALKER_BODY;
  e.jumpTimer = 1e9; // no jumping unless a test asks for it
  g.enemies.push(e);
  return e;
}

/** A goblin at a point along the road, `along` pixels from the start. */
export function onRoad(along: number): [number, number] {
  let rest = along;
  for (let i = 1; i < PATH_PX.length; i++) {
    const [ax, ay] = PATH_PX[i - 1];
    const [bx, by] = PATH_PX[i];
    const d = Math.hypot(bx - ax, by - ay);
    if (rest <= d) return [ax + ((bx - ax) * rest) / d, ay + ((by - ay) * rest) / d];
    rest -= d;
  }
  return [...PATH_PX[PATH_PX.length - 1]] as [number, number];
}

export function run(g: Game, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    g.update(DT);
    g.sounds.length = 0;
  }
}

export function place(g: Game, col: number, row: number, kind: TowerKind) {
  if (!g.tryPlace(col, row, kind)) throw new Error(`could not place ${kind} at ${col},${row}: ${g.placeProblem(col, row, kind)}`);
  return g.towers[g.towers.length - 1];
}
