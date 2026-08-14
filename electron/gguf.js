/**
 * Local GGUF import.
 *
 * Models downloaded from HuggingFace are just .gguf files on disk — nothing
 * knows about them until they're registered with a runner. This scans a folder
 * the user nominates and imports models into Ollama by generating a Modelfile,
 * which makes them appear everywhere in the app like any other model.
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

/** Human-readable size — "0.00 GB" is useless for anything under a gigabyte. */
function sizeLabel(bytes) {
  if (!bytes) return "unknown size";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}

/** Quantisation label, inferred from the conventional filename suffix. */
function quantOf(filename) {
  const m = filename.match(/\b(IQ\d[A-Z_]*|Q\d_[A-Z0-9_]+|Q\d|F16|F32|BF16)\b/i);
  return m ? m[1].toUpperCase() : null;
}

/** Split archives are named like model-00001-of-00003.gguf. */
function splitInfo(filename) {
  const m = filename.match(/-(\d{5})-of-(\d{5})\.gguf$/i);
  if (!m) return null;
  return { part: Number(m[1]), total: Number(m[2]), isFirst: Number(m[1]) === 1 };
}

/** Ollama model names are restrictive; derive a legal one from the filename. */
function suggestName(filename) {
  let base = filename.replace(/\.gguf$/i, "").replace(/-\d{5}-of-\d{5}$/i, "");
  base = base.toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  const quant = quantOf(filename);
  if (quant) {
    const withoutQuant = base.replace(new RegExp(`[-.]?${quant.toLowerCase()}`, "i"), "").replace(/-+$/, "");
    return `${withoutQuant || "model"}:${quant.toLowerCase()}`;
  }
  return base || "imported-model";
}

/**
 * Find .gguf files in a folder.
 * @returns {{ok, error?, models:[{path,file,name,sizeGb,quant,split,importable,reason}]}}
 */
function scan(dir, { depth = 2 } = {}) {
  if (!dir) return { ok: false, error: "No folder selected.", models: [] };
  if (!fs.existsSync(dir)) return { ok: false, error: `Folder not found: ${dir}`, models: [] };

  const found = [];
  const visit = (d, level) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (level < depth && !e.name.startsWith(".")) visit(p, level + 1);
      } else if (/\.gguf$/i.test(e.name)) {
        let size = 0;
        try { size = fs.statSync(p).size; } catch { /* unreadable */ }
        const split = splitInfo(e.name);
        found.push({
          path: p,
          file: e.name,
          folder: path.dirname(p),
          size,
          sizeGb: Number((size / 1e9).toFixed(2)),
          sizeLabel: sizeLabel(size),
          quant: quantOf(e.name),
          split,
          name: suggestName(e.name),
          // Ollama reads a split set from its first part; later parts are not
          // importable on their own.
          importable: !split || split.isFirst,
          reason: split && !split.isFirst
            ? `Part ${split.part} of ${split.total} — import part 1 instead, it pulls in the rest`
            : null,
        });
      }
    }
  };
  visit(dir, 0);

  found.sort((a, b) => a.file.localeCompare(b.file));
  log.info("gguf.scanned", { dir, count: found.length });
  return { ok: true, models: found };
}

/** Build the Modelfile that registers a GGUF with Ollama. */
function modelfileFor(ggufPath, { contextLength, system, template } = {}) {
  const lines = [`FROM "${ggufPath}"`];
  if (contextLength) lines.push(`PARAMETER num_ctx ${Number(contextLength)}`);
  if (template) lines.push(`TEMPLATE """${template}"""`);
  if (system) lines.push(`SYSTEM """${system}"""`);
  return lines.join("\n") + "\n";
}

const NAME_RE = /^[a-z0-9][a-z0-9._-]*(:[a-z0-9._-]+)?$/;

/**
 * Register a GGUF with Ollama. Streams `ollama create` output as progress.
 */
async function importModel({ ggufPath, name, contextLength, system, ollamaBinary, onOutput }) {
  if (!ggufPath || !fs.existsSync(ggufPath)) {
    return { ok: false, error: `File not found: ${ggufPath}` };
  }
  if (!name || !NAME_RE.test(name)) {
    return { ok: false, error: "Name must be lowercase letters, digits, dots, dashes or underscores, optionally with a :tag." };
  }
  const binary = ollamaBinary || "ollama";

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdc-gguf-"));
  const modelfile = path.join(dir, "Modelfile");
  fs.writeFileSync(modelfile, modelfileFor(ggufPath, { contextLength, system }));

  log.info("gguf.importStart", { name, ggufPath, contextLength });

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(binary, ["create", name, "-f", modelfile], { windowsHide: true });
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      return resolve({ ok: false, error: `Could not run Ollama: ${e.message}` });
    }

    let tail = "";
    const push = (d) => {
      const text = d.toString();
      tail = (tail + text).slice(-4000);
      onOutput?.(text);
    };
    child.stdout?.on("data", push);
    child.stderr?.on("data", push);

    child.on("error", (e) => {
      fs.rmSync(dir, { recursive: true, force: true });
      log.error("gguf.importFailed", { name, error: e.message });
      resolve({ ok: false, error: e.message });
    });

    child.on("close", (code) => {
      fs.rmSync(dir, { recursive: true, force: true });
      if (code === 0) {
        log.info("gguf.importDone", { name });
        return resolve({ ok: true, name });
      }
      log.error("gguf.importFailed", { name, code, output: tail.slice(-500) });
      resolve({
        ok: false,
        code,
        error: friendlyImportError(tail) || `Ollama exited with code ${code}.`,
        output: tail.slice(-1500),
      });
    });
  });
}

/** Turn ollama's stderr into something the user can act on. */
function friendlyImportError(output = "") {
  const o = String(output);
  if (/connection refused|could not connect/i.test(o)) {
    return "Ollama isn't running. Start it from the setup screen, then try again.";
  }
  if (/no such file|cannot find/i.test(o)) {
    return "Ollama couldn't read that file. If it's on an external or network drive, copy it to a local folder first.";
  }
  if (/invalid model name/i.test(o)) {
    return "Ollama rejected that name. Use lowercase letters, digits, dashes and an optional :tag.";
  }
  if (/unsupported architecture|unknown model architecture/i.test(o)) {
    return "Ollama doesn't support this model's architecture. It may be too new, or not a text-generation model.";
  }
  if (/no space left/i.test(o)) {
    return "Not enough disk space. Importing copies the weights into Ollama's store.";
  }
  return null;
}

module.exports = { scan, importModel, modelfileFor, suggestName, quantOf, splitInfo, sizeLabel, friendlyImportError, setLogger };
