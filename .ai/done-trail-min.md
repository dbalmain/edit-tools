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

Declaring the field, even an explicit 2, requires format `et-doc-rules/4`. Omitting it keeps threshold 2 on every format. `MAX_FORMAT_VERSION` is 4. v4 is cumulative. An older runtime drops unknown headers (`DESIGN.md`), so a layout field it does not know would silently keep the skip. Both runtimes refuse with the same messages. The format gate is `` `trail_min` requires package format et-doc-rules/4 ``. A present value that is not a non-negative safe integer, including an explicit null, is `` `trail_min` must be a non-negative safe integer, got {shown} ``. `{shown}` is serde_json's JSON display; JavaScript reproduces it, using `toExponential` for an integral number at or above 2^64. `1.0`, `1e0`, and `-0` are accepted. Values above `MAX_SAFE_INTEGER` are refused.

- `packages/rust.json` and `packages/javascript.json`: `"format": "et-doc-rules/4"`, `"trail_min": 1`.
- JavaScript: the three trails now select `named`. The `one_*` defs stay, because they emit `child` rather than `each`. Output matches today's corpus.
- TypeScript stays on format 1 and the `*` trails. Default 2 keeps that workaround working.
- Python stays on format 1 and omits the field.
- `ordered_field_declaration_list` is its own group, the same shape as `paren_list`, including the empty `()` arm. An ungrouped list's `IfBreak` follows the ancestor group. That turned `kitchen.rs@100` into `Remove(String,)` because the one-item tuple sat inside a broken enum. The group put that file back in agreement. `parameters` stays on ungrouped `paren_open`: the signature's break is what should add the parameter comma (`patterns.rs@60`).
- Reviews (`./harness/review_formatter.py`, reviewer `grok (trail_min)`): retired `rust/patterns.rs@60` and `rust/structs.rs@60`. Re-approved, same "design limit" verdict, comma sentence added: `closures.rs@100` `5e11e344…`, `closures.rs@60` `ea8b0413…`, `kitchen.rs@60` `6e32583c…`, `widths.rs@60` `e1d0bb96…`. Those four moved only by the comma on a one-item call this formatter already broke. rustfmt does not break those calls, so the references have no comma there.
- `score.json` reason for `patterns.rs@60` now says FINDINGS 21. The rest of that file is still the old `feat-cell-scope` snapshot (agreement 22). The scorer reads the jsonl.
- FINDINGS 21 status is closed 2026-10-15 — built. LEDGER row 28 is its own runtime figure.
- Two leftover "FINDINGS 3" labels for the one-item skip, in `corpus/reports/rust/report.md` and `subwidth-spike.md`, were relabeled 21 in this pass. The `generics.rs@100` pin stays entry 3.

Runtime gzip after that commit: raw 74,225, gzip **20,683 B**, delta **+177 B**. Rust package gzip 2,574 B (+10). JavaScript package gzip unchanged at 2,634 B. Python package gzip unchanged at 1,999 B.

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

## Review fixes

Sol's review on this branch was merge after fixes. Two blockers. The stale `trail` description in `DESIGN.md` and the lessons in `REVIEW.md` are that review's; they stay.

### Macro punctuation

`packages/rust.json` sent `macro_invocation` through `verbatim` unless the macro field's text was `vec` (round 1; round 2 removes that exception). `token_tree` still routes a comma-only body through `paren_list`, which is what kept the trailing comma on `macros.rs` at width 60 while the exception lasted. Every other invocation copies its source bytes. Restoring threshold 2 on the list builder does not fix the general case: a broken two-identifier call still gains a comma, and an arm such as `($a:ident, $b:ident)` rejects it. The package is JSON, so this note is where that reason lives.

Exact input, width 30, both runtimes, in `harness/fixtures/trail_min_macros.json`:

```rust
macro_rules! m { ($x:ident) => {}; }
m!(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);
```

Both runtimes emit that text unchanged: the invocation stays flat and has no comma. `rustc --edition 2021 --crate-type lib` accepts the input and that output. The same invocation broken with a synthesised comma fails with `no rules expected ','`.

rustfmt 1.9.0, `--config-path /dev/null --config max_width=30`, breaks the definition and leaves the invocation flat, with no comma:

```rust
macro_rules! m {
    ($x:ident) => {};
}
m!(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);
```

`macro_definition` was already verbatim, so this formatter does not rebreak the definition. The invocation matches rustfmt.

The same fixture also holds a two-ident `pair!` with no source trailing comma (verbatim, so none is added; the broken-with-comma form does not compile), a `keep!` whose source trailing comma is preserved, and a one-item `vec!` that round 1 broke and gave a comma. That output compiled. Round 2's expect is the source. rustfmt 1.9.0 at width 30 leaves that `vec!` flat and collapses `keep!` to one line while keeping its comma. Verbatim is the conservative choice the review named: it preserves punctuation and does not chase rustfmt's macro wrapping.

### Loader agreement

Explicit null stays present (`present_value` in Rust; a key whose value is not `undefined` in JavaScript). Format gates for `whitespace_nodes`, `source_partitions`, and `trail_min` run before any of their value checks, oldest capability first. `trail_min` uses the existing `json_integer` predicate, so `1.0`, `1e0`, and `-0` count, and an unsafe integer does not. Round 1's refusal was `` `trail_min` must be a non-negative safe integer, got {shown} ``. Round 2 drops the value. `0` still synthesises. An empty list at width 0 emits a comma on its own indented line between the brackets.

`harness/fixtures/trail_min_headers.json` is the shared raw-JSON table. Both runtimes walk every row and assert the exact loader payload. The Rust CLI's `malformed package` prefix is unchanged and is not part of the assertion.

### Score and suite after the fixes

`./test.sh` exit 0. Clippy (`-D warnings`) is inside that script and passed.

- cargo: `align_pass` 8, `bench_format` 146, `docfmt` 146, `hl-rust` 22, `ts_check_trees` 28. The two new library tests are the header table and the macro fixture, so 144 became 146 in both bins.
- node: `bundle.test.js` 118 pass / 0 fail (116 plus the same two), highlight 11 / 0, host 19 / 0.
- python: 298 tests, OK.
- scorer: 265/394. Rust 24/36 (14/18 at 100, 10/18 at 60), accepted 12, overflow 47. JavaScript 15/28, TypeScript 15/32, Python 20/24. Stale 0 and unreviewed 0 in every language.

Runtime gzip, `len(gzip.compress(..., 9))` on `runtime-js/bundle.js`: raw 75,244, gzip **21,017 B**. From the pre-change 20,506 that is **+511 B**. The first commit was 20,683 (+177 B); the shared diagnostic is the rest. Rust package gzip 2,597 B (baseline 2,564; first commit 2,574). JavaScript package gzip unchanged at 2,634 B. Python package gzip unchanged at 1,999 B.

## Round 2 fixes

Sol's round 2 was merge after fixes. Three findings. The pre-existing format-1 typed-deserialisation difference is not one of them and is not fixed: with format 1, `comment_gap: -1`, and `trail_min: 1`, Rust rejects the negative gap while deserializing, before `TryFrom`, and JavaScript reports `` `trail_min` requires package format et-doc-rules/4 `` because the format gates run first.

### Macro punctuation

Both shapes were measured on the comparable Rust corpus (18 files, widths 100 and 60, `leading_pipes.rs` excluded) with the release `docfmt` and `FMT_PACKAGES`.

- Verbatim for every `macro_invocation`, including a macro named `vec`: 23/36. The only file that moves is `macros.rs` at width 60. The invocation stays on the source line.
- A whitespace-only token-tree builder (the `paren_list` shape, with `trail` replaced by an optional source comma, and every invocation descending into it): also 23/36. `macros.rs` at width 60 breaks, and the trailing comma rustfmt writes is absent, so it still disagrees. No other comparable file moves.

(b) does not keep `macros.rs` agreement, so the package takes (a). `macro_invocation` is `["verbatim"]`. `token_tree` still has the comma-synthesising `paren_list` path; nothing reaches it, because `macro_definition` is verbatim and so is every invocation. Restoring the name check, or threshold 2 on that path, would still corrupt a multi-item macro that happens to be spelled `vec`.

`harness/fixtures/trail_min_macros.json` gains `shadowed`: the one-ident arm with both `m` identifiers renamed to `vec` and the ranges rebased. Its expect is the unchanged source. The one-item `vec!` already in `punctuation` now expects the source too. `rustc --edition 2021 --crate-type lib` accepts the formatted output of `exact`, `punctuation`, and `shadowed`. `punctuation` warns that `show` is never used; the compile still exits 0.

### Loader agreement

The refusal is `` `trail_min` must be a non-negative safe integer `` in both runtimes, with no value appended. `shownTrailMin` is gone. `1.0`, `1e0`, `-0`, and `0` still count. The shared table adds `-1.0`, `9007199254740993`, `9007199254740992.0`, `1e-6`, `18446744073709551615`, `{"b":1,"a":2}`, and `[-1.0]`, each asserting that same payload.

JavaScript's value checks now follow Rust's `TryFrom` order for this field: overlap checks, then `trail_min`, then the `tab_stop` / `tab_indent` conflict. `comment_gap` stays above the overlaps, because a negative gap fails Rust deserialization before either check, and the JavaScript check is one function. The two new packages are in the shared table. The overlap package refuses with `` `whitespace_nodes` and `comments` must not overlap ``. The tab package refuses with the `trail_min` message.

### Score and suite

`./test.sh` exit 0. Clippy (`-D warnings`) is inside that script and passed. Counts are unchanged versus 146/146/118/298: the new rows are inside the existing header and macro tests.

- cargo: `align_pass` 8, `bench_format` 146, `docfmt` 146, `hl-rust` 22, `ts_check_trees` 28.
- node: `bundle.test.js` 118 pass / 0 fail, highlight 11 / 0, host 19 / 0.
- python: 298 tests, OK.
- scorer: 264/394. Rust 23/36 (14/18 at 100, 9/18 at 60), accepted 12, overflow 47, unreviewed 1 (`macros.rs@60`). JavaScript 15/28, TypeScript 15/32, Python 20/24. Stale 0 in every language. The drop from 265/394 and Rust 24/36 is that one file: verbatim keeps the source `vec!` line, and rustfmt breaks it and writes a trailing comma the source does not have.

Runtime gzip, `len(gzip.compress(..., 9))` on `runtime-js/bundle.js`: raw 75,230, gzip **21,060 B**. From the pre-change 20,506 that is **+554 B**. Round 1 was 21,017; this round is +43 B even though the raw file shrank by 14 (the value renderer came out, the order comment went in). Rust package gzip 2,567 B (baseline 2,564; round 1 was 2,597). JavaScript package gzip unchanged at 2,634 B. Python package gzip unchanged at 1,999 B.

## Merge with main

`main` at 9bc70fd (FINDINGS 6, per-construct `["group", "ignore-suffix", …]`, LEDGER row 28) merged into `wt/trail-min` at eb2db41. Grok started the merge and ran out of balance with the three conflicted files resolved in the tree but unstaged; each resolution was read against both sides before it was kept.

### Conflicts

- `rust/src/pkg.rs`. Main dropped format 4 (it existed only for the removed `ignore_suffix` header) and set `MAX_FORMAT_VERSION` to 3; this branch uses format 4 for `trail_min`. Kept 4 with `allows_trail_min`, the `trail_min` field and its gate, and took main's `Expr::Group(Option<f64>, bool, Vec<Expr>)` with its mode parser and tests. `refuses_an_unknown_package_format` takes this branch's four-format message and no longer lists `et-doc-rules/4` as unknown.
- `runtime-js/bundle.js`. Same shape: `MAX_FORMAT_VERSION = 4`, `allowsTrailMin`, `assertHeaderVersions`, `trailMinField` and the `trail` guard from this branch; main's `ignore-suffix` group mode merged without conflict.
- `runtime-js/bundle.test.js` (auto-merged, then edited). Main's test listed `et-doc-rules/4` as an unknown format; removed from that list, since 4 is `trail_min` here. `UNKNOWN_FORMAT_EXPECTED` is the four-format message.
- `harness/reviews/formatter/rust.jsonl`. This branch's side, minus `normalize.rs@60`, which main retired because `ignore-suffix` brings it into agreement. Main had re-hashed `closures.rs@100/@60`, `kitchen.rs@60` and `widths.rs@60` for its own output and still held `patterns.rs@60` and `structs.rs@60`; the merged output matches this branch's hashes for the first four (0 stale), and the last two agree under `trail_min`. `macros.rs@60` keeps its step-1 review. No record had to be re-recorded.
- `docs/onboarding/LEDGER.md`. Main took row 28, so this branch's row became 29. Each keeps its own gzip figure (+279 B and +554 B); row 29 adds the merged figure: runtime 21,322 B, Rust package 2,587 B.
- `docs/onboarding/FINDINGS.md` merged cleanly. Entry 21 gains one sentence: merged with entry 6, Rust is 24/36.

### Scores after the merge

`./harness/score.py .`: **270/394** agreement, 124 accepted, 0 stale, 0 unreviewed, 0 package bug.

| Language   | main 9bc70fd | `wt/trail-min` eb2db41 | merged |
| ---------- | ------------ | ---------------------- | ------ |
| Rust       | 23/36        | 23/36                  | 24/36 (14/18 @100, 10/18 @60) |
| JavaScript | 15/28        | 15/28                  | 15/28  |
| TypeScript | 15/32        | 15/32                  | 15/32  |
| Python     | 20/24        | 20/24                  | 20/24  |
| YAML       | 14/32        | 12/32                  | 14/32  |
| Ruby       | 17/28        | 14/28                  | 17/28  |
| total      | 269/394      | 264/394                | 270/394 |

It adds up: the merge base is 263. Main adds 6 (YAML +2, Ruby +3, Rust +1 for `normalize.rs@60`); this branch adds 1 (Rust: `patterns.rs@60` and `structs.rs@60` in, `macros.rs@60` out). 263 + 6 + 1 = 270.

### Suite

`./test.sh` exit 0, clippy `-D warnings` inside it clean. cargo: `align_pass` 8, `bench_format` 151, `docfmt` 151, `hl-rust` 22, `ts_check_trees` 28. node: `bundle.test.js` 120/0, highlight 11/0, host 19/0. python: 298 OK. Main's `ignore-suffix` tests (`group_ignore_suffix_composes_with_the_fraction_in_either_order`, `group_refuses_an_unknown_mode`, `ignoring_a_suffix_does_not_unpin_a_break_parent_inside_the_group`, the JS `group ignore-suffix …` test) and this branch's `trail_min` tests are all present and pass in both runtimes.

### Unsettled

- `cargo fmt --check` reports diffs in `rust/src/align.rs` and `rust/src/ts/doc.rs`. Both files are byte-identical to main; this merge did not cause it and did not fix it.
- `corpus/reports/rust/score.json` and `report.md` are this branch's copies; main's fits-suffix did not regenerate them, and neither did this merge.
- Row 28's status column on main still reads "not merged (`wt/fits-suffix`)", although it is on main. Left as main wrote it.
