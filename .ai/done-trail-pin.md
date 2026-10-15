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

## What was opted in, and why

Nothing in `packages/` carries the operand. The flag-on numbers below come from copies scored with `FMT_PACKAGES`. The committed packages are the control.

The constructs are the ones behind the live reviews that cite this weld. Each choice follows what that language's reference does with a trailing comma, checked against rustfmt 1.9.0 where the reference is rustfmt.

| mode | construct | trails flipped | why |
| --- | --- | --- | --- |
| toml | `rules.array`, the only `trail` in the package | 1 | taplo collapses a fitting array and drops the comma. The array rule is a `seq`; `pair` is the group, so `BreakParent` pins the assignment. `inline_table` has no `trail`. |
| yaml | `defs.flow_brackets`, the only `trail` | 1 | prettier collapses a fitting flow collection and drops the comma. `flow_sequence` and `flow_mapping` share the def, so the def is the construct. The def is its own `group`. |
| kotlin | `defs.paren_list` only | 1 | `collections.kt` is `value_arguments`, which uses `paren_list`. `function_value_parameters` and the enum-entry trail stay pinning; the record does not use them. |
| rust-params | `defs.paren_open` only | 1 | `parameters` is `["use", "paren_open", "(", ")"]`. The def is a `seq`, so `BreakParent` reaches the enclosing signature group. That is `generics.rs`. |
| rust-all | every rust `trail` | 11 | The comparison for "rustfmt never pins". It does not match rustfmt. See below. |
| python | none | 0 | black pins. The flag stays off. |

## Measurement

`score.py` counts a reviewed file that now matches the reference as **stale** ("resolved"), and a reviewed file whose bytes changed and still diverge as **stale** ("formatter divergence changed"). Printed agreement therefore stays put when a cited file starts matching. "After retire" is what agreement would be if those resolved reviews were retired. None were. No package edit is in the tree, so no live review hash is stale.

Flag off is the baseline (the control re-run is the end suite, below). Flag on:

| language | construct | printed | accepted | stale | unreviewed | after retire |
| --- | --- | --- | --- | --- | --- | --- |
| TOML | array trail | 23/30 | 5 (was 7) | 2 | 0 | 25/30 |
| YAML | flow_brackets | 12/32 | 16 (was 20) | 4 | 0 | 14/32, and normalisation stays stale |
| Kotlin | paren_list | 14/15 | 0 (was 1) | 1 | 0 | still 14/15; the file still diverges |
| Rust | paren_open | 24/36 | 11 (was 12) | 1 | 0 | 25/36 |
| Rust | all 11 trails | 21/36 | 11 | 1 | 3 | 22/36, with 3 new divergences |
| Python | not flipped | 20/24 at baseline | 4 | 0 | 0 | unchanged by construction |

### Files that moved

TOML, both widths, and both now match taplo. No other TOML file moved. The flat form has no comma. Same hunk at 80 and at 60:

```
 trailing = [
   1,
   2,
   3,
 ]
 mixed = [1, "two", 3.0, true, 1979-05-27, { k = 1 }, [8, 9]]
 already_broken = [
   "keep",
   "me",
   "open",
 ]
```

becomes `trailing = [1, 2, 3]` and `already_broken = ["keep", "me", "open"]`.

Those two reviews accepted the pin on purpose, as the magic-trailing-comma house policy, against taplo. Turning the flag on matches taplo and reverses that acceptance. Hashes that would go stale, both "resolved":

- `toml/arrays.toml@80` `9e076e377cd80bf7215968223051234389ac2f3cdb63d3710ee7b4aaf3eb0419`
- `toml/arrays.toml@60` `cdd5f1a61e0ccaa87e8f0a7e391a8f5b2808c0e135732352d6f3c6b3dbc83478`

YAML, four files, no others. `flow_sequence.yaml` at both widths now matches prettier. The only hunk in each file is `already_broken`, so the lists that were already broken on width still carry their commas:

```
 already_broken:
   [
     aaaa,
     bbbb,
   ]
```

becomes `already_broken: [aaaa, bbbb]`.

`normalisation.yaml` at both widths, pin to no-pin, the comma hunk only:

```
 trailing:
   [
     1,
     2,
     3,
   ]
```

becomes `trailing: [1, 2, 3]`. Against prettier, what remains at both widths is the entry 4 and entry 9 material the brief predicted: the nested-sequence comment and the trailing-comment comment stay indented with the list item (`#` against prettier's `#`), and the explicit key stays `? explicit` / `: value` against prettier's `explicit: value`. (Corrected in Review fixes below: that hunk was never an entry 4 limit, and the package now matches it.)

Hashes that would go stale:

- `yaml/flow_sequence.yaml@80` `4ca593dcfaa6aaf6193569e329fc42f5297d1aaef3546ae04d9b12925ed4ade8` resolved
- `yaml/flow_sequence.yaml@40` `f5d8702e9ce70c1abafb6b463508470c346427a277c8333e89ab953c56cb1f6e` resolved
- `yaml/normalisation.yaml@80` and `@40`, both `3f6373d135952e41b00ead155d1e95e8210c6ff3a8fef3842855c4416d31fa4c`, formatter divergence changed

Kotlin, only `collections.kt@100`. It still does not match ktfmt. Hash that would go stale, divergence changed: `bb803fd4975528eefb2543395f360b37528a7ecaa9d45a9c481389a702227254`.

Pin to no-pin:

```
     val dropped =
         listOf(
             1,
             2,
             3,
         ) // trailing comma on a fitting list is removed
     val xs =
         listOf(
             1,
             2,
             3,
         ) // already broken: COMPLETE adds the trailing commas
```

becomes `val dropped = listOf(1, 2, 3) // …` and `val xs = listOf(1, 2, 3) // …`.

With the pin, the only difference from ktfmt is `dropped`: ktfmt has `val dropped = listOf(1, 2, 3)` and keeps `xs` in the source-broken form. With the pin off, `dropped` matches and `xs` is the whole remaining diff, because ktfmt keeps that list broken. The flat `IfBreak` branch is empty, so the comma on a list that fits is already deleted. That is option 3, and it is what the unpinned opcode does. It was not built as a separate mode. What ktfmt still does, and what this slice does not, is keep a source-broken list broken when the text would fit.

Rust, `paren_open` only. One file moved: `generics.rs@100`, and it matches rustfmt. `generics.rs@60` did not move. Hash that would go stale, resolved: `850bcf405912d794ce77cb4151580b4454b6fef3b8405c847a92df1840e02080`.

```
 fn transform<T, U, F>(
     values: &[T],
     fallback: U,
     mut convert: F,
 ) -> Result<Vec<U>, TransformError>
```

becomes one line, `fn transform<T, U, F>(values: &[T], fallback: U, mut convert: F) -> Result<Vec<U>, TransformError>`. The comma is gone.

Rust, all 11 trails. Same `generics.rs@100` hunk, plus three files that matched rustfmt and stop matching:

`modules.rs@100`:

```
         pub struct Token {
             pub kind: Kind,
             pub text: String,
         }
```

becomes `pub struct Token { pub kind: Kind, pub text: String }`.

`nesting.rs@100` flattens both structs. `nesting.rs@60` flattens `Branch` (55 columns, so it fits at 60) and leaves `Root` broken (73 columns). New unreviewed hashes, only under this mode:

- `modules.rs@100` `297d53bf8f90364d27c48d073396988d20d380403d773e2f4a530081ed25ecb7`
- `nesting.rs@100` `301d576415f696c23da16de8e00800a5409798f45344bffc824cbc8e8c27f002`
- `nesting.rs@60` `ec30d2ebad6fa1451d618f2dff05ac40ba4e39547e2d52a9dee56d7ad43ad5ba`

The source of all three structs already has the trailing comma. A rustfmt 1.9.0 probe on the same text, and on the same text with that comma deleted, keeps every non-empty struct definition vertical and writes the comma back. `struct Foo { a: i32 }` comes back broken. Empty `struct Foo {}` stays flat. The function signature collapses either way, and the comma is dropped. So the pin is what currently keeps those struct items in rustfmt's shape, and it is the wrong lever for rustfmt's struct items: rustfmt breaks them with no comma present. Unpinning every rust trail throws away three matches to buy the one signature `paren_open` already buys alone.

### The comma stays off the flat line

FINDINGS' earlier YAML attempt replaced `trail` with `opt`. The group collapsed and the comma stayed in the output, and break-only commas on lists that break for width disappeared. This shape emits the consumed separator as `IfBreak(sep, empty)`. A group that fits prints nothing. The hunks above are the corpus evidence: every collapsed list lost the comma. The unit test is the same fact on the real evaluator, at width 80 (`(a, b)\n`) and at width 4 (broken, comma present). Lists in `flow_sequence.yaml` that were already broken on width did not move, so those break-only commas are still there.

A comment on the consumed separator still pins. `decorate` emits its own `BreakParent`. The flag does not touch that path. The commas in the cited records are uncommented.

## Divergences from the brief

- The heading is line 485, and the mechanism it describes is the one in both runtimes. The pin is the `BreakParent` after a consume. The `IfBreak` is how the comma appears only on a broken group.
- The heading's "9 accepted divergences" are TOML (2), CSS (2), YAML (4), Kotlin (1). The live ledger rows that cite this weld are `toml/arrays.toml` at both widths, `yaml/flow_sequence.yaml` at both widths, `yaml/normalisation.yaml` at both widths, `kotlin/collections.kt@100`, and `rust/generics.rs@100`. No CSS review mentions the weld. Rust is absent from the heading. CSS was left pinning.
- `./test.sh` checks two markdown parse tables and then dies later, at injection parity, when the other grammars' tables are missing. They were copied from the main checkout. That is environmental. They were not regenerated.
- Printed agreement does not rise when a reviewed file starts matching. The scorer calls that stale. The "after retire" column is the agreement the retire would produce. This slice did not retire or re-approve anything.

## Recommendation

Ship the flag. Leave every package pinning. Default output stays the baseline, and the reviews that accepted the pin stay accepted.

The fact that would change it: a choice of the reference's bytes on these constructs over those accepted pins. That choice is option B below, and it is still specific constructs. It is not "unpin every trail", and it still leaves Kotlin short of ktfmt.

The decision, with the tradeoffs, is also in `.ai/trail-pin-decision.html`.

## End suite

`./test.sh` with the packages untouched, after the runtime edit, exit 0. Clippy is inside that run (`-D warnings`) and it passed. Rust and JS agree: gate 1 is 423/423 byte-identical.

- cargo: `align_pass` 8, `bench_format` 146, `docfmt` 146, `hl-rust` 22, `ts_check_trees` 28. 0 failed. The two new tests (`consuming_a_separator_without_pinning_drops_it_when_the_group_fits`, `trail_pin_defaults_to_true_and_refuses_anything_else`) are the whole of the 144 → 146 rise, and each bin compiles the library tests.
- node: `bundle.test.js` 118 pass / 0 fail (116 at baseline; the two new trail tests), `highlight.test.js` 11 / 0, `host.test.js` 19 / 0.
- python: 298 tests, OK.
- gate 3: 423 reference outputs, 1207 destructive mutations rejected.
- scorer: reference agreement 265/394. Accepted 129, stale 0, unreviewed 0, defect 0, excluded 16. Review coverage 100%.

Per language, identical to the baseline, including the widths:

| language | agreement | accepted |
| --- | --- | --- |
| YAML | 12/32 (7/16 @80, 5/16 @40) | 20 |
| Kotlin | 14/15 @100 | 1 |
| Rust | 24/36 (14/18 @100, 10/18 @60) | 12 |
| TOML | 23/30 (11/15 @80, 12/15 @60) | 7 |
| Python | 20/24 (11/12 @88, 9/12 @60) | 4 |

CSS 18/30, Go 12/16, Haskell 11/14, HTML 23/26, JavaScript 15/28, JSON 6/6, Markdown 27/34, Ruby 14/28, Scheme 3/15, TypeScript 15/32, XML 28/28. Every language: 0 stale, 0 unreviewed. Python did not move. No review hash went stale.


## Build (option B)

Dave chose option B. Three constructs pass `["trail", sep, sel, false]`. CSS, Kotlin, JavaScript, and TypeScript stay pinning.

### Rebase

`wt/trail-pin` is rebased onto `wt/trail-min` at `19556cf`. Merge-base is that commit.

Conflicts were `DESIGN.md` (twice) and `docs/onboarding/LEDGER.md`. `rust/src/eval.rs`, `rust/src/pkg.rs`, `runtime-js/bundle.js`, and `runtime-js/bundle.test.js` merged without a conflict. Both features are in the tree: the pin operand, and `trail_min` including the loader parity (`present_value`, format gates before value checks, `json_integer`) and the `macro_invocation` `verbatim` route unless the macro is `vec`.

`DESIGN.md`'s trail paragraph keeps the optional pin and trail-min's tally wording (at least `trail_min`, default 2; Rust and JavaScript declare 1). It was not edited again after the opt-in. The opcode note already says what `false` does.

`LEDGER.md` row 28 keeps the trail-min figure, +511 B (20,506 → 21,017). The measurement commit had joined row 29 onto the end of that row. This build splits it back into its own row.

Runtime gzip of the pin, `len(gzip.compress(bundle.js, 9))`, remeasured on this base: raw 75,914, gzip **21,222 B**. From trail-min's 21,017 that is **+205 B**. The earlier +195 B (20,683 → 20,878) was against the pre-loader `bundle.js`. Package gzip, not part of that figure: TOML 540 → 545 B, YAML 852 → 854 B, Rust 2,597 → 2,607 B.

`cargo fmt --all --check` still wants to reflow `align.rs` and `ts/doc.rs`. Those diffs predate this branch. trail-min left them. `rustfmt --edition 2021 --check` on `eval.rs` and `pkg.rs` is clean. `./test.sh` does not run `cargo fmt`.

### Opt-in

- TOML `rules.array`: `["trail", ",", "*", false]`
- YAML `defs.flow_brackets`: `["trail", ",", "named", false]`
- Rust `defs.paren_open` only: `["trail", ",", "named", false]`

The other ten Rust `trail`s still omit the operand.

### Scores

Before, packages still pinning, `./harness/score.py .` on the rebased tree: 265/394, accepted 129, stale 0, unreviewed 0. Gate 1 423/423. Same per-language lines as the control suite above, including CSS 18/30.

After the three opt-ins, the retirements, and the two re-approvals:

| language | before | after |
| --- | --- | --- |
| TOML | 23/30 (11/15 @80, 12/15 @60), accepted 7 | 25/30 (12/15 @80, 13/15 @60), accepted 5 |
| YAML | 12/32 (7/16 @80, 5/16 @40), accepted 20 | 14/32 (8/16 @80, 6/16 @40), accepted 18 |
| Rust | 24/36 (14/18 @100, 10/18 @60), accepted 12 | 25/36 (15/18 @100, 10/18 @60), accepted 11 |

Those three scores are 0 stale and 0 unreviewed. The full after-score, including every language that did not opt in, is the end suite below.

### Hashes

Retired, because the case now agrees:

- `toml/arrays.toml@80` `9e076e377cd80bf7215968223051234389ac2f3cdb63d3710ee7b4aaf3eb0419`
- `toml/arrays.toml@60` `cdd5f1a61e0ccaa87e8f0a7e391a8f5b2808c0e135732352d6f3c6b3dbc83478`
- `yaml/flow_sequence.yaml@80` `4ca593dcfaa6aaf6193569e329fc42f5297d1aaef3546ae04d9b12925ed4ade8`
- `yaml/flow_sequence.yaml@40` `f5d8702e9ce70c1abafb6b463508470c346427a277c8333e89ab953c56cb1f6e`
- `rust/generics.rs@100` `850bcf405912d794ce77cb4151580b4454b6fef3b8405c847a92df1840e02080`

Re-approved, design limit, reviewer `grok (trail-pin)`. Both widths share the new hash `eaa74c596efdc88a4a06103e50725ba8064bf9d36d635cacec218a042f157aff`. The old hash was `3f6373d135952e41b00ead155d1e95e8210c6ff3a8fef3842855c4416d31fa4c`.

- `yaml/normalisation.yaml@80`
- `yaml/normalisation.yaml@40`

The new hunk at both widths is the same three changes, and the comma is not one of them. `trailing` is `[1, 2, 3]` on both sides. The nested-sequence comment and the comment before `port` stay indented with the preceding list item. The explicit key stays `? explicit` / `: value` against prettier's `explicit: value`. That is entries 9 and 4, which the old reason already cited. (Wrong about entry 4; see Review fixes: `drop` deletes the `?`, and the package now does.) Entry 3's comma pin is gone from the diff, so the reason was rewritten to say so. Nothing was left stale.

### Divergences from the brief

- The expected review counts matched: TOML 2 retired, Rust 1 retired (`generics.rs@100`), YAML `flow_sequence` retired at both widths, YAML `normalisation` re-approved at both widths rather than left stale.
- The brief's baseline counts are trail-min's tip: library tests 146 per bin, `bundle.test.js` 118, Python 298. This branch already added two library tests and two bundle tests on the older base. After the rebase those sit on top of 146 and 118, so the suite should print 148 and 120. The end suite records whatever it actually prints.
- The pin's gzip delta on this base is +205 B, not the pre-rebase +195 B.
- `DESIGN.md` needed no further edit after the opt-in.
- CSS was not opted in. Kotlin was not opted in. No JavaScript or TypeScript trail was changed.

## End suite (option B)

`./test.sh` exit 0. Clippy is inside that run (`-D warnings`) and it passed. Rust and JS agree: gate 1 is 423/423.

- cargo: `align_pass` 8, `bench_format` 148, `docfmt` 148, `hl-rust` 22, `ts_check_trees` 28. 0 failed. The 148 is the library tests in both bins. Trail-min's tip was 146. The two pin tests (`consuming_a_separator_without_pinning_drops_it_when_the_group_fits`, `trail_pin_defaults_to_true_and_refuses_anything_else`) are the extra two, and the two trail-min tests (`trail_min_boundary_rows_agree_on_stdout_and_the_exact_refusal`, `a_macro_invocation_keeps_its_source_punctuation`) are in the same 148.
- node: `bundle.test.js` 120 pass / 0 fail (118 at `19556cf`, plus the same two pin tests), `highlight.test.js` 11 / 0, `host.test.js` 19 / 0.
- python: 298 tests, OK.
- gate 3: 423 reference outputs, 1207 destructive mutations rejected.
- scorer: reference agreement 270/394. Accepted 124, stale 0, unreviewed 0, defect 0, excluded 16. Review coverage 100%.

Per language, after the opt-in. The three that moved are TOML, YAML, and Rust. Every other language matches the pre-opt-in score on this rebase, including accepted and stale, which is the byte-identity check:

| language | agreement | accepted | stale |
| --- | --- | --- | --- |
| CSS | 18/30 (10/15 @80, 8/15 @40) | 12 | 0 |
| Go | 12/16 @80 | 4 | 0 |
| Haskell | 11/14 @80 | 3 | 0 |
| HTML | 23/26 (11/13 @80, 12/13 @40) | 3 | 0 |
| JavaScript | 15/28 (9/14 @80, 6/14 @40) | 13 | 0 |
| JSON | 6/6 (3/3 @80, 3/3 @60) | 0 | 0 |
| Kotlin | 14/15 @100 | 1 | 0 |
| Markdown | 27/34 (14/17 @80, 13/17 @40) | 7 | 0 |
| Python | 20/24 (11/12 @88, 9/12 @60) | 4 | 0 |
| Ruby | 14/28 (9/14 @80, 5/14 @40) | 14 | 0 |
| Rust | 25/36 (15/18 @100, 10/18 @60) | 11 | 0 |
| Scheme | 3/15 @80 | 12 | 0 |
| TOML | 25/30 (12/15 @80, 13/15 @60) | 5 | 0 |
| TypeScript | 15/32 (10/16 @80, 5/16 @40) | 17 | 0 |
| XML | 28/28 (14/14 @80, 14/14 @40) | 0 | 0 |
| YAML | 14/32 (8/16 @80, 6/16 @40) | 18 | 0 |

Unreviewed is 0 in every language. Nothing was left stale.

## Review fixes

Sol reviewed e4029c3 (`.ai/review-trail-pin.md`): merge after fixes, P2 and
P3. Grok started P3 and ran out of usage with the tree dirty; Claude (Opus 5.5)
finished both.

### P3: the pin refusal is identical in both runtimes

Rust checked the pin before the separator and selector, and printed the pin
with serde's `Display`; JS checked it last and used `JSON.stringify`. Rust now
parses `sep` and `sel` first. Both runtimes name the JSON type, not the value
(`` `trail` pin must be a boolean, got a number ``). A value display cannot be
shared: `JSON.parse` has already lost the spelling of `1.0`, `-0.0` and
`[1.0]`, and the two displays order object keys differently.

Sol's seven cases are in both suites, written as JSON text so the numbers
reach the loader unparsed. Rust drives `serde_json::from_str::<Package>`, the
call `Package::load` makes, and strips serde's ` at line L column C` suffix the
way the review stripped the CLI's path prefix. JS drives `format`. Against
HEAD's production code, Rust failed six of the seven and JS four: the two
ordering cases already matched in JS, and `null` printed `got null` in both.
That row is coverage, not a regression test.

Grok's Rust loop did not compile (`expect_err` needs `Package: Debug`); fixed
with `.err().expect(...)`. Two unreachable arms dropped from the JS helper.

`./test.sh` also failed on Sol's commit: the review named the gitignored
web data link as a backticked path, which `test_repo_layout` rejects. Reworded.

### P2: the explicit `?` was never a limit

Sol is right. Both re-approvals said linearity forbids deleting the explicit
`?`. `drop` deletes declared punctuation, `?` is declared, and the manifest's
`optional_tokens` already permits its removal. My earlier account and
FINDINGS 3's build note repeated the claim.

Fixed in `packages/yaml.json`. A new def, `implicit_key`, picks its first
branch when the pair has `:` and its key is one plain scalar whose leaf has no
line break. `block_mapping_pair` then drops `?` and emits `:` directly.
Otherwise it behaves as before. Implicit pairs take the same path as before,
because `drop` does nothing when there is no `?`.

Probed in both runtimes at 80 and 40, with gate 3 run on each output:

| input | output | gate 3 |
| --- | --- | --- |
| `? explicit\n: value` | `explicit: value` | ok |
| `- ? k\n  : v` | `- k: v` | ok |
| `? &x k\n: v` | `&x k: v` | ok |
| `? k\n:` | `k:` | ok |
| `? k\n: - a\n  - b` | `k:\n  - a\n  - b` | ok |
| `? explicit # c\n: value` | `explicit: # c\n  value` (idempotent) | ok |
| `? explicit\n# c\n: value` | `explicit:\n  # c\n  value` | ok |
| `? a\n  b\n: value` (multi-line key) | unchanged, `?` kept | ok |
| `? "q"\n: value` (quoted key) | unchanged, `?` kept | ok |
| `? # c\n  explicit\n: value` | **refused**: comment on the dropped `?` | — |

The last row is the cost. Comments attach in the runtime and no predicate can
see them, so the rule cannot avoid a `?` that carries one. Before the fix that
input formatted; now `drop`'s comment guard refuses it. Ruby's `;` drop accepts
the same trade. Quoted keys keep their `?`. Prettier drops it there too, so that is
a remaining divergence, left out to keep the change to plain scalars, the
only key the corpus holds.

Two base bugs turned up and are unchanged: `? k` with no `:` is refused, and a
block-sequence key (`? - a\n  - b\n: v`) loses its indentation and fails gate 3
(not checked against the corpus, which has neither).

Scores: 270/394, unchanged. `normalisation.yaml` still has the two entry 9
comment hunks at both widths, so its rows were re-approved at the new hash
`b9dcced0…`, with a reason that cites only entry 9. YAML 14/32, TOML 25/30,
Rust 25/36. YAML package 854 → 933 B. Corrected in FINDINGS 3 and 4,
`harness/languages/yaml.toml`, `corpus/reports/yaml/report.md`, and the two
lines above.

### End suite (review fixes)

`./test.sh` exits 0: Rust 148, JS 120, Python 298, same counts as before. The
new cases extend the existing trail-pin tests rather than adding tests. Clippy
with `-D warnings` is clean. `./harness/score.py .`: gates 0–3 423/423, stale
0, unreviewed 0.

## Merge with main

Merged `main` at 2ee7969 (trail_min, FINDINGS 21, plus per-construct
`ignore-suffix`, FINDINGS 6) with a merge commit. No rebase. The code merged
cleanly. Three files conflicted, as `git merge-tree` predicted:

- DESIGN: main's `ignore-suffix` paragraph, rewrapped to this branch's
  80-column reflow.
- LEDGER: main renumbered trail_min to row 29, after fits-suffix's row 28. I
  took main's row 29 as it stands, and this entry is now **row 30**. Its gzip
  column keeps its own figures, adds the review fixes' +164 B runtime
  (21,222 → 21,386, unreported in the review-fixes hand-back), and states the
  merged figures the way row 29 does. Merged runtime is 21,684 B against main's
  21,322 (+362). Merged packages: TOML 545 B, YAML 948 B, Rust 2,595 B. All
  were measured with level-9 gzip, which reproduces main's 21,322. The
  "row 28" in the Rebase section above refers to the old numbering.
- `harness/reviews/formatter/yaml.jsonl`: a row-wise three-way merge. Each
  side's retirements stand (`flow_sequence.yaml` at both widths here;
  `keys.yaml@40` and `nested.yaml@40` on main), each side's re-records stand
  (`comments`, `kitchen` and `tags` at 40 from main; `normalisation` at both
  widths from here). No row was changed by both sides.

Re-judging: the scorer reports 0 stale and 0 unreviewed. Every remaining
review's hash equals the merged output, so each reason was written against
exactly these bytes. Entries 3 and 6 touch disjoint YAML hunks. I still read
every YAML reason, and every TOML and Rust reason mentioning pins, suffixes or
trails. None calls the entry 3 pin or the explicit `?` a limit, and none calls
entry 6 open where main closed it. Nothing was re-recorded.

Scores: **275/394**, against main's 270. TOML 23 → 25 (`arrays.toml` at both
widths), YAML 14 → 16 (`flow_sequence.yaml` at both widths), Rust 24 → 25
(`generics.rs@100`). That is entry 3's own +2/+2/+1 with no overlap: main's
YAML gains were `keys.yaml@40` and `nested.yaml@40`, both trailing-comment fit
cases, and this branch's were the flow-sequence comma pin. Every other language
is unchanged from main (Ruby 17/28). Gates 0–3 are 423/423.

`./test.sh` exits 0: Rust 153, JS 122, Python 298. Rust `#[test]`
declarations went 193 at the base → 198 on main and 195 here → 200 merged. JS
went 118 → 120 / 120 → 122. Both sides' tests are present. Clippy with
`-D warnings` is clean.
