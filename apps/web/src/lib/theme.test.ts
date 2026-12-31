// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_THEME_PREFERENCE,
  THEME_INIT_SCRIPT,
  THEME_LABELS,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  applyThemePreference,
  parseThemePreference,
  readStoredThemePreference,
  writeStoredThemePreference,
} from "./theme"

const HERE = dirname(fileURLToPath(import.meta.url))
const GLOBALS_CSS = readFileSync(resolve(HERE, "../app/globals.css"), "utf8")
const LAYOUT_TSX = readFileSync(resolve(HERE, "../app/layout.tsx"), "utf8")

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute("data-theme")
})

describe("theme helpers (DOS/Give#1595)", () => {
  it("exports stable constants and Vietnamese labels with zero em-dashes", () => {
    expect(THEME_STORAGE_KEY).toBe("give-theme")
    expect(DEFAULT_THEME_PREFERENCE).toBe("light")
    expect(THEME_PREFERENCES).toEqual(["light", "dark", "system"])
    expect(THEME_LABELS).toEqual({ light: "Sáng", dark: "Tối", system: "Theo máy" })
    for (const label of Object.values(THEME_LABELS)) {
      expect(label).not.toContain("\u2014")
    }
  })

  it("strictly allowlists theme preferences and falls back to light", () => {
    expect(parseThemePreference("light")).toBe("light")
    expect(parseThemePreference("dark")).toBe("dark")
    expect(parseThemePreference("system")).toBe("system")
    expect(parseThemePreference(null)).toBe("light")
    expect(parseThemePreference(undefined)).toBe("light")
    expect(parseThemePreference("")).toBe("light")
    expect(parseThemePreference("auto")).toBe("light")
    expect(parseThemePreference("DARK")).toBe("light")
    expect(parseThemePreference("__proto__")).toBe("light")
    expect(parseThemePreference(123)).toBe("light")
  })

  it("reads and writes localStorage safely and handles throwing storage", () => {
    expect(readStoredThemePreference()).toBe("light")

    expect(writeStoredThemePreference("dark")).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
    expect(readStoredThemePreference()).toBe("dark")

    expect(writeStoredThemePreference("system")).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system")
    expect(readStoredThemePreference()).toBe("system")

    expect(writeStoredThemePreference("light")).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(readStoredThemePreference()).toBe("light")

    localStorage.setItem(THEME_STORAGE_KEY, 'evil"<script>')
    expect(readStoredThemePreference()).toBe("light")

    const brokenStorage = {
      getItem: vi.fn(() => {
        throw new Error("blocked")
      }),
      setItem: vi.fn(() => {
        throw new Error("blocked")
      }),
      removeItem: vi.fn(() => {
        throw new Error("blocked")
      }),
    }
    expect(readStoredThemePreference(brokenStorage)).toBe("light")
    expect(writeStoredThemePreference("dark", brokenStorage)).toBe(false)
    expect(writeStoredThemePreference("light", brokenStorage)).toBe(false)
    expect(readStoredThemePreference(null)).toBe("light")
    expect(writeStoredThemePreference("dark", null)).toBe(false)
  })

  it("applies data-theme for dark/system and removes it for light or invalid input", () => {
    const root = document.documentElement

    applyThemePreference("dark", root)
    expect(root.getAttribute("data-theme")).toBe("dark")

    applyThemePreference("system", root)
    expect(root.getAttribute("data-theme")).toBe("system")

    applyThemePreference("light", root)
    expect(root.hasAttribute("data-theme")).toBe(false)

    applyThemePreference("dark", root)
    applyThemePreference("unexpected" as never, root)
    expect(root.hasAttribute("data-theme")).toBe(false)
  })

  it("executes THEME_INIT_SCRIPT cleanly with zero cookies or network calls", () => {
    expect(THEME_INIT_SCRIPT).not.toMatch(/cookie|fetch|XMLHttpRequest|sendBeacon/i)

    localStorage.setItem(THEME_STORAGE_KEY, "dark")
    new Function(THEME_INIT_SCRIPT)()
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark")

    localStorage.setItem(THEME_STORAGE_KEY, "system")
    new Function(THEME_INIT_SCRIPT)()
    expect(document.documentElement.getAttribute("data-theme")).toBe("system")

    localStorage.setItem(THEME_STORAGE_KEY, "light")
    new Function(THEME_INIT_SCRIPT)()
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false)

    document.documentElement.dataset.theme = "dark"
    localStorage.setItem(THEME_STORAGE_KEY, "garbage")
    new Function(THEME_INIT_SCRIPT)()
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false)

    const getItemSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage disabled")
    })
    try {
      expect(() => new Function(THEME_INIT_SCRIPT)()).not.toThrow()
    } finally {
      getItemSpy.mockRestore()
    }
  })
})

describe("globals.css & layout.tsx Light-default theme contract (DOS/Give#1595)", () => {
  it("defaults :root to color-scheme: light and scopes prefers-color-scheme: dark to system + embed auto", () => {
    const rootBlock = GLOBALS_CSS.match(/:root\s*\{[^}]*\}/)?.[0] ?? ""
    expect(rootBlock).toContain("color-scheme: light;")
    expect(rootBlock).not.toContain("color-scheme: light dark;")

    expect(GLOBALS_CSS).toContain(':root[data-theme="dark"]')
    const darkBlock = GLOBALS_CSS.match(/:root\[data-theme="dark"\]\s*\{[^}]*\}/)?.[0] ?? ""
    expect(darkBlock).toContain("color-scheme: dark;")

    const mediaDarkMatch = GLOBALS_CSS.match(/@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?\n\}/)
    expect(mediaDarkMatch).not.toBeNull()
    const mediaDarkBlock = mediaDarkMatch![0]
    const mediaDarkStart = mediaDarkMatch!.index ?? -1
    expect(mediaDarkBlock).toContain(':root[data-theme="system"]')
    expect(mediaDarkBlock).toContain(':root:has([data-embed-theme="auto"])')
    expect(mediaDarkBlock).toContain('[data-embed-theme="auto"]')
    expect(mediaDarkBlock).not.toMatch(/:root\s*\{/)

    // Embed explicit overrides MUST come AFTER data-theme and prefers-color-scheme: dark rules.
    const dataThemeIndex = GLOBALS_CSS.indexOf(':root[data-theme="dark"]')
    const embedLightIndex = GLOBALS_CSS.indexOf(':root:has([data-embed-theme="light"])')
    const embedDarkIndex = GLOBALS_CSS.indexOf(':root:has([data-embed-theme="dark"])')
    expect(embedLightIndex).toBeGreaterThan(dataThemeIndex)
    expect(embedLightIndex).toBeGreaterThan(mediaDarkStart)
    expect(embedDarkIndex).toBeGreaterThan(embedLightIndex)

    // Print overrides dark/system themes back to crisp light paper.
    expect(GLOBALS_CSS).toMatch(
      /@media print\s*\{\s*:root,\s*:root\[data-theme="dark"\],\s*:root\[data-theme="system"\]/
    )
  })

  it("mounts THEME_INIT_SCRIPT and suppressHydrationWarning strictly on the non-embed branch", () => {
    const embedBranchIndex = LAYOUT_TSX.indexOf('if ((await headers()).get(EMBED_HEADER) === "1")')
    expect(embedBranchIndex).toBeGreaterThan(-1)

    const afterEmbed = LAYOUT_TSX.slice(embedBranchIndex)
    const nonEmbedMarker = afterEmbed.indexOf("const session = await getSession()")
    expect(nonEmbedMarker).toBeGreaterThan(-1)

    const embedBranch = afterEmbed.slice(0, nonEmbedMarker)
    const nonEmbedBranch = afterEmbed.slice(nonEmbedMarker)

    expect(embedBranch).not.toContain("THEME_INIT_SCRIPT")
    expect(embedBranch).not.toContain("suppressHydrationWarning")

    expect(nonEmbedBranch).toContain("suppressHydrationWarning")
    expect(nonEmbedBranch).toContain("<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />")
  })
})
