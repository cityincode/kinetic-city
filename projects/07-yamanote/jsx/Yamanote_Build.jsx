// Yamanote_Build.jsx: KINETIC CITY 07 / YAMANOTE, the After Effects bridge.
// Builds a 1080 x 1920, 30 fps, 15 s comp "YAMANOTE_tower" from data/ae-export.json
// (made by `npm run ae:export`): plinth with the real map of the loop, the lattice core, the
// spiral ramp (behind and in front of the core), the glass spine, 30 cut-away station rooms,
// a day clock, the trains-on-the-loop strip and train dots that run on the ramp lanes.
//
// The export holds geometry and AGGREGATE train counts per 5 minutes only, never the per-train
// timetable, so the dots are a model: each lane has a fixed number of evenly spaced slots that
// circulate at the real lap time, and a slider keyed from the 5-minute counts decides how many
// of them are lit (in a fixed shuffled order). Everything after the build is yours to finish.
//
// Run: File > Scripts > Run Script File... and pick this file (AE 2020 or later; pointOnPath
// needs AE CC 2018 or later). It looks for ../data/ae-export.json next to this jsx and asks for
// the file if it is not there. Fonts: JetBrains Mono and Noto Sans JP if installed, otherwise
// AE substitutes and you can swap them in the Character panel.
//
// Written without access to After Effects: plain ExtendScript (ES3), no JSON object, no
// Array.forEach, linear keys only.

(function () {
  // ------------------------------------------------------------------ read the export
  function readText(f) {
    f.encoding = "UTF-8";
    if (!f.open("r")) throw new Error("cannot open " + f.fsName);
    var s = f.read();
    f.close();
    return s;
  }
  var here = new File($.fileName).parent;
  var file = new File(here.parent.fsName + "/data/ae-export.json");
  if (!file.exists) file = File.openDialog("Select data/ae-export.json (npm run ae:export)", "JSON:*.json");
  if (!file) return;
  var D;
  try {
    // the export is our own file, written by scripts/export-ae.mjs: plain JSON, read with eval
    // because ExtendScript has no JSON object
    D = eval("(" + readText(file) + ")");
  } catch (e) {
    alert("Could not read " + file.fsName + "\n" + e.toString());
    return;
  }

  // ------------------------------------------------------------------ helpers
  function rgb(hex) {
    return [parseInt(hex.substr(1, 2), 16) / 255, parseInt(hex.substr(3, 2), 16) / 255, parseInt(hex.substr(5, 2), 16) / 255];
  }
  function mix(a, b, t) {
    var A = rgb(a), B = rgb(b);
    return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
  }
  var C = D.palette;
  var COL = {
    night: rgb(C.night), paper: rgb(C.paper), storm: rgb(C.storm), cyan: rgb(C.cyan), cyanLo: rgb(C.cyan_lo),
    magenta: rgb(C.magenta), violet: rgb(C.violet), stormHi: rgb(C.storm_hi), nightHi: rgb(C.night_hi),
    deck: mix(C.night, C.storm, 0.2), deckBack: mix(C.night, C.storm, 0.13), lane: mix(C.night, C.storm_hi, 0.55),
    edge: mix(C.night, C.paper, 0.55), lattice: mix(C.night, C.storm, 0.6), roomFloor: mix(C.night, C.storm, 0.16),
    roomWall: mix(C.night_lo, C.storm, 0.12), roomEdge: mix(C.night, C.paper, 0.62), dim: mix(C.night, C.paper, 0.7),
    outer: mix(C.paper, C.cyan, 0.18)
  };
  var FPS = D.comp.fps;

  function shapeLayer(comp, name) {
    var L = comp.layers.addShape();
    L.name = name;
    L.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([0, 0]);
    L.property("ADBE Transform Group").property("ADBE Position").setValue([0, 0]);
    return L;
  }
  function root(L) { return L.property("ADBE Root Vectors Group"); }
  function vec(group) { return group.property("ADBE Vectors Group"); }
  function addGroup(contents, name) {
    var g = contents.addProperty("ADBE Vector Group");
    g.name = name;
    return g;
  }
  function addPath(c, pts, closed, name) {
    var it = c.addProperty("ADBE Vector Shape - Group");
    if (name) it.name = name;
    var sh = new Shape();
    sh.vertices = pts;
    sh.closed = closed;
    it.property("ADBE Vector Shape").setValue(sh);
    return it;
  }
  function addEllipse(c, p, s) {
    var it = c.addProperty("ADBE Vector Shape - Ellipse");
    it.property("ADBE Vector Ellipse Position").setValue(p);
    it.property("ADBE Vector Ellipse Size").setValue(s);
  }
  function addFill(c, col, opacity) {
    var f = c.addProperty("ADBE Vector Graphic - Fill");
    f.property("ADBE Vector Fill Color").setValue(col);
    f.property("ADBE Vector Fill Opacity").setValue(opacity === undefined ? 100 : opacity);
  }
  function addStroke(c, col, w, opacity) {
    var s = c.addProperty("ADBE Vector Graphic - Stroke");
    s.property("ADBE Vector Stroke Color").setValue(col);
    s.property("ADBE Vector Stroke Width").setValue(w);
    s.property("ADBE Vector Stroke Opacity").setValue(opacity === undefined ? 100 : opacity);
    s.property("ADBE Vector Stroke Line Cap").setValue(2);
    s.property("ADBE Vector Stroke Line Join").setValue(2);
  }
  // one group holding many paths, one fill and/or stroke
  function pathsGroup(contents, name, list, closed, fill, stroke, strokeW) {
    var g = addGroup(contents, name);
    for (var i = 0; i < list.length; i++) addPath(vec(g), list[i], closed);
    if (fill) addFill(vec(g), fill);
    if (stroke) addStroke(vec(g), stroke, strokeW);
    return g;
  }
  function textLayer(comp, name, str, size, col, font, x, y, justify) {
    var L = comp.layers.addText(str);
    L.name = name;
    var prop = L.property("ADBE Text Properties").property("ADBE Text Document");
    var td = prop.value;
    try { td.resetCharStyle(); } catch (e0) {}
    td.fontSize = size;
    td.fillColor = col;
    td.applyFill = true;
    td.applyStroke = false;
    try { td.font = font; } catch (e1) {}
    try { td.tracking = 80; } catch (e2) {}
    if (justify === "right") td.justification = ParagraphJustification.RIGHT_JUSTIFY;
    prop.setValue(td);
    L.property("ADBE Transform Group").property("ADBE Position").setValue([x, y]);
    return L;
  }
  function opacityOf(L) { return L.property("ADBE Transform Group").property("ADBE Opacity"); }
  function slider(layer, name, value) {
    var e = layer.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
    e.name = name;
    e.property(1).setValue(value);
    return e.property(1);
  }
  // comp time (s) of a minute of the service day, the same linear clock as the video
  function timeOfMinute(m) {
    var k = D.clock;
    return (k.f0 + ((m - k.minuteStart) / (k.minuteEnd - k.minuteStart)) * (k.f1 - k.f0)) / FPS;
  }

  app.beginUndoGroup("Build KINETIC CITY Yamanote tower");
  var comp = app.project.items.addComp("YAMANOTE_tower", D.comp.width, D.comp.height, 1, D.comp.seconds, FPS);
  comp.bgColor = COL.night;
  try {
    comp.markerProperty.setValueAtTime(timeOfMinute(D.peak.minute), new MarkerValue("peak " + D.peak.count + " trains"));
  } catch (e0) {}

  // ------------------------------------------------------------------ CONTROL: counts and lap time
  var ctl = comp.layers.addNull(D.comp.seconds);
  ctl.name = "CONTROL";
  ctl.enabled = false;
  var lap = slider(ctl, "lap seconds", D.dots.lapSeconds);
  var counts = { inner: slider(ctl, "inner trains", 0), outer: slider(ctl, "outer trains", 0) };
  var times = [];
  for (var b = 0; b < D.buckets.total.length; b++) times.push(timeOfMinute(D.buckets.start + b * D.buckets.minutes));
  counts.inner.setValuesAtTimes(times, D.buckets.inner);
  counts.outer.setValuesAtTimes(times, D.buckets.outer);

  // ------------------------------------------------------------------ plinth and map
  var Lp = shapeLayer(comp, "PLINTH + map");
  pathsGroup(root(Lp), "map", [D.map], true, null, COL.dim, 1.1);
  pathsGroup(root(Lp), "plinth", [D.plinth], true, COL.nightHi, COL.storm, 0.8);

  // ------------------------------------------------------------------ rooms, spiral, core
  function roomLayer(st) {
    var L = shapeLayer(comp, "ROOM " + st.code + " " + st.en);
    var g = root(L);
    // order inside a shape layer: first group is drawn on top
    pathsGroup(g, "cut outline", st.frontWalls.concat([st.ceiling]), true, null, COL.roomEdge, 0.8);
    pathsGroup(g, "back walls", st.backWalls, true, COL.roomWall, COL.roomEdge, 0.7);
    pathsGroup(g, "floor", [st.floor], true, COL.roomFloor, null, 0);
    return L;
  }
  function spiralLayer(side) {
    var L = shapeLayer(comp, "SPIRAL " + side);
    var g = root(L);
    pathsGroup(g, "outer lane", D.spiral.lanes.outer[side], false, null, COL.lane, 0.8);
    pathsGroup(g, "inner lane", D.spiral.lanes.inner[side], false, null, COL.lane, 0.8);
    pathsGroup(g, "outer edge", D.spiral.edge[side], false, null, COL.edge, 0.9);
    pathsGroup(g, "deck", D.spiral.deck[side], true, side === "back" ? COL.deckBack : COL.deck, null, 0);
    return L;
  }
  var i;
  for (i = 0; i < D.stations.length; i++) if (D.stations[i].side === "back") roomLayer(D.stations[i]);
  spiralLayer("back");
  var Lc = shapeLayer(comp, "CORE lattice");
  pathsGroup(root(Lc), "lattice", D.core, false, null, COL.lattice, 0.8);
  var Ls = shapeLayer(comp, "SPINE (Yurakucho to Tokyo)");
  pathsGroup(root(Ls), "spine", D.spine, false, null, COL.cyanLo, 2);
  spiralLayer("front");
  for (i = 0; i < D.stations.length; i++) if (D.stations[i].side === "front") roomLayer(D.stations[i]);

  // ------------------------------------------------------------------ guide paths for the dots
  var guides = {};
  var dirs = ["inner", "outer"];
  for (var d = 0; d < 2; d++) {
    var G = shapeLayer(comp, "GUIDE " + dirs[d] + " lane");
    var gg = addGroup(root(G), "lane");
    addPath(vec(gg), D.spiral.guide[dirs[d]], false, "lane path");
    addStroke(vec(gg), COL.lane, 0.5, 0);
    G.guideLayer = true;
    guides[dirs[d]] = G;
  }

  // ------------------------------------------------------------------ train dots (modelled)
  // slot k of N sits at k/N along its lane and moves one lane length per lap; the inner loop
  // climbs (foot to crown), the outer loop descends. Opacity: lit while the 5-minute count for
  // its direction exceeds the slot's rank, with a soft one-train fade.
  var N = D.dots.slots;
  for (d = 0; d < 2; d++) {
    var dir = dirs[d];
    for (var k = 0; k < N; k++) {
      var hero = dir === "inner" && k === 0;
      var rank = hero ? 0 : D.dots.ranks[k];
      var Ld = shapeLayer(comp, (hero ? "TRAIN hero (magenta) " : "TRAIN " + dir + " ") + (k < 9 ? "0" : "") + (k + 1));
      var gd = addGroup(root(Ld), "capsule");
      addEllipse(vec(gd), [0, 0], hero ? [11, 11] : [8, 8]);
      addFill(vec(gd), hero ? COL.magenta : dir === "inner" ? COL.cyan : COL.outer);
      var climb = dir === "inner" ? "u" : "1 - u";
      Ld.property("ADBE Transform Group").property("ADBE Position").expression =
        "var G = thisComp.layer(\"GUIDE " + dir + " lane\");\n" +
        "var lap = thisComp.layer(\"CONTROL\").effect(\"lap seconds\")(1);\n" +
        "var u = (" + k + " / " + N + " + time / Math.max(0.01, lap)) % 1;\n" +
        "G.toComp(G.content(\"lane\").content(\"lane path\").path.pointOnPath(" + climb + ", time));";
      opacityOf(Ld).expression =
        "var c = thisComp.layer(\"CONTROL\").effect(\"" + dir + " trains\")(1);\n" +
        "clamp((c - " + rank + ") * 100, 0, 100);";
    }
  }

  // ------------------------------------------------------------------ station labels
  for (i = 0; i < D.stations.length; i++) {
    var st = D.stations[i];
    var tx = st.label[0] + 6, ty = st.label[1] - 10;
    var Lj = textLayer(comp, "LABEL " + st.code + " ja", st.ja, 15, COL.paper, "NotoSansJP-Regular", tx + 36, ty);
    var Le = textLayer(comp, "LABEL " + st.code, st.code, 10, COL.stormHi, "JetBrainsMono-Regular", tx, ty);
    var Lr = textLayer(comp, "LABEL " + st.code + " en", st.en + " " + st.riders, 10.5, COL.dim, "JetBrainsMono-Regular", tx, ty + 13);
    if (st.side === "back") { opacityOf(Lj).setValue(55); opacityOf(Le).setValue(55); opacityOf(Lr).setValue(55); }
  }

  // ------------------------------------------------------------------ day strip: counts every 5 min + cursor
  var x0 = 54, x1 = D.comp.width - 54, y1 = 259, hMax = 46;
  var tot = D.buckets.total, mx = 1;
  for (b = 0; b < tot.length; b++) if (tot[b] > mx) mx = tot[b];
  var bars = [];
  var bw = Math.max(1, (x1 - x0) / tot.length - 1);
  for (b = 0; b < tot.length; b++) {
    if (!tot[b]) continue;
    var bx = x0 + (b / tot.length) * (x1 - x0), bh = (tot[b] / mx) * hMax;
    bars.push([[bx, y1], [bx + bw, y1], [bx + bw, y1 - bh], [bx, y1 - bh]]);
  }
  var Lb = shapeLayer(comp, "DAY STRIP (trains on the loop, 5 min)");
  pathsGroup(root(Lb), "axis", [[[x0, y1 + 0.5], [x1, y1 + 0.5]]], false, null, COL.storm, 0.8);
  pathsGroup(root(Lb), "bars", bars, true, COL.cyan, null, 0);
  var Lk = shapeLayer(comp, "DAY STRIP cursor");
  pathsGroup(root(Lk), "now", [[[0, y1 - hMax - 2], [0, y1 + 6]]], false, null, COL.violet, 1.4);
  var clockExpr =
    "var f0 = " + D.clock.f0 + ", f1 = " + D.clock.f1 + ", m0 = " + D.clock.minuteStart + ", m1 = " + D.clock.minuteEnd + ";\n" +
    "var m = m0 + clamp((time * " + FPS + " - f0) / (f1 - f0), 0, 1) * (m1 - m0);\n";
  Lk.property("ADBE Transform Group").property("ADBE Position").expression =
    clockExpr + "[" + x0 + " + (m - m0) / (m1 - m0) * " + (x1 - x0) + ", 0];";

  // ------------------------------------------------------------------ title, clock, status, credit
  textLayer(comp, "TITLE", "KINETIC CITY · TOKYO", 30, COL.paper, "JetBrainsMono-Bold", 54, 84);
  textLayer(comp, "SUBTITLE ja", "山手線", 25, COL.paper, "NotoSansJP-Medium", 54, 123);
  textLayer(comp, "SUBTITLE", "/ YAMANOTE LINE", 25, COL.paper, "JetBrainsMono-Regular", 136, 123);
  var Lclock = textLayer(comp, "CLOCK (JST)", "04:20", 58, COL.violet, "JetBrainsMono-Light", D.comp.width - 54, 102, "right");
  Lclock.property("ADBE Text Properties").property("ADBE Text Document").expression =
    clockExpr +
    "var h = Math.floor(m / 60) % 24, mm = Math.floor(m % 60);\n" +
    "(h < 10 ? \"0\" : \"\") + h + \":\" + (mm < 10 ? \"0\" : \"\") + mm;";
  var Lstat = textLayer(comp, "STATUS", "TRAINS ON THE LOOP", 11.5, COL.paper, "JetBrainsMono-Regular", D.comp.width - 54, 124, "right");
  Lstat.property("ADBE Text Properties").property("ADBE Text Document").expression =
    "var c = thisComp.layer(\"CONTROL\");\n" +
    "var n = Math.round(c.effect(\"inner trains\")(1) + c.effect(\"outer trains\")(1));\n" +
    "n > 0 ? n + \" TRAINS ON THE LOOP\" : \"LINE STILL\";";
  for (i = 0; i < D.credit.length; i++) {
    var Lcr = textLayer(comp, "CREDIT " + (i + 1), D.credit[i], 11, COL.paper, "JetBrainsMono-Regular", 54, D.comp.height - 64 + i * 17);
    opacityOf(Lcr).setValue(70);
  }
  textLayer(comp, "CHAPTER", "CH. 07 / YAMANOTE", 11, COL.dim, "JetBrainsMono-Regular", 54, D.comp.height - 64 + D.credit.length * 17);

  comp.openInViewer();
  app.endUndoGroup();
})();
