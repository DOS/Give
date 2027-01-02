// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  serviceHandler: null as Handler | null,
  serviceCalls: [] as Call[],
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
}))

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})
vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.anonHandler(call), state.anonCalls),
  dbService: () => {
    if (!state.serviceHandler) {
      throw new Error("dbService must not be called on StatementPage in Safe Mode")
    }
    return fakeDb((call) => state.serviceHandler!(call), state.serviceCalls)
  },
}))
vi.mock("./actions", () => ({ reportEvidence: vi.fn(async () => null) }))

const { default: StatementPage, generateMetadata } = await import("./page")

function campaignFixture(status: CampaignStatus = "live", extra: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Cùng dựng lớp học mới.",
    story: "Nội dung chi tiết.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Đơn vị thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-11-10T00:00:00.000Z",
    approved_at: "2026-11-11T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-11T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...extra,
  }
}

const TOTALS_ROW = {
  id: CAMPAIGN_ID,
  type: "give",
  asset: "VND",
  goal_amount: 100_000_000,
  pledged_amount: 0,
  paid_amount: 2_500_000,
  disbursable_amount: 2_500_000,
  disbursed_amount: 700_000,
  refunded_amount: 100_000,
  unexplained_out_amount: 200_000,
  unexplained_out_count: 1,
  supporters_count: 5,
  other_in_amount: 0,
  refund_owed_amount: 0,
  backers_count: 0,
  payments_stopped_at: null,
  payments_stopped_note: null,
  own_transfer_amount: 0,
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.serviceCalls.length = 0
  state.serviceHandler = null
  state.session = null
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.dos.me")
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("live") }
    if (call.target === "public_campaigns") return { data: TOTALS_ROW }
    if (call.target === "public_statement") return { data: [], count: 0 }
    if (call.target === "public_account_changes") return { data: [] }
    if (call.target === "public_disbursement_evidence") return { data: [] }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("StatementPage export controls & print masthead (DOS/Give#336)", () => {
  it("exports generateMetadata with campaign OpenGraph and Twitter large image cards (DOS/Give#731)", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Sao kê: Xây trường Bản Mây")
    expect(meta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/sao-ke`)
    expect(meta.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: `/chien-dich/${SLUG}/sao-ke`,
      images: [
        {
          url: `/chien-dich/${SLUG}/sao-ke/opengraph-image`,
          width: 1200,
          height: 630,
          alt: "Xây trường Bản Mây",
        },
      ],
    })
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: [`/chien-dich/${SLUG}/sao-ke/opengraph-image`],
    })
  })

  it("renders CSV download link and print button inside a print:hidden bar and includes a print-only masthead", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const reportLink = doc.querySelector(`a[href="/chien-dich/${SLUG}/bao-cao"]`)
    expect(reportLink).not.toBeNull()
    expect(reportLink?.textContent).toContain("Báo cáo NĐ 93 (A4/PDF)")
    expect(reportLink?.className).toContain("min-h-11")
    expect(reportLink?.className).toContain("focus-visible:-outline-offset-4")
    expect(reportLink?.closest(".print\\:hidden")).not.toBeNull()

    const csvLink = doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke/export"]`)
    expect(csvLink).not.toBeNull()
    expect(csvLink?.textContent).toContain("Tải CSV sao kê")
    expect(csvLink?.getAttribute("download")).toBe(`sao-ke-${SLUG}.csv`)
    expect(csvLink?.className).toContain("min-h-11")
    expect(csvLink?.className).toContain("focus-visible:-outline-offset-4")
    expect(csvLink?.closest(".print\\:hidden")).not.toBeNull()

    const printButton = [...doc.querySelectorAll("button")].find((b) => b.textContent?.includes("In / Lưu PDF A4"))
    expect(printButton).toBeDefined()
    expect(printButton?.className).toContain("min-h-11")
    expect(printButton?.className).toContain("focus-visible:-outline-offset-4")
    expect(printButton?.className).toContain("print:hidden")
    expect(printButton?.closest(".print\\:hidden")).not.toBeNull()

    const checkerLink = doc.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(checkerLink).not.toBeNull()
    expect(checkerLink?.textContent).toContain("Kiểm tra sao kê")
    expect(checkerLink?.className).toContain("min-h-11")
    expect(checkerLink?.className).toContain("link")
    expect(checkerLink?.className).not.toContain("btn-primary")
    expect(checkerLink?.closest(".print\\:hidden")).not.toBeNull()

    const masthead = doc.querySelector(".print-only")
    expect(masthead).not.toBeNull()
    expect(masthead?.className).toContain("hidden")
    expect(masthead?.className).toContain("print:block")
    expect(masthead?.textContent).toContain("Xây trường Bản Mây")
    expect(masthead?.textContent).toContain(`https://give.dos.me/chien-dich/${SLUG}/sao-ke`)
    expect(masthead?.querySelector("a")?.getAttribute("href")).toBe(`https://give.dos.me/chien-dich/${SLUG}/sao-ke`)
    expect(masthead?.textContent).toContain("In lúc:")
    expect(masthead?.textContent).not.toContain("Trang 1/")
    expect(masthead?.textContent?.replace(/\u00a0/g, " ")).toContain("2.500.000 ₫")
    expect(masthead?.textContent?.replace(/\u00a0/g, " ")).toContain("1.700.000 ₫")
  })

  it("shows pagination context in the print-only masthead for multi-page statements", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        return {
          data: Array.from({ length: 50 }, (_, idx) => ({
            id: `tx-${idx}`,
            direction: "in",
            asset: "VND",
            amount: 100_000,
            booked_at: "2026-11-10T02:30:00.000Z",
            booked_date_only: false,
            after_close: false,
            matched: true,
            counterparty_account_masked: null,
            explained: null,
            purpose: null,
            category: null,
            recipient: null,
            is_refund: null,
            explained_at: null,
            donor_name: "Cô Ba",
            donor_anonymous: false,
            in_explanation: null,
            in_explained_at: null,
            own_transfer_id: null,
            own_transfer_at: null,
            own_transfer_label: null,
            return_of: null,
            returned_by: null,
            returned_at: null,
            return_bank_fee: null,
          })),
          count: 120,
        }
      }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ page: "2" }),
      })
    )
    const doc = parseDoc(html)
    expect(doc.querySelector(".print-only")?.textContent).toContain("Trang 2/3 (50/120 giao dịch)")
  })

  it("preserves active filter on the CSV export link and shows active filter in the print masthead", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out" }),
      })
    )
    const doc = parseDoc(html)

    const csvLink = doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke/export?filter=out"]`)
    expect(csvLink).not.toBeNull()
    expect(doc.querySelector(".print-only")?.textContent).toContain("Bộ lọc: Tiền chi ra")
  })

  it.each(["draft", "approved", "suspended", "cancelled"] as const)(
    "calls notFound() for non-public campaign status %s",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: campaignFixture(status, status === "approved" ? { prelaunch_public: true } : {}) }
        }
        return undefined
      }
      await expect(
        StatementPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({}),
        })
      ).rejects.toThrow("NEXT_NOT_FOUND")
    }
  )
})

describe("StatementPage filter & search controls (DOS/Give#358)", () => {
  const MILESTONE_ID = "99999999-9999-4999-8999-999999999999"
  const MILESTONES = [
    {
      id: MILESTONE_ID,
      campaign_id: CAMPAIGN_ID,
      title: "Giai đoạn 1: Xây móng",
      description: null,
      target_amount: 50_000_000,
      unlock_note: null,
      sort_order: 1,
    },
  ]

  it("renders filter form controls, active filter summary, milestone label on rows, and preserves params across pagination and export", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: "tx-out-1",
              direction: "out",
              asset: "VND",
              amount: 350_000,
              booked_at: "2026-11-10T02:30:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: "****1234",
              explained: true,
              purpose: "Mua xi măng đợt 1",
              category: "goods",
              recipient: "Cửa hàng VLXD A",
              is_refund: false,
              explained_at: "2026-11-11T03:00:00.000Z",
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: MILESTONE_ID,
            },
          ],
          count: 120,
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({
          filter: "out",
          milestone: MILESTONE_ID,
          category: "goods",
          from: "2026-11-01",
          to: "2026-11-30",
          q: "xi măng",
          page: "2",
        }),
      })
    )
    const doc = parseDoc(html)

    // Filter form with preserved values
    const form = doc.querySelector('form[role="search"]')
    expect(form).not.toBeNull()
    expect(form?.getAttribute("method")).toBe("get")
    expect(form?.querySelector('input[name="filter"]')?.getAttribute("value")).toBe("out")
    expect(form?.querySelector('input[name="q"]')?.getAttribute("value")).toBe("xi măng")
    expect(form?.querySelector('input[name="from"]')?.getAttribute("value")).toBe("2026-11-01")
    expect(form?.querySelector('input[name="to"]')?.getAttribute("value")).toBe("2026-11-30")
    expect(form?.querySelector('select[name="category"]')).not.toBeNull()
    expect(form?.querySelector('select[name="milestone"]')).not.toBeNull()
    expect(form?.textContent).toContain("120 giao dịch")

    // Active filter summary with count and removable chips
    const summary = doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')
    expect(summary?.textContent).toContain("Đang lọc (4):")
    expect(summary?.querySelector("span")?.className).toContain("tabular-nums")
    expect(summary?.textContent).toContain("Mốc: Giai đoạn 1: Xây móng")
    expect(summary?.textContent).toContain("Danh mục: Mua hàng, vật phẩm")
    expect(summary?.textContent).toContain("Từ 01/11/2026 đến 30/11/2026")
    expect(summary?.textContent).toContain("“xi măng”")

    // Tabular numeric alignment on ledger timestamps, masked bank accounts, explanation dates, and pagination (DOS/Give#751, #1189)
    const rowItem = doc.querySelector("ol.card > li")
    const rowParagraphs = rowItem?.querySelectorAll(":scope > div > p") ?? []
    expect(rowParagraphs[0]?.textContent).toBe("Mua xi măng đợt 1")
    expect(rowParagraphs[1]?.className).toContain("tabular-nums")
    const rowDetails = rowItem?.querySelector("details[data-statement-row-details]")
    expect(rowDetails).not.toBeNull()
    expect(rowDetails?.textContent).toContain("TK ****1234")
    expect(rowDetails?.querySelector(".tabular-nums")?.textContent).toContain("TK ****1234")
    expect(doc.querySelector('nav[aria-label="Trang"] > span.text-muted')?.className).toContain("tabular-nums")

    // Linked milestone label rendered inside print-safe row details
    expect(rowDetails?.textContent).toContain("Mốc: Giai đoạn 1: Xây móng")

    // CSV export link carries every active filter
    const expectedFilterParams = `filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-11-01&to=2026-11-30&q=xi+m%C4%83ng`
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke/export?${expectedFilterParams}"]`)).not.toBeNull()

    // Pagination links preserve all active filters
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?${expectedFilterParams}"]`)).not.toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?${expectedFilterParams}&page=3"]`)).not.toBeNull()

    // Print masthead includes filter context
    const mastheadText = doc.querySelector(".print-only")?.textContent ?? ""
    expect(mastheadText).toContain("Tiền chi ra")
    expect(mastheadText).toContain("Giai đoạn 1: Xây móng")
    expect(mastheadText).toContain("Mua hàng, vật phẩm")
    expect(mastheadText).toContain("Từ 01/11/2026 đến 30/11/2026")
    expect(mastheadText).toContain("“xi măng”")

    // Never queries private tables
    const targets = state.anonCalls.map((c) => c.target)
    expect(targets).not.toContain("contributions")
    expect(targets).not.toContain("bank_transactions")
    expect(targets).not.toContain("disbursements")
  })

  it("shows DESIGN.md EmptyState with reset link when no rows match active filters, and hides disbursement-only selects on the incoming tab", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "in", q: "không có" }),
      })
    )
    const doc = parseDoc(html)
    expect(doc.querySelector("h3")?.textContent).toBe("Không có giao dịch nào khớp bộ lọc")
    const resetLinks = [...doc.querySelectorAll(`a[href="/chien-dich/${SLUG}/sao-ke"]`)].filter((el) =>
      el.textContent?.includes("Xoá bộ lọc")
    )
    expect(resetLinks.length).toBeGreaterThanOrEqual(1)

    // Incoming tab hides disbursement-only selects (category & milestone) to prevent guaranteed-empty combinations
    const form = doc.querySelector('form[role="search"]')
    expect(form?.querySelector('select[name="category"]')).toBeNull()
    expect(form?.querySelector('select[name="milestone"]')).toBeNull()
    expect(form?.querySelector('input[name="from"]')).not.toBeNull()
    expect(form?.querySelector('input[name="to"]')).not.toBeNull()

    // Active filter chips clamp to viewport width and truncate long text cleanly
    const chip = doc.querySelector('[aria-label="Bộ lọc đang áp dụng"] a[aria-label*="Bỏ tìm"]')
    expect(chip?.className).toContain("max-w-full")
    expect(chip?.querySelector("span.truncate")).not.toBeNull()
  })

  it("preserves active filters when redirecting from a stale page past the end", async () => {
    await expect(
      StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out", category: "goods", q: "sách", page: "4" }),
      })
    ).rejects.toThrow(`NEXT_REDIRECT:/chien-dich/${SLUG}/sao-ke?filter=out&category=goods&q=s%C3%A1ch`)
  })
})

describe("StatementPage disbursement breakdown card (DOS/Give#393)", () => {
  const MILESTONE_ID = "99999999-9999-4999-8999-999999999999"
  const MILESTONES = [
    {
      id: MILESTONE_ID,
      campaign_id: CAMPAIGN_ID,
      title: "Giai đoạn 1: Xây móng",
      description: null,
      target_amount: 1_000_000,
      unlock_note: null,
      sort_order: 1,
    },
  ]

  it("renders breakdown card with exact MoneyTotals parity and working click-to-filter links", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "public_statement") {
        const isBreakdown =
          call.ops.some(([name, arg]) => name === "range" && arg === 0) &&
          call.ops.some(([name, ...args]) => name === "eq" && args[0] === "direction" && args[1] === "out") &&
          !call.ops.some(([name, , opts]) => name === "select" && typeof opts === "object" && opts !== null)
        if (isBreakdown) {
          return {
            data: [
              // 500k explained goods -> M1
              {
                id: "b-1",
                direction: "out",
                asset: "VND",
                amount: 500_000,
                explained: true,
                category: "goods",
                is_refund: false,
                own_transfer_id: null,
                own_transfer_label: null,
                returned_by: null,
                return_bank_fee: null,
                milestone_id: MILESTONE_ID,
              },
              // 200k unexplained
              {
                id: "b-2",
                direction: "out",
                asset: "VND",
                amount: 200_000,
                explained: false,
                category: null,
                is_refund: false,
                own_transfer_id: null,
                own_transfer_label: null,
                returned_by: null,
                return_bank_fee: null,
                milestone_id: null,
              },
              // Excluded refund (100k)
              {
                id: "b-refund",
                direction: "out",
                asset: "VND",
                amount: 100_000,
                explained: true,
                category: "refund",
                is_refund: true,
                own_transfer_id: null,
                own_transfer_label: null,
                returned_by: null,
                return_bank_fee: null,
                milestone_id: null,
              },
              // Excluded own-account transfer (400k)
              {
                id: "b-own",
                direction: "out",
                asset: "VND",
                amount: 400_000,
                explained: true,
                category: "other",
                is_refund: false,
                own_transfer_id: "own-1",
                own_transfer_label: "Chuyển sang tài khoản mới",
                returned_by: null,
                return_bank_fee: null,
                milestone_id: null,
              },
              // Excluded bank-returned pair (300k, 0 fee)
              {
                id: "b-returned",
                direction: "out",
                asset: "VND",
                amount: 300_000,
                explained: true,
                category: "services",
                is_refund: false,
                own_transfer_id: null,
                own_transfer_label: null,
                returned_by: "in-ret-1",
                return_bank_fee: 0,
                milestone_id: MILESTONE_ID,
              },
            ],
          }
        }
        return { data: [], count: 0 }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const card = doc.querySelector("[data-disbursement-breakdown]")
    expect(card).not.toBeNull()
    const cardText = (card?.textContent ?? "").replace(/\u00a0/g, " ")
    // Matches TOTALS_ROW.disbursed_amount (700_000 = 500k goods + 200k unexplained)
    expect(cardText).toContain("700.000 ₫")
    expect(card?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?filter=out&category=goods"]`)).not.toBeNull()
    expect(card?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?filter=unexplained"]`)).not.toBeNull()
    expect(
      card?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}"]`)
    ).not.toBeNull()

    // Never queries counterparty_name or private tables
    for (const call of state.anonCalls) {
      const selectOp = call.ops.find(([name]) => name === "select")
      expect(String(selectOp?.[1] ?? "")).not.toContain("counterparty_name")
    }
  })

  it("fails open and still renders the statement page when the breakdown query errors", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "public_statement") {
        const isBreakdown =
          call.ops.some(([name, ...args]) => name === "eq" && args[0] === "direction" && args[1] === "out") &&
          !call.ops.some(([name, , opts]) => name === "select" && typeof opts === "object" && opts !== null)
        if (isBreakdown) {
          return { error: { code: "57014", message: "statement timeout" } }
        }
        return { data: [], count: 0 }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    // Statement page and MoneyTotals render cleanly even though breakdown failed
    expect(doc.querySelector("h1")?.textContent).toBe("Sao kê chiến dịch")
    expect(doc.querySelector("#money-totals-heading")?.textContent).toBe("Minh bạch tài chính")
    expect(doc.querySelector("[data-disbursement-breakdown]")).toBeNull()
  })

  it("applies print-safe content-visibility:auto only to off-screen statement rows (index >= 6) (DOS/Give#505)", async () => {
    const tenRows = Array.from({ length: 10 }, (_, idx) => ({
      id: `tx-${idx + 1}`,
      campaign_id: CAMPAIGN_ID,
      direction: "in",
      asset: "VND",
      amount: 100_000 * (idx + 1),
      booked_at: `2026-11-${String(20 - idx).padStart(2, "0")}T09:00:00.000Z`,
      booked_date_only: false,
      donor_display_name: `Người ủng hộ ${idx + 1}`,
      anonymous: false,
      counterparty_account_masked: null,
      explained: true,
      purpose: null,
      category: null,
      explained_at: null,
      is_refund: false,
      in_explained_at: null,
      not_donation: false,
      own_transfer_label: null,
      own_transfer_at: null,
      returned_by: null,
      return_of: null,
      returned_at: null,
      return_bank_fee: null,
      after_close: false,
      milestone_id: null,
    }))

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "public_statement") {
        const isBreakdown =
          call.ops.some(([name, ...args]) => name === "eq" && args[0] === "direction" && args[1] === "out") &&
          !call.ops.some(([name, , opts]) => name === "select" && typeof opts === "object" && opts !== null)
        if (isBreakdown) return { data: [] }
        return { data: tenRows, count: tenRows.length }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)
    const items = Array.from(doc.querySelectorAll("ol.card > li"))
    expect(items).toHaveLength(10)

    for (let i = 0; i < 6; i++) {
      const cls = items[i].getAttribute("class") ?? ""
      expect(cls).not.toContain("[content-visibility:auto]")
    }
    for (let i = 6; i < 10; i++) {
      const cls = items[i].getAttribute("class") ?? ""
      expect(cls).toContain("[content-visibility:auto]")
      expect(cls).toContain("[contain-intrinsic-size:auto_96px]")
      expect(cls).toContain("print:break-inside-avoid")
      expect(cls).toContain("print:[content-visibility:visible]")
    }
  })
})

describe("StatementPage Decree 93 A4 print upgrade & QR verification letterhead (DOS/Give#768)", () => {
  it("renders PrintVerificationHeader with QR SVG, give.vn canonical fallback, verified organizer, masked bank swap, A4 @page CSS, print:hidden chrome, and break-inside-avoid KPI/ledger blocks", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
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
              public_note: "Đổi sang tài khoản chuyên biệt.",
            },
          ],
        }
      }
      if (call.target === "public_statement") {
        const isBreakdown =
          call.ops.some(([name, ...args]) => name === "eq" && args[0] === "direction" && args[1] === "out") &&
          !call.ops.some(([name, , opts]) => name === "select" && typeof opts === "object" && opts !== null)
        if (isBreakdown) return { data: [] }
        return {
          data: [
            {
              id: "tx-1",
              direction: "out",
              asset: "VND",
              amount: 350_000,
              booked_at: "2026-11-10T02:30:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: "****9988",
              explained: true,
              purpose: "Mua tôn lợp mái lớp học",
              category: "goods",
              recipient: "Cửa hàng VLXD Bản Mây",
              is_refund: false,
              explained_at: "2026-11-11T03:00:00.000Z",
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: null,
            },
          ],
          count: 120,
        }
      }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out", q: "tôn", page: "2" }),
      })
    )
    const doc = parseDoc(html)

    // Single H1 preserved; print verification letterhead uses official Decree 93 title & crisp SVG QR
    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    const letterhead = doc.querySelector('[data-print-verification-header="statement"]')
    expect(letterhead).not.toBeNull()
    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe("GIẤY XÁC NHẬN SAO KÊ CÔNG KHAI — GIVE.VN")
    expect(doc.querySelector("[data-print-header-organizer]")?.textContent).toContain("Quỹ Bản Mây")
    expect(doc.querySelector("[data-print-header-organizer]")?.textContent).toContain("Đã xác minh")
    expect(doc.querySelector("[data-print-header-account]")?.textContent).toContain("TK MBBank ••••5678")
    expect(doc.querySelector("[data-print-header-canonical-url]")?.getAttribute("href")).toBe(
      `https://give.vn/chien-dich/${SLUG}/sao-ke`
    )

    const qrSvg = doc.querySelector('[data-print-header-qr] svg[role="img"]')
    expect(qrSvg).not.toBeNull()
    expect(qrSvg?.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(qrSvg?.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(qrSvg?.querySelector('path[fill="#111318"]')).not.toBeNull()
    expect(doc.querySelector("[data-print-header-qr-caption]")?.textContent).toBe(
      "Quét mã để đối chiếu trực tiếp trên give.vn"
    )

    // Route-scoped A4 @page + table-header-group + break-inside-avoid print stylesheet (no globals.css edit)
    const printCss = doc.querySelector("style[data-statement-print-css]")?.textContent ?? ""
    expect(printCss).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(printCss).toContain("display: table-header-group;")
    expect(printCss).toContain("break-inside: avoid;")

    // All interactive chrome carries explicit print:hidden
    expect(doc.querySelector('nav[aria-label="Nội dung chiến dịch"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Lọc giao dịch"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('form[role="search"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Trang"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-statement-ai-summary]")?.getAttribute("class")).toContain("print:hidden")

    // KPI summary blocks, ledger rows, and print footer carry print:break-inside-avoid
    expect(doc.querySelector("[data-statement-kpi-totals]")?.getAttribute("class")).toContain(
      "print:break-inside-avoid"
    )
    expect(doc.querySelector("[data-statement-account-changes]")?.getAttribute("class")).toContain(
      "print:break-inside-avoid"
    )
    expect(doc.querySelector("ol.card > li")?.getAttribute("class")).toContain("print:break-inside-avoid")
    expect(doc.querySelector("[data-statement-print-footer]")?.getAttribute("class")).toContain(
      "print:break-inside-avoid"
    )
  })

  it("masks PII and omits invisible-only ?q= in PrintVerificationHeader contextNote (DOS/Give#1788)", async () => {
    const piiCases = [
      { query: "0912345678", forbidden: ["0912345678", "678"] },
      { query: "lan.nguyen@example.vn", forbidden: ["lan.nguyen@example.vn", "example.vn"] },
      { query: "STK 123456", forbidden: ["123456"] },
      { query: "chứng-minh-nhân-dân 123456", forbidden: ["123456"] },
    ]
    for (const c of piiCases) {
      const html = renderToStaticMarkup(
        await StatementPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ q: c.query }),
        })
      )
      const doc = parseDoc(html)
      const letterheadText = doc.querySelector('[data-print-verification-header="statement"]')?.textContent ?? ""
      expect(letterheadText, c.query).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
      for (const secret of c.forbidden) {
        expect(letterheadText, `${c.query} leaked ${secret}`).not.toContain(secret)
      }
    }

    const invisibleHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "\u200b\u200c\uFEFF" }),
      })
    )
    const invisibleDoc = parseDoc(invisibleHtml)
    const invisibleText = invisibleDoc.querySelector('[data-print-verification-header="statement"]')?.textContent ?? ""
    expect(invisibleText).not.toContain("Từ khoá:")
    // normalizeStatementSearch() strips INVISIBLE_CHARS_RE so invisible-only ?q= clears cleanly (DOS/Give#1796).
    expect(invisibleDoc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')).toBeNull()

    // Format chars stripped by maskPrintableCampaignQuery() but outside INVISIBLE_CHARS_RE still hit the generic chip fallback.
    const fallbackHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "\u206a" }),
      })
    )
    const fallbackDoc = parseDoc(fallbackHtml)
    const fallbackText = fallbackDoc.querySelector('[data-print-verification-header="statement"]')?.textContent ?? ""
    expect(fallbackText).not.toContain("Từ khoá:")
    const fallbackChip = fallbackDoc.querySelector('[aria-label="Bộ lọc đang áp dụng"] a[aria-label*="Bỏ tìm"]')
    expect(fallbackChip?.getAttribute("aria-label")).toBe("Bỏ tìm kiếm")
    expect(fallbackChip?.textContent?.trim()).toBe("Tìm kiếm")

    const safeHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "GV2K9M4XP" }),
      })
    )
    const safeDoc = parseDoc(safeHtml)
    const safeText = safeDoc.querySelector('[data-print-verification-header="statement"]')?.textContent ?? ""
    expect(safeText).toContain("Từ khoá: “GV2K9M4XP”")
  })
})

describe("StatementPage realtime (<60s) reconciliation badge (DOS/Give#879)", () => {
  it("renders RealtimeReconcileBadge with <InfoTip> for active Tingee-linked campaigns and leaks zero account IDs", async () => {
    const ACC_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN_ID, receiving_account_id: ACC_ID }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: ACC_ID, bank_bin: "970416" }] }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")
    const trigger = doc.querySelector('button[data-slot="infotip-trigger"]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute("aria-label")).toBe("Giải thích về đối soát tự động dưới 60 giây")
    expect(html).toContain("trong vòng 60 giây, tiền vẫn đi thẳng vào tài khoản ngân hàng của chiến dịch.")
    expect(html).not.toContain(ACC_ID)
    expect(state.serviceCalls.map((c) => c.target)).toEqual(["account_bindings", "tingee_links"])
  })

  it("hides badge cleanly on Safe Mode, non-active Tingee links, and pre-migration 42P01 errors", async () => {
    // 1. Safe Mode: dbService is never invoked (serviceHandler stays null)
    const safeHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    expect(safeHtml).not.toContain("Đối soát tự động")
    expect(state.serviceCalls).toHaveLength(0)

    // 2. Active Tingee config, but pre-migration 42P01 -> fail closed cleanly
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN_ID, receiving_account_id: "acc-1" }] }
      }
      if (call.target === "tingee_links") {
        return { error: { code: "42P01", message: "missing table" } }
      }
      return undefined
    }

    const fallbackHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    expect(fallbackHtml).toContain("Sao kê chiến dịch")
    expect(fallbackHtml).not.toContain("Đối soát tự động")
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

describe("StatementPage CSR 1:1 cross-link & first-transfer empty-state guidance (DOS/Give#926)", () => {
  const SPONSOR_MATCH_ROW = {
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
    status: "active",
    eligible_community_vnd: 5_000_000,
    matched_commitment_vnd: 5_000_000,
    remaining_cap_vnd: 20_000_000,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
  }

  it("renders CSR 1:1 certificate button next to Decree 93 report for public give campaigns with matches via anonymous dbAs() only", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", { type: "give" }) }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [SPONSOR_MATCH_ROW] }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const reportLink = doc.querySelector(`a[href="/chien-dich/${SLUG}/bao-cao"]`)
    const csrLink = doc.querySelector("[data-statement-csr-certificate-link]")
    expect(reportLink).not.toBeNull()
    expect(csrLink).not.toBeNull()
    expect(csrLink?.getAttribute("href")).toBe(`/chien-dich/${SLUG}/doi-ung`)
    expect(csrLink?.textContent).toContain("Chứng nhận CSR 1:1 (A4/PDF)")
    expect(csrLink?.className).toContain("min-h-11")
    expect(csrLink?.className).toContain("focus-visible:-outline-offset-4")
    expect(csrLink?.className).toContain("print:hidden")
    expect(csrLink?.className).not.toContain("btn-secondary")
    expect(csrLink?.closest(".print\\:hidden")).not.toBeNull()
    expect(reportLink?.nextElementSibling).toBe(csrLink)

    expect(state.anonCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(true)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("omits CSR 1:1 certificate button on give campaigns with 0 matches and never queries RPC on back campaigns", async () => {
    // 1. give campaign with 0 matches
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", { type: "give" }) }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
      return undefined
    }

    const emptyGiveHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const emptyGiveDoc = parseDoc(emptyGiveHtml)
    expect(emptyGiveDoc.querySelector("[data-statement-csr-certificate-link]")).toBeNull()
    expect(emptyGiveDoc.querySelector(`a[href="/chien-dich/${SLUG}/doi-ung"]`)).toBeNull()

    // 2. back campaign -> 0 RPC calls and no CSR link
    state.anonCalls.length = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", { type: "back" }) }
      if (call.target === "public_campaigns") return { data: { ...TOTALS_ROW, type: "back" } }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [SPONSOR_MATCH_ROW] }
      return undefined
    }

    const backHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const backDoc = parseDoc(backHtml)
    expect(backDoc.querySelector("[data-statement-csr-certificate-link]")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(false)
  })

  it("degrades cleanly (fail-closed) when sponsor match RPC errors or rejects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      // 1. RPC returns error object
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture("live", { type: "give" }) }
        if (call.target === "public_campaigns") return { data: TOTALS_ROW }
        if (call.target === "public_statement") return { data: [], count: 0 }
        if (call.target === "public_account_changes") return { data: [] }
        if (call.target === "public_disbursement_evidence") return { data: [] }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { error: { code: "57014", message: "statement timeout" } }
        }
        return undefined
      }

      const rpcErrHtml = renderToStaticMarkup(
        await StatementPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({}),
        })
      )
      const rpcErrDoc = parseDoc(rpcErrHtml)
      expect(rpcErrDoc.querySelector("h1")?.textContent).toBe("Sao kê chiến dịch")
      expect(rpcErrDoc.querySelector("[data-statement-csr-certificate-link]")).toBeNull()

      // 2. RPC throws unexpectedly
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture("live", { type: "give" }) }
        if (call.target === "public_campaigns") return { data: TOTALS_ROW }
        if (call.target === "public_statement") return { data: [], count: 0 }
        if (call.target === "public_account_changes") return { data: [] }
        if (call.target === "public_disbursement_evidence") return { data: [] }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          throw new Error("network reset")
        }
        return undefined
      }

      const throwHtml = renderToStaticMarkup(
        await StatementPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({}),
        })
      )
      const throwDoc = parseDoc(throwHtml)
      expect(throwDoc.querySelector("h1")?.textContent).toBe("Sao kê chiến dịch")
      expect(throwDoc.querySelector("[data-statement-csr-certificate-link]")).toBeNull()
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("shows <60s VietQR/GV guidance and live campaign CTA on unfiltered empty ledger when realtime reconciled", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN_ID, receiving_account_id: "acc-live" }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: "acc-live", bank_bin: "970416" }] }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const emptyBlock = doc.querySelector("[data-statement-empty-state]")
    expect(emptyBlock).not.toBeNull()
    expect(emptyBlock?.querySelector("h3")?.textContent).toBe("Chưa có giao dịch nào trong sao kê")
    expect(emptyBlock?.textContent).toContain("VietQR")
    expect(emptyBlock?.textContent).toContain("GV")
    expect(emptyBlock?.textContent).toContain("<60 giây")

    const cta = emptyBlock?.querySelector(`a[href="/chien-dich/${SLUG}"]`)
    expect(cta).not.toBeNull()
    expect(cta?.textContent).toContain("Về trang chiến dịch để ủng hộ →")
    expect(cta?.className).toContain("print:hidden")
  })

  it("shows organizer statement upload guidance when not realtime reconciled, hides live CTA when closed, and preserves filtered empty copy", async () => {
    // 1. Live, non-realtime reconciled
    const nonRealtimeHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const nonRealtimeDoc = parseDoc(nonRealtimeHtml)
    const nonRealtimeBlock = nonRealtimeDoc.querySelector("[data-statement-empty-state]")
    expect(nonRealtimeBlock).not.toBeNull()
    expect(nonRealtimeBlock?.textContent).toContain("người tổ chức tải lên sao kê ngân hàng")
    expect(nonRealtimeBlock?.textContent).not.toContain("<60 giây")
    expect(nonRealtimeBlock?.querySelector(`a[href="/chien-dich/${SLUG}"]`)?.textContent).toContain(
      "Về trang chiến dịch để ủng hộ →"
    )

    // 2. Closed public campaign -> omits live CTA
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("closed") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }
    const closedHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const closedDoc = parseDoc(closedHtml)
    const closedBlock = closedDoc.querySelector("[data-statement-empty-state]")
    expect(closedBlock).not.toBeNull()
    expect(closedBlock?.querySelector(`a[href="/chien-dich/${SLUG}"]`)).toBeNull()

    // 3. Filter tab ("unexplained") preserves existing terse empty copy
    const unexplainedHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "unexplained" }),
      })
    )
    const unexplainedDoc = parseDoc(unexplainedHtml)
    expect(unexplainedDoc.querySelector("[data-statement-empty-state]")).toBeNull()
    expect(unexplainedHtml).toContain("Không có khoản chi nào chưa giải trình.")
  })
})

describe("StatementPage Give Back empty-ledger CTA, copy & slug encoding (DOS/Give#936)", () => {
  it("renders Give Back CTA, <60s goal/VietQR copy, and URI-encoded slug on live back empty ledger when realtime reconciled", async () => {
    const encodedTargetSlug = "du-an/ban-may?v=1"
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaignFixture("live", {
            type: "back",
            funding_model: "all_or_nothing",
            slug: encodedTargetSlug,
          }),
        }
      }
      if (call.target === "public_campaigns") return { data: { ...TOTALS_ROW, type: "back" } }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN_ID, receiving_account_id: "acc-back-live" }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: "acc-back-live", bank_bin: "970416" }] }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const emptyBlock = doc.querySelector("[data-statement-empty-state]")
    expect(emptyBlock).not.toBeNull()
    expect(emptyBlock?.querySelector("h3")?.textContent).toBe("Chưa có giao dịch nào trong sao kê")
    expect(emptyBlock?.textContent).toContain("đạt mục tiêu")
    expect(emptyBlock?.textContent).toContain("VietQR")
    expect(emptyBlock?.textContent).toContain("<60 giây")
    expect(emptyBlock?.textContent).not.toContain("mã đối chiếu GV")

    const cta = emptyBlock?.querySelector(`a[href="/chien-dich/${encodeURIComponent(encodedTargetSlug)}"]`)
    expect(cta).not.toBeNull()
    expect(cta?.textContent).toContain("Về trang dự án để đồng hành →")
    expect(cta?.textContent).not.toContain("Về trang chiến dịch để ủng hộ")
    expect(cta?.className).toContain("print:hidden")
  })

  it("renders Give Back statement-upload copy when not realtime reconciled and omits CTA when back campaign is closed", async () => {
    // 1. Live Give Back without realtime reconciliation
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: campaignFixture("live", { type: "back", funding_model: "all_or_nothing" }) }
      }
      if (call.target === "public_campaigns") return { data: { ...TOTALS_ROW, type: "back" } }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }

    const nonRealtimeHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const nonRealtimeDoc = parseDoc(nonRealtimeHtml)
    const nonRealtimeBlock = nonRealtimeDoc.querySelector("[data-statement-empty-state]")
    expect(nonRealtimeBlock).not.toBeNull()
    expect(nonRealtimeBlock?.textContent).toContain("đạt mục tiêu")
    expect(nonRealtimeBlock?.textContent).toContain("VietQR")
    expect(nonRealtimeBlock?.textContent).toContain("người tổ chức tải lên sao kê ngân hàng của dự án")
    expect(nonRealtimeBlock?.textContent).not.toContain("<60 giây")
    expect(nonRealtimeBlock?.textContent).not.toContain("mã đối chiếu GV")

    const cta = nonRealtimeBlock?.querySelector(`a[href="/chien-dich/${SLUG}"]`)
    expect(cta).not.toBeNull()
    expect(cta?.textContent).toContain("Về trang dự án để đồng hành →")
    expect(cta?.className).toContain("print:hidden")

    // 2. Closed Give Back -> omits live CTA while retaining Give Back copy
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: campaignFixture("closed", { type: "back", funding_model: "all_or_nothing" }) }
      }
      if (call.target === "public_campaigns") return { data: { ...TOTALS_ROW, type: "back" } }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      return undefined
    }

    const closedHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const closedDoc = parseDoc(closedHtml)
    const closedBlock = closedDoc.querySelector("[data-statement-empty-state]")
    expect(closedBlock).not.toBeNull()
    expect(closedBlock?.querySelector(`a[href="/chien-dich/${SLUG}"]`)).toBeNull()
    expect(closedBlock?.textContent).toContain("người tổ chức tải lên sao kê ngân hàng của dự án")
  })
})

describe("StatementPage UX Wave 3D quick lookup & export/print disclosure (DOS/Give#1052)", () => {
  it("elevates quick-lookup GV/name GET search above the ledger, collapses advanced filters by default, and groups export/print actions into 'Xuất & in sao kê'", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "GVA7K3M9P" }),
      })
    )
    const doc = parseDoc(html)

    // Export/print actions are grouped inside the 'Xuất & in sao kê' dropdown menu
    const exportMenu = doc.querySelector("[data-statement-export-menu]")
    expect(exportMenu).not.toBeNull()
    const dropdown = exportMenu?.querySelector("details[data-dropdown]")
    expect(dropdown).not.toBeNull()
    expect(dropdown?.hasAttribute("open")).toBe(false)
    expect(dropdown?.querySelector("summary")?.textContent).toContain("Xuất & in sao kê")
    // Right-anchored on desktop so the menu never clips the right viewport edge (DOS/Give#1061)
    const exportPanelClasses = dropdown?.querySelector("[data-menu-panel]")?.className.split(/\s+/) ?? []
    expect(exportPanelClasses).toEqual(expect.arrayContaining(["md:right-0", "md:left-auto"]))
    expect(dropdown?.querySelector(`a[href="/chien-dich/${SLUG}/bao-cao"]`)).not.toBeNull()
    expect(dropdown?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke/export?q=GVA7K3M9P"]`)).not.toBeNull()
    expect(
      [...(dropdown?.querySelectorAll("button") ?? [])].some((b) => b.textContent?.includes("In / Lưu PDF A4"))
    ).toBe(true)

    // Quick-lookup form sits directly above FilterNav & ledger without needing to open advanced filters
    const quickForm = doc.querySelector('form[role="search"][data-statement-quick-lookup]')
    expect(quickForm).not.toBeNull()
    expect(quickForm?.getAttribute("method")).toBe("get")
    const input = quickForm?.querySelector('input#statement-q[name="q"]')
    expect(input).not.toBeNull()
    expect(input?.getAttribute("placeholder")).toBe("Tìm mã ủng hộ GV… hoặc tên của bạn")
    expect(input?.getAttribute("value")).toBe("GVA7K3M9P")
    expect(input?.getAttribute("enterkeyhint")).toBe("search")
    expect(quickForm?.querySelector('label[for="statement-q"]')?.textContent).toContain("Tìm khoản ủng hộ của tôi")
    expect(quickForm?.querySelector('button[type="submit"].btn-primary')?.textContent?.trim()).toBe("Tìm kiếm")

    // Advanced date/category/milestone disclosure stays collapsed when only `q` is set
    const advDetails = quickForm?.querySelector("details[data-statement-advanced-filters]")
    expect(advDetails).not.toBeNull()
    expect(advDetails?.hasAttribute("open")).toBe(false)

    // Quick-lookup form precedes FilterNav in DOM order
    const filterNav = doc.querySelector('nav[aria-label="Lọc giao dịch"]')
    expect(filterNav).not.toBeNull()
    expect(quickForm!.compareDocumentPosition(filterNav!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Anonymous visitor searching a GV… code gets a clear privacy-preserving guidance callout (never calls dbService)
    const privateLookup = doc.querySelector('[data-statement-gv-lookup="private"]')
    expect(privateLookup).not.toBeNull()
    expect(privateLookup?.textContent).toContain("GVA7K3M9P")
    expect(privateLookup?.textContent).toContain("đăng nhập tài khoản đã tạo mã")
    expect(doc.querySelector("h3")?.textContent).not.toBe("Không có giao dịch nào khớp bộ lọc")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("resolves a signed-in donor's own GV… code on this campaign and blocks cross-campaign leaks (DOS/Give#1052)", async () => {
    const USER_ID = "11111111-1111-4111-8111-111111111111"
    state.session = { user: { id: USER_ID, email: "donor@example.com", name: "Minh Anh" }, accessToken: "tok" }
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "contributions") {
        return {
          data: {
            id: "contrib-1",
            kind: "donation",
            campaign_id: CAMPAIGN_ID,
            intended_amount: 500_000,
            received_amount: 500_000,
            reference_code: "GVA7K3M9P",
            status: "received",
            created_at: "2026-11-12T04:00:00.000Z",
          },
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "gva7k3m9p" }),
      })
    )
    const doc = parseDoc(html)

    const matched = doc.querySelector('[data-statement-gv-lookup="matched"]')
    expect(matched).not.toBeNull()
    expect(matched?.textContent).toContain("Đã tìm thấy khoản ủng hộ của bạn")
    expect(matched?.textContent).toContain("GVA7K3M9P")
    expect(matched?.textContent).toContain("Đã nhận")
    expect(matched?.textContent?.replace(/\u00a0/g, " ")).toContain("500.000 ₫")
    expect(matched?.querySelector('a[href="/donations/GVA7K3M9P"]')).not.toBeNull()
    expect(doc.querySelector('[data-statement-gv-lookup="private"]')).toBeNull()

    // The campaign filter is pushed down into the signed-in PostgREST query (DOS/Give#1061)
    const contributionCalls = state.anonCalls.filter((call) => call.target === "contributions")
    expect(contributionCalls).toHaveLength(1)
    const eqFilters = contributionCalls[0].ops.filter(([name]) => name === "eq").map(([, ...args]) => args)
    expect(eqFilters).toEqual(
      expect.arrayContaining([
        ["reference_code", "GVA7K3M9P"],
        ["contributor_user_id", USER_ID],
        ["campaign_id", CAMPAIGN_ID],
      ])
    )

    // Cross-campaign contribution must never be revealed under a different campaign's statement
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [], count: 0 }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "contributions") {
        return {
          data: {
            id: "contrib-other",
            kind: "donation",
            campaign_id: "99999999-9999-4999-8999-999999999999",
            intended_amount: 900_000,
            received_amount: 900_000,
            reference_code: "GVA7K3M9P",
            status: "received",
            created_at: "2026-11-12T04:00:00.000Z",
          },
        }
      }
      return undefined
    }

    const crossHtml = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ q: "GVA7K3M9P" }),
      })
    )
    const crossDoc = parseDoc(crossHtml)
    expect(crossDoc.querySelector('[data-statement-gv-lookup="matched"]')).toBeNull()
    expect(crossDoc.querySelector('[data-statement-gv-lookup="private"]')).not.toBeNull()
  })

  it("auto-opens advanced filters disclosure when date, category, or milestone filters are active", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out", category: "goods", from: "2026-11-01" }),
      })
    )
    const doc = parseDoc(html)

    const advDetails = doc.querySelector("details[data-statement-advanced-filters]")
    expect(advDetails).not.toBeNull()
    expect(advDetails?.hasAttribute("open")).toBe(true)
    expect(advDetails?.querySelector("summary")?.textContent).toContain("(2)")
  })

  it("renders print-hidden 1-click ShareButtons and Next.js 16 error boundaries for /sao-ke and /chien-dich/[slug] (DOS/Give#1144)", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    const shareSection = doc.querySelector("[data-statement-share]")
    expect(shareSection).not.toBeNull()
    expect(shareSection?.getAttribute("class")).toContain("print:hidden")
    expect(shareSection?.querySelector("[data-share-buttons]")).not.toBeNull()
    expect(shareSection?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(shareSection?.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(shareSection?.querySelector('[data-share-action="copy"]')).not.toBeNull()

    const { default: CampaignStatementErrorPage } = await import("./error")
    const { default: CampaignDetailErrorPage } = await import("../error")
    const retry = vi.fn()
    const stmtErrHtml = renderToStaticMarkup(CampaignStatementErrorPage({ error: new Error("boom"), retry }))
    expect(stmtErrHtml).toContain("Không tải được sao kê chiến dịch")
    expect(stmtErrHtml).toContain("Thử lại")

    const detailErrHtml = renderToStaticMarkup(CampaignDetailErrorPage({ error: new Error("boom"), retry }))
    expect(detailErrHtml).toContain("Không tải được trang chiến dịch")
    expect(detailErrHtml).toContain("Thử lại")
  })

  it("emits safeJsonLd-escaped Dataset and BreadcrumbList JSON-LD with Decree-13 masking and zero donor PII (DOS/Give#1153)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const prevHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaignFixture("live", {
            title: 'Xây trường 0912345678 </script><script>alert("xss")</script>',
          }),
        }
      }
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Quỹ Bản Mây · secret@example.vn",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return {
          data: [{ campaign_id: CAMPAIGN_ID, last_statement_at: "2026-12-20T08:00:00Z" }],
        }
      }
      return prevHandler(call)
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)
    const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    expect(scripts).toHaveLength(2)

    const rawScripts = scripts.map((s) => s.textContent ?? "").join("\n")
    expect(rawScripts).not.toContain("<script>")
    expect(rawScripts).not.toContain("0912345678")
    expect(rawScripts).not.toContain("secret@example.vn")

    const payloads = scripts.map((s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>)
    const dataset = payloads.find((p) => p["@type"] === "Dataset")
    const breadcrumb = payloads.find((p) => p["@type"] === "BreadcrumbList")

    expect(dataset).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: 'Sao kê: Xây trường ••••678 </script><script>alert("xss")</script>',
      url: `https://give.vn/chien-dich/${SLUG}/sao-ke`,
      inLanguage: "vi",
      isAccessibleForFree: true,
      dateModified: "2026-12-20T08:00:00Z",
      creator: {
        "@type": "Organization",
        name: "Quỹ Bản Mây · [đã ẩn email theo NĐ 13]",
        url: "https://give.vn/u/quy-ban-may",
      },
      distribution: [
        {
          "@type": "DataDownload",
          encodingFormat: "text/csv",
          contentUrl: `https://give.vn/chien-dich/${SLUG}/sao-ke/export`,
        },
      ],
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
        { "@type": "ListItem", position: 4, name: "Sao kê", item: `https://give.vn/chien-dich/${SLUG}/sao-ke` },
      ],
    })
  })

  it("omits Dataset JSON-LD dateModified when last_statement_at is unavailable instead of falling back to campaign.updated_at (DOS/Give#1162)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)
    const payloads = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(
      (s) => JSON.parse(s.textContent ?? "null") as Record<string, unknown>
    )
    const dataset = payloads.find((p) => p["@type"] === "Dataset")
    expect(dataset).toBeDefined()
    expect(dataset?.dateModified).toBeUndefined()
    expect("dateModified" in (dataset ?? {})).toBe(false)
  })
})

describe("StatementPage banking-app plain-Vietnamese simplification (DOS/Give#1189)", () => {
  it("renders everyday Vietnamese filter tabs, compact 1-line trust strip with InfoTip, and print-safe details CSS", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "public_disbursement_evidence") {
        return {
          data: [
            {
              id: "ev-1",
              bank_transaction_id: "tx-out-ev",
              storage_path: `${CAMPAIGN_ID}/tx-out-ev/receipt-1.jpg`,
              kind: "receipt",
              created_at: "2026-11-11T03:00:00.000Z",
            },
            {
              id: "ev-2",
              bank_transaction_id: "tx-out-ev",
              storage_path: `${CAMPAIGN_ID}/tx-out-ev/invoice-2.jpg`,
              kind: "invoice",
              created_at: "2026-11-11T03:05:00.000Z",
            },
          ],
        }
      }
      if (call.target === "public_statement") {
        const isBreakdown =
          call.ops.some(([name, ...args]) => name === "eq" && args[0] === "direction" && args[1] === "out") &&
          !call.ops.some(([name, , opts]) => name === "select" && typeof opts === "object" && opts !== null)
        if (isBreakdown) return { data: [] }
        return {
          data: [
            {
              id: "tx-in-clean",
              direction: "in",
              asset: "VND",
              amount: 250_000,
              booked_at: "2026-11-12T04:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: true,
              counterparty_account_masked: null,
              explained: null,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: null,
              explained_at: null,
              donor_name: "Minh Anh",
              donor_anonymous: false,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: null,
            },
            {
              id: "tx-out-ev",
              direction: "out",
              asset: "VND",
              amount: 500_000,
              booked_at: "2026-11-11T02:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: "****5678",
              explained: true,
              purpose: "Mua vở cho học sinh",
              category: "goods",
              recipient: "Nhà sách Bản Mây",
              is_refund: false,
              explained_at: "2026-11-11T03:00:00.000Z",
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: null,
            },
            {
              id: "tx-out-unexplained",
              direction: "out",
              asset: "VND",
              amount: 200_000,
              booked_at: "2026-11-10T02:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: null,
              explained: false,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: false,
              explained_at: null,
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: null,
            },
          ],
          count: 3,
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    // Everyday Vietnamese filter labels (ledger-accurate)
    const filterNav = doc.querySelector('nav[aria-label="Lọc giao dịch"]')
    expect(filterNav?.textContent).toContain("Tất cả")
    expect(filterNav?.textContent).toContain("Tiền nhận vào")
    expect(filterNav?.textContent).toContain("Tiền chi ra")
    expect(filterNav?.textContent).toContain("Chưa giải trình")

    // Compact 1-line trust strip + InfoTip replaces 4-line text wall
    const trustStrip = doc.querySelector("[data-statement-trust-strip]")
    expect(trustStrip).not.toBeNull()
    expect(trustStrip?.className).toContain("print:hidden")
    expect(trustStrip?.textContent).toContain("Give không giữ tiền")
    expect(trustStrip?.querySelector('button[data-slot="infotip-trigger"]')).not.toBeNull()

    // Banking-app rows: clean donation omits details; explained disbursement with 2 proofs uses "Xem chứng từ (2)"; unexplained uses "Chi tiết"
    const items = [...doc.querySelectorAll("ol.card > li")]
    expect(items).toHaveLength(3)

    expect(items[0].textContent).toContain("Minh Anh")
    expect(items[0].textContent).toContain("Tiền ủng hộ")
    expect(items[0].querySelector("details[data-statement-row-details]")).toBeNull()

    expect(items[1].textContent).toContain("Mua vở cho học sinh")
    const outDetails = items[1].querySelector("details[data-statement-row-details]")
    expect(outDetails).not.toBeNull()
    expect(outDetails?.querySelector("summary")?.textContent?.trim()).toBe("Xem chứng từ (2)")
    expect(outDetails?.querySelector("summary")?.className).toContain("min-h-11")
    expect(outDetails?.textContent).toContain("Nhà sách Bản Mây")
    expect(outDetails?.textContent).toContain("TK ****5678")
    expect(outDetails?.querySelector('ul[aria-label="Ảnh chứng từ"]')).not.toBeNull()
    expect(items[1].querySelector("[data-statement-row-print-fallback]")?.textContent).toContain("TK ****5678")

    expect(items[2].textContent).toContain("Chưa giải trình")
    const unexpDetails = items[2].querySelector("details[data-statement-row-details]")
    expect(unexpDetails).not.toBeNull()
    expect(unexpDetails?.querySelector("summary")?.textContent?.trim()).toBe("Chi tiết")
    expect(unexpDetails?.textContent).toContain("Người tổ chức chưa giải trình khoản chi này.")

    // A4 print stylesheet auto-expands row details under @media print with @supports fallback
    const printCss = doc.querySelector("style[data-statement-print-css]")?.textContent ?? ""
    expect(printCss).toContain("@supports selector(::details-content)")
    expect(printCss).toContain("details[data-statement-row-details]::details-content")
    expect(printCss).toContain("@supports not selector(::details-content)")
  })

  it("wraps returned-transfer badges inside min-w-0 containers and adds min-w-0 to trust strip (DOS/Give#1348)", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_account_changes") return { data: [] }
      if (call.target === "public_disbursement_evidence") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: "row-returned-in",
              campaign_id: CAMPAIGN_ID,
              direction: "in",
              amount: 1_000_000,
              booked_at: "2026-11-12T02:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: null,
              explained: false,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: false,
              explained_at: null,
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: "row-returned-out",
              returned_by: null,
              returned_at: "2026-11-12T03:00:00.000Z",
              return_bank_fee: null,
              milestone_id: null,
            },
            {
              id: "row-returned-out",
              campaign_id: CAMPAIGN_ID,
              direction: "out",
              amount: 1_000_000,
              booked_at: "2026-11-11T02:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: false,
              counterparty_account_masked: null,
              explained: true,
              purpose: "Mua bàn ghế",
              category: "supplies",
              recipient: "Xưởng Mộc",
              is_refund: false,
              explained_at: "2026-11-11T04:00:00.000Z",
              donor_name: null,
              donor_anonymous: null,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: "row-returned-in",
              returned_at: "2026-11-12T03:00:00.000Z",
              return_bank_fee: null,
              milestone_id: null,
            },
          ],
          count: 2,
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({}),
      })
    )
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-statement-trust-strip]")?.className.split(/\s+/)).toContain("min-w-0")

    for (const label of ["Không phải tiền ủng hộ", "Bị ngân hàng trả lại"]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("wires the 1-click print:hidden statement summary caption CopyButton inside [data-statement-share] and propagates isReconciled & non-VND asset honesty props (Give v110B, DOS/Give#1492)", async () => {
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

    const tree = await StatementPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({}),
    })
    const captionProp = findStatementCaptionProp(tree)
    expect(captionProp).toMatchObject({
      title: "Xây trường Bản Mây",
      slug: SLUG,
      variant: "statement",
      asset: "VND",
      paidVnd: "2500000",
      disbursedVnd: "700000",
      refundedVnd: "100000",
      remainingVnd: "1700000",
      unexplainedOutCount: 1,
      unexplainedOutVnd: "200000",
      explainedPercent: 71,
      isReconciled: true,
    })

    const html = renderToStaticMarkup(tree)
    const doc = parseDoc(html)
    const shareSection = doc.querySelector("[data-statement-share]")
    expect(shareSection).not.toBeNull()

    const captionBtn = shareSection?.querySelector('[data-share-action="statement-caption"]')
    expect(captionBtn).not.toBeNull()
    expect(captionBtn?.textContent?.trim()).toBe("Chép tóm tắt sao kê Zalo / FB")
    expect(captionBtn?.getAttribute("class")).toContain("print:hidden")
    expect(captionBtn?.getAttribute("class")).toContain("min-h-11")
    expect(captionBtn?.getAttribute("class")).toContain("btn-secondary")
    expect(captionBtn?.getAttribute("class")).not.toContain("btn-primary")

    // Unreconciled outflow > inflow + non-VND asset propagates isReconciled: false and asset explicitly.
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: {
            ...TOTALS_ROW,
            asset: "USD",
            paid_amount: 100_000,
            disbursed_amount: 130_000,
            refunded_amount: 0,
            unexplained_out_count: 0,
            unexplained_out_amount: 0,
          },
        }
      }
      return baseHandler(call)
    }
    const unreconciledTree = await StatementPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({}),
    })
    expect(findStatementCaptionProp(unreconciledTree)).toMatchObject({
      variant: "statement",
      asset: "USD",
      isReconciled: false,
    })
  })

  it("wires the 1080x1080 statement card button inside [data-statement-share] with exact ledger props (Give v119D, DOS/Give#1591)", async () => {
    const findCardInput = (node: unknown): Record<string, unknown> | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const item of node) {
          const found = findCardInput(item)
          if (found) return found
        }
        return null
      }
      const el = node as { props?: { input?: Record<string, unknown>; children?: unknown } }
      if (el.props?.input && "paidVnd" in el.props.input) return el.props.input
      return el.props?.children ? findCardInput(el.props.children) : null
    }
    const load = () => StatementPage({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) })

    const tree = await load()
    const input = findCardInput(tree)
    expect(input).toMatchObject({
      campaignTitle: "Xây trường Bản Mây",
      slug: SLUG,
      asset: "VND",
      isNonVndCampaign: false,
      isReconciled: true,
      paidVnd: "2500000",
      disbursedVnd: "700000",
      refundedVnd: "100000",
      remainingVnd: "1700000",
      explainedOutVnd: "500000",
      unexplainedOutVnd: "200000",
      unexplainedOutCount: 1,
      disbursementsExplainedPercent: 71,
      excludedNonVndCount: 0,
      origin: "https://give.dos.me",
    })

    const doc = parseDoc(renderToStaticMarkup(tree))
    const button = doc.querySelector("[data-statement-share] [data-export-statement-card]")
    expect(button).not.toBeNull()
    for (const token of ["btn-secondary", "min-h-11", "print:hidden"]) {
      expect(button?.getAttribute("class")).toContain(token)
    }

    const baseHandler = state.anonHandler
    for (const status of ["verified", "pending"]) {
      state.anonHandler = (call) => {
        if (call.target === "rpc:public_organizer") {
          return {
            data: [{ display_name: "Quỹ Bản Mây", kind: "organization", verification_status: status, handle: "qbm" }],
          }
        }
        if (call.target === "rpc:public_campaign_statement_freshness") {
          return { data: [{ campaign_id: CAMPAIGN_ID, last_statement_at: "2026-12-20T08:00:00Z" }] }
        }
        return baseHandler(call)
      }
      expect(findCardInput(await load())).toMatchObject({
        organizerName: "Quỹ Bản Mây",
        organizerVerified: status === "verified",
        organizerKindLabel: "Tổ chức",
        lastStatementAt: "2026-12-20T08:00:00Z",
      })
    }

    state.anonHandler = (call) =>
      call.target === "public_campaigns"
        ? { data: { ...TOTALS_ROW, asset: "USD", paid_amount: 100_000, disbursed_amount: 130_000 } }
        : baseHandler(call)
    expect(findCardInput(await load())).toMatchObject({ asset: "USD", isNonVndCampaign: true, isReconciled: false })
  })

  it("renders a quiet JSON ledger link inside the export dropdown preserving active statement filters without leaking ?q= (DOS/Give#1614)", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out", category: "goods", q: "GV999999" }),
      })
    )
    const doc = parseDoc(html)
    const link = doc.querySelector("[data-statement-export-menu] [data-statement-ledger-json-link]")
    expect(link).not.toBeNull()
    expect(link?.getAttribute("href")).toBe(`/chien-dich/${SLUG}/sao-ke/ledger.json?filter=out&category=goods`)
    expect(link?.getAttribute("target")).toBe("_blank")
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(link?.getAttribute("data-no-prefetch")).toBe("")
    expect(link?.textContent).toContain("Dữ liệu JSON sao kê")
    expect(link?.querySelector("[data-statement-ledger-json-q-note]")?.textContent).toBe("Bỏ qua từ khóa tìm kiếm")
  })

  it("omits the ?q= disclosure on the JSON export link when no search query is active (DOS/Give#1625)", async () => {
    const html = renderToStaticMarkup(
      await StatementPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ filter: "out" }),
      })
    )
    const doc = parseDoc(html)
    const link = doc.querySelector("[data-statement-export-menu] [data-statement-ledger-json-link]")
    expect(link).not.toBeNull()
    expect(link?.getAttribute("href")).toBe(`/chien-dich/${SLUG}/sao-ke/ledger.json?filter=out`)
    expect(link?.querySelector("[data-statement-ledger-json-q-note]")).toBeNull()
  })

  it("mounts StatementSearchBar with deterministic GMT+7 chips across midnight rollover while preserving filters and zero-JS GET parity (DOS/Give#1659)", async () => {
    const { existsSync } = await import("node:fs")
    const { dirname, join } = await import("node:path")
    const { fileURLToPath } = await import("node:url")
    expect(existsSync(join(dirname(fileURLToPath(import.meta.url)), "loading.tsx"))).toBe(false)

    vi.useFakeTimers()
    try {
      // 2026-12-31T17:00:00.000Z === 2027-01-01 00:00:00 GMT+7
      vi.setSystemTime(new Date("2026-12-31T17:00:00.000Z"))

      const MILESTONE_ID = "11111111-1111-4111-8111-111111111111"
      const html = renderToStaticMarkup(
        await StatementPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({
            filter: "out",
            milestone: MILESTONE_ID,
            category: "goods",
            from: "2026-12-26",
            to: "2027-01-01",
            q: "Minh Anh",
          }),
        })
      )
      const doc = parseDoc(html)
      const quickForm = doc.querySelector('form[role="search"][data-statement-quick-lookup]')
      expect(quickForm).not.toBeNull()
      expect(quickForm?.getAttribute("method")).toBe("get")
      expect(quickForm?.getAttribute("action")).toBe(`/chien-dich/${SLUG}/sao-ke`)

      const clearLink = quickForm?.querySelector("a[data-statement-search-clear]")
      expect(clearLink?.getAttribute("href")).toBe(
        `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-12-26&to=2027-01-01`
      )

      const chip7d = quickForm?.querySelector('[data-statement-time-chip="7d"] a')
      expect(chip7d?.getAttribute("aria-current")).toBe("page")
      expect(chip7d?.getAttribute("href")).toBe(
        `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&q=Minh+Anh`
      )

      const chip30d = quickForm?.querySelector('[data-statement-time-chip="30d"] a')
      expect(chip30d?.getAttribute("aria-current")).toBeNull()
      expect(chip30d?.getAttribute("href")).toBe(
        `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2026-12-03&to=2027-01-01&q=Minh+Anh`
      )

      const chipYtd = quickForm?.querySelector('[data-statement-time-chip="ytd"] a')
      expect(chipYtd?.getAttribute("aria-current")).toBeNull()
      expect(chipYtd?.getAttribute("href")).toBe(
        `/chien-dich/${SLUG}/sao-ke?filter=out&milestone=${MILESTONE_ID}&category=goods&from=2027-01-01&to=2027-01-01&q=Minh+Anh`
      )

      // No cookies/analytics introduced; gvLookup stays strictly untouched
      expect(state.serviceCalls).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
