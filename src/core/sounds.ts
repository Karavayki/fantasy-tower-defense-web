/**
 * Sound cues: the game logic only says *what happened*; the audio layer (src/audio) decides
 * how it sounds, whether it is muted, and drops repeats that come too fast.
 */
export const SOUND_NAMES = [
  // tower shots
  "shotMg",
  "shotArrow",
  "shotBolt",
  "shotRifle",
  "shotCannon",
  "shotAirship",
  // hits and blasts
  "hit",
  "boom",
  "pop",
  "bomberBlast",
  "laser",
  "towerLost",
  "airshipBoom",
  "airshipClone",
  "leak",
  // building and screens
  "build",
  "nope",
  "select",
  "waveStart",
  "waveClear",
  "pause",
  "unpause",
  "gameover",
  "victory",
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

export interface SoundCue {
  name: SoundName;
  /** stereo position, -1 (left) .. 1 (right) */
  pan: number;
  /** a step that some sounds use to change pitch (wave number, kill streak) */
  step: number;
}

/** Cues waiting for the audio layer. Capped so that nothing grows when nobody drains it. */
export const MAX_QUEUED = 24;
