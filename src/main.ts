/** Entry point: draws the sprites, runs the game loop, wires mouse, touch and keyboard (main.py's run loop). */
import { Application, Texture } from "pixi.js";
import { HEADER_H, PANEL_X, SH, STEP, SW } from "./core/config";
import { Airship, Enemy, Tower } from "./core/entities";
import { Game } from "./core/game";
import { localMuteStore } from "./audio/board";
import { measureSound, Sfx } from "./audio/sfx";
import { buildAtlas, drawBoard, drawChrome } from "./render/art";
import { SCALE } from "./render/atlas";
import { Renderer } from "./render/renderer";
import { loadFonts } from "./render/text";
import { countVisit, reached, watchPlay } from "./visits";
import "./style.css";

countVisit("/fantasy-tower-defense-web/", "Fantasy Tower Defense");

const GAME_KEYS = new Set(["Space", "Enter", "NumpadEnter", "Escape", "KeyP", "KeyR", "KeyM"]);

function canvasTexture(draw: (g: CanvasRenderingContext2D) => void): Texture {
  const c = document.createElement("canvas");
  c.width = SW * SCALE;
  c.height = SH * SCALE;
  const g = c.getContext("2d")!;
  g.scale(SCALE, SCALE);
  draw(g);
  return Texture.from(c);
}

async function main() {
  const params = new URLSearchParams(location.search);
  const status = document.getElementById("status")!;
  const bar = document.getElementById("bar") as HTMLDivElement;
  const setProgress = (k: number, msg: string) => {
    bar.style.width = `${Math.round(k * 100)}%`;
    status.textContent = msg;
  };
  setProgress(0.1, "Loading the font...");
  await loadFonts(import.meta.env.BASE_URL);

  const app = new Application();
  await app.init({
    width: SW,
    height: SH,
    background: 0x121226,
    preference: "webgl",
    antialias: true,
    resolution: Math.min(2, Math.max(1, window.devicePixelRatio || 1)),
    autoDensity: false,
    powerPreference: "high-performance",
  });
  app.ticker.stop(); // we drive frames ourselves, like the pygame loop
  document.getElementById("game")!.appendChild(app.canvas);

  setProgress(0.4, "Drawing the goblins and the towers...");
  await new Promise((r) => setTimeout(r, 0));
  const { arts } = buildAtlas().build();
  setProgress(0.8, "Laying out the board...");
  await new Promise((r) => setTimeout(r, 0));
  const board = canvasTexture((g) => drawBoard(g, SW, SH));
  const chrome = canvasTexture((g) => drawChrome(g, SW, SH, HEADER_H, PANEL_X));

  const seed = params.has("seed") ? Number(params.get("seed")) : undefined;
  const game = new Game(seed);
  const renderer = new Renderer(arts, board, chrome);
  const coarse = matchMedia("(pointer: coarse)").matches || params.has("touch");
  renderer.touch = coarse;
  app.stage.addChild(renderer.p.root);
  if (params.has("autoplay")) game.autoplay = true;
  if (params.has("gold")) game.gold = Number(params.get("gold"));

  // --- sound ---------------------------------------------------------
  const sfx = new Sfx(localMuteStore());
  const toggleMute = () => {
    sfx.unlock();
    sfx.toggleMute();
  };
  // browsers start audio only after a key press or a tap
  for (const ev of ["keydown", "pointerdown"]) window.addEventListener(ev, () => sfx.unlock(), { capture: true });

  // --- input ---------------------------------------------------------
  const canvas = app.canvas;
  const toGame = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * SW) / r.width, ((e.clientY - r.top) * SH) / r.height];
  };
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    renderer.touch = false;
    game.pointerMove(...toGame(e));
  });
  canvas.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse") game.hover = [-1, -1];
  });
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const touch = e.pointerType !== "mouse";
    if (touch) renderer.touch = true;
    if (e.button === 0 || touch) game.pointerDown(...toGame(e), touch);
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("keydown", (e) => {
    if (GAME_KEYS.has(e.code) || /^(Digit|Numpad)[1-6]$/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === "KeyM") toggleMute();
    else game.handleKey(e.code);
  });
  // leaving the tab pauses a wave in progress
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game.state === "playing") game.pause();
  });

  // --- loop ----------------------------------------------------------
  let acc = 0;
  let updMs = 0;
  let drawMs = 0;
  let fps = 60;
  const frame = (dt: number) => {
    const t0 = performance.now();
    acc = Math.min(acc + dt, STEP * 6);
    let n = 0;
    while (acc >= STEP - 1e-9 && n < 6) {
      game.update(STEP);
      acc -= STEP;
      n++;
    }
    if (game.wantMute) {
      game.wantMute = false;
      toggleMute();
    }
    game.muted = sfx.muted;
    sfx.drain(game.sounds);
    const t1 = performance.now();
    renderer.draw(game, dt);
    if (hooks.auditing) for (const v of renderer.p.audit()) if (hooks.auditLog.length < 50) hooks.auditLog.push(`t=${game.t.toFixed(2)} ${game.state}: ${v}`);
    app.renderer.render(app.stage);
    const t2 = performance.now();
    updMs += (t1 - t0 - updMs) * 0.05;
    drawMs += (t2 - t1 - drawMs) * 0.05;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    game.perf = [updMs, drawMs, fps];
  };

  // test hooks (used by the Playwright checks; harmless otherwise)
  const hooks = {
    game,
    renderer,
    paused: params.has("manual"),
    /** when true, every drawn frame checks that each Graphics stays inside its declared area */
    auditing: params.has("audit"),
    auditLog: [] as string[],
    sfx,
    measureSound,
    /** run n steps of exactly 1/60 s; draw every `every`-th and always the last */
    advance(n: number, every = 1) {
      for (let i = 0; i < n; i++) {
        if (every > 1 && i % every !== 0 && i !== n - 1) {
          game.update(STEP);
          sfx.drain(game.sounds);
        } else frame(STEP);
      }
    },
    key(code: string) {
      game.handleKey(code);
    },
    /** page coordinates of a game point (for real mouse clicks in tests) */
    pagePoint(x: number, y: number): [number, number] {
      const r = canvas.getBoundingClientRect();
      return [r.left + (x * r.width) / SW, r.top + (y * r.height) / SH];
    },
    stats: () => renderer.p.stats(),
    classes: { Enemy, Tower, Airship },
  };
  (window as unknown as { __td: typeof hooks }).__td = hooks;

  watchPlay("fantasy-tower-defense-web", "Fantasy Tower Defense", () => {
    const marks = reached("wave", game.wave, [3, 5, 8, 10]);
    if (game.state === "gameover") marks.push(["game-over", "game over"]);
    if (game.state === "victory") marks.push(["won", "won the game"]);
    // building before the first wave is not play yet; between waves it is
    return { playing: game.state === "playing" || (game.state === "build" && game.wave > 0), marks };
  });

  let last = performance.now();
  const tick = (now: number) => {
    requestAnimationFrame(tick); // schedule first, so one bad frame can't stop the loop
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = Math.max(last, now);
    if (!hooks.paused && dt > 0) frame(dt);
  };
  frame(STEP);
  document.body.classList.add("ready");
  requestAnimationFrame(tick);
}

main().catch((err) => {
  const s = document.getElementById("status");
  if (s) s.textContent = `Sorry, the game could not start: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
