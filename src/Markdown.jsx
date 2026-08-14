import React from "react";

function inline(str, c, k = "i") {
  const out = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0, m, n = 0;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) out.push(str.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("`")) {
      out.push(<code key={`${k}-${n++}`} style={{ background: c.code, borderRadius: 5, padding: "1px 5px", fontSize: "0.88em", fontFamily: "ui-monospace, Menlo, monospace" }}>{t.slice(1, -1)}</code>);
    } else if (t.startsWith("**")) {
      out.push(<strong key={`${k}-${n++}`} style={{ fontWeight: 650 }}>{t.slice(2, -2)}</strong>);
    } else if (t.startsWith("*")) {
      out.push(<em key={`${k}-${n++}`}>{t.slice(1, -1)}</em>);
    } else {
      const txt = t.slice(1, t.indexOf("]"));
      const url = t.slice(t.indexOf("(") + 1, -1);
      out.push(<a key={`${k}-${n++}`} href={url} target="_blank" rel="noreferrer" style={{ color: c.accent }}>{txt}</a>);
    }
    last = re.lastIndex;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}

export default function Markdown({ text, c }) {
  const nodes = [];
  const parts = String(text).split(/```(\w*)\n?([\s\S]*?)```/g);
  let key = 0;
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 0) {
      const seg = parts[i];
      if (!seg) continue;
      seg.split(/\n{2,}/).forEach((block) => {
        const b = block.trim();
        if (!b) return;
        const lines = b.split("\n");
        if (/^#{1,3}\s/.test(b)) {
          const level = b.match(/^#+/)[0].length;
          const sizes = { 1: 20, 2: 17, 3: 15 };
          nodes.push(<div key={key++} style={{ fontSize: sizes[level], fontWeight: 650, margin: "14px 0 4px" }}>{inline(b.replace(/^#+\s/, ""), c, `h${key}`)}</div>);
        } else if (lines.every((l) => /^\s*[-*]\s/.test(l))) {
          nodes.push(<ul key={key++} style={{ margin: "6px 0", paddingLeft: 20 }}>{lines.map((l, j) => <li key={j} style={{ margin: "3px 0" }}>{inline(l.replace(/^\s*[-*]\s/, ""), c, `u${key}-${j}`)}</li>)}</ul>);
        } else if (lines.every((l) => /^\s*\d+\.\s/.test(l))) {
          nodes.push(<ol key={key++} style={{ margin: "6px 0", paddingLeft: 22 }}>{lines.map((l, j) => <li key={j} style={{ margin: "3px 0" }}>{inline(l.replace(/^\s*\d+\.\s/, ""), c, `o${key}-${j}`)}</li>)}</ol>);
        } else {
          const sub = b.split("\n");
          nodes.push(<p key={key++} style={{ margin: "var(--block-gap) 0", lineHeight: "var(--chat-line-height)" }}>{sub.map((l, j) => <span key={j}>{inline(l, c, `p${key}-${j}`)}{j < sub.length - 1 ? <br /> : null}</span>)}</p>);
        }
      });
    } else if (i % 3 === 2) {
      nodes.push(
        <pre key={key++} style={{ background: c.code, border: `1px solid ${c.border}`, borderRadius: 10, padding: "12px 14px", margin: "10px 0", overflowX: "auto", fontSize: "var(--code-font-size)", lineHeight: 1.5, fontFamily: "ui-monospace, Menlo, monospace" }}>
          <code>{parts[i].replace(/\n$/, "")}</code>
        </pre>
      );
    }
  }
  return <div style={{ fontSize: "var(--chat-font-size)", color: c.ink }}>{nodes}</div>;
}
