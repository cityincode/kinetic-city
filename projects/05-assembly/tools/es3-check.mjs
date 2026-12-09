#!/usr/bin/env node
// es3-check.mjs -- "does this ExtendScript even parse?" without After Effects.
//
//   node tools/es3-check.mjs [files...]      (default: every jsx/**/*.jsx)
//
// 1. Preprocessor lines (#include, #target, #targetengine, #includepath, #script)
//    are blanked (line numbers preserved) -- they are ExtendScript-only.
// 2. The rest is parsed by acorn with ecmaVersion 3 and allowReserved "never",
//    so let/const/arrow/template strings/trailing commas/reserved-word property
//    names (obj.default, obj.class) are SYNTAX ERRORS, as in old ExtendScript.
// 3. A token scan flags ES5+ library calls that parse fine but do not exist in
//    ExtendScript: Array forEach/map/filter/reduce/some/every/indexOf,
//    Object.keys/create/..., String trim, Function bind, JSON.*, Date.now.
//    (String.prototype.indexOf IS ES3, so ".indexOf(" is only a warning.)
// 4. Every #include target must exist.
// Exit 1 on any error.
import fs from "node:fs";
import path from "node:path";
import * as acorn from "acorn";
import { PROJECT_DIR } from "./edit-lib.mjs";

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : /\.jsx$/i.test(d.name) ? [path.join(dir, d.name)] : []);
}

const files = process.argv.slice(2).length ? process.argv.slice(2).map((f) => path.resolve(f)) : walk(path.join(PROJECT_DIR, "jsx"));

// method names that do not exist in ExtendScript when called as  x.name(
const BANNED_METHODS = {
  forEach: "Array.forEach (ES5)", map: "Array.map (ES5)", filter: "Array.filter (ES5)",
  reduce: "Array.reduce (ES5)", reduceRight: "Array.reduceRight (ES5)", some: "Array.some (ES5)",
  every: "Array.every (ES5)", find: "Array.find (ES6)", findIndex: "Array.findIndex (ES6)",
  includes: "includes (ES7)", trim: "String.trim (ES5)", bind: "Function.bind (ES5)",
};
// Global.member pairs that do not exist
const BANNED_STATIC = {
  Object: ["keys", "create", "defineProperty", "freeze", "assign", "entries", "values", "getPrototypeOf"],
  JSON: ["parse", "stringify"], Date: ["now"], Array: ["isArray", "from"],
};
const WARN_METHODS = { indexOf: 1, lastIndexOf: 1 };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k); // ES3 on String, missing on Array in ExtendScript

let errors = 0, warnings = 0;
for (const file of files) {
  const rel = path.relative(PROJECT_DIR, file);
  const src = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  const lines = src.split(/\r?\n/);
  const includes = [];
  const stripped = lines.map((l) => {
    const m = /^\s*#(include|includepath|target|targetengine|script|strict|engine)\b\s*(.*)$/.exec(l);
    if (!m) return l;
    if (m[1] === "include") includes.push(m[2].replace(/^["']|["'];?$/g, ""));
    return "";
  }).join("\n");

  let fileErr = 0;
  try {
    const ast = acorn.parse(stripped, { ecmaVersion: 3, allowReserved: "never", sourceType: "script", locations: true });
    // token-level ban list (comments and string contents are not "name" tokens)
    const toks = [...acorn.tokenizer(stripped, { ecmaVersion: 3, allowReserved: "never" })];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], prev = toks[i - 1], next = toks[i + 1], next2 = toks[i + 2];
      if (t.type.label !== "name") continue;
      const isCall = next && next.type.label === "(";
      const afterDot = prev && prev.type.label === ".";
      const where = () => { const { line, column } = acorn.getLineInfo(stripped, t.start); return `${rel}:${line}:${column + 1}`; };
      if (afterDot && isCall && has(BANNED_METHODS, t.value)) { console.log(`  ERROR ${where()}  ${BANNED_METHODS[t.value]}`); fileErr++; }
      if (afterDot && isCall && has(WARN_METHODS, t.value)) { console.log(`  WARN  ${where()}  .${t.value}() -- OK on strings only`); warnings++; }
      if (!afterDot && has(BANNED_STATIC, t.value) && next && next.type.label === "." && next2 && BANNED_STATIC[t.value].includes(next2.value)) {
        console.log(`  ERROR ${where()}  ${t.value}.${next2.value} is not in ExtendScript`); fileErr++;
      }
    }
    void ast;
  } catch (e) {
    console.log(`  ERROR ${rel}:${e.loc ? `${e.loc.line}:${e.loc.column + 1}` : "?"}  ${e.message}`);
    fileErr++;
  }
  for (const inc of includes) {
    const target = path.resolve(path.dirname(file), inc);
    if (!fs.existsSync(target)) { console.log(`  ERROR ${rel}: #include target missing: ${inc}`); fileErr++; }
  }
  errors += fileErr;
  console.log(`${fileErr ? "FAIL" : "ok  "}  ${rel}${includes.length ? `  (${includes.length} #include)` : ""}`);
}
console.log(`\nES3 check: ${files.length} file(s), ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
