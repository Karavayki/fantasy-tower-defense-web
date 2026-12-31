# Fantasy Tower Defense (browser edition)

**Play it at https://karavayki.github.io/fantasy-tower-defense-web/** (mouse or touch).

A browser port of **Fantasy Tower Defense**, the isometric pygame game: build towers on a
20 x 15 board and stop ten waves of goblins (walkers, flyers, laser goblins and pink bombers)
from reaching the gate. Written in TypeScript with [PixiJS](https://pixijs.com/) (WebGL) and
[Vite](https://vite.dev/). The build is plain static files, so it can be hosted anywhere,
for example GitHub Pages.

The game plays like the original: the same board, road, towers, prices, waves and goblin
stats (checked against numbers exported from the Python code), at a quicker pace: goblins run
three times as fast as in the original and towers fire 1.4 times as often, so a game moves
along but is just as hard. The pictures are redrawn from
scratch in the original's style: the same shapes and colours, with soft shading, clean
outlines and small details. A few bugs are fixed; see [PORT_NOTES.md](PORT_NOTES.md).

## Play

    npm ci
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/
    npm run preview      # serve dist/ at http://localhost:4173

Pick a tower on the right (or press **1-6**), click a grass tile to build it, then press
**Start Wave** (or **Space**). **P** or **Esc** pauses, **R** restarts from the pause or end
screen, **M** turns sound on and off. The pause and sound buttons sit at the top right.

On phones and tablets: tap a tower card, then tap a grass tile once to see where the tower goes
and how far it reaches, and tap it again to build. Leaving the tab pauses a wave in progress.

| Tower | Cost | What it does |
| --- | --- | --- |
| Machine Gun | 50 | Fast, weak shots |
| Elf Archer | 75 | Long-range sniper |
| Crossbow | 60 | Bolts pierce through every goblin in a line |
| Rifleman | 55 | Balanced all-rounder |
| Artillery | 100 | Slow shells that blow up a small area |
| Airship | 175 | Flies about and shoots everything; now and then it copies itself; explodes if a goblin touches it |

### Sound

Gentle, unobtrusive sound effects made from real recordings: bows and swooshes, latches,
drums and timpani for the guns and blasts, goblin yelps and laughs, wooden clicks for the
buttons and small orchestral and mallet stings for the end of a game. They are meant to sit
under the game, not on top of it, and to stay pleasant through a long wave:

- **No arcade or 8-bit sounds.** Every recording is softened (low-passed), short and faded
  out, and a touch of soft room echo smooths everything.
- **No two repeats alike.** Most sounds have several recorded takes (the machine gun, the
  goblins' yelps and the bow swooshes six each); every play picks a different take from the
  last one and nudges its pitch and level a little.
- **Quiet where it repeats.** Shots and hits are the quietest sounds in the game; each repeat
  is spaced out and at most four sounds start together.
- **Each tower has its own voice:** a muffled drum tap now and then followed by spent casings
  falling on grass (machine gun), a bow's swoosh (elf archer), a latch's click and a swoosh
  (crossbow), a distant crack (rifleman), a deep drum thump (artillery), a low tom (airship).

The takes are built by `tools/build_sfx.py` from two free libraries, the **Oculus Audio Pack 01**
by Oculus VR, LLC (CC BY 4.0) and **VCSL**, the Versilian Community Sample Library (CC0); see
[public/sfx/CREDITS.md](public/sfx/CREDITS.md) for the credits and the files used. They load
after the first click, tap or key press; until then, or if they can't load, the game plays its
built-in synthesized versions (soft sine and triangle tones and filtered noise).

**M** or the speaker button turns sound off and on; the choice is kept in the browser's local
storage. The tests check every take, its credit, that repeats differ, and that nothing is loud.

## How it is built

| Original (Python) | Port (TypeScript) | Notes |
|---|---|---|
| `settings.py` | `src/core/config.ts` | Board, towers, colours, wave formula. |
| `entities.py` (rules) | `src/core/entities.ts`, `src/core/iso.ts` | Goblins, shots, towers, airship; grid maths and the road. |
| `main.py` (rules) | `src/core/game.ts` | Waves, spawning, kills, bombers, lasers, the state machine. No drawing code. |
| `entities.py`, `main.py` (drawing) | `src/render/art.ts`, `renderer.ts` | All pictures redrawn on a 2D canvas at 2x and packed into sprite sheets at start-up; depth-sorted sprites on WebGL. |
| `main.py` (loop, input) | `src/main.ts` | Fixed 1/60 s steps, mouse, touch, keyboard. |
| | `src/core/bot.ts` | A simple player for tests and balance checks. |
| | `src/audio/` | Sound effects (new). |

Everything in `src/core` is plain TypeScript with no browser or PixiJS code, so the tests run
headless in Node. `src/render` reads the game state and draws it; it never changes the rules.

The live site counts visits anonymously with [GoatCounter](https://www.goatcounter.com/) (`src/visits.ts`, no
cookies). Local copies and automated tests send nothing.

## Tests

    npm test             # rules, parity with the original, balance, sound, soak (about 15 s)
    npm run test:soak    # long soak: 25 games per bot and long monkey runs
    npm run e2e          # browser checks in Chromium with Playwright (build first)

- `tests/parity.test.ts`: the port against numbers exported from the original Python code by
  `tools/export_original_fixture.py`: every wave's stats, every tower, the road's 40 tiles,
  and screen-to-grid conversion on 16,000 points.
- `tests/mechanics.test.ts`: building rules, keys, clicks and taps, spawning and bombers,
  flyers and laser goblins, targeting and reach, fire rates, shots that hit, splash and pierce,
  bombers and lasers destroying towers, the airship's patrol, copies and explosion, pause,
  restart and determinism.
- `tests/soak.test.ts`: whole games played by five different bots, and a "monkey" that
  presses random keys and clicks anywhere, with every frame checked (money, lives, waves,
  no tower on the road, goblins near the road and never stuck, shots in bounds, effect caps).
- `tests/balance.test.ts`: building nothing loses by wave 3, a handful of towers is not enough,
  twelve win about half the games, and a player who keeps building wins.
- `tests/sounds.test.ts`: the right sound for each event; mute, cooldowns and crowd limits;
  every sound short, soft and fading out.
- `tests/stray-lines.test.ts`: no stray lines from PixiJS arcs.
- `e2e/game.spec.ts`: the real build in Chromium: real mouse clicks, keys and taps, all ten
  waves to the victory screen, game over, a busy late wave, phone-sized screens, sound and
  the mute button. Every drawn frame is audited for shapes straying outside their area, and
  every screen is saved as a screenshot.

CI (`.github/workflows/ci.yml`) runs all of these on every push and keeps the screenshots.
`tools/side_by_side.py` puts them next to screenshots of the original.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` builds the site and deploys `dist/` to GitHub Pages on every push
to `main` (once the repository is public and Pages uses GitHub Actions as its source).
The build uses relative paths, so `dist/` also works from any other static host or folder.

## License and credit

The code is MIT, see `LICENSE`. Game design and the original pygame implementation by Andrei
Kuznetsov; this port and its redrawn art are by Andrei Kuznetsov too. The font is DejaVu Sans
(Bitstream Vera license, free to redistribute). The sound effects in `public/sfx` keep their own
licences: they are made from "Oculus Audio Pack 01" by Oculus VR, LLC
(https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), licensed under
CC BY 4.0 and changed (trimmed, mixed, filtered, re-pitched, re-encoded), and from VCSL by
Versilian Studios (CC0); details in [public/sfx/CREDITS.md](public/sfx/CREDITS.md).
