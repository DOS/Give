// @vitest-environment happy-dom
/**
 * Page-level tests for `/chien-dich/[slug]/bao-cao` (DOS/Give#417):
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero tokens).
 * - Strict 404 gating on `SLUG_PATTERN`, length, `isPublicStatus`, and missing totals.
 * - Reconciled VND ledger, masked account swap disclosures, category & milestone tables,
 *   unexplained & truncation caveats, safe `<Markdown>` impact report gating (`published_at !== null`),
 *   honest Decree 93/2021 disclaimer, and fail-open secondary queries.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { DISBURSEMENT_CATEGORIES } from "@/lib/statement"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441"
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
    throw new Error("dbService must never be called from /chien-dich/[slug]/bao-cao")
  },
}))

const { default: CampaignReportPage, generateMetadata } = await import("./page")

function campaignFixture(status: CampaignStatus = "closed"): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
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

function defaultTotals(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 120_000_000,
    disbursable_amount: 120_000_000,
    disbursed_amount: 80_000_000,
    refunded_amount: 2_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 95,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function defaultTransparency(overrides: Record<string, unknown> = {}) {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-12-02T09:00:00.000Z",
    matched_incoming_total: 110_000_000,
    disbursable_total: 120_000_000,
    disbursed_total: 80_000_000,
    refunded_total: 2_000_000,
    evidence_count: 12,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: true,
    impact_report_published_at: "2026-12-03T10:00:00.000Z",
    milestone_rollups: [
      {
        milestone_id: MILESTONE_1,
        title: "Xây dựng phòng học",
        target_amount: 80_000_000,
        sort_order: 1,
        disbursed_total: 80_000_000,
        disbursement_count: 2,
        evidence_count: 12,
      },
    ],
    ...overrides,
  }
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
    if (call.target === "campaigns") return { data: campaignFixture("closed") }
    if (call.target === "public_campaigns") return { data: defaultTotals() }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          { display_name: "Quỹ Bản Mây", kind: "organization", verification_status: "verified", handle: "quy-ban-may" },
        ],
      }
    }
    if (call.target === "rpc:campaign_transparency_summary") return { data: [defaultTransparency()] }
    if (call.target === "campaign_impact_reports") {
      return {
        data: {
          campaign_id: CAMPAIGN_ID,
          summary: "Hoàn thành **2 phòng học** an toàn. <script>alert(1)</script> [Xem thêm](javascript:alert(2))",
          highlights: [{ label: "Phòng học hoàn thiện", value: "2 phòng" }],
          published_at: "2026-12-03T10:00:00.000Z",
          created_at: "2026-12-03T09:00:00.000Z",
          updated_at: "2026-12-03T10:00:00.000Z",
        },
      }
    }
    if (call.target === "campaign_milestones") {
      return {
        data: [
          {
            id: MILESTONE_1,
            campaign_id: CAMPAIGN_ID,
            title: "Xây dựng phòng học",
            description: null,
            target_amount: 80_000_000,
            unlock_note: null,
            sort_order: 1,
          },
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
            public_note: "Đổi sang tài khoản chuyên biệt cho chiến dịch.",
          },
        ],
      }
    }
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: "tx-1",
            direction: "out",
            asset: "VND",
            amount: 50_000_000,
            explained: true,
            category: "goods",
            is_refund: false,
            own_transfer_id: null,
            own_transfer_label: null,
            returned_by: null,
            return_bank_fee: 0,
            milestone_id: MILESTONE_1,
          },
          {
            id: "tx-2",
            direction: "out",
            asset: "VND",
            amount: 30_000_000,
            explained: true,
            category: "services",
            is_refund: false,
            own_transfer_id: null,
            own_transfer_label: null,
            returned_by: null,
            return_bank_fee: 0,
            milestone_id: MILESTONE_1,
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

describe("CampaignReportPage security & status gating (DOS/Give#417)", () => {
  it.each(["INVALID_SLUG", "../etc/passwd", "a".repeat(81)])(
    "calls notFound() without hitting DB for invalid slug '%s'",
    async (badSlug) => {
      await expect(CampaignReportPage({ params: Promise.resolve({ slug: badSlug }) })).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.anonCalls).toHaveLength(0)
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[])(
    "returns 404 for non-public status '%s'",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status) }
        return undefined
      }
      await expect(CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
      expect(meta.title).toBe("Không tìm thấy")
      expect(meta.robots).toEqual({ index: false, follow: false })
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("returns 404 when getMoneyTotals returns null", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") return { data: null }
      return baseHandler(call)
    }
    await expect(CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("uses strictly anonymous dbAs() with no token and zero dbService calls", async () => {
    await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)
  })
})

describe("CampaignReportPage rendering, caveats, and safety (DOS/Give#417)", () => {
  it("renders full closing dossier with VND ledger, account swaps, allocation, safe Markdown report, and Decree 93 disclaimer", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Hồ sơ quyết toán: Xây trường Bản Mây")
    expect(meta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/bao-cao`)
    expect(meta.openGraph).toMatchObject({
      type: "article",
      siteName: "Give",
      locale: "vi_VN",
      title: "Hồ sơ quyết toán: Xây trường Bản Mây",
      images: [
        {
          url: `/chien-dich/${SLUG}/bao-cao/opengraph-image`,
          width: 1200,
          height: 630,
          alt: "Xây trường Bản Mây",
        },
      ],
    })
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: [`/chien-dich/${SLUG}/bao-cao/opengraph-image`],
    })
    expect((meta.openGraph as { url?: string } | undefined)?.url).toContain(`/chien-dich/${SLUG}/bao-cao`)

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-campaign-dossier]")).not.toBeNull()
    expect(doc.querySelector("h1")?.textContent).toContain("Hồ sơ quyết toán")
    expect(html).toContain("Nghị định 93/2021/NĐ-CP")
    expect(html).toContain("Quỹ Bản Mây")
    expect(html).toContain("Điểm trường Bản Mây")

    // Reconciled VND ledger numbers
    expect(html).toContain("120.000.000")
    expect(html).toContain("80.000.000")
    expect(html).toContain("38.000.000")

    // Masked account swap disclosure (never raw account numbers)
    expect(doc.querySelector("[data-dossier-account-changes]")).not.toBeNull()
    expect(html).toContain("••••1234")
    expect(html).toContain("••••5678")
    expect(html).toContain("Đổi sang tài khoản chuyên biệt cho chiến dịch.")

    // Category & milestone breakdown with evidence count
    expect(doc.querySelector("[data-dossier-categories]")).not.toBeNull()
    expect(doc.querySelector("[data-dossier-milestones]")).not.toBeNull()
    expect(html).toContain(DISBURSEMENT_CATEGORIES.goods)
    expect(html).toContain(DISBURSEMENT_CATEGORIES.services)
    expect(html).toContain("12 ảnh")

    // Published impact report rendered safely via <Markdown> (no <script> or javascript: href)
    expect(doc.querySelector("[data-dossier-impact-published]")).not.toBeNull()
    expect(html).toContain("<strong>2 phòng học</strong>")
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("javascript:alert")
    expect(doc.querySelector("[data-dossier-impact-highlights]")?.textContent).toContain("Phòng học hoàn thiện")

    // Honest non-audit disclaimer + CSV, dossier ZIP & statement verification links + browser-local toolbar
    expect(doc.querySelector("[data-dossier-disclaimer]")?.textContent).toContain("không phải đơn vị kiểm toán độc lập")
    expect(doc.querySelector('[data-dossier-disclaimer] a[href="/minh-bach#kiem-chung-ho-so"]')).not.toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke/export"]`)).not.toBeNull()
    // Zero public sponsor matches -> no CSR certificate cross-link
    expect(doc.querySelector("[data-dossier-sponsor-certificate-link]")).toBeNull()
    const zipAction = doc.querySelector('[data-report-action="dossier-zip"]')
    expect(zipAction).not.toBeNull()
    expect(zipAction?.getAttribute("href")).toBe(`/chien-dich/${SLUG}/bao-cao/export`)
    expect(zipAction?.getAttribute("download")).toMatch(new RegExp(`^ho-so-nd93-${SLUG}-\\d{4}-\\d{2}-\\d{2}\\.zip$`))
    expect(zipAction?.textContent).toContain("Tải trọn bộ hồ sơ (.zip)")
    expect(doc.querySelector('[data-report-toolbar] [data-slot="infotip-trigger"]')).not.toBeNull()
    expect(html).toContain("In / Lưu PDF")
    expect(html).not.toContain("shasum -a 256 -c MANIFEST.txt")
    expect(doc.querySelector("[data-report-toolbar]")).not.toBeNull()
    expect(doc.querySelector("[data-verification-qr-card]")).not.toBeNull()
    expect(doc.querySelector("[data-dossier-decree13-privacy]")?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(doc.querySelector("[data-dossier-print-footer]")?.textContent).toContain("Điều 19 Nghị định 93/2021/NĐ-CP")
  })

  it("never renders unpublished draft impact report summary or highlights", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN_ID,
            summary: "NỘI DUNG NHÁP TUYỆT MẬT KHÔNG ĐƯỢC LỘ",
            highlights: [{ label: "Chỉ số nháp", value: "999" }],
            published_at: null,
            created_at: "2026-12-03T09:00:00.000Z",
            updated_at: "2026-12-03T09:00:00.000Z",
          },
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-dossier-impact-published]")).toBeNull()
    expect(doc.querySelector("[data-dossier-impact-empty]")).not.toBeNull()
    expect(html).not.toContain("NỘI DUNG NHÁP TUYỆT MẬT KHÔNG ĐƯỢC LỘ")
    expect(html).not.toContain("Chỉ số nháp")
  })

  it("explicitly surfaces unexplained_out_count > 0, interim banner, and breakdown truncation caveats", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") {
        return {
          data: defaultTotals({
            unexplained_out_count: 4,
            unexplained_out_amount: 12_500_000,
          }),
        }
      }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            defaultTransparency({
              unexplained_out_count: 4,
              unexplained_inbound_count: 2,
            }),
          ],
        }
      }
      if (call.target === "public_statement") {
        // Return a full page of rows on every range request to trigger isTruncated (> 5000 rows)
        const rangeArgs = op(call, "range")
        const offset = Number(rangeArgs?.[0] ?? 0)
        const end = Number(rangeArgs?.[1] ?? 999)
        const count = Math.max(0, end - offset + 1)
        return {
          data: Array.from({ length: count }, (_, idx) => ({
            id: `tx-${offset + idx}`,
            direction: "out",
            asset: "VND",
            amount: 10_000,
            explained: true,
            category: "goods",
            is_refund: false,
            own_transfer_id: null,
            own_transfer_label: null,
            returned_by: null,
            return_bank_fee: 0,
            milestone_id: MILESTONE_1,
          })),
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const interimNote = doc.querySelector("[data-dossier-interim]")
    expect(interimNote).not.toBeNull()
    expect(interimNote?.closest(".print\\:hidden")).toBeNull()
    const unexplained = doc.querySelector("[data-dossier-unexplained-warning]")
    expect(unexplained).not.toBeNull()
    expect(unexplained?.textContent).toContain("4 khoản tiền ra")
    expect(unexplained?.textContent).toContain("12.500.000")
    expect(unexplained?.textContent).toContain("2 khoản tiền vào")
    expect(unexplained?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?filter=unexplained"]`)).not.toBeNull()

    const truncated = doc.querySelector("[data-dossier-truncated-warning]")
    expect(truncated).not.toBeNull()
    expect(truncated?.textContent).toContain("5.000")
  })

  it("fails open cleanly when optional secondary queries error", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("closed") }
      if (call.target === "public_campaigns") return { data: defaultTotals() }
      return { error: new Error("temporary read failure") }
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-campaign-dossier]")).not.toBeNull()
    expect(doc.querySelector("[data-dossier-breakdown-unavailable]")).not.toBeNull()
    expect(doc.querySelector("[data-dossier-impact-empty]")).not.toBeNull()
    expect(html).toContain("120.000.000")
  })

  it("renders em-dashes (never fabricated 0 VND / 0%) in milestone rows when milestones exist but both transparency and breakdown fail", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_transparency_summary") return { error: new Error("summary down") }
      if (call.target === "public_statement") return { error: new Error("statement down") }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const unavailable = doc.querySelector("[data-dossier-breakdown-unavailable]")
    expect(unavailable?.textContent).toContain("danh mục và mốc mục tiêu")

    const milestoneRow = doc.querySelector("[data-dossier-milestones] tbody tr")
    expect(milestoneRow).not.toBeNull()
    const cells = [...milestoneRow!.querySelectorAll("td")].map((td) => td.textContent?.trim())
    expect(cells[0]).toBe("Xây dựng phòng học")
    expect(cells[2]).toBe("—")
    expect(cells[3]).toBe("—")
    expect(cells[4]).toBe("—")
    expect(cells[5]).toBe("—")
    expect(milestoneRow!.textContent).not.toContain("0%")
  })

  it("mentions both category and milestone tables in truncation warning when transparency rollup is unavailable", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_transparency_summary") return { error: new Error("summary down") }
      if (call.target === "public_statement") {
        const rangeArgs = op(call, "range")
        const offset = Number(rangeArgs?.[0] ?? 0)
        const end = Number(rangeArgs?.[1] ?? 999)
        const count = Math.max(0, end - offset + 1)
        return {
          data: Array.from({ length: count }, (_, idx) => ({
            id: `tx-${offset + idx}`,
            direction: "out",
            asset: "VND",
            amount: 10_000,
            explained: true,
            category: "goods",
            is_refund: false,
            own_transfer_id: null,
            own_transfer_label: null,
            returned_by: null,
            return_bank_fee: 0,
            milestone_id: MILESTONE_1,
          })),
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const truncated = doc.querySelector("[data-dossier-truncated-warning]")
    expect(truncated).not.toBeNull()
    expect(truncated?.textContent).toContain("Phân bổ giải ngân chưa quét hết toàn bộ sao kê")
    expect(truncated?.textContent).toContain("theo danh mục và theo mốc mục tiêu")
    expect(doc.querySelector("[data-dossier-impact-section]")?.getAttribute("class")).not.toContain("card")
  })

  it("renders Section 2.1 Decree 93 sponsor matching disclosure separating bank-verified vs pending rounds via anonymous dbAs() only (DOS/Give#490)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "sm-1",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Tập đoàn Mùa Xuân",
              sponsor_tagline: "Đợt 1",
              sponsor_website_url: "https://muaxuan.vn",
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 25_000_000,
              starts_at: "2026-10-01T00:00:00.000Z",
              ends_at: "2026-10-31T00:00:00.000Z",
              status: "fulfilled",
              eligible_community_vnd: 25_000_000,
              matched_commitment_vnd: 25_000_000,
              remaining_cap_vnd: 0,
              verified_amount_vnd: 22_000_000,
              eligible_at_fulfillment_vnd: 22_000_000,
              fulfilled_at: "2026-11-02T10:00:00.000Z",
              settlement_booked_at: "2026-11-01T08:30:00.000Z",
            },
            {
              id: "sm-2",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Cổ phần Ánh Dương",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 40_000_000,
              starts_at: "2026-11-05T00:00:00.000Z",
              ends_at: null,
              status: "closed_pending_transfer",
              eligible_community_vnd: 18_000_000,
              matched_commitment_vnd: 18_000_000,
              remaining_cap_vnd: 22_000_000,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Strictly anonymous dbAs() ONLY
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)

    const sponsorSection = doc.querySelector("[data-dossier-sponsor-matches]")
    expect(sponsorSection).not.toBeNull()
    expect(sponsorSection?.textContent).toContain("2.1. Công bố tài trợ đối ứng doanh nghiệp (1:1)")

    // Subtle print:hidden cross-link to the standalone A4 CSR 1:1 Impact Certificate (DOS/Give#902)
    const certificateLink = doc.querySelector("[data-dossier-sponsor-certificate-link]")
    expect(certificateLink).not.toBeNull()
    expect(certificateLink?.getAttribute("href")).toBe(`/chien-dich/${SLUG}/doi-ung`)
    expect(certificateLink?.getAttribute("class")).toContain("print:hidden")
    expect(certificateLink?.textContent).toContain("Xem & in Chứng nhận Tác động Đối ứng 1:1 (A4)")

    const fulfilledBlock = doc.querySelector("[data-dossier-sponsor-fulfilled]")
    expect(fulfilledBlock?.textContent).toContain("Tập đoàn Mùa Xuân")
    expect(fulfilledBlock?.textContent).toContain("25.000.000")
    expect(fulfilledBlock?.textContent).toContain("22.000.000")
    expect(fulfilledBlock?.textContent).toContain("01/11/2026")
    expect(doc.querySelector("[data-dossier-sponsor-fulfilled-note]")?.textContent).toContain(
      "Khoản này đã nằm trong mục 'Khoản tiền vào không phải ủng hộ' và 'Tổng tiền vào tài khoản nhận' ở bảng trên — không cộng trùng."
    )

    const openBlock = doc.querySelector("[data-dossier-sponsor-open]")
    expect(openBlock?.textContent).toContain("Công ty Cổ phần Ánh Dương")
    expect(openBlock?.textContent).toContain("40.000.000")
    expect(openBlock?.textContent).toContain("18.000.000")
    expect(doc.querySelector("[data-dossier-sponsor-open-note]")?.textContent).toContain(
      "Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận."
    )

    // Main VND ledger totals stay 100% untouched (paidVnd remains 120M)
    expect(html).toContain("120.000.000")
  })

  it("applies print-safe content-visibility:auto to off-screen dossier sections and long lists (index >= 6) (DOS/Give#505)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_account_changes") {
        return {
          data: Array.from({ length: 8 }, (_, idx) => ({
            id: `swap-${idx + 1}`,
            campaign_id: CAMPAIGN_ID,
            changed_at: `2026-10-${String(idx + 10).padStart(2, "0")}T08:00:00.000Z`,
            old_bank_bin: "970436",
            old_account_number_masked: `****${1000 + idx}`,
            new_bank_bin: "970415",
            new_account_number_masked: `****${2000 + idx}`,
            public_note: `Đổi tài khoản lần ${idx + 1}`,
          })),
        }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN_ID,
            summary: "Tổng kết hoàn thành dự án.",
            highlights: Array.from({ length: 8 }, (_, idx) => ({
              label: `Chỉ số ${idx + 1}`,
              value: `${(idx + 1) * 10} học sinh`,
            })),
            published_at: "2026-12-03T10:00:00.000Z",
            updated_at: "2026-12-03T10:00:00.000Z",
          },
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Section 3 long account-change list: first 6 paint immediately, index >= 6 defer off-screen safely for print.
    const accountItems = Array.from(doc.querySelectorAll("[data-dossier-account-changes] > li"))
    expect(accountItems).toHaveLength(8)
    for (let i = 0; i < 6; i++) {
      expect(accountItems[i].getAttribute("class") ?? "").not.toContain("[content-visibility:auto]")
    }
    for (let i = 6; i < 8; i++) {
      const cls = accountItems[i].getAttribute("class") ?? ""
      expect(cls).toContain("[content-visibility:auto]")
      expect(cls).toContain("[contain-intrinsic-size:auto_96px]")
      expect(cls).toContain("print:[content-visibility:visible]")
    }

    // Section 4 & Section 5 off-screen heavy sections use print-safe content-visibility:auto.
    const allocationCls =
      doc.querySelector('section[aria-labelledby="dossier-allocation-heading"]')?.getAttribute("class") ?? ""
    expect(allocationCls).toContain("[content-visibility:auto]")
    expect(allocationCls).toContain("[contain-intrinsic-size:auto_320px]")
    expect(allocationCls).toContain("print:[content-visibility:visible]")

    const impactCls = doc.querySelector("[data-dossier-impact-section]")?.getAttribute("class") ?? ""
    expect(impactCls).toContain("[content-visibility:auto]")
    expect(impactCls).toContain("[contain-intrinsic-size:auto_320px]")
    expect(impactCls).toContain("print:[content-visibility:visible]")
    expect(impactCls).not.toContain("card")

    // Section 5 highlights grid: index >= 6 defer off-screen safely for print.
    const highlightItems = Array.from(doc.querySelectorAll("[data-dossier-impact-highlights] > div"))
    expect(highlightItems).toHaveLength(8)
    for (let i = 0; i < 6; i++) {
      expect(highlightItems[i].getAttribute("class") ?? "").not.toContain("[content-visibility:auto]")
    }
    for (let i = 6; i < 8; i++) {
      const cls = highlightItems[i].getAttribute("class") ?? ""
      expect(cls).toContain("[content-visibility:auto]")
      expect(cls).toContain("[contain-intrinsic-size:auto_96px]")
      expect(cls).toContain("print:[content-visibility:visible]")
    }
  })

  it("applies A4 print pagination hygiene, shared PrintVerificationHeader with QR SVG, zero .card clipping on multi-page sections, single H1, dual vector QRs, and Article 19 footer (DOS/Give#648, #768)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Root wrapper + route-scoped A4 print CSS
    const root = doc.querySelector("[data-campaign-dossier]")
    expect(root?.getAttribute("class")).toContain("decree93-report-root")
    const printStyle = doc.querySelector("style[data-decree93-print-css]")?.textContent ?? ""
    expect(printStyle).toContain("@page { size: A4 portrait;")
    expect(printStyle).toContain(".decree93-section")

    // Shared PrintVerificationHeader replaces screen <header> in print (zero duplicate print masthead; single H1)
    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    expect(doc.querySelector("header")?.getAttribute("class")).toContain("print:hidden")
    const printLetterhead = doc.querySelector('[data-print-verification-header="report"]')
    expect(printLetterhead).not.toBeNull()
    expect(printLetterhead?.getAttribute("class")).toContain("hidden")
    expect(printLetterhead?.getAttribute("class")).toContain("print:block")
    expect(printLetterhead?.getAttribute("class")).toContain("print:break-inside-avoid")
    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe(
      "HỒ SƠ TỔNG KẾT CÔNG KHAI NGHỊ ĐỊNH 93/2021"
    )
    expect(doc.querySelector("[data-print-header-organizer]")?.textContent).toContain("Quỹ Bản Mây")
    expect(doc.querySelector("[data-print-header-organizer]")?.textContent).toContain("Đã xác minh")
    expect(doc.querySelector("[data-print-header-account]")?.textContent).toContain("TK MBBank ••••5678")
    expect(doc.querySelector("[data-print-header-canonical-url]")?.getAttribute("href")).toBe(
      `https://give.vn/chien-dich/${SLUG}/bao-cao`
    )
    expect(doc.querySelector("[data-print-header-secondary-url]")?.textContent).toContain(
      `https://give.vn/chien-dich/${SLUG}/sao-ke`
    )
    const letterheadQr = doc.querySelector('[data-print-header-qr] svg[role="img"]')
    expect(letterheadQr?.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(letterheadQr?.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(letterheadQr?.querySelector('path[fill="#111318"]')).not.toBeNull()
    expect(doc.querySelector("[data-print-header-qr-caption]")?.textContent).toBe(
      "Quét mã để đối chiếu trực tiếp trên give.vn"
    )

    // Multi-page sections 1-5 never use .card (which forces break-inside: avoid in globals.css)
    const sectionIds = [
      "dossier-identity-heading",
      "dossier-ledger-heading",
      "dossier-account-changes-heading",
      "dossier-allocation-heading",
      "dossier-impact-heading",
    ]
    for (const id of sectionIds) {
      const section = doc.querySelector(`section[aria-labelledby="${id}"]`)
      expect(section).not.toBeNull()
      const tokens = (section?.getAttribute("class") ?? "").split(/\s+/)
      expect(tokens).not.toContain("card")
      expect(tokens).toContain("decree93-section")
    }

    // Every table wrapper prevents print horizontal clipping and exposes an accessible scroll region (DOS/Give#675)
    const tables = Array.from(doc.querySelectorAll("table"))
    expect(tables.length).toBeGreaterThanOrEqual(3)
    for (const table of tables) {
      const wrap = table.parentElement
      expect(wrap?.getAttribute("data-slot")).toBe("table-container")
      expect(wrap?.getAttribute("role")).toBe("region")
      expect(wrap?.getAttribute("tabindex")).toBe("0")
      expect(wrap?.getAttribute("aria-label")).toBeTruthy()
      const wrapCls = wrap?.getAttribute("class") ?? ""
      expect(wrapCls).toContain("overflow-x-auto")
      expect(wrapCls).toContain("print:overflow-visible")
      expect(wrapCls).toContain("decree93-table-wrap")
      const numericCells = Array.from(table.querySelectorAll("td.tabular-nums, th.tabular-nums"))
      expect(numericCells.length).toBeGreaterThan(0)
    }

    // Dual crisp SSR SVG QRs (statement + report) with hardcoded high-contrast fills
    const svgs = Array.from(doc.querySelectorAll('[data-verification-qr-card] svg[role="img"]'))
    expect(svgs).toHaveLength(2)
    for (const svg of svgs) {
      expect(svg.getAttribute("shape-rendering")).toBe("crispEdges")
      expect(svg.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
      expect(svg.querySelector('path[fill="#111318"]')).not.toBeNull()
    }

    // Print-only Article 19 signature footer
    const printFooter = doc.querySelector("[data-dossier-print-footer]")
    expect(printFooter).not.toBeNull()
    const footerCls = printFooter?.getAttribute("class") ?? ""
    expect(footerCls).toContain("hidden")
    expect(footerCls).toContain("print:block")
    expect(footerCls).toContain("decree93-keep-together")
    expect(printFooter?.textContent).toContain("Đại diện đơn vị / cá nhân vận động")
    expect(printFooter?.textContent).toContain("Người đối chiếu / tiếp nhận hồ sơ")
  })

  it("renders exact BigInt VND metrics above MAX_SAFE_INTEGER and enforces the 99% explained-ratio cap (DOS/Give#648)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: defaultTotals({
            paid_amount: "9007199254740995",
            disbursed_amount: "9007199254740995",
            unexplained_out_amount: "1",
            unexplained_out_count: 1,
            refunded_amount: "0",
          }),
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Exact BigInt formatting preserves ...995 and ...994 (no IEEE-754 float rounding to ...996)
    expect(html).toContain("9.007.199.254.740.995")
    expect(html).toContain("9.007.199.254.740.994")
    expect(html).not.toContain("9.007.199.254.740.996")

    // Headline Tỷ lệ chi đã giải trình (%) capped at 99% when any unexplained outflow exists
    const ratioTile = doc.querySelector("[data-dossier-explained-ratio]")
    expect(ratioTile?.textContent).toContain("Tỷ lệ chi đã giải trình (%)")
    expect(ratioTile?.textContent).toContain("99%")
    expect(ratioTile?.textContent).not.toContain("100%")
  })

  it("surfaces reconciliation, non-VND campaign, and excluded non-VND statement warnings explicitly (DOS/Give#648)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: defaultTotals({
            asset: "USD",
            paid_amount: 50_000_000,
            disbursed_amount: 80_000_000, // exceeds paid_amount -> isReconciled === false
            refunded_amount: 0,
          }),
        }
      }
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: "tx-usd-1",
              direction: "out",
              asset: "USD",
              amount: 100,
              explained: true,
              category: "goods",
              is_refund: false,
              own_transfer_id: null,
              own_transfer_label: null,
              returned_by: null,
              return_bank_fee: 0,
              milestone_id: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-dossier-non-vnd-campaign-warning]")?.textContent).toContain("USD")
    expect(doc.querySelector("[data-dossier-reconciliation-warning]")?.textContent).toContain("cần đối chiếu bổ sung")
    expect(doc.querySelector("[data-dossier-excluded-non-vnd-warning]")?.textContent).toContain("1 giao dịch tiền ra")
    const summaryCaveat = doc.querySelector("[data-dossier-screen-summary-caveat]")
    expect(summaryCaveat?.textContent).toContain("USD")
    expect(summaryCaveat?.querySelector('a[href="#dossier-ledger-heading"]')).not.toBeNull()
  })

  it("aligns exhausted active and unreconciled fulfilled CSR badges & placement with /doanh-nghiep and /doi-ung (DOS/Give#950)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "sm-reconciled",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Tập đoàn Đã Đối Soát",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 25_000_000,
              starts_at: "2026-10-01T00:00:00.000Z",
              ends_at: "2026-10-15T00:00:00.000Z",
              status: "fulfilled",
              eligible_community_vnd: 25_000_000,
              matched_commitment_vnd: 25_000_000,
              remaining_cap_vnd: 0,
              verified_amount_vnd: 25_000_000,
              eligible_at_fulfillment_vnd: 25_000_000,
              fulfilled_at: "2026-10-18T08:00:00.000Z",
              settlement_booked_at: "2026-10-17T08:00:00.000Z",
            },
            {
              id: "sm-unreconciled",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Chờ Đối Soát",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 40_000_000,
              starts_at: "2026-10-20T00:00:00.000Z",
              ends_at: "2026-10-31T00:00:00.000Z",
              status: "fulfilled",
              eligible_community_vnd: 32_000_000,
              matched_commitment_vnd: 32_000_000,
              remaining_cap_vnd: 8_000_000,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: "2026-11-02T09:00:00.000Z",
              settlement_booked_at: "2026-11-01T09:00:00.000Z",
            },
            {
              id: "sm-exhausted",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Chạm Trần",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 30_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 45_000_000,
              matched_commitment_vnd: 30_000_000,
              remaining_cap_vnd: 0,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
            {
              id: "sm-open-active",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Đang Mở",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 20_000_000,
              starts_at: "2026-11-10T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 8_000_000,
              matched_commitment_vnd: 8_000_000,
              remaining_cap_vnd: 12_000_000,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Only the bank-reconciled fulfilled round appears in the verified settled table
    const fulfilledBlock = doc.querySelector("[data-dossier-sponsor-fulfilled]")
    expect(fulfilledBlock?.textContent).toContain("Tập đoàn Đã Đối Soát")
    expect(fulfilledBlock?.textContent).toContain("17/10/2026")
    expect(fulfilledBlock?.textContent).not.toContain("Công ty Chờ Đối Soát")
    expect(fulfilledBlock?.textContent).not.toContain("Công ty Chạm Trần")
    expect(fulfilledBlock?.textContent).not.toContain("01/11/2026")

    const openBlock = doc.querySelector("[data-dossier-sponsor-open]")
    expect(openBlock).not.toBeNull()
    expect(openBlock?.querySelector("h4")?.textContent).toBe("Đang mở / chờ chuyển khoản & đối soát")

    // Unreconciled fulfilled: warning badge "Chờ đối soát" + matchedCommitmentVnd (never "Đã đối soát" or 0 ₫ settled)
    const unreconciledRow = openBlock?.querySelector('[data-dossier-sponsor-row="sm-unreconciled"]')
    expect(unreconciledRow).not.toBeNull()
    const unreconciledBadge = unreconciledRow?.querySelector("[data-dossier-sponsor-status-badge]")
    expect(unreconciledBadge?.textContent?.trim()).toBe("Chờ đối soát")
    expect(unreconciledBadge?.getAttribute("class")).toContain("bg-warning-soft")
    expect(unreconciledBadge?.getAttribute("class")).toContain("text-warning")
    expect(unreconciledRow?.textContent).toContain("32.000.000")
    expect(unreconciledRow?.textContent).not.toContain("Đã đối soát")
    expect(unreconciledRow?.textContent).not.toContain("01/11/2026")

    // Exhausted active: neutral badge "Đã chạm trần đối ứng" + exhausted-cap copy (never claiming active open matching)
    const exhaustedRow = openBlock?.querySelector('[data-dossier-sponsor-row="sm-exhausted"]')
    expect(exhaustedRow).not.toBeNull()
    const exhaustedBadge = exhaustedRow?.querySelector("[data-dossier-sponsor-status-badge]")
    expect(exhaustedBadge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(exhaustedBadge?.getAttribute("class")).toContain("bg-surface")
    expect(exhaustedBadge?.getAttribute("class")).toContain("text-muted")
    expect(exhaustedRow?.textContent).toContain("30.000.000")
    expect(exhaustedRow?.textContent).toContain("Hạn mức đối ứng còn lại")
    expect(exhaustedRow?.textContent).toContain("đóng góp mới không phát sinh thêm đối ứng")
    expect(exhaustedRow?.textContent).not.toContain("chờ doanh nghiệp chuyển khoản")
    expect(exhaustedRow?.textContent).not.toContain("Đang tài trợ đối ứng 1:1")

    // Open active: brand badge "Đang tài trợ đối ứng 1:1"
    const openActiveRow = openBlock?.querySelector('[data-dossier-sponsor-row="sm-open-active"]')
    expect(openActiveRow).not.toBeNull()
    const openActiveBadge = openActiveRow?.querySelector("[data-dossier-sponsor-status-badge]")
    expect(openActiveBadge?.textContent?.trim()).toBe("Đang tài trợ đối ứng 1:1")
    expect(openActiveBadge?.getAttribute("class")).toContain("bg-primary-soft")
    expect(openActiveBadge?.getAttribute("class")).toContain("text-primary")
    expect(openActiveRow?.textContent).toContain("8.000.000")

    // DOS/Give#1348: header, organizer verification, and sponsor status badges wrap cleanly inside min-w-0 containers
    for (const badge of [unreconciledBadge, exhaustedBadge, openActiveBadge]) {
      const classes = badge?.getAttribute("class")?.split(/\s+/) ?? []
      expect(classes).toEqual(
        expect.arrayContaining([
          "h-auto",
          "min-h-6",
          "py-0.5",
          "leading-snug",
          "max-w-full",
          "whitespace-normal",
          "[print-color-adjust:exact]",
        ])
      )
      expect(classes).not.toContain("whitespace-nowrap")
    }
    const headerBadges = Array.from(doc.querySelectorAll("header.print\\:hidden span.rounded.font-semibold"))
    expect(headerBadges.length).toBeGreaterThanOrEqual(3)
    for (const badge of headerBadges) {
      const classes = badge.getAttribute("class")?.split(/\s+/) ?? []
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.getAttribute("class")?.split(/\s+/)).toContain("min-w-0")
    }

    // Unreconciled fulfilled row present -> footnote accurately notes awaiting bank-statement reconciliation (DOS/Give#955)
    const openNote = doc.querySelector("[data-dossier-sponsor-open-note]")?.textContent?.trim()
    expect(openNote).toBe(
      "Cam kết dự kiến hoặc đã ghi nhận chuyển khoản nhưng chưa khớp bút toán sao kê ngân hàng; chưa tính vào phần tài trợ đối ứng đã đối soát."
    )
  })

  it("omits verified settled table and avoids active-open heading when only unreconciled fulfilled and exhausted active rounds exist (DOS/Give#950)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "sm-unreconciled-only",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Chờ Khớp Sao Kê",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 15_000_000,
              starts_at: "2026-10-01T00:00:00.000Z",
              ends_at: "2026-10-20T00:00:00.000Z",
              status: "fulfilled",
              eligible_community_vnd: 12_000_000,
              matched_commitment_vnd: 12_000_000,
              remaining_cap_vnd: 3_000_000,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: "2026-10-21T08:00:00.000Z",
              settlement_booked_at: null,
            },
            {
              id: "sm-exhausted-only",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Đã Chạm Trần",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 20_000_000,
              starts_at: "2026-10-10T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 25_000_000,
              matched_commitment_vnd: 20_000_000,
              remaining_cap_vnd: 0,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-dossier-sponsor-fulfilled]")).toBeNull()
    const openBlock = doc.querySelector("[data-dossier-sponsor-open]")
    expect(openBlock).not.toBeNull()
    expect(openBlock?.querySelector("h4")?.textContent).toBe("Chờ chuyển khoản / đối soát sao kê")
    expect(openBlock?.textContent).not.toContain("Đã đối soát")
    expect(openBlock?.textContent).not.toContain("Đang mở")
    expect(openBlock?.textContent).toContain("Chờ đối soát")
    expect(openBlock?.textContent).toContain("Đã chạm trần đối ứng")
    expect(openBlock?.textContent).toContain("12.000.000")
    expect(openBlock?.textContent).toContain("20.000.000")
    expect(doc.querySelector("[data-dossier-sponsor-open-note]")?.textContent?.trim()).toBe(
      "Cam kết dự kiến hoặc đã ghi nhận chuyển khoản nhưng chưa khớp bút toán sao kê ngân hàng; chưa tính vào phần tài trợ đối ứng đã đối soát."
    )
  })

  it("keeps active badge & standard open-table footnote when active remaining_cap_vnd is null/malformed and no unreconciled fulfilled rows exist (DOS/Give#955)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "sm-null-remaining",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Null Cap",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 25_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 10_000_000,
              matched_commitment_vnd: 10_000_000,
              remaining_cap_vnd: null,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
            {
              id: "sm-null-at-cap",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Null Chạm Mức",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 20_000_000,
              starts_at: "2026-11-02T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 20_000_000,
              matched_commitment_vnd: 20_000_000,
              remaining_cap_vnd: null,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
            {
              id: "sm-explicit-zero",
              campaign_id: CAMPAIGN_ID,
              sponsor_name: "Công ty Chạm Trần Thực",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 15_000_000,
              starts_at: "2026-11-05T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 20_000_000,
              matched_commitment_vnd: 15_000_000,
              remaining_cap_vnd: 0,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const openBlock = doc.querySelector("[data-dossier-sponsor-open]")
    expect(openBlock).not.toBeNull()
    expect(openBlock?.querySelector("h4")?.textContent).toBe("Đang mở / chờ chuyển khoản & đối soát")

    // Null remaining_cap_vnd stays active ("Đang tài trợ đối ứng 1:1", brand tone), NOT "Đã chạm trần đối ứng"
    for (const rowId of ["sm-null-remaining", "sm-null-at-cap"]) {
      const nullRow = openBlock?.querySelector(`[data-dossier-sponsor-row="${rowId}"]`)
      const nullBadge = nullRow?.querySelector("[data-dossier-sponsor-status-badge]")
      expect(nullBadge?.textContent?.trim()).toBe("Đang tài trợ đối ứng 1:1")
      expect(nullBadge?.getAttribute("class")).toContain("bg-primary-soft")
      expect(nullRow?.textContent).not.toContain("Đã chạm trần đối ứng")
      expect(nullRow?.textContent).not.toContain("đóng góp mới không phát sinh thêm đối ứng")
    }

    // Explicit remaining_cap_vnd: 0 still renders "Đã chạm trần đối ứng" (neutral)
    const zeroRow = openBlock?.querySelector('[data-dossier-sponsor-row="sm-explicit-zero"]')
    const zeroBadge = zeroRow?.querySelector("[data-dossier-sponsor-status-badge]")
    expect(zeroBadge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(zeroBadge?.getAttribute("class")).toContain("bg-surface")
    expect(zeroRow?.textContent).toContain("đóng góp mới không phát sinh thêm đối ứng")

    // Zero unreconciled fulfilled rows -> preserves original pending open-table footnote
    expect(doc.querySelector("[data-dossier-sponsor-open-note]")?.textContent?.trim()).toBe(
      "Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận."
    )
  })

  it("renders Wave 8A plain-language screen header, 4-number summary strip above Section 1, and collapsed technical disclosures while preserving A4 print blocks (DOS/Give#1106)", async () => {
    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Deduplicated Nghị định 93/2021/NĐ-CP in screen header (appears once, never duplicated in badge row)
    const header = doc.querySelector("header")
    expect(header).not.toBeNull()
    const decreeMatches = (header?.textContent ?? "").match(/Nghị định 93\/2021\/NĐ-CP/g) ?? []
    expect(decreeMatches).toHaveLength(1)

    // Scannable 4-number screen summary strip above Section 1 (print:hidden)
    const summaryStrip = doc.querySelector("[data-dossier-screen-summary]")
    expect(summaryStrip).not.toBeNull()
    expect(summaryStrip?.getAttribute("class")).toContain("print:hidden")
    const summaryTerms = Array.from(summaryStrip!.querySelectorAll("dt")).map((dt) => dt.textContent?.trim())
    expect(summaryTerms).toEqual(["Tiền vào", "Đã giải ngân", "Số dư", "Giải trình"])
    expect(summaryStrip?.textContent).toContain("120.000.000")
    expect(summaryStrip?.textContent).toContain("80.000.000")
    expect(summaryStrip?.textContent).toContain("38.000.000")
    expect(summaryStrip?.textContent).toContain("100%")

    // Summary strip precedes Section 1 in document order
    const identitySection = doc.querySelector('section[aria-labelledby="dossier-identity-heading"]')
    expect(identitySection).not.toBeNull()
    expect(html.indexOf("data-dossier-screen-summary")).toBeLessThan(html.indexOf("dossier-identity-heading"))

    // Technical precision note (BigInt) sits in Section 2 InfoTip (hidden in print)
    const precisionPopover = doc.querySelector("#dossier-ledger-precision-info")
    expect(precisionPopover).not.toBeNull()
    expect(precisionPopover?.textContent).toContain("BigInt")

    // Decree 13 & SHA-256 technical notes collapse into closed <details> on screen, while print keeps full Decree 13 block
    const techDetails = doc.querySelector("details[data-dossier-technical-details]")
    expect(techDetails).not.toBeNull()
    expect(techDetails?.hasAttribute("open")).toBe(false)
    expect(techDetails?.getAttribute("class")).toContain("print:hidden")
    expect(techDetails?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(techDetails?.textContent).toContain("SHA-256")
    expect(techDetails?.textContent).toContain("BigInt")

    const printPrivacyBlock = doc.querySelector("[data-dossier-decree13-privacy]")
    expect(printPrivacyBlock).not.toBeNull()
    expect(printPrivacyBlock?.getAttribute("class")).toContain("hidden")
    expect(printPrivacyBlock?.getAttribute("class")).toContain("print:block")
  })

  it("renders 1-click ShareButtons inside the screen-only header (DOS/Give#1144, #1547)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const shareWrapper = doc.querySelector("header.print\\:hidden [data-dossier-share]")
    expect(shareWrapper).not.toBeNull()
    expect(shareWrapper?.querySelector("[data-share-buttons]")).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="copy"]')).not.toBeNull()
    const dossierCaptionBtn = shareWrapper?.querySelector('[data-share-action="statement-caption"]')
    expect(dossierCaptionBtn).not.toBeNull()
    expect(dossierCaptionBtn?.textContent?.trim()).toBe("Chép tóm tắt hồ sơ NĐ 93")
    expect(dossierCaptionBtn?.getAttribute("class")).toContain("print:hidden")
    expect(dossierCaptionBtn?.getAttribute("class")).toContain("min-h-11")
    expect(dossierCaptionBtn?.getAttribute("class")).toContain("btn-secondary")
    expect(dossierCaptionBtn?.getAttribute("class")).not.toContain("btn-primary")
  })

  it("emits safeJsonLd-escaped Report and BreadcrumbList JSON-LD with Decree-13 masking and zero PII (DOS/Give#1153)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const prevHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("closed"),
            title: 'Xây trường 0912345678 </script><script>alert("xss")</script>',
          },
        }
      }
      return prevHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    expect(scripts).toHaveLength(2)

    const rawScripts = scripts.map((s) => s.textContent ?? "").join("\n")
    expect(rawScripts).not.toContain("<script>")
    expect(rawScripts).not.toContain("0912345678")

    const payloads = scripts.map((s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>)
    const report = payloads.find((p) => p["@type"] === "Report")
    const breadcrumb = payloads.find((p) => p["@type"] === "BreadcrumbList")

    expect(report).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Report",
      url: `https://give.vn/chien-dich/${SLUG}/bao-cao`,
      image: `https://give.vn/chien-dich/${SLUG}/bao-cao/opengraph-image`,
      inLanguage: "vi",
      about: {
        "@type": "Project",
        name: 'Xây trường ••••678 </script><script>alert("xss")</script>',
        url: `https://give.vn/chien-dich/${SLUG}`,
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
        { "@type": "ListItem", position: 2, name: "Khám phá", item: "https://give.vn/chien-dich" },
        {
          "@type": "ListItem",
          position: 3,
          name: 'Xây trường ••••678 </script><script>alert("xss")</script>',
          item: `https://give.vn/chien-dich/${SLUG}`,
        },
        expect.objectContaining({
          "@type": "ListItem",
          position: 4,
          item: `https://give.vn/chien-dich/${SLUG}/bao-cao`,
        }),
      ],
    })
  })

  it("wires exact BigInt, isInterim, isReconciled, and non-VND asset props into ShareButtons statementCaption (Give v110B, DOS/Give#1492)", async () => {
    const findStatementCaptionProp = (node: unknown): Record<string, unknown> | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const item of node) {
          const found = findStatementCaptionProp(item)
          if (found) return found
        }
        return null
      }
      const el = node as { props?: { statementCaption?: Record<string, unknown>; children?: unknown } }
      if (el.props?.statementCaption) return el.props.statementCaption
      return el.props?.children ? findStatementCaptionProp(el.props.children) : null
    }

    const closedTree = await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(findStatementCaptionProp(closedTree)).toMatchObject({
      title: "Xây trường Bản Mây",
      slug: SLUG,
      variant: "dossier",
      asset: "VND",
      paidVnd: "120000000",
      disbursedVnd: "80000000",
      refundedVnd: "2000000",
      remainingVnd: "38000000",
      unexplainedOutCount: 0,
      unexplainedOutVnd: "0",
      explainedPercent: 100,
      isInterim: false,
      isReconciled: true,
    })

    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") {
        return {
          data: defaultTotals({
            asset: "USDC",
            paid_amount: 100_000,
            disbursed_amount: 150_000,
            refunded_amount: 0,
            unexplained_out_count: 2,
            unexplained_out_amount: 20_000,
          }),
        }
      }
      return baseHandler(call)
    }

    const interimUnreconciledTree = await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(findStatementCaptionProp(interimUnreconciledTree)).toMatchObject({
      variant: "dossier",
      asset: "USDC",
      isInterim: true,
      isReconciled: false,
      unexplainedOutCount: 2,
    })
  })

  it("renders CampaignDossierCardExportButton with exact BigInt, non-VND, and interim props inside [data-dossier-share] (Give v118D, DOS/Give#1579)", async () => {
    const findCardInputProp = (node: unknown): Record<string, unknown> | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const item of node) {
          const found = findCardInputProp(item)
          if (found) return found
        }
        return null
      }
      const el = node as { props?: { input?: Record<string, unknown>; children?: unknown } }
      if (el.props?.input && typeof el.props.input === "object" && "paidVnd" in el.props.input) {
        return el.props.input
      }
      return el.props?.children ? findCardInputProp(el.props.children) : null
    }

    const closedTree = await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(findCardInputProp(closedTree)).toMatchObject({
      campaignTitle: "Xây trường Bản Mây",
      slug: SLUG,
      organizerName: "Quỹ Bản Mây",
      organizerVerified: true,
      organizerKindLabel: "Tổ chức",
      isInterim: false,
      isReconciled: true,
      asset: "VND",
      isNonVndCampaign: false,
      paidVnd: "120000000",
      disbursedVnd: "80000000",
      refundedVnd: "2000000",
      remainingVnd: "38000000",
      unexplainedOutCount: 0,
      unexplainedOutVnd: "0",
      disbursementsExplainedPercent: 100,
    })

    const html = renderToStaticMarkup(closedTree)
    const doc = parseDoc(html)
    const exportBtn = doc.querySelector(
      "header.print\\:hidden [data-dossier-share] [data-export-campaign-dossier-card]"
    )
    expect(exportBtn).not.toBeNull()
    expect(exportBtn?.getAttribute("class")).toContain("btn-secondary")
    expect(exportBtn?.getAttribute("class")).toContain("min-h-11")
    expect(exportBtn?.getAttribute("class")).toContain("print:hidden")
    expect(exportBtn?.textContent).toContain("Tải thẻ hồ sơ NĐ 93 PNG (1080×1080)")
    expect(
      doc.querySelector("header.print\\:hidden [data-dossier-share] [data-campaign-dossier-card-status]")
    ).not.toBeNull()

    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") {
        return {
          data: defaultTotals({
            asset: "USDC",
            paid_amount: 100_000,
            disbursed_amount: 150_000,
            refunded_amount: 0,
            unexplained_out_count: 2,
            unexplained_out_amount: 20_000,
          }),
        }
      }
      return baseHandler(call)
    }

    const interimNonVndTree = await CampaignReportPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(findCardInputProp(interimNonVndTree)).toMatchObject({
      asset: "USDC",
      isNonVndCampaign: true,
      isInterim: true,
      isReconciled: false,
      unexplainedOutCount: 2,
    })
  })
})
