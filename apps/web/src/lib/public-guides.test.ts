import { describe, expect, it } from "vitest"

import { safeJsonLd } from "@/lib/jsonld"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  buildPublicGuideDetailJsonLd,
  buildPublicGuidesJsonLd,
  CANONICAL_HUONG_DAN_URL,
  findPublicGuideBySlug,
  getRelatedPublicGuides,
  PUBLIC_GUIDE_SLUGS,
  PUBLIC_GUIDES,
  PUBLIC_GUIDES_FAQS,
  publicGuideHref,
} from "@/lib/public-guides"

const FORBIDDEN_JARGON_RE =
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII|NAPAS|BIN|AER)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM|DOSafe|DOS\s*Claw|Tingee|Supabase|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/iu

const FORBIDDEN_CSR_TAX_CLAIMS_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn|tiết kiệm\s*20%/iu

describe("public-guides (Give v104B #1425, v106B #1447, v108B #1469, v110C #1493, v141B #1835 & v142E #1852)", () => {
  it("defines all 10 high-intent Vietnamese guides (led by goi-von-cong-dong and nguoi-ung-ho-goi-von) with unique IDs (<= 30 chars), 4 steps, balanced relatedIds, tailored SEO metadata, topic FAQs, canonical tool CTAs, zero PII, zero jargon, and #1208-neutral CSR copy", () => {
    expect(PUBLIC_GUIDES).toHaveLength(10)
    expect(PUBLIC_GUIDE_SLUGS).toEqual([
      "goi-von-cong-dong",
      "nguoi-ung-ho-goi-von",
      "kiem-tra-tu-thien",
      "gay-quy-nghi-dinh-93",
      "sao-ke-cong-khai",
      "tai-tro-doi-ung-csr",
      "ung-ho-an-toan",
      "tao-chien-dich-minh-bach",
      "lap-du-toan-giai-ngan",
      "tao-poster-vietqr",
    ])

    const ids = PUBLIC_GUIDES.map((g) => g.id)
    expect(ids).toEqual([...PUBLIC_GUIDE_SLUGS])
    expect(new Set(ids).size).toBe(10)
    for (const slug of PUBLIC_GUIDE_SLUGS) {
      expect(slug.length, `slug ${slug} must be <= 30 chars`).toBeLessThanOrEqual(30)
    }

    // Verify required target routes across all 10 guides
    const allHrefsByGuide = Object.fromEntries(
      PUBLIC_GUIDES.map((g) => [g.id, [g.primaryAction.href, ...g.secondaryActions.map((a) => a.href)]])
    )
    expect(allHrefsByGuide["goi-von-cong-dong"]).toEqual(
      expect.arrayContaining([
        "/du-toan-goi-von",
        "/tao-chien-dich?kind=creative",
        "/nha-sang-tao",
        "/trai-nghiem/ky-su-dai-viet",
      ])
    )
    expect(allHrefsByGuide["nguoi-ung-ho-goi-von"]).toEqual(
      expect.arrayContaining([
        "/trai-nghiem/ky-su-dai-viet",
        "/kiem-tra",
        "/chien-dich?type=back",
        "/huong-dan/goi-von-cong-dong",
      ])
    )
    expect(allHrefsByGuide["kiem-tra-tu-thien"]).toContain("/kiem-tra")
    expect(allHrefsByGuide["gay-quy-nghi-dinh-93"]).toEqual(
      expect.arrayContaining(["/nghi-dinh-93", "/tao-chien-dich"])
    )
    expect(allHrefsByGuide["sao-ke-cong-khai"]).toContain("/kiem-tra-sao-ke")
    expect(allHrefsByGuide["tai-tro-doi-ung-csr"]).toEqual(expect.arrayContaining(["/doanh-nghiep", "/de-xuat-csr"]))
    expect(allHrefsByGuide["ung-ho-an-toan"]).toEqual(expect.arrayContaining(["/chien-dich", "/kiem-tra"]))
    expect(allHrefsByGuide["tao-chien-dich-minh-bach"]).toEqual(
      expect.arrayContaining(["/tao-chien-dich", "/nghi-dinh-93"])
    )
    expect(allHrefsByGuide["lap-du-toan-giai-ngan"]).toEqual(
      expect.arrayContaining(["/du-toan", "/nghi-dinh-93", "/tao-chien-dich"])
    )
    expect(allHrefsByGuide["tao-poster-vietqr"]).toEqual(
      expect.arrayContaining(["/tao-poster-qr", "/kiem-tra", "/nghi-dinh-93"])
    )

    // Verify direct tool CTA mapping on each dedicated guide page (Give v106B, v108B, v110C, v141B & v142E)
    const toolHrefByGuide = Object.fromEntries(PUBLIC_GUIDES.map((g) => [g.id, g.toolAction.href]))
    expect(toolHrefByGuide).toEqual({
      "goi-von-cong-dong": "/du-toan-goi-von",
      "nguoi-ung-ho-goi-von": "/trai-nghiem/ky-su-dai-viet",
      "kiem-tra-tu-thien": "/kiem-tra",
      "gay-quy-nghi-dinh-93": "/nghi-dinh-93",
      "sao-ke-cong-khai": "/kiem-tra-sao-ke",
      "tai-tro-doi-ung-csr": "/de-xuat-csr",
      "ung-ho-an-toan": "/chien-dich",
      "tao-chien-dich-minh-bach": "/tao-chien-dich",
      "lap-du-toan-giai-ngan": "/du-toan",
      "tao-poster-vietqr": "/tao-poster-qr",
    })

    const incomingRelatedCount = new Map<string, number>(ids.map((id) => [id, 0]))

    for (const guide of PUBLIC_GUIDES) {
      expect(publicGuideHref(guide.id)).toBe(`/huong-dan/${guide.id}`)
      expect(findPublicGuideBySlug(guide.id)).toBe(guide)

      expect(guide.title.trim().length).toBeGreaterThan(15)
      expect(guide.summary.trim().length).toBeGreaterThan(30)
      expect(guide.seoTitle.trim().length).toBeGreaterThan(20)
      expect(guide.seoDescription.trim().length).toBeGreaterThan(60)
      expect(guide.steps).toHaveLength(4)
      expect(guide.checklistItems.length).toBeGreaterThanOrEqual(3)
      expect(guide.faqs.length).toBeGreaterThanOrEqual(2)
      expect(guide.faqs.length).toBeLessThanOrEqual(3)

      const stepIds = guide.steps.map((s) => s.id)
      expect(new Set(stepIds).size).toBe(guide.steps.length)

      const faqIds = guide.faqs.map((f) => f.id)
      expect(new Set(faqIds).size).toBe(guide.faqs.length)
      for (const faq of guide.faqs) {
        expect(faq.question.trim().endsWith("?"), `${guide.id}/${faq.id}`).toBe(true)
        expect(faq.answer.trim().length, `${guide.id}/${faq.id}`).toBeGreaterThan(50)
      }

      const related = getRelatedPublicGuides(guide)
      expect(related).toHaveLength(3)
      expect(related.some((r) => r.id === guide.id)).toBe(false)
      expect(new Set(related.map((r) => r.id)).size).toBe(3)
      for (const rel of related) {
        incomingRelatedCount.set(rel.id, (incomingRelatedCount.get(rel.id) ?? 0) + 1)
      }

      const textsToCheck = [
        guide.audienceLabel,
        guide.shortLabel,
        guide.title,
        guide.summary,
        guide.seoTitle,
        guide.seoDescription,
        guide.estimatedTimeVi,
        guide.checklistSummary,
        ...guide.checklistItems,
        guide.toolAction.label,
        guide.primaryAction.label,
        ...guide.secondaryActions.map((a) => a.label),
        ...guide.steps.flatMap((s) => [s.title, s.summary]),
        ...guide.faqs.flatMap((f) => [f.question, f.answer]),
      ]

      for (const text of textsToCheck) {
        expect(detectTextPiiKinds(text), `${guide.id}: ${text}`).toEqual([])
        expect(text, `${guide.id}: ${text}`).not.toMatch(FORBIDDEN_JARGON_RE)
        expect(text, `${guide.id}: ${text}`).not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS_RE)
        expect(text, `${guide.id}: ${text}`).not.toMatch(/\/\[[a-z0-9_-]+\]/i)
      }

      for (const href of [
        guide.toolAction.href,
        guide.primaryAction.href,
        ...guide.secondaryActions.map((a) => a.href),
      ]) {
        expect(href.startsWith("/"), `${guide.id}: ${href}`).toBe(true)
      }
    }

    // Every guide is referenced evenly by 3 sibling guides
    for (const [id, count] of incomingRelatedCount) {
      expect(count, `incoming related links for ${id}`).toBe(3)
    }

    expect(findPublicGuideBySlug("unknown-guide")).toBeNull()
    expect(findPublicGuideBySlug("GOI-VON-CONG-DONG")).toBeNull()
    expect(findPublicGuideBySlug("NGUOI-UNG-HO-GOI-VON")).toBeNull()
    expect(findPublicGuideBySlug("KIEM-TRA-TU-THIEN")).toBeNull()
    expect(findPublicGuideBySlug("UNG-HO-AN-TOAN")).toBeNull()
    expect(findPublicGuideBySlug("TAO-CHIEN-DICH-MINH-BACH")).toBeNull()
    expect(findPublicGuideBySlug("LAP-DU-TOAN-GIAI-NGAN")).toBeNull()
    expect(findPublicGuideBySlug("TAO-POSTER-VIETQR")).toBeNull()
    expect(findPublicGuideBySlug("")).toBeNull()
  })

  it("covers all 4 Vietnamese crowdfunding playbook pillars cleanly with illustrative-assumption honesty, zero U+2014 em-dashes, and #1208 neutrality (Give v141B, DOS/Give#1835)", () => {
    const playbook = findPublicGuideBySlug("goi-von-cong-dong")
    expect(playbook).not.toBeNull()
    expect(PUBLIC_GUIDES[0]?.id).toBe("goi-von-cong-dong")

    const fullText = [
      playbook!.audienceLabel,
      playbook!.shortLabel,
      playbook!.title,
      playbook!.summary,
      playbook!.seoTitle,
      playbook!.seoDescription,
      playbook!.checklistSummary,
      ...playbook!.checklistItems,
      ...playbook!.steps.flatMap((s) => [s.title, s.summary]),
      ...playbook!.faqs.flatMap((f) => [f.question, f.answer]),
    ].join(" ")

    expect(fullText).not.toContain("\u2014")
    expect(fullText).toContain("Indie Game")
    expect(fullText).toContain("Board Game")
    expect(fullText).toContain("4 tuần trước giờ G")
    expect(fullText).toContain("/du-toan-goi-von")
    expect(fullText).toContain("giả định minh họa")
    expect(fullText).toContain("Early Bird")
    expect(fullText).toContain("Stretch Goals")
    expect(fullText).toContain("30-40 ngày")
    expect(fullText).toContain("GHTK")
    expect(fullText).toContain("GHN")
    expect(fullText).toContain("Viettel Post")
    expect(fullText).toContain("0% phí nền tảng")
    expect(fullText).toContain("VietQR")
    expect(fullText).toContain("/giao-qua")
    expect(fullText).toContain("không giữ tiền hộ")
    expect(fullText).toContain("không thay thế tư vấn thuế")

    // Clarifies end-of-campaign finalization before opening the VietQR payment collection window (DOS/Give#1848)
    const step4 = playbook!.steps.find((s) => s.id === "transparent-production-and-fulfillment")!
    const zeroFeeFaq = playbook!.faqs.find((f) => f.id === "goi-von-zero-fee-direct")!
    expect(step4.summary).toContain("kết thúc thời hạn gọi vốn")
    expect(step4.summary).toContain("mở đợt thanh toán VietQR")
    expect(zeroFeeFaq.answer).toContain("kết thúc thời hạn gọi vốn")
    expect(zeroFeeFaq.answer).toContain("mở đợt thanh toán VietQR")
  })

  it("covers all 4 Backer Crowdfunding Safety Guide pillars with honest risk transparency, 0 đồng copy, and zero U+2014 em-dashes (Give v142E, DOS/Give#1852)", () => {
    const backerGuide = findPublicGuideBySlug("nguoi-ung-ho-goi-von")
    expect(backerGuide).not.toBeNull()
    expect(PUBLIC_GUIDES[1]?.id).toBe("nguoi-ung-ho-goi-von")

    const fullText = [
      backerGuide!.audienceLabel,
      backerGuide!.shortLabel,
      backerGuide!.title,
      backerGuide!.summary,
      backerGuide!.seoTitle,
      backerGuide!.seoDescription,
      backerGuide!.checklistSummary,
      ...backerGuide!.checklistItems,
      ...backerGuide!.steps.flatMap((s) => [s.title, s.summary]),
      ...backerGuide!.faqs.flatMap((f) => [f.question, f.answer]),
    ].join(" ")

    expect(fullText).not.toContain("\u2014")
    expect(fullText).toContain("Give Back")
    expect(fullText).toContain("kết thúc thời hạn gọi vốn")
    expect(fullText).toContain("100% mục tiêu")
    expect(fullText).toContain("VietQR")
    expect(fullText).toContain("0% phí nền tảng")
    expect(fullText).toContain("không giữ tiền hộ")
    expect(fullText).toContain("chống bùng hàng")
    expect(fullText).toContain("/kiem-tra")
    expect(fullText).toContain("0 đồng")
    expect(fullText).toContain("thương mại điện tử")

    // Matches actual PledgeForm.tsx & dong-hanh/actions.ts: shipping address is collected in the private pledge form at pledge time for tiers that ship
    const step3 = backerGuide!.steps.find((s) => s.id === "review-reward-tier-and-shipping")!
    const whenToPayFaq = backerGuide!.faqs.find((f) => f.id === "backer-when-to-pay")!
    expect(step3.summary).toContain("biểu mẫu cam kết riêng tư trên Give.vn")
    expect(step3.summary).toContain("yêu cầu địa chỉ ngay khi cam kết")
    expect(whenToPayFaq.answer).toContain("địa chỉ nhận quà")
  })

  it("provides plain-Vietnamese hub FAQs with unique IDs, zero PII, and zero vendor jargon", () => {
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

  it("builds Decree-13-safe hub Schema.org @graph with BreadcrumbList, 10 HowTo guides, and FAQPage serializable via safeJsonLd", () => {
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
    // 1 BreadcrumbList + 10 HowTo + 1 FAQPage = 12 nodes
    expect(parsed["@graph"]).toHaveLength(12)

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
    expect(howTos).toHaveLength(10)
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

  it("builds Decree-13-safe detail Schema.org @graph (BreadcrumbList + HowTo + FAQPage) for every dedicated /huong-dan/[slug] route", () => {
    for (const guide of PUBLIC_GUIDES) {
      const detailDoc = buildPublicGuideDetailJsonLd(guide)
      const serialized = safeJsonLd(detailDoc)
      expect(serialized).not.toContain("<")
      expect(serialized).not.toMatch(FORBIDDEN_JARGON_RE)
      expect(serialized).not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS_RE)
      expect(detectTextPiiKinds(serialized)).toEqual([])

      const parsed = JSON.parse(serialized) as {
        "@context": string
        "@graph": Array<Record<string, unknown>>
      }
      expect(parsed["@context"]).toBe("https://schema.org")
      expect(parsed["@graph"]).toHaveLength(3)

      const canonicalUrl = `${CANONICAL_HUONG_DAN_URL}/${guide.id}`
      const breadcrumb = parsed["@graph"].find((n) => n["@type"] === "BreadcrumbList") as
        { itemListElement: Array<{ position: number; name: string; item: string }> } | undefined
      expect(breadcrumb?.itemListElement).toEqual([
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Hướng dẫn", item: CANONICAL_HUONG_DAN_URL },
        { "@type": "ListItem", position: 3, name: guide.title, item: canonicalUrl },
      ])

      const howTo = parsed["@graph"].find((n) => n["@type"] === "HowTo") as
        | {
            name: string
            description: string
            url: string
            inLanguage: string
            totalTime: string
            step: Array<{ "@type": string; position: number; name: string; text: string; url: string }>
          }
        | undefined
      expect(howTo).toBeDefined()
      expect(howTo?.name).toBe(guide.title)
      expect(howTo?.description).toBe(guide.seoDescription)
      expect(howTo?.url).toBe(canonicalUrl)
      expect(howTo?.inLanguage).toBe("vi")
      expect(howTo?.totalTime).toBe(guide.totalTimeIso)
      expect(howTo?.step).toHaveLength(4)
      expect(howTo?.step.map((s) => s.url)).toEqual(guide.steps.map((s) => `${canonicalUrl}#${s.id}`))

      const faqPage = parsed["@graph"].find((n) => n["@type"] === "FAQPage") as
        | {
            url: string
            inLanguage: string
            mainEntity: Array<{ "@type": string; name: string; acceptedAnswer: { "@type": string; text: string } }>
          }
        | undefined
      expect(faqPage).toBeDefined()
      expect(faqPage?.url).toBe(canonicalUrl)
      expect(faqPage?.inLanguage).toBe("vi")
      expect(faqPage?.mainEntity).toHaveLength(guide.faqs.length)
      expect(faqPage?.mainEntity.map((q) => q.name)).toEqual(guide.faqs.map((f) => f.question))
    }

    // Unsafe origins fall back to https://give.vn and custom HTTPS origins normalize cleanly
    const firstGuide = PUBLIC_GUIDES[0]
    const fallbackDoc = buildPublicGuideDetailJsonLd(firstGuide, "javascript:alert(1)")
    expect((fallbackDoc["@graph"][2] as { url?: string }).url).toBe(`https://give.vn/huong-dan/${firstGuide.id}`)
    const customDoc = buildPublicGuideDetailJsonLd(firstGuide, "https://beta.give.vn/")
    expect((customDoc["@graph"][2] as { url?: string }).url).toBe(`https://beta.give.vn/huong-dan/${firstGuide.id}`)
  })
})
