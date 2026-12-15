// The editor component: vici's editing core with a view, an ex line, and the
// four host-side behaviours vici deliberately does not own.
//
// vici is headless. It gives us modes, motions, operators, counts, text
// objects, visual mode, undo, dot-repeat, macros and marks, and it stops
// exactly where a host has to make a policy decision. Four things are
// therefore ours, and each is here because vici cannot do it rather than
// because it forgot to:
//
//   * `:` emits `{ type: 'prompt' }` and stops -- the whole ex line is the
//     host's, so `:w` is ours to define.
//   * Bindings are plain data with no closures, so `<leader>F` cannot be a
//     vici binding that calls our formatter. The host intercepts the sequence
//     before `handleKey` sees it.
//   * `setIndent` drives `>>` and `<<` only. Autoindent and autocomment on
//     `<CR>`, `o` and `O` do not exist in vici, and are written here from the
//     language's indent width and comment marker.
//   * A view. `handleKey` returns effects; drawing them is the host's job.
//
// The whole component is one class with a small surface, because it has two
// hosts -- the discrepancy app and the markdown surface -- and anything either
// of them needs from it should be visible in one place.

import { Editor, keys, keyText, shift as shiftOffset } from "@dbalmain/vici";
import { NORMAL, INSERT, REPLACE, VISUAL, VISUAL_LINE } from "@dbalmain/vici";
import {
  keyOf,
  continuation,
  sliceToByte,
  EDITABLE,
  extensionEscape,
  scopeClass,
  diagClass,
  shiftSpans,
  decorationPieces,
} from "./host.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

function normalizeRanges(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .filter((item) => item && Number.isFinite(item.start) && Number.isFinite(item.end) && item.start <= item.end)
    .map((item) => ({ ...item }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

const lastPointerDown = new WeakMap();

/** vici's mode constants as the public names `VimEditor#mode` reports. */
export const MODE_KEY = new Map([
  [NORMAL, "normal"],
  [INSERT, "insert"],
  [REPLACE, "replace"],
  [VISUAL, "visual"],
  [VISUAL_LINE, "visual-line"],
]);

const MODE_NAME = new Map([
  [NORMAL, ""],
  [INSERT, "-- INSERT --"],
  [REPLACE, "-- REPLACE --"],
  [VISUAL, "-- VISUAL --"],
  [VISUAL_LINE, "-- VISUAL LINE --"],
]);

export class VimEditor {
  #extensionEscapeTimer = null;
  #suppressExtensionEscape = false;
  #spans = [];
  #diagnostics = [];
  #hooks = new Set();
  #highlightGen = 0;
  #batchDepth = 0;
  #batchEdits = null;
  #batchBeforeText = null;
  /** The mode last reported to `onModeChange` hooks (a vici constant). */
  #reportedMode = NORMAL;
  /** Mode reports not yet delivered to every hook; [0] is being delivered. */
  #modeReports = [];

  /**
   * @param {HTMLElement} host container to build the view in
   * @param {object} options
   * @param {string} [options.text]
   * @param {string} [options.language]
   * @param {number} [options.indent]
   * @param {string|null} [options.lineComment]
   * @param {(text: string) => Promise<string>|string} [options.format] what `:w` and `<leader>F` run
   * @param {(text: string) => void} [options.onWrite] called after a successful `:w`
   * @param {(text: string) => void} [options.onChange] called whenever the buffer changes
   * @param {Array<{start: number, end: number, scope: string}>} [options.spans] initial highlight spans (UTF-8 byte offsets)
   * @param {Array<{start: number, end: number, severity?: number, message?: string}>} [options.diagnostics] initial diagnostics (UTF-8 byte offsets)
   * @param {(text: string) => Promise<Array<{start: number, end: number, scope: string}>|null>|Array<{start: number, end: number, scope: string}>|null} [options.highlight] optional host hook supplying highlight spans instead of a built-in parser
   * @param {string} [options.leader]
   * @param {boolean} [options.extensionEscapeFallback=false] handle a keyboard extension's Escape blur
   */
  constructor(host, options = {}) {
    this.options = { indent: 4, lineComment: null, leader: "\\", ...options };
    this.editor = new Editor(options.text ?? "");
    this.language = options.language ?? null;
    this.#spans = normalizeRanges(options.spans);
    this.#diagnostics = normalizeRanges(options.diagnostics);
    /** The shift width vici currently holds, so `syntax()` changes reach `>>`. */
    this.shiftWidth = null;
    this.applySyntax();
    /** Non-null while the ex line is open; holds what has been typed after the `:`. */
    this.ex = null;
    /** True while a leader sequence is half-typed. */
    this.leaderPending = false;
    /** True while `#feed` is replaying keys, so autoindent cannot recurse. */
    this.replaying = false;
    this.composing = false;
    this.message = "";
    this.build(host);
    this.render();
    this.#refreshHighlight();
  }

  /**
   * The language rules in force **at the cursor**: which language, how far it
   * indents, and what it spells a line comment as.
   *
   * One method rather than three reads of `this.options`, because a buffer can
   * hold more than one language. The markdown surface overrides it so that
   * inside a ```ruby fence the answer is ruby -- see `markdown.js`.
   */
  syntax() {
    return {
      language: this.language,
      indent: this.options.indent,
      lineComment: this.options.lineComment,
    };
  }

  /** Push the cursor's shift width into vici, which is what `>>` and `<<` use. */
  applySyntax() {
    const { indent } = this.syntax();
    if (indent === this.shiftWidth) return;
    this.shiftWidth = indent;
    this.editor.setIndent({ shiftWidth: indent, tabWidth: 8, useTabs: false });
  }

  // -- view ------------------------------------------------------------

  build(host) {
    this.host = host;
    host.classList.add("vici");
    host.innerHTML =
      '<div class="vici-view" tabindex="0" role="textbox" aria-multiline="true">' +
      '<pre class="vici-code"></pre></div>' +
      '<div class="vici-status"><span class="vici-lang"></span>' +
      '<span class="vici-mode"></span>' +
      '<span class="vici-message"></span><span class="vici-ex"></span>' +
      '<span class="vici-pending"></span></div>';
    this.view = host.querySelector(".vici-view");
    this.code = host.querySelector(".vici-code");
    this.langEl = host.querySelector(".vici-lang");
    this.modeEl = host.querySelector(".vici-mode");
    this.messageEl = host.querySelector(".vici-message");
    this.exEl = host.querySelector(".vici-ex");
    this.pendingEl = host.querySelector(".vici-pending");
    this.view.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.view.addEventListener("mousedown", () => this.view.focus());
    this.guardEditable();
  }

  /**
   * Make the view editable to the page without letting the browser edit it.
   * See `EDITABLE` in `host.js` for why, and for why not a hidden textarea.
   *
   * Cancel browser mutations. Standalone text commits are fed through vici
   * in insert and replace modes. The browser draws live IME preedit and the
   * editor redraws from the buffer when it ends or after a noncancelable edit.
   * Copy uses the native selection.
   */
  guardEditable() {
    const view = this.view;
    for (const [name, value] of Object.entries(EDITABLE)) view.setAttribute(name, value);
    const refuse = (event) => event.preventDefault();
    view.addEventListener("beforeinput", (event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!event.cancelable || event.inputType !== "insertText" || event.isComposing) return;
      // Chromium can end a composition with a plain insertText and no
      // compositionend, when the native selection sits on the view itself
      // rather than in its text. Then this is the commit: take it, and let a
      // late compositionend know it has nothing left to add.
      // Redraw even when the mode refuses the text (normal mode): the
      // browser's preedit is still on screen and only a redraw removes it.
      const endedPreedit = this.composing;
      if (endedPreedit) {
        this.composing = false;
        this.committed = true;
        this.forgetView();
      }
      if (this.commitText(event.data) || endedPreedit) this.render();
    });
    view.addEventListener("paste", refuse);
    view.addEventListener("cut", refuse);
    view.addEventListener("drop", refuse);
    view.addEventListener("input", (event) => {
      if (event.isComposing) return;
      this.forgetView();
      this.render();
    });
    view.addEventListener("compositionstart", () => {
      this.composing = true;
      this.committed = false;
    });
    view.addEventListener("compositionend", (event) => {
      this.composing = false;
      if (!this.committed) this.commitText(event.data);
      this.committed = false;
      this.forgetView();
      this.render();
    });

    if (this.options.extensionEscapeFallback) this.guardExtensionEscape();
  }

  // A keyboard extension's Escape arrives as a blur. Check the settled focus
  // before taking it back, because the blur can precede a cross-frame handoff.
  guardExtensionEscape() {
    const view = this.view;
    const doc = view.ownerDocument;
    if (!lastPointerDown.has(doc)) {
      lastPointerDown.set(doc, -Infinity);
      doc.addEventListener("pointerdown", () => {
        lastPointerDown.set(doc, performance.now());
      }, true);
    }
    view.addEventListener("blur", (event) => {
      clearTimeout(this.#extensionEscapeTimer);
      if (this.#suppressExtensionEscape) return;
      const escape = extensionEscape({
        relatedTarget: event.relatedTarget !== null,
        documentHasFocus: doc.hasFocus(),
        connected: view.isConnected,
        sincePointer: performance.now() - lastPointerDown.get(doc),
      });
      if (!escape) return;
      this.#extensionEscapeTimer = setTimeout(() => {
        if (!view.isConnected || view.ownerDocument !== doc || !doc.hasFocus()) return;
        const active = doc.activeElement;
        if (active !== null && active !== doc.body) return;
        // The DOM selection and vici cursor can be at different positions.
        view.focus({ preventScroll: true });
        if (view.isConnected && doc.hasFocus() && doc.activeElement === view) {
          this.handle("<Esc>");
        }
      }, 0);
    });
  }

  /**
   * Type committed browser text at the vici cursor in insert or replace
   * mode, keeping the supplied indentation. Return whether the text was accepted.
   */
  commitText(text) {
    const mode = this.editor.mode;
    if (!text || this.ex !== null || (mode !== INSERT && mode !== REPLACE)) return false;
    // One logical insertion: batching means `onChange`, the highlight hook
    // and extension `onEdit` hooks fire once with the final text, not once
    // per committed character (review Finding 3.5).
    this.batch(() => {
      for (const key of keys(text.replaceAll("<", "<lt>"))) this.dispatch(key, { autoIndent: false });
    });
    return true;
  }

  /**
   * Run `run` as one logical edit: the per-keystroke notifications
   * (`options.onChange`, `options.highlight`, extension `onEdit` hooks) are
   * deferred until the outermost batch ends, then fire once with the final
   * text if the buffer changed at all. Batches nest; only the outermost
   * fires. Decorations still shift per edit inside the batch.
   */
  batch(run) {
    if (this.#batchDepth > 0) return run();
    this.#batchDepth = 1;
    this.#batchBeforeText = this.editor.text();
    this.#batchEdits = [];
    try {
      return run();
    } finally {
      const edits = this.#batchEdits;
      const before = this.#batchBeforeText;
      this.#batchDepth = 0;
      this.#batchEdits = null;
      this.#batchBeforeText = null;
      if (edits.length > 0 && this.editor.text() !== before) this.onEdited(edits);
    }
  }

  /**
   * Replace `[startByte, endByte)` with `newText` as one atomic edit and
   * leave the cursor after the inserted text. This is the seam completion
   * acceptance uses for server `textEdit`s whose range does not end at the
   * cursor: replaying relative `<Right>`/`<BS>` keys cannot cross lines
   * vici's way, deletes text outside the range when the range ends before
   * the cursor, and records those relative keys into dot-repeat and macro
   * replay, where they corrupt other lines (review Findings 2.2.4, 3.1).
   *
   * The edit goes through the document directly, so it joins the open
   * insert-session undo group like any typed edit, but it records no keys:
   * dot-repeat after such an accept replays only what was actually typed
   * in the session. (The fast path, where the new text merely extends the
   * typed prefix, still commits keys and repeats exactly.)
   */
  replaceRange(startByte, endByte, newText) {
    const ed = this.editor;
    const buf = ed.buffer;
    const rawStart = Math.max(0, Math.min(startByte, buf.length));
    const rawEnd = Math.max(rawStart, Math.min(endByte, buf.length));
    // Snap to UTF-8 character boundaries so splicing never splits a multi-byte
    // character into invalid UTF-8 (Finding 2.3).
    let start = rawStart;
    while (start > 0 && (buf.byteAt(start) & 0xc0) === 0x80) start -= 1;
    let end = rawEnd;
    if (rawEnd === rawStart) {
      end = start;
    } else {
      while (end < buf.length && (buf.byteAt(end) & 0xc0) === 0x80) end += 1;
    }
    const beforeText = ed.text();
    let edit = null;
    if (buf.textIn(start, end) !== newText) {
      edit = ed.doc.replace(start, end, newText);
      // `Editor.#edit` shifts jumps and marks through every edit and records
      // `[` / `]` change marks; the document replace bypasses it, so mirror
      // both here (Finding 2.3).
      for (let i = 0; i < ed.jumps.length; i += 1) ed.jumps[i] = shiftOffset(edit, ed.jumps[i]);
      for (let i = 0; i < ed.marks.length; i += 1) {
        if (ed.marks[i] !== null) ed.marks[i] = shiftOffset(edit, ed.marks[i]);
      }
      if (ed.marks.length >= 30) {
        ed.marks[28] = edit.startByte;
        ed.marks[29] = this.#prevGrapheme(edit.newEndByte);
      }
      this.#shiftDecorations(edit);
    }
    const insertedBytes = encoder.encode(newText).length;
    ed.cursor = this.#clampCursor(start + insertedBytes);
    ed.sticky = this.#graphemeColAt(ed.cursor);
    if (edit !== null) this.#afterEdit([edit], beforeText);
    return edit;
  }

  /** Byte offsets of every grapheme start on `row`, followed by `rowContentEnd(row)`. */
  #rowGraphemeBytes(row) {
    const buf = this.editor.buffer;
    const rowStart = buf.rowStart(row);
    const contentEnd = buf.rowContentEnd(row);
    const rowText = buf.textIn(rowStart, contentEnd);
    const byteAt = new Array(rowText.length + 1);
    let bytes = rowStart;
    for (let i = 0; i < rowText.length; ) {
      const code = rowText.codePointAt(i);
      const units = code > 0xffff ? 2 : 1;
      const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      for (let k = 0; k < units; k += 1) byteAt[i + k] = bytes;
      bytes += width;
      i += units;
    }
    byteAt[rowText.length] = bytes;
    const bounds = buf.rowGraphemes(row).map((u) => byteAt[u]);
    bounds.push(contentEnd);
    return bounds;
  }

  /** Clamp `byte` to a legal cursor position for the current mode (vici `M.clamp`). */
  #clampCursor(byte) {
    const ed = this.editor;
    const buf = ed.buffer;
    const at = Math.max(0, Math.min(byte, buf.length));
    const row = buf.rowOf(at);
    const rowStart = buf.rowStart(row);
    const contentEnd = buf.rowContentEnd(row);
    const pastEnd = ed.mode === INSERT || ed.mode === REPLACE;
    if (buf.asciiRow(row)) {
      const limit = pastEnd ? contentEnd : Math.max(rowStart, contentEnd - 1);
      return Math.min(at, limit);
    }
    const bounds = this.#rowGraphemeBytes(row);
    const count = bounds.length - 1;
    const maxIdx = pastEnd ? count : Math.max(count - 1, 0);
    let col = 0;
    while (col < maxIdx && bounds[col + 1] <= at) col += 1;
    return bounds[col];
  }

  /** Grapheme immediately before `byte`, matching vici's `#previousGrapheme` for `]` mark. */
  #prevGrapheme(byte) {
    const buf = this.editor.buffer;
    const at = Math.max(0, Math.min(byte, buf.length));
    const row = buf.rowOf(at);
    const rowStart = buf.rowStart(row);
    if (at > 0 && at === rowStart) return buf.rowContentEnd(row - 1);
    if (buf.asciiRow(row)) return Math.max(rowStart, Math.min(at, buf.rowContentEnd(row)) - 1);
    const bounds = this.#rowGraphemeBytes(row);
    let col = 0;
    while (col + 1 < bounds.length && bounds[col + 1] <= at) col += 1;
    return bounds[Math.max(col - 1, 0)];
  }

  /** Grapheme column of a byte offset within its row (vici's sticky column). */
  #graphemeColAt(byte) {
    const buf = this.editor.buffer;
    const row = buf.rowOf(byte);
    const start = buf.rowStart(row);
    const contentEnd = buf.rowContentEnd(row);
    if (buf.asciiRow(row)) return Math.max(0, Math.min(byte, contentEnd) - start);
    const bounds = this.#rowGraphemeBytes(row);
    let col = 0;
    while (col + 1 < bounds.length && bounds[col + 1] <= byte) col += 1;
    return col;
  }

  /** Report the edits of one dispatch, unless they left the text unchanged. */
  #afterEdit(edits, beforeText) {
    if (edits.length === 0 || this.editor.text() === beforeText) return;
    if (this.#batchDepth > 0) this.#batchEdits.push(...edits);
    else this.onEdited(edits);
  }

  focus() {
    this.view.focus();
  }

  /** Release focus for a deliberate host handoff, bypassing the Escape fallback. */
  blur() {
    clearTimeout(this.#extensionEscapeTimer);
    this.#suppressExtensionEscape = true;
    try {
      this.view.blur();
    } finally {
      this.#suppressExtensionEscape = false;
    }
  }

  /** The block cursor, covering one character. */
  caret(under) {
    const node = document.createElement("span");
    node.className = "vici-cursor";
    node.textContent = under;
    this.cursorEl = node;
    return node;
  }

  /**
   * Append `text` to `into`, drawing the block cursor at `cursorByte` if the
   * cursor falls inside this run.
   *
   * Split into its own method because the markdown surface draws the same run
   * of text inside a per-block wrapper, and a second copy of the byte-offset
   * arithmetic is exactly the kind of thing that drifts.
   */
  drawText(into, text, cursorByte = null) {
    if (cursorByte === null) {
      into.append(document.createTextNode(text));
      return;
    }
    const before = sliceToByte(text, cursorByte);
    const rest = text.slice(before.length);
    // The character *under* the cursor, which is what a block cursor covers.
    // At end of text, and on an empty line, there is none -- draw a space, so
    // the block still has something to be.
    const atBreak = rest === "" || rest.startsWith("\n");
    const under = atBreak ? " " : [...rest][0];
    if (before) into.append(document.createTextNode(before));
    into.append(this.caret(under));
    const after = atBreak ? rest : rest.slice(under.length);
    if (after) into.append(document.createTextNode(after));
  }

  drawStatus() {
    // The language chip is how a fenced block announces itself: step into a
    // ```ruby block and the status line says ruby, because that is now what
    // <CR> continues, what >> shifts by, and what a parse of the region used.
    this.langEl.textContent = this.syntax().language ?? "";
    this.modeEl.textContent = MODE_NAME.get(this.editor.mode) ?? "";
    this.messageEl.textContent = this.message;
    this.exEl.textContent = this.ex === null ? "" : `:${this.ex}`;
    this.pendingEl.textContent = this.editor
      .pendingKeys()
      .map((k) => (k === " " ? "<Space>" : k))
      .join("");
    this.cursorEl?.scrollIntoView({ block: "nearest", inline: "nearest" });
    for (const hook of this.#hooks) hook.onRender?.(this);
  }

  /**
   * Register an opt-in extension hook (`{ onKey?, onEdit?, onRender?,
   * onModeChange? }`). Returns an unsubscribe function.
   *
   * `onModeChange(mode, previous, editor)` fires once per actual change of
   * `mode`, whatever caused it: a key, a completion popup's `<Esc>`, or
   * `setText` (which always returns vici to normal mode).
   */
  addHook(hook) {
    this.#hooks.add(hook);
    return () => this.#hooks.delete(hook);
  }

  /** Supply external highlight spans (`{ start, end, scope }` in UTF-8 byte offsets). */
  setSpans(spans) {
    // An imperative supply supersedes any highlight promise still in flight
    // for the same text (review Finding 2.2.2): bump the generation so the
    // pending result is dropped instead of overwriting these spans.
    this.#highlightGen += 1;
    this.#spans = normalizeRanges(spans);
    this.render();
  }

  /** Current host-supplied highlight spans. */
  getSpans() {
    return this.#spans;
  }

  /** Supply diagnostic ranges (`{ start, end, severity?, message? }` in UTF-8 byte offsets). */
  setDiagnostics(diagnostics) {
    this.#diagnostics = normalizeRanges(diagnostics);
    this.render();
  }

  /** Current host-supplied diagnostics. */
  getDiagnostics() {
    return this.#diagnostics;
  }

  #shiftDecorations(edit) {
    if (this.#spans.length > 0) this.#spans = shiftSpans(this.#spans, edit);
    if (this.#diagnostics.length > 0) this.#diagnostics = shiftSpans(this.#diagnostics, edit);
  }

  #refreshHighlight() {
    const fn = this.options.highlight;
    if (!fn) return;
    const gen = ++this.#highlightGen;
    const text = this.editor.text();
    Promise.resolve()
      .then(() => fn(text))
      .then((spans) => {
        if (gen !== this.#highlightGen || this.editor.text() !== text) return;
        if (spans != null) this.setSpans(spans);
      })
      .catch(() => {});
  }

  /**
   * Draw `text` with host-supplied highlight spans and diagnostics merged in
   * one pass. Falls back to plain `drawText` if stale spans split a UTF-8
   * character boundary.
   */
  drawDecorated(into, text, cursor) {
    const bytes = encoder.encode(text);
    const pieces = decorationPieces(bytes.length, this.#spans, this.#diagnostics);
    if (pieces === null) {
      this.drawText(into, text, cursor);
      return;
    }
    const texts = pieces.map(({ start, end }) => decoder.decode(bytes.subarray(start, end)));
    if (texts.join("") !== text) {
      this.drawText(into, text, cursor);
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = 0; i < pieces.length; i += 1) {
      const { start, end, scope, severity } = pieces[i];
      // An EOF cursor (`cursor === bytes.length` === the last piece's end)
      // is drawn after the loop, outside the final decorated span (review
      // Finding 2.1.4); every other cursor belongs to exactly one piece.
      const here = cursor !== null && cursor >= start && cursor < end;
      const cls =
        scope && severity !== null
          ? `${scopeClass(scope)} ${diagClass(severity)}`
          : scope
            ? scopeClass(scope)
            : severity !== null
              ? diagClass(severity)
              : "";
      let target = frag;
      if (cls) {
        target = document.createElement("span");
        target.className = cls;
        frag.append(target);
      }
      this.drawText(target, texts[i], here ? cursor - start : null);
    }
    if (cursor !== null && cursor === bytes.length) frag.append(this.caret(" "));
    into.append(frag);
  }

  /**
   * The browser may have edited the view's DOM itself (IME preedit, an edit it
   * would not let us cancel), wherever its selection was. A subclass that
   * reuses DOM between draws must drop it here; this one rebuilds every draw.
   */
  forgetView() {}

  render() {
    // The browser owns the preedit range until compositionend. Replacing
    // its DOM, even from an idle reparse, can cancel the composition.
    if (!this.composing) this.draw();
  }

  draw() {
    this.code.textContent = "";
    const text = this.editor.text();
    const cursor = this.editor.cursor;
    if (this.#spans.length === 0 && this.#diagnostics.length === 0) {
      this.drawText(this.code, text, cursor);
    } else {
      this.drawDecorated(this.code, text, cursor);
    }
    this.drawStatus();
  }

  // -- input -----------------------------------------------------------

  onKeyDown(event) {
    // A key outside any composition while one is still marked live: the IME
    // was cancelled with neither compositionend nor a final insertText
    // (Chromium, native selection on the view). Drop the abandoned preedit,
    // or the guard in `render` would hide every later edit (Astra review).
    if (this.composing && !event.isComposing && event.keyCode !== 229) {
      this.composing = false;
      this.committed = false;
      this.forgetView();
      // Now, not after the key: a modifier or a browser shortcut returns
      // below without drawing, and the preedit would stay on screen and in a
      // native copy.
      this.render();
    }
    const key = keyOf(event);
    if (key === null) return;
    // A browser shortcut the page has no business eating. Ctrl-r is vici's
    // redo and is claimed; the rest of the ctrl range that browsers use for
    // navigation is left to the browser on purpose.
    if ((event.metaKey || event.altKey) && (key.length === 1 || key === "<lt>")) return;
    event.preventDefault();
    this.handle(key);
  }

  /** Feed one key, in vici's spelling. Also the entry point for tests. */
  handle(key) {
    this.message = "";
    if (this.ex !== null) return this.exKey(key);
    if (this.leaderPending) return this.leaderKey(key);
    for (const hook of this.#hooks) {
      if (hook.onKey?.(key, this) === true) return;
    }
    if (this.editor.mode === NORMAL && (key === this.options.leader || keyText(key) === this.options.leader)) {
      this.leaderPending = true;
      return this.render();
    }
    this.dispatch(key);
    this.render();
  }

  /** `handleKey` plus the host-side behaviours its effects imply. */
  dispatch(key, { autoIndent = true } = {}) {
    // Before the key, not after: `>>` shifts by the width in force where the
    // cursor already is, the same way it would in a file of that language.
    this.applySyntax();
    const beforeText = this.editor.text();
    const wasInsert = this.editor.mode === INSERT;
    const effects = this.editor.handleKey(key);
    const edits = [];
    for (const effect of effects) {
      if (effect.type === "prompt") {
        this.ex = "";
      } else if (effect.type === "edit") {
        this.#shiftDecorations(effect.edit);
        edits.push(effect.edit);
        if (autoIndent && (wasInsert || this.editor.mode === INSERT)) {
          this.autoIndent(effect.edit);
        }
      }
    }
    // vici reports an `edit` effect even for a command that lands where it
    // started (`ra` on an `a`, `guw` on lowercase text). Only a buffer that
    // actually changed counts as an edit for hosts and reparses (review
    // Finding 1.1); decorations above already shifted by a zero delta.
    this.#afterEdit(edits, beforeText);
    this.#reportMode();
  }

  /**
   * Tell `onModeChange` hooks if the mode differs from the last one reported.
   *
   * Reports queue and drain in order. A hook may change the mode, or replace
   * the buffer, from inside `onModeChange`; the report that causes is queued
   * and delivered to every hook after the current one has reached them all.
   * Without the queue, the nested report would reach every hook first and
   * the hooks after the one that re-entered would then get the stale report
   * last, so they would believe the editor was in the wrong mode (review
   * finding 8).
   */
  #reportMode() {
    const now = this.editor.mode;
    if (now === this.#reportedMode) return;
    this.#modeReports.push([MODE_KEY.get(now), MODE_KEY.get(this.#reportedMode)]);
    this.#reportedMode = now;
    if (this.#modeReports.length > 1) return; // a drain further up the stack delivers it
    try {
      while (this.#modeReports.length > 0) {
        const [mode, previous] = this.#modeReports[0];
        for (const hook of [...this.#hooks]) hook.onModeChange?.(mode, previous, this);
        this.#modeReports.shift();
      }
    } finally {
      // A hook threw: drop what is left rather than deliver it after a later
      // report. `#reportedMode` is already the editor's mode.
      this.#modeReports.length = 0;
    }
  }

  /** Called after one or more buffer edits inside `dispatch`. */
  onEdited(edits) {
    const text = this.editor.text();
    this.#refreshHighlight();
    this.options.onChange?.(text);
    for (const hook of this.#hooks) hook.onEdit?.(text, edits, this);
  }

  /**
   * Continue the previous line's indentation and comment marker into a line
   * an edit has just opened.
   *
   * A keyboard edit that adds a row in insert mode comes from `<CR>`, `o`
   * or `O`. Feeding the indentation as keys keeps it in the insert session's
   * undo group and in what `.` replays.
   */
  autoIndent(edit) {
    if (this.replaying) return;
    if (edit.newEndPoint.row <= edit.startPoint.row) return;
    const text = this.editor.text();
    const before = sliceToByte(text, this.editor.cursor);
    const start = before.lastIndexOf("\n");
    if (before.slice(start + 1) !== "") return; // not at a fresh line's start
    const previous = before.slice(0, start);
    const line = previous.slice(previous.lastIndexOf("\n") + 1);
    const { indent, lineComment } = this.syntax();
    const prefix = continuation(line, { indent, lineComment });
    if (prefix === "") return;
    this.replaying = true;
    try {
      for (const ch of prefix) {
        for (const e of this.editor.handleKey(ch === "\t" ? "<Tab>" : ch)) {
          if (e.type === "edit") this.#shiftDecorations(e.edit);
        }
      }
    } finally {
      this.replaying = false;
    }
  }

  leaderKey(key) {
    this.leaderPending = false;
    if (key === "F") {
      this.runFormat();
    } else if (key !== "<Esc>") {
      this.message = `no mapping for ${this.options.leader}${keyText(key) ?? key}`;
    }
    this.render();
  }

  // -- the ex line -----------------------------------------------------

  exKey(key) {
    if (key === "<Esc>") {
      this.ex = null;
    } else if (key === "<CR>") {
      const line = this.ex;
      this.ex = null;
      this.runEx(line.trim());
    } else if (key === "<BS>") {
      // By code point: a printable key outside the BMP appends two UTF-16
      // units, and removing one would leave a lone surrogate behind.
      if (this.ex === "") this.ex = null;
      else this.ex = Array.from(this.ex).slice(0, -1).join("");
    } else {
      this.ex += keyText(key) ?? "";
    }
    this.render();
  }

  /**
   * The ex commands this host defines. Deliberately four, not an ex parser:
   * anything beyond these belongs in vici or in the app, and a half-built ex
   * language is the kind of thing that quietly becomes the product.
   */
  runEx(line) {
    if (line === "w" || line === "write") return this.runFormat({ write: true });
    if (line === "q" || line === "q!") {
      this.message = "nothing to quit -- this editor is the page";
      return this.render();
    }
    if (/^\d+$/.test(line)) {
      const buffer = this.editor.buffer;
      const row = Math.min(Math.max(Number(line) - 1, 0), buffer.rowCount - 1);
      this.editor.jumpTo(buffer.rowStart(row));
      return this.render();
    }
    this.message = line === "" ? "" : `not an editor command: ${line}`;
    this.render();
  }

  // -- formatting ------------------------------------------------------

  /**
   * Run the host's formatter over the buffer and put the result back.
   *
   * Both `<leader>F` and `:w` land here; `write` only decides whether
   * `onWrite` fires, because "save" in this app means "format and keep",
   * and a save that skipped the format would be a different feature.
   *
   * `format(text)` returns the formatted text, or `{ text, message }` to add
   * a note to the status line ("formatted -- 2 tables realigned").
   *
   * The formatter is awaited, and keys keep arriving meanwhile. If the
   * buffer or the mode changed during the await, the result is for a text
   * the user has moved past: putting it back would overwrite what they typed
   * (or, from insert mode, return them to normal mode mid-word). So it is
   * refused, the buffer is left alone and the status says so; `onWrite`
   * does not fire. A cursor that merely moved is not a change.
   */
  async runFormat({ write = false } = {}) {
    const format = this.options.format;
    if (!format) {
      this.message = "no formatter attached";
      return this.render();
    }
    const before = this.editor.text();
    const mode = this.editor.mode;
    this.message = "formatting…";
    this.render();
    let result;
    try {
      result = await format(before);
    } catch (error) {
      this.message = error?.message ?? String(error);
      return this.render();
    }
    if (this.editor.text() !== before || this.editor.mode !== mode) {
      this.message = `${write ? "not written" : "not formatted"}: the buffer changed while formatting`;
      return this.render();
    }
    const after = typeof result === "string" ? result : result.text;
    if (after !== before) {
      this.#putFormatted(after);
      this.options.onChange?.(after);
    }
    const status = write
      ? after === before
        ? "written (no change)"
        : "written"
      : after === before
        ? "already formatted"
        : "formatted";
    const note = typeof result === "string" ? "" : (result.message ?? "");
    this.message = note ? `${status} -- ${note}` : status;
    if (write) this.options.onWrite?.(after);
    this.render();
  }

  /**
   * Replace the buffer with the formatter's output, keeping the cursor on its
   * row and column rather than its offset: a reformat moves every byte after
   * the first change, so an offset is meaningless afterwards, while a row
   * survives all but the rewrapping ones. Read when the result arrives, not
   * before the await, so a cursor moved meanwhile stays where it was moved.
   */
  #putFormatted(after) {
    const { row, col } = this.editor.cursorPoint();
    this.replaceAll(after);
    const buffer = this.editor.buffer;
    const target = Math.min(row, buffer.rowCount - 1);
    const start = buffer.rowStart(target);
    this.editor.jumpTo(Math.min(start + col, buffer.rowContentEnd(target)));
  }

  // -- host access -----------------------------------------------------

  text() {
    return this.editor.text();
  }

  /**
   * Replace the whole buffer. The one seam a subclass needs, because a
   * wholesale replacement invalidates anything cached about the old text --
   * which is exactly what the markdown surface caches.
   */
  replaceAll(text) {
    this.#spans = [];
    this.#diagnostics = [];
    this.editor.setText(text);
    // Discard any pre-replacement edits collected by an enclosing batch()
    // so its finally block does not emit a stale onEdited after wholesale
    // replacement (Finding 2.7).
    if (this.#batchDepth > 0) {
      this.#batchEdits = [];
      this.#batchBeforeText = this.editor.text();
    }
    this.#refreshHighlight();
    for (const hook of this.#hooks) hook.onEdit?.(text, null, this);
    this.#reportMode();
  }

  setText(text) {
    this.replaceAll(text);
    this.message = "";
    this.ex = null;
    this.render();
  }

  /** The cursor's byte offset -- what the markdown surface asks the tree about. */
  get cursor() {
    return this.editor.cursor;
  }

  /**
   * The vi mode: `"normal"`, `"insert"`, `"replace"`, `"visual"` or
   * `"visual-line"`. A name rather than vici's numeric constant, so a host
   * never needs to import vici to read it.
   */
  get mode() {
    return MODE_KEY.get(this.editor.mode);
  }

  /**
   * Move the cursor to the UTF-8 byte offset `offset` and redraw. The offset
   * is clamped to the buffer and to a character the current mode can rest on,
   * and the move is recorded in the jump list, so `<C-o>` returns to where the
   * cursor was -- the same as vi's own `:123` and `G`. Focus is the host's
   * call: this does not take it.
   */
  jumpTo(offset) {
    this.editor.jumpTo(offset);
    this.render();
  }
}
