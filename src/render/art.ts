/**
 * The look of the game, redrawn: the same shapes and colours as the pygame original
 * (goblins as round bodies with stick limbs and red eyes, coloured iso towers on stone
 * plinths, a golden airship), with soft shading, clean outlines and a few details.
 */
import { C, COLS, ISO_HH, ISO_HW, PATH_WAYPOINTS, ROWS, TILE_H, TOWER_DEFS, TOWER_KEYS, type RGB, type TowerKind } from "../core/config";
import { BASE_H, TWR_HH, TWR_HW } from "../core/entities";
import { gatePosts, gridToPixel, isPath } from "../core/iso";
import { Rng } from "../core/rng";
import { AtlasBuilder } from "./atlas";

type G = CanvasRenderingContext2D;

// --- colour helpers ------------------------------------------------------------
export const shade = (c: RGB, f: number): RGB => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f)];
export const mix = (a: RGB, b: RGB, k: number): RGB => [clamp(a[0] + (b[0] - a[0]) * k), clamp(a[1] + (b[1] - a[1]) * k), clamp(a[2] + (b[2] - a[2]) * k)];
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
export const css = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const hex = (c: RGB) => (c[0] << 16) | (c[1] << 8) | c[2];

function poly(g: G, pts: readonly (readonly [number, number])[]): void {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}

function fillPoly(g: G, pts: readonly (readonly [number, number])[], fill: string | CanvasGradient, stroke?: string, lw = 1): void {
  poly(g, pts);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.lineJoin = "round";
    g.stroke();
  }
}

function disc(g: G, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

function stroke(g: G, pts: readonly (readonly [number, number])[], color: string, w: number, cap: CanvasLineCap = "round"): void {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.strokeStyle = color;
  g.lineWidth = w;
  g.lineCap = cap;
  g.lineJoin = "round";
  g.stroke();
}

function vgrad(g: G, y0: number, y1: number, a: RGB, b: RGB): CanvasGradient {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, css(a));
  gr.addColorStop(1, css(b));
  return gr;
}

/** A ball with a soft light from the upper left. */
function ball(g: G, x: number, y: number, r: number, c: RGB, outline: RGB): void {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.05);
  gr.addColorStop(0, css(mix(c, [255, 255, 255], 0.35)));
  gr.addColorStop(0.55, css(c));
  gr.addColorStop(1, css(shade(c, 0.72)));
  disc(g, x, y, r + 1, css(outline));
  disc(g, x, y, r, gr);
}

// --- iso blocks -----------------------------------------------------------------
/** An iso box standing on (cx, cy) (the centre of its footprint), `h` tall, faces lit from the left. */
export function isoBlock(g: G, cx: number, cy: number, h: number, hw: number, hh: number, top: RGB, left: RGB, right: RGB, edge = 0.6): void {
  const T: [number, number][] = [
    [cx, cy - hh - h],
    [cx + hw, cy - h],
    [cx, cy + hh - h],
    [cx - hw, cy - h],
  ];
  const L: [number, number][] = [
    [cx - hw, cy - h],
    [cx, cy + hh - h],
    [cx, cy + hh],
    [cx - hw, cy],
  ];
  const R: [number, number][] = [
    [cx, cy + hh - h],
    [cx + hw, cy - h],
    [cx + hw, cy],
    [cx, cy + hh],
  ];
  if (h > 0) {
    fillPoly(g, L, vgrad(g, cy - h, cy + hh, shade(left, 1.08), shade(left, 0.88)));
    fillPoly(g, R, vgrad(g, cy - h, cy + hh, shade(right, 1.06), shade(right, 0.85)));
  }
  const tg = g.createLinearGradient(cx - hw, cy - h - hh, cx + hw, cy - h + hh);
  tg.addColorStop(0, css(shade(top, 1.08)));
  tg.addColorStop(1, css(shade(top, 0.95)));
  fillPoly(g, T, tg);
  g.lineWidth = 0.8;
  g.lineJoin = "round";
  g.strokeStyle = css(shade(top, edge), 0.9);
  poly(g, T);
  g.stroke();
  if (h > 0) {
    g.strokeStyle = css(shade(left, edge), 0.8);
    poly(g, L);
    g.stroke();
    g.strokeStyle = css(shade(right, edge), 0.8);
    poly(g, R);
    g.stroke();
    // a thin light along the top front edges
    stroke(g, [T[3], T[2], T[1]], css(shade(top, 1.3), 0.55), 0.7);
  }
}

// --- the board ----------------------------------------------------------------------
/** The whole board: dark backdrop, grass and road tiles, the goblins' cave and the gate they attack. */
export function drawBoard(g: G, w: number, h: number): void {
  const bg = g.createRadialGradient(440, 330, 60, 440, 330, 620);
  bg.addColorStop(0, "rgb(30,32,62)");
  bg.addColorStop(1, css(C.darkBg));
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // a few faint stars in the dark
  const r = new Rng(77);
  for (let i = 0; i < 70; i++) {
    const x = r.uniform(0, 880);
    const y = r.uniform(50, 700);
    disc(g, x, y, r.uniform(0.4, 1.1), `rgba(200,210,255,${r.uniform(0.08, 0.3)})`);
  }
  // soft shadow under the board
  g.save();
  g.filter = "blur(14px)";
  fillPoly(
    g,
    [gridToPixel(-0.5, -0.5), gridToPixel(COLS - 0.5, -0.5), gridToPixel(COLS - 0.5, ROWS - 0.5), gridToPixel(-0.5, ROWS - 0.5)].map(([x, y]) => [x, y + 26] as [number, number]),
    "rgba(0,0,0,0.55)",
  );
  g.restore();

  const rng = new Rng(2024);
  for (let d = 0; d < COLS + ROWS - 1; d++) {
    for (let col = Math.max(0, d - ROWS + 1); col < Math.min(d + 1, COLS); col++) {
      const row = d - col;
      drawTile(g, col, row, rng);
    }
  }
  drawCave(g);
  drawGate(g);
}

function drawTile(g: G, col: number, row: number, rng: Rng): void {
  const [cx, cy] = gridToPixel(col, row);
  const hw = ISO_HW;
  const hh = ISO_HH;
  const th = TILE_H;
  const onPath = isPath(col, row);
  const k = (col + row) % 2 === 0 ? 1.0 : 0.9;
  const top = shade(onPath ? C.pathTop : C.grassTop, k);
  const left = shade(onPath ? C.pathLeft : C.grassLeft, k);
  const right = shade(onPath ? C.pathRight : C.grassRight, k);
  const T: [number, number][] = [
    [cx, cy - hh],
    [cx + hw, cy],
    [cx, cy + hh],
    [cx - hw, cy],
  ];
  // sides: only the outer edge of the board shows them; soil below a strip of turf
  if (row === ROWS - 1 || col === COLS - 1) {
    const L: [number, number][] = [
      [cx - hw, cy],
      [cx, cy + hh],
      [cx, cy + hh + th],
      [cx - hw, cy + th],
    ];
    const R: [number, number][] = [
      [cx, cy + hh],
      [cx + hw, cy],
      [cx + hw, cy + th],
      [cx, cy + hh + th],
    ];
    fillPoly(g, L, vgrad(g, cy, cy + hh + th, shade(left, 1.05), shade(left, 0.7)));
    fillPoly(g, R, vgrad(g, cy, cy + hh + th, shade(right, 1.05), shade(right, 0.68)));
    if (!onPath) {
      // a few soil stripes
      for (const f of [0.55, 0.8]) {
        stroke(g, [
          [cx - hw, cy + th * f],
          [cx, cy + hh + th * f],
          [cx + hw, cy + th * f],
        ], "rgba(70,45,22,0.35)", 0.8);
      }
    }
    stroke(g, [L[0], L[1], R[1]], css(shade(top, 1.25), 0.6), 0.8);
  }
  const tg = g.createLinearGradient(cx - hw, cy - hh, cx + hw, cy + hh);
  tg.addColorStop(0, css(shade(top, 1.05)));
  tg.addColorStop(1, css(shade(top, 0.95)));
  fillPoly(g, T, tg);

  g.save();
  poly(g, T);
  g.clip();
  if (onPath) {
    // pebbles and wheel ruts in the dirt road
    for (let i = 0; i < 7; i++) {
      const u = rng.uniform(-0.8, 0.8);
      const v = rng.uniform(-0.8, 0.8);
      const x = cx + (u - v) * hw * 0.5;
      const y = cy + (u + v) * hh * 0.5;
      const c = rng.random() < 0.5 ? shade(top, 0.78) : shade(top, 1.15);
      g.beginPath();
      g.ellipse(x, y, rng.uniform(0.8, 1.8), rng.uniform(0.5, 1.1), 0, 0, Math.PI * 2);
      g.fillStyle = css(c, 0.9);
      g.fill();
    }
  } else {
    // tufts of grass, and now and then a flower
    for (let i = 0; i < 9; i++) {
      const u = rng.uniform(-0.85, 0.85);
      const v = rng.uniform(-0.85, 0.85);
      const x = cx + (u - v) * hw * 0.5;
      const y = cy + (u + v) * hh * 0.5;
      const c = rng.random() < 0.55 ? shade(top, 1.22) : shade(top, 0.78);
      stroke(g, [
        [x, y],
        [x - 0.8, y - 2.4],
      ], css(c, 0.8), 0.8);
      stroke(g, [
        [x + 1, y],
        [x + 1.6, y - 2],
      ], css(c, 0.7), 0.7);
    }
    if (rng.random() < 0.16) {
      const u = rng.uniform(-0.5, 0.5);
      const v = rng.uniform(-0.5, 0.5);
      const x = cx + (u - v) * hw * 0.5;
      const y = cy + (u + v) * hh * 0.5;
      const pc = rng.choice<RGB>([
        [255, 240, 120],
        [255, 255, 255],
        [255, 170, 200],
        [190, 200, 255],
      ]);
      for (let a = 0; a < 5; a++) disc(g, x + Math.cos((a * Math.PI * 2) / 5) * 1.1, y + Math.sin((a * Math.PI * 2) / 5) * 0.7, 0.8, css(pc));
      disc(g, x, y, 0.6, "rgb(255,200,60)");
    }
  }
  g.restore();
  // soft edges where road meets grass, and the tile outline as in the original
  g.lineWidth = 0.8;
  g.strokeStyle = css(shade(top, 0.72), 0.65);
  poly(g, T);
  g.stroke();
}

/** A rocky cave mouth where the road leaves the board on the left: the goblins come out of it. */
function drawCave(g: G): void {
  const [x, y] = gridToPixel(PATH_WAYPOINTS[0][0], PATH_WAYPOINTS[0][1]);
  const rock: RGB = [96, 90, 104];
  g.save();
  g.translate(x - 2, y + 2);
  // mound
  fillPoly(
    g,
    [
      [-30, 8],
      [-28, -10],
      [-18, -26],
      [-2, -32],
      [14, -24],
      [22, -8],
      [20, 10],
      [2, 16],
      [-16, 15],
    ],
    vgrad(g, -32, 16, shade(rock, 1.25), shade(rock, 0.7)),
    css(shade(rock, 0.45)),
    1,
  );
  // rock seams
  stroke(g, [
    [-20, -16],
    [-12, -20],
    [-6, -14],
  ], css(shade(rock, 0.6), 0.8), 0.9);
  stroke(g, [
    [8, -20],
    [14, -12],
  ], css(shade(rock, 0.6), 0.8), 0.9);
  // dark mouth with a red glow of goblin eyes
  g.beginPath();
  g.ellipse(4, 3, 11, 12, -0.25, Math.PI, 0);
  g.lineTo(15, 10);
  g.lineTo(-7, 12);
  g.closePath();
  const mg = g.createRadialGradient(4, 4, 1, 4, 4, 14);
  mg.addColorStop(0, "rgb(8,6,14)");
  mg.addColorStop(1, "rgb(30,24,40)");
  g.fillStyle = mg;
  g.fill();
  for (const [ex, ey] of [
    [0, -1],
    [4, -1],
    [8, 3],
    [11.5, 3],
  ])
    disc(g, ex, ey, 0.9, "rgba(255,60,60,0.85)");
  g.restore();
}

/**
 * A small wooden gate with a flag where the road leaves the board (what the goblins are after).
 * Its two posts stand on either side of the road and its beam spans it, so goblins walk through.
 */
function drawGate(g: G): void {
  const { x, y, posts } = gatePosts();
  const wood: RGB = [150, 100, 55];
  const stone = C.stone;
  const H = 26;
  g.save();
  g.translate(x, y);
  const [back, front] = posts.map(([px, py]) => [px - x, py - y] as [number, number]);
  const post = ([px, py]: [number, number]) => {
    isoBlock(g, px, py, H, 5, 2.5, shade(stone, 1.1), shade(stone, 0.75), shade(stone, 0.55));
    isoBlock(g, px, py - H, 3, 6.5, 3.3, [170, 70, 60], [130, 50, 45], [110, 40, 38]); // roof cap
  };
  post(back);
  // the beam across the road, from post top to post top
  const top = (p: [number, number]): [number, number] => [p[0], p[1] - H + 2];
  stroke(g, [top(back), top(front)], css(shade(wood, 0.7)), 4);
  stroke(g, [[back[0], back[1] - H + 1], [front[0], front[1] - H + 1]], css(wood), 2);
  // a little flag on the middle of the beam
  const mx = (back[0] + front[0]) / 2;
  const my = (back[1] + front[1]) / 2 - H + 1;
  stroke(g, [
    [mx, my],
    [mx, my - 19],
  ], "rgb(80,60,40)", 1.2);
  fillPoly(g, [
    [mx, my - 19],
    [mx + 12, my - 15],
    [mx, my - 11],
  ], "rgb(80,140,255)", "rgb(40,70,160)", 0.8);
  post(front);
  g.restore();
}

// --- towers ----------------------------------------------------------------------
/** Tower bodies (everything but the turning weapon on top). Origin: the centre of the tile. */
export function drawTower(g: G, kind: TowerKind): void {
  const d = TOWER_DEFS[kind];
  const c = d.color;
  const stone = C.stone;
  // stone plinth over the whole tile, with a few stone joints
  isoBlock(g, 0, 0, BASE_H, ISO_HW, ISO_HH, shade(stone, 1.05), shade(stone, 0.68), shade(stone, 0.5));
  stroke(g, [
    [-ISO_HW * 0.5, -ISO_HH * 0.5 - BASE_H + 0.5],
    [ISO_HW * 0.5 - 4, ISO_HH * 0.5 - BASE_H - 1.5],
  ], css(shade(stone, 0.85), 0.5), 0.6);
  const by = -BASE_H;
  const h = d.blockH;
  isoBlock(g, 0, by, h, TWR_HW, TWR_HH, c, shade(c, 0.66), shade(c, 0.46));
  // a band of trim at the bottom of the body
  stroke(g, [
    [-TWR_HW, by - 2.5],
    [0, by + TWR_HH - 2.5],
    [TWR_HW, by - 2.5],
  ], css(shade(c, 1.25), 0.45), 1);
  drawSlits(g, by, h, c);
  const topY = by - h;
  if (kind === "elf_archer") drawSpire(g, topY, c);
  else {
    // battlements at the left, right and back corners (the front stays open for the weapon)
    for (const [mx, my] of [
      [-TWR_HW + 2, topY],
      [TWR_HW - 2, topY],
      [0, topY - TWR_HH + 1],
    ])
      isoBlock(g, mx, my, 6, 4.2, 2.1, shade(c, 1.15), shade(c, 0.72), shade(c, 0.52));
  }
  if (kind === "artillery") {
    // a ring of sandbags on the roof
    for (let i = -2; i <= 2; i++) disc(g, i * 3.2, topY + 3.5 - Math.abs(i) * 0.6, 1.8, "rgb(170,150,110)");
  }
}

function drawSlits(g: G, by: number, h: number, c: RGB): void {
  if (h < 10) return;
  // small arched windows on both faces: one row, two on the tall elf tower
  const rows = h >= 28 ? [0.35, 0.72] : [0.55];
  for (const side of [-1, 1]) {
    const x = side * TWR_HW * 0.5;
    for (const f of rows) {
      // the face slopes: its middle sits lower towards the front
      const y = by - h * f + TWR_HH * 0.5 - 1;
      g.beginPath();
      g.moveTo(x - 1.4, y + 3);
      g.lineTo(x - 1.4, y);
      g.arc(x, y, 1.4, Math.PI, 0);
      g.lineTo(x + 1.4, y + 3);
      g.closePath();
      g.fillStyle = "rgb(24,16,12)";
      g.fill();
      disc(g, x, y + 1.2, 0.8, "rgba(255,200,110,0.6)");
      stroke(g, [
        [x - 2, y + 3.6],
        [x + 2, y + 3.6],
      ], css(shade(c, 1.25), 0.5), 0.6);
    }
  }
}

function drawSpire(g: G, topY: number, base: RGB): void {
  const sc = shade(base, 1.2);
  const apex: [number, number] = [0, topY - TWR_HH - 22];
  const back: [number, number] = [0, topY - TWR_HH];
  const left: [number, number] = [-TWR_HW, topY];
  const front: [number, number] = [0, topY + TWR_HH];
  const right: [number, number] = [TWR_HW, topY];
  fillPoly(g, [back, left, apex], css(shade(sc, 0.42)));
  fillPoly(g, [back, right, apex], css(shade(sc, 0.35)));
  fillPoly(g, [left, front, apex], vgrad(g, apex[1], front[1], shade(sc, 0.95), shade(sc, 0.62)));
  fillPoly(g, [right, front, apex], vgrad(g, apex[1], front[1], shade(sc, 1.05), shade(sc, 0.78)));
  g.lineWidth = 0.7;
  g.strokeStyle = css(shade(sc, 0.3), 0.9);
  for (const f of [
    [left, front, apex],
    [right, front, apex],
  ] as [number, number][][]) {
    poly(g, f);
    g.stroke();
  }
  // leaf-shaped ornament on the tip
  g.beginPath();
  g.ellipse(apex[0], apex[1] - 2, 1.6, 3.4, 0, 0, Math.PI * 2);
  g.fillStyle = "rgb(190,255,150)";
  g.fill();
  // ridge highlight
  stroke(g, [front, apex], css(shade(sc, 1.5), 0.6), 0.7);
}

/** The weapon that turns on top of a tower, pointing right (angle 0). Origin: its pivot. */
export function drawWeapon(g: G, kind: TowerKind): void {
  const steel: RGB = [70, 74, 88];
  switch (kind) {
    case "machine_gun": {
      g.beginPath();
      g.roundRect(-4, -3.5, 8, 7, 2);
      g.fillStyle = vgrad(g, -3.5, 3.5, [120, 130, 160], [60, 64, 84]);
      g.fill();
      for (const oy of [-1.8, 1.8]) {
        stroke(g, [
          [0, oy],
          [12, oy],
        ], css(shade(steel, 0.7)), 2.2, "butt");
        stroke(g, [
          [0, oy - 0.5],
          [12, oy - 0.5],
        ], "rgba(255,255,255,0.75)", 0.7, "butt");
      }
      break;
    }
    case "crossbow": {
      // the stock with a bolt, and the bow across it
      stroke(g, [
        [-5, 0],
        [9, 0],
      ], "rgb(110,70,35)", 2.6);
      stroke(g, [
        [-5, -0.6],
        [9, -0.6],
      ], "rgba(255,220,150,0.6)", 0.6);
      g.beginPath();
      g.moveTo(5, -8);
      g.quadraticCurveTo(10, 0, 5, 8);
      g.strokeStyle = "rgb(90,55,25)";
      g.lineWidth = 2.2;
      g.lineCap = "round";
      g.stroke();
      stroke(g, [
        [5, -8],
        [1, 0],
        [5, 8],
      ], "rgba(240,230,200,0.85)", 0.6);
      stroke(g, [
        [1, 0],
        [12, 0],
      ], "rgb(230,185,80)", 1.2);
      break;
    }
    case "rifleman": {
      disc(g, 0, 0, 4.2, "rgb(40,48,150)");
      disc(g, -0.8, -1, 3.2, "rgb(70,80,200)");
      stroke(g, [
        [0, 0.5],
        [13, 0.5],
      ], "rgb(60,60,70)", 2);
      stroke(g, [
        [0, 0],
        [13, 0],
      ], "rgba(230,230,240,0.85)", 0.7);
      g.beginPath();
      g.roundRect(2, -2.6, 5, 1.6, 0.8);
      g.fillStyle = "rgb(30,30,40)";
      g.fill();
      break;
    }
    case "artillery": {
      disc(g, 0, 0, 5, "rgb(70,60,55)");
      g.beginPath();
      g.moveTo(0, -3.4);
      g.lineTo(15, -2.6);
      g.lineTo(15, 2.6);
      g.lineTo(0, 3.4);
      g.closePath();
      g.fillStyle = vgrad(g, -3.4, 3.4, [130, 115, 105], [55, 48, 44]);
      g.fill();
      g.strokeStyle = "rgb(30,26,24)";
      g.lineWidth = 0.8;
      g.stroke();
      // muzzle ring and bands
      g.beginPath();
      g.ellipse(15, 0, 1.5, 3.6, 0, 0, Math.PI * 2);
      g.fillStyle = "rgb(40,34,30)";
      g.fill();
      stroke(g, [
        [6, -3.1],
        [6, 3.1],
      ], "rgba(200,180,150,0.5)", 0.8);
      disc(g, -1, -1, 2, "rgba(255,255,255,0.18)");
      break;
    }
    case "elf_archer": {
      // a glowing leaf-green orb (drawn on the spire)
      const gr = g.createRadialGradient(-0.8, -0.8, 0.3, 0, 0, 4);
      gr.addColorStop(0, "rgb(240,255,220)");
      gr.addColorStop(0.5, "rgb(170,255,130)");
      gr.addColorStop(1, "rgba(90,220,90,0)");
      disc(g, 0, 0, 4, gr);
      break;
    }
    case "airship":
      break;
  }
}

/** The airship's envelope and gondola (propellers are drawn live). Origin: the ship's centre. */
export function drawAirship(g: G): void {
  const c = TOWER_DEFS.airship.color;
  // fins at both ends (it flies both ways)
  for (const s of [-1, 1]) {
    fillPoly(g, [
      [s * 15, -14],
      [s * 22, -22],
      [s * 21, -13],
      [s * 22, -5],
    ], css(shade(c, 0.75)), css(shade(c, 0.45)), 0.8);
  }
  // envelope
  const eg = g.createRadialGradient(-6, -20, 2, 0, -14, 22);
  eg.addColorStop(0, css(mix(c, [255, 255, 255], 0.55)));
  eg.addColorStop(0.45, css(shade(c, 1.05)));
  eg.addColorStop(1, css(shade(c, 0.6)));
  g.beginPath();
  g.ellipse(0, -14, 18, 12, 0, 0, Math.PI * 2);
  g.fillStyle = eg;
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = css(shade(c, 0.5));
  g.stroke();
  // curved panel seams
  g.save();
  g.beginPath();
  g.ellipse(0, -14, 18, 12, 0, 0, Math.PI * 2);
  g.clip();
  g.strokeStyle = css(shade(c, 0.62), 0.8);
  g.lineWidth = 0.8;
  for (const k of [-0.5, 0, 0.5]) {
    g.beginPath();
    g.ellipse(0, -14, Math.abs(k) * 18 + 0.01, 12, 0, 0, Math.PI * 2);
    g.stroke();
  }
  // a red band round the middle
  g.fillStyle = "rgba(190,60,50,0.85)";
  g.fillRect(-18, -11, 36, 3);
  g.restore();
  // shine
  g.beginPath();
  g.ellipse(-5, -20, 7, 3, -0.15, 0, Math.PI * 2);
  g.fillStyle = "rgba(255,255,230,0.55)";
  g.fill();
  // ropes
  for (const rx of [-9, 9]) stroke(g, [
    [rx, -3],
    [rx / 2, 2],
  ], "rgb(100,85,55)", 0.8);
  // gondola
  g.beginPath();
  g.roundRect(-11, 1, 22, 10, 2.5);
  g.fillStyle = vgrad(g, 1, 11, [160, 110, 60], [100, 66, 36]);
  g.fill();
  g.lineWidth = 0.9;
  g.strokeStyle = "rgb(70,45,25)";
  g.stroke();
  stroke(g, [
    [-10, 3.5],
    [10, 3.5],
  ], "rgba(255,220,160,0.5)", 0.7);
  disc(g, 0, 6.5, 2.8, css(shade(c, 1.3)));
  disc(g, 0, 6.5, 2, "rgb(60,80,110)");
  disc(g, -0.6, 5.9, 0.7, "rgba(255,255,255,0.8)");
  // the downward cannon
  stroke(g, [
    [4, 10],
    [7, 17],
  ], "rgb(80,68,50)", 3.5);
  disc(g, 7, 17.5, 2.2, "rgb(55,46,34)");
}

// --- goblins -----------------------------------------------------------------------
export const ENEMY_FRAMES = 16;
export type GoblinLook = "goblin" | "laser" | "bomber" | "flyer" | "flyBomber";

function goblinColours(look: GoblinLook): [RGB, RGB] {
  switch (look) {
    case "laser":
      return [C.laser, C.laserDk];
    case "bomber":
    case "flyBomber":
      return [C.bomber, C.bomberDk];
    case "flyer":
      return [C.flyer, C.flyerDk];
    default:
      return [C.goblin, C.goblinDk];
  }
}

function face(g: G, r: number, dark: RGB): void {
  const eo = r / 3;
  for (const ex of [-eo, eo]) {
    disc(g, ex, -3, 3.1, "rgb(90,10,10)");
    disc(g, ex, -3, 2.6, css(C.goblinEye));
    disc(g, ex + 0.3, -2.7, 1.1, "rgb(20,0,0)");
    disc(g, ex - 0.8, -3.9, 0.7, "rgba(255,255,255,0.9)");
  }
  // brows: a cheeky frown
  stroke(g, [
    [-eo - 2.6, -6.6],
    [-eo + 1.8, -5.6],
  ], css(shade(dark, 0.8)), 1.1);
  stroke(g, [
    [eo + 2.6, -6.6],
    [eo - 1.8, -5.6],
  ], css(shade(dark, 0.8)), 1.1);
  // zig-zag grin with two tiny teeth
  stroke(g, [
    [-4, 4],
    [-2, 2.2],
    [0, 4],
    [2, 2.2],
    [4, 4],
  ], css(shade(dark, 0.8)), 1.5);
  fillPoly(g, [
    [-2.6, 2.9],
    [-1.6, 4.4],
    [-1, 2.8],
  ], "rgb(250,250,235)");
  fillPoly(g, [
    [1, 2.8],
    [1.6, 4.4],
    [2.6, 2.9],
  ], "rgb(250,250,235)");
}

function ears(g: G, r: number, body: RGB, dark: RGB): void {
  for (const s of [-1, 1]) {
    fillPoly(g, [
      [s * (r - 2), -5],
      [s * (r + 6), -9],
      [s * (r - 1), -1],
    ], css(body), css(shade(dark, 0.9)), 0.9);
    fillPoly(g, [
      [s * (r - 1), -4.2],
      [s * (r + 3.5), -7.4],
      [s * (r - 0.5), -2],
    ], "rgba(255,150,150,0.55)");
  }
}

/** One frame of a walking goblin (origin: body centre; phase 0..2pi of the walk cycle). */
export function drawWalker(g: G, look: GoblinLook, phase: number): void {
  const [body, dark] = goblinColours(look);
  const r = 10;
  const swing = Math.sin(phase) * 0.45;
  const legLen = r + 6;
  const armLen = r + 4;
  const legC = css(dark);
  const armC = css(shade(body, 1.05));
  // legs behind the body, opposite phases, with little boots
  for (const s of [-1, 1]) {
    const hx = s * 3;
    const hy = r - 3;
    const a = s < 0 ? swing : -swing;
    const fx = hx + Math.sin(a) * legLen;
    const fy = hy + Math.cos(Math.abs(swing)) * legLen;
    stroke(g, [
      [hx, hy],
      [fx, fy],
    ], legC, 3.2);
    g.beginPath();
    g.ellipse(fx + 1, fy + 0.5, 2.8, 1.8, 0, 0, Math.PI * 2);
    g.fillStyle = "rgb(70,45,30)";
    g.fill();
  }
  ears(g, r, body, dark);
  ball(g, -0.5, -0.5, r, body, dark);
  // a belly a shade lighter
  g.beginPath();
  g.ellipse(-0.5, 4, 5, 3.2, 0, 0, Math.PI * 2);
  g.fillStyle = css(mix(body, [255, 255, 220], 0.25), 0.55);
  g.fill();
  // arms in front, swinging against the legs
  for (const s of [-1, 1]) {
    const sx = s * (r - 2);
    const sy = -2;
    const a = s < 0 ? -swing - 0.4 : swing + 0.4;
    const hx = sx + Math.sin(a) * armLen * 0.9;
    const hy = sy + Math.cos(Math.abs(swing)) * armLen * 0.9 + 2;
    stroke(g, [
      [sx, sy],
      [hx, hy],
    ], armC, 2.4);
    disc(g, hx, hy, 2.3, css(shade(body, 0.85)));
  }
  face(g, r, dark);
  if (look === "laser") {
    // the laser gun, with a glowing tip
    stroke(g, [
      [2, -1],
      [r + 9, -5],
    ], "rgb(40,70,80)", 3.6);
    stroke(g, [
      [2, -1.6],
      [r + 9, -5.6],
    ], "rgb(90,255,255)", 1.4);
    const gr = g.createRadialGradient(r + 9, -5, 0, r + 9, -5, 4);
    gr.addColorStop(0, "rgba(220,255,255,1)");
    gr.addColorStop(1, "rgba(90,255,255,0)");
    disc(g, r + 9, -5, 4, gr);
  }
  if (look === "bomber") {
    // a fizzing fuse on the head
    stroke(g, [
      [0, -r],
      [2, -r - 4],
    ], "rgb(60,40,30)", 1.2);
    disc(g, 2.4, -r - 4.6, 1.3, "rgb(255,220,120)");
  }
}

/** One frame of a flying goblin (origin: body centre; phase 0..2pi of the wing beat). */
export function drawFlyer(g: G, look: GoblinLook, phase: number): void {
  const [body, dark] = goblinColours(look);
  const r = 9;
  const fold = Math.sin(phase) * 13;
  const wing = shade(dark, 1.1);
  const wingHi = shade(body, 1.2);
  // bat wings behind the body, with scalloped edges
  for (const s of [-1, 1]) {
    const root: [number, number] = [(s * r) / 2, -1];
    const tip: [number, number] = [s * (r + 17), -14 + fold];
    const trail: [number, number] = [s * 2, 6];
    const m1: [number, number] = [root[0] + (tip[0] - root[0]) * 0.66 + s * 0.5, (tip[1] + trail[1]) / 2 + 5 + fold * 0.3];
    const m2: [number, number] = [root[0] + (tip[0] - root[0]) * 0.33, (tip[1] + trail[1]) / 2 + 7 + fold * 0.15];
    g.beginPath();
    g.moveTo(root[0], root[1]);
    g.lineTo(tip[0], tip[1]);
    g.quadraticCurveTo((tip[0] + m1[0]) / 2 - s * 2, (tip[1] + m1[1]) / 2 - 1, m1[0], m1[1]);
    g.quadraticCurveTo((m1[0] + m2[0]) / 2, (m1[1] + m2[1]) / 2 - 3, m2[0], m2[1]);
    g.quadraticCurveTo((m2[0] + trail[0]) / 2, (m2[1] + trail[1]) / 2 - 3, trail[0], trail[1]);
    g.closePath();
    g.fillStyle = vgrad(g, -20, 10, shade(wing, 1.2), shade(wing, 0.85));
    g.fill();
    g.strokeStyle = css(wingHi);
    g.lineWidth = 1;
    g.lineJoin = "round";
    g.stroke();
    // wing bones
    stroke(g, [root, m1], css(wingHi, 0.5), 0.7);
    stroke(g, [root, m2], css(wingHi, 0.5), 0.7);
  }
  ears(g, r, body, dark);
  ball(g, -0.5, -0.5, r, body, dark);
  // dangling legs, gently kicking
  const kick = Math.sin(phase * 0.65) * 5;
  for (const [off, flip] of [
    [-4, 1],
    [4, -1],
  ]) {
    const fx = off + flip * kick * 0.5;
    const fy = r + 5 + flip * Math.abs(kick) * 0.3;
    stroke(g, [
      [off, r - 2],
      [fx, fy],
    ], css(dark), 2);
    disc(g, fx, fy, 1.9, css(dark));
  }
  face(g, r, dark);
}

// --- shots and effects ------------------------------------------------------------------------
/** Shots, pointing right. Origin: the shot's centre. */
export function drawShot(g: G, kind: TowerKind): void {
  const c = TOWER_DEFS[kind].projColor;
  const glow = (x: number, y: number, r: number, col: RGB, a = 0.7) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, css(col, a));
    gr.addColorStop(1, css(col, 0));
    disc(g, x, y, r, gr);
  };
  switch (kind) {
    case "machine_gun":
      glow(0, 0, 4, c, 0.5);
      stroke(g, [
        [-6, 0],
        [2, 0],
      ], css(c, 0.6), 1.8);
      disc(g, 2, 0, 1.4, "rgb(255,255,255)");
      break;
    case "rifleman":
      glow(0, 0, 4.5, c, 0.5);
      stroke(g, [
        [-8, 0],
        [3, 0],
      ], css(c, 0.7), 2.2);
      disc(g, 3, 0, 1.6, "rgb(255,255,255)");
      break;
    case "elf_archer":
      glow(5, 0, 5, c, 0.45);
      stroke(g, [
        [-7, 0],
        [6, 0],
      ], "rgb(150,110,60)", 1.3);
      fillPoly(g, [
        [9, 0],
        [5, -2.2],
        [5, 2.2],
      ], css(c));
      for (const s of [-1, 1]) fillPoly(g, [
        [-7, 0],
        [-4, 0],
        [-8, s * 2.6],
      ], "rgb(240,250,230)");
      break;
    case "crossbow":
      glow(4, 0, 5, c, 0.5);
      stroke(g, [
        [-7, 0],
        [5, 0],
      ], "rgb(120,80,40)", 2.2);
      fillPoly(g, [
        [9, 0],
        [4, -2.6],
        [4, 2.6],
      ], "rgb(210,215,225)", "rgb(90,90,100)", 0.6);
      for (const s of [-1, 1]) fillPoly(g, [
        [-7, 0],
        [-4, 0],
        [-8, s * 2.4],
      ], css(c));
      break;
    case "artillery":
      glow(0, 0, 9, c, 0.55);
      ball(g, 0, 0, 4.2, [60, 55, 52], [25, 22, 20]);
      disc(g, -1.4, -1.6, 1.2, "rgba(255,255,255,0.45)");
      break;
    case "airship":
      glow(0, 0, 6, c, 0.7);
      disc(g, 0, 0, 2.6, "rgb(255,250,200)");
      break;
  }
}

export function drawGlow(g: G, r: number): void {
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  disc(g, 0, 0, r, gr);
}

export function drawPuff(g: G, r: number): void {
  const gr = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r);
  gr.addColorStop(0, "rgba(255,255,255,0.95)");
  gr.addColorStop(0.6, "rgba(235,235,235,0.6)");
  gr.addColorStop(1, "rgba(220,220,220,0)");
  disc(g, 0, 0, r, gr);
}

export function drawShadow(g: G, w: number, h: number): void {
  g.save();
  g.scale(1, h / w);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
  gr.addColorStop(0, "rgba(0,0,0,0.55)");
  gr.addColorStop(0.6, "rgba(0,0,0,0.35)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  disc(g, 0, 0, w / 2, gr);
  g.restore();
}

export function drawScorch(g: G, r: number): void {
  g.save();
  g.scale(1, 0.5);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gr.addColorStop(0, "rgba(30,20,10,0.55)");
  gr.addColorStop(0.7, "rgba(40,28,14,0.3)");
  gr.addColorStop(1, "rgba(40,28,14,0)");
  disc(g, 0, 0, r, gr);
  g.restore();
}

export function drawFeather(g: G): void {
  g.beginPath();
  g.ellipse(0, 0, 3.2, 1.3, 0.4, 0, Math.PI * 2);
  g.fillStyle = "rgb(255,255,255)";
  g.fill();
}

export function drawCoin(g: G, r: number): void {
  ball(g, 0, 0, r, [255, 205, 40], [150, 100, 10]);
  g.beginPath();
  g.ellipse(0, 0, r * 0.55, r * 0.55, 0, 0, Math.PI * 2);
  g.strokeStyle = "rgba(160,110,10,0.8)";
  g.lineWidth = 1;
  g.stroke();
  disc(g, -r * 0.35, -r * 0.4, r * 0.25, "rgba(255,255,255,0.7)");
}

export function drawHeart(g: G, s: number): void {
  g.beginPath();
  g.moveTo(0, s * 0.35);
  g.bezierCurveTo(-s * 1.1, -s * 0.3, -s * 0.45, -s * 0.95, 0, -s * 0.4);
  g.bezierCurveTo(s * 0.45, -s * 0.95, s * 1.1, -s * 0.3, 0, s * 0.35);
  g.closePath();
  const gr = g.createLinearGradient(0, -s, 0, s * 0.4);
  gr.addColorStop(0, "rgb(255,130,130)");
  gr.addColorStop(1, "rgb(210,40,60)");
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = "rgb(120,20,30)";
  g.lineWidth = 0.9;
  g.stroke();
  disc(g, -s * 0.4, -s * 0.45, s * 0.16, "rgba(255,255,255,0.75)");
}

/** A goblin head, for the kill counter. */
export function drawGoblinHead(g: G, r: number): void {
  ears(g, r, C.goblin, C.goblinDk);
  ball(g, 0, 0, r, C.goblin, C.goblinDk);
  const k = r / 10;
  g.save();
  g.scale(k, k);
  face(g, 10, C.goblinDk);
  g.restore();
}

/** The bomber's "!" warning sign. */
export function drawBang(g: G): void {
  g.beginPath();
  g.roundRect(-2.2, -7, 4.4, 8.5, 2);
  g.fillStyle = css(C.bomber);
  g.fill();
  g.strokeStyle = css(C.bomberDk);
  g.lineWidth = 0.8;
  g.stroke();
  disc(g, 0, 4.6, 2.2, css(C.bomber));
}

// --- the sprite sheet -----------------------------------------------------------------------------
export const LOOKS: readonly GoblinLook[] = ["goblin", "laser", "bomber", "flyer", "flyBomber"];

export function buildAtlas(): AtlasBuilder {
  const a = new AtlasBuilder();
  for (const kind of TOWER_KEYS) {
    if (kind === "airship") continue;
    a.add(`tower_${kind}`, 56, 96, 28, 82, (g) => drawTower(g, kind));
  }
  for (const kind of ["machine_gun", "crossbow", "rifleman", "artillery", "elf_archer"] as const)
    a.add(`weapon_${kind}`, 44, 30, 12, 15, (g) => {
      g.scale(1.35, 1.35);
      drawWeapon(g, kind);
    });
  a.add("airship", 50, 46, 25, 30, (g) => drawAirship(g));
  for (const look of LOOKS) {
    const flyer = look === "flyer" || look === "flyBomber";
    for (let f = 0; f < ENEMY_FRAMES; f++) {
      const ph = (f / ENEMY_FRAMES) * Math.PI * 2;
      if (flyer) a.add(`${look}_${f}`, 64, 56, 32, 32, (g) => drawFlyer(g, look, ph));
      else a.add(`${look}_${f}`, 60, 50, 27, 20, (g) => drawWalker(g, look, ph));
    }
  }
  for (const kind of TOWER_KEYS) a.add(`shot_${kind}`, 24, 20, 12, 10, (g) => drawShot(g, kind));
  a.add("glow", 64, 64, 32, 32, (g) => drawGlow(g, 32));
  a.add("puff", 48, 48, 24, 24, (g) => drawPuff(g, 24));
  a.add("shadow", 64, 24, 32, 12, (g) => drawShadow(g, 64, 24));
  a.add("scorch", 64, 32, 32, 16, (g) => drawScorch(g, 32));
  a.add("feather", 8, 6, 4, 3, (g) => drawFeather(g));
  a.add("coin", 20, 20, 10, 10, (g) => drawCoin(g, 8));
  a.add("heart", 24, 22, 12, 12, (g) => drawHeart(g, 17));
  a.add("head", 34, 26, 17, 13, (g) => drawGoblinHead(g, 9));
  a.add("bang", 8, 16, 4, 10, (g) => drawBang(g));
  return a;
}

/** The header bar and the side panel's backdrop (drawn over the field, so nothing pokes into them). */
export function drawChrome(g: G, w: number, h: number, headerH: number, panelX: number): void {
  const hg = g.createLinearGradient(0, 0, 0, headerH);
  hg.addColorStop(0, "rgb(30,30,60)");
  hg.addColorStop(1, css(C.darkBg));
  g.fillStyle = hg;
  g.fillRect(0, 0, w, headerH);
  stroke(g, [
    [0, headerH - 0.5],
    [w, headerH - 0.5],
  ], "rgba(150,150,190,0.55)", 1, "butt");
  const pg = g.createLinearGradient(panelX, 0, w, 0);
  pg.addColorStop(0, css(C.panelBg));
  pg.addColorStop(1, "rgb(20,20,42)");
  g.fillStyle = pg;
  g.fillRect(panelX, headerH, w - panelX, h - headerH);
  stroke(g, [
    [panelX + 1, headerH],
    [panelX + 1, h],
  ], "rgba(150,150,190,0.55)", 2, "butt");
}
