// @vitest-environment happy-dom
/**
 * Page-level tests for `/u/[handle]/report` (DOS/Give#441):
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero tokens).
 * - Strict 404 gating on invalid, reserved, whitespace, and unknown handles
 *   (including `noindex, nofollow` in `generateMetadata`).
 * - Canonical lowercase `permanentRedirect` on mixed-case handles.
 * - Exact parity with `OrganizerTransparencyScorecard`, honest VND math,
 *   Decree 93/2021 disclaimer, zero PII, safe XSS escaping.
 * - Print safety: route-scoped `@page` CSS, NO `.card` on long campaign table,
 *   `overflow-x-auto print:overflow-visible` on table wrapper, and truncation
 *   banner visible in BOTH screen and print (`print:block`, never `print:hidden`).
 * - Strict fail-closed behavior on RPC failures (including statement freshness).
 */
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const PAST_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

const notFoundMock = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  })
)

const permanentRedirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`)
  })
)

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  permanentRedirect: permanentRedirectMock,
}))

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /u/[handle]/report")
  },
}))

const { default: OrganizerReportPage, generateMetadata } = await import("./page")
const { default: OrganizerProfileErrorPage } = await import("../error")

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return {
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
          kind: "organization",
          verification_status: "verified",
          bio: "Xây trường vùng cao.\n<script>alert(1)</script>",
          created_at: "2026-10-01T00:00:00.000Z",
          legal_name: "Công ty TNHH Pháp Lý Bí Mật",
          phone: "0909888777",
          email: "secret@example.vn",
          user_id: "11111111-1111-4111-8111-111111111111",
        },
      ],
    }
  }
  if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 64 }
  if (call.target === "rpc:list_organizer_public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          slug: "xay-truong-ban-may",
          type: "give",
          title: "Xây trường Bản Mây",
          goal_amount: 100_000_000,
          ends_at: "2026-12-31T00:00:00.000Z",
          status: "live",
          created_at: "2026-11-10T00:00:00.000Z",
        },
        {
          id: PAST_ID,
          slug: "tu-sach-vung-cao",
          type: "back",
          title: "Tủ sách vùng cao",
          goal_amount: 50_000_000,
          ends_at: "2026-11-01T00:00:00.000Z",
          status: "succeeded",
          created_at: "2026-10-05T00:00:00.000Z",
        },
        {
          id: PRELAUNCH_ID,
          slug: "sap-ra-mat-bi-mat",
          type: "give",
          title: "Sắp ra mắt bí mật",
          goal_amount: 40_000_000,
          ends_at: null,
          status: "approved",
          created_at: "2026-12-01T00:00:00.000Z",
        },
      ],
    }
  }
  if (call.target === "public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 75_000_000,
          disbursable_amount: 75_000_000,
          disbursed_amount: 40_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 10_000_000,
          unexplained_out_count: 1,
          supporters_count: 18,
          other_in_amount: 5_000_000,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
        {
          id: PAST_ID,
          type: "back",
          asset: "VND",
          goal_amount: 50_000_000,
          pledged_amount: 55_000_000,
          paid_amount: 55_000_000,
          disbursable_amount: 55_000_000,
          disbursed_amount: 40_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 0,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 25,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      ],
    }
  }
  if (call.target === "campaign_impact_reports") return { data: [{ campaign_id: PAST_ID }] }
  if (call.target === "rpc:public_campaign_statement_freshness") {
    return {
      data: [{ campaign_id: LIVE_ID, last_statement_at: "2026-12-08T10:30:00.000Z" }],
    }
  }
  return undefined
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = defaultHandler
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("OrganizerReportPage security, routing & metadata (DOS/Give#441)", () => {
  it.each(["ab", "bad--slug", "admin", "campaigns", " quy-ban-may "])(
    "calls notFound() without hitting DB for invalid, reserved, or whitespace handle '%s'",
    async (badHandle) => {
      await expect(OrganizerReportPage({ params: Promise.resolve({ handle: badHandle }) })).rejects.toThrow(
        "NEXT_NOT_FOUND"
      )
      const meta = await generateMetadata({ params: Promise.resolve({ handle: badHandle }) })
      expect(meta).toEqual({
        title: "Không tìm thấy",
        robots: { index: false, follow: false },
      })
      expect(state.calls).toHaveLength(0)
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("calls notFound() and emits noindex metadata for unknown handles", async () => {
    state.handler = () => ({ data: [] })
    await expect(OrganizerReportPage({ params: Promise.resolve({ handle: "khong-ton-tai" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    const meta = await generateMetadata({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(meta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })

  it("permanently redirects mixed-case handles to their canonical lowercase /report URL", async () => {
    await expect(OrganizerReportPage({ params: Promise.resolve({ handle: "Quy-Ban-May" }) })).rejects.toThrow(
      "NEXT_PERMANENT_REDIRECT:/u/quy-ban-may/report"
    )
    expect(permanentRedirectMock).toHaveBeenCalledWith("/u/quy-ban-may/report")
  })

  it("uses strictly anonymous dbAs() with zero dbService calls", async () => {
    await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)
  })
})

describe("OrganizerReportPage rendering, print safety & fail-closed behavior (DOS/Give#441)", () => {
  it("renders A4 dossier matching OrganizerTransparencyScorecard math, Decree 93 disclaimer, print-safe table, and zero PII", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")

    const meta = await generateMetadata({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(meta.title).toBe("Hồ sơ minh bạch: Quỹ Bản Mây")
    expect(meta.alternates?.canonical).toBe("/u/quy-ban-may/report")
    expect(meta.openGraph).toMatchObject({
      type: "profile",
      siteName: "Give",
      locale: "vi_VN",
      url: "/u/quy-ban-may/report",
      images: [
        {
          url: "/u/quy-ban-may/report/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Hồ sơ minh bạch: Quỹ Bản Mây",
        },
      ],
    })
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/u/quy-ban-may/report/opengraph-image"],
    })

    const html = renderToStaticMarkup(
      await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-organizer-dossier]")).not.toBeNull()
    expect(html).toContain("@page")
    expect(html).toContain("size: A4 portrait")
    expect(html).toContain("Nghị định 93/2021/NĐ-CP")
    expect(doc.querySelector("h1")?.textContent).toContain("Quỹ Bản Mây")
    expect(html).toContain("64 người theo dõi")

    // Exact scorecard parity: (75M - 5M) + 55M = 125M; explained = (30M + 40M) / 80M = 87.5% -> 87%.
    expect(doc.querySelector('[data-dossier-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    expect(doc.querySelector('[data-dossier-metric="completed-campaigns"]')?.textContent).toBe("1")
    expect(doc.querySelector('[data-dossier-metric="disbursements-explained"]')?.textContent).toBe("87%")
    expect(doc.querySelector('[data-dossier-metric="impact-reports"]')?.textContent).toBe("1")

    // Unexplained warning surfaced
    expect(doc.querySelector("[data-organizer-dossier-unexplained-warning]")?.textContent).toContain("1 khoản tiền ra")
    expect(doc.querySelector("[data-organizer-dossier-unexplained-warning]")?.textContent).toContain("10.000.000 ₫")

    // Print safety: NO `.card` on long multi-page campaign table, `<Table scrollHint>` with `print:overflow-visible`, and accessible scroll regions.
    const summarySection = doc.querySelector("[data-organizer-dossier-summary]")
    const summaryTableContainer = summarySection?.querySelector('[data-slot="table-container"]')
    expect(summaryTableContainer).not.toBeNull()
    expect(summaryTableContainer?.getAttribute("class")).toContain("overflow-x-auto print:overflow-visible")
    expect(summaryTableContainer?.getAttribute("role")).toBe("region")
    expect(summaryTableContainer?.getAttribute("tabindex")).toBe("0")
    expect(summarySection?.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()

    const campaignsSection = doc.querySelector("[data-organizer-dossier-campaigns]")
    expect(campaignsSection).not.toBeNull()
    expect(campaignsSection?.getAttribute("class")?.split(/\s+/)).not.toContain("card")
    const tableWrapper = campaignsSection?.querySelector('[data-slot="table-container"]')
    expect(tableWrapper?.getAttribute("class")).toContain("overflow-x-auto print:overflow-visible")
    expect(tableWrapper?.getAttribute("role")).toBe("region")
    expect(tableWrapper?.getAttribute("tabindex")).toBe("0")
    expect(campaignsSection?.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()

    // Raw https:// URLs in header stay hidden on screen (`hidden ... print:block`)
    const headerUrlPara = doc.querySelector("header p.hidden.print\\:block")
    expect(headerUrlPara).not.toBeNull()
    expect(headerUrlPara?.textContent).toContain("https://give.vn/u/quy-ban-may")

    // Prelaunch excluded, XSS escaped, zero PII (only non-executable JSON-LD scripts allowed).
    expect(html).not.toContain("Sắp ra mắt bí mật")
    expect(doc.querySelector('script:not([type="application/ld+json"])')).toBeNull()
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(html).not.toContain("0909888777")
    expect(html).not.toContain("secret@example.vn")
    expect(html).not.toContain("11111111-1111-4111-8111-111111111111")

    // Links to CSV export, statement, campaign report, and print button.
    expect(doc.querySelector('a[href="/u/quy-ban-may/ledger.csv"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/sao-ke"]')).not.toBeNull()
    const campaignReportLink = doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/bao-cao"]')
    expect(campaignReportLink).not.toBeNull()
    expect(campaignReportLink?.textContent).toBe("Hồ sơ minh bạch")
    expect(html).toContain("In / Lưu hồ sơ minh bạch (PDF)")

    // Plain-Vietnamese copy (DOS/Give#1108): zero formula/code/English jargon
    expect(html).toContain("Tiền ủng hộ thực nhận, đã trừ các khoản nạp bù, lãi ngân hàng hoặc hoàn phí")
    expect(html).not.toContain("max(0,")
    expect(html).not.toContain("(?ref=)")
    expect(html).not.toContain("PII")
    expect(html).not.toContain("(Give)")
    expect(html).not.toContain("(Back)")
    expect(html).not.toContain("Hồ sơ A4")

    // Methodology/legal text wall tucked into screen <details>, always visible in print
    const disclaimerSection = doc.querySelector("[data-organizer-dossier-disclaimer]")
    expect(disclaimerSection?.textContent).toContain("không phải đơn vị kiểm toán độc lập")
    const disclaimerDetails = disclaimerSection?.querySelector("details[data-organizer-dossier-disclaimer-disclosure]")
    expect(disclaimerDetails).not.toBeNull()
    expect(disclaimerDetails?.getAttribute("class")).toContain("print:hidden")
    expect(disclaimerDetails?.hasAttribute("open")).toBe(false)
    const disclaimerPrint = disclaimerSection?.querySelector("[data-organizer-dossier-disclaimer-print]")
    expect(disclaimerPrint).not.toBeNull()
    expect(disclaimerPrint?.getAttribute("class")).toContain("hidden")
    expect(disclaimerPrint?.getAttribute("class")).toContain("print:block")
  })

  it("renders truncation banner visible in BOTH screen and print views when exceeding 1,000 campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return defaultHandler(call)
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 10 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const { p_limit, p_offset } = (op(call, "args")?.[0] ?? {}) as { p_limit: number; p_offset: number }
        if (p_offset === 1000 && p_limit === 1) {
          return {
            data: [
              {
                id: "c-extra",
                slug: "c-extra",
                type: "give",
                title: "Extra",
                goal_amount: 1000,
                ends_at: null,
                status: "live",
                created_at: "2026-11-01T00:00:00.000Z",
              },
            ],
          }
        }
        return {
          data: Array.from({ length: p_limit }, (_, idx) => ({
            id: `c-${p_offset + idx}`,
            slug: `c-${p_offset + idx}`,
            type: "give",
            title: `Campaign ${p_offset + idx}`,
            goal_amount: 1000,
            ends_at: null,
            status: "live",
            created_at: "2026-11-01T00:00:00.000Z",
          })),
        }
      }
      if (call.target === "public_campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return {
          data: ids.map((id) => ({
            id,
            type: "give",
            asset: "VND",
            goal_amount: 1000,
            pledged_amount: 0,
            paid_amount: 100,
            disbursable_amount: 100,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 1,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          })),
        }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)
    const banner = doc.querySelector("[data-organizer-dossier-truncated]")
    expect(banner).not.toBeNull()
    expect(banner?.textContent).toContain("1.000")
    expect(banner?.getAttribute("class")).toContain("print:block")
    expect(banner?.getAttribute("class")).not.toContain("print:hidden")
  })

  it("fails closed by throwing when statement freshness or totals RPC fails (never fabricates 0 ₫)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { error: { code: "57014", message: "freshness down" } }
      }
      return defaultHandler(call)
    }

    await expect(OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) })).rejects.toMatchObject({
      message: "freshness down",
    })
  })

  it("renders clean empty state when organizer has zero public campaigns", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") return { data: [] }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    expect(html).toContain("Chưa có chiến dịch công khai nào để tổng hợp.")
  })

  it("renders print-hidden 1-click ShareButtons and /u/[handle] error boundary (loading.tsx removed in DOS/Give#1547)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)

    const shareWrapper = doc.querySelector("[data-organizer-dossier-share]")
    expect(shareWrapper).not.toBeNull()
    expect(shareWrapper?.getAttribute("class")).toContain("print:hidden")
    expect(shareWrapper?.querySelector("[data-share-buttons]")).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="copy"]')).not.toBeNull()
    const captionBtn = shareWrapper?.querySelector('[data-share-action="organizer-caption"]')
    expect(captionBtn).not.toBeNull()
    expect(captionBtn?.textContent?.trim()).toBe("Chép tóm tắt hồ sơ minh bạch A4")
    expect(captionBtn?.getAttribute("class")).toContain("min-h-11")
    expect(captionBtn?.getAttribute("class")).toContain("print:hidden")

    const exportCardBtn = shareWrapper?.querySelector("[data-export-organizer-dossier-card]")
    expect(exportCardBtn).not.toBeNull()
    expect(exportCardBtn?.textContent?.trim()).toBe("Tải thẻ hồ sơ minh bạch PNG (1080×1080)")
    expect(exportCardBtn?.getAttribute("class")).toContain("btn-secondary")
    expect(exportCardBtn?.getAttribute("class")).toContain("min-h-11")
    expect(exportCardBtn?.getAttribute("class")).toContain("print:hidden")
    const shareButtonsEl = shareWrapper?.querySelector("[data-share-buttons]")
    expect(shareButtonsEl).not.toBeNull()
    expect(
      Boolean(
        shareButtonsEl &&
        exportCardBtn &&
        shareButtonsEl.compareDocumentPosition(exportCardBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true)

    const retry = vi.fn()
    const errorHtml = renderToStaticMarkup(OrganizerProfileErrorPage({ error: new Error("boom"), retry }))
    expect(errorHtml).toContain("Không tải được hồ sơ người tổ chức")
    expect(errorHtml).toContain("Thử lại")
  })

  it("emits safeJsonLd-escaped Report and BreadcrumbList JSON-LD with Decree-13 masking and zero private organizer PII (DOS/Give#1153)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)
    const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    expect(scripts).toHaveLength(2)

    const rawScripts = scripts.map((s) => s.textContent ?? "").join("\n")
    expect(rawScripts).not.toContain("<script>")
    expect(rawScripts).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(rawScripts).not.toContain("0909888777")
    expect(rawScripts).not.toContain("secret@example.vn")
    expect(rawScripts).not.toContain("11111111-1111-4111-8111-111111111111")

    const payloads = scripts.map((s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>)
    const report = payloads.find((p) => p["@type"] === "Report")
    const breadcrumb = payloads.find((p) => p["@type"] === "BreadcrumbList")

    expect(report).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Report",
      name: "Hồ sơ minh bạch: Quỹ Bản Mây",
      url: "https://give.vn/u/quy-ban-may/report",
      image: "https://give.vn/u/quy-ban-may/report/opengraph-image",
      inLanguage: "vi",
      about: {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
        alternateName: "@quy-ban-may",
        url: "https://give.vn/u/quy-ban-may",
      },
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
    })
    expect(breadcrumb).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Tổ chức", item: "https://give.vn/to-chuc" },
        { "@type": "ListItem", position: 3, name: "Quỹ Bản Mây", item: "https://give.vn/u/quy-ban-may" },
        { "@type": "ListItem", position: 4, name: "Hồ sơ minh bạch", item: "https://give.vn/u/quy-ban-may/report" },
      ],
    })
  })

  it("renders dual SSR vector verification QRs with non-payment caption and a print-hidden 1-tap CopyButton (DOS/Give#1238)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)

    // Dual SSR vector SVG QRs in VerificationQrCard point to canonical /u/[handle]/report and /u/[handle]
    const qrCard = doc.querySelector("[data-verification-qr-card]")
    expect(qrCard).not.toBeNull()
    expect(qrCard?.getAttribute("class")).toContain("print:break-inside-avoid")
    expect(qrCard?.getAttribute("class")).not.toContain("print:hidden")

    const reportFigure = qrCard?.querySelector('[data-verification-qr="statement"]')
    expect(reportFigure?.textContent).toContain("Hồ sơ minh bạch trực tiếp")
    expect(reportFigure?.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/u/quy-ban-may/report"
    )

    const profileFigure = qrCard?.querySelector('[data-verification-qr="report"]')
    expect(profileFigure?.textContent).toContain("Trang người tổ chức")
    expect(profileFigure?.querySelector('[data-verification-qr-url="report"]')?.textContent).toBe(
      "https://give.vn/u/quy-ban-may"
    )

    // Crisp monochrome #ffffff / #111318 vector SVGs suitable for A4 printing
    const qrSvgs = [...(qrCard?.querySelectorAll('svg[role="img"]') ?? [])]
    expect(qrSvgs).toHaveLength(2)
    for (const svg of qrSvgs) {
      expect(svg.getAttribute("shape-rendering")).toBe("crispEdges")
      expect(svg.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
      expect(svg.querySelector('path[fill="#111318"]')).not.toBeNull()
    }

    // Explicit non-payment verification note and semantic <time dateTime> timestamp
    const nonPaymentNote = qrCard?.querySelector("[data-verification-qr-non-payment]")
    expect(nonPaymentNote).not.toBeNull()
    expect(nonPaymentNote?.textContent).toContain("không phải mã QR chuyển tiền")
    const timestampEl = qrCard?.querySelector("[data-verification-qr-timestamp] time[datetime]")
    expect(timestampEl).not.toBeNull()
    expect(timestampEl?.textContent).toContain("(+07:00)")

    // Screen-only 1-tap CopyButton in the top toolbar with min-h-11 touch target
    const topNav = doc.querySelector('nav[aria-label="Điều hướng hồ sơ tổ chức"]')
    expect(topNav?.getAttribute("class")).toContain("print:hidden")
    const copyButton = [...(topNav?.querySelectorAll("button") ?? [])].find((btn) =>
      btn.textContent?.includes("Sao chép liên kết")
    )
    expect(copyButton).not.toBeNull()
    expect(copyButton?.textContent).toContain("liên kết hồ sơ minh bạch")
    expect(copyButton?.getAttribute("class")).toContain("min-h-11")
    expect(copyButton?.getAttribute("class")).toContain("print:hidden")

    // Zero extra DB queries and strictly anonymous dbAs()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)
  })

  it("falls back to canonical https://give.vn origin for SSR QRs when NEXT_PUBLIC_SITE_URL is unset (DOS/Give#1238)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/u/quy-ban-may/report"
    )
    expect(doc.querySelector('[data-verification-qr-url="report"]')?.textContent).toBe("https://give.vn/u/quy-ban-may")
    expect(doc.querySelectorAll('[data-verification-qr-card] svg[role="img"]')).toHaveLength(2)
  })

  it("renders a quiet JSON dossier link alongside the CSV download button (DOS/Give#1614)", async () => {
    const html = renderToStaticMarkup(await OrganizerReportPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    const doc = parseDoc(html)
    const topNav = doc.querySelector('nav[aria-label="Điều hướng hồ sơ tổ chức"]')
    const jsonLink = topNav?.querySelector("[data-organizer-dossier-json-link]")
    expect(jsonLink).not.toBeNull()
    expect(jsonLink?.getAttribute("href")).toBe("/u/quy-ban-may/dossier.json")
    expect(jsonLink?.getAttribute("target")).toBe("_blank")
    expect(jsonLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(jsonLink?.getAttribute("data-no-prefetch")).toBe("")
    expect(jsonLink?.textContent).toContain("Dữ liệu JSON")
  })
})
