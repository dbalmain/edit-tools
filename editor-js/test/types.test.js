// The hand-written `types/index.d.ts` is the API contract (D53). These tests
// fail when it drifts from the code it describes.
//
// Discriminating cases: adding an export to `src/index.js` without declaring
// it, declaring a name the runtime lacks, or renaming a method on one side
// only. Each changes one of the sets compared below. Instance fields of
// `VimEditor` and the attach handles need a DOM; the browser suite checks
// those against a live editor with the same `declared()`.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as runtime from "../src/index.js";
import { declared } from "./declared.mjs";

const { values, members } = declared();

test("the runtime exports and the declared value exports are the same set", () => {
  assert.deepEqual(Object.keys(runtime).sort(), values);
});

test("every declared VimEditor method and accessor exists on its prototype", () => {
  // Fields (`host`, `view`, `language`) are assigned per instance and are
  // checked in the browser suite; everything else lives on the prototype.
  const fields = new Set(["host", "view", "language"]);
  const missing = members.VimEditor.filter((name) => !fields.has(name) && !(name in runtime.VimEditor.prototype));
  assert.deepEqual(missing, []);
});

test("a live LspClient has every declared member", () => {
  const transport = { postMessage() {}, addEventListener() {}, removeEventListener() {} };
  const client = new runtime.LspClient(transport);
  try {
    assert.deepEqual(members.LspClient.filter((name) => !(name in client)), []);
  } finally {
    client.dispose();
  }
});

test("a typed consumer of every export type-checks against the declarations", () => {
  const project = fileURLToPath(new URL("./types/tsconfig.json", import.meta.url));
  const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
  try {
    execFileSync(process.execPath, [tsc, "-p", project], { encoding: "utf8", stdio: "pipe" });
  } catch (error) {
    assert.fail(`tsc --noEmit failed:\n${error.stdout}${error.stderr}`);
  }
});

test("the typed consumer imports every value export", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./types/consumer.ts", import.meta.url), "utf8");
  const imported = source.match(/import \{([^}]*)\} from "@dbalmain\/editor-tools";/)?.[1] ?? "";
  const names = imported.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("type "));
  assert.deepEqual(names.sort(), values);
});
