# Port notes: what is different from the original, and why

The rules, numbers and look follow the pygame original. Everything below is a deliberate change.

## Bugs fixed

- **Reach you see is the reach you get.** The original showed a tower's range as a flat
  ellipse on the ground but aimed with a circle on the screen, so goblins just outside the
  drawn ellipse were shot and some inside were not. Now reach is measured on the ground and
  drawn as exactly that ellipse. It is scaled so that a tower reaches as many tiles along the
  grid (where the road runs) as before: one tile step measures 26.8, as in the original.
  Laser goblins and artillery splash use the same ground measure.
- **Shots catch fast goblins.** From wave 8 goblins run faster than some shots fly (wave 10
  flyers move about 470 px/s; an artillery shell flew 200 px/s), so homing shots chased them
  forever and never landed. A homing shot now flies at least 1.25 times its target's speed.
- **A shot whose goblin dies flies on** to the spot instead of vanishing; an artillery shell
  still blows up there and hurts goblins around it.
- **Crossbow bolts can't skip a goblin** between two frames (collision is checked along the
  whole stretch flown), and they disappear at the edge of the field instead of flying over
  the side panel.
- **Bombers hit airships where they fly**, not where they were built (an airship far away
  could be destroyed by a bomber falling next to its old building tile, and one overhead was safe).
- **Walking goblins stand on the road.** The original drew a goblin's body on the middle of
  the road, so its legs reached half a tile towards the viewer and it looked as if it walked
  beside the road. The body now sits 22 px above that spot (`WALKER_BODY`), so the feet and
  shadow are on the road's middle. Airship touches still use the original's height.
- **The gate stands across the road** where it leaves the board, a post on each side, so the
  goblins walk through it (it stood along the road before, turned 90 degrees).
- **Flying goblins are drawn above the towers** (they were sorted with things on the ground).
- **A goblin's detour off the road goes back the way it came**, instead of cutting a diagonal
  that could pass through a tower.
- **"First in line" targeting is exact**: towers pick the goblin furthest along the road, not
  just the one past the most corners.
- The tower descriptions wrap by words ("Expl / odes on touch!" before).
- The game advances in fixed 1/60 s steps, so it plays the same on slow and fast screens.

## Faster pace

Goblins in the original were slow in every wave (a first-wave goblin took about 25 s to walk
the road), so every goblin now moves 3 times its original speed (`PACE.goblinSpeed` in
`src/core/config.ts`; the wave formula itself is unchanged). To keep the game as hard as
before, towers fire 1.4 times as often (`PACE.towerRate`) and crossbows aim where a goblin
will be when the bolt arrives, since a straight bolt can't turn to follow it. Goblins' steps
quicken a little with the pace. The balance tests below were rerun at the new pace.

## Additions

- Pause (P, Esc or the button), restart from the pause screen, gentle sound effects (see the README) and a mute button.
- Touch play: tap once to see where a tower goes and how far it reaches, tap again to build.
- A short how-to box before the first wave; a banner when a new kind of goblin first appears;
  a "Need 25 more gold" style message when a build is refused.
- A cave where the goblins come from and a gate they are heading for.
- Hovering a built tower shows its reach and its kills; the panel's kill count (a goblin head and a number) per tower kind
  keeps counting after a tower is destroyed.
- Effects: muzzle flashes, sparks, smoke, scorch marks, falling debris, floating gold.

## Difficulty

Measured with the same simple bot on both versions ("8 towers" means it buys 8 towers and
never replaces lost ones). The port column is at the faster pace, 12 games each:

| Bot | Original | Port |
| --- | --- | --- |
| builds nothing | loses at wave 3 | loses at wave 3 |
| 8 towers | loses at wave 7-9 | loses at wave 8-10 |
| 12 towers | loses at wave 7-10 | wins about half (7 of 12) |
| keeps building | wins 5 of 8 | wins every game |

The port is a little kinder, mostly because shots now land on the fastest goblins. The
balance tests keep these guard rails.
