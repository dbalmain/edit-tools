// A consumer of the public API, type-checked by `test/types.test.js` with
// `tsc --noEmit`. It imports the package by name, so the `exports` map's
// `types` entry is exercised too. Never run.

import {
  VimEditor,
  attachCompletion,
  attachDiagnostics,
  attachLsp,
  LspClient,
  DEFAULT_TOKEN_TYPES,
  DEFAULT_TOKEN_MODIFIERS,
  DEFAULT_SEMANTIC_SCOPES,
  byteOffsetToPosition,
  positionToByteOffset,
  rangeToByteSpan,
  decodeSemanticTokens,
  diagnosticsToByteSpans,
  type Mode,
  type TextEdit,
  type VimEditorHook,
} from "@dbalmain/editor-tools";

export async function mountCheckout(host: HTMLElement, worker: Worker): Promise<() => void> {
  const editor = new VimEditor(host, {
    text: "| where cart.total > 100",
    language: "shopql",
    indent: 2,
    lineComment: "#",
    extensionEscapeFallback: true,
    onChange: (text: string) => void text.length,
  });

  const hook: VimEditorHook = {
    onModeChange(mode: Mode, previous: Mode) {
      if (previous === "insert" && mode === "normal") editor.setSpans([]);
    },
    onEdit(_text, edits) {
      if (edits !== null) void edits[0]?.startByte;
    },
  };
  const unhook = editor.addHook(hook);
  editor.jumpTo(positionToByteOffset(editor.text(), { line: 0, character: 2 }));
  const mode: Mode = editor.mode;
  void mode;

  const client = new LspClient(worker);
  const lsp = await attachLsp(editor, client, { uri: "file:///checkout.shopql", filter: false });
  const edits: TextEdit[] = await client.formatting("file:///checkout.shopql", { tabSize: 2, insertSpaces: true });
  for (const edit of edits) void rangeToByteSpan(editor.text(), edit.range);

  const completion = attachCompletion(editor, { complete: ({ prefix }) => [{ label: `${prefix}login` }] });
  const diagnostics = attachDiagnostics(editor);
  diagnostics.setDiagnostics([{ start: 0, end: 1, severity: 2, message: "slow query" }]);
  const position = byteOffsetToPosition(editor.text(), editor.cursor);
  editor.setSpans(decodeSemanticTokens(editor.text(), [0, position.character, 1, 0, 0], null, DEFAULT_SEMANTIC_SCOPES));
  void diagnosticsToByteSpans(editor.text(), [{ range: { start: position, end: position }, message: "x" }]);
  void [DEFAULT_TOKEN_TYPES.length, DEFAULT_TOKEN_MODIFIERS.length, editor.view === document.activeElement];

  return () => {
    unhook();
    completion.destroy();
    diagnostics.destroy();
    lsp.destroy();
    client.dispose();
  };
}
