// Context rows that the corpus goldens do not reach.
//
//     node --test harness/highlight_rows.test.mjs
//
// `harness/test_highlight_rows.py` shells out to this, so `./test.sh` runs it.
//
// Each case parses a snippet with the generated parse table under
// `web/data/blobs/` and paints it with the shipped package, then checks the
// scope of one named identifier. Nothing is stubbed: the claim is what the
// real table and the real package do together.
//
// `ancestor` matches any enclosing node, so a row keyed on a field
// declaration also catches every local declared inside that field's
// initializer -- a lambda body, or an anonymous class's method. A preceding
// row keyed on the local declaration takes those back.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseDoc } from "./ts_doc.mjs";

const require = createRequire(import.meta.url);
const { highlight, loadPackage } = require("../runtime-js/highlight.js");
const ROOT = new URL("../", import.meta.url);

const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));

// The scope painted on each occurrence of `name` in `source`, in order.
function scopesOf(language, source, name) {
  const bytes = new TextEncoder().encode(source);
  const tree = parseDoc(read(`web/data/blobs/${language}.blob.json`), language, bytes);
  const packages = new Map([[language, loadPackage(read(`packages/${language}.highlight.json`))]]);
  const spans = highlight(tree, packages);
  const found = [];
  for (let at = source.indexOf(name); at !== -1; at = source.indexOf(name, at + 1)) {
    const start = new TextEncoder().encode(source.slice(0, at)).length;
    const span = spans.find((s) => s.start === start && s.end === start + name.length);
    found.push(span?.scope ?? null);
  }
  return found;
}

test("java: a field is a property", () => {
  assert.deepEqual(scopesOf("java", "class T { int count = 1; }", "count"), ["property"]);
});

test("java: a local in a field initializer's lambda is a variable", () => {
  const source = "class T { Runnable r = () -> { int local = 1; }; }";
  assert.deepEqual(scopesOf("java", source, "local"), ["variable"]);
});

test("java: a local in an anonymous class's method inside a field initializer is a variable", () => {
  const source = "class T { Runnable r = new Runnable() { public void run() { int local = 1; } }; }";
  assert.deepEqual(scopesOf("java", source, "local"), ["variable"]);
});

test("java: an anonymous class's own field inside a field initializer is a property", () => {
  const source = "class T { Object o = new Object() { int count; }; }";
  assert.deepEqual(scopesOf("java", source, "count"), ["property"]);
});

test("java: a local in an interface constant's lambda is a variable", () => {
  const source = "interface I { Runnable R = () -> { int local = 1; }; }";
  assert.deepEqual(scopesOf("java", source, "local"), ["variable"]);
});

test("csharp: a field is a property", () => {
  assert.deepEqual(scopesOf("csharp", "class C { int count = 1; }", "count"), ["property"]);
});

test("csharp: a local in a field initializer's lambda is a variable at its declaration and use", () => {
  const source = "class C { System.Func<int> f = () => { int local = 1; return local; }; }";
  assert.deepEqual(scopesOf("csharp", source, "local"), ["variable", "variable"]);
});

// Round 2: a local need not sit in a local declaration statement. Each case
// checks the declaration and its uses, inside a field initializer's lambda.
test("csharp: a for-initializer local in a field initializer's lambda is a variable", () => {
  const source = "class C { System.Func<int> f = () => { for (int index = 0; index < 3; index++) {} return 0; }; }";
  assert.deepEqual(scopesOf("csharp", source, "index"), ["variable", "variable", "variable"]);
});

test("csharp: a using-resource local in a field initializer's lambda is a variable", () => {
  const source = "class C { System.Action f = () => { using (var stream = Open()) { stream.Close(); } }; }";
  assert.deepEqual(scopesOf("csharp", source, "stream"), ["variable", "variable"]);
});

test("csharp: a fixed-statement local in a field initializer's lambda is a variable", () => {
  const source = "class C { System.Action f = () => { unsafe { fixed (int* ptr = arr) { ptr[0] = 1; } } }; }";
  assert.deepEqual(scopesOf("csharp", source, "ptr"), ["variable", "variable"]);
});

test("java: a for-initializer local in a field initializer's lambda is a variable", () => {
  const source = "class T { Runnable r = () -> { for (int index = 0; index < 3; index++) {} }; }";
  assert.deepEqual(scopesOf("java", source, "index"), ["variable", "variable", "variable"]);
});

test("java: a try-with-resources local in a field initializer's lambda is a variable", () => {
  const source = "class T { Runnable r = () -> { try (var stream = open()) { stream.close(); } catch (Exception e) {} }; }";
  assert.deepEqual(scopesOf("java", source, "stream"), ["variable", "variable"]);
});
