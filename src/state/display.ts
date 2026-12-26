// Display settings: the ones every one of the owner's apps offers, with the same ids, labels and order. They live in
// localStorage because public/boot.js applies them before the first paint, from the same keys. A default is stored as
// no key at all.
const PREFIX = "select-into:";

export const THEMES = [
  { id: "system", label: "System", tip: "Light or dark, following the device setting" },
  { id: "light", label: "Light", tip: "Dark text on a light background" },
  { id: "dark", label: "Dark", tip: "Light text on a dark background" },
  { id: "oled", label: "OLED", tip: "True black for AMOLED screens, with dimmed text" },
  { id: "contrast", label: "High contrast", tip: "Black on white, strong borders and focus rings" },
  { id: "terminal", label: "Terminal", tip: "Blue-black with fixed-width type" },
  { id: "paper", label: "Paper", tip: "Warm paper with a rust accent" },
  { id: "fluent", label: "Fluent", tip: "Neutral gray with a violet accent, as in Teams" },
] as const;
export const HEADERS = [
  { id: "standard", label: "Standard", tip: "The title and every button at full size" },
  { id: "compact", label: "Compact", tip: "A slimmer bar without the title" },
] as const;
export const DENSITIES = [
  { id: "compact", label: "Compact", tip: "More rows on the screen" },
  { id: "normal", label: "Normal", tip: "The default spacing" },
  { id: "cozy", label: "Cozy", tip: "More room around everything" },
] as const;
export const TEXT_SIZES = [
  { id: "75", label: "75%", tip: "Smallest text" },
  { id: "90", label: "90%", tip: "Smaller text" },
  { id: "100", label: "100%", tip: "The default size" },
  { id: "115", label: "115%", tip: "Larger text" },
  { id: "130", label: "130%", tip: "Largest text" },
] as const;
export const BUTTON_SIZES = [
  { id: "auto", label: "Auto", tip: "Set by density and the screen: taller on a touch screen" },
  { id: "medium", label: "Medium", tip: "About 32px tall, even on a touch screen or at Cozy" },
  { id: "small", label: "Small", tip: "About 24px tall, the smallest target the accessibility guidelines allow" },
] as const;

/** Each setting: its key and name, the attribute boot.js sets, its choices and its default. */
export const DISPLAY = {
  theme: { label: "Theme", attribute: "data-theme", choices: THEMES, fallback: "system" },
  header: { label: "Header", attribute: "data-header", choices: HEADERS, fallback: "standard" },
  density: { label: "Density", attribute: "data-density", choices: DENSITIES, fallback: "normal" },
  textSize: { label: "Text size", attribute: "data-text", choices: TEXT_SIZES, fallback: "100" },
  buttonSize: { label: "Button size", attribute: "data-buttons", choices: BUTTON_SIZES, fallback: "auto" },
} as const;
export type DisplayKey = keyof typeof DISPLAY;
export type Display = Record<DisplayKey, string>;
export const DISPLAY_KEYS = Object.keys(DISPLAY) as DisplayKey[];

export function readDisplay(): Display {
  const value = (key: DisplayKey): string => {
    const { choices, fallback } = DISPLAY[key];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + key) ?? "null");
      return choices.some((c) => c.id === saved) ? (saved as string) : fallback;
    } catch {
      return fallback;
    }
  };
  return Object.fromEntries(DISPLAY_KEYS.map((k) => [k, value(k)])) as Display;
}

export function applyDisplay(key: DisplayKey, value: string): void {
  const { attribute, fallback } = DISPLAY[key];
  if (value === fallback) document.documentElement.removeAttribute(attribute);
  else document.documentElement.setAttribute(attribute, value);
  syncThemeColor();
  try {
    if (value === fallback) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage disabled: the choice lasts until the page closes.
  }
}

/** Colours the browser's own bar like the header. */
export function syncThemeColor(): void {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--panel").trim();
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", color);
}

/** The grid's row height in pixels, for the virtualizer: it matches the CSS, which cannot be asked before rows exist. */
export function rowHeight(d: Display): number {
  return Math.round(
    { compact: 22, normal: 28, cozy: 36 }[d.density as "compact" | "normal" | "cozy"] * (Number(d.textSize) / 100),
  );
}
