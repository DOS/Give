import { afterEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"

import AiCheckerOpenGraphImage, { alt, contentType, size } from "./opengraph-image"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("AiCheckerOpenGraphImage (/kiem-tra-ai/opengraph-image, DOS/Give#558)", () => {
  it("declares standard 1200x630 PNG route metadata in plain Vietnamese without vendor jargon", () => {
    expect(alt).toContain("AI tự động")
    expect(alt).toContain("Give")
    expect(alt).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid PNG with public cache headers and zero outbound network fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (!/^data:/i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in /kiem-tra-ai OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await AiCheckerOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})
