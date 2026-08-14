const http = require("http");
const privacy = require("./electron/privacy");
const router = require("./electron/router");
const gateway = require("./electron/gateway");

let pass=0, fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

(async () => {

console.log("\n=== 1) PRIVACY GATE ===");
const sample = `Email me at warwick.jones@acme.co.uk or ring +44 20 7946 0958.
Card 4539 1488 0343 6467, SSN 123-45-6789, key sk-ant-abc123DEF456ghi789.
Server 192.168.1.44. Project Bluebird ships Friday. Not a card: 1234 5678 9012 3456.`;
const r = privacy.redactMessages([{role:"user",content:sample}], ["Project Bluebird"]);
const red = r.messages[0].content;
check("redacts email", red.includes("[EMAIL_1]") && !red.includes("warwick.jones"));
check("redacts phone", !red.includes("7946 0958"));
check("redacts valid card (Luhn passes)", red.includes("[CARD_1]") && !red.includes("4539 1488"));
check("keeps a non-card digit run visible (Luhn fails)", red.includes("1234 5678 9012 3456"), "over-redaction would degrade the prompt");
check("redacts SSN", red.includes("[SSN_1]"));
check("redacts API key", red.includes("[APIKEY_1]") && !red.includes("sk-ant-abc123"));
check("redacts IP", red.includes("[IPV4_1]"));
check("redacts custom term", red.includes("[TERM_1]") && !red.includes("Bluebird"));
check("nothing sensitive survives the pass", privacy.scan(red).length===0, JSON.stringify(privacy.scan(red)));

const reply = `I'll email [EMAIL_1] about [TERM_1] and check [IPV4_1].`;
const back = privacy.rehydrate(reply, r.state);
check("rehydrates the reply", back.includes("warwick.jones@acme.co.uk") && back.includes("Project Bluebird") && back.includes("192.168.1.44"), back);

const st = privacy.newState([]);
const a = privacy.redactText("ping bob@x.com", st);
const b = privacy.redactText("again bob@x.com", st);
check("same value gets a stable token", a.includes("[EMAIL_1]") && b.includes("[EMAIL_1]"));

console.log("\n=== 2) SIDECHAIN ROUTER ===");
const h1 = router.heuristics([{role:"user",content:"what is the capital of France?"}]);
check("trivial question stays local", h1.verdict==="local", JSON.stringify(h1));
const h2 = router.heuristics([{role:"user",content:"Refactor this module and analyse the trade-offs of each approach for security"}]);
check("complex request escalates", h2.verdict==="cloud", JSON.stringify(h2));
const h3 = router.heuristics([{role:"user",content:"Summarise it",attachments:[{kind:"pdf"}]}]);
check("pdf attachment escalates", h3.verdict==="cloud", JSON.stringify(h3));
const h4 = router.heuristics([{role:"user",content:"Please take a look at this and tell me what you think about the approach overall"}]);
check("genuinely ambiguous is unsure", h4.verdict==="unsure", JSON.stringify(h4));

const models=[{provider:"anthropic",id:"claude-sonnet-4-6",available:true},{provider:"ollama",id:"llama3.1:8b",available:true}];
let triageCalls=0;
const runOnce = async ({messages}) => { triageCalls++; return { text: /think about the approach/.test(JSON.stringify(messages))?"COMPLEX":"SIMPLE", ms:40, usage:{inputTokens:20,outputTokens:1} }; };

const d1 = await router.route({messages:[{role:"user",content:"what is the capital of France?"}],settings:{routing:{mode:"auto"}},models,requested:models[0],runOnce});
check("heuristic decision skips triage entirely", d1.target.provider==="ollama" && triageCalls===0, `calls=${triageCalls}`);
const d2 = await router.route({messages:[{role:"user",content:"Please take a look at this and tell me what you think about the approach overall"}],settings:{routing:{mode:"auto"}},models,requested:models[0],runOnce});
check("ambiguous case consults local triage", triageCalls===1);
check("triage verdict escalates to cloud", d2.target.provider==="anthropic" && d2.escalated, JSON.stringify(d2.reason));
const d3 = await router.route({messages:[{role:"user",content:"x"}],settings:{routing:{mode:"local-only"}},models,requested:models[0],runOnce});
check("local-only forces local", d3.target.provider==="ollama");
const d4 = await router.route({messages:[{role:"user",content:"x"}],settings:{routing:{mode:"off"}},models,requested:models[0],runOnce});
check("off passes the request through untouched", d4.target===models[0] && d4.reason==="routing disabled");
const d5 = await router.route({messages:[{role:"user",content:"hi"}],settings:{routing:{mode:"auto"}},models:[models[1]],requested:models[1],runOnce});
check("no cloud key means never escalate", d5.target.provider==="ollama" && !d5.escalated);

console.log("\n=== 3) GATEWAY (OpenAI-compatible) ===");
const TOKEN="cdc_testtoken";
const settings={ gateway:{enabled:true,port:8791,token:TOKEN,allowTools:true}, routing:{mode:"auto"}, privacy:{enabled:true,restoreInResponse:true,customTerms:[]}, chats:[{id:"c1",title:"Bluebird planning",messages:[{role:"user",content:"ship date?"}]}] };
let sentToModel=null;
const deps={
  getSettings:()=>settings,
  getModels:async()=>models,
  runTurn:async({messages,target})=>{ sentToModel={messages,target}; return { text:"Contact [EMAIL_1] for details.", usage:{inputTokens:10,outputTokens:5}, ms:33, toolCalls:0 }; },
  mcp:{ listTools:()=>[], callTool:async()=>"" },
  privacy, router,
  record:()=>{},
};
const started = await gateway.start(deps);
check("binds to a loopback port", started.ok===true, JSON.stringify(started));

const get=(p,tok)=>new Promise(res=>{ http.get({host:"127.0.0.1",port:8791,path:p,headers:tok?{Authorization:`Bearer ${tok}`}:{}},r=>{let b="";r.on("data",d=>b+=d);r.on("end",()=>res({status:r.statusCode,body:b,headers:r.headers}))}) });
const post=(p,tok,payload)=>new Promise(res=>{ const data=JSON.stringify(payload); const req=http.request({host:"127.0.0.1",port:8791,path:p,method:"POST",headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(data),...(tok?{Authorization:`Bearer ${tok}`}:{})}},r=>{let b="";r.on("data",d=>b+=d);r.on("end",()=>res({status:r.statusCode,body:b,headers:r.headers}))}); req.end(data); });

check("health needs no auth", (await get("/health")).status===200);
check("rejects a missing token", (await get("/v1/models")).status===401);
check("rejects a wrong token", (await get("/v1/models","cdc_wrong")).status===401);
const mods=await get("/v1/models",TOKEN);
check("lists models when authorised", mods.status===200 && JSON.parse(mods.body).data.some(m=>m.id==="auto"));

const chat=await post("/v1/chat/completions",TOKEN,{model:"auto",messages:[{role:"system",content:"Be terse."},{role:"user",content:"Email warwick@acme.co.uk about the deploy and analyse the trade-offs of blue-green vs canary for security"}]});
const body=JSON.parse(chat.body);
check("returns OpenAI response shape", body.object==="chat.completion" && typeof body.choices[0].message.content==="string");
check("reports token usage", body.usage.total_tokens===15);
check("router escalated a complex prompt to cloud", body.x_routing.model.startsWith("anthropic:"), JSON.stringify(body.x_routing));
check("privacy gate stripped the email before sending", !JSON.stringify(sentToModel.messages).includes("warwick@acme.co.uk"));
check("reports the redaction count", body.x_privacy.redactions===1, JSON.stringify(body.x_privacy));
check("rehydrated the real email in the reply", body.choices[0].message.content.includes("warwick@acme.co.uk"));
check("system message became a system prompt", JSON.stringify(sentToModel.messages).indexOf("Be terse")===-1);

const search=await get("/v1/chats/search?q=bluebird",TOKEN);
check("searches local chat history", JSON.parse(search.body).data.length===1);
check("404s an unknown route", (await get("/v1/nope",TOKEN)).status===404);
await gateway.stop();
check("stops cleanly", gateway.status().running===false);

console.log("\n=== 4) MCP SERVER ADAPTER ===");
const { TOOLS } = require("./mcp-server.js");
check("exposes 4 tools", TOOLS.length===4, String(TOOLS.length));
check("chat tool declares a prompt param", TOOLS[0].name==="chat" && TOOLS[0].inputSchema.required.includes("prompt"));
check("every tool has a description", TOOLS.every(t=>t.description && t.inputSchema));

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail?1:0);
})();
