/**
 * Diagnostics bundle.
 *
 * One JSON file containing everything needed to debug a problem on someone
 * else's machine: environment, redacted config, plugin state, usage summary
 * and recent logs. Safe to email — secrets are stripped.
 */

const os = require("os");
const logger = require("./logger");
const telemetry = require("./telemetry");

function build({ app, settings, pluginStatus, models, extra = {} }) {
  // Redact first, then re-apply the presence marker — redaction blanks any
  // key-like field, which would otherwise hide whether a key exists at all.
  const redactedSettings = logger.redact({ ...settings, chats: undefined });
  redactedSettings.anthropicApiKey = settings.anthropicApiKey ? "[set]" : "[not set]";

  return {
    generatedAt: new Date().toISOString(),
    app: {
      name: app.getName?.() || "claude-desktop-client",
      version: app.getVersion?.() || "unknown",
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      packaged: app.isPackaged,
    },
    system: {
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cpus: os.cpus()?.length,
      totalMemGb: Number((os.totalmem() / 1e9).toFixed(1)),
      freeMemGb: Number((os.freemem() / 1e9).toFixed(1)),
      uptimeHours: Number((os.uptime() / 3600).toFixed(1)),
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    process: {
      rssMb: Number((process.memoryUsage().rss / 1e6).toFixed(1)),
      uptimeMinutes: Number((process.uptime() / 60).toFixed(1)),
    },
    settings: redactedSettings,
    chatCount: settings.chats?.length || 0,
    plugins: pluginStatus,
    models: (models || []).map((m) => ({ provider: m.provider, id: m.id, available: m.available })),
    usage: telemetry.summary(30),
    logs: {
      ...logger.stats(),
      recent: logger.tail({ limit: 400 }),
    },
    ...extra,
  };
}

module.exports = { build };
