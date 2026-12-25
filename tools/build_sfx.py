#!/usr/bin/env python3
"""
Build the game's recorded sound effects from two free sample libraries:

  * Oculus Audio Pack 01 by Oculus VR, LLC (CC BY 4.0), from Meta's Meta-open-sound repository
    (corpora/oculus-audio-pack/ogg)
  * VCSL, the Versilian Community Sample Library by Versilian Studios (CC0 1.0)

Each sound gets several takes ("variants"); the game picks a different one each time and
nudges its pitch and level a little, so repeats never sound exactly alike. Every take is
trimmed, faded, softened (low-passed), mixed down to mono and peak-normalised, then saved as
16-bit 22.05 kHz WAV (the game's master filter cuts above 6 kHz anyway).

Writes public/sfx/*.wav, public/sfx/CREDITS.md and src/audio/samples.ts.

    git clone --filter=blob:none https://github.com/facebookincubator/Meta-open-sound.git meta
    git clone --filter=blob:none https://github.com/sgossner/VCSL.git vcsl
    python3 tools/build_sfx.py --meta meta --vcsl vcsl
"""
import argparse
import json
import os
import re
import subprocess
import sys

OAP = "corpora/oculus-audio-pack/ogg/"
VC = {
    "slap": "Idiophones/Struck Idiophones/Slapstick/",
    "snare": "Membranophones/Struck Membranophones/Snare Drum, Modern 1/",
    "bd1": "Membranophones/Struck Membranophones/Bass Drum 1/",
    "bd2": "Membranophones/Struck Membranophones/Bass Drum 2/",
    "timp": "Membranophones/Struck Membranophones/Timpani 1/Hit/",
    "tom": "Membranophones/Struck Membranophones/Tom 1/Mallet/",
}


def o(name, gain=0.0, delay=0.0):
    return ("meta", OAP + name + ".ogg", gain, delay)


def v(kind, name, gain=0.0, delay=0.0):
    return ("vcsl", VC[kind] + name + ".wav", gain, delay)


# sound -> settings. takes: list of layer lists (each layer: source, path, gain dB, delay s).
# len: longest take in seconds (faded out at the end); lp: low-pass in Hz;
# rate: playback-rate range (pitch); gain: level in the game; extra: another sound layered now and then.
SPEC = {
    # tower shots: soft and short, they repeat a lot
    "shotMg": dict(takes=[[v("snare", f"Snare2_HitNS_v{vv}_rr{r}_Mid")] for vv in (2, 4) for r in (1, 2)] + [[v("snare", f"Snare2_taps_v4_rr{r}_Mid")] for r in (1, 2)],
                   len=0.16, lp=2400, rate=(0.9, 1.15), gain=0.09, extra=("casing", 0.2)),
    "casing": dict(takes=[[o(f"BLLTShel_ShellCasingGrass_OS_0{i}")] for i in (1, 2, 3)], len=0.45, lp=5000, rate=(0.9, 1.1), gain=0.1),
    "shotArrow": dict(takes=[[o(f"SWSH_Swoosh_OS_0{i}")] for i in range(1, 7)], len=0.3, lp=5500, rate=(1.3, 1.6), gain=0.065),
    "shotBolt": dict(takes=[[o(f"DOORHdwr_{d}Lock_OS_01"), o(f"SWSH_Swoosh_OS_0{i}", -4, 0.03)] for d, i in (("FrontDoor", 1), ("OfficeDoor", 3), ("GlassDoor", 5), ("SlidingDoor", 6))],
                     len=0.35, lp=5000, rate=(0.95, 1.15), gain=0.063),
    "shotRifle": dict(takes=[[v("slap", n)] for n in ("slapstick_quiet_rr1", "slapstick_quiet_rr2", "slapstick_rr1", "slapstick_rr2", "slapstick_rr3")],
                      len=0.3, lp=3200, rate=(0.85, 1.05), gain=0.125),
    "shotCannon": dict(takes=[[v("bd1", f"BDrumNew_hit_v{vv}_rr{r}_Sum")] for vv in (5, 7) for r in (1, 2)] + [[v("bd2", n)] for n in ("bassdrum_hit_f", "bassdrum_hit_ff")],
                       len=0.9, lp=1600, rate=(0.85, 1.0), gain=0.198),
    "shotAirship": dict(takes=[[v("tom", f"TomH_HitM_v{vv}_rr{r}_Mid")] for vv in (3, 4) for r in (1, 2)], len=0.3, lp=2600, rate=(0.95, 1.15), gain=0.104),
    # hits and blasts
    "hit": dict(takes=[[o(f"FGHTImpt_PunchRegular_OS_0{i}")] for i in range(1, 7)], len=0.25, lp=2800, rate=(0.95, 1.2), gain=0.104),
    "boom": dict(takes=[[v("timp", f"Timpani{t}_Hit_v4_rr{r}_Sum"), v("bd2", "bassdrum_hit_f", -6)] for t in (1, 2) for r in (1, 2)],
                 len=1.1, lp=1400, rate=(0.8, 1.0), gain=0.205),
    "pop": dict(takes=[[o(f"CREAHmn_{w}Hurt_OS_0{i}")] for w in ("Troll", "Ogre") for i in (1, 2, 3)], len=0.6, lp=4500, rate=(1.3, 1.6), gain=0.07),
    "bomberBlast": dict(takes=[[o(f"DSGNImpt_ImpactCreepyReverb_OS_0{i}"), v("bd2", "bassdrum_hit_ff", -4)] for i in (1, 2, 3)],
                        len=1.4, lp=1800, rate=(0.9, 1.05), gain=0.162),
    "laser": dict(takes=[[o(f"MAGSpel_MagicSpell_OS_0{i}")] for i in (1, 2)], len=0.8, lp=5000, rate=(1.1, 1.35), gain=0.065),
    "towerLost": dict(takes=[[v("bd2", f"bassdrum_hit_mf{1 + i % 2}"), o(f"METLImpt_MetalObjDrop_OS_0{i}", -3, 0.05)] for i in (1, 2, 3, 4)],
                      len=1.0, lp=3000, rate=(0.85, 1.0), gain=0.174),
    "airshipBoom": dict(takes=[[o(f"DSGNImpt_ImpactCreepyReverb_OS_0{i}"), o(f"METLImpt_MetalHitSurface_OS_0{i}", -5, 0.04)] for i in (1, 2, 3)],
                        len=1.5, lp=2200, rate=(0.85, 1.0), gain=0.183),
    "airshipClone": dict(takes=[[o("UIMisc_BelltreeUp_OS_01")]], len=1.3, lp=6000, rate=(0.94, 1.08), gain=0.068),
    "leak": dict(takes=[[o(f"CREAHmn_TrollLaugh_OS_0{i}")] for i in (1, 2, 3)], len=1.2, lp=4500, rate=(1.25, 1.45), gain=0.104),
    # building and screens
    "build": dict(takes=[[o("UIClick_WoodConfirm_OS_01", -3), o(f"FEETHmn_ShoeDirtLand_OS_0{i}", 0, 0.02)] for i in (1, 2)] + [[o(f"FEETHmn_ShoeWoodLand_OS_0{i}"), o("UIClick_WoodConfirm_OS_01", -5, 0.03)] for i in (1, 2)],
                  len=0.6, lp=5000, rate=(0.92, 1.08), gain=0.142),
    "nope": dict(takes=[[o("UIAlert_WoodError_OS_01")]], len=0.45, lp=5000, rate=(0.95, 1.05), gain=0.1),
    "select": dict(takes=[[o("UIClick_WoodOpen_OS_01")], [o("UIClick_WoodBack_OS_01")]], len=0.4, lp=5500, rate=(0.95, 1.1), gain=0.127),
    "waveStart": dict(takes=[[o("MUSCStngr_MarchingSnare_OS_01")], [v("snare", "Snare2_rollSN_v4_rr1_Mid"), v("bd2", "bassdrum_hit_mf1", -4, 1.1)]], len=2.4, lp=5000, rate=(0.98, 1.02), gain=0.135),
    "waveClear": dict(takes=[[o(f"UIAlert_MusicTone_OS_0{i}")] for i in range(1, 6)], len=1.8, lp=6000, rate=(0.99, 1.01), gain=0.14),
    "pause": dict(takes=[[o("OBJBook_BookClose_OS_01")]], len=0.5, lp=5000, rate=(0.95, 1.05), gain=0.172),
    "unpause": dict(takes=[[o(f"OBJBook_BookOpen_OS_0{i}")] for i in (1, 2)], len=0.8, lp=5000, rate=(0.95, 1.05), gain=0.05),
    "gameover": dict(takes=[[o("MUSCStngr_LossMallet_OS_01")], [o("MUSCStngr_LossPiano_OS_01")]], len=3.9, lp=6000, rate=(1.0, 1.0), gain=0.14),
    "victory": dict(takes=[[o(f"MUSCStngr_VictoryOrchestral_OS_0{i}")] for i in (1, 2, 3)], len=2.9, lp=6000, rate=(1.0, 1.0), gain=0.161),
}

RATE = 22050
FADE = 0.06


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"failed: {' '.join(cmd)}\n{r.stderr[-2000:]}")
    return r.stderr


def build_take(roots, layers, length, lp, out):
    cmd = ["ffmpeg", "-v", "error", "-y"]
    for src, path, _, _ in layers:
        cmd += ["-i", os.path.join(roots[src], path)]
    parts = []
    for i, (_, _, gain, delay) in enumerate(layers):
        ms = int(delay * 1000)
        parts.append(
            f"[{i}:a]aformat=sample_fmts=fltp:channel_layouts=mono,aresample={RATE},"
            f"silenceremove=start_periods=1:start_threshold=-48dB,adelay={ms},volume={gain}dB[l{i}]"
        )
    mix = "".join(f"[l{i}]" for i in range(len(layers)))
    parts.append(
        f"{mix}amix=inputs={len(layers)}:normalize=0:duration=longest,"
        f"atrim=0:{length},afade=t=in:d=0.004,afade=t=out:st={max(0, length - FADE)}:d={FADE},"
        f"lowpass=f={lp},highpass=f=40[m]"
    )
    tmp = out + ".tmp.wav"
    run(cmd + ["-filter_complex", ";".join(parts), "-map", "[m]", "-ac", "1", "-ar", str(RATE), tmp])
    # peak-normalise to -3 dBFS so the game's gain alone sets each sound's level
    stats = run(["ffmpeg", "-hide_banner", "-i", tmp, "-af", "volumedetect", "-f", "null", "-"])
    peak = float(re.search(r"max_volume: (-?[\d.]+) dB", stats).group(1))
    run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-af", f"volume={-3 - peak}dB", "-c:a", "pcm_s16le", out])
    os.remove(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--meta", required=True)
    ap.add_argument("--vcsl", required=True)
    a = ap.parse_args()
    roots = {"meta": a.meta, "vcsl": a.vcsl}
    commit = {k: subprocess.run(["git", "-C", p, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() for k, p in roots.items()}
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    outdir = os.path.join(here, "public", "sfx")
    os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):
        if f.endswith(".wav"):
            os.remove(os.path.join(outdir, f))
    manifest = {}
    credits = {"meta": set(), "vcsl": set()}
    for name, s in SPEC.items():
        files = []
        for i, layers in enumerate(s["takes"]):
            fn = f"{name}_{i + 1}.wav"
            build_take(roots, layers, s["len"], s["lp"], os.path.join(outdir, fn))
            files.append(fn)
            for src, path, _, _ in layers:
                credits[src].add(path)
        entry = {"files": files, "gain": s["gain"], "rate": list(s["rate"])}
        if "extra" in s:
            entry["extra"] = {"key": s["extra"][0], "chance": s["extra"][1]}
        manifest[name] = entry
        print(f"{name}: {len(files)} takes")

    ts = [
        "// Generated by tools/build_sfx.py: do not edit by hand.",
        "/** Recorded sounds: the takes of each sound (in public/sfx), its level and its pitch range. */",
        "export interface SampleSpec {",
        "  files: string[];",
        "  gain: number;",
        "  rate: [number, number];",
        "  extra?: { key: string; chance: number };",
        "}",
        "",
        f"export const SAMPLES: Record<string, SampleSpec> = {json.dumps(manifest, indent=2)};",
        "",
    ]
    with open(os.path.join(here, "src", "audio", "samples.ts"), "w") as f:
        f.write("\n".join(ts))

    md = [
        "# Sound credits",
        "",
        "The sound effects in this folder were made by trimming, mixing, filtering, re-pitching and",
        "re-encoding recordings from two free libraries (see tools/build_sfx.py for exactly how):",
        "",
        '- **"Oculus Audio Pack 01" by Oculus VR, LLC** (https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/),',
        "  licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), as published in Meta's",
        f"  Meta-open-sound repository (https://github.com/facebookincubator/Meta-open-sound, commit {commit['meta'][:12]}).",
        "  The files used have been changed as described above.",
        "- **VCSL, the Versilian Community Sample Library** by Versilian Studios",
        f"  (https://github.com/sgossner/VCSL, commit {commit['vcsl'][:12]}), dedicated to the public domain under CC0 1.0.",
        "",
        "## Source files",
        "",
        "Oculus Audio Pack 01 (CC BY 4.0):",
        "",
    ]
    md += [f"- {os.path.basename(p)}" for p in sorted(credits["meta"])]
    md += ["", "VCSL (CC0 1.0):", ""]
    md += [f"- {p}" for p in sorted(credits["vcsl"])]
    with open(os.path.join(outdir, "CREDITS.md"), "w") as f:
        f.write("\n".join(md) + "\n")


if __name__ == "__main__":
    main()
