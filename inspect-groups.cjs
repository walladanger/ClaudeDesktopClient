const puppeteer=require("puppeteer"),http=require("http"),fs=require("fs"),path=require("path");
const root=path.join(__dirname,"dist-panels");
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split("?")[0]);if(p==="/")p="/measure-panels.html";const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();}const e=path.extname(f);r.writeHead(200,{"Content-Type":e===".js"?"text/javascript":e===".css"?"text/css":"text/html"});fs.createReadStream(f).pipe(r);});
(async()=>{await new Promise(r=>server.listen(8096,r));
const b=await puppeteer.launch({args:["--no-sandbox","--disable-dev-shm-usage"]});
const pg=await b.newPage();await pg.setViewport({width:1440,height:900});
await pg.goto("http://localhost:8096/measure-panels.html",{waitUntil:"networkidle0"});
await new Promise(r=>setTimeout(r,1500));
console.log(await pg.evaluate(()=>[...document.querySelectorAll('[data-slot="resizable-panel-group"]')].map(g=>({
  dir: g.getAttribute("data-panel-group-direction"),
  aria: g.getAttribute("aria-orientation"),
  inlineFlexDir: g.style.flexDirection || "(none)",
  computedFlexDir: getComputedStyle(g).flexDirection,
  cls: g.className.slice(0,70),
})).map(o=>`dir=${o.dir} aria=${o.aria} inline=${o.inlineFlexDir} computed=${o.computedFlexDir}`).join("\n")));
await b.close();server.close();})();
