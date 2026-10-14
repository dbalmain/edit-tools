# trail pin — done note

Worktree `/home/dave/w/editor-tools-wt/trail-pin`, branch `wt/trail-pin`, base `f775704` (`wt/trail-min`, entry 21's `trail_min` header).

## Baseline

The first `./test.sh`, before any edit, passed every suite and then exited 1. The early check only looks for the two markdown parse tables. Those were missing, so they were copied from the main checkout. The run still died at the injection-parity probe: three more generated tables (html, javascript, json) were absent, and the other grammars were absent too. That exit is environmental. The tables were copied from the main checkout's blob directory, not regenerated. The second `./test.sh` is the baseline (`/tmp/trailpin-baseline-test.txt`, exit 0).

- cargo: `align_pass` 8, `bench_format` 144, `docfmt` 144, `hl-rust` 22, `ts_check_trees` 28. All ok, 0 failed. The 144 is the library tests, compiled into both bins.
- node: `bundle.test.js` 116 pass / 0 fail, `highlight.test.js` 11 / 0, `host.test.js` 19 / 0.
- python: 298 tests, OK.
- gate 3: 423 reference outputs, 1207 destructive mutations rejected.
- scorer: reference agreement 265/394. Accepted 129, stale 0, unreviewed 0, defect 0, excluded 16. Review coverage 100%.

Per language (`./harness/score.py .`, inside that run):

| language | agreement | accepted | notes |
| --- | --- | --- | --- |
| YAML | 12/32 (7/16 @80, 5/16 @40) | 20 | overflow 20 |
| Kotlin | 14/15 @100 | 1 | excluded 1, overflow 0, width waived |
| Rust | 24/36 (14/18 @100, 10/18 @60) | 12 | excluded 1, overflow 47 |
| TOML | 23/30 (11/15 @80, 12/15 @60) | 7 | overflow 7 |
| Python | 20/24 (11/12 @88, 9/12 @60) | 4 | overflow 4 |

The other languages, for the control: CSS 18/30, Go 12/16, Haskell 11/14, HTML 23/26, JavaScript 15/28, JSON 6/6, Markdown 27/34, Ruby 14/28, Scheme 3/15, TypeScript 15/32, XML 28/28. All of them: 0 stale, 0 unreviewed.

Runtime gzip before any edit, `len(gzip.compress(bundle.js, 9))`: **20,683 B** (raw 74,225).

## Mechanism

Not written yet. Verified in the current `trail` before any edit. FINDINGS entry 3 describes it correctly.

Rust `Eval::trail` (`rust/src/eval.rs`) and JS `trail` (`runtime-js/bundle.js`) do the same thing. The separator under the cursor is consumed, emitted as `IfBreak(sep, empty)`, and followed by `BreakParent`. A separator the source does not have is only the `IfBreak`, and only when `tally(sel) >= trail_min`. The pin is the `BreakParent` on the consume path, not the `IfBreak`.

The heading is at line 485. The "9 accepted divergences" and the "CSS (2)" in that heading do not match the live ledger. Checked, not assumed: no CSS review mentions this weld. `rust/generics.rs@100` does, and the heading does not count it. Detail stays in the divergences section once the measurement is in.
