// mcp-bridge-auto.jsx
// After Effects bridge panel for the MCP server: connects out to the server's
// bridge hub over a local TCP socket and runs the commands it hands over.
// Install into Scripts/ScriptUI Panels, then open Window > mcp-bridge-auto.jsx.

// Reported by __ping so the server can tell when this installed panel is out of date.
var MCP_BRIDGE_VERSION = "2.1.0";

// --- Function Definitions ---

// --- createComposition (from createComposition.jsx) --- 
function createComposition(args) {
    try {
        var name = args.name || "New Composition";
        var width = parseInt(args.width) || 1920;
        var height = parseInt(args.height) || 1080;
        var pixelAspect = parseFloat(args.pixelAspect) || 1.0;
        var duration = parseFloat(args.duration) || 10.0;
        var frameRate = parseFloat(args.frameRate) || 30.0;
        var bgColor = args.backgroundColor ? [args.backgroundColor.r/255, args.backgroundColor.g/255, args.backgroundColor.b/255] : [0, 0, 0];
        var newComp = app.project.items.addComp(name, width, height, pixelAspect, duration, frameRate);
        if (args.backgroundColor) {
            newComp.bgColor = bgColor;
        }
        return JSON.stringify({
            status: "success", message: "Composition created successfully",
            composition: { name: newComp.name, id: newComp.id, width: newComp.width, height: newComp.height, pixelAspect: newComp.pixelAspect, duration: newComp.duration, frameRate: newComp.frameRate, bgColor: newComp.bgColor }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- createTextLayer (from createTextLayer.jsx) ---
function createTextLayer(args) {
    try {
        var compName = args.compName || "";
        var text = args.text || "Text Layer";
        var position = args.position || [960, 540]; 
        var fontSize = args.fontSize || 72;
        var color = args.color || [1, 1, 1]; 
        var startTime = args.startTime || 0;
        var duration = (args.duration !== undefined && args.duration !== null) ? parseFloat(args.duration) : 0; // 0 = to comp end
        var fontFamily = args.fontFamily || "Arial";
        var alignment = args.alignment || "center"; 
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }
        var textLayer = comp.layers.addText(text);
        var textProp = textLayer.property("ADBE Text Properties").property("ADBE Text Document");
        var textDocument = textProp.value;
        textDocument.fontSize = fontSize;
        textDocument.fillColor = color;
        textDocument.font = fontFamily;
        if (alignment === "left") { textDocument.justification = ParagraphJustification.LEFT_JUSTIFY; } 
        else if (alignment === "center") { textDocument.justification = ParagraphJustification.CENTER_JUSTIFY; } 
        else if (alignment === "right") { textDocument.justification = ParagraphJustification.RIGHT_JUSTIFY; }
        textProp.setValue(textDocument);
        textLayer.property("Position").setValue(position);
        textLayer.startTime = startTime;
        if (args.outPoint !== undefined && args.outPoint !== null) { textLayer.outPoint = parseFloat(args.outPoint); }
        else if (duration > 0) { textLayer.outPoint = startTime + duration; }
        else { textLayer.outPoint = comp.duration; }
        return JSON.stringify({
            status: "success", message: "Text layer created successfully",
            layer: { name: textLayer.name, index: textLayer.index, type: "text", inPoint: textLayer.inPoint, outPoint: textLayer.outPoint, position: textLayer.property("Position").value }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- createShapeLayer (from createShapeLayer.jsx) --- 
function createShapeLayer(args) {
    try {
        var compName = args.compName || "";
        var shapeType = args.shapeType || "rectangle"; 
        var position = args.position || [960, 540]; 
        var size = args.size || [200, 200]; 
        var fillColor = args.fillColor || [1, 0, 0]; 
        var strokeColor = args.strokeColor || [0, 0, 0]; 
        var strokeWidth = args.strokeWidth || 0; 
        var startTime = args.startTime || 0;
        var duration = (args.duration !== undefined && args.duration !== null) ? parseFloat(args.duration) : 0; // 0 = to comp end
        var name = args.name || "Shape Layer";
        var points = args.points || 5; 
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }
        var shapeLayer = comp.layers.addShape();
        shapeLayer.name = name;
        var contents = shapeLayer.property("Contents"); 
        var shapeGroup = contents.addProperty("ADBE Vector Group");
        var groupContents = shapeGroup.property("Contents"); 
        // roundness / cornerRadius accepted interchangeably; applies to rectangles
        var roundness = (args.roundness !== undefined && args.roundness !== null) ? args.roundness
                      : ((args.cornerRadius !== undefined && args.cornerRadius !== null) ? args.cornerRadius : null);
        var shapePathProperty;
        if (shapeType === "rectangle" || shapeType === "roundedRectangle") {
            shapePathProperty = groupContents.addProperty("ADBE Vector Shape - Rect");
            shapePathProperty.property("Size").setValue(size);
            // "roundedRectangle" with no explicit radius gets a sensible default so it
            // never renders as an invisible/degenerate layer.
            if (roundness === null && shapeType === "roundedRectangle") {
                roundness = Math.min(size[0], size[1]) * 0.25;
            }
            if (roundness !== null) { shapePathProperty.property("ADBE Vector Rect Roundness").setValue(roundness); }
        } else if (shapeType === "ellipse") {
            shapePathProperty = groupContents.addProperty("ADBE Vector Shape - Ellipse");
            shapePathProperty.property("Size").setValue(size);
        } else if (shapeType === "polygon" || shapeType === "star") {
            shapePathProperty = groupContents.addProperty("ADBE Vector Shape - Star");
            shapePathProperty.property("Type").setValue(shapeType === "polygon" ? 1 : 2);
            shapePathProperty.property("Points").setValue(points);
            shapePathProperty.property("Outer Radius").setValue(size[0] / 2);
            if (shapeType === "star") { shapePathProperty.property("Inner Radius").setValue(size[0] / 3); }
        } else {
            throw new Error("Unknown shapeType '" + shapeType + "' (rectangle|roundedRectangle|ellipse|polygon|star)");
        }
        var fill = groupContents.addProperty("ADBE Vector Graphic - Fill");
        fill.property("Color").setValue(fillColor);
        fill.property("Opacity").setValue(100);
        if (strokeWidth > 0) {
            var stroke = groupContents.addProperty("ADBE Vector Graphic - Stroke");
            stroke.property("Color").setValue(strokeColor);
            stroke.property("Stroke Width").setValue(strokeWidth);
            stroke.property("Opacity").setValue(100);
        }
        shapeLayer.property("Position").setValue(position);
        shapeLayer.startTime = startTime;
        if (args.outPoint !== undefined && args.outPoint !== null) { shapeLayer.outPoint = parseFloat(args.outPoint); }
        else if (duration > 0) { shapeLayer.outPoint = startTime + duration; }
        else { shapeLayer.outPoint = comp.duration; }
        return JSON.stringify({
            status: "success", message: "Shape layer created successfully",
            layer: { name: shapeLayer.name, index: shapeLayer.index, type: "shape", shapeType: shapeType, inPoint: shapeLayer.inPoint, outPoint: shapeLayer.outPoint, position: shapeLayer.property("Position").value }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- createCamera ---
function createCamera(args) {
    try {
        var compName = args.compName || "";
        var name = args.name || "Camera";
        var zoom = args.zoom || 1777.78; // Default ~50mm equivalent
        var position = args.position; // Optional [x, y, z]
        var pointOfInterest = args.pointOfInterest; // Optional [x, y, z]
        var oneNode = args.oneNode || false; // If true, create a one-node camera (no point of interest)

        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }

        var centerPoint = [comp.width / 2, comp.height / 2];
        var cameraLayer = comp.layers.addCamera(name, centerPoint);
        cameraLayer.property("Camera Options").property("Zoom").setValue(zoom);

        if (oneNode) {
            cameraLayer.autoOrient = AutoOrientType.NO_AUTO_ORIENT;
        }

        if (position !== undefined && position !== null) {
            cameraLayer.property("Position").setValue(position);
        }

        if (pointOfInterest !== undefined && pointOfInterest !== null && !oneNode) {
            cameraLayer.property("Point of Interest").setValue(pointOfInterest);
        }

        var result = {
            name: cameraLayer.name,
            index: cameraLayer.index,
            zoom: cameraLayer.property("Camera Options").property("Zoom").value,
            position: cameraLayer.property("Position").value,
            oneNode: oneNode
        };
        if (!oneNode) {
            result.pointOfInterest = cameraLayer.property("Point of Interest").value;
        }

        return JSON.stringify({
            status: "success",
            message: "Camera created successfully",
            layer: result
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- duplicateLayer ---
function duplicateLayer(args) {
    try {
        var compName = args.compName || "";
        var layerIndex = args.layerIndex;
        var layerName = args.layerName || "";
        var newName = args.newName; // optional rename

        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }

        var layer = null;
        if (layerIndex !== undefined && layerIndex !== null) {
            if (layerIndex > 0 && layerIndex <= comp.numLayers) { layer = comp.layer(layerIndex); }
            else { throw new Error("Layer index out of bounds: " + layerIndex); }
        } else if (layerName) {
            for (var j = 1; j <= comp.numLayers; j++) {
                if (comp.layer(j).name === layerName) { layer = comp.layer(j); break; }
            }
        }
        if (!layer) { throw new Error("Layer not found: " + (layerName || "index " + layerIndex)); }

        var newLayer = layer.duplicate();
        if (newName) { newLayer.name = newName; }

        return JSON.stringify({
            status: "success",
            message: "Layer duplicated successfully",
            original: { name: layer.name, index: layer.index },
            duplicate: { name: newLayer.name, index: newLayer.index }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- deleteLayer ---
function deleteLayer(args) {
    try {
        var compName = args.compName || "";
        var layerIndex = args.layerIndex;
        var layerName = args.layerName || "";

        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }

        var layer = null;
        if (layerIndex !== undefined && layerIndex !== null) {
            if (layerIndex > 0 && layerIndex <= comp.numLayers) { layer = comp.layer(layerIndex); }
            else { throw new Error("Layer index out of bounds: " + layerIndex); }
        } else if (layerName) {
            for (var j = 1; j <= comp.numLayers; j++) {
                if (comp.layer(j).name === layerName) { layer = comp.layer(j); break; }
            }
        }
        if (!layer) { throw new Error("Layer not found: " + (layerName || "index " + layerIndex)); }

        var deletedName = layer.name;
        var deletedIndex = layer.index;
        layer.remove();

        return JSON.stringify({
            status: "success",
            message: "Layer deleted successfully",
            deleted: { name: deletedName, index: deletedIndex }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- setLayerMask: create or modify a mask on a layer ---
function setLayerMask(args) {
    try {
        var compName = args.compName || "";
        var layerIndex = args.layerIndex;
        var layerName = args.layerName || "";
        var maskIndex = args.maskIndex; // optional — if provided, modify existing mask
        var maskPath = args.maskPath; // array of [x, y] points defining the mask shape
        var maskRect = args.maskRect; // shorthand: {top, left, width, height} for rectangular masks
        var maskMode = args.maskMode || "add"; // "add", "subtract", "intersect", "none"
        var maskFeather = args.maskFeather; // optional [x, y] feather
        var maskOpacity = args.maskOpacity; // optional 0-100
        var maskExpansion = args.maskExpansion; // optional pixels
        var maskName = args.maskName; // optional rename

        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }

        var layer = null;
        if (layerIndex !== undefined && layerIndex !== null) {
            if (layerIndex > 0 && layerIndex <= comp.numLayers) { layer = comp.layer(layerIndex); }
            else { throw new Error("Layer index out of bounds: " + layerIndex); }
        } else if (layerName) {
            for (var j = 1; j <= comp.numLayers; j++) {
                if (comp.layer(j).name === layerName) { layer = comp.layer(j); break; }
            }
        }
        if (!layer) { throw new Error("Layer not found: " + (layerName || "index " + layerIndex)); }

        // Build the mask shape
        var shapePoints = [];
        if (maskRect) {
            // Rectangle shorthand
            var t = maskRect.top || 0;
            var l = maskRect.left || 0;
            var w = maskRect.width || comp.width;
            var h = maskRect.height || comp.height;
            shapePoints = [[l, t], [l + w, t], [l + w, t + h], [l, t + h]];
        } else if (maskPath && maskPath.length >= 3) {
            shapePoints = maskPath;
        } else {
            throw new Error("Must provide either maskRect or maskPath with at least 3 points");
        }

        // Create the shape object
        var myShape = new Shape();
        var vertices = [];
        for (var p = 0; p < shapePoints.length; p++) {
            vertices.push(shapePoints[p]);
        }
        myShape.vertices = vertices;
        myShape.closed = true;

        var changed = [];
        var mask;

        if (maskIndex !== undefined && maskIndex !== null) {
            // Modify existing mask
            if (maskIndex > 0 && maskIndex <= layer.property("Masks").numProperties) {
                mask = layer.property("Masks").property(maskIndex);
            } else {
                throw new Error("Mask index out of bounds: " + maskIndex);
            }
            mask.property("Mask Path").setValue(myShape);
            changed.push("maskPath");
        } else {
            // Create new mask
            mask = layer.property("Masks").addProperty("Mask");
            mask.property("Mask Path").setValue(myShape);
            changed.push("newMask");
        }

        // Set mask mode
        var modes = {
            "none": MaskMode.NONE,
            "add": MaskMode.ADD,
            "subtract": MaskMode.SUBTRACT,
            "intersect": MaskMode.INTERSECT,
            "lighten": MaskMode.LIGHTEN,
            "darken": MaskMode.DARKEN,
            "difference": MaskMode.DIFFERENCE
        };
        if (modes[maskMode] !== undefined) {
            mask.maskMode = modes[maskMode];
            changed.push("maskMode");
        }

        if (maskFeather !== undefined && maskFeather !== null) {
            mask.property("Mask Feather").setValue(maskFeather);
            changed.push("maskFeather");
        }
        if (maskOpacity !== undefined && maskOpacity !== null) {
            mask.property("Mask Opacity").setValue(maskOpacity);
            changed.push("maskOpacity");
        }
        if (maskExpansion !== undefined && maskExpansion !== null) {
            mask.property("Mask Expansion").setValue(maskExpansion);
            changed.push("maskExpansion");
        }
        if (maskName) {
            mask.name = maskName;
            changed.push("maskName");
        }

        return JSON.stringify({
            status: "success",
            message: "Mask set successfully",
            layer: { name: layer.name, index: layer.index },
            mask: {
                name: mask.name,
                index: mask.propertyIndex,
                mode: maskMode,
                changedProperties: changed
            }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- createSolidLayer (from createSolidLayer.jsx) ---
function createSolidLayer(args) {
    try {
        var compName = args.compName || "";
        var color = args.color || [1, 1, 1]; 
        var name = args.name || "Solid Layer";
        var position = args.position || [960, 540]; 
        var size = args.size; 
        var startTime = args.startTime || 0;
        var duration = (args.duration !== undefined && args.duration !== null) ? parseFloat(args.duration) : 0; // 0 = to comp end
        var isAdjustment = args.isAdjustment || false; 
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }
        if (!size) { size = [comp.width, comp.height]; }
        var solidLayer;
        if (isAdjustment) {
            solidLayer = comp.layers.addSolid([0, 0, 0], name, size[0], size[1], 1);
            solidLayer.adjustmentLayer = true;
        } else {
            solidLayer = comp.layers.addSolid(color, name, size[0], size[1], 1);
        }
        solidLayer.property("Position").setValue(position);
        solidLayer.startTime = startTime;
        if (args.outPoint !== undefined && args.outPoint !== null) { solidLayer.outPoint = parseFloat(args.outPoint); }
        else if (duration > 0) { solidLayer.outPoint = startTime + duration; }
        else { solidLayer.outPoint = comp.duration; }
        return JSON.stringify({
            status: "success", message: isAdjustment ? "Adjustment layer created successfully" : "Solid layer created successfully",
            layer: { name: solidLayer.name, index: solidLayer.index, type: isAdjustment ? "adjustment" : "solid", inPoint: solidLayer.inPoint, outPoint: solidLayer.outPoint, position: solidLayer.property("Position").value, isAdjustment: solidLayer.adjustmentLayer }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- setLayerProperties (modified to handle text properties) ---
function setLayerProperties(args) {
    try {
        var compName = args.compName || "";
        var layerName = args.layerName || "";
        var layerIndex = args.layerIndex; 
        
        // General Properties
        var position = args.position; 
        var scale = args.scale; 
        var rotation = args.rotation; 
        var opacity = args.opacity; 
        var startTime = args.startTime; 
        var duration = args.duration; 

        // Text Specific Properties
        var textContent = args.text; // New: text content
        var fontFamily = args.fontFamily; // New: font family
        var fontSize = args.fontSize; // New: font size
        var fillColor = args.fillColor; // New: font color
        
        // Find the composition (same logic as before)
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }
        
        // Find the layer (same logic as before)
        var layer = null;
        if (layerIndex !== undefined && layerIndex !== null) {
            if (layerIndex > 0 && layerIndex <= comp.numLayers) { layer = comp.layer(layerIndex); } 
            else { throw new Error("Layer index out of bounds: " + layerIndex); }
        } else if (layerName) {
            for (var j = 1; j <= comp.numLayers; j++) {
                if (comp.layer(j).name === layerName) { layer = comp.layer(j); break; }
            }
        }
        if (!layer) { throw new Error("Layer not found: " + (layerName || "index " + layerIndex)); }
        
        var changedProperties = [];
        var textDocumentChanged = false;
        var textProp = null;
        var textDocument = null;

        // --- Text Property Handling ---
        if (layer instanceof TextLayer && (textContent !== undefined || fontFamily !== undefined || fontSize !== undefined || fillColor !== undefined)) {
            var sourceTextProp = layer.property("Source Text");
            if (sourceTextProp && sourceTextProp.value) {
                var currentTextDocument = sourceTextProp.value; // Get the current value
                var updated = false;

                if (textContent !== undefined && textContent !== null && currentTextDocument.text !== textContent) {
                    currentTextDocument.text = textContent;
                    changedProperties.push("text");
                    updated = true;
                }
                if (fontFamily !== undefined && fontFamily !== null && currentTextDocument.font !== fontFamily) {
                    // Add basic validation/logging for font existence if needed
                    // try { app.fonts.findFont(fontFamily); } catch (e) { logToPanel("Warning: Font '"+fontFamily+"' might not be installed."); }
                    currentTextDocument.font = fontFamily;
                    changedProperties.push("fontFamily");
                    updated = true;
                }
                if (fontSize !== undefined && fontSize !== null && currentTextDocument.fontSize !== fontSize) {
                    currentTextDocument.fontSize = fontSize;
                    changedProperties.push("fontSize");
                    updated = true;
                }
                // Comparing colors needs care due to potential floating point inaccuracies if set via UI
                // Simple comparison for now
                if (fillColor !== undefined && fillColor !== null && 
                    (currentTextDocument.fillColor[0] !== fillColor[0] || 
                     currentTextDocument.fillColor[1] !== fillColor[1] || 
                     currentTextDocument.fillColor[2] !== fillColor[2])) {
                    currentTextDocument.fillColor = fillColor;
                    changedProperties.push("fillColor");
                    updated = true;
                }

                // Only set the value if something actually changed
                if (updated) {
                    try {
                        sourceTextProp.setValue(currentTextDocument);
                        logToPanel("Applied changes to Text Document for layer: " + layer.name);
                    } catch (e) {
                        logToPanel("ERROR applying Text Document changes: " + e.toString());
                        // Decide if we should throw or just log the error for text properties
                        // For now, just log, other properties might still succeed
                    }
                }
                 // Store the potentially updated document for the return value
                 textDocument = currentTextDocument; 

            } else {
                logToPanel("Warning: Could not access Source Text property for layer: " + layer.name);
            }
        }

        // --- Enabled/Visible ---
        var enabled = args.enabled;
        if (enabled !== undefined && enabled !== null) { layer.enabled = !!enabled; changedProperties.push("enabled"); }

        // --- Blend Mode ---
        var blendMode = args.blendMode;
        if (blendMode !== undefined && blendMode !== null) {
            var modes = {
                "normal": BlendingMode.NORMAL,
                "add": BlendingMode.ADD,
                "multiply": BlendingMode.MULTIPLY,
                "screen": BlendingMode.SCREEN,
                "overlay": BlendingMode.OVERLAY,
                "softLight": BlendingMode.SOFT_LIGHT,
                "hardLight": BlendingMode.HARD_LIGHT,
                "colorDodge": BlendingMode.COLOR_DODGE,
                "colorBurn": BlendingMode.COLOR_BURN,
                "darken": BlendingMode.DARKEN,
                "lighten": BlendingMode.LIGHTEN,
                "difference": BlendingMode.DIFFERENCE,
                "exclusion": BlendingMode.EXCLUSION,
                "hue": BlendingMode.HUE,
                "saturation": BlendingMode.SATURATION,
                "color": BlendingMode.COLOR,
                "luminosity": BlendingMode.LUMINOSITY
            };
            if (modes[blendMode] !== undefined) {
                layer.blendingMode = modes[blendMode];
                changedProperties.push("blendMode");
            }
        }

        // --- Track Matte ---
        var trackMatteType = args.trackMatteType;
        if (trackMatteType !== undefined && trackMatteType !== null) {
            // Values: "none", "alpha", "alphaInverted", "luma", "lumaInverted"
            var matteTypes = {
                "none": TrackMatteType.NO_TRACK_MATTE,
                "alpha": TrackMatteType.ALPHA,
                "alphaInverted": TrackMatteType.ALPHA_INVERTED,
                "luma": TrackMatteType.LUMA,
                "lumaInverted": TrackMatteType.LUMA_INVERTED
            };
            if (matteTypes[trackMatteType] !== undefined) {
                layer.trackMatteType = matteTypes[trackMatteType];
                changedProperties.push("trackMatteType");
            }
        }

        // --- General Property Handling ---
        var threeDLayer = args.threeDLayer;
        if (threeDLayer !== undefined && threeDLayer !== null) { layer.threeDLayer = !!threeDLayer; changedProperties.push("threeDLayer"); }
        if (position !== undefined && position !== null) {
            var posProp = layer.property("Position");
            if (posProp.numKeys > 0) { while (posProp.numKeys > 0) { posProp.removeKey(1); } }
            posProp.setValue(position);
            changedProperties.push("position");
        }
        if (scale !== undefined && scale !== null) { layer.property("Scale").setValue(scale); changedProperties.push("scale"); }
        if (rotation !== undefined && rotation !== null) {
            if (layer.threeDLayer) { 
                // For 3D layers, Z rotation is often what's intended by a single value
                layer.property("Z Rotation").setValue(rotation);
            } else { 
                layer.property("Rotation").setValue(rotation); 
            }
            changedProperties.push("rotation");
        }
        if (opacity !== undefined && opacity !== null) { layer.property("Opacity").setValue(opacity); changedProperties.push("opacity"); }
        if (startTime !== undefined && startTime !== null) { layer.startTime = startTime; changedProperties.push("startTime"); }
        // Explicit in/out points (seconds). outPoint was previously ignored — only
        // 'duration' worked, so callers had to guess the layer's start. Both are honored now.
        if (args.inPoint !== undefined && args.inPoint !== null) { layer.inPoint = parseFloat(args.inPoint); changedProperties.push("inPoint"); }
        if (args.outPoint !== undefined && args.outPoint !== null) { layer.outPoint = parseFloat(args.outPoint); changedProperties.push("outPoint"); }
        // 'duration' is a convenience: sets outPoint = start + duration. If both duration
        // and an explicit outPoint are given, the explicit outPoint above wins.
        if (duration !== undefined && duration !== null && duration > 0 && (args.outPoint === undefined || args.outPoint === null)) {
            var actualStartTime = (startTime !== undefined && startTime !== null) ? startTime : layer.startTime;
            layer.outPoint = actualStartTime + duration;
            changedProperties.push("duration");
        }

        // Return success with updated layer details (including text if changed)
        var returnLayerInfo = {
            name: layer.name,
            index: layer.index,
            threeDLayer: layer.threeDLayer,
            position: layer.property("Position").value,
            scale: layer.property("Scale").value,
            rotation: layer.threeDLayer ? layer.property("Z Rotation").value : layer.property("Rotation").value, // Return appropriate rotation
            opacity: layer.property("Opacity").value,
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            changedProperties: changedProperties
        };
        // Add text properties to the return object if it was a text layer
        if (layer instanceof TextLayer && textDocument) {
            returnLayerInfo.text = textDocument.text;
            returnLayerInfo.fontFamily = textDocument.font;
            returnLayerInfo.fontSize = textDocument.fontSize;
            returnLayerInfo.fillColor = textDocument.fillColor;
        }

        // *** ADDED LOGGING HERE ***
        logToPanel("Final check before return:");
        logToPanel("  Changed Properties: " + changedProperties.join(", "));
        logToPanel("  Return Layer Info Font: " + (returnLayerInfo.fontFamily || "N/A")); 
        logToPanel("  TextDocument Font: " + (textDocument ? textDocument.font : "N/A"));

        return JSON.stringify({
            status: "success", message: "Layer properties updated successfully",
            layer: returnLayerInfo
        }, null, 2);
    } catch (error) {
        // Error handling remains similar, but add more specific checks if needed
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- batchSetLayerProperties: apply properties to multiple layers in one call ---
function batchSetLayerProperties(args) {
    try {
        var compName = args.compName || "";
        var operations = args.operations; // Array of {layerIndex, threeDLayer, position, scale, rotation, opacity, ...}

        if (!operations || !operations.length) {
            throw new Error("No operations provided. Pass an array of {layerIndex, ...properties}");
        }

        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }

        var results = [];
        for (var o = 0; o < operations.length; o++) {
            var op = operations[o];
            var layer = null;
            if (op.layerIndex !== undefined && op.layerIndex !== null) {
                if (op.layerIndex > 0 && op.layerIndex <= comp.numLayers) { layer = comp.layer(op.layerIndex); }
                else { results.push({ layerIndex: op.layerIndex, status: "error", message: "Layer index out of bounds" }); continue; }
            } else if (op.layerName) {
                for (var j = 1; j <= comp.numLayers; j++) {
                    if (comp.layer(j).name === op.layerName) { layer = comp.layer(j); break; }
                }
            }
            if (!layer) { results.push({ layerIndex: op.layerIndex, layerName: op.layerName, status: "error", message: "Layer not found" }); continue; }

            var changed = [];
            if (op.threeDLayer !== undefined && op.threeDLayer !== null) { layer.threeDLayer = !!op.threeDLayer; changed.push("threeDLayer"); }
            if (op.position !== undefined && op.position !== null) {
                var posProp = layer.property("Position");
                if (posProp.numKeys > 0) {
                    while (posProp.numKeys > 0) { posProp.removeKey(1); }
                }
                posProp.setValue(op.position);
                changed.push("position");
            }
            if (op.scale !== undefined && op.scale !== null) { layer.property("Scale").setValue(op.scale); changed.push("scale"); }
            if (op.rotation !== undefined && op.rotation !== null) {
                if (layer.threeDLayer) { layer.property("Z Rotation").setValue(op.rotation); }
                else { layer.property("Rotation").setValue(op.rotation); }
                changed.push("rotation");
            }
            if (op.opacity !== undefined && op.opacity !== null) { layer.property("Opacity").setValue(op.opacity); changed.push("opacity"); }
            if (op.blendMode !== undefined && op.blendMode !== null) {
                var bModes = {"normal":BlendingMode.NORMAL,"add":BlendingMode.ADD,"multiply":BlendingMode.MULTIPLY,"screen":BlendingMode.SCREEN,"overlay":BlendingMode.OVERLAY,"softLight":BlendingMode.SOFT_LIGHT,"hardLight":BlendingMode.HARD_LIGHT,"darken":BlendingMode.DARKEN,"lighten":BlendingMode.LIGHTEN,"difference":BlendingMode.DIFFERENCE};
                if (bModes[op.blendMode] !== undefined) { layer.blendingMode = bModes[op.blendMode]; changed.push("blendMode"); }
            }
            if (op.startTime !== undefined && op.startTime !== null) { layer.startTime = op.startTime; changed.push("startTime"); }
            if (op.outPoint !== undefined && op.outPoint !== null) { layer.outPoint = op.outPoint; changed.push("outPoint"); }

            results.push({
                layerIndex: layer.index,
                name: layer.name,
                status: "success",
                threeDLayer: layer.threeDLayer,
                position: layer.property("Position").value,
                changedProperties: changed
            });
        }

        return JSON.stringify({ status: "success", results: results }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

/**
 * Sets a keyframe for a specific property on a layer.
 * Accepts an args object identifying the comp by compId | compName | compIndex
 * (NOT project-panel position) and the layer by layerIndex | layerName.
 * args: { compId|compName|compIndex, layerIndex|layerName, propertyName|property|path,
 *         time|timeInSeconds, value }
 * @returns {string} JSON string indicating success or error.
 */
function setLayerKeyframe(args) {
    try {
        args = args || {};
        var propertyName = args.propertyName || args.property || args.path;
        var timeInSeconds = (args.time !== undefined && args.time !== null) ? args.time : args.timeInSeconds;
        var value = args.value;
        if (!propertyName) { return JSON.stringify({ success: false, message: "Provide 'propertyName' (e.g. Position, Scale, Rotation, Opacity)" }); }
        if (timeInSeconds === undefined || timeInSeconds === null) { return JSON.stringify({ success: false, message: "Provide 'time' (seconds)" }); }

        var comp = findCompByArgs(args);
        if (!comp) {
            return JSON.stringify({ success: false, message: "Composition not found — checked compId/compName/compIndex" });
        }
        var layer = findLayerInComp(comp, args.layerIndex, args.layerName);
        if (!layer) {
            return JSON.stringify({ success: false, message: "Layer not found: " + (args.layerName || "index " + args.layerIndex) + " in composition '" + comp.name + "'"});
        }

        var transformGroup = layer.property("Transform");
        if (!transformGroup) {
             return JSON.stringify({ success: false, message: "Transform properties not found for layer '" + layer.name + "' (type: " + layer.matchName + ")." });
        }

        var property = transformGroup.property(propertyName);
        if (!property) {
            // Check other common property groups if not in Transform
             if (layer.property("Effects") && layer.property("Effects").property(propertyName)) {
                 property = layer.property("Effects").property(propertyName);
             } else if (layer.property("Text") && layer.property("Text").property(propertyName)) {
                 property = layer.property("Text").property(propertyName);
            } // Add more groups if needed (e.g., Masks, Shapes)

            if (!property) {
                 return JSON.stringify({ success: false, message: "Property '" + propertyName + "' not found on layer '" + layer.name + "'." });
            }
        }


        // Ensure the property can be keyframed
        if (!property.canVaryOverTime) {
             return JSON.stringify({ success: false, message: "Property '" + propertyName + "' cannot be keyframed." });
        }

        // Make sure the property is enabled for keyframing
        if (property.numKeys === 0 && !property.isTimeVarying) {
             property.setValueAtTime(comp.time, property.value); // Set initial keyframe if none exist
        }


        property.setValueAtTime(timeInSeconds, value);

        return JSON.stringify({ success: true, message: "Keyframe set for '" + propertyName + "' on layer '" + layer.name + "' at " + timeInSeconds + "s." });
    } catch (e) {
        return JSON.stringify({ success: false, message: "Error setting keyframe: " + e.toString() + " (Line: " + e.line + ")" });
    }
}


/**
 * Sets an expression for a specific property on a layer.
 * Accepts an args object identifying the comp by compId | compName | compIndex
 * (NOT project-panel position) and the layer by layerIndex | layerName.
 * args: { compId|compName|compIndex, layerIndex|layerName, propertyName|property|path,
 *         expression|expressionString }   ("" removes the expression)
 * For deeply nested properties (shape/effect params) prefer setExpressionByPath.
 * @returns {string} JSON string indicating success or error.
 */
function setLayerExpression(args) {
    try {
        args = args || {};
        var propertyName = args.propertyName || args.property || args.path;
        var expressionString = (args.expression !== undefined && args.expression !== null) ? args.expression : args.expressionString;
        if (expressionString === undefined || expressionString === null) { expressionString = ""; }
        if (!propertyName) { return JSON.stringify({ success: false, message: "Provide 'propertyName' (e.g. Position, Scale, Rotation, Opacity)" }); }

        var comp = findCompByArgs(args);
        if (!comp) {
            return JSON.stringify({ success: false, message: "Composition not found — checked compId/compName/compIndex" });
        }
        var layer = findLayerInComp(comp, args.layerIndex, args.layerName);
        if (!layer) {
            return JSON.stringify({ success: false, message: "Layer not found: " + (args.layerName || "index " + args.layerIndex) + " in composition '" + comp.name + "'"});
        }

        var transformGroup = layer.property("Transform");
         if (!transformGroup) {
             // Allow expressions on non-transformable layers if property exists elsewhere
             // return JSON.stringify({ success: false, message: "Transform properties not found for layer '" + layer.name + "' (type: " + layer.matchName + ")." });
        }

        var property = transformGroup ? transformGroup.property(propertyName) : null;
         if (!property) {
            // Check other common property groups if not in Transform
             if (layer.property("Effects") && layer.property("Effects").property(propertyName)) {
                 property = layer.property("Effects").property(propertyName);
             } else if (layer.property("Text") && layer.property("Text").property(propertyName)) {
                 property = layer.property("Text").property(propertyName);
             }

            // Search inside individual effects for sub-properties
            if (!property && layer.property("Effects")) {
                var effects = layer.property("Effects");
                for (var ei = 1; ei <= effects.numProperties; ei++) {
                    var eff = effects.property(ei);
                    try {
                        var subProp = eff.property(propertyName);
                        if (subProp) { property = subProp; break; }
                    } catch (e2) {}
                }
            }

            if (!property) {
                 return JSON.stringify({ success: false, message: "Property '" + propertyName + "' not found on layer '" + layer.name + "'." });
            }
        }

        if (!property.canSetExpression) {
            return JSON.stringify({ success: false, message: "Property '" + propertyName + "' does not support expressions." });
        }

        property.expression = expressionString;

        var action = expressionString === "" ? "removed" : "set";
        return JSON.stringify({ success: true, message: "Expression " + action + " for '" + propertyName + "' on layer '" + layer.name + "'." });
    } catch (e) {
        return JSON.stringify({ success: false, message: "Error setting expression: " + e.toString() + " (Line: " + e.line + ")" });
    }
}

// --- applyEffect (from applyEffect.jsx) ---
function applyEffect(args) {
    try {
        // Extract parameters
        var effectName = args.effectName; // Name of the effect to apply
        var effectMatchName = args.effectMatchName; // After Effects internal name (more reliable)
        var effectCategory = args.effectCategory || ""; // Optional category for filtering
        var presetPath = args.presetPath; // Optional path to an effect preset
        var effectSettings = args.effectSettings || {}; // Optional effect parameters

        if (!effectName && !effectMatchName && !presetPath) {
            throw new Error("You must specify either effectName, effectMatchName, or presetPath");
        }

        // Target comp by compId | compName | compIndex (falls back to active comp
        // only when no target is given). compIndex here is the PROJECT-PANEL index
        // kept for back-compat; prefer compId, which is stable as items are added.
        var comp = findCompByArgs(args);
        if (!comp) {
            throw new Error("Composition not found — checked compId/compName/compIndex");
        }
        var layerIndex = (args.layerIndex !== undefined && args.layerIndex !== null) ? args.layerIndex : (args.layerName ? null : 1);
        var layer = findLayerInComp(comp, layerIndex, args.layerName);
        if (!layer) {
            throw new Error("Layer not found: " + (args.layerName || "index " + layerIndex) + " in composition '" + comp.name + "'");
        }

        var effectResult;
        
        // Apply preset if a path is provided
        if (presetPath) {
            var presetFile = new File(presetPath);
            if (!presetFile.exists) {
                throw new Error("Effect preset file not found: " + presetPath);
            }
            
            // Apply the preset to the layer
            layer.applyPreset(presetFile);
            effectResult = {
                type: "preset",
                name: presetPath.split('/').pop().split('\\').pop(),
                applied: true
            };
        }
        // Apply effect by match name (more reliable method)
        else if (effectMatchName) {
            var effect = layer.Effects.addProperty(effectMatchName);
            effectResult = {
                type: "effect",
                name: effect.name,
                matchName: effect.matchName,
                index: effect.propertyIndex
            };
            
            // Apply settings if provided
            applyEffectSettings(effect, effectSettings);
        }
        // Apply effect by display name
        else {
            // Get the effect from the Effect menu
            var effect = layer.Effects.addProperty(effectName);
            effectResult = {
                type: "effect",
                name: effect.name,
                matchName: effect.matchName,
                index: effect.propertyIndex
            };
            
            // Apply settings if provided
            applyEffectSettings(effect, effectSettings);
        }
        
        return JSON.stringify({
            status: "success",
            message: "Effect applied successfully",
            effect: effectResult,
            layer: {
                name: layer.name,
                index: layer.index
            },
            composition: {
                name: comp.name,
                id: comp.id
            }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({
            status: "error",
            message: error.toString()
        }, null, 2);
    }
}

// Helper function to apply effect settings
function applyEffectSettings(effect, settings) {
    // Skip if no settings are provided
    if (!settings) return;
    var hasKeys = false;
    for (var k in settings) { if (settings.hasOwnProperty(k)) { hasKeys = true; break; } }
    if (!hasKeys) return;
    
    // Iterate through all provided settings
    for (var propName in settings) {
        if (settings.hasOwnProperty(propName)) {
            try {
                // Find the property in the effect
                var property = null;
                
                // Try direct property access first
                try {
                    property = effect.property(propName);
                } catch (e) {
                    // If direct access fails, search through all properties
                    for (var i = 1; i <= effect.numProperties; i++) {
                        var prop = effect.property(i);
                        if (prop.name === propName) {
                            property = prop;
                            break;
                        }
                    }
                }
                
                // Set the property value if found
                if (property && property.setValue) {
                    property.setValue(settings[propName]);
                }
            } catch (e) {
                // Log error but continue with other properties
                $.writeln("Error setting effect property '" + propName + "': " + e.toString());
            }
        }
    }
}

// --- applyEffectTemplate (from applyEffectTemplate.jsx) ---
function applyEffectTemplate(args) {
    try {
        // Extract parameters
        var templateName = args.templateName; // Name of the template to apply
        var customSettings = args.customSettings || {}; // Optional customizations

        if (!templateName) {
            throw new Error("You must specify a templateName");
        }

        // Target comp by compId | compName | compIndex (compIndex = project-panel
        // index, kept for back-compat; prefer the stable compId).
        var comp = findCompByArgs(args);
        if (!comp) {
            throw new Error("Composition not found — checked compId/compName/compIndex");
        }
        var layerIndex = (args.layerIndex !== undefined && args.layerIndex !== null) ? args.layerIndex : (args.layerName ? null : 1);
        var layer = findLayerInComp(comp, layerIndex, args.layerName);
        if (!layer) {
            throw new Error("Layer not found: " + (args.layerName || "index " + layerIndex) + " in composition '" + comp.name + "'");
        }

        // Template definitions
        var templates = {
            // Blur effects
            "gaussian-blur": {
                effectMatchName: "ADBE Gaussian Blur 2",
                settings: {
                    "Blurriness": customSettings.blurriness || 20
                }
            },
            "directional-blur": {
                effectMatchName: "ADBE Directional Blur",
                settings: {
                    "Direction": customSettings.direction || 0,
                    "Blur Length": customSettings.length || 10
                }
            },
            
            // Color correction effects
            "color-balance": {
                effectMatchName: "ADBE Color Balance (HLS)",
                settings: {
                    "Hue": customSettings.hue || 0,
                    "Lightness": customSettings.lightness || 0,
                    "Saturation": customSettings.saturation || 0
                }
            },
            "brightness-contrast": {
                effectMatchName: "ADBE Brightness & Contrast 2",
                settings: {
                    "Brightness": customSettings.brightness || 0,
                    "Contrast": customSettings.contrast || 0,
                    "Use Legacy": false
                }
            },
            "curves": {
                effectMatchName: "ADBE CurvesCustom",
                // Curves are complex and would need special handling
            },
            
            // Stylistic effects
            "glow": {
                effectMatchName: "ADBE Glow",
                settings: {
                    "Glow Threshold": customSettings.threshold || 50,
                    "Glow Radius": customSettings.radius || 15,
                    "Glow Intensity": customSettings.intensity || 1
                }
            },
            "drop-shadow": {
                effectMatchName: "ADBE Drop Shadow",
                settings: {
                    "Shadow Color": customSettings.color || [0, 0, 0, 1],
                    "Opacity": customSettings.opacity || 50,
                    "Direction": customSettings.direction || 135,
                    "Distance": customSettings.distance || 10,
                    "Softness": customSettings.softness || 10
                }
            },
            
            // Common effect chains
            "cinematic-look": {
                effects: [
                    {
                        effectMatchName: "ADBE CurvesCustom",
                        settings: {}
                    },
                    {
                        effectMatchName: "ADBE Vibrance",
                        settings: {
                            "Vibrance": 15,
                            "Saturation": -5
                        }
                    }
                ]
            },
            "text-pop": {
                effects: [
                    {
                        effectMatchName: "ADBE Drop Shadow",
                        settings: {
                            "Shadow Color": [0, 0, 0, 1],
                            "Opacity": 75,
                            "Distance": 5,
                            "Softness": 10
                        }
                    },
                    {
                        effectMatchName: "ADBE Glow",
                        settings: {
                            "Glow Threshold": 50,
                            "Glow Radius": 10,
                            "Glow Intensity": 1.5
                        }
                    }
                ]
            }
        };
        
        // Check if the requested template exists
        var template = templates[templateName];
        if (!template) {
            var availableTemplates = Object.keys(templates).join(", ");
            throw new Error("Template '" + templateName + "' not found. Available templates: " + availableTemplates);
        }
        
        var appliedEffects = [];
        
        // Apply single effect or multiple effects based on template structure
        if (template.effectMatchName) {
            // Single effect template
            var effect = layer.Effects.addProperty(template.effectMatchName);
            
            // Apply settings
            for (var propName in template.settings) {
                try {
                    var property = effect.property(propName);
                    if (property) {
                        property.setValue(template.settings[propName]);
                    }
                } catch (e) {
                    $.writeln("Warning: Could not set " + propName + " on effect " + effect.name + ": " + e);
                }
            }
            
            appliedEffects.push({
                name: effect.name,
                matchName: effect.matchName
            });
        } else if (template.effects) {
            // Multiple effects template
            for (var i = 0; i < template.effects.length; i++) {
                var effectData = template.effects[i];
                var effect = layer.Effects.addProperty(effectData.effectMatchName);
                
                // Apply settings
                for (var propName in effectData.settings) {
                    try {
                        var property = effect.property(propName);
                        if (property) {
                            property.setValue(effectData.settings[propName]);
                        }
                    } catch (e) {
                        $.writeln("Warning: Could not set " + propName + " on effect " + effect.name + ": " + e);
                    }
                }
                
                appliedEffects.push({
                    name: effect.name,
                    matchName: effect.matchName
                });
            }
        }
        
        return JSON.stringify({
            status: "success",
            message: "Effect template '" + templateName + "' applied successfully",
            appliedEffects: appliedEffects,
            layer: {
                name: layer.name,
                index: layer.index
            },
            composition: {
                name: comp.name,
                id: comp.id
            }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({
            status: "error",
            message: error.toString()
        }, null, 2);
    }
}

// --- Shared lookup helpers ---
function findCompByArgs(args) {
    // Accepts compId (number), compName (string) or compIndex (1-based project item index).
    // STRICT: when an explicit target is given and not found, returns null — it must NEVER
    // silently fall back to the active comp (that caused cross-comp write corruption).
    // The active comp is used only when no targeting argument was provided at all.
    args = args || {};
    var hasExplicitTarget = false;

    if (args.compId !== undefined && args.compId !== null) {
        hasExplicitTarget = true;
        // itemByID is the reliable direct lookup
        try {
            if (typeof app.project.itemByID === "function") {
                var byId = app.project.itemByID(parseInt(args.compId, 10));
                if (byId instanceof CompItem) { return byId; }
            }
        } catch (eId) {}
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.id === args.compId) { return it; }
        }
    }
    if (args.compName) {
        hasExplicitTarget = true;
        for (var j = 1; j <= app.project.numItems; j++) {
            var it2 = app.project.item(j);
            if (it2 instanceof CompItem && it2.name === args.compName) { return it2; }
        }
    }
    if (args.compIndex !== undefined && args.compIndex !== null) {
        hasExplicitTarget = true;
        var byIdx = app.project.item(args.compIndex);
        if (byIdx instanceof CompItem) { return byIdx; }
    }
    if (hasExplicitTarget) { return null; } // explicit target not found — do NOT touch the active comp
    if (app.project.activeItem instanceof CompItem) { return app.project.activeItem; }
    return null;
}

function findProjectItem(idOrName) {
    // Accepts numeric item id or item name; returns first match
    for (var i = 1; i <= app.project.numItems; i++) {
        var item = app.project.item(i);
        if (typeof idOrName === "number" && item.id === idOrName) { return item; }
        if (typeof idOrName === "string" && item.name === idOrName) { return item; }
    }
    return null;
}

function findLayerInComp(comp, layerIndex, layerName) {
    if (layerIndex !== undefined && layerIndex !== null) {
        if (layerIndex > 0 && layerIndex <= comp.numLayers) { return comp.layer(layerIndex); }
        return null;
    }
    if (layerName) {
        for (var j = 1; j <= comp.numLayers; j++) {
            if (comp.layer(j).name === layerName) { return comp.layer(j); }
        }
    }
    return null;
}

function describeItem(item) {
    var type = "Unknown";
    if (item instanceof CompItem) { type = "Composition"; }
    else if (item instanceof FolderItem) { type = "Folder"; }
    else if (item instanceof FootageItem) { type = (item.mainSource instanceof SolidSource) ? "Solid" : "Footage"; }
    var info = { id: item.id, name: item.name, type: type };
    try { if (item instanceof FootageItem && item.mainSource instanceof FileSource) { info.file = item.mainSource.file.fsName; } } catch (e) {}
    try { info.width = item.width; info.height = item.height; } catch (e) {}
    try { info.duration = item.duration; } catch (e) {}
    return info;
}

// --- importFootage: import image(s)/video(s)/image sequence into the project ---
// args: path (string) OR paths (array of strings); sequence (bool, treat path as first file of an image sequence);
//       folderName (optional project folder to file the imports under, created if missing)
function importFootage(args) {
    try {
        var paths = [];
        if (args.paths && args.paths.length) { paths = args.paths; }
        else if (args.path) { paths = [args.path]; }
        if (!paths.length) { throw new Error("Provide 'path' or 'paths'"); }

        var targetFolder = null;
        if (args.folderName) {
            for (var i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FolderItem && it.name === args.folderName) { targetFolder = it; break; }
            }
            if (!targetFolder) { targetFolder = app.project.items.addFolder(args.folderName); }
        }

        app.beginUndoGroup("MCP importFootage");
        var imported = [];
        var failed = [];
        for (var p = 0; p < paths.length; p++) {
            try {
                var f = new File(paths[p]);
                if (!f.exists) { throw new Error("File not found: " + paths[p]); }
                var io = new ImportOptions(f);
                if (args.sequence) {
                    if (io.canImportAs(ImportAsType.FOOTAGE)) { io.importAs = ImportAsType.FOOTAGE; }
                    io.sequence = true;
                    io.forceAlphabetical = (args.forceAlphabetical !== false);
                }
                var newItem = app.project.importFile(io);
                if (targetFolder) { newItem.parentFolder = targetFolder; }
                imported.push(describeItem(newItem));
            } catch (e1) {
                failed.push({ path: paths[p], error: e1.toString() });
            }
        }
        app.endUndoGroup();

        return JSON.stringify({
            status: failed.length && !imported.length ? "error" : "success",
            importedCount: imported.length,
            imported: imported,
            failed: failed
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- addFootageToComp: add a project item (footage or comp) as a layer in a comp ---
// args: compName/compId/compIndex; itemId or itemName; optional position, scale, startTime, duration, layerName, atBottom (bool)
function addFootageToComp(args) {
    try {
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found"); }
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { throw new Error("Project item not found: " + (args.itemName || args.itemId)); }
        if (item instanceof FolderItem) { throw new Error("Cannot add a folder as a layer"); }
        if (item instanceof CompItem && item.id === comp.id) { throw new Error("Cannot add a comp to itself"); }

        app.beginUndoGroup("MCP addFootageToComp");
        var layer;
        if (args.duration !== undefined && args.duration !== null) { layer = comp.layers.add(item, args.duration); }
        else { layer = comp.layers.add(item); }
        if (args.layerName) { layer.name = args.layerName; }
        if (args.atBottom) { layer.moveToEnd(); }
        if (args.position !== undefined && args.position !== null) { layer.property("Position").setValue(args.position); }
        if (args.scale !== undefined && args.scale !== null) { layer.property("Scale").setValue(args.scale); }
        if (args.startTime !== undefined && args.startTime !== null) { layer.startTime = args.startTime; }
        app.endUndoGroup();

        return JSON.stringify({
            status: "success",
            message: "Item added to composition",
            layer: { name: layer.name, index: layer.index, inPoint: layer.inPoint, outPoint: layer.outPoint },
            composition: { name: comp.name, id: comp.id },
            sourceItem: describeItem(item)
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- duplicateComposition: duplicate a comp (shallow — layers still reference the same footage) ---
// args: compName/compId/compIndex (source); newName (optional); folderName (optional destination project folder)
function duplicateComposition(args) {
    try {
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found"); }

        app.beginUndoGroup("MCP duplicateComposition");
        var dup = comp.duplicate();
        if (args.newName) { dup.name = args.newName; }
        if (args.folderName) {
            var folder = null;
            for (var i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FolderItem && it.name === args.folderName) { folder = it; break; }
            }
            if (!folder) { folder = app.project.items.addFolder(args.folderName); }
            dup.parentFolder = folder;
        }
        app.endUndoGroup();

        return JSON.stringify({
            status: "success",
            message: "Composition duplicated (layers reference the same sources; use setLayerSource to swap them in the duplicate)",
            original: { name: comp.name, id: comp.id },
            duplicate: { name: dup.name, id: dup.id, numLayers: dup.numLayers }
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- setLayerSource: swap the source of a single layer to another project item ---
// Only affects that layer; other layers/comps using the old source are untouched.
// args: compName/compId/compIndex; layerIndex or layerName; sourceItemId or sourceItemName OR sourcePath (imports the file first);
//       fixExpressions (bool, default true);
//       OPTIONAL fit: fitToLayerName or fitToLayerIndex (a reference layer, e.g. a mask shape) + fitMode ("cover" [default] | "contain")
//         -> after the source swap, rescales/repositions/recenters this layer so its visible content covers (or fits inside)
//            the reference layer's actual on-screen bounding box, using toComp/fromComp so parenting, masks and anchor
//            offsets are all accounted for correctly (not just a naive percentage guess).
function setLayerSource(args) {
    try {
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found"); }
        var layer = findLayerInComp(comp, args.layerIndex, args.layerName);
        if (!layer) { throw new Error("Layer not found: " + (args.layerName || "index " + args.layerIndex)); }
        if (!layer.source) { throw new Error("Layer '" + layer.name + "' has no replaceable source (text/shape/camera/light layers cannot be re-sourced)"); }

        app.beginUndoGroup("MCP setLayerSource");
        var newSource = null;
        if (args.sourcePath) {
            var f = new File(args.sourcePath);
            if (!f.exists) { throw new Error("File not found: " + args.sourcePath); }
            newSource = app.project.importFile(new ImportOptions(f));
        } else {
            newSource = findProjectItem(args.sourceItemId !== undefined && args.sourceItemId !== null ? args.sourceItemId : args.sourceItemName);
        }
        if (!newSource) { throw new Error("New source item not found: " + (args.sourceItemName || args.sourceItemId)); }
        if (newSource instanceof FolderItem) { throw new Error("Cannot use a folder as a layer source"); }

        var oldSourceInfo = describeItem(layer.source);
        var fixExpressions = (args.fixExpressions !== false);
        layer.replaceSource(newSource, fixExpressions);

        var fitInfo = null;
        var wantFit = args.fitToLayerName || (args.fitToLayerIndex !== undefined && args.fitToLayerIndex !== null);
        if (wantFit) {
            var refLayer = findLayerInComp(comp, args.fitToLayerIndex, args.fitToLayerName);
            if (!refLayer) { throw new Error("Fit target layer not found: " + (args.fitToLayerName || "index " + args.fitToLayerIndex)); }

            // NOTE: layer.toComp()/fromComp() are not available on every layer type/AE build,
            // so bounds are computed manually via anchor/position/scale arithmetic instead
            // (rotation is assumed to be 0 for both layers, which holds for this template).
            var t = comp.time;
            var refRect = refLayer.sourceRectAtTime(t, true); // true = include masks/effects extents -> true visible bounds
            var refAnchor = refLayer.property("Anchor Point").value;
            var refScale = refLayer.property("Scale").value;
            var refPosition = refLayer.property("Position").value;
            var refLocalCenter = [refRect.left + refRect.width / 2, refRect.top + refRect.height / 2, 0];
            var refOffset = [
                (refLocalCenter[0] - refAnchor[0]) * (refScale[0] / 100),
                (refLocalCenter[1] - refAnchor[1]) * (refScale[1] / 100),
                0
            ];
            var widthLocalRef = Math.abs(refRect.width * (refScale[0] / 100));
            var heightLocalRef = Math.abs(refRect.height * (refScale[1] / 100));
            var centerInRefParentSpace = [refPosition[0] + refOffset[0], refPosition[1] + refOffset[1], (refPosition[2] || 0)];

            var refParent = refLayer.parent;
            var layerParent = layer.parent;
            var refParentId = refParent ? refParent.index : null;
            var layerParentId = layerParent ? layerParent.index : null;
            if (refParentId !== layerParentId) {
                throw new Error("fitToLayerName requires the image layer and the reference layer to share the same parent (image parent: " +
                    (layerParent ? layerParent.name : "none") + ", reference parent: " + (refParent ? refParent.name : "none") + ")");
            }

            var centerLocal = centerInRefParentSpace;
            var widthLocal = widthLocalRef;
            var heightLocal = heightLocalRef;

            var srcW = newSource.width, srcH = newSource.height;
            var fitMode = args.fitMode || "cover";
            var scalePct = (fitMode === "contain")
                ? Math.min(widthLocal / srcW, heightLocal / srcH) * 100
                : Math.max(widthLocal / srcW, heightLocal / srcH) * 100;

            layer.property("Anchor Point").setValue([srcW / 2, srcH / 2, 0]);
            layer.property("Scale").setValue([scalePct, scalePct, 100]);
            layer.property("Position").setValue(centerLocal);

            fitInfo = {
                fitToLayer: refLayer.name,
                fitMode: fitMode,
                targetBoxCompSpace: { width: boxWidthComp, height: boxHeightComp, center: centerComp },
                targetBoxLocalSpace: { width: widthLocal, height: heightLocal, center: centerLocal },
                sourceDimensions: { width: srcW, height: srcH },
                appliedScalePercent: scalePct
            };
        }

        app.endUndoGroup();

        return JSON.stringify({
            status: "success",
            message: "Layer source replaced" + (fitInfo ? " and fitted to reference layer" : ""),
            layer: { name: layer.name, index: layer.index },
            composition: { name: comp.name, id: comp.id },
            oldSource: oldSourceInfo,
            newSource: describeItem(newSource),
            fit: fitInfo
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- replaceFootageFile: repoint a project footage item at a different file on disk ---
// Affects EVERY comp/layer that uses this footage item. args: itemId or itemName; newPath; sequence (bool); newName (optional)
function replaceFootageFile(args) {
    try {
        var item = findProjectItem(args.itemId !== undefined && args.itemId !== null ? args.itemId : args.itemName);
        if (!item) { throw new Error("Project item not found: " + (args.itemName || args.itemId)); }
        if (!(item instanceof FootageItem)) { throw new Error("Item '" + item.name + "' is not a footage item"); }
        if (!args.newPath) { throw new Error("Provide 'newPath'"); }
        var f = new File(args.newPath);
        if (!f.exists) { throw new Error("File not found: " + args.newPath); }

        var oldInfo = describeItem(item);
        app.beginUndoGroup("MCP replaceFootageFile");
        if (args.sequence) { item.replaceWithSequence(f, args.forceAlphabetical !== false); }
        else { item.replace(f); }
        if (args.newName) { item.name = args.newName; }
        app.endUndoGroup();

        return JSON.stringify({
            status: "success",
            message: "Footage file replaced (all comps using this item now show the new file)",
            before: oldInfo,
            after: describeItem(item)
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- listProjectItems: list all project items (comps, footage, folders) with ids for use by other commands ---
// args: type (optional filter: "footage" | "composition" | "folder")
function listProjectItems(args) {
    try {
        var filter = args && args.type ? String(args.type).toLowerCase() : null;
        var list = [];
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            var info = describeItem(item);
            if (filter) {
                var t = info.type.toLowerCase();
                if (filter === "footage" && t !== "footage" && t !== "solid") { continue; }
                if (filter === "composition" && t !== "composition") { continue; }
                if (filter === "folder" && t !== "folder") { continue; }
            }
            try { if (item.parentFolder && item.parentFolder.name !== "Root") { info.parentFolder = item.parentFolder.name; } } catch (e) {}
            list.push(info);
        }
        return JSON.stringify({ status: "success", count: list.length, items: list }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- getLayerBounds: comp-space bounding box of a layer (parenting/rotation/scale-proof) ---
// Uses sourceRectAtTime + sourcePointToComp (ExtendScript equivalents of the expression-only toComp()).
// args: compName/compId/compIndex; layerIndex or layerName; time (optional, seconds — defaults to current comp time);
//       includeExtents (bool, default false)
function getLayerBounds(args) {
    try {
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found"); }
        var layer = findLayerInComp(comp, args.layerIndex, args.layerName);
        if (!layer) { throw new Error("Layer not found: " + (args.layerName || "index " + args.layerIndex)); }
        if (typeof layer.sourceRectAtTime !== "function") {
            throw new Error("Layer '" + layer.name + "' has no sourceRectAtTime (camera/light layers have no bounds)");
        }
        if (typeof layer.sourcePointToComp !== "function") {
            throw new Error("Layer '" + layer.name + "' has no sourcePointToComp in this AE version");
        }

        // sourcePointToComp evaluates at the comp's CURRENT time, so temporarily move the CTI if a time was given
        var originalTime = comp.time;
        var t = (args.time !== undefined && args.time !== null) ? parseFloat(args.time) : comp.time;
        var moved = false;
        if (Math.abs(t - originalTime) > 0.0001) { comp.time = t; moved = true; }

        var corners, bounds;
        try {
            var rect = layer.sourceRectAtTime(t, args.includeExtents === true);
            var srcCorners = [
                [rect.left, rect.top],
                [rect.left + rect.width, rect.top],
                [rect.left + rect.width, rect.top + rect.height],
                [rect.left, rect.top + rect.height]
            ];
            corners = [];
            var minX = null, minY = null, maxX = null, maxY = null;
            for (var i = 0; i < srcCorners.length; i++) {
                var pt = layer.sourcePointToComp(srcCorners[i]);
                corners.push([pt[0], pt[1]]);
                if (minX === null || pt[0] < minX) { minX = pt[0]; }
                if (maxX === null || pt[0] > maxX) { maxX = pt[0]; }
                if (minY === null || pt[1] < minY) { minY = pt[1]; }
                if (maxY === null || pt[1] > maxY) { maxY = pt[1]; }
            }
            bounds = { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
        } finally {
            if (moved) { comp.time = originalTime; }
        }

        return JSON.stringify({
            status: "success",
            layer: { name: layer.name, index: layer.index },
            composition: { name: comp.name, id: comp.id, width: comp.width, height: comp.height },
            time: t,
            sourceRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
            // Axis-aligned bounding box in comp space (what you want for fitting/alignment)
            bounds: bounds,
            center: [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2],
            // The four transformed corners (TL, TR, BR, BL in source order) — useful when the layer is rotated
            compCorners: corners
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- moveItemsToFolder: move existing project items (comps/footage/folders) into a project folder ---
// args: itemId or itemName (single) OR itemIds/itemNames (arrays); folderName (created if missing) OR toRoot: true.
// Optional: folderId (target by id instead of name)
function moveItemsToFolder(args) {
    try {
        // Collect items to move
        var refs = [];
        if (args.itemIds && args.itemIds.length) { refs = refs.concat(args.itemIds); }
        if (args.itemNames && args.itemNames.length) { refs = refs.concat(args.itemNames); }
        if (args.itemId !== undefined && args.itemId !== null) { refs.push(args.itemId); }
        if (args.itemName) { refs.push(args.itemName); }
        if (!refs.length) { throw new Error("Provide itemId/itemName or itemIds/itemNames"); }

        // Resolve target folder
        var target = null;
        if (args.toRoot) {
            target = app.project.rootFolder;
        } else if (args.folderId !== undefined && args.folderId !== null) {
            for (var i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FolderItem && it.id === args.folderId) { target = it; break; }
            }
            if (!target) { throw new Error("Folder not found with id " + args.folderId); }
        } else if (args.folderName) {
            for (var j = 1; j <= app.project.numItems; j++) {
                var it2 = app.project.item(j);
                if (it2 instanceof FolderItem && it2.name === args.folderName) { target = it2; break; }
            }
            if (!target) { target = app.project.items.addFolder(args.folderName); }
        } else {
            throw new Error("Provide folderName, folderId, or toRoot: true");
        }

        app.beginUndoGroup("MCP moveItemsToFolder");
        var moved = [];
        var failed = [];
        for (var r = 0; r < refs.length; r++) {
            try {
                var item = findProjectItem(refs[r]);
                if (!item) { throw new Error("Item not found: " + refs[r]); }
                if (item instanceof FolderItem && target !== app.project.rootFolder) {
                    // Guard against moving a folder into itself or its own subtree
                    var p = target;
                    while (p) {
                        if (p.id === item.id) { throw new Error("Cannot move folder '" + item.name + "' into itself/its subtree"); }
                        p = (p.parentFolder && p.parentFolder !== app.project.rootFolder) ? p.parentFolder : null;
                    }
                }
                item.parentFolder = target;
                moved.push(describeItem(item));
            } catch (e1) {
                failed.push({ ref: String(refs[r]), error: e1.toString() });
            }
        }
        app.endUndoGroup();

        return JSON.stringify({
            status: failed.length && !moved.length ? "error" : "success",
            targetFolder: (target === app.project.rootFolder) ? "(root)" : target.name,
            movedCount: moved.length,
            moved: moved,
            failed: failed
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- Render queue helpers ---
function rqStatusToString(status) {
    var map = {};
    try {
        map[RQItemStatus.QUEUED] = "queued";
        map[RQItemStatus.UNQUEUED] = "unqueued";
        map[RQItemStatus.NEEDS_OUTPUT] = "needsOutput";
        map[RQItemStatus.RENDERING] = "rendering";
        map[RQItemStatus.USER_STOPPED] = "userStopped";
        map[RQItemStatus.ERR_STOPPED] = "errorStopped";
        map[RQItemStatus.DONE] = "done";
        map[RQItemStatus.WILL_CONTINUE] = "willContinue";
    } catch (e) {}
    return map[status] !== undefined ? map[status] : String(status);
}

function describeRQItem(rqItem, index) {
    var info = {
        index: index,
        comp: rqItem.comp ? rqItem.comp.name : null,
        status: rqStatusToString(rqItem.status),
        render: rqItem.render,
        timeSpanStart: rqItem.timeSpanStart,
        timeSpanDuration: rqItem.timeSpanDuration,
        outputModules: []
    };
    try {
        for (var m = 1; m <= rqItem.numOutputModules; m++) {
            var om = rqItem.outputModule(m);
            var omInfo = { index: m, name: om.name };
            try { omInfo.file = om.file ? om.file.fsName : null; } catch (e1) {}
            info.outputModules.push(omInfo);
        }
    } catch (e2) {}
    return info;
}

// --- addToRenderQueue: add a comp to the render queue with full control over settings ---
// args: compName/compId/compIndex (required target)
//   renderSettingsTemplate: name of a Render Settings template (e.g. "Best Settings", "Draft Settings")
//   outputModuleTemplate (alias: outputModule): name of an Output Module template
//     (e.g. "Lossless", "PNG Sequence", "High Quality with Alpha", or any user-saved template)
//   outputPath: full output file path
//   timeSpan: "workArea" | "fullComp" | { start, duration } (seconds)
//   frame (int) | time (seconds): render just ONE frame (single-frame span). Handy for a
//     PNG still — pair with a PNG/still output module template.
//   renderSettings: object passed to rqItem.setSettings() for granular overrides (AE 14+)
//   outputSettings: object passed to outputModule.setSettings() for granular overrides
function addToRenderQueue(args) {
    try {
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found"); }
        var rq = app.project.renderQueue;

        app.beginUndoGroup("MCP addToRenderQueue");
        var rqItem = rq.items.add(comp);
        var warnings = [];

        // Render settings
        if (args.renderSettingsTemplate) {
            try { rqItem.applyTemplate(args.renderSettingsTemplate); }
            catch (e1) { warnings.push("renderSettingsTemplate failed: " + e1.toString() + ". Available: " + rqItem.templates.join(", ")); }
        }
        if (args.renderSettings) {
            try { rqItem.setSettings(args.renderSettings); }
            catch (e2) { warnings.push("renderSettings failed: " + e2.toString()); }
        }

        // Single-frame span takes priority over timeSpan when given.
        var singleFrame = (args.frame !== undefined && args.frame !== null) || (args.time !== undefined && args.time !== null);
        if (singleFrame) {
            try {
                var frameDur = comp.frameDuration;
                var startT = (args.time !== undefined && args.time !== null)
                    ? parseFloat(args.time)
                    : (parseFloat(args.frame) * frameDur);
                rqItem.timeSpanStart = startT;
                rqItem.timeSpanDuration = frameDur; // exactly one frame
            } catch (eF) { warnings.push("single-frame span failed: " + eF.toString()); }
        } else if (args.timeSpan) {
            try {
                if (args.timeSpan === "workArea") {
                    rqItem.timeSpanStart = comp.workAreaStart;
                    rqItem.timeSpanDuration = comp.workAreaDuration;
                } else if (args.timeSpan === "fullComp") {
                    rqItem.timeSpanStart = 0;
                    rqItem.timeSpanDuration = comp.duration;
                } else if (typeof args.timeSpan === "object") {
                    if (args.timeSpan.start !== undefined) { rqItem.timeSpanStart = parseFloat(args.timeSpan.start); }
                    if (args.timeSpan.duration !== undefined) { rqItem.timeSpanDuration = parseFloat(args.timeSpan.duration); }
                }
            } catch (e3) { warnings.push("timeSpan failed: " + e3.toString()); }
        }

        // Output module. Accept 'outputModule' as an alias for 'outputModuleTemplate'
        // (previously the param name was silently ignored, so everything came out as
        // the default ProRes .mov).
        var om = rqItem.outputModule(1);
        var omTemplate = args.outputModuleTemplate || args.outputModule;
        if (omTemplate) {
            try { om.applyTemplate(omTemplate); }
            catch (e4) { warnings.push("outputModuleTemplate '" + omTemplate + "' failed: " + e4.toString() + ". Available: " + om.templates.join(", ")); }
        }
        if (args.outputSettings) {
            try { om.setSettings(args.outputSettings); }
            catch (e5) { warnings.push("outputSettings failed: " + e5.toString()); }
        }
        if (args.outputPath) {
            try { om.file = new File(args.outputPath); }
            catch (e6) { warnings.push("outputPath failed: " + e6.toString()); }
        }
        app.endUndoGroup();

        return JSON.stringify({
            status: "success",
            message: "Comp added to render queue",
            item: describeRQItem(rqItem, rq.numItems),
            availableRenderSettingsTemplates: rqItem.templates,
            availableOutputModuleTemplates: om.templates,
            warnings: warnings
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- listRenderQueue: list all render queue items with status and outputs ---
function listRenderQueue(args) {
    try {
        var rq = app.project.renderQueue;
        var items = [];
        for (var i = 1; i <= rq.numItems; i++) {
            items.push(describeRQItem(rq.item(i), i));
        }
        var result = { status: "success", count: items.length, canQueueInAME: false, items: items };
        try { result.canQueueInAME = rq.canQueueInAME; } catch (e) {}
        if (rq.numItems > 0) {
            try {
                result.availableRenderSettingsTemplates = rq.item(1).templates;
                result.availableOutputModuleTemplates = rq.item(1).outputModule(1).templates;
            } catch (e2) {}
        }
        return JSON.stringify(result, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- removeRenderQueueItem: remove an item from the render queue by index (1-based) ---
function removeRenderQueueItem(args) {
    try {
        var rq = app.project.renderQueue;
        var index = args.index;
        if (!index || index < 1 || index > rq.numItems) {
            throw new Error("index must be 1.." + rq.numItems);
        }
        var name = rq.item(index).comp ? rq.item(index).comp.name : "?";
        rq.item(index).remove();
        return JSON.stringify({ status: "success", message: "Removed render queue item " + index + " (" + name + ")", remaining: rq.numItems }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- startRender: render all queued items in-process. NOTE: blocks the AE UI (and this bridge) until finished.
// The MCP server normally renders with aerender instead; this path runs only with inProcess: true or queueInAME. ---
// args: itemIndices (optional array — only these get render=true, everything else is unqueued first)
//       queueInAME (bool — send to Adobe Media Encoder queue instead; returns immediately)
function startRender(args) {
    try {
        var rq = app.project.renderQueue;
        if (rq.numItems === 0) { throw new Error("Render queue is empty"); }

        if (args && args.itemIndices && args.itemIndices.length) {
            var wanted = {};
            for (var k = 0; k < args.itemIndices.length; k++) { wanted[args.itemIndices[k]] = true; }
            for (var i = 1; i <= rq.numItems; i++) {
                var it = rq.item(i);
                try {
                    if (it.status === RQItemStatus.QUEUED || it.status === RQItemStatus.UNQUEUED) {
                        it.render = !!wanted[i];
                    }
                } catch (e1) {}
            }
        }

        if (args && args.queueInAME) {
            rq.queueInAME(false); // false = do not start rendering in AME immediately
            return JSON.stringify({ status: "success", message: "Sent queued items to Adobe Media Encoder (not started)" }, null, 2);
        }

        rq.render(); // synchronous — AE is busy until done

        var items = [];
        for (var j = 1; j <= rq.numItems; j++) { items.push(describeRQItem(rq.item(j), j)); }
        return JSON.stringify({ status: "success", message: "Render finished", items: items }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- prepareAerender: called by the MCP server before a background aerender job ---
// Reports the saved project path and queued render items. aerender renders the
// project FILE, so unsaved changes would be missing: report dirty, or save first
// when args.saveProject is true.
function prepareAerender(args) {
    try {
        var proj = app.project;
        if (!proj.file) { throw new Error("The project has never been saved. Save it first: aerender renders the project file on disk."); }
        var dirty = false;
        try { dirty = !!proj.dirty; } catch (eD) {}
        var saved = false;
        if (dirty && args && args.saveProject) {
            proj.save();
            saved = true;
            dirty = false;
        }
        var rq = proj.renderQueue;
        var queued = [];
        var items = [];
        for (var i = 1; i <= rq.numItems; i++) {
            items.push(describeRQItem(rq.item(i), i));
            if (rq.item(i).status === RQItemStatus.QUEUED) { queued.push(i); }
        }
        return JSON.stringify({
            status: "success", projectPath: proj.file.fsName, dirty: dirty, saved: saved,
            queued: queued, items: items, aeVersion: app.version
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- End of Function Definitions ---

// --- Bridge test function to verify communication and effects application ---
function bridgeTestEffects(args) {
    try {
        var compIndex = (args && args.compIndex) ? args.compIndex : 1;
        var layerIndex = (args && args.layerIndex) ? args.layerIndex : 1;

        // Apply a light Gaussian Blur
        var blurRes = JSON.parse(applyEffect({
            compIndex: compIndex,
            layerIndex: layerIndex,
            effectMatchName: "ADBE Gaussian Blur 2",
            effectSettings: { "Blurriness": 5 }
        }));

        // Apply a simple drop shadow via template
        var shadowRes = JSON.parse(applyEffectTemplate({
            compIndex: compIndex,
            layerIndex: layerIndex,
            templateName: "drop-shadow"
        }));

        return JSON.stringify({
            status: "success",
            message: "Bridge test effects applied.",
            results: [blurRes, shadowRes]
        }, null, 2);
    } catch (e) {
        return JSON.stringify({ status: "error", message: e.toString() }, null, 2);
    }
}

// JSON polyfill for ExtendScript (when JSON is undefined)
if (typeof JSON === "undefined") {
    JSON = {};
}
if (typeof JSON.parse !== "function") {
    JSON.parse = function (text) {
        // Safe-ish fallback for trusted input (our own command file)
        return eval("(" + text + ")");
    };
}
if (typeof JSON.stringify !== "function") {
    (function () {
        function esc(str) {
            return (str + "")
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\n/g, "\\n")
                .replace(/\r/g, "\\r")
                .replace(/\t/g, "\\t");
        }
        function toJSON(val) {
            if (val === null) return "null";
            var t = typeof val;
            if (t === "number" || t === "boolean") return String(val);
            if (t === "string") return '"' + esc(val) + '"';
            if (val instanceof Array) {
                var a = [];
                for (var i = 0; i < val.length; i++) a.push(toJSON(val[i]));
                return "[" + a.join(",") + "]";
            }
            if (t === "object") {
                var props = [];
                for (var k in val) {
                    if (val.hasOwnProperty(k) && typeof val[k] !== "function" && typeof val[k] !== "undefined") {
                        props.push('"' + esc(k) + '":' + toJSON(val[k]));
                    }
                }
                return "{" + props.join(",") + "}";
            }
            return "null";
        }
        JSON.stringify = function (value, _replacer, _space) {
            return toJSON(value);
        };
    })();
}

var currentCommandId = null; // id of the command being executed, echoed into results

// --- Hot-loadable external command pack ---
// The MCP server syncs commands.jsx into the bridge folder; the panel re-evals it
// whenever its modification time changes. Handlers register into commandRegistry
// and take precedence over the built-in switch, so new commands (and fixes to
// pack commands) go live without reinstalling this panel or restarting AE.
var commandRegistry = {};
var externalCommandsMTime = -1;
function loadExternalCommands() {
    try {
        var f = new File(Folder.myDocuments.fsName + "/ae-mcp-bridge/commands.jsx");
        if (!f.exists) { return; }
        var mtime = f.modified ? f.modified.getTime() : 0;
        if (mtime === externalCommandsMTime) { return; }
        externalCommandsMTime = mtime;
        $.evalFile(f);
        var count = 0;
        for (var k in commandRegistry) { if (commandRegistry.hasOwnProperty(k)) { count++; } }
        logToPanel("Command pack loaded (" + count + " commands)");
    } catch (e) {
        logToPanel("ERROR loading command pack: " + e.toString());
    }
}

// Tolerant JSON parse (ExtendScript may lack a native JSON.parse)
function safeJsonParse(s) {
    if (typeof JSON !== "undefined" && JSON.parse) {
        try { return JSON.parse(s); } catch (e) {}
    }
    return eval("(" + s + ")");
}

// --- setCompositionProperties: set duration, frameRate, etc. on active or named comp ---
function setCompositionProperties(args) {
    try {
        var compName = args.compName || "";
        var comp = findCompByArgs(args);
        if (!comp) { throw new Error("Composition not found — checked compId/compName/compIndex" + (compName ? " ('" + compName + "')" : "") + ". No active-comp fallback when an explicit target is given."); }
        var changed = [];
        if (args.duration !== undefined && args.duration !== null) { comp.duration = args.duration; changed.push("duration"); }
        if (args.frameRate !== undefined && args.frameRate !== null) { comp.frameRate = args.frameRate; changed.push("frameRate"); }
        if (args.width !== undefined && args.width !== null && args.height !== undefined && args.height !== null) {
            comp.width = args.width; comp.height = args.height; changed.push("dimensions");
        }
        // Work area (all values in seconds). workAreaEnd is a convenience that sets workAreaDuration.
        if (args.workAreaStart !== undefined && args.workAreaStart !== null) {
            comp.workAreaStart = parseFloat(args.workAreaStart);
            changed.push("workAreaStart");
        }
        if (args.workAreaDuration !== undefined && args.workAreaDuration !== null) {
            comp.workAreaDuration = parseFloat(args.workAreaDuration);
            changed.push("workAreaDuration");
        } else if (args.workAreaEnd !== undefined && args.workAreaEnd !== null) {
            comp.workAreaDuration = parseFloat(args.workAreaEnd) - comp.workAreaStart;
            changed.push("workAreaDuration");
        }
        return JSON.stringify({
            status: "success",
            composition: {
                name: comp.name, duration: comp.duration, frameRate: comp.frameRate, width: comp.width, height: comp.height,
                workAreaStart: comp.workAreaStart, workAreaDuration: comp.workAreaDuration, workAreaEnd: comp.workAreaStart + comp.workAreaDuration
            },
            changedProperties: changed
        }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- listFootage: report footage sources and their (effective) frame rates ---
function listFootage(args) {
    try {
        var project = app.project;
        var list = [];
        for (var i = 1; i <= project.numItems; i++) {
            var item = project.item(i);
            if (!(item instanceof FootageItem)) { continue; }
            var src = item.mainSource;
            if (src instanceof SolidSource) { continue; }
            var isStill = false;
            try { isStill = src.isStill; } catch (e) {}
            var conform = 0;
            try { conform = src.conformFrameRate; } catch (e) {}
            var hasFile = false;
            try { hasFile = (src instanceof FileSource); } catch (e) {}
            list.push({
                id: item.id,
                name: item.name,
                frameRate: item.frameRate,
                conformFrameRate: conform,
                isStill: isStill,
                isFile: hasFile
            });
        }
        return JSON.stringify({ status: "success", count: list.length, footage: list }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// --- conformFootageFrameRate: set Interpret Footage "conform to" on matching sources ---
// args: targetFrameRate (required), fromFrameRate (optional filter), ids (optional array filter)
function conformFootageFrameRate(args) {
    try {
        var project = app.project;
        var target = parseFloat(args.targetFrameRate);
        if (!target || target <= 0) {
            return JSON.stringify({ status: "error", message: "targetFrameRate must be a positive number" }, null, 2);
        }
        var fromRate = (args.fromFrameRate !== undefined && args.fromFrameRate !== null) ? parseFloat(args.fromFrameRate) : null;
        var idFilter = null;
        if (args.ids && args.ids.length) {
            idFilter = {};
            for (var k = 0; k < args.ids.length; k++) { idFilter[String(args.ids[k])] = true; }
        }
        var tolerance = 0.01;
        var changed = [];
        var skipped = [];
        app.beginUndoGroup("Conform footage frame rate to " + target);
        for (var i = 1; i <= project.numItems; i++) {
            var item = project.item(i);
            if (!(item instanceof FootageItem)) { continue; }
            var src = item.mainSource;
            if (src instanceof SolidSource) { continue; }
            var isStill = false;
            try { isStill = src.isStill; } catch (e) {}
            if (isStill) { continue; }
            if (idFilter && !idFilter[String(item.id)]) { continue; }
            if (fromRate !== null && Math.abs(item.frameRate - fromRate) > tolerance) { continue; }
            var before = item.frameRate;
            try {
                src.conformFrameRate = target;
                changed.push({ id: item.id, name: item.name, from: before, to: item.frameRate });
            } catch (e2) {
                skipped.push({ id: item.id, name: item.name, reason: e2.toString() });
            }
        }
        app.endUndoGroup();
        return JSON.stringify({ status: "success", changedCount: changed.length, changed: changed, skipped: skipped }, null, 2);
    } catch (error) {
        return JSON.stringify({ status: "error", message: error.toString() }, null, 2);
    }
}

// Functions for each script type
function getProjectInfo() {
    var project = app.project;
    var result = {
        projectName: project.file ? project.file.name : "Untitled Project",
        path: project.file ? project.file.fsName : "",
        numItems: project.numItems,
        bitsPerChannel: project.bitsPerChannel,
        timeMode: project.timeDisplayType === TimeDisplayType.FRAMES ? "Frames" : "Timecode",
        items: []
    };

    // Count item types
    var countByType = {
        compositions: 0,
        footage: 0,
        folders: 0,
        solids: 0
    };

    // Get item information (limited for performance)
    for (var i = 1; i <= Math.min(project.numItems, 50); i++) {
        var item = project.item(i);
        var itemType = "";
        
        if (item instanceof CompItem) {
            itemType = "Composition";
            countByType.compositions++;
        } else if (item instanceof FolderItem) {
            itemType = "Folder";
            countByType.folders++;
        } else if (item instanceof FootageItem) {
            if (item.mainSource instanceof SolidSource) {
                itemType = "Solid";
                countByType.solids++;
            } else {
                itemType = "Footage";
                countByType.footage++;
            }
        }
        
        result.items.push({
            id: item.id,
            name: item.name,
            type: itemType
        });
    }
    
    result.itemCounts = countByType;

    // Include active composition metadata if available
    if (app.project.activeItem instanceof CompItem) {
        var ac = app.project.activeItem;
        result.activeComp = {
            id: ac.id,
            name: ac.name,
            width: ac.width,
            height: ac.height,
            duration: ac.duration,
            frameRate: ac.frameRate,
            numLayers: ac.numLayers
        };
    }

    return JSON.stringify(result, null, 2);
}

function listCompositions() {
    var project = app.project;
    var result = {
        compositions: []
    };
    
    // Loop through items in the project
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        
        // Check if the item is a composition
        if (item instanceof CompItem) {
            result.compositions.push({
                id: item.id,
                name: item.name,
                duration: item.duration,
                frameRate: item.frameRate,
                width: item.width,
                height: item.height,
                numLayers: item.numLayers
            });
        }
    }
    
    return JSON.stringify(result, null, 2);
}

// args: { compId|compName|compIndex, layerIndex|layerName (optional — scope to one layer),
//         includeProperties (bool), maxDepth (default 6) }
// Comp lookup uses findCompByArgs, so a compId is enough — the comp does NOT need to be
// foreground-active. When includeProperties is set, each layer carries a property tree
// (name/matchName/value/expression) so expressions can be verified without a separate call.
function getLayerInfo(args) {
    args = args || {};
    var result = { layers: [] };

    var activeComp = findCompByArgs(args);
    if (!activeComp) {
        return JSON.stringify({ error: "No composition found — pass compId/compName/compIndex or open one in the viewer" }, null, 2);
    }
    result.composition = { id: activeComp.id, name: activeComp.name };

    var includeProps = (args.includeProperties === true || args.includeProperties === "true");
    var maxDepth = (args.maxDepth !== undefined && args.maxDepth !== null) ? parseInt(args.maxDepth) : 6;

    // ExtendScript-safe property-tree walk (mirrors the pack's getLayerProperties).
    function isLeaf(p) { return p.propertyType === PropertyType.PROPERTY; }
    function serialize(p) {
        try { var v = p.value; if (v instanceof Array || typeof v === "number" || typeof v === "string" || typeof v === "boolean") { return v; } return String(v); }
        catch (e) { return null; }
    }
    function walk(group, depth) {
        var out = [];
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            var node = { name: p.name, matchName: p.matchName };
            if (isLeaf(p)) {
                node.value = serialize(p);
                if (p.numKeys) { node.numKeys = p.numKeys; }
                try { if (p.expression) { node.expression = p.expression; node.expressionEnabled = p.expressionEnabled; node.expressionError = p.expressionError || ""; } } catch (eX) {}
            } else {
                node.isGroup = true;
                if (depth < maxDepth) { var kids = walk(p, depth + 1); if (kids.length) { node.children = kids; } }
                else { node.numProperties = p.numProperties; }
            }
            out.push(node);
        }
        return out;
    }

    // Scope: single layer if requested, else all layers.
    var indices = [];
    if ((args.layerIndex !== undefined && args.layerIndex !== null) || args.layerName) {
        var one = findLayerInComp(activeComp, args.layerIndex, args.layerName);
        if (!one) { return JSON.stringify({ error: "Layer not found: " + (args.layerName || "index " + args.layerIndex) }, null, 2); }
        indices.push(one.index);
    } else {
        for (var n = 1; n <= activeComp.numLayers; n++) { indices.push(n); }
    }

    for (var idx = 0; idx < indices.length; idx++) {
        var layer = activeComp.layer(indices[idx]);
        var layerInfo = {
            index: layer.index,
            name: layer.name,
            matchName: layer.matchName,
            enabled: layer.enabled,
            locked: layer.locked,
            threeDLayer: layer.threeDLayer,
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            startTime: layer.startTime
        };
        try { layerInfo.position = layer.property("Position").value; } catch (eP) {}
        try { layerInfo.parentIndex = layer.parent ? layer.parent.index : null; } catch (ePar) {}
        if (includeProps) {
            try { layerInfo.properties = walk(layer, 0); } catch (eW) { layerInfo.propertiesError = eW.toString(); }
        }
        result.layers.push(layerInfo);
    }

    return JSON.stringify(result, null, 2);
}

// Execute command
function executeCommand(command, args) {
    var result = "";

    logToPanel("Executing command: " + command);
    setBridgeStatus("Running: " + command);

    try {
        logToPanel("Attempting to execute: " + command); // Log before switch
        // External command pack takes precedence (hot-reloadable)
        if (commandRegistry.hasOwnProperty(command) && typeof commandRegistry[command] === "function") {
            result = commandRegistry[command](args);
        } else
        // Use a switch statement for clarity
        switch (command) {
            case "getProjectInfo":
                result = getProjectInfo();
                break;
            case "listCompositions":
                result = listCompositions();
                break;
            case "listFootage":
                logToPanel("Calling listFootage function...");
                result = listFootage(args);
                break;
            case "conformFootageFrameRate":
                logToPanel("Calling conformFootageFrameRate function...");
                result = conformFootageFrameRate(args);
                break;
            case "getLayerInfo":
                result = getLayerInfo(args);
                break;
            case "createComposition":
                logToPanel("Calling createComposition function...");
                result = createComposition(args);
                logToPanel("Returned from createComposition.");
                break;
            case "createTextLayer":
                logToPanel("Calling createTextLayer function...");
                result = createTextLayer(args);
                logToPanel("Returned from createTextLayer.");
                break;
            case "createShapeLayer":
                logToPanel("Calling createShapeLayer function...");
                result = createShapeLayer(args);
                logToPanel("Returned from createShapeLayer. Result type: " + typeof result);
                break;
            case "createSolidLayer":
                logToPanel("Calling createSolidLayer function...");
                result = createSolidLayer(args);
                logToPanel("Returned from createSolidLayer.");
                break;
            case "setLayerProperties":
                logToPanel("Calling setLayerProperties function...");
                result = setLayerProperties(args);
                logToPanel("Returned from setLayerProperties.");
                break;
            case "setLayerKeyframe":
                logToPanel("Calling setLayerKeyframe function...");
                result = setLayerKeyframe(args);
                logToPanel("Returned from setLayerKeyframe.");
                break;
            case "setLayerExpression":
                logToPanel("Calling setLayerExpression function...");
                result = setLayerExpression(args);
                logToPanel("Returned from setLayerExpression.");
                break;
            case "applyEffect":
                logToPanel("Calling applyEffect function...");
                result = applyEffect(args);
                logToPanel("Returned from applyEffect.");
                break;
            case "applyEffectTemplate":
                logToPanel("Calling applyEffectTemplate function...");
                result = applyEffectTemplate(args);
                logToPanel("Returned from applyEffectTemplate.");
                break;
            case "bridgeTestEffects":
                logToPanel("Calling bridgeTestEffects function...");
                result = bridgeTestEffects(args);
                logToPanel("Returned from bridgeTestEffects.");
                break;
            case "createCamera":
                logToPanel("Calling createCamera function...");
                result = createCamera(args);
                logToPanel("Returned from createCamera.");
                break;
            case "batchSetLayerProperties":
                logToPanel("Calling batchSetLayerProperties function...");
                result = batchSetLayerProperties(args);
                logToPanel("Returned from batchSetLayerProperties.");
                break;
            case "setCompositionProperties":
                logToPanel("Calling setCompositionProperties function...");
                result = setCompositionProperties(args);
                logToPanel("Returned from setCompositionProperties.");
                break;
            case "duplicateLayer":
                logToPanel("Calling duplicateLayer function...");
                result = duplicateLayer(args);
                logToPanel("Returned from duplicateLayer.");
                break;
            case "deleteLayer":
                logToPanel("Calling deleteLayer function...");
                result = deleteLayer(args);
                logToPanel("Returned from deleteLayer.");
                break;
            case "setLayerMask":
                logToPanel("Calling setLayerMask function...");
                result = setLayerMask(args);
                logToPanel("Returned from setLayerMask.");
                break;
            case "importFootage":
                logToPanel("Calling importFootage function...");
                result = importFootage(args);
                logToPanel("Returned from importFootage.");
                break;
            case "addFootageToComp":
                logToPanel("Calling addFootageToComp function...");
                result = addFootageToComp(args);
                logToPanel("Returned from addFootageToComp.");
                break;
            case "duplicateComposition":
                logToPanel("Calling duplicateComposition function...");
                result = duplicateComposition(args);
                logToPanel("Returned from duplicateComposition.");
                break;
            case "setLayerSource":
                logToPanel("Calling setLayerSource function...");
                result = setLayerSource(args);
                logToPanel("Returned from setLayerSource.");
                break;
            case "replaceFootageFile":
                logToPanel("Calling replaceFootageFile function...");
                result = replaceFootageFile(args);
                logToPanel("Returned from replaceFootageFile.");
                break;
            case "listProjectItems":
                logToPanel("Calling listProjectItems function...");
                result = listProjectItems(args);
                logToPanel("Returned from listProjectItems.");
                break;
            case "getLayerBounds":
                logToPanel("Calling getLayerBounds function...");
                result = getLayerBounds(args);
                logToPanel("Returned from getLayerBounds.");
                break;
            case "moveItemsToFolder":
                logToPanel("Calling moveItemsToFolder function...");
                result = moveItemsToFolder(args);
                logToPanel("Returned from moveItemsToFolder.");
                break;
            case "addToRenderQueue":
                logToPanel("Calling addToRenderQueue function...");
                result = addToRenderQueue(args);
                logToPanel("Returned from addToRenderQueue.");
                break;
            case "listRenderQueue":
                logToPanel("Calling listRenderQueue function...");
                result = listRenderQueue(args);
                logToPanel("Returned from listRenderQueue.");
                break;
            case "removeRenderQueueItem":
                logToPanel("Calling removeRenderQueueItem function...");
                result = removeRenderQueueItem(args);
                logToPanel("Returned from removeRenderQueueItem.");
                break;
            case "startRender":
                logToPanel("Calling startRender function...");
                result = startRender(args);
                logToPanel("Returned from startRender.");
                break;
            case "prepareAerender":
                result = prepareAerender(args);
                break;
            default:
                result = JSON.stringify({ error: "Unknown command: " + command });
        }
        logToPanel("Execution finished for: " + command); // Log after switch

        // Ensure result is a string and stamp it with metadata for the client
        var resultString = (typeof result === 'string') ? result : JSON.stringify(result);
        try {
            var resultObj = safeJsonParse(resultString);
            resultObj._responseTimestamp = new Date().toISOString();
            resultObj._commandExecuted = command;
            if (currentCommandId) { resultObj._commandId = currentCommandId; }
            resultString = JSON.stringify(resultObj, null, 2);
        } catch (parseError) {
            // Not valid JSON — return the raw string as-is
        }

        logToPanel("Command completed: " + command);
        setBridgeStatus("Command completed: " + command);
        return resultString;

    } catch (error) {
        var errorMsg = "ERROR in executeCommand for '" + command + "': " + error.toString() + (error.line ? " (line: " + error.line + ")" : "");
        logToPanel(errorMsg);
        setBridgeStatus("Error: " + error.toString());
        return JSON.stringify({
            status: "error",
            command: command,
            message: error.toString(),
            line: error.line,
            fileName: error.fileName,
            _commandExecuted: command,
            _commandId: currentCommandId
        });
    }
}

// --- TCP socket bridge (panel = client) --------------------------------------
// AE 2026 blocks ExtendScript from LISTENING on sockets, but outbound
// connections still work. So the MCP (Node) server listens, and this panel
// connects OUT to it and polls for work over a persistent connection.
// The hub writes the port it bound to ~/Documents/ae-mcp-bridge/port.json.
//
// Protocol, one JSON object per line, over a persistent connection:
//   panel -> server:  {"type":"poll"}                      (every tick)
//   server -> panel:  {"type":"none"}                      (no work)
//                     {"type":"cmd","id":...,"command":...,"args":{...},"deadline":<epoch ms>}
//   panel -> server:  {"type":"result","id":...,"body":"<result string>"}
// The body is a string inside a JSON envelope, so newlines in pretty-printed
// results are escaped and framing stays line-based.
//
// All bridge state, UI and the poll loop live in one object, $.global.__aeMcpBridge,
// so generic names (panel, statusText, ...) can't collide with other scripts, and
// reopening the panel finds and stops the previous instance's loop and socket.

function logToPanel(message) {
    try { var b = $.global.__aeMcpBridge; if (b) { b.log(message); } } catch (e) {}
}

function setBridgeStatus(text) {
    try { var b = $.global.__aeMcpBridge; if (b) { b.setStatus(text); } } catch (e) {}
}

(function (thisObj) {
    var prev = $.global.__aeMcpBridge;
    if (prev) {
        try { prev.shutdown("replaced by a new panel instance"); } catch (ePrev) {}
    }

    var aeVersion = parseFloat(app.version);
    var isAE2025OrLater = aeVersion >= 25.0;

    var BRIDGE_PORTS = [8790, 8791, 8792, 8793, 8794];
    var POLL_MS = 40;               // scheduleTask tick (cheap; most ticks no-op)
    var ACTIVE_POLL_MS = 40;        // poll rate right after activity (snappy bursts)
    var IDLE_POLL_MS = 120;         // poll rate when idle (readln returns in ~1ms, so this is cheap)
    var ACTIVE_WINDOW_MS = 5000;    // stay in fast mode this long after a command
    var CONNECT_RETRY_MS = 3000;    // back off between failed connect attempts
    var PORT_RECHECK_MS = 2000;     // how often to notice the hub moved to another port
    var MAX_LOG_LINES = 40;
    var lastConnectAttempt = 0;
    var lastPollTime = 0;
    var lastActivity = 0;
    var lastPortCheck = 0;
    var bridgeConn = null;
    var connectedPort = 0;          // the port we're actually connected on (for mismatch detection)
    var isHandling = false;

    // Dockable ScriptUI panel when launched from the Window menu (this is a Panel),
    // otherwise fall back to a floating palette window.
    var panel = (thisObj instanceof Panel) ? thisObj : new Window("palette", "MCP Bridge Auto", undefined, { resizeable: true });
    var isDocked = (panel instanceof Panel);
    panel.orientation = "column";
    panel.alignChildren = ["fill", "top"];
    panel.spacing = 10;
    panel.margins = 16;

    var statusText = panel.add("statictext", undefined, "Waiting for commands...");
    statusText.alignment = ["fill", "top"];

    var logPanel = panel.add("panel", undefined, "Command Log");
    logPanel.orientation = "column";
    logPanel.alignChildren = ["fill", "fill"];
    var logText = logPanel.add("edittext", undefined, "", {multiline: true, readonly: true});
    logText.preferredSize.height = 200;

    // Info line when running as a floating window (docking unavailable in this launch context)
    if (!isDocked && isAE2025OrLater) {
        var warning = panel.add("statictext", undefined, "Running as floating window (docking not available in this context).");
        warning.graphics.foregroundColor = warning.graphics.newPen(warning.graphics.PenType.SOLID_COLOR, [1,0.6,0,1], 1);
    }

    var autoRunCheckbox = panel.add("checkbox", undefined, "Accept commands");
    autoRunCheckbox.value = true;

    var bridge = { alive: true, taskId: null };

    // Log message to panel (capped so the text box doesn't grow unboundedly and slow the UI)
    bridge.log = function (message) {
        var timestamp = new Date().toLocaleTimeString();
        var combined = timestamp + ": " + message + "\n" + logText.text;
        var lines = combined.split("\n");
        if (lines.length > MAX_LOG_LINES) { lines = lines.slice(0, MAX_LOG_LINES); }
        logText.text = lines.join("\n");
    };

    bridge.setStatus = function (text) {
        statusText.text = text;
        if (panel.update) { panel.update(); } // Window only; docked Panels have no update()
    };

    // Read the port the hub says it's listening on
    function readPortFile() {
        try {
            var f = new File(Folder.myDocuments.fsName + "/ae-mcp-bridge/port.json");
            if (!f.exists) { return null; }
            f.encoding = "UTF-8";
            if (!f.open("r")) { return null; }
            var content = f.read();
            f.close();
            var parsed = safeJsonParse(content);
            if (parsed && parsed.port > 0) { return parsed.port; }
        } catch (e) {}
        return null;
    }

    function connectToBridge() {
        lastConnectAttempt = new Date().getTime();
        var ports = [];
        var filePort = readPortFile();
        if (filePort) { ports.push(filePort); }
        for (var i = 0; i < BRIDGE_PORTS.length; i++) {
            if (BRIDGE_PORTS[i] !== filePort) { ports.push(BRIDGE_PORTS[i]); }
        }
        var encodings = ["UTF-8", "BINARY"];
        for (var p = 0; p < ports.length; p++) {
            for (var e = 0; e < encodings.length; e++) {
                var s = new Socket();
                var ok = false;
                try { ok = s.open("127.0.0.1:" + ports[p], encodings[e]); } catch (eO) { ok = false; }
                if (ok) {
                    s.timeout = 5; // upper bound for readln on very large payloads
                    bridgeConn = s;
                    connectedPort = ports[p];
                    logToPanel("Connected to MCP server on port " + ports[p] + (e > 0 ? " (" + encodings[e] + ")" : ""));
                    setBridgeStatus("Connected to MCP server (port " + ports[p] + ")");
                    return true;
                }
                try { s.close(); } catch (eC) {}
            }
        }
        setBridgeStatus("Waiting for MCP server... (is Claude / the MCP server running?)");
        return false;
    }

    function dropConnection(reason) {
        if (bridgeConn) { try { bridgeConn.close(); } catch (e) {} }
        bridgeConn = null;
        connectedPort = 0;
        if (reason) { logToPanel("Disconnected: " + reason); }
        setBridgeStatus("Reconnecting to MCP server...");
    }

    // Read one line. readln() returns as soon as a full line arrives — the server
    // replies to polls within ~1 ms — so this does NOT block for the timeout
    // (unlike read(count), which waits for count characters or timeout).
    function readResponseLine(conn) {
        try {
            var line = conn.readln();
            return (line && line.length > 0) ? line : null;
        } catch (e) {
            return null;
        }
    }

    function handleCommand(msg) {
        lastActivity = new Date().getTime(); // stay in fast mode
        if (msg.command === "__ping") {
            // Fast health check — no project access, no command pack reload
            return JSON.stringify({
                status: "success", alive: true, aeVersion: app.version, bridgeVersion: MCP_BRIDGE_VERSION,
                _commandId: msg.id || null
            });
        }
        // The caller has already given up on an expired command; running it now
        // would only cause surprise side effects.
        if (msg.deadline && new Date().getTime() > msg.deadline) {
            logToPanel("Skipped expired command: " + msg.command);
            return JSON.stringify({
                status: "error", expired: true,
                message: "Skipped: the command's deadline passed before After Effects could run it.",
                _commandId: msg.id || null
            });
        }
        loadExternalCommands(); // hot-reload command pack if it changed
        currentCommandId = msg.id || null;
        return executeCommand(msg.command, msg.args || {});
    }

    // One tick: (re)connect if needed, ask the server for work, execute it.
    // Adaptive rate: fast polling only around activity, slow when idle so the
    // panel never drags the AE UI.
    function tick() {
        if (!bridge.alive || isHandling) { return; }
        var enabled;
        try { enabled = autoRunCheckbox.value; } catch (eUI) {
            bridge.shutdown("panel UI is gone");
            return;
        }
        if (!enabled) { return; }
        var now = new Date().getTime();
        var interval = (now - lastActivity < ACTIVE_WINDOW_MS) ? ACTIVE_POLL_MS : IDLE_POLL_MS;
        if (now - lastPollTime < interval) { return; }
        isHandling = true;
        lastPollTime = now;
        try {
            if (!bridgeConn && (now - lastConnectAttempt) > CONNECT_RETRY_MS) {
                connectToBridge();
            }
            if (!bridgeConn) { return; }
            if (!bridgeConn.connected) {
                dropConnection("connection lost");
                return;
            }
            // The hub may change (another Claude session's server takes over) and
            // bind a different port. It rewrites port.json; follow it.
            if (now - lastPortCheck > PORT_RECHECK_MS) {
                lastPortCheck = now;
                var freshPort = readPortFile();
                if (freshPort && connectedPort && freshPort !== connectedPort) {
                    dropConnection("server moved to port " + freshPort + " (was " + connectedPort + ")");
                    connectToBridge();
                    return;
                }
            }
            var wrote = false;
            try { wrote = bridgeConn.write('{"type":"poll"}\n'); } catch (eW) { wrote = false; }
            if (!wrote) {
                dropConnection("write failed");
                return;
            }
            var line = readResponseLine(bridgeConn);
            if (line === null) {
                dropConnection("no reply to poll");
                return;
            }
            var msg = null;
            try { msg = safeJsonParse(line); } catch (eP) {}
            if (msg && msg.type === "cmd" && msg.command) {
                var response = handleCommand(msg);
                var envelope = JSON.stringify({ type: "result", id: msg.id || null, body: response });
                try {
                    if (!bridgeConn.write(envelope + "\n")) { dropConnection("result write failed"); }
                } catch (eR) {
                    dropConnection("result write failed: " + eR.toString());
                }
                lastPollTime = 0; // poll again immediately on the next tick
            }
            // {"type":"none"} — nothing to do this tick
        } catch (e) {
            try { logToPanel("Error in bridge tick: " + e.toString()); } catch (eL) {}
        } finally {
            isHandling = false; // always release, or polling stops for good
        }
    }
    bridge.tick = tick;

    // Stop this instance for good: cancel its scheduled task and close its socket.
    bridge.shutdown = function (reason) {
        if (!bridge.alive) { return; }
        bridge.alive = false;
        if (bridge.taskId !== null) { try { app.cancelTask(bridge.taskId); } catch (eT) {} }
        if (bridgeConn) { try { bridgeConn.close(); } catch (eS) {} }
        bridgeConn = null;
        try { statusText.text = "Stopped" + (reason ? ": " + reason : ""); } catch (eU) {}
    };

    var reconnectButton = panel.add("button", undefined, "Reconnect to MCP Server");
    reconnectButton.onClick = function () {
        logToPanel("Reconnecting...");
        dropConnection(null);
        connectToBridge();
    };

    $.global.__aeMcpBridge = bridge;

    logToPanel("MCP Bridge (client mode) started");
    setBridgeStatus("Connecting to MCP server...");

    // Connect and schedule the poll loop. The task calls through $.global so a
    // stale task that somehow survived cancelTask still drives only the live instance.
    connectToBridge();
    bridge.taskId = app.scheduleTask("if ($.global.__aeMcpBridge) { $.global.__aeMcpBridge.tick(); }", POLL_MS, true);

    // Show the panel (docked panels are laid out; floating windows are centered and shown)
    if (isDocked) {
        panel.layout.layout(true);
        panel.layout.resize();
        panel.onResizing = panel.onResize = function () { this.layout.resize(); };
    } else {
        panel.onClose = function () { bridge.shutdown("window closed"); };
        panel.center();
        panel.show();
    }
})(this);
