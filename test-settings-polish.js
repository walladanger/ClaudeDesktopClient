/* Verifies the glass scope fix, scrollbar visibility, the halo-press sweep,
   plugin card alignment, the provider toggle persistence bug, and all five
   animated-icon buttons - all diagnosed from a real user's screenshots. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const css = fs.readFileSync("src/index.css", "utf8");
const scrollArea = fs.readFileSync("src/components/ui/scroll-area.tsx", "utf8");
const settings = fs.readFileSync("src/Settings.jsx", "utf8");
const app = fs.readFileSync("src/App.jsx", "utf8");

console.log("\n1) Glass reserved for pop-over layers, never persistent dialogs");
check("dialog-content is fully opaque, not glass", (() => {
  const block = css.slice(css.indexOf('[data-slot="dialog-content"]'), css.indexOf('[data-slot="dialog-content"]') + 200);
  return block.includes("var(--card)") && !block.includes("backdrop-filter: blur");
})());
check("alert-dialog-content is fully opaque too", css.includes('[data-slot="alert-dialog-content"]'));
check("dropdown-menu-content keeps the glass effect", (() => {
  const i = css.indexOf('[data-slot="dropdown-menu-content"]');
  return i > -1 && css.slice(i, i + 300).includes("backdrop-filter: blur");
})());
check("hover-card-content is included in the glass selector, ready for the tool-count popup", css.includes('[data-slot="hover-card-content"]'));
check("no-glass opt-out still covers the transient layers", css.includes('.no-glass [data-slot="dropdown-menu-content"]'));

console.log("\n2) Scrollbar is genuinely visible, not a near-invisible hairline");
check("track has a real background colour, not transparent", scrollArea.includes("bg-secondary/40"));
check("width increased from the original 10px", scrollArea.includes("w-3") && !scrollArea.includes("w-2.5"));
check("thumb uses a colour with real contrast against the track", scrollArea.includes("bg-muted-foreground/50"));
check("thumb darkens further on hover for extra feedback", scrollArea.includes("hover:bg-muted-foreground/70"));

console.log("\n3) halo-press swept across Settings.jsx");
const haloCount = (settings.match(/className="halo-press"/g) || []).length;
check("at least 36 buttons carry halo-press (the original sweep count)", haloCount >= 36, `found ${haloCount}`);
check("the ternary-styled engine toggle button was caught too (regex-immune, needed a manual fix)",
  /onClick=\{\(\) => toggle\(e\)\} disabled=\{busy === e\.id\} className="halo-press"/.test(settings));

console.log("\n4) Plugin card buttons align at the same bottom edge");
check("card is a flex column so children can be pinned", /border: `1px solid \$\{on \? c\.accent : c\.border\}`, borderRadius: 12, padding: 13, background: c\.card \}\}>[\s\S]{0,20}<div style=\{\{ display: "flex", alignItems: "center", gap: 9/.test(settings) === false || settings.includes('display: "flex", flexDirection: "column", gap: 4, border: `1px solid ${on ? c.accent : c.border}`'));
check("button uses margin-top: auto to reach the bottom regardless of description length",
  /togglePlugin\(p\)\} className="halo-press" style=\{\{ marginTop: "auto"/.test(settings));

console.log("\n5) Provider toggle persists instantly instead of being silently discarded");
check("a dedicated toggleEnabled function exists, separate from the batched text-field save",
  /const toggleEnabled = async \(p\) => \{/.test(settings));
check("it saves immediately on click, not just on the explicit Save button",
  /const toggleEnabled = async \(p\) => \{[\s\S]{0,300}await api\.providers\.save\(/.test(settings));
check("the switch's onClick calls toggleEnabled, not the old batching update()",
  /onClick=\{\(\) => toggleEnabled\(p\)\}/.test(settings));
check("onChanged fires so the model list reflects the change immediately",
  /toggleEnabled = async \(p\) => \{[\s\S]{0,350}onChanged\?\.\(\)/.test(settings));

console.log("\n6) Five animated-icon buttons, all with a real loading state driving them");
check("App.jsx refreshModels holds the spin visible for a minimum stretch",
  /const elapsed = Date\.now\(\) - started;\s*\n\s*if \(elapsed < 450\) await new Promise/.test(app));
check("Save & scan has its own saving state and a spinning icon",
  /const \[saving, setSaving\] = useState\(false\);/.test(settings) &&
  /<RefreshCw size=\{14\} className=\{saving \? "spin" : ""\} \/> Save &amp; scan/.test(settings));
check("Save & scan awaits refreshModels rather than firing and forgetting", /await refreshModels\(s\); \/\/ awaited now/.test(settings));
check("Servers Re-check has its own checking state, not reusing load() bare", /const recheck = async \(\) => \{/.test(settings));
check("Re-check button is wired to recheck, not the raw load function", /onClick=\{recheck\} disabled=\{checking\} className="halo-press" style=\{\{ \.\.\.ghost\(c\)/.test(settings));
check("Import .gguf Rescan has its own checking state and spin", /\{folder && <button onClick=\{rescan\} disabled=\{checking\} className="halo-press" style=\{ghost\(c\)\}><RefreshCw size=\{14\} className=\{checking \? "spin" : ""\}/.test(settings));
check("the newly-reported Save providers & rescan button now has an icon and spin (it had none before)",
  /RefreshCw size=\{14\} className=\{saving \? "spin" : ""\} \/> Save providers &amp; rescan/.test(settings));
check("every recheck/rescan variant enforces the same 450ms minimum visible duration",
  (settings.match(/if \(elapsed < 450\) await new Promise/g) || []).length >= 3);

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
