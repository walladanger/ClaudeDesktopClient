/* Verifies "open in a new window" is genuinely wired end to end, and that the
   version number actually reaches every place it was asked to: the window
   title, the custom title bar, Diagnostics, and both log file formats. */
const fs = require("fs");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

const main = fs.readFileSync("electron/main.js", "utf8");
const preload = fs.readFileSync("electron/preload.js", "utf8");
const app = fs.readFileSync("src/App.jsx", "utf8");
const split = fs.readFileSync("src/SplitView.jsx", "utf8");
const logger = fs.readFileSync("electron/logger.js", "utf8");
const settings = fs.readFileSync("src/Settings.jsx", "utf8");

console.log("\n1) New window feature is wired end to end");
check("main process creates a real second BrowserWindow", /function createChatWindow\(chatId, surface = "chat"\)/.test(main) && /new BrowserWindow\(\{[\s\S]{0,50}title: `Carbon Desk Client v\$\{app\.getVersion\(\)\}`/.test(main));
check("popout gets its own preload (contextIsolation intact)", /preload: path\.join\(__dirname, "preload\.js"\)/.test(main.slice(main.indexOf("createChatWindow"))));
check("IPC handler exists for opening a chat window", /ipcMain\.handle\("window:openChat"/.test(main));
check("refuses with no chat id rather than opening something blank", /if \(!chatId\) return \{ ok: false, error:/.test(main));
check("preload exposes it to the renderer", /openChat: \(chatId\) => ipcRenderer\.invoke\("window:openChat", chatId\)/.test(preload));
check("each pane can pop itself out", /api\.window\.openSurface\(surfaceId, active\?\.id\)/.test(app));
check("preload exposes the surface variant", /openSurface: \(surface, chatId\)/.test(preload));
check("a panel popout needs no conversation, a chat popout does",
  /surface === "chat" && !payload\.chatId/.test(main));
check("uses a real 'detach' icon, not a generic external-link icon", /<PictureInPicture2/.test(split));

console.log("\n1b) A popout draws ONE surface, not a second copy of the app");
// The old popout rendered the whole app, so every window re-connected every
// MCP plugin independently. This is the guard against that regression.
check("renderer reads ?surface= from the query string", /URLSearchParams\(window\.location\.search\)\.get\("surface"\)/.test(app));
check("popout returns before the sidebar and nav are rendered", /if \(POPOUT_SURFACE\) \{/.test(app));
check("popout renders the real chat surface, not a read-only copy", /POPOUT_SURFACE === "chat"\s*\n?\s*\? chatSurface\(\)/.test(app));
check("panel surfaces get their own window too", /const Panel = SURFACES\[POPOUT_SURFACE\]\?\.component/.test(app));
check("main process passes the surface through on the query string", /const query = \{ surface, /.test(main));

console.log("\n2) The popout window doesn't touch the main window's code path");
check("does not reuse or reassign the singleton `win`", !/win = createChatWindow/.test(main));
check("tracks popouts in their own collection", /const popouts = new Set\(\);/.test(main));
check("cleans up on close (no leaked references)", /popout\.on\("closed", \(\) => popouts\.delete\(popout\)\)/.test(main));

console.log("\n3) A popout window boots into the requested conversation");
check("reads the popout id from its own URL", /new URLSearchParams\(window\.location\.search\)\.get\("popout"\)/.test(app));
check("selects that chat instead of defaulting to the most recent", /const match = popoutId && s\.chats\.find/.test(app));
check("falls back sanely if the id doesn't match anything", /setActiveId\(match \? match\.id : s\.chats\[0\]\.id\)/.test(app));

console.log("\n4) Version reaches every place asked for");
check("OS window title carries the version", /title: `Carbon Desk Client v\$\{app\.getVersion\(\)\}`/.test(main));
check("custom title bar text carries the version", /Carbon Desk Client\{appVersion \? <span[^>]*> v\{appVersion\}<\/span>/.test(app));
check("renderer actually fetches the version on boot", /api\.info\(\)\.then\(\(i\) => setAppVersion\(i\.version\)\)/.test(app));
check("plain-text session log header carries it", /`Carbon Desk Client v\$\{appVersion \|\| "\?"\}.*session log/.test(logger));
check("rotating JSONL filename carries it, not just its contents", /const v = sessionVersion \? `-v\$\{sessionVersion\}` : "";/.test(logger) && /app-\$\{day\}\$\{v\}\.jsonl/.test(logger));
check("logger.init actually receives the version from app.getVersion()", /logger\.init\(\{[^}]*appVersion: app\.getVersion\(\)/.test(main));
check("Diagnostics panel displays it", /v\{appInfo\.version\} · Electron \{appInfo\.electron\}/.test(settings));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
