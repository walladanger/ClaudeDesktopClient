const http = require("http");
const lib = require("./electron/library");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

let deleted=null, pullBody=null;
const srv = http.createServer((req,res)=>{
  let b=""; req.on("data",d=>b+=d); req.on("end",()=>{
    if(req.url==="/api/tags"){res.setHeader("content-type","application/json");
      return res.end(JSON.stringify({models:[{name:"llama3.1:8b",size:4900000000,details:{parameter_size:"8B",quantization_level:"Q4_K_M",family:"llama"}}]}));}
    if(req.url==="/api/pull"){pullBody=JSON.parse(b);
      res.setHeader("content-type","application/x-ndjson");
      res.write(JSON.stringify({status:"pulling manifest"})+"\n");
      res.write(JSON.stringify({status:"downloading",total:1000,completed:250})+"\n");
      res.write(JSON.stringify({status:"downloading",total:1000,completed:1000})+"\n");
      return res.end(JSON.stringify({status:"success"})+"\n");}
    if(req.url==="/api/delete"){deleted=JSON.parse(b).model; return res.end("{}");}
    if(req.url==="/api/show"){res.setHeader("content-type","application/json");
      return res.end(JSON.stringify({details:{family:"qwen"},model_info:{"general.context_length":32768},capabilities:["tools","vision"]}));}
    res.statusCode=404; res.end();
  });
});
srv.listen(11466, async ()=>{
  const settings={endpoints:{ollama:"http://localhost:11466"}};

  console.log("\n1) Installed models");
  const inst = await lib.installed(settings);
  check("lists installed models", inst.ok && inst.models[0].name==="llama3.1:8b");
  check("converts size to GB", inst.models[0].sizeGb===4.9, String(inst.models[0].sizeGb));
  check("surfaces quantisation", inst.models[0].quant==="Q4_K_M");

  console.log("\n2) Catalog search");
  const r1 = lib.search({query:"coder", installedNames:[]});
  check("searches by name", r1.length>=2 && r1.every(m=>/coder/i.test(m.name)||/code/i.test(m.blurb)));
  const r2 = lib.search({tag:"vision", installedNames:[]});
  check("filters by tag", r2.length===1 && r2[0].name==="llava:7b");
  const r3 = lib.search({query:"", installedNames:["llama3.1:8b"]});
  check("marks installed models", r3.find(m=>m.name==="llama3.1:8b").installed===true);
  check("does not mark others installed", r3.find(m=>m.name==="mistral:7b").installed===false);
  const r4 = lib.search({query:"triage", installedNames:[]});
  check("searches tags too", r4.some(m=>m.name.startsWith("phi3.5")));

  console.log("\n3) Pull with progress");
  const events=[];
  const res = await lib.pull({settings, name:"mistral:7b", onProgress:e=>events.push(e)});
  check("pull succeeds", res.ok===true, JSON.stringify(res));
  check("sends model name to ollama", pullBody.model==="mistral:7b" && pullBody.stream===true);
  check("emits progress percentages", events.some(e=>e.percent===25) && events.some(e=>e.percent===100), JSON.stringify(events.map(e=>e.percent)));
  check("emits a terminal done event", events[events.length-1].done===true && events[events.length-1].status==="complete");
  check("reports byte counts", events.some(e=>e.totalBytes===1000));

  console.log("\n4) Concurrency guard + cancel");
  const p1 = lib.pull({settings,name:"gemma2:9b",onProgress:()=>{}});
  const dup = await lib.pull({settings,name:"gemma2:9b",onProgress:()=>{}});
  check("refuses a duplicate pull", dup.ok===false && /Already downloading/.test(dup.error));
  await p1;
  check("clears the in-flight registry", lib.activePulls().length===0);
  check("cancel on nothing is a clean no-op", lib.cancel("nope").ok===false);

  console.log("\n5) Delete + inspect");
  const del = await lib.remove({settings,name:"llama3.1:8b"});
  check("deletes a model", del.ok && deleted==="llama3.1:8b");
  const sh = await lib.show({settings,name:"qwen2.5:14b"});
  check("reads context length", sh.contextLength===32768);
  check("reads capabilities", sh.capabilities.includes("tools"));

  console.log("\n6) Error handling");
  const bad = await lib.installed({endpoints:{ollama:"http://localhost:1"}});
  check("reports unreachable ollama gracefully", bad.ok===false && /not reachable/.test(bad.error));

  console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
  srv.close(); process.exit(fail?1:0);
});
