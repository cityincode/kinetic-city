/*  kinetic.jsx -- per-character kinetic type + coral accent slam (ES3).
 *  Requires: easing.jsx (SSEase)
 *
 *  TEXT ANIMATOR SETUP (what addKineticText builds)
 *  ------------------------------------------------
 *  Text Layer
 *   +- Effects / "Tracking" (Slider Control)   keyframed: wide -> tight -> wide
 *   +- Text / Animators
 *       +- "SS Reveal"
 *       |    Range Selector: Shape = Ramp Up, Offset keyframed -100 % -> +100 %
 *       |    Properties: Position [0, rise, 0], Opacity 0
 *       +- "SS Tracking"
 *            Range Selector: default 0..100 % (all characters)
 *            Properties: Tracking Amount  <- expression: effect("Tracking")(1)
 *
 *  How the reveal works: animator property values are OFFSETS applied in
 *  proportion to how strongly each character is selected. With Shape = Ramp
 *  Up, characters left of the range are 0 % selected and characters right of
 *  it 100 % selected, with a ramp in between. Sliding Offset from -100 % to
 *  +100 % sweeps that ramp across the word, so characters go from "pushed down
 *  + transparent" to their rest pose one after another -> a cascade. The ease
 *  on the Offset keys (KeyframeEase influence ~85 %) makes the sweep start
 *  fast and settle gently.
 */
var SSKinetic = (function () {

    function hexToRgb(hex) {
        var h = String(hex || "#ffffff").replace("#", "");
        if (h.length === 3) { h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2); }
        return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255];
    }

    function opt(o, k, d) { return (o && o[k] !== undefined && o[k] !== null) ? o[k] : d; }

    /* Re-fetch the n-th animator every time: adding children invalidates refs. */
    function animatorAt(layer, idx) {
        return layer.property("ADBE Text Properties").property("ADBE Text Animators").property(idx);
    }

    function addAnimator(layer, name, propMatchNames) {
        var animators = layer.property("ADBE Text Properties").property("ADBE Text Animators"), idx, i;
        animators.addProperty("ADBE Text Animator");
        idx = layer.property("ADBE Text Properties").property("ADBE Text Animators").numProperties;
        animatorAt(layer, idx).name = name;
        animatorAt(layer, idx).property("ADBE Text Selectors").addProperty("ADBE Text Selector");
        for (i = 0; i < propMatchNames.length; i++) {
            animatorAt(layer, idx).property("ADBE Text Animator Properties").addProperty(propMatchNames[i]);
        }
        return idx;
    }

    /*  addKineticText(comp, text, opts) -> TextLayer
     *  opts: name, start, hold (s fully on), revealDur, outDur, font, fontSize,
     *        color (hex), position [x,y], rise (px), trackFrom, trackTo, trackOut,
     *        justify ("left"|"center"|"right") */
    function addKineticText(comp, text, opts) {
        var layer, tdProp, doc, start, revealDur, hold, outDur, end, idx, sel, props,
            offsetProp, rampOk, fx, slider, op, j;

        start = opt(opts, "start", 0);
        revealDur = opt(opts, "revealDur", 1.0);
        hold = opt(opts, "hold", 2.5);
        outDur = opt(opts, "outDur", 0.5);
        end = start + revealDur + hold + outDur;

        layer = comp.layers.addText(text);
        layer.name = opt(opts, "name", "TXT " + text);

        tdProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
        doc = tdProp.value;
        try { doc.resetCharStyle(); } catch (eReset) { /* not in older AE */ }
        doc.fontSize = opt(opts, "fontSize", 120);
        doc.applyFill = true;
        doc.fillColor = hexToRgb(opt(opts, "color", "#F4F1EA"));
        doc.applyStroke = false;
        try { doc.font = opt(opts, "font", "Arial-BoldMT"); } catch (eFont) { /* keep default font */ }
        j = opt(opts, "justify", "center");
        doc.justification = (j === "left") ? ParagraphJustification.LEFT_JUSTIFY :
            (j === "right") ? ParagraphJustification.RIGHT_JUSTIFY : ParagraphJustification.CENTER_JUSTIFY;
        tdProp.setValue(doc);

        layer.property("ADBE Transform Group").property("ADBE Position").setValue(opt(opts, "position", [comp.width / 2, comp.height / 2]));
        layer.startTime = 0;
        layer.inPoint = start;
        layer.outPoint = Math.min(end, comp.duration);

        // ---- tracking slider (drives the SS Tracking animator by expression)
        fx = layer.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
        fx.name = "Tracking";
        slider = layer.property("ADBE Effect Parade").property("Tracking").property(1);
        SSEase.keyframes(slider,
            [start, start + revealDur * 1.4, end - outDur, end],
            [opt(opts, "trackFrom", 220), opt(opts, "trackTo", 20), opt(opts, "trackTo", 20) + 15, opt(opts, "trackOut", 140)],
            [10, 85, 40, 60]);

        // ---- reveal animator
        idx = addAnimator(layer, "SS Reveal", ["ADBE Text Position 3D", "ADBE Text Opacity"]);
        props = animatorAt(layer, idx).property("ADBE Text Animator Properties");
        props.property("ADBE Text Position 3D").setValue([0, opt(opts, "rise", 80), 0]);
        props.property("ADBE Text Opacity").setValue(0);

        sel = animatorAt(layer, idx).property("ADBE Text Selectors").property(1);
        rampOk = true;
        try {
            sel.property("ADBE Text Range Advanced").property("ADBE Text Range Shape").setValue(2); // Ramp Up
            sel.property("ADBE Text Range Advanced").property("ADBE Text Levels Max Ease").setValue(50);
        } catch (eShape) { rampOk = false; }

        sel = animatorAt(layer, idx).property("ADBE Text Selectors").property(1);
        offsetProp = sel.property("ADBE Text Percent Offset");
        // Ramp Up sweeps -100 -> 100. Square fallback: 0 -> 100 (all selected -> none).
        SSEase.keyframes(offsetProp, [start, start + revealDur], [rampOk ? -100 : 0, 100], [15, 85]);

        // ---- tracking animator
        idx = addAnimator(layer, "SS Tracking", ["ADBE Text Tracking Amount"]);
        animatorAt(layer, idx).property("ADBE Text Animator Properties").property("ADBE Text Tracking Amount").expression =
            "// tracking from the layer's \"Tracking\" slider\neffect(\"Tracking\")(1);";

        // ---- out: plain opacity fade on the layer
        op = layer.property("ADBE Transform Group").property("ADBE Opacity");
        if (end <= comp.duration) { SSEase.keyframes(op, [end - outDur, end], [100, 0], 60); }
        return layer;
    }

    /*  Coral accent "slam": a bar that scales in from 0 with an overshoot
     *  (0 -> 118 -> 96 -> 100 % on X), holds, then retracts.
     *  opts: start, hold, width, height, color, position [x,y] */
    function addAccentSlam(comp, opts) {
        var layer, contents, grp, rectSize, tr, start, hold, end, sc, colour;
        start = opt(opts, "start", 0);
        hold = opt(opts, "hold", 2.5);
        end = Math.min(start + 0.35 + hold + 0.3, comp.duration);
        colour = hexToRgb(opt(opts, "color", "#E8546A"));

        layer = comp.layers.addShape();
        layer.name = opt(opts, "name", "Coral Slam");
        contents = layer.property("ADBE Root Vectors Group");
        contents.addProperty("ADBE Vector Group");
        grp = contents.property(1).property("ADBE Vectors Group");
        grp.addProperty("ADBE Vector Shape - Rect");
        rectSize = contents.property(1).property("ADBE Vectors Group").property(1).property("ADBE Vector Rect Size");
        rectSize.setValue([opt(opts, "width", 640), opt(opts, "height", 22)]);
        contents.property(1).property("ADBE Vectors Group").addProperty("ADBE Vector Graphic - Fill");
        contents.property(1).property("ADBE Vectors Group").property(2).property("ADBE Vector Fill Color").setValue([colour[0], colour[1], colour[2], 1]);

        tr = layer.property("ADBE Transform Group");
        tr.property("ADBE Position").setValue(opt(opts, "position", [comp.width / 2, comp.height / 2 + 90]));
        layer.inPoint = start;
        layer.outPoint = end;

        sc = tr.property("ADBE Scale");
        sc.setValueAtTime(start, [0, 100]);
        sc.setValueAtTime(start + 0.12, [118, 100]);
        sc.setValueAtTime(start + 0.22, [96, 100]);
        sc.setValueAtTime(start + 0.32, [100, 100]);
        sc.setValueAtTime(end - 0.3, [100, 100]);
        sc.setValueAtTime(end, [0, 100]);
        SSEase.easeKey(sc, 1, 10, 90);   // slam: leave fast
        SSEase.easeKey(sc, 6, 80, 10);   // retract
        // the shake on impact: small y-position wiggle for 0.3 s after landing
        tr.property("ADBE Position").expression =
            "// impact shake, decays over 0.3 s\nvar t = time - " + (start + 0.12).toFixed(3) + ";\n" +
            "(t > 0 && t < 0.3) ? value + [0, Math.sin(t * 60) * 9 * (1 - t / 0.3)] : value;";
        return layer;
    }

    return { addKineticText: addKineticText, addAccentSlam: addAccentSlam, hexToRgb: hexToRgb };
}());
