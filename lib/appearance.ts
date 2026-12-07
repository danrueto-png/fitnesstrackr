export type ThemeMode = "light" | "dark";
export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "fitnesstrackr:theme";
export const SNOW_STORAGE_KEY = "fitnesstrackr:snow";
export const LIGHT_THEME_COLOR = "#E8EAF0";
export const DARK_THEME_COLOR = "#11131B";
export const APPEARANCE_EVENT = "fitnesstrackr:appearance-change";

export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_STORAGE_KEY}");var pref=p==="light"||p==="dark"?p:"system";var t=pref==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):pref;var r=document.documentElement;var c=t==="dark"?"${DARK_THEME_COLOR}":"${LIGHT_THEME_COLOR}";r.dataset.theme=t;r.style.colorScheme=t;r.style.backgroundColor=c;var ml=document.getElementById("ft-theme-light");var md=document.getElementById("ft-theme-dark");var cs=document.getElementById("ft-color-scheme");if(pref==="system"){if(ml)ml.setAttribute("content","${LIGHT_THEME_COLOR}");if(md)md.setAttribute("content","${DARK_THEME_COLOR}");if(cs)cs.setAttribute("content","light dark");}else{if(ml)ml.setAttribute("content",c);if(md)md.setAttribute("content",c);if(cs)cs.setAttribute("content",t);}}catch(e){}})();`;

export function getStoredThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
    return "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(pref: ThemePreference): ThemeMode {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window === "undefined") return "light";
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function getStoredTheme(): ThemeMode {
  return resolveTheme(getStoredThemePreference());
}

export function syncThemeChrome(
  theme: ThemeMode,
  pref: ThemePreference = getStoredThemePreference(),
): void {
  if (typeof document === "undefined") return;
  const color = theme === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.style.backgroundColor = color;
  if (document.body) {
    document.body.style.backgroundColor = color;
  }

  const lightMeta = document.getElementById("ft-theme-light");
  const darkMeta = document.getElementById("ft-theme-dark");
  const schemeMeta = document.getElementById("ft-color-scheme");

  if (pref === "system") {
    lightMeta?.setAttribute("content", LIGHT_THEME_COLOR);
    darkMeta?.setAttribute("content", DARK_THEME_COLOR);
    schemeMeta?.setAttribute("content", "light dark");
  } else {
    lightMeta?.setAttribute("content", color);
    darkMeta?.setAttribute("content", color);
    schemeMeta?.setAttribute("content", theme);
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      /* ignore storage errors */
    }
  }
  syncThemeChrome(resolveTheme(pref), pref);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(APPEARANCE_EVENT));
  }
}

export function applyTheme(theme: ThemeMode): void {
  applyThemePreference(theme);
}

export function getStoredSnowEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SNOW_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSnowEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SNOW_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    /* ignore storage errors */
  }
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}
