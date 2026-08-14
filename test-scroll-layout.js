/**
 * Regression guard for the scroll/height-propagation bugs fixed in v1.3.3.
 *
 * All three had the same shape: a container declared itself scrollable, but
 * nothing upstream ever bounded its height, so scrollHeight === clientHeight
 * and the content was simply clipped. Verified by measuring the real rendered
 * DOM in headless Chromium (see measure.cjs / run-panels.cjs); these are the
 * cheap source-level guards that keep the fixes in place.
 */
const fs = require("fs");
const path = require("path");
let pass = 0, fail = 0;
const check = (n, ok, d = "") => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${n} ${d}`); ok ? pass++ : fail++; };
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");

const settings = read("src/Settings.jsx");
const resizable = read("src/components/ui/resizable.tsx");
const splitView = read("src/SplitView.jsx");
const css = read("src/index.css");

console.log("\nSettings dialog height propagation\n");
// DialogContent is display:grid. Its implicit row is auto-sized, so it grows
// to content and the dialog's own height never constrains anything below it.
// An explicit minmax(0,1fr) track caps the row at the container height.
check("DialogContent pins its grid row to minmax(0,1fr)",
  /grid-rows-\[minmax\(0,1fr\)\]/.test(settings));
check("Tabs root can shrink below its content (min-h-0)",
  /data-region="Settings dialog"/.test(settings) && /className="flex h-full min-h-0 w-full"/.test(settings));
check("settings body is a native scroll container",
  /<div data-region="Settings panel" className="[^"]*overflow-y-auto/.test(settings));
check("settings nav scrolls independently",
  /data-region="Settings nav" className="[^"]*overflow-y-auto/.test(settings));

console.log("\nResizable panel groups (react-resizable-panels v4)\n");
// v4 renamed `direction` to `orientation`. Passing the v2 name meant the prop
// was dropped and every group silently fell back to horizontal, flattening
// the nested layouts.
check("panel group forwards an orientation to the library",
  /orientation=\{dir\}/.test(resizable));
check("panel group still accepts the old `direction` name",
  /direction \?\? "horizontal"/.test(resizable));
check("vertical groups get flex-col from the attribute they actually set",
  /data-\[orientation=vertical\]:flex-col/.test(resizable)
  && !/aria-\[orientation=vertical\]:flex-col/.test(resizable));
check("SplitView passes orientation, not direction",
  /orientation=\{node\.dir === "h"/.test(splitView) && !/direction=\{node\.dir/.test(splitView));
// A nested group is only valid inside a Panel; a bare nested Group is dropped.
check("nested groups are wrapped in a ResizablePanel",
  /if \(size == null\) return group;/.test(splitView));

console.log("\nNative scrollbars are visible\n");
const sb = /::-webkit-scrollbar \{ width: (\d+)px/.exec(css);
check("scrollbar is at least 12px wide", sb && Number(sb[1]) >= 12, sb ? `got ${sb[1]}px` : "not found");
check("scrollbar track is painted, not transparent",
  /::-webkit-scrollbar-track \{[^}]*background: color-mix/.test(css));
check("scrollbar thumb contrasts with the track",
  /::-webkit-scrollbar-thumb \{[^}]*muted-foreground/.test(css));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
