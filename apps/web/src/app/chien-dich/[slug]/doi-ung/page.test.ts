// @vitest-environment happy-dom
/**
 * Page-level tests for `/chien-dich/[slug]/doi-ung` (DOS/Give#902):
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero tokens).
 * - Strict 404 gating on invalid slugs, non-public campaigns, non-`give` campaigns,
 *   and campaigns with zero public sponsor matches.
 * - Honest money separation: committed cap vs eligible community total vs matched
 *   commitment vs verified bank-reconciled settled VND (exact BigInt arithmetic).
 * - Zero donor PII, Decree 13 text masking, `robots: { index: false, follow: false }`.
 * - A4 print hygiene (`DECREE_93_A4_PRINT_CSS`, zero `.card` on long sections,
 *   print-safe table wrapper, dual crisp SSR SVG QR codes pointing to `/sao-ke`
 *   and `/doi-ung` using canonical origin, `<InfoTip>` verification notes).
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType, PublicCampaign } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "55555555-5555-4555-8555-555555555555"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})

vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /chien-dich/[slug]/doi-ung")
  },
}))

const { default: CsrImpactCertificatePage, generateMetadata } = await import("./page")

function campaignFixture(status: CampaignStatus = "live", type: CampaignType = "give"): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type,
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho trẻ em vùng cao.",
    story: "Câu chuyện.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2026-11-30T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: status === "closed" ? "2026-12-01T00:00:00.000Z" : null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
  }
}

function defaultSponsorMatches() {
  return [
    {
      id: "match-fulfilled-1",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Tập đoàn Mùa Xuân",
      sponsor_tagline: "Đồng hành giáo dục vùng cao",
      sponsor_website_url: "https://muaxuan.vn",
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 25_000_000,
      starts_at: "2026-10-01T00:00:00.000Z",
      ends_at: "2026-10-31T23:59:59.000Z",
      status: "fulfilled",
      eligible_community_vnd: 24_000_000,
      matched_commitment_vnd: 22_000_000,
      remaining_cap_vnd: 3_000_000,
      verified_amount_vnd: 22_000_000,
      eligible_at_fulfillment_vnd: 22_000_000,
      fulfilled_at: "2026-11-01T10:00:00.000Z",
      settlement_booked_at: "2026-11-01T08:30:00.000Z",
    },
    {
      id: "match-open-2",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Cổ phần Ánh Dương",
      sponsor_tagline: "Quỹ phát triển cộng đồng",
      sponsor_website_url: "javascript:alert(1)",
      sponsor_logo_url: null,
      ratio_num: 2,
      ratio_den: 1,
      match_cap_vnd: 40_000_000,
      starts_at: "2026-11-05T00:00:00.000Z",
      ends_at: null,
      status: "closed_pending_transfer",
      eligible_community_vnd: 9_000_000,
      matched_commitment_vnd: 18_000_000,
      remaining_cap_vnd: 22_000_000,
      verified_amount_vnd: null,
      eligible_at_fulfillment_vnd: null,
      fulfilled_at: null,
      settlement_booked_at: null,
    },
  ]
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("live", "give") }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: defaultSponsorMatches() }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          { display_name: "Quỹ Bản Mây", kind: "organization", verification_status: "verified", handle: "quy-ban-may" },
        ],
      }
    }
    if (call.target === "public_account_changes") {
      return {
        data: [
          {
            id: "swap-1",
            campaign_id: CAMPAIGN_ID,
            changed_at: "2026-10-15T04:00:00.000Z",
            old_channel: "bank_api",
            old_bank_bin: "970436",
            old_chain: null,
            old_account_masked: "****1234",
            new_channel: "bank_api",
            new_bank_bin: "970422",
            new_chain: null,
            new_account_masked: "****5678",
            public_note: null,
          },
        ],
      }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("CsrImpactCertificatePage fail-closed security & gating (DOS/Give#902)", () => {
  it.each(["INVALID_SLUG", "../etc/passwd", "a".repeat(81)])(
    "calls notFound() without touching DB for invalid slug '%s'",
    async (badSlug) => {
      await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: badSlug }) })).rejects.toThrow(
        "NEXT_NOT_FOUND"
      )
      expect(state.anonCalls).toHaveLength(0)
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[])(
    "returns 404 and noindex metadata for non-public status '%s'",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status, "give") }
        return undefined
      }
      await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow(
        "NEXT_NOT_FOUND"
      )
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
      expect(meta.title).toBe("Không tìm thấy")
      expect(meta.robots).toEqual({ index: false, follow: false })
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("returns 404 for non-give (back) campaigns", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", "back") }
      return undefined
    }
    await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 when a public give campaign has zero public sponsor matches", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
      return baseHandler(call)
    }
    await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("propagates transient list_public_campaign_sponsor_matches RPC errors to error.tsx while keeping generateMetadata fail-closed (DOS/Give#914)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return baseHandler(call)
    }

    await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toMatchObject({
      code: "57014",
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Chứng nhận Tác động Tài trợ Đối ứng")
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("propagates transient campaign DB errors to error.tsx while keeping generateMetadata fail-closed (DOS/Give#914)", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { error: { code: "08006", message: "connection failure" } }
      }
      return undefined
    }

    await expect(CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toMatchObject({
      code: "08006",
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Chứng nhận Tác động Tài trợ Đối ứng")
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("uses strictly anonymous dbAs() with zero tokens and zero dbService() calls", async () => {
    await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) })
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((token) => token === undefined)).toBe(true)
  })
})

describe("CsrImpactCertificatePage money honesty, QR verification & A4 print hygiene (DOS/Give#902)", () => {
  it("sets robots noindex/nofollow metadata, explicit OpenGraph/Twitter OG images, and ratio-neutral title for mixed-ratio CSR certificates", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Chứng nhận Tác động Tài trợ Đối ứng: Xây trường Bản Mây")
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(meta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/doi-ung`)
    expect(meta.openGraph?.images).toEqual([
      {
        url: `/chien-dich/${SLUG}/doi-ung/opengraph-image`,
        width: 1200,
        height: 630,
        alt: "Xây trường Bản Mây",
      },
    ])
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: [`/chien-dich/${SLUG}/doi-ung/opengraph-image`],
    })
  })

  it("includes shared ratio (e.g. 1:1) in title and H1 when all rounds share one ratio", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[0]] }
      }
      return baseHandler(call)
    }

    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Chứng nhận Tác động Tài trợ Đối ứng 1:1: Xây trường Bản Mây")
    expect(meta.robots).toEqual({ index: false, follow: false })

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    expect(doc.querySelector("h1")?.textContent).toBe("Chứng nhận Tác động Tài trợ Đối ứng 1:1")
    expect(doc.querySelector("[data-csr-print-letterhead]")?.textContent).toContain(
      "CHỨNG NHẬN TÁC ĐỘNG TÀI TRỢ ĐỐI ỨNG 1:1 — GIVE.VN"
    )
  })

  it("distinguishes committed cap, eligible community total, pending commitment, and bank-reconciled settled VND honestly", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Exact headline totals: 22M reconciled settled (NOT 22M + 18M = 40M!), 18M pending, 65M cap
    const verifiedTile = doc.querySelector("[data-csr-verified-total]")
    expect(verifiedTile?.textContent).toContain("22.000.000")
    expect(verifiedTile?.textContent).not.toContain("40.000.000")
    expect(verifiedTile?.textContent).toContain("1/2 đợt đã ghi sổ ngân hàng")

    const pendingTile = doc.querySelector("[data-csr-pending-total]")
    expect(pendingTile?.textContent).toContain("18.000.000")
    expect(pendingTile?.textContent).toContain("1 đợt đã chốt · chờ doanh nghiệp chuyển khoản")

    const capTile = doc.querySelector("[data-csr-cap-total]")
    expect(capTile?.textContent).toContain("65.000.000")

    // Interim notice is shown because 1 round is closed awaiting bank transfer
    expect(doc.querySelector("[data-csr-interim-notice]")?.textContent).toContain(
      "Đang có 1 đợt tài trợ đối ứng đã chốt, chờ doanh nghiệp chuyển khoản"
    )

    // Per-sponsor breakdown rows
    const settledRow = doc.querySelector('[data-csr-sponsor-row="match-fulfilled-1"]')
    expect(settledRow?.textContent).toContain("Tập đoàn Mùa Xuân")
    expect(settledRow?.textContent).toContain("Tỷ lệ 1:1")
    expect(settledRow?.textContent).toContain("25.000.000") // cap
    expect(settledRow?.textContent).toContain("22.000.000") // eligible_at_fulfillment & verified_amount
    expect(settledRow?.textContent).toContain("Ghi sổ 01/11/2026")
    expect(settledRow?.querySelector('a[href="https://muaxuan.vn/"]')?.textContent).toBe("muaxuan.vn")

    const pendingRow = doc.querySelector('[data-csr-sponsor-row="match-open-2"]')
    expect(pendingRow?.textContent).toContain("Công ty Cổ phần Ánh Dương")
    expect(pendingRow?.textContent).toContain("Tỷ lệ 2:1")
    expect(pendingRow?.textContent).toContain("40.000.000") // cap
    expect(pendingRow?.textContent).toContain("9.000.000") // eligible community
    expect(pendingRow?.textContent).toContain("18.000.000") // matched commitment
    expect(pendingRow?.querySelector('[data-csr-row-settled="false"]')?.textContent).toContain("Chưa chuyển khoản")
    // Unsafe javascript: website URL must never be rendered
    expect(html).not.toContain("javascript:alert(1)")

    // Organizer identity & verified check + masked receiving account
    expect(html).toContain("Quỹ Bản Mây")
    expect(html).toContain("Đã xác minh")
    expect(html).toContain("MBBank ••••5678")
    // Zero donor PII / Decree 13 notice present
    expect(doc.querySelector("[data-csr-decree13-notice]")?.textContent).toContain("Nghị định 13/2023/NĐ-CP")

    // InfoTip progressive-disclosure triggers present with descriptive labels
    const infoTips = Array.from(doc.querySelectorAll('[data-slot="infotip-trigger"]'))
    expect(infoTips.length).toBeGreaterThanOrEqual(4)
    for (const tip of infoTips) {
      const label = tip.getAttribute("aria-label") ?? ""
      expect(label.length).toBeGreaterThan(10)
    }
  })

  it("shows 0 ₫ verified settled and warning interim notice when all sponsor rounds are still open/pending", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[1]] }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toMatch(/0[\s\u00a0]₫/)
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("0 đợt đã ghi sổ ngân hàng")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain("18.000.000")
    expect(doc.querySelector("[data-csr-interim-notice]")?.textContent).toContain(
      "Chứng nhận tạm tính — chưa có khoản đối ứng nào về tài khoản nhận"
    )
  })

  it("omits interim notice and displays full bank-reconciled badge when all rounds are fulfilled with verified_amount_vnd", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[0]] }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-csr-interim-notice]")).toBeNull()
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("22.000.000")
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("1/1 đợt đã ghi sổ ngân hàng")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toMatch(/0[\s\u00a0]₫/)
  })

  it("treats malformed fulfilled row with null verified_amount_vnd as unsettled (fail-safe)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[0],
              id: "match-malformed-fulfilled",
              verified_amount_vnd: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toMatch(/0[\s\u00a0]₫/)
    expect(doc.querySelector('[data-csr-row-settled="false"]')?.textContent).toContain("Chưa chuyển khoản")
    // Row badge must NOT contradict "Chưa chuyển khoản" by claiming "Đã đối soát"
    expect(doc.querySelector("[data-csr-row-badge]")?.textContent).toBe("Chờ đối soát")
    expect(doc.querySelector("[data-csr-interim-notice]")).not.toBeNull()
  })

  it("distinguishes active accruing rounds from closed awaiting-transfer rounds in copy", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            defaultSponsorMatches()[0],
            {
              ...defaultSponsorMatches()[1],
              id: "match-active-3",
              status: "active",
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain(
      "1 đợt đang mở (chưa chốt chuyển khoản)"
    )
    expect(doc.querySelector("[data-csr-interim-notice]")?.textContent).toContain(
      "Đang có 1 đợt tài trợ đối ứng đang mở (chưa chốt chuyển khoản)"
    )
    expect(doc.querySelector('[data-csr-sponsor-row="match-active-3"]')?.textContent).toContain("Còn lại")
  })

  it("renders A4 print stylesheet, single H1, print-safe table, and dual crisp SSR SVG QR codes pointing to /sao-ke and /doi-ung", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Root & A4 print CSS
    const root = doc.querySelector("[data-csr-impact-certificate]")
    expect(root?.getAttribute("class")).toContain("decree93-report-root")
    const printStyle = doc.querySelector("style[data-decree93-print-css]")?.textContent ?? ""
    expect(printStyle).toContain("@page { size: A4 portrait;")
    expect(printStyle).toContain(".decree93-section")

    // Single H1 & print-only letterhead
    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    expect(doc.querySelector("header")?.getAttribute("class")).toContain("print:hidden")
    const printLetterhead = doc.querySelector("[data-csr-print-letterhead]")
    expect(printLetterhead?.getAttribute("class")).toContain("hidden")
    expect(printLetterhead?.getAttribute("class")).toContain("print:block")

    // Print toolbar is print:hidden
    expect(doc.querySelector("[data-csr-certificate-toolbar]")?.getAttribute("class")).toContain("print:hidden")

    // Table wrapper prevents print clipping and has accessible region semantics
    const table = doc.querySelector("[data-csr-sponsor-table]")
    const wrap = table?.parentElement
    expect(wrap?.getAttribute("role")).toBe("region")
    expect(wrap?.getAttribute("tabindex")).toBe("0")
    expect(wrap?.getAttribute("class")).toContain("overflow-x-auto")
    expect(wrap?.getAttribute("class")).toContain("print:overflow-visible")
    expect(wrap?.getAttribute("class")).toContain("decree93-table-wrap")

    // Dual SSR vector SVG QRs in VerificationQrCard point to canonical /sao-ke and /doi-ung
    expect(doc.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      `https://give.vn/chien-dich/${SLUG}/sao-ke`
    )
    expect(doc.querySelector('[data-verification-qr-url="report"]')?.textContent).toBe(
      `https://give.vn/chien-dich/${SLUG}/doi-ung`
    )

    const qrSvgs = Array.from(doc.querySelectorAll('[data-verification-qr-card] svg[role="img"]'))
    expect(qrSvgs).toHaveLength(2)
    for (const svg of qrSvgs) {
      expect(svg.getAttribute("shape-rendering")).toBe("crispEdges")
      expect(svg.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
      expect(svg.querySelector('path[fill="#111318"]')).not.toBeNull()
    }

    // Print-only signature footer
    const printFooter = doc.querySelector("[data-csr-print-footer]")
    expect(printFooter?.getAttribute("class")).toContain("hidden")
    expect(printFooter?.getAttribute("class")).toContain("print:block")
    expect(printFooter?.textContent).toContain("Đại diện doanh nghiệp tài trợ")
    expect(printFooter?.textContent).toContain("Đại diện đơn vị tổ chức chiến dịch")
  })

  it("renders neutral 'Đã chạm trần đối ứng' badge and non-open counters for exhausted active rounds (DOS/Give#944)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "match-active-exhausted",
              sponsor_name: "Công ty Trần Hạn Mức",
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 50_000_000,
              eligible_community_vnd: 50_000_000,
              matched_commitment_vnd: 50_000_000,
              remaining_cap_vnd: 0,
              status: "active",
              verified_amount_vnd: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const normalizedHtml = html.replace(/\u00a0/g, " ")
    const doc = parseDoc(normalizedHtml)

    const row = doc.querySelector('[data-csr-sponsor-row="match-active-exhausted"]')
    expect(row).not.toBeNull()
    const badge = row?.querySelector("[data-csr-row-badge]")
    expect(badge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(badge?.className).toContain("bg-surface")
    expect(badge?.className).toContain("text-muted")
    expect(badge?.className).not.toContain("bg-primary-soft")
    expect(row?.textContent).not.toContain("Đang mở đối ứng")
    expect(row?.textContent).toContain("Đã chạm trần (còn lại 0 ₫)")
    expect(row?.querySelector('[data-csr-row-settled="false"]')?.textContent).toContain("Chưa chuyển khoản")

    // Summary counters & print letterhead preserve exact BigInt math and never count exhausted active as open accruing
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("0 ₫")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain("50.000.000 ₫")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain(
      "1 đợt đã chốt · chờ doanh nghiệp chuyển khoản"
    )
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).not.toContain("1 đợt đang mở")
    expect(doc.querySelector("[data-csr-cap-total]")?.textContent).toContain("50.000.000 ₫")
    expect(doc.querySelector("[data-csr-print-letterhead]")?.textContent).toContain("0 ₫")
    expect(doc.querySelector("[data-csr-print-letterhead]")?.textContent).toContain("50.000.000 ₫")
    expect(normalizedHtml).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })

  it("renders mixed exhausted-active, open-active, unreconciled-fulfilled, and reconciled-fulfilled rounds with exact BigInt summary parity (DOS/Give#944)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "mix-exhausted-active",
              sponsor_name: "Công ty Đợt Một Hết Trần",
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 40_000_000,
              eligible_community_vnd: 40_000_000,
              matched_commitment_vnd: 40_000_000,
              remaining_cap_vnd: 0,
              status: "active",
              verified_amount_vnd: null,
            },
            {
              ...defaultSponsorMatches()[1],
              id: "mix-open-active",
              sponsor_name: "Tập đoàn Đợt Hai Đang Mở",
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 30_000_000,
              eligible_community_vnd: 10_000_000,
              matched_commitment_vnd: 10_000_000,
              remaining_cap_vnd: 20_000_000,
              status: "active",
              verified_amount_vnd: null,
            },
            {
              ...defaultSponsorMatches()[0],
              id: "mix-unreconciled-fulfilled",
              sponsor_name: "Quỹ Chờ Đối Soát",
              match_cap_vnd: 20_000_000,
              eligible_community_vnd: 15_000_000,
              matched_commitment_vnd: 15_000_000,
              remaining_cap_vnd: 5_000_000,
              status: "fulfilled",
              verified_amount_vnd: null,
              settlement_booked_at: null,
            },
            {
              ...defaultSponsorMatches()[0],
              id: "mix-reconciled-fulfilled",
              sponsor_name: "Tập đoàn Mùa Xuân",
              match_cap_vnd: 25_000_000,
              eligible_community_vnd: 24_000_000,
              matched_commitment_vnd: 22_000_000,
              remaining_cap_vnd: 3_000_000,
              status: "fulfilled",
              verified_amount_vnd: 22_000_000,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const normalizedHtml = html.replace(/\u00a0/g, " ")
    const doc = parseDoc(normalizedHtml)

    // Totals: verified = 22M, pending = 40M + 10M + 15M = 65M, cap = 40M + 30M + 20M + 25M = 115M
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("22.000.000 ₫")
    expect(doc.querySelector("[data-csr-verified-total]")?.textContent).toContain("1/4 đợt đã ghi sổ ngân hàng")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain("65.000.000 ₫")
    expect(doc.querySelector("[data-csr-pending-total]")?.textContent).toContain(
      "1 đợt đang mở · 2 đợt chờ chuyển khoản"
    )
    expect(doc.querySelector("[data-csr-cap-total]")?.textContent).toContain("115.000.000 ₫")

    const letterhead = doc.querySelector("[data-csr-print-letterhead]")?.textContent ?? ""
    expect(letterhead).toContain("22.000.000 ₫")
    expect(letterhead).toContain("65.000.000 ₫")
    expect(letterhead).toContain("115.000.000 ₫")

    const exhaustedBadge = doc.querySelector('[data-csr-sponsor-row="mix-exhausted-active"] [data-csr-row-badge]')
    expect(exhaustedBadge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(exhaustedBadge?.className).toContain("bg-surface")
    expect(exhaustedBadge?.className).toContain("text-muted")

    const openBadge = doc.querySelector('[data-csr-sponsor-row="mix-open-active"] [data-csr-row-badge]')
    expect(openBadge?.textContent?.trim()).toBe("Đang mở đối ứng")
    expect(openBadge?.className).toContain("bg-primary-soft")
    expect(openBadge?.className).toContain("text-primary")
    expect(doc.querySelector('[data-csr-sponsor-row="mix-open-active"]')?.textContent).toContain("Còn lại 20.000.000 ₫")

    const unreconciledBadge = doc.querySelector(
      '[data-csr-sponsor-row="mix-unreconciled-fulfilled"] [data-csr-row-badge]'
    )
    expect(unreconciledBadge?.textContent?.trim()).toBe("Chờ đối soát")
    expect(unreconciledBadge?.className).toContain("bg-warning-soft")
    expect(unreconciledBadge?.className).toContain("text-warning")
    expect(
      doc.querySelector('[data-csr-sponsor-row="mix-unreconciled-fulfilled"] [data-csr-row-settled="false"]')
        ?.textContent
    ).toContain("Chưa chuyển khoản")

    const reconciledBadge = doc.querySelector('[data-csr-sponsor-row="mix-reconciled-fulfilled"] [data-csr-row-badge]')
    expect(reconciledBadge?.textContent?.trim()).toBe("Đã đối soát")
    expect(reconciledBadge?.className).toContain("bg-primary-soft")
    expect(
      doc.querySelector('[data-csr-sponsor-row="mix-reconciled-fulfilled"] [data-csr-row-settled="true"]')?.textContent
    ).toContain("22.000.000 ₫")
  })

  it("renders 3-second CSR Impact Summary strip above Section 1 with BigInt parity and InfoTip progressive disclosure (DOS/Give#1107)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const normalizedHtml = html.replace(/\u00a0/g, " ")
    const doc = parseDoc(normalizedHtml)

    // Summary strip is screen-only (print:hidden) and positioned after <header> and before Section 1
    const summaryStrip = doc.querySelector("[data-csr-impact-summary]")
    expect(summaryStrip).not.toBeNull()
    expect(summaryStrip?.getAttribute("class")).toContain("print:hidden")

    const headerIdx = normalizedHtml.indexOf("<header")
    const summaryIdx = normalizedHtml.indexOf("data-csr-impact-summary")
    const section1Idx = normalizedHtml.indexOf('id="csr-identity-heading"')
    expect(headerIdx).toBeGreaterThan(-1)
    expect(summaryIdx).toBeGreaterThan(headerIdx)
    expect(section1Idx).toBeGreaterThan(summaryIdx)

    // 3 exact plain-Vietnamese metric labels + exact BigInt totals (never conflating 22M + 18M = 40M)
    const verifiedSummary = doc.querySelector("[data-csr-summary-verified]")
    expect(verifiedSummary?.textContent).toContain("Thực chuyển đã đối soát")
    expect(verifiedSummary?.textContent).toContain("22.000.000 ₫")
    expect(verifiedSummary?.textContent).not.toContain("40.000.000 ₫")
    expect(verifiedSummary?.textContent).toContain("1/2 đợt đã ghi sổ ngân hàng")

    const pendingSummary = doc.querySelector("[data-csr-summary-pending]")
    expect(pendingSummary?.textContent).toContain("Cam kết đang đối ứng")
    expect(pendingSummary?.textContent).toContain("18.000.000 ₫")
    expect(pendingSummary?.textContent).toContain("1 đợt đã chốt · chờ doanh nghiệp chuyển khoản")

    const capSummary = doc.querySelector("[data-csr-summary-cap]")
    expect(capSummary?.textContent).toContain("Tổng hạn mức")
    expect(capSummary?.textContent).toContain("65.000.000 ₫")

    // Accounting note & Section 4 Decree 13 details use InfoTip on screen while preserving full print text
    const accountingNote = doc.querySelector("[data-csr-accounting-note]")
    expect(accountingNote?.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()
    const privacySection = doc.querySelector("[data-csr-privacy-section]")
    expect(privacySection?.querySelectorAll('[data-slot="infotip-trigger"]').length).toBeGreaterThanOrEqual(2)
    const decree13PrintNotice = doc.querySelector("[data-csr-decree13-notice]")
    expect(decree13PrintNotice?.getAttribute("class")).toContain("print:block")
    expect(decree13PrintNotice?.textContent).toContain("Nghị định 13/2023/NĐ-CP")

    // HTML validity: never nest InfoTip (which contains a <div>) inside a <p>
    expect(doc.querySelectorAll('p [data-slot="infotip"]')).toHaveLength(0)

    // Zero raw Tailwind palette classes
    expect(normalizedHtml).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red|blue)-/
    )
  })

  it("shows honest 0 ₫ and Chứng nhận tạm tính in the 3-second summary strip when settledCount === 0 (DOS/Give#1107)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[1]] }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const normalizedHtml = html.replace(/\u00a0/g, " ")
    const doc = parseDoc(normalizedHtml)

    const verifiedSummary = doc.querySelector("[data-csr-summary-verified]")
    expect(verifiedSummary?.textContent).toContain("0 ₫")
    expect(verifiedSummary?.textContent).toContain("Chưa có đợt nào về tài khoản")
    expect(doc.querySelector("[data-csr-summary-pending]")?.textContent).toContain("18.000.000 ₫")
    expect(doc.querySelector("[data-csr-summary-cap]")?.textContent).toContain("40.000.000 ₫")
    expect(doc.querySelector("[data-csr-interim-notice]")?.textContent).toContain(
      "Chứng nhận tạm tính — chưa có khoản đối ứng nào về tài khoản nhận"
    )

    // DOS/Give#1348: screen header, organizer verification, and sponsor row status badges wrap cleanly inside min-w-0 containers
    const badges = [
      ...Array.from(doc.querySelectorAll("header.print\\:hidden span.rounded.font-semibold")),
      ...Array.from(doc.querySelectorAll("[data-csr-row-badge]")),
    ]
    expect(badges.length).toBeGreaterThanOrEqual(3)
    for (const badge of badges) {
      const classes = badge.getAttribute("class")?.split(/\s+/) ?? []
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.getAttribute("class")?.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("labels expired and not-yet-started active rounds honestly and excludes them from openAccruingCount (DOS/Give#1410)", async () => {
    const baseHandler = state.anonHandler
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-02-05T00:00:00.000Z"))
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return {
            data: [
              {
                ...defaultSponsorMatches()[1],
                id: "cert-expired-active",
                sponsor_name: "Công ty Hết Hạn",
                starts_at: "2026-01-01T00:00:00.000Z",
                ends_at: "2026-01-31T23:59:59.000Z",
                remaining_cap_vnd: 20_000_000,
                matched_commitment_vnd: 20_000_000,
                status: "active",
              },
              {
                ...defaultSponsorMatches()[1],
                id: "cert-future-active",
                sponsor_name: "Công ty Sắp Mở",
                starts_at: "2026-03-01T00:00:00.000Z",
                ends_at: null,
                remaining_cap_vnd: 30_000_000,
                matched_commitment_vnd: 0,
                status: "active",
              },
            ],
          }
        }
        return baseHandler(call)
      }

      const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
      const normalizedHtml = html.replace(/\u00a0/g, " ")
      const doc = parseDoc(normalizedHtml)

      const expiredRow = doc.querySelector('[data-csr-sponsor-row="cert-expired-active"]')
      const futureRow = doc.querySelector('[data-csr-sponsor-row="cert-future-active"]')
      expect(expiredRow?.querySelector("[data-csr-row-badge]")?.textContent?.trim()).toBe("Đã hết thời gian đối ứng")
      expect(expiredRow?.textContent).toContain("Đã hết thời gian đối ứng")
      expect(expiredRow?.textContent).not.toContain("Đã chạm trần")

      expect(futureRow?.querySelector("[data-csr-row-badge]")?.textContent?.trim()).toBe("Sắp mở đối ứng")
      expect(futureRow?.textContent).toContain("Chưa bắt đầu · hạn mức 40.000.000 ₫")
      expect(futureRow?.textContent).not.toContain("Đã chạm trần")

      // 1 scheduled (not yet started) + 1 expired (awaiting transfer) -> NEVER miscounts future round as closed awaiting transfer
      const pendingTile = doc.querySelector("[data-csr-pending-total]")?.textContent ?? ""
      expect(pendingTile).toContain("1 đợt sắp mở · 1 đợt chờ chuyển khoản")
      expect(pendingTile).not.toContain("2 đợt đã chốt")
      expect(pendingTile).not.toContain("1 đợt đang mở")
      expect(pendingTile).not.toContain("2 đợt đang mở")
    } finally {
      vi.useRealTimers()
    }
  })

  it("mounts screen-only CsrCertificateShareKit with accurate BigInt totals, zero extra DB queries, Decree 13 zero-PII, and #1208 neutrality (Give v112B, DOS/Give#1514)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live", "give"),
            title: "Xây trường Bản Mây 0912345678 lienhe@banmay.vn",
          },
        }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[0],
              sponsor_name: "Tập đoàn Mùa Xuân STK 19036512345678 Email csr@muaxuan.vn",
            },
            defaultSponsorMatches()[1],
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const normalizedHtml = html.replace(/\u00a0/g, " ")
    const doc = parseDoc(normalizedHtml)

    const kit = doc.querySelector("[data-csr-certificate-share-kit]")
    expect(kit).not.toBeNull()
    expect(kit?.getAttribute("class")).toContain("print:hidden")
    expect(kit?.getAttribute("class")).toContain("bg-surface")

    const socialPreview = kit?.querySelector('[data-csr-share-preview="social"]')?.textContent ?? ""
    const linkedinPreview = kit?.querySelector('[data-csr-share-preview="linkedin"]')?.textContent ?? ""
    expect(socialPreview.length).toBeGreaterThan(50)
    expect(linkedinPreview.length).toBeGreaterThan(50)

    for (const preview of [socialPreview, linkedinPreview]) {
      expect(preview).toContain("Xây trường Bản Mây")
      expect(preview).toContain("Tập đoàn Mùa Xuân")
      expect(preview).toContain("Công ty Cổ phần Ánh Dương")
      expect(preview).toContain("22.000.000 ₫")
      expect(preview).toContain("18.000.000 ₫")
      expect(preview).toContain("65.000.000 ₫")
      expect(preview).not.toContain("40.000.000 ₫")
      expect(preview).toContain(`https://give.vn/chien-dich/${SLUG}/doi-ung`)
      expect(preview).toContain(`https://give.vn/chien-dich/${SLUG}/sao-ke`)
      expect(preview).toContain("không thay thế hóa đơn tài chính hay chứng từ thuế")
      // Decree 13 zero-PII: raw emails, phone, bank account, masked account tail, and dangling PII labels never leak into captions
      expect(preview).not.toMatch(/0912345678|lienhe@banmay|csr@muaxuan|19036512345678|5678|\[đã ẩn|\bSTK\b|\bEmail\b/)
      // #1208 legal neutrality
      expect(preview).not.toMatch(/\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu trừ/i)
    }

    // Zero extra DB queries beyond the 4 existing certificate reads (campaigns, sponsor matches, organizer, account changes)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.anonCalls.map((c) => c.target)).toEqual([
      "campaigns",
      "rpc:list_public_campaign_sponsor_matches",
      "rpc:public_organizer",
      "public_account_changes",
    ])
  })

  function readJsonLd(html: string): Record<string, unknown>[] {
    return Array.from(html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g), (match) =>
      JSON.parse(match[1] ?? "null")
    )
  }

  it("emits WebPage and BreadcrumbList JSON-LD while keeping noindex metadata (Give v118E, DOS/Give#1580)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const params = Promise.resolve({ slug: SLUG })
    const blocks = readJsonLd(renderToStaticMarkup(await CsrImpactCertificatePage({ params })))

    expect(blocks.map((block) => block["@type"])).toEqual(["WebPage", "BreadcrumbList"])
    expect(blocks[0]).toMatchObject({
      "@context": "https://schema.org",
      name: "Chứng nhận Tác động Tài trợ Đối ứng: Xây trường Bản Mây",
      url: `https://give.vn/chien-dich/${SLUG}/doi-ung`,
      inLanguage: "vi",
    })
    expect(blocks[1]?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
      { "@type": "ListItem", position: 2, name: "Khám phá", item: "https://give.vn/chien-dich" },
      { "@type": "ListItem", position: 3, name: "Xây trường Bản Mây", item: `https://give.vn/chien-dich/${SLUG}` },
      {
        "@type": "ListItem",
        position: 4,
        name: "Chứng nhận Tác động Tài trợ Đối ứng",
        item: `https://give.vn/chien-dich/${SLUG}/doi-ung`,
      },
    ])
    const meta = await generateMetadata({ params })
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(meta.description).toBe(blocks[0]?.description)
  })

  it("keeps PII, GV receipt codes, em dashes, and script breakouts out of the JSON-LD (Give v118E, DOS/Give#1580)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const baseHandler = state.anonHandler
    state.anonHandler = (call) =>
      call.target === "campaigns"
        ? {
            data: {
              ...campaignFixture("live", "give"),
              title: "Xây trường \u2014 Bản Mây 0912345678 lienhe@banmay.vn GVABC234 </script><b>x</b>",
            },
          }
        : baseHandler(call)

    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    const blocks = readJsonLd(html)
    expect(blocks).toHaveLength(2)
    const text = JSON.stringify(blocks)
    expect(text).toContain("Xây trường - Bản Mây")
    expect(text).not.toMatch(/0912345678|lienhe@banmay|GVABC234|\u2014/)
  })

  it("omits JSON-LD when no site origin is configured (Give v118E, DOS/Give#1580)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const html = renderToStaticMarkup(await CsrImpactCertificatePage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(readJsonLd(html)).toEqual([])
  })
})
