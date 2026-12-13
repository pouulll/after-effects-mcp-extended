# Skills

Claude Code skills that make videos in After Effects through this MCP server. Each one teaches the agent a style or a job; `ae-motion-core` teaches all of them how to build, check and render in After Effects.

| Skill | What it does |
|---|---|
| [`ae-motion-core`](ae-motion-core/SKILL.md) | The foundation: how to build with the MCP tools, a tested expression library (springs, ballistic hops, squash and stretch, camera follow, typing, count-ups, overlap, time warp), checking frames, rendering with aerender. Every other skill loads it |
| [`ae-broadcast-graphics`](ae-broadcast-graphics/SKILL.md) | A TV graphics package: package grid and control comp, lower thirds whose box follows the text, .mogrt with Essential Graphics controls, wipes and stingers with a cut point, bugs and end cards |
| [`ae-explainer-high-energy`](ae-explainer-high-energy/SKILL.md) | A 12–20 s hype promo: beat-locked kinetic type, a shape that carries every transition, a HUD frame |
| [`ae-explainer-default`](ae-explainer-default/SKILL.md) | A clean 45–90 s product demo: the product's UI rebuilt as vector layers and filmed up close while it's used |
| [`ae-explainer-engaging`](ae-explainer-engaging/SKILL.md) | A 10–30 s one-take story: a hero element bounces through the product's workflow with real physics and a following camera |
| [`ae-motion-broll`](ae-motion-broll/SKILL.md) | Motion-graphic B-roll for a talking-head video, timed to the speaker's words, delivered as an AE project plus rendered clips |
| [`ae-sound-effects`](ae-sound-effects/SKILL.md) | A measured sound pass: cues from comp markers, beat grid checked, CC0 sounds placed, mixed to −16 LUFS (−23 LUFS EBU R128 for TV), mix brought back into AE |
| [`ae-object-separation`](ae-object-separation/SKILL.md) | Cut a subject out of footage with SAM 2 on your machine, as an AE track matte for text behind the subject, background swaps and glows |
| [`ae-remotion-bridge`](ae-remotion-bridge/SKILL.md) | Remotion motion knowledge in AE terms: `interpolate`/`Easing.bezier`/`spring` configs mapped to keyframes and expressions (checked against Remotion's maths), Sequence/TransitionSeries as precomps, transitions, staggers, text highlights, plus motion quality rules |

## Install

Copy the folders into your skills directory (personal: `~/.claude/skills/`, or per project: `.claude/skills/`):

```bash
cp -R skills/ae-* ~/.claude/skills/
```

The After Effects MCP server must be configured and the bridge panel open in After Effects. `ae-sound-effects` also installs Bart's `sound-effects` skill for its sound library (see that skill's step 0).

## Credits

The styles and methods are adapted from Bart's [motion-graphics](https://github.com/Barty-Bart/motion-graphics) skills, which render videos from HTML in a browser; these versions build them in After Effects instead. MIT licence: see [`LICENSE-motion-graphics.md`](LICENSE-motion-graphics.md). The sound-pass method is by Vox ([@Voxyz_ai](https://x.com/Voxyz_ai/status/2109358372873183564)).
