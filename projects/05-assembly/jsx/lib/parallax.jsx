/*  parallax.jsx -- 2.5D camera rig + depth placement (ES3).
 *  Requires: easing.jsx (SSEase)
 *
 *  THE SCALE-COMPENSATION MATH
 *  ---------------------------
 *  An AE camera with Zoom = Z sits at z_cam = -Z (relative to its rig) and
 *  looks down +z. Anything on the z = 0 plane renders at exactly 100 %, because
 *  perspective scale = Z / distance and distance = Z.
 *
 *  A layer pushed back to depth z (positive = further away) is at distance
 *  (Z + z), so it would render at Z / (Z + z) of its size -- it shrinks and no
 *  longer fills frame. Pre-scaling it by the inverse cancels that out:
 *
 *        scale = (Z + z) / Z  =  (z_cam - z) / z_cam      (with z_cam = -Z)
 *
 *  e.g. Z = 2666.7, layer at z = +2400 -> scale = 5066.7/2666.7 = 1.90 (190 %)
 *       layer at z = -600 (closer)     -> scale = 2066.7/2666.7 = 0.775 (77.5 %)
 *
 *  At frame 0 every layer therefore looks exactly like the flat render. When the
 *  rig then dollies the camera forward by D, near layers (small distance) grow
 *  and slide much more than far ones (large distance): that difference IS the
 *  parallax. A small `overscan` (> 1) adds margin so lateral sway never reveals
 *  a layer edge: sway S px on the rig shifts a layer by S * Z / distance px on
 *  screen, and overscan gives (overscan - 1) / 2 * width px of slack per side.
 *
 *  depth (manifest, 0 far .. 1 near) -> z by linear interpolation:
 *        z = zFar + (zNear - zFar) * depth
 */
var SSParallax = (function () {

    function depthToZ(depth, cfg) {
        return cfg.zFar + (cfg.zNear - cfg.zFar) * depth;
    }

    /* percent scale that makes a layer at z fill the frame exactly as at z = 0 */
    function scaleForZ(z, zoom, overscan) {
        return ((zoom + z) / zoom) * 100 * (overscan || 1);
    }

    function addSlider(layer, name, val) {
        var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
        fx.name = name;
        fx.property(1).setValue(val);
        return fx;
    }

    /*  Build "Camera Rig" null + camera parented to it.
     *  cfg: { zoom, dolly, sway, drift, duration }
     *  The rig carries three sliders (Dolly, Sway, Drift) so the artist can tune
     *  the move without touching keyframes. */
    function buildCameraRig(comp, cfg) {
        var cx = comp.width / 2, cy = comp.height / 2, rig, cam, pos, dollySlider;

        rig = comp.layers.addNull(comp.duration);
        rig.name = "Camera Rig";
        rig.threeDLayer = true;
        rig.property("ADBE Transform Group").property("ADBE Position").setValue([cx, cy, 0]);

        addSlider(rig, "Dolly", cfg.dolly);
        addSlider(rig, "Sway", cfg.sway);
        addSlider(rig, "Drift", cfg.drift);

        // Dolly: a 0..1 progress keyframed with a strong ease, scaled by the
        // Dolly slider in an expression -> distance stays editable.
        dollySlider = addSlider(rig, "Dolly Progress", 0);
        SSEase.keyframes(dollySlider.property(1), [0, comp.duration], [0, 1], 70);

        pos = rig.property("ADBE Transform Group").property("ADBE Position");
        pos.expression =
            "// Camera Rig: eased dolly on z + slow figure-8 sway\n" +
            "var p = effect(\"Dolly Progress\")(1);\n" +
            "var d = effect(\"Dolly\")(1);\n" +
            "var s = effect(\"Sway\")(1);\n" +
            "value + [Math.sin(time * 0.45) * s, Math.sin(time * 0.9 + 1.3) * s * 0.4, p * d];";

        cam = comp.layers.addCamera("Camera", [cx, cy]);
        cam.autoOrient = AutoOrientType.NO_AUTO_ORIENT;
        cam.property("ADBE Camera Options Group").property("ADBE Camera Zoom").setValue(cfg.zoom);
        cam.property("ADBE Transform Group").property("ADBE Position").setValue([cx, cy, -cfg.zoom]);
        // Plain .parent = keeps the world transform (no jump), so the camera
        // ends up at [anchor, anchor, -zoom] in rig space.
        cam.parent = rig;
        rig.moveToBeginning();
        return { rig: rig, camera: cam };
    }

    /*  Extend a layer whose source is shorter than the comp (renders are
     *  8-15 s, depth-layer exports can be shorter than the shot).
     *  mode: "freeze"   hold the last frame
     *        "loop"     t mod D
     *        "pingpong" forwards then backwards (seamless for any footage)
     *  Uses Time Remapping driven by an expression, so the artist can swap the
     *  mode later by editing one line. Returns false if nothing was needed. */
    function freezeTail(layer, compDur, mode) {
        var src = layer.source, fd, lastT, body;
        if (!src || !src.duration || layer.outPoint >= compDur - 0.001) { return false; }
        fd = src.frameDuration || (1 / 30);
        lastT = (src.duration - fd).toFixed(4);
        if (mode === "loop") {
            body = "var D = " + src.duration.toFixed(4) + ";\n" +
                "var t = time - thisLayer.startTime;\n" +
                "Math.min(t % D, " + lastT + ");";
        } else if (mode === "pingpong") {
            body = "var D = " + lastT + ";\n" +
                "var t = (time - thisLayer.startTime) % (2 * D);\n" +
                "(t < D) ? t : 2 * D - t;";
        } else {
            body = "Math.min(time - thisLayer.startTime, " + lastT + ");";
        }
        layer.timeRemapEnabled = true;
        layer.property("ADBE Time Remapping").expression =
            "// tail: " + (mode || "freeze") + " (source shorter than shot)\n" + body;
        layer.outPoint = compDur;
        return true;
    }

    /*  Place a footage item in 3D at manifest depth.
     *  cfg: { zoom, zFar, zNear, overscan, drift } ; opts: { name, depth, seed, startTime, tail } */
    function placeLayerAtDepth(comp, item, opts, cfg) {
        var layer, z, s, fit, tr, pos;
        layer = comp.layers.add(item);
        layer.name = opts.name;
        layer.threeDLayer = true;
        layer.startTime = opts.startTime || 0;

        z = depthToZ(opts.depth, cfg);
        // If the render size differs from the comp, first "cover-fit" it.
        fit = Math.max(comp.width / item.width, comp.height / item.height);
        s = scaleForZ(z, cfg.zoom, cfg.overscan) * fit;

        tr = layer.property("ADBE Transform Group");
        tr.property("ADBE Scale").setValue([s, s, s]);
        pos = tr.property("ADBE Position");
        pos.setValue([comp.width / 2, comp.height / 2, z]);

        // Expression-driven drift: nearer layers (higher depth) sway a little
        // more on their own, on top of the true camera parallax. Seeded per
        // layer so it is deterministic and not in lock-step.
        pos.expression =
            "// SS parallax drift (depth " + opts.depth + ")\n" +
            "var rig = thisComp.layer(\"Camera Rig\");\n" +
            "var amp = rig.effect(\"Drift\")(1) * " + opts.depth.toFixed(3) + ";\n" +
            "var seed = " + (opts.seed || 0) + ";\n" +
            "var f = 0.12 + 0.08 * " + opts.depth.toFixed(3) + ";\n" +
            "value + [Math.sin(time * f * 6.2832 + seed) * amp, Math.cos(time * f * 4.1 + seed * 1.7) * amp * 0.35, 0];";

        freezeTail(layer, comp.duration, opts.tail);
        layer.comment = "depth=" + opts.depth + " z=" + Math.round(z) + " scale=" + s.toFixed(1) + "%";
        return layer;
    }

    return {
        depthToZ: depthToZ,
        scaleForZ: scaleForZ,
        buildCameraRig: buildCameraRig,
        placeLayerAtDepth: placeLayerAtDepth,
        freezeTail: freezeTail,
        addSlider: addSlider
    };
}());
