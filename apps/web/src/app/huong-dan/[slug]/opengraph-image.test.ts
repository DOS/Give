import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { OG_COLORS, type BrandOgCardModel } from "@/lib/og-cards"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDE_SLUGS, PUBLIC_GUIDES } from "@/lib/public-guides"

const FORBIDDEN_VENDOR_JARGON =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres)\b|DOS\s*Claw|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_CSR_TAX_CLAIMS = /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND")
})

const state = vi.hoisted(() => ({
  renderedModels: [] as BrandOgCardModel[],
}))

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}))

vi.mock("@/lib/og-cards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/og-cards")>()
  return {
    ...actual,
    renderBrandOgCard: async (model: BrandOgCardModel, options?: { cacheable?: boolean }) => {
      state.renderedModels.push(model)
      return actual.renderBrandOgCard(model, options)
    },
  }
})

const {
  default: PublicGuideDetailOpenGraphImage,
  alt,
  contentType,
  dynamicParams,
  generateStaticParams,
  size,
} = await import("./opengraph-image")

beforeEach(() => {
  notFoundMock.mockClear()
  state.renderedModels.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("PublicGuideDetailOpenGraphImage (/huong-dan/[slug]/opengraph-image, Give v107B #1458, v108B #1469, v110C #1493, v141B #1835 & v142E #1852)", () => {
  it("declares static params for all 10 canonical slugs, dynamicParams = false, and plain-Vietnamese 1200x630 PNG metadata", () => {
    expect(dynamicParams).toBe(false)
    expect(generateStaticParams()).toEqual(PUBLIC_GUIDE_SLUGS.map((slug) => ({ slug })))
    expect(generateStaticParams()).toHaveLength(10)
    expect(alt).toBe("Hướng dẫn thiện nguyện minh bạch · Give.vn")
    expect(alt).not.toMatch(FORBIDDEN_VENDOR_JARGON)
    expect(detectTextPiiKinds(alt)).toEqual([])
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
    expect(OG_COLORS.primary).toBe("#047857")
  })

  it("renders distinct 1200x630 PNG cards with public cache headers, nosniff, zero SSRF, zero truncation, zero vendor jargon, #1208 neutrality, and zero PII for all 8 slugs", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /huong-dan/[slug] OG card test: ${url}`)
      })
    )

    const seenHeadlines = new Set<string>()
    const seenFooters = new Set<string>()

    for (const guide of PUBLIC_GUIDES) {
      const response = await PublicGuideDetailOpenGraphImage({ params: Promise.resolve({ slug: guide.id }) })
      expect(response.status, guide.id).toBe(200)
      expect(response.headers.get("content-type"), guide.id).toContain("image/png")
      expect(response.headers.get("cache-control"), guide.id).toBe(PUBLIC_COVER_CACHE)
      expect(response.headers.get("x-content-type-options"), guide.id).toBe("nosniff")

      const bytes = new Uint8Array(await response.arrayBuffer())
      expect(bytes.length, guide.id).toBeGreaterThan(1000)
      // PNG signature
      expect(Array.from(bytes.slice(0, 8)), guide.id).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      // PNG IHDR width (bytes 16..19) and height (bytes 20..23) are big-endian 1200x630
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      expect(view.getUint32(16, false), guide.id).toBe(1200)
      expect(view.getUint32(20, false), guide.id).toBe(630)

      const model = state.renderedModels.at(-1)
      expect(model, guide.id).toBeDefined()
      expect(model!.headline, guide.id).toBe(guide.title)
      expect(model!.subtitle, guide.id).toBe(guide.summary)
      expect(model!.footer, guide.id).toBe(`give.vn/huong-dan/${guide.id}`)
      expect(model!.stats, guide.id).toHaveLength(3)

      seenHeadlines.add(model!.headline)
      seenFooters.add(model!.footer)

      const serialized = JSON.stringify(model)
      expect(serialized, guide.id).not.toContain("…")
      expect(serialized, guide.id).not.toMatch(FORBIDDEN_VENDOR_JARGON)
      expect(serialized, guide.id).not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS)
      expect(
        detectTextPiiKinds(
          [model!.eyebrow, model!.headline, model!.subtitle, ...model!.stats, model!.footerNote].join(" ")
        ),
        guide.id
      ).toEqual([])
    }

    expect(externalFetchUrls).toEqual([])
    expect(seenHeadlines.size).toBe(PUBLIC_GUIDES.length)
    expect(seenFooters.size).toBe(PUBLIC_GUIDES.length)
  })

  it("fails closed via notFound() for unknown, empty, mixed-case, or prototype-key slugs", async () => {
    for (const invalidSlug of [
      "khong-ton-tai",
      "",
      "Goi-Von-Cong-Dong",
      "Nguoi-Ung-Ho-Goi-Von",
      "Kiem-Tra-Tu-Thien",
      "Ung-Ho-An-Toan",
      "Tao-Chien-Dich-Minh-Bach",
      "Lap-Du-Toan-Giai-Ngan",
      "Tao-Poster-Vietqr",
      "__proto__",
      "constructor",
    ]) {
      notFoundMock.mockClear()
      await expect(
        PublicGuideDetailOpenGraphImage({ params: Promise.resolve({ slug: invalidSlug }) }),
        invalidSlug
      ).rejects.toThrow("NEXT_NOT_FOUND")
      expect(notFoundMock, invalidSlug).toHaveBeenCalledTimes(1)
    }
    expect(state.renderedModels).toEqual([])
  })
})
