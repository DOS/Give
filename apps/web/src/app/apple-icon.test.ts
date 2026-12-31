import { afterEach, describe, expect, it, vi } from "vitest"

import { APP_ICON_CACHE_CONTROL } from "@/lib/web-manifest"

import AppleIcon, { contentType, size } from "./apple-icon"

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Reads width and height from a PNG IHDR chunk (bytes 16..23, big-endian uint32). */
function readPngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  }
}

describe("AppleIcon (/apple-icon, DOS/Give#1525)", () => {
  it("declares 180x180 PNG route metadata", () => {
    expect(size).toEqual({ width: 180, height: 180 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid 180x180 PNG with public cache headers, zero Set-Cookie, and zero outbound fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (!/^data:/i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in /apple-icon test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = AppleIcon()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(APP_ICON_CACHE_CONTROL)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("set-cookie")).toBeNull()

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(200)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(readPngDimensions(bytes)).toEqual({ width: 180, height: 180 })
  })
})
