# Relay: an engaging explainer built end to end

A 12-second (at 120 BPM; 11.77 s after fitting the music's tempo) seamless loop made with the `ae-explainer-engaging` skill, as an end-to-end test of the skills and the MCP server. "Relay" is a fictional sample product.

A white ball is the knob of a **Build mode** toggle. It flicks the toggle on, hops onto a progress slider and rolls it to 100 %, falls down three notification cards that pop in as it hits them, bounces across a keyboard typing `deploy`, presses return ("Live at relay.app/demo"), and launches home in slow motion while the camera pulls out to show the whole course.

| File | What it is |
|---|---|
| `build.jsx` | Builds the whole project (World comp, stations, hero, camera, main comp, sound markers). The beat sheet is at the top |
| `expr/` | The expressions it uses, copied from `skills/ae-motion-core/reference/expressions.md` |
| `out/` | Renders and the saved project (not in git) |
| `sound/` | Sound-pass working files and the downloaded track (not in git; the track is Mixkit, never committed) |

## Rebuild

With After Effects open and the bridge panel connected:

```
evalScript { script: "var RELAY_DIR = '<path to this folder>'; $.evalFile(new File(RELAY_DIR + '/build.jsx'))" }
```

It replaces the project folder "Relay Engaging" and returns any expression errors. The fonts (Roboto) were the user's choice in the brief; the build stops if they aren't installed.

## What the test measured

- Every one of the 17 contacts lands exactly on its keyframe (0 px error); squash 1.25 × 0.8 only on real impacts.
- The slow-motion launch peaks where planned and slows about 10× at the apex.
- The loop seam matches exactly (camera follow with `loop = true`).
- Sound pass: −16.3 LUFS integrated, true peak −5.3 dBFS (stereo and mono).
- Tempo: built at 120 BPM, the track is 122.3 BPM; fitted by time-stretching the World (353 frames). Contacts then land 16–54 ms after the beat (they drifted up to ~180 ms before the fit). The remaining offset is roughly constant, so starting the music ~35 ms earlier is the next refinement.
