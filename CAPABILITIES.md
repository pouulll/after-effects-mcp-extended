# After Effects MCP — Complete Capability Reference

Everything the server/bridge can do as of this build. Most functionality runs through the `run-script` tool (script name + JSON parameters); commands execute synchronously over a localhost TCP socket to the bridge panel and results return directly from the same call.

Targeting conventions used throughout: comps accept `compName`, `compId`, or `compIndex` (falling back to the active comp); layers accept `layerIndex` or `layerName`; project items accept `itemId` or `itemName`. Prefer ids — they're immune to renames and invisible characters in names. All mutating scripts are wrapped in undo groups, so every action is a single Cmd+Z in AE.

## Dedicated MCP tools

| Tool | Purpose |
|------|---------|
| `run-script` | Run any allowlisted script below; executes over the socket and returns the result |
| `bridge-status` | Health check: `connected` / `busy` / `disconnected`, AE version, round-trip latency, hub/follower role |
| `render-frame` | Render one frame and return it as an inline PNG image |
| `preview-motion` | Render frames across a time range (evenly, or at each move's anticipation / fastest / overshoot / settle frames) and return ONE contact-sheet image plus a value/speed graph of the animated properties |
| `review-video` | Contact sheet of a video file on disk: a finished render, or a reference clip. With `compName`, the clip and the comp side by side at the same moments (`compStart` lines them up); `loop: true` compares the step from last frame to first with the steps around it (`seamless` / `jump` / `held frame`). Needs ffmpeg (`AE_FFMPEG_DIR` if it isn't in a usual folder) |
| `start-render` | Render the render queue in the background with aerender; returns a job id |
| `render-status` / `cancel-render` | Follow or stop a background render job |
| `get-help` | Usage guide and script list |
| `create-composition` | Create a comp (also available as the `createComposition` script) |

## Project inspection

- `getProjectInfo` — project name/path, item counts, bit depth, active comp metadata
- `listCompositions` — all comps with id, size, duration, frame rate, layer count
- `listProjectItems` — every item (comps, footage, solids, folders) with ids and parent folders; filter by `type`
- `listFootage` — footage sources with frame rates, still/file flags
- `getLayerInfo` — layers of the active comp (name, index, position, timing, 3D, lock state)
- `getLayerBounds` — comp-space bounding box of any layer (parenting/rotation/scale-proof): axis-aligned `bounds`, `center`, the four transformed `compCorners`, and raw `sourceRect`; optional `time` and `includeExtents`

## Compositions

- `createComposition` — name, size, pixel aspect, duration, frame rate, background color
- `duplicateComposition` — shallow duplicate, optional rename and filing into a project folder
- `setCompositionProperties` — duration, frame rate, dimensions, and work area (`workAreaStart`, `workAreaDuration`, or `workAreaEnd`, in seconds)

## Footage & sources

- `importFootage` — import single files, batches (`paths`), or image sequences (`sequence`, `forceAlphabetical`); optionally file into a project folder (created if missing)
- `addFootageToComp` — drop any project item into a comp as a layer, with position, scale, start time, duration, layer name, top/bottom placement
- `setLayerSource` — swap one layer's source to another project item or straight from a file path (auto-imports); only that layer changes; `fixExpressions` supported
- `replaceFootageFile` — repoint a footage item at a different file or sequence on disk; every comp using it updates; optional rename
- `conformFootageFrameRate` — set Interpret Footage frame rate across sources, filterable by current rate or ids

## Layer creation

- `createTextLayer` — text, font, size, color, position, alignment, timing
- `createShapeLayer` — rectangle, ellipse, polygon, star; fill, stroke, size, points, timing
- `createSolidLayer` — solids and adjustment layers, any size/color
- `createCamera` — one- or two-node cameras with zoom, position, point of interest

## Layer management

- `setLayerProperties` — position, scale, rotation (2D/3D-aware), opacity, timing, enabled, blend mode (17 modes), track matte type, 3D flag; on text layers also text content, font, size, fill color
- `batchSetLayerProperties` — the same across many layers in one call
- `duplicateLayer` / `deleteLayer` — by index or name, optional rename
- `setLayerMask` — create or modify masks from point paths or rect shorthand; modes (add/subtract/intersect/lighten/darken/difference/none), feather, opacity, expansion, naming

## Animation

- `setLayerKeyframe` — keyframe any transform, effect, or text property at a given time
- `setLayerExpression` — set or remove expressions on transform, effect (including effect sub-properties), or text properties

## Effects

- `applyEffect` — by display name, match name (reliable), or `.ffx` preset file; with initial parameter values
- `applyEffectTemplate` — one-call presets: `gaussian-blur`, `directional-blur`, `color-balance`, `brightness-contrast`, `curves`, `glow`, `drop-shadow`, plus chains `cinematic-look` and `text-pop`, all customizable
- `bridgeTestEffects` — sanity-check effect application

## Easing

- `applyEasing` — shape the motion between existing keyframes. `curve`: a name (`expoOut`, `expoIn`, `expoInOut`, `inOut`, `easeInOut`, `cubicOut`, `quartOut`, `backOut`, `backIn`, `backInOut`, `ease`, `easeIn`, `easeOut`, `linear`) or `[x1, y1, x2, y2]` (CSS / Remotion `Easing.bezier`); or `spring: { stiffness, damping, mass }` (Remotion config) or `{ w, z }`, with `springMode: "fit"` (default, Remotion `Easing.spring`: each keyframe gap eased) or `"physical"` (Remotion `spring()`: each key a target, reached from its time). `method: "auto"` uses native temporal eases (editable in the Graph Editor) when the curve allows and an exact expression otherwise (overshoot, springs, `perceptual: true` for Scale). `targets: [{layerName, path}]` applies one curve to many properties; `fromKey`/`toKey` limit native eases to some segments. Refuses to overwrite an existing expression unless `replaceExpression: true`. Curves match Remotion 4 to within 1e-5

## Checkpoints

- `checkpoint { label?, save? }` — saves the project and copies the .aep to `<project>_checkpoints/<project>__<YYYYMMDD-HHMMSS>__<label>.aep` next to it
- `listCheckpoints` — newest first
- `revertToCheckpoint { name | index }` — saves a `pre-revert` checkpoint, closes the project, puts the checkpoint's content back at the project's own path and reopens it (footage paths stay valid)

## Build dry run

- `buildComposition { ..., dryRun: true }` — validates the spec without touching the project or opening an undo group: comp settings, layer types, unique names, fonts installed (PostScript names), effects installed, key times inside the comp, parents and `layer("…")` references in expressions resolvable. Returns `valid`, `errors`, `warnings` and a plan summary

## Motion quality

- `listAnimatedProperties` — animated properties of a comp (transform first, then effects, text animators, shape and mask properties), with key counts and expression flags; `max`, `layerNames`
- `lintMotion` — measures every transform move from sampled values (expressions included) and flags what makes animation feel flat: `constantSpeed` (linear, no acceleration), `simultaneousStart` (3+ layers start on one frame), `uniformTiming` (every move the same length), `noOvershoot`, `staticBackground` / `backgroundStops` (full-frame bottom layers that never move or stop for `backgroundIdleSeconds`), `shortTextHold` (text not held 0.4 s + 0.06 s per word), `popOn` (info: a layer enters mid-comp fully visible with no entrance move), `tooFast`, `missingMotionBlur`. Returns issues with fixes plus a move list (frames, peak-to-mean speed, overshoot). Options: `start`, `end`, `range: "workArea"`, `layerNames`, `maxSamples` (400), `minMoveFrames` (4), `backgroundIdleSeconds` (1.5), `staggerMinLayers` (3)

## Delivery checks

All read-only.

- `lintLayout` — measures text layers while they hold: `clipped`, `outsideSafeArea` (default 5%, EBU R95 graphics safe), `smallText` (`minTextPx`, default 2.2% of the comp height), `textOverlap` (only layers on screen together), and the near misses `almostCentred` / `almostAligned` (`alignTolerance`, 6 px). Options `times`, `layerNames`, `safeArea`
- `checkLoop` — compares every animated property one frame after the end with the start, and the speed on both sides: `valueJump`, `speedJump` (the loop hitches), `layerPops`. Whole turns count as closed, precomps are followed. `seamless` is `true`, `false` or `"unproven"`, with `unchecked` naming what keyframes can't prove (video footage, time remap, particle effects)
- `preflightDelivery { target: "mogrt" | "render" }` — walks nested comps: missing or temporary footage, `.mov`/`.mxf` inside a .mogrt, missing and non-embedded fonts, third-party effects, expression errors, exposed controls, template name, protected regions. Lists all fonts and footage. It reads file names, not codecs, so check an `.mp4` with ffprobe
- `addProtectedRegion { start, end }` — comp marker that Premiere never stretches

## Newer After Effects features

Each says which version it needs when the running one is too old.

- `styleTextRange { ranges: [{ match, occurrence? } | { start, end }, …styles] }` — different font, size, colour, tracking, baseline shift or stroke for parts of one text layer (24.3+)
- `listFontAxes { layerName } | { query }`, `animateFontAxis { axis, from, to, start, duration, mode }` — variable fonts (26.0+). `mode: "layer"` keys the axis for the whole text, `"characters"` sweeps it through the letters. Values are checked against the font's range; the returned `keyedPath` goes straight into `applyEasing`
- `createParametricMesh { type, options, bevel }` — cube, sphere, plane, torus, cone, cylinder (26.3+, Advanced 3D renderer)
- `setTrackMatte { layerName, matteLayer, type, hideMatte } | { remove: true }` — any layer as the matte, not only the one above (23+)

## Project organization

- `moveItemsToFolder` — move any existing items (single or batch, by id or name) into a folder (created if missing), to another folder by id, or back to root; guards against folder-into-own-subtree moves
- Folder filing also available inline via `folderName` on `importFootage` and `duplicateComposition`

## Render queue

- `addToRenderQueue` — queue any comp with: Render Settings template, Output Module template, output file path, time span (`workArea`, `fullComp`, or custom `{start, duration}`), plus granular `renderSettings`/`outputSettings` key-value overrides; response lists all templates available on the system. Without `outputModuleTemplate`, a template matching the `outputPath` extension is picked (`.mp4` → H.264, `.mov` → lossless/ProRes with alpha, `.png` → PNG sequence) and reported as `autoOutputModuleTemplate`; a warning names any extension the module swapped. `listRenderQueue` lists templates even when the queue is empty
- `listRenderQueue` — items with status, time spans, output modules/paths, AME availability
- `removeRenderQueueItem` — by index
- `startRender` — render everything queued or a subset (`itemIndices`) in the background with aerender (same as the `start-render` tool; renders the saved project file, `saveProject: true` saves first). `inProcess: true` renders inside AE instead (blocks the UI and bridge until done, server waits up to 5 minutes); `queueInAME: true` hands the queue to Adobe Media Encoder

## Text layout

All of these measure real on-screen bounds (parenting, scale and rotation included). Targets: `to: "comp" | "box" | "layer" | "selection"`, `box {left, top, width, height}`, `targetLayer`, `safeArea: "title" | "action"`, `margin`. Layers: `layerIndices` / `layerNames` / `layerIndex` / `layerName`, or the current selection.

- `alignLayers` — `horizontal: left|center|right`, `vertical: top|middle|bottom`; `asGroup` aligns the layers as one block
- `distributeLayers` — even spacing along `axis`, between the outer layers or across a target box; or a fixed `gap`
- `setAnchorPoint` — move the anchor to `center`, a corner or an edge midpoint (or `point`) without moving the layer (2D layers)
- `fitTextToBox` — largest font size that fits (`mode: fit|shrink|width|height`, `minFontSize`, `maxFontSize`), then aligns inside the box. Manual leading scales with the size
- `layoutTextStack` — modular type scale (`ratio`, `levels`, `baseFontSize`, `gap` in em), stacked and scaled to fit (`fill: true` also grows). Non-text layers are stacked at their size
- `warpText` — `style: arc|arcLower|arcUpper|arch|bulge|shellLower|shellUpper|flag|wave|fish|rise|fisheye|inflate|twist|squeeze`, `bend`, distortions, `axis`. Wraps the text in a precomp fitted to it so the warp follows the text; calling again updates it; `remove: true` deletes the warp
- `textOnPath` — `shape: arc|circle|wave|points`, `side: top|bottom`, `radius` or `span`, `center`, `amplitude`/`wavelength`, `points`, `perpendicular`, `forceAlignment`, margins, `keep: center|top|bottom|none`; `remove: true` detaches it

## Bridge & infrastructure

- Dockable panel (Window > mcp-bridge-auto.jsx) with floating-window fallback, live status and capped command log
- Panel polls every 40–120 ms; results matched to commands by unique id; `run-script` returns output directly
- Multi-session: the first MCP server is the bridge hub, later ones forward through it, and one takes over if the hub exits
- Commands carry deadlines: anything that can't reach AE in time is dropped and never runs later
- All results are structured JSON with timestamps and executed-command echo
- Panel connects out to the server over localhost TCP (ports 8790–8794); `~/Documents/ae-mcp-bridge/` holds `port.json`, the synced command pack and temporary preview frames
- The panel reports its version (`MCP_BRIDGE_VERSION`); `bridge-status` warns when the open panel is older than the server's. `npm run install-bridge` installs it for every After Effects version found (macOS: each version's per-user `Scripts/ScriptUI Panels`, no admin; `--app-folder` for the app folder) and reports stale copies
- Safety switches: `AE_MCP_READONLY=1` (inspection, previews, lint, delivery checks and dry runs only) and `AE_MCP_DISABLE_EVAL=1` (no `evalScript` / `executeMenuCommand`)

## Known limitations

- On AE 26.5, reading or setting a paragraph text box's size (`boxTextSize`) can throw; text fitting measures glyph bounds instead
- `render-frame` output is transparent where no layer covers the frame
- Codec-specific dialogs (e.g. H.264 bitrate UIs) aren't scriptable — use saved Output Module templates or AME handoff
- `duplicateComposition` is shallow: nested comp layers still reference the originals (use `setLayerSource` to swap per duplicate)
- One command runs in AE at a time (commands from several sessions are queued by the hub); `startRender` with `inProcess: true` freezes AE and the bridge for the duration
