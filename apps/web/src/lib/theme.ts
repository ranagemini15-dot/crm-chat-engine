export type AppThemeId = "emerald" | "qontak" | "neutral";

export const DEFAULT_THEME: AppThemeId = "emerald";
export const THEME_STORAGE_KEY = "crm_ui_theme";

export interface AppThemeOption {
  id: AppThemeId;
  label: string;
  description: string;
  swatchHex: string;
  sidebarHex: string;
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: "emerald",
    label: "Emerald",
    description: "Hijau WhatsApp & sidebar gelap",
    swatchHex: "#059669",
    sidebarHex: "#020617",
  },
  {
    id: "qontak",
    label: "Qontak",
    description: "Biru korporat & sidebar terang",
    swatchHex: "#2563EB",
    sidebarHex: "#FFFFFF",
  },
  {
    id: "neutral",
    label: "Neutral",
    description: "Slate tegas & sidebar netral",
    swatchHex: "#0F172A",
    sidebarHex: "#F8FAFC",
  },
];

export function isValidTheme(value: string | null | undefined): value is AppThemeId {
  return value === "emerald" || value === "qontak" || value === "neutral";
}

// Inline script opsional di <head> layout.tsx untuk mencegah kedipan tema saat reload
export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}',d='${DEFAULT_THEME}',t=localStorage.getItem(k);if(t!=='emerald'&&t!=='qontak'&&t!=='neutral')t=d;document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','${DEFAULT_THEME}');}})();`;