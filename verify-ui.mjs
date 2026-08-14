/* Verify every component parses, exports something, and uses theme variables. */
import fs from "fs";
import path from "path";
import * as esbuild from "esbuild";

const dir = "src/components/ui";
const files = fs.readdirSync(dir).filter(f => /\.(tsx|jsx)$/.test(f)).sort();
let problems = 0;
const rows = [];

// Colours that would bypass the palette and look "default shadcn"
const HARDCODED = /\b(bg|text|border|ring|fill|stroke)-(slate|gray|zinc|neutral|stone|red|blue|green|yellow|indigo|purple|pink|orange|teal|cyan|emerald|sky|violet|rose|amber|lime)-\d{2,3}\b/g;

for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  const loader = f.endsWith(".tsx") ? "tsx" : "jsx";
  let ok = true, note = "";

  try {
    esbuild.transformSync(src, { loader, jsx: "automatic" });
  } catch (e) {
    ok = false; note = "PARSE FAIL: " + e.message.split("\n")[0]; problems++;
  }

  const exports = [...src.matchAll(/export\s*\{([^}]+)\}/g)]
    .flatMap(m => m[1].split(",").map(x => x.trim().split(" as ").pop().trim()))
    .filter(Boolean);
  if (ok && exports.length === 0) { ok = false; note = "no named exports"; problems++; }

  const hard = [...new Set(src.match(HARDCODED) || [])];
  if (hard.length) { note = note || `hardcoded colours: ${hard.join(", ")}`; problems++; }

  rows.push({ file: f, exports: exports.length, names: exports.slice(0, 6).join(", "), ok, note });
}

const w = Math.max(...rows.map(r => r.file.length)) + 2;
for (const r of rows) {
  console.log(`${r.ok && !r.note ? "  ok  " : "  !!  "}${r.file.padEnd(w)}${String(r.exports).padStart(2)} exports  ${r.note || r.names}`);
}
console.log(`\n${files.length} components, ${problems} problem(s)`);
process.exit(problems ? 1 : 0);
