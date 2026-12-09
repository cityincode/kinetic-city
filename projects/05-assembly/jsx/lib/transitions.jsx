/*  transitions.jsx -- transitions applied to the INCOMING layer (ES3).
 *  Requires: easing.jsx (SSEase)
 *
 *  Convention: the incoming chapter layer sits ABOVE the outgoing one and
 *  starts `dur` seconds before the outgoing one ends. Each transition reveals
 *  the incoming layer over [t, t + dur]; outside that window it is fully on.
 *
 *  Effect params are fetched by index (property(1) = Transition Completion on
 *  both Linear Wipe and Venetian Blinds) because indices are stable across AE
 *  languages while display names are localised.
 */
var SSTransitions = (function () {

    /* Seeded LCG (Numerical Recipes constants). Exact in doubles: the largest
       intermediate, 4294967295 * 1664525, is < 2^53. Deterministic shards. */
    function makeRng(seed) {
        var s = (seed >>> 0) || 1;
        return function () {
            s = (s * 1664525 + 1013904223) % 4294967296;
            return s / 4294967296;
        };
    }

    function addEffect(layer, matchName, displayName) {
        var fx = layer.property("ADBE Effect Parade").addProperty(matchName);
        if (displayName) { fx.name = displayName; }
        return fx;
    }

    /* Linear Wipe: completion 100 % (hidden) -> 0 % (fully visible). */
    function linearWipe(layer, t, dur, p) {
        var fx;
        p = p || {};
        fx = addEffect(layer, "ADBE Linear Wipe", "SS Cross-Wipe");
        fx.property(2).setValue(p.angle !== undefined ? p.angle : 90);   // Wipe Angle
        fx.property(3).setValue(p.feather !== undefined ? p.feather : 120); // Feather (px)
        SSEase.keyframes(fx.property(1), [t, t + dur], [100, 0], [10, 80]);
        return fx;
    }

    /* Venetian Blinds: same completion logic, plus slat direction and width. */
    function venetianBlinds(layer, t, dur, p) {
        var fx;
        p = p || {};
        fx = addEffect(layer, "ADBE Venetian Blinds", "SS Blinds");
        fx.property(2).setValue(p.direction !== undefined ? p.direction : 0);  // Direction (deg)
        fx.property(3).setValue(p.width !== undefined ? p.width : 60);         // Width (px)
        fx.property(4).setValue(p.feather !== undefined ? p.feather : 0);
        SSEase.keyframes(fx.property(1), [t, t + dur], [100, 0], [20, 75]);
        return fx;
    }

    function fade(layer, t, dur) {
        var op = layer.property("ADBE Transform Group").property("ADBE Opacity");
        SSEase.keyframes(op, [t, t + dur], [0, 100], 50);
    }

    /* point on the rectangle perimeter, parameter u in [0, 2(w+h)) clockwise from top-left */
    function perimeterPoint(u, w, h) {
        if (u < w) { return [u, 0]; }
        u -= w;
        if (u < h) { return [w, u]; }
        u -= h;
        if (u < w) { return [w - u, h]; }
        u -= w;
        return [0, h - u];
    }

    function makeShape(pts) {
        var s = new Shape();
        s.vertices = pts;
        s.closed = true;
        return s;
    }

    /*  SHARD transition: the incoming frame is cut into a triangle fan around a
     *  jittered apex. Because the four corners are always among the perimeter
     *  points, each triangle's outer edge lies on one side of the frame, so the
     *  fan tiles the rectangle exactly (no gaps) once every shard has landed.
     *  Each shard is a mask (mode Add) whose path is keyframed from "small and
     *  thrown outward" to its true position, with staggered start times.
     *  p: { count (6..20), seed, throwDist, stagger (0..1 of dur) } */
    function shard(layer, t, dur, p) {
        var w = layer.width, h = layer.height, rnd, per, us, i, j, apex, a, b, c, cx, cy,
            n, k0, k1, landed, start, masks, mask, dx, dy, len, thrown, ang, ca, sa,
            tri, x, y, sc, stag;
        p = p || {};
        n = Math.max(4, Math.min(24, p.count || 12));
        rnd = makeRng(p.seed || 7);
        per = 2 * (w + h);
        stag = (p.stagger !== undefined) ? p.stagger : 0.45;

        us = [0, w, w + h, 2 * w + h];                // the four corners
        for (i = 0; i < n - 4; i++) { us.push(rnd() * per); }
        us.sort(function (m1, m2) { return m1 - m2; });

        apex = [w * (0.4 + rnd() * 0.2), h * (0.35 + rnd() * 0.3)];
        masks = layer.property("ADBE Mask Parade");

        for (i = 0; i < us.length; i++) {
            j = (i + 1) % us.length;
            a = apex;
            b = perimeterPoint(us[i], w, h);
            c = (j === 0) ? [0, 0] : perimeterPoint(us[j], w, h); // wrap closes at top-left
            landed = [a, b, c];
            cx = (a[0] + b[0] + c[0]) / 3;
            cy = (a[1] + b[1] + c[1]) / 3;

            // thrown pose: shrink toward centroid, rotate a little, push outward
            dx = cx - w / 2; dy = cy - h / 2;
            len = Math.sqrt(dx * dx + dy * dy) || 1;
            sc = 0.15 + rnd() * 0.2;
            ang = (rnd() - 0.5) * 0.9;            // radians
            ca = Math.cos(ang); sa = Math.sin(ang);
            thrown = [];
            for (k0 = 0; k0 < 3; k0++) {
                x = (landed[k0][0] - cx) * sc;
                y = (landed[k0][1] - cy) * sc;
                thrown.push([
                    cx + x * ca - y * sa + dx / len * (p.throwDist || 420),
                    cy + x * sa + y * ca + dy / len * (p.throwDist || 420)
                ]);
            }

            start = t + dur * stag * rnd();
            k1 = Math.max(start + dur * (1 - stag), start + 0.1);
            if (k1 > t + dur) { k1 = t + dur; }

            // Build each mask completely before adding the next one: adding a
            // property invalidates references to its siblings in ExtendScript.
            mask = masks.addProperty("ADBE Mask Atom");
            mask.name = "Shard " + (i + 1);
            mask.maskMode = MaskMode.ADD;
            mask.property("ADBE Mask Offset").setValue(2);      // expansion hides seams
            tri = mask.property("ADBE Mask Shape");
            tri.setValueAtTime(start, makeShape(thrown));
            tri.setValueAtTime(k1, makeShape(landed));
            SSEase.easeKey(tri, 1, 33, 15);
            SSEase.easeKey(tri, 2, 85, 33);
            // Before its start the shard must be invisible: hold a "thrown"
            // pose with opacity 0 until `start`, then pop to 100.
            mask.property("ADBE Mask Opacity").setValueAtTime(start - 0.001, 0);
            mask.property("ADBE Mask Opacity").setValueAtTime(start + 0.08, 100);
        }
        return us.length;
    }

    /* dispatch by edit.json transition.type */
    function apply(layer, tr) {
        if (!tr || !tr.type || tr.type === "cut" || !(tr.duration > 0)) { return "cut"; }
        var t = layer.inPoint, d = tr.duration, p = tr.params || {};
        if (tr.type === "linear-wipe") { linearWipe(layer, t, d, p); }
        else if (tr.type === "venetian-blinds") { venetianBlinds(layer, t, d, p); }
        else if (tr.type === "shard") { shard(layer, t, d, p); }
        else if (tr.type === "fade") { fade(layer, t, d); }
        else { fade(layer, t, d); return "fade (unknown type " + tr.type + ")"; }
        return tr.type;
    }

    return {
        apply: apply, linearWipe: linearWipe, venetianBlinds: venetianBlinds,
        shard: shard, fade: fade, makeRng: makeRng, perimeterPoint: perimeterPoint
    };
}());
