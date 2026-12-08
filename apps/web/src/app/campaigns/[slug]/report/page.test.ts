// @vitest-environment happy-dom
/**
 * Page-level tests for `/campaigns/[slug]/report` (DOS/Give#417):
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero tokens).
 * - Strict 404 gating on `SLUG_PATTERN`, length, `isPublicStatus`, and missing totals.
 * - Reconciled VND ledger, masked account swap disclosures, category & milestone tables,
 *   unexplained & truncation caveats, safe `<Markdown>` impact report gating (`published_at !== null`),
 *   honest Decree 93/2021 disclaimer, and fail-open secondary queries.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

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
    throw new Error("dbService must never be called from /campaigns/[slug]/report")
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
    expect(meta.alternates?.canonical).toBe(`/campaigns/${SLUG}/report`)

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

    // Honest non-audit disclaimer + CSV & statement verification links
    expect(doc.querySelector("[data-dossier-disclaimer]")?.textContent).toContain("không phải đơn vị kiểm toán độc lập")
    expect(doc.querySelector(`a[href="/campaigns/${SLUG}/statement"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/campaigns/${SLUG}/statement/export"]`)).not.toBeNull()
    expect(html).toContain("In / Lưu hồ sơ PDF")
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

    expect(doc.querySelector("[data-dossier-interim]")).not.toBeNull()
    const unexplained = doc.querySelector("[data-dossier-unexplained-warning]")
    expect(unexplained).not.toBeNull()
    expect(unexplained?.textContent).toContain("4 khoản tiền ra")
    expect(unexplained?.textContent).toContain("12.500.000")
    expect(unexplained?.textContent).toContain("2 khoản tiền vào")
    expect(unexplained?.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=unexplained"]`)).not.toBeNull()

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
})
