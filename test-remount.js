/**
 * Regression guard for the "can only type one letter at a time" bug.
 *
 * Root cause: `Pane` was defined inside SplitView's render body and rendered
 * as <Pane />. Every render produced a new function identity, so React saw a
 * different component *type* in the same position, unmounted the whole
 * subtree and mounted a fresh one. That subtree contained the chat composer's
 * <textarea>, so each keystroke destroyed and recreated the input's DOM node
 * and focus was lost after a single character.
 *
 * This test fails if any component is defined inside another component's
 * render body AND used as a JSX element. Fix by hoisting it to module scope
 * and passing what it needs as props.
 */
const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} ${detail}`);
  ok ? pass++ : fail++;
};

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(full, out); }
    else if (/\.(jsx|tsx)$/.test(e.name)) out.push(full);
  }
  return out;
};

// Indented (therefore nested) declaration of a Capitalised binding that looks
// like a component: `  const Foo = (` / `  const Foo = function` / `  function Foo(`.
const NESTED = /^[ \t]+(?:const[ \t]+([A-Z][A-Za-z0-9_]*)[ \t]*=[ \t]*(?:\(|function|React\.memo)|function[ \t]+([A-Z][A-Za-z0-9_]*)[ \t]*\()/;

const offenders = [];
for (const file of walk(path.join(__dirname, "src"))) {
  const src = fs.readFileSync(file, "utf8");
  src.split("\n").forEach((line, i) => {
    const m = NESTED.exec(line);
    if (!m) return;
    const name = m[1] || m[2];
    // Only a problem if it's actually rendered as an element. A nested helper
    // that's *called* (`{Card(p)}` or `list.map(Card)`) is inlined by React
    // and keeps its position in the parent's tree, so it does not remount.
    if (new RegExp(`<${name}[\\s/>]`).test(src)) {
      offenders.push(`${path.relative(__dirname, file)}:${i + 1} ${name}`);
    }
  });
}

console.log("\nNested component definitions used as JSX elements\n");
check("no component is defined inside another component's render",
  offenders.length === 0,
  offenders.length ? `\n        ${offenders.join("\n        ")}` : "");

// The two specific components this bug was found in must stay hoisted.
const splitView = fs.readFileSync(path.join(__dirname, "src/SplitView.jsx"), "utf8");
check("SplitView's Pane is declared at module scope",
  /^function Pane\(/m.test(splitView) && !/^\s+const Pane\s*=/m.test(splitView));
check("Pane receives its surface as a prop, not a closure",
  /function Pane\(\{[^}]*surfaceId/.test(splitView));

const settings = fs.readFileSync(path.join(__dirname, "src/Settings.jsx"), "utf8");
check("the Models tab's view switcher is at module scope",
  /^function ModelViewSwitcher\(/m.test(settings) && !/^\s+const Switcher\s*=/m.test(settings));

// The composer textarea must be a controlled input whose identity is stable.
const app = fs.readFileSync(path.join(__dirname, "src/App.jsx"), "utf8");
check("composer textarea is controlled by `input` state",
  /<textarea ref=\{taRef\} value=\{input\}/.test(app));
check("composer textarea carries no key that could change between renders",
  !/<textarea ref=\{taRef\}[^>]*\skey=/.test(app));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
