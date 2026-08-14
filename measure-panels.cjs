const puppeteer = require("puppeteer");
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "dist-measure");
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/measure.html";
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const ext = path.extname(f);
  res.writeHead(200, { "Content-Type": ext === ".js" ? "text/javascript" : ext === ".css" ? "text/css" : "text/html" });
  fs.createReadStream(f).pipe(res);
});

const probe = () => {
  // Every element that declares itself scrollable: does it actually have a
  // bounded height, and does its content overflow that bound?
  const out = [];
  for (const el of document.querySelectorAll("*")) {
    const cs = getComputedStyle(el);
    if (!/auto|scroll/.test(cs.overflowY)) continue;
    if (el.clientHeight === 0) continue;
    const label = el.getAttribute("data-region")
      || el.closest("[data-panel-name]")?.getAttribute("data-panel-name")
      || (el.previousElementSibling?.textContent || "").trim().slice(0, 22)
      || el.className.toString().slice(0, 40);
    out.push({
      label,
      clientH: el.clientHeight,
      scrollH: el.scrollHeight,
      overflows: el.scrollHeight > el.clientHeight + 1,
      canScroll: (() => { const b = el.scrollTop; el.scrollTop = 99999; const m = el.scrollTop > b; el.scrollTop = b; return m; })(),
      parentBounded: (() => { const p = el.parentElement; return p ? p.scrollHeight <= p.clientHeight + 1 : true; })(),
    });
  }
  return out;
};

(async () => {
  await new Promise(r => server.listen(8098, r));
  const browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on("pageerror", e => console.log("  [page error]", String(e).slice(0,180)));
  await page.goto("http://localhost:8098/measure.html", { waitUntil: "networkidle0" });
  await new Promise(r => setTimeout(r, 1500));

  const show = (title, rows) => {
    console.log(`\n=== ${title} ===`);
    if (!rows.length) return console.log("  (no scroll containers found)");
    for (const r of rows) {
      const verdict = !r.overflows ? "fits" : r.canScroll ? "SCROLLS" : "*** CLIPPED - cannot scroll ***";
      console.log(`  ${String(r.label).padEnd(34)} client=${String(r.clientH).padEnd(5)} scroll=${String(r.scrollH).padEnd(6)} ${verdict}`);
    }
  };

  console.log("body text:", (await page.evaluate(() => document.body.innerText.slice(0,200))).replace(/\n/g," | "));
  show("CHAT VIEW (default)", await page.evaluate(probe));

  // Workspace view
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find(x => /workspace/i.test(x.textContent));
    if (b) b.click();
  });
  await new Promise(r => setTimeout(r, 2000));
  show("WORKSPACE VIEW (panel grid)", await page.evaluate(probe));
  await page.screenshot({ path: "/tmp/workspace.png" });

  await browser.close(); server.close();
})();
