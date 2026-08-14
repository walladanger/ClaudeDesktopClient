const fs=require("fs"),path=require("path"),os=require("os");
const eng=require("./electron/engines");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"eng-"));
eng.init(tmp);

console.log("\n1) Registry");
const ids=Object.keys(eng.ENGINES);
check("all four engines registered", ids.length===4 && ids.includes("llamacpp") && ids.includes("ollama") && ids.includes("lmstudio") && ids.includes("lemonade"), ids.join(","));
check("llama.cpp is managed and needs a model file", eng.ENGINES.llamacpp.managed && eng.ENGINES.llamacpp.needsModelFile);
check("LM Studio is not auto-installable", eng.ENGINES.lmstudio.managed===false);
check("every non-managed engine has manual steps", Object.values(eng.ENGINES).filter(e=>!e.managed).every(e=>e.manualSteps?.length>=3));
check("every engine has docs", Object.values(eng.ENGINES).every(e=>/^https:/.test(e.docs)));

console.log("\n2) Release asset selection (accelerator preference)");
const winAssets=[{name:"llama-b1234-bin-win-cpu-x64.zip"},{name:"llama-b1234-bin-win-cuda-12.4-x64.zip"},{name:"llama-b1234-bin-win-vulkan-x64.zip"},{name:"llama-b1234-bin-ubuntu-x64.zip"}];
check("prefers CUDA on Windows", eng.pickAsset(winAssets,"win32").name.includes("cuda"), eng.pickAsset(winAssets,"win32")?.name);
const noCuda=winAssets.filter(a=>!a.name.includes("cuda"));
check("falls back to Vulkan", eng.pickAsset(noCuda,"win32").name.includes("vulkan"));
check("falls back to CPU", eng.pickAsset(noCuda.filter(a=>!a.name.includes("vulkan")),"win32").name.includes("cpu"));
check("picks the mac arm64 build", eng.pickAsset([{name:"llama-b1-bin-macos-arm64.zip"},{name:"llama-b1-bin-macos-x64.zip"}],"darwin").name.includes("arm64"));
check("picks the linux build", eng.pickAsset(winAssets,"linux").name.includes("ubuntu"));
check("returns null when nothing matches", eng.pickAsset([{name:"source.tar.gz"}],"win32")===null);

console.log("\n3) Command line construction");
const a=eng.buildArgs("llamacpp",{port:8080,modelPath:"C:\\models\\q.gguf",contextLength:8192,gpuLayers:35,threads:8,flashAttention:true});
const j=a.join(" ");
check("sets port and loopback host", j.includes("--port 8080") && j.includes("--host 127.0.0.1"));
check("passes the model file", a[a.indexOf("-m")+1]==="C:\\models\\q.gguf");
check("passes context length", j.includes("-c 8192"));
check("passes gpu layers", j.includes("-ngl 35"));
check("passes threads", j.includes("-t 8"));
check("enables flash attention", a.includes("-fa"));
check("omits unset options", !j.includes("-np") && !j.includes("--no-cont-batching"));
check("gpuLayers 0 is respected, not dropped", eng.buildArgs("llamacpp",{gpuLayers:0}).join(" ").includes("-ngl 0"));
check("extra args are appended", eng.buildArgs("llamacpp",{extraArgs:"--mlock --no-mmap"}).includes("--mlock"));
check("unmanaged engines get no args", eng.buildArgs("lmstudio",{port:1}).length===0);

console.log("\n3b) Full option coverage");
const spec=eng.LLAMA_OPTIONS;
check("41 options exposed", spec.length>=40, String(spec.length));
check("grouped for the UI", eng.LLAMA_GROUPS.length===7, eng.LLAMA_GROUPS.join(","));
check("every option has a flag, kind, group and label", spec.every(o=>o.flag&&o.kind&&o.group&&o.label));
check("no duplicate flags", new Set(spec.map(o=>o.flag)).size===spec.length);
check("no duplicate ids", new Set(spec.map(o=>o.id)).size===spec.length);

// every option must actually reach the command line
let unreachable=[];
for(const o of spec){
  const val = o.kind==="bool"||o.bare ? true : (o.kind==="number"?7:"x");
  const got = eng.buildArgs("llamacpp",{[o.id]:val});
  if(!got.includes(o.flag)) unreachable.push(o.id);
}
check("every option reaches the command line", unreachable.length===0, unreachable.join(","));

check("booleans emit a bare flag", eng.buildArgs("llamacpp",{mlock:true}).join(" ").includes("--mlock") && !eng.buildArgs("llamacpp",{mlock:true}).includes("true"));
check("false booleans are omitted", !eng.buildArgs("llamacpp",{mlock:false}).includes("--mlock"));
check("empty strings are omitted", !eng.buildArgs("llamacpp",{alias:""}).includes("-a"));
check("port and host always present", (()=>{const a=eng.buildArgs("llamacpp",{}).join(" ");return a.includes("--port")&&a.includes("--host 127.0.0.1");})());
check("multimodal projector supported", eng.buildArgs("llamacpp",{mmproj:"/p.gguf"}).includes("--mmproj"));
check("kv cache quantisation supported", eng.buildArgs("llamacpp",{cacheTypeK:"q8_0",cacheTypeV:"q8_0"}).join(" ").includes("-ctk q8_0 -ctv q8_0"));
check("multi-gpu split supported", eng.buildArgs("llamacpp",{tensorSplit:"3,1",splitMode:"layer"}).join(" ").includes("--tensor-split 3,1"));
check("server api key supported", eng.buildArgs("llamacpp",{apiKey:"secret"}).includes("--api-key"));

console.log("\n4) Guard rails");
(async()=>{
  const notInstalled=await eng.start("llamacpp",{port:59998,modelPath:"/x.gguf"});
  check("not-installed takes precedence over the model check", notInstalled.ok===false && /isn't installed/i.test(notInstalled.error), notInstalled.error);

  // Fake an install so the model-file guard is reachable.
  const bin=path.join(eng.engineDir("llamacpp"),"build","bin");
  fs.mkdirSync(bin,{recursive:true});
  fs.writeFileSync(path.join(bin, process.platform==="win32"?"llama-server.exe":"llama-server"),"#!/bin/sh\nexit 1\n");
  check("finds the binary nested in the archive layout", Boolean(eng.findBinary("llamacpp")));
  const noModel=await eng.start("llamacpp",{port:59998});
  check("refuses to start without a model file", noModel.ok===false && /model file/i.test(noModel.error), noModel.error);
  const manual=await eng.start("lmstudio",{port:59997});
  check("unmanaged engine explains it must be started elsewhere", manual.ok===false && Array.isArray(manual.manual), manual.error);
  check("manual guidance is returned with the failure", manual.manual.length>=3);
  const badInstall=await eng.install("lmstudio");
  check("install refuses for unmanaged engines with a guide", badInstall.ok===false && badInstall.manual?.length>=3);
  check("stopping something not running is a no-op", eng.stop("llamacpp").wasRunning===false);
  check("unknown engine handled", (await eng.start("nope")).ok===false);

  console.log("\n5) Status reporting");
  const st=await eng.status({engines:{llamacpp:{port:59996}}});
  check("reports every engine", st.length===4);
  check("honours a configured port", st.find(e=>e.id==="llamacpp").port===59996);
  check("nothing is running", st.every(e=>e.running===false));
  check("carries manual steps for unmanaged engines", st.find(e=>e.id==="lmstudio").manualSteps.length>=3);
  check("reports llama.cpp as installed once the binary exists", st.find(e=>e.id==="llamacpp").installed===true);

  console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
  fs.rmSync(tmp,{recursive:true,force:true});
  process.exit(fail?1:0);
})();
