/**
 * Pure client-safe helpers for Give's Light-default theme and `Sáng / Tối / Theo máy`
 * switcher (DOS/Give#1595). Zero cookies, zero PII, zero network calls.
 */

export const THEME_STORAGE_KEY = "give-theme"

export const THEME_PREFERENCES = ["light", "dark", "system"] as const
export type ThemePreference = (typeof THEME_PREFERENCES)[number]

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "light"

export const THEME_LABELS: Record<ThemePreference, string> = {
  light: "Sáng",
  dark: "Tối",
  system: "Theo máy",
}

/**
 * Strictly allowlists theme preferences from storage or events.
 * Any unknown, empty, or malformed input safely falls back to `"light"`.
 */
export function parseThemePreference(raw: unknown): ThemePreference {
  if (raw === "dark" || raw === "system" || raw === "light") return raw
  return DEFAULT_THEME_PREFERENCE
}

/**
 * Reads the persisted theme preference safely inside `try/catch`.
 * Defaults to `"light"` when storage is unavailable or contains an invalid value.
 */
export function readStoredThemePreference(storage?: Pick<Storage, "getItem"> | null): ThemePreference {
  try {
    const target = storage === undefined ? (typeof window !== "undefined" ? window.localStorage : null) : storage
    if (!target) return DEFAULT_THEME_PREFERENCE
    return parseThemePreference(target.getItem(THEME_STORAGE_KEY))
  } catch {
    return DEFAULT_THEME_PREFERENCE
  }
}

/**
 * Persists the theme preference safely inside `try/catch`.
 * Selecting `"light"` removes the stored entry so storage stays minimal.
 * Returns `true` when persisted successfully, `false` when storage threw or is unavailable.
 */
export function writeStoredThemePreference(
  theme: ThemePreference,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null
): boolean {
  const safe = parseThemePreference(theme)
  try {
    const target = storage === undefined ? (typeof window !== "undefined" ? window.localStorage : null) : storage
    if (!target) return false
    if (safe === "light") {
      target.removeItem(THEME_STORAGE_KEY)
    } else {
      target.setItem(THEME_STORAGE_KEY, safe)
    }
    return true
  } catch {
    return false
  }
}

/**
 * Applies a theme preference to the root element (`<html>` by default).
 * Sets `data-theme="dark"` or `data-theme="system"`; removes `data-theme` for `"light"`.
 */
export function applyThemePreference(theme: ThemePreference, root?: HTMLElement | null): void {
  const target = root === undefined ? (typeof document !== "undefined" ? document.documentElement : null) : root
  if (!target) return
  const safe = parseThemePreference(theme)
  if (safe === "dark" || safe === "system") {
    target.dataset.theme = safe
  } else {
    target.removeAttribute("data-theme")
  }
}

/**
 * Static inline script mounted in `<head>` of the non-embed root layout ONLY.
 * Reads `localStorage.getItem("give-theme")`, strictly allowlists `"dark"` and
 * `"system"`, and removes `data-theme` otherwise, preventing FOUC on reload.
 * Zero cookies, zero PII, zero network calls.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="dark"||t==="system"){document.documentElement.dataset.theme=t;}else{document.documentElement.removeAttribute("data-theme");}}catch(e){}})();`
