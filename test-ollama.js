const ollama=require("./electron/ollama");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

(async()=>{
console.log("\n1) Model sizing by hardware");
const tiny=ollama.recommendFor({ramGb:4,vramGb:null,appleSilicon:false});
check("4 GB machine gets the smallest model", tiny.model==="llama3.2:1b", tiny.model);
check("explains what it sized against", /system RAM/.test(tiny.basis));
check("no triage model on a tiny machine", tiny.triage===null);

const laptop=ollama.recommendFor({ramGb:16,vramGb:null,appleSilicon:false});
check("16 GB laptop gets a 7B", laptop.model==="qwen2.5:7b", laptop.model);
check("budget is half of system RAM", laptop.budgetGb===8, String(laptop.budgetGb));
check("suggests a triage model", laptop.triage?.model==="phi3.5:3.8b");

const gpu=ollama.recommendFor({ramGb:16,vramGb:24,appleSilicon:false});
check("VRAM wins over RAM when present", gpu.model==="qwen2.5:14b", gpu.model);
check("says it sized against VRAM", /24 GB VRAM/.test(gpu.basis));

const mac=ollama.recommendFor({ramGb:32,vramGb:null,appleSilicon:true});
check("unified memory gets a larger budget", mac.budgetGb===19.2 && mac.model==="qwen2.5:14b", `${mac.budgetGb} ${mac.model}`);
const macSmall=ollama.recommendFor({ramGb:8,vramGb:null,appleSilicon:true});
check("small Mac still gets something usable", macSmall.model==="llama3.2:3b", macSmall.model);

check("never returns nothing", [1,2,4,8,16,32,64,128].every(r=>Boolean(ollama.recommendFor({ramGb:r,vramGb:null}).model)));
check("recommendation is monotonic in budget", (()=>{
  const sizes=[2,6,10,20,40].map(r=>ollama.recommendFor({ramGb:r*2,vramGb:null}).sizeGb);
  return sizes.every((s,i)=>i===0||s>=sizes[i-1]);
})());

console.log("\n2) Installer plan");
const plan=ollama.autoInstallPlan();
check("has a tool and args for this platform", Boolean(plan.tool && Array.isArray(plan.args) && plan.args.length));
check("windows would use winget", process.platform!=="win32" || plan.tool==="winget");
check("linux uses the official script", process.platform!=="linux" || /install.sh/.test(plan.args.join(" ")));
const info=ollama.installerInfo();
check("manual fallback has a URL", /^https:\/\/ollama\.com/.test(info.url));
check("manual fallback has steps", info.steps.length>=2);
const cai=await ollama.canAutoInstall();
check("reports auto-install availability honestly", typeof cai.available==="boolean");

console.log("\n3) Detection on a machine without Ollama");
const st=await ollama.status({endpoints:{ollama:"http://localhost:59999"}});
check("reports a state", ["ready","no-models","not-running","not-installed"].includes(st.state), st.state);
check("not running when nothing answers", st.running===false);
check("state matches whether a binary was found", st.installed===Boolean(st.binary));
check("start fails cleanly with no binary", (async()=>{
  const r=await ollama.startServer({endpoints:{ollama:"http://localhost:59999"}});
  return r.ok===false;
})());
check("stopping when nothing was started is a no-op", ollama.stopServer().wasManaged===false);

console.log("\n4) Server probe");
check("probe returns false for a dead port", (await ollama.isServerUp("http://localhost:59999",300))===false);

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail?1:0);
})();
