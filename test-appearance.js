/* Verifies every Visual setting resolves to something the UI can read. */
const fs=require("fs");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

const src=fs.readFileSync("src/appearance.js","utf8");
const css=fs.readFileSync("src/index.css","utf8");
const app=fs.readFileSync("src/App.jsx","utf8");
const md=fs.readFileSync("src/Markdown.jsx","utf8");

console.log("\n1) Every setting maps to a variable or a class");
const MAP={
  chatFont:"--chat-font", chatFontSize:"--chat-font-size", chatLineHeight:"--chat-line-height",
  chatWidth:"--chat-width", codeFontSize:"--code-font-size", density:"--message-gap",
};
for(const [setting,cssVar] of Object.entries(MAP)){
  check(`${setting} -> ${cssVar}`, src.includes(setting) && src.includes(cssVar));
}
check("reduceMotion -> .reduce-motion class", src.includes('classList.toggle("reduce-motion"'));
check("glass -> .no-glass class", src.includes('classList.toggle("no-glass"'));

console.log("\n2) The variables are actually consumed");
check("message width uses --chat-width", app.includes('maxWidth: "var(--chat-width)"'));
check("message font uses --chat-font", app.includes('fontFamily: "var(--chat-font)"'));
check("user bubble uses --chat-font-size", app.includes('fontSize: "var(--chat-font-size)"'));
check("message spacing uses --message-gap", app.includes('margin: "var(--message-gap) 0"'));
check("composer uses the same variables", app.includes('lineHeight: "var(--chat-line-height)"'));
check("code blocks use --code-font-size", md.includes('fontSize: "var(--code-font-size)"'));
check("markdown body uses --chat-font-size", md.includes('fontSize: "var(--chat-font-size)"'));
check("markdown paragraphs use --block-gap", md.includes('margin: "var(--block-gap) 0"'));

console.log("\n3) Settings with no CSS variable are still honoured");
{
  const logos = (app.match(/<AtomLogo/g) || []).length;
  const wired = (app.match(/animated=\{settings\.animatedLogo/g) || []).length;
  check("animatedLogo passed to every AtomLogo", logos > 0 && logos === wired,
    `${wired} of ${logos} wired`);
}
check("showTimestamps gates timestamp rendering", (app.match(/settings\.showTimestamps/g)||[]).length>=2);
check("messages carry a timestamp to show", app.includes("at: Date.now()"));

console.log("\n4) CSS defaults exist so first paint is correct");
for(const v of ["--chat-font-size","--chat-line-height","--chat-width","--code-font-size","--message-gap","--block-gap"]){
  check(`${v} has a default`, new RegExp(`${v}:\\s*[^;]+;`).test(css));
}
check("glass rules exist", css.includes("backdrop-filter"));
check("no-glass disables them", css.includes(".no-glass") && css.includes("backdrop-filter: none"));
check("reduce-motion rules exist", css.includes(".reduce-motion *"));
check("glass never applied to the chat surface", !/\.message-list[^}]*backdrop-filter/.test(css));

console.log("\n5) Applied on settings change, not just theme change");
check("effect depends on settings", /\}, \[theme, preset, settings\]\)/.test(app));
check("applyAppearance called in that effect", app.includes("applyAppearance(settings || {})"));

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail?1:0);
