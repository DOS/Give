import { afterEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"

import StartCampaignOpenGraphImage, { alt, contentType, size } from "./opengraph-image"

const FORBIDDEN_JARGON = /\b(DOSafe|DOS Claw|NAPAS)\b/i

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("StartCampaignOpenGraphImage (/tao-chien-dich/opengraph-image, DOS/Give#1144)", () => {
  it("declares standard 1200x630 PNG route metadata in plain Vietnamese", () => {
    expect(alt).toContain("0% phí nền tảng")
    expect(alt).toContain("VietQR")
    expect(alt).toContain("Nghị định 93/2021")
    expect(alt).not.toMatch(FORBIDDEN_JARGON)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid PNG with public cache headers and zero outbound network fetches", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /tao-chien-dich OG card test: ${url}`)
      })
    )

    const response = await StartCampaignOpenGraphImage()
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
