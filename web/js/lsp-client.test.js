// Pure Node tests for `web/js/lsp-client.js` (no DOM, no vendor/).

import test from "node:test";
import assert from "node:assert/strict";
import {
  LspClient,
  byteOffsetToPosition,
  positionToByteOffset,
  rangeToByteSpan,
  decodeSemanticTokens,
  diagnosticsToByteSpans,
} from "./lsp-client.js";
import { attachToyLspServer } from "./lsp-demo-worker.js";

test("byteOffsetToPosition and positionToByteOffset round-trip across ASCII, CJK, and emoji", () => {
  // Line 0: "a日本😀b" -> UTF-8 bytes: a(1) + 日(3) + 本(3) + 😀(4) + b(1) = 12 bytes
  // UTF-16 code units: a(1) + 日(1) + 本(1) + 😀(2) + b(1) = 6 units
  const text = "a日本😀b\nsecond";
  const cases = [
    [0, { line: 0, character: 0 }],
    [1, { line: 0, character: 1 }],
    [4, { line: 0, character: 2 }],
    [7, { line: 0, character: 3 }],
    [11, { line: 0, character: 5 }],
    [12, { line: 0, character: 6 }],
    [13, { line: 1, character: 0 }],
    [19, { line: 1, character: 6 }],
  ];
  for (const [byte, pos] of cases) {
    assert.deepEqual(byteOffsetToPosition(text, byte), pos, `byte ${byte}`);
    assert.equal(positionToByteOffset(text, pos), byte, `pos ${JSON.stringify(pos)}`);
  }
  // Out-of-bounds positions clamp safely without throwing.
  assert.equal(positionToByteOffset(text, { line: 99, character: 99 }), 19);
  assert.equal(positionToByteOffset(text, { line: -1, character: -5 }), 0);
  // Mid-surrogate character offset (4 lands inside 😀 at UTF-16 3..5) stops before 😀.
  assert.equal(positionToByteOffset(text, { line: 0, character: 4 }), 7);
});

test("positions at or past the last line resolve to EOF, not the last line's start (Finding 2.1.1)", () => {
  const text = "foo\nbar"; // 7 bytes, lines 0 and 1
  assert.equal(positionToByteOffset(text, { line: 2, character: 0 }), 7);
  assert.equal(positionToByteOffset(text, { line: 99, character: 0 }), 7);
  assert.deepEqual(
    rangeToByteSpan(text, { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } }),
    { start: 4, end: 7 },
  );
  assert.deepEqual(
    rangeToByteSpan(text, { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } }),
    { start: 0, end: 7 },
  );
  // Trailing newline: line 1 is the empty last line, EOF is its start.
  assert.equal(positionToByteOffset("foo\n", { line: 2, character: 0 }), 4);
  assert.equal(positionToByteOffset("foo\n", { line: 1, character: 0 }), 4);
});

test("rangeToByteSpan converts multi-line LSP ranges", () => {
  const text = "def foo\n  status:500\n";
  const span = rangeToByteSpan(text, {
    start: { line: 0, character: 4 },
    end: { line: 1, character: 8 },
  });
  assert.equal(new TextDecoder().decode(new TextEncoder().encode(text).subarray(span.start, span.end)), "foo\n  status");
});

test("decodeSemanticTokens decodes delta-encoded tokens across lines and Unicode", () => {
  const text = 'def 日本 = "😀"\n# note';
  const legend = { tokenTypes: ["keyword", "string", "comment", "variable"], tokenModifiers: ["readonly"] };
  // Line 0: "def" at 0 len 3 (keyword), "\"😀\"" at 9 len 4 UTF-16 units (string)
  // Line 1: "# note" at 0 len 6 (comment)
  const data = [
    0, 0, 3, 0, 0,
    0, 9, 4, 1, 0,
    1, 0, 6, 2, 1,
  ];
  const spans = decodeSemanticTokens(text, data, legend);
  const bytes = new TextEncoder().encode(text);
  const dec = new TextDecoder();
  assert.deepEqual(
    spans.map((s) => [s.scope, dec.decode(bytes.subarray(s.start, s.end))]),
    [
      ["keyword", "def"],
      ["string", '"😀"'],
      ["comment", "# note"],
    ],
  );

  // Custom function scopeMap receives decoded modifier names.
  const custom = decodeSemanticTokens(text, data, legend, (type, mods) =>
    mods.includes("readonly") ? `${type}.readonly` : null,
  );
  assert.equal(custom.length, 1);
  assert.equal(custom[0].scope, "comment.readonly");
});

test("diagnosticsToByteSpans widens zero-width ranges by one code point safely", () => {
  const text = "a😀b\n";
  const diags = diagnosticsToByteSpans(text, [
    { range: { start: { line: 0, character: 1 }, end: { line: 0, character: 1 } }, severity: 1, message: "here" },
    { range: { start: { line: 0, character: 4 }, end: { line: 0, character: 4 } }, severity: 2, message: "eol" },
  ]);
  // Zero-width at 😀 widens across all 4 UTF-8 bytes of 😀.
  assert.equal(diags[0].start, 1);
  assert.equal(diags[0].end, 5);
  assert.equal(diags[0].severity, 1);
  // Zero-width at EOL stays zero-width without crossing newline.
  assert.equal(diags[1].start, 6);
  assert.equal(diags[1].end, 6);
});

test("diagnosticsToByteSpans never splits an astral character on a mid-surrogate range (Finding 2.1.2)", () => {
  // "a😀b": UTF-16 a(0), 😀(1..3), b(3); bytes a(1) 😀(4) b(1).
  // character 2 lands on 😀's low surrogate; widening must cover all 4
  // bytes of 😀, not 3 (which would split the character and, in the
  // editor, silently drop every decoration in the buffer).
  const diags = diagnosticsToByteSpans("a😀b", [
    { range: { start: { line: 0, character: 2 }, end: { line: 0, character: 2 } }, severity: 1, message: "mid" },
  ]);
  assert.deepEqual([diags[0].start, diags[0].end], [1, 5]);

  // Out-of-bounds lines stay at EOF (or 0) and are not widened over a
  // character of the clamped line.
  const oob = diagnosticsToByteSpans("hello\nworld", [
    { range: { start: { line: 99, character: 0 }, end: { line: 99, character: 0 } }, severity: 1, message: "oob" },
    { range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } }, severity: 1, message: "eof" },
    { range: { start: { line: -1, character: 0 }, end: { line: -1, character: 0 } }, severity: 1, message: "neg" },
  ]);
  assert.deepEqual([oob[0].start, oob[0].end], [11, 11]);
  assert.deepEqual([oob[1].start, oob[1].end], [11, 11]);
  assert.deepEqual([oob[2].start, oob[2].end], [0, 0]);
});

test("LspClient speaks initialize, didOpen/didChange, completion, publishDiagnostics, and semanticTokens/full", async () => {
  const channel = new MessageChannel();
  const detachServer = attachToyLspServer(channel.port2);
  const diagnosticsLog = [];
  const client = new LspClient(channel.port1, {
    onDiagnostics: (params) => diagnosticsLog.push(params),
  });

  try {
    const init = await client.initialize();
    assert.equal(client.initialized, true);
    assert.equal(init.serverInfo.name, "toy-lsp-worker");
    assert.ok(client.semanticTokensLegend.tokenTypes.includes("keyword"));

    const uri = "file:///test.kk";
    const text1 = "def q = status:500 # TODO\n";
    client.didOpen(uri, "demo-lsp", text1);

    // Wait for published diagnostics from didOpen
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(diagnosticsLog.length, 1);
    assert.equal(diagnosticsLog[0].uri, uri);
    assert.equal(diagnosticsLog[0].diagnostics.length, 1);
    assert.match(diagnosticsLog[0].diagnostics[0].message, /TODO/);

    // Semantic tokens
    const tokens = await client.semanticTokensFull(uri);
    const spans = decodeSemanticTokens(text1, tokens.data, client.semanticTokensLegend);
    assert.ok(spans.some((s) => s.scope === "keyword" && text1.slice(s.start, s.end) === "def"));
    assert.ok(spans.some((s) => s.scope === "number" && text1.slice(s.start, s.end) === "500"));
    assert.ok(spans.some((s) => s.scope === "comment"));

    // Completions
    const comp1 = await client.completion(uri, { line: 0, character: 2 });
    assert.ok(comp1.items.some((item) => item.label === "status"));

    // didChange updates document and triggers fresh diagnostics & status: completions
    const text2 = "unknown status:";
    const version = client.didChange(uri, text2);
    assert.equal(version, 2);

    const comp2 = await client.completion(uri, { line: 0, character: text2.length }, { triggerKind: 2, triggerCharacter: ":" });
    assert.deepEqual(
      comp2.items.map((item) => item.label),
      ["200", "404", "500", "503"],
    );

    await new Promise((r) => setTimeout(r, 20));
    const latest = diagnosticsLog.at(-1);
    assert.equal(latest.version, 2);
    assert.ok(latest.diagnostics.some((d) => d.severity === 1 && /unknown/.test(d.message)));

    // Unknown method rejects with JSON-RPC error code
    await assert.rejects(() => client.request("textDocument/nonExistent", {}), (err) => err.code === -32601);

    await client.shutdown();
  } finally {
    client.dispose();
    detachServer();
    channel.port1.close();
    channel.port2.close();
  }
});

test("LspClient tracks document versions for stale-diagnostic checks (Finding 2.2.1)", async () => {
  const channel = new MessageChannel();
  const client = new LspClient(channel.port1);
  try {
    const uri = "file:///versions.kk";
    assert.equal(client.documentVersion(uri), undefined);
    client.didOpen(uri, "demo", "hi");
    assert.equal(client.documentVersion(uri), 1);
    assert.equal(client.didChange(uri, "hi!"), 2);
    assert.equal(client.documentVersion(uri), 2);
    client.didClose(uri);
    assert.equal(client.documentVersion(uri), undefined);
  } finally {
    client.dispose();
    channel.port1.close();
    channel.port2.close();
  }
});

test("LspClient rejects in-flight requests on dispose and answers server requests", async () => {
  const channel = new MessageChannel();
  const seen = [];
  channel.port2.addEventListener("message", (event) => {
    seen.push(event.data);
  });
  channel.port2.start();

  const client = new LspClient(channel.port1, {
    onRequest: (method) => (method === "workspace/configuration" ? [{ tabSize: 2 }] : null),
  });
  try {
    // Server -> client request
    channel.port2.postMessage({ jsonrpc: "2.0", id: 99, method: "workspace/configuration", params: {} });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen[0], { jsonrpc: "2.0", id: 99, result: [{ tabSize: 2 }] });

    // Dispose rejects pending client request
    const inflight = client.request("textDocument/hover", {});
    client.dispose();
    await assert.rejects(() => inflight, /disposed/);
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
});
