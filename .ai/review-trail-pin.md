# Review: trail pin, option B

Reviewed `e4029c34938a4e64eeeb92b78594dbd54520ef41` against `19556cf` on 2026-10-15. **Verdict: merge after fixes.** The three opt-ins behave as intended on supported syntax, and all five retirements are honest. The two YAML re-approvals repeat a false limitation; malformed-package diagnostics also diverge between runtimes. No new P1 or source-semantic regression attributable to dropping the pin was found.

## P2 — Both YAML re-approvals incorrectly say the IR cannot delete `?`

Locations: `harness/reviews/formatter/yaml.jsonl:11` and `:12`; the corresponding claims in `.ai/done-trail-pin.md`'s “Build (option B)” section.

Both `yaml/normalisation.yaml@80` and `@40` have the claimed current hash:

```text
eaa74c596efdc88a4a06103e50725ba8064bf9d36d635cacec218a042f157aff
```

The bytes and comment-placement explanation are accurate. The sentence “Linearity still forbids deleting the explicit ?” is false at this HEAD. `drop` exists in both evaluators, `?` is declared punctuation in `packages/yaml.json`, and `harness/languages/yaml.toml:88` explicitly permits its removal through `optional_tokens = [",", "?"]`.

Exact input, tested at widths 80 and 40:

```yaml
? explicit
: value
```

Observed output from both shipped packages:

```yaml
? explicit
: value
```

Expected reference output, and observed output from both real evaluators with a scratch package:

```yaml
explicit: value
```

The scratch package replaces only `rules.block_mapping_pair` with:

```json
["seq", ["drop", "?"], ["child", "f:key"], ["tok", ":"],
 ["opt", "f:value", ["group", ["indent", ["line"], ["child", "f:value"]]]]]
```

This produces the expected minimal output and passes the real gate-3 signature comparison. A second scratch experiment retained the shipped value expression instead; on the entire `normalisation.yaml` input, it removes the explicit-key hunk in both runtimes and still passes gate 3. The two comment-placement hunks remain. These are demonstrations of expressibility, not a proposed unconditional deletion policy for complex keys or commented markers.

**Required correction:** re-judge both rows with a truthful rationale. The remaining comment hunks can still cite entry 9. The plain explicit-key hunk is expressible and requires a package fix or an explicit choice to retain it; it cannot be justified by a missing IR capability. Correct the accompanying account too. A matching content hash verifies the output pair, not the truth of its review reason. The false claim existed at the base, but this branch explicitly re-approved it, making this a finding about the requested re-approvals.

## P3 — The new operand rejects the same types, but refusal diagnostics differ

Locations: `rust/src/pkg.rs:889` and `runtime-js/bundle.js:326`.

Use this exact tree at width 80:

```json
{"language":"toy","source":"","root":{"type":"list","start":0,"end":0}}
```

Use this package template, substituting each expression below for `EXPR`:

```json
{"format":"et-doc-rules/1","indent":2,"tokens":[","],"rules":{"list":EXPR}}
```

Observed diagnostic bodies, excluding the Rust CLI's package-path prefix; both runtimes exit nonzero and emit no formatted output:

| Exact expression | JavaScript | Rust | Expected common diagnostic |
| --- | --- | --- | --- |
| `["trail",42,"named","flat"]` | `expected a string, got 42` | `` `trail` pin must be a boolean, got "flat" `` | `expected a string, got 42` |
| `["trail",",","bad-selector","flat"]` | `` unknown selector `bad-selector` `` | `` `trail` pin must be a boolean, got "flat" `` | `` unknown selector `bad-selector` `` |
| `["trail",",","named",{"b":1,"a":2}]` | `` `trail` pin must be a boolean, got {"b":1,"a":2} `` | `` `trail` pin must be a boolean, got {"a":2,"b":1} `` | One agreed spelling, for example Rust's sorted-object spelling |

Raw JSON numbers also expose different representations: a pin of `1.0` produces `got 1` in JS and `got 1.0` in Rust; `-0.0` produces `got 0` versus `got -0.0`; `[1.0]` produces `got [1]` versus `got [1.0]`. Expected output in each case is a shared type-refusal diagnostic and no formatted text. A value-independent message would avoid needing to recover numeric spelling lost by `JSON.parse`.

Rust checks the pin before parsing the separator and selector; JS checks those first. Rust displays `serde_json::Value`; JS uses `JSON.stringify`. Acceptance/rejection agrees: omitted means true, explicit true pins, false unpins, and tested nulls, strings, numbers, arrays, and objects are all refused. This is a diagnostic-parity defect, not an acceptance or formatting-semantic defect. Align the validation order and error representation, and add malformed-operand cases to both runtime tests.

## Verified behavior and limits

The package diff opts out exactly TOML `rules.array`, YAML `defs.flow_brackets`, and Rust `defs.paren_open`. The other ten Rust trails retain the default. CSS and Kotlin remain unchanged. Both evaluators consume the source separator and call `decorate` on `IfBreak(sep, nil)`; only the additional pin-controlled `BreakParent` disappears.

Real parsed inputs were generated with the harness and its pinned TOML, YAML, and Rust grammars. The following table gives exact inputs and outputs from both runtimes, also the expected behavior for this option:

| Input (JSON string spelling) | Width | Observed and expected output (JSON string spelling) |
| --- | --- | --- |
| `"x = [1, 2,]\n"` | 100 | `"x = [1, 2]\n"` |
| `"x = [1, 2,]\n"` | 8 | `"x = [\n  1,\n  2,\n]\n"` |
| `"x: {a: 1, b: 2,}\n"` | 100 | `"x: { a: 1, b: 2 }\n"` |
| `"x: {a: 1, b: 2,}\n"` | 8 | `"x:\n  {\n    a: 1,\n    b: 2,\n  }\n"` |
| `"fn f(a: i32, b: i32,) {}\n"` | 100 | `"fn f(a: i32, b: i32) {}\n"` |
| `"fn f(a: i32, b: i32,) {}\n"` | 20 | `"fn f(\n    a: i32,\n    b: i32,\n) {}\n"` |

Comments on consumed separators still pin. At width 100, these exact input/output pairs agree between runtimes and with the base:

```text
Input:  "x = [\n  1, # tail\n]\n"
Output: "x = [\n  1, # tail\n]\n"

Input:  "x: [\n  1, # tail\n]\n"
Output: "x:\n  [\n    1, # tail\n  ]\n"

Input:  "fn f(a: i32, // tail\n) {}\n"
Output: "fn f(\n    a: i32, // tail\n) {}\n"
```

Attachment assigns the same-line comment to the preceding comma; `decorate` emits its own `BreakParent`. Rust block comments, comments before closing delimiters, and leading collection comments were also preserved and kept the enclosing collections broken.

Additional probes covered TOML arrays of inline tables, nested arrays, arrays inside inline tables, `[[things]]` entries containing arrays, and multiline strings. All TOML probe outputs loaded with `tomllib` to the same values. YAML probes covered nested flow mappings/sequences, anchors/aliases, flow pairs, comments, and multiline quoted/plain scalars. Supported outputs preserved gate-3 signatures. The attempted block sequence `x: [\n  - a\n]\n` and block scalar `x: [|\n  a\n]\n` are rejected by the input parser; they do not establish support for block content inside flow collections.

Rust `self` and `&self` probes collapsed safely. Some requested edge cases expose existing base limitations:

- `fn f(#[cfg(unix)] x: i32,) {}\n` is refused by both runtimes, at this HEAD and the base, with ``rule for `parameters` wants the token `,` but found `parameter` ``. Attributes are separate named siblings, so the current list rule expects a comma between attribute and parameter.
- `extern "C" { fn f(x: i32, ...); }\n` is refused for missing `foreign_mod_item`; evaluating the parsed parameters subtree directly is refused for missing `variadic_parameter`. Both refusals also occur at the base. The same applies with a source comma after `...`.
- `impl X { fn f(&'a mut self, x: i32,) {} }\n` at width 100 emits `"impl X {\n    fn f(&'amut self, x: i32) {}\n}\n"`. Expected parameter spelling is `&'a mut self`. The base already emits `&'amut self` in a broken signature. Gate 3 rejects both; repeated formatting further merges the spelling to `&'amutself`. This is an inherited spacing bug in `self_parameter`, not a consequence of consuming the comma without a pin. At widths 20 and 8, current and base output are identical.

Thus the probe evidence supports safety of the opt-out on supported constructs, with no new semantic failure found. It does not support a blanket claim that every Rust parameter form is already handled correctly.

## Review hashes, scores, and tests

Each retired hash was independently reproduced from the base JS evaluator and base packages, and each current output was compared byte-for-byte with its frozen reference using both runtimes:

| Retired case | Reproduced old hash | Current result |
| --- | --- | --- |
| `toml/arrays.toml@80` | `9e076e377cd80bf7215968223051234389ac2f3cdb63d3710ee7b4aaf3eb0419` | Exact reference match |
| `toml/arrays.toml@60` | `cdd5f1a61e0ccaa87e8f0a7e391a8f5b2808c0e135732352d6f3c6b3dbc83478` | Exact reference match |
| `yaml/flow_sequence.yaml@80` | `4ca593dcfaa6aaf6193569e329fc42f5297d1aaef3546ae04d9b12925ed4ade8` | Exact reference match |
| `yaml/flow_sequence.yaml@40` | `f5d8702e9ce70c1abafb6b463508470c346427a277c8333e89ab953c56cb1f6e` | Exact reference match |
| `rust/generics.rs@100` | `850bcf405912d794ce77cb4151580b4454b6fef3b8405c847a92df1840e02080` | Exact reference match |

Both YAML re-approvals reproduce old hash `3f6373d135952e41b00ead155d1e95e8210c6ff3a8fef3842855c4416d31fa4c` and new hash `eaa74c596efdc88a4a06103e50725ba8064bf9d36d635cacec218a042f157aff`. Their remaining differences are exactly the two indented section-comment hunks and the explicit-key hunk; `trailing: [1, 2, 3]` matches. P2 concerns their rationale, not their hashes.

Independent results:

- All 423 frozen-tree/width invocations produce byte-identical current Rust and JS output. Comparing against the actual base JS bundle and packages changes exactly seven invocations: the five retired cases and two YAML re-approvals. Every other language is byte-identical, which was checked directly rather than inferred from equal scores.
- The real `score.reference_agreement` reports **270/394**, accepted **124**, stale/unreviewed/defect **0**, excluded **16**. TOML **23→25/30**, YAML **12→14/32**, and Rust **24→25/36** are correct.
- The real scorer's coverage, runtime agreement, idempotence, and non-destruction gates pass **100/100** for the three opted-in languages, including the two incomparable Rust invocations.
- Gzip level 9 on the actual base/current bundles gives **21,017→21,222 bytes**, exactly **+205 B**.
- Rust `cargo test --bin docfmt`: **148 passed**. `cargo clippy --all-targets -- -D warnings`: passed. JS bundle suite: **120 passed**, running unchanged copies in scratch space with the freshly built Rust binary at the test suite's expected path.
- `runtime-js/bundle.test.js:889` calls `format` through `run`; `rust/src/eval.rs:2031` loads a package and invokes the real formatter. Both assert `(a, b)\n` at width 80 and `(\n  a,\n  b,\n)\n` at width 4 from the same source-comma list. Both also cover adding a comma when the source lacks one. The discriminating evaluator tests are real and adequate for this behavior; their validation cases miss P3.

Python ran through `uv run` with bytecode writes disabled. Builds, experimental packages, and test copies stayed under `/tmp/review-trail-pin`; no implementation or ledger file was edited. The worktree's existing untracked `.grammars` link and generated web data link were left alone.

Black, taplo, shfmt, and ormolu are not installed. Retirement checks used the committed reference outputs; they did not regenerate those references. Installed prettier is 3.8.3, versus frozen YAML references from 3.9.6, so those references were also treated as frozen. Installed rustfmt 1.9.0 matches the manifest; regenerating `generics.rs@100` independently matched the committed reference. The complete `./test.sh`, Python unit suite, and destructive-mutation sweep were not rerun; the checks above are the verification actually performed.
