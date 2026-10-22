#!/usr/bin/env python3
"""audio_tools.py — rhythm-side analysis for the AE MCP creative pack.

  analyze <audio.(wav|mp3|...)> [--fps 50] [--bands 3]

Outputs JSON: per-frame amplitude envelope (0-1), per-band envelopes
(bass/mid/high by default), onset times, and estimated BPM. Feed the arrays
into the bridge's applyValueCurve, and onsets/BPM into setMarker/bpmMarkers.

Requires numpy; uses ffmpeg to decode non-WAV input to mono 22050 Hz.
"""
import sys, json, subprocess, tempfile, wave, os, math

import numpy as np


def load_audio(path, sr=22050):
    if not path.lower().endswith(".wav"):
        tmp = tempfile.mktemp(suffix=".wav")
        subprocess.run(["ffmpeg", "-y", "-i", path, "-ac", "1", "-ar", str(sr), tmp],
                       check=True, capture_output=True)
        path = tmp
    with wave.open(path, "rb") as w:
        sr = w.getframerate()
        n = w.getnframes()
        raw = w.readframes(n)
        width = w.getsampwidth()
        ch = w.getnchannels()
    dtype = {1: np.int8, 2: np.int16, 4: np.int32}[width]
    x = np.frombuffer(raw, dtype=dtype).astype(np.float64)
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    x /= max(1, np.abs(x).max())
    return x, sr


def envelopes(x, sr, fps, band_edges):
    hop = int(sr / fps)
    win = hop * 2
    n_frames = max(1, (len(x) - win) // hop)
    freqs = np.fft.rfftfreq(win, 1 / sr)
    band_env = [[] for _ in band_edges]
    amp_env = []
    flux = []
    prev_mag = None
    for i in range(n_frames):
        seg = x[i * hop: i * hop + win] * np.hanning(win)
        mag = np.abs(np.fft.rfft(seg))
        amp_env.append(float(np.sqrt((seg ** 2).mean())))
        for b, (lo, hi) in enumerate(band_edges):
            sel = (freqs >= lo) & (freqs < hi)
            band_env[b].append(float(mag[sel].mean()) if sel.any() else 0.0)
        if prev_mag is not None:
            d = mag - prev_mag
            flux.append(float(np.clip(d, 0, None).sum()))
        else:
            flux.append(0.0)
        prev_mag = mag
    def norm(e):
        e = np.array(e)
        m = e.max()
        return (e / m if m > 0 else e).round(4).tolist()
    return norm(amp_env), [norm(b) for b in band_env], np.array(flux)


def detect_onsets(flux, fps, sensitivity=1.5):
    if flux.max() > 0:
        flux = flux / flux.max()
    win = int(fps * 0.35) or 1
    onsets = []
    last = -1
    for i in range(1, len(flux) - 1):
        lo = max(0, i - win)
        local = flux[lo:i + win].mean()
        if flux[i] > local * sensitivity and flux[i] > flux[i - 1] and flux[i] >= flux[i + 1]:
            if last < 0 or (i - last) > fps * 0.12:
                onsets.append(round(i / fps, 3))
                last = i
    return onsets


def estimate_bpm(onsets):
    if len(onsets) < 4:
        return None
    iois = [b - a for a, b in zip(onsets, onsets[1:]) if 0.2 < (b - a) < 2.0]
    if not iois:
        return None
    med = sorted(iois)[len(iois) // 2]
    bpm = 60.0 / med
    while bpm < 70: bpm *= 2
    while bpm > 180: bpm /= 2
    return round(bpm, 1)


def main():
    path = sys.argv[1]
    fps = 50.0
    bands = 3
    for i, a in enumerate(sys.argv):
        if a == "--fps": fps = float(sys.argv[i + 1])
        if a == "--bands": bands = int(sys.argv[i + 1])
    x, sr = load_audio(path)
    edges = {3: [(20, 200), (200, 2000), (2000, 10000)],
             4: [(20, 120), (120, 500), (500, 3000), (3000, 12000)]}.get(bands)
    amp, band_env, flux = envelopes(x, sr, fps, edges)
    onsets = detect_onsets(flux, fps)
    print(json.dumps({
        "status": "success",
        "fps": fps,
        "duration": round(len(x) / sr, 3),
        "frames": len(amp),
        "bpmEstimate": estimate_bpm(onsets),
        "onsets": onsets,
        "amplitude": amp,
        "bands": {name: env for name, env in
                  zip(["bass", "mid", "high", "air"][:len(band_env)], band_env)},
    }))


if __name__ == "__main__":
    main()
