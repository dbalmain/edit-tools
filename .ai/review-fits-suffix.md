Independent review of `wt/fits-suffix`, base `69bc53b`, implementation through `083b143`, 2026-10-15. Read `.ai/done-fits-suffix.md` and the implementation diff. Dave's choice is the per-construct operand.

The fit mode is sound. The unused header should be removed before merge: it adds a public policy and a format version with no consumers, costs more than half the runtime increase, and currently violates runtime parity. Two small review fixes are included: a corrected JavaScript divergence reason and an additional, reference-supported JavaScript parenthesized-expression opt-in. No runtime implementation was changed by this review.

**1. Runtime parity and the header.** The per-construct implementation agrees in the two printers. The flag belongs to the current fit measurement. Traversing a nested group during that measurement keeps this flag; printing that nested group subsequently makes its own decision with its own flag. Consequently an opted-in outer group does not automatically opt in its descendants. Both implementations skip suffixes reached through the local work stack and through `rest`, retain the forced-break check, and pass the flag to the separate GroupMax span check. Later punctuation and other code still count. A cap can still break a group whose ordinary width check passes.

I compared 10,881 direct printer runs: 1,209 documents at widths 0, 1, 4, 5, 8, 10, 20, 40 and 80. These included explicit nested groups with opposite flags, suffixes on `rest`, suffixes inside a capped group, caps that still force a break, forced groups, fill, conditional breaks, and Unicode text, plus deterministic generated compositions. There were zero differences. A further 48 public loader/printer runs covered the mode alone, both fraction orders, duplicate options, unknown modes, out-of-range fractions, null/boolean/object operands, and a misplaced mode after a body expression. Acceptance and successful output agreed; the bad-mode diagnostic agreed apart from the Rust CLI's package-path wrapper. These experiments complement the matching control flow; they are not an exhaustive proof over arbitrary inputs.

The header is a separate, confirmed parity failure. Minimal package:

```json
{"format":"et-doc-rules/4","indent":2,"ignore_suffix":null,"rules":{"file":["seq"]}}
```

Input tree, width 80:

```json
{"language":"toy","source":"","root":{"type":"file","start":0,"end":0}}
```

Rust succeeds with `"\n"`; JavaScript refuses with `` `ignore_suffix` must be a boolean, got null ``. Rust's `Option<Value>` treats JSON null as absent. This also bypasses Rust's header-version presence check at older formats.

Remove the unused header and v4 support rather than repairing and retaining them. Remove the package fields, reader/gating helpers, eval default/OR, and implicit `paren`/`autoparen` propagation; restore maximum format 3 and its expected-format tests. Keep the explicit group flag, mode parser and printer changes. Relevant paths: `rust/src/pkg.rs`, `rust/src/eval.rs`, `runtime-js/bundle.js`, and `runtime-js/bundle.test.js`. Update the current contract in `DESIGN.md`, the entry-6 update in `docs/onboarding/FINDINGS.md`, and row 28 of `docs/onboarding/LEDGER.md`. The done-note can remain the historical experiment record. Unknown headers already have the existing loader treatment; there is no need to retain v4 just to reserve this unused experiment. A global OR also cannot express a group that should count suffixes within an opted-in package, which makes it a poor substitute for the chosen explicit policy.

**2. All changed reviews.** Independently regenerated old and new outputs using the old/new JS runtime and package snapshots, then checked each remaining review hash against `sha256(ours + reference)`. All nine changed hashes and all six retirements check out. Exactly 15 reference-bearing corpus runs change from the base, and all 15 are these records. Every change removes a suffix-driven break; no new corpus divergence is hidden.

| Re-approved case | Change attributable to this feature | Remaining divergence checked |
| --- | --- | --- |
| `yaml/comments.yaml@40` | `host` and `listen_address` values stay flat | Opener comment and section/end-comment attachment, entry 9 |
| `yaml/kitchen.yaml@40` | `listen` flow mapping stays flat | Anchor/URL hanging layout, entry 10; end-comment attachment, entry 9 |
| `yaml/tags.yaml@40` | `as_string: !!str 123` stays flat | Tagged block indicator remains on a new line, entry 10 |
| `ruby/chains.rb@40` | `short = user.name.upcase` stays flat | Both `long` and `names` call-chain layouts; existing dot-chain limit, no suffix on those lines |
| `ruby/long_sequences.rb@80` | `configure(...)` stays flat | Sum-chain packing, entry 8 |
| `ruby/nesting.rb@80` | `row = { ... }` stays flat | Hash-in-hash cascade, entries 2/10 |
| `ruby/operators.rb@40` | `simple = a + b` stays flat | Existing arithmetic/boolean operator-chain packing, entry 8 |
| `ruby/patterns.rb@40` | Find pattern stays flat | Hash-pattern alignment under `in`, entry 1 |
| `javascript/comments.js@40` | Final assignment stays flat | Both attachment hunks, entry 9, AND `3, 4` packing in a commented list, entry 34 |

The last record's new reason had dropped the existing entry-34 cause. That was incomplete attribution, not a newly introduced output defect. Fixed `harness/reviews/formatter/javascript.jsonl` to name both causes, keeping the output hash and verdict. Ruby's chain reason uses a singular “hunk”, but both affected chains have the same already-named cause.

The six retired records now equal their committed references: `yaml/keys.yaml@40`, `yaml/nested.yaml@40`, `ruby/collections.rb@40`, `ruby/comments.rb@40`, `ruby/normalisation.rb@40`, and `rust/normalize.rs@60`.

**3. Construct policy and off-corpus probes.** The selected constructs have reference support, and the rules dispatch on syntax rather than filenames or particular spellings. This is a sensible first set, not complete coverage of every reference group.

Fresh reference probes used locally cached Prettier **3.9.9**, while the committed manifest pins **3.9.6**; the fresh Prettier results therefore supplement the pinned corpus rather than claiming an exact-version rerun. Rustfmt **1.9.0** matches the manifest. Ruby `require "syntax_tree"` fails and `stree` is absent, so no fresh Ruby formatter result is claimed.

- YAML: at width 40, fresh scalar, tagged scalar, flow sequence, flow mapping and nested flow cases all retain a fitting code span despite an overlong trailing comment. Examples include `fresh: plain`, `fresh: !!str 123`, `list: [alpha, beta]`, `map: {foo: alpha, bar: beta}`, and `outer: {inner: [alpha, beta]}`, each followed by ` # this trailing comment is intentionally longer than the chosen width`. Both opted-in value and delimiter groups are needed for the nested forms. A genuinely long sequence still breaks. Its existing extra break after the mapping colon remains identical with the feature off and on; this is not evidence for changing the block-node arms.
- Ruby: the committed references independently show assignment/binary overflow in `comments.rb` and `operators.rb`, bracketed mixed-array overflow in `collections.rb`, bracketed call overflow in `long_sequences.rb`, bracketed find-pattern overflow in `patterns.rb`, braced hash overflow in `nesting.rb`, and scalar-assignment overflow in `normalisation.rb`. Both assignment arms and the shared bracket/hash helpers are justified beyond a single file. The additional helper call sites, such as method parameters and hash patterns, have not received fresh off-corpus validation here; that is the explicit confidence limit of the missing reference.
- Rust: at width 60, fresh arrays of numbers, identifiers, calls and nested arrays stay flat under long trailing comments when their code/cap permits it. This exercises both `fill_capped` and `array_capped`; the latter is not just a special case for `normalize.rs`. Keeping array policy separate from shared argument parentheses is reasonable. A long identifier array still breaks; its existing short-element fill mismatch against rustfmt is byte-identical off/on.
- JavaScript: fresh declaration, ordinary assignment, call-valued declaration, and return-binary probes support ignoring a trailing comment at width 40. A binary whose code is too wide still breaks. An interior block-comment call retains its existing entry-9 divergence unchanged. However, a parenthesized binary exposed an incomplete opt-in, detailed below.

Exact off-corpus JavaScript input, width 40:

```js
const nested = (alpha + beta) * gamma; // this trailing comment is intentionally longer than the chosen width
```

At `083b143`, both runtimes produced:

```js
const nested = (
    alpha + beta
  ) * gamma; // this trailing comment is intentionally longer than the chosen width
```

Prettier 3.9.9 produces the input as one line. With the feature off, our output was instead:

```js
const nested =
  (alpha + beta) *
  gamma; // this trailing comment is intentionally longer than the chosen width
```

The opted-in assignment/binary groups were still followed by an unopted parenthesized-expression group measuring the suffix on `rest`. This is a compositional gap in package coverage, not a printer parity bug. Included the small fix in `packages/javascript.json`: add `ignore-suffix` to the existing parenthesized-expression group. Both runtimes now equal the one-line reference on this probe. All corpus outputs remain the reviewed bytes; this costs **7 B package gzip** relative to `083b143`, and no runtime bytes. It does not claim to finish auditing every JavaScript group.

**4. Comment swallowing and entry 33.** Ignoring width does not flush or print a suffix early. Decoration still emits `Suffix` plus `BreakParent`; an interior break parent still pins enclosing groups. More importantly, the existing `Line`/`Soft`/`Hard` printer branch still forces a break whenever suffixes are queued, regardless of group mode. Fill's own fit calls still count suffixes and use the forced-flat check. The skip cannot bypass the entry-33 safety break.

Direct tests in both real printers with an opted-in flat `a b` group followed by a `// note` suffix and more code gave:

```text
No separator before later text: a b; MORE_CODE() // note
Line separator before later text: a b // note\nMORE_CODE()
```

In the first case later code is written before the deferred suffix; in the second case the separator flushes the suffix and breaks. Code is not emitted after the comment on that line. The existing entry-33 JS regression passes, and an additional direct opted-in fill case keeps the trailing comment and the next item's leading line comment on separate lines in both runtimes. The generated parity cases included this interaction. TypeScript's `comment_fill.ts` still runs through the same flush path. No new comment-swallowing defect found.

**5. Discriminating tests.** Confirmed independently, using temporary copies without changing the checkout's runtimes. Replacing only the conditional suffix skip with unconditional measurement makes all three fail: the Rust direct-doc test, the Rust `format()`/eval test, and the JS public `format()` test. The public tests use a source-backed tree with the comment as a sibling of the grouped statement, so decoration puts the suffix on `rest`; these exercise the actual evaluator and printer. The failing result is `ab\ncd # x` instead of `ab cd # x` (with a final newline in the public formatting tests). Restoring the skip passes. The width-4 assertions also prove that ordinary code width is still enforced.

**6. Runtime size.** Measured using the scorer's `len(gzip.compress(bytes, 9))` convention:

| JS runtime | gzip |
| --- | ---: |
| Base `69bc53b` | 20,506 B |
| Reviewed implementation | 21,124 B |
| Temporary copy with header/v4/default propagation removed | 20,789 B |

That mechanical cleanup saves **335 B**, leaving **+283 B** for the explicit mode instead of +618 B. The temporary header-free runtime produced identical output to the reviewed runtime on all **423 reference-bearing corpus runs**, with the selected packages. This is a measured cleanup shape, not a committed runtime patch; final bytes and ledger wording should be updated after applying it. The remaining parser/flag/fit cost is proportionate; no minification or broader printer rewrite is warranted for this review.

Validation completed: Rust unit suites **8 + 148 + 148 + 22 + 28 passed**, clippy all targets with `-D warnings` passed, and **117 JS bundle tests passed**. The JS suite was rerun after the package fix. Node's child-isolated test invocation reports an environment-level failure here; `node --test --test-isolation=none runtime-js/bundle.test.js` runs the suite successfully. Cargo used a temporary writable cache populated from the local archives. Eighteen off-corpus trees were also formatted by both public runtimes with identical results. Checked the six retired and nine changed records again after the two small fixes, and `git diff --check` passes. I did not rerun `./test.sh` or the full scorer; Dave's independently verified **269/394, 0 stale, 0 unreviewed** remains the score evidence, and the output comparison confirms these review fixes do not change corpus bytes.

**merge after fixes** (remove the unused `ignore_suffix` header and format-v4 support, including tests/current documentation and the measured ledger cost).
