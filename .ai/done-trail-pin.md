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

Verified before the edit, and FINDINGS describes it correctly. Rust `Eval::trail` (`rust/src/eval.rs`) and JS `trail` (`runtime-js/bundle.js`) do the same thing. The separator under the cursor is consumed, emitted as `IfBreak(sep, empty)`, and followed by `BreakParent`. A separator the source does not have is only the `IfBreak`, and only when `tally(sel) >= trail_min`. The pin is the `BreakParent` on the consume path, not the `IfBreak`.

The opt-in is a third operand, default true: `["trail", sep, sel, false]` consumes the separator and still emits the `IfBreak`, and it does not emit `BreakParent`. Omitting the operand is today's pin. A non-boolean is refused, with the same message in both runtimes: `` `trail` pin must be a boolean, got "flat" ``. A comment attached to the separator still pins, because `decorate` emits its own `BreakParent`. The flag only removes the one `trail` adds.

No package passes the operand yet. That is the control.

The heading is at line 485. The "9 accepted divergences" and the "CSS (2)" in that heading do not match the live ledger. No CSS review mentions this weld. `rust/generics.rs@100` does, and the heading does not count it.

## Revert check

Done once. Both runtimes were changed to ignore `pin` and always emit `BreakParent` after a consume. The real evaluator then failed:

- Rust `consuming_a_separator_without_pinning_drops_it_when_the_group_fits`: left `"(\n  a,\n  b,\n)\n"`, right `"(a, b)\n"`.
- JS `bundle.test.js`, the same two strings.

The flag was restored. The same test passes again. A narrow list that does not fit still breaks and prints the comma, and a list with no source comma is unchanged. The flat form does not keep the comma. That is the shape the YAML `opt` substitute missed: `opt` collapsed the group and left the comma in the output.

Runtime gzip with the flag in: raw 74,895, gzip **20,878 B**, delta **+195 B** from 20,683. Packages are unchanged, so their gzip is unchanged.
