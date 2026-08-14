/* Verifies the settings scroll fix and button feedback are actually wired,
   not just present as CSS that nothing references. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const settings = fs.readFileSync("src/Settings.jsx", "utf8");
const css = fs.readFileSync("src/index.css", "utf8");
const scrollArea = fs.readFileSync("src/components/ui/scroll-area.tsx", "utf8");
const button = fs.readFileSync("src/components/ui/button.tsx", "utf8");
const iconButton = fs.readFileSync("src/components/ui/icon-button.jsx", "utf8");
const tabsRail = fs.readFileSync("src/components/ui/tabs-rail.jsx", "utf8");
const app = fs.readFileSync("src/App.jsx", "utf8");

console.log("\n1) Settings dialog scroll fix");
check("DialogContent clips overflow", /DialogContent className="[^"]*overflow-hidden/.test(settings));
check("Tabs wrapper has explicit height", /className="flex h-full min-h-0 w-full"/.test(settings));
check("content column has min-h-0", /className="flex min-h-0 min-w-0 flex-1 flex-col"/.test(settings));
check("settings panel is a native scroll container with min-h-0", /<div data-region="Settings panel" className="[^"]*min-h-0[^"]*overflow-y-auto/.test(settings));
check("settings panel scrolls vertically, never horizontally", /data-region="Settings panel"[^>]*overflow-y-auto overflow-x-hidden/.test(settings));
check("ScrollArea Root clips its own overflow", /className=\{cn\("relative overflow-hidden"/.test(scrollArea));

console.log("\n2) Elevation ladder exists and is used");
check(".surface defined", /\.surface\s*\{/.test(css));
check(".surface-sunken defined, one step toward background", /\.surface-sunken\s*\{[^}]*color-mix/.test(css));
check(".surface-raised defined, with a lift shadow", /\.surface-raised\s*\{[^}]*box-shadow/.test(css));
check("settings scroll body actually uses surface-sunken", /<div data-region="Settings panel" className="surface-sunken/.test(settings));

console.log("\n3) Button press + halo");
check("halo-pulse keyframe defined", /@keyframes halo-pulse/.test(css));
check("keyframe has two shadows (ring + bloom), not one", /0 0 0 5px[\s\S]{0,60}0 0 14px 4px/.test(css));
check("halo only fires on :active", /\.halo-press:active\s*\{/.test(css));
check("reduce-motion turns the halo off", /\.reduce-motion \.halo-press:active\s*\{\s*animation: none/.test(css));
check("press displacement is deliberately more pronounced now — unmistakable, not subtle", (() => {
  const m = css.match(/\.halo-press:active\s*\{[^}]*transform:\s*translateY\(([\d.]+)px\)\s*scale\(([\d.]+)\)/);
  return m && Number(m[1]) >= 1 && Number(m[1]) <= 3 && Number(m[2]) >= 0.95 && Number(m[2]) < 0.98;
})(), "was tightened from '≤2px/≤2%' to a punchier press per an explicit request to make presses unmistakable");

console.log("\n4) halo-press actually applied to real controls");
check("Button component carries halo-press", /halo-press inline-flex shrink-0/.test(button));
check("Button has active transform utilities", /active:translate-y-\[1\.5px\] active:scale-\[0\.965\]/.test(button));
check("IconButton carries halo-press", /halo-press inline-flex size-8/.test(iconButton));
check("tabs-rail trigger carries halo-press", /halo-press flex w-full cursor-pointer/.test(tabsRail));
check("all 7 settings pill buttons carry halo-press", (settings.match(/className="halo-press"[^>]*style=\{pill\(/g) || []).length === 7,
  `found ${(settings.match(/className="halo-press"[^>]*style=\{pill\(/g) || []).length} of 7`);
check("sidebar chat row carries halo-press", /setActiveId\(x\.id\); setError\(null\); \}\}\s*\n\s*className="halo-press"/.test(app));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
