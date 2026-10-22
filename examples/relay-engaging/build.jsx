// build.jsx — builds the "Relay" engaging explainer (ae-explainer-engaging skill, end-to-end test).
// Run through the MCP:  evalScript { script: "var RELAY_DIR = '<this folder>'; $.evalFile(new File(RELAY_DIR + '/build.jsx'))" }
// Rebuilding replaces the previous build (everything in the project folder "Relay Engaging").
//
// Beat sheet (120 BPM, beat = 0.5 s, 12 s seamless loop; every contact is on a beat)
//   0.0  hero lands home, it is the knob of the "Build mode" toggle      sfx impact
//   0.5  knob slides right -> 1.0 toggle on (track fills blue)           sfx click
//   1.0  hop -> 2.0 lands on the progress slider                         sfx pop
//   2.0  rolls to 100 % -> 3.5 (tooltip counts up)                       sfx tick (roll)
//   3.5  falls off the end -> 4.0 / 4.5 / 5.0 bounces down 3 cards       sfx pop x3
//   5.0  falls -> 6.0 keyboard; 6.0–8.5 types d-e-p-l-o-y key to key     sfx click x6
//   9.0  presses return, toast "Live at relay.app/demo"                  sfx click + ding
//   9.5  launch (slow motion) while the camera reveals the whole course  sfx whoosh
//  10.6  stations reset in reverse behind it
//  10.9  camera dives home                                               sfx whoosh
//  12.0  = 0.0 lands home (seam)
(function () {
    var DIR = RELAY_DIR;
    var errors = [];
    function readFile(p) { var f = new File(DIR + "/" + p); f.encoding = "UTF-8"; if (!f.open("r")) { throw new Error("Cannot read " + p); } var s = f.read(); f.close(); return s; }
    var EX = { spring: readFile("expr/spring.js"), squash: readFile("expr/squash.js"), hop: readFile("expr/hero-position.js"), cam: readFile("expr/cam-follow.js") };
    function springExpr(w, z) { return EX.spring.replace("var w = 14, z = 0.82;", "var w = " + w + ", z = " + z + ";"); }
    function setExpr(prop, src, label) { prop.expression = src; if (prop.expressionError) { errors.push(label + ": " + prop.expressionError); } }
    // Expressions that read layers built later (the hero) are applied at the end, or AE disables them
    var deferred = [];
    function later(prop, src, label) { deferred.push([prop, src, label]); }
    function hex(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }

    var C = {
        canvas: hex("#0C0C0E"), dot: hex("#232327"), s1: hex("#1C1C1F"), s2: hex("#2C2C2E"), s3: hex("#3A3A3C"),
        text: hex("#F2F2F7"), sec: hex("#8E8E93"), accent: hex("#0A84FF"), white: [1, 1, 1], green: hex("#30D158")
    };
    // Fonts chosen by the user in the brief: Roboto throughout (input too)
    var F = { reg: "Roboto-Regular", med: "Roboto-Medium", bold: "Roboto-Bold", mono: "Roboto-Regular" };
    for (var fk in F) { if (F.hasOwnProperty(fk) && app.fonts.getFontsByPostScriptName(F[fk]).length === 0) { throw new Error("Font not installed: " + F[fk]); } }
    var FPS = 30, DUR = 12;
    // Tempo fit: the World is authored on a 120 BPM grid (beat 0.5 s). The chosen track measures
    // 122.3 BPM, so the main comp plays the World slightly faster: 353 frames instead of 360
    // (= 122.38 BPM, a whole number of frames so the loop stays seamless).
    var TEMPO = 353 / 360;   // main-comp time per World second
    var HOLD = KeyframeInterpolationType.HOLD;

    // ---- project folder (rebuild = replace) ----
    var FOLDER = "Relay Engaging";
    for (var i = app.project.numItems; i >= 1; i--) {
        var it = app.project.item(i);
        if (it instanceof FolderItem && it.name === FOLDER) {
            for (var j = it.numItems; j >= 1; j--) { it.item(j).remove(); }
            it.remove();
        }
    }
    var folder = app.project.items.addFolder(FOLDER);
    function comp(name, w, h, bg) { var c = app.project.items.addComp(name, w, h, 1, DUR, FPS); c.parentFolder = folder; c.bgColor = bg || C.canvas; return c; }

    // ---- helpers ----
    function tr(L) { return L.property("ADBE Transform Group"); }
    function contents(L) { return L.property("ADBE Root Vectors Group"); }
    function group(L) { return contents(L).addProperty("ADBE Vector Group"); }
    function paint(grp, fill, stroke, sw) {
        var v = grp.property("ADBE Vectors Group");
        if (fill) { v.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(fill); }
        if (stroke) { var s = v.addProperty("ADBE Vector Graphic - Stroke"); s.property("ADBE Vector Stroke Color").setValue(stroke); s.property("ADBE Vector Stroke Width").setValue(sw || 2); }
    }
    function rect(L, size, radius, fill, stroke, sw, pos) {
        var g = group(L), r = g.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Rect");
        r.property("ADBE Vector Rect Size").setValue(size);
        r.property("ADBE Vector Rect Roundness").setValue(radius);
        if (pos) { r.property("ADBE Vector Rect Position").setValue(pos); }
        paint(g, fill, stroke, sw);
        return g;
    }
    function ellipse(L, size, fill, stroke, sw, pos) {
        var g = group(L), e = g.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Ellipse");
        e.property("ADBE Vector Ellipse Size").setValue(size);
        if (pos) { e.property("ADBE Vector Ellipse Position").setValue(pos); }
        paint(g, fill, stroke, sw);
        return g;
    }
    function shape(c, name, pos) { var L = c.layers.addShape(); L.name = name; tr(L).property("ADBE Position").setValue(pos); return L; }
    function text(c, name, str, font, size, color, pos, just, tracking) {
        var L = c.layers.addText(str); L.name = name;
        var p = L.property("ADBE Text Properties").property("ADBE Text Document"), d = p.value;
        try { d.resetCharStyle(); d.resetParagraphStyle(); } catch (e) {}
        d.font = font; d.fontSize = size; d.fillColor = color; d.applyFill = true; d.applyStroke = false;
        d.tracking = tracking || 0; d.justification = just || ParagraphJustification.LEFT_JUSTIFY;
        p.setValue(d);
        tr(L).property("ADBE Position").setValue(pos);
        return L;
    }
    function keys(prop, list, hold) {
        for (var k = 0; k < list.length; k++) { prop.setValueAtTime(list[k][0], list[k][1]); }
        if (hold) { for (var k2 = 1; k2 <= prop.numKeys; k2++) { prop.setInterpolationTypeAtKey(k2, HOLD, HOLD); } }
    }
    function easeAll(prop) {
        for (var k = 1; k <= prop.numKeys; k++) {
            var dims = (prop.propertyValueType === PropertyValueType.TwoD_SPATIAL || prop.propertyValueType === PropertyValueType.ThreeD_SPATIAL) ? 1 : (prop.value.length || 1);
            var e = []; for (var d = 0; d < dims; d++) { e.push(new KeyframeEase(0, 75)); }
            try { prop.setTemporalEaseAtKey(k, e, e); } catch (eE) {}
        }
    }
    function add(a, b) { return [a[0] + b[0], a[1] + b[1]]; }

    // =====================================================================
    // World: every station on one canvas, 3× the frame
    // =====================================================================
    var W = comp("World", 5760, 3240);

    var bg = W.layers.addSolid(C.canvas, "Canvas", 5760, 3240, 1); bg.locked = true;

    // dot grid (moves with the camera, which makes camera moves readable)
    var grid = shape(W, "Dot Grid", [0, 0]);
    ellipse(grid, [6, 6], C.dot, null, 0, [48, 48]);
    var rep1 = contents(grid).addProperty("ADBE Vector Filter - Repeater");
    rep1.property("ADBE Vector Repeater Copies").setValue(60);
    rep1.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").setValue([96, 0]);
    var rep2 = contents(grid).addProperty("ADBE Vector Filter - Repeater");
    rep2.property("ADBE Vector Repeater Copies").setValue(34);
    rep2.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").setValue([0, 96]);
    grid.locked = true;

    // ---- Station 1: toggle (the hero is its knob) ----
    // label to the left: the hero takes off upward from the toggle, so nothing sits above it
    text(W, "Toggle Label", "Build mode", F.med, 30, C.sec, [895, 831], ParagraphJustification.RIGHT_JUSTIFY);
    var tTrack = shape(W, "Toggle Track", [1000, 820]);
    var tg = rect(tTrack, [150, 80], 40, C.s3);
    var tFill = tg.property("ADBE Vectors Group").property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color");
    keys(tFill, [[0.95, C.s3], [1.08, C.accent], [10.6, C.accent], [10.75, C.s3]]);
    var slot = shape(W, "Toggle Slot", [1035, 820]);   // the dim outline the knob leaves behind
    ellipse(slot, [56, 56], null, C.sec, 3);
    keys(tr(slot).property("ADBE Position"), [[0, [1035, 820]], [10.6, [965, 820]]], true);
    keys(tr(slot).property("ADBE Opacity"), [[0, 0], [1.05, 0], [1.2, 55]]);

    // ---- Station 2: progress slider (the hero is its thumb) ----
    var sTrack = shape(W, "Slider Track", [1950, 950]);
    rect(sTrack, [1000, 12], 6, C.s2);
    var ticks = shape(W, "Slider Ticks", [1450, 976]);
    rect(ticks, [2, 10], 0, C.sec, null, 0, [0, 0]);
    var trep = contents(ticks).addProperty("ADBE Vector Filter - Repeater");
    trep.property("ADBE Vector Repeater Copies").setValue(11);
    trep.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").setValue([100, 0]);
    tr(ticks).property("ADBE Opacity").setValue(60);
    text(W, "Slider Label", "Build progress", F.reg, 26, C.sec, [1450, 1024]);
    text(W, "Slider Max", "100%", F.reg, 26, C.sec, [2450, 1024], ParagraphJustification.RIGHT_JUSTIFY);
    var sFill = shape(W, "Slider Fill", [1450, 950]);
    var fillCtl = sFill.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); fillCtl.name = "Fill";
    var sfg = rect(sFill, [1, 12], 6, C.accent);
    var sfr = sfg.property("ADBE Vectors Group").property("ADBE Vector Shape - Rect");
    later(fillCtl.property(1),
        "// Fill = how far the hero (the thumb) has rolled; frozen after it leaves, reset in reverse at 10.8 s.\n" +
        "var h = thisComp.layer(\"Hero\").transform.position.valueAtTime(Math.min(time, 3.5));\n" +
        "var w = Math.min(1000, Math.max(0, h[0] - 1450));\n" +
        "w * (1 - ease(time, 10.8, 11.2, 0, 1));", "Slider Fill");
    setExpr(sfr.property("ADBE Vector Rect Size"), "[Math.max(1, effect(\"Fill\")(\"Slider\").value), 12];", "Slider Fill size");
    setExpr(sfr.property("ADBE Vector Rect Position"), "[effect(\"Fill\")(\"Slider\").value / 2, 0];", "Slider Fill pos");

    // tooltip that rides above the hero and counts up
    var TT = comp("Tooltip", 420, 90, C.canvas);
    var ttBg = shape(TT, "Pill", [210, 45]); rect(ttBg, [400, 64], 32, C.s2, C.s3, 1.5);
    var ttText = text(TT, "Label", "Agent · Building 0%", F.med, 27, C.text, [210, 55], ParagraphJustification.CENTER_JUSTIFY);
    later(ttText.property("ADBE Text Properties").property("ADBE Text Document"),
        "var h = comp(\"World\").layer(\"Hero\").transform.position.valueAtTime(Math.min(time, 3.5));\n" +
        "var p = Math.round(Math.min(1, Math.max(0, (h[0] - 1450) / 1000)) * 100);\n" +
        "p < 100 ? \"Agent · Building \" + p + \"%\" : \"Agent · Build complete\";", "Tooltip text");
    var tip = W.layers.add(TT); tip.name = "Tooltip";
    later(tr(tip).property("ADBE Position"), "var h = thisComp.layer(\"Hero\").transform.position.valueAtTime(Math.min(time, 3.5));\n[h[0], 862];", "Tooltip pos");
    keys(tr(tip).property("ADBE Opacity"), [[0, 0], [1.9, 0], [2.05, 100], [4.3, 100], [4.5, 0]]);

    // ---- Station 3: notification staircase (each card pops in as it is hit) ----
    var CARDS = [
        { title: "Agent", body: "Writing 12 files", icon: "A", x: 2860, top: 1180, t: 4.0 },
        { title: "Tests", body: "All passing", icon: "T", x: 3380, top: 1480, t: 4.5 },
        { title: "Preview", body: "Ready to ship", icon: "P", x: 3900, top: 1780, t: 5.0 }
    ];
    for (var ci = 0; ci < CARDS.length; ci++) {
        var cd = CARDS[ci];
        var CC = comp("Card " + (ci + 1), 460, 150, C.canvas);
        var base = shape(CC, "Card", [230, 75]); rect(base, [420, 110], 24, C.s1, C.s2, 1.5);
        var ic = shape(CC, "Icon", [68, 75]); rect(ic, [56, 56], 14, C.accent);
        text(CC, "Icon Letter", cd.icon, F.bold, 28, C.white, [68, 85], ParagraphJustification.CENTER_JUSTIFY);
        text(CC, "Title", cd.title, F.bold, 27, C.text, [112, 68]);
        text(CC, "Body", cd.body, F.reg, 24, C.sec, [112, 102]);
        text(CC, "Now", "now", F.reg, 21, C.sec, [418, 62], ParagraphJustification.RIGHT_JUSTIFY);
        var cl = W.layers.add(CC); cl.name = "Card " + (ci + 1);
        var P = [cd.x, cd.top + 55];
        var reset = 10.6 + 0.08 * ci;
        keys(tr(cl).property("ADBE Position"), [[0, P], [cd.t, add(P, [0, 10])], [cd.t + 0.06, P]], true);
        setExpr(tr(cl).property("ADBE Position"), springExpr(18, 0.6), cl.name + " push");
        keys(tr(cl).property("ADBE Scale"), [[0, [85, 85]], [cd.t - 0.12, [100, 100]], [reset, [85, 85]]], true);
        setExpr(tr(cl).property("ADBE Scale"), springExpr(18, 0.65), cl.name + " pop");
        keys(tr(cl).property("ADBE Opacity"), [[0, 0], [cd.t - 0.15, 0], [cd.t - 0.05, 100], [reset, 100], [reset + 0.15, 0]]);
    }

    // ---- Station 4: input + keyboard (the hero types by bouncing on keys) ----
    var inBox = shape(W, "Input Box", [3800, 2245]); rect(inBox, [1400, 90], 20, C.s1, C.s2, 1.5);
    var CONTACTS = "[6.0, 6.5, 7.0, 7.5, 8.0, 8.5]";
    var inText = text(W, "Input Text", "", F.mono, 40, C.text, [3140, 2259]);
    setExpr(inText.property("ADBE Text Properties").property("ADBE Text Document"),
        "// One letter per key the hero lands on; deleted in reverse at 10.8 s. Caret blinks while active.\n" +
        "var c = " + CONTACTS + ", word = \"deploy\", n = 0;\n" +
        "for (var i = 0; i < c.length; i++) { if (time >= c[i]) n = i + 1; }\n" +
        "if (time >= 10.8) n = Math.max(0, n - Math.floor((time - 10.8) * 24));\n" +
        "var caret = (time > 5.6 && time < 11.1 && Math.floor(time * 2.5) % 2 === 0) ? \"|\" : \" \";\n" +
        "word.substr(0, n) + caret;", "Input text");
    var ph = text(W, "Input Placeholder", "Ask Relay to…", F.reg, 34, C.sec, [3140, 2257]);
    setExpr(tr(ph).property("ADBE Opacity"), "(time < 5.6 || time > 11.1) ? 70 : 0;", "Placeholder");

    var kb = shape(W, "Keyboard Base", [3800, 2560]); rect(kb, [1520, 420], 28, C.s1);
    var ROWS = [
        { letters: "QWERTYUIOP", x0: 3090, top: 2370 },
        { letters: "ASDFGHJKL", x0: 3146, top: 2482 },
        { letters: "ZXCVBNM", x0: 3258, top: 2594 }
    ];
    var PRESS = { D: 6.0, E: 6.5, P: 7.0, L: 7.5, O: 8.0, Y: 8.5 };
    var KEYPOS = {};
    for (var ri = 0; ri < ROWS.length; ri++) {
        var row = ROWS[ri];
        for (var li = 0; li < row.letters.length; li++) {
            var ch = row.letters.charAt(li), cx = row.x0 + li * 112 + 50, cy = row.top + 50;
            KEYPOS[ch] = [cx, row.top];
            var key = shape(W, "Key " + ch, [cx, cy]); rect(key, [100, 100], 16, C.s2);
            var lab = text(W, "Key " + ch + " Label", ch, F.med, 36, C.text, [cx, cy + 13], ParagraphJustification.CENTER_JUSTIFY);
            lab.parent = key;
            if (PRESS[ch] !== undefined) {
                var t0 = PRESS[ch];
                keys(tr(key).property("ADBE Position"), [[0, [cx, cy]], [t0, [cx, cy + 10]], [t0 + 0.07, [cx, cy]]], true);
                setExpr(tr(key).property("ADBE Position"), springExpr(22, 0.6), "Key " + ch);
            }
        }
    }
    var ret = shape(W, "Key Return", [4332, 2532]);
    var rg = rect(ret, [356, 100], 16, C.s2);
    var retFill = rg.property("ADBE Vectors Group").property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color");
    keys(retFill, [[8.95, C.s2], [9.05, C.accent], [10.8, C.accent], [10.95, C.s2]]);
    var retLab = text(W, "Key Return Label", "return", F.med, 32, C.text, [4332, 2544], ParagraphJustification.CENTER_JUSTIFY);
    retLab.parent = ret;
    keys(tr(ret).property("ADBE Position"), [[0, [4332, 2532]], [9.0, [4332, 2546]], [9.5, [4332, 2532]]], true);
    setExpr(tr(ret).property("ADBE Position"), springExpr(22, 0.6), "Key Return");

    // ---- Station 5: the payoff toast ----
    var TO = comp("Toast", 660, 110, C.canvas);
    var tob = shape(TO, "Pill", [330, 55]); rect(tob, [620, 84], 42, C.s2, C.s3, 1.5);
    var dot = shape(TO, "Check Dot", [76, 55]); ellipse(dot, [46, 46], C.green);
    var chk = shape(TO, "Check", [76, 55]);
    var cg = group(chk), cp = cg.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Group");
    var cs = new Shape(); cs.vertices = [[-10, 0], [-3, 8], [11, -8]]; cs.closed = false;
    cp.property("ADBE Vector Shape").setValue(cs);
    paint(cg, null, C.white, 4.5);
    text(TO, "Label", "Live at relay.app/demo", F.med, 32, C.text, [118, 66]);
    var toast = W.layers.add(TO); toast.name = "Toast";
    keys(tr(toast).property("ADBE Position"), [[0, [3800, 2140]], [9.0, [3800, 2105]], [10.9, [3800, 2140]]], true);
    setExpr(tr(toast).property("ADBE Position"), springExpr(14, 0.7), "Toast pos");
    keys(tr(toast).property("ADBE Opacity"), [[0, 0], [9.0, 0], [9.12, 100], [10.9, 100], [11.05, 0]]);

    // =====================================================================
    // The hero: contacts on beats, ballistic hops, squash and stretch
    // =====================================================================
    var hero = shape(W, "Hero", [965, 850]);
    ellipse(hero, [60, 60], C.white);
    tr(hero).property("ADBE Anchor Point").setValue([0, 30]);   // contact edge = bottom centre
    var K = KEYPOS;
    var PATH = [
        [0.0, [965, 850]], [0.5, [965, 850]], [1.0, [1035, 850]],           // home, then the toggle flick (slides)
        [2.0, [1450, 944]], [3.5, [2450, 944]],                              // slider start, roll to 100 (slide)
        [4.0, [2860, 1180]], [4.5, [3380, 1480]], [5.0, [3900, 1780]],       // three cards
        [6.0, K.D], [6.5, K.E], [7.0, K.P], [7.5, K.L], [8.0, K.O], [8.5, K.Y],
        [9.0, [4332, 2496]], [9.5, [4332, 2496]],                            // return (sits on the pressed key), payoff hold (slide)
        [12.0, [965, 850]]                                                   // launch home (slow motion)
    ];
    keys(tr(hero).property("ADBE Position"), PATH);
    var MARK = [[0.0, "slide"], [0.5, "slide"], [2.0, "slide"], [9.0, "slide"], [9.5, "slowmo 1.25"]];
    for (var mi = 0; mi < MARK.length; mi++) { hero.property("ADBE Marker").setValueAtTime(MARK[mi][0], new MarkerValue(MARK[mi][1])); }
    setExpr(tr(hero).property("ADBE Position"), EX.hop, "Hero position");
    keys(tr(hero).property("ADBE Scale"), [[0, [100, 100]], [9.6, [100, 100]], [10.1, [230, 230]], [10.9, [230, 230]], [11.6, [100, 100]]]);
    easeAll(tr(hero).property("ADBE Scale"));
    setExpr(tr(hero).property("ADBE Scale"), EX.squash, "Hero squash");
    var glow = hero.property("ADBE Effect Parade").addProperty("ADBE Glo2");
    glow.property("ADBE Glo2-0003").setValue(40);   // radius
    keys(glow.property("ADBE Glo2-0004"), [[0, 0], [9.6, 0], [10.1, 1.2], [10.9, 1.2], [11.6, 0]]);   // intensity
    hero.motionBlur = true;

    // camera target: follows the hero, framing each station
    var cam = W.layers.addNull(); cam.name = "CAM TARGET"; cam.enabled = true;
    var anc = cam.property("ADBE Effect Parade").addProperty("ADBE Point Control"); anc.name = "Anchor";
    keys(anc.property(1), [[0, [1000, 820]], [2.0, [1950, 930]], [3.6, [3380, 1500]], [5.6, [3800, 2450]], [9.0, [3850, 2300]], [9.5, [2760, 1650]], [10.9, [1000, 820]]], true);
    var wgt = cam.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); wgt.name = "Anchor weight";
    keys(wgt.property(1), [[0, 1], [0.8, 0.7], [1.0, 0.15], [1.9, 0.15], [2.0, 0.7], [3.5, 0.7], [3.6, 0.3], [5.0, 0.3], [5.6, 0.15], [6.0, 0.7], [9.0, 0.85], [9.5, 1], [12, 1]]);
    setExpr(tr(cam).property("ADBE Position"), EX.cam, "Camera follow");

    // =====================================================================
    // Main comp: the World seen through the camera
    // =====================================================================
    var M = comp("Relay Engaging", 1920, 1080);
    M.duration = 353 / FPS;
    var mbg = M.layers.addSolid(C.canvas, "Background", 1920, 1080, 1); mbg.locked = true;
    var wl = M.layers.add(W); wl.name = "World";
    wl.stretch = TEMPO * 100;
    wl.collapseTransformation = true;
    wl.threeDLayer = true;
    setExpr(tr(wl).property("ADBE Anchor Point"), "// the World layer is time-stretched: read the camera target at the World's own time\nvar p = comp(\"World\").layer(\"CAM TARGET\").transform.position.valueAtTime(sourceTime(time));\n[p[0], p[1], 0];", "World anchor");
    tr(wl).property("ADBE Position").setValue([960, 540, 0]);
    function km(list) { for (var q = 0; q < list.length; q++) { list[q][0] *= TEMPO; } return list; }   // World seconds -> main-comp seconds
    keys(tr(wl).property("ADBE Scale"), km([[0, [100, 100, 100]], [1.0, [80, 80, 80]], [2.0, [92, 92, 92]], [3.6, [72, 72, 72]], [6.0, [88, 88, 88]], [9.0, [82, 82, 82]], [9.5, [40, 40, 40]], [10.9, [100, 100, 100]]]), true);
    setExpr(tr(wl).property("ADBE Scale"), springExpr(8, 1), "Zoom");
    keys(tr(wl).property("ADBE Rotate X"), km([[0, 0], [9.6, 0], [10.3, 18], [10.6, 18], [11.2, 0]]));
    easeAll(tr(wl).property("ADBE Rotate X"));
    wl.motionBlur = true;
    M.motionBlur = true;
    M.shutterAngle = 180;

    // sound cues for ae-sound-effects
    var SFX = [
        [0.0, "sfx: impact | lands home", 0], [1.0, "sfx: click | toggle on", 0], [2.0, "sfx: pop | lands on slider", 0],
        [4.0, "sfx: pop | card 1", 0], [4.5, "sfx: pop | card 2", 0], [5.0, "sfx: pop | card 3", 0],
        [6.0, "sfx: click | key D", 0], [6.5, "sfx: click | key E", 0], [7.0, "sfx: click | key P", 0],
        [7.5, "sfx: click | key L", 0], [8.0, "sfx: click | key O", 0], [8.5, "sfx: click | key Y", 0],
        [9.0, "sfx: click | return", 0], [9.05, "sfx: ding | live", 0], [9.5, "sfx: whoosh | launch", 0], [10.9, "sfx: whoosh | dive home", 0]
    ];
    for (var si = 0; si < SFX.length; si++) { M.markerProperty.setValueAtTime(SFX[si][0] * TEMPO, new MarkerValue(SFX[si][1])); }

    for (var di = 0; di < deferred.length; di++) { setExpr(deferred[di][0], deferred[di][1], deferred[di][2]); }

    M.openInViewer();
    return { status: errors.length ? "errors" : "built", errors: errors, main: M.name, world: W.name, layers: W.numLayers };
})();
