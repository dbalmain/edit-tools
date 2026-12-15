# @dbalmain/editor-tools

A vi-mode editor for the browser, built on the headless editing core
[vici](https://github.com/dbalmain/vici), with an opt-in LSP client, a
completion popup and diagnostics. No build step: the package is plain ES
modules, one stylesheet, and hand-written type declarations.

Projects depend on it and extend it through the extension points below. They do
not copy it, patch it, or reach into its internals (decision D48).

## Install

The package is installed from git with a subdirectory path, not from npm (D51),
so a project pins an exact commit:

```sh
pnpm add "github:dbalmain/edit-tools#<commit>&path:/editor-js"
```

The same form works from a local clone, which is how it was verified (pnpm
11.27, default settings):

```sh
pnpm add "git+file:///path/to/edit-tools#<commit>&path:/editor-js"
```

It brings in one dependency, `@dbalmain/vici`, from npm.

pnpm's default `minimumReleaseAge` holds back a package version for a day after
it is published. In the day after a vici release, pnpm installs it anyway and
adds the version to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, saying
so in its output. That is expected; review it and commit it or drop it.

### Loading it

With a bundler (Vite, esbuild, Rollup) nothing more is needed:

```js
import "@dbalmain/editor-tools/editor.css";
import { VimEditor } from "@dbalmain/editor-tools";
```

TypeScript resolves the types from the package's `exports`. A side-effect CSS
import needs your bundler's module types, such as `"types": ["vite/client"]`.

A page served without a bundler cannot resolve the bare name `@dbalmain/vici` by
itself. Map it with an import map before the first module script:

```html
<script type="importmap">
  {
    "imports": { "@dbalmain/vici": "/node_modules/@dbalmain/vici/src/index.js" }
  }
</script>
```

The demo pages in `../web/` do exactly this.

## The public API

[`types/index.d.ts`](types/index.d.ts) is the contract (D53). It is written by
hand, not generated, and the tests fail if it and the runtime exports drift
apart. **Anything it does not declare is internal**, whatever the JavaScript
happens to expose.

Offsets (`cursor`, `start`, `end`, `offset`) are UTF-8 byte offsets, as vici
counts them. LSP positions are UTF-16; `byteOffsetToPosition`,
`positionToByteOffset` and `rangeToByteSpan` convert between them.

| Export                                                                      | What it is                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `VimEditor`                                                                 | The editor: `new VimEditor(host, options)` builds it inside `host`           |
| `attachCompletion(editor, { complete })`                                    | An insert-mode completion popup fed by your function                         |
| `attachDiagnostics(editor)`                                                 | Diagnostic underlines and the bar that shows the one under the cursor        |
| `attachLsp(editor, client, options)`                                        | Both of the above plus semantic tokens, wired to an `LspClient`              |
| `LspClient`                                                                 | A JSON-RPC 2.0 LSP client over `postMessage` (a Web Worker or `MessagePort`) |
| `byteOffsetToPosition`, `positionToByteOffset`, `rangeToByteSpan`           | Coordinate conversion                                                        |
| `decodeSemanticTokens`, `diagnosticsToByteSpans`                            | LSP payloads to the editor's spans                                           |
| `DEFAULT_TOKEN_TYPES`, `DEFAULT_TOKEN_MODIFIERS`, `DEFAULT_SEMANTIC_SCOPES` | The client's semantic-token legend and scope map                             |

`VimEditor` members: `text()`, `setText(text)`, `cursor`, `mode`,
`jumpTo(offset)`, `handle(key)`, `focus()`, `blur()`, `render()`,
`addHook(hook)`, `setSpans` / `getSpans`, `setDiagnostics` / `getDiagnostics`,
and the read-only `host`, `view` and `language`. Its options are in the
declarations: `text`, `language`, `indent`, `lineComment`, `format` (what `:w`
and `\F` run), `onWrite`, `onChange`, `spans`, `diagnostics`, `highlight`,
`leader` and `extensionEscapeFallback`.

## Extension points

### Hooks

`addHook` takes an object with any of four callbacks and returns a function that
removes it:

- `onKey(key, editor)` sees each key, in vici's spelling, before vici does;
  return `true` to consume it.
- `onEdit(text, edits, editor)` runs after each logical edit. `edits` is `null`
  when the whole buffer was replaced (`setText`, `:w`).
- `onRender(editor)` runs after each redraw.
- `onModeChange(mode, previous, editor)` runs once per actual change of mode,
  whatever caused it.

```js
const stop = editor.addHook({
  onEdit(text, edits) {
    scheduleQuery(edits === null ? 0 : 120);
  },
});
```

### `mode` and `onModeChange`

`editor.mode` is `"normal"`, `"insert"`, `"replace"`, `"visual"` or
`"visual-line"`: a name, so a host never imports vici to read it. `onModeChange`
fires for keys, for a completion popup's `<Esc>`, and for `setText`, which
always returns to normal mode. It never fires for a key that leaves the mode
alone.

```js
editor.addHook({
  onModeChange(mode, previous) {
    if (previous === "insert" && mode === "normal") saveDraft(editor.text());
  },
});
```

### `jumpTo(offset)`

Moves the cursor to a byte offset and redraws. The offset is clamped to the
buffer and to a character boundary, and the move goes on the jump list, so
`<C-o>` returns to where the cursor was. It does not take focus.

```js
// Jump to an error the server reported as an LSP position.
editor.jumpTo(positionToByteOffset(editor.text(), error.position));
editor.focus();
```

### `LspClient#formatting(uri, options)`

Sends `textDocument/formatting` and resolves with the server's `TextEdit[]`
(`[]` when the server answers `null`). `options` is LSP `FormattingOptions`, so
`tabSize` and `insertSpaces` are required. The edits' ranges are over the text
the server last saw; applying them to the buffer is not part of the package yet.

```js
const edits = await client.formatting("file:///cart.query", {
  tabSize: 2,
  insertSpaces: true,
});
```

### Styling: `editor.css` and its variables

`editor.css` (D55) holds the editor, the completion popup, diagnostics and the
`.hl-*` highlight classes. Restyle it **only** by setting `--editor-*`
variables, on `:root` or on any ancestor of the editor's host element:

```css
.query-pane {
  --editor-font-size: 14px;
  --editor-line-height: 1.55;
  --editor-hl-property: #7a5214;
  --editor-hl-parameter: #9c4230;
}
```

The sheet defines no variables itself (D58). Each default is a `var()` fallback
where the variable is used, so whatever a host sets is inherited and wins,
whatever its selector. The defaults are a light theme. **Dark mode is the
host's**: set the variables in your own dark-mode rules. The demo's
`../web/css/app.css` keeps its palette under its own names, with light and dark
blocks, and maps it onto the editor in one block:

```css
:root {
  --editor-panel: var(--panel);
  --editor-ink: var(--ink);
  --editor-accent: var(--pine);
  /* … one line per variable you set */
}
```

| Variable                                                                                                                          | Default                       | What it sets                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------- |
| `--editor-font-family`                                                                                                            | system monospace stack        | the editor's font                                                                        |
| `--editor-font-size`                                                                                                              | `13px`                        | the code's font size                                                                     |
| `--editor-line-height`                                                                                                            | `1.5`                         | the code's line height                                                                   |
| `--editor-panel`, `--editor-sunk`, `--editor-rule`                                                                                | `#ffffff`, `#f2f1ec`, `#e0ded5` | the editor's background, recessed surfaces (the language tag, a hovered item), borders  |
| `--editor-ink`, `--editor-ink-soft`, `--editor-ink-faint`                                                                         | `#1a1d1b`, `#4e534e`, `#838878` | text, secondary text (punctuation, details), faint text (comments, hints)              |
| `--editor-accent`, `--editor-accent-wash`                                                                                         | `#2c5b48`, `#e8f0ea`          | the mode label, info diagnostics, the selected completion                                |
| `--editor-error`, `--editor-error-wash`                                                                                           | `#9c4230`, `#fbecea`          | error diagnostics and `.hl-error`                                                        |
| `--editor-warning`, `--editor-warning-wash`                                                                                       | `#8a5a15`, `#fbf2e2`          | warning diagnostics and status messages                                                  |
| `--editor-cursor`, `--editor-cursor-ink`                                                                                          | `--editor-accent`, `#ffffff`  | the block cursor and the character under it                                              |
| `--editor-hl-keyword`, `--editor-hl-string`, `--editor-hl-number`, `--editor-hl-type`, `--editor-hl-function`, `--editor-hl-escape` | a light palette               | the highlight scopes                                                                     |
| `--editor-hl-property`, `--editor-hl-parameter`, `--editor-hl-variable`                                                           | the text colour               | the `property`, `parameter` and `variable` scopes, which are uncoloured until you opt in |

`test/css.test.js` keeps this table, the sheet and its fallbacks in step.

The `.hl-*` classes are global, not scoped to the editor, on purpose: a host's
static code blocks painted with the same span scopes get the same colours, and
any `.hl-keyword` on the page is styled by this sheet.

## What is not public

These exist at runtime and are not part of the API. They can change in any
commit:

- `editor.editor`, the vici core. Use `mode`, `cursor`, `jumpTo` and `handle`
  instead; vici's numeric mode constants are not part of this API.
- Every other `VimEditor` field and method not in the declarations: `code`,
  `options`, `ex`, `message`, `batch`, `dispatch`, `replaceRange`, `runFormat`,
  and the drawing seams `syntax`, `draw`, `drawText`, `forgetView` and
  `replaceAll`. The markdown surface in `../web/js/markdown.js` subclasses
  `VimEditor` through those seams. It is a demo in the same repository and
  changes with the package; subclassing is not an extension point for other
  projects.
- The `.vici-*` class names and the DOM inside the host element. Style through
  the variables above, not by selecting these.
- Deep imports such as `@dbalmain/editor-tools/src/host.js`; the package's
  `exports` map does not allow them.

## Repository layout

The package sits at `editor-js/` in the editor-tools repository, beside
`runtime-js/` (D54). `../web/` is its demo and first consumer, and uses only the
public API above.

```sh
cd editor-js
pnpm install
node --test 'test/*.test.js'                                     # Node suites, including the d.ts checks
node --test --test-isolation=none test/editor.browser.test.mjs   # needs Chromium and ../web/gen.py's output
```

The browser suite launches headless Chromium (`chromium` on `PATH`, or
`CHROMIUM` set to its path). It also opens the demo pages, so it needs
`../web/data/` and `../web/vendor/` from `./web/gen.py`.

`test/types.test.js` is the d.ts staleness check. It compares the runtime
exports of `src/index.js` with the value exports the TypeScript compiler finds
in `types/index.d.ts`. It checks that each declared class member exists at
runtime, and runs `tsc --noEmit` over `test/types/consumer.ts`, a consumer of
every export. The browser suite checks the declared members of a live editor and
its attach handles.
