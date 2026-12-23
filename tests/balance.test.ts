/**
 * Difficulty guard rails, played by the bot (src/core/bot.ts). The same bot was run on the
 * original pygame game for comparison (see PORT_NOTES.md): the port is a little kinder, mostly
 * because towers' shots now always catch the fast goblins of the last waves. These run at the
 * game's real pace (PACE in src/core/config.ts: goblins 3 times faster, towers firing 1.4 times
 * as often), so a speed-up that made the game unwinnable or too easy fails here.
 */
import { describe, expect, it } from "vitest";
import { Bot } from "../src/core/bot";
import { Game } from "../src/core/game";
import { DT } from "./helpers";

function play(seed: number, bot: Bot) {
  const g = new Game(seed);
  g.bot = bot;
  g.autoplay = true;
  for (let i = 0; i < 60 * 60 * 25 && g.state !== "victory" && g.state !== "gameover"; i++) {
    g.update(DT);
    g.sounds.length = 0;
  }
  return g;
}

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

describe("difficulty", () => {
  it("building nothing loses by wave 3", () => {
    for (const s of SEEDS.slice(0, 4)) {
      const g = play(s, new Bot([], 0.5));
      expect(g.state).toBe("gameover");
      expect(g.wave).toBeLessThanOrEqual(3);
    }
  });

  it("a handful of towers (8 bought, never replaced) is not enough to win", () => {
    for (const s of SEEDS) {
      const g = play(s, new Bot(undefined, 0.5, 8));
      expect(g.state).toBe("gameover");
      expect(g.wave).toBeGreaterThanOrEqual(6); // but they hold for a good while
    }
  });

  it("twelve towers win about half the games", () => {
    const wins = SEEDS.filter((s) => play(s, new Bot(undefined, 0.5, 12)).state === "victory").length;
    expect(wins).toBeGreaterThanOrEqual(3);
    expect(wins).toBeLessThanOrEqual(10);
  });

  it("a player who keeps building wins", () => {
    for (const s of SEEDS) expect(play(s, new Bot(undefined, 0.5)).state).toBe("victory");
  });
});
