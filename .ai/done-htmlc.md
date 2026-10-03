# Inline HTML comments in reflowed markdown prose

Started 2026-10-04 Sydney, branch wt/htmlc, base c025737. No push.

## Step zero

Using tree-sitter-markdown==0.5.1 and tree-sitter through the repository's
pinned grammar interface, the original comments.md paragraph parses as:

```
(document (section (paragraph (inline))))
```

Handwritten Prettier @40 output:

```
Paragraph with an
<!-- inline html comment --> in the
middle of the text.
```

Block tree:

```
(document (section (paragraph (inline)) (html_block) (paragraph (inline))))
```

The html_block's exact bytes are `<!-- inline html comment --> in the\n`.
Thus `in the` leaves paragraph text. Matching that break would change semantics.
The inline tree for the original paragraph is `(inline (html_tag))`.
`<span>x</span>` produces two html_tag nodes. The straddling example
`> a <!-- b\n> c --> d` produces one html_tag spanning the owned continuation.

## Design decision

Admit only html_tag ranges whose bytes are a complete `<!--…-->`, protected
whole. Other raw HTML stays refused. Freeze only the gap before an atom
starting with the comment opener; preserve any container continuation within
that atom. Ending a line after a complete comment opens no block, so the gap
after it remains layout. This permits the blockquotes@80 join and wrapping
following prose without recreating Prettier's HTML-block reclassification.

## Brief divergences / environment findings

The inline node kind is html_tag, shared with other HTML (anticipated in brief).
The first sandboxed baseline attempt stopped at node highlight tests; a separate
uv attempt could not write its cache, and a /tmp cache attempt could not fetch
packages under restricted networking. The required gate is now running with
approved execution access; no test gate is being skipped. No main checkout or
other worktree has been touched.

## Validation and ledger

The approved baseline gate stopped at a pre-existing documentation-path test:
.ai/done-containers.md names a generated, gitignored directory as though it were
a tracked route. The seeded blobs exist, but the path guard checks tracked
files. Reworded that historical sentence without changing its meaning; this
one-line done-note repair is necessary for the required gate. Baseline rerun
pending; additional baseline probes are running on unchanged production code.
Implementation, discriminating tests, mutation check, generated artifacts,
ledger verdicts and final gate still pending. No verdict recorded yet.

## Baseline counts (production unchanged)

After the one-line historical-note repair, ./test.sh exited 0 with zero warnings.
Rust: 8 + 142 + 142 + 22 + 28 = 342 tests.
JS: formatter 113, highlight 11, host 19 = 143 tests.
Harness: 292 tests. Corpus gates 0–3: 423/423 each, including runtime parity.
Gate 3: 423 references, 1207 destructive mutations rejected, 9447 useful
adversarial mutations, 0 generic/override disagreements, 11 injection cases.
Injection parity: 24/24; secondary grammar parity: 3747/3747.
Prose: 5650 eligible paragraphs, 144 parsed files (1 unparseable), 756
reflow-reparse checks, 3515 inline-oracle checks, 6304 producer paragraph
verdicts, 84 runtime/idempotence checks. Counts include this tracked done-note.

Fresh-binary diff confirms five differing locations in the three fixtures.
With default unified-diff context, comments@40's two locations combine into
one hunk, giving four unified hunks overall. Thus “five hunks” in the brief
means five locations, not five default-context unified hunks.
The real gate3.signature also rejects the handwritten Prettier reclassification.

Ledger IDs are per fixture/width, so four @40 locations require three verdicts.
The manifest's file-level incomparable declarations must remain: @40 reference
outputs are structurally destructive, and reference validation cannot accept
those. Their reasons will be updated from “separate slice” to the measured
reparse. blockquotes@80 can match while its file remains excluded at all widths.
There are no existing ledger rows for these three excluded fixtures to retire.
