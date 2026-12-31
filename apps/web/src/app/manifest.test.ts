import { afterEach, describe, expect, it, vi } from "vitest"

import manifest from "./manifest"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("manifest.ts (/manifest.webmanifest, DOS/Give#1525)", () => {
  it("returns the branded Give Web App Manifest with zero outbound network calls", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("Unexpected fetch in manifest.ts")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const result = manifest()

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(result.name).toBe("Give – Gây quỹ minh bạch")
    expect(result.short_name).toBe("Give.vn")
    expect(result.lang).toBe("vi")
    expect(result.start_url).toBe("/")
    expect(result.display).toBe("standalone")
    expect(result.theme_color).toBe("#047857")
    expect(result.background_color).toBe("#FFFFFF")
    expect(result.icons).toEqual([
      { src: "/icon", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png", purpose: "maskable" },
      { src: "/icon-512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ])
    expect(result.shortcuts?.map((s) => s.url)).toEqual(["/chien-dich", "/kiem-tra", "/kiem-tra-sao-ke", "/minh-bach"])
    expect(() => JSON.stringify(result)).not.toThrow()
  })
})
