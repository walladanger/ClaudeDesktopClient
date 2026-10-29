# Rename to "Carbon Desk Client" — follow-up for the next agent

## Done in this change (display name only)
- Window titles and the in-app title bar text (`electron/main.js`, `src/App.jsx`)
- Crash and startup dialog titles (`electron/main.js`)
- Page titles (`index.html`, `preview.html`)
- `start.bat` window title and banner
- `create-shortcut.ps1` shortcut name and description
- `package.json` `productName` (top level and `build.productName`), so the
  installer and app name read "Carbon Desk Client"
- `test-newwindow-version.js` regexes updated to match

## Still to do (internal names, not yet changed)
Change these together and test. Each one has a data or migration risk, so
don't just find-and-replace.

1. **Data folders.** `electron/main.js` (lines ~44, 87, 134, 204, 885) and
   `electron/store.js` (line ~64) use `ClaudeDesktopClient` and
   `D:\CODING PROJECTS\...` paths. Renaming them moves where settings, chats
   and panels are read from. The legacy list at `main.js` line ~134 already
   looks in old folders; add the new name there and keep the old ones.
2. **Log names.** `electron/logger.js` line ~87 writes a
   `ClaudeDesktopClient v... — session log` header. The matching test in
   `test-newwindow-version.js` already fails on this (it expects the old
   "Claude Desktop" wording), so fix both together.
3. **Electron user-data folder.** Changing `productName` may change Electron's
   default user-data folder (`%APPDATA%\<productName>`) for packaged builds.
   Check that existing chats and settings still load after a packaged install.
4. **Docs.** `README.md`, `RUNNING.md`, `CHANGELOG.md`, `HANDOVER*.md`,
   `PASSOVER.md`, `INVENTORY.md`: update names. Keep the historical CHANGELOG
   entries as they are.
5. **Tools and scripts.** `deploy.ps1`, `capture.bat`, `test-server.ps1`,
   `bench-runner.js`, `mcp-server.js` (descriptions shown to other MCP clients,
   which currently say "Claude Desktop").
6. **Repo name.** The GitHub repo is still `walladanger/ClaudeDesktopClient`.
   Renaming it is a manual step on GitHub and needs the local clone's remote
   updated afterwards.
7. **Installer.** After the rename, rebuild and check the .exe name, Start menu
   entry and uninstaller all read "Carbon Desk Client".

Known-good check: `node test-newwindow-version.js` should pass fully after
item 2.
