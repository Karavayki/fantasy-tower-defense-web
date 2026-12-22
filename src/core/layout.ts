/** Where the buttons are on screen; shared by the rules (clicks) and the renderer (drawing). */
import { HEADER_H, PANEL_W, PANEL_X, SH, SW, TOWER_KEYS, type TowerKind } from "./config";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** "Start Wave" in the middle of the header (as in the original). */
export const WAVE_BTN: Rect = { x: SW / 2 - 100, y: 8, w: 200, h: 36 };
/** Pause and sound buttons at the right end of the header (new). */
export const PAUSE_BTN: Rect = { x: SW - 92, y: 9, w: 36, h: 32 };
export const MUTE_BTN: Rect = { x: SW - 48, y: 9, w: 36, h: 32 };

export const BTN_H = 90;
export const BTN_GAP = 4;

/** The tower buttons in the side panel, in TOWER_KEYS order. */
export const TOWER_BTNS: readonly { kind: TowerKind; r: Rect }[] = TOWER_KEYS.map((kind, i) => ({
  kind,
  r: { x: PANEL_X + 5, y: HEADER_H + BTN_GAP + i * (BTN_H + BTN_GAP), w: PANEL_W - 10, h: BTN_H },
}));

/** Buttons on the pause and end screens. */
export const OVERLAY_MAIN: Rect = { x: SW / 2 - 130, y: SH / 2 + 70, w: 260, h: 48 };
export const OVERLAY_SECOND: Rect = { x: SW / 2 - 130, y: SH / 2 + 128, w: 260, h: 40 };

/** The playing field (everything left of the panel, below the header). */
export const FIELD: Rect = { x: 0, y: HEADER_H, w: PANEL_X, h: SH - HEADER_H };
