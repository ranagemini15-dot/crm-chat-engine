export type AppThemeId = "emerald" | "qontak" | "neutral";

export const DEFAULT_THEME: AppThemeId = "emerald";
export const THEME_STORAGE_KEY = "crm_ui_theme";

export interface AppThemeOption {
  id: AppThemeId;
  label: string;
  description: string;
  styleSummary: string;
  swatchHex: string;
  sidebarHex: string;
  previewRadius: string;
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: "emerald",
    label: "Emerald",
    description: "WhatsApp enterprise & sidebar gelap",
    styleSummary: "Plus Jakarta · Ikon Seimbang · 16px",
    swatchHex: "#059669",
    sidebarHex: "#020617",
    previewRadius: "0.375rem",
  },
  {
    id: "qontak",
    label: "Qontak",
    description: "Korporat ramah & sidebar terang",
    styleSummary: "DM Sans · Ikon Tegas · 20px",
    swatchHex: "#2563EB",
    sidebarHex: "#FFFFFF",
    previewRadius: "0.5rem",
  },
  {
    id: "neutral",
    label: "Neutral",
    description: "Minimalis presisi & sudut tajam",
    styleSummary: "Geist · Ikon Tipis · 8px",
    swatchHex: "#0F172A",
    sidebarHex: "#F8FAFC",
    previewRadius: "0.1875rem",
  },
];

export function isValidTheme(value: string | null | undefined): value is AppThemeId {
  return value === "emerald" || value === "qontak" || value === "neutral";
}

// Inline script di <head> layout.tsx untuk mencegah kedipan tema saat reload
export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}',d='${DEFAULT_THEME}',t=localStorage.getItem(k);if(t!=='emerald'&&t!=='qontak'&&t!=='neutral')t=d;document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','${DEFAULT_THEME}');}})();`;