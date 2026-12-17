/* Static wiring audit: catches the bugs that only appear at runtime. */
const fs=require("fs"),path=require("path");
const read=(p)=>fs.readFileSync(p,"utf8");
const walk=(d,out=[])=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){
  const p=path.join(d,e.name);
  if(e.isDirectory()){ if(!/node_modules|dist/.test(p)) walk(p,out); }
  else if(/\.(jsx?|tsx?|mjs)$/.test(e.name)) out.push(p);
} return out;};

let problems=0;
const bad=(m)=>{console.log("  ISSUE  "+m); problems++;};
const ok=(m)=>console.log("  ok     "+m);

/* 1. every ipcRenderer.invoke channel has an ipcMain.handle */
const preload=read("electron/preload.js");
const main=read("electron/main.js");
const invoked=[...preload.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map(m=>m[1]);
const handled=new Set([...main.matchAll(/ipcMain\.handle\("([^"]+)"/g)].map(m=>m[1]));
const missing=[...new Set(invoked)].filter(c=>!handled.has(c));
missing.length?missing.forEach(c=>bad(`preload invokes "${c}" but main never handles it`))
              :ok(`all ${new Set(invoked).size} IPC channels have handlers`);

/* 1b. no duplicate registrations
      Electron THROWS on a second ipcMain.handle for the same channel, which
      kills startup before a window exists. Duplicate preload keys are worse:
      the later one silently shadows the earlier, so methods vanish at runtime
      with no error at all. Both have shipped from this repo. */
const allHandles=[...main.matchAll(/ipcMain\.handle\("([^"]+)"/g)].map(m=>m[1]);
const dupHandles=[...new Set(allHandles.filter((v,i)=>allHandles.indexOf(v)!==i))];
dupHandles.length
  ? dupHandles.forEach(c=>bad(`ipcMain.handle("${c}") is registered more than once — Electron throws on this at startup`))
  : ok(`no duplicate IPC handlers (${new Set(allHandles).size} channels)`);

const preloadKeys=[...preload.matchAll(/^  (\w+): \{/gm)].map(m=>m[1]);
const dupKeys=[...new Set(preloadKeys.filter((v,i)=>preloadKeys.indexOf(v)!==i))];
dupKeys.length
  ? dupKeys.forEach(k=>bad(`preload exposes "${k}" twice — the second silently shadows the first`))
  : ok(`no duplicate preload namespaces (${new Set(preloadKeys).size})`);

/* 2. every ipcMain.handle is reachable from preload (dead handler check) */
const dead=[...handled].filter(c=>!invoked.includes(c));
dead.length?dead.forEach(c=>console.log(`  note   handler "${c}" is never called from preload`))
           :ok("no orphaned handlers");

/* 3. every ipcRenderer.on channel is sent from main */
const listened=[...new Set([...preload.matchAll(/ipcRenderer\.on\("([^"]+)"/g)].map(m=>m[1]))];
const sent=new Set([...main.matchAll(/(?:sender|webContents)\.send\("([^"]+)"/g)].map(m=>m[1]));
const neverSent=listened.filter(c=>!sent.has(c));
neverSent.length?neverSent.forEach(c=>bad(`preload listens for "${c}" but main never sends it`))
                :ok(`all ${listened.length} event channels are emitted`);

/* 4. every window.api.X.Y used in the renderer exists in preload */
const apiTree={};
for(const m of preload.matchAll(/^\s{2}(\w+):\s*\{/gm)) apiTree[m[1]]=new Set();
let current=null;
for(const line of preload.split("\n")){
  const g=line.match(/^\s{2}(\w+):\s*\{/); if(g){current=g[1];continue;}
  const f=line.match(/^\s{4}(\w+):/); if(f&&current) apiTree[current].add(f[1]);
  if(/^\s{2}\},/.test(line)) current=null;
}
const renderer=walk("src");
const calls=new Set();
for(const f of renderer) for(const m of read(f).matchAll(/\bapi\.(\w+)\.(\w+)\s*\(/g)) calls.add(`${m[1]}.${m[2]}|${f}`);
let apiBad=0;
for(const c of calls){
  const [call,file]=c.split("|"); const [ns,fn]=call.split(".");
  if(!apiTree[ns]) { bad(`${file} calls api.${call} — namespace "${ns}" not in preload`); apiBad++; }
  else if(!apiTree[ns].has(fn)) { bad(`${file} calls api.${call} — "${fn}" not exposed`); apiBad++; }
}
if(!apiBad) ok(`all ${calls.size} renderer api.* calls resolve to preload`);

/* 5. lucide icons actually exist
      NOTE: this used to read dist/lucide-react.js, which v1 no longer ships —
      so the check silently passed. It now resolves the real module. */
let iconBad=0, iconTotal=0;
try{
  const lucidePkg=JSON.parse(read("node_modules/lucide-react/package.json"));
  const entry=lucidePkg.module||lucidePkg.main;
  const dts=fs.existsSync("node_modules/lucide-react/dist/lucide-react.d.ts")
    ? read("node_modules/lucide-react/dist/lucide-react.d.ts") : "";
  if(!dts) throw new Error("could not locate lucide type declarations");
  for(const f of renderer){
    const m=read(f).match(/import\s*\{([^}]+)\}\s*from\s*"lucide-react"/s);
    if(!m) continue;
    for(const name of m[1].split(",").map(s=>s.trim()).filter(Boolean)){
      iconTotal++;
      if(!new RegExp(`\\b${name}\\b`).test(dts)){
        bad(`${f} imports icon "${name}" which lucide-react ${lucidePkg.version} does not export`);
        iconBad++;
      }
    }
  }
  if(!iconBad) ok(`all ${iconTotal} lucide icon imports valid (v${lucidePkg.version})`);
}catch(e){
  bad(`lucide icon check could not run: ${e.message} — icons are UNVERIFIED`);
}

/* 6. @/ alias imports resolve to real files */
let aliasBad=0;
for(const f of renderer){
  for(const m of read(f).matchAll(/from\s+"@\/([^"]+)"/g)){
    const target=path.join("src",m[1]);
    const exists=[target,target+".js",target+".jsx",target+".tsx",target+".ts",path.join(target,"index.js")].some(p=>fs.existsSync(p));
    if(!exists){ bad(`${f} imports "@/${m[1]}" which does not exist`); aliasBad++; }
  }
}
if(!aliasBad) ok("all @/ alias imports resolve");

/* 7. relative imports resolve */
let relBad=0;
for(const f of renderer){
  for(const m of read(f).matchAll(/from\s+"(\.\.?\/[^"]+)"/g)){
    const target=path.resolve(path.dirname(f),m[1]);
    const exists=[target,target+".js",target+".jsx",target+".tsx",target+".ts"].some(p=>fs.existsSync(p));
    if(!exists){ bad(`${f} imports "${m[1]}" which does not exist`); relBad++; }
  }
}
if(!relBad) ok("all relative imports resolve");

/* 8. main-process requires resolve */
let reqBad=0;
for(const f of walk("electron")){
  for(const m of read(f).matchAll(/require\("(\.[^"]+)"\)/g)){
    const target=path.resolve(path.dirname(f),m[1]);
    if(![target,target+".js"].some(p=>fs.existsSync(p))){ bad(`${f} requires "${m[1]}" which does not exist`); reqBad++; }
  }
}
if(!reqBad) ok("all main-process requires resolve");

/* 9. module.exports names actually defined */
let expBad=0;
for(const f of walk("electron")){
  const src=read(f);
  const m=src.match(/module\.exports\s*=\s*\{([^}]+)\}/s);
  if(!m) continue;
  for(const raw of m[1].split(",")){
    const name=raw.split(":")[0].trim();
    if(!name||name.startsWith("//")) continue;
    if(!new RegExp(`(function|const|let|var)\\s+${name}\\b`).test(src)){ bad(`${f} exports "${name}" which is not defined`); expBad++; }
  }
}
if(!expBad) ok("all main-process exports are defined");

/* 10. cross-module calls resolve to a real export
      (this is the check that would have caught panels.setLogger) */
const exportsOf={};
for(const f of walk("electron")){
  const src=read(f);
  const m=src.match(/module\.exports\s*=\s*\{([\s\S]*?)\n\};|module\.exports\s*=\s*\{([^}]*)\}/);
  if(!m) continue;
  const body=m[1]||m[2]||"";
  const names=body.split(",").map(x=>x.split(":")[0].trim()).filter(n=>n&&!n.startsWith("//"));
  exportsOf[path.basename(f,".js")]=new Set(names);
}
let callBad=0;
for(const f of walk("electron")){
  const src=read(f);
  const locals={};
  for(const m of src.matchAll(/const\s+(\w+)\s*=\s*(?:need|require)\("\.\/([\w-]+)"\)/g)) locals[m[1]]=m[2];
  for(const [varName,modName] of Object.entries(locals)){
    const known=exportsOf[modName];
    if(!known) continue;
    // "?." means the caller already treats it as optional
    const re=new RegExp(`\\b${varName}\\.(\\w+)\\s*\\(`,"g");
    for(const m of src.matchAll(re)){
      const before=src.slice(Math.max(0,m.index),m.index+m[0].length);
      if(before.includes("?.")) continue;
      if(!known.has(m[1])){
        bad(`${f} calls ${varName}.${m[1]}() but ./${modName} does not export "${m[1]}"`);
        callBad++;
      }
    }
  }
}
if(!callBad) ok("all cross-module calls resolve to real exports");

/* 11. JSX components are actually defined or imported
      Vite compiles unknown identifiers fine — they only explode at runtime,
      which is how a missing <Select> import reached a build. */
const HTML=new Set(["div","span","p","a","button","input","textarea","select","option","label","form","img","svg","path","circle","ellipse","rect","g","defs","style","pre","code","ul","ol","li","table","thead","tbody","tr","td","th","h1","h2","h3","h4","h5","h6","header","footer","aside","main","section","nav","br","hr","strong","em","iframe","video","audio","canvas","small","fieldset","legend","figure","figcaption","dialog","summary","details","picture","source","track","col","colgroup","caption","tfoot","abbr","time","mark","sub","sup","kbd","samp","var","output","progress","meter","template","slot","linearGradient","radialGradient","stop","filter","feGaussianBlur","text","line","polyline","polygon","use","symbol","marker","mask","pattern","clipPath","foreignObject","tspan","animate","animateTransform"]);
let jsxBad=0;
for(const f of renderer){
  // .tsx files are upstream and verified by verify-ui.mjs; their TS generics
  // (React.createContext<Foo>) look like JSX to a regex.
  if(f.endsWith(".tsx")||f.endsWith(".d.ts")) continue;
  const src=read(f);
  const defined=new Set();
  for(const m of src.matchAll(/import\s+(\w+)\s*(?:,|from)/g)) defined.add(m[1]);
  for(const m of src.matchAll(/import\s*\*\s*as\s+(\w+)/g)) defined.add(m[1]);
  // destructured bindings, e.g. .then(({ default: App }) => ...)
  for(const m of src.matchAll(/\{\s*[\w]+\s*:\s*([A-Z]\w*)\s*\}/g)) defined.add(m[1]);
  // renamed bindings in a destructured PARAMETER list, e.g.
  //   function Meter({ icon: Icon, label }) { ... <Icon /> ... }
  // Restricted to `({ ... })` so object literals elsewhere can't smuggle a
  // name in and weaken the check. Without this the audit reported a false
  // positive on any component taking a renamed icon prop - App.jsx's
  // RailButton only escaped because an unrelated `const Icon` happened to
  // exist in the same file.
  for(const m of src.matchAll(/\(\s*\{([^{}]*)\}\s*\)/g))
    for(const part of m[1].split(",")){
      const mm=/^\s*\w+\s*:\s*([A-Z]\w*)\s*$/.exec(part);
      if(mm) defined.add(mm[1]);
    }
  for(const m of src.matchAll(/(?:const|let|var)\s*\{([^}]+)\}/g))
    for(const n of m[1].split(",")) { const nm=n.split(":").pop().trim(); if(nm) defined.add(nm); }
  // array-destructured params, e.g. .map(([id, label, Icon]) => <Icon />)
  for(const m of src.matchAll(/\[([^\]]*[A-Z]\w*[^\]]*)\]\s*(?:\)|=>|,)/g))
    for(const n of m[1].split(",")) { const nm=n.trim(); if(/^[A-Z]\w*$/.test(nm)) defined.add(nm); }
  // handles both `import { A }` and `import Default, { A, B }`
  for(const m of src.matchAll(/import\s+(?:\w+\s*,\s*)?\{([^}]+)\}/g))
    for(const n of m[1].split(",")) { const nm=n.split(" as ").pop().trim(); if(nm) defined.add(nm); }
  for(const m of src.matchAll(/(?:function|const|let|class)\s+([A-Z]\w*)/g)) defined.add(m[1]);
  for(const m of src.matchAll(/<([A-Z][\w]*)/g)){
    const name=m[1];
    if(HTML.has(name)||defined.has(name)||name.startsWith("React")) continue;
    // namespaced usage like <Foo.Bar> resolves via the root identifier
    if(defined.has(name.split(".")[0])) continue;
    bad(`${f} renders <${name}> which is neither imported nor defined — this compiles but throws at runtime`);
    jsxBad++;
  }
}
if(!jsxBad) ok("all JSX components are imported or defined");

console.log(problems?`\n${problems} issue(s) found\n`:"\nNo wiring issues found\n");
process.exit(problems?1:0);
