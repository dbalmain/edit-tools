// Generates lsp-loop.excalidraw. Colours as in editor-map.mjs.
import { homedir } from "node:os";
const { Diagram } = await import(`${homedir()}/.claude/skills/excalidraw-diagram/lib.mjs`);
const d = new Diagram();
d.title(0, 0, "LSP-LOOP", "How a language server reaches the editor");
const ed = d.box(0, 100, 250, 640, "VimEditor\n\n\naddHook()\n\nsetSpans()\n\nsetDiagnostics()\n\napplyEdits()", { fill: "green" });
const row = (y, a, b) => [
  d.box(470, y, 290, 90, a, { fill: "green", size: 16 }),
  b,
];
const [sync] = row(100, "attachLsp\nsends the whole text\nafter every edit");
const [comp] = row(235, "attachCompletion\npopup, 80 ms after typing");
const [diag] = row(370, "attachDiagnostics\nunderlines and message bar");
const [tok] = row(505, "attachLsp\nsemantic tokens to spans,\n80 ms after an edit");
const [fmt] = row(640, "attachLsp, optional\nformats on leaving\ninsert mode");
const cl = d.box(1060, 100, 200, 630, "LspClient\n\nJSON-RPC over\npostMessage", { fill: "green" });
const srv = d.box(1440, 100, 230, 630, "Language server\nin a Web Worker\n\nsupplied by\nthe host page", { fill: "amber" });
const mid = (b) => b.y + b.height / 2;
const L = (b, label, back) => back ? d.arrow([464, mid(b)], [256, mid(b)], { label }) : d.arrow([256, mid(b)], [464, mid(b)], { label });
L(sync, "onEdit"); L(comp, "accepted item", true); L(diag, "underlines", true); L(tok, "colours", true); L(fmt, "edits", true);
const R = (b, label, back) => back ? d.arrow([1054, mid(b)], [766, mid(b)], { label }) : d.arrow([766, mid(b)], [1054, mid(b)], { label });
R(sync, "didOpen, didChange"); 
const both = (b, label) => d.arrow([766, mid(b)], [1054, mid(b)], { label, tail: "arrow" });
both(comp, "completion"); R(diag, "publishDiagnostics", true); both(tok, "semanticTokens/full"); both(fmt, "formatting");
d.arrow([1266, 415], [1434, 415], { tail: "arrow" });
d.text(0, 775, "If the text changed while a request was out, tokens and formatting drop the answer, and diagnostics for an\nolder version are ignored. The server sees UTF-16 positions, the editor uses byte offsets; lsp-client.js converts.", { size: 17 });
d.save("lsp-loop.excalidraw");
