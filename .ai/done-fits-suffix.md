# fits-suffix — FINDINGS 6, ignore trailing-comment suffixes

Worktree `wt/fits-suffix` at base `69bc53b`. Another worktree owns `trail_min`; this note does not touch it.

## Baseline (`./test.sh`, before any edit)

The first invocation exited immediately: the gitignored markdown parse tables were absent. Copied that blob directory from the sibling checkout (17 files). That copy is gitignored and is not part of the change. The second invocation is the baseline. Exit 0. Clippy clean (no warnings printed, script `set -e`).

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

Entry 3 (`trail` pins via `BreakParent`) and entry 15 (one layout per group) are unchanged. `paren` and `autoparen` build groups the mode cannot name, so they take the header flag too. Fill's own `fits` calls still count suffixes: fill is not a group (FINDINGS 33). A `GroupMax` cap is the group's own span and gets the same flag.

Runtime gzip, `len(gzip.compress(runtime-js/bundle.js, 9))`: **20506 → 21124 B (+618 B)**. Ledger row 28. Format 4 is required only when the header field is present. Mode-only packages stay on their current format.

## Revert check

Done, then restored. With the `fits` suffix arm forced to count the comment again (the flag left in place but ignored):

- Rust `doc::tests::a_group_can_ignore_a_trailing_comment_when_it_fits_flat` failed: left `"ab\ncd # x"`, right `"ab cd # x"` (`doc.rs` printer test, width 5, mode on).
- Rust `eval::tests::a_flat_group_keeps_a_trailing_comment_only_when_told_to_ignore_it` failed the same way, through `format()`: left `"ab\ncd # x\n"`, right `"ab cd # x\n"`.
- JS `a flat group keeps a trailing comment only when told to ignore it` failed: actual `"ab\ncd # x\n"`, expected `"ab cd # x\n"`.

The skip is what those tests measure. Both files were restored; the skip is back.

## Groups chosen

The mode is on the group whose flat-or-broken decision is the entry-6 hunk. Shared defs got it when the reference's behaviour is the construct's, not one file's.

- **YAML.** The non-block value arm of `block_mapping_pair` (`["group", "ignore-suffix", ["indent", ["line"], …]]`), and the group inside `flow_brackets`. The scalar pairs (`host`, `listen_address`, `dashed-key`, `"true"`, `as_string`) are that value group. `listen: { … }` and `primary: { ok: 1 }` also need the flow-mapping group, and `flow_sequence` shares `flow_brackets`, which is the same construct. The block-scalar and `block_node` arms were left alone: `tagged_block: !!str |` is a hard break (entry 10).
- **Ruby.** Both arms of `assignment`, the `binary` group, `bracketed`, and `braced`. Assignment is the `short =`, `mixed =`, `result =`, `configure` is the call's `argument_list` which uses `bracketed` when the source has parens, `row = { … }` uses `braced`, `simple = a + b` uses assignment plus `binary`, and the find pattern uses `bracketed`. `spaced`, `operator_assignment`, `call`, and the exceptions group were left alone: the remaining chain hunks carry no suffix.
- **Rust.** `fill_capped` (the numeric/identifier array arm) and a new `array_capped` for the other array arm, copied from `paren_capped` with the mode added. `paren_capped` is also `arguments`, so it stayed as it is. `normalize.rs` takes `fill_capped` for `[1, 2, 3, 4]`.
- **JavaScript.** The `assign` def and the `binary_expression` group. `const result = a + b` is an `assign` whose value is a binary. `fill_list` and the other list groups were left alone: the other hunks in `comments.js` are entry 9.
- **TypeScript.** No group. At width 40 the overflowing comment lines already match prettier (`const value: number = 1`, `second: string`, `const result = x as unknown as U`, the enum members). The remaining hunks are a leading `|` the opcodes cannot emit as a break-only token, comment attachment, and `Promise< /* inside */ string >`, which an interior `BreakParent` pins. Ignoring a suffix cannot create that leading pipe, and it cannot unpin an interior `BreakParent`.

## Three-way table

Off was scored on the new runtime with no package edit. It matches the 2026-10-10 baselines: YAML 12/32, Ruby 14/28, Rust 22/36, JavaScript 15/28, TypeScript 15/32. Overall 263/394, stale 0. Python 20/24, TOML 23/30, and every other language matched that same off score.

The scorer's agreement counter does not move when a *reviewed* file starts agreeing: that case is `stale` until `review_formatter.py --retire`. The effective column counts those resolved files as agreement. Header and per-construct resolved the same six files and changed the same nine others. After retiring the six, per-construct is the effective column. Header was scored and reverted; it is not the tree.

| Language | off | header (effective) | per-construct (effective) |
| --- | --- | --- | --- |
| YAML | 12/32 | 14/32 | 14/32 |
| Ruby | 14/28 | 17/28 | 17/28 |
| Rust | 22/36 | 23/36 | 23/36 |
| JavaScript | 15/28 | 15/28 | 15/28 |
| TypeScript | 15/32 | 15/32 | 15/32 |

Resolved, now agreeing, reviews retired: `yaml/keys.yaml@40`, `yaml/nested.yaml@40`, `ruby/collections.rb@40`, `ruby/comments.rb@40`, `ruby/normalisation.rb@40`, `rust/normalize.rs@60`.

JavaScript's counter stays 15/28 because `comments.js@40` still diverges on the entry-9 hunks. The final hunk, `const result = a + b; // …`, now matches.

Package gzip (`gzip.compress` level 9, per file): JavaScript 2634 → 2646 (+12), Ruby 1944 → 1959 (+15), Rust 2564 → 2584 (+20), YAML 852 → 867 (+15). TypeScript, Python and TOML unchanged.

## Differing files (header vs per-construct)

None. The 16 entry-6 files were formatted under both configurations. Header bytes equal per-construct bytes on every one, including `typescript/comments.ts@40`, which also equals off. Every other scored file stayed on its off review hash under both configurations (the only stale cases were these, and the two stale sets were the same fifteen files). The groups listed above are the ones whose suffix changes a scored decision. Turning the flag on for every other group moved nothing in this corpus.

## Regressions against off

None. `unreviewed` stayed 0. No previously-agreeing file changed. Python, TOML, and every language that did not opt in stayed at the off counts, and their package gzip did not move.

The nine files that changed and still diverge, same bytes under header and per-construct, re-approved `design limit` with the remaining hunk named:

- `yaml/comments.yaml@40`. Scalar pairs stay flat. Left: the comment after `[`, and section comments indented inside the mapping (entry 9).
- `yaml/kitchen.yaml@40`. `listen: { host: 0.0.0.0, port: 8443 }` stays flat. Left: the anchor, the long URLs, and the end comment (entries 9 and 10).
- `yaml/tags.yaml@40`. `as_string: !!str 123` stays flat. Left: `tagged_block: !!str |` (entry 10).
- `ruby/chains.rb@40`. `short = user.name.upcase` stays flat. Left: the long call chain, which carries no suffix.
- `ruby/long_sequences.rb@80`. `configure(...)` stays flat. Left: the sum chain (entry 8), which carries no suffix.
- `ruby/nesting.rb@80`. `row = { … }` stays flat. Left: the hash-in-hash cascade (entries 2 and 10).
- `ruby/operators.rb@40`. `simple = a + b` stays flat. Left: the operator chains (entry 8), which carry no suffix.
- `ruby/patterns.rb@40`. `xs in [*, Integer => n, *]` stays flat. Left: the hash pattern's alignment under `in` (entry 1).
- `javascript/comments.js@40`. `const result = a + b; // …` stays flat. Left: `/* inline */` as a suffix of `2`, and the opener-line `//` as a suffix of `[` (entry 9).

## Divergences from the brief

- TypeScript got no mode. See Groups chosen. The header, which covers every group, also left every TypeScript file byte-identical, so this is not a missed group.
- Header and per-construct are byte-identical on the scored corpus, so the numbers do not favour a spelling. The tree is the per-construct packages, which is what the brief says to commit. Both spellings still work.
- `paren` and `autoparen` take the header flag. The mode cannot name those groups. Fill's `fits` calls still count a suffix.
- Six resolved reviews were retired and nine changed ones re-approved, same verdict, so `./test.sh` does not fail on stale records.

The blob copy in the baseline section is environment, not a product change.

## Recommendation

**Question.** Which spelling should a merged package use?

**Option A, per-construct mode** (this is the committed tree). `["group", "ignore-suffix", …]` on the groups listed above.

- Costs a mode on each construct that should overflow, and a later group is not covered until someone names it. This corpus's gains are YAML +2 files, Ruby +3, Rust +1, the JavaScript final hunk, and no TypeScript file.
- Buys those gains with no other scored file moving. A group that should count the comment, the black/taplo direction, stays on the default.
- Forecloses nothing inside this corpus. A future file whose deciding group is outside the set above keeps counting the comment.

**Option B, package header.** `ignore_suffix: true` and format `et-doc-rules/4`, every group.

- Costs the format bump, and every group in the package stops counting comments, including groups this corpus never showed a suffix on. That extra scope changed zero bytes here. There is no per-group way to turn the flag back off while the header is on: the two spellings OR.
- Buys one switch, so a future group is covered with no further package edit.
- Forecloses a construct in that package that should count the comment.

**Recommendation.** Keep A. B scored the same and regressed nothing, and it bought no file A missed. A is the smaller change, and it leaves a group free to count the comment. The fact that would change this: a scored file where a group outside the set above is the one whose suffix decides, and the reference keeps that line flat. B would win that file and A would miss it.

## Review fixes

Sol's review (`350324f`) was merge after removing the unused package-wide
`ignore_suffix` header and the format 4 that existed only for it. Dave had
chosen per-construct. This removes that header from both runtimes.

Gone: the package field, the reader and the format-4 gate, the eval OR of
the header into every `group`, and the same default on the groups `paren`
and `autoparen` build. Maximum format is 3 again. `et-doc-rules/4` is an
unknown format in both loaders, and that spelling is now one of the
refusal cases. The mode parser, the printer flag, and the three
discriminating tests stay. Mode on at width 5 is `ab cd # x`; mode off, and
mode on at width 4, break. The header assertion on those tests is gone.

A stray `ignore_suffix` field is an unknown header. Both loaders already
drop unknown headers, so JSON `null` no longer splits them (Rust used to
treat it as absent; JavaScript refused it).

`DESIGN.md` describes the mode and formats 1–3. FINDINGS entry 6 records
the choice and the removal. The body's claim that the IR could not express
either choice is now past tense, so it does not contradict the update.
LEDGER row 28 is `+279 B`.

Gzip, `len(gzip.compress(bytes, 9))` of `runtime-js/bundle.js`:

| JS runtime | gzip |
| --- | ---: |
| Base `69bc53b` | 20,506 B |
| Reviewed `350324f` | 21,124 B |
| After this removal | 20,785 B |

That is 339 B off the reviewed runtime, and +279 B over the base. Sol's
temporary copy was 20,789 B, a saving of 335 B, leaving +283 B. This
committed source is 4 B smaller. The scorer prints the same 20,785 B.

`./test.sh` exited 0. Clippy was clean (`-D warnings`).

| Suite | Before | After |
| --- | ---: | ---: |
| `align_pass` | 8 | 8 |
| `bench_format` | 148 | 147 |
| `docfmt` | 148 | 147 |
| `hl-rust` | 22 | 22 |
| `ts_check_trees` | 28 | 28 |
| `runtime-js/bundle.test.js` | 117 | 116 |
| `runtime-js/highlight.test.js` | 11 | 11 |
| `web/js/host.test.js` | 19 | 19 |
| Python unittest | 298 | 298 |

The Rust before-counts are `cargo test -- --list` on `350324f`. The JS
before-count is Sol's 117 at that commit. Each drop is the deleted header
test: one library test, linked into both `bench_format` and `docfmt`, and
one JS test. The printer test, the Rust `format()` test, and the JS
`format()` test are still in those totals.

Scorer: 269/394, stale 0, unreviewed 0. YAML 14/32, Ruby 17/28, Rust
23/36, JavaScript 15/28, TypeScript 15/32.

### Divergences from the review

- The ledger figure is +279 B, not Sol's +283 B. Same gzip convention. The
  gap is this source against the temporary copy.
- `et-doc-rules/4` was added to the unknown-format refusal lists. Restoring
  the expected-format string already refuses it; the extra case names the
  version that was removed.
- Ruby `chains.rb@40` still says "hunk" in the singular. Sol noted that
  both chains share the already-named dot-chain cause, so the reason was
  not rewritten.
- `docs/gate-narrowing.md` still sketches a future format 4 for
  `syntax_view` and `list_layouts`. That proposal is a different header,
  not the removed `ignore_suffix` support.
- The parenthesized-expression opt-in and the JavaScript review reason are
  Sol's, in `350324f`, and were left as committed.
- The review's off-corpus limits (Ruby helper call sites without a fresh
  reference, and no claim to have audited every JavaScript group) and the
  comment-swallowing check were bounds, not defects. No further group was
  opted in.
