const fs=require("fs"),path=require("path"),os=require("os");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"cdclog-"));
const logger=require("./electron/logger");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

const boot=logger.scoped("boot");

console.log("\n1) Logging BEFORE init (the startup-crash case)");
boot.info("boot.begin",{electron:"33.2.0"});
boot.error("boot.moduleFailed",{module:"./store",error:"Cannot find module"});
check("does not throw when logging before init", true);

logger.init({userDataPath:tmp,level:"debug"});
const logsDir=path.join(tmp,"logs");
const jsonl=fs.readdirSync(logsDir).filter(f=>f.endsWith(".jsonl"))[0];
const raw=fs.readFileSync(path.join(logsDir,jsonl),"utf8");
check("pre-init records survive to disk", raw.includes("boot.begin") && raw.includes("boot.moduleFailed"), "buffered records lost");
check("reports that it flushed them", raw.includes("flushedPreInitRecords"));

console.log("\n2) Readable session log");
const plain=path.join(logsDir,"session-latest.log");
check("session log created", fs.existsSync(plain));
const log=logger.scoped("main");
log.info("window.loaded",{ms:412});
log.error("window.loadFailed",{errorCode:-6,errorDescription:"ERR_FILE_NOT_FOUND"});
const text=fs.readFileSync(plain,"utf8");
check("has a session header", /ClaudeDesktopClient v.* — session log/.test(text), text.slice(0, 60));
check("falls back to '?' rather than showing 'undefined' when no version given", text.includes("v?"));
check("human readable, not JSON", /INFO {2}main {6}window\.loaded/.test(text), JSON.stringify(text.split("\n").slice(-3)));
check("includes the detail fields", /errorDescription=ERR_FILE_NOT_FOUND/.test(text));
check("exposes its path", logger.sessionLogPath()===plain);

console.log("\n3) Both formats stay in sync");
const jsonLines=fs.readFileSync(path.join(logsDir,jsonl),"utf8").trim().split("\n");
const plainLines=text.trim().split("\n").filter(l=>/^\d{2}:\d{2}/.test(l));
check("same number of records in each", jsonLines.length===plainLines.length, `${jsonLines.length} vs ${plainLines.length}`);
check("jsonl still machine-parseable", jsonLines.every(l=>{try{JSON.parse(l);return true}catch{return false}}));

console.log("\n4) Redaction still applies to both");
log.info("settings.changed",{anthropicApiKey:"sk-ant-LEAKME123456789"});
const t2=fs.readFileSync(plain,"utf8"), j2=fs.readFileSync(path.join(logsDir,jsonl),"utf8");
check("secret redacted in session log", !t2.includes("LEAKME") && t2.includes("[redacted]"));
check("secret redacted in jsonl", !j2.includes("LEAKME"));

console.log("\n5) New session overwrites the readable log only");
const before=fs.readFileSync(path.join(logsDir,jsonl),"utf8").length;
logger.init({userDataPath:tmp,level:"info"});
check("session log reset for the new run", fs.readFileSync(plain,"utf8").split("\n").length<5);
check("historical jsonl preserved", fs.readFileSync(path.join(logsDir,jsonl),"utf8").length>=before);

console.log("\n6) Version actually reaches the log files, not just a fallback");
const tmp2=fs.mkdtempSync(path.join(os.tmpdir(),"logv-"));
logger.init({userDataPath:tmp2,level:"info",appVersion:"9.9.9"});
logger.scoped("test").info("probe", {}); // JSONL file is created lazily on first write, not by init()
const dir2=path.join(tmp2,"logs");
const plain2=fs.readFileSync(path.join(dir2,"session-latest.log"),"utf8");
check("real version appears in the session header", plain2.startsWith("ClaudeDesktopClient v9.9.9"), plain2.slice(0,40));
const jsonlName2=fs.readdirSync(dir2).find(f=>f.endsWith(".jsonl"));
check("jsonl file exists after a write", Boolean(jsonlName2), "readdir: "+fs.readdirSync(dir2).join(","));
check("real version appears in the rotating filename", jsonlName2 && jsonlName2.includes("-v9.9.9"), jsonlName2);
fs.rmSync(tmp2,{recursive:true,force:true});


console.log("\n7) Logs go where they are configured to go");
// Warwick keeps every app's logs in D:\DEBUGGING LOGS\<AppName>\ so they are
// not scattered across a dozen folders all called "logs". The point of the
// setting is that it is honoured; the point of the fallback is that a missing
// drive must not stop the app logging at all.
const tmp3=fs.mkdtempSync(path.join(os.tmpdir(),"logdir-"));
const custom=path.join(tmp3,"DEBUGGING LOGS","ClaudeDesktopClient");
logger.init({userDataPath:tmp3,level:"info",appVersion:"1.3.8",logDir:custom});
logger.scoped("test").info("probe",{});
check("writes to the configured directory", logger.logDir()===custom, logger.logDir());
check("session log is there, not in userData", fs.existsSync(path.join(custom,"session-latest.log")));
check("userData/logs was not used", !fs.existsSync(path.join(tmp3,"logs","session-latest.log")));

// A path that cannot be created - a file where the directory should be.
const blocked=path.join(tmp3,"blocked");
fs.writeFileSync(blocked,"not a directory");
logger.init({userDataPath:tmp3,level:"info",appVersion:"1.3.8",logDir:path.join(blocked,"nested")});
check("an unusable logDir falls back to userData/logs rather than failing",
  logger.logDir()===path.join(tmp3,"logs"), logger.logDir());
logger.scoped("test").info("after-fallback",{});
check("still logging after the fallback",
  fs.readFileSync(path.join(tmp3,"logs","session-latest.log"),"utf8").includes("after-fallback"));
fs.rmSync(tmp3,{recursive:true,force:true});

console.log("\n8) A startup that dies before init() still leaves a trail");
// The buffer is memory. If the process dies before init() the buffer dies with
// it, and a startup crash is exactly the crash worth having a log of - so
// pre-init records are also written straight to a boot file in tmp.
const bootGlob=()=>fs.readdirSync(os.tmpdir()).filter(f=>/^claudedesktopclient-boot-\d+\.log$/.test(f));
const beforeBoot=bootGlob().length;
delete require.cache[require.resolve("./electron/logger.js")];
const fresh=require("./electron/logger.js");
fresh.scoped("boot").error("crashedBeforeInit",{why:"module load failed"});
const created=bootGlob();
check("a boot file appears before init() is ever called", created.length>beforeBoot, `${beforeBoot} -> ${created.length}`);
const bootPath=path.join(os.tmpdir(),created[created.length-1]);
check("it contains the record, not just a header",
  fs.readFileSync(bootPath,"utf8").includes("crashedBeforeInit"));
const tmp4=fs.mkdtempSync(path.join(os.tmpdir(),"boot-"));
fresh.init({userDataPath:tmp4,level:"info",appVersion:"1.3.8"});
check("a completed startup removes it, so a leftover file means a real failure",
  !fs.existsSync(bootPath));
check("and the record was carried into the real log",
  fs.readFileSync(path.join(tmp4,"logs","session-latest.log"),"utf8").includes("crashedBeforeInit"));
fs.rmSync(tmp4,{recursive:true,force:true});

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp,{recursive:true,force:true});
process.exit(fail?1:0);
