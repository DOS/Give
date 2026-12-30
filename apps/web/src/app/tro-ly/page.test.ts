// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { QUICK_PROMPTS_BY_MODE } from "@/lib/dosclaw-chat/types"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import PublicAssistantPage, {
  ASSISTANT_PAGE_FAQS,
  buildAssistantPageFaqs,
  generateMetadata,
  resolveInitialAssistantRole,
} from "./page"

function stubTingeeEnv(config: { configured: boolean; enabledBanks?: string }): void {
  vi.stubEnv("TINGEE_CLIENT_ID", config.configured ? "client-test" : "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", config.configured ? "secret-test" : "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", config.enabledBanks ?? "")
}

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|Canvas 2D|window\.print\(\)|Row-Level Security|EXIF\/GPS|POST \/api\/|\[(?:slug|id)\]/i

const FORBIDDEN_VENDOR_JARGON_REGEX = /\b(?:DOS\s*Claw|NAPAS|DOSafe)\b|4\s+lớp|powered\s+by/i

async function renderPublicAssistantPage(params?: Record<string, string | string[] | undefined>) {
  const element = await PublicAssistantPage(params ? { searchParams: Promise.resolve(params) } : {})
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  stubTingeeEnv({ configured: false })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("PublicAssistantPage (/tro-ly, DOS/Give#574, #1063)", () => {
  it("exports dynamic canonical Vietnamese SEO, OpenGraph, and Twitter card metadata for /tro-ly across runtime Tingee states with zero vendor jargon", () => {
    const expectedOgImages = [
      {
        url: "/tro-ly/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Trợ lý AI Give — Hỏi đáp thiện nguyện minh bạch, Nghị định 93/2021 & kiểm tra an toàn",
      },
    ]

    // Safe Mode
    const safeMetadata = generateMetadata()
    expect(safeMetadata.title).toContain("Trợ lý AI Give")
    expect(safeMetadata.description).toContain("Nghị định 93/2021")
    expect(safeMetadata.description).toContain("47 ngân hàng tại Việt Nam")
    expect(safeMetadata.description).not.toContain("dưới 60 giây")
    expect(safeMetadata.description).not.toContain("15 ngân hàng")
    expect(String(safeMetadata.description ?? "")).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(safeMetadata.alternates?.canonical).toBe("/tro-ly")
    expect(safeMetadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${String(safeMetadata.title)} · Give`,
      description: safeMetadata.description,
      url: "/tro-ly",
      images: expectedOgImages,
    })
    expect(safeMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: `${String(safeMetadata.title)} · Give`,
      description: safeMetadata.description,
      images: ["/tro-ly/opengraph-image"],
    })
    expect(JSON.stringify(safeMetadata)).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)

    // Prod default: ACB-only (1 bank)
    stubTingeeEnv({ configured: true })
    const acbMetadata = generateMetadata()
    expect(acbMetadata.description).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbMetadata.description).toContain("47 ngân hàng tại Việt Nam")
    expect(acbMetadata.description).not.toContain("15 ngân hàng")
    expect(String(acbMetadata.description ?? "")).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(acbMetadata.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(acbMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      description: acbMetadata.description,
      images: ["/tro-ly/opengraph-image"],
    })

    // Full 15-bank rollout
    stubTingeeEnv({ configured: true, enabledBanks: ALL_LINKABLE_TINGEE_BANK_BINS.join(",") })
    const fullMetadata = generateMetadata()
    expect(fullMetadata.description).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(fullMetadata.description).toContain("47 ngân hàng tại Việt Nam")
    expect(String(fullMetadata.description ?? "")).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(fullMetadata.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(fullMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      description: fullMetadata.description,
      images: ["/tro-ly/opengraph-image"],
    })
  })

  it("renders chat-first above the fold with compact header, 1-tap role tabs, calm 1-line privacy footer + InfoTip, and DESIGN.md invariants", async () => {
    const { html, doc } = await renderPublicAssistantPage()

    // Single H1
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Trợ lý AI Give")

    // First section IS the compact chat-first workspace (no tall lg:py-24 hero pushing chat below the fold)
    const sections = Array.from(doc.querySelectorAll("section"))
    expect(sections.length).toBeGreaterThanOrEqual(4)
    const firstSection = sections[0]
    expect(firstSection.id).toBe("tro-chuyen-tro-ly")
    expect(firstSection.className).not.toContain("lg:py-24")
    expect(firstSection.querySelector("h1")).not.toBeNull()
    expect(firstSection.querySelector("[data-assistant-role-tabs]")).not.toBeNull()
    expect(firstSection.querySelector('[data-dosclaw-chat-panel][data-chat-mode="public"]')).not.toBeNull()

    // 3 role tabs render in SSR HTML
    const roleTabs = Array.from(firstSection.querySelectorAll('[role="tab"]')).map((el) => el.textContent?.trim())
    expect(roleTabs).toEqual(["Người ủng hộ", "Người tổ chức", "Doanh nghiệp CSR"])

    // Max 1 .btn-primary per section across entire page
    for (const section of sections) {
      expect(section.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    }

    // Bottom conversion strip preserves canonical links with min-h-11
    const bottomSection = sections[sections.length - 1]
    const bottomPosterLink = bottomSection.querySelector('a[href="/tao-poster-qr"]')
    expect(bottomPosterLink).not.toBeNull()
    expect(bottomPosterLink?.textContent).toContain("Poster VietQR")
    expect(bottomPosterLink?.className).toContain("min-h-11")
    expect(bottomPosterLink?.className).toContain("link")
    expect(bottomPosterLink?.className).not.toContain("btn-primary")

    // Interactive chat panel mounted with role="log", polite live region, Decree 13 reminder & calm 1-line disclaimer + InfoTip
    expect(doc.querySelector('[role="log"]')).not.toBeNull()
    expect(doc.querySelector('[aria-live="polite"]')).not.toBeNull()
    expect(doc.querySelector("[data-decree13-reminder]")).not.toBeNull()

    const disclaimer = doc.querySelector("[data-assistant-disclaimer]")
    expect(disclaimer).not.toBeNull()
    expect(disclaimer?.getAttribute("role")).toBeNull()
    expect(disclaimer?.querySelector("#assistant-privacy-info")).not.toBeNull()
    expect(disclaimer?.textContent).toContain("không thay thế tư vấn pháp lý")
    expect(disclaimer?.textContent).toContain("Nghị định 13/2023")

    // Required canonical Vietnamese links present
    for (const expectedRoute of [
      "/kiem-tra",
      "/nghi-dinh-93",
      "/du-toan",
      "/de-xuat-csr",
      "/tao-poster-qr",
      "/tao-chien-dich",
      "/minh-bach",
      "/bao-mat",
    ]) {
      expect(doc.querySelector(`a[href="${expectedRoute}"]`), `missing ${expectedRoute}`).not.toBeNull()
    }

    // Canonical Vietnamese slugs only (zero legacy English routes)
    const hrefs = Array.from(doc.querySelectorAll("a[href]")).map((el) => el.getAttribute("href") ?? "")
    for (const href of hrefs) {
      expect(href).not.toMatch(
        /^\/(?:campaigns|demo|transparency|for-organizers|create|statement-checker|privacy|contact|assistant|qr-poster|poster-qr|vietqr-poster)\b/
      )
    }

    // FAQ accordion keeps all answers in SSR HTML & emits safe WebApplication + BreadcrumbList + FAQPage JSON-LD
    expect(ASSISTANT_PAGE_FAQS.length).toBeGreaterThanOrEqual(4)
    for (const faq of ASSISTANT_PAGE_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }
    const jsonLdScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(jsonLdScripts).toHaveLength(3)
    const parsedJsonLds = jsonLdScripts.map((script) => {
      const raw = script.textContent ?? "{}"
      expect(raw).not.toContain("</script")
      expect(detectTextPiiKinds(raw)).toEqual([])
      expect(raw).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(raw).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
      return JSON.parse(raw) as Record<string, unknown>
    })

    const webAppLd = parsedJsonLds.find((item) => item["@type"] === "WebApplication")
    expect(webAppLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      url: "https://give.vn/tro-ly",
      operatingSystem: "Any",
      inLanguage: "vi",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "VND" },
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
    })

    const breadcrumbLd = parsedJsonLds.find((item) => item["@type"] === "BreadcrumbList")
    expect(breadcrumbLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Trợ lý AI Give", item: "https://give.vn/tro-ly" },
      ],
    })

    const jsonLd = parsedJsonLds.find((item) => item["@type"] === "FAQPage") as
      | {
          "@type"?: string
          mainEntity?: { name: string; acceptedAnswer?: { text: string } }[]
        }
      | undefined
    expect(jsonLd).toBeDefined()
    expect(jsonLd?.["@type"]).toBe("FAQPage")
    expect(jsonLd?.mainEntity).toHaveLength(ASSISTANT_PAGE_FAQS.length)

    // Strict semantic tokens only: zero raw Tailwind palette classes or raw hex colors in HTML attributes
    expect(html).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow|rose|teal|indigo)-/
    )
    expect(html).not.toMatch(/style="[^"]*#[0-9a-fA-F]{3,8}/)

    // Zero nested bordered cards
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)

    // 3-column core topic cards use 4-track CSS subgrid (DOS/Give#602)
    const topics = Array.from(doc.querySelectorAll("#chu-de-tro-ly-ho-tro ul > li"))
    expect(topics).toHaveLength(3)
    for (const topic of topics) {
      expect(topic.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-4", "grid-rows-subgrid", "gap-y-0"])
      )
    }
  })

  it("maintains unique DOM IDs and sequential heading hierarchy without skipped levels", async () => {
    const { doc } = await renderPublicAssistantPage()

    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)

    const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1))
    )
    expect(headingLevels[0]).toBe(1)
    for (let i = 1; i < headingLevels.length; i += 1) {
      expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
    }
  })

  it("aligns 90-day guidance with Decree 93 Article 8.2, documents truthful fallback, and eliminates vendor & engineering jargon (DOS/Give#838, #1063)", async () => {
    stubTingeeEnv({ configured: true, enabledBanks: ALL_LINKABLE_TINGEE_BANK_BINS.join(",") })
    const metadata = generateMetadata()
    const fullFaqs = buildAssistantPageFaqs(getPublicTingeeRealtimeSummary())
    const { doc } = await renderPublicAssistantPage()
    const text = doc.body.textContent ?? ""

    expect(text).toContain("Khoản 2 Điều 8")
    expect(text).toContain("thiên tai, dịch bệnh, sự cố")
    expect(text).toContain("Khoản 2 Điều 17")
    expect(text).toContain("Điều 22–24")
    expect(text).toContain("bệnh hiểm nghèo")
    expect(text).toContain("mô hình nền tảng không giữ tiền quyên góp")
    expect(text).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(text).toContain("47 ngân hàng tại Việt Nam")
    expect(text).toContain("bộ hướng dẫn cục bộ tích hợp sẵn")
    expect(text).toContain("không đi qua cổng chuyển tiếp AI bên thứ ba")

    const realtimeInfo = doc.querySelector("#assistant-realtime-banks-info")
    expect(realtimeInfo?.getAttribute("data-slot")).toBe("infotip-popover")
    for (const bank of [
      "ACB",
      "TPBank",
      "PGBank",
      "Co-opBank",
      "MBBank",
      "BIDV",
      "Vietcombank (cá nhân)",
      "OCB",
      "VPBank (cá nhân)",
      "Sacombank",
      "Agribank",
      "VIB",
      "MSB",
      "HDBank",
      "ShinhanBank",
      "Techcombank",
      "VietinBank",
    ]) {
      expect(realtimeInfo?.textContent).toContain(bank)
    }
    for (const trigger of Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
      expect(label).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    }

    const publicDecree93Prompt = QUICK_PROMPTS_BY_MODE.public.find((p) => p.id === "public-decree93")
    expect(publicDecree93Prompt?.promptVi).toContain("Khoản 2 Điều 8")
    expect(publicDecree93Prompt?.promptVi).toContain("thiên tai, dịch bệnh, sự cố")
    expect(publicDecree93Prompt?.promptVi).toContain("Điều 22–24")

    const publicZeroCustodyPrompt = QUICK_PROMPTS_BY_MODE.public.find((p) => p.id === "public-zero-custody")
    expect(publicZeroCustodyPrompt?.promptVi).toContain("Mô hình nền tảng không giữ tiền quyên góp")

    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(String(metadata.description ?? "")).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(text).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)

    for (const faq of [...ASSISTANT_PAGE_FAQS, ...fullFaqs]) {
      expect(faq.question).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(faq.answer).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(faq.question).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
      expect(faq.answer).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
    }

    for (const prompts of Object.values(QUICK_PROMPTS_BY_MODE)) {
      for (const prompt of prompts) {
        expect(prompt.labelVi).not.toMatch(FORBIDDEN_JARGON_REGEX)
        expect(prompt.promptVi).not.toMatch(FORBIDDEN_JARGON_REGEX)
        expect(prompt.labelVi).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
        expect(prompt.promptVi).not.toMatch(FORBIDDEN_VENDOR_JARGON_REGEX)
      }
    }
  })

  it("gates /tro-ly copy truthfully across Safe Mode (0 banks), ACB-only (1 bank), and partial rollout (DOS/Give#886)", async () => {
    // 1. Safe Mode (0 banks)
    stubTingeeEnv({ configured: false })
    const safeRender = await renderPublicAssistantPage()
    expect(safeRender.html).toContain("47 ngân hàng tại Việt Nam")
    expect(safeRender.html).not.toContain("15 ngân hàng")
    expect(safeRender.html).not.toContain("dưới 60 giây")
    expect(safeRender.doc.querySelector("#assistant-realtime-banks-info")).toBeNull()
    expect(ASSISTANT_PAGE_FAQS[0].answer).not.toContain("15 ngân hàng")
    expect(ASSISTANT_PAGE_FAQS[0].answer).not.toContain("dưới 60 giây")

    // 2. Prod default: ACB-only (1 bank)
    stubTingeeEnv({ configured: true })
    const acbRender = await renderPublicAssistantPage()
    expect(acbRender.html).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbRender.html).not.toContain("15 ngân hàng")
    expect(acbRender.html).not.toContain("tài khoản định danh VA")
    const acbInfo = acbRender.doc.querySelector("#assistant-realtime-banks-info")
    expect(acbInfo).not.toBeNull()
    expect(acbInfo?.textContent).toContain("ACB")
    expect(acbInfo?.textContent).not.toContain("ShinhanBank")
    expect(acbInfo?.textContent).not.toContain("Co-opBank")

    // 3. Partial rollout (2 banks: ACB + VPBank)
    stubTingeeEnv({ configured: true, enabledBanks: "970416,970432" })
    const partialRender = await renderPublicAssistantPage()
    expect(partialRender.html).toContain("dưới 60 giây cho 2 ngân hàng")
    expect(partialRender.html).not.toContain("15 ngân hàng")
    const partialInfo = partialRender.doc.querySelector("#assistant-realtime-banks-info")
    expect(partialInfo?.textContent).toContain("ACB")
    expect(partialInfo?.textContent).toContain("VPBank (cá nhân)")
    expect(partialInfo?.textContent).not.toContain("Vietcombank")
  })

  it("deep-links ?role=donor|organizer|csr against a closed allowlist and safely falls back to donor (DOS/Give#1199)", async () => {
    // Pure allowlist helper coverage
    expect(resolveInitialAssistantRole("donor")).toBe("donor")
    expect(resolveInitialAssistantRole("organizer")).toBe("organizer")
    expect(resolveInitialAssistantRole("csr")).toBe("csr")
    expect(resolveInitialAssistantRole("  ORGANIZER  ")).toBe("organizer")
    expect(resolveInitialAssistantRole(["csr", "donor"])).toBe("csr")
    expect(resolveInitialAssistantRole(["invalid", "csr"])).toBe("donor")
    expect(resolveInitialAssistantRole(undefined)).toBe("donor")
    expect(resolveInitialAssistantRole("")).toBe("donor")
    expect(resolveInitialAssistantRole("admin")).toBe("donor")
    expect(resolveInitialAssistantRole("__proto__")).toBe("donor")
    expect(resolveInitialAssistantRole("<script>alert(1)</script>")).toBe("donor")

    // SSR output for ?role=donor
    const donorRender = await renderPublicAssistantPage({ role: "donor" })
    expect(donorRender.doc.querySelector('[data-role-tab="donor"]')?.getAttribute("aria-selected")).toBe("true")
    expect(donorRender.doc.querySelector('[data-role-tab="organizer"]')?.getAttribute("aria-selected")).toBe("false")
    expect(donorRender.doc.querySelector('[data-role-tab="csr"]')?.getAttribute("aria-selected")).toBe("false")
    expect(donorRender.doc.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("donor")

    // SSR output for ?role=organizer
    const organizerRender = await renderPublicAssistantPage({ role: "organizer" })
    expect(organizerRender.doc.querySelector('[data-role-tab="organizer"]')?.getAttribute("aria-selected")).toBe("true")
    expect(organizerRender.doc.querySelector('[data-role-tab="donor"]')?.getAttribute("aria-selected")).toBe("false")
    expect(organizerRender.doc.querySelector('[data-role-tab="csr"]')?.getAttribute("aria-selected")).toBe("false")
    expect(organizerRender.doc.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("organizer")
    expect(organizerRender.html).toContain("Cần chuẩn bị gì khi mở chiến dịch?")

    // SSR output for ?role=csr
    const csrRender = await renderPublicAssistantPage({ role: "csr" })
    expect(csrRender.doc.querySelector('[data-role-tab="csr"]')?.getAttribute("aria-selected")).toBe("true")
    expect(csrRender.doc.querySelector('[data-role-tab="donor"]')?.getAttribute("aria-selected")).toBe("false")
    expect(csrRender.doc.querySelector('[data-role-tab="organizer"]')?.getAttribute("aria-selected")).toBe("false")
    expect(csrRender.doc.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("csr")
    expect(csrRender.html).toContain("Tài trợ đối ứng 1:1 hoạt động ra sao?")

    // SSR output for missing ?role=
    const missingRender = await renderPublicAssistantPage()
    expect(missingRender.doc.querySelector('[data-role-tab="donor"]')?.getAttribute("aria-selected")).toBe("true")
    expect(missingRender.doc.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("donor")

    // SSR output for invalid ?role=
    const invalidRender = await renderPublicAssistantPage({ role: "admin" })
    expect(invalidRender.doc.querySelector('[data-role-tab="donor"]')?.getAttribute("aria-selected")).toBe("true")
    expect(invalidRender.doc.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("donor")
  })
})
