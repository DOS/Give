import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { containsGvCode } from "@/lib/give-share-origin"
import type { OpenLedgerRealtimeCoverage, OpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import type { PlatformStats } from "@/lib/platform-stats"
import { PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL } from "@/lib/platform-transparency-share"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

const state = vi.hoisted(() => ({
  stats: null as PlatformStats | null,
  openLedger: null as OpenTransparencyLedger | null,
  realtimeCoverage: null as OpenLedgerRealtimeCoverage | null,
  loadCalls: 0,
}))

vi.mock("@/lib/platform-stats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/platform-stats")>()
  return {
    ...actual,
    loadPlatformStats: async () => {
      state.loadCalls += 1
      return state.stats
    },
  }
})

vi.mock("@/lib/open-transparency-ledger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/open-transparency-ledger")>()
  return {
    ...actual,
    loadOpenTransparencyLedger: async () => state.openLedger,
    loadOpenLedgerRealtimeCoverage: async (
      ledger: Pick<OpenTransparencyLedger, "campaigns">,
      realtimeSummary = getPublicTingeeRealtimeSummary()
    ) => {
      if (state.realtimeCoverage) {
        return actual.computeOpenLedgerRealtimeCoverage({
          campaigns: ledger.campaigns,
          realtimeSummary,
          realtimeCampaignIds: state.realtimeCoverage.realtimeCampaignIds,
          coverageUnavailable: state.realtimeCoverage.coverageUnavailable,
        })
      }
      return actual.computeOpenLedgerRealtimeCoverage({
        campaigns: ledger.campaigns,
        realtimeSummary,
        realtimeCampaignIds: new Set(),
      })
    },
  }
})

const pageModule = await import("./page")
const { default: TransparencyPage, generateMetadata, buildTransparencyFaqs, TRANSPARENCY_FAQS } = pageModule

function stubTingeeEnv(config: { configured: boolean; enabledBanks?: string }): void {
  vi.stubEnv("TINGEE_CLIENT_ID", config.configured ? "client-test" : "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", config.configured ? "secret-test" : "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", config.enabledBanks ?? "")
}

const window = new Window()
const parser = new window.DOMParser()

async function renderPage() {
  const element = await TransparencyPage()
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  state.loadCalls = 0
  state.stats = null
  state.openLedger = null
  state.realtimeCoverage = null
  stubTingeeEnv({ configured: false })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("TransparencyPage (/minh-bach, DOS/Give#376)", () => {
  it("omits dead route revalidate and exports dynamic canonical/OpenGraph/Twitter metadata across runtime Tingee states", () => {
    expect("revalidate" in pageModule).toBe(false)

    const expectedOgImages = [
      {
        url: "/minh-bach/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Minh bạch & Sổ cái công khai · Give",
      },
    ]

    // Safe Mode (unconfigured)
    const safeMetadata = generateMetadata()
    expect(safeMetadata.title).toBe("Minh bạch & Sổ cái công khai")
    expect(safeMetadata.description).toContain("các ngân hàng tại Việt Nam")
    expect(safeMetadata.description).not.toContain("NAPAS")
    expect(safeMetadata.description).not.toContain("DOSafe")
    expect(safeMetadata.description).not.toContain("dưới 60 giây")
    expect(safeMetadata.description).not.toContain("15 ngân hàng")
    expect(safeMetadata.alternates?.canonical).toBe("/minh-bach")
    expect(safeMetadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: "Minh bạch & Sổ cái công khai · Give",
      description: safeMetadata.description,
      url: "/minh-bach",
      images: expectedOgImages,
    })
    expect(safeMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Minh bạch & Sổ cái công khai · Give",
      description: safeMetadata.description,
      images: ["/minh-bach/opengraph-image"],
    })
    expect(JSON.stringify(safeMetadata)).not.toMatch(/DOS\s*Claw|DOSafe|\bNAPAS\d*\b|Tingee/i)

    // Prod default: ACB-only (1 bank)
    stubTingeeEnv({ configured: true })
    const acbMetadata = generateMetadata()
    expect(acbMetadata.description).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbMetadata.description).toContain("các ngân hàng tại Việt Nam")
    expect(acbMetadata.description).not.toContain("NAPAS")
    expect(acbMetadata.description).not.toContain("15 ngân hàng")
    expect(acbMetadata.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(acbMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      description: acbMetadata.description,
      images: ["/minh-bach/opengraph-image"],
    })

    // Full 15-bank rollout
    stubTingeeEnv({ configured: true, enabledBanks: ALL_LINKABLE_TINGEE_BANK_BINS.join(",") })
    const fullMetadata = generateMetadata()
    expect(fullMetadata.description).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(fullMetadata.description).toContain("các ngân hàng tại Việt Nam")
    expect(fullMetadata.description).not.toContain("NAPAS")
    expect(fullMetadata.openGraph).toMatchObject({
      images: expectedOgImages,
    })
    expect(fullMetadata.twitter).toMatchObject({
      card: "summary_large_image",
      description: fullMetadata.description,
      images: ["/minh-bach/opengraph-image"],
    })
  })

  it("renders live platform aggregates, both Give/Back 3-step flows, Decree 93/2021 rules, CSV/PDF verification, and FAQPage JSON-LD under full 15-bank config", async () => {
    stubTingeeEnv({ configured: true, enabledBanks: ALL_LINKABLE_TINGEE_BANK_BINS.join(",") })
    const metadata = generateMetadata()
    const expectedFaqs = buildTransparencyFaqs(getPublicTingeeRealtimeSummary())
    state.stats = {
      publicCampaignCount: 12,
      liveCampaignCount: 4,
      giveCampaignCount: 9,
      backCampaignCount: 3,
      totalVerifiedInflowVnd: 450_000_000,
      totalDisbursedVnd: 200_000_000,
      totalExplainedOutVnd: 180_000_000,
      totalUnexplainedOutCount: 2,
      disbursementsExplainedPercent: 90,
      totalSupportersCount: 310,
      totalBackersCount: 45,
      totalContributorsCount: 355,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { html, doc } = await renderPage()
    expect(state.loadCalls).toBe(1)

    // KPI strip live values (accessible <section aria-labelledby>, not generic <div>)
    const ledger = doc.querySelector('section#so-lieu-thuc[data-platform-ledger="live"]')
    expect(ledger).toBeTruthy()
    expect(ledger?.getAttribute("aria-labelledby")).toBe("platform-ledger-heading")
    expect(ledger?.className.split(/\s+/)).toContain("scroll-mt-24")

    // Mobile jump-nav bar (DOS/Give#1096): 4 compact links matching scroll-mt-24 section targets
    const jumpNav = doc.querySelector("nav[data-jump-nav]")
    expect(jumpNav).not.toBeNull()
    expect(jumpNav?.getAttribute("aria-label")).toBe("Điều hướng nhanh trang minh bạch")
    const jumpLinks = Array.from(jumpNav?.querySelectorAll("a") ?? [])
    expect(
      jumpLinks.map((a) => ({
        href: a.getAttribute("href"),
        label: a.textContent?.trim(),
      }))
    ).toEqual([
      { href: "#so-lieu-thuc", label: "Số liệu thực" },
      { href: "#hai-cach", label: "Cách tiền đi" },
      { href: "#kiem-chung", label: "Tự kiểm chứng" },
      { href: "#hoi-dap", label: "Hỏi đáp" },
    ])
    for (const link of jumpLinks) {
      expect(link.className).toContain("min-h-11")
      const targetId = link.getAttribute("href")?.slice(1) ?? ""
      const targetEl = doc.querySelector(`#${targetId}`)
      expect(targetEl, `Missing jump-nav target #${targetId}`).not.toBeNull()
      expect(targetEl?.className.split(/\s+/)).toContain("scroll-mt-24")
    }
    expect(doc.querySelector('[data-ledger-metric="public-campaigns"]')?.textContent?.trim()).toBe("12")
    expect(doc.querySelector('[data-ledger-metric="verified-inflow"]')?.textContent?.trim()).toBe("450.000.000 ₫")
    expect(doc.querySelector('[data-ledger-metric="disbursements-explained"]')?.textContent?.trim()).toBe("90%")
    expect(doc.querySelector('[data-ledger-metric="contributors"]')?.textContent?.trim()).toBe("355")
    expect(html).toContain("4 chiến dịch đang gây quỹ")
    expect(html).toContain("còn 2 khoản chưa giải trình")
    expect(html).toContain("310 ủng hộ · 45 đồng hành")
    expect(doc.querySelector("[data-ledger-scope-notes]")).toBeNull()

    // Core sections & copy (aligned with real public_statement / CSV export behavior)
    expect(doc.querySelector("h1")?.textContent).toContain("Give không giữ tiền")
    expect(html).toContain("Từ thiện (Give)")
    expect(html).toContain("Dự án sáng tạo (Back)")
    expect(html).toContain("Nghị định 93/2021")
    expect(html).toContain("GVA7K3M9P")
    expect(html).toContain("Mốc mục tiêu")
    expect(html).toContain("Tải CSV sao kê")
    expect(html).toContain("In / Lưu PDF")
    expect(html).toContain("Chưa khớp với lượt ủng hộ nào")
    expect(html).toContain("hi@give.vn")

    // Contextual Decree 93 checklist and AI & DOSafe checker cross-links inside #co-che with 44px touch targets (DOS/Give#545, DOS/Give#558).
    const mechanismSection = doc.querySelector("section#co-che")
    expect(mechanismSection).not.toBeNull()
    const mechanismItems = Array.from(mechanismSection?.querySelectorAll("ul > li") ?? [])
    expect(mechanismItems).toHaveLength(4)
    for (const item of mechanismItems) {
      expect(item.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const flowPanels = Array.from(doc.querySelectorAll("section#hai-cach > div.grid > div"))
    expect(flowPanels).toHaveLength(2)
    for (const panel of flowPanels) {
      expect(panel.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }
    const verifySteps = Array.from(doc.querySelectorAll("section#kiem-chung ol > li"))
    expect(verifySteps).toHaveLength(3)
    for (const step of verifySteps) {
      expect(step.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["grid", "row-span-3", "grid-rows-subgrid", "gap-y-0"])
      )
    }

    // Decree 93 SHA-256 Dossier Integrity Verifier mounts inside progressive auditor <details> in #kiem-chung-ho-so right after #kiem-chung (DOS/Give#709, DOS/Give#1096)
    const verifySection = doc.querySelector("section#kiem-chung")
    const dossierSection = doc.querySelector("section#kiem-chung-ho-so")
    const faqSection = doc.querySelector("section#hoi-dap")
    expect(dossierSection).not.toBeNull()
    expect(dossierSection?.getAttribute("aria-labelledby")).toBe("kiem-chung-ho-so-heading")
    expect(dossierSection?.className.split(/\s+/)).toContain("scroll-mt-24")
    expect(verifySection?.nextElementSibling).toBe(dossierSection)
    expect(dossierSection?.nextElementSibling).toBe(faqSection)
    expect(dossierSection?.querySelector("h2")?.textContent).toContain("Kiểm chứng toàn vẹn hồ sơ Nghị định 93")
    const auditorDetails = dossierSection?.querySelector('details[data-auditor-disclosure="dossier-verifier"]')
    expect(auditorDetails).not.toBeNull()
    expect(auditorDetails?.hasAttribute("open")).toBe(false)
    expect(auditorDetails?.querySelector("summary")?.className).toContain("min-h-11")
    expect(auditorDetails?.querySelector("[data-dossier-verifier]")).not.toBeNull()
    expect(auditorDetails?.querySelector('[data-dossier-demo="valid"]')?.textContent).toContain("Thử hồ sơ mẫu hợp lệ")
    expect(auditorDetails?.querySelector('[data-dossier-demo="tampered"]')?.textContent).toContain(
      "Thử hồ sơ bị sửa 1 ký tự"
    )
    expect(dossierSection?.querySelectorAll("details")).toHaveLength(1)
    expect(doc.querySelectorAll("details")).toHaveLength(TRANSPARENCY_FAQS.length + 3)
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    const decree93Link = mechanismSection?.querySelector('a[href="/nghi-dinh-93"]')
    expect(decree93Link).not.toBeNull()
    expect(decree93Link?.textContent).toContain("Tự kiểm tra Nghị định 93")
    expect(decree93Link?.className).toContain("min-h-11")
    expect(decree93Link?.className).not.toContain("btn-primary")
    const aiCheckerLink = mechanismSection?.querySelector('a[href="/kiem-tra"]')
    expect(aiCheckerLink).not.toBeNull()
    expect(aiCheckerLink?.textContent?.trim()).toBe("Kiểm tra rủi ro AI →")
    expect(aiCheckerLink?.textContent).not.toContain("DOSafe")
    expect(aiCheckerLink?.className).toContain("min-h-11")
    expect(aiCheckerLink?.className).toContain("link")
    expect(aiCheckerLink?.className).not.toContain("btn-primary")

    // Direct 1-click statement checker link inside #kiem-chung + progressive-disclosure InfoTips (DOS/Give#821).
    const statementCheckerLink = verifySection?.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(statementCheckerLink).not.toBeNull()
    expect(statementCheckerLink?.textContent).toContain("Kiểm tra sao kê")
    expect(statementCheckerLink?.className).toContain("min-h-11")
    expect(statementCheckerLink?.className).toContain("link")
    expect(statementCheckerLink?.className).not.toContain("btn-primary")
    const statementGuideLink = verifySection?.querySelector('a[href="/huong-dan/sao-ke-cong-khai"]')
    expect(statementGuideLink).not.toBeNull()
    expect(statementGuideLink?.getAttribute("data-guide-deep-link")).toBe("sao-ke-cong-khai")
    expect(statementGuideLink?.className).toContain("min-h-11")
    expect(statementGuideLink?.className).toContain("link")
    expect(statementGuideLink?.className).toContain("print:hidden")
    expect(statementGuideLink?.className).not.toContain("btn-primary")
    // Suspicious-transaction reporting row stays stacked at all widths so desktop text is not squeezed (DOS/Give#1620).
    const suspiciousNote = Array.from(verifySection?.querySelectorAll("p") ?? []).find((p) =>
      p.textContent?.includes("Phát hiện giao dịch bất thường hoặc chứng từ sai lệch?")
    )
    expect(suspiciousNote).toBeDefined()
    expect(suspiciousNote?.className.split(/\s+/)).toContain("max-w-[68ch]")
    const suspiciousRow = suspiciousNote?.parentElement
    const suspiciousRowClasses = suspiciousRow?.className.split(/\s+/) ?? []
    expect(suspiciousRowClasses).toEqual(expect.arrayContaining(["flex", "flex-col"]))
    expect(suspiciousRowClasses).not.toContain("lg:flex-row")
    expect(suspiciousRowClasses).not.toContain("lg:items-center")
    expect(suspiciousRowClasses).not.toContain("lg:justify-between")
    expect(suspiciousNote?.nextElementSibling?.querySelectorAll("a")).toHaveLength(3)
    expect(mechanismSection?.querySelector("#mechanism-immutable-ledger-info")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    const realtimeBanksInfo = mechanismSection?.querySelector("#mechanism-realtime-banks-info")
    expect(realtimeBanksInfo?.getAttribute("data-slot")).toBe("infotip-popover")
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
      expect(realtimeBanksInfo?.textContent).toContain(bank)
    }
    expect(html).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(html).toContain("đối soát chéo chống trùng")
    expect(html).not.toContain("Give chỉ ghi nhận giao dịch từ sao kê ngân hàng")
    expect(verifySection?.querySelector("#verify-step-search-info")?.getAttribute("data-slot")).toBe("infotip-popover")
    for (const trigger of Array.from(doc.querySelectorAll('[data-slot="infotip-trigger"]'))) {
      const label = trigger.getAttribute("aria-label")?.trim() ?? ""
      expect(label.length).toBeGreaterThan(10)
      expect(label).not.toMatch(/^[?i]$/i)
    }
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(doc.querySelector("#kiem-chung-ho-so")?.textContent).toContain("100% cục bộ ngay trên trình duyệt của bạn")
    const ariaLabels = Array.from(doc.querySelectorAll("[aria-label]"))
      .map((el) => el.getAttribute("aria-label") ?? "")
      .join(" ")
    const allJsonLdText = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      .map((script) => script.textContent ?? "")
      .join("\n")
    for (const copy of [
      doc.body.textContent ?? "",
      ariaLabels,
      String(metadata.title ?? ""),
      String(metadata.description ?? ""),
      allJsonLdText,
    ]) {
      expect(copy).not.toMatch(
        /\bNAPAS\b|DOSafe|zero-custody|append-only|all-or-nothing|zero-PII|Web\s*Crypto|UTF-8\s*BOM|webhook|HMAC-SHA512|sub-merchant|Master Merchant|(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])/iu
      )
    }

    // Dataset + BreadcrumbList + FAQPage JSON-LD scripts
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    expect(scripts).toHaveLength(3)
    const parsedScripts = scripts.map((script) => JSON.parse(script.textContent ?? ""))
    const datasetLd = parsedScripts.find((item) => item["@type"] === "Dataset")
    const breadcrumbLd = parsedScripts.find((item) => item["@type"] === "BreadcrumbList")
    const faqLd = parsedScripts.find((item) => item["@type"] === "FAQPage")

    expect(datasetLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Dataset",
      url: "https://give.vn/minh-bach",
      inLanguage: "vi",
      isAccessibleForFree: true,
      publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
      distribution: [
        { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: "https://give.vn/minh-bach/export" },
        {
          "@type": "DataDownload",
          encodingFormat: "application/json",
          contentUrl: "https://give.vn/minh-bach/ledger.json",
        },
      ],
    })
    expect("dateModified" in datasetLd).toBe(false)

    expect(breadcrumbLd).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Minh bạch & Sổ cái công khai", item: "https://give.vn/minh-bach" },
      ],
    })

    expect(faqLd["@context"]).toBe("https://schema.org")
    expect(faqLd["@type"]).toBe("FAQPage")
    expect(faqLd.mainEntity).toHaveLength(expectedFaqs.length)
    expect(faqLd.mainEntity[0]).toEqual({
      "@type": "Question",
      name: expectedFaqs[0].question,
      acceptedAnswer: {
        "@type": "Answer",
        text: expectedFaqs[0].answer,
      },
    })
  })

  it("gates public realtime copy truthfully across Safe Mode (0 banks), ACB-only (1 bank), and partial rollout (DOS/Give#886)", async () => {
    // 1. Safe Mode (0 banks)
    stubTingeeEnv({ configured: false })
    const safeRender = await renderPage()
    expect(safeRender.html).toContain("các ngân hàng tại Việt Nam")
    expect(safeRender.html).not.toContain("NAPAS")
    expect(safeRender.html).not.toContain("DOSafe")
    expect(safeRender.html).not.toContain("15 ngân hàng")
    expect(safeRender.html).not.toContain("dưới 60 giây")
    expect(safeRender.doc.querySelector("#mechanism-realtime-banks-info")).toBeNull()
    expect(TRANSPARENCY_FAQS[0].answer).toContain("các ngân hàng tại Việt Nam")
    expect(TRANSPARENCY_FAQS[0].answer).not.toContain("NAPAS")
    expect(TRANSPARENCY_FAQS[0].answer).not.toContain("15 ngân hàng")
    expect(TRANSPARENCY_FAQS[0].answer).not.toContain("dưới 60 giây")

    // 2. Prod default: ACB-only (1 bank)
    stubTingeeEnv({ configured: true })
    const acbRender = await renderPage()
    expect(acbRender.html).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbRender.html).not.toContain("NAPAS")
    expect(acbRender.html).not.toContain("DOSafe")
    expect(acbRender.html).not.toContain("15 ngân hàng")
    expect(acbRender.html).not.toContain("tài khoản định danh VA")
    const acbInfo = acbRender.doc.querySelector("#mechanism-realtime-banks-info")
    expect(acbInfo).not.toBeNull()
    expect(acbInfo?.textContent).toContain("ACB")
    expect(acbInfo?.textContent).not.toContain("NAPAS")
    expect(acbInfo?.textContent).not.toContain("ShinhanBank")
    expect(acbInfo?.textContent).not.toContain("Co-opBank")

    // 3. Partial rollout (3 banks: ACB + TPBank + Vietcombank)
    stubTingeeEnv({ configured: true, enabledBanks: "970416,970423,970436" })
    const partialRender = await renderPage()
    expect(partialRender.html).toContain("dưới 60 giây cho 3 ngân hàng")
    expect(partialRender.html).not.toContain("15 ngân hàng")
    const partialInfo = partialRender.doc.querySelector("#mechanism-realtime-banks-info")
    expect(partialInfo?.textContent).toContain("ACB")
    expect(partialInfo?.textContent).toContain("TPBank")
    expect(partialInfo?.textContent).toContain("Vietcombank (cá nhân)")
    expect(partialInfo?.textContent).not.toContain("VPBank")
  })

  it("renders graceful empty/zero state with '—' for disbursement percentage when no disbursements exist", async () => {
    state.stats = {
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      giveCampaignCount: 0,
      backCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
      totalSupportersCount: 0,
      totalBackersCount: 0,
      totalContributorsCount: 0,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const { html, doc } = await renderPage()
    expect(doc.querySelector('[data-platform-ledger="live"]')).toBeTruthy()
    expect(doc.querySelector('[data-ledger-metric="public-campaigns"]')?.textContent?.trim()).toBe("0")
    expect(doc.querySelector('[data-ledger-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(doc.querySelector('[data-ledger-metric="disbursements-explained"]')?.textContent?.trim()).toBe("—")
    expect(doc.querySelector('[data-ledger-metric="contributors"]')?.textContent?.trim()).toBe("0")
    expect(html).toContain("Chưa phát sinh khoản chi")
    expect(html).not.toContain("NaN")
  })

  it("fails open cleanly to the full static transparency charter when loadPlatformStats returns null", async () => {
    state.stats = null

    const { html, doc } = await renderPage()
    expect(doc.querySelector('[data-platform-ledger="unavailable"]')).toBeTruthy()
    expect(doc.querySelector('[data-ledger-metric="public-campaigns"]')?.textContent?.trim()).toBe("—")
    expect(doc.querySelector('[data-ledger-metric="verified-inflow"]')?.textContent?.trim()).toBe("—")
    expect(doc.querySelector('[data-ledger-metric="disbursements-explained"]')?.textContent?.trim()).toBe("—")
    expect(doc.querySelector('[data-ledger-metric="contributors"]')?.textContent?.trim()).toBe("—")
    expect(html).toContain("Số liệu trực tiếp tạm thời chưa tải được")
    // Full static guide and FAQ still render
    expect(html).toContain("Hai hình thức gây quỹ, cùng một chuẩn minh bạch")
    expect(html).toContain("Ai cũng có thể tự kiểm chứng độc lập")
    expect(doc.querySelectorAll("details")).toHaveLength(TRANSPARENCY_FAQS.length + 3)
  })

  it("shows scope notes when data is truncated or non-VND campaigns are excluded from VND totals", async () => {
    state.stats = {
      publicCampaignCount: 5000,
      liveCampaignCount: 120,
      giveCampaignCount: 4000,
      backCampaignCount: 1000,
      totalVerifiedInflowVnd: 10_000_000_000,
      totalDisbursedVnd: 8_000_000_000,
      totalExplainedOutVnd: 8_000_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      totalSupportersCount: 9000,
      totalBackersCount: 1500,
      totalContributorsCount: 10500,
      excludedNonVndCampaignCount: 3,
      isTruncated: true,
    }

    const { doc } = await renderPage()
    const note = doc.querySelector("[data-ledger-scope-notes]")?.textContent ?? ""
    expect(note).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(note).toContain("3 chiến dịch dùng đơn vị tiền khác")
  })

  it("renders truthful M2 <60s live campaign coverage with InfoTip and fails closed in Safe Mode or 0 linked campaigns (DOS/Give#893)", async () => {
    const baseStats: PlatformStats = {
      publicCampaignCount: 6,
      liveCampaignCount: 4,
      giveCampaignCount: 5,
      backCampaignCount: 1,
      totalVerifiedInflowVnd: 120_000_000,
      totalDisbursedVnd: 40_000_000,
      totalExplainedOutVnd: 40_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      totalSupportersCount: 80,
      totalBackersCount: 10,
      totalContributorsCount: 90,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }
    const sampleLedger: OpenTransparencyLedger = {
      schemaVersion: "1.0",
      generatedAt: "2026-12-18T12:00:00.000Z",
      limit: 5000,
      isTruncated: false,
      summary: {
        publicCampaignCount: 6,
        liveCampaignCount: 4,
        giveCampaignCount: 5,
        backCampaignCount: 1,
        totalVerifiedInflowVnd: 120_000_000,
        totalDisbursedVnd: 40_000_000,
        totalExplainedOutVnd: 40_000_000,
        totalUnexplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalRefundedVnd: 0,
        totalRefundOwedVnd: 0,
        totalSupportersCount: 80,
        totalBackersCount: 10,
        totalContributorsCount: 90,
        publishedImpactReportCount: 1,
        excludedNonVndCampaignCount: 0,
      },
      byType: [],
      byCategory: [],
      campaigns: [
        { id: "c-1", status: "live" },
        { id: "c-2", status: "live" },
        { id: "c-3", status: "live" },
        { id: "c-4", status: "live" },
        { id: "c-5", status: "closed" },
        { id: "c-6", status: "succeeded" },
      ] as OpenTransparencyLedger["campaigns"],
    }

    state.stats = baseStats
    state.openLedger = sampleLedger
    state.realtimeCoverage = {
      isRealtimeEnabled: true,
      coverageUnavailable: false,
      enabledBankCount: 1,
      realAccountBankCount: 1,
      vaBankCount: 0,
      enabledBanks: [],
      liveCampaignCount: 4,
      realtimeLiveCampaignCount: 3,
      realtimeLiveCampaignSharePercent: 75,
      realtimeCampaignIds: new Set(["c-1", "c-2", "c-3"]),
    }

    // 1. Safe Mode: omits realtime coverage strip completely
    stubTingeeEnv({ configured: false })
    const safeRender = await renderPage()
    expect(safeRender.doc.querySelector("[data-realtime-coverage]")).toBeNull()
    expect(safeRender.html).not.toContain("dưới 60 giây")

    // 2. Configured (ACB-only) with 3/4 linked campaigns -> 75% + accessible InfoTip + plain Vietnamese
    stubTingeeEnv({ configured: true })
    const activeRender = await renderPage()
    const activeStrip = activeRender.doc.querySelector('[data-realtime-coverage="active"]')
    expect(activeStrip).not.toBeNull()
    expect(activeStrip?.querySelector('[data-ledger-metric="realtime-coverage"]')?.textContent?.trim()).toBe(
      "3/4 chiến dịch đang gây quỹ (75%)"
    )
    expect(activeStrip?.textContent).toContain("ngân hàng ACB")
    expect(activeStrip?.textContent).not.toContain("15 ngân hàng")
    expect(activeStrip?.textContent).not.toContain("tài khoản định danh VA")
    const tip = activeStrip?.querySelector("#ledger-realtime-coverage-info")
    expect(tip?.getAttribute("data-slot")).toBe("infotip-popover")
    const tipTrigger = activeStrip?.querySelector('[data-slot="infotip-trigger"]')
    expect((tipTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(activeStrip?.textContent ?? "").not.toMatch(
      /\bNAPAS\b|DOSafe|zero-custody|append-only|zero-PII|webhook|HMAC-SHA512|sub-merchant|Master Merchant|(?<![\p{L}\p{N}_])PII(?![\p{L}\p{N}_])/iu
    )

    // 3. Configured with 0/4 linked campaigns -> fails closed to 0 without inflated claims
    state.realtimeCoverage = {
      ...state.realtimeCoverage,
      realtimeLiveCampaignCount: 0,
      realtimeLiveCampaignSharePercent: 0,
      realtimeCampaignIds: new Set(),
    }
    const zeroRender = await renderPage()
    const zeroStrip = zeroRender.doc.querySelector('[data-realtime-coverage="zero"]')
    expect(zeroStrip).not.toBeNull()
    expect(zeroStrip?.querySelector('[data-ledger-metric="realtime-coverage"]')?.textContent?.trim()).toBe(
      "0/4 chiến dịch đang gây quỹ"
    )
    expect(zeroStrip?.querySelector('[data-ledger-metric="realtime-coverage"]')?.textContent).not.toContain("%")
    expect(zeroStrip?.textContent).toContain("Chưa có chiến dịch đang gây quỹ nào liên kết")

    // 4. Configured with 0 live campaigns -> honest empty state
    state.openLedger = { ...sampleLedger, campaigns: [] }
    const emptyRender = await renderPage()
    const emptyStrip = emptyRender.doc.querySelector('[data-realtime-coverage="empty"]')
    expect(emptyStrip).not.toBeNull()
    expect(emptyStrip?.querySelector('[data-ledger-metric="realtime-coverage"]')?.textContent?.trim()).toBe(
      "0 chiến dịch đang gây quỹ"
    )

    // 5. Transient realtime lookup failure (coverageUnavailable === true) -> omits strip instead of false 0/N
    state.openLedger = sampleLedger
    state.realtimeCoverage = {
      ...state.realtimeCoverage,
      coverageUnavailable: true,
      realtimeLiveCampaignCount: null,
      realtimeLiveCampaignSharePercent: null,
      realtimeCampaignIds: new Set(),
    }
    const lookupUnavailableRender = await renderPage()
    expect(lookupUnavailableRender.doc.querySelector("[data-realtime-coverage]")).toBeNull()

    // 6. DB unavailable (openLedger === null) -> omits coverage strip cleanly
    state.openLedger = null
    const unavailableRender = await renderPage()
    expect(unavailableRender.doc.querySelector("[data-realtime-coverage]")).toBeNull()
  })

  it("renders the calm progressive-disclosure print:hidden share kit and Dataset/BreadcrumbList JSON-LD across live, unexplained, truncated/non-VND, empty, and DB-unavailable states (Give v111E, DOS/Give#1506)", async () => {
    const sampleLedger: OpenTransparencyLedger = {
      schemaVersion: "1.0",
      generatedAt: "2026-12-30T17:15:00.000Z",
      limit: 5000,
      isTruncated: false,
      summary: {
        publicCampaignCount: 12,
        liveCampaignCount: 4,
        giveCampaignCount: 9,
        backCampaignCount: 3,
        totalVerifiedInflowVnd: 450_000_000,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 199_000_000,
        totalUnexplainedOutVnd: 1_000_000,
        totalUnexplainedOutCount: 2,
        disbursementsExplainedPercent: 99,
        totalRefundedVnd: 0,
        totalRefundOwedVnd: 0,
        totalSupportersCount: 310,
        totalBackersCount: 45,
        totalContributorsCount: 355,
        publishedImpactReportCount: 2,
        excludedNonVndCampaignCount: 1,
      },
      byType: [],
      byCategory: [],
      campaigns: [],
    }

    // 1. Live stats with unexplained outflows (<= 99% cap), non-VND exclusion, truncation, and live openLedger dateModified
    state.stats = {
      publicCampaignCount: 5000,
      liveCampaignCount: 120,
      giveCampaignCount: 4000,
      backCampaignCount: 1000,
      totalVerifiedInflowVnd: 450_000_000,
      totalDisbursedVnd: 200_000_000,
      totalExplainedOutVnd: 199_000_000,
      totalUnexplainedOutCount: 2,
      disbursementsExplainedPercent: 100,
      totalSupportersCount: 310,
      totalBackersCount: 45,
      totalContributorsCount: 355,
      excludedNonVndCampaignCount: 3,
      isTruncated: true,
    }
    state.openLedger = sampleLedger
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")

    const liveRender = await renderPage()
    const shareKit = liveRender.doc.querySelector("[data-platform-share-kit]")
    expect(shareKit).not.toBeNull()
    expect(shareKit?.className).toContain("print:hidden")
    expect(shareKit?.className).not.toContain("card")
    expect(liveRender.doc.querySelectorAll(".card .card")).toHaveLength(0)

    // CopyButton routed inside ShareButtons for GA4 share_click analytics parity (DOS/Give#1513) with zero competing .btn-primary
    expect(shareKit?.querySelectorAll(".btn-primary")).toHaveLength(0)
    const shareButtons = shareKit?.querySelector("[data-share-buttons]")
    expect(shareButtons).not.toBeNull()
    const copyBtn = shareButtons?.querySelector('button[data-share-action="platform-transparency-caption"]')
    expect(copyBtn).not.toBeNull()
    expect(copyBtn?.textContent).toContain(PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL)
    expect(copyBtn?.className).toContain("min-h-11")
    const fbLink = shareButtons?.querySelector('a[data-share-action="facebook"]')
    expect(fbLink?.getAttribute("href")).toContain(encodeURIComponent("/minh-bach"))

    // 1-click 1080x1080 PNG Platform Transparency Proof Card button mounted beside ShareButtons (Give v116B, DOS/Give#1556)
    const exportCardBtn = shareKit?.querySelector("button[data-export-platform-card]")
    expect(exportCardBtn).not.toBeNull()
    expect(exportCardBtn?.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(exportCardBtn?.className).not.toContain("btn-primary")
    expect(shareButtons?.contains(exportCardBtn!)).toBe(false)
    const exportCardStatus = shareKit?.querySelector("[data-platform-card-status]")
    expect(exportCardStatus?.getAttribute("aria-live")).toBe("polite")
    expect(exportCardStatus?.className).toContain("min-h-5")

    // Collapsed-by-default <details> preview with accessible <summary> (zero headings/buttons, focus-visible:outline-primary)
    const previewDetails = shareKit?.querySelector("details[data-platform-share-preview]")
    expect(previewDetails).not.toBeNull()
    expect(previewDetails?.hasAttribute("open")).toBe(false)
    const summary = previewDetails?.querySelector("summary")
    expect(summary).not.toBeNull()
    expect(summary?.className).toContain("min-h-11")
    expect(summary?.className).toContain("focus-visible:outline-primary")
    expect(summary?.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    const previewText = previewDetails?.querySelector("[data-platform-share-caption-preview]")?.textContent ?? ""
    expect(previewText).toContain("5.000 chiến dịch công khai (120 đang gây quỹ)")
    expect(previewText).toContain("450.000.000 ₫")
    expect(previewText).toContain("Chi tiêu đã giải trình: 99%")
    expect(previewText).not.toContain("100%")
    expect(previewText).toContain("còn 2 khoản chi chưa giải trình công khai")
    expect(previewText).toContain("3 chiến dịch dùng đơn vị ngoài VND")
    expect(previewText).toContain("mới tổng hợp 5.000 chiến dịch công khai đầu tiên")
    expect(previewText).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(previewText).toContain("https://give.vn/minh-bach")
    expect(previewText).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(detectTextPiiKinds(previewText)).toEqual([])
    expect(containsGvCode(previewText)).toBe(false)

    // Collapsible live embed disclosure mounted inside share kit (Give v113E, DOS/Give#1528)
    const embedDetails = shareKit?.querySelector("details[data-platform-embed-disclosure]")
    expect(embedDetails).not.toBeNull()
    expect(embedDetails?.hasAttribute("open")).toBe(false)
    expect(embedDetails?.className).toContain("print:hidden")
    const embedSummary = embedDetails?.querySelector("summary")
    expect(embedSummary?.textContent).toContain("Nhúng bảng minh bạch Give.vn lên website / báo chí")
    expect(embedSummary?.className).toContain("min-h-11")
    expect(embedSummary?.className).toContain("focus-visible:outline-primary")
    expect(embedSummary?.querySelector("h1, h2, h3, h4, button, a")).toBeNull()
    const embedCode = embedDetails?.querySelector("textarea[data-platform-embed-code]")?.textContent ?? ""
    expect(embedCode).toContain('src="https://give.vn/embed/minh-bach"')
    expect(embedDetails?.querySelector('button[data-share-action="platform-embed-snippet"]')).not.toBeNull()
    expect(embedDetails?.querySelector('button[popovertarget="platform-embed-kit-info"]')).not.toBeNull()
    expect(embedDetails?.querySelector("iframe[data-platform-embed-preview-frame]")).toBeNull()

    // Dataset JSON-LD includes verified openLedger.generatedAt when live
    const liveScripts = Array.from(liveRender.doc.querySelectorAll('script[type="application/ld+json"]')).map((el) =>
      JSON.parse(el.textContent ?? "")
    )
    const liveDataset = liveScripts.find((item) => item["@type"] === "Dataset")
    expect(liveDataset?.dateModified).toBe("2026-12-30T17:15:00.000Z")

    // 2. Empty (0 public campaigns) + DB unavailable (stats === null, openLedger === null)
    state.stats = {
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      giveCampaignCount: 0,
      backCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: null,
      totalSupportersCount: 0,
      totalBackersCount: 0,
      totalContributorsCount: 0,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }
    state.openLedger = null
    const emptyRender = await renderPage()
    const emptyPreview = emptyRender.doc.querySelector("[data-platform-share-caption-preview]")?.textContent ?? ""
    expect(emptyPreview).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(emptyPreview).toContain("https://give.vn/minh-bach")
    expect(emptyPreview).not.toContain("0 ₫")
    expect(emptyPreview).not.toContain("0 chiến dịch")
    expect(detectTextPiiKinds(emptyPreview)).toEqual([])
    expect(containsGvCode(emptyPreview)).toBe(false)

    state.stats = null
    state.openLedger = null
    const dbDownRender = await renderPage()
    const dbDownPreview = dbDownRender.doc.querySelector("[data-platform-share-caption-preview]")?.textContent ?? ""
    expect(dbDownPreview).toBe(emptyPreview)
    expect(dbDownRender.doc.querySelector("button[data-export-platform-card]")).not.toBeNull()
    const dbDownScripts = Array.from(dbDownRender.doc.querySelectorAll('script[type="application/ld+json"]')).map(
      (el) => JSON.parse(el.textContent ?? "")
    )
    const dbDownDataset = dbDownScripts.find((item) => item["@type"] === "Dataset")
    expect("dateModified" in dbDownDataset).toBe(false)

    // Source guard: zero raw Tailwind palette classes introduced on /minh-bach/page.tsx
    const pageSource = readFileSync(resolve(__dirname, "./page.tsx"), "utf8")
    expect(pageSource).not.toMatch(
      /\b(?:bg|text|border|ring|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    )
  })
})
