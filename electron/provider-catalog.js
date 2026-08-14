/**
 * Provider catalog.
 *
 * Almost every inference server speaks the OpenAI chat-completions protocol,
 * so supporting a new one is mostly a base URL plus whether it needs a key.
 * Ollama and Anthropic are the two that use their own protocols.
 *
 * kind:  "openai" | "ollama" | "anthropic"
 * local: runs on the user's machine (no key, discovered by probing)
 */

const PROVIDERS = [
  /* ---------------------------- local runners ---------------------------- */
  {
    id: "ollama",
    name: "Ollama",
    kind: "ollama",
    local: true,
    defaultBaseUrl: "http://localhost:11434",
    needsKey: false,
    blurb: "The default local runner. Manages model downloads itself.",
    site: "https://ollama.com",
    enabledByDefault: true,
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:1234/v1",
    needsKey: false,
    blurb: "Desktop app with a built-in model browser and local server.",
    site: "https://lmstudio.ai",
    hint: "Start the server on LM Studio's Developer tab and load a model.",
    enabledByDefault: true,
  },
  {
    id: "lemonade",
    name: "Lemonade",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:8000/api/v1",
    needsKey: false,
    blurb: "AMD's local server, with NPU and iGPU acceleration on Ryzen AI.",
    site: "https://lemonade-server.ai",
    hint: "Run `lemonade-server serve`. If your build serves a different path, edit the URL.",
  },
  {
    id: "llamacpp",
    name: "llama.cpp server",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:8080/v1",
    needsKey: false,
    blurb: "The reference GGUF server. Fastest route for a raw .gguf file.",
    site: "https://github.com/ggml-org/llama.cpp",
    hint: "Run `llama-server -m model.gguf --port 8080`.",
  },
  {
    id: "jan",
    name: "Jan",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:1337/v1",
    needsKey: false,
    blurb: "Open-source local desktop app with an OpenAI-compatible server.",
    site: "https://jan.ai",
  },
  {
    id: "localai",
    name: "LocalAI",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:8080/v1",
    needsKey: false,
    blurb: "Self-hosted drop-in OpenAI replacement. Also does images and audio.",
    site: "https://localai.io",
  },
  {
    id: "vllm",
    name: "vLLM",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:8000/v1",
    needsKey: false,
    blurb: "High-throughput GPU server. Best choice for serving many requests.",
    site: "https://docs.vllm.ai",
  },
  {
    id: "koboldcpp",
    name: "KoboldCpp",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:5001/v1",
    needsKey: false,
    blurb: "Single-binary GGUF runner, popular for creative writing.",
    site: "https://github.com/LostRuins/koboldcpp",
  },
  {
    id: "textgen",
    name: "Text generation WebUI",
    kind: "openai",
    local: true,
    defaultBaseUrl: "http://localhost:5000/v1",
    needsKey: false,
    blurb: "oobabooga. Broad loader support for exotic quantisations.",
    site: "https://github.com/oobabooga/text-generation-webui",
    hint: "Launch with --api to expose the OpenAI-compatible endpoint.",
  },

  /* ------------------------------- cloud -------------------------------- */
  {
    id: "anthropic",
    name: "Anthropic",
    kind: "anthropic",
    local: false,
    defaultBaseUrl: "https://api.anthropic.com",
    needsKey: true,
    blurb: "Claude models, direct from Anthropic.",
    site: "https://console.anthropic.com",
    enabledByDefault: true,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    needsKey: true,
    blurb: "One key, hundreds of models across most major providers.",
    site: "https://openrouter.ai/keys",
  },
  {
    id: "groq",
    name: "Groq",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    needsKey: true,
    blurb: "Very fast inference on open-weight models.",
    site: "https://console.groq.com/keys",
  },
  {
    id: "together",
    name: "Together AI",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.together.xyz/v1",
    needsKey: true,
    blurb: "Wide catalog of open models, hosted.",
    site: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    needsKey: true,
    blurb: "DeepSeek's own API. Strong reasoning models, low cost.",
    site: "https://platform.deepseek.com",
  },
  {
    id: "mistral",
    name: "Mistral",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.mistral.ai/v1",
    needsKey: true,
    blurb: "Mistral's hosted API.",
    site: "https://console.mistral.ai",
  },
  {
    id: "xai",
    name: "xAI",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.x.ai/v1",
    needsKey: true,
    blurb: "Grok models.",
    site: "https://console.x.ai",
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "openai",
    local: false,
    defaultBaseUrl: "https://api.openai.com/v1",
    needsKey: true,
    blurb: "GPT models, direct from OpenAI.",
    site: "https://platform.openai.com/api-keys",
  },
];

const byId = (id) => PROVIDERS.find((p) => p.id === id) || null;

/** Settings shape for a provider the user hasn't configured yet. */
function defaultConfig(preset) {
  return {
    id: preset.id,
    baseUrl: preset.defaultBaseUrl,
    apiKey: "",
    enabled: Boolean(preset.enabledByDefault),
  };
}

/** The list every install starts with. */
function defaultProviders() {
  return PROVIDERS.filter((p) => p.enabledByDefault).map(defaultConfig);
}

/**
 * Merge saved config with the catalog, so a preset gaining a new field or a
 * user adding a custom endpoint both resolve to one consistent list.
 */
function resolve(saved = []) {
  const out = [];
  for (const cfg of saved) {
    const preset = byId(cfg.id);
    if (preset) {
      out.push({ ...preset, ...cfg, custom: false });
    } else {
      // A user-defined endpoint: keep it, fill in sane metadata.
      out.push({
        id: cfg.id,
        name: cfg.name || cfg.id,
        kind: cfg.kind || "openai",
        local: /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(cfg.baseUrl || ""),
        needsKey: Boolean(cfg.apiKey) || !/localhost|127\.0\.0\.1/.test(cfg.baseUrl || ""),
        blurb: cfg.blurb || "Custom endpoint",
        ...cfg,
        custom: true,
      });
    }
  }
  // Presets the user has never touched, so the UI can offer them.
  for (const preset of PROVIDERS) {
    if (!out.some((p) => p.id === preset.id)) {
      out.push({ ...preset, ...defaultConfig(preset), enabled: false, custom: false });
    }
  }
  return out;
}

module.exports = { PROVIDERS, byId, defaultProviders, defaultConfig, resolve };
