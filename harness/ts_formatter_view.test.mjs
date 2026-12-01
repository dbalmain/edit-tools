// The tree checker's choice of view, which must be `gen_trees.py`'s: from the
// manifest, with a formatted language's package required.
//
//     node --test harness/ts_formatter_view.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatterViewFor, highlightOnly } from "./ts_formatter_view.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Runs the real checker over the JSON corpus with only `packages/json.json`
// unreadable. JSON has no projection, so both views are the same bytes and
// only the view decision can make this fail.
function checkJsonWithout(suffix) {
  const hook = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const read = fs.readFileSync;
    fs.readFileSync = function (path, ...rest) {
      if (String(path).endsWith(${JSON.stringify(suffix)})) {
        const err = new Error("hidden by the test");
        err.code = "ENOENT";
        throw err;
      }
      return read.call(this, path, ...rest);
    };
    syncBuiltinESMExports();
  `;
  return spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(hook)}`,
      join(ROOT, "harness", "ts_check_trees.mjs"),
      join(ROOT, "web", "data", "blobs", "json.blob.json"),
      "json",
    ],
    { encoding: "utf8" },
  );
}

test("the checker fails when a formatted language's package is missing", () => {
  const result = checkJsonWithout("/packages/json.json");
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /json is formatted, so its package is required/);
});

test("control: the same run with nothing hidden passes", () => {
  // Also proves the hook is inert when it matches nothing.
  const result = checkJsonWithout("/packages/no-such-language.json");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /3\/3 byte-identical/);
});

function scratch(t, manifest, pkg) {
  const dir = mkdtempSync(join(tmpdir(), "formatter-view-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const languages = join(dir, "languages");
  const packages = join(dir, "packages");
  mkdirSync(languages);
  mkdirSync(packages);
  if (manifest !== null) writeFileSync(join(languages, "toy.toml"), manifest);
  if (pkg !== null) writeFileSync(join(packages, "toy.json"), JSON.stringify(pkg));
  return { languages, packages };
}

const HIGHLIGHT_ONLY = 'name = "toy"\nhighlight_only = true\nhighlight_only_reason = "no formatter"\n';
const FORMATTED = 'name = "toy"\nwidths = [80]\n';
const doc = { source: "x", root: { type: "file", start: 0, end: 1, children: [] } };

test("a highlight-only language uses the parse with no package", (t) => {
  const view = formatterViewFor("toy", scratch(t, HIGHLIGHT_ONLY, null));
  assert.equal(view(doc), doc);
});

test("a highlight-only language ignores a package's source_partitions", (t) => {
  // gen_trees never reads the package of a highlight-only language.
  const view = formatterViewFor(
    "toy",
    scratch(t, HIGHLIGHT_ONLY, { source_partitions: [{ kinds: ["p"] }] }),
  );
  assert.equal(view(doc), doc);
});

test("a formatted language without source_partitions uses the parse", (t) => {
  const view = formatterViewFor("toy", scratch(t, FORMATTED, { indent: 2 }));
  assert.equal(view(doc), doc);
});

test("a formatted language without a package is refused", (t) => {
  assert.throws(
    () => formatterViewFor("toy", scratch(t, FORMATTED, null)),
    /toy is formatted, so its package is required/,
  );
});

test("a language without a manifest is refused", (t) => {
  assert.throws(
    () => formatterViewFor("toy", scratch(t, null, { indent: 2 })),
    /toy manifest: no such file/,
  );
});

test("highlight_only is read from the top-level keys only", () => {
  assert.equal(highlightOnly('name = "x"\n'), false);
  assert.equal(highlightOnly("highlight_only = true # why\n"), true);
  assert.equal(highlightOnly("highlight_only = false\n"), false);
  assert.equal(highlightOnly('name = "x"\n\n[incomparable]\nhighlight_only = true\n'), false);
  assert.throws(() => highlightOnly('highlight_only = "yes"\n'), /must be a boolean/);
  assert.throws(
    () => highlightOnly("highlight_only = true\nhighlight_only = false\n"),
    /set twice/,
  );
});
