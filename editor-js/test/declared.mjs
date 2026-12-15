// What `types/index.d.ts` declares, read with the TypeScript compiler rather
// than by pattern-matching the file, so a declaration that only *looks* right
// cannot satisfy the staleness checks.

import { fileURLToPath } from "node:url";
import ts from "typescript";

export const DTS = fileURLToPath(new URL("../types/index.d.ts", import.meta.url));

/**
 * `values`: names the module exports as values (classes, functions,
 * constants) -- the set `src/index.js` must export at runtime.
 * `members`: for each exported class and interface, its declared member
 * names (constructors and index signatures excluded).
 */
export function declared() {
  const program = ts.createProgram([DTS], { noEmit: true, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"] });
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(program.getSourceFile(DTS));
  const values = [];
  const members = {};
  for (const symbol of checker.getExportsOfModule(module)) {
    if (symbol.flags & ts.SymbolFlags.Value) values.push(symbol.name);
    if (symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) {
      members[symbol.name] = [...symbol.members.keys()].filter((name) => !name.startsWith("__"));
    }
  }
  return { values: values.sort(), members };
}
