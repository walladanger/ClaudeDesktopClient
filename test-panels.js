const fs=require("fs"),path=require("path"),os=require("os");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"cdcp-"));
const panels=require("./electron/panels");
const bridge=require("./electron/panel-bridge");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

panels.init(tmp);
const root=panels.dir();
const make=(id,manifest,entry="index.html")=>{
  const d=path.join(root,id); fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(d,"panel.json"),JSON.stringify(manifest));
  if(entry) fs.writeFileSync(path.join(d,entry),"<html></html>");
};

(async()=>{
console.log("\n1) Manifest validation");
check("rejects a missing id", !panels.validate({name:"x",entry:"i.html"}).ok);
check("rejects a bad id format", panels.validate({id:"Bad Id!",name:"x",entry:"i.html"}).errors.some(e=>/lowercase/.test(e)));
check("rejects id/folder mismatch", panels.validate({id:"abc",name:"x",entry:"i.html"},"xyz").errors.some(e=>/match the folder/.test(e)));
check("rejects traversal in entry", panels.validate({id:"ok-panel",name:"x",entry:"../../etc/passwd"}).errors.some(e=>/relative path/.test(e)));
check("rejects an unknown permission", panels.validate({id:"ok-panel",name:"x",entry:"i.html",permissions:["root.access"]}).errors.some(e=>/unknown permission/.test(e)));
const good=panels.validate({id:"ok-panel",name:"OK",entry:"i.html",permissions:["usage.read"]});
check("accepts a valid manifest", good.ok);
check("applies default size", good.manifest.defaultSize.w===4 && good.manifest.defaultSize.h===6);

console.log("\n2) Discovery");
make("usage-panel",{id:"usage-panel",name:"Usage",entry:"index.html",permissions:["usage.read"]});
make("bad-panel",{id:"bad-panel",name:"Bad"},null);
make("missing-entry",{id:"missing-entry",name:"ME",entry:"nope.html"},null);
const list=panels.list();
check("finds the valid panel", list.find(p=>p.id==="usage-panel" && !p.broken));
check("flags an invalid manifest rather than hiding it", list.find(p=>p.id==="bad-panel")?.broken===true);
check("flags a missing entry file", list.find(p=>p.id==="missing-entry")?.errors[0].includes("not found"));

console.log("\n3) Path traversal");
check("resolves a normal file", panels.resolveFile("usage-panel","/index.html")?.endsWith("index.html"));
check("blocks ../ escape", panels.resolveFile("usage-panel","/../../../etc/passwd")===null);
check("blocks percent-encoded escape", panels.resolveFile("usage-panel","/..%2F..%2Fetc/passwd")===null);
check("blocks backslash escape", panels.resolveFile("usage-panel","/..\\..\\windows")===null);
check("blocks an invalid panel id", panels.resolveFile("../evil","/index.html")===null);
check("defaults to the entry file", panels.resolveFile("usage-panel","/")?.length>0);

console.log("\n4) Permission enforcement");
const m=panels.get("usage-panel");
check("allows a granted method", panels.authorize(m,"usage.summary"));
check("denies an ungranted method", !panels.authorize(m,"chat.complete"));
check("denies reading logs without permission", !panels.authorize(m,"logs.tail"));
check("always allows handshake methods", panels.authorize(m,"panel.ready") && panels.authorize(m,"host.info"));

let chatCalls=0, saved=null;
const deps={
  appVersion:"1.0.0",
  getSettings:()=>({theme:"dark",chats:[{id:"c1",title:"Bluebird",messages:[{role:"user",content:"hi"}]}],panelStorage:{}}),
  saveSettings:(p)=>{saved=p;},
  getModels:async()=>[{provider:"ollama",id:"llama3.1:8b",name:"llama",available:true}],
  runTurn:async()=>{chatCalls++; return {text:"hello",usage:{inputTokens:1,outputTokens:1}};},
  mcp:{status:()=>({}),listTools:()=>[{name:"memory__store",originalName:"store",pluginId:"memory",description:"d"}],callTool:async()=>"stored"},
  telemetry:{summary:()=>({total:7})}, logger:{tail:()=>[{event:"chat.done"}]},
  library:{installed:async()=>({models:[]})},
};

const denied = await bridge.dispatch({panelId:"usage-panel",method:"chat.complete",params:{prompt:"hi"},deps});
check("bridge refuses an unpermitted call", denied.ok===false && denied.code==="permission_denied");
check("no model call happened on denial", chatCalls===0);
check("denial explains the fix", /manifest permissions/.test(denied.error));

const allowed = await bridge.dispatch({panelId:"usage-panel",method:"usage.summary",deps});
check("bridge allows a permitted call", allowed.ok && allowed.result.total===7);

const unknown = await bridge.dispatch({panelId:"usage-panel",method:"fs.readFile",params:{path:"/etc/passwd"},deps});
check("rejects an unknown method outright", unknown.ok===false && unknown.code==="unknown_method");

const noPanel = await bridge.dispatch({panelId:"ghost",method:"host.info",deps});
check("rejects an unregistered panel", noPanel.ok===false && noPanel.code==="unknown_panel");

console.log("\n5) Permitted capabilities work");
make("power-panel",{id:"power-panel",name:"Power",entry:"index.html",permissions:["chat.send","plugins.call","chat.read","storage"]});
const chat = await bridge.dispatch({panelId:"power-panel",method:"chat.complete",params:{prompt:"hi"},deps});
check("chat.complete runs with permission", chat.ok && chat.result.text==="hello" && chatCalls===1);
const tool = await bridge.dispatch({panelId:"power-panel",method:"plugins.callTool",params:{name:"store"},deps});
check("plugin tool call resolves the namespaced name", tool.ok && tool.result==="stored");
const search = await bridge.dispatch({panelId:"power-panel",method:"chats.search",params:{query:"bluebird"},deps});
check("chat search works", search.ok && search.result.length===1);
const set = await bridge.dispatch({panelId:"power-panel",method:"storage.set",params:{key:"k",value:1},deps});
check("storage writes are namespaced per panel", set.ok && saved.panelStorage["power-panel"].k===1);
const info = await bridge.dispatch({panelId:"power-panel",method:"host.info",deps});
check("host.info reports the theme", info.ok && info.result.theme==="dark");

console.log("\n6) Install + remove");
const src=path.join(tmp,"src-panel"); fs.mkdirSync(src,{recursive:true});
fs.writeFileSync(path.join(src,"panel.json"),JSON.stringify({id:"fresh-panel",name:"Fresh",entry:"index.html",permissions:["models.read"]}));
fs.writeFileSync(path.join(src,"index.html"),"<html></html>");
const inst=panels.install(src);
check("installs from a folder", inst.ok && panels.get("fresh-panel"));
const badSrc=path.join(tmp,"bad-src"); fs.mkdirSync(badSrc,{recursive:true});
fs.writeFileSync(path.join(badSrc,"panel.json"),"{not json");
check("rejects malformed panel.json on install", panels.install(badSrc).ok===false);
check("removes a panel", panels.remove("fresh-panel").ok && !panels.get("fresh-panel"));
check("refuses to remove via a traversal id", panels.remove("../..").ok===false);

console.log("\n7) Shipped example panel");
const ex=path.join(__dirname,"examples","panels","usage-sparkline");
const exInst=panels.install(ex);
check("example panel installs cleanly", exInst.ok, JSON.stringify(exInst.error||""));
const exM=panels.get("usage-sparkline");
check("declares only what it needs", JSON.stringify(exM.permissions)===JSON.stringify(["usage.read","storage"]));
check("cannot send chats", !panels.authorize(exM,"chat.complete"));
check("cannot read logs", !panels.authorize(exM,"logs.tail"));
const exUsage=await bridge.dispatch({panelId:"usage-sparkline",method:"usage.summary",params:{days:14},deps});
check("can read usage as declared", exUsage.ok);
check("entry file resolves", panels.resolveFile("usage-sparkline","/index.html")!==null);
check("sdk path is served outside the panel dir", panels.resolveFile("usage-sparkline","/panel-sdk.js")!==null);

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp,{recursive:true,force:true});
process.exit(fail?1:0);
})();
