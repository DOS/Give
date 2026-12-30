import { describe, expect, it } from "vitest"

import {
  buildKiemTraJsonLd,
  CANONICAL_KIEM_TRA_URL,
  KIEM_TRA_FAQ_ITEMS,
  KIEM_TRA_QUICK_TEST_PRESETS,
  KIEM_TRA_SHARE_PAYLOAD,
} from "@/lib/ai-screening/checker-presets"
import { safeJsonLd } from "@/lib/jsonld"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const FORBIDDEN_JARGON_RE =
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII|NAPAS|BIN|AER)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM|DOSafe|DOS\s*Claw|Tingee|Supabase|4\s*lớp/iu

const URL_IN_TEXT_RE = /https?:\/\/[^\s"'<>]+/gi

describe("checker-presets (Give v103B, DOS/Give#1412)", () => {
  it("provides 3 safe 1-click quick-test presets with zero real PII, zero external domains, and zero forbidden jargon", () => {
    expect(KIEM_TRA_QUICK_TEST_PRESETS).toHaveLength(3)

    const ids = KIEM_TRA_QUICK_TEST_PRESETS.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(KIEM_TRA_QUICK_TEST_PRESETS.length)
    expect(ids).toEqual(["give_verified_sample", "red_flag_urgency_sample", "missing_statement_sample"])

    const verifiedPreset = KIEM_TRA_QUICK_TEST_PRESETS[0]
    expect(verifiedPreset.kind).toBe("url")
    expect(verifiedPreset.sampleValue).toBe("https://give.vn/trai-nghiem/nuoc-sach-ban-may")

    for (const preset of KIEM_TRA_QUICK_TEST_PRESETS) {
      expect(preset.labelVi.trim().length).toBeGreaterThan(0)
      expect(preset.sampleValue.trim().length).toBeGreaterThan(0)
      expect(preset.hintVi.trim().length).toBeGreaterThan(0)

      // Zero real PII across all preset fields (Decree 13 invariant)
      expect(detectTextPiiKinds(preset.labelVi), preset.id).toEqual([])
      expect(detectTextPiiKinds(preset.sampleValue), preset.id).toEqual([])
      expect(detectTextPiiKinds(preset.hintVi), preset.id).toEqual([])

      // Zero forbidden technical/vendor jargon
      expect(preset.labelVi, preset.id).not.toMatch(FORBIDDEN_JARGON_RE)
      expect(preset.sampleValue, preset.id).not.toMatch(FORBIDDEN_JARGON_RE)
      expect(preset.hintVi, preset.id).not.toMatch(FORBIDDEN_JARGON_RE)

      // Zero external third-party domains (only give.vn allowed)
      const urls = preset.sampleValue.match(URL_IN_TEXT_RE) ?? []
      for (const rawUrl of urls) {
        const host = new URL(rawUrl).hostname.toLowerCase()
        expect(host === "give.vn" || host.endsWith(".give.vn"), `${preset.id}: ${rawUrl}`).toBe(true)
      }
    }
  })

  it("provides 6 plain-Vietnamese donor FAQs covering all key verification queries with zero PII and zero jargon", () => {
    expect(KIEM_TRA_FAQ_ITEMS).toHaveLength(6)

    const ids = KIEM_TRA_FAQ_ITEMS.map((item) => item.id)
    expect(new Set(ids).size).toBe(6)

    const joined = KIEM_TRA_FAQ_ITEMS.map((item) => `${item.question} ${item.answer}`).join("\n")
    expect(joined).toContain("Facebook")
    expect(joined).toContain("Threads")
    expect(joined).toContain("TikTok")
    expect(joined).toContain("tài khoản chuyên biệt")
    expect(joined).toContain("Nghị định 93/2021")
    expect(joined).toContain("Nghị định 13/2023/NĐ-CP")
    expect(joined).toContain("Chưa thấy cảnh báo")
    expect(joined).toContain("Give.vn")

    for (const item of KIEM_TRA_FAQ_ITEMS) {
      expect(item.question.trim().endsWith("?"), item.id).toBe(true)
      expect(item.answer.trim().length).toBeGreaterThan(80)
      expect(detectTextPiiKinds(item.question), item.id).toEqual([])
      expect(detectTextPiiKinds(item.answer), item.id).toEqual([])
      expect(item.question, item.id).not.toMatch(FORBIDDEN_JARGON_RE)
      expect(item.answer, item.id).not.toMatch(FORBIDDEN_JARGON_RE)
    }
  })

  it("builds valid Decree-13-safe WebApplication + BreadcrumbList + FAQPage JSON-LD graph serializable via safeJsonLd", () => {
    const graphDoc = buildKiemTraJsonLd()
    const serialized = safeJsonLd(graphDoc)
    expect(serialized).not.toContain("<")
    expect(serialized).not.toMatch(FORBIDDEN_JARGON_RE)
    expect(detectTextPiiKinds(serialized)).toEqual([])

    const parsed = JSON.parse(serialized) as {
      "@context": string
      "@graph": Array<Record<string, unknown>>
    }
    expect(parsed["@context"]).toBe("https://schema.org")
    expect(parsed["@graph"]).toHaveLength(3)

    const webApp = parsed["@graph"].find((node) => node["@type"] === "WebApplication")
    expect(webApp).toBeDefined()
    expect(webApp?.url).toBe(CANONICAL_KIEM_TRA_URL)
    expect(webApp?.operatingSystem).toBe("Any")
    expect(webApp?.inLanguage).toBe("vi")
    expect(webApp?.isAccessibleForFree).toBe(true)
    expect(webApp?.offers).toEqual({
      "@type": "Offer",
      price: "0",
      priceCurrency: "VND",
    })
    expect(webApp?.publisher).toEqual({
      "@type": "Organization",
      name: "Give",
      url: "https://give.vn",
    })

    const breadcrumb = parsed["@graph"].find((node) => node["@type"] === "BreadcrumbList") as
      | {
          "@type": string
          "@id": string
          itemListElement: Array<{ "@type": string; position: number; name: string; item: string }>
        }
      | undefined
    expect(breadcrumb).toBeDefined()
    expect(breadcrumb?.["@id"]).toBe(`${CANONICAL_KIEM_TRA_URL}#breadcrumb`)
    expect(breadcrumb?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
      { "@type": "ListItem", position: 2, name: "Kiểm tra bài kêu gọi thiện nguyện", item: CANONICAL_KIEM_TRA_URL },
    ])

    const faqPage = parsed["@graph"].find((node) => node["@type"] === "FAQPage") as
      | {
          "@type": string
          url: string
          mainEntity: Array<{ "@type": string; name: string; acceptedAnswer: { "@type": string; text: string } }>
        }
      | undefined
    expect(faqPage).toBeDefined()
    expect(faqPage?.url).toBe(CANONICAL_KIEM_TRA_URL)
    expect(faqPage?.mainEntity).toHaveLength(6)
    expect(faqPage?.mainEntity.map((entry) => entry.name)).toEqual(KIEM_TRA_FAQ_ITEMS.map((item) => item.question))
    expect(faqPage?.mainEntity.map((entry) => entry.acceptedAnswer.text)).toEqual(
      KIEM_TRA_FAQ_ITEMS.map((item) => item.answer)
    )

    // Invalid/third-party origins fall back cleanly to canonical https://give.vn across all graph nodes
    for (const badOrigin of ["javascript:alert(1)", "https://evil.example", "https://give-git-pr-metados.vercel.app"]) {
      const fallbackDoc = buildKiemTraJsonLd(badOrigin)
      const fallbackWebApp = fallbackDoc["@graph"].find((node) => node["@type"] === "WebApplication")
      const fallbackBreadcrumb = fallbackDoc["@graph"].find((node) => node["@type"] === "BreadcrumbList") as
        { itemListElement: Array<{ item: string }> } | undefined
      expect(fallbackWebApp?.url, badOrigin).toBe("https://give.vn/kiem-tra")
      expect(fallbackBreadcrumb?.itemListElement[0]?.item, badOrigin).toBe("https://give.vn/")
      expect(fallbackBreadcrumb?.itemListElement[1]?.item, badOrigin).toBe("https://give.vn/kiem-tra")
    }

    // Safe *.give.vn subdomain is preserved across all graph nodes
    const betaDoc = buildKiemTraJsonLd("https://beta.give.vn")
    const betaBreadcrumb = betaDoc["@graph"].find((node) => node["@type"] === "BreadcrumbList") as
      { itemListElement: Array<{ item: string }> } | undefined
    expect(betaDoc["@graph"].find((node) => node["@type"] === "WebApplication")?.url).toBe(
      "https://beta.give.vn/kiem-tra"
    )
    expect(betaBreadcrumb?.itemListElement[0]?.item).toBe("https://beta.give.vn/")
    expect(betaBreadcrumb?.itemListElement[1]?.item).toBe("https://beta.give.vn/kiem-tra")
  })

  it("exposes a clean canonical share payload pointing strictly to https://give.vn/kiem-tra", () => {
    expect(KIEM_TRA_SHARE_PAYLOAD.url).toBe("https://give.vn/kiem-tra")
    expect(detectTextPiiKinds(KIEM_TRA_SHARE_PAYLOAD.title)).toEqual([])
    expect(detectTextPiiKinds(KIEM_TRA_SHARE_PAYLOAD.text)).toEqual([])
    expect(KIEM_TRA_SHARE_PAYLOAD.title).not.toMatch(FORBIDDEN_JARGON_RE)
    expect(KIEM_TRA_SHARE_PAYLOAD.text).not.toMatch(FORBIDDEN_JARGON_RE)
  })
})
