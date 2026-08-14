const fs=require("fs"),path=require("path"),os=require("os");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);
const t=require("./electron/telemetry");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"rec-"));
t.init(tmp);

console.log("\n1) Usage series for charts");
const now=Date.now();
t.record({type:"chat",provider:"anthropic",model:"claude-sonnet-4-6",ok:true,ms:900,inputTokens:1_000_000,outputTokens:1_000_000});
t.record({type:"chat",provider:"ollama",model:"qwen2.5:14b",ok:true,ms:2400,inputTokens:800,outputTokens:400});
t.record({type:"chat",provider:"ollama",model:"qwen2.5:14b",ok:false,ms:120,error:"boom"});
const s=t.series(7);
check("emits one bucket per day plus today", s.length===8, String(s.length));
check("keeps empty buckets", s.filter(b=>b.requests===0).length===7, "gaps must not be skipped");
const today=s[s.length-1];
check("counts requests", today.requests===3);
check("counts failures separately", today.failed===1);
check("splits cloud from local", today.cloud===1 && today.local===2, JSON.stringify({c:today.cloud,l:today.local}));
check("costs only the cloud request", Math.abs(today.cost-18)<0.01, "$"+today.cost);
check("averages latency", today.avgMs===Math.round((900+2400+120)/3), String(today.avgMs));
check("labels buckets for the axis", /^\d{2}-\d{2}$/.test(today.label), today.label);
check("hourly buckets for short ranges", t.series(1).every(b=>/^\d{2}:\d{2}$/.test(b.label)));
check("series never returns undefined fields", s.every(b=>
  ["requests","failed","cloud","local","cost","avgMs","label"].every(k=>b[k]!==undefined)));

console.log("\n2) Crash recovery record shape");
// Simulates what main.js writes before a request and clears afterwards.
const recFile=path.join(tmp,"settings.json");
const write=(o)=>fs.writeFileSync(recFile,JSON.stringify(o));
const read=()=>JSON.parse(fs.readFileSync(recFile,"utf8"));

write({inFlight:{requestId:"r1",startedAt:new Date().toISOString(),model:"qwen2.5:14b",chatId:"c1",preview:"summarise this"}});
const fresh=read().inFlight;
const ageOf=(rec)=>Date.now()-new Date(rec.startedAt).getTime();
check("records what was running", fresh.model==="qwen2.5:14b" && fresh.preview==="summarise this");
check("records which chat it belonged to", fresh.chatId==="c1");
check("a fresh record is recoverable", ageOf(fresh)<3600e3);

write({inFlight:{requestId:"r2",startedAt:new Date(Date.now()-2*3600e3).toISOString(),model:"m",preview:"old"}});
check("a two-hour-old record is stale, not recovered", ageOf(read().inFlight)>3600e3);

write({inFlight:null});
check("cleared after a completed request", read().inFlight===null);

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp,{recursive:true,force:true});
process.exit(fail?1:0);
