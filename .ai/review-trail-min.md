# Review: FINDINGS 21, trail_min

Reviewed 2026-10-15: `69bc53b..f775704`, branch `wt/trail-min`.
Read `.ai/done-trail-min.md`, the diff, `DESIGN.md`, the standing checks in
`REVIEW.md`, the evaluator/loader paths, package call sites and tests.
Applied the review-craft skill. Two blocking findings remain.

## 1. P1 — single-argument macros can stop compiling

Locations: `packages/rust.json:7`, `packages/rust.json:772`,
`rust/src/eval.rs:788`, `runtime-js/bundle.js:1637`.

The package-wide threshold reaches `token_tree` through `paren_list`. A token
tree containing only one identifier passes the existing `all` guard. When its
group breaks, the new threshold invents a comma that an arbitrary macro need
not accept. This is a new semantic regression on the one-item case, beyond the
pre-existing risk for longer macro lists. The done-note's macro exception is
real; the absence of a corpus instance does not make it safe to ignore.

Exact input, width 30:

```rust
macro_rules! m { ($x:ident) => {}; }
m!(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);
```

Base formatter output:

```rust
macro_rules! m { ($x:ident) => {}; }
m!(
    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
);
```

Current output, identical in Rust and JavaScript:

```rust
macro_rules! m { ($x:ident) => {}; }
m!(
    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,
);
```

The input and base output both compile with `rustc --crate-type lib`.
Both current outputs fail with **no rules expected `,`**, while matching
`$x:ident`. rustfmt 1.9.0 at width 30 preserves the invocation's punctuation:

```rust
macro_rules! m {
    ($x:ident) => {};
}
m!(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);
```

**Fix shape:** stop arbitrary macro token trees from using a list builder that
synthesizes punctuation. A macro-specific builder can preserve every source
comma while changing whitespace; `verbatim` is the conservative alternative.
Cover an arm that forbids a trailing comma, and preserve source commas too.
This does not require a per-rule numeric threshold: macros need punctuation
preservation, rather than a different minimum list length. Do not merely
restore threshold 2 on macros and claim the general punctuation risk is solved.

## 2. P2 — the new header's loaders disagree

Locations: `rust/src/pkg.rs:249`, `rust/src/pkg.rs:340`,
`runtime-js/bundle.js:383`; coverage in `rust/src/pkg.rs:1354` and
`runtime-js/bundle.test.js:864` misses the boundary cases.

Exact shared package template (omit `trail_min` for the missing-field case,
otherwise insert the raw JSON spelling in the table):

```json
{
  "format": "et-doc-rules/4",
  "indent": 2,
  "tokens": ["(", ")", ","],
  "rules": {
    "list": [
      "group", ["tok", "("],
      ["indent", ["soft"],
        ["each", "named", ["seq", ["tok", ","], ["line"]]],
        ["trail", ",", "named"]],
      ["soft"], ["tok", ")"]
    ]
  }
}
```

Exact tree, width 4:

```json
{"language":"toy","source":"","root":{"type":"list","start":0,"end":0,"children":[{"type":"(","start":0,"end":0,"text":"("},{"type":"name","start":0,"end":0,"text":"aaaaaa"},{"type":")","start":0,"end":0,"text":")"}]}}
```

For compactness, **N** below is stdout `"(\n  aaaaaa\n)\n"`, exit 0;
**C** is stdout `"(\n  aaaaaa,\n)\n"`, exit 0. Every refusal exits 1 and
has empty stdout. Refusal text below is the loader payload: the Rust CLI
additionally prefixes `malformed package <package-path>: `, an existing CLI
difference, not a defect introduced here.

| Raw header value | Rust | JavaScript |
| --- | --- | --- |
| absent | N | N |
| `0` or `1` | C | C |
| `2` | N | N |
| `9007199254740991` | N | N |
| `null` | N | refuses: `` `trail_min` must be a non-negative integer, got null `` |
| `1.0` or `1e0` | refuses: `` `trail_min` must be a non-negative integer, got 1.0 `` | C |
| `-0` | refuses: `` `trail_min` must be a non-negative integer, got -0.0 `` | C |
| `9007199254740992` | refuses: `` `trail_min` must be a non-negative safe integer `` | refuses: `` `trail_min` must be a non-negative integer, got 9007199254740992 `` |
| `18446744073709551616` | refuses: `` `trail_min` must be a non-negative integer, got 1.8446744073709552e+19 `` | refuses: `` `trail_min` must be a non-negative integer, got 18446744073709552000 `` |
| `"1"` | refuses: `` `trail_min` must be a non-negative integer, got "1" `` | refuses: `` `trail_min` must be a non-negative integer, got 1 `` |
| `[]` | refuses: `` `trail_min` must be a non-negative integer, got [] `` | refuses: `` `trail_min` must be a non-negative integer, got  `` |
| `{}` | refuses: `` `trail_min` must be a non-negative integer, got {} `` | refuses: `` `trail_min` must be a non-negative integer, got [object Object] `` |

Both refuse `-1`, `1.5`, `true` and `1e100` with matching payloads. Large
valid thresholds do not allocate: they only participate in the tally comparison.

There is also a version-gate bypass: with the template changed to format 1
and `"trail_min": null`, Rust emits N; JavaScript refuses with
`` `trail_min` requires package format et-doc-rules/4 ``. `Option<Value>`
deserialization collapses explicit null into absence before Rust checks the
format. Other declared values in the probe correctly require version 4.

Error precedence differs too. Exact package:

```json
{"format":"et-doc-rules/1","indent":2,"tokens":[],"rules":{},"trail_min":1,"whitespace_nodes":[]}
```

On `{"language":"toy","source":"","root":{"type":"file","start":0,"end":0}}`
at width 80, Rust refuses with
`` `whitespace_nodes` requires package format et-doc-rules/2 or later ``;
JavaScript refuses with `` `trail_min` requires package format et-doc-rules/4 ``.
Both stdout streams are empty. The new field is checked at different positions.

**Fix shape:** preserve present null in Rust using a presence-aware deserializer;
gate all declarations before validating their value. Accept mathematical safe
integers consistently, including integral decimal/exponent spellings and zero;
`json_integer` in `rust/src/pkg.rs:484` already implements this convention.
Use a common diagnostic for invalid types and unsafe values, or define a shared
canonical value renderer; raw Rust JSON display and JS string coercion cannot
guarantee parity. Align validation order. Add a shared raw-JSON table and exact
message assertions in both runtimes; Rust's new `contains` assertions violate
the existing standing check and do not guard complete refusal text.

`trail_min: 0` itself is consistent: it enables synthesis even when the tally
is zero. With the same rule, an empty list tree and width 0, both runtimes emit
`"(\n  ,\n)\n"`. This follows the literal minimum-threshold contract; package
rules must bypass `trail` for empty lists if that punctuation is inappropriate.
The shipped packages do so and neither declares 0.

## Answers to the remaining questions

**Format bump: correct.** `DESIGN.md:325` explicitly requires a format-string
bump for a layout-affecting header because older loaders drop unknown fields.
The earlier `whitespace_nodes` introduction (`dcb790a`) required format 2,
including an empty declaration; `source_partitions` (`a0735f8`) required 3.
Version 4 is cumulative, and refusing even an explicit default 2 follows that
presence-based convention. Earlier unversioned fields are documented hazards,
not a reason to repeat the hazard. The explicit-null hole above must be fixed.

**Four re-approvals: honest.** I reproduced base output using the existing
runtime with the base Rust package and explicit threshold 2. No changed runtime
behavior besides the threshold applies to these cases. Crucially, all four
reproduced old hashes equal the old ledger hashes, and all four current hashes
equal Grok's replacements. The references are unchanged. Every old-to-new hunk
was inspected:

| Case | Complete change from base output |
| --- | --- |
| `closures.rs@100` | Commas after `\|record\| record.payload()` in `filter_map`, and `\|(index, payload)\| format_record(index, payload)` in `map`. |
| `closures.rs@60` | Commas after `\|record\| record.is_visible()` in `filter`, `\|payload\| transform_payload(payload)` in `map`, and the final `format_record` closure in `map`. |
| `kitchen.rs@60` | Comma after `Action::Remove(key.clone())` in `store.apply`. |
| `widths.rs@60` | Comma after `positive` in `filter`. |

All are single-argument calls already broken by the base formatter. The
reference keeps these argument lists flat (it adds a closure block for the final
`closures.rs@60` map). No indentation, line break, comment or other token moved.
Thus these are additional symptoms of the same accepted chain-layout limits,
not newly hidden causes. The separate macro regression is outside these four
records and outside the scored corpus.

**Tuple-field grouping: correct ownership fix.** `IfBreak` follows the current
printer mode; an ungrouped tuple-field list inherits a broken enum's mode.
An independently fitting field list needs its own group, just like arguments
and type arguments. `kitchen.rs@100` is byte-identical to the base and reference.
At width 30, `enum E { A(String), B(u32, u64), C() }` now formats exactly like
rustfmt, keeping all three variant field lists flat inside the broken enum;
the base split `B`'s second field at the enum indentation. There is no reason
to change global `IfBreak` semantics. The other ungrouped trailing-comma sites
are deliberate: function parameters follow their signature, and where/brace
lists contain hard breaks. The new rule could use the existing `paren_list`
definition instead of copying its expansion; that is an optional simplification.
It does not establish universal rustfmt agreement on long field lists.

**Discriminating test: real and sufficient for ignoring the header.**
`rust/src/eval.rs:1979` loads an actual `Package`, then goes through
`run` → `run_on` → `format_tree` → `format`. The JS test at
`runtime-js/bundle.test.js:853` calls the exported real `format` function.
The tree and rule are identical, and width 4 forces a break. A hardcoded
`tally > 1`, or a loader that leaves the threshold at 2, emits N and fails
the assertion expecting C. Changing the format string as well as the numeric
header does not weaken that check: version 4 with an absent field also emits N,
as independently probed. The test does not cover invalid header boundaries,
macro punctuation or tuple-field ownership.

**TypeScript: consistent.** It declares neither the field nor format 4, so the
old default 2 and the one-item `*` workaround still apply. Versioning guards
declared capabilities, not language names. The unchanged outputs verified by
Dave are expected. Converting its four one-item definitions is optional follow-up
work, not a missing requirement of this change.

## Small fix, validation and scope

Fixed only the stale `trail` opcode description in `DESIGN.md:601`: it still
claimed every package required more than one selected child, contradicting the
new header paragraph. It now describes `tally >= trail_min`, default 2 and
the Rust/JavaScript opt-in to 1. Added the durable loader/macro lessons to
`REVIEW.md`. Runtime, package and test fixes remain for the author.

Used existing formatter binaries; did not rebuild them or run `./test.sh`.
Ran focused CLI probes over 36 header cases, an empty-list threshold-zero case,
the simultaneous-invalid-header case, the four re-approvals and `kitchen.rs@100`.
Parsed the macro reproducer with the cached pinned Rust grammar, compared both
runtimes and rustfmt, and compiled the input/base/current outputs to establish
the semantic regression. Also checked fitting and long enum tuple-field layouts.
One discarded field probe reached a pre-existing tuple-struct semicolon refusal;
it is unrelated to this change and is not counted as a finding.
The six `ProseRoutesResolveTests` passed after staging the new report, and
`git diff --cached --check` passed for the three review changes.

Accepted Dave's verified score: 265/394 overall, Rust 24/36, other languages
unchanged, zero stale/unreviewed. Those results do not cover the blockers above.
No push and no agent CLI were run.

**merge after fixes** — preserve macro token punctuation; align `trail_min`
presence/numeric validation, refusal text and validation order between runtimes,
with shared boundary coverage. The stale `DESIGN.md` paragraph is fixed here.
