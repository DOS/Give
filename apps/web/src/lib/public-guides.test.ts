import { describe, expect, it } from "vitest"

import { safeJsonLd } from "@/lib/jsonld"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  buildPublicGuidesJsonLd,
  CANONICAL_HUONG_DAN_URL,
  PUBLIC_GUIDES,
  PUBLIC_GUIDES_FAQS,
} from "@/lib/public-guides"

const FORBIDDEN_JARGON_RE =
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII|NAPAS|BIN|AER)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM|DOSafe|DOS\s*Claw|Tingee|Supabase|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/iu

describe("public-guides (Give v104B, DOS/Give#1425)", () => {
  it("defines all 4 high-intent Vietnamese guides with unique IDs, 4 steps each, canonical CTAs, zero PII, and zero jargon", () => {
    expect(PUBLIC_GUIDES).toHaveLength(4)

    const ids = PUBLIC_GUIDES.map((g) => g.id)
    expect(ids).toEqual(["kiem-tra-tu-thien", "gay-quy-nghi-dinh-93", "sao-ke-cong-khai", "tai-tro-doi-ung-csr"])
    expect(new Set(ids).size).toBe(4)

    // Verify required target routes across the 4 guides
    const allHrefsByGuide = Object.fromEntries(
      PUBLIC_GUIDES.map((g) => [g.id, [g.primaryAction.href, ...g.secondaryActions.map((a) => a.href)]])
    )
    expect(allHrefsByGuide["kiem-tra-tu-thien"]).toContain("/kiem-tra")
    expect(allHrefsByGuide["gay-quy-nghi-dinh-93"]).toEqual(
      expect.arrayContaining(["/nghi-dinh-93", "/tao-chien-dich"])
    )
    expect(allHrefsByGuide["sao-ke-cong-khai"]).toContain("/kiem-tra-sao-ke")
    expect(allHrefsByGuide["tai-tro-doi-ung-csr"]).toEqual(expect.arrayContaining(["/doanh-nghiep", "/de-xuat-csr"]))

    for (const guide of PUBLIC_GUIDES) {
      expect(guide.title.trim().length).toBeGreaterThan(15)
      expect(guide.summary.trim().length).toBeGreaterThan(30)
      expect(guide.steps).toHaveLength(4)
      expect(guide.checklistItems.length).toBeGreaterThanOrEqual(3)

      const stepIds = guide.steps.map((s) => s.id)
      expect(new Set(stepIds).size).toBe(guide.steps.length)

      const textsToCheck = [
        guide.audienceLabel,
        guide.shortLabel,
        guide.title,
        guide.summary,
        guide.estimatedTimeVi,
        guide.checklistSummary,
        ...guide.checklistItems,
        guide.primaryAction.label,
        ...guide.secondaryActions.map((a) => a.label),
        ...guide.steps.flatMap((s) => [s.title, s.summary]),
      ]

      for (const text of textsToCheck) {
        expect(detectTextPiiKinds(text), `${guide.id}: ${text}`).toEqual([])
        expect(text, `${guide.id}: ${text}`).not.toMatch(FORBIDDEN_JARGON_RE)
      }

      for (const href of [guide.primaryAction.href, ...guide.secondaryActions.map((a) => a.href)]) {
        expect(href.startsWith("/"), `${guide.id}: ${href}`).toBe(true)
      }
    }
  })

  it("provides plain-Vietnamese FAQs with unique IDs, zero PII, and zero vendor jargon", () => {
    expect(PUBLIC_GUIDES_FAQS).toHaveLength(4)
    expect(new Set(PUBLIC_GUIDES_FAQS.map((f) => f.id)).size).toBe(PUBLIC_GUIDES_FAQS.length)

    for (const faq of PUBLIC_GUIDES_FAQS) {
      expect(faq.question.trim().endsWith("?"), faq.id).toBe(true)
      expect(faq.answer.trim().length).toBeGreaterThan(60)
      expect(detectTextPiiKinds(faq.question), faq.id).toEqual([])
      expect(detectTextPiiKinds(faq.answer), faq.id).toEqual([])
      expect(faq.question, faq.id).not.toMatch(FORBIDDEN_JARGON_RE)
      expect(faq.answer, faq.id).not.toMatch(FORBIDDEN_JARGON_RE)
    }
  })

  it("builds Decree-13-safe Schema.org @graph with BreadcrumbList, 4 HowTo guides, and FAQPage serializable via safeJsonLd", () => {
    const graphDoc = buildPublicGuidesJsonLd()
    const serialized = safeJsonLd(graphDoc)
    expect(serialized).not.toContain("<")
    expect(serialized).not.toMatch(FORBIDDEN_JARGON_RE)
    expect(detectTextPiiKinds(serialized)).toEqual([])

    const parsed = JSON.parse(serialized) as {
      "@context": string
      "@graph": Array<Record<string, unknown>>
    }
    expect(parsed["@context"]).toBe("https://schema.org")
    // 1 BreadcrumbList + 4 HowTo + 1 FAQPage = 6 nodes
    expect(parsed["@graph"]).toHaveLength(6)

    const breadcrumb = parsed["@graph"].find((n) => n["@type"] === "BreadcrumbList") as
      | {
          "@id": string
          itemListElement: Array<{ position: number; name: string; item: string }>
        }
      | undefined
    expect(breadcrumb).toBeDefined()
    expect(breadcrumb?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
      {
        "@type": "ListItem",
        position: 2,
        name: "Hướng dẫn thiện nguyện minh bạch",
        item: CANONICAL_HUONG_DAN_URL,
      },
    ])

    const howTos = parsed["@graph"].filter((n) => n["@type"] === "HowTo") as Array<{
      "@id": string
      name: string
      url: string
      inLanguage: string
      totalTime: string
      step: Array<{ "@type": string; position: number; name: string; text: string; url: string }>
    }>
    expect(howTos).toHaveLength(4)
    expect(howTos.map((h) => h.name)).toEqual(PUBLIC_GUIDES.map((g) => g.title))
    for (const [index, howTo] of howTos.entries()) {
      const guide = PUBLIC_GUIDES[index]
      expect(howTo.inLanguage).toBe("vi")
      expect(howTo.url).toBe(`${CANONICAL_HUONG_DAN_URL}#${guide.id}`)
      expect(howTo.totalTime).toBe(guide.totalTimeIso)
      expect(howTo.step).toHaveLength(guide.steps.length)
      expect(howTo.step.map((s) => s.position)).toEqual([1, 2, 3, 4])
      expect(howTo.step.map((s) => s.name)).toEqual(guide.steps.map((s) => s.title))
    }

    const faqPage = parsed["@graph"].find((n) => n["@type"] === "FAQPage") as
      | {
          url: string
          inLanguage: string
          mainEntity: Array<{ "@type": string; name: string; acceptedAnswer: { "@type": string; text: string } }>
        }
      | undefined
    expect(faqPage).toBeDefined()
    expect(faqPage?.url).toBe(CANONICAL_HUONG_DAN_URL)
    expect(faqPage?.inLanguage).toBe("vi")
    expect(faqPage?.mainEntity).toHaveLength(PUBLIC_GUIDES_FAQS.length)
    expect(faqPage?.mainEntity.map((q) => q.name)).toEqual(PUBLIC_GUIDES_FAQS.map((f) => f.question))

    // Unsafe origins fall back to https://give.vn
    const fallbackDoc = buildPublicGuidesJsonLd("javascript:alert(1)")
    const fallbackFaq = fallbackDoc["@graph"].find((n) => n["@type"] === "FAQPage") as { url?: string } | undefined
    expect(fallbackFaq?.url).toBe("https://give.vn/huong-dan")

    // Custom valid HTTPS origin is normalized without trailing slash
    const customDoc = buildPublicGuidesJsonLd("https://beta.give.vn/")
    const customFaq = customDoc["@graph"].find((n) => n["@type"] === "FAQPage") as { url?: string } | undefined
    expect(customFaq?.url).toBe("https://beta.give.vn/huong-dan")
  })
})
