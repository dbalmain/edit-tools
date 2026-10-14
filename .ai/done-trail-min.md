# trail_min — done note

Worktree `/home/dave/w/editor-tools-wt/trail-min`, branch `wt/trail-min`, base `69bc53b`.

## Baseline

First `./test.sh`, before any edit, exited 1 before any suite. The two gitignored markdown parse tables were missing. They were copied from the main checkout's blob directory, not regenerated. That exit is environmental. The done-note does not name those paths: tracked prose treats a backticked path as a route, and a gitignored file fails that check.

Second `./test.sh` is the baseline (`/tmp/trailmin-baseline-test.txt`, exit 0):

- cargo: `align_pass` 8, `bench_format` 142, `docfmt` 142, `hl-rust` 22, `ts_check_trees` 28. All ok, 0 failed. The 142 is the library tests, compiled into both bins.
- node: `bundle.test.js` 114 pass / 0 fail, `highlight.test.js` 11 / 0, `host.test.js` 19 / 0.
- python: 298 tests, OK.
- scorer: reference agreement 263/394. Gate 3: 423 references, 1207 destructive mutations.
- per language: Rust 22/36 (14/18 @100, 8/18 @60; excluded 1 `leading_pipes`; overflow 47), JavaScript 15/28 (9/14 @80, 6/14 @40), TypeScript 15/32 (10/16 @80, 5/16 @40), Python 20/24 (11/12 @88, 9/12 @60). All four: 0 stale, 0 unreviewed.

Runtime gzip before any edit, `len(gzip.compress(bundle.js, 9))`: **20,506 B** (raw 73,505). Rust package gzip 2,564 B. JavaScript package gzip 2,634 B. Python package gzip 1,999 B.

## Root cause

Verified. `trail` synthesises a separator only when `tally(sel) > 1`, else nil.

- Rust: `rust/src/eval.rs` `Eval::trail`.
- JS: `runtime-js/bundle.js` `trail`.

That is black's one-item rule, hardcoded. `tally` counts every matching child of the node. `*` counts the brackets, so a one-item list's `*` tally is greater than 1. That is why the JavaScript workaround worked. `named` of one item is 1.

JavaScript's three defs are `one_preserve`, `one_list`, `one_padded` in `packages/javascript.json`. TypeScript has those three plus `one_preserve_semi`. The brief named only JavaScript.

`corpus/reports/rust/score.json` `patterns.rs@60` said "existing FINDINGS 3" and described the one-item skip, which is entry 21. `structs.rs@60` already said entry 21. The live ledger is `harness/reviews/formatter/rust.jsonl`, not that snapshot.

## Dual-threshold watch

No language wanted both thresholds. A per-language header is the right shape.

rustfmt 1.9.0, `--config-path /dev/null`, probes under `/tmp/trailmin-probe/` (not corpus files): a broken one-item call, struct field, where-bound, type parameter, and type argument all get the comma. The type-argument case is `returns::<Bar<Baz<Qux<Inner>>>,>()` at `max_width=40` in `probe5.rs`. Macro arguments do not: at `max_width=25`, `probe3.rs` formats `m!(alpha, beta, gamma, delta)` with no trailing comma, while `foo(...)` and `vec![...]` in the same file have one. That withhold is multi-item as well as one-item. `token_tree` already routes plain comma lists through `paren_list` → `trail`. It is not the call-versus-generic split. No corpus file is a broken one-item macro list.

prettier 3.9.6, `print-width` 10 and 20: a one-item call, array, object, function parameter, and type parameter all get the comma (`/tmp/trailmin-probe/p.ts`). A one-item type argument stayed flat (`Bar<VeryLongTypeName>`), so it did not show a withhold.

## What changed

`trail_min` is a package header, default 2. Both runtimes use `tally >= pkg.trail_min`. Default 2 is the old `> 1` guard.

Declaring the field, even an explicit 2, requires format `et-doc-rules/4`. Omitting it keeps threshold 2 on every format. `MAX_FORMAT_VERSION` is 4. v4 is cumulative. An older runtime drops unknown headers (`DESIGN.md`), so a layout field it does not know would silently keep the skip. Both runtimes refuse with the same messages: `` `trail_min` requires package format et-doc-rules/4 `` and `` `trail_min` must be a non-negative integer, got {value} ``. Values above `MAX_SAFE_INTEGER` are refused as well.

- `packages/rust.json` and `packages/javascript.json`: `"format": "et-doc-rules/4"`, `"trail_min": 1`.
- JavaScript: the three trails now select `named`. The `one_*` defs stay, because they emit `child` rather than `each`. Output matches today's corpus.
- TypeScript stays on format 1 and the `*` trails. Default 2 keeps that workaround working.
- Python stays on format 1 and omits the field.
- `ordered_field_declaration_list` is its own group, the same shape as `paren_list`, including the empty `()` arm. An ungrouped list's `IfBreak` follows the ancestor group. That turned `kitchen.rs@100` into `Remove(String,)` because the one-item tuple sat inside a broken enum. The group put that file back in agreement. `parameters` stays on ungrouped `paren_open`: the signature's break is what should add the parameter comma (`patterns.rs@60`).
- Reviews (`./harness/review_formatter.py`, reviewer `grok (trail_min)`): retired `rust/patterns.rs@60` and `rust/structs.rs@60`. Re-approved, same "design limit" verdict, comma sentence added: `closures.rs@100` `5e11e344…`, `closures.rs@60` `ea8b0413…`, `kitchen.rs@60` `6e32583c…`, `widths.rs@60` `e1d0bb96…`. Those four moved only by the comma on a one-item call this formatter already broke. rustfmt does not break those calls, so the references have no comma there.
- `score.json` reason for `patterns.rs@60` now says FINDINGS 21. The rest of that file is still the old `feat-cell-scope` snapshot (agreement 22). The scorer reads the jsonl.
- FINDINGS 21 status is closed 2026-10-15 — built. LEDGER row 28 is its own runtime figure.
- Two leftover "FINDINGS 3" labels for the one-item skip, in `corpus/reports/rust/report.md` and `subwidth-spike.md`, were relabeled 21 in this pass. The `generics.rs@100` pin stays entry 3.

Runtime gzip now: raw 74,225, gzip **20,683 B**, delta **+177 B**. Rust package gzip 2,574 B (+10). JavaScript package gzip unchanged at 2,634 B. Python package gzip unchanged at 1,999 B.

## Score deltas

Measured after the ordered-field group and the review updates, release `docfmt`, `FMT_PACKAGES` pointing at the worktree packages:

| language | before | after |
| --- | --- | --- |
| Rust | 22/36 (14/18 @100, 8/18 @60), overflow 47 | 24/36 (14/18 @100, 10/18 @60), accepted 12, overflow 47 |
| JavaScript | 15/28 | 15/28, 0 stale |
| TypeScript | 15/32 | 15/32, 0 stale |
| Python | 20/24 | 20/24, 0 stale |

Overall reference agreement moved 263/394 to 265/394, the two Rust files. JavaScript, TypeScript, and Python are unchanged, including 0 stale and 0 unreviewed. Python's unchanged agreement plus unchanged review hashes is the byte-identity check: a moved Python output would be stale or a new divergence.

What moved in Rust, and nothing else:

- `patterns.rs@60` and `structs.rs@60` now agree. Reviews retired. Ceiling if nothing else moved was 24/36. That is what happened.
- The four re-approvals above stayed divergent. No new divergence. `kitchen.rs@100` regressed in an intermediate tree (`Remove(String,)`) and was restored by the group; it agrees again.
- JavaScript: no corpus file moved. The `named` swap reproduces today's output.
- Python: agreement unchanged. That is the default-2 regression check at agreement level, not a full dump of every Python output byte.

## Revert check

Done once, and not repeated. Setting only the guard back to `tally > 1` in both runtimes (the header still loaded) failed the real evaluator:

- Rust `trail_min_decides_whether_a_one_item_list_gains_a_comma`: left `"(\n  aaaaaa\n)\n"`, right `"(\n  aaaaaa,\n)\n"`.
- JS `bundle.test.js`, same two strings.

The guards were restored to `tally >= trail_min`. A later `git checkout` of `eval.rs` and `bundle.js` wiped the whole runtime edit, not just the guard, and was re-applied. Do not checkout those files to re-prove it.

The discriminating test uses `run(...)` on the real evaluator. Width 4, one item `aaaaaa`. Default package: no comma. `trail_min` 1 on format 4: comma. Ignoring the header keeps the default line and fails the second assertion.

## Divergences from the brief

- Diagnosis holds. Line numbers were approximate. The guard, the three JS names, 22/36 and 15/28 were right.
- `./test.sh` does not run on a clean worktree until the gitignored markdown blobs exist. They were copied, not generated.
- TypeScript has the same `*` trails, plus `one_preserve_semi`. Left as they are.
- A declared `trail_min` requires format 4. The brief did not mention `DESIGN.md`'s "unknown headers are dropped" rule. Both runtimes enforce it. Packages that omit the field stay on format 1 and threshold 2.
- The live `patterns.rs@60` review was retired because the file agrees, so there was no live ledger row left to relabel. The snapshot reason in `score.json`, and two later report sentences, were relabeled 21.
- `cargo test --lib` has no library target. The new Rust test is inside the 142, which both bins run, so the count goes 142 → 144 in each.
- `cargo fmt --all` reformatted unrelated `align.rs` and `rust/src/ts/doc.rs`. Those were reverted. `rustfmt --edition 2021 --check` on `eval.rs` and `pkg.rs` is clean.
- Editing `DESIGN.md` through the markdown reflower rewrote the file twice. Both were reverted. The format paragraph is a 13-line in-place replace.

## End suite

`./test.sh` exit 0. Clippy is inside that script (`-D warnings`) and printed nothing.

- cargo: `align_pass` 8, `bench_format` 144, `docfmt` 144, `hl-rust` 22, `ts_check_trees` 28. The library tests grew 142 to 144 in both bins. 0 failed.
- node: `bundle.test.js` 116 pass / 0 fail (114 + 2), highlight 11 / 0, host 19 / 0.
- python: 298 tests, OK. Same count as the baseline.
- scorer: 265/394. Rust 24/36, JavaScript 15/28, TypeScript 15/32, Python 20/24. No new stale or unreviewed row in any language.

One earlier end run failed before the scorer. The done-note backticked a gitignored parse-table path, and `harness/test_repo_layout.py` treats a backticked path in tracked prose as a route. The sentence was reworded and the suite re-run. That failure was this note, not the formatter.
