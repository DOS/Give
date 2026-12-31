import { describe, expect, it } from "vitest"

import {
  APP_ICON_512_SIZE,
  APP_ICON_CACHE_CONTROL,
  APP_ICON_CONTENT_TYPE,
  APP_ICON_SIZE,
  APPLE_ICON_SIZE,
  appIconHeaders,
  buildWebManifest,
  WEB_MANIFEST_BACKGROUND_COLOR,
  WEB_MANIFEST_NAME,
  WEB_MANIFEST_SHORT_NAME,
  WEB_MANIFEST_SHORTCUTS,
  WEB_MANIFEST_THEME_COLOR,
} from "./web-manifest"

const BANNED_JARGON_PATTERNS = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
]

describe("web-manifest (DOS/Give#1525)", () => {
  it("builds a valid Vietnamese Web App Manifest with Give brand tokens", () => {
    const manifest = buildWebManifest()

    expect(manifest.id).toBe("/")
    expect(manifest.name).toBe("Give – Gây quỹ minh bạch")
    expect(manifest.short_name).toBe("Give.vn")
    expect(manifest.lang).toBe("vi")
    expect(manifest.dir).toBe("ltr")
    expect(manifest.start_url).toBe("/")
    expect(manifest.scope).toBe("/")
    expect(manifest.display).toBe("standalone")
    expect(manifest.theme_color).toBe("#047857")
    expect(manifest.background_color).toBe("#FFFFFF")
    expect(manifest.description).toBeTruthy()
    expect(manifest.name).toBe(WEB_MANIFEST_NAME)
    expect(manifest.short_name).toBe(WEB_MANIFEST_SHORT_NAME)
    expect(manifest.theme_color).toBe(WEB_MANIFEST_THEME_COLOR)
    expect(manifest.background_color).toBe(WEB_MANIFEST_BACKGROUND_COLOR)
  })

  it("declares branded 192x192, 180x180 maskable, and 512x512 any/maskable PNG assets with zero external URLs", () => {
    const manifest = buildWebManifest()
    expect(APP_ICON_SIZE).toEqual({ width: 192, height: 192 })
    expect(APP_ICON_SIZE.width % 48).toBe(0)
    expect(APPLE_ICON_SIZE).toEqual({ width: 180, height: 180 })
    expect(APP_ICON_512_SIZE).toEqual({ width: 512, height: 512 })

    expect(manifest.icons).toEqual([
      { src: "/icon", sizes: "192x192", type: APP_ICON_CONTENT_TYPE, purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: APP_ICON_CONTENT_TYPE, purpose: "maskable" },
      { src: "/icon-512", sizes: "512x512", type: APP_ICON_CONTENT_TYPE, purpose: "any" },
      { src: "/icon-512-maskable", sizes: "512x512", type: APP_ICON_CONTENT_TYPE, purpose: "maskable" },
    ])

    for (const icon of manifest.icons ?? []) {
      expect(icon.src.startsWith("/")).toBe(true)
      expect(icon.src).not.toMatch(/^https?:\/\//i)
    }
  })

  it("exposes 4 Vietnamese shortcuts to canonical public routes with plain-language copy and zero PII", () => {
    const manifest = buildWebManifest()
    expect(manifest.shortcuts).toHaveLength(4)
    expect(manifest.shortcuts?.map((s) => s.url)).toEqual([
      "/chien-dich",
      "/kiem-tra",
      "/kiem-tra-sao-ke",
      "/minh-bach",
    ])

    for (const shortcut of manifest.shortcuts ?? []) {
      expect(shortcut.name.trim().length).toBeGreaterThan(0)
      expect(shortcut.short_name?.trim().length).toBeGreaterThan(0)
      expect(shortcut.description?.trim().length).toBeGreaterThan(0)
      expect(shortcut.url.startsWith("/")).toBe(true)
      expect(shortcut.url).not.toMatch(/^\/(?:admin|quan-ly|me|api|auth|donations|invites|plans|email)/)
      expect(shortcut.icons).toEqual([{ src: "/icon", sizes: "192x192", type: "image/png" }])
    }

    const serialized = JSON.stringify(manifest)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(serialized).not.toMatch(pattern)
    }
    expect(serialized).not.toMatch(/@/)
  })

  it("returns isolated clones so caller mutations cannot corrupt module constants", () => {
    const first = buildWebManifest()
    first.icons?.push({ src: "/mutated", sizes: "16x16", type: "image/png" })
    if (first.shortcuts?.[0]) {
      first.shortcuts[0].name = "Mutated"
      first.shortcuts[0].icons?.push({ src: "/mutated", sizes: "16x16", type: "image/png" })
    }

    const second = buildWebManifest()
    expect(second.icons).toHaveLength(4)
    expect(second.shortcuts?.[0]?.name).toBe(WEB_MANIFEST_SHORTCUTS[0]?.name)
    expect(second.shortcuts?.[0]?.icons).toHaveLength(1)
  })

  it("emits public cache and nosniff headers for generated app icons", () => {
    expect(appIconHeaders()).toEqual({
      "Cache-Control": APP_ICON_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    })
  })
})
