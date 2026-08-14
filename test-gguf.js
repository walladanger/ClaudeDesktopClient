const fs=require("fs"),path=require("path"),os=require("os");
const gguf=require("./electron/gguf");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gguf-"));
const mk=(rel,bytes=1000)=>{const p=path.join(tmp,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,Buffer.alloc(bytes));return p;};

console.log("\n1) Scanning a HuggingFace-style download folder");
mk("Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf", 4900000000/1000);
mk("nested/Qwen2.5-14B-Instruct-Q5_K_M.gguf");
mk("Mistral-7B-v0.3.F16.gguf");
mk("readme.md");
mk("model.safetensors");
mk("deep/deeper/toofar/hidden-Q4_0.gguf");
const r=gguf.scan(tmp);
check("finds gguf files", r.ok && r.models.length===3, `found ${r.models.length}: ${r.models.map(m=>m.file)}`);
check("ignores non-gguf files", !r.models.some(m=>/readme|safetensors/.test(m.file)));
check("recurses into subfolders", r.models.some(m=>/Qwen/.test(m.file)));
check("respects depth limit", !r.models.some(m=>/hidden/.test(m.file)));
const llama=r.models.find(m=>/Llama/.test(m.file));
check("reports raw byte size", llama.size>0);
check("labels sub-gigabyte files usefully, not 0.00 GB", /MB|KB/.test(llama.sizeLabel), llama.sizeLabel);
check("labels multi-gigabyte files in GB", gguf.sizeLabel(4.9e9)==="4.90 GB");
check("handles unknown size", gguf.sizeLabel(0)==="unknown size");

console.log("\n2) Quantisation detection");
check("Q4_K_M", gguf.quantOf("model-Q4_K_M.gguf")==="Q4_K_M");
check("Q5_K_M", gguf.quantOf("model-Q5_K_M.gguf")==="Q5_K_M");
check("F16", gguf.quantOf("model.F16.gguf")==="F16");
check("IQ3_XXS", gguf.quantOf("model-IQ3_XXS.gguf")==="IQ3_XXS");
check("none when absent", gguf.quantOf("plainmodel.gguf")===null);

console.log("\n3) Ollama-legal name suggestions");
const n1=gguf.suggestName("Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf");
check("lowercases and tags the quant", n1==="meta-llama-3.1-8b-instruct:q4_k_m", n1);
check("no spaces survive", !/\s/.test(gguf.suggestName("My Model Name Q4_K_M.gguf")));
check("strips illegal characters", /^[a-z0-9][a-z0-9._:-]*$/.test(gguf.suggestName("Weird!!Name@@(v2)-Q8_0.gguf")), gguf.suggestName("Weird!!Name@@(v2)-Q8_0.gguf"));
check("handles no-quant names", gguf.suggestName("plainmodel.gguf")==="plainmodel");
check("never returns empty", gguf.suggestName("---.gguf").length>0);

console.log("\n4) Split archives");
mk("big-model-00001-of-00003.gguf");
mk("big-model-00002-of-00003.gguf");
mk("big-model-00003-of-00003.gguf");
const r2=gguf.scan(tmp);
const parts=r2.models.filter(m=>/big-model/.test(m.file));
check("all parts listed", parts.length===3);
check("only part 1 is importable", parts.filter(m=>m.importable).length===1);
check("part 1 is the importable one", parts.find(m=>m.importable).file.includes("00001"));
check("others explain why not", /part 1 instead/i.test(parts.find(m=>!m.importable).reason));
check("split name drops the part suffix", !parts[0].name.includes("00001"), parts[0].name);

console.log("\n5) Modelfile generation");
const mfPlain=gguf.modelfileFor("C:\\models\\my model.gguf");
check("quotes paths with spaces", mfPlain.includes('FROM "C:\\models\\my model.gguf"'), mfPlain);
const mfFull=gguf.modelfileFor("/m/x.gguf",{contextLength:8192,system:"Be brief."});
check("includes num_ctx", /PARAMETER num_ctx 8192/.test(mfFull));
check("includes system prompt", /SYSTEM """Be brief\."""/.test(mfFull));
check("omits optional directives when unset", !/num_ctx|SYSTEM/.test(mfPlain));

console.log("\n6) Import validation");
(async()=>{
  const missing=await gguf.importModel({ggufPath:path.join(tmp,"nope.gguf"),name:"x"});
  check("rejects a missing file", missing.ok===false && /File not found/.test(missing.error));
  const badName=await gguf.importModel({ggufPath:path.join(tmp,"Mistral-7B-v0.3.F16.gguf"),name:"Bad Name!"});
  check("rejects an illegal name", badName.ok===false && /lowercase/.test(badName.error));
  const goodName=await gguf.importModel({ggufPath:path.join(tmp,"Mistral-7B-v0.3.F16.gguf"),name:"mistral:f16",ollamaBinary:"definitely-not-a-real-binary"});
  check("fails cleanly when ollama is absent", goodName.ok===false);

  console.log("\n7) Import error translation");
  check("not running", /isn't running/.test(gguf.friendlyImportError("Error: connection refused")));
  check("unreadable path", /external or network drive/.test(gguf.friendlyImportError("no such file or directory")));
  check("bad architecture", /architecture/.test(gguf.friendlyImportError("unsupported architecture: mamba2")));
  check("disk full", /disk space/.test(gguf.friendlyImportError("write error: no space left on device")));
  check("unknown passes through", gguf.friendlyImportError("something odd")===null);

  console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
  fs.rmSync(tmp,{recursive:true,force:true});
  process.exit(fail?1:0);
})();
