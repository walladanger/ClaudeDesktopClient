const http=require("http");
const gateway=require("./electron/gateway");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);
const models=[{provider:"ollama",id:"llama3.1:8b",name:"llama3.1:8b",available:true},
              {provider:"openai",id:"gpt-5",name:"gpt-5",available:true,baseUrl:"https://api.openai.com/v1",apiKey:"k",remoteProvider:"openai"}];
const TOKEN="cdc_t";
const settings={gateway:{enabled:true,port:8799,token:TOKEN},routing:{mode:"off"},privacy:{enabled:false},chats:[]};
let seen=null;
const deps={getSettings:()=>settings,getModels:async()=>models,
  runTurn:async(o)=>{seen=o;return{text:"hi there",usage:{inputTokens:3,outputTokens:2},ms:12,toolCalls:0};},
  mcp:{listTools:()=>[],callTool:async()=>""},privacy:require("./electron/privacy"),router:require("./electron/router"),record:()=>{}};

const req=(path,method,payload)=>new Promise(r=>{
  const data=payload?JSON.stringify(payload):null;
  const q=http.request({host:"127.0.0.1",port:8799,path,method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+TOKEN,...(data?{"Content-Length":Buffer.byteLength(data)}:{})}},res=>{
    let b="";res.on("data",d=>b+=d);res.on("end",()=>r({status:res.statusCode,body:b,ct:res.headers["content-type"]}));});
  if(data)q.write(data); q.end();});

(async()=>{
await gateway.start(deps);
console.log("\n1) Ollama-compatible surface");
const tags=await req("/api/tags","GET");
const tj=JSON.parse(tags.body);
check("/api/tags returns an Ollama model list", tags.status===200 && Array.isArray(tj.models) && tj.models.length===2);
check("model names are namespaced", tj.models[0].name==="ollama:llama3.1:8b", tj.models[0].name);
const ver=await req("/api/version","GET");
check("/api/version responds", JSON.parse(ver.body).version.includes("claude-desktop"));
const show=await req("/api/show","POST",{model:"ollama:llama3.1:8b"});
check("/api/show resolves a model", show.status===200);

console.log("\n2) /api/chat non-streaming");
const chat=await req("/api/chat","POST",{model:"ollama:llama3.1:8b",messages:[{role:"user",content:"hello"}],stream:false});
const cj=JSON.parse(chat.body);
check("returns Ollama chat shape", cj.message?.content==="hi there" && cj.done===true, chat.body.slice(0,120));
check("reports eval counts", cj.prompt_eval_count===3 && cj.eval_count===2);
check("no OpenAI fields leak in", cj.choices===undefined);

console.log("\n3) /api/generate");
const gen=await req("/api/generate","POST",{model:"ollama:llama3.1:8b",prompt:"hello",stream:false});
const gj=JSON.parse(gen.body);
check("returns a response field, not a message", gj.response==="hi there" && gj.message===undefined);
check("prompt became a user message", seen.messages[0].content==="hello");

console.log("\n4) Streaming uses NDJSON, not SSE");
const st=await req("/api/chat","POST",{model:"ollama:llama3.1:8b",messages:[{role:"user",content:"x"}],stream:true});
check("content-type is x-ndjson", /x-ndjson/.test(st.ct||""), st.ct);
check("no SSE data: prefix", !st.body.includes("data:"));
const lines=st.body.trim().split("\n").filter(Boolean);
check("every line is valid JSON", lines.every(l=>{try{JSON.parse(l);return true}catch{return false}}));
check("final line marks done", JSON.parse(lines[lines.length-1]).done===true);

console.log("\n5) OpenAI surface still intact");
const oa=await req("/v1/chat/completions","POST",{model:"openai:gpt-5",messages:[{role:"user",content:"x"}],stream:false});
const oj=JSON.parse(oa.body);
check("OpenAI shape unchanged", oj.object==="chat.completion" && oj.choices[0].message.content==="hi there");
check("frontier key forwarded to the provider", seen.target.apiKey==="k");
const om=await req("/v1/models","GET");
check("/v1/models still lists everything", JSON.parse(om.body).data.length>=3);

console.log("\n6) Auth still enforced on both surfaces");
const noauth=await new Promise(r=>http.get({host:"127.0.0.1",port:8799,path:"/api/tags"},res=>r(res.statusCode)));
check("Ollama surface requires the token", noauth===401, String(noauth));

await gateway.stop();
console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail?1:0);
})();
