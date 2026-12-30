import { afterEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import * as ogCards from "@/lib/og-cards"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import AssistantOpenGraphImage, { alt, contentType, size } from "./opengraph-image"

const FORBIDDEN_VENDOR_JARGON_REGEX =
  /\b(?:DOS\s*Claw|NAPAS|DOSafe|Tingee)\b|4\s+lớp|powered\s+by|0%\s*giữ\s*(?:hộ\s*)?tiền/i

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("AssistantOpenGraphImage (/tro-ly/opengraph-image, DOS/Give#577, #1063, Give v109D, DOS/Give#1483)", () => {
  it("declares standard 1200x630 PNG route metadata aligned with buildAssistantOgCardModel() with zero vendor jargon, truncation, or PII", () => {
    expect(alt).toBe("Trợ lý AI Give — Hỏi đáp thiện nguyện minh bạch, Nghị định 93/2021 & kiểm tra an toàn")
    expect(alt).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")

    const model = ogCards.buildAssistantOgCardModel()
    expect(model.footer).toBe("give.vn/tro-ly")
    expect(model.stats).toHaveLength(3)
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(
      detectTextPiiKinds(
        [alt, model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" ")
      )
    ).toEqual([])
  })

  it("renders a valid PNG with everyday-Vietnamese copy from buildAssistantOgCardModel(), public cache headers, and zero outbound network fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (!/^data:/i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in /tro-ly OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const renderSpy = vi.spyOn(ogCards, "renderBrandOgCard")

    const response = await AssistantOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    expect(renderSpy).toHaveBeenCalledTimes(1)
    const [cardModel] = renderSpy.mock.calls[0]
    expect(cardModel).toEqual(ogCards.buildAssistantOgCardModel())
    for (const field of [
      cardModel.eyebrow,
      cardModel.headline,
      cardModel.subtitle,
      ...cardModel.stats,
      cardModel.footer,
      cardModel.footerNote,
    ]) {
      expect(field).not.toContain("…")
      expect(field).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    }

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})
