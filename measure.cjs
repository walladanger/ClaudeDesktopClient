const puppeteer = require("puppeteer");
const http = require("http"), fs = require("fs"), path = require("path");

const root = path.join(__dirname, "dist-measure");
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/measure.html";
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("nope"); }
  const ext = path.extname(f);
  res.writeHead(200, { "Content-Type": ext === ".js" ? "text/javascript" : ext === ".css" ? "text/css" : "text/html" });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(8099, r));
  const browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on("console", m => { if (m.type() === "error") console.log("  [console error]", m.text().slice(0, 200)); });
  page.on("pageerror", e => console.log("  [page error]", String(e).slice(0, 200)));

  await page.goto("http://localhost:8099/measure.html", { waitUntil: "networkidle0" });
  await new Promise(r => setTimeout(r, 1500));

  // Open Settings via the gear in the title bar.
  const opened = await page.evaluate(() => {
    const b = document.querySelector('[aria-label^="Settings"]')
      || [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Settings");
    if (!b) return false;
    b.click(); return true;
  });
  console.log("settings button clicked:", opened);
  await new Promise(r => setTimeout(r, 1200));

  // Go to a tab with lots of content so overflow is guaranteed.
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('[data-slot="tabs-trigger"]')].find(x => /diagnostic/i.test(x.textContent));
    if (t) t.click();
  });
  await new Promise(r => setTimeout(r, 1200));

  const report = await page.evaluate(() => {
    const panel = document.querySelector('[data-region="Settings panel"]');
    if (!panel) return { error: "settings panel not in DOM" };
    const chain = [];
    let el = panel;
    while (el && el !== document.documentElement) {
      const cs = getComputedStyle(el);
      chain.push({
        tag: el.tagName.toLowerCase(),
        region: el.getAttribute("data-region") || el.getAttribute("data-slot") || "",
        cls: (el.className.baseVal ?? el.className ?? "").toString().slice(0, 90),
        display: cs.display,
        height: cs.height,
        minHeight: cs.minHeight,
        maxHeight: cs.maxHeight,
        flex: cs.flex,
        overflowY: cs.overflowY,
        clientH: el.clientHeight,
        scrollH: el.scrollHeight,
      });
      el = el.parentElement;
    }
    return {
      panel: {
        clientHeight: panel.clientHeight,
        scrollHeight: panel.scrollHeight,
        overflows: panel.scrollHeight > panel.clientHeight,
        canScroll: (() => { const b = panel.scrollTop; panel.scrollTop = 999; const moved = panel.scrollTop > b; panel.scrollTop = b; return moved; })(),
      },
      chain,
    };
  });

  console.log("\n=== SETTINGS PANEL ===");
  console.log(JSON.stringify(report.panel, null, 2));
  console.log("\n=== ANCESTOR CHAIN (panel -> body) ===");
  for (const n of report.chain || []) {
    console.log(`${n.tag.padEnd(6)} ${(n.region || "").padEnd(18)} disp=${n.display.padEnd(6)} h=${n.height.padEnd(9)} minH=${n.minHeight.padEnd(7)} flex=${(n.flex||"").slice(0,14).padEnd(14)} ovY=${n.overflowY.padEnd(7)} client=${String(n.clientH).padEnd(5)} scroll=${n.scrollH}`);
    console.log(`       ${n.cls}`);
  }

  await page.screenshot({ path: "/tmp/settings.png" });
  await browser.close(); server.close();
})();
