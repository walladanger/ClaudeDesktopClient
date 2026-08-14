/**
 * Colour scheme presets.
 *
 * Each preset supplies both a light and a dark variant. They're applied by
 * writing CSS custom properties onto <html> at runtime, so every shadcn
 * component re-themes instantly without a reload — the components only ever
 * reference the variables, never a literal colour.
 */

export const PRESETS = {
  ember: {
    name: "Ember",
    blurb: "Warm paper and ink with a burnt-sienna accent. The house style.",
    swatch: ["#FAF8F4", "#B0472B", "#262320"],
    light: {
      background: "#FAF8F4", foreground: "#262320", card: "#FBFAF7", popover: "#FBFAF7",
      primary: "#B0472B", primaryForeground: "#FFFFFF",
      secondary: "#F0EDE6", muted: "#F0EDE6", mutedForeground: "#78736B",
      accent: "#EBE7DE", border: "#E1DCD1", input: "#E1DCD1", ring: "#B0472B",
      sidebar: "#F0EDE6", faint: "#A7A196", code: "#F3EFE7",
      destructive: "#8A3417", success: "#3C6B39", warning: "#B8862B",
    },
    dark: {
      background: "#1B1917", foreground: "#ECE7DF", card: "#242019", popover: "#242019",
      primary: "#C86A4A", primaryForeground: "#FFFFFF",
      secondary: "#211E1B", muted: "#211E1B", mutedForeground: "#A29A8E",
      accent: "#2C2825", border: "#35302B", input: "#35302B", ring: "#C86A4A",
      sidebar: "#211E1B", faint: "#6E665C", code: "#26221E",
      destructive: "#E9A183", success: "#8FBF88", warning: "#D2A44E",
    },
  },

  graphite: {
    name: "Graphite",
    blurb: "Near-neutral greys with a cool steel accent. Quiet and precise.",
    swatch: ["#F7F7F8", "#5B7C99", "#1A1A1C"],
    light: {
      background: "#F7F7F8", foreground: "#1F1F22", card: "#FFFFFF", popover: "#FFFFFF",
      primary: "#41627D", primaryForeground: "#FFFFFF",
      secondary: "#EDEDEF", muted: "#EDEDEF", mutedForeground: "#6E6E76",
      accent: "#E4E4E8", border: "#DDDDE2", input: "#DDDDE2", ring: "#41627D",
      sidebar: "#EDEDEF", faint: "#9B9BA3", code: "#F0F0F3",
      destructive: "#9B2C2C", success: "#2F6B4F", warning: "#946A1F",
    },
    dark: {
      background: "#131316", foreground: "#E8E8EC", card: "#1B1B1F", popover: "#1B1B1F",
      primary: "#7FA6C7", primaryForeground: "#0E0E10",
      secondary: "#1A1A1E", muted: "#1A1A1E", mutedForeground: "#9C9CA6",
      accent: "#25252A", border: "#2C2C33", input: "#2C2C33", ring: "#7FA6C7",
      sidebar: "#161619", faint: "#61616B", code: "#1E1E23",
      destructive: "#E58C8C", success: "#7FC29B", warning: "#D9B06A",
    },
  },

  nocturne: {
    name: "Nocturne",
    blurb: "Deep blue-black with an electric indigo accent. Low light, long sessions.",
    swatch: ["#F5F6FA", "#5B5BD6", "#0F1020"],
    light: {
      background: "#F6F7FB", foreground: "#1A1B2E", card: "#FFFFFF", popover: "#FFFFFF",
      primary: "#4B4BC4", primaryForeground: "#FFFFFF",
      secondary: "#ECEDF6", muted: "#ECEDF6", mutedForeground: "#63658A",
      accent: "#E2E4F2", border: "#DADCEC", input: "#DADCEC", ring: "#4B4BC4",
      sidebar: "#ECEDF6", faint: "#9698B8", code: "#EFF0F8",
      destructive: "#A32C4E", success: "#2C6B58", warning: "#8C6A20",
    },
    dark: {
      background: "#0E0F1C", foreground: "#E4E5F2", card: "#161829", popover: "#161829",
      primary: "#7B7BEE", primaryForeground: "#0B0C16",
      secondary: "#151626", muted: "#151626", mutedForeground: "#9294BC",
      accent: "#1E2036", border: "#272941", input: "#272941", ring: "#7B7BEE",
      sidebar: "#12131F", faint: "#5B5D82", code: "#181A2C",
      destructive: "#EE8FA8", success: "#7FCBB0", warning: "#D9B569",
    },
  },

  moss: {
    name: "Moss",
    blurb: "Muted greens on warm stone. Easy on the eyes for long reading.",
    swatch: ["#F6F7F2", "#4A7C59", "#1C201A"],
    light: {
      background: "#F7F8F3", foreground: "#1F2320", card: "#FCFDF9", popover: "#FCFDF9",
      primary: "#3F6B4C", primaryForeground: "#FFFFFF",
      secondary: "#ECEFE5", muted: "#ECEFE5", mutedForeground: "#6B7268",
      accent: "#E3E7DA", border: "#DCE0D2", input: "#DCE0D2", ring: "#3F6B4C",
      sidebar: "#ECEFE5", faint: "#9AA294", code: "#F0F2EA",
      destructive: "#8C3520", success: "#3F6B4C", warning: "#8E7220",
    },
    dark: {
      background: "#14170F", foreground: "#E6EADF", card: "#1B1F16", popover: "#1B1F16",
      primary: "#7FB68C", primaryForeground: "#10130C",
      secondary: "#191D13", muted: "#191D13", mutedForeground: "#96A08F",
      accent: "#232819", border: "#2C321F", input: "#2C321F", ring: "#7FB68C",
      sidebar: "#171A11", faint: "#5F6857", code: "#1C2117",
      destructive: "#E4977C", success: "#8FCB9B", warning: "#CFB166",
    },
  },

  mono: {
    name: "Mono",
    blurb: "Pure greyscale, no hue at all. Maximum focus on content.",
    swatch: ["#FFFFFF", "#4A4A4A", "#111111"],
    light: {
      background: "#FBFBFB", foreground: "#141414", card: "#FFFFFF", popover: "#FFFFFF",
      primary: "#2E2E2E", primaryForeground: "#FFFFFF",
      secondary: "#F0F0F0", muted: "#F0F0F0", mutedForeground: "#6B6B6B",
      accent: "#E6E6E6", border: "#DEDEDE", input: "#DEDEDE", ring: "#2E2E2E",
      sidebar: "#F2F2F2", faint: "#9A9A9A", code: "#F4F4F4",
      destructive: "#7A2E2E", success: "#3A5F3A", warning: "#7A6320",
    },
    dark: {
      background: "#0F0F0F", foreground: "#EDEDED", card: "#181818", popover: "#181818",
      primary: "#D6D6D6", primaryForeground: "#111111",
      secondary: "#161616", muted: "#161616", mutedForeground: "#A0A0A0",
      accent: "#222222", border: "#2A2A2A", input: "#2A2A2A", ring: "#D6D6D6",
      sidebar: "#131313", faint: "#5E5E5E", code: "#1A1A1A",
      destructive: "#E09A9A", success: "#93C193", warning: "#D2BB78",
    },
  },

  amethyst: {
    name: "Amethyst",
    blurb: "Charcoal with a violet accent. Closest to the mark's own glow.",
    swatch: ["#F8F6FA", "#7C4DBE", "#17131C"],
    light: {
      background: "#F9F7FB", foreground: "#221D28", card: "#FFFFFF", popover: "#FFFFFF",
      primary: "#6D42A8", primaryForeground: "#FFFFFF",
      secondary: "#F0EBF5", muted: "#F0EBF5", mutedForeground: "#6E6478",
      accent: "#E7E0EE", border: "#E0D9E7", input: "#E0D9E7", ring: "#6D42A8",
      sidebar: "#F0EBF5", faint: "#A099A8", code: "#F3EFF7",
      destructive: "#96304F", success: "#356B52", warning: "#8A6A1E",
    },
    dark: {
      background: "#151119", foreground: "#EAE4F0", card: "#1D1823", popover: "#1D1823",
      primary: "#A97FE0", primaryForeground: "#120E17",
      secondary: "#1A1620", muted: "#1A1620", mutedForeground: "#A198AB",
      accent: "#251F2D", border: "#2E2738", input: "#2E2738", ring: "#A97FE0",
      sidebar: "#181320", faint: "#655C6F", code: "#1F1926",
    },
  },
};

/** camelCase key -> the --kebab-case CSS variable the components read. */
const VAR = {
  background: "--background", foreground: "--foreground",
  card: "--card", popover: "--popover",
  primary: "--primary", primaryForeground: "--primary-foreground",
  secondary: "--secondary", muted: "--muted", mutedForeground: "--muted-foreground",
  accent: "--accent", border: "--border", input: "--input", ring: "--ring",
  sidebar: "--sidebar", faint: "--faint", code: "--code",
  destructive: "--destructive", success: "--success", warning: "--warning",
};

/** Apply a preset to the document. Safe to call on every theme change. */
export function applyPreset(presetId, mode = "light") {
  const preset = PRESETS[presetId] || PRESETS.ember;
  const values = preset[mode] || preset.light;
  const root = document.documentElement;

  for (const [key, cssVar] of Object.entries(VAR)) {
    if (values[key]) root.style.setProperty(cssVar, values[key]);
  }
  // Card foregrounds follow the page foreground unless a preset overrides them.
  root.style.setProperty("--card-foreground", values.foreground);
  root.style.setProperty("--popover-foreground", values.foreground);
  root.style.setProperty("--secondary-foreground", values.foreground);
  root.style.setProperty("--accent-foreground", values.foreground);
  root.style.setProperty("--sidebar-foreground", values.foreground);
  root.style.setProperty("--sidebar-border", values.border);
  root.style.setProperty("--sidebar-accent", values.background);
  root.style.setProperty("--sidebar-primary", values.primary);
  root.style.setProperty("--destructive-foreground", mode === "dark" ? values.background : "#FFFFFF");

  return preset;
}

/** The inline-styled surfaces still read a JS object; build it from a preset. */
export function paletteFor(presetId, mode = "light") {
  const p = (PRESETS[presetId] || PRESETS.ember)[mode] || PRESETS.ember.light;
  return {
    paper: p.background, sidebar: p.sidebar, chrome: p.sidebar,
    border: p.border, borderSoft: p.accent, ink: p.foreground,
    muted: p.mutedForeground, faint: p.faint, accent: p.primary,
    userBubble: mode === "dark" ? p.accent : "#2B2724",
    userInk: mode === "dark" ? p.foreground : "#F5F1EA",
    code: p.code, card: p.card,
    overlay: mode === "dark" ? "rgba(0,0,0,.55)" : "rgba(38,35,32,.28)",
    errBg: mode === "dark" ? "#2E211C" : "#FBEDE8",
    errBorder: mode === "dark" ? "#5A382C" : "#E7C4B7",
    errInk: p.destructive || "#8A3417",
    okBg: mode === "dark" ? "#1F2A1E" : "#EDF4EC",
    okInk: p.success || "#3C6B39",
  };
}
