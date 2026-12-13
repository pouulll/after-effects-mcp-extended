---
name: ae-broadcast-graphics
description: Build a broadcast graphics package in Adobe After Effects through the After Effects MCP server - lower thirds and name supers with boxes that follow the text, .mogrt templates with Essential Graphics controls for editors, wipes, stingers and transitions with a cut point, corner bugs, end cards, and one grid and control comp for the whole package. Use for lower thirds, straps, supers, .mogrt, Essential Graphics, wipes, stingers, transitions, bugs or any TV package element made in After Effects. Load ae-motion-core first.
---

# Broadcast graphics package (After Effects)

The ae-explainer skills make one-off promos. A TV package is different: dozens of elements that
editors fill in for months, in Premiere, on air, with names you have never seen. It must look
designed and survive "Jānis Bērziņš-Ozoliņa, Valsts prezidenta kancelejas vadītāja vietniece".
The Pārslēdzam gadu lower third went through 11 variants and still shipped unresolved, so this
skill locks the system first and the details second.

Load `ae-motion-core` (build, check, render), `motion-direction` (motion language) and
`kinetic-typography` (how the type moves). Finals go through `broadcast-delivery`. Options go
through `creative-variation`. Book rules behind this (Müller-Brockmann grids, Murch eye-trace,
Chion hit points) are in `motion-direction/references/literature.md`.

## 1. The package system (before any element)

Write it in STATUS.md and build it once:
- **Grid.** 1920×1080 with graphics safe at 5 % (96 px left/right, 54 px top/bottom). One
  baseline unit (e.g. 12 px) and one column grid (e.g. 12 columns, 24 px gutter). Every element
  snaps to it. 9:16 gets its own grid with the same baseline unit.
- **Type.** The project's font (from the look rules; ask only if there are none), two or three
  sizes on a modular scale (`layoutTextStack`), case and tracking rules per role (name, title,
  strap, caption). Lining figures for numbers.
- **Colour.** Named colours (brand, accent, box, type) with hex values.
- **Motion language.** From `motion-direction` section 2: easing family, base timing unit, stagger,
  the one transition family. Every element uses it.
- **Control comp.** A comp named `PACKAGE CONTROLS` with one null holding Color Controls and
  Slider Controls (accent colour, box colour, type colour, base duration). Every element links to
  it by expression (`comp("PACKAGE CONTROLS").layer("CTRL").effect("Accent")("Color")`), so a
  rebrand is one change. When exporting a .mogrt, swap the links for Essential properties (step 4).

Lock the system after the first element is approved. Later elements reuse it; they don't reopen it.

## 2. Lower thirds and name supers

**Layout.** Left-aligned on a grid column, bottom of the text block on the graphics-safe line or
one baseline unit above it. Name over title (role), name larger. One line each; at most two lines
for the title. Never centred unless the package is centred everywhere.

**Box that follows the text.** The box width comes from the text; its height is fixed from the
font size, so names with and without diacritics (Ā, Ļ, Ņ) or descenders get the same box:
```
// Rectangle Path > Size, on the box shape layer
var L = thisComp.layer("NAME"), r = L.sourceRectAtTime(time, false);
var s = L.transform.scale[0] / 100;
var padX = 32, h = 64;                    // h fixed: never from the glyph bounds
[Math.max(r.width * s, 200) + padX * 2, h]
```
```
// Box layer > Position: left edge on the text's left edge, centred on the cap height
var L = thisComp.layer("NAME"), r = L.sourceRectAtTime(time, false);
var fs = L.text.sourceText.style.fontSize, padX = 32;
var w = thisLayer.content(1).content(1).size[0];          // group 1, rectangle 1
add(L.toComp([r.left, 0]), [w / 2 - padX, -fs * 0.35])   // add(): vector maths that works in both expression engines
```
Multiple lines: take the max width of NAME and TITLE (`Math.max(...)`). Measure at `time`, not 0,
or a type-on changes nothing.

**Motion (default, adjust to the package language).**
| Beat | Frames @25 | What |
|---|---|---|
| Box in | 10–14 | Linear Wipe Transition Completion 100 → 0 %, wipe angle set so the box grows from its left edge (check one mid frame), `expoOut`; the box keeps its centred anchor |
| Name in | 12–16, starts 3–4 f after the box | rise + fade by line (`kinetic-typography`) |
| Title in | same move, 4–6 f after the name | smaller distance, less contrast |
| Hold | ≥ 0.4 s + 0.06 s/word, and ≥ 4 s on air | an accent line or glint may move once; nothing else |
| Out | 8–10, `expoIn`, all together | faster than the in, one unit |

Sound: none. TV lower thirds are silent unless the package says otherwise.

**Checks.** Test the longest real name and title the channel uses, one short name ("Ēra"), a
name with diacritics on capitals, and two-line titles. Render each at the hold frame
(`render-frame`) and look: box padding equal on both sides, nothing outside graphics safe, text
not touching the box edge. Then `lintMotion` and `preview-motion { mode: "phases" }`.

## 3. Transitions, wipes and stingers

A transition is a cover: something fills enough of the frame that the editor can cut under it.
- **Cut point.** Decide the frame where coverage is complete (the "cover frame") and put a comp
  marker on it named `CUT`. Tell the editor the cut point in frames from the start, in the file
  name or delivery list (e.g. `Wipe01_..._cut25.mov`). For a 2 s wipe (50 f) the cover frame is
  usually 20–25.
- **Coverage.** At the cover frame the alpha must be 100 % over the whole frame. Check:
  `render-frame` at the CUT marker over a checkerboard and make sure no pixel shows through.
- **Eye-trace.** The cover leads the eye toward where the next shot's subject will be: a wipe
  that exits to the right hands the eye to the right third. Murch: rhythm and eye-trace beat a
  technically clean cut.
- **Shape of the move.** Enter fast (`expoOut` into the cover), hold the cover 2–4 f, exit with
  `expoIn` or continue through. Layers inside the wipe stagger 2–3 f so it doesn't move as a flat
  card. One sound hit at the cover frame if the package has sound.
- **Alpha.** Render RGB + Alpha straight (ProRes 4444) through `broadcast-delivery`. Wipes from
  Blender keep the same CUT frame rule.
- **Inside the cut (AE-built shows).** Scene precomps overlapping by the transition length,
  transition layers on top, as `ae-remotion-bridge` maps TransitionSeries.

## 4. .mogrt for editors

Editors in Premiere get a template with only the controls they need.
1. Build the element in its own comp named like the template (`LT Name+Title`).
2. Add controls with ExtendScript through `evalScript` (AE 15.1+ API):
   ```
   var c = <comp>; c.motionGraphicsTemplateName = "LT Name+Title";
   c.layer("NAME").property("ADBE Text Properties").property("ADBE Text Document").addToMotionGraphicsTemplateAs(c, "Name");
   c.layer("TITLE").property("ADBE Text Properties").property("ADBE Text Document").addToMotionGraphicsTemplateAs(c, "Title");
   c.layer("CTRL").effect("Accent")("ADBE Color Control-0001").addToMotionGraphicsTemplateAs(c, "Accent colour");
   c.layer("CTRL").effect("Show title")("ADBE Checkbox Control-0001").addToMotionGraphicsTemplateAs(c, "Show title");
   ```
   Check each with `prop.canAddToMotionGraphicsTemplate(c)` first; it returns false for
   properties that can't be exposed.
3. **Duration that stretches.** Mark the in and out animations as protected regions (comp
   markers covering the in and the out, with Protected Region on, set in the marker dialog if
   scripting it fails) so Premiere stretches only the hold when the editor changes the clip length.
4. **Fonts.** Text controls allow font changes only if you enable it; leave it off for a locked package.
5. Export: `c.exportAsMotionGraphicsTemplate(true, "<path>/LT_Name+Title_v003.mogrt")`.
6. Test in Premiere (or ask Paul to): long name, short name, diacritics, title off, a 10 s and a
   4 s clip. A .mogrt that fails one of these goes back.

## 5. Bugs, idents and end cards

- **Corner bug:** inside graphics safe (top right is the usual), a loop of N frames with the
  seam checked (`broadcast-delivery` loops), subtle texture only, nothing that flashes.
- **Ident / sting:** follows `motion-direction` in full (four gates, one hero moment); the logo
  lands on a frame you can name and holds ≥ 2 s.
- **End card:** grid-aligned, hold ≥ 3 s, safe for the channel's own end-credit squeeze.

## 6. Deliver the package

One AE project, one folder per element, every comp named as delivered. Per element: a ProRes
(4444 with alpha for overlays), the .mogrt if editors need one, and a list with cut points,
durations, protected regions and controls. Run `broadcast-delivery` on every file.
