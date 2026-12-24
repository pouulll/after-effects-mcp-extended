// commands.jsx — hot-loadable MCP command pack
// Loaded by mcp-bridge-auto.jsx into commandRegistry. Re-evaluated automatically when this
// file changes. ES3/ExtendScript only. Relies on panel globals: commandRegistry,
// findCompByArgs, findProjectItem, findLayerInComp, describeItem, JSON (polyfilled).

(function () {

    // Parameter aliases, applied to every pack command: different clients say
    // path/property/propertyName and expression/expressionString interchangeably.
    function normalizeArgs(args) {
        if (args.path === undefined || args.path === null) {
            if (args.propertyPath !== undefined) { args.path = args.propertyPath; }
            else if (args.property !== undefined) { args.path = args.property; }
            else if (args.propertyName !== undefined) { args.path = args.propertyName; }
        }
        if (args.expression === undefined && args.expressionString !== undefined) {
            args.expression = args.expressionString;
        }
        if (args.timeInSeconds !== undefined && args.time === undefined) {
            args.time = args.timeInSeconds;
        }
        return args;
    }

    function reg(name, fn) {
        commandRegistry[name] = function (args) {
            try { return fn(normalizeArgs(args || {})); }
            catch (e) {
                return JSON.stringify({ status: "error", message: e.toString(), line: e.line }, null, 2);
            }
        };
    }

    function ok(obj) { obj.status = "success"; return JSON.stringify(obj, null, 2); }
    function fail(msg) { throw new Error(msg); }

    function needComp(args) {
        var c = findCompByArgs(args);
        if (!c) { fail("Composition not found"); }
        return c;
    }
    function needLayer(comp, args) {
        var l = findLayerInComp(comp, args.layerIndex, args.layerName);
        if (!l) { fail("Layer not found: " + (args.layerName || ("index " + args.layerIndex))); }
        return l;
    }

    // ---------- generic property path resolver ----------
    // path: array (or "/"-joined string) of display names, matchNames, or 1-based indices.
    // Resolved against the layer; each segment searched by direct access, then matchName, then name.
    function resolvePath(layer, path) {
        if (!path) { fail("Provide 'path' (array of property names/matchNames/indices)"); }
        if (typeof path === "string") { path = path.split("/"); }
        var cur = layer;
        for (var i = 0; i < path.length; i++) {
            var seg = path[i];
            var next = null;
            if (typeof seg === "number") {
                try { next = cur.property(seg); } catch (e0) { next = null; }
            } else {
                try { next = cur.property(seg); } catch (e1) { next = null; }
                if (!next && cur.numProperties) {
                    for (var j = 1; j <= cur.numProperties; j++) {
                        var p = cur.property(j);
                        if (p.matchName === seg || p.name === seg) { next = p; break; }
                    }
                }
            }
            if (!next) {
                var avail = [];
                try { for (var k = 1; k <= cur.numProperties; k++) { avail.push(cur.property(k).name); } } catch (e2) {}
                fail("Property segment not found: '" + seg + "'. Available here: " + avail.join(", "));
            }
            cur = next;
        }
        return cur;
    }

    function isLeafProperty(prop) {
        return prop.propertyType === PropertyType.PROPERTY;
    }

    function serializeValue(prop) {
        try {
            var v = prop.value;
            if (v instanceof Shape) {
                return { _type: "shape", vertices: v.vertices, inTangents: v.inTangents, outTangents: v.outTangents, closed: v.closed };
            }
            if (v instanceof TextDocument) {
                var td = { _type: "textDocument", text: v.text };
                try { td.font = v.font; td.fontSize = v.fontSize; td.fillColor = v.fillColor; } catch (eT) {}
                return td;
            }
            if (v instanceof MarkerValue) {
                return { _type: "marker", comment: v.comment, duration: v.duration, chapter: v.chapter, url: v.url };
            }
            return v;
        } catch (e) {
            return null;
        }
    }

    function buildShape(v) {
        var s = new Shape();
        s.vertices = v.vertices;
        if (v.inTangents) { s.inTangents = v.inTangents; }
        if (v.outTangents) { s.outTangents = v.outTangents; }
        s.closed = (v.closed !== false);
        return s;
    }

    function coerceValue(prop, value) {
        try {
            if (prop.propertyValueType === PropertyValueType.SHAPE && value && value.vertices) {
                return buildShape(value);
            }
            if (prop.propertyValueType === PropertyValueType.TEXT_DOCUMENT) {
                var doc = prop.value;
                if (typeof value === "string") { doc.text = value; return doc; }
                if (value && typeof value === "object") {
                    if (value.text !== undefined) { doc.text = value.text; }
                    if (value.font !== undefined) { doc.font = value.font; }
                    if (value.fontSize !== undefined) { doc.fontSize = value.fontSize; }
                    if (value.fillColor !== undefined) { doc.fillColor = value.fillColor; }
                    return doc;
                }
            }
        } catch (e) {}
        return value;
    }

    function describeProperty(prop, includeChildren) {
        var info = { name: prop.name, matchName: prop.matchName };
        if (isLeafProperty(prop)) {
            info.value = serializeValue(prop);
            info.numKeys = prop.numKeys;
            info.canSetExpression = prop.canSetExpression;
            info.isTimeVarying = prop.isTimeVarying;
            try {
                info.expression = prop.expression || "";
                info.expressionEnabled = prop.expressionEnabled;
                info.expressionError = prop.expressionError || "";
            } catch (e1) {}
        } else {
            info.isGroup = true;
            info.numProperties = prop.numProperties;
            if (includeChildren) {
                info.children = [];
                for (var i = 1; i <= prop.numProperties; i++) {
                    var c = prop.property(i);
                    info.children.push({ index: i, name: c.name, matchName: c.matchName, isGroup: !isLeafProperty(c) });
                }
            }
        }
        return info;
    }

    function pathString(prop) {
        var parts = [];
        var cur = prop;
        while (cur && cur.parentProperty) {
            parts.unshift(cur.name);
            cur = cur.parentProperty;
        }
        return parts;
    }

    function undo(name, fn) {
        app.beginUndoGroup("MCP " + name);
        try { return fn(); }
        finally { app.endUndoGroup(); }
    }

    // Map of built-in panel functions callable from batch
    function builtinLookup(name) {
        var map = {};
        try { map.createComposition = createComposition; } catch (e1) {}
        try { map.createTextLayer = createTextLayer; } catch (e2) {}
        try { map.createShapeLayer = createShapeLayer; } catch (e3) {}
        try { map.createSolidLayer = createSolidLayer; } catch (e4) {}
        try { map.createCamera = createCamera; } catch (e5) {}
        try { map.setLayerProperties = setLayerProperties; } catch (e6) {}
        try { map.batchSetLayerProperties = batchSetLayerProperties; } catch (e7) {}
        try { map.setCompositionProperties = setCompositionProperties; } catch (e8) {}
        try { map.duplicateLayer = duplicateLayer; } catch (e9) {}
        try { map.deleteLayer = deleteLayer; } catch (e10) {}
        try { map.setLayerMask = setLayerMask; } catch (e11) {}
        try { map.applyEffect = applyEffect; } catch (e12) {}
        try { map.applyEffectTemplate = applyEffectTemplate; } catch (e13) {}
        try { map.importFootage = importFootage; } catch (e14) {}
        try { map.addFootageToComp = addFootageToComp; } catch (e15) {}
        try { map.duplicateComposition = duplicateComposition; } catch (e16) {}
        try { map.setLayerSource = setLayerSource; } catch (e17) {}
        try { map.replaceFootageFile = replaceFootageFile; } catch (e18) {}
        try { map.listProjectItems = listProjectItems; } catch (e19) {}
        try { map.getLayerBounds = getLayerBounds; } catch (e20) {}
        try { map.moveItemsToFolder = moveItemsToFolder; } catch (e21) {}
        try { map.addToRenderQueue = addToRenderQueue; } catch (e22) {}
        try { map.listRenderQueue = listRenderQueue; } catch (e23) {}
        try { map.listFootage = listFootage; } catch (e24) {}
        try { map.listCompositions = listCompositions; } catch (e25) {}
        try { map.getProjectInfo = getProjectInfo; } catch (e26) {}
        return map[name] || null;
    }

    // ==================== BATCH ====================
    // { operations: [{command, args}], stopOnError (default true) }
    reg("batch", function (args) {
        var ops = args.operations;
        if (!ops || !ops.length) { fail("Provide 'operations' array of {command, args}"); }
        var stopOnError = (args.stopOnError !== false);
        var results = [];
        app.beginUndoGroup("MCP batch (" + ops.length + " ops)");
        try {
            for (var i = 0; i < ops.length; i++) {
                var name = ops[i].command || ops[i].script;
                var fn = commandRegistry[name] || builtinLookup(name);
                var entry = { index: i, command: name };
                if (!fn) {
                    entry.status = "error";
                    entry.message = "Unknown command: " + name;
                } else {
                    var raw = fn(ops[i].args || {});
                    try { entry.result = JSON.parse(raw); entry.status = entry.result.status || "success"; }
                    catch (ePr) { entry.result = String(raw); entry.status = "success"; }
                }
                results.push(entry);
                if (stopOnError && entry.status === "error") { break; }
            }
        } finally {
            app.endUndoGroup();
        }
        return ok({ executed: results.length, total: ops.length, results: results });
    });

    // ==================== BATCH 1: comp building ====================

    // { compName|compId, layerIndices:[..] (1-based), name, moveAllAttributes (default true) }
    reg("precompose", function (args) {
        var comp = needComp(args);
        var idx = args.layerIndices;
        if (!idx || !idx.length) { fail("Provide 'layerIndices' (1-based array)"); }
        var name = args.name || "Pre-comp";
        var newComp = undo("precompose", function () {
            return comp.layers.precompose(idx, name, args.moveAllAttributes !== false);
        });
        return ok({ message: "Precomposed " + idx.length + " layer(s)", newComp: describeItem(newComp), inComp: { name: comp.name, id: comp.id } });
    });

    // { comp..., layerIndex|layerName, parentIndex|parentName|null (null/omit+clear:true removes parent) }
    reg("setLayerParent", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        return undo("setLayerParent", function () {
            if (args.clear || (args.parentIndex === undefined && !args.parentName)) {
                layer.parent = null;
                return ok({ message: "Parent removed", layer: { name: layer.name, index: layer.index } });
            }
            var parent = findLayerInComp(comp, args.parentIndex, args.parentName);
            if (!parent) { fail("Parent layer not found"); }
            if (parent.index === layer.index) { fail("Layer cannot parent to itself"); }
            layer.parent = parent;
            return ok({
                message: "Parent set (note: transform values are kept as-is, so the child may jump visually)",
                layer: { name: layer.name, index: layer.index },
                parent: { name: parent.name, index: parent.index }
            });
        });
    });

    // { comp..., name, position, duration }
    reg("createNullObject", function (args) {
        var comp = needComp(args);
        return undo("createNullObject", function () {
            var nullLayer = (args.duration !== undefined && args.duration !== null)
                ? comp.layers.addNull(args.duration) : comp.layers.addNull();
            if (args.name) { nullLayer.name = args.name; }
            if (args.position) { nullLayer.property("Position").setValue(args.position); }
            return ok({ message: "Null created", layer: { name: nullLayer.name, index: nullLayer.index } });
        });
    });

    // { comp..., lightType: "parallel"|"spot"|"point"|"ambient", name, position, pointOfInterest, intensity, color, coneAngle, coneFeather, castsShadows }
    reg("createLight", function (args) {
        var comp = needComp(args);
        return undo("createLight", function () {
            var center = args.position ? [args.position[0], args.position[1]] : [comp.width / 2, comp.height / 2];
            var light = comp.layers.addLight(args.name || "Light", center);
            var types = { "parallel": LightType.PARALLEL, "spot": LightType.SPOT, "point": LightType.POINT, "ambient": LightType.AMBIENT };
            if (args.lightType && types[args.lightType] !== undefined) { light.lightType = types[args.lightType]; }
            if (args.position) { light.property("Position").setValue(args.position); }
            if (args.pointOfInterest) { try { light.property("Point of Interest").setValue(args.pointOfInterest); } catch (e1) {} }
            var lo = light.property("Light Options");
            if (args.intensity !== undefined && args.intensity !== null) { lo.property("Intensity").setValue(args.intensity); }
            if (args.color) { lo.property("Color").setValue(args.color); }
            if (args.coneAngle !== undefined && args.coneAngle !== null) { try { lo.property("Cone Angle").setValue(args.coneAngle); } catch (e2) {} }
            if (args.coneFeather !== undefined && args.coneFeather !== null) { try { lo.property("Cone Feather").setValue(args.coneFeather); } catch (e3) {} }
            if (args.castsShadows !== undefined && args.castsShadows !== null) { try { lo.property("Casts Shadows").setValue(args.castsShadows ? 1 : 0); } catch (e4) {} }
            return ok({ message: "Light created", layer: { name: light.name, index: light.index, type: args.lightType || "point" } });
        });
    });

    // { comp..., layer..., position: "top"|"bottom"|number, beforeIndex, afterIndex }
    reg("reorderLayer", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        return undo("reorderLayer", function () {
            if (args.position === "top") { layer.moveToBeginning(); }
            else if (args.position === "bottom") { layer.moveToEnd(); }
            else if (args.beforeIndex !== undefined && args.beforeIndex !== null) { layer.moveBefore(comp.layer(args.beforeIndex)); }
            else if (args.afterIndex !== undefined && args.afterIndex !== null) { layer.moveAfter(comp.layer(args.afterIndex)); }
            else if (typeof args.position === "number") {
                if (args.position <= 1) { layer.moveToBeginning(); }
                else if (args.position >= comp.numLayers) { layer.moveToEnd(); }
                else if (args.position < layer.index) { layer.moveBefore(comp.layer(args.position)); }
                else { layer.moveAfter(comp.layer(args.position)); }
            }
            else { fail("Provide position ('top'|'bottom'|index) or beforeIndex/afterIndex"); }
            return ok({ message: "Layer moved", layer: { name: layer.name, newIndex: layer.index } });
        });
    });

    // { comp... (source), layer..., targetCompName|targetCompId }
    reg("copyLayerToComp", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var target = findCompByArgs({ compName: args.targetCompName, compId: args.targetCompId, compIndex: args.targetCompIndex });
        if (!target) { fail("Target composition not found"); }
        if (target.id === comp.id) { fail("Target comp is the same as source"); }
        return undo("copyLayerToComp", function () {
            layer.copyToComp(target);
            var copied = target.layer(1); // copyToComp inserts at top
            return ok({
                message: "Layer copied",
                source: { comp: comp.name, layer: layer.name },
                copy: { comp: target.name, layerIndex: copied.index, name: copied.name }
            });
        });
    });

    // { comp..., layer..., stretch (percent, negative reverses), inPoint, outPoint, startTime }
    reg("setLayerTiming", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        return undo("setLayerTiming", function () {
            var changed = [];
            if (args.stretch !== undefined && args.stretch !== null) { layer.stretch = args.stretch; changed.push("stretch"); }
            if (args.startTime !== undefined && args.startTime !== null) { layer.startTime = args.startTime; changed.push("startTime"); }
            if (args.inPoint !== undefined && args.inPoint !== null) { layer.inPoint = args.inPoint; changed.push("inPoint"); }
            if (args.outPoint !== undefined && args.outPoint !== null) { layer.outPoint = args.outPoint; changed.push("outPoint"); }
            return ok({
                message: "Timing updated", changedProperties: changed,
                layer: { name: layer.name, index: layer.index, startTime: layer.startTime, inPoint: layer.inPoint, outPoint: layer.outPoint, stretch: layer.stretch }
            });
        });
    });

    // { comp..., layer..., enable (default true) }
    reg("enableTimeRemap", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (!layer.canSetTimeRemapEnabled) { fail("Layer '" + layer.name + "' does not support time remapping"); }
        return undo("enableTimeRemap", function () {
            layer.timeRemapEnabled = (args.enable !== false);
            var res = { message: "Time remap " + (layer.timeRemapEnabled ? "enabled" : "disabled"), layer: { name: layer.name, index: layer.index } };
            if (layer.timeRemapEnabled) {
                var tr = layer.property("ADBE Time Remapping");
                res.timeRemap = { numKeys: tr.numKeys, path: ["Time Remap"] };
            }
            return ok(res);
        });
    });

    // { comp..., layer..., anchorPoint, shy, solo, locked, motionBlur, frameBlending ("none"|"frameMix"|"pixelMotion"), quality ("best"|"draft"|"wireframe"),
    //   effectsActive, collapseTransformation, preserveTransparency, guideLayer, environmentLayer, autoOrient ("off"|"alongPath"|"cameraOrPOI"), label (0-16), samplingQuality ("bilinear"|"bicubic") }
    reg("setLayerSwitches", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        return undo("setLayerSwitches", function () {
            var changed = [];
            function setIf(key, fn) {
                if (args[key] !== undefined && args[key] !== null) {
                    try { fn(args[key]); changed.push(key); }
                    catch (eS) { changed.push(key + " FAILED: " + eS.toString()); }
                }
            }
            setIf("anchorPoint", function (v) { layer.property("Anchor Point").setValue(v); });
            setIf("shy", function (v) { layer.shy = !!v; });
            setIf("solo", function (v) { layer.solo = !!v; });
            setIf("locked", function (v) { layer.locked = !!v; });
            setIf("motionBlur", function (v) { layer.motionBlur = !!v; });
            setIf("effectsActive", function (v) { layer.effectsActive = !!v; });
            setIf("collapseTransformation", function (v) { layer.collapseTransformation = !!v; });
            setIf("preserveTransparency", function (v) { layer.preserveTransparency = !!v; });
            setIf("guideLayer", function (v) { layer.guideLayer = !!v; });
            setIf("environmentLayer", function (v) { layer.environmentLayer = !!v; });
            setIf("label", function (v) { layer.label = v; });
            setIf("quality", function (v) {
                var q = { "best": LayerQuality.BEST, "draft": LayerQuality.DRAFT, "wireframe": LayerQuality.WIREFRAME };
                if (q[v] === undefined) { throw new Error("quality must be best|draft|wireframe"); }
                layer.quality = q[v];
            });
            setIf("frameBlending", function (v) {
                var f = { "none": FrameBlendingType.NO_FRAME_BLEND, "frameMix": FrameBlendingType.FRAME_MIX, "pixelMotion": FrameBlendingType.PIXEL_MOTION };
                if (f[v] === undefined) { throw new Error("frameBlending must be none|frameMix|pixelMotion"); }
                layer.frameBlendingType = f[v];
            });
            setIf("autoOrient", function (v) {
                var a = { "off": AutoOrientType.NO_AUTO_ORIENT, "alongPath": AutoOrientType.ALONG_PATH, "cameraOrPOI": AutoOrientType.CAMERA_OR_POINT_OF_INTEREST };
                if (a[v] === undefined) { throw new Error("autoOrient must be off|alongPath|cameraOrPOI"); }
                layer.autoOrient = a[v];
            });
            setIf("samplingQuality", function (v) {
                var s = { "bilinear": LayerSamplingQuality.BILINEAR, "bicubic": LayerSamplingQuality.BICUBIC };
                if (s[v] === undefined) { throw new Error("samplingQuality must be bilinear|bicubic"); }
                layer.samplingQuality = s[v];
            });
            return ok({ message: "Switches updated", layer: { name: layer.name, index: layer.index }, changedProperties: changed });
        });
    });

    // { comp..., pixelAspect, bgColor [r,g,b 0-1], shutterAngle, shutterPhase, motionBlurSamplesPerFrame, motionBlurAdaptiveSampleLimit,
    //   resolutionFactor [x,y], displayStartTime, hideShyLayers, motionBlurSwitch, frameBlendingSwitch, draft3d, preserveNestedFrameRate, preserveNestedResolution, openInViewer }
    reg("updateCompSettings", function (args) {
        var comp = needComp(args);
        return undo("updateCompSettings", function () {
            var changed = [];
            function setIf(key, fn) {
                if (args[key] !== undefined && args[key] !== null) {
                    try { fn(args[key]); changed.push(key); }
                    catch (eS) { changed.push(key + " FAILED: " + eS.toString()); }
                }
            }
            setIf("pixelAspect", function (v) { comp.pixelAspect = v; });
            setIf("bgColor", function (v) { comp.bgColor = v; });
            setIf("shutterAngle", function (v) { comp.shutterAngle = v; });
            setIf("shutterPhase", function (v) { comp.shutterPhase = v; });
            setIf("motionBlurSamplesPerFrame", function (v) { comp.motionBlurSamplesPerFrame = v; });
            setIf("motionBlurAdaptiveSampleLimit", function (v) { comp.motionBlurAdaptiveSampleLimit = v; });
            setIf("resolutionFactor", function (v) { comp.resolutionFactor = v; });
            setIf("displayStartTime", function (v) { comp.displayStartTime = v; });
            setIf("hideShyLayers", function (v) { comp.hideShyLayers = !!v; });
            setIf("motionBlurSwitch", function (v) { comp.motionBlur = !!v; });
            setIf("frameBlendingSwitch", function (v) { comp.frameBlending = !!v; });
            setIf("draft3d", function (v) { comp.draft3d = !!v; });
            setIf("preserveNestedFrameRate", function (v) { comp.preserveNestedFrameRate = !!v; });
            setIf("preserveNestedResolution", function (v) { comp.preserveNestedResolution = !!v; });
            if (args.openInViewer) { try { comp.openInViewer(); changed.push("openInViewer"); } catch (eV) {} }
            return ok({ message: "Comp settings updated", composition: { name: comp.name, id: comp.id }, changedProperties: changed });
        });
    });

    // ==================== BATCH 2: read side ====================

    // { comp..., layer..., path, includeChildren (default true), time (for valueAtTime) }
    reg("getProperty", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        var info = describeProperty(prop, args.includeChildren !== false);
        info.path = pathString(prop);
        if (args.time !== undefined && args.time !== null && isLeafProperty(prop)) {
            try { info.valueAtTime = prop.valueAtTime(parseFloat(args.time), false); } catch (eV) {}
        }
        return ok({ layer: { name: layer.name, index: layer.index }, property: info });
    });

    // { comp..., layer..., includeParams (default true) }
    reg("listLayerEffects", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var effectsGroup = layer.property("ADBE Effect Parade");
        if (!effectsGroup) { return ok({ layer: { name: layer.name }, count: 0, effects: [] }); }
        var effects = [];
        for (var i = 1; i <= effectsGroup.numProperties; i++) {
            var eff = effectsGroup.property(i);
            var entry = { index: i, name: eff.name, matchName: eff.matchName, enabled: eff.enabled };
            if (args.includeParams !== false) {
                entry.params = [];
                for (var j = 1; j <= eff.numProperties; j++) {
                    var p = eff.property(j);
                    if (p.propertyType !== PropertyType.PROPERTY) { continue; }
                    var pe = { name: p.name, matchName: p.matchName, value: serializeValue(p), numKeys: p.numKeys };
                    try { if (p.expression) { pe.expression = p.expression; } } catch (eE) {}
                    entry.params.push(pe);
                }
            }
            effects.push(entry);
        }
        return ok({ layer: { name: layer.name, index: layer.index }, count: effects.length, effects: effects });
    });

    // { comp..., layer..., path }
    reg("getKeyframes", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group, not a keyframable property"); }
        var interpNames = {};
        interpNames[KeyframeInterpolationType.LINEAR] = "linear";
        interpNames[KeyframeInterpolationType.BEZIER] = "bezier";
        interpNames[KeyframeInterpolationType.HOLD] = "hold";
        var keys = [];
        for (var k = 1; k <= prop.numKeys; k++) {
            var entry = { index: k, time: prop.keyTime(k), value: prop.keyValue(k) };
            try {
                entry.inInterpolation = interpNames[prop.keyInInterpolationType(k)];
                entry.outInterpolation = interpNames[prop.keyOutInterpolationType(k)];
            } catch (e1) {}
            try {
                var ei = prop.keyInTemporalEase(k);
                var eo = prop.keyOutTemporalEase(k);
                if (ei && ei.length) { entry.easeIn = { speed: ei[0].speed, influence: ei[0].influence }; }
                if (eo && eo.length) { entry.easeOut = { speed: eo[0].speed, influence: eo[0].influence }; }
            } catch (e2) {}
            keys.push(entry);
        }
        var res = { layer: { name: layer.name, index: layer.index }, property: { name: prop.name, matchName: prop.matchName }, numKeys: prop.numKeys, keys: keys };
        try { res.expression = prop.expression || ""; } catch (e3) {}
        return ok(res);
    });

    // {} — read what's selected in the UI
    reg("getSelection", function () {
        var res = { activeComp: null, selectedItems: [], selectedLayers: [], selectedProperties: [] };
        if (app.project.activeItem instanceof CompItem) {
            var comp = app.project.activeItem;
            res.activeComp = { name: comp.name, id: comp.id };
            var sl = comp.selectedLayers;
            for (var i = 0; i < sl.length; i++) {
                res.selectedLayers.push({ name: sl[i].name, index: sl[i].index });
            }
            try {
                var sp = comp.selectedProperties;
                for (var j = 0; j < sp.length; j++) {
                    res.selectedProperties.push({ name: sp[j].name, matchName: sp[j].matchName });
                }
            } catch (e1) {}
        }
        var sel = app.project.selection;
        for (var k = 0; k < sel.length; k++) {
            res.selectedItems.push(describeItem(sel[k]));
        }
        return ok(res);
    });

    // { comp... } — richer, any-comp version of getLayerInfo
    reg("listLayers", function (args) {
        var comp = needComp(args);
        var layers = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var l = comp.layer(i);
            var info = {
                index: l.index, name: l.name, enabled: l.enabled, locked: l.locked, shy: l.shy, solo: l.solo,
                threeDLayer: l.threeDLayer, inPoint: l.inPoint, outPoint: l.outPoint, startTime: l.startTime, stretch: l.stretch,
                parentIndex: l.parent ? l.parent.index : null,
                label: l.label,
                isNull: false, hasVideo: l.hasVideo
            };
            try { info.isNull = l.nullLayer; } catch (e1) {}
            try { if (l.source) { info.source = { id: l.source.id, name: l.source.name, isComp: (l.source instanceof CompItem) }; } } catch (e2) {}
            try { info.position = l.property("Position").value; } catch (e3) {}
            try { info.timeRemapEnabled = l.timeRemapEnabled; } catch (e4) {}
            layers.push(info);
        }
        return ok({ composition: { name: comp.name, id: comp.id, numLayers: comp.numLayers }, layers: layers });
    });

    // ==================== BATCH 3: expressions & keyframes (full control) ====================

    // { comp..., layer..., path, expression, enabled (default true) } — with error read-back
    reg("setExpressionByPath", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group; expressions go on leaf properties"); }
        if (!prop.canSetExpression) { fail("Property '" + prop.name + "' does not support expressions"); }
        return undo("setExpressionByPath", function () {
            prop.expression = (args.expression !== undefined && args.expression !== null) ? args.expression : "";
            if (args.enabled !== undefined && args.enabled !== null) {
                try { prop.expressionEnabled = !!args.enabled; } catch (e1) {}
            }
            var err = "";
            try { err = prop.expressionError || ""; } catch (e2) {}
            var res = {
                message: prop.expression === "" ? "Expression removed" : (err ? "Expression set but AE reports an error (it may be disabled)" : "Expression set and evaluating"),
                layer: { name: layer.name, index: layer.index },
                property: { name: prop.name, matchName: prop.matchName },
                expression: prop.expression,
                expressionEnabled: prop.expressionEnabled,
                expressionError: err
            };
            if (err) { res.status = "warning"; return JSON.stringify(res, null, 2); }
            return ok(res);
        });
    });

    // Recursively find the first leaf property whose name/matchName matches `name`.
    // Used as a convenience fallback for single-token paths like "Roundness" that
    // live nested inside a shape/effect group rather than at the layer's top level.
    function deepFindLeaf(root, name) {
        var target = String(name).toLowerCase();
        var hit = null;
        function walk(group) {
            for (var i = 1; i <= group.numProperties && !hit; i++) {
                var p = group.property(i);
                if (p.propertyType === PropertyType.PROPERTY) {
                    if (p.name.toLowerCase() === target || p.matchName.toLowerCase() === target) { hit = p; return; }
                } else {
                    walk(p);
                }
            }
        }
        walk(root);
        return hit;
    }

    // resolvePath, but if a single-segment path fails to resolve at the top level,
    // fall back to a recursive search for a leaf of that name anywhere in the tree.
    // This is what lets setLayerExpression/setLayerKeyframe reach a shape's
    // Size/Roundness or an effect parameter with just a name or a slash path.
    function resolvePropertyFlexible(layer, path) {
        try { return resolvePath(layer, path); }
        catch (e) {
            var seg = null;
            if (typeof path === "string" && path.indexOf("/") === -1) { seg = path; }
            else if (path instanceof Array && path.length === 1) { seg = path[0]; }
            if (seg !== null && typeof seg !== "number") {
                var f = deepFindLeaf(layer, seg);
                if (f) { return f; }
            }
            throw e;
        }
    }

    // { comp..., layer..., path|propertyName (name, slash-path, or array; reaches
    //   nested shape/effect/mask props), expression|expressionString ("" removes), enabled }
    // Overrides the panel's shallow (transform-only) builtin — command pack wins in dispatch.
    reg("setLayerExpression", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (!args.path) { fail("Provide 'path' or 'propertyName' (e.g. \"Position\", or \"Contents/Rectangle 1/Rectangle Path 1/Size\", or [\"Effects\",\"Gaussian Blur\",\"Blurriness\"])"); }
        var prop = resolvePropertyFlexible(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group; expressions go on leaf properties. Try a deeper path."); }
        if (!prop.canSetExpression) { fail("Property '" + prop.name + "' does not support expressions"); }
        var expr = (args.expression !== undefined && args.expression !== null) ? args.expression : "";
        return undo("setLayerExpression", function () {
            prop.expression = expr;
            if (args.enabled !== undefined && args.enabled !== null) { try { prop.expressionEnabled = !!args.enabled; } catch (e0) {} }
            var err = ""; try { err = prop.expressionError || ""; } catch (e1) {}
            var res = {
                message: expr === "" ? "Expression removed" : (err ? "Expression set but AE reports an error (it may be disabled)" : "Expression set and evaluating"),
                layer: { name: layer.name, index: layer.index },
                property: { name: prop.name, matchName: prop.matchName, path: pathString(prop) },
                expression: prop.expression, expressionError: err
            };
            if (err) { res.status = "warning"; return JSON.stringify(res, null, 2); }
            return ok(res);
        });
    });

    // { comp..., layer..., path|propertyName (nested ok), time (seconds), value (optional
    //   -> uses current value at time), interpolation ("linear"|"bezier"|"hold") }
    reg("setLayerKeyframe", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (!args.path) { fail("Provide 'path' or 'propertyName' (nested paths like \"Contents/Rectangle 1/Rectangle Path 1/Size\" are supported)"); }
        if (args.time === undefined || args.time === null) { fail("Provide 'time' (seconds)"); }
        var prop = resolvePropertyFlexible(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group, not a keyframable property"); }
        if (!prop.canVaryOverTime) { fail("Property '" + prop.name + "' cannot be keyframed"); }
        return undo("setLayerKeyframe", function () {
            var value = (args.value !== undefined && args.value !== null) ? coerceValue(prop, args.value) : prop.valueAtTime(parseFloat(args.time), false);
            prop.setValueAtTime(parseFloat(args.time), value);
            var keyIndex = prop.nearestKeyIndex(parseFloat(args.time));
            if (args.interpolation) {
                var interp = { "linear": KeyframeInterpolationType.LINEAR, "bezier": KeyframeInterpolationType.BEZIER, "hold": KeyframeInterpolationType.HOLD };
                if (interp[args.interpolation] !== undefined) { try { prop.setInterpolationTypeAtKey(keyIndex, interp[args.interpolation], interp[args.interpolation]); } catch (eI) {} }
            }
            return ok({
                message: "Keyframe set", layer: { name: layer.name, index: layer.index },
                property: { name: prop.name, matchName: prop.matchName, path: pathString(prop) },
                time: parseFloat(args.time), keyIndex: keyIndex, numKeys: prop.numKeys
            });
        });
    });

    // { comp..., layer..., path }
    reg("getExpression", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        return ok({
            layer: { name: layer.name, index: layer.index },
            property: { name: prop.name, matchName: prop.matchName },
            expression: prop.expression || "",
            expressionEnabled: prop.expressionEnabled,
            expressionError: prop.expressionError || "",
            canSetExpression: prop.canSetExpression
        });
    });

    // { comp..., layer..., path, enabled }
    reg("setExpressionEnabled", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        return undo("setExpressionEnabled", function () {
            prop.expressionEnabled = !!args.enabled;
            return ok({ property: prop.name, expressionEnabled: prop.expressionEnabled, expressionError: prop.expressionError || "" });
        });
    });

    function walkExpressions(group, basePath, out, errorsOnly) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            var path = basePath.concat([p.name]);
            if (p.propertyType === PropertyType.PROPERTY) {
                var expr = "";
                try { expr = p.expression || ""; } catch (e1) {}
                if (expr !== "") {
                    var err = "";
                    try { err = p.expressionError || ""; } catch (e2) {}
                    if (!errorsOnly || err !== "") {
                        out.push({ path: path, matchName: p.matchName, expression: expr, enabled: p.expressionEnabled, error: err });
                    }
                }
            } else {
                walkExpressions(p, path, out, errorsOnly);
            }
        }
    }

    // { comp..., layerIndex|layerName (optional — whole comp if omitted), errorsOnly (bool) }
    reg("listExpressions", function (args) {
        var comp = needComp(args);
        var results = [];
        var errorsOnly = !!args.errorsOnly;
        if (args.layerIndex !== undefined || args.layerName) {
            var layer = needLayer(comp, args);
            var found = [];
            walkExpressions(layer, [], found, errorsOnly);
            results.push({ layer: layer.name, layerIndex: layer.index, expressions: found });
        } else {
            for (var i = 1; i <= comp.numLayers; i++) {
                var found2 = [];
                walkExpressions(comp.layer(i), [], found2, errorsOnly);
                if (found2.length) { results.push({ layer: comp.layer(i).name, layerIndex: i, expressions: found2 }); }
            }
        }
        var total = 0;
        for (var j = 0; j < results.length; j++) { total += results[j].expressions.length; }
        return ok({
            composition: { name: comp.name, id: comp.id },
            expressionEngine: app.project.expressionEngine,
            total: total, errorsOnly: errorsOnly, layers: results
        });
    });

    // { comp... } — every failing expression in a comp
    reg("getExpressionErrors", function (args) {
        args.errorsOnly = true;
        return commandRegistry["listExpressions"](args);
    });

    // { comp..., layer..., path, times: [..] or {start, end, step}, preExpression (default false = post-expression) }
    reg("sampleProperty", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        var times = [];
        if (args.times && args.times.length !== undefined && typeof args.times !== "string" && !args.times.start) {
            times = args.times;
        } else if (args.times && args.times.start !== undefined) {
            var step = args.times.step || (1 / comp.frameRate);
            for (var t = args.times.start; t <= args.times.end + 0.0001; t += step) { times.push(t); }
        } else {
            times = [comp.time];
        }
        if (times.length > 2000) { fail("Too many sample times (max 2000)"); }
        var pre = (args.preExpression === true);
        var samples = [];
        for (var i = 0; i < times.length; i++) {
            var sv = prop.valueAtTime(times[i], pre);
            // Text documents can't go through JSON as-is (AE 26.5 throws on box-text fields of point text)
            if (sv instanceof TextDocument) {
                var td = { _type: "textDocument", text: sv.text };
                try { td.font = sv.font; td.fontSize = sv.fontSize; } catch (eTd) {}
                sv = td;
            }
            samples.push({ time: times[i], value: sv });
        }
        return ok({
            property: { name: prop.name, matchName: prop.matchName },
            preExpression: pre, count: samples.length, samples: samples
        });
    });

    // { comp..., layer..., path, frameStep (default 1), removeExpression (default true) } — bake expression to keyframes
    reg("bakeExpression", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        var expr = "";
        try { expr = prop.expression || ""; } catch (e1) {}
        if (expr === "") { fail("Property has no expression to bake"); }
        return undo("bakeExpression", function () {
            var step = (args.frameStep || 1) / comp.frameRate;
            var start = Math.max(layer.inPoint, 0);
            var end = Math.min(layer.outPoint, comp.duration);
            var values = [];
            var times = [];
            for (var t = start; t <= end + 0.0001; t += step) {
                times.push(t);
                values.push(prop.valueAtTime(t, false)); // post-expression
            }
            try { prop.setValuesAtTimes(times, values); }
            catch (eBulk) {
                for (var i = 0; i < times.length; i++) { prop.setValueAtTime(times[i], values[i]); }
            }
            if (args.removeExpression !== false) { prop.expression = ""; }
            return ok({
                message: "Expression baked to " + times.length + " keyframes" + (args.removeExpression !== false ? " and removed" : ""),
                property: prop.name, keyframes: times.length, timeRange: [start, end]
            });
        });
    });

    // { comp..., layer..., path, time, value, interpolation ("linear"|"bezier"|"hold"), easeIn {speed, influence}, easeOut {...} }
    reg("setKeyframeByPath", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        if (!prop.canVaryOverTime) { fail("Property '" + prop.name + "' cannot be keyframed"); }
        if (args.time === undefined || args.time === null) { fail("Provide 'time' (seconds)"); }
        return undo("setKeyframeByPath", function () {
            var value = (args.value !== undefined && args.value !== null) ? coerceValue(prop, args.value) : prop.valueAtTime(args.time, false);
            prop.setValueAtTime(args.time, value);
            var keyIndex = prop.nearestKeyIndex(args.time);
            var warnings = [];
            if (args.interpolation) {
                var interp = { "linear": KeyframeInterpolationType.LINEAR, "bezier": KeyframeInterpolationType.BEZIER, "hold": KeyframeInterpolationType.HOLD };
                if (interp[args.interpolation] === undefined) { fail("interpolation must be linear|bezier|hold"); }
                try { prop.setInterpolationTypeAtKey(keyIndex, interp[args.interpolation], interp[args.interpolation]); }
                catch (eI) { warnings.push("interpolation: " + eI.toString()); }
            }
            if (args.easeIn || args.easeOut) {
                var makeEase = function (e) { return new KeyframeEase(e && e.speed !== undefined ? e.speed : 0, e && e.influence !== undefined ? Math.max(0.1, e.influence) : 33.33); };
                var inE = makeEase(args.easeIn || args.easeOut);
                var outE = makeEase(args.easeOut || args.easeIn);
                // temporal ease dimension count varies: spatial=1, otherwise matches value dims
                var applied = false;
                var dims = [1, 2, 3];
                for (var d = 0; d < dims.length && !applied; d++) {
                    var inArr = []; var outArr = [];
                    for (var n = 0; n < dims[d]; n++) { inArr.push(inE); outArr.push(outE); }
                    try { prop.setTemporalEaseAtKey(keyIndex, inArr, outArr); applied = true; } catch (eE) {}
                }
                if (!applied) { warnings.push("ease could not be applied"); }
                else if (!args.interpolation) {
                    try { prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER); } catch (eB) {}
                }
            }
            return ok({
                message: "Keyframe set", property: prop.name, keyIndex: keyIndex, time: prop.keyTime(keyIndex),
                numKeys: prop.numKeys, warnings: warnings
            });
        });
    });

    // { comp..., layer..., path, all (bool) | times: [..] | indexRange: [from, to] }
    reg("removeKeyframes", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        return undo("removeKeyframes", function () {
            var removed = 0;
            if (args.all) {
                while (prop.numKeys > 0) { prop.removeKey(1); removed++; }
            } else if (args.times && args.times.length) {
                for (var i = 0; i < args.times.length; i++) {
                    if (prop.numKeys === 0) { break; }
                    var k = prop.nearestKeyIndex(args.times[i]);
                    if (Math.abs(prop.keyTime(k) - args.times[i]) < (0.5 / comp.frameRate)) { prop.removeKey(k); removed++; }
                }
            } else if (args.indexRange && args.indexRange.length === 2) {
                for (var j = Math.min(args.indexRange[1], prop.numKeys); j >= Math.max(1, args.indexRange[0]); j--) {
                    prop.removeKey(j); removed++;
                }
            } else { fail("Provide all:true, times:[..], or indexRange:[from,to]"); }
            return ok({ message: removed + " keyframe(s) removed", property: prop.name, remaining: prop.numKeys });
        });
    });

    // { comp..., layer..., separate (bool) } — separate position dimensions
    reg("separateDimensions", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var pos = layer.property("Position");
        if (!pos.isSeparationLeader) { fail("Position on this layer cannot separate dimensions"); }
        return undo("separateDimensions", function () {
            pos.dimensionsSeparated = !!args.separate;
            return ok({ message: "Dimensions " + (pos.dimensionsSeparated ? "separated" : "joined"), layer: layer.name });
        });
    });

    // { comp..., layer..., path, value, time (optional -> keyframe at time instead of static set) } — generic setter
    reg("setPropertyValue", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group; use addProperty to add children or target a leaf"); }
        if (args.value === undefined) { fail("Provide 'value'"); }
        return undo("setPropertyValue", function () {
            var v = coerceValue(prop, args.value);
            if (args.time !== undefined && args.time !== null) { prop.setValueAtTime(args.time, v); }
            else { prop.setValue(v); }
            return ok({
                message: (args.time !== undefined && args.time !== null) ? "Value keyframed at " + args.time + "s" : "Value set",
                property: { name: prop.name, matchName: prop.matchName }, value: serializeValue(prop)
            });
        });
    });

    // { comp..., layer..., path (to a Shape/Path property e.g. ["Masks","Mask 1","Mask Path"] or shape contents Path),
    //   vertices, inTangents, outTangents, closed, time (optional -> keyframe) }
    reg("setShapePath", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop) || prop.propertyValueType !== PropertyValueType.SHAPE) {
            fail("Path must resolve to a Shape property (mask path or shape layer Path)");
        }
        if (!args.vertices || args.vertices.length < 2) { fail("Provide 'vertices' (array of [x,y], min 2)"); }
        return undo("setShapePath", function () {
            var s = buildShape(args);
            if (args.time !== undefined && args.time !== null) { prop.setValueAtTime(args.time, s); }
            else { prop.setValue(s); }
            return ok({
                message: (args.time !== undefined && args.time !== null) ? "Shape keyframed at " + args.time + "s" : "Shape set",
                property: prop.name, vertices: args.vertices.length, closed: s.closed, numKeys: prop.numKeys
            });
        });
    });

    // { comp..., layer..., groupPath (path to an indexed group, e.g. ["Text","Animators"] or ["Contents"]), matchName, name (optional rename) }
    // Adds text animators, shape operators (e.g. "ADBE Vector Filter - Trim"), shape groups, selectors, etc.
    reg("addProperty", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var group = args.groupPath ? resolvePath(layer, args.groupPath) : layer;
        if (isLeafProperty(group)) { fail("groupPath resolves to a leaf property, not a group"); }
        if (!args.matchName) { fail("Provide 'matchName' (e.g. 'ADBE Text Animator', 'ADBE Vector Filter - Trim')"); }
        if (!group.canAddProperty(args.matchName)) {
            fail("Cannot add '" + args.matchName + "' to group '" + group.name + "'");
        }
        return undo("addProperty", function () {
            var added = group.addProperty(args.matchName);
            if (args.name) { try { added.name = args.name; } catch (eN) {} }
            return ok({
                message: "Property added",
                added: { name: added.name, matchName: added.matchName, index: added.propertyIndex },
                group: group.name
            });
        });
    });

    // { comp..., layer..., path } — remove a property/effect/animator/operator
    reg("removeProperty", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        var name = prop.name;
        return undo("removeProperty", function () {
            prop.remove();
            return ok({ message: "Removed '" + name + "'" });
        });
    });

    // { effectIndex or effectName, comp..., layer..., enabled / newIndex } — toggle or reorder effects
    reg("setEffectState", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var effects = layer.property("ADBE Effect Parade");
        if (!effects) { fail("Layer has no effects group"); }
        var eff = null;
        if (args.effectIndex) { eff = effects.property(args.effectIndex); }
        else if (args.effectName) {
            for (var i = 1; i <= effects.numProperties; i++) {
                if (effects.property(i).name === args.effectName || effects.property(i).matchName === args.effectName) { eff = effects.property(i); break; }
            }
        }
        if (!eff) { fail("Effect not found"); }
        return undo("setEffectState", function () {
            var changed = [];
            if (args.enabled !== undefined && args.enabled !== null) { eff.enabled = !!args.enabled; changed.push("enabled"); }
            if (args.newIndex !== undefined && args.newIndex !== null) { eff.moveTo(args.newIndex); changed.push("moved"); }
            return ok({ message: "Effect updated", effect: { name: eff.name, index: eff.propertyIndex, enabled: eff.enabled }, changedProperties: changed });
        });
    });

    // ==================== BATCH 4: project, items, markers, output ====================

    function markerGroup(args, comp) {
        if (args.layerIndex !== undefined || args.layerName) {
            var layer = needLayer(comp, args);
            return { prop: layer.property("Marker"), owner: "layer '" + layer.name + "'" };
        }
        return { prop: comp.markerProperty, owner: "comp '" + comp.name + "'" };
    }

    // { comp..., layerIndex|layerName (optional -> layer marker; else comp marker), time, comment, duration, chapter, url, cuePointName, label }
    reg("setMarker", function (args) {
        var comp = needComp(args);
        var mg = markerGroup(args, comp);
        if (args.time === undefined || args.time === null) { fail("Provide 'time' (seconds)"); }
        return undo("setMarker", function () {
            var m = new MarkerValue(args.comment || "");
            if (args.duration !== undefined && args.duration !== null) { m.duration = args.duration; }
            if (args.chapter) { m.chapter = args.chapter; }
            if (args.url) { m.url = args.url; }
            if (args.cuePointName) { m.cuePointName = args.cuePointName; }
            if (args.label !== undefined && args.label !== null) { try { m.label = args.label; } catch (eL) {} }
            mg.prop.setValueAtTime(args.time, m);
            return ok({ message: "Marker set on " + mg.owner + " at " + args.time + "s", numMarkers: mg.prop.numKeys });
        });
    });

    // { comp..., layerIndex|layerName (optional) }
    reg("listMarkers", function (args) {
        var comp = needComp(args);
        var mg = markerGroup(args, comp);
        var markers = [];
        for (var i = 1; i <= mg.prop.numKeys; i++) {
            var v = mg.prop.keyValue(i);
            markers.push({ index: i, time: mg.prop.keyTime(i), comment: v.comment, duration: v.duration, chapter: v.chapter, url: v.url });
        }
        return ok({ owner: mg.owner, count: markers.length, markers: markers });
    });

    // { comp..., layerIndex|layerName (optional), index | time }
    reg("removeMarker", function (args) {
        var comp = needComp(args);
        var mg = markerGroup(args, comp);
        return undo("removeMarker", function () {
            var idx = args.index;
            if ((idx === undefined || idx === null) && args.time !== undefined && args.time !== null) {
                idx = mg.prop.nearestKeyIndex(args.time);
            }
            if (!idx || idx < 1 || idx > mg.prop.numKeys) { fail("Marker not found"); }
            var t = mg.prop.keyTime(idx);
            mg.prop.removeKey(idx);
            return ok({ message: "Marker at " + t + "s removed from " + mg.owner, remaining: mg.prop.numKeys });
        });
    });

    // { comp..., orientation: "horizontal"|"vertical", position (px) } / list / remove by index
    reg("addGuide", function (args) {
        var comp = needComp(args);
        if (typeof comp.addGuide !== "function") { fail("Guides API requires AE 16.1+"); }
        if (args.position === undefined || args.position === null) { fail("Provide 'position' (pixels)"); }
        var orientation = (args.orientation === "vertical") ? 1 : 0;
        return undo("addGuide", function () {
            var idx = comp.addGuide(orientation, args.position);
            return ok({ message: "Guide added", guideIndex: idx, orientation: args.orientation || "horizontal", position: args.position });
        });
    });

    reg("listGuides", function (args) {
        var comp = needComp(args);
        var guides = [];
        try {
            for (var i = 0; i < comp.guides.length; i++) {
                guides.push({ index: i, orientation: comp.guides[i].orientationType === 1 ? "vertical" : "horizontal", position: comp.guides[i].position });
            }
        } catch (e) { fail("Guides API requires AE 16.1+"); }
        return ok({ composition: comp.name, count: guides.length, guides: guides });
    });

    reg("removeGuide", function (args) {
        var comp = needComp(args);
        if (typeof comp.removeGuide !== "function") { fail("Guides API requires AE 16.1+"); }
        if (args.index === undefined || args.index === null) { fail("Provide 'index' (from listGuides)"); }
        return undo("removeGuide", function () {
            comp.removeGuide(args.index);
            return ok({ message: "Guide removed" });
        });
    });

    // { itemId|itemName } — permanently delete a project item
    reg("deleteItem", function (args) {
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { fail("Item not found: " + (args.itemName || args.itemId)); }
        var info = describeItem(item);
        return undo("deleteItem", function () {
            item.remove();
            return ok({ message: "Item deleted (was used by any comps referencing it!)", deleted: info });
        });
    });

    // { itemId|itemName, newName }
    reg("renameItem", function (args) {
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { fail("Item not found"); }
        if (!args.newName) { fail("Provide 'newName'"); }
        var oldName = item.name;
        return undo("renameItem", function () {
            item.name = args.newName;
            return ok({ message: "Renamed", from: oldName, to: item.name, id: item.id });
        });
    });

    // { comp..., suffix (default " copy") or newName (root only), folderName } — deep duplicate incl. nested comps
    reg("duplicateCompositionDeep", function (args) {
        var comp = needComp(args);
        var suffix = args.suffix || " copy";
        return undo("duplicateCompositionDeep", function () {
            var cache = {};
            var duplicated = [];
            function dupDeep(c) {
                if (cache[c.id]) { return cache[c.id]; }
                var d = c.duplicate();
                d.name = c.name + suffix;
                cache[c.id] = d;
                duplicated.push({ from: c.name, to: d.name, id: d.id });
                for (var i = 1; i <= d.numLayers; i++) {
                    var l = d.layer(i);
                    try {
                        if (l.source && l.source instanceof CompItem && !cache[l.source.id]) {
                            var childDup = dupDeep(l.source);
                            l.replaceSource(childDup, true);
                        } else if (l.source && l.source instanceof CompItem && cache[l.source.id]) {
                            l.replaceSource(cache[l.source.id], true);
                        }
                    } catch (eL) {}
                }
                return d;
            }
            var root = dupDeep(comp);
            if (args.newName) { root.name = args.newName; }
            if (args.folderName) {
                var folder = null;
                for (var f = 1; f <= app.project.numItems; f++) {
                    var it = app.project.item(f);
                    if (it instanceof FolderItem && it.name === args.folderName) { folder = it; break; }
                }
                if (!folder) { folder = app.project.items.addFolder(args.folderName); }
                for (var d2 = 0; d2 < duplicated.length; d2++) {
                    var itm = findProjectItem(duplicated[d2].id);
                    if (itm) { itm.parentFolder = folder; }
                }
            }
            return ok({ message: "Deep duplicate: " + duplicated.length + " comp(s)", root: describeItem(root), duplicated: duplicated });
        });
    });

    // { itemId|itemName, alphaMode ("straight"|"premultiplied"|"ignore"), premultColor, guessAlpha (bool),
    //   fieldSeparation ("upper"|"lower"|"off"), loop (int), pixelAspect, conformFrameRate }
    reg("setFootageInterpretation", function (args) {
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { fail("Item not found"); }
        if (!(item instanceof FootageItem)) { fail("Item is not footage"); }
        var src = item.mainSource;
        return undo("setFootageInterpretation", function () {
            var changed = [];
            if (args.guessAlpha) { try { src.guessAlphaMode(); changed.push("guessAlpha"); } catch (e0) { changed.push("guessAlpha FAILED"); } }
            if (args.alphaMode) {
                var am = { "straight": AlphaMode.STRAIGHT, "premultiplied": AlphaMode.PREMULTIPLIED, "ignore": AlphaMode.IGNORE };
                if (am[args.alphaMode] === undefined) { fail("alphaMode must be straight|premultiplied|ignore"); }
                src.alphaMode = am[args.alphaMode]; changed.push("alphaMode");
            }
            if (args.premultColor) { src.premulColor = args.premultColor; changed.push("premultColor"); }
            if (args.fieldSeparation) {
                var fs = { "upper": FieldSeparationType.UPPER_FIELD_FIRST, "lower": FieldSeparationType.LOWER_FIELD_FIRST, "off": FieldSeparationType.OFF };
                if (fs[args.fieldSeparation] === undefined) { fail("fieldSeparation must be upper|lower|off"); }
                src.fieldSeparationType = fs[args.fieldSeparation]; changed.push("fieldSeparation");
            }
            if (args.loop !== undefined && args.loop !== null) { try { src.loop = args.loop; changed.push("loop"); } catch (eLp) { changed.push("loop FAILED (stills/comps can't loop)"); } }
            if (args.pixelAspect !== undefined && args.pixelAspect !== null) { item.pixelAspect = args.pixelAspect; changed.push("pixelAspect"); }
            if (args.conformFrameRate !== undefined && args.conformFrameRate !== null) { src.conformFrameRate = args.conformFrameRate; changed.push("conformFrameRate"); }
            return ok({ message: "Interpretation updated", item: describeItem(item), changedProperties: changed });
        });
    });

    // { path (optional — save-as if given) }
    reg("saveProject", function (args) {
        if (args.path) {
            var f = new File(args.path);
            app.project.save(f);
            return ok({ message: "Project saved as", path: f.fsName });
        }
        if (!app.project.file) { fail("Project has never been saved — provide 'path' for save-as"); }
        app.project.save();
        return ok({ message: "Project saved", path: app.project.file.fsName });
    });

    // { path } — opens another project (current project closes; unsaved changes prompt AE UI!)
    reg("openProject", function (args) {
        if (!args.path) { fail("Provide 'path' to a .aep file"); }
        var f = new File(args.path);
        if (!f.exists) { fail("File not found: " + args.path); }
        var proj = app.open(f);
        return ok({ message: "Project opened", name: proj.file ? proj.file.name : "?", numItems: proj.numItems });
    });

    // { itemId|itemName, proxyPath | none: true, sequence (bool) }
    reg("setProxy", function (args) {
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { fail("Item not found"); }
        return undo("setProxy", function () {
            if (args.none) { item.setProxyToNone(); return ok({ message: "Proxy removed", item: item.name }); }
            if (!args.proxyPath) { fail("Provide 'proxyPath' or none:true"); }
            var f = new File(args.proxyPath);
            if (!f.exists) { fail("Proxy file not found: " + args.proxyPath); }
            if (args.sequence) { item.setProxyWithSequence(f, args.forceAlphabetical !== false); }
            else { item.setProxy(f); }
            return ok({ message: "Proxy set", item: item.name, proxy: f.fsName });
        });
    });

    // { action: "removeUnused" | "consolidate" | "reduce", itemIds (for reduce) }
    reg("projectCleanup", function (args) {
        return undo("projectCleanup", function () {
            if (args.action === "removeUnused") {
                var n = app.project.removeUnusedFootage();
                return ok({ message: n + " unused footage item(s) removed" });
            }
            if (args.action === "consolidate") {
                var c = app.project.consolidateFootage();
                return ok({ message: c + " duplicate footage item(s) consolidated" });
            }
            if (args.action === "reduce") {
                if (!args.itemIds || !args.itemIds.length) { fail("Provide 'itemIds' of comps to keep"); }
                var keep = [];
                for (var i = 0; i < args.itemIds.length; i++) {
                    var it = findProjectItem(args.itemIds[i]);
                    if (it) { keep.push(it); }
                }
                var r = app.project.reduceProject(keep);
                return ok({ message: "Project reduced; " + r + " item(s) removed", kept: keep.length });
            }
            fail("action must be removeUnused|consolidate|reduce");
        });
    });

    // {} / { bitsPerChannel (8|16|32), expressionEngine ("extendscript"|"javascript-1.0"), linearBlending (bool), timeDisplay ("timecode"|"frames") }
    reg("getProjectSettings", function () {
        var p = app.project;
        var res = {
            bitsPerChannel: p.bitsPerChannel,
            expressionEngine: p.expressionEngine,
            linearBlending: p.linearBlending,
            timeDisplayType: p.timeDisplayType === TimeDisplayType.FRAMES ? "frames" : "timecode",
            file: p.file ? p.file.fsName : null,
            numItems: p.numItems
        };
        try { res.workingSpace = p.workingSpace; res.workingGamma = p.workingGamma; } catch (e1) {}
        return ok(res);
    });

    reg("setProjectSettings", function (args) {
        return undo("setProjectSettings", function () {
            var changed = [];
            if (args.bitsPerChannel !== undefined && args.bitsPerChannel !== null) { app.project.bitsPerChannel = args.bitsPerChannel; changed.push("bitsPerChannel"); }
            if (args.expressionEngine) { app.project.expressionEngine = args.expressionEngine; changed.push("expressionEngine"); }
            if (args.linearBlending !== undefined && args.linearBlending !== null) { app.project.linearBlending = !!args.linearBlending; changed.push("linearBlending"); }
            if (args.workingSpace !== undefined && args.workingSpace !== null) { try { app.project.workingSpace = args.workingSpace; changed.push("workingSpace"); } catch (eW) { changed.push("workingSpace FAILED: " + eW.toString()); } }
            if (args.timeDisplay) {
                app.project.timeDisplayType = (args.timeDisplay === "frames") ? TimeDisplayType.FRAMES : TimeDisplayType.TIMECODE;
                changed.push("timeDisplay");
            }
            return ok({ message: "Project settings updated", changedProperties: changed, expressionEngine: app.project.expressionEngine });
        });
    });

    // { comp..., layer..., path, controlName (optional) } — add property to Essential Graphics
    reg("addToEssentialGraphics", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path must resolve to a leaf property"); }
        if (!prop.canAddToMotionGraphicsTemplate(comp)) { fail("Property '" + prop.name + "' cannot be added to Essential Graphics for this comp"); }
        return undo("addToEssentialGraphics", function () {
            var added;
            if (args.controlName && typeof prop.addToMotionGraphicsTemplateAs === "function") {
                added = prop.addToMotionGraphicsTemplateAs(comp, args.controlName);
            } else {
                added = prop.addToMotionGraphicsTemplate(comp);
            }
            return ok({ message: "Added to Essential Graphics", property: prop.name, success: added });
        });
    });

    // { comp..., templateName (optional set first), path, overwrite (default true) }
    reg("exportMogrt", function (args) {
        var comp = needComp(args);
        if (!args.path) { fail("Provide 'path' for the .mogrt file"); }
        return undo("exportMogrt", function () {
            if (args.templateName) { comp.motionGraphicsTemplateName = args.templateName; }
            var success = comp.exportAsMotionGraphicsTemplate(args.overwrite !== false, args.path);
            if (!success) { fail("Export failed (AE returned false)"); }
            return ok({ message: "MOGRT exported", path: args.path, templateName: comp.motionGraphicsTemplateName });
        });
    });

    // ES3-safe base64 encoder (ExtendScript has no btoa). Operates on a BINARY
    // string where each char code is one byte (0-255). Array-join, not string
    // concat, so multi-MB PNGs encode without O(n^2) blowup.
    var B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    function base64Encode(input) {
        var out = [];
        var i = 0, len = input.length;
        while (i < len) {
            var c1 = input.charCodeAt(i++) & 0xff;
            if (i === len) {
                out.push(B64_CHARS.charAt(c1 >> 2));
                out.push(B64_CHARS.charAt((c1 & 0x3) << 4));
                out.push("==");
                break;
            }
            var c2 = input.charCodeAt(i++) & 0xff;
            if (i === len) {
                out.push(B64_CHARS.charAt(c1 >> 2));
                out.push(B64_CHARS.charAt(((c1 & 0x3) << 4) | ((c2 & 0xF0) >> 4)));
                out.push(B64_CHARS.charAt((c2 & 0xF) << 2));
                out.push("=");
                break;
            }
            var c3 = input.charCodeAt(i++) & 0xff;
            out.push(B64_CHARS.charAt(c1 >> 2));
            out.push(B64_CHARS.charAt(((c1 & 0x3) << 4) | ((c2 & 0xF0) >> 4)));
            out.push(B64_CHARS.charAt(((c2 & 0xF) << 2) | ((c3 & 0xC0) >> 6)));
            out.push(B64_CHARS.charAt(c3 & 0x3F));
        }
        return out.join("");
    }
    function fileToBase64(file) {
        file.encoding = "BINARY";
        if (!file.open("r")) { fail("Cannot open rendered PNG for reading: " + file.fsName); }
        var bin;
        try { bin = file.read(); } finally { file.close(); }
        return base64Encode(bin);
    }

    // Ensure a Folder exists; return its fsName or null if it can't be created.
    function ensureDir(pathStr) {
        try {
            var d = new Folder(pathStr);
            if (!d.exists) { d.create(); }
            return d.exists ? d.fsName : null;
        } catch (e) { return null; }
    }

    // Candidate directories AE is likely permitted to write to, best first.
    // Folder.temp has proven unreliable/unwritable for saveFrameToPng in some AE
    // builds, so we prefer the bridge folder and the project folder.
    function frameDirCandidates() {
        var out = [];
        try { var b = ensureDir(Folder.myDocuments.fsName + "/ae-mcp-bridge/frames"); if (b) { out.push(b); } } catch (e1) {}
        try { if (app.project.file) { out.push(app.project.file.parent.fsName); } } catch (e2) {}
        try { out.push(Folder.temp.fsName); } catch (e3) {}
        try { out.push(Folder.desktop.fsName); } catch (e4) {}
        return out;
    }

    // Reliable fallback: render ONE frame through the render queue to a PNG, then
    // read it back. saveFrameToPng writes empty/no file in some AE builds; the
    // render queue does not. Needs a PNG output-module template — auto-detected
    // from the available templates, or pass args.outputModuleTemplate.
    function renderFramePngViaQueue(comp, t, args) {
        var rq = app.project.renderQueue;
        var outDirName = ensureDir(Folder.myDocuments.fsName + "/ae-mcp-bridge/frames");
        if (!outDirName) { fail("Cannot create frames output folder for render queue"); }
        var outDir = new Folder(outDirName);
        var stamp = "rqframe-" + (new Date().getTime()) + "-" + Math.floor(Math.random() * 1e6);

        var item = rq.items.add(comp);
        var myIdx = rq.numItems; // add() appends at the end
        try {
            try { item.timeSpanStart = t; item.timeSpanDuration = comp.frameDuration; } catch (eTs) {}
            var om = item.outputModule(1);
            var tpl = args.outputModuleTemplate || args.outputModule || null;
            if (!tpl) {
                var ts = om.templates;
                for (var i = 0; i < ts.length; i++) { if (/png/i.test(ts[i])) { tpl = ts[i]; break; } }
            }
            if (tpl) { try { om.applyTemplate(tpl); } catch (eT) {} }
            om.file = new File(outDir.fsName + "/" + stamp + "_[#####].png");

            // Render ONLY our item (leave everything else unqueued for this pass).
            for (var j = 1; j <= rq.numItems; j++) {
                try {
                    var it = rq.item(j);
                    if (it.status === RQItemStatus.QUEUED || it.status === RQItemStatus.UNQUEUED) { it.render = (j === myIdx); }
                } catch (eR) {}
            }
            rq.render();

            var files = outDir.getFiles(function (f) { return (f instanceof File) && f.name.indexOf(stamp) === 0 && /\.png$/i.test(f.name); });
            if (!files || !files.length) {
                fail("Render queue produced no PNG at " + outDir.fsName + ". Pass 'outputModuleTemplate' naming a PNG/still output module. Available templates: " + om.templates.join(", "));
            }
            var produced = files[0];
            var sz = -1; try { sz = produced.length; } catch (eL) {}
            try { item.remove(); } catch (eRem) {}
            return { file: produced, bytes: sz, method: "renderQueue", cleanupFiles: files };
        } catch (e) {
            try { item.remove(); } catch (eRem2) {}
            throw e;
        }
    }

    // { comp..., time (default comp.time), outputPath (optional), returnBase64 (default false),
    //   method ("auto"|"saveFrameToPng"|"renderQueue", default auto), outputModuleTemplate,
    //   allowRenderQueue (default true), cleanup (default true when AE picked the path) }
    // When returnBase64 is set, the panel reads the rendered PNG and returns it inline as
    // base64 over the socket — so the MCP server never needs to share a filesystem with AE.
    // Tries comp.saveFrameToPng across writable dirs first; if that yields no bytes (a known
    // failure on some AE builds), falls back to a render-queue single-frame PNG.
    reg("saveFrameToPng", function (args) {
        var comp = needComp(args);
        var t = (args.time !== undefined && args.time !== null) ? parseFloat(args.time) : comp.time;
        var method = args.method || "auto";
        var attempts = [];
        var result = null;

        // Deferred mode (used by the MCP server's render-frame): saveFrameToPng renders
        // ASYNCHRONOUSLY in AE 2024+, and the file only appears after this script returns.
        // Waiting here, or starting a render-queue render while it is pending, deadlocks AE.
        // So start exactly one render and return; the server polls readFrameFile.
        if (args.deferred && method !== "renderQueue" && typeof comp.saveFrameToPng === "function") {
            var dirsD = frameDirCandidates();
            if (!dirsD.length) { fail("No writable folder for frames"); }
            var fD = new File(dirsD[0] + "/ae-mcp-frame-" + (new Date().getTime()) + ".png");
            try { comp.openInViewer(); } catch (eVD) {}
            comp.saveFrameToPng(t, fD);
            return ok({ pending: true, path: fD.fsName, composition: comp.name, compId: comp.id, time: t, method: "saveFrameToPng" });
        }

        // Method 1: comp.saveFrameToPng, trying multiple writable directories.
        if ((method === "auto" || method === "saveFrameToPng") && typeof comp.saveFrameToPng === "function") {
            try { comp.openInViewer(); } catch (eV) {} // some builds only render the active comp
            var targets = [];
            if (args.outputPath) { targets.push(new File(args.outputPath)); }
            else {
                var dirs = frameDirCandidates();
                for (var d = 0; d < dirs.length; d++) {
                    targets.push(new File(dirs[d] + "/ae-mcp-frame-" + (new Date().getTime()) + "-" + d + ".png"));
                }
            }
            for (var ti = 0; ti < targets.length && !result; ti++) {
                var f = targets[ti];
                try {
                    comp.saveFrameToPng(t, f);
                    var sz = -1; try { sz = f.length; } catch (eL2) {}
                    if (f.exists && sz > 0) { result = { file: f, bytes: sz, method: "saveFrameToPng", aePicked: !args.outputPath }; }
                    else { attempts.push({ method: "saveFrameToPng", path: f.fsName, bytes: sz }); }
                } catch (eS) {
                    attempts.push({ method: "saveFrameToPng", path: f.fsName, error: eS.toString() });
                }
            }
        }

        // Method 2: render queue (reliable when saveFrameToPng writes nothing).
        if (!result && method !== "saveFrameToPng" && args.allowRenderQueue !== false) {
            try { result = renderFramePngViaQueue(comp, t, args); }
            catch (eQ) { attempts.push({ method: "renderQueue", error: eQ.toString() }); }
        }

        if (!result) {
            fail("Could not render a frame at t=" + t + "s. Attempts: " + JSON.stringify(attempts));
        }

        var res = {
            message: "Frame rendered (" + result.method + ")", composition: comp.name, compId: comp.id,
            time: t, path: result.file.fsName, bytes: result.bytes, method: result.method, attempts: attempts
        };

        if (args.returnBase64) {
            res.imageBase64 = fileToBase64(result.file);
            res.mimeType = "image/png";
            if (args.cleanup !== false) {
                if (result.cleanupFiles) { for (var c = 0; c < result.cleanupFiles.length; c++) { try { result.cleanupFiles[c].remove(); } catch (eC) {} } }
                else if (result.aePicked) { try { result.file.remove(); } catch (eR2) {} }
            }
        } else if (!args.outputPath && result.method === "saveFrameToPng") {
            // legacy: no base64 requested and no explicit path — nothing to hand back
            fail("Provide 'outputPath' (or set returnBase64:true to get the frame inline)");
        }
        return ok(res);
    });

    // { path, base64 (default false), cleanup (delete after reading, default false) }
    // Polled by the server after a deferred saveFrameToPng: reports the file size, and
    // returns the PNG inline once the caller has seen the size settle.
    reg("readFrameFile", function (args) {
        if (!args.path) { fail("Provide 'path'"); }
        var f = new File(args.path);
        var bytes = f.exists ? f.length : 0;
        var res = { exists: f.exists, bytes: bytes };
        if (args.base64 && bytes > 0) {
            res.imageBase64 = fileToBase64(f);
            res.mimeType = "image/png";
            if (args.cleanup) { try { f.remove(); } catch (eRm) {} }
        }
        return ok(res);
    });

    // {} — purge caches
    reg("purgeMemory", function () {
        app.purge(PurgeTarget.ALL_CACHES);
        return ok({ message: "All caches purged" });
    });

    // { section, key, type ("string"|"long"|"float"|"bool"), value (omit to read) }
    reg("preference", function (args) {
        if (!args.section || !args.key) { fail("Provide 'section' and 'key'"); }
        var type = args.type || "string";
        var prefs = app.preferences;
        if (args.value === undefined) {
            var getters = { "string": "getPrefAsString", "long": "getPrefAsLong", "float": "getPrefAsFloat", "bool": "getPrefAsBool" };
            if (!prefs.havePref(args.section, args.key)) { fail("Preference not found: " + args.section + " / " + args.key); }
            return ok({ section: args.section, key: args.key, value: prefs[getters[type]](args.section, args.key) });
        }
        var setters = { "string": "savePrefAsString", "long": "savePrefAsLong", "float": "savePrefAsFloat", "bool": "savePrefAsBool" };
        prefs[setters[type]](args.section, args.key, args.value);
        prefs.saveToDisk();
        return ok({ message: "Preference saved", section: args.section, key: args.key, value: args.value });
    });

    // ==================== CREATIVE PACK: SIGHT ====================

    // { comp..., outputDir (required), prefix, times: [..] | count (evenly spaced over range), range: "workArea"|"comp" (default workArea) }
    // Renders N PNG frames. Assemble contact sheets / GIFs / metrics externally from the returned paths.
    reg("renderFrames", function (args) {
        var comp = needComp(args);
        if (typeof comp.saveFrameToPng !== "function") { fail("renderFrames requires AE 22.3+ (saveFrameToPng)"); }
        if (!args.outputDir) { fail("Provide 'outputDir'"); }
        var dir = new Folder(args.outputDir);
        if (!dir.exists) { if (!dir.create()) { fail("Cannot create outputDir: " + args.outputDir); } }
        var prefix = args.prefix || (comp.name.replace(/[^a-zA-Z0-9_-]/g, "_") + "_");
        var start, end;
        if (args.range === "comp") { start = 0; end = comp.duration; }
        else { start = comp.workAreaStart; end = comp.workAreaStart + comp.workAreaDuration; }
        var times = [];
        if (args.times && args.times.length) { times = args.times; }
        else {
            var count = args.count || 6;
            if (count === 1) { times = [start]; }
            else { for (var i = 0; i < count; i++) { times.push(start + (end - start) * i / (count - 1)); } }
        }
        if (times.length > 60) { fail("Max 60 frames per call"); }
        var files = [];
        for (var t = 0; t < times.length; t++) {
            var pad = ("0000" + t).slice(-4);
            var fp = dir.fsName + "/" + prefix + pad + "_t" + (Math.round(times[t] * 1000) / 1000) + "s.png";
            comp.saveFrameToPng(times[t], new File(fp));
            files.push(fp);
        }
        return ok({ message: files.length + " frame(s) rendered", composition: comp.name, times: times, files: files });
    });

    // ==================== CREATIVE PACK: RHYTHM & MOTION CRAFT ====================

    // { comp..., layer..., path, values: [..], times: [..] | {startTime, frameStep}, clearExisting (default false) }
    // Dense keyframe injection — the AI "draws" the motion curve.
    reg("applyValueCurve", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        if (!args.values || !args.values.length) { fail("Provide 'values' array"); }
        var times = [];
        if (args.times && args.times.length) { times = args.times; }
        else {
            var st = (args.startTime !== undefined && args.startTime !== null) ? args.startTime : layer.inPoint;
            var step = (args.frameStep || 1) / comp.frameRate;
            for (var i = 0; i < args.values.length; i++) { times.push(st + i * step); }
        }
        if (times.length !== args.values.length) { fail("times and values length mismatch"); }
        if (times.length > 5000) { fail("Max 5000 keyframes per call"); }
        return undo("applyValueCurve", function () {
            if (args.clearExisting) { while (prop.numKeys > 0) { prop.removeKey(1); } }
            try { prop.setValuesAtTimes(times, args.values); }
            catch (eBulk) { for (var j = 0; j < times.length; j++) { prop.setValueAtTime(times[j], args.values[j]); } }
            return ok({ message: times.length + " keyframes written", property: prop.name, timeRange: [times[0], times[times.length - 1]], numKeys: prop.numKeys });
        });
    });

    // { comp..., bpm, startTime (default workAreaStart), endTime (default workArea end), subdivision (1=beats, 4=16ths...), layerIndex|layerName (optional -> layer markers), labelEvery (mark bar starts, default 4) }
    reg("bpmMarkers", function (args) {
        var comp = needComp(args);
        if (!args.bpm || args.bpm <= 0) { fail("Provide 'bpm'"); }
        var mg = markerGroup(args, comp);
        var start = (args.startTime !== undefined && args.startTime !== null) ? args.startTime : comp.workAreaStart;
        var end = (args.endTime !== undefined && args.endTime !== null) ? args.endTime : comp.workAreaStart + comp.workAreaDuration;
        var beat = 60 / args.bpm / (args.subdivision || 1);
        var labelEvery = args.labelEvery || 4;
        return undo("bpmMarkers", function () {
            var n = 0;
            for (var t = start; t <= end + 0.0001; t += beat) {
                var m = new MarkerValue((n % (labelEvery * (args.subdivision || 1)) === 0) ? ("bar " + (Math.floor(n / (labelEvery * (args.subdivision || 1))) + 1)) : "");
                mg.prop.setValueAtTime(t, m);
                n++;
            }
            return ok({ message: n + " markers at " + args.bpm + " BPM on " + mg.owner, beatInterval: beat });
        });
    });

    // { comp..., layerIndices (default all unlocked), offsetSeconds | bpm+beatFraction, easeOffsets: "linear"|"in"|"out" (distribution of the stagger itself), mode: "startTime"|"inPoint", reverse }
    // ---- RENDER QUEUE: pick an output module that matches the file extension ----
    // Without a template AE keeps the default output module (often NotchLC/ProRes .mov) and
    // quietly swaps the requested extension, so "out.mp4" became "out.mov".
    var OM_BY_EXT = {
        mp4: [/H\.?264.*\b15 ?Mbps/i, /H\.?264.*\b(10|20|40) ?Mbps/i, /H\.?264/i, /H\.?265|HEVC/i], m4v: [/H\.?264/i],
        mov: [/Lossless with Alpha/i, /ProRes 4444/i, /High Quality with Alpha/i, /ProRes/i, /High Quality/i, /Lossless/i],
        png: [/PNG/i], tif: [/TIFF/i], tiff: [/TIFF/i], jpg: [/JPE?G/i], jpeg: [/JPE?G/i],
        wav: [/WAV/i, /Audio Only/i], aif: [/AIFF/i], aiff: [/AIFF/i], exr: [/EXR/i], dpx: [/DPX|Cineon/i]
    };
    function extOf(path) { var m = /\.([A-Za-z0-9]+)$/.exec(String(path || "")); return m ? m[1].toLowerCase() : ""; }
    function pickOmTemplate(templates, ext) {
        var pats = OM_BY_EXT[ext];
        if (!pats) { return null; }
        for (var p = 0; p < pats.length; p++) {
            for (var t = 0; t < templates.length; t++) {
                if (String(templates[t]).indexOf("_HIDDEN") === 0) { continue; }
                if (pats[p].test(templates[t])) { return templates[t]; }
            }
        }
        return null;
    }

    if (typeof addToRenderQueue === "function") {
        var panelAddToRenderQueue = addToRenderQueue;
        reg("addToRenderQueue", function (args) {
            var res = JSON.parse(panelAddToRenderQueue(args));
            if (res.status !== "success") { return JSON.stringify(res, null, 2); }
            var rq = app.project.renderQueue;
            var om = rq.item(rq.numItems).outputModule(1);
            res.warnings = res.warnings || [];
            var ext = extOf(args.outputPath);
            if (!(args.outputModuleTemplate || args.outputModule) && ext) {
                var tpl = pickOmTemplate(om.templates, ext);
                if (tpl) {
                    try {
                        om.applyTemplate(tpl);
                        om.file = new File(args.outputPath);
                        res.autoOutputModuleTemplate = tpl;
                    } catch (eA) { res.warnings.push("auto template '" + tpl + "' failed: " + eA.toString()); }
                } else {
                    res.warnings.push("No output module template matches ." + ext + "; pass outputModuleTemplate (see availableOutputModuleTemplates)");
                }
            }
            try {
                var got = extOf(om.file.fsName);
                if (ext && got && got !== ext) {
                    res.warnings.push("Output file is ." + got + ", not ." + ext + ": the output module's format doesn't produce ." + ext + ". Pick a matching outputModuleTemplate");
                }
                res.outputFile = om.file.fsName;
            } catch (eF) {}
            try { res.item = describeRQItem(rq.item(rq.numItems), rq.numItems); } catch (eD) {}
            return JSON.stringify(res, null, 2);
        });
    }

    if (typeof listRenderQueue === "function") {
        var panelListRenderQueue = listRenderQueue;
        // An empty queue has no item to read templates from: add the active (or first) comp briefly, read, remove.
        reg("listRenderQueue", function (args) {
            var res = JSON.parse(panelListRenderQueue(args));
            if (res.status !== "success" || res.availableOutputModuleTemplates) { return JSON.stringify(res, null, 2); }
            var comp = null;
            try { if (app.project.activeItem instanceof CompItem) { comp = app.project.activeItem; } } catch (e0) {}
            for (var i = 1; !comp && i <= app.project.numItems; i++) { if (app.project.item(i) instanceof CompItem) { comp = app.project.item(i); } }
            if (!comp) { return JSON.stringify(res, null, 2); }
            var tmp = null;
            try {
                tmp = app.project.renderQueue.items.add(comp);
                res.availableRenderSettingsTemplates = tmp.templates;
                res.availableOutputModuleTemplates = tmp.outputModule(1).templates;
            } catch (e1) {}
            try { if (tmp) { tmp.remove(); } } catch (e2) {}
            return JSON.stringify(res, null, 2);
        });
    }

    // Precomps and moving footage carry their timing in the source, so they stagger by startTime.
    // Everything else staggers its keyframes: the layer stays visible from its in-point
    // instead of popping on late (startTime also moves the in-point).
    function defaultStaggerMode(layer) {
        var src = null;
        try { src = layer.source; } catch (e) {}
        if (src && typeof CompItem !== "undefined" && src instanceof CompItem) { return "startTime"; }
        try { if (src && src.mainSource && !src.mainSource.isStill && src.hasVideo) { return "startTime"; } } catch (e2) {}
        return "keys";
    }

    function collectKeyed(group, out) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (!p) { continue; }
            if (p.propertyType === PropertyType.PROPERTY) {
                try { if (p.numKeys > 0) { out.push(p); } } catch (e) {}
            } else {
                collectKeyed(p, out);
            }
        }
        return out;
    }

    // Moves every key of a property by dt, keeping interpolation, temporal ease and spatial tangents.
    function shiftPropKeys(prop, dt) {
        var keys = [];
        var spatial = false;
        try { spatial = prop.isSpatial; } catch (e0) {}
        for (var k = 1; k <= prop.numKeys; k++) {
            var key = { time: prop.keyTime(k), value: prop.keyValue(k) };
            try { key.inI = prop.keyInInterpolationType(k); key.outI = prop.keyOutInterpolationType(k); } catch (e1) {}
            try { key.inE = prop.keyInTemporalEase(k); key.outE = prop.keyOutTemporalEase(k); } catch (e2) {}
            try { key.cont = prop.keyTemporalContinuous(k); key.autoB = prop.keyTemporalAutoBezier(k); } catch (e3) {}
            if (spatial) {
                try { key.inT = prop.keyInSpatialTangent(k); key.outT = prop.keyOutSpatialTangent(k); } catch (e4) {}
                try { key.sCont = prop.keySpatialContinuous(k); key.sAuto = prop.keySpatialAutoBezier(k); key.rov = prop.keyRoving(k); } catch (e5) {}
            }
            keys.push(key);
        }
        while (prop.numKeys > 0) { prop.removeKey(1); }
        for (var j = 0; j < keys.length; j++) { prop.setValueAtTime(keys[j].time + dt, keys[j].value); }
        for (var m = 0; m < keys.length; m++) {
            var K = keys[m], n = m + 1;
            try { if (K.inI !== undefined) { prop.setInterpolationTypeAtKey(n, K.inI, K.outI); } } catch (f1) {}
            try { if (K.inE || K.outE) { prop.setTemporalEaseAtKey(n, K.inE || K.outE, K.outE || K.inE); } } catch (f2) {}
            try { if (K.cont !== undefined) { prop.setTemporalContinuousAtKey(n, K.cont); prop.setTemporalAutoBezierAtKey(n, K.autoB); } } catch (f3) {}
            if (spatial) {
                try { if (K.inT) { prop.setSpatialTangentsAtKey(n, K.inT, K.outT); } } catch (f4) {}
                try { if (K.sCont !== undefined) { prop.setSpatialContinuousAtKey(n, K.sCont); prop.setSpatialAutoBezierAtKey(n, K.sAuto); } } catch (f5) {}
                try { if (K.rov) { prop.setRovingAtKey(n, true); } } catch (f6) {}
            }
        }
        return keys.length;
    }

    function shiftLayerKeys(layer, dt) {
        if (Math.abs(dt) < 1e-9) { return 0; }
        var props = collectKeyed(layer, []);
        var count = 0;
        for (var i = 0; i < props.length; i++) { count += shiftPropKeys(props[i], dt); }
        return count;
    }

    reg("staggerLayers", function (args) {
        var comp = needComp(args);
        var indices = args.layerIndices;
        if (!indices || !indices.length) {
            indices = [];
            for (var i = 1; i <= comp.numLayers; i++) { if (!comp.layer(i).locked) { indices.push(i); } }
        }
        var step = args.offsetSeconds;
        if ((step === undefined || step === null) && args.bpm) { step = (60 / args.bpm) * (args.beatFraction || 1); }
        if (step === undefined || step === null) { fail("Provide 'offsetSeconds' or 'bpm' (+beatFraction)"); }
        return undo("staggerLayers", function () {
            var n = indices.length;
            var moved = [];
            for (var k = 0; k < n; k++) {
                var pos = args.reverse ? (n - 1 - k) : k;
                var frac = (n <= 1) ? 0 : pos / (n - 1);
                var eased = frac;
                if (args.easeOffsets === "in") { eased = frac * frac; }
                else if (args.easeOffsets === "out") { eased = 1 - (1 - frac) * (1 - frac); }
                var offset = eased * step * (n - 1);
                var layer = comp.layer(indices[k]);
                var mode = args.mode || defaultStaggerMode(layer);
                var entry = { index: indices[k], name: layer.name, offset: offset, mode: mode };
                if (mode === "inPoint") { layer.inPoint = layer.inPoint + offset; }
                else if (mode === "keys") { entry.keysShifted = shiftLayerKeys(layer, offset); }
                else { layer.startTime = layer.startTime + offset; }
                moved.push(entry);
            }
            return ok({ message: n + " layers staggered", step: step, layers: moved });
        });
    });

    // { comp..., layer..., path, bpm, subdivision (default 4), strength (0-1, default 1) }
    reg("quantizeKeyframes", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        if (!args.bpm) { fail("Provide 'bpm'"); }
        var grid = 60 / args.bpm / (args.subdivision || 4);
        var strength = (args.strength !== undefined && args.strength !== null) ? args.strength : 1;
        return undo("quantizeKeyframes", function () {
            // collect, remove, re-add (moving keys in place shifts indices)
            var keys = [];
            for (var k = 1; k <= prop.numKeys; k++) {
                keys.push({ time: prop.keyTime(k), value: prop.keyValue(k) });
            }
            while (prop.numKeys > 0) { prop.removeKey(1); }
            var moved = 0;
            for (var j = 0; j < keys.length; j++) {
                var snapped = Math.round(keys[j].time / grid) * grid;
                var newTime = keys[j].time + (snapped - keys[j].time) * strength;
                if (Math.abs(newTime - keys[j].time) > 0.0001) { moved++; }
                prop.setValueAtTime(newTime, keys[j].value);
            }
            return ok({ message: keys.length + " keys re-timed (" + moved + " moved) to " + args.bpm + " BPM 1/" + (args.subdivision || 4) + " grid", gridSeconds: grid });
        });
    });

    // { comp..., layer..., path (default ["Position"]), preset, params }
    // Presets: inertia (overshoot after keyframed moves), followDelay {leader, delay}, loopCycle {mode}, drift {freq, amp}, breathe {freq, ampPercent}, wiggleSmooth {freq, amp}
    reg("applyMotionPreset", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path || ["Position"]);
        if (!isLeafProperty(prop) || !prop.canSetExpression) { fail("Target property cannot take an expression"); }
        var p = args.params || {};
        var expr = null;
        if (args.preset === "inertia") {
            var amp = (p.amp !== undefined) ? p.amp : 0.05, freq = (p.freq !== undefined) ? p.freq : 4, decay = (p.decay !== undefined) ? p.decay : 6;
            expr = "// MCP inertia\n" +
                "n = 0;\nif (numKeys > 0){ n = nearestKey(time).index; if (key(n).time > time) n--; }\n" +
                "if (n == 0){ t = 0; } else { t = time - key(n).time; }\n" +
                "if (n > 0 && t < 3){\n" +
                "  v = velocityAtTime(key(n).time - thisComp.frameDuration/10);\n" +
                "  value + v*" + amp + "*Math.sin(" + freq + "*t*2*Math.PI)/Math.exp(" + decay + "*t);\n" +
                "} else { value; }";
        } else if (args.preset === "followDelay") {
            if (!p.leader) { fail("followDelay needs params.leader (layer name)"); }
            var delay = (p.delay !== undefined) ? p.delay : 0.15;
            expr = "// MCP followDelay\n" +
                "L = thisComp.layer(\"" + p.leader + "\");\n" +
                "L.transform." + (p.leaderProperty || "position") + ".valueAtTime(time - " + delay + ")";
        } else if (args.preset === "loopCycle") {
            expr = "loopOut(\"" + (p.mode || "cycle") + "\")";
        } else if (args.preset === "drift") {
            expr = "// MCP drift\nwiggle(" + ((p.freq !== undefined) ? p.freq : 0.3) + ", " + ((p.amp !== undefined) ? p.amp : 15) + ")";
        } else if (args.preset === "breathe") {
            var bAmp = (p.ampPercent !== undefined) ? p.ampPercent : 2, bFreq = (p.freq !== undefined) ? p.freq : 0.25;
            expr = "// MCP breathe\nvalue * (1 + " + (bAmp / 100) + "*Math.sin(time*" + bFreq + "*2*Math.PI))";
        } else if (args.preset === "wiggleSmooth") {
            expr = "// MCP wiggleSmooth\nwiggle(" + ((p.freq !== undefined) ? p.freq : 1) + ", " + ((p.amp !== undefined) ? p.amp : 10) + ", 1, 0.5)";
        } else {
            fail("preset must be inertia|followDelay|loopCycle|drift|breathe|wiggleSmooth");
        }
        return undo("applyMotionPreset", function () {
            prop.expression = expr;
            var err = "";
            try { err = prop.expressionError || ""; } catch (eE) {}
            var res = { message: "Preset '" + args.preset + "' applied to " + prop.name, layer: layer.name, expressionError: err };
            if (err) { res.status = "warning"; return JSON.stringify(res, null, 2); }
            return ok(res);
        });
    });

    // { commandId (int) | commandName (menu label) } — generic menu-command escape hatch. No return value from AE.
    reg("executeMenuCommand", function (args) {
        var id = args.commandId;
        if (!id && args.commandName) { id = app.findMenuCommandId(args.commandName); }
        if (!id) { fail("Provide 'commandId' or a valid 'commandName' (menu label)"); }
        return undo("executeMenuCommand", function () {
            app.executeCommand(id);
            return ok({ message: "Menu command executed (AE gives no return value — verify via a read command)", commandId: id });
        });
    });

    // ==================== CREATIVE PACK: SURPRISE (variation engine) ====================

    // Seeded PRNG (mulberry-style, ES3-safe)
    function makeRng(seed) {
        var s = (seed === undefined || seed === null) ? 12345 : seed;
        return function () {
            s = (s * 9301 + 49297) % 233280;
            return s / 233280;
        };
    }

    // { comp..., count, seed, nameSuffix (default " v"), folderName,
    //   jitter: [{ layerIndex|layerName, path, mode: "add"|"scale"|"range", amount (add/scale) | min,max (range), perDimension (bool) }] }
    reg("makeVariations", function (args) {
        var comp = needComp(args);
        var count = args.count || 4;
        if (count > 24) { fail("Max 24 variations per call"); }
        if (!args.jitter || !args.jitter.length) { fail("Provide 'jitter' array of {layerName/layerIndex, path, mode, amount|min/max}"); }
        var rng = makeRng(args.seed);
        return undo("makeVariations", function () {
            var variants = [];
            var folder = null;
            if (args.folderName) {
                for (var f = 1; f <= app.project.numItems; f++) {
                    var it = app.project.item(f);
                    if (it instanceof FolderItem && it.name === args.folderName) { folder = it; break; }
                }
                if (!folder) { folder = app.project.items.addFolder(args.folderName); }
            }
            for (var v = 0; v < count; v++) {
                var dup = comp.duplicate();
                dup.name = comp.name + (args.nameSuffix || " v") + (v + 1);
                if (folder) { dup.parentFolder = folder; }
                var applied = [];
                for (var j = 0; j < args.jitter.length; j++) {
                    var spec = args.jitter[j];
                    try {
                        var layer = findLayerInComp(dup, spec.layerIndex, spec.layerName);
                        if (!layer) { applied.push({ spec: j, error: "layer not found" }); continue; }
                        var prop = resolvePath(layer, spec.path);
                        var base = prop.value;
                        var newVal;
                        function jit(x) {
                            if (spec.mode === "scale") { return x * (1 + (rng() * 2 - 1) * spec.amount); }
                            if (spec.mode === "range") { return spec.min + rng() * (spec.max - spec.min); }
                            return x + (rng() * 2 - 1) * spec.amount; // add
                        }
                        if (base instanceof Array) {
                            newVal = [];
                            var shared = jit(0); // used when perDimension false and mode add/scale
                            for (var d = 0; d < base.length; d++) {
                                if (spec.perDimension) { newVal.push(jit(base[d])); }
                                else if (spec.mode === "range") { newVal.push(jit(base[d])); }
                                else if (spec.mode === "scale") { newVal.push(base[d] * (1 + (shared === 0 ? (rng() * 2 - 1) * spec.amount : shared))); }
                                else { newVal.push(base[d] + shared); }
                            }
                        } else {
                            newVal = jit(base);
                        }
                        prop.setValue(coerceValue(prop, newVal));
                        applied.push({ layer: layer.name, property: prop.name, from: base, to: newVal });
                    } catch (eJ) {
                        applied.push({ spec: j, error: eJ.toString() });
                    }
                }
                variants.push({ name: dup.name, id: dup.id, jitterApplied: applied });
            }
            return ok({ message: count + " variation(s) created from '" + comp.name + "'", seed: args.seed, variants: variants });
        });
    });

    // ==================== CREATIVE PACK: GENERATIVE GEOMETRY ====================

    function genVertices(type, p) {
        var pts = [];
        var i, t, r, a;
        var cx = (p.center && p.center[0]) || 0, cy = (p.center && p.center[1]) || 0;
        var n = p.points || 64;
        if (type === "spiral") {
            var turns = p.turns || 3, r0 = p.innerRadius || 5, r1 = p.outerRadius || 300;
            for (i = 0; i <= n; i++) {
                t = i / n; a = t * turns * 2 * Math.PI; r = r0 + (r1 - r0) * t;
                pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
        } else if (type === "phyllotaxis") {
            var c = p.spacing || 12, golden = Math.PI * (3 - Math.sqrt(5));
            for (i = 0; i < n; i++) {
                a = i * golden; r = c * Math.sqrt(i);
                pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
        } else if (type === "superellipse") {
            var ex = p.exponent || 2.5, rx = p.radiusX || 200, ry = p.radiusY || 200;
            for (i = 0; i < n; i++) {
                a = i / n * 2 * Math.PI;
                var ca = Math.cos(a), sa = Math.sin(a);
                var sign = function (x) { return x < 0 ? -1 : 1; };
                pts.push([
                    cx + rx * sign(ca) * Math.pow(Math.abs(ca), 2 / ex),
                    cy + ry * sign(sa) * Math.pow(Math.abs(sa), 2 / ex)
                ]);
            }
        } else if (type === "harmonograph") {
            var f1 = p.f1 || 2, f2 = p.f2 || 3, ph = p.phase || Math.PI / 2, decay = p.decay || 0.02, amp2 = p.amp || 250, dur = p.cycles || 8;
            for (i = 0; i <= n; i++) {
                t = i / n * dur * Math.PI;
                var e = Math.exp(-decay * t);
                pts.push([cx + amp2 * e * Math.sin(f1 * t + ph), cy + amp2 * e * Math.sin(f2 * t)]);
            }
        } else if (type === "lissajous") {
            var la = p.a || 3, lb = p.b || 4, lrx = p.radiusX || 250, lry = p.radiusY || 250, ld = p.delta || Math.PI / 2;
            for (i = 0; i <= n; i++) {
                t = i / n * 2 * Math.PI;
                pts.push([cx + lrx * Math.sin(la * t + ld), cy + lry * Math.sin(lb * t)]);
            }
        } else if (type === "polygon" || type === "star") {
            var sides = p.sides || (type === "star" ? 5 : 6);
            var R = p.radius || 200, r2 = p.innerRadius || R * 0.5;
            var steps = (type === "star") ? sides * 2 : sides;
            for (i = 0; i < steps; i++) {
                a = i / steps * 2 * Math.PI - Math.PI / 2;
                var rr = (type === "star" && i % 2 === 1) ? r2 : R;
                pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
            }
        } else if (type === "noise") {
            var seed2 = p.seed || 1, rng2 = makeRng(seed2), nr = p.radius || 200, rough = (p.roughness !== undefined) ? p.roughness : 0.35;
            // smooth-ish closed blob: radial noise via random harmonics
            var h1 = rng2() * 2 * Math.PI, h2 = rng2() * 2 * Math.PI, h3 = rng2() * 2 * Math.PI;
            var w1 = 1 + Math.floor(rng2() * 3), w2 = 2 + Math.floor(rng2() * 4), w3 = 3 + Math.floor(rng2() * 5);
            for (i = 0; i < n; i++) {
                a = i / n * 2 * Math.PI;
                var mod = 1 + rough * (0.5 * Math.sin(w1 * a + h1) + 0.3 * Math.sin(w2 * a + h2) + 0.2 * Math.sin(w3 * a + h3));
                pts.push([cx + nr * mod * Math.cos(a), cy + nr * mod * Math.sin(a)]);
            }
        } else {
            fail("type must be spiral|phyllotaxis|superellipse|harmonograph|lissajous|polygon|star|noise");
        }
        return pts;
    }

    // { type, params {..., points, center}, closed,
    //   target (optional): { comp..., layerIndex|layerName, path } -> setShapePath; otherwise returns vertices }
    reg("generatePath", function (args) {
        if (!args.type) { fail("Provide 'type'"); }
        var pts = genVertices(args.type, args.params || {});
        if (args.target) {
            var t = args.target;
            var comp = needComp(t);
            var layer = needLayer(comp, t);
            var prop = resolvePath(layer, t.path);
            if (prop.propertyValueType !== PropertyValueType.SHAPE) { fail("target.path must resolve to a Shape property"); }
            return undo("generatePath", function () {
                var s = new Shape();
                s.vertices = pts;
                s.closed = (args.closed !== false && args.type !== "spiral" && args.type !== "harmonograph" && args.type !== "lissajous");
                if (t.time !== undefined && t.time !== null) { prop.setValueAtTime(t.time, s); }
                else { prop.setValue(s); }
                return ok({ message: args.type + " path applied (" + pts.length + " vertices)", layer: layer.name, property: prop.name });
            });
        }
        return ok({ type: args.type, count: pts.length, vertices: pts });
    });

    // { comp..., layerIndices (required), mode: "grid"|"radial"|"scatter"|"line"|"alongPath",
    //   params: { center, spacing [x,y], columns, radius, startAngle, seed, jitter, from [x,y], to [x,y], vertices (alongPath), faceCenter (bool, radial) } }
    reg("proceduralLayout", function (args) {
        var comp = needComp(args);
        var idx = args.layerIndices;
        if (!idx || !idx.length) { fail("Provide 'layerIndices'"); }
        var p = args.params || {};
        var cx = (p.center && p.center[0] !== undefined) ? p.center[0] : comp.width / 2;
        var cy = (p.center && p.center[1] !== undefined) ? p.center[1] : comp.height / 2;
        var rng = makeRng(p.seed);
        var n = idx.length;
        return undo("proceduralLayout", function () {
            var placed = [];
            for (var i = 0; i < n; i++) {
                var layer = comp.layer(idx[i]);
                var pos = null, rot = null;
                if (args.mode === "grid") {
                    var cols = p.columns || Math.ceil(Math.sqrt(n));
                    var sx = (p.spacing && p.spacing[0]) || 200, sy = (p.spacing && p.spacing[1]) || 200;
                    var row = Math.floor(i / cols), col = i % cols;
                    var rows = Math.ceil(n / cols);
                    pos = [cx + (col - (cols - 1) / 2) * sx, cy + (row - (rows - 1) / 2) * sy];
                } else if (args.mode === "radial") {
                    var R = p.radius || 300;
                    var a0 = (p.startAngle || 0) * Math.PI / 180;
                    var a = a0 + i / n * 2 * Math.PI;
                    pos = [cx + R * Math.cos(a), cy + R * Math.sin(a)];
                    if (p.faceCenter) { rot = a * 180 / Math.PI + 90; }
                } else if (args.mode === "scatter") {
                    var w = p.width || comp.width, h = p.height || comp.height;
                    pos = [cx - w / 2 + rng() * w, cy - h / 2 + rng() * h];
                } else if (args.mode === "line") {
                    var from = p.from || [comp.width * 0.1, cy], to = p.to || [comp.width * 0.9, cy];
                    var f = (n <= 1) ? 0 : i / (n - 1);
                    pos = [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f];
                } else if (args.mode === "alongPath") {
                    var verts = p.vertices;
                    if (!verts || verts.length < 2) { fail("alongPath needs params.vertices"); }
                    var f2 = (n <= 1) ? 0 : i / (n - 1) * (verts.length - 1);
                    var vi = Math.min(Math.floor(f2), verts.length - 2);
                    var ft = f2 - vi;
                    pos = [verts[vi][0] + (verts[vi + 1][0] - verts[vi][0]) * ft, verts[vi][1] + (verts[vi + 1][1] - verts[vi][1]) * ft];
                } else {
                    fail("mode must be grid|radial|scatter|line|alongPath");
                }
                if (p.jitter) {
                    pos[0] += (rng() * 2 - 1) * p.jitter;
                    pos[1] += (rng() * 2 - 1) * p.jitter;
                }
                var posProp = layer.property("Position");
                if (layer.threeDLayer) { posProp.setValue([pos[0], pos[1], posProp.value[2] || 0]); }
                else { posProp.setValue(pos); }
                if (rot !== null) { try { layer.property("Rotation").setValue(rot); } catch (eR) {} }
                placed.push({ index: idx[i], name: layer.name, position: pos });
            }
            return ok({ message: n + " layers placed (" + args.mode + ")", layers: placed });
        });
    });

    // { comp..., layer... (text layer), preset: "cascadeIn"|"typewriter"|"waveY"|"scaleIn"|"blurIn", params {duration, startTime} }
    reg("textAnimatorPreset", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (!(layer instanceof TextLayer)) { fail("Layer is not a text layer"); }
        var p = args.params || {};
        var dur = p.duration || 1.5;
        var start = (p.startTime !== undefined && p.startTime !== null) ? p.startTime : layer.inPoint;
        return undo("textAnimatorPreset", function () {
            var animators = layer.property("ADBE Text Properties").property("ADBE Text Animators");
            var animator = animators.addProperty("ADBE Text Animator");
            animator.name = "MCP " + args.preset;
            var props = animator.property("ADBE Text Animator Properties");
            var selectors = animator.property("ADBE Text Selectors");
            var sel = selectors.addProperty("ADBE Text Selector");
            var animatedSelectorProp = "ADBE Text Percent Start"; // animate Start 0 -> 100 by default
            if (args.preset === "cascadeIn") {
                props.addProperty("ADBE Text Opacity").setValue(0);
                var pos3 = props.addProperty("ADBE Text Position 3D");
                pos3.setValue([0, p.rise !== undefined ? p.rise : 60, 0]);
            } else if (args.preset === "typewriter") {
                props.addProperty("ADBE Text Opacity").setValue(0);
                try { sel.property("ADBE Text Selector Advanced").property("ADBE Text Range Units").setValue(2); } catch (eU) {} // index-based feels steppier
                try { sel.property("ADBE Text Selector Advanced").property("ADBE Text Selector Shape").setValue(1); } catch (eS2) {} // square
            } else if (args.preset === "waveY") {
                var wPos = props.addProperty("ADBE Text Position 3D");
                wPos.setValue([0, p.amp !== undefined ? p.amp : 30, 0]);
                try {
                    sel.property("ADBE Text Selector Advanced").property("ADBE Text Selector Shape").setValue(4); // triangle
                    sel.property("ADBE Text Percent Offset").expression = "// MCP wave\n(time*" + (p.speed !== undefined ? p.speed : 50) + ")%200-100";
                    animatedSelectorProp = null;
                } catch (eW) {}
            } else if (args.preset === "scaleIn") {
                var sc = props.addProperty("ADBE Text Scale 3D");
                sc.setValue([p.fromScale !== undefined ? p.fromScale : 0, p.fromScale !== undefined ? p.fromScale : 0, 100]);
                props.addProperty("ADBE Text Opacity").setValue(0);
            } else if (args.preset === "blurIn") {
                var bl = props.addProperty("ADBE Text Blur");
                bl.setValue([p.blur !== undefined ? p.blur : 20, p.blur !== undefined ? p.blur : 20]);
                props.addProperty("ADBE Text Opacity").setValue(0);
            } else {
                fail("preset must be cascadeIn|typewriter|waveY|scaleIn|blurIn");
            }
            if (animatedSelectorProp) {
                var startProp = sel.property(animatedSelectorProp);
                startProp.setValueAtTime(start, 0);
                startProp.setValueAtTime(start + dur, 100);
                try {
                    var ease = new KeyframeEase(0, 66);
                    startProp.setTemporalEaseAtKey(1, [ease], [ease]);
                    startProp.setTemporalEaseAtKey(2, [ease], [ease]);
                    startProp.setInterpolationTypeAtKey(1, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                    startProp.setInterpolationTypeAtKey(2, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                } catch (eE2) {}
            }
            return ok({ message: "Text animator '" + args.preset + "' added", layer: layer.name, animator: animator.name, duration: dur });
        });
    });

    // ==================== CREATIVE PACK: DESIGN INTELLIGENCE ====================

    // { comp... } — mechanical design/motion checks. Pair with rendered-frame analysis for visual checks.
    reg("lintComp", function (args) {
        var comp = needComp(args);
        var issues = [];
        var nameSeen = {};
        for (var i = 1; i <= comp.numLayers; i++) {
            var l = comp.layer(i);
            // duplicate names
            if (nameSeen[l.name]) { issues.push({ layer: i, name: l.name, type: "duplicateName", detail: "Same name as layer " + nameSeen[l.name] }); }
            else { nameSeen[l.name] = i; }
            // fully out of frame (static check at current time)
            try {
                if (l.hasVideo && l.enabled && typeof l.sourceRectAtTime === "function" && typeof l.sourcePointToComp === "function") {
                    var rct = l.sourceRectAtTime(comp.time, false);
                    var tl = l.sourcePointToComp([rct.left, rct.top]);
                    var br = l.sourcePointToComp([rct.left + rct.width, rct.top + rct.height]);
                    var minX = Math.min(tl[0], br[0]), maxX = Math.max(tl[0], br[0]);
                    var minY = Math.min(tl[1], br[1]), maxY = Math.max(tl[1], br[1]);
                    if (maxX < 0 || minX > comp.width || maxY < 0 || minY > comp.height) {
                        issues.push({ layer: i, name: l.name, type: "outOfFrame", detail: "Entirely outside comp bounds at current time" });
                    }
                }
            } catch (eB) {}
            // zero opacity but enabled
            try {
                var op = l.property("Opacity");
                if (l.enabled && op.numKeys === 0 && op.value === 0) {
                    issues.push({ layer: i, name: l.name, type: "invisibleLayer", detail: "Opacity 0 with no keyframes but layer enabled" });
                }
            } catch (eO) {}
            // all-linear transform keyframes (robotic motion)
            var tProps = ["Position", "Scale", "Rotation", "Opacity"];
            for (var tp = 0; tp < tProps.length; tp++) {
                try {
                    var pr = l.property(tProps[tp]);
                    if (pr && pr.numKeys >= 2) {
                        var allLinear = true;
                        for (var k = 1; k <= pr.numKeys; k++) {
                            if (pr.keyInInterpolationType(k) !== KeyframeInterpolationType.LINEAR ||
                                pr.keyOutInterpolationType(k) !== KeyframeInterpolationType.LINEAR) { allLinear = false; break; }
                        }
                        if (allLinear) {
                            issues.push({ layer: i, name: l.name, type: "allLinearKeys", detail: tProps[tp] + " has " + pr.numKeys + " keyframes, all linear — motion will feel mechanical" });
                        }
                    }
                } catch (eK) {}
            }
            // expression errors
            var exprs = [];
            walkExpressions(l, [], exprs, true);
            for (var x = 0; x < exprs.length; x++) {
                issues.push({ layer: i, name: l.name, type: "expressionError", detail: exprs[x].path.join("/") + ": " + exprs[x].error });
            }
            // stills shorter than layer span / missing footage
            try {
                if (l.source && l.source instanceof FootageItem && l.source.footageMissing) {
                    issues.push({ layer: i, name: l.name, type: "missingFootage", detail: "Source file is missing" });
                }
            } catch (eM) {}
        }
        if (Math.abs(comp.workAreaDuration - comp.duration) > 0.05 && comp.workAreaStart === 0) {
            issues.push({ layer: null, type: "workAreaMismatch", detail: "Work area (" + comp.workAreaDuration.toFixed(2) + "s) differs from comp duration (" + comp.duration.toFixed(2) + "s)" });
        }
        return ok({ composition: comp.name, issueCount: issues.length, issues: issues });
    });

    function walkShapeColors(group, path, out) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (p.matchName === "ADBE Vector Graphic - Fill" || p.matchName === "ADBE Vector Graphic - Stroke") {
                out.push({ prop: p.property("Color"), kind: (p.matchName.indexOf("Fill") >= 0 ? "fill" : "stroke"), path: path.concat([p.name]) });
            } else if (p.propertyType !== PropertyType.PROPERTY) {
                walkShapeColors(p, path.concat([p.name]), out);
            }
        }
    }

    // { comp..., colors: [[r,g,b] 0-1 ...], targets: ["solids","fills","strokes","text"] (default all), mode: "cycle"|"random", seed }
    reg("applyPalette", function (args) {
        var comp = needComp(args);
        if (!args.colors || !args.colors.length) { fail("Provide 'colors' array of [r,g,b] (0-1)"); }
        var targets = args.targets || ["solids", "fills", "strokes", "text"];
        var tset = {};
        for (var t = 0; t < targets.length; t++) { tset[targets[t]] = true; }
        var rng = makeRng(args.seed);
        var ci = 0;
        function nextColor() {
            if (args.mode === "random") { return args.colors[Math.floor(rng() * args.colors.length)]; }
            var c = args.colors[ci % args.colors.length]; ci++; return c;
        }
        return undo("applyPalette", function () {
            var applied = [];
            var solidsDone = {};
            for (var i = 1; i <= comp.numLayers; i++) {
                var l = comp.layer(i);
                try {
                    if (tset.solids && l.source && l.source.mainSource instanceof SolidSource && !solidsDone[l.source.id] && !l.adjustmentLayer) {
                        var col = nextColor();
                        l.source.mainSource.color = col;
                        solidsDone[l.source.id] = true;
                        applied.push({ layer: l.name, kind: "solid", color: col });
                    }
                } catch (eS) {}
                try {
                    if ((tset.fills || tset.strokes) && l.matchName === "ADBE Vector Layer") {
                        var colors = [];
                        walkShapeColors(l.property("Contents"), [], colors);
                        for (var c2 = 0; c2 < colors.length; c2++) {
                            if ((colors[c2].kind === "fill" && !tset.fills) || (colors[c2].kind === "stroke" && !tset.strokes)) { continue; }
                            var col2 = nextColor();
                            colors[c2].prop.setValue(col2);
                            applied.push({ layer: l.name, kind: colors[c2].kind, color: col2 });
                        }
                    }
                } catch (eF) {}
                try {
                    if (tset.text && l instanceof TextLayer) {
                        var st = l.property("Source Text");
                        var doc = st.value;
                        var col3 = nextColor();
                        doc.fillColor = col3;
                        st.setValue(doc);
                        applied.push({ layer: l.name, kind: "text", color: col3 });
                    }
                } catch (eT) {}
            }
            return ok({ message: applied.length + " color(s) applied", palette: args.colors, applied: applied });
        });
    });

    // ==================== CREATIVE PACK: STAGING ====================

    // { comp..., preset: "orbit"|"dollyIn"|"handheld"|"dollyZoom", params { duration, radius, center [x,y,z], amount, height } }
    reg("cameraRigPreset", function (args) {
        var comp = needComp(args);
        var p = args.params || {};
        var dur = p.duration || Math.min(comp.workAreaDuration || comp.duration, 6);
        var start = comp.workAreaStart;
        var cx = (p.center && p.center[0] !== undefined) ? p.center[0] : comp.width / 2;
        var cy = (p.center && p.center[1] !== undefined) ? p.center[1] : comp.height / 2;
        var cz = (p.center && p.center[2] !== undefined) ? p.center[2] : 0;
        return undo("cameraRigPreset", function () {
            var cam = comp.layers.addCamera("MCP " + args.preset + " Cam", [cx, cy]);
            var pos = cam.property("Position");
            var poi = cam.property("Point of Interest");
            poi.setValue([cx, cy, cz]);
            var zoom = cam.property("Camera Options").property("Zoom");
            var camDist = zoom.value;
            if (args.preset === "orbit") {
                var R = p.radius || camDist;
                var degrees = (p.amount !== undefined) ? p.amount : 60;
                pos.expression = "// MCP orbit\n" +
                    "c = [" + cx + "," + cy + "," + cz + "];\n" +
                    "t = (time - " + start + ")/" + dur + ";\n" +
                    "a = degreesToRadians(" + (-degrees / 2) + " + t*" + degrees + ");\n" +
                    "c + [Math.sin(a)*" + R + ", " + (p.height !== undefined ? -p.height : 0) + ", -Math.cos(a)*" + R + "]";
            } else if (args.preset === "dollyIn") {
                var d0 = p.fromDistance || camDist * 1.3, d1 = p.toDistance || camDist * 0.7;
                pos.setValueAtTime(start, [cx, cy, cz - d0]);
                pos.setValueAtTime(start + dur, [cx, cy, cz - d1]);
                var ez = new KeyframeEase(0, 75);
                try { pos.setTemporalEaseAtKey(1, [ez], [ez]); pos.setTemporalEaseAtKey(2, [ez], [ez]); } catch (eEz) {}
            } else if (args.preset === "handheld") {
                pos.setValue([cx, cy, cz - camDist]);
                pos.expression = "// MCP handheld\nwiggle(" + (p.freq !== undefined ? p.freq : 1.2) + ", " + (p.amount !== undefined ? p.amount : 12) + ")";
                poi.expression = "// MCP handheld POI\nwiggle(" + (p.freq !== undefined ? p.freq : 1.2) + ", " + ((p.amount !== undefined ? p.amount : 12) * 0.5) + ")";
            } else if (args.preset === "dollyZoom") {
                var dd0 = p.fromDistance || camDist * 0.8, dd1 = p.toDistance || camDist * 1.6;
                pos.setValueAtTime(start, [cx, cy, cz - dd0]);
                pos.setValueAtTime(start + dur, [cx, cy, cz - dd1]);
                // Vertigo effect: zoom scales with camera distance so the subject plane keeps its framing
                zoom.expression = "// MCP dollyZoom\n" +
                    "d = length(transform.position, transform.pointOfInterest);\n" +
                    "d * (" + camDist.toFixed(2) + " / " + dd0.toFixed(2) + ")";
            } else {
                fail("preset must be orbit|dollyIn|handheld|dollyZoom");
            }
            return ok({ message: "Camera rig '" + args.preset + "' created", camera: cam.name, note: "Layers must be 3D to be affected (use scatter3D or setLayerProperties threeDLayer)" });
        });
    });

    // { comp..., layerIndices, depthRange: [near, far] (default [-500, 1500]), seed, scaleCompensate (bool, default true) }
    reg("scatter3D", function (args) {
        var comp = needComp(args);
        var idx = args.layerIndices;
        if (!idx || !idx.length) { fail("Provide 'layerIndices'"); }
        var near = (args.depthRange && args.depthRange[0] !== undefined) ? args.depthRange[0] : -500;
        var far = (args.depthRange && args.depthRange[1] !== undefined) ? args.depthRange[1] : 1500;
        var rng = makeRng(args.seed);
        return undo("scatter3D", function () {
            var placed = [];
            // approximate default camera distance for scale compensation
            var camDist = comp.width * 1.777 / 2 / Math.tan(Math.PI * 19.799 / 180); // ~50mm default
            for (var i = 0; i < idx.length; i++) {
                var l = comp.layer(idx[i]);
                l.threeDLayer = true;
                var pos = l.property("Position").value;
                var z = near + rng() * (far - near);
                l.property("Position").setValue([pos[0], pos[1], z]);
                if (args.scaleCompensate !== false) {
                    var factor = (camDist + z) / camDist;
                    var sc = l.property("Scale").value;
                    l.property("Scale").setValue([sc[0] * factor, sc[1] * factor, 100]);
                }
                placed.push({ index: idx[i], name: l.name, z: z });
            }
            return ok({ message: idx.length + " layer(s) scattered in Z " + near + ".." + far + " (parallax-ready)", layers: placed });
        });
    });

    // { comp..., cameraIndex|cameraName (default first camera), focusLayerIndex|focusLayerName, aperture, blurLevel }
    reg("setupDOF", function (args) {
        var comp = needComp(args);
        var cam = null;
        if (args.cameraIndex) { cam = comp.layer(args.cameraIndex); }
        else if (args.cameraName) { cam = findLayerInComp(comp, null, args.cameraName); }
        else {
            for (var i = 1; i <= comp.numLayers; i++) {
                if (comp.layer(i) instanceof CameraLayer) { cam = comp.layer(i); break; }
            }
        }
        if (!cam || !(cam instanceof CameraLayer)) { fail("No camera found — create one first (createCamera or cameraRigPreset)"); }
        return undo("setupDOF", function () {
            var opts = cam.property("Camera Options");
            opts.property("Depth of Field").setValue(1);
            if (args.aperture !== undefined && args.aperture !== null) { opts.property("Aperture").setValue(args.aperture); }
            else { opts.property("Aperture").setValue(200); }
            if (args.blurLevel !== undefined && args.blurLevel !== null) { opts.property("Blur Level").setValue(args.blurLevel); }
            var focusMsg = "Focus distance is static";
            if (args.focusLayerIndex || args.focusLayerName) {
                var target = findLayerInComp(comp, args.focusLayerIndex, args.focusLayerName);
                if (!target) { fail("Focus layer not found"); }
                opts.property("Focus Distance").expression =
                    "// MCP rack-focus: follow layer\n" +
                    "t = thisComp.layer(\"" + target.name + "\");\n" +
                    "length(transform.position, t.transform.position)";
                focusMsg = "Focus distance tracks layer '" + target.name + "'";
            }
            return ok({ message: "Depth of field enabled on '" + cam.name + "'. " + focusMsg, camera: cam.name });
        });
    });

    // ==================== FULL ACCESS PACK ====================

    // Shared keyframe applier used by setKeyframes / buildComposition.
    // keys: [{time, value?, interpolation?, easeIn?, easeOut?, spatialInTangent?, spatialOutTangent?}]
    function applyKeys(prop, keys, warnings) {
        var interp = { "linear": KeyframeInterpolationType.LINEAR, "bezier": KeyframeInterpolationType.BEZIER, "hold": KeyframeInterpolationType.HOLD };
        var set = 0;
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k.time === undefined || k.time === null) { warnings.push("key " + i + ": missing time, skipped"); continue; }
            var value = (k.value !== undefined && k.value !== null) ? coerceValue(prop, k.value) : prop.valueAtTime(k.time, false);
            prop.setValueAtTime(k.time, value);
            set++;
            var keyIndex = prop.nearestKeyIndex(k.time);
            if (k.interpolation) {
                if (interp[k.interpolation] === undefined) { warnings.push("key " + i + ": bad interpolation '" + k.interpolation + "'"); }
                else { try { prop.setInterpolationTypeAtKey(keyIndex, interp[k.interpolation], interp[k.interpolation]); } catch (eI) { warnings.push("key " + i + " interpolation: " + eI.toString()); } }
            }
            if (k.easeIn || k.easeOut) {
                var mk = function (e) { return new KeyframeEase(e && e.speed !== undefined ? e.speed : 0, e && e.influence !== undefined ? Math.max(0.1, e.influence) : 33.33); };
                var inE = mk(k.easeIn || k.easeOut);
                var outE = mk(k.easeOut || k.easeIn);
                var applied = false;
                var dims = [1, 2, 3];
                for (var d = 0; d < dims.length && !applied; d++) {
                    var inArr = []; var outArr = [];
                    for (var n = 0; n < dims[d]; n++) { inArr.push(inE); outArr.push(outE); }
                    try { prop.setTemporalEaseAtKey(keyIndex, inArr, outArr); applied = true; } catch (eE) {}
                }
                if (!applied) { warnings.push("key " + i + ": ease not applied"); }
                else if (!k.interpolation) {
                    try { prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER); } catch (eB) {}
                }
            }
            if (k.spatialInTangent || k.spatialOutTangent) {
                try {
                    prop.setSpatialTangentsAtKey(keyIndex,
                        k.spatialInTangent || prop.keyInSpatialTangent(keyIndex),
                        k.spatialOutTangent || prop.keyOutSpatialTangent(keyIndex));
                } catch (eS) { warnings.push("key " + i + ": spatial tangents: " + eS.toString()); }
            }
        }
        return set;
    }

    // { comp..., layer..., path, keys: [{time, value, interpolation?, easeIn?, easeOut?, spatialInTangent?, spatialOutTangent?}] }
    // Many keyframes in ONE call.
    reg("setKeyframes", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var prop = resolvePath(layer, args.path);
        if (!isLeafProperty(prop)) { fail("Path resolves to a group"); }
        if (!prop.canVaryOverTime) { fail("Property '" + prop.name + "' cannot be keyframed"); }
        if (!args.keys || !args.keys.length) { fail("Provide 'keys' array"); }
        return undo("setKeyframes", function () {
            var warnings = [];
            var set = applyKeys(prop, args.keys, warnings);
            return ok({ message: set + " keyframe(s) set", property: prop.name, numKeys: prop.numKeys, warnings: warnings });
        });
    });

    // { comp..., layer..., maxDepth (default 8), includeValues (default true), path (optional subtree root) }
    // Full property tree with matchNames — lets an agent verify its work.
    reg("getLayerProperties", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var maxDepth = (args.maxDepth !== undefined && args.maxDepth !== null) ? parseInt(args.maxDepth) : 8;
        var includeValues = (args.includeValues !== false);
        function walk(group, depth) {
            var out = [];
            for (var i = 1; i <= group.numProperties; i++) {
                var p = group.property(i);
                var node = { index: i, name: p.name, matchName: p.matchName };
                if (isLeafProperty(p)) {
                    if (includeValues) { node.value = serializeValue(p); }
                    if (p.numKeys) { node.numKeys = p.numKeys; }
                    try { if (p.expression) { node.expression = p.expression; node.expressionEnabled = p.expressionEnabled; } } catch (e1) {}
                } else {
                    node.isGroup = true;
                    if (depth < maxDepth) {
                        var children = walk(p, depth + 1);
                        if (children.length) { node.children = children; }
                    } else {
                        node.numProperties = p.numProperties;
                    }
                }
                out.push(node);
            }
            return out;
        }
        var root = args.path ? resolvePath(layer, args.path) : layer;
        if (isLeafProperty(root)) { return ok({ layer: { name: layer.name, index: layer.index }, property: describeProperty(root, false) }); }
        return ok({
            layer: { name: layer.name, index: layer.index, type: layer.matchName },
            properties: walk(root, 0)
        });
    });

    // { comp..., layer..., query (name or matchName substring, case-insensitive), leafOnly (default true), limit (default 25) }
    // Recursive property search with disambiguation — returns full paths ready for 'path' args.
    reg("searchProperties", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (!args.query) { fail("Provide 'query' (property name or matchName substring)"); }
        var q = String(args.query).toLowerCase();
        var leafOnly = (args.leafOnly !== false);
        var limit = args.limit ? parseInt(args.limit) : 25;
        var matches = [];
        function walk(group, trail) {
            for (var i = 1; i <= group.numProperties && matches.length < limit; i++) {
                var p = group.property(i);
                var newTrail = trail.concat([p.name]);
                var isLeaf = isLeafProperty(p);
                var hit = (p.name.toLowerCase().indexOf(q) !== -1 || p.matchName.toLowerCase().indexOf(q) !== -1);
                if (hit && (isLeaf || !leafOnly)) {
                    var m = { path: newTrail, matchName: p.matchName, isGroup: !isLeaf };
                    if (isLeaf) { m.value = serializeValue(p); m.canSetExpression = p.canSetExpression; }
                    matches.push(m);
                }
                if (!isLeaf) { walk(p, newTrail); }
            }
        }
        walk(layer, []);
        return ok({
            layer: { name: layer.name, index: layer.index }, query: args.query,
            count: matches.length, truncated: matches.length >= limit, matches: matches
        });
    });

    // { comp..., layer..., text?, font?, fontSize?, fillColor?, strokeColor?, strokeWidth?,
    //   applyStroke?, applyFill?, tracking?, leading? (sets autoLeading false), autoLeading?,
    //   justification? ("left"|"center"|"right"|"fullLeft"|"fullCenter"|"fullRight") }
    // Full character/paragraph control for text layers.
    reg("setTextProperties", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var textProp;
        try { textProp = layer.property("ADBE Text Properties").property("ADBE Text Document"); } catch (e0) {}
        if (!textProp) { fail("Layer '" + layer.name + "' is not a text layer"); }
        return undo("setTextProperties", function () {
            var doc = textProp.value;
            var changed = [];
            if (args.text !== undefined) { doc.text = args.text; changed.push("text"); }
            if (args.font !== undefined) { doc.font = args.font; changed.push("font"); }
            if (args.fontSize !== undefined) { doc.fontSize = args.fontSize; changed.push("fontSize"); }
            if (args.fillColor !== undefined) { doc.applyFill = true; doc.fillColor = args.fillColor; changed.push("fillColor"); }
            if (args.applyFill !== undefined) { doc.applyFill = !!args.applyFill; changed.push("applyFill"); }
            if (args.strokeColor !== undefined || args.strokeWidth !== undefined) {
                doc.applyStroke = (args.applyStroke !== false);
                if (args.strokeColor !== undefined) { doc.strokeColor = args.strokeColor; changed.push("strokeColor"); }
                if (args.strokeWidth !== undefined) { doc.strokeWidth = args.strokeWidth; changed.push("strokeWidth"); }
            } else if (args.applyStroke !== undefined) {
                doc.applyStroke = !!args.applyStroke; changed.push("applyStroke");
            }
            if (args.tracking !== undefined) { doc.tracking = args.tracking; changed.push("tracking"); }
            if (args.leading !== undefined) { doc.autoLeading = false; doc.leading = args.leading; changed.push("leading"); }
            if (args.autoLeading !== undefined) { doc.autoLeading = !!args.autoLeading; changed.push("autoLeading"); }
            if (args.justification !== undefined) {
                var just = {
                    "left": ParagraphJustification.LEFT_JUSTIFY, "center": ParagraphJustification.CENTER_JUSTIFY,
                    "right": ParagraphJustification.RIGHT_JUSTIFY, "fullLeft": ParagraphJustification.FULL_JUSTIFY_LASTLINE_LEFT,
                    "fullCenter": ParagraphJustification.FULL_JUSTIFY_LASTLINE_CENTER, "fullRight": ParagraphJustification.FULL_JUSTIFY_LASTLINE_RIGHT
                };
                if (just[args.justification] === undefined) { fail("justification must be left|center|right|fullLeft|fullCenter|fullRight"); }
                doc.justification = just[args.justification];
                changed.push("justification");
            }
            textProp.setValue(doc);
            var after = textProp.value;
            return ok({
                message: "Text properties updated", layer: layer.name, changed: changed,
                textDocument: { text: after.text, font: after.font, fontSize: after.fontSize, boxText: after.boxText }
            });
        });
    });

    // { comp..., layer..., time (seconds) } — split like Edit > Split Layer:
    // original keeps [in, time], copy (placed above) plays [time, out].
    reg("splitLayer", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        if (args.time === undefined || args.time === null) { fail("Provide 'time' (seconds)"); }
        var t = parseFloat(args.time);
        if (t <= layer.inPoint || t >= layer.outPoint) { fail("time must be inside the layer's in/out range (" + layer.inPoint + " - " + layer.outPoint + ")"); }
        return undo("splitLayer", function () {
            var dup = layer.duplicate();
            dup.moveBefore(layer);
            layer.outPoint = t;
            dup.inPoint = t;
            if (args.newName) { dup.name = args.newName; }
            return ok({
                message: "Layer split at " + t + "s",
                first: { name: layer.name, index: layer.index, inPoint: layer.inPoint, outPoint: layer.outPoint },
                second: { name: dup.name, index: dup.index, inPoint: dup.inPoint, outPoint: dup.outPoint }
            });
        });
    });

    // { comp... } — open a comp in the viewer / make it the active composition
    reg("setActiveComposition", function (args) {
        var comp = needComp(args);
        comp.openInViewer();
        return ok({ message: "Composition opened in viewer", composition: { name: comp.name, id: comp.id } });
    });

    // Alias: the docs/agents say "moveLayer"; reorderLayer is the original name.
    reg("moveLayer", function (args) {
        return commandRegistry["reorderLayer"](args);
    });
    // Alias: openComposition == setActiveComposition
    reg("openComposition", function (args) {
        return commandRegistry["setActiveComposition"](args);
    });

    // { script, undoName? } — ESCAPE HATCH: run arbitrary ExtendScript synchronously
    // inside one undo group. Returns the eval result serialized to JSON. Anything the
    // typed commands miss is reachable through this.
    reg("evalScript", function (args) {
        if (!args.script) { fail("Provide 'script' (ExtendScript source)"); }
        var undoName = args.undoName || "MCP evalScript";
        app.beginUndoGroup(undoName);
        var value, errObj = null;
        try {
            value = eval(args.script);
        } catch (e) {
            errObj = { message: e.toString(), line: e.line };
        } finally {
            app.endUndoGroup();
        }
        if (errObj) {
            return JSON.stringify({ status: "error", message: "evalScript failed: " + errObj.message, line: errObj.line }, null, 2);
        }
        var out;
        try {
            if (value === undefined) { out = null; }
            else if (value === null || typeof value === "number" || typeof value === "boolean" || typeof value === "string") { out = value; }
            else { out = safeJsonParse(JSON.stringify(value)); }
        } catch (eS) {
            out = String(value);
        }
        return ok({ result: out });
    });

    // { comp: {name,width,height,frameRate,duration,backgroundColor} | compId|compName (use existing),
    //   layers: [{ type: "text"|"shape"|"solid"|"null"|"camera"|"light", args: {...creator args},
    //              timing?: {inPoint?,outPoint?,startTime?,stretch?},
    //              effects?: [{matchName|name, settings?: {paramName: value}}],
    //              properties?: [{path, value, time?}],
    //              expressions?: [{path, expression}],
    //              keyframes?: [{path, keys: [...]}],
    //              parent?: layerName | layerIndex, moveTo?: index }],
    //   openInViewer (default true) }
    // Build a whole composition in ONE round trip / ONE undo group. Layers are
    // created in array order (each new layer lands on top; use moveTo to restack).
    reg("buildComposition", function (args) {
        var spec = args;
        app.beginUndoGroup("MCP buildComposition");
        try {
            var warnings = [];
            var comp;
            if (spec.comp && spec.comp.name && !spec.compId && !spec.compName) {
                var c = spec.comp;
                comp = app.project.items.addComp(
                    c.name, parseInt(c.width) || 1920, parseInt(c.height) || 1080,
                    parseFloat(c.pixelAspect) || 1.0, parseFloat(c.duration) || 10.0, parseFloat(c.frameRate) || 30.0);
                if (c.backgroundColor) {
                    comp.bgColor = c.backgroundColor.length ? c.backgroundColor
                        : [c.backgroundColor.r / 255, c.backgroundColor.g / 255, c.backgroundColor.b / 255];
                }
            } else {
                comp = needComp(spec);
            }

            var made = [];   // {name, layer}
            function findMadeLayer(ref) {
                if (typeof ref === "number") { return comp.layer(ref); }
                for (var i = 0; i < made.length; i++) { if (made[i].name === ref) { return made[i].layer; } }
                return findLayerInComp(comp, null, ref);
            }

            var specs = spec.layers || [];
            for (var li = 0; li < specs.length; li++) {
                var ls = specs[li];
                var cargs = ls.args || {};
                cargs.compId = comp.id;
                var before = comp.numLayers;
                var type = ls.type || "solid";
                if (type === "text") { createTextLayer(cargs); }
                else if (type === "shape") { createShapeLayer(cargs); }
                else if (type === "solid" || type === "adjustment") {
                    if (type === "adjustment") { cargs.isAdjustment = true; }
                    createSolidLayer(cargs);
                }
                else if (type === "null") { commandRegistry["createNullObject"](cargs); }
                else if (type === "camera") { createCamera(cargs); }
                else if (type === "light") { commandRegistry["createLight"](cargs); }
                else { fail("layer " + li + ": unknown type '" + type + "' (text|shape|solid|adjustment|null|camera|light)"); }
                if (comp.numLayers <= before) { fail("layer " + li + " (" + type + ") was not created"); }
                var layer = comp.layer(1); // new layers land on top
                if (ls.name) { layer.name = ls.name; }
                made.push({ name: layer.name, layer: layer });

                if (ls.timing) {
                    var tm = ls.timing;
                    if (tm.startTime !== undefined) { layer.startTime = parseFloat(tm.startTime); }
                    if (tm.stretch !== undefined) { layer.stretch = parseFloat(tm.stretch); }
                    if (tm.inPoint !== undefined) { layer.inPoint = parseFloat(tm.inPoint); }
                    if (tm.outPoint !== undefined) { layer.outPoint = parseFloat(tm.outPoint); }
                }

                if (ls.effects) {
                    var fx = layer.property("ADBE Effect Parade");
                    for (var fi = 0; fi < ls.effects.length; fi++) {
                        var fspec = ls.effects[fi];
                        var eff = fx.addProperty(fspec.matchName || fspec.name);
                        if (fspec.name && fspec.matchName) { try { eff.name = fspec.name; } catch (eN) {} }
                        if (fspec.settings) {
                            for (var key in fspec.settings) {
                                if (!fspec.settings.hasOwnProperty(key)) { continue; }
                                try { eff.property(key).setValue(fspec.settings[key]); }
                                catch (eFx) { warnings.push(layer.name + " effect '" + eff.name + "' param '" + key + "': " + eFx.toString()); }
                            }
                        }
                    }
                }

            }

            // Pass 2: parenting and stacking (all layers exist now).
            // Parenting happens BEFORE the properties pass so that Position etc.
            // in the spec are interpreted in the final (parent) coordinate space.
            for (var si = 0; si < specs.length; si++) {
                var ls2 = specs[si];
                var layer2 = made[si].layer;
                if (ls2.parent !== undefined && ls2.parent !== null) {
                    var pl = findMadeLayer(ls2.parent);
                    if (pl) { layer2.parent = pl; }
                    else { warnings.push(made[si].name + ": parent '" + ls2.parent + "' not found"); }
                }
                if (ls2.moveTo !== undefined && ls2.moveTo !== null) {
                    try {
                        var target = comp.layer(parseInt(ls2.moveTo));
                        if (target && target !== layer2) {
                            if (parseInt(ls2.moveTo) < layer2.index) { layer2.moveBefore(target); }
                            else { layer2.moveAfter(target); }
                        }
                    } catch (eM) { warnings.push(made[si].name + ": moveTo failed: " + eM.toString()); }
                }
            }

            // Pass 3: properties, expressions, keyframes — after ALL layers exist,
            // so cross-layer expressions (thisComp.layer("...")) evaluate immediately.
            for (var qi = 0; qi < specs.length; qi++) {
                var ls3 = specs[qi];
                var layer3 = made[qi].layer;
                var pi, prop;
                if (ls3.properties) {
                    for (pi = 0; pi < ls3.properties.length; pi++) {
                        var ps = ls3.properties[pi];
                        try {
                            prop = resolvePath(layer3, ps.path);
                            var v = coerceValue(prop, ps.value);
                            if (ps.time !== undefined && ps.time !== null) { prop.setValueAtTime(ps.time, v); }
                            else { prop.setValue(v); }
                        } catch (eP) { warnings.push(layer3.name + " property " + pi + ": " + eP.toString()); }
                    }
                }
                if (ls3.expressions) {
                    for (pi = 0; pi < ls3.expressions.length; pi++) {
                        var es = ls3.expressions[pi];
                        try {
                            prop = resolvePath(layer3, es.path);
                            prop.expression = es.expression;
                            if (prop.expressionError) { warnings.push(layer3.name + " expression on '" + prop.name + "': " + prop.expressionError); }
                        } catch (eX) { warnings.push(layer3.name + " expression " + pi + ": " + eX.toString()); }
                    }
                }
                if (ls3.keyframes) {
                    for (pi = 0; pi < ls3.keyframes.length; pi++) {
                        var ks = ls3.keyframes[pi];
                        try {
                            prop = resolvePath(layer3, ks.path);
                            applyKeys(prop, ks.keys || [], warnings);
                        } catch (eK) { warnings.push(layer3.name + " keyframes " + pi + ": " + eK.toString()); }
                    }
                }
            }

            if (spec.openInViewer !== false) { try { comp.openInViewer(); } catch (eV) {} }

            var layersOut = [];
            for (var mi = 0; mi < made.length; mi++) {
                layersOut.push({ name: made[mi].name, index: made[mi].layer.index });
            }
            return ok({
                message: "Composition built: " + made.length + " layer(s)",
                composition: { name: comp.name, id: comp.id, width: comp.width, height: comp.height, duration: comp.duration, frameRate: comp.frameRate },
                layers: layersOut, warnings: warnings
            });
        } finally {
            app.endUndoGroup();
        }
    });

    // =====================================================================
    // Text layout: alignment, anchors, fit-to-box, type scale, warp, text on path
    //
    // Everything measures real on-screen bounds (sourceRectAtTime mapped through
    // sourcePointToComp), so parenting, scale and rotation are respected.
    // Box targets shared by several commands:
    //   to: "comp" (default) | "box" | "layer" | "selection"
    //   box: {left, top, width, height} (comp px, for to:"box")
    //   targetLayer: name or 1-based index (for to:"layer")
    //   safeArea: "title" (10% inset) | "action" (5% inset)
    //   margin: px number or {left, top, right, bottom}
    // =====================================================================

    // Layers to act on: layerIndices / layerNames arrays, else layerIndex / layerName,
    // else the comp's selected layers.
    function resolveLayers(comp, args) {
        var out = [], i, l;
        if (args.layerIndices && args.layerIndices.length) {
            for (i = 0; i < args.layerIndices.length; i++) {
                l = comp.layer(parseInt(args.layerIndices[i], 10));
                if (!l) { fail("No layer at index " + args.layerIndices[i]); }
                out.push(l);
            }
        } else if (args.layerNames && args.layerNames.length) {
            for (i = 0; i < args.layerNames.length; i++) {
                l = comp.layer(args.layerNames[i]);
                if (!l) { fail("Layer not found: " + args.layerNames[i]); }
                out.push(l);
            }
        } else if (args.layerIndex !== undefined || args.layerName !== undefined) {
            out.push(needLayer(comp, args));
        } else {
            var sel = comp.selectedLayers;
            for (i = 0; i < sel.length; i++) { out.push(sel[i]); }
        }
        if (!out.length) { fail("No layers given: pass layerIndices/layerNames/layerIndex/layerName, or select layers in AE"); }
        return out;
    }

    function layoutTime(comp, args) {
        return (args.time !== undefined && args.time !== null) ? parseFloat(args.time) : comp.time;
    }

    // Run fn with the comp's CTI at t (sourcePointToComp evaluates at the current time)
    function atTime(comp, t, fn) {
        var orig = comp.time;
        var moved = Math.abs(orig - t) > 0.00001;
        if (moved) { comp.time = t; }
        try { return fn(); } finally { if (moved) { comp.time = orig; } }
    }

    // Comp-space axis-aligned bounds of a layer at time t
    function layerBounds(comp, layer, t, includeExtents) {
        if (typeof layer.sourceRectAtTime !== "function" || typeof layer.sourcePointToComp !== "function") {
            fail("Layer '" + layer.name + "' has no measurable bounds (camera/light, or AE too old)");
        }
        return atTime(comp, t, function () {
            var r = layer.sourceRectAtTime(t, !!includeExtents);
            var pts = [[r.left, r.top], [r.left + r.width, r.top], [r.left + r.width, r.top + r.height], [r.left, r.top + r.height]];
            var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (var i = 0; i < 4; i++) {
                var p = layer.sourcePointToComp(pts[i]);
                if (p[0] < minX) { minX = p[0]; }
                if (p[0] > maxX) { maxX = p[0]; }
                if (p[1] < minY) { minY = p[1]; }
                if (p[1] > maxY) { maxY = p[1]; }
            }
            return {
                left: minX, top: minY, right: maxX, bottom: maxY,
                width: maxX - minX, height: maxY - minY,
                empty: r.width === 0 && r.height === 0
            };
        });
    }

    function unionBounds(list) {
        var u = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        for (var i = 0; i < list.length; i++) {
            if (list[i].left < u.left) { u.left = list[i].left; }
            if (list[i].top < u.top) { u.top = list[i].top; }
            if (list[i].right > u.right) { u.right = list[i].right; }
            if (list[i].bottom > u.bottom) { u.bottom = list[i].bottom; }
        }
        u.width = u.right - u.left;
        u.height = u.bottom - u.top;
        return u;
    }

    function roundBox(b) {
        var r = function (v) { return Math.round(v * 100) / 100; };
        return { left: r(b.left), top: r(b.top), width: r(b.width), height: r(b.height) };
    }

    // Target box in comp space (see header for args)
    function resolveTargetBox(comp, args, t, layers) {
        var to = args.to || (args.box ? "box" : (args.targetLayer !== undefined ? "layer" : "comp"));
        var b;
        if (to === "comp") {
            b = { left: 0, top: 0, width: comp.width, height: comp.height };
        } else if (to === "box") {
            if (!args.box) { fail("to:'box' needs box {left, top, width, height}"); }
            b = { left: +args.box.left || 0, top: +args.box.top || 0, width: +args.box.width, height: +args.box.height };
        } else if (to === "layer") {
            if (args.targetLayer === undefined) { fail("to:'layer' needs targetLayer (name or index)"); }
            var tl = comp.layer(typeof args.targetLayer === "number" ? args.targetLayer : String(args.targetLayer));
            if (!tl) { fail("Target layer not found: " + args.targetLayer); }
            b = layerBounds(comp, tl, t, false);
        } else if (to === "selection") {
            var lb = [];
            for (var i = 0; i < layers.length; i++) { lb.push(layerBounds(comp, layers[i], t, false)); }
            b = unionBounds(lb);
        } else {
            fail("to must be comp|box|layer|selection");
        }
        if (args.safeArea) {
            var f = args.safeArea === "title" ? 0.1 : (args.safeArea === "action" ? 0.05 : parseFloat(args.safeArea));
            if (isNaN(f)) { fail("safeArea must be title|action|<fraction>"); }
            b = { left: b.left + b.width * f, top: b.top + b.height * f, width: b.width * (1 - 2 * f), height: b.height * (1 - 2 * f) };
        }
        if (args.margin !== undefined && args.margin !== null) {
            var m = args.margin;
            var ml = (typeof m === "number") ? m : (+m.left || 0), mt = (typeof m === "number") ? m : (+m.top || 0);
            var mr = (typeof m === "number") ? m : (+m.right || 0), mb = (typeof m === "number") ? m : (+m.bottom || 0);
            b = { left: b.left + ml, top: b.top + mt, width: b.width - ml - mr, height: b.height - mt - mb };
        }
        if (!(b.width > 0) || !(b.height > 0)) { fail("Target box is empty after margins/safe area"); }
        b.right = b.left + b.width;
        b.bottom = b.top + b.height;
        return b;
    }

    // Shift a position property (and all its keyframes) by d
    function shiftProp(prop, d) {
        if (prop.numKeys > 0) {
            for (var k = 1; k <= prop.numKeys; k++) { prop.setValueAtKey(k, addVec(prop.keyValue(k), d)); }
        } else {
            prop.setValue(addVec(prop.value, d));
        }
    }
    function addVec(v, d) {
        if (typeof v === "number") { return v + d; }
        var out = [];
        for (var i = 0; i < v.length; i++) { out.push(v[i] + (i < d.length ? d[i] : 0)); }
        return out;
    }

    // Move a layer by (dx, dy) in comp space. Parented layers are briefly unparented
    // (the parent setter preserves the on-screen transform) so the delta stays in comp space.
    function moveLayerBy(layer, dx, dy, warnings) {
        if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) { return; }
        var parent = layer.parent;
        if (parent) { layer.parent = null; }
        try {
            var pos = layer.property("ADBE Transform Group").property("ADBE Position");
            if (pos.expressionEnabled && warnings) { warnings.push(layer.name + ": position has an expression; the move may be overridden"); }
            if (pos.dimensionsSeparated) {
                var tg = layer.property("ADBE Transform Group");
                shiftProp(tg.property("ADBE Position_0"), dx);
                shiftProp(tg.property("ADBE Position_1"), dy);
            } else {
                shiftProp(pos, [dx, dy]);
            }
        } finally {
            if (parent) { layer.parent = parent; }
        }
    }

    function alignDelta(b, box, horizontal, vertical) {
        var dx = 0, dy = 0;
        if (horizontal === "left") { dx = box.left - b.left; }
        else if (horizontal === "center") { dx = (box.left + box.width / 2) - (b.left + b.width / 2); }
        else if (horizontal === "right") { dx = box.right - b.right; }
        else if (horizontal && horizontal !== "none") { fail("horizontal must be left|center|right|none"); }
        if (vertical === "top") { dy = box.top - b.top; }
        else if (vertical === "middle" || vertical === "center") { dy = (box.top + box.height / 2) - (b.top + b.height / 2); }
        else if (vertical === "bottom") { dy = box.bottom - b.bottom; }
        else if (vertical && vertical !== "none") { fail("vertical must be top|middle|bottom|none"); }
        return [dx, dy];
    }

    function textDocProp(layer) {
        var p = null;
        try { p = layer.property("ADBE Text Properties").property("ADBE Text Document"); } catch (e) {}
        if (!p) { fail("Layer '" + layer.name + "' is not a text layer"); }
        return p;
    }

    // Set font size at time t, scaling manual leading along with it
    function setFontSize(prop, t, size) {
        var doc = prop.numKeys > 0 ? prop.valueAtTime(t, false) : prop.value;
        var old = doc.fontSize;
        doc.fontSize = size;
        try { if (!doc.autoLeading && old > 0) { doc.leading = doc.leading * size / old; } } catch (e) {}
        if (prop.numKeys > 0) { prop.setValueAtTime(t, doc); } else { prop.setValue(doc); }
    }
    function getFontSize(prop, t) {
        return (prop.numKeys > 0 ? prop.valueAtTime(t, false) : prop.value).fontSize;
    }

    // { comp..., layers (layerIndices|layerNames|layerIndex|layerName|selection),
    //   horizontal: left|center|right|none, vertical: top|middle|bottom|none,
    //   to/box/targetLayer/safeArea/margin (target, default whole comp),
    //   asGroup (align the layers' combined bounds as one block, keeping their layout), time, includeExtents }
    reg("alignLayers", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        var t = layoutTime(comp, args);
        if (!args.horizontal && !args.vertical) { fail("Provide horizontal and/or vertical"); }
        return undo("alignLayers", function () {
            var box = resolveTargetBox(comp, args, t, layers);
            var warnings = [], moved = [], i, d;
            if (args.asGroup) {
                var all = [];
                for (i = 0; i < layers.length; i++) { all.push(layerBounds(comp, layers[i], t, args.includeExtents)); }
                d = alignDelta(unionBounds(all), box, args.horizontal, args.vertical);
                for (i = 0; i < layers.length; i++) { moveLayerBy(layers[i], d[0], d[1], warnings); }
            }
            for (i = 0; i < layers.length; i++) {
                if (!args.asGroup) {
                    var b = layerBounds(comp, layers[i], t, args.includeExtents);
                    if (b.empty) { warnings.push(layers[i].name + ": empty bounds, skipped"); continue; }
                    d = alignDelta(b, box, args.horizontal, args.vertical);
                    moveLayerBy(layers[i], d[0], d[1], warnings);
                }
                moved.push({ name: layers[i].name, index: layers[i].index, bounds: roundBox(layerBounds(comp, layers[i], t, args.includeExtents)) });
            }
            return ok({ message: "Aligned " + moved.length + " layer(s)", target: roundBox(box), layers: moved, warnings: warnings });
        });
    });

    // { comp..., layers (2+), axis: horizontal|vertical, gap (fixed px; default: spread evenly),
    //   to/box/... (optional: spread across that box instead of between the outermost layers), time }
    reg("distributeLayers", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        if (layers.length < 2) { fail("Distribute needs at least 2 layers"); }
        var t = layoutTime(comp, args);
        var horiz = (args.axis || "horizontal") === "horizontal";
        return undo("distributeLayers", function () {
            var items = [], i, total = 0;
            for (i = 0; i < layers.length; i++) {
                var b = layerBounds(comp, layers[i], t, args.includeExtents);
                items.push({ layer: layers[i], b: b, start: horiz ? b.left : b.top, size: horiz ? b.width : b.height });
                total += horiz ? b.width : b.height;
            }
            items.sort(function (a, c) { return a.start - c.start; });
            var useBox = !!(args.to || args.box || args.targetLayer !== undefined || args.safeArea);
            var start, end;
            if (useBox) {
                var box = resolveTargetBox(comp, args, t, layers);
                start = horiz ? box.left : box.top;
                end = horiz ? box.right : box.bottom;
            } else {
                start = items[0].start;
                var last = items[items.length - 1];
                end = last.start + last.size;
            }
            var gap = (args.gap !== undefined && args.gap !== null) ? parseFloat(args.gap) : (end - start - total) / (items.length - 1);
            var cursor = start, warnings = [], out = [];
            for (i = 0; i < items.length; i++) {
                var delta = cursor - items[i].start;
                moveLayerBy(items[i].layer, horiz ? delta : 0, horiz ? 0 : delta, warnings);
                cursor += items[i].size + gap;
                out.push({ name: items[i].layer.name, index: items[i].layer.index });
            }
            return ok({ message: "Distributed " + items.length + " layer(s)", axis: horiz ? "horizontal" : "vertical", gap: Math.round(gap * 100) / 100, order: out, warnings: warnings });
        });
    });

    // { comp..., layers, to: center|topLeft|top|topRight|left|right|bottomLeft|bottom|bottomRight
    //   (or point: [x, y] in layer space), time }
    // Moves the anchor point to that spot of the layer's content WITHOUT moving the layer on screen,
    // so scaling/rotation happen around it. 2D layers only.
    reg("setAnchorPoint", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        var t = layoutTime(comp, args);
        var spots = {
            topLeft: [0, 0], top: [0.5, 0], topRight: [1, 0], left: [0, 0.5], center: [0.5, 0.5],
            right: [1, 0.5], bottomLeft: [0, 1], bottom: [0.5, 1], bottomRight: [1, 1]
        };
        var spot = null;
        if (!args.point) {
            spot = spots[args.to || "center"];
            if (!spot) { fail("to must be one of: center, topLeft, top, topRight, left, right, bottomLeft, bottom, bottomRight"); }
        }
        return undo("setAnchorPoint", function () {
            var out = [], warnings = [];
            for (var i = 0; i < layers.length; i++) {
                var layer = layers[i];
                if (layer.threeDLayer) { warnings.push(layer.name + ": 3D layer skipped (2D only)"); continue; }
                var ap = layer.property("ADBE Transform Group").property("ADBE Anchor Point");
                if (ap.numKeys > 0 || ap.expressionEnabled) { warnings.push(layer.name + ": anchor point is animated or has an expression, skipped"); continue; }
                var target;
                if (args.point) {
                    target = [parseFloat(args.point[0]), parseFloat(args.point[1])];
                } else {
                    var r = layer.sourceRectAtTime(t, false);
                    target = [r.left + spot[0] * r.width, r.top + spot[1] * r.height];
                }
                var before = layerBounds(comp, layer, t, false);
                var oldAp = ap.value;
                ap.setValue(oldAp.length > 2 ? [target[0], target[1], oldAp[2]] : target);
                // Anchor moved the content; move it back by however far it shifted on screen
                var after = layerBounds(comp, layer, t, false);
                moveLayerBy(layer, before.left - after.left, before.top - after.top, warnings);
                out.push({ name: layer.name, index: layer.index, anchorPoint: [Math.round(target[0] * 100) / 100, Math.round(target[1] * 100) / 100] });
            }
            return ok({ message: "Anchor point set on " + out.length + " layer(s)", layers: out, warnings: warnings });
        });
    });

    // Largest/target font size so the layer's bounds fit `box`. Point text scales linearly,
    // so a ratio guess lands almost exactly; paragraph text re-wraps, so binary search.
    function fitFontSize(comp, layer, prop, t, box, mode, minSize, maxSize) {
        var fitsAt = function (size) {
            setFontSize(prop, t, size);
            var b = layerBounds(comp, layer, t, false);
            if (b.empty) { return { ok: false, b: b }; }
            var okW = b.width <= box.width + 0.5, okH = b.height <= box.height + 0.5;
            return { ok: mode === "width" ? okW : (mode === "height" ? okH : okW && okH), b: b };
        };
        var size0 = getFontSize(prop, t);
        var b0 = layerBounds(comp, layer, t, false);
        if (b0.empty) { fail("Layer '" + layer.name + "' has no visible text to measure"); }
        var rw = box.width / b0.width, rh = box.height / b0.height;
        if (mode === "shrink") {
            if (rw >= 1 && rh >= 1) { return size0; }
            maxSize = Math.min(maxSize, size0);
        }
        var ratio = mode === "width" ? rw : (mode === "height" ? rh : Math.min(rw, rh));
        var guess = Math.max(minSize, Math.min(maxSize, size0 * ratio));
        // Bracket the answer: lo always fits, hi never does (or is a hard limit)
        var lo, hi;
        if (fitsAt(guess).ok) {
            lo = hi = guess;
            while (hi < maxSize) {
                hi = Math.min(maxSize, hi * 1.1);
                if (!fitsAt(hi).ok) { break; }
                lo = hi;
            }
            if (lo === hi) { setFontSize(prop, t, lo); return lo; }
        } else {
            lo = hi = guess;
            while (lo > minSize) {
                lo = Math.max(minSize, lo * 0.9);
                if (fitsAt(lo).ok) { break; }
                hi = lo;
            }
            if (!fitsAt(lo).ok) { return lo; } // even minFontSize overflows
        }
        for (var i = 0; i < 16 && hi - lo > 0.05; i++) {
            var mid = (lo + hi) / 2;
            if (fitsAt(mid).ok) { lo = mid; } else { hi = mid; }
        }
        var best = Math.floor(lo * 10) / 10;
        setFontSize(prop, t, best);
        return best;
    }

    // { comp..., layers (text), to/box/targetLayer/safeArea/margin (default whole comp),
    //   mode: fit (default: as large as fits) | shrink (only shrink if overflowing) | width | height,
    //   minFontSize (default 4), maxFontSize (default 2000),
    //   horizontal/vertical: alignment inside the box after fitting (default center/middle; "none" keeps position), time }
    reg("fitTextToBox", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        var t = layoutTime(comp, args);
        var mode = args.mode || "fit";
        if (mode !== "fit" && mode !== "shrink" && mode !== "width" && mode !== "height") { fail("mode must be fit|shrink|width|height"); }
        var minSize = args.minFontSize !== undefined ? parseFloat(args.minFontSize) : 4;
        var maxSize = args.maxFontSize !== undefined ? parseFloat(args.maxFontSize) : 2000;
        return undo("fitTextToBox", function () {
            var box = resolveTargetBox(comp, args, t, layers);
            var out = [], warnings = [];
            for (var i = 0; i < layers.length; i++) {
                var layer = layers[i];
                var prop = textDocProp(layer);
                if (prop.numKeys > 0) { warnings.push(layer.name + ": Source Text is keyframed; set the size at t=" + t); }
                var before = getFontSize(prop, t);
                var size = fitFontSize(comp, layer, prop, t, box, mode, minSize, maxSize);
                var h = args.horizontal === undefined ? "center" : args.horizontal;
                var v = args.vertical === undefined ? "middle" : args.vertical;
                var b = layerBounds(comp, layer, t, false);
                var d = alignDelta(b, box, h, v);
                moveLayerBy(layer, d[0], d[1], warnings);
                b = layerBounds(comp, layer, t, false);
                if (b.width > box.width + 1 || b.height > box.height + 1) {
                    warnings.push(layer.name + ": still overflows at " + size + "px (hit minFontSize, or one word is wider than the box)");
                }
                out.push({ name: layer.name, index: layer.index, fontSizeBefore: before, fontSize: size, bounds: roundBox(b) });
            }
            return ok({ message: "Fitted " + out.length + " text layer(s)", box: roundBox(box), layers: out, warnings: warnings });
        });
    });

    // { comp..., layers (text, in reading order top -> bottom),
    //   levels: [2,1,0,...] per layer (0 = body; default: first layer 2, second 1, the rest 0),
    //   ratio: type-scale ratio (default 1.333 "perfect fourth"; 1.25, 1.5, 1.618 ...),
    //   baseFontSize (default: 4% of the box's shorter side), gap (em of base size, default 0.6),
    //   fill (default false: only shrink to fit; true: also grow to fill the box),
    //   horizontal: left|center|right (default center), vertical: top|middle|bottom (default middle),
    //   to/box/targetLayer/safeArea/margin (default: comp with title-safe area), time }
    // Sizes the layers on a modular type scale, stacks them, and scales the whole block to fit the box.
    // Non-text layers in the list (warped-text precomps, logos) keep their size and are just stacked.
    reg("layoutTextStack", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        var t = layoutTime(comp, args);
        var n = layers.length, i;
        var targetArgs = args;
        if (!args.to && !args.box && args.targetLayer === undefined && !args.safeArea) {
            targetArgs = {}; for (var k in args) { if (args.hasOwnProperty(k)) { targetArgs[k] = args[k]; } }
            targetArgs.safeArea = "title";
        }
        return undo("layoutTextStack", function () {
            var box = resolveTargetBox(comp, targetArgs, t, layers);
            var ratio = args.ratio !== undefined ? parseFloat(args.ratio) : 1.333;
            var base = args.baseFontSize !== undefined ? parseFloat(args.baseFontSize) : Math.min(box.width, box.height) * 0.04;
            var gapEm = args.gap !== undefined ? parseFloat(args.gap) : 0.6;
            var levels = [];
            for (i = 0; i < n; i++) {
                levels.push(args.levels && args.levels[i] !== undefined ? parseFloat(args.levels[i]) : (i === 0 ? 2 : (i === 1 ? 1 : 0)));
            }
            // Non-text layers (e.g. a warpText precomp, a logo) are stacked at their current size
            var props = [];
            for (i = 0; i < n; i++) {
                var tp = null;
                try { tp = textDocProp(layers[i]); } catch (eTp) {}
                props.push(tp);
            }

            var scale = 1, sizes, bounds, total, maxW;
            var measure = function () {
                sizes = []; bounds = []; total = 0; maxW = 0;
                for (var j = 0; j < n; j++) {
                    var s = null;
                    if (props[j]) {
                        s = Math.max(1, Math.round(base * Math.pow(ratio, levels[j]) * scale * 10) / 10);
                        setFontSize(props[j], t, s);
                    }
                    sizes.push(s);
                    var b = layerBounds(comp, layers[j], t, false);
                    bounds.push(b);
                    total += b.height;
                    if (b.width > maxW) { maxW = b.width; }
                }
                total += gapEm * base * scale * (n - 1);
            };
            measure();
            // Scale the whole block (sizes and gaps together) to fit; re-measure since wrapping can change
            for (var pass = 0; pass < 4; pass++) {
                var k2 = Math.min(box.width / maxW, box.height / total);
                if (!args.fill && k2 >= 1) { break; }
                if (Math.abs(k2 - 1) < 0.003) { break; }
                scale *= k2 * (k2 < 1 ? 0.995 : 1);
                measure();
            }

            var gapPx = gapEm * base * scale;
            var vAlign = args.vertical || "middle", hAlign = args.horizontal || "center";
            var y = box.top;
            if (vAlign === "middle" || vAlign === "center") { y = box.top + (box.height - total) / 2; }
            else if (vAlign === "bottom") { y = box.bottom - total; }
            var warnings = [], out = [];
            for (i = 0; i < n; i++) {
                var b2 = bounds[i];
                var x = box.left;
                if (hAlign === "center") { x = box.left + (box.width - b2.width) / 2; }
                else if (hAlign === "right") { x = box.right - b2.width; }
                moveLayerBy(layers[i], x - b2.left, y - b2.top, warnings);
                y += b2.height + gapPx;
                out.push({ name: layers[i].name, index: layers[i].index, level: props[i] ? levels[i] : null, fontSize: sizes[i], fixedSize: !props[i], bounds: roundBox(layerBounds(comp, layers[i], t, false)) });
            }
            if (total > box.height + 1 || maxW > box.width + 1) { warnings.push("Block still overflows the box; reduce text or pass a larger box"); }
            return ok({
                message: "Laid out " + n + " text layer(s) on a " + ratio + " type scale",
                box: roundBox(box), baseFontSize: Math.round(base * scale * 10) / 10, gap: Math.round(gapPx * 10) / 10,
                layers: out, warnings: warnings
            });
        });
    });

    var WARP_STYLES = ["arc", "arcLower", "arcUpper", "arch", "bulge", "shellLower", "shellUpper", "flag", "wave", "fish", "rise", "fisheye", "inflate", "twist", "squeeze"];

    // Wrap a text layer in a precomp sized to its own bounds (+ padding) and return the precomp layer.
    // Warp-type effects map the WHOLE layer rectangle, and a text layer's rectangle is the entire comp,
    // so the text would only get a skewed slice of the warp. A fitted precomp makes the grid match the text.
    function fitPrecompForWarp(comp, layer, t, padFrac) {
        var src = layer.source;
        if (src && src instanceof CompItem && src.comment === "MCP warpText") { return layer; } // already wrapped
        textDocProp(layer); // text layers only
        var b0 = layerBounds(comp, layer, t, false);
        if (b0.empty) { fail("Layer '" + layer.name + "' has no visible text"); }
        // Warps displace mostly by a fraction of the text height, so pad by height, not width
        var pad = Math.ceil(b0.height * padFrac);
        var W = Math.ceil(b0.width + 2 * pad), H = Math.ceil(b0.height + 2 * pad);
        var name = layer.name;
        var wasIndex = layer.index;
        var pre = comp.layers.precompose([wasIndex], name + " (warp)", true);
        pre.comment = "MCP warpText";
        pre.width = W;
        pre.height = H;
        var inner = pre.layer(1);
        var ib = layerBounds(pre, inner, t, false);
        moveLayerBy(inner, pad - ib.left, pad - ib.top, null);
        var outer = comp.layer(wasIndex);
        outer.name = name;
        var tg = outer.property("ADBE Transform Group");
        tg.property("ADBE Anchor Point").setValue([W / 2, H / 2, 0]);
        tg.property("ADBE Position").setValue([b0.left - pad + W / 2, b0.top - pad + H / 2, 0]);
        return outer;
    }

    // { comp..., layers (text), style: arc|arcLower|arcUpper|arch|bulge|shellLower|shellUpper|flag|wave|fish|rise|fisheye|inflate|twist|squeeze,
    //   bend (-100..100, default 50), horizontalDistortion, verticalDistortion (-100..100), axis: horizontal|vertical,
    //   padding (space kept around the text, as a fraction of its height; default 0.25), remove: true (delete the warp) }
    // Photoshop-style warp that follows the text's own bounds: the text is wrapped in a fitted precomp
    // (still editable inside) and AE's Warp effect is applied to it. Calling again updates the same warp.
    reg("warpText", function (args) {
        var comp = needComp(args);
        var layers = resolveLayers(comp, args);
        var t = layoutTime(comp, args);
        var styleIdx = -1;
        if (!args.remove) {
            var want = String(args.style || "arc").toLowerCase();
            for (var s = 0; s < WARP_STYLES.length; s++) { if (WARP_STYLES[s].toLowerCase() === want) { styleIdx = s + 1; } }
            if (styleIdx < 0) { fail("style must be one of: " + WARP_STYLES.join(", ")); }
        }
        var padFrac = args.padding !== undefined ? parseFloat(args.padding) : 0.25;
        return undo("warpText", function () {
            var out = [];
            for (var i = 0; i < layers.length; i++) {
                var target = layers[i];
                if (args.remove) {
                    var fxg = target.property("ADBE Effect Parade");
                    for (var r = fxg.numProperties; r >= 1; r--) { if (fxg.property(r).name === "MCP Warp") { fxg.property(r).remove(); } }
                    out.push({ name: target.name, removed: true });
                    continue;
                }
                target = fitPrecompForWarp(comp, target, t, padFrac);
                var fxGroup = target.property("ADBE Effect Parade");
                var fx = null;
                for (var e = 1; e <= fxGroup.numProperties; e++) {
                    if (fxGroup.property(e).name === "MCP Warp") { fx = fxGroup.property(e); }
                }
                if (!fx) { fx = fxGroup.addProperty("ADBE WRPMESH"); fx.name = "MCP Warp"; }
                fx.property("ADBE WRPMESH-0001").setValue(styleIdx);
                fx.property("ADBE WRPMESH-0002").setValue(args.axis === "vertical" ? 2 : 1);
                fx.property("ADBE WRPMESH-0003").setValue(args.bend !== undefined ? parseFloat(args.bend) : 50);
                fx.property("ADBE WRPMESH-0004").setValue(args.horizontalDistortion !== undefined ? parseFloat(args.horizontalDistortion) : 0);
                fx.property("ADBE WRPMESH-0005").setValue(args.verticalDistortion !== undefined ? parseFloat(args.verticalDistortion) : 0);
                out.push({
                    name: target.name, index: target.index, precomp: target.source.name, precompSize: [target.source.width, target.source.height],
                    style: WARP_STYLES[styleIdx - 1], bend: fx.property("ADBE WRPMESH-0003").value
                });
            }
            return ok({
                message: args.remove ? "Warp removed" : "Warp applied",
                note: args.remove ? undefined : "The text now lives in a fitted precomp (edit it there); the warp is on the precomp layer.",
                layers: out
            });
        });
    });

    // --- Bezier path builders, all in layer space ---
    var DEG = Math.PI / 180;
    function arcPath(cx, cy, r, a0, a1, closed) {
        var segs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90 - 0.0001));
        var step = (a1 - a0) / segs;
        var k = 4 / 3 * Math.tan(step * DEG / 4) * r;
        var verts = [], ins = [], outs = [];
        var count = closed ? segs : segs + 1;
        for (var i = 0; i < count; i++) {
            var a = (a0 + step * i) * DEG;
            verts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            var tx = -Math.sin(a) * k, ty = Math.cos(a) * k;
            outs.push((closed || i < segs) ? [tx, ty] : [0, 0]);
            ins.push((closed || i > 0) ? [-tx, -ty] : [0, 0]);
        }
        var sh = new Shape();
        sh.vertices = verts; sh.inTangents = ins; sh.outTangents = outs; sh.closed = !!closed;
        return sh;
    }
    // Smooth open path through points (Catmull-Rom -> Bezier)
    function smoothPath(pts) {
        var ins = [], outs = [];
        for (var i = 0; i < pts.length; i++) {
            var p0 = pts[Math.max(0, i - 1)], p2 = pts[Math.min(pts.length - 1, i + 1)];
            var tx = (p2[0] - p0[0]) / 6, ty = (p2[1] - p0[1]) / 6;
            outs.push(i < pts.length - 1 ? [tx, ty] : [0, 0]);
            ins.push(i > 0 ? [-tx, -ty] : [0, 0]);
        }
        var sh = new Shape();
        sh.vertices = pts; sh.inTangents = ins; sh.outTangents = outs; sh.closed = false;
        return sh;
    }
    // Comp point -> layer space (2D), via an affine fit of sourcePointToComp (handles parent/scale/rotation)
    function compToLayerFn(comp, layer, t) {
        return atTime(comp, t, function () {
            var o = layer.sourcePointToComp([0, 0]), x = layer.sourcePointToComp([1000, 0]), y = layer.sourcePointToComp([0, 1000]);
            var a = (x[0] - o[0]) / 1000, b = (y[0] - o[0]) / 1000, c = (x[1] - o[1]) / 1000, d = (y[1] - o[1]) / 1000;
            var det = a * d - b * c;
            if (Math.abs(det) < 1e-9) { fail("Layer '" + layer.name + "' is scaled to zero"); }
            return function (p) {
                var px = p[0] - o[0], py = p[1] - o[1];
                return [(d * px - b * py) / det, (-c * px + a * py) / det];
            };
        });
    }

    // { comp..., layer (text), shape: arc (default) | circle | wave | points,
    //   side: top (default; text arches over) | bottom (text curves under, still upright),
    //   radius (px; default: chosen so the text spans `span` degrees), span (degrees the text covers, default 120),
    //   center: [x, y] comp px (default: keep the text where it is),
    //   amplitude, wavelength (wave; default 15% / 50% of the text width),
    //   points: [[x, y], ...] comp px (shape: points; a smooth path through them),
    //   perpendicular (default true), forceAlignment (default false), firstMargin, lastMargin,
    //   justify (default center for arc/circle/wave),
    //   keep: center (default) | top | bottom | none — re-position so the curved text sits where the flat text was,
    //   remove: true (detach and delete the path) }
    // Puts the text on a mask path via Path Options, so glyphs stay sharp and upright along the curve.
    reg("textOnPath", function (args) {
        var comp = needComp(args);
        var layer = needLayer(comp, args);
        var docProp = textDocProp(layer);
        var t = layoutTime(comp, args);
        var shapeType = args.shape || "arc";
        return undo("textOnPath", function () {
            var masks = layer.property("ADBE Mask Parade");
            var mask = null;
            for (var m = 1; m <= masks.numProperties; m++) { if (masks.property(m).name === "MCP Text Path") { mask = masks.property(m); } }
            var pathOpts = layer.property("ADBE Text Properties").property("ADBE Text Path Options");
            if (args.remove) {
                pathOpts.property("ADBE Text Path").setValue(0);
                if (mask) { mask.remove(); }
                return ok({ message: "Text path removed", layer: layer.name });
            }

            // Measure the text flat (detach any current path first)
            pathOpts.property("ADBE Text Path").setValue(0);
            var flat = layerBounds(comp, layer, t, false);
            var r = layer.sourceRectAtTime(t, false);
            if (r.width === 0) { fail("Layer '" + layer.name + "' has no visible text"); }
            var textW = r.width;
            var cx = r.left + r.width / 2, baseY = 0; // point text: baseline of the first line is y = 0
            var toLayer = compToLayerFn(comp, layer, t);
            var bottom = args.side === "bottom";
            var span = args.span !== undefined ? parseFloat(args.span) : 120;
            var radius = args.radius !== undefined ? parseFloat(args.radius) : textW / (span * DEG);
            var shape, centerL;

            if (shapeType === "arc" || shapeType === "circle") {
                // Apex of the curve sits on the text's current baseline centre (or the given centre point)
                var apex = [cx, baseY];
                if (args.center) {
                    centerL = toLayer(args.center);
                } else {
                    centerL = [apex[0], bottom ? apex[1] - radius : apex[1] + radius];
                }
                // Angles in screen space (y down): 270 = top of the circle, 90 = bottom.
                // Top text runs clockwise (increasing angle) over 270; bottom text runs counter-clockwise under 90.
                if (shapeType === "circle") {
                    shape = bottom ? arcPath(centerL[0], centerL[1], radius, 270, -90, true) : arcPath(centerL[0], centerL[1], radius, 90, 450, true);
                } else {
                    var half = Math.min(179, Math.max(span * 0.75, 90)); // path a bit longer than the text so it never runs off
                    shape = bottom ? arcPath(centerL[0], centerL[1], radius, 90 + half, 90 - half, false)
                                   : arcPath(centerL[0], centerL[1], radius, 270 - half, 270 + half, false);
                }
            } else if (shapeType === "wave") {
                var amp = args.amplitude !== undefined ? parseFloat(args.amplitude) : textW * 0.15;
                var wl = args.wavelength !== undefined ? parseFloat(args.wavelength) : textW * 0.5;
                var len = textW * 1.2, pts = [], steps = Math.max(8, Math.ceil(len / (wl / 8)));
                for (var w = 0; w <= steps; w++) {
                    var x = cx - len / 2 + len * w / steps;
                    pts.push([x, baseY - amp * Math.sin(2 * Math.PI * (x - cx) / wl)]);
                }
                shape = smoothPath(pts);
            } else if (shapeType === "points") {
                if (!args.points || args.points.length < 2) { fail("shape:'points' needs points: [[x,y], ...] in comp px (2 or more)"); }
                var lp = [];
                for (var q = 0; q < args.points.length; q++) { lp.push(toLayer(args.points[q])); }
                shape = smoothPath(lp);
            } else {
                fail("shape must be arc|circle|wave|points");
            }

            if (!mask) { mask = masks.addProperty("ADBE Mask Atom"); mask.name = "MCP Text Path"; }
            mask.maskMode = MaskMode.NONE; // a path, not a matte
            mask.property("ADBE Mask Shape").setValue(shape);

            var justify = args.justify || (shapeType === "points" ? null : "center");
            if (justify) {
                var map = { left: ParagraphJustification.LEFT_JUSTIFY, center: ParagraphJustification.CENTER_JUSTIFY, right: ParagraphJustification.RIGHT_JUSTIFY };
                if (!map[justify]) { fail("justify must be left|center|right"); }
                var doc = docProp.numKeys > 0 ? docProp.valueAtTime(t, false) : docProp.value;
                doc.justification = map[justify];
                if (docProp.numKeys > 0) { docProp.setValueAtTime(t, doc); } else { docProp.setValue(doc); }
            }
            pathOpts.property("ADBE Text Path").setValue(mask.propertyIndex);
            pathOpts.property("ADBE Text Reverse Path").setValue(args.reverse ? 1 : 0);
            pathOpts.property("ADBE Text Perpendicular To Path").setValue(args.perpendicular === false ? 0 : 1);
            pathOpts.property("ADBE Text Force Align Path").setValue(args.forceAlignment ? 1 : 0);
            if (args.firstMargin !== undefined) { pathOpts.property("ADBE Text First Margin").setValue(parseFloat(args.firstMargin)); }
            if (args.lastMargin !== undefined) { pathOpts.property("ADBE Text Last Margin").setValue(parseFloat(args.lastMargin)); }

            var warnings = [];
            // Keep the curved text in the space the flat text used (unless an explicit centre was given)
            var keep = args.keep || (args.center ? "none" : "center");
            if (keep !== "none") {
                var curved = layerBounds(comp, layer, t, false);
                var dy = 0;
                if (keep === "center") { dy = (flat.top + flat.height / 2) - (curved.top + curved.height / 2); }
                else if (keep === "top") { dy = flat.top - curved.top; }
                else if (keep === "bottom") { dy = flat.bottom - curved.bottom; }
                else { fail("keep must be center|top|bottom|none"); }
                var dx = (flat.left + flat.width / 2) - (curved.left + curved.width / 2);
                moveLayerBy(layer, dx, dy, warnings);
            }
            if (layer.property("ADBE Transform Group").property("ADBE Rotate Z").value !== 0) { warnings.push("Layer is rotated; the path rotates with it"); }
            return ok({
                message: "Text placed on " + shapeType + " path", layer: layer.name, mask: mask.name, maskIndex: mask.propertyIndex,
                radius: (shapeType === "arc" || shapeType === "circle") ? Math.round(radius * 100) / 100 : undefined,
                side: bottom ? "bottom" : "top", bounds: roundBox(layerBounds(comp, layer, t, false)), warnings: warnings
            });
        });
    });


    // ==================== MOTION QUALITY PACK ====================
    // Shared sampling for listAnimatedProperties / lintMotion. Everything here reads the
    // project only; nothing is changed.

    var TRANSFORM_KIND = {
        "ADBE Position": "position", "ADBE Position_0": "position", "ADBE Position_1": "position", "ADBE Position_2": "position",
        "ADBE Scale": "scale", "ADBE Rotate Z": "rotation", "ADBE Rotate X": "rotation", "ADBE Rotate Y": "rotation",
        "ADBE Orientation": "rotation", "ADBE Opacity": "opacity"
    };
    // Below this per-frame change a property counts as still (px, %, degrees, %)
    var STILL_PER_FRAME = { position: 0.5, scale: 0.2, rotation: 0.1, opacity: 0.5, other: 0.0001 };

    function propIsAnimated(p) {
        try {
            if (p.propertyType !== PropertyType.PROPERTY) { return false; }
            if (p.numKeys > 0) { return true; }
            if (p.expressionEnabled && p.expression && p.expression !== "") { return true; }
        } catch (e) {}
        return false;
    }

    function numericValue(v) {
        if (typeof v === "number") { return [v]; }
        if (v && v.length !== undefined && typeof v[0] === "number") {
            var out = [];
            for (var i = 0; i < v.length; i++) { out.push(v[i]); }
            return out;
        }
        return null;
    }

    // Animated properties of a layer, transform first: [{prop, path, kind}]
    function animatedTracks(layer, maxOther) {
        var tracks = [];
        var tg = null;
        try { tg = layer.property("ADBE Transform Group"); } catch (e0) {}
        if (tg) {
            for (var i = 1; i <= tg.numProperties; i++) {
                var p = tg.property(i);
                var kind = TRANSFORM_KIND[p.matchName];
                if (!kind) { continue; }
                try { if (p.matchName === "ADBE Position" && p.dimensionsSeparated) { continue; } } catch (eS) {}
                try { if (!p.enabled && p.matchName.indexOf("ADBE Position_") === 0) { continue; } } catch (eE) {}
                if (propIsAnimated(p)) { tracks.push({ prop: p, path: ["Transform", p.name], kind: kind }); }
            }
        }
        var others = [];
        var groups = ["ADBE Effect Parade", "ADBE Text Properties", "ADBE Root Vectors Group", "ADBE Mask Parade"];
        for (var g = 0; g < groups.length; g++) {
            var grp = null;
            try { grp = layer.property(groups[g]); } catch (eG) {}
            if (grp) { collectAnimated(grp, [grp.name], others, maxOther); }
        }
        for (var o = 0; o < others.length; o++) { tracks.push(others[o]); }
        return tracks;
    }

    function collectAnimated(group, path, out, max) {
        if (out.length >= max) { return; }
        for (var i = 1; i <= group.numProperties && out.length < max; i++) {
            var p = group.property(i);
            if (p.propertyType === PropertyType.PROPERTY) {
                var numeric = false;
                try {
                    var vt = p.propertyValueType;
                    numeric = (vt === PropertyValueType.OneD || vt === PropertyValueType.TwoD || vt === PropertyValueType.ThreeD ||
                        vt === PropertyValueType.TwoD_SPATIAL || vt === PropertyValueType.ThreeD_SPATIAL || vt === PropertyValueType.COLOR);
                } catch (eV) {}
                if (numeric && propIsAnimated(p)) { out.push({ prop: p, path: path.concat([p.name]), kind: "other" }); }
            } else {
                collectAnimated(p, path.concat([p.name]), out, max);
            }
        }
    }

    // Sample a track over [a, b] every `step` s; returns {times, values, speeds} (speed per second)
    function sampleTrack(track, a, b, step) {
        var times = [], values = [];
        for (var t = a; t <= b + step * 0.001; t += step) {
            var v = null;
            try { v = numericValue(track.prop.valueAtTime(t, false)); } catch (e) {}
            if (!v) { return null; }
            times.push(t); values.push(v);
        }
        var speeds = [];
        for (var i = 0; i < values.length - 1; i++) {
            var d = 0;
            for (var k = 0; k < values[i].length; k++) { var dd = values[i + 1][k] - values[i][k]; d += dd * dd; }
            speeds.push(Math.sqrt(d) / step);
        }
        return { times: times, values: values, speeds: speeds };
    }

    // Moves of a track: runs where it changes faster than the threshold, with a spring's or an
    // exponential ease's settling wiggles merged into the move they finish.
    // Returns [{start, end, samples, peak, mean, overshoot}]
    function findMoves(s, thresholdPerSec, step) {
        var n = s.speeds.length;
        var runs = [];
        var i = 0;
        while (i < n) {
            if (s.speeds[i] <= thresholdPerSec) { i++; continue; }
            var j = i;
            while (j + 1 < n && s.speeds[j + 1] > thresholdPerSec) { j++; }
            runs.push([i, j]);
            i = j + 1;
        }
        function pathLen(r) { var d = 0; for (var k = r[0]; k <= r[1]; k++) { d += s.speeds[k] * step; } return d; }
        var mergeGap = Math.max(2, Math.round((6 / 30) / step));   // ~6 frames at 30 fps
        var merged = [];
        for (var r = 0; r < runs.length; r++) {
            var last = merged.length ? merged[merged.length - 1] : null;
            if (last && runs[r][0] - last.range[1] - 1 <= mergeGap && pathLen(runs[r]) <= 0.35 * last.len) {
                last.range[1] = runs[r][1];
                last.len += pathLen(runs[r]);
            } else {
                merged.push({ range: [runs[r][0], runs[r][1]], len: pathLen(runs[r]) });
            }
        }
        var moves = [];
        for (var q = 0; q < merged.length; q++) {
            var a = merged[q].range[0], b = merged[q].range[1];
            var peak = 0, sum = 0;
            for (var k2 = a; k2 <= b; k2++) { if (s.speeds[k2] > peak) { peak = s.speeds[k2]; } sum += s.speeds[k2]; }
            var count = b - a + 1;
            var v0 = s.values[a], v1 = s.values[b + 1];
            var maxP = 1, span2 = 0;
            for (var d = 0; d < v0.length; d++) { span2 += (v1[d] - v0[d]) * (v1[d] - v0[d]); }
            if (span2 > 0) {
                for (var m = a; m <= b + 1; m++) {
                    var dot = 0;
                    for (var d2 = 0; d2 < v0.length; d2++) { dot += (s.values[m][d2] - v0[d2]) * (v1[d2] - v0[d2]); }
                    if (dot / span2 > maxP) { maxP = dot / span2; }
                }
            }
            moves.push({ start: s.times[a], end: s.times[b + 1], samples: count, peak: peak, mean: sum / count, overshoot: maxP - 1 });
        }
        return moves;
    }

    function r3(x) { return Math.round(x * 1000) / 1000; }

    function analysisWindow(comp, args) {
        var a = (args.start !== undefined && args.start !== null) ? args.start : 0;
        var b = (args.end !== undefined && args.end !== null) ? args.end : comp.duration;
        if (args.range === "workArea") { a = comp.workAreaStart; b = comp.workAreaStart + comp.workAreaDuration; }
        var maxSamples = args.maxSamples || 400;
        var step = Math.max(comp.frameDuration, (b - a) / maxSamples);
        return { a: a, b: b, step: step };
    }

    function pickLayers(comp, args) {
        var out = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var l = comp.layer(i);
            if (args.layerNames && args.layerNames.length) {
                var hit = false;
                for (var n = 0; n < args.layerNames.length; n++) { if (args.layerNames[n] === l.name) { hit = true; } }
                if (!hit) { continue; }
            }
            if (!l.enabled) { continue; }
            try { if (l.guideLayer) { continue; } } catch (eG) {}
            if (typeof LightLayer !== "undefined" && l instanceof LightLayer) { continue; }
            out.push(l);
        }
        return out;
    }

    // { comp..., layerNames?, max (default 12) } — the animated properties worth graphing, transform first
    function coverFraction(comp, L, t) {
        try {
            var bb = layerBounds(comp, L, t, false);
            var w = Math.max(0, Math.min(bb.right, comp.width) - Math.max(bb.left, 0));
            var h = Math.max(0, Math.min(bb.bottom, comp.height) - Math.max(bb.top, 0));
            return (w * h) / (comp.width * comp.height);
        } catch (e) { return 0; }
    }

    // Spreads the slots across layers (each layer's first property, then each layer's second, ...),
    // foreground before full-frame backgrounds, so a busy background can't crowd out the hero's overshoot.
    reg("listAnimatedProperties", function (args) {
        var comp = needComp(args);
        var max = args.max || 12;
        var layers = pickLayers(comp, args);
        var out = [];
        var order = { position: 0, scale: 1, rotation: 2, opacity: 3, other: 4 };
        var mid = comp.workAreaStart + comp.workAreaDuration / 2;
        for (var i = 0; i < layers.length; i++) {
            var tracks = animatedTracks(layers[i], 4);
            if (!tracks.length) { continue; }
            tracks.sort(function (x, y) { return order[x.kind] - order[y.kind]; });
            var bg = coverFraction(comp, layers[i], mid) >= 0.9;
            for (var t = 0; t < tracks.length; t++) {
                out.push({ layerName: layers[i].name, layerIndex: layers[i].index, path: tracks[t].path, kind: tracks[t].kind,
                    numKeys: tracks[t].prop.numKeys, expression: !!(tracks[t].prop.expressionEnabled && tracks[t].prop.expression),
                    background: bg, _rank: t });
            }
        }
        out.sort(function (x, y) {
            return ((x.background ? 1 : 0) - (y.background ? 1 : 0)) || (x._rank - y._rank) || (x.layerIndex - y.layerIndex);
        });
        var total = out.length;
        if (out.length > max) { out = out.slice(0, max); }
        for (var k = 0; k < out.length; k++) { delete out[k]._rank; }
        return ok({ composition: comp.name, frameRate: comp.frameRate, duration: comp.duration,
            workAreaStart: comp.workAreaStart, workAreaEnd: comp.workAreaStart + comp.workAreaDuration,
            totalAnimated: total, properties: out });
    });

    // { comp..., start?, end?, range?: "workArea", layerNames?, maxSamples (400), minMoveFrames (4),
    //   backgroundIdleSeconds (1.5), staggerMinLayers (3) }
    // Flags what makes animation feel flat: constant-speed moves, everything starting on one frame,
    // identical durations, backgrounds that stop, text that isn't held long enough, no overshoot anywhere.
    reg("lintMotion", function (args) {
        var comp = needComp(args);
        var win = analysisWindow(comp, args);
        var fd = comp.frameDuration;
        var minMoveFrames = args.minMoveFrames || 4;
        var bgIdle = (args.backgroundIdleSeconds !== undefined) ? args.backgroundIdleSeconds : 1.5;
        var staggerMin = args.staggerMinLayers || 3;
        var layers = pickLayers(comp, args);
        var issues = [];
        var allMoves = [];     // transform moves: {layer, prop, start, end, ...}
        var perLayer = [];     // {layer, transformMoves, anyMoves, tracks}

        for (var li = 0; li < layers.length; li++) {
            var l = layers[li];
            var a = Math.max(win.a, l.inPoint), b = Math.min(win.b, l.outPoint - fd * 0.5);
            var info = { layer: l, transformMoves: [], anyMoves: [], aliveMoves: [], tracks: 0 };
            perLayer.push(info);
            if (b <= a) { continue; }
            var tracks = animatedTracks(l, 8);
            info.tracks = tracks.length;
            for (var t = 0; t < tracks.length; t++) {
                var s = sampleTrack(tracks[t], a, b, win.step);
                if (!s || s.speeds.length === 0) { continue; }
                var thr = STILL_PER_FRAME[tracks[t].kind] * comp.frameRate;
                var mv = findMoves(s, thr, win.step);
                // "alive" uses a 10x lower threshold: slow drifts and breathing count as background life
                var alive = findMoves(s, thr * 0.1, win.step);
                for (var al = 0; al < alive.length; al++) { info.aliveMoves.push(alive[al]); }
                for (var m = 0; m < mv.length; m++) {
                    mv[m].layer = l.name; mv[m].layerIndex = l.index; mv[m].property = tracks[t].path.join("/"); mv[m].kind = tracks[t].kind;
                    info.anyMoves.push(mv[m]);
                    if (tracks[t].kind !== "other") { info.transformMoves.push(mv[m]); allMoves.push(mv[m]); }
                }
            }
        }

        // 1. constant speed (linear) and 2. too fast
        for (var i = 0; i < allMoves.length; i++) {
            var mo = allMoves[i];
            var frames = Math.round((mo.end - mo.start) / fd);
            if (mo.kind !== "opacity" && mo.samples >= 5 && frames >= 6 && (mo.end - mo.start) <= 3 && mo.peak / mo.mean < 1.12) {
                issues.push({ type: "constantSpeed", severity: "warn", layer: mo.layer, property: mo.property, time: r3(mo.start),
                    detail: mo.property + " moves at a constant speed for " + frames + " frames (" + r3(mo.start) + "–" + r3(mo.end) + " s): mechanical, no acceleration",
                    fix: "Ease it: applyEasing with a named curve (expoOut for entrances, inOut for moves between rests) or a spring" });
            }
            if (mo.kind !== "opacity" && frames >= 2 && frames < minMoveFrames) {
                issues.push({ type: "tooFast", severity: "info", layer: mo.layer, property: mo.property, time: r3(mo.start),
                    detail: mo.property + " completes in " + frames + " frames at " + r3(mo.start) + " s",
                    fix: "Under " + minMoveFrames + " frames reads as a glitch unless it is a deliberate snap; give it 6–12 frames" });
            }
        }

        // 2b. fast moves without motion blur
        var blurWarned = {};
        for (var mb = 0; mb < allMoves.length; mb++) {
            var MB = allMoves[mb];
            if (MB.kind !== "position" || MB.peak / comp.frameRate < 40 || blurWarned[MB.layer]) { continue; }
            var lyr = comp.layer(MB.layerIndex), lBlur = false;
            try { lBlur = !!lyr.motionBlur; } catch (eMb) {}
            if (!comp.motionBlur || !lBlur) {
                blurWarned[MB.layer] = true;
                issues.push({ type: "missingMotionBlur", severity: "info", layer: MB.layer, property: MB.property, time: r3(MB.start),
                    detail: "'" + MB.layer + "' moves up to " + Math.round(MB.peak / comp.frameRate) + " px per frame without motion blur (comp switch " + (comp.motionBlur ? "on" : "off") + ", layer " + (lBlur ? "on" : "off") + ")",
                    fix: "For the final: updateCompSettings { motionBlurSwitch: true, shutterAngle: 180 } and setLayerSwitches { motionBlur: true }" });
            }
        }

        // 3. simultaneous starts across layers
        var starts = allMoves.slice(0).sort(function (x, y) { return x.start - y.start; });
        var gi = 0;
        while (gi < starts.length) {
            var gj = gi, names = {}, count = 0, list = [];
            while (gj < starts.length && starts[gj].start - starts[gi].start < fd * 0.75) {
                if (!names[starts[gj].layer]) { names[starts[gj].layer] = true; count++; list.push(starts[gj].layer); }
                gj++;
            }
            if (count >= staggerMin) {
                issues.push({ type: "simultaneousStart", severity: "warn", layer: null, time: r3(starts[gi].start),
                    detail: count + " layers start moving on the same frame at " + r3(starts[gi].start) + " s: " + list.join(", "),
                    fix: "Stagger them 2–4 frames apart (staggerLayers), leading with the most important element" });
            }
            gi = gj;
        }

        // 4. uniform timing
        if (allMoves.length >= 3) {
            var minF = Infinity, maxF = -Infinity;
            for (var u = 0; u < allMoves.length; u++) {
                var f = Math.round((allMoves[u].end - allMoves[u].start) / fd);
                if (f < minF) { minF = f; }
                if (f > maxF) { maxF = f; }
            }
            if (maxF - minF <= 1) {
                issues.push({ type: "uniformTiming", severity: "warn", layer: null,
                    detail: "All " + allMoves.length + " moves last " + minF + (maxF !== minF ? "–" + maxF : "") + " frames: the rhythm is monotonous",
                    fix: "Vary durations by role: hero 18–30 frames, supporting 10–16, accents 6–8" });
            }
        }

        // 5. no overshoot anywhere
        if (allMoves.length >= 5) {
            var anyOver = false;
            for (var ov = 0; ov < allMoves.length; ov++) { if (allMoves[ov].kind !== "opacity" && allMoves[ov].overshoot > 0.01) { anyOver = true; } }
            if (!anyOver) {
                issues.push({ type: "noOvershoot", severity: "info", layer: null,
                    detail: "None of the " + allMoves.length + " moves overshoots or settles: motion may feel weightless",
                    fix: "Give hero elements a spring (damping ratio 0.5–0.7) or a back-out curve" });
            }
        }

        // 6. background idle
        var bgChecked = [];
        for (var bi = perLayer.length - 1; bi >= 0 && bgChecked.length < 2; bi--) {
            var L = perLayer[bi].layer;
            var cover = coverFraction(comp, L, (win.a + win.b) / 2);
            if (cover < 0.9) { continue; }
            var src = null;
            try { src = L.source; } catch (eSrc) {}
            var entry = { layer: L.name, checked: true };
            if (src && typeof CompItem !== "undefined" && src instanceof CompItem && perLayer[bi].aliveMoves.length === 0) {
                entry.checked = false; entry.note = "precomp: its inner animation is not analysed";
            } else if (src && typeof FootageItem !== "undefined" && src instanceof FootageItem && src.mainSource && !src.mainSource.isStill && perLayer[bi].aliveMoves.length === 0) {
                entry.checked = false; entry.note = "video footage: assumed to move";
            } else {
                var mvs = perLayer[bi].aliveMoves.slice(0).sort(function (x, y) { return x.start - y.start; });
                var lStart = Math.max(win.a, L.inPoint), lEnd = Math.min(win.b, L.outPoint);
                if (mvs.length === 0) {
                    issues.push({ type: "staticBackground", severity: "warn", layer: L.name, time: r3(lStart),
                        detail: "Background '" + L.name + "' never moves (" + r3(lStart) + "–" + r3(lEnd) + " s)",
                        fix: "Give it continuous life independent of the type: applyMotionPreset drift/breathe, a slow camera push, or animated noise" });
                } else {
                    var cursor = lStart;
                    var idle = [];
                    for (var q = 0; q <= mvs.length; q++) {
                        var nextStart = (q < mvs.length) ? mvs[q].start : lEnd;
                        if (nextStart - cursor >= bgIdle) { idle.push([r3(cursor), r3(nextStart)]); }
                        if (q < mvs.length && mvs[q].end > cursor) { cursor = mvs[q].end; }
                    }
                    for (var z = 0; z < idle.length; z++) {
                        issues.push({ type: "backgroundStops", severity: "warn", layer: L.name, time: idle[z][0],
                            detail: "Background '" + L.name + "' is still from " + idle[z][0] + " to " + idle[z][1] + " s",
                            fix: "Keep background motion continuous (looping drift/expression) so it does not stop when the type lands" });
                    }
                }
            }
            bgChecked.push(entry);
        }

        // 6b. pop-on: a layer that enters mid-window already visible, with no move at its in-point
        for (var pi = 0; pi < perLayer.length; pi++) {
            var PL = perLayer[pi].layer;
            var inP = PL.inPoint;
            if (!(inP > win.a + fd * 0.5 && inP < win.b - fd)) { continue; }
            try { if (PL.adjustmentLayer || PL.guideLayer || !PL.enabled) { continue; } } catch (eP) {}
            var opac = 100;
            try { opac = PL.property("ADBE Transform Group").property("ADBE Opacity").valueAtTime(inP, false); } catch (eO) {}
            if (opac < 50) { continue; }
            var entering = false;
            var pm = perLayer[pi].anyMoves || [];
            for (var pq = 0; pq < pm.length; pq++) { if (Math.abs(pm[pq].start - inP) <= fd * 2.5) { entering = true; } }
            if (entering) { continue; }
            issues.push({ type: "popOn", severity: "info", layer: PL.name, time: r3(inP),
                detail: "'" + PL.name + "' appears at " + r3(inP) + " s at " + Math.round(opac) + "% opacity with no entrance move (hard pop)",
                fix: "If not intended: animate it in from its in-point (applyMotionPreset fade/slide), or move its in-point back. staggerLayers { mode: \"keys\" } offsets keyframes without moving in-points" });
        }

        // 7. text hold time
        for (var ti = 0; ti < perLayer.length; ti++) {
            var TL = perLayer[ti].layer;
            if (typeof TextLayer === "undefined" || !(TL instanceof TextLayer)) { continue; }
            var mv2 = perLayer[ti].anyMoves.slice(0).sort(function (x, y) { return x.start - y.start; });
            if (mv2.length === 0) { continue; }
            var words = 1;
            try {
                var txt = String(TL.property("ADBE Text Properties").property("ADBE Text Document").valueAtTime(mv2[0].end, false).text);
                words = txt.replace(/^\s+|\s+$/g, "").split(/\s+/).length;
            } catch (eT) {}
            var need = 0.4 + 0.06 * words;
            var tEnd = Math.min(win.b, TL.outPoint);
            // a hold is the gap between the end of a move and the start of the next one (or the layer's end)
            var settle = mv2[0].end;
            for (var hq = 1; hq <= mv2.length; hq++) {
                var nxt = (hq < mv2.length) ? mv2[hq].start : tEnd;
                if (nxt - settle > fd * 1.5 && nxt - settle < need && (hq < mv2.length || TL.outPoint < comp.duration - fd)) {
                    issues.push({ type: "shortTextHold", severity: "warn", layer: TL.name, time: r3(settle),
                        detail: "'" + TL.name + "' (" + words + " words) is readable for " + r3(nxt - settle) + " s from " + r3(settle) + " s; needs about " + r3(need) + " s",
                        fix: "Hold it longer before the next move or exit" });
                }
                if (hq < mv2.length && mv2[hq].end > settle) { settle = mv2[hq].end; }
            }
        }

        // summary
        var durs = {};
        for (var sd = 0; sd < allMoves.length; sd++) { durs[Math.round((allMoves[sd].end - allMoves[sd].start) / fd)] = true; }
        var distinct = [];
        for (var key in durs) { if (durs.hasOwnProperty(key)) { distinct.push(Number(key)); } }
        distinct.sort(function (x, y) { return x - y; });
        var moveList = [];
        for (var ml = 0; ml < allMoves.length && ml < 80; ml++) {
            var M = allMoves[ml];
            moveList.push({ layer: M.layer, property: M.property, start: r3(M.start), end: r3(M.end),
                frames: Math.round((M.end - M.start) / fd), peakToMean: r3(M.peak / M.mean), overshoot: r3(M.overshoot) });
        }
        moveList.sort(function (x, y) { return x.start - y.start; });
        var warnCount = 0;
        for (var wc = 0; wc < issues.length; wc++) { if (issues[wc].severity === "warn") { warnCount++; } }
        return ok({
            composition: comp.name, window: [r3(win.a), r3(win.b)], sampleStep: r3(win.step),
            layersAnalysed: layers.length, moveCount: allMoves.length, distinctMoveFrames: distinct,
            backgrounds: bgChecked, warnings: warnCount, issueCount: issues.length, issues: issues, moves: moveList,
            note: "Transform moves are measured from sampled values (expressions included). Text animators, effects and masks count only toward background/text activity."
        });
    });


    // ==================== EASING PACK ====================
    // Named curves are cubic-beziers (CSS / Remotion Easing.bezier values).
    var NAMED_CURVES = {
        linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1],
        easeInOut: [0.42, 0, 0.58, 1], inOut: [0.65, 0, 0.35, 1], cubicOut: [0.33, 1, 0.68, 1], quartOut: [0.25, 1, 0.5, 1],
        expoOut: [0.16, 1, 0.3, 1], expoIn: [0.7, 0, 0.84, 0], expoInOut: [0.87, 0, 0.13, 1],
        backOut: [0.34, 1.56, 0.64, 1], backIn: [0.36, 0, 0.66, -0.56], backInOut: [0.68, -0.6, 0.32, 1.6]
    };

    function springUnit(t, w, z) {
        if (t <= 0) { return 0; }
        if (z >= 1) { return 1 - Math.exp(-w * t) * (1 + w * t); }
        var wd = w * Math.sqrt(1 - z * z);
        return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
    }

    // Remotion spring config -> natural frequency w (rad/s) and damping ratio z (Remotion treats z > 1 as critical)
    function springParams(sp) {
        if (sp.w !== undefined) { return { w: Number(sp.w), z: Math.min(1, Number(sp.z !== undefined ? sp.z : 1)) }; }
        var m = (sp.mass !== undefined) ? Number(sp.mass) : 1;
        var k = (sp.stiffness !== undefined) ? Number(sp.stiffness) : 100;
        var c = (sp.damping !== undefined) ? Number(sp.damping) : 10;
        return { w: Math.sqrt(k / m), z: Math.min(1, c / (2 * Math.sqrt(k * m))) };
    }

    // Rest duration like Remotion's measureSpring: last frame the spring is more than 0.005 from its target
    function springRestSeconds(w, z, fps) {
        var last = 0;
        for (var f = 1; f <= fps * 30; f++) {
            var t = f / fps;
            if (Math.abs(1 - springUnit(t, w, z)) > 0.005) { last = t; }
        }
        return last + 1 / fps;
    }

    function easingExpression(kind, p) {
        var head = "// MCP applyEasing: " + p.label + "\n";
        if (kind === "springPhysical") {
            return head +
                "// Each keyframe is a new target, reached with a damped spring from the key's time (Remotion spring()).\n" +
                "var w = " + p.w + ", z = " + p.z + ";\n" +
                "function spring(t) {\n" +
                "  if (t <= 0) return 0;\n" +
                "  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);\n" +
                "  var wd = w * Math.sqrt(1 - z * z);\n" +
                "  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));\n" +
                "}\n" +
                "if (numKeys < 2) { value; } else {\n" +
                "  var v = key(1).value;\n" +
                "  for (var i = 2; i <= numKeys; i++) { v = add(v, mul(sub(key(i).value, key(i - 1).value), spring(time - key(i).time))); }\n" +
                "  v;\n" +
                "}";
        }
        var ease;
        if (kind === "bezier") {
            ease = "var x1 = " + p.x1 + ", y1 = " + p.y1 + ", x2 = " + p.x2 + ", y2 = " + p.y2 + ";\n" +
                "function cbPart(a, b, s) { return 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s; }\n" +
                "function curve(u) {\n" +
                "  var lo = 0, hi = 1, s = u;\n" +
                "  for (var i = 0; i < 30; i++) { s = (lo + hi) / 2; if (cbPart(x1, x2, s) < u) lo = s; else hi = s; }\n" +
                "  return cbPart(y1, y2, s);\n" +
                "}\n";
        } else { // springFit: Remotion Easing.spring — the spring squeezed to fit each keyframe gap
            ease = "var w = " + p.w + ", z = " + p.z + ", D = " + p.D + ";   // D: the spring's rest time (s)\n" +
                "function curve(u) {\n" +
                "  if (u >= 1) return 1;\n" +
                "  var t = u * D;\n" +
                "  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);\n" +
                "  var wd = w * Math.sqrt(1 - z * z);\n" +
                "  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));\n" +
                "}\n";
        }
        return head + ease +
            "var perceptual = " + (p.perceptual ? "true" : "false") + ";   // true: scale in area, like output: 'perceptual-scale'\n" +
            "function mix(av, bv, e) {\n" +
            "  if (!perceptual) return av + (bv - av) * e;\n" +
            "  var A = av * Math.abs(av), B = bv * Math.abs(bv), r = A + (B - A) * e;\n" +
            "  return r < 0 ? -Math.sqrt(-r) : Math.sqrt(r);\n" +
            "}\n" +
            "if (numKeys < 2 || time <= key(1).time || time >= key(numKeys).time) { value; } else {\n" +
            "  var i = 1;\n" +
            "  while (i < numKeys && key(i + 1).time <= time) i++;\n" +
            "  var a = key(i), b = key(i + 1);\n" +
            "  var e = curve((time - a.time) / (b.time - a.time));\n" +
            "  var av = a.value, bv = b.value;\n" +
            "  if (typeof av === \"number\") { mix(av, bv, e); } else {\n" +
            "    var out = [];\n" +
            "    for (var k = 0; k < av.length; k++) out.push(mix(av[k], bv[k], e));\n" +
            "    out;\n" +
            "  }\n" +
            "}";
    }

    function isSpatial(prop) {
        return prop.propertyValueType === PropertyValueType.TwoD_SPATIAL || prop.propertyValueType === PropertyValueType.ThreeD_SPATIAL;
    }

    // Native temporal eases that reproduce cubic-bezier(x1,y1,x2,y2) on keys [from..to]
    function applyNativeBezier(prop, c, fromKey, toKey) {
        var x1 = Math.max(0.001, c[0]), y1 = c[1], x2 = Math.min(0.999, c[2]), y2 = c[3];
        var segs = 0;
        for (var k = fromKey; k < toKey; k++) {
            var t0 = prop.keyTime(k), t1 = prop.keyTime(k + 1), T = t1 - t0;
            if (T <= 0) { continue; }
            var v0 = prop.keyValue(k), v1 = prop.keyValue(k + 1);
            var outE = [], inE = [];
            if (isSpatial(prop)) {
                var d2 = 0;
                for (var d = 0; d < v0.length; d++) { d2 += (v1[d] - v0[d]) * (v1[d] - v0[d]); }
                var dist = Math.sqrt(d2);
                outE.push(new KeyframeEase(y1 * dist / (x1 * T), x1 * 100));
                inE.push(new KeyframeEase((1 - y2) * dist / ((1 - x2) * T), (1 - x2) * 100));
            } else {
                var a0 = (typeof v0 === "number") ? [v0] : v0, a1 = (typeof v1 === "number") ? [v1] : v1;
                for (var dd = 0; dd < a0.length; dd++) {
                    var delta = a1[dd] - a0[dd];
                    outE.push(new KeyframeEase(y1 * delta / (x1 * T), x1 * 100));
                    inE.push(new KeyframeEase((1 - y2) * delta / ((1 - x2) * T), (1 - x2) * 100));
                }
            }
            // keep the other side of each key as it is
            prop.setInterpolationTypeAtKey(k, prop.keyInInterpolationType(k), KeyframeInterpolationType.BEZIER);
            prop.setInterpolationTypeAtKey(k + 1, KeyframeInterpolationType.BEZIER, prop.keyOutInterpolationType(k + 1));
            prop.setTemporalEaseAtKey(k, prop.keyInTemporalEase(k), outE);
            prop.setTemporalEaseAtKey(k + 1, inE, prop.keyOutTemporalEase(k + 1));
            segs++;
        }
        return segs;
    }

    // { comp..., layerIndex|layerName, path  (or targets: [{layerName|layerIndex, path}]),
    //   curve: name | [x1,y1,x2,y2]  or  spring: {stiffness, damping, mass} | {w, z},
    //   springMode: "fit" (default: Remotion Easing.spring, each key gap eased) | "physical" (Remotion spring(), keys are targets),
    //   method: "auto" (default) | "native" | "expression", perceptual (bool, for Scale),
    //   fromKey, toKey (native only; default all), replaceExpression (bool) }
    reg("applyEasing", function (args) {
        var comp = needComp(args);
        var targets = args.targets && args.targets.length ? args.targets : [{ layerIndex: args.layerIndex, layerName: args.layerName, path: args.path }];
        var c = null, label = "";
        if (args.spring) {
            label = "spring " + JSON.stringify(args.spring) + " (" + (args.springMode || "fit") + ")";
        } else {
            var cv = args.curve || "expoOut";
            if (typeof cv === "string") {
                c = NAMED_CURVES[cv];
                if (!c) { var names = []; for (var nm in NAMED_CURVES) { if (NAMED_CURVES.hasOwnProperty(nm)) { names.push(nm); } } fail("Unknown curve '" + cv + "'. Named curves: " + names.join(", ")); }
                label = cv + " [" + c.join(", ") + "]";
            } else if (cv.length === 4) {
                c = [Number(cv[0]), Number(cv[1]), Number(cv[2]), Number(cv[3])];
                label = "cubic-bezier(" + c.join(", ") + ")";
            } else { fail("curve must be a name or [x1, y1, x2, y2]"); }
            if (c[0] < 0 || c[0] > 1 || c[2] < 0 || c[2] > 1) { fail("cubic-bezier x1 and x2 must be within 0..1"); }
        }
        var overshoots = c && (c[1] < 0 || c[1] > 1 || c[3] < 0 || c[3] > 1);
        var method = args.method || "auto";
        if (args.spring && method === "native") { fail("Springs need method expression (native eases cannot overshoot or oscillate)"); }
        if (overshoots && method === "native") { fail("This curve overshoots (y outside 0..1); native eases cannot do that. Use method expression"); }
        var useExpr = (method === "expression") || !!args.spring || overshoots || !!args.perceptual;
        if (method === "native" && args.perceptual) { fail("perceptual scale needs method expression"); }

        return undo("applyEasing", function () {
            var results = [];
            for (var ti = 0; ti < targets.length; ti++) {
                var tg = targets[ti];
                var layer = needLayer(comp, tg);
                var prop = resolvePath(layer, tg.path);
                if (!isLeafProperty(prop)) { fail("Path resolves to a group: " + tg.path); }
                if (prop.numKeys < 2) { fail("'" + layer.name + "' " + prop.name + " needs at least 2 keyframes (they are the stops the curve runs between)"); }
                if (useExpr) {
                    var existing = "";
                    try { existing = prop.expression || ""; } catch (eX) {}
                    if (existing !== "" && existing.indexOf("// MCP applyEasing") !== 0 && !args.replaceExpression) {
                        fail("'" + layer.name + "' " + prop.name + " already has an expression; pass replaceExpression: true to overwrite it");
                    }
                    var expr;
                    if (args.spring) {
                        var sp = springParams(args.spring);
                        if (args.springMode === "physical") {
                            expr = easingExpression("springPhysical", { label: label, w: sp.w, z: sp.z });
                        } else {
                            expr = easingExpression("springFit", { label: label, w: sp.w, z: sp.z, D: springRestSeconds(sp.w, sp.z, comp.frameRate), perceptual: args.perceptual });
                        }
                    } else {
                        expr = easingExpression("bezier", { label: label, x1: c[0], y1: c[1], x2: c[2], y2: c[3], perceptual: args.perceptual });
                    }
                    prop.expression = expr;
                    var err = "";
                    try { err = prop.expressionError || ""; } catch (eE) {}
                    results.push({ layer: layer.name, property: prop.name, method: "expression", keys: prop.numKeys, expressionError: err });
                } else {
                    var from = Math.max(1, args.fromKey || 1), to = Math.min(prop.numKeys, args.toKey || prop.numKeys);
                    var segs = applyNativeBezier(prop, c, from, to);
                    results.push({ layer: layer.name, property: prop.name, method: "native", segments: segs, keys: [from, to] });
                }
            }
            return ok({ message: "Easing " + label + " applied to " + results.length + " propert" + (results.length === 1 ? "y" : "ies"), curve: label, results: results });
        });
    });

    // ==================== CHECKPOINTS ====================
    // Labelled copies of the saved .aep next to the project, to go back to after a build step goes wrong.

    function checkpointFolder() {
        if (!app.project.file) { fail("Save the project first: checkpoints are copies of the saved .aep"); }
        var pf = app.project.file;
        var base = pf.name.replace(/\.aep$/i, "");
        var dir = new Folder(pf.parent.fsName + "/" + base + "_checkpoints");
        if (!dir.exists) { dir.create(); }
        return { dir: dir, base: base, file: pf };
    }

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function listCheckpointFiles(cf) {
        var files = cf.dir.getFiles("*.aep") || [];
        var out = [];
        for (var i = 0; i < files.length; i++) { if (files[i] instanceof File) { out.push(files[i]); } }
        out.sort(function (a, b) { return a.name < b.name ? 1 : (a.name > b.name ? -1 : 0); }); // newest first
        return out;
    }

    function makeCheckpoint(label, save) {
        var cf = checkpointFolder();
        if (save !== false) { app.project.save(); }
        var d = new Date();
        var stamp = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-" + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
        var clean = String(label || "checkpoint").replace(/[^a-zA-Z0-9_-]+/g, "-").substring(0, 40);
        var name = cf.base + "__" + stamp + "__" + clean + ".aep";
        var target = new File(cf.dir.fsName + "/" + name);
        if (!cf.file.copy(target.fsName)) { fail("Could not copy the project to " + target.fsName); }
        return { name: name, path: target.fsName, label: clean, saved: save !== false };
    }

    // { label?, save (default true: saves the project first, so the checkpoint has the current state) }
    reg("checkpoint", function (args) {
        var cp = makeCheckpoint(args.label, args.save);
        return ok({ message: "Checkpoint '" + cp.label + "' saved", checkpoint: cp, count: listCheckpointFiles(checkpointFolder()).length });
    });

    reg("listCheckpoints", function () {
        var cf = checkpointFolder();
        var files = listCheckpointFiles(cf);
        var out = [];
        for (var i = 0; i < files.length; i++) {
            var parts = files[i].name.replace(/\.aep$/i, "").split("__");
            out.push({ index: i + 1, name: files[i].name, stamp: parts[1] || "", label: parts[2] || "", path: files[i].fsName });
        }
        return ok({ project: cf.file.fsName, folder: cf.dir.fsName, checkpoints: out });
    });

    // { name | index (1 = newest) } — saves a "pre-revert" checkpoint, closes the project, puts the
    // checkpoint's content back at the project's own path, and reopens it.
    reg("revertToCheckpoint", function (args) {
        var cf = checkpointFolder();
        var files = listCheckpointFiles(cf);
        var pick = null;
        if (args.name) { for (var i = 0; i < files.length; i++) { if (files[i].name === args.name) { pick = files[i]; } } }
        else if (args.index) { pick = files[args.index - 1] || null; }
        if (!pick) { fail("Checkpoint not found; listCheckpoints shows the names"); }
        var safety = makeCheckpoint("pre-revert", true);
        var projPath = cf.file.fsName;
        var projName = cf.file.name;
        app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
        var staged = new File(projPath + ".restore");
        if (!pick.copy(staged.fsName)) { app.open(new File(projPath)); fail("Could not stage the checkpoint; the project was reopened unchanged"); }
        var orig = new File(projPath);
        if (!orig.remove()) { staged.remove(); app.open(new File(projPath)); fail("Could not replace the project file; reopened unchanged"); }
        if (!staged.rename(projName)) { fail("Could not move the checkpoint into place. Your work is safe in " + safety.path); }
        var proj = app.open(new File(projPath));
        return ok({ message: "Reverted to '" + pick.name + "'", project: projPath, restoredFrom: pick.fsName, safetyCheckpoint: safety.path,
            numItems: proj ? proj.numItems : null });
    });

    // ==================== DELIVERY CHECKS ====================
    // Read-only checks for broadcast work: layout, loop seams, and what breaks on another machine.

    function textDocOf(layer, t) {
        try { return layer.property("ADBE Text Properties").property("ADBE Text Document").valueAtTime(t, false); } catch (e) { return null; }
    }

    function opacityAt(layer, t) {
        try { return layer.property("ADBE Transform Group").property("ADBE Opacity").valueAtTime(t, false); } catch (e) { return 100; }
    }

    // { comp..., times? [s], layerNames?, safeArea (default 0.05 = EBU R95 graphics safe; "title" 0.1, "action" 0.05, or a fraction),
    //   minTextPx (default 2.2% of comp height), alignTolerance (px, default 6) }
    // Text layers are measured while they hold (middle of their time on screen), or at the given times.
    reg("lintLayout", function (args) {
        var comp = needComp(args);
        var frac = 0.05;
        if (args.safeArea !== undefined && args.safeArea !== null) {
            frac = args.safeArea === "title" ? 0.1 : (args.safeArea === "action" ? 0.05 : parseFloat(args.safeArea));
            if (isNaN(frac) || frac < 0 || frac >= 0.5) { fail("safeArea must be title|action|<fraction 0..0.5>"); }
        }
        var minPx = args.minTextPx || comp.height * 0.022;
        var tol = (args.alignTolerance !== undefined) ? args.alignTolerance : 6;
        var safe = { left: comp.width * frac, top: comp.height * frac, right: comp.width * (1 - frac), bottom: comp.height * (1 - frac) };
        var layers = pickLayers(comp, args), texts = [], i, j;
        for (i = 0; i < layers.length; i++) { if (layers[i] instanceof TextLayer) { texts.push(layers[i]); } }

        var times = [];
        if (args.times && args.times.length) { times = args.times.slice(0); }
        else {
            for (i = 0; i < texts.length; i++) {
                var tIn = Math.max(0, texts[i].inPoint), tOut = Math.min(comp.duration, texts[i].outPoint);
                if (tOut <= tIn) { continue; }
                var mid = Math.round((tIn + tOut) / 2 / comp.frameDuration) * comp.frameDuration, seen = false;
                for (j = 0; j < times.length; j++) { if (Math.abs(times[j] - mid) < comp.frameDuration / 2) { seen = true; } }
                if (!seen) { times.push(mid); }
            }
        }
        var issues = [], done = {}, measured = [];
        function add(key, issue) { if (!done[key]) { done[key] = true; issues.push(issue); } }

        for (var ti = 0; ti < times.length; ti++) {
            var t = times[ti], vis = [];
            for (i = 0; i < texts.length; i++) {
                var l = texts[i];
                if (t < l.inPoint || t >= l.outPoint || opacityAt(l, t) < 10) { continue; }
                var doc = textDocOf(l, t);
                if (!doc || !/\S/.test(String(doc.text))) { continue; }
                var b = layerBounds(comp, l, t, false);
                if (b.empty) { continue; }
                var src = l.sourceRectAtTime(t, false);
                vis.push({ layer: l, b: b, px: src.height > 0 ? doc.fontSize * b.height / src.height : doc.fontSize, rotated: false });
                try { vis[vis.length - 1].rotated = Math.abs(l.property("ADBE Transform Group").property("ADBE Rotate Z").valueAtTime(t, false)) > 0.5; } catch (eR) {}
            }
            for (i = 0; i < vis.length; i++) {
                var v = vis[i], n = v.layer.name, B = v.b;
                measured.push({ layer: n, time: r3(t), bounds: roundBox(B), textPx: Math.round(v.px * 10) / 10 });
                if (B.left < -0.5 || B.top < -0.5 || B.right > comp.width + 0.5 || B.bottom > comp.height + 0.5) {
                    add("clip" + v.layer.index, { type: "clipped", severity: "warn", layer: n, time: r3(t), detail: "'" + n + "' runs outside the frame while it should be readable",
                        fix: "fitTextToBox { to: \"comp\", safeArea: " + frac + " } or move it" });
                } else if (B.left < safe.left - 0.5 || B.top < safe.top - 0.5 || B.right > safe.right + 0.5 || B.bottom > safe.bottom + 0.5) {
                    add("safe" + v.layer.index, { type: "outsideSafeArea", severity: "warn", layer: n, time: r3(t),
                        detail: "'" + n + "' crosses the " + r3(frac * 100) + "% safe area by " + Math.round(Math.max(safe.left - B.left, safe.top - B.top, B.right - safe.right, B.bottom - safe.bottom)) + " px",
                        fix: "alignLayers or fitTextToBox with safeArea: " + frac });
                }
                if (!v.rotated && v.px < minPx) {
                    add("small" + v.layer.index, { type: "smallText", severity: "warn", layer: n, time: r3(t), detail: "'" + n + "' is about " + Math.round(v.px) + " px on screen; the minimum is " + Math.round(minPx) + " px",
                        fix: "Make it larger or cut words" });
                }
                var off = (B.left + B.right) / 2 - comp.width / 2;
                if (Math.abs(off) > 1.5 && Math.abs(off) <= tol) {
                    add("center" + v.layer.index, { type: "almostCentred", severity: "info", layer: n, time: r3(t), detail: "'" + n + "' sits " + r3(off) + " px off the comp's vertical centre line",
                        fix: "alignLayers { horizontal: \"center\" }" });
                }
                for (j = i + 1; j < vis.length; j++) {
                    var C = vis[j].b, m = vis[j].layer.name;
                    var ow = Math.min(B.right, C.right) - Math.max(B.left, C.left), oh = Math.min(B.bottom, C.bottom) - Math.max(B.top, C.top);
                    if (ow > 0 && oh > 0 && ow * oh > 0.05 * Math.min(B.width * B.height, C.width * C.height)) {
                        add("over" + v.layer.index + "_" + vis[j].layer.index, { type: "textOverlap", severity: "warn", layer: n, other: m, time: r3(t), detail: "'" + n + "' and '" + m + "' overlap at " + r3(t) + " s",
                            fix: "Separate them (layoutTextStack), or stagger so one leaves before the other arrives" });
                    }
                    var dl = Math.abs(B.left - C.left), dc = Math.abs((B.left + B.right - C.left - C.right) / 2), dr = Math.abs(B.right - C.right);
                    var best = Math.min(dl, dc, dr);
                    if (best > 1.5 && best <= tol) {
                        add("align" + v.layer.index + "_" + vis[j].layer.index, { type: "almostAligned", severity: "info", layer: n, other: m, time: r3(t),
                            detail: "'" + n + "' and '" + m + "' miss a shared " + (best === dl ? "left edge" : (best === dr ? "right edge" : "centre")) + " by " + r3(best) + " px", fix: "alignLayers on both" });
                    }
                }
            }
        }
        var warns = 0;
        for (i = 0; i < issues.length; i++) { if (issues[i].severity === "warn") { warns++; } }
        return ok({ composition: comp.name, textLayers: texts.length, checkedTimes: times, safeArea: frac, minTextPx: r3(minPx), warnings: warns, issues: issues, measured: measured,
            note: "Only text layers of this comp are measured, not text inside precomps. Contrast and logos need a look at render-frame." });
    });

    // { comp..., start?, end? (default the whole comp; range: "workArea"), tolerance (default 0.5 = share of one frame's normal step), maxDepth (3) }
    // A loop is seamless when the frame AFTER the last equals the first, and it leaves at the speed it arrived.
    reg("checkLoop", function (args) {
        var root = needComp(args);
        var w = analysisWindow(root, args);
        var tolerance = (args.tolerance !== undefined) ? args.tolerance : 0.5;
        var maxDepth = (args.maxDepth !== undefined) ? args.maxDepth : 3;
        var issues = [], unchecked = [], checked = 0;

        function dist(p, q) { var s = 0; for (var i = 0; i < p.length; i++) { s += (p[i] - q[i]) * (p[i] - q[i]); } return Math.sqrt(s); }
        function diff(p, q) { var o = []; for (var i = 0; i < p.length; i++) { o.push(p[i] - q[i]); } return o; }

        function walk(comp, a, b, trail, depth) {
            var fd = comp.frameDuration;
            for (var i = 1; i <= comp.numLayers; i++) {
                var l = comp.layer(i);
                if (!l.enabled) { continue; }
                try { if (l.guideLayer) { continue; } } catch (eG) {}
                if (l.outPoint <= a || l.inPoint >= b) { continue; }
                var where = trail + l.name;
                var atStart = l.inPoint <= a + fd * 0.5, atEnd = l.outPoint >= b - fd * 0.5;
                if (atStart !== atEnd && opacityAt(l, atStart ? a : b - fd) > 1) {
                    issues.push({ type: "layerPops", severity: "warn", layer: where, detail: "Visible on the " + (atStart ? "first" : "last") + " frame but not on the " + (atStart ? "last" : "first") + " one",
                        fix: "Trim it to cover the whole loop, or fade it to 0% before the seam" });
                }
                if (!atStart || !atEnd) { continue; }
                var tracks = animatedTracks(l, 200);
                for (var k = 0; k < tracks.length; k++) {
                    var p = tracks[k].prop, v0, v0n, v1, v1p, prev, next;
                    try {
                        v0 = numericValue(p.valueAtTime(a, false)); v0n = numericValue(p.valueAtTime(a + fd, false));
                        v1 = numericValue(p.valueAtTime(b, false)); v1p = numericValue(p.valueAtTime(b - fd, false));
                    } catch (eV) { continue; }
                    if (!v0 || !v1 || !v0n || !v1p) { continue; }
                    checked++;
                    var gap = diff(v1, v0), turns = false;
                    if (tracks[k].kind === "rotation") {
                        for (var g = 0; g < gap.length; g++) {
                            var whole = Math.round(gap[g] / 360) * 360;
                            if (whole !== 0) { turns = true; }
                            gap[g] -= whole;
                        }
                    }
                    var zero = []; for (var z = 0; z < gap.length; z++) { zero.push(0); }
                    var jump = dist(gap, zero), still = STILL_PER_FRAME[tracks[k].kind];
                    var into = diff(v1, v1p), out = diff(v0n, v0);
                    var speed = Math.max(dist(into, zero), dist(out, zero));
                    var name = tracks[k].path.join("/");
                    if (jump > Math.max(still, speed * tolerance)) {
                        var evo = p.name === "Evolution" || p.name === "Random Evolution";
                        if (evo && Math.abs(gap[0] / 360 - Math.round(gap[0] / 360)) < 0.001) {
                            unchecked.push({ layer: where, property: name, reason: "Evolution turns " + Math.round(gap[0] / 360) + "x: seamless only with Cycle Evolution on and its cycle dividing that number" });
                            continue;
                        }
                        issues.push({ type: "valueJump", severity: "warn", layer: where, property: name, startValue: v0, seamValue: v1,
                            detail: name + " jumps by " + r3(jump) + " at the seam (a normal step there is " + r3(speed) + ")",
                            fix: "The value one frame after the last must equal the first: loopOut(\"cycle\") with matching end keys, or drive it from time % duration" });
                    } else {
                        var kick = dist(into, out);
                        if (kick > Math.max(still, speed * tolerance)) {
                            issues.push({ type: "speedJump", severity: "warn", layer: where, property: name,
                                detail: name + " arrives at " + r3(dist(into, zero)) + " and leaves at " + r3(dist(out, zero)) + " per frame: the loop hitches" + (turns ? " although the rotation closes" : ""),
                                fix: "Match the speed on both sides of the seam: linear for constant motion, or a sine built from whole cycles" });
                        }
                    }
                }
                var src = null; try { src = l.source; } catch (eS) {}
                if (src && src instanceof CompItem) {
                    var remap = false; try { remap = l.timeRemapEnabled; } catch (eT) {}
                    if (remap || (l.stretch !== undefined && l.stretch !== 100)) { unchecked.push({ layer: where, reason: "precomp with time remap or stretch: run checkLoop on '" + src.name + "' itself" }); }
                    else if (depth >= maxDepth) { unchecked.push({ layer: where, reason: "nested deeper than maxDepth" }); }
                    else { walk(src, a - l.startTime, b - l.startTime, where + " > ", depth + 1); }
                } else if (src && src instanceof FootageItem && src.mainSource && src.mainSource.isStill === false) {
                    unchecked.push({ layer: where, reason: "video footage: check the rendered file with review-video { loop: true }" });
                }
                try {
                    var fx = l.property("ADBE Effect Parade");
                    for (var e = 1; fx && e <= fx.numProperties; e++) {
                        if (/particle|partic|snow|rain|foam|shatter|bubbles|hair|echo|posterize time|noise hls auto|grain/i.test(fx.property(e).name + " " + fx.property(e).matchName)) {
                            unchecked.push({ layer: where, property: fx.property(e).name, reason: "this effect runs on its own clock, so keyframes can't prove the seam" });
                        }
                    }
                } catch (eF) {}
            }
        }
        walk(root, w.a, w.b, "", 0);
        return ok({ composition: root.name, start: w.a, end: w.b, frames: Math.round((w.b - w.a) / root.frameDuration), propertiesChecked: checked,
            seamless: issues.length === 0 ? (unchecked.length ? "unproven" : true) : false, issues: issues, unchecked: unchecked,
            next: issues.length ? undefined : "Confirm on the render: review-video { path, loop: true }" });
    });

    // First-party effects whose match names don't start with "ADBE " or "CC "
    var BUNDLED_FX = "|APC CardDanceCam|APC CardWipeCam|APC Caustics|APC Colorama|APC Foam|APC Radio Waves|APC Shatter|APC Vegas|APC Wave World|CINEMA 4D Effect|" +
        "CS BlockLoad|CS Color Neutralizer|CS CrossBlur|CS HexTile|CS Kernel|CS LineSweep|CS Threads|CS Vignette|CSRainfall|CSSnowfall|EXtractoR|IDentifier|" +
        "ISL MochaShapeImporter|Keylight 906|SYNTHAP CF Color Finesse 2|VISINF Grain Duplication|VISINF Grain Implant|VISINF Grain Removal|";

    // { comp..., target: "mogrt" (default) | "render" } — what will break on the editor's or render machine
    reg("preflightDelivery", function (args) {
        var comp = needComp(args);
        var target = args.target || "mogrt";
        if (target !== "mogrt" && target !== "render") { fail("target must be mogrt|render"); }
        var mogrt = target === "mogrt";
        var issues = [], footage = [], fonts = {}, fontList = [], seenComp = {}, seenItem = {}, seenFx = {}, comps = 0;
        function add(sev, type, detail, fix, layer) { issues.push({ type: type, severity: sev, layer: layer || null, detail: detail, fix: fix }); }

        function checkFootage(item, where) {
            if (seenItem[item.id]) { return; }
            seenItem[item.id] = true;
            var file = null; try { file = item.file || (item.mainSource ? item.mainSource.file : null); } catch (e0) {}
            if (item.footageMissing) { add("error", "missingFootage", "'" + item.name + "' is offline", "Relink with replaceFootageFile", where); return; }
            if (!file) { return; }
            var p = String(file.fsName), ext = extOf(p);
            footage.push({ item: item.name, path: p });
            if (/^(\/private)?\/tmp\/|^\/(private\/)?var\/folders\/|[\\\/]Temp[\\\/]/i.test(p)) {
                add(mogrt ? "error" : "warn", "temporaryPath", "'" + item.name + "' is read from a temporary folder: " + p, "Copy it into the project folder and replaceFootageFile", where);
            }
            if (mogrt && /^(mov|avi|mxf|dxv|mkv|webm)$/.test(ext)) {
                add("error", "riskyFootageFormat", "'" + item.name + "' is ." + ext + ": it can open offline in Premiere on Windows (Resolume DXV or another importer may have claimed it on this Mac)",
                    "Convert to H.264 .mp4 (or a PNG sequence if it needs alpha) in the project folder, then replaceFootageFile", where);
            }
        }

        function checkFont(layer, where) {
            var doc = textDocOf(layer, layer.inPoint);
            if (!doc) { return; }
            var fo = null, name = doc.font; try { fo = doc.fontObject; } catch (eF) {}
            if (fonts[name]) { return; }
            fonts[name] = true;
            var info = { postScriptName: name };
            if (fo) { info.family = fo.familyName; info.style = fo.styleName; info.adobeFonts = !!fo.isFromAdobeFonts; info.substituted = !!fo.isSubstitute; }
            else {
                try { if (app.fonts.getFontsByPostScriptName(name).length === 0) { info.substituted = true; } } catch (eG) {}
            }
            fontList.push(info);
            if (info.substituted) { add("error", "missingFont", "'" + name + "' is not installed here; After Effects shows a substitute", "Install or activate the font, then reopen the project", where); }
            else if (mogrt && info.adobeFonts === false) { add("warn", "fontNotEmbedded", "'" + name + "' is not an Adobe font, so the .mogrt does not carry it", "Tell the editor to install it before importing", where); }
        }

        function walk(c, trail) {
            if (seenComp[c.id]) { return; }
            seenComp[c.id] = true; comps++;
            for (var i = 1; i <= c.numLayers; i++) {
                var l = c.layer(i), where = trail + l.name;
                if (l instanceof TextLayer) { checkFont(l, where); }
                var src = null; try { src = l.source; } catch (eS) {}
                if (src && src instanceof CompItem) { walk(src, where + " > "); }
                else if (src && src instanceof FootageItem) { checkFootage(src, where); }
                try {
                    var fx = l.property("ADBE Effect Parade");
                    for (var e = 1; fx && e <= fx.numProperties; e++) {
                        var mn = fx.property(e).matchName;
                        if (/^(ADBE |CC |Pseudo\/)/.test(mn) || BUNDLED_FX.indexOf("|" + mn + "|") >= 0 || seenFx[mn]) { continue; }
                        seenFx[mn] = true;
                        add(mogrt ? "error" : "warn", "thirdPartyEffect", "'" + fx.property(e).name + "' (" + mn + ") is a plug-in the other machine may not have",
                            "Rebuild it with built-in effects or pre-render the layer", where);
                    }
                } catch (eF) {}
                var errs = [];
                try { walkExpressions(l, [], errs, true); } catch (eX) {}
                for (var x = 0; x < errs.length; x++) { add("error", "expressionError", errs[x].path.join("/") + ": " + errs[x].error, "Fix or remove the expression", where); }
            }
        }
        walk(comp, "");

        var controls = [];
        if (mogrt) {
            var n = 0; try { n = comp.motionGraphicsTemplateControllerCount; } catch (eN) {}
            for (var q = 1; q <= n; q++) { try { controls.push(comp.getMotionGraphicsTemplateControllerName(q)); } catch (eQ) {} }
            if (!n) { add("error", "noControls", "Nothing is exposed in Essential Graphics, so the editor can't change anything", "addToEssentialGraphics for each field"); }
            var tn = ""; try { tn = comp.motionGraphicsTemplateName; } catch (eT) {}
            if (!tn || /^untitled/i.test(tn)) { add("warn", "noTemplateName", "The template has no name", "exportMogrt { templateName }"); }
            var prot = 0;
            try { var mp = comp.markerProperty; for (var m = 1; m <= mp.numKeys; m++) { if (mp.keyValue(m).protectedRegion) { prot++; } } } catch (eM) {}
            if (!prot) { add("warn", "noProtectedRegion", "No protected regions: stretching the clip in Premiere also stretches the in and out animations", "addProtectedRegion for the intro and the outro"); }
            if (parseInt(app.version, 10) >= 27) { add("info", "newVersion", "After Effects " + app.version + ": Premiere older than this major version can't open the .mogrt", "Export from After Effects 2026 if the editors are on Premiere 2026"); }
        }
        var errors = 0, warns = 0;
        for (var k = 0; k < issues.length; k++) { if (issues[k].severity === "error") { errors++; } else if (issues[k].severity === "warn") { warns++; } }
        return ok({ composition: comp.name, target: target, ready: errors === 0, errors: errors, warnings: warns, issues: issues,
            fonts: fontList, footage: footage, controls: controls, compsChecked: comps });
    });

    // { comp..., start, end, comment? } — comp marker Premiere never time-stretches (.mogrt intros and outros)
    reg("addProtectedRegion", function (args) {
        var comp = needComp(args);
        var a = parseFloat(args.start), b = parseFloat(args.end);
        if (isNaN(a) || isNaN(b) || b <= a || a < 0 || b > comp.duration + 0.0001) { fail("Provide 'start' and 'end' in seconds, inside the comp, end after start"); }
        return undo("addProtectedRegion", function () {
            var mv = new MarkerValue(args.comment || "protected");
            mv.duration = b - a;
            mv.protectedRegion = true;
            comp.markerProperty.setValueAtTime(a, mv);
            return ok({ message: "Protected region added", composition: comp.name, start: a, end: b });
        });
    });

    // ==================== TYPE AND 3D (newer After Effects APIs) ====================

    function fontAxes(fo) {
        var out = [], raw = null;
        try { raw = fo ? fo.designAxesData : null; } catch (e) {}
        for (var i = 0; raw && i < raw.length; i++) {
            var x = raw[i];
            // the scripting guide says min/max/default, Adobe's help page minValue/maxValue/defaultValue
            out.push({ tag: x.tag, name: x.name, min: x.min !== undefined ? x.min : x.minValue, max: x.max !== undefined ? x.max : x.maxValue,
                defaultValue: x["default"] !== undefined ? x["default"] : x.defaultValue });
        }
        return out;
    }

    // { comp..., layer... } = axes of that layer's font; { query? } = installed variable fonts
    reg("listFontAxes", function (args) {
        if (args.layerName || args.layerIndex !== undefined) {
            var comp = needComp(args), layer = needLayer(comp, args), doc = textDocOf(layer, layer.inPoint);
            if (!doc) { fail("'" + layer.name + "' is not a text layer"); }
            var axes = fontAxes(doc.fontObject);
            return ok({ layer: layer.name, font: doc.font, variable: axes.length > 0, axes: axes });
        }
        if (!app.fonts) { fail("Needs After Effects 24 or newer"); }
        var groups = app.fonts.fontsWithDefaultDesignAxes || [], out = [], q = args.query ? String(args.query).toLowerCase() : null;
        for (var i = 0; i < groups.length; i++) {
            var f = groups[i];
            if (f && f.length !== undefined && !f.postScriptName) { f = f[0]; }
            if (!f || (q && String(f.familyName).toLowerCase().indexOf(q) < 0)) { continue; }
            out.push({ family: f.familyName, style: f.styleName, postScriptName: f.postScriptName, axes: fontAxes(f) });
        }
        return ok({ count: out.length, fonts: out });
    });

    // { comp..., layer..., axis: "wght", from, to?, start?, duration? (0.8), mode: "layer" (default) | "characters", keys? [{time, value}], name? }
    // "layer" keyframes the axis for the whole text; "characters" sweeps it through the text with a range selector.
    reg("animateFontAxis", function (args) {
        var comp = needComp(args), layer = needLayer(comp, args);
        if (!(layer instanceof TextLayer)) { fail("'" + layer.name + "' is not a text layer"); }
        var doc = textDocOf(layer, layer.inPoint), axes = fontAxes(doc.fontObject), axis = null, tags = [], i;
        var tag = args.axis || "wght", mode = args.mode || "layer";
        for (i = 0; i < axes.length; i++) { tags.push(axes[i].tag); if (axes[i].tag === tag) { axis = axes[i]; } }
        if (!axes.length) { fail("'" + doc.font + "' is not a variable font; listFontAxes shows the installed ones"); }
        if (!axis) { fail("'" + doc.font + "' has no '" + tag + "' axis; it has: " + tags.join(", ")); }
        if (mode !== "layer" && mode !== "characters") { fail("mode must be layer|characters"); }
        var keys = args.keys, start = (args.start !== undefined) ? args.start : layer.inPoint, dur = args.duration || 0.8;
        if (!keys || !keys.length) {
            if (args.from === undefined) { fail("Provide 'from' (and 'to'), or 'keys'"); }
            keys = [{ time: start, value: args.from }];
            if (args.to !== undefined) { keys.push({ time: start + dur, value: args.to }); }
        }
        for (i = 0; i < keys.length; i++) {
            if (keys[i].value < axis.min || keys[i].value > axis.max) { fail(tag + " " + keys[i].value + " is outside this font's range " + axis.min + "–" + axis.max); }
        }
        if (mode === "characters" && args.keys) { fail("mode characters takes from/start/duration, not keys"); }
        return undo("animateFontAxis", function () {
            var an = layer.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator");
            an.name = args.name || ("Axis " + tag);
            var animName = an.name;
            var props = an.property("ADBE Text Animator Properties");
            if (typeof props.addVariableFontAxis !== "function") { an.remove(); fail("Needs After Effects 26.0 or newer (this is " + app.version + ")"); }
            var target = props.addVariableFontAxis(tag), animated = [];
            if (mode === "layer") {
                if (keys.length === 1) { target.setValue(keys[0].value); }
                else { for (var k = 0; k < keys.length; k++) { target.setValueAtTime(keys[k].time, keys[k].value); } animated = pathString(target); }
            } else {
                // characters not yet passed by the selector show `from`; behind it the text returns to its own setting
                target.setValue(keys[0].value);
                var sel = layer.property("ADBE Text Properties").property("ADBE Text Animators").property(animName).property("ADBE Text Selectors").addProperty("ADBE Text Selector");
                var st = sel.property("ADBE Text Percent Start");
                st.setValueAtTime(start, 0); st.setValueAtTime(start + dur, 100);
                animated = pathString(st);
            }
            return ok({ message: "Variable font axis '" + tag + "' added", layer: layer.name, animator: animName, mode: mode, keyedPath: animated,
                next: animated.length ? "Shape it with applyEasing on keyedPath. Changing weight or width reflows the text: check the widest moment with lintLayout" : undefined });
        });
    });

    // { comp..., layer..., ranges: [{ match: "word" (with occurrence?) | start, end (0-based, end exclusive), font?, fontSize?, fillColor?, tracking?, baselineShift?, fauxBold?, fauxItalic?, strokeColor?, strokeWidth? }] }
    // Styles parts of one text layer (After Effects 24.3+), so mixed weights and colours stay a single editable line.
    reg("styleTextRange", function (args) {
        var comp = needComp(args), layer = needLayer(comp, args);
        if (!(layer instanceof TextLayer)) { fail("'" + layer.name + "' is not a text layer"); }
        if (!args.ranges || !args.ranges.length) { fail("Provide 'ranges'"); }
        var prop = textDocProp(layer), doc = prop.value;
        if (prop.numKeys > 0) { fail("Source Text is keyframed; styleTextRange works on unkeyed text"); }
        if (typeof doc.characterRange !== "function") { fail("Needs After Effects 24.3 or newer (this is " + app.version + ")"); }
        var text = String(doc.text), spans = [], simple = ["font", "fontSize", "tracking", "baselineShift", "fauxBold", "fauxItalic"], i;
        for (i = 0; i < args.ranges.length; i++) {
            var r = args.ranges[i], a, b;
            if (r.match !== undefined) {
                var needle = String(r.match), at = -1;
                if (!needle.length) { fail("ranges[" + i + "].match is empty"); }
                for (var o = 0; o < (r.occurrence || 1); o++) { at = text.indexOf(needle, at + 1); if (at < 0) { break; } }
                if (at < 0) { fail("'" + needle + "' not found in '" + text + "'"); }
                a = at; b = at + needle.length;
            } else { a = r.start; b = r.end; }
            if (a === undefined || b === undefined || a < 0 || b <= a || b > text.length) { fail("ranges[" + i + "] is outside the text (0–" + text.length + ")"); }
            if (r.font && app.fonts && app.fonts.getFontsByPostScriptName(r.font).length === 0) { fail("Font '" + r.font + "' is not installed; use a PostScript name"); }
            spans.push([a, b]);
        }
        return undo("styleTextRange", function () {
            var out = [];
            for (var s = 0; s < spans.length; s++) {
                var R = args.ranges[s], cr = doc.characterRange(spans[s][0], spans[s][1]);
                for (var p = 0; p < simple.length; p++) { if (R[simple[p]] !== undefined) { cr[simple[p]] = R[simple[p]]; } }
                if (R.fillColor) { cr.applyFill = true; cr.fillColor = R.fillColor; }
                if (R.strokeColor) { cr.applyStroke = true; cr.strokeColor = R.strokeColor; }
                if (R.strokeWidth !== undefined) { cr.strokeWidth = R.strokeWidth; }
                out.push({ start: spans[s][0], end: spans[s][1], text: text.substring(spans[s][0], spans[s][1]) });
            }
            prop.setValue(doc);
            return ok({ message: "Styled " + out.length + " range(s)", layer: layer.name, ranges: out });
        });
    });

    // { comp..., type: cube|sphere|plane|torus|cone|cylinder, name?, options? {width, radius, ...}, bevel? {radius, sides}, position?, orientation? }
    reg("createParametricMesh", function (args) {
        var comp = needComp(args);
        if (typeof ParametricMeshType === "undefined" || typeof comp.layers.addParametricMesh !== "function") { fail("Needs After Effects 26.3 or newer (this is " + app.version + ")"); }
        var type = String(args.type || "cube").toUpperCase();
        if (!/^(CUBE|SPHERE|PLANE|TORUS|CONE|CYLINDER)$/.test(type)) { fail("type must be cube|sphere|plane|torus|cone|cylinder"); }
        if (args.bevel && !/^(CUBE|CONE|CYLINDER)$/.test(type)) { fail("Only cube, cone and cylinder can be bevelled"); }
        return undo("createParametricMesh", function () {
            var l = comp.layers.addParametricMesh(args.name || type.toLowerCase(), ParametricMeshType[type]);
            var applied = [], failed = [];
            function setAll(group, label, vals) {
                for (var key in vals) {
                    if (!vals.hasOwnProperty(key)) { continue; }
                    try {
                        var cur = group[key];
                        if (cur === undefined || cur === null) { throw new Error("no such option"); }
                        // animatable Property on some options, plain value on others
                        if (typeof cur.setValue === "function") { cur.setValue(vals[key]); } else { group[key] = vals[key]; }
                        applied.push(label + "." + key);
                    } catch (e) { failed.push({ option: label + "." + key, error: e.toString() }); }
                }
            }
            if (args.options) { setAll(l.parametricMeshOptions, "options", args.options); }
            if (args.bevel) { setAll(l.parametricBevelOptions, "bevel", args.bevel); }
            var tg = l.property("ADBE Transform Group");
            if (args.position) { tg.property("ADBE Position").setValue(args.position); }
            if (args.orientation) { tg.property("ADBE Orientation").setValue(args.orientation); }
            var warnings = [];
            if (comp.renderer === "ADBE Advanced 3d" || comp.renderer === "ADBE Ernst") { warnings.push("The comp uses the " + (comp.renderer === "ADBE Ernst" ? "Cinema 4D" : "Classic 3D") + " renderer; meshes need Advanced 3D (Composition Settings > 3D Renderer)"); }
            return ok({ message: "Mesh created", layer: { name: l.name, index: l.index }, applied: applied, failed: failed, warnings: warnings });
        });
    });

    // { comp..., layer..., matteLayer: name|index, type: alpha|alphaInverted|luma|lumaInverted, hideMatte? } or { ..., remove: true }
    // Any layer can be the matte (After Effects 23+); it doesn't have to sit directly above.
    reg("setTrackMatte", function (args) {
        var comp = needComp(args), layer = needLayer(comp, args);
        if (typeof layer.setTrackMatte !== "function") { fail("Needs After Effects 23 or newer, and a layer with video"); }
        return undo("setTrackMatte", function () {
            if (args.remove) { layer.removeTrackMatte(); return ok({ message: "Track matte removed", layer: layer.name }); }
            if (args.matteLayer === undefined) { fail("Provide 'matteLayer' (name or index)"); }
            var byIndex = typeof args.matteLayer === "number";
            var matte = findLayerInComp(comp, byIndex ? args.matteLayer : undefined, byIndex ? undefined : args.matteLayer);
            if (!matte) { fail("Matte layer not found: " + args.matteLayer); }
            if (matte.index === layer.index) { fail("A layer can't be its own matte"); }
            var types = { alpha: TrackMatteType.ALPHA, alphaInverted: TrackMatteType.ALPHA_INVERTED, luma: TrackMatteType.LUMA, lumaInverted: TrackMatteType.LUMA_INVERTED };
            var tt = types[args.type || "alpha"];
            if (tt === undefined) { fail("type must be alpha|alphaInverted|luma|lumaInverted"); }
            layer.setTrackMatte(matte, tt);
            if (args.hideMatte !== undefined) { matte.enabled = !args.hideMatte; }
            return ok({ message: "Track matte set", layer: layer.name, matte: matte.name, type: args.type || "alpha" });
        });
    });

    // ==================== BUILD DRY RUN ====================
    // Checks a buildComposition spec without touching the project.
    function dryRunBuild(spec) {
        var errors = [], warnings = [];
        var compDur = 10, existing = null;
        if (spec.comp && spec.comp.name && !spec.compId && !spec.compName) {
            var c = spec.comp;
            if (c.width !== undefined && !(parseInt(c.width) >= 4 && parseInt(c.width) <= 30000)) { errors.push("comp.width must be 4..30000"); }
            if (c.height !== undefined && !(parseInt(c.height) >= 4 && parseInt(c.height) <= 30000)) { errors.push("comp.height must be 4..30000"); }
            if (c.frameRate !== undefined && !(parseFloat(c.frameRate) > 0 && parseFloat(c.frameRate) <= 999)) { errors.push("comp.frameRate must be 0..999"); }
            compDur = parseFloat(c.duration) || 10;
            for (var ci = 1; ci <= app.project.numItems; ci++) {
                var it = app.project.item(ci);
                if (it instanceof CompItem && it.name === c.name) { warnings.push("A comp named '" + c.name + "' already exists; names resolve to the first match"); break; }
            }
        } else {
            existing = findCompByArgs(spec);
            if (!existing) { errors.push("Composition not found"); } else { compDur = existing.duration; }
        }
        var names = {}, known = {};
        if (existing) { for (var el = 1; el <= existing.numLayers; el++) { known[existing.layer(el).name] = true; } }
        var specs = spec.layers || [];
        for (var a = 0; a < specs.length; a++) { if (specs[a].name) { known[specs[a].name] = true; } }
        var effectNames = null;
        try {
            if (app.effects && app.effects.length) {
                effectNames = {};
                for (var ef = 0; ef < app.effects.length; ef++) { effectNames[app.effects[ef].matchName] = true; effectNames[app.effects[ef].displayName] = true; }
            }
        } catch (eEf) {}
        var types = { text: 1, shape: 1, solid: 1, adjustment: 1, "null": 1, camera: 1, light: 1 };
        var counts = {};
        for (var li = 0; li < specs.length; li++) {
            var ls = specs[li], where = "layer " + li + (ls.name ? " '" + ls.name + "'" : "");
            var type = ls.type || "solid";
            if (!types[type]) { errors.push(where + ": unknown type '" + type + "'"); }
            counts[type] = (counts[type] || 0) + 1;
            if (!ls.name) { warnings.push(where + ": no name (give every layer a unique name so later commands can address it)"); }
            else if (names[ls.name]) { errors.push(where + ": duplicate layer name"); }
            else if (existing && existing.layer(ls.name)) { warnings.push(where + ": a layer with this name already exists in the comp"); }
            if (ls.name) { names[ls.name] = true; }
            var la = ls.args || {};
            if (type === "text") {
                if (la.text === undefined) { warnings.push(where + ": text layer without args.text"); }
                var font = la.fontFamily || la.font;
                if (font) {
                    try {
                        if (app.fonts && typeof app.fonts.getFontsByPostScriptName === "function" && app.fonts.getFontsByPostScriptName(font).length === 0) {
                            errors.push(where + ": font '" + font + "' is not installed (After Effects would substitute it silently); use a PostScript name");
                        }
                    } catch (eF) {}
                }
            }
            var effs = ls.effects || [];
            for (var e = 0; e < effs.length; e++) {
                var en = effs[e].matchName || effs[e].name;
                if (!en) { errors.push(where + ": effect " + e + " has no matchName or name"); }
                else if (effectNames && !effectNames[en]) { errors.push(where + ": effect '" + en + "' is not installed"); }
            }
            var kfs = ls.keyframes || [];
            for (var k = 0; k < kfs.length; k++) {
                if (!kfs[k].path) { errors.push(where + ": keyframes[" + k + "] has no path"); }
                var keys = kfs[k].keys || [];
                if (!keys.length) { warnings.push(where + ": keyframes[" + k + "] has no keys"); }
                for (var q = 0; q < keys.length; q++) {
                    if (keys[q].time === undefined || keys[q].time === null) { errors.push(where + ": keyframes[" + k + "].keys[" + q + "] has no time"); }
                    else if (keys[q].time < 0 || keys[q].time > compDur) { warnings.push(where + ": key at " + keys[q].time + " s is outside the comp (0–" + compDur + " s)"); }
                }
            }
            var exs = ls.expressions || [];
            for (var x = 0; x < exs.length; x++) {
                var src = String(exs[x].expression || exs[x].expressionString || "");
                if (!exs[x].path) { errors.push(where + ": expressions[" + x + "] has no path"); }
                var re = /layer\(\s*["']([^"']+)["']\s*\)/g, mm;
                while ((mm = re.exec(src)) !== null) {
                    if (!known[mm[1]]) { errors.push(where + ": expression references layer '" + mm[1] + "', which is neither in the spec nor in the comp"); }
                }
            }
            if (ls.parent !== undefined && typeof ls.parent === "string" && !known[ls.parent]) {
                errors.push(where + ": parent '" + ls.parent + "' is neither in the spec nor in the comp");
            }
        }
        return JSON.stringify({ status: errors.length ? "error" : "success", dryRun: true, valid: errors.length === 0,
            errors: errors, warnings: warnings, plan: { layers: specs.length, byType: counts, compDuration: compDur, newComp: !existing } }, null, 2);
    }
    if (commandRegistry.buildComposition) {
        var realBuild = commandRegistry.buildComposition;
        commandRegistry.buildComposition = function (args) {
            if (args && args.dryRun) {
                try { return dryRunBuild(args); }
                catch (e) { return JSON.stringify({ status: "error", dryRun: true, message: e.toString() }, null, 2); }
            }
            return realBuild(args);
        };
    }


})();
