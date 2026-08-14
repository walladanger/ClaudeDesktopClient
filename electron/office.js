/**
 * Office document reader.
 *
 * .xlsx, .docx and .pptx are ZIP archives full of XML. So rather than pulling
 * in a parsing library, we unzip them ourselves (zlib is built in) and read
 * the XML directly. About 200 lines, no dependencies, and it handles the three
 * formats that actually matter.
 */

const zlib = require("zlib");

/* ------------------------------ zip reader ------------------------------- */

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

/**
 * Read a ZIP archive into { filename: Buffer }.
 *
 * Walks the central directory rather than scanning for local headers, because
 * only the central directory is authoritative about what's in the archive.
 */
function readZip(buf) {
  // The end-of-central-directory record sits at the very end, after a comment
  // of unknown length — so scan backwards for its signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid ZIP archive (no end-of-central-directory record).");

  const entryCount = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const files = {};

  for (let n = 0; n < entryCount; n++) {
    if (buf.readUInt32LE(offset) !== CENTRAL) break;

    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString("utf8", offset + 46, offset + 46 + nameLen);

    // The local header repeats the name and has its own extra field, whose
    // length usually differs from the central one — so re-read it here.
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);

    try {
      files[name] = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    } catch {
      // A single unreadable entry shouldn't sink the whole document.
      files[name] = Buffer.alloc(0);
    }

    offset += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}

/* ------------------------------ xml helpers ------------------------------ */

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

function decode(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (m) => ENTITIES[m]);
}

/** All text inside every occurrence of a tag, in document order. */
function textOf(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  let m;
  while ((m = re.exec(xml)) !== null) out.push(decode(m[1]));
  return out;
}

/** Split into the outer XML of each occurrence of a tag. */
function blocksOf(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</${tag}>)`, "g");
  let m;
  while ((m = re.exec(xml)) !== null) out.push(m[0]);
  return out;
}

const attr = (frag, name) => {
  const m = frag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? m[1] : null;
};

/** "BC12" -> 54 (zero-based column index). */
function colIndex(ref) {
  const letters = (ref || "").replace(/[^A-Z]/gi, "").toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/* --------------------------------- xlsx ---------------------------------- */

function xlsxToText(files, { maxRows = 500 } = {}) {
  // Shared strings are stored once and referenced by index. Rich text splits a
  // single string across several <t> runs, so join them.
  const sharedXml = files["xl/sharedStrings.xml"]?.toString("utf8") || "";
  const shared = blocksOf(sharedXml, "si").map((si) => textOf(si, "t").join(""));

  // Sheet names live in the workbook; the files are numbered separately.
  const workbook = files["xl/workbook.xml"]?.toString("utf8") || "";
  const names = blocksOf(workbook, "sheet").map((s) => decode(attr(s, "name") || ""));

  const sheetFiles = Object.keys(files)
    .filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

  const parts = [];

  sheetFiles.forEach((file, i) => {
    const xml = files[file].toString("utf8");
    const rows = blocksOf(xml, "row");
    if (!rows.length) return;

    const table = [];
    for (const row of rows.slice(0, maxRows)) {
      const cells = [];
      for (const cell of blocksOf(row, "c")) {
        const idx = colIndex(attr(cell, "r"));
        const type = attr(cell, "t");
        let value = "";

        if (type === "s") {
          const n = Number(textOf(cell, "v")[0]);
          value = shared[n] ?? "";
        } else if (type === "inlineStr") {
          value = textOf(cell, "t").join("");
        } else {
          value = textOf(cell, "v")[0] ?? "";
        }

        if (idx >= 0) cells[idx] = value;
      }
      // Preserve column alignment: empty cells are omitted from the XML.
      for (let k = 0; k < cells.length; k++) if (cells[k] === undefined) cells[k] = "";
      table.push(cells);
    }

    const width = Math.max(0, ...table.map((r) => r.length));
    const csv = table
      .map((r) => Array.from({ length: width }, (_, k) => csvCell(r[k] ?? "")).join(","))
      .join("\n");

    const name = names[i] || `Sheet${i + 1}`;
    const truncated = rows.length > maxRows ? `\n[…${rows.length - maxRows} more rows]` : "";
    parts.push(`## Sheet: ${name}  (${rows.length} rows × ${width} columns)\n\n${csv}${truncated}`);
  });

  return parts.length ? parts.join("\n\n") : "[No sheet data found in this workbook.]";
}

function csvCell(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* --------------------------------- docx ---------------------------------- */

function docxToText(files, { maxParagraphs = 2000 } = {}) {
  const xml = files["word/document.xml"]?.toString("utf8") || "";
  if (!xml) return "[No document body found.]";

  const paras = blocksOf(xml, "w:p");
  const lines = [];

  for (const p of paras.slice(0, maxParagraphs)) {
    const text = textOf(p, "w:t").join("");
    const style = (p.match(/w:val="([^"]*)"/) || [])[1] || "";

    if (!text.trim()) { lines.push(""); continue; }

    if (/^Heading(\d)/i.test(style)) {
      const level = Number(style.match(/Heading(\d)/i)[1]) || 1;
      lines.push(`${"#".repeat(Math.min(level, 6))} ${text}`);
    } else if (/ListParagraph/i.test(style)) {
      lines.push(`- ${text}`);
    } else {
      lines.push(text);
    }
  }

  // Tables are separate from paragraphs; append them as markdown.
  const tables = blocksOf(xml, "w:tbl");
  tables.forEach((tbl, i) => {
    const rows = blocksOf(tbl, "w:tr").map((tr) =>
      blocksOf(tr, "w:tc").map((tc) => textOf(tc, "w:t").join("").replace(/\|/g, "\\|"))
    );
    if (!rows.length) return;
    lines.push("", `**Table ${i + 1}**`, "");
    lines.push(`| ${rows[0].join(" | ")} |`);
    lines.push(`| ${rows[0].map(() => "---").join(" | ")} |`);
    for (const r of rows.slice(1)) lines.push(`| ${r.join(" | ")} |`);
  });

  const body = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const more = paras.length > maxParagraphs ? `\n\n[…${paras.length - maxParagraphs} more paragraphs]` : "";
  return (body || "[Document is empty.]") + more;
}

/* --------------------------------- pptx ---------------------------------- */

function pptxToText(files) {
  const slides = Object.keys(files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

  if (!slides.length) return "[No slides found.]";

  const notesFor = (n) => {
    const key = `ppt/notesSlides/notesSlide${n}.xml`;
    if (!files[key]) return "";
    const t = textOf(files[key].toString("utf8"), "a:t").join(" ").trim();
    return t ? `\n_Speaker notes:_ ${t}` : "";
  };

  return slides.map((file, i) => {
    const xml = files[file].toString("utf8");
    // Each shape's text sits in its own <a:t> runs; group by paragraph.
    const lines = blocksOf(xml, "a:p")
      .map((p) => textOf(p, "a:t").join("").trim())
      .filter(Boolean);
    const n = Number(file.match(/\d+/)[0]);
    return `## Slide ${i + 1}\n\n${lines.length ? lines.map((l) => `- ${l}`).join("\n") : "_(no text)_"}${notesFor(n)}`;
  }).join("\n\n");
}

/* -------------------------------- entry ---------------------------------- */

/**
 * Extract readable text from an Office file.
 * @returns {{ok:boolean, text?:string, kind?:string, error?:string}}
 */
function extract(buffer, ext) {
  const e = String(ext || "").toLowerCase().replace(/^\./, "");
  try {
    const files = readZip(buffer);

    if (["xlsx", "xlsm", "xltx"].includes(e)) return { ok: true, kind: "spreadsheet", text: xlsxToText(files) };
    if (["docx", "docm", "dotx"].includes(e)) return { ok: true, kind: "document", text: docxToText(files) };
    if (["pptx", "pptm", "potx"].includes(e)) return { ok: true, kind: "presentation", text: pptxToText(files) };

    return { ok: false, error: `No reader for .${e}` };
  } catch (err) {
    // The legacy binary formats aren't ZIP at all, so say so usefully.
    if (["xls", "doc", "ppt"].includes(e)) {
      return { ok: false, error: `.${e} is the old binary format, which this reader can't open. Re-save it as .${e}x and try again.` };
    }
    return { ok: false, error: err.message };
  }
}

const SUPPORTED = ["xlsx", "xlsm", "xltx", "docx", "docm", "dotx", "pptx", "pptm", "potx"];

module.exports = { extract, readZip, xlsxToText, docxToText, pptxToText, colIndex, decode, SUPPORTED };
