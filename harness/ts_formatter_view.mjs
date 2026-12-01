// Which view of a parse `corpus/trees/` froze: the syntax view or the
// formatter view. `harness/gen_trees.py` decides that from the language
// manifest, and the tree checker has to decide it the same way or its
// byte comparison is over a different artifact.
//
// The rule, from `gen_trees.main()` and `formatter_view()`:
//
// * a `highlight_only` manifest has no formatter, so its tree is the parse
//   as-is, whatever `packages/` holds;
// * any other language's package is **required** -- `package_for()` raises
//   on a missing file -- and the parse is projected exactly when the package
//   declares `source_partitions`.
//
// Treating a missing package as "highlight-only" is the mistake this module
// exists to rule out: for a language with no projection (JSON, say) the two
// views are identical, so the comparison passes and the missing input is
// never reported.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { project } from "./prose.mjs";

// `highlight_only` as `manifest.py` reads it. Not a TOML parser: the key is a
// top-level boolean, so it is read from the lines before the first table
// header, where every manifest keeps its top-level keys. Anything other than
// a bare `true` / `false` there is refused rather than guessed at, and
// `test_ts_formatter_view.py` checks this agrees with `manifest.py` on every
// real manifest.
export function highlightOnly(toml, file = "manifest") {
  let found = null;
  for (const line of toml.split(/\r?\n/)) {
    if (/^\[/.test(line)) break;
    const m = /^highlight_only\s*=\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (!m) continue;
    if (found !== null) throw new Error(`${file}: \`highlight_only\` is set twice`);
    if (m[1] !== "true" && m[1] !== "false") {
      throw new Error(`${file}: \`highlight_only\` must be a boolean, got ${m[1]}`);
    }
    found = m[1] === "true";
  }
  return found ?? false;
}

function readOrExplain(path, what) {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`${what}: no such file ${path}`);
    throw err;
  }
}

// Returns `doc => view`. Throws when the language has no manifest, or is
// formatted and has no package, because then there is no way to know what
// the frozen tree holds.
export function formatterViewFor(language, { languages, packages }) {
  const manifestPath = join(languages, `${language}.toml`);
  if (highlightOnly(readOrExplain(manifestPath, `${language} manifest`), manifestPath)) {
    return (doc) => doc;
  }
  const packagePath = join(packages, `${language}.json`);
  const pkg = JSON.parse(
    readOrExplain(packagePath, `${language} is formatted, so its package is required`),
  );
  return (pkg.source_partitions?.length ?? 0) > 0 ? (doc) => project(doc) : (doc) => doc;
}
