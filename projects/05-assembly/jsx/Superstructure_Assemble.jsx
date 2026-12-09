/*  Superstructure_Assemble.jsx
 *  ---------------------------------------------------------------------------
 *  Dockable ScriptUI panel that assembles the SUPERSTRUCTURE promo in After
 *  Effects from the code renders of projects 01-04, driven by data/edit.json.
 *
 *  Run:   File > Scripts > Run Script File...  (floating palette), or copy this
 *         file AND the lib/ folder next to it into
 *         <AE>/Scripts/ScriptUI Panels/  and open it from the Window menu
 *         (dockable panel).
 *
 *  Language: ExtendScript = ECMAScript 3. No let/const/arrow functions, no
 *  Array.forEach/map/indexOf, no String.trim, no native JSON (see lib/json.jsx).
 *  tools/es3-check.mjs parses this file with acorn in ES3 mode.
 *  ---------------------------------------------------------------------------
 */
#target aftereffects
#include "lib/json.jsx"
#include "lib/easing.jsx"
#include "lib/parallax.jsx"
#include "lib/transitions.jsx"
#include "lib/kinetic.jsx"

(function (thisObj) {
    var SCRIPT_NAME = "Superstructure Assemble";
    var SETTINGS_SECTION = "SuperstructureAssemble";
    var EDIT_REL = "projects/05-assembly/data/edit.json";

    /* ------------------------------------------------------------ helpers */

    var logLines = [];
    function log(msg) { logLines.push(msg); $.writeln("[SS] " + msg); }

    function num(v, d) { return (typeof v === "number" && !isNaN(v)) ? v : d; }

    function relFile(root, rel) { return new File(root.fsName + "/" + rel); }

    function guessRoot() {
        var f, up;
        if (app.settings.haveSetting(SETTINGS_SECTION, "root")) {
            f = new Folder(app.settings.getSetting(SETTINGS_SECTION, "root"));
            if (f.exists) { return f; }
        }
        try {
            // <root>/projects/05-assembly/jsx/Superstructure_Assemble.jsx
            up = new File($.fileName).parent.parent.parent.parent;
            if (relFile(up, EDIT_REL).exists) { return up; }
        } catch (e) { /* fall through */ }
        return null;
    }

    function byName(a, b) { return (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0; }

    function getOrMakeBin(name) {
        var i, it;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            if (it instanceof FolderItem && it.name === name) { return it; }
        }
        return app.project.items.addFolder(name);
    }

    /*  Shot start times. First shot starts at 0; every later shot starts
     *  `transition.duration` before the previous one ends (overlap). */
    function computeTimeline(edit) {
        var shots = edit.shots, t = 0, i, s, len, td;
        for (i = 0; i < shots.length; i++) {
            s = shots[i];
            len = num(s.out, 0) - num(s["in"], 0);
            td = (s.transition && s.transition.duration > 0) ? s.transition.duration : 0;
            s._len = len;
            s._start = (i === 0) ? 0 : t - td;
            s._end = s._start + len;
            t = s._end;
        }
        return t;
    }

    /* -------------------------------------------------------- footage I/O */

    function importSequence(folder, fps, bin) {
        var files, io, item;
        files = folder.getFiles(function (f) { return (f instanceof File) && /\.png$/i.test(f.name); });
        if (!files || files.length === 0) { return null; }
        files.sort(byName);
        io = new ImportOptions(files[0]);
        io.sequence = true;
        io.forceAlphabetical = true;   // frame_00000.png ... in name order, gaps ignored
        if (io.canImportAs(ImportAsType.FOOTAGE)) { io.importAs = ImportAsType.FOOTAGE; }
        item = app.project.importFile(io);
        item.parentFolder = bin;
        try {
            item.mainSource.conformFrameRate = fps;
            item.mainSource.alphaMode = AlphaMode.STRAIGHT;
        } catch (e) { log("  interpret warning: " + e.toString()); }
        return item;
    }

    function importMovie(file, bin) {
        var item = app.project.importFile(new ImportOptions(file));
        item.parentFolder = bin;
        return item;
    }

    function addFittedFootage(comp, item, shot) {
        var layer = comp.layers.add(item), fit;
        layer.startTime = -num(shot["in"], 0);
        fit = Math.max(comp.width / item.width, comp.height / item.height) * 100;
        layer.property("ADBE Transform Group").property("ADBE Scale").setValue([fit, fit]);
        SSParallax.freezeTail(layer, comp.duration, shot.tail);
        return layer;
    }

    function addPlaceholder(comp, shot) {
        var solid = comp.layers.addSolid([0.36, 0.48, 0.58], "MISSING " + shot.project, comp.width, comp.height, 1, comp.duration);
        var t = comp.layers.addText("MISSING RENDER: " + shot.project + "\n(re-run the script once it exists)");
        var doc = t.property("ADBE Text Properties").property("ADBE Text Document").value;
        doc.fontSize = 48;
        doc.fillColor = [0.96, 0.95, 0.92];
        doc.justification = ParagraphJustification.CENTER_JUSTIFY;
        t.property("ADBE Text Properties").property("ADBE Text Document").setValue(doc);
        t.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
        return solid;
    }

    /* ------------------------------------------------------ chapter comps */

    function buildChapterComp(shot, edit, root, bins) {
        var C = edit.comp, cam = edit.camera, comp, manifestFile, manifest, mfDir, i, L, folder,
            item, mp4, count = 0, bg;

        comp = app.project.items.addComp("CH" + shot.id + "_" + shot.chapter, C.width, C.height, 1, shot._len, C.fps);
        comp.parentFolder = bins.comps;

        bg = comp.layers.addSolid(SSKinetic.hexToRgb(shot.background || "#F4F1EA"), "BG", C.width, C.height, 1, shot._len);

        if (shot.kind === "card") {
            log("CH" + shot.id + ": end card (" + shot._len + " s)");
            return comp;
        }

        // 1) layered 2.5D build from the manifest
        manifestFile = shot.layers ? relFile(root, shot.layers) : null;
        if (manifestFile && manifestFile.exists) {
            manifest = SSJSON.readFile(manifestFile);
            mfDir = manifestFile.parent;
            // If the source renderer already baked its own camera move into every
            // layer (manifest.camera === "baked"), damp the AE rig so the motion
            // adds a little extra depth instead of doubling the parallax.
            var rigGain = (manifest.camera === "baked") ? num(shot.bakedRigGain, 0.25) : 1;
            if (rigGain !== 1) { log("CH" + shot.id + ": camera baked in source -> rig gain " + rigGain); }
            SSParallax.buildCameraRig(comp, {
                zoom: num(cam.zoom, 2666.67), dolly: num(cam.dolly, 400) * rigGain,
                sway: num(cam.sway, 12) * rigGain, drift: num(cam.drift, 10) * rigGain, duration: shot._len
            });
            // far -> near; manifest is ordered far -> near but sort by depth to be safe
            manifest.layers.sort(function (a, b) { return a.depth - b.depth; });
            for (i = 0; i < manifest.layers.length; i++) {
                L = manifest.layers[i];
                folder = new Folder(mfDir.fsName + "/" + (L.dir || L.name));
                if (!folder.exists) { log("  WARN layer folder missing: " + folder.fsName); continue; }
                item = importSequence(folder, num(manifest.fps, C.fps), bins.footage);
                if (!item) { log("  WARN no PNGs in " + folder.fsName); continue; }
                item.name = shot.project + "_" + L.name;
                SSParallax.placeLayerAtDepth(comp, item, {
                    name: L.name, depth: num(L.depth, 0), seed: 11 + i * 7, startTime: -num(shot["in"], 0), tail: shot.tail
                }, {
                    zoom: num(cam.zoom, 2666.67), zFar: num(cam.zFar, 2400), zNear: num(cam.zNear, -600),
                    overscan: num(cam.overscan, 1.08)
                });
                count++;
            }
            if (count > 0) {
                bg.moveToEnd();
                log("CH" + shot.id + ": " + count + " depth layers + camera rig");
                return comp;
            }
            log("CH" + shot.id + ": manifest had no usable layers, falling back to mp4");
        } else if (shot.layers) {
            log("CH" + shot.id + ": WARN no manifest at " + shot.layers + " -> trying mp4");
        }

        // 2) flat mp4 (chapter 01 always, others as fallback)
        mp4 = shot.footage ? relFile(root, shot.footage) : null;
        if (mp4 && mp4.exists) {
            item = importMovie(mp4, bins.footage);
            addFittedFootage(comp, item, shot);
            log("CH" + shot.id + ": mp4 " + shot.footage);
            return comp;
        }

        // 3) nothing rendered yet -> visible placeholder, keep the edit intact
        addPlaceholder(comp, shot);
        log("CH" + shot.id + ": WARN placeholder (no render found)");
        return comp;
    }

    /* ---------------------------------------------------------- master */

    function addTitles(master, shot, edit) {
        var T = edit.type || {}, ti = shot.title, base = shot._start, i, cap, shotEnd = shot._end, layer, hold;
        if (ti && ti.text) {
            hold = Math.min(num(ti.hold, 3), shotEnd - (base + num(ti.at, 1)) - 1.0 - num(ti.outDur, 0.5));
            layer = SSKinetic.addKineticText(master, ti.text, {
                name: "TITLE " + shot.chapter, start: base + num(ti.at, 1), hold: Math.max(hold, 0.2),
                revealDur: 1.0, outDur: num(ti.outDur, 0.5), font: T.font, fontSize: num(T.titleSize, 150),
                color: ti.color, position: ti.position, rise: 90,
                trackFrom: num(T.trackFrom, 240), trackTo: num(T.trackTo, 30), trackOut: num(T.trackOut, 160)
            });
            if (shot.track) {
                layer.name = "TITLE " + shot.chapter + " (parent me to Track Null)";
                layer.comment = "Hands-on: track CH" + shot.id + " footage, apply to the Track Null, then parent this layer to it.";
            }
            if (ti.sub) {
                SSKinetic.addKineticText(master, ti.sub, {
                    name: "SUB " + shot.chapter, start: base + num(ti.at, 1) + 0.35, hold: Math.max(hold - 0.35, 0.2),
                    revealDur: 0.8, outDur: num(ti.outDur, 0.5), font: T.font, fontSize: num(T.subSize, 44),
                    color: ti.color, position: [ti.position ? ti.position[0] : 960, (ti.position ? ti.position[1] : 500) + 150],
                    rise: 30, trackFrom: 120, trackTo: 10, trackOut: 60
                });
            }
        }
        for (i = 0; shot.captions && i < shot.captions.length; i++) {
            cap = shot.captions[i];
            SSKinetic.addKineticText(master, cap.text, {
                name: "CAP " + shot.id + "." + (i + 1), start: base + num(cap.at, 0),
                hold: Math.max(num(cap.dur, 2) - 0.9, 0.2), revealDur: 0.6, outDur: 0.3,
                font: T.font, fontSize: num(T.captionSize, 30), color: cap.color || (ti && ti.color) || "#F4F1EA",
                position: [120, master.height - 90], justify: "left", rise: 20, trackFrom: 80, trackTo: 40, trackOut: 40
            });
        }
        if (shot.accent) {
            SSKinetic.addAccentSlam(master, {
                name: "Coral Slam " + shot.id, start: base + num(shot.accent.at, 1),
                hold: Math.max(num(ti ? ti.hold : 2, 2) - 0.2, 0.3), color: shot.accent.color,
                width: num(shot.accent.width, 600), height: 22,
                position: [ti && ti.position ? ti.position[0] : 960, (ti && ti.position ? ti.position[1] : 500) + 70]
            });
        }
    }

    function addTrackNull(master, shot) {
        var n = master.layers.addNull(shot._len), mv;
        n.name = "Track Null - " + shot.chapter;
        n.startTime = shot._start;
        n.property("ADBE Transform Group").property("ADBE Position").setValue([master.width / 2, master.height / 2]);
        n.label = 9;
        mv = new MarkerValue("TRACK ME: Tracker > Track Motion on layer CH" + shot.id + ", Edit Target = this null, Apply. Then parent the title.");
        n.property("ADBE Marker").setValueAtTime(shot._start, mv);
        return n;
    }

    function queueRender(master, edit, root) {
        var R = edit.render, rqi, om;
        rqi = app.project.renderQueue.items.add(master);
        try { if (R.renderSettingsTemplate) { rqi.applyTemplate(R.renderSettingsTemplate); } }
        catch (e1) { log("WARN render settings template '" + R.renderSettingsTemplate + "' not found"); }
        om = rqi.outputModule(1);
        try { if (R.outputModuleTemplate) { om.applyTemplate(R.outputModuleTemplate); } }
        catch (e2) { log("WARN output module template '" + R.outputModuleTemplate + "' not found (using default)"); }
        if (R.output) {
            var outFile = relFile(root, R.output);
            if (!outFile.parent.exists) { outFile.parent.create(); }
            om.file = outFile;
        }
        log("Queued render -> " + (R.output || "(default)"));
    }

    function assemble(root, opts) {
        var edit, C, total, bins, master, i, shot, chComp, layer, kind, ink, trackShot = null;
        logLines = [];

        edit = SSJSON.readFile(relFile(root, EDIT_REL));
        if (!edit.shots || !edit.shots.length) { throw new Error("edit.json has no shots"); }
        C = edit.comp;
        total = computeTimeline(edit);
        log("Timeline: " + edit.shots.length + " shots, " + total.toFixed(2) + " s (comp " + C.duration + " s)");

        if (!app.project) { app.newProject(); }
        bins = {
            root: getOrMakeBin("SUPERSTRUCTURE"),
            footage: getOrMakeBin("SS_Footage"),
            comps: getOrMakeBin("SS_Chapters")
        };
        bins.footage.parentFolder = bins.root;
        bins.comps.parentFolder = bins.root;

        master = app.project.items.addComp(C.name || "SS_Master", C.width, C.height, 1, Math.max(num(C.duration, total), total), C.fps);
        master.parentFolder = bins.root;
        ink = master.layers.addSolid(SSKinetic.hexToRgb(C.background || "#111111"), "BG Ink", C.width, C.height, 1, master.duration);

        // pass 1: chapters, in order -> later chapters stack above earlier ones,
        // so every transition is applied to the incoming (upper) layer.
        for (i = 0; i < edit.shots.length; i++) {
            shot = edit.shots[i];
            chComp = buildChapterComp(shot, edit, root, bins);
            layer = master.layers.add(chComp);
            layer.startTime = shot._start;
            layer.name = "CH" + shot.id + " " + shot.chapter;
            kind = SSTransitions.apply(layer, shot.transition);
            log("  @" + shot._start.toFixed(2) + "s  transition: " + kind);
            if (shot.track) { trackShot = shot; }
        }
        ink.moveToEnd();

        // pass 2: typography + accents on top of all footage
        if (opts.titles) {
            for (i = 0; i < edit.shots.length; i++) { addTitles(master, edit.shots[i], edit); }
        }
        if (trackShot) { addTrackNull(master, trackShot); log("Track Null placed on CH" + trackShot.id + " (hands-on tracking needed)"); }

        if (opts.render) { queueRender(master, edit, root); }
        try { master.openInViewer(); } catch (eView) { /* older AE */ }
        return master;
    }

    /* --------------------------------------------------------------- UI */

    function buildUI(host) {
        var win, g, rootTxt, browseBtn, titlesChk, renderChk, runBtn, status, root = guessRoot();

        win = (host instanceof Panel) ? host : new Window("palette", SCRIPT_NAME, undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 6;
        win.margins = 10;

        win.add("statictext", undefined, "Repo root (folder containing projects/):");
        g = win.add("group");
        g.orientation = "row";
        g.alignChildren = ["fill", "center"];
        rootTxt = g.add("edittext", undefined, root ? root.fsName : "");
        rootTxt.characters = 32;
        browseBtn = g.add("button", undefined, "Browse...");
        browseBtn.alignment = ["right", "center"];

        titlesChk = win.add("checkbox", undefined, "Build kinetic titles + accents");
        titlesChk.value = true;
        renderChk = win.add("checkbox", undefined, "Add master to Render Queue (template from edit.json)");
        renderChk.value = false;
        try {
            if (root) { renderChk.value = !!SSJSON.readFile(relFile(root, EDIT_REL)).render.queue; }
        } catch (ePeek) { /* edit.json unreadable: leave unchecked */ }

        runBtn = win.add("button", undefined, "Assemble SUPERSTRUCTURE");
        status = win.add("edittext", undefined, "Ready.", { multiline: true, readonly: true, scrolling: true });
        status.preferredSize = [320, 160];

        browseBtn.onClick = function () {
            var f = Folder.selectDialog("Pick the SUPERSTRUCTURE repo root (contains projects/)");
            if (f) { rootTxt.text = f.fsName; }
        };

        runBtn.onClick = function () {
            var rootFolder = new Folder(rootTxt.text), master;
            if (!rootFolder.exists || !relFile(rootFolder, EDIT_REL).exists) {
                alert("Can't find " + EDIT_REL + " under:\n" + rootTxt.text, SCRIPT_NAME);
                return;
            }
            app.settings.saveSetting(SETTINGS_SECTION, "root", rootFolder.fsName);
            app.beginUndoGroup(SCRIPT_NAME);
            try {
                master = assemble(rootFolder, { titles: titlesChk.value, render: renderChk.value });
                status.text = logLines.join("\n");
                alert("Built '" + master.name + "'.\n\n" + logLines.join("\n"), SCRIPT_NAME);
            } catch (err) {
                status.text = logLines.join("\n") + "\nERROR: " + err.toString() + (err.line ? " (line " + err.line + ")" : "");
                alert("Assembly failed:\n" + err.toString() + (err.line ? "\nline " + err.line : ""), SCRIPT_NAME, true);
            } finally {
                app.endUndoGroup();
            }
        };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        win.layout.layout(true);
        return win;
    }

    var ui = buildUI(thisObj);
    if (ui instanceof Window) { ui.center(); ui.show(); }
}(this));
