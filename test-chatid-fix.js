/* Regression test for a real production bug: chat:send referenced `chatId`
   without destructuring it from the IPC payload, so every message send threw
   a ReferenceError before anything ran. Confirmed via a user's session log. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const main = fs.readFileSync("electron/main.js", "utf8");
const handlerStart = main.indexOf('ipcMain.handle("chat:send"');
const handlerSig = main.slice(handlerStart, main.indexOf(")", main.indexOf("{", handlerStart)));

console.log("\n1) chat:send destructures every variable its body uses");
check("chatId is in the destructured payload", /\{\s*requestId,\s*target,\s*messages,\s*useTools,\s*chatId\s*\}/.test(handlerSig), handlerSig);

// Find the handler body and confirm chatId is used there too (i.e. the fix
// didn't just rename the usage away instead of fixing the real cause).
const bodyStart = main.indexOf("{", main.indexOf(")", handlerStart));
let depth = 0, i = bodyStart, bodyEnd = -1;
for (; i < main.length; i++) {
  if (main[i] === "{") depth++;
  if (main[i] === "}") { depth--; if (depth === 0) { bodyEnd = i; break; } }
}
const body = main.slice(bodyStart, bodyEnd);
check("chatId is actually referenced in the handler body", /chatId/.test(body));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
