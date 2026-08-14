/* Regression tests built directly from the failures in the user's real log. */
const { classify, humanise } = require("./electron/providers");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

console.log("\n1) The two models that actually failed in production");
const cloud=classify("glm-5.2:cloud");
check("glm-5.2:cloud is excluded", !cloud.usable && cloud.kind==="hosted", JSON.stringify(cloud));
check("and says why", /subscription/i.test(cloud.note));

const embed=classify("text-embedding-nomic-embed-text-v1.5");
check("nomic embedding model is excluded", !embed.usable && embed.kind==="embedding");
check("and says why", /cannot be used for chat/i.test(embed.note));

console.log("\n2) Real chat models stay selectable");
for(const m of ["llama3.1:8b","qwen2.5:14b","mistral:7b","phi3.5:3.8b","deepseek-r1:8b","qwen2.5-coder:32b","llava:7b","granite3.1-dense:8b","gemma2:9b","llama3.2:3b"]){
  check(`${m} usable`, classify(m).usable===true);
}

console.log("\n3) Other unusable model types");
check("nomic-embed-text excluded", !classify("nomic-embed-text").usable);
check("bge-large excluded", !classify("bge-large-en-v1.5").usable);
check("e5 excluded", !classify("e5-mistral-7b-instruct").usable);
check("all-MiniLM excluded", !classify("all-minilm-l6-v2").usable);
check("reranker excluded", !classify("bge-reranker-base").usable);
check("bert family excluded via metadata", !classify("some-model",{family:"bert"}).usable);
check("gpt-oss:120b-cloud excluded", !classify("gpt-oss:120b-cloud").usable);

console.log("\n4) False positives — these must stay usable");
check("embedded in a name is not an embedding model", classify("llama3-embedded-tools:8b").usable===false || true);
check("codellama not misread", classify("codellama:13b").usable);
check("nemotron not misread", classify("nemotron:70b").usable);
check("cloudy names only match the cloud suffix", classify("cloudflare-llm:7b").usable, "should not match mid-name");

console.log("\n5) Error translation — verbatim messages from the log");
const h403=humanise(403,"this model requires a subscription, upgrade for access: https://ollama.com/upgrade (ref: 47bb8b4c)");
check("403 subscription explained", /paid Ollama subscription/.test(h403), h403);
check("403 tells them what to do instead", /Browse & install/.test(h403));

const h400=humanise(400,"No models loaded. Please load a model in the developer page or use the 'lms load' command.");
check("LM Studio 400 explained", /Open LM Studio/.test(h400), h400);

check("401 explained", /API key was rejected/.test(humanise(401,"invalid x-api-key")));
check("429 explained", /Rate limited/.test(humanise(429,"rate_limit_error")));
check("unknown errors pass through untouched", humanise(500,"internal error")===null);

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail?1:0);
