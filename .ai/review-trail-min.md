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

## Round 2

Reviewed 2026-10-15: fix commits `e77ee0c` and `19556cf`, the complete
1,235-insertion diff from `8ce733f`, and the done-note from “Macro punctuation”
onward. Read-only review except this appended report. The original P1 case and
the fixture compilation supplied by the orchestrator are accepted evidence;
those compiler checks were not repeated.

### 1. P1 — the spelling `vec` does not identify the standard macro

Location: `packages/rust.json:765`. The exception still sends an arbitrary
macro through the punctuation-synthesizing list builder when its name happens
to be `vec`. A local definition can shadow the prelude macro. This leaves the
same one-argument regression relative to main that Round 1 required fixing.

Exact input, width 30:

```rust
macro_rules! vec { ($x:ident) => {}; }
vec!(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa);
```

Observed output, identical in the real Rust and JavaScript formatters:

```rust
macro_rules! vec { ($x:ident) => {}; }
vec!(
    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,
);
```

The input compiles with `rustc --edition 2021 --crate-type lib`; current output
fails with **no rules expected `,`**, while matching `$x:ident`. The main
package, evaluated with the unchanged default-2 behavior, emits:

```rust
macro_rules! vec { ($x:ident) => {}; }
vec!(
    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
);
```

That output compiles. Expected: preserve the macro's source punctuation; the
exact unchanged input is a sufficient correct output. The reproducer's tree
was derived from the committed one-identifier fixture by renaming both `m`
identifiers to `vec` and rebasing byte ranges, then passed through both actual
formatters. Compiler checks establish the change in macro matching.

**Fix:** preserve punctuation for every invocation unless macro identity and
grammar can actually be established. With this syntax-only interface,
`verbatim` for all macros, or a whitespace-only macro builder that retains
every source comma, is sound. Add the shadowed-name case to the fixture.
Restoring threshold 2 for `vec` would still corrupt multi-item custom macros.
The standard `vec!` list forms permit a trailing comma; its repeat form has a
semicolon and falls through the existing token-tree guard to `verbatim`.
The demonstrated unsafe form is a valid invocation of a different macro named
`vec`, which the text predicate cannot distinguish.

### 2. P2 — diagnostic parity remains incomplete outside the shared table

Locations: `runtime-js/bundle.js:382`–407, `rust/src/pkg.rs:349`–357.
`shownTrailMin` cannot reproduce serde_json's display from a parsed JavaScript
number. It loses integer-versus-float spelling and exact unsafe integer digits;
the claim that integral numbers at or above 2^64 are the only difference is
false. Nonempty objects also differ in key order.

Exact input: use the shared fixture's `template`, splice the following raw
JSON value as `trail_min`, and use its `root` at width 4. Both CLIs refuse with
exit 1 and empty stdout. These are the exact loader payloads after the common
prefix `` `trail_min` must be a non-negative safe integer, got ``:

| Raw value | Rust suffix | JavaScript suffix |
| --- | --- | --- |
| `-1.0` | `-1.0` | `-1` |
| `9007199254740993` | `9007199254740993` | `9007199254740992` |
| `9007199254740992.0` | `9007199254740992.0` | `9007199254740992` |
| `1e-6` | `1e-6` | `0.000001` |
| `18446744073709551615` | `18446744073709551615` | `1.8446744073709552e+19` |
| `{"b":1,"a":2}` | `{"a":2,"b":1}` | `{"b":1,"a":2}` |
| `[-1.0]` | `[-1.0]` | `[-1]` |

Expected: byte-identical refusal payloads for identical raw packages. For
example, a value-independent diagnostic
`` `trail_min` must be a non-negative safe integer `` in both loaders avoids
the information loss. Alternatively define a shared canonical renderer in
both runtimes, rather than trying to infer Rust's representation in JS.
Add the rows above to the shared table and assert the chosen common payload.
As in Round 1, Rust's existing CLI `malformed package <path>:` wrapper is
excluded when comparing loader payloads.

**No existing table row disagrees.** All 24 rows passed both the real Rust
CLI/JS formatter comparison and their own fixture tests. The table does cover
absence, null, 1.0, 1e0, -0, -1, 1.5, strings, empty containers, booleans,
MAX_SAFE_INTEGER and larger values, plus three format-gate precedence cases.
Its selected spellings miss the disagreements above. Null presence, integral
spellings, safe-integer acceptance and the original format-1/null bypass are
fixed. An additional overflow probe (`1e309`) also differs at JSON parsing
(Rust rejects an out-of-range number; JS parses Infinity and reports `got null`);
the finite examples above establish this finding without depending on that
broader parser difference.

### 3. P2 — validation order agrees on format gates, but not on values

Locations: `rust/src/pkg.rs:277`–310, `runtime-js/bundle.js:523`–538.
The fixture checks gates on otherwise well-typed headers. It does not cover
simultaneously invalid values. Rust checks overlaps before `trail_min`, while
JS checks `trail_min` before overlaps; their tab conflict checks surround the
new value check in opposite orders too.

Exact package:

```json
{"format":"et-doc-rules/4","indent":2,"tokens":[],"rules":{},"comments":["c"],"whitespace_nodes":["c"],"trail_min":null}
```

Exact tree, width 80, also used for the next probe:

```json
{"language":"toy","source":"","root":{"type":"file","start":0,"end":0}}
```

Observed: Rust refuses with
`` `whitespace_nodes` and `comments` must not overlap ``; JS refuses with
`` `trail_min` must be a non-negative safe integer, got null ``.

Second exact package:

```json
{"format":"et-doc-rules/4","indent":2,"tokens":[],"rules":{},"tab_stop":1,"tab_indent":true,"trail_min":null}
```

Observed: Rust refuses with
`` `trail_min` must be a non-negative safe integer, got null ``; JS refuses with
`` `tab_stop` and `tab_indent` both spell the indent; pick one ``.
All four invocations exit 1 with empty stdout. Expected: the same first error
in both runtimes. For example, adopting Rust's order yields the overlap error
for the first package and the `trail_min` error for the second. Align the value
check order and add both raw packages to the shared fixture.

The comment that every format gate runs before any value check is also too
broad: Rust deserializes typed fields before entering `TryFrom`. With format 1,
`comment_gap: -1` and `trail_min: 1`, Rust rejects the negative usize during
deserialization while JS reports the `trail_min` format gate. Typed-header
deserialization predates these fixes; the two v4 cases above isolate the new
field's remaining ordering problem.

### Fix scope, score and tests

The conservative fallback deliberately loses whitespace formatting for
non-`vec` macro invocations that main previously formatted: they retain their
original spacing and wrapping, including over-width lines. Qualified standard
calls such as `std::vec!` also take this fallback. That is a defensible tradeoff
for preserving arbitrary token syntax, and was allowed by Round 1. It does
not make a spelling-based exception sound.

Using the current JS evaluator with the main, pre-fix and current package
snapshots, I visited all **423 corpus width cases**: no output changed between
pre-fix and current. Applying the manifest's incomparable-file exclusions gives
**265/394 overall, Rust 24/36**, versus main's 263/394 and Rust 22/36. Thus the
unchanged-score claim is correct relative to the pre-fix branch. It measures
the existing corpus, which lacks the shadowed-`vec` case. This was an output
comparison against frozen references, not a rerun of the scorer's other gates.

The new tests do exercise production code. Rust parses raw text into `Package`
through its actual deserializer, checks exact errors, then calls `run` on the
real evaluator for accepted rows. JS parses the same raw text and calls exported
`format`, which loads the package and evaluates it. Macro tests load the shipped
Rust package and format the committed trees. Neither test reimplements the
acceptance predicate or comma rule. The existing one-item discriminator still
distinguishes threshold 1 from an ignored header. The gaps are fixture coverage,
not fake test paths; compilation is external evidence, not asserted by the new
macro unit test itself.

Inspected every file in the fix diff. The large part is the 852-line macro CST
fixture, the 99-line header table and fixture-driving tests. No additional
independent blocker was found beyond the three findings above. The done-note,
REVIEW guard entries and FINDINGS closure overstate completeness until these
remaining cases are covered.

Validation: Rust `docfmt` unit suite **146 passed**; JS bundle suite **118
passed**. Builds, caches and temporary probes were kept under `/tmp`; the JS
suite used an identical temporary copy with the newly built Rust binary at its
expected relative path and test isolation disabled for this environment.
`rustfmt --edition 2021 --check` on the two changed Rust sources and the fix
diff's whitespace check passed. Python probes used `uv run`.
The six `ProseRoutesResolveTests` passed with the appended report.
black, taplo, shfmt and ormolu are not installed; their checks were not run.
No full `./test.sh`, reference regeneration, push or other agent CLI was run.

**merge after fixes** — remove the unsound `vec` name exception, make invalid
`trail_min` diagnostics identical beyond the selected examples, and align its
value-validation order with the other headers.
