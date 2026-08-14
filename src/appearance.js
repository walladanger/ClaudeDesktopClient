/**
 * Appearance settings -> CSS variables.
 *
 * Every one of these controls existed in Settings and did nothing: the value
 * was saved to disk and never read by the app. Pushing them onto <html> as
 * custom properties means each surface reads one variable instead of having
 * settings prop-drilled through it — the same approach the colour presets
 * already use, so the two systems compose rather than fight.
 */

const FONTS = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", Cambria, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  inter: '"Segoe UI", system-ui, -apple-system, sans-serif',
};

const WIDTHS = { narrow: "620px", comfortable: "720px", wide: "900px", full: "100%" };

/** Density scales the gaps, not the text — text size is its own control. */
const DENSITY = {
  compact: { messageGap: "10px", blockGap: "5px", controlPad: "6px" },
  normal: { messageGap: "18px", blockGap: "8px", controlPad: "9px" },
  relaxed: { messageGap: "28px", blockGap: "12px", controlPad: "12px" },
};

export function applyAppearance(settings = {}) {
  const root = document.documentElement;
  const set = (k, v) => root.style.setProperty(k, v);

  set("--chat-font", FONTS[settings.chatFont] || FONTS.system);
  set("--chat-font-size", `${settings.chatFontSize || 15}px`);
  set("--chat-line-height", String(settings.chatLineHeight || 1.62));
  set("--chat-width", WIDTHS[settings.chatWidth] || WIDTHS.comfortable);
  set("--code-font-size", `${settings.codeFontSize || 13}px`);

  const d = DENSITY[settings.density] || DENSITY.normal;
  set("--message-gap", d.messageGap);
  set("--block-gap", d.blockGap);
  set("--control-pad", d.controlPad);

  // Class toggles rather than variables: these gate whole rule blocks in
  // index.css, which is cheaper than re-deriving styles per element.
  root.classList.toggle("reduce-motion", Boolean(settings.reduceMotion));
  root.classList.toggle("no-glass", settings.glass === false);

  return {
    animatedLogo: settings.animatedLogo !== false,
    showTimestamps: Boolean(settings.showTimestamps),
  };
}

export { FONTS, WIDTHS, DENSITY };
