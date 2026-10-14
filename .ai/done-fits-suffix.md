# fits-suffix — FINDINGS 6, ignore trailing-comment suffixes

Worktree `wt/fits-suffix` at base `69bc53b`. Another worktree owns `trail_min`; this note does not touch it.

## Baseline (`./test.sh`, before any edit)

The first invocation exited immediately: gitignored `web/data/blobs/markdown.blob.json` and `markdown_inline.blob.json` were absent. Copied the blob directory from `/home/dave/w/editor-tools/web/data/blobs/` (17 files). That copy is gitignored and is not part of the change. The second invocation is the baseline. Exit 0. Clippy clean (no warnings printed, script `set -e`).

| Suite | Count | Failures |
| --- | --- | --- |
| cargo test `align_pass` | 8 | 0 |
| cargo test `bench_format` | 142 | 0 |
| cargo test `docfmt` (`src/main.rs`) | 142 | 0 |
| cargo test `hl-rust` | 22 | 0 |
| cargo test `ts_check_trees` | 28 | 0 |
| `runtime-js/bundle.test.js` | 114 | 0 |
| `runtime-js/highlight.test.js` | 11 | 0 |
| `web/js/host.test.js` | 19 | 0 |
| Python unittest (`check_test_writes`) | 298 | 0 |

Scorer gates 0–3: 423/423. Reference agreement 263/394. Runtime gzip (`score.py`, `gzip.compress` level 9 of `runtime-js/bundle.js`): **20506 B**.

Agreement, checked against the 2026-10-10 baselines in the brief. No divergence.

| Language | Brief | Measured |
| --- | --- | --- |
| YAML | 12/32 | 12/32 |
| Ruby | 14/28 | 14/28 |
| Rust | 22/36 | 22/36 |
| JavaScript | 15/28 | 15/28 |
| TypeScript | 15/32 | 15/32 |

## Mechanism

FINDINGS 6 is right about the fit, and the comment at `rust/src/doc.rs:402` is about a different question.

`decorate` emits `Suffix` and then `BreakParent` as siblings **after** the node's doc. The group inside that doc does not contain the `BreakParent`, so `collect_forced` does not pin it. `BreakParent` pins the enclosing group that contains the decorated node. When the inner group asks `fits`, the suffix is still on the printer stack (`fits`'s `rest`), and the suffix arm measures it. The `BreakParent` arm of `fits` is empty. Dropping the suffix from that measurement changes the inner group's decision. It does not change a group the `BreakParent` already pinned (interior comments, `trail`).

So the shape is one flag on the group, consulted only by `fits`: skip `Suffix` nodes for that measurement, both inside the group and still on the stack. The package header `ignore_suffix` is the default of that flag. `["group", "ignore-suffix", …]` sets it on one group. A leading fraction and the mode compose in either order. Old runtimes drop unknown header fields, so a present `ignore_suffix` requires `et-doc-rules/4`. The mode string is an operand, which an old runtime already refuses, so a mode-only package stays on its current format.

Entry 3 (`trail` pins via `BreakParent`) and entry 15 (one layout per group) are unchanged.

## Groups chosen

Not written yet.

## Three-way table

Not measured yet.

## Differing files (header vs per-construct)

Not measured yet.

## Regressions against off

Not measured yet.

## Revert check

Not run yet.

## Divergences from the brief

None yet. The blob copy above is environment, not a product change.

## Recommendation

Not yet. Both spellings will stay.
