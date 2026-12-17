// Generates keystroke.excalidraw. Colours as in editor-map.mjs.
import { homedir } from "node:os";
const { Diagram } = await import(`${homedir()}/.claude/skills/excalidraw-diagram/lib.mjs`);
const d = new Diagram();
d.title(0, 0, "KEYSTROKE", "What happens when you press a key");
const w = 250, h = 110, y1 = 90, y2 = 330, y3 = 570;
const x = (i) => i * 330;
const br = d.box(x(0), y1, w, h, "Browser\nkeydown event", { fill: "white" });
const key = d.box(x(1), y1, w, h, "keyOf(event)\n\"i\", \"<Esc>\", \"<C-n>\"", { fill: "green", size: 17 });
const gate = d.box(x(2), y1, w, h, "Ex line or leader?\n:w and \\F are handled\nhere, not in vici", { fill: "green", size: 16 });
const onkey = d.box(x(3), y1, w, h, "onKey hooks\nthe popup takes <Tab>,\n<C-n>, <C-y> here", { fill: "green", size: 16 });
d.arrow(br, key); d.arrow(key, gate); d.arrow(gate, onkey);

const vici = d.box(x(3), y2, w, h, "vici\neditor.handleKey(key)", { fill: "blue" });
const eff = d.box(x(2), y2, w, h, "Effects\nedit, mode, prompt,\nscroll, bell …", { fill: "blue", size: 17 });
const upd = d.box(x(1), y2, w, h, "Host-side work\nautoindent, shift spans\nand diagnostics", { fill: "green", size: 16 });
const draw = d.box(x(0), y2, w, h, "render()\nredraws the text,\ncaret and status line", { fill: "green", size: 16 });
d.arrow(onkey, vici, { label: "not consumed" }); d.arrow(vici, eff); d.arrow(eff, upd); d.arrow(upd, draw);

const oc = d.box(x(1) - 165, y3, w, h, "Text changed\nhighlight(), onChange,\nonEdit hooks", { fill: "amber", size: 16 });
const om = d.box(x(2) - 165, y3, w, h, "Mode changed\nonModeChange hooks", { fill: "amber", size: 16 });
d.arrow(upd, oc); d.arrow(upd, om);
d.text(x(3) - 110, y3 + 5, "Your code plugs in at the amber\nboxes, at onKey, and at onRender\n(runs after a redraw).", { size: 17, colour: "#b45309" });
d.text(0, y3 + 150, "Autoindent feeds its spaces back through handleKey, so undo and \".\" treat them as typed.", { size: 17 });
d.save("keystroke.excalidraw");
