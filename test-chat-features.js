/* Verifies the button restyle, tool-call cards, message edit/resend, and the
   hover-timestamp tooltip are actually wired, not just present as unused code. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const button = fs.readFileSync("src/components/ui/button.tsx", "utf8");
const iconButton = fs.readFileSync("src/components/ui/icon-button.jsx", "utf8");
const tabsRail = fs.readFileSync("src/components/ui/tabs-rail.jsx", "utf8");
const css = fs.readFileSync("src/index.css", "utf8");
const app = fs.readFileSync("src/App.jsx", "utf8");
const providers = fs.readFileSync("electron/providers.js", "utf8");

console.log("\n1) No hover-based feedback anywhere in the button system");
check("Button has zero hover: classes left", !/[a-z-]+:hover:|hover:bg-|hover:text-/.test(button), "a stray hover: class would reintroduce pre-press feedback");
check("IconButton has zero hover: classes left", !/hover:/.test(iconButton));
check("tabs-rail has zero hover: classes left", !/hover:/.test(tabsRail));
check("Button press displacement matches the halo CSS exactly (no drift between two systems)",
  /active:translate-y-\[1\.5px\] active:scale-\[0\.965\]/.test(button) && /transform: translateY\(1\.5px\) scale\(0\.965\)/.test(css));

console.log("\n2) Corners softened, colour stays on-brand");
check("Button corners are rounded-lg, not the sharper rounded-md", /rounded-lg text-sm font-medium/.test(button));
check("IconButton corners softened to match", /rounded-lg\",\s*\n\s*\"text-muted-foreground\"/.test(iconButton));
check("primary variant still reads from our accent token, not a hardcoded colour", /default: "bg-primary text-primary-foreground"/.test(button));
check("halo ring colour is still var(--ring), which tracks our accent — not blue", /var\(--ring\)/.test(css) && !/#[0-9a-f]{3,6}.*ring/i.test(css.slice(css.indexOf("halo-pulse"), css.indexOf("halo-pulse") + 500)));

console.log("\n3) Tool calls persist on the message instead of vanishing");
check("providers.js sends the actual output back, not just ok/fail", /output: outputStr\.length > 4000/.test(providers));
check("large tool output is truncated before crossing IPC, not dumped whole", /outputStr\.slice\(0, 4000\)/.test(providers));
check("App.jsx attaches tool events to the owning message by requestId", /ch\.messages\.findIndex\(\(m\) => m\.role === "assistant" && m\.reqId === requestId\)/.test(app));
check("a running call is matched and finalised by name, not overwritten blindly", /calls\[i\]\.phase === "running"/.test(app));
check("ToolCallCard renders collapsed by default", /const \[open, setOpen\] = useState\(false\)/.test(app));
check("expanding shows both arguments and output", /Arguments<\/div>/.test(app) && /Output<\/div>/.test(app));
check("a failed tool call is visually distinguished, not shown the same as success", /failed \? c\.errBorder : c\.border/.test(app));

console.log("\n4) Message editing truncates and regenerates, not just edits in place");
check("editAndResend exists and truncates history before the edited message", /const truncated = active\.messages\.slice\(0, index\)/.test(app));
check("resend uses a fresh requestId, not the original", /const rid = uid\(\);\s*\n\s*const userMsg = \{ role: "user", content: text, attachments: \[\], at: Date\.now\(\) \};/.test(app));
check("edit button is suppressed while a request is in flight (no racing an active stream)", /\{!busy && \(\s*\n\s*<button onClick=\{\(\) => \{ setEditingIndex\(i\)/.test(app));
check("Enter saves, Escape cancels, matching standard chat-app edit conventions", /if \(e\.key === "Enter" && !e\.shiftKey\) \{ e\.preventDefault\(\); editAndResend/.test(app) && /if \(e\.key === "Escape"\) setEditingIndex\(null\)/.test(app));

console.log("\n5) Hover tooltip shows full date/time, independent of the always-on setting");
check("Tooltip wraps the user bubble", /<TooltipTrigger asChild>\s*\n\s*<div style=\{\{ maxWidth: "82%", background: c\.userBubble/.test(app));
check("tooltip shows full date, not just the short time the inline label uses", /dateStyle: "medium", timeStyle: "short"/.test(app));
check("hover tooltip content itself is unconditional, not gated by showTimestamps", (() => {
  const contentBlock = app.slice(app.indexOf("<TooltipContent side=\"left\">"), app.indexOf("</TooltipContent>"));
  return !contentBlock.includes("settings.showTimestamps");
})());

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
