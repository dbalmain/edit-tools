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

Baseline gate in progress, log /tmp/htmlc-baseline.log. Before counts pending.
Implementation, discriminating tests, mutation check, generated artifacts,
ledger verdicts and final gate still pending. No verdict recorded yet.
