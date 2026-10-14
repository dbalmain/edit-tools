# trail_min — done note

Worktree `/home/dave/w/editor-tools-wt/trail-min`, branch `wt/trail-min`, base `69bc53b`.

## Baseline

First `./test.sh` (before any edit) exited 1 before any suite ran:

```
./test.sh: missing generated parse table(s):
  web/data/blobs/markdown.blob.json
  web/data/blobs/markdown_inline.blob.json
```

Those blobs are gitignored. `web/gen.py` looks for vici at `~/w/vici/js/src`, which is present. Regenerating them and re-running the suite is the baseline that counts; the missing-blob exit is environmental, not a pre-existing test failure.

Runtime gzip before any edit, `gzip.compress(bundle.js, 9)`: **20,506 B** (raw 73,505).

## Root cause (verified)

`trail` synthesises a separator only when `tally(sel) > 1`, else `Doc::nil()` / `nil`.

- Rust: `rust/src/eval.rs` `Eval::trail`, the `tally(sel, f.pkg) > 1` arm.
- JS: `runtime-js/bundle.js` `trail`, `this.tally(sel) > 1`.

That is black's one-item rule, hardcoded. Default `trail_min` 2 preserves it (`tally >= trail_min`).

JavaScript's workaround is three defs whose trail selector is `*`, so the brackets count toward the tally: `one_preserve`, `one_list`, `one_padded` in `packages/javascript.json`. TypeScript has the same three, plus `one_preserve_semi`. The brief named only JavaScript.

The ledger line is real: `corpus/reports/rust/score.json` `patterns.rs@60` reason says "existing FINDINGS 3" and describes the one-item skip, which is entry 21. `structs.rs@60` already says entry 21.

## Dual-threshold watch

rustfmt 1.9.0, `--config-path /dev/null`, probed in `/tmp/trailmin-probe/` (not corpus files):

- One-item broken call, struct field, where-bound, type parameter, and type argument all get the comma. The type-argument case is `returns::<Bar<Baz<Qux<Inner>>>,>()` at `max_width=40` in `probe5.rs`.
- Macro arguments do not: at `max_width=25`, `probe3.rs` formats `m!(alpha, beta, gamma, delta)` with no trailing comma, while `foo(...)` and `vec![...]` in the same file have one. This is multi-item as well as one-item, and `token_tree` already routes plain comma lists through `paren_list` → `trail`. It is not the call-versus-generic split the brief named, and a per-language header does not make it worse than today. No corpus file is a broken one-item macro list. Not stopping.

prettier 3.9.6, `print-width` 10 and 20, one-item call, array, object, function parameter, and type parameter all get the comma (`/tmp/trailmin-probe/p.ts`). A one-item type argument stayed flat (`Bar<VeryLongTypeName>`), so it did not show a withhold.

## What changed

Not started. Next: regenerate blobs, record real `./test.sh` counts and `score.py` for Rust, JavaScript, TypeScript, Python.

## Score deltas

Pending the real baseline.

## Revert check

Not run.

## Divergences from the brief

- `./test.sh` cannot run on a clean worktree until `./web/gen.py` writes the gitignored blobs. The brief assumed the suite runs.
- TypeScript carries the same `*` trails (`one_preserve`, `one_list`, `one_padded`, and also `one_preserve_semi`). Out of scope unless scoring says otherwise. Left as they are; default 2 keeps the `*` workaround working.
- Agreement counts (22/36, 15/28) not yet measured.

## Unsettled

- Real baseline counts after `gen.py`.
- Whether collapsing the JS `one_*` defs onto `list` / `padded_list` / `preserve_object` matches `child` versus `each`, or only the selector change is output-identical.
- Macro token trees and rustfmt's missing trailing comma, recorded above, not acted on.
