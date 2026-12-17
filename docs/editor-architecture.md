# How the editor fits together

The browser editor is three layers that meet only in a host page:

1. **vici** holds the text and decides what each key does. It draws nothing.
2. **`editor-js/`** puts vici in a web page: the view, the `:` line, completion,
   diagnostics and a language-server client.
3. **The language layer** parses, formats and highlights source text. It knows
   nothing about editing.

![EDITOR-MAP: what the parts are, and who uses whom](diagrams/editor-map.svg)

`editor-js/` and the language layer never import each other. A host page
connects them, usually by passing a function such as `formatText` to the editor.

| Part                   | Where                                      | Runs in               | How a consumer gets it                           |
| ---------------------- | ------------------------------------------ | --------------------- | ------------------------------------------------ |
| vici                   | its own repo, [vici][vici]                 | anything; no DOM      | npm, `@dbalmain/vici`; also a Rust crate         |
| The editor             | `editor-js/`                               | the browser           | git install of `editor-js/` at a pinned commit   |
| Parser                 | `harness/ts_*.mjs`                         | browser and Node      | not packaged; `web/gen.py` copies it             |
| Formatter, highlighter | `runtime-js/`, with a Rust twin in `rust/` | browser, Node, native | not packaged; `web/gen.py` copies the JavaScript |
| Language registry      | `web/js/lang.js`                           | the browser           | not packaged                                     |
| Markdown editor        | `web/js/markdown.js`                       | the browser           | not packaged                                     |

[vici]: https://github.com/dbalmain/vici

All layers count offsets in UTF-8 bytes. Only the language-server messages use
UTF-16 positions, and `lsp-client.js` converts them.

## vici: the editing core

Holds the buffer, cursor, modes, undo history, registers, marks and macros.

The API is one main call: `editor.handleKey(key)` changes the buffer and returns
a list of effects. An effect is something the host must know about or do:

| Effect                                                   | What the editor does with it             |
| -------------------------------------------------------- | ---------------------------------------- |
| `edit`                                                   | autoindents, shifts colours, tells hooks |
| `prompt`                                                 | opens the `:` line                       |
| `mode`                                                   | ignores it and compares `mode` itself    |
| `scroll`, `bell`, `recordingStarted`, `recordingStopped` | ignores them                             |

The editor also uses `text()`, `cursor`, `mode`, `buffer`, `keymap`,
`pendingKeys()`, `jumpTo()`, `setText()`, `setIndent()`, `applyEdits()` (edits
that did not come from keys) and `editsBetween(before, after)` (the smallest
line edits between two texts).

vici stops where a host must choose a policy. So the `:` commands, autoindent,
comment continuation and `\F` are all in `editor-js/`.

## `editor-js/`: the editor

The public API is [`types/index.d.ts`](../editor-js/types/index.d.ts), explained
in [the package README](../editor-js/README.md). Anything not declared there is
internal.

| File             | What it does                                                            | Uses                                    |
| ---------------- | ----------------------------------------------------------------------- | --------------------------------------- |
| `editor.js`      | `VimEditor`: view, status line, `:` line, formatting, autoindent, hooks | vici, `host.js`, `caret-edits.js`       |
| `host.js`        | Pure rules: key names, indentation, Escape handling, span arithmetic    | nothing                                 |
| `caret-edits.js` | Splits an edit that covers the caret, so the caret keeps its character  | vici's `editsBetween`                   |
| `completion.js`  | The completion popup, the diagnostics bar, and `attachLsp`              | `VimEditor`, `host.js`, `lsp-client.js` |
| `lsp-client.js`  | `LspClient` and the LSP-to-editor conversions                           | nothing                                 |
| `editor.css`     | Layout and colours, set through `--editor-*` variables                  | nothing                                 |

A host connects to `VimEditor` in three ways:

- **Options**, set once: `text`, `language`, `indent`, `lineComment`, `format`,
  `highlight`, `onChange`, `onWrite` and a few more.
- **Methods**: `text()`, `setText()`, `applyEdits()`, `jumpTo()`, `setSpans()`,
  `setDiagnostics()`, `render()`.
- **Hooks**, through `addHook()`: `onKey`, `onEdit`, `onModeChange`, `onRender`.

### One key press

![KEYSTROKE: what happens when you press a key](diagrams/keystroke.svg)

The `:` line and the leader key are handled before vici sees the key. An `onKey`
hook can also consume a key, which is how the completion popup takes `<Tab>`.
`\F` and `:w` call the `format` option and put the result back as line edits;
`:w` then calls `onWrite`.

### With a language server

![LSP-LOOP: how a language server reaches the editor](diagrams/lsp-loop.svg)

`attachLsp(editor, client, options)` joins a `VimEditor` to an `LspClient`. The
client talks to anything with `postMessage`, normally a Web Worker that the host
page starts. `attachCompletion` and `attachDiagnostics` also work alone, with
items or diagnostics from any source.

A host that uses a language server does not need the language layer below.

## The language layer

![LANGUAGE-LAYER: from text to formatted text and colours](diagrams/language-layer.svg)

`web/js/lang.js` is the entry point in the browser. It fetches each language's
files when first needed and keeps them.

| Function                                     | Returns                                                         |
| -------------------------------------------- | --------------------------------------------------------------- |
| `parse(text, language, options)`             | a syntax tree, with code fences parsed in their own language    |
| `formatText(text, language, width, options)` | formatted text; throws `Refusal` if the tree can't be formatted |
| `guestSpans(tree, guests)`                   | colours for the embedded regions only                           |
| `syntaxOf(language)`                         | indent width and line-comment marker                            |
| `languages()`, `language(name)`              | the list of languages, or one entry                             |

Behind it:

- **Parser**: `ts_lr.mjs` reads parse tables converted from tree-sitter grammars,
  and `ts_scanner_vm.mjs` runs their scanners. `ts_doc.mjs` builds the tree,
  `ts_inject.mjs` parses embedded languages, and `ts_secondary.mjs` parses
  markdown's inline text. See [parse-layer.md](parse-layer.md).
- **Formatter**: `format(tree, packages, width)` in `runtime-js/bundle.js`. The
  rules for a language are data, in `packages/<language>.json`. See
  [DESIGN.md](../DESIGN.md).
- **Highlighter**: `highlight(tree, packages)` in `runtime-js/highlight.js`, with
  rules in `packages/<language>.highlight.json`. See
  [highlight-design.md](highlight-design.md).

`web/gen.py` writes the copied code to `web/vendor/` (about 430 KB) and the data
for 41 languages to `web/data/` (parse tables about 130 MB, or 6.7 MB gzipped).
Neither is in git.

Of the 41 languages, 40 parse (all but Perl), 39 have highlight rules and 17 have
formatter rules. `formatText` fails for the rest.

Today only code fences in the markdown editor are coloured this way. The
language pages show plain text, and the `lsp.html` demo gets its colours from
its server.

## The host pages in `web/`

| Page            | Script             | Editor                    | Language layer                             |
| --------------- | ------------------ | ------------------------- | ------------------------------------------ |
| `index.html`    | `dashboard.js`     | none                      | `languages()`                              |
| `language.html` | `language.js`      | `VimEditor`               | `formatText`, and recorded differences     |
| `lsp.html`      | `lsp-demo.js`      | `VimEditor` + `attachLsp` | none                                       |
| `markdown.html` | `markdown-page.js` | `MarkdownEditor`          | `formatText`, and the parsing listed below |

### `MarkdownEditor`

`MarkdownEditor` in `web/js/markdown.js` extends `VimEditor`. It shows the block
under the caret as raw markdown and draws the others as formatted text. It
re-parses 150 ms after the last edit, and until then shifts the old block
positions by each edit.

It is the only part that needs both layers: `VimEditor` from `editor-js/`, and
`parse`, `syntaxOf` and `guestSpans` from `lang.js`.

## Where parts reach past an API

These are the places where changing one part can break another without changing
any declared API.

1. **`MarkdownEditor` overrides `VimEditor`'s internals.** It overrides
   `syntax`, `draw`, `dispatch`, `onEdited`, `autoIndent`, `forgetView` and
   `replaceAll`, as well as the public `handle` and `applyEdits`. It also uses
   `drawText`, `caret`, `drawStatus`, `code`, `ex`, `leaderPending` and the vici
   `editor` inside. None of the internal ones are in `types/index.d.ts`.
2. **`completion.js` uses `VimEditor`'s internals**: `batch`, `dispatch`,
   `replaceRange` and `syntax`. Both files are in one package, so one commit can
   change both.
3. **`completion.js` reads vici's state**: `editor.editor.changeKeys` and
   `editor.editor.doc.open`, to tell typed text from inserted text so that `.`
   repeats correctly. vici could rename either one, and nothing in vici would
   show that the editor depends on it. The editor's tests would.

## What this means for repo boundaries

- **vici and `editor-js/` are closely tied.** `editor-js/` is the layer that uses
  vici directly, and point 3 above crosses the repo boundary. A new vici feature
  that the editor needs takes a vici release and then an editor commit.
- **`editor-js/` and the language layer are independent.** They share a repo, but
  no code. Moving either would only change import paths in `web/` and its tests.
- **`MarkdownEditor` decides where the line falls.** It depends on both, and it
  relies on `VimEditor`'s internals, so it is safest in the same repo as
  `editor-js/`. But it also needs the parser and its data, which are built here.
  If `editor-js/` moved, `MarkdownEditor` would either stay here and need those
  internals made public, or move too and need the language layer as a package.

## See also

- [web-editor.md](web-editor.md): why the web pages work as they do, with the
  decisions behind them.
- [diagrams/README.md](diagrams/README.md): the diagrams' source files.
