/*  json.jsx -- strict JSON parser + tiny stringifier for ExtendScript (ES3).
 *
 *  Older After Effects builds (pre-CC 2015-ish ExtendScript) have no JSON
 *  global, and eval()-ing a file is a code-injection risk, so this is a small
 *  recursive-descent parser instead. It follows the JSON grammar exactly:
 *
 *    value  := object | array | string | number | true | false | null
 *    object := '{' ( string ':' value ( ',' string ':' value )* )? '}'
 *    array  := '[' ( value ( ',' value )* )? ']'
 *
 *  Everything lives on the SSJSON namespace object so it can never collide with
 *  a native JSON object in newer hosts.
 *
 *  Usage:  var data = SSJSON.parse(text);   // throws Error("JSON: ... at N")
 *          var txt  = SSJSON.stringify(obj); // debug helper, compact output
 */
var SSJSON = (function () {
    var src, pos;

    function fail(msg) {
        throw new Error("JSON: " + msg + " at char " + pos);
    }

    function isWs(c) {
        return c === " " || c === "\t" || c === "\n" || c === "\r";
    }

    function skipWs() {
        while (pos < src.length && isWs(src.charAt(pos))) { pos++; }
    }

    function expect(ch) {
        if (src.charAt(pos) !== ch) { fail("expected '" + ch + "' got '" + src.charAt(pos) + "'"); }
        pos++;
    }

    function parseString() {
        var out = "", c, hex;
        expect('"');
        while (pos < src.length) {
            c = src.charAt(pos++);
            if (c === '"') { return out; }
            if (c === "\\") {
                c = src.charAt(pos++);
                if (c === '"' || c === "\\" || c === "/") { out += c; }
                else if (c === "b") { out += "\b"; }
                else if (c === "f") { out += "\f"; }
                else if (c === "n") { out += "\n"; }
                else if (c === "r") { out += "\r"; }
                else if (c === "t") { out += "\t"; }
                else if (c === "u") {
                    hex = src.substr(pos, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) { fail("bad \\u escape"); }
                    out += String.fromCharCode(parseInt(hex, 16));
                    pos += 4;
                } else { fail("bad escape \\" + c); }
            } else {
                out += c;
            }
        }
        fail("unterminated string");
    }

    function parseNumber() {
        var m = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+\-]?[0-9]+)?/.exec(src.substr(pos, 64));
        if (!m) { fail("bad number"); }
        pos += m[0].length;
        return parseFloat(m[0]);
    }

    function parseWord(word, val) {
        if (src.substr(pos, word.length) !== word) { fail("unexpected token"); }
        pos += word.length;
        return val;
    }

    function parseArray() {
        var arr = [];
        expect("[");
        skipWs();
        if (src.charAt(pos) === "]") { pos++; return arr; }
        while (true) {
            arr.push(parseValue());
            skipWs();
            if (src.charAt(pos) === ",") { pos++; continue; }
            expect("]");
            return arr;
        }
    }

    function parseObject() {
        var obj = {}, key;
        expect("{");
        skipWs();
        if (src.charAt(pos) === "}") { pos++; return obj; }
        while (true) {
            skipWs();
            key = parseString();
            skipWs();
            expect(":");
            obj[key] = parseValue();
            skipWs();
            if (src.charAt(pos) === ",") { pos++; continue; }
            expect("}");
            return obj;
        }
    }

    function parseValue() {
        var c;
        skipWs();
        c = src.charAt(pos);
        if (c === "{") { return parseObject(); }
        if (c === "[") { return parseArray(); }
        if (c === '"') { return parseString(); }
        if (c === "t") { return parseWord("true", true); }
        if (c === "f") { return parseWord("false", false); }
        if (c === "n") { return parseWord("null", null); }
        if (c === "-" || (c >= "0" && c <= "9")) { return parseNumber(); }
        fail("unexpected '" + c + "'");
    }

    function parse(text) {
        var result;
        src = String(text);
        pos = 0;
        // strip UTF-8 BOM if the file was saved with one
        if (src.charCodeAt(0) === 0xFEFF) { pos = 1; }
        result = parseValue();
        skipWs();
        if (pos < src.length) { fail("trailing characters"); }
        return result;
    }

    function quote(s) {
        return '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
            .replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
    }

    function stringify(v) {
        var i, parts, k;
        if (v === null || v === undefined) { return "null"; }
        if (typeof v === "number") { return isFinite(v) ? String(v) : "null"; }
        if (typeof v === "boolean") { return v ? "true" : "false"; }
        if (typeof v === "string") { return quote(v); }
        if (v instanceof Array) {
            parts = [];
            for (i = 0; i < v.length; i++) { parts.push(stringify(v[i])); }
            return "[" + parts.join(",") + "]";
        }
        parts = [];
        for (k in v) {
            if (v.hasOwnProperty(k)) { parts.push(quote(k) + ":" + stringify(v[k])); }
        }
        return "{" + parts.join(",") + "}";
    }

    function readFile(path) {
        var f = (path instanceof File) ? path : new File(path), txt;
        if (!f.exists) { throw new Error("File not found: " + f.fsName); }
        f.encoding = "UTF-8";
        if (!f.open("r")) { throw new Error("Cannot open: " + f.fsName); }
        txt = f.read();
        f.close();
        return parse(txt);
    }

    return { parse: parse, stringify: stringify, readFile: readFile };
}());
