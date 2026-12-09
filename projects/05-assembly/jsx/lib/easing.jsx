/*  easing.jsx -- keyframe helpers (ES3).
 *
 *  After Effects eases a keyframe with KeyframeEase(speed, influence):
 *    speed     = velocity at the key in property units / second (0 = flat tangent)
 *    influence = how far (0.1..100 %) the bezier handle reaches toward the
 *                neighbouring key. 33.3 is AE's "Easy Ease"; 75-90 is a strong
 *                "expo-ish" ease that holds then rushes.
 *
 *  setTemporalEaseAtKey() wants an ARRAY of KeyframeEase objects whose length
 *  depends on the property type:
 *    - spatial props (Position, TwoD_SPATIAL / ThreeD_SPATIAL)  -> 1 entry
 *    - non-spatial multi-dim (Scale, Color, ...)                -> 1 per dimension
 *    - 1-D props (Opacity, Rotation, Offset, Slider...)         -> 1 entry
 *  Passing the wrong length throws, which is the #1 cause of broken ease
 *  scripts -- easeDims() below works it out from propertyValueType.
 */
var SSEase = (function () {

    function easeDims(prop) {
        var t = prop.propertyValueType;
        if (t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL) { return 1; }
        if (t === PropertyValueType.TwoD) { return 2; }
        if (t === PropertyValueType.ThreeD) { return 3; }
        if (t === PropertyValueType.COLOR) { return 4; }
        return 1;
    }

    function makeEaseArray(prop, speed, influence) {
        var n = easeDims(prop), arr = [], i;
        for (i = 0; i < n; i++) { arr.push(new KeyframeEase(speed, influence)); }
        return arr;
    }

    /* Ease one key. inInfl/outInfl in %, speeds default to 0 (smooth stop). */
    function easeKey(prop, keyIndex, inInfl, outInfl, inSpeed, outSpeed) {
        try {
            prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
            prop.setTemporalEaseAtKey(keyIndex,
                makeEaseArray(prop, inSpeed || 0, inInfl),
                makeEaseArray(prop, outSpeed || 0, outInfl));
        } catch (e) {
            // Non-critical: a missing ease should never abort the whole build.
            $.writeln("SSEase.easeKey failed on " + prop.name + ": " + e.toString());
        }
    }

    /* Apply the same ease to every key of a property. */
    function easeAll(prop, influence) {
        var k;
        for (k = 1; k <= prop.numKeys; k++) { easeKey(prop, k, influence, influence); }
    }

    /*  Set keys from parallel arrays and ease them.
     *  times  : [t0, t1, ...]   values : [v0, v1, ...]
     *  influence: number or array (per key). */
    function keyframes(prop, times, values, influence) {
        var i, infl;
        for (i = 0; i < times.length; i++) { prop.setValueAtTime(times[i], values[i]); }
        for (i = 0; i < times.length; i++) {
            infl = (influence instanceof Array) ? influence[i] : influence;
            if (infl === undefined || infl === null) { infl = 33.3; }
            easeKey(prop, prop.nearestKeyIndex(times[i]), infl, infl);
        }
    }

    /* Hold keys (step) -- used for the slam frame where we want a hard cut. */
    function holdKey(prop, keyIndex) {
        prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
    }

    return { easeKey: easeKey, easeAll: easeAll, keyframes: keyframes, holdKey: holdKey, easeDims: easeDims };
}());
