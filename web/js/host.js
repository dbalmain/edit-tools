// The host-side policy vici does not own, with no DOM and no imports.
//
// vici stops where a host has to make a decision, and these are the
// decisions that are pure functions rather than drawing: how a browser
// `KeyboardEvent` is spelled as a vi key, what indentation a new line
// inherits, and when a blur might be a keyboard extension's Escape. They
// live apart from `editor.js` so they can be tested without a DOM or vendor/.

const encoder = new TextEncoder();
// `ignoreBOM` keeps a leading U+FEFF in `text` when `offset` lands past it --
// otherwise `sliceToByte` would return a string one character short of what a
// byte offset into the re-encoded `text` should slice.
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** Browser key names that have a vi spelling. */
const NAMED = {
  Escape: "<Esc>",
  Enter: "<CR>",
  Tab: "<Tab>",
  Backspace: "<BS>",
  Delete: "<Del>",
  Insert: "<Insert>",
  ArrowLeft: "<Left>",
  ArrowRight: "<Right>",
  ArrowUp: "<Up>",
  ArrowDown: "<Down>",
  Home: "<Home>",
  End: "<End>",
  PageUp: "<PageUp>",
  PageDown: "<PageDown>",
};

/**
 * One `KeyboardEvent` as vici spells it, or null for a key vici has no name
 * for (a bare modifier, a media key).
 *
 * Ctrl is the only modifier translated. Alt is left alone because a browser
 * gives us the composed character for it and vici's `<M-x>` expects the base
 * one; getting that wrong silently would be worse than not binding it.
 */
export function keyOf(event) {
  // A key the IME is composing with belongs to the composition, not to vici.
  // Chrome reports it as `Process` with keyCode 229; some platforms send the
  // real key with `isComposing` set. The composed text arrives at
  // `compositionend` instead. Before the view was editable no IME engaged on
  // it, so this never fired; see `EDITABLE`.
  if (event.isComposing || event.keyCode === 229) return null;
  const named = NAMED[event.key];
  // Shift is spelled out for `<Tab>` alone, because `<S-Tab>` is the only
  // shifted named key anything binds. Spelling it for the rest would hand
  // vici `<S-CR>` and `<S-Left>`, which it has no names for, in place of the
  // unshifted keys it does -- a silent loss of every shifted arrow.
  if (named === "<Tab>" && event.shiftKey && !event.ctrlKey) return "<S-Tab>";
  if (named) return event.ctrlKey ? `<C-${named.slice(1, -1)}>` : named;
  if ([...event.key].length !== 1) return null;
  if (event.ctrlKey) return `<C-${event.key.toLowerCase()}>`;
  return event.key === "<" ? "<lt>" : event.key;
}

/**
 * The attributes that make the view an editable element to the page, and the
 * ones that stop anything treating it as a text field it may write into.
 *
 * Why editable at all: keyboard extensions decide whether a keystroke is a
 * command or typing by asking whether focus is in an editable element. Vimium
 * (`DomUtils.isEditable`) counts an `<input>` of a text-like type, a
 * `<textarea>`, a `<select>` and anything `isContentEditable`; a focusable
 * `div` is none of those, so with the view as a plain `tabindex` element `o`
 * opened Vimium's Vomnibar instead of reaching vici.
 *
 * `contenteditable` rather than a hidden `<textarea>` taking the keys: the view
 * keeps focus, so its `:focus` styling, the caret drawn in it and a mouse
 * selection in it all behave as before, and Cmd-C still copies that selection
 * natively. A textarea would hold its own (empty) selection and copy that.
 * The price is that the browser now considers itself free to edit the view,
 * so `VimEditor.guardEditable` cancels browser edits and feeds standalone
 * text commits to vici. The browser draws live IME preedit until the editor
 * can redraw from the buffer at composition end.
 *
 * The rest keep other tools off it: no spellcheck squiggles, no mobile
 * autocorrect or capitalisation, and Grammarly's documented opt-outs, since
 * it attaches to editable elements.
 */
export const EDITABLE = {
  contenteditable: "true",
  spellcheck: "false",
  autocorrect: "off",
  autocapitalize: "off",
  translate: "no",
  "data-gramm": "false",
  "data-gramm_editor": "false",
  "data-enable-grammarly": "false",
};

/**
 * Whether a blur of the view is a candidate for a keyboard extension's Escape.
 *
 * Vimium's insert mode -- the mode it is in whenever focus is editable, which
 * `EDITABLE` now makes it -- passes every key through to the page except
 * Escape (and Ctrl-[ by default): those it suppresses in a capturing listener
 * that runs before ours and answers by calling `blur()` on the focused
 * element. So `<Esc>` never arrives as a keydown; it arrives as a blur, and
 * leaving insert mode would instead leave the editor. Surfingkeys does the
 * same.
 *
 * A blur with nowhere for focus to go (`relatedTarget` null), while the page
 * still has focus, the view is still in the document, and no pointer went
 * down just before, can be a script's `blur()`. A click elsewhere in the
 * document has a pointerdown, and tabbing away can name the target. The
 * editor rechecks after the event because focus can still move to a parent
 * document, window or tab.
 *
 * @param {object} blur
 * @param {boolean} blur.relatedTarget whether the blur names where focus went
 * @param {boolean} blur.documentHasFocus `document.hasFocus()` at the blur
 * @param {boolean} blur.connected whether the view is still in the document
 * @param {number} blur.sincePointer ms since the last pointerdown anywhere
 */
export function extensionEscape({ relatedTarget, documentHasFocus, connected, sincePointer }) {
  return !relatedTarget && documentHasFocus && connected && sincePointer > POINTER_WINDOW_MS;
}

/** How recent a pointerdown must be to own a blur. Generous: a press-to-blur is one task. */
export const POINTER_WINDOW_MS = 500;

/** Bytes 0..offset of `text`, decoded -- vici counts in UTF-8, the DOM in UTF-16. */
export function sliceToByte(text, offset) {
  return decoder.decode(encoder.encode(text).subarray(0, offset));
}

/**
 * The whitespace a new line inherits, plus a continued comment marker.
 *
 * Deliberately textual rather than tree-driven. This runs on every `<CR>` in
 * insert mode, and a parse per keystroke is exactly the cost Q1 measured and
 * chose not to pay; the previous line's own prefix is enough to be right in
 * every case a human would notice, and wrong only where they would have fixed
 * it with `<leader>F` anyway.
 */
export function continuation(previousLine, { indent, lineComment, openers = "([{" }) {
  const leading = /^[ \t]*/.exec(previousLine)[0];
  const body = previousLine.slice(leading.length);
  if (lineComment && body.startsWith(lineComment)) {
    const gap = /^\s*/.exec(body.slice(lineComment.length))[0];
    return leading + lineComment + (gap.startsWith(" ") ? " " : "");
  }
  const trimmed = body.trimEnd();
  const last = trimmed[trimmed.length - 1];
  if (last && openers.includes(last)) return leading + " ".repeat(indent);
  return leading;
}

// -- pipe tables -------------------------------------------------------
//
// A table is the one block whose raw region is smaller than the block. Every
// other block goes raw whole when the cursor enters it, which is right for a
// paragraph and wrong for a table: the reason to render a table at all is that
// its source is too wide to read, and going raw on entry hands that width
// straight back at the moment you want to edit.
//
// So the cell under the cursor is raw and the rest of the table stays drawn,
// and this is the function that says where the cells are. It reads the block's
// own text rather than the tree, which is not a shortcut: the block's range is
// patched between parses, so the tree's cell nodes would be stale exactly
// while someone is typing in one. The text is never stale.
//
// Slots tile the line completely -- every byte of a row belongs to exactly one
// cell, including the pipes and the padding -- because the caret has to be
// drawable wherever vici puts it. A cell owns the pipe on its left, so `0` and
// `f|` land inside a cell rather than in a gap between two.

/** A delimiter row's cell: dashes, with optional alignment colons. */
const DELIMITER_CELL = /^:?-+:?$/;

/**
 * `out[i]` is the UTF-8 byte offset of `text`'s `i`th UTF-16 code unit.
 *
 * vici counts in bytes and the DOM in code units, and a table is where the
 * difference stops being theoretical: CJK is exactly what makes a table too
 * wide to read in the first place.
 */
function byteIndex(text) {
  const out = new Array(text.length + 1);
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const code = text.codePointAt(i);
    const units = code > 0xffff ? 2 : 1;
    for (let k = 0; k < units; k += 1) out[i + k] = bytes;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    i += units;
  }
  out[text.length] = bytes;
  return out;
}

/** The `|` positions that separate cells. A `\|` is content, not a separator. */
function separators(line) {
  const out = [];
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] !== "|") continue;
    let slashes = 0;
    while (i - 1 - slashes >= 0 && line[i - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 0) out.push(i);
  }
  return out;
}

/**
 * One line's slots, tiling `[0, line.length)`. Each is `{s, e}` for the slot
 * and `{bs, be}` for the cell body inside it, without its pipes.
 *
 * The two ends are where a table row is allowed to vary: GFM lets a row open
 * and close with a pipe or not, in any combination, so a blank run outside the
 * outermost pipes is that pipe's padding and a non-blank one is a cell.
 */
function tile(line) {
  const pipes = separators(line);
  if (pipes.length === 0) return null;
  const out = pipes.map((pipe, k) => {
    const end = k + 1 < pipes.length ? pipes[k + 1] : line.length;
    return { s: pipe, e: end, bs: pipe + 1, be: end };
  });
  if (line.slice(0, pipes[0]).trim() === "") out[0].s = 0;
  else out.unshift({ s: 0, e: pipes[0], bs: 0, be: pipes[0] });
  const last = out[out.length - 1];
  if (out.length > 1 && line.slice(last.s + 1).trim() === "") {
    out.pop();
    const closing = out[out.length - 1];
    closing.e = line.length;
    closing.be = last.s;
  }
  return out;
}

/**
 * A pipe table's rows and cells, or `null` when `text` is not one any more.
 *
 * Offsets are UTF-8 byte offsets into `text`, so they are directly comparable
 * with the editor's cursor once the block's start is subtracted. `text` and
 * `content` are strings, because that is what gets drawn.
 *
 * Returning `null` is load-bearing rather than defensive: the caller renders
 * the block raw instead, which is what should happen while a row is half-typed
 * and briefly is not a table.
 */
export function tableSlots(text) {
  const at = byteIndex(text);
  const rows = [];
  for (let start = 0; start <= text.length; ) {
    const brk = text.indexOf("\n", start);
    const end = brk === -1 ? text.length : brk;
    const line = text.slice(start, end);
    if (line.trim() === "") {
      if (brk === -1) break;
      return null; // a blank line is the end of the table, not a row of it
    }
    const bounds = tile(line);
    if (bounds === null) return null;
    const cells = bounds.map(({ s, e, bs, be }, k) => {
      const stop = k === bounds.length - 1 && brk !== -1 ? brk + 1 : start + e;
      const body = line.slice(bs, be);
      // An empty cell has no content to point at, so `contentStart` points one
      // space past the pipe -- where a person typing into it would want to be,
      // rather than at the far pipe, which belongs to the next cell.
      const trimmed = body.trimStart();
      const lead = trimmed === "" ? Math.min(1, body.length) : body.length - trimmed.length;
      return {
        start: at[start + s],
        end: at[stop],
        text: text.slice(start + s, stop),
        content: body.trim(),
        contentStart: at[start + bs + lead],
      };
    });
    rows.push({
      start: at[start],
      end: at[brk === -1 ? end : brk + 1],
      cells,
      delimiter: cells.every((cell) => DELIMITER_CELL.test(cell.content)),
    });
    if (brk === -1) break;
    start = brk + 1;
  }
  // GFM puts the delimiter row second and nowhere else, and a table with no
  // body row is still a table -- it is what a table looks like as you type it.
  if (rows.length < 2 || rows[0].delimiter || !rows[1].delimiter) return null;
  const aligns = rows[1].cells.map((cell) => {
    const left = cell.content.startsWith(":");
    const right = cell.content.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
  return { aligns, rows };
}

// -- decorations (highlight spans and diagnostics) ---------------------
//
// Pure byte-range arithmetic shared by `VimEditor` when a host supplies
// external highlight spans or diagnostics. Kept here with no DOM and no
// imports so it is unit-tested in Node alongside `tableSlots`.

/** `string.escape` paints as both `hl-string` and `hl-string-escape`. */
export function scopeClass(scope) {
  if (!scope) return "";
  const parts = scope.split(".");
  return parts.map((_, i) => `hl-${parts.slice(0, i + 1).join("-")}`).join(" ");
}

const DIAG_CLASSES = new Map([
  [1, "vici-diag-error"],
  [2, "vici-diag-warning"],
  [3, "vici-diag-info"],
  [4, "vici-diag-hint"],
]);

/** CSS class for an LSP DiagnosticSeverity (1=Error, 2=Warning, 3=Info, 4=Hint). */
export function diagClass(severity) {
  return DIAG_CLASSES.get(severity) ?? "vici-diag-info";
}

/**
 * Shift sorted byte-offset spans across one vici edit `{ startByte, oldEndByte, newEndByte }`.
 *
 * A span wholly before the edit stays, a span wholly after it slides by the
 * byte delta, and any span overlapping or touching the edited region is dropped
 * until the host supplies fresh spans -- matching `editedSpans` in `markdown.js`.
 */
export function shiftSpans(spans, edit) {
  if (!spans || spans.length === 0) return [];
  const { startByte, oldEndByte, newEndByte } = edit;
  const delta = newEndByte - oldEndByte;
  const out = [];
  for (const span of spans) {
    const empty = span.start === span.end;
    if (empty ? span.end < startByte : span.end <= startByte) {
      out.push(span);
    } else if (empty ? span.start > oldEndByte : span.start >= oldEndByte) {
      out.push({ ...span, start: span.start + delta, end: span.end + delta });
    }
  }
  return out;
}

/**
 * Partition `[0, byteLength)` into disjoint pieces merging sorted highlight
 * `spans` (`{ start, end, scope }`) and `diagnostics` (`{ start, end, severity }`).
 *
 * Returns `null` when neither list produces any in-bounds range, so the caller
 * stays on the plain `drawText` fast path. When multiple diagnostics overlap a
 * piece, the most severe (lowest LSP severity number) wins.
 */
export function decorationPieces(byteLength, spans = [], diagnostics = []) {
  if (byteLength <= 0 || (spans.length === 0 && diagnostics.length === 0)) return null;
  const pts = new Set([0, byteLength]);
  let any = false;
  for (const span of spans) {
    if (!span.scope) continue;
    const from = Math.max(0, Math.min(byteLength, span.start));
    const to = Math.max(0, Math.min(byteLength, span.end));
    if (to > from) {
      pts.add(from);
      pts.add(to);
      any = true;
    }
  }
  for (const diag of diagnostics) {
    const from = Math.max(0, Math.min(byteLength, diag.start));
    const to = Math.max(0, Math.min(byteLength, diag.end));
    if (to > from) {
      pts.add(from);
      pts.add(to);
      any = true;
    }
  }
  if (!any) return null;
  const cuts = [...pts].sort((a, b) => a - b);
  const pieces = [];
  let si = 0;
  let di = 0;
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const start = cuts[i];
    const end = cuts[i + 1];
    while (si < spans.length && spans[si].end <= start) si += 1;
    while (di < diagnostics.length && diagnostics[di].end <= start) di += 1;
    let scope = null;
    for (let k = si; k < spans.length && spans[k].start < end; k += 1) {
      if (spans[k].scope && spans[k].start <= start && spans[k].end >= end) {
        scope = spans[k].scope;
        break;
      }
    }
    let severity = null;
    for (let k = di; k < diagnostics.length && diagnostics[k].start < end; k += 1) {
      if (diagnostics[k].start <= start && diagnostics[k].end >= end) {
        const sev = diagnostics[k].severity ?? 1;
        if (severity === null || sev < severity) severity = sev;
      }
    }
    const prev = pieces[pieces.length - 1];
    if (prev && prev.scope === scope && prev.severity === severity) {
      prev.end = end;
    } else {
      pieces.push({ start, end, scope, severity });
    }
  }
  return pieces;
}
