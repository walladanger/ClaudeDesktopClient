# Running the app

## The easy way

Double-click **`start.bat`**.

It checks Node is present, installs dependencies on first run, repairs the
Electron binary if the download failed, builds the interface, and launches.
Every failure path prints the specific fix rather than a stack trace.

Want it on your Desktop? Run this once:

```powershell
powershell -ExecutionPolicy Bypass -File .\create-shortcut.ps1
```

Then launch from the "Claude Desktop" icon.

## If Electron is broken

Double-click **`fix-electron.bat`**. It clears the cache, re-enables install
scripts, reinstalls, and falls back to a mirror. This is the single most common
setup problem — the npm package is a small wrapper and the real ~100 MB binary
is downloaded separately, which proxies and antivirus often block.

## Manual equivalent

```powershell
npm install
npm start
```

## First launch

Nothing responds until a model is configured. Open Settings (bottom-left, or
`Ctrl+,`) → **Models**:

- **Cloud:** paste an Anthropic API key, hit *Save & scan*.
- **Local:** start Ollama (`ollama serve`), then *Browse & install* to pull a
  model, or *Rescan* if you already have one.

*Test connections* tells you exactly what is and isn't reachable.

## Verifying without Electron

The backend suites run on plain Node, so they work even while Electron is
misbehaving:

```powershell
node test-backend.js
node test-observability.js
node test-integrations.js
node test-library.js
node test-panels.js
```

All five should end `ALL GREEN`.

## Known trap

Do **not** run `npm audit fix --force`. The advisories it reports are in
`electron-builder`'s dev-only dependency tree and never ship in the app;
`--force` "fixes" them by installing a Vite major version the React plugin
doesn't support, which breaks the build. If it has already happened:

```powershell
npm pkg set devDependencies.vite="^5.4.11"
rmdir /s /q node_modules
del package-lock.json
npm install
```
