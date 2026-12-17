// Generates language-layer.excalidraw. Colours as in editor-map.mjs.
import { homedir } from "node:os";
const { Diagram } = await import(`${homedir()}/.claude/skills/excalidraw-diagram/lib.mjs`);
const d = new Diagram();
d.title(0, 0, "LANGUAGE-LAYER", "From text to formatted text and colours");
d.zone(0, 70, 1500, 480, "In the browser: web/js/lang.js", { fill: "violet" });
const text = d.box(30, 140, 200, 100, "Text", { fill: "amber", size: 20 });
const parse = d.box(310, 140, 250, 100, "parseDoc()\ntable-driven parser", { fill: "white", size: 17 });
const inj = d.box(640, 140, 250, 100, "injectAll()\nparses code fences in\ntheir own language", { fill: "white", size: 16 });
const tree = d.box(970, 140, 230, 100, "Tree\nbyte offsets", { fill: "white", size: 20 });
d.arrow(text, parse); d.arrow(parse, inj); d.arrow(inj, tree);
const out = d.box(400, 400, 210, 100, "Formatted text,\nor a Refusal", { fill: "amber", size: 18 });
const fmt = d.box(680, 400, 220, 100, "format(tree,\npackages, width)", { fill: "white", size: 17 });
const hl = d.box(970, 400, 230, 100, "highlight(tree,\npackages)", { fill: "white", size: 17 });
const spans = d.box(1270, 400, 200, 100, "Spans\n{start, end, scope}", { fill: "amber", size: 16 });
d.arrow([1010, 246], [830, 394], { label: "markdown: project()\nthe prose first" }); d.arrow(tree, hl); d.arrow(fmt, out); d.arrow(hl, spans);

d.zone(0, 690, 1500, 235, "", { fill: "grey" });
d.text(30, 885, "Generated beforehand by ./web/gen.py; the data files are fetched when first needed", { size: 19, colour: "#475569" });
d.box(30, 730, 280, 110, "web/data/blobs/\nparse tables, made from\ntree-sitter grammars", { fill: "white", size: 16 });
d.box(650, 730, 280, 110, "web/data/packages/\nformat rules, copied from\npackages/*.json", { fill: "white", size: 16 });
d.box(970, 730, 230, 110, "web/data/highlight/\nhighlight rules", { fill: "white", size: 16 });
d.box(1240, 730, 230, 110, "web/vendor/\nparser, formatter and\nhighlighter code", { fill: "white", size: 16 });
d.arrow([290, 724], [370, 246], { dashed: true });
d.arrow([790, 724], [790, 506], { dashed: true });
d.arrow([1085, 724], [1085, 506], { dashed: true });
d.text(0, 945, "The formatter and highlighter also exist in Rust (rust/), reading the same packages.", { size: 18 });
d.save("language-layer.excalidraw");
