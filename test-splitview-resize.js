/* Verifies split-view panes are genuinely resizable and that the tree shape
   used for dragging can never silently drift from the pane-count declared in
   LAYOUTS — the two are supposed to describe the same seven layouts. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const s = fs.readFileSync("src/SplitView.jsx", "utf8");

console.log("\n1) Resizable components actually imported and used");
check("imports the resizable primitives", /import \{ ResizablePanelGroup, ResizablePanel, ResizableHandle \} from "@\/components\/ui\/resizable"/.test(s));
check("renders ResizablePanelGroup, not a fixed grid", s.includes("<ResizablePanelGroup"));
check("no leftover gridTemplateAreas rendering path", !/gridTemplateAreas: preset\.areas/.test(s));
// The visible grip was removed deliberately - you drag the edge itself.
check("handles render between panes", /<ResizableHandle/.test(s));
check("handle has an enlarged hit area to grab", /after:w-2/.test(s));
check("no visible grip furniture", !/<ResizableHandle withHandle/.test(s));
check("each group persists its own dragged size", /useDefaultLayout\(\{ id, storage/.test(s) && /id=\{`splitview-\$\{preset\.id\}-\$\{path\}`\}/.test(s));

console.log("\n2) TREES leaf count matches LAYOUTS panes for every layout");
const layoutsSrc = s.slice(s.indexOf("export const LAYOUTS"), s.indexOf("const AREA_KEYS"));
const panes = {};
for (const m of layoutsSrc.matchAll(/id: "(\w+)",[\s\S]*?panes: (\d+)/g)) panes[m[1]] = Number(m[2]);
check("found all 7 layout presets", Object.keys(panes).length === 7, `found ${Object.keys(panes).length}`);

const treeStart = s.indexOf("const TREES = {");
let depth = 0, i = s.indexOf("{", treeStart), treeEnd = -1;
for (; i < s.length; i++) { if (s[i] === "{") depth++; if (s[i] === "}") { depth--; if (depth === 0) { treeEnd = i; break; } } }
const treesSrc = s.slice(treeStart, treeEnd + 1);

for (const [id, expected] of Object.entries(panes)) {
  const keyIdx = treesSrc.indexOf(id + ":");
  const bStart = treesSrc.indexOf("{", keyIdx);
  let d = 0, j = bStart, bEnd = -1;
  for (; j < treesSrc.length; j++) { if (treesSrc[j] === "{") d++; if (treesSrc[j] === "}") { d--; if (d === 0) { bEnd = j; break; } } }
  const block = treesSrc.slice(bStart, bEnd + 1);
  const leaves = (block.match(/area:\s*"/g) || []).length;
  check(`${id}: ${expected} panes declared -> ${leaves} tree leaves`, leaves === expected, `mismatch would mean a pane is unreachable or duplicated`);
}

console.log("\n3) Split sizes are honoured, not hardcoded");
check("leaf defaultSize comes from the caller, not a constant", /defaultSize=\{size \?\? 100\}/.test(s),
  "a hardcoded 100 here would make every split render 50/50 on first launch regardless of its intended shape");
check("group children pass their assigned size down", /renderNode\(child, `\$\{path\}-\$\{i\}`, node\.sizes\[i\]\)/.test(s));

console.log("\n4) The scroll-in-split-pane fix from the same session");
const app = fs.readFileSync("src/App.jsx", "utf8");
check("chatSurface root has min-height:0 for column-flex contexts", /const chatSurface = \(\) => \(\s*\n\s*<div style=\{\{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 \}\}>/.test(app));

console.log("\n5) chat:send no longer throws on every message");
const main = fs.readFileSync("electron/main.js", "utf8");
check('chat:send destructures chatId from its own payload', /ipcMain\.handle\("chat:send", async \(evt, \{ requestId, target, messages, useTools, chatId \}\) => \{/.test(main));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
