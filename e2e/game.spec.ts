/**
 * Browser checks: the real build in Chromium (WebGL), driven with real mouse, keys and taps.
 * Every drawn frame is audited for shapes straying outside their area (?audit=1), and
 * screenshots of every screen go to e2e-shots/ (CI keeps them).
 */
import { expect, type Page, test } from "@playwright/test";
import * as fs from "node:fs";

const OUT = "e2e-shots";
fs.mkdirSync(OUT, { recursive: true });

interface Hooks {
  game: {
    state: string;
    wave: number;
    gold: number;
    lives: number;
    score: number;
    selected: string;
    autoplay: boolean;
    stateT: number;
    towers: { kind: string; col: number; row: number; alive: boolean }[];
    enemies: { speed: number; progress: number; detour: unknown[] }[];
    armed: unknown;
    toast: { text: string } | null;
    tryPlace(c: number, r: number, k: string): boolean;
    select(k: string): void;
    startNextWave(): void;
    pause(): void;
    pointerMove(x: number, y: number): void;
  };
  paused: boolean;
  auditLog: string[];
  sfx: {
    played: string[];
    muted: boolean;
    ctx: { state: string } | null;
    drain(cues: { name: string; pan: number; step: number }[]): void;
    bank: { buffers: Map<string, unknown>; has(n: string): boolean; lastPlayed: Map<string, { file: string; rate: number; level: number }> };
  };
  measureSound(name: string, step?: number, synth?: boolean): Promise<{ peak: number; rms: number; audible: number; length: number; source: string }>;
  advance(n: number, every?: number): void;
  pagePoint(x: number, y: number): [number, number];
  stats(): { sprites: number; graphics: number };
  classes: Record<string, new (...a: unknown[]) => unknown>;
}

const errors: string[] = [];
let current: Page | null = null;

async function boot(page: Page, query = "seed=1&manual=1") {
  current = page;
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`./?${query}&audit=1`);
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  await page.waitForTimeout(400); // the loading screen fades out
}

const run = <T>(page: Page, fn: (h: Hooks, arg: T) => unknown, arg?: T) =>
  page.evaluate(([src, a]) => new Function("h", "a", `return (${src})(h, a)`)((window as unknown as { __td: Hooks }).__td, a), [fn.toString(), arg] as const);

/** Tile centre on screen (same maths as gridToPixel). */
const tile = (c: number, r: number): [number, number] => [380 + (c - r) * 24, 115 + (c + r) * 12];

async function page_xy(page: Page, x: number, y: number) {
  return (await run(page, (h, p: [number, number]) => h.pagePoint(p[0], p[1]), [x, y])) as [number, number];
}

async function click(page: Page, x: number, y: number) {
  const [px, py] = await page_xy(page, x, y);
  await page.mouse.click(px, py);
}

async function tap(page: Page, x: number, y: number) {
  const [px, py] = await page_xy(page, x, y);
  await page.locator("canvas").dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true, button: 0, clientX: px, clientY: py });
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(30);
  return page.locator("#game canvas").screenshot({ path: `${OUT}/${name}.png` });
}

/** The picture is real: many distinct colours (WebGL canvases can't be read back after they are shown). */
async function colourful(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 275;
    c.height = 175;
    const g = c.getContext("2d")!;
    g.drawImage(im, 0, 0, 275, 175);
    const d = g.getImageData(0, 0, 275, 175).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
    return seen.size;
  }, png.toString("base64"));
}

const LAYOUT: [number, number, string][] = [
  [2, 6, "machine_gun"],
  [5, 3, "elf_archer"],
  [3, 8, "crossbow"],
  [8, 3, "rifleman"],
  [10, 8, "artillery"],
  [12, 11, "machine_gun"],
  [15, 11, "elf_archer"],
  [17, 8, "rifleman"],
  [10, 5, "crossbow"],
  [7, 6, "artillery"],
  [13, 9, "airship"],
];

test.beforeEach(() => {
  errors.length = 0;
  current = null;
});
test.afterEach(async () => {
  expect(errors, "no errors in the page").toEqual([]);
  if (current) expect(await run(current, (h) => h.auditLog), "no stray lines or shapes").toEqual([]);
});

test("the board, the header and the tower panel draw at the start", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.advance(20));
  expect(await run(page, (h) => [h.game.state, h.game.wave, h.game.gold, h.game.lives])).toEqual(["build", 0, 200, 20]);
  expect(await colourful(page, await shot(page, "00_start"))).toBeGreaterThan(250);
});

test("real mouse: pick a card, see the reach, click to build; the road says no", async ({ page }) => {
  await boot(page);
  await click(page, 990, 54 + 94 * 3 + 45); // the Rifleman card
  expect(await run(page, (h) => h.game.selected)).toBe("rifleman");
  const [hx, hy] = await page_xy(page, ...tile(2, 4));
  await page.mouse.move(hx, hy);
  await run(page, (h) => h.advance(3));
  await shot(page, "01_hover_range");
  await page.mouse.click(hx, hy);
  await run(page, (h) => h.advance(30));
  expect(await run(page, (h) => [h.game.gold, h.game.towers.map((t) => [t.kind, t.col, t.row])])).toEqual([145, [["rifleman", 2, 4]]]);
  // hovering the new tower shows its reach and kills
  await page.mouse.move(hx + 1, hy);
  await run(page, (h) => h.advance(3));
  await shot(page, "02_hover_tower");
  await click(page, ...tile(4, 4)); // road
  await run(page, (h) => h.advance(3));
  expect(await run(page, (h) => [h.game.gold, h.game.toast?.text])).toEqual([145, "That's the goblins' road"]);
  await shot(page, "03_road_refused");
});

test("keyboard: 1-6 pick, Space starts a wave, P pauses, R restarts", async ({ page }) => {
  await boot(page);
  for (const [k, kind] of [
    ["Digit5", "artillery"],
    ["Digit2", "elf_archer"],
    ["Numpad6", "airship"],
  ]) {
    await page.keyboard.press(k);
    expect(await run(page, (h) => h.game.selected)).toBe(kind);
  }
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(120, 4));
  expect(await run(page, (h) => [h.game.state, h.game.wave])).toEqual(["playing", 1]);
  await shot(page, "10_wave1");
  await page.keyboard.press("KeyP");
  await run(page, (h) => h.advance(2));
  expect(await run(page, (h) => h.game.state)).toBe("paused");
  await shot(page, "11_paused");
  await page.keyboard.press("KeyR");
  expect(await run(page, (h) => [h.game.state, h.game.wave])).toEqual(["build", 0]);
});

test("header buttons: Start Wave, pause and the pause screen's buttons", async ({ page }) => {
  await boot(page);
  await click(page, 550, 26);
  expect(await run(page, (h) => h.game.state)).toBe("playing");
  await click(page, 1100 - 74, 25); // pause
  expect(await run(page, (h) => h.game.state)).toBe("paused");
  await click(page, 550, 350 + 94); // Resume
  expect(await run(page, (h) => h.game.state)).toBe("playing");
  await click(page, 1100 - 74, 25);
  await click(page, 550, 350 + 148); // Restart
  expect(await run(page, (h) => [h.game.state, h.game.wave])).toEqual(["build", 0]);
});

test("touch: the first tap aims and shows the reach, a second tap builds", async ({ page }) => {
  await boot(page, "seed=2&manual=1&touch=1");
  await tap(page, 990, 54 + 45); // Machine Gun card
  await tap(page, ...tile(6, 4));
  await run(page, (h) => h.advance(3));
  expect(await run(page, (h) => [h.game.towers.length, h.game.armed])).toEqual([0, [6, 4]]);
  await shot(page, "40_touch_aim");
  await tap(page, ...tile(6, 4));
  await run(page, (h) => h.advance(20));
  expect(await run(page, (h) => h.game.towers.map((t) => [t.kind, t.col, t.row]))).toEqual([["machine_gun", 6, 4]]);
  await tap(page, 550, 26); // Start Wave
  expect(await run(page, (h) => h.game.state)).toBe("playing");
  await run(page, (h) => h.advance(60, 3));
  await shot(page, "41_touch_play");
});

test("goblins run at the faster pace: 3 times the original's speed", async ({ page }) => {
  await boot(page, "seed=2&manual=1");
  await page.keyboard.press("Space");
  // the first goblin of wave 1, and how far it walks in one second on the road
  await run(page, (h) => {
    for (let i = 0; i < 600 && !h.game.enemies.length; i++) h.advance(1);
  });
  const [speed, walked] = (await run(page, (h) => {
    const e = h.game.enemies[0];
    e.detour.length = 0;
    const p0 = e.progress;
    h.advance(60, 60);
    return [e.speed, e.progress - p0];
  })) as [number, number];
  expect(speed).toBe(43 * 3); // the original's first wave walked at 43 px/s
  expect(walked).toBeGreaterThan(43 * 3 * 0.9);
});

test("all ten waves play and draw, to the victory screen (bot)", async ({ page }) => {
  test.setTimeout(900_000);
  await boot(page, "seed=4&manual=1");
  await run(page, (h) => {
    h.game.autoplay = true;
  });
  const snapAt = new Set([1, 3, 5, 8, 10]);
  const done = new Set<number>();
  for (let i = 0; i < 400; i++) {
    await run(page, (h) => h.advance(600, 60)); // logic is cheap; draw only now and then (CI has no GPU)
    const [state, wave] = (await run(page, (h) => [h.game.state, h.game.wave])) as [string, number];
    if (state === "playing" && snapAt.has(wave) && !done.has(wave)) {
      await run(page, (h) => h.advance(400, 50)); // well into the wave
      done.add(wave);
      expect(await colourful(page, await shot(page, `2${wave === 10 ? "a" : wave}_wave${wave}`))).toBeGreaterThan(200);
    }
    if (state === "victory" || state === "gameover") break;
  }
  await run(page, (h) => h.advance(90, 3));
  expect(await run(page, (h) => h.game.state)).toBe("victory");
  await shot(page, "30_victory");
  await page.keyboard.press("KeyR");
  expect(await run(page, (h) => h.game.state)).toBe("build");
});

test("game over screen, and Play again", async ({ page }) => {
  await boot(page, "seed=5&manual=1");
  await page.keyboard.press("Space");
  await run(page, (h) => {
    h.game.lives = 1;
  });
  await run(page, (h) => h.advance(60 * 30, 10));
  expect(await run(page, (h) => [h.game.state, h.game.lives])).toEqual(["gameover", 0]);
  await run(page, (h) => h.advance(60, 3));
  await shot(page, "31_gameover");
  await click(page, 550, 350 + 94);
  expect(await run(page, (h) => [h.game.state, h.game.gold])).toEqual(["build", 200]);
});

test("a busy late wave: every tower, goblin and effect at once", async ({ page }) => {
  test.setTimeout(300_000);
  await boot(page, "seed=6&manual=1");
  await run(
    page,
    (h, layout: [number, number, string][]) => {
      h.game.gold = 100000;
      for (const [c, r, k] of layout) h.game.tryPlace(c, r, k);
      for (const [c, r] of [
        [6, 9], [7, 10], [13, 6], [14, 9], [18, 6], [18, 9], [2, 3], [6, 1], [3, 1], [12, 4], [14, 13], [9, 13],
      ]) h.game.tryPlace(c, r, ["machine_gun", "rifleman", "crossbow", "elf_archer"][(c + r) % 4]);
      h.game.tryPlace(6, 7, "airship");
      (h.game as unknown as { wave: number }).wave = 8;
      h.game.startNextWave();
    },
    LAYOUT,
  );
  await run(page, (h) => h.advance(60 * 14, 6));
  const st = (await run(page, (h) => h.stats())) as { sprites: number; graphics: number };
  expect(st.sprites).toBeGreaterThan(40);
  expect(await colourful(page, await shot(page, "32_busy_wave9"))).toBeGreaterThan(250);
  // the frame time with software WebGL (CI has no GPU): only a sanity bound
  const ms = (await page.evaluate(() => {
    const h = (window as unknown as { __td: Hooks }).__td;
    const t0 = performance.now();
    h.advance(30);
    return (performance.now() - t0) / 30;
  })) as number;
  fs.writeFileSync(`${OUT}/busy_frame_ms.txt`, `${ms.toFixed(2)} ms per frame (software WebGL)\n`);
  expect(ms).toBeLessThan(250);
});

test("lots of different texts over many frames (the text cache recycles safely)", async ({ page }) => {
  await boot(page);
  await run(page, (h) => {
    const g = h.game as unknown as { fx: { floater(x: number, y: number, t: string, c: number[]): void }; gold: number };
    for (let f = 0; f < 40; f++) {
      for (let i = 0; i < 30; i++) g.fx.floater(100 + i * 20, 300, `+${f * 30 + i}`, [255, 215, 0]);
      g.gold = 1000 + f;
      h.advance(1);
    }
  });
  await shot(page, "34_text_churn");
});

test("the real-time loop runs, and leaving the tab pauses a wave", async ({ page }) => {
  await boot(page, "seed=3&autoplay=1");
  const t0 = (await run(page, (h) => (h.game as unknown as { t: number }).t)) as number;
  await page.waitForTimeout(2500);
  const t1 = (await run(page, (h) => (h.game as unknown as { t: number }).t)) as number;
  expect(t1 - t0).toBeGreaterThan(0.5);
  await expect.poll(() => run(page, (h) => h.game.state), { timeout: 20_000 }).toBe("playing");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await run(page, (h) => h.game.state)).toBe("paused");
  await shot(page, "33_realtime");
});

test("phone-sized screens: the whole picture fits, letterboxed", async ({ page }) => {
  for (const [w, h, name] of [
    [844, 390, "landscape"],
    [390, 844, "portrait"],
    [1600, 700, "wide"],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await boot(page, "seed=1&manual=1&touch=1");
    await run(page, (hk) => hk.advance(5));
    const box = (await page.locator("#game canvas").boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(w + 1);
    expect(box.height).toBeLessThanOrEqual(h + 1);
    expect(Math.max(box.width / w, box.height / h)).toBeGreaterThan(0.98); // fills one side
    expect(box.width / box.height).toBeCloseTo(1100 / 700, 1);
    await page.screenshot({ path: `${OUT}/50_screen_${name}.png` });
  }
});

const ALL_SOUNDS = [
  "shotMg", "shotArrow", "shotBolt", "shotRifle", "shotCannon", "shotAirship", "hit", "boom", "pop", "bomberBlast", "laser", "towerLost",
  "airshipBoom", "airshipClone", "leak", "build", "nope", "select", "waveStart", "waveClear", "pause", "unpause", "gameover", "victory",
];

const STINGS = new Set(["waveStart", "waveClear", "gameover", "victory"]);

test("every sound renders in the browser: audible, soft and short (recorded takes and the built-in versions)", async ({ page }) => {
  await boot(page);
  for (const synth of [false, true]) {
    const res = (await page.evaluate(
      async ([names, syn]) => {
        const h = (window as unknown as { __td: Hooks }).__td;
        const out: Record<string, { peak: number; rms: number; audible: number; length: number; source: string }> = {};
        for (const n of names as string[]) out[n] = await h.measureSound(n, 3, syn as boolean);
        return out;
      },
      [ALL_SOUNDS, synth] as const,
    )) as Record<string, { peak: number; rms: number; audible: number; length: number; source: string }>;
    fs.writeFileSync(`${OUT}/sounds${synth ? "_synth" : ""}.json`, JSON.stringify(res, null, 1));
    for (const n of ALL_SOUNDS) {
      expect(res[n].source, `${n} source`).toBe(synth ? "synth" : "sample");
      expect(res[n].peak, `${n} is audible`).toBeGreaterThan(0.01);
      expect(res[n].peak, `${n} is soft`).toBeLessThan(0.6);
      expect(res[n].audible, `${n} is short`).toBeLessThan(STINGS.has(n) ? 4 : 1.7);
    }
    // frequent sounds are the quietest: a machine gun tick never beats a wave fanfare
    expect(res.shotMg.peak).toBeLessThan(res.waveClear.peak * 1.5);
    // shots and hits are kept deliberately quiet (they repeat a lot), but none gets lost
    const peaks = ALL_SOUNDS.map((n) => res[n].peak);
    expect(Math.max(...peaks) / Math.min(...peaks), "loudest vs quietest").toBeLessThan(12);
    expect(Math.max(...peaks), "nothing loud").toBeLessThan(0.25);
  }
});

test("the recorded takes load after the first key press, and no two repeats sound alike", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Digit2"); // the gesture that lets audio start
  await run(page, (h) => h.advance(1));
  await expect.poll(() => run(page, (h) => h.sfx.ctx?.state ?? "none"), { timeout: 5000 }).toBe("running");
  await expect.poll(() => run(page, (h) => h.sfx.bank.buffers.size), { timeout: 60_000 }).toBeGreaterThan(80);
  for (const n of ALL_SOUNDS) expect(await run(page, (h, a) => h.sfx.bank.has(a), n), n).toBe(true);
  const plays: { file: string; rate: number }[] = [];
  for (let i = 0; i < 12; i++) {
    await run(page, (h) => h.sfx.drain([{ name: "pop", pan: 0, step: 1 }]));
    plays.push((await run(page, (h) => h.sfx.bank.lastPlayed.get("pop"))) as { file: string; rate: number });
    await page.waitForTimeout(130); // past the sound's cooldown
  }
  for (let i = 1; i < plays.length; i++) expect(plays[i].file, `play ${i}`).not.toBe(plays[i - 1].file);
  expect(new Set(plays.map((p) => p.file)).size).toBeGreaterThanOrEqual(3);
  expect(new Set(plays.map((p) => p.rate.toFixed(3))).size).toBeGreaterThan(8);
});

test("sounds play on real input; M and the sound button mute them (remembered after a reload)", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Digit3"); // also the gesture that lets audio start
  await click(page, ...tile(2, 4));
  await run(page, (h) => h.advance(2));
  const played = (await run(page, (h) => h.sfx.played)) as string[];
  expect(played).toContain("select");
  expect(played).toContain("build");
  await expect.poll(() => run(page, (h) => h.sfx.ctx?.state ?? "none"), { timeout: 5000 }).toBe("running");
  await page.keyboard.press("KeyM");
  expect(await run(page, (h) => h.sfx.muted)).toBe(true);
  const before = ((await run(page, (h) => h.sfx.played)) as string[]).length;
  await click(page, ...tile(2, 5));
  await run(page, (h) => h.advance(2));
  expect(((await run(page, (h) => h.sfx.played)) as string[]).length).toBe(before);
  expect(await page.evaluate(() => localStorage.getItem("fantasy-td-muted"))).toBe("1");
  await run(page, (h) => h.advance(1));
  await shot(page, "60_muted_header");
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  expect(await run(page, (h) => h.sfx.muted)).toBe(true);
  await click(page, 1100 - 30, 25); // the sound button
  await run(page, (h) => h.advance(1));
  expect(await run(page, (h) => h.sfx.muted)).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem("fantasy-td-muted"))).toBe("0");
});

test("scenes matching the original's screenshots (for side by side)", async ({ page }) => {
  await boot(page, "seed=7&manual=1");
  await run(page, (h) => {
    h.game.pointerMove(380 + (6 - 5) * 24, 115 + (6 + 5) * 12);
    h.advance(10);
  });
  await shot(page, "90_start");
  await run(
    page,
    (h, layout: [number, number, string][]) => {
      h.game.gold = 5000;
      for (const [c, r, k] of layout) h.game.tryPlace(c, r, k);
      h.game.select("elf_archer");
      h.game.pointerMove(380 + (6 - 9) * 24, 115 + (6 + 9) * 12);
      h.advance(40);
    },
    LAYOUT,
  );
  await shot(page, "91_towers");
  await run(page, (h) => {
    (h.game as unknown as { wave: number }).wave = 4;
    h.game.startNextWave();
    h.advance(60 * 9, 6);
  });
  await shot(page, "92_wave5");
  await run(page, (h) => h.advance(60 * 6, 6));
  await shot(page, "93_wave5_later");
  await run(page, (h) => {
    (h.game as unknown as { state: string; stateT: number }).state = "gameover";
    (h.game as unknown as { stateT: number }).stateT = 2;
    h.advance(1);
  });
  await shot(page, "94_gameover");
  await run(page, (h) => {
    (h.game as unknown as { state: string; stateT: number }).state = "victory";
    (h.game as unknown as { stateT: number }).stateT = 2;
    h.advance(1);
  });
  await shot(page, "95_victory");
});
