"""Write tests/fixtures/original.json from the original pygame game, so the port's tests can
check its numbers against the source: wave stats, tower stats, the road and the grid maths.

    python3 tools/export_original_fixture.py /path/to/tower_defense > tests/fixtures/original.json

Needs pygame installed (the original's modules import it), but opens no window.
"""
import json, os, sys

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
src = sys.argv[1]
sys.path.insert(0, src)
import settings as S  # noqa: E402
import entities as E  # noqa: E402

points = [(x, y) for x in range(0, 880, 7) for y in range(50, 700, 5)]
out = {
    "waves": {str(n): S.get_wave_config(n) for n in range(1, S.TOTAL_WAVES + 1)},
    "towers": S.TOWER_DEFS,
    "tower_keys": S.TOWER_KEYS,
    "path_waypoints": S.PATH_WAYPOINTS,
    "path_cells": sorted(E.PATH_CELLS),
    "grid_to_pixel": [[c, r, *E.grid_to_pixel(c, r)] for c in range(-1, 21) for r in range(-1, 16)],
    "pixel_to_grid": [[x, y, *E.pixel_to_grid(x, y)] for x, y in points],
    "game": {"gold": S.STARTING_GOLD, "lives": S.STARTING_LIVES, "waves": S.TOTAL_WAVES, "spawn_interval": S.SPAWN_INTERVAL},
    "airship": {k: getattr(E.FlyingTower, k) for k in ("FLY_HEIGHT", "FLY_BOB", "PATROL_SPEED", "COLL_RADIUS", "EXPL_RADIUS", "EXPL_DAMAGE")},
}
json.dump(out, sys.stdout, separators=(",", ":"))
