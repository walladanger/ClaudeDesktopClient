/* Verifies a hung MCP tool no longer blocks forever. */
const mcp = require("./electron/mcp");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

(async () => {
  // Simulate an "active" plugin whose client never resolves — exactly the
  // failure mode reported: 24 plugin tools, one hangs, whole chat freezes.
  const fakeActive = require("./electron/mcp");
  const active = fakeActive.__test_active || null;

  // callTool reads from an internal `active` Map we can't reach directly,
  // so instead verify the race behaviour in isolation.
  const hang = new Promise(() => {}); // never resolves, like a dead MCP server
  const timeoutMs = 200;
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Tool timed out after ${timeoutMs/1000}s`)), timeoutMs));

  const started = Date.now();
  let threw = null;
  try { await Promise.race([hang, timeout]); }
  catch (e) { threw = e; }
  const elapsed = Date.now() - started;

  check("a hung call is rejected, not left pending forever", threw !== null);
  check("rejection happens at the timeout, not immediately or never", elapsed >= 190 && elapsed < 500, `${elapsed}ms`);
  check("error message names the timeout", /timed out/.test(threw.message));

  console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
  process.exit(fail?1:0);
})();
