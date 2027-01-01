import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACCOUNT = "33333333-3333-4333-8333-333333333333"
const TX_SUGGESTED = "44444444-4444-4444-8444-444444444401"
const TX_LATE = "44444444-4444-4444-8444-444444444402"
const TX_RETURNED = "44444444-4444-4444-8444-444444444403"
const TX_BLOCKED = "44444444-4444-4444-8444-444444444404"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbServiceCalls: 0,
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({
    user: { id: USER, email: "To.Chuc@Example.vn", name: null },
    accessToken: "token",
  })),
  requireSession: vi.fn(async () => ({
    user: { id: USER, email: "To.Chuc@Example.vn", name: null },
    accessToken: "token",
  })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must not be called on unmatched page")
  },
}))

const { default: UnmatchedPage } = await import("./page")

const campaign = { id: CAMPAIGN, organizer_id: USER, slug: "quy-a", title: "Quỹ A", status: "live" }

function makeUnmatchedRow(id: string, amount: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    campaign_id: CAMPAIGN,
    receiving_account_id: ACCOUNT,
    provider_tx_id: `FT-${id.slice(-4)}`,
    asset: "VND",
    amount,
    booked_at: "2026-11-10T04:00:00.000Z",
    booked_date_only: false,
    description: null,
    counterparty_name: "NGUYEN VAN KHACH",
    counterparty_account_masked: "****1234",
    source: "statement_import",
    after_close: false,
    account: { owner_user_id: USER },
    binding: { receiving_account_id: ACCOUNT },
    ...overrides,
  }
}

function makeCandidateRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cand-1",
    kind: "donation",
    reference_code: "GVA7K3M9P",
    intended_amount: 200_000,
    received_amount: 0,
    status: "awaiting_transfer",
    public_name: "Nguyễn Văn An",
    guest_name: null,
    is_anonymous: false,
    created_at: "2026-11-10T03:00:00.000Z",
    contributor_user_id: null,
    guest_email: "an@example.vn",
    refunds: [],
    ...overrides,
  }
}

const defaultBreakdown = {
  received_amount: 2_000_000,
  unmatched_amount: 1_000_000,
  other_amount: 0,
  paid_amount: 3_000_000,
}

function handler({
  campaignRow = campaign as Record<string, unknown> | null,
  open = [] as unknown[],
  returned = [] as unknown[],
  candidates = [] as unknown[],
  matches = [] as unknown[],
  breakdown = defaultBreakdown as Record<string, unknown> | null,
} = {}): Handler {
  return (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: campaignRow }
    if (call.target === "rpc:campaign_paid") return { data: breakdown }
    if (call.target === "contributions") {
      const range = op(call, "range") as [number, number] | undefined
      if (range) {
        if (range[0] >= candidates.length) {
          return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        }
        return { data: candidates.slice(range[0], range[1] + 1) }
      }
      return { data: candidates }
    }
    if (call.target === "transaction_matches") return { data: matches }
    if (call.target === "bank_transactions") {
      const select = String(op(call, "select")?.[0] ?? "")
      const range = op(call, "range") as [number, number] | undefined
      const source = select.includes("inbound_explanation_returns!inner") ? returned : open
      if (range) {
        if (range[0] >= source.length) {
          return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        }
        return { data: source.slice(range[0], range[1] + 1) }
      }
      return { data: source }
    }
    return { data: [] }
  }
}

async function render(searchParams?: Record<string, string | string[] | undefined>, id = CAMPAIGN): Promise<string> {
  const page = await UnmatchedPage({
    params: Promise.resolve({ id }),
    ...(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
  })
  return renderToStaticMarkup(page).replace(/\u00a0/g, " ")
}

function section(html: string, headingId: string): string {
  const at = html.indexOf(`id="${headingId}"`)
  if (at < 0) return ""
  return html.slice(html.lastIndexOf("<section", at), html.indexOf("</section>", at))
}

function txCard(html: string, txId: string): string {
  const marker = `data-unmatched-tx="${txId}"`
  const at = html.indexOf(marker)
  if (at < 0) return ""
  const start = html.lastIndexOf("<li", at)
  const nextCard = html.indexOf('data-unmatched-tx="', at + marker.length)
  const end = nextCard > 0 ? html.lastIndexOf("</li>", nextCard) + 5 : html.indexOf("</section>", at)
  return html.slice(start, end)
}

beforeEach(() => {
  state.calls.length = 0
  state.dbServiceCalls = 0
  state.handler = handler({
    open: [
      makeUnmatchedRow(TX_SUGGESTED, 200_000, {
        description: "UNG HO GVA7K3M9P",
        counterparty_name: "NGUYEN VAN AN",
        booked_at: "2026-11-10T04:00:00.000Z",
      }),
      makeUnmatchedRow(TX_LATE, 500_000, {
        after_close: true,
        counterparty_name: "LE THI BINH",
        booked_at: "2026-11-11T04:00:00.000Z",
      }),
      makeUnmatchedRow(TX_BLOCKED, 200_000, {
        account: { owner_user_id: OTHER_USER },
        counterparty_name: "TRAN VAN DUNG",
        booked_at: "2026-11-12T04:00:00.000Z",
      }),
    ],
    returned: [
      {
        ...makeUnmatchedRow(TX_RETURNED, 100_000, {
          counterparty_name: "PHAM VAN CUONG",
          booked_at: "2026-11-08T04:00:00.000Z",
        }),
        explanation: {
          kind: "bank_adjustment",
          returned: { returned_at: "2026-11-09T02:00:00.000Z", reason: "PRIVATE_ADMIN_NOTE_SECRET" },
        },
      },
    ],
    candidates: [makeCandidateRow()],
  })
})

describe("unmatched page: owner-only #264 isolation & security", () => {
  it("returns 404 for invalid UUID and never hits DB or dbService", async () => {
    await expect(render(undefined, "not-a-uuid")).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for co-organizer editor (campaign.organizer_id !== session.user.id) before reading bank_transactions", async () => {
    state.handler = handler({
      campaignRow: { ...campaign, organizer_id: OTHER_USER },
    })
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.calls.some((c) => c.target === "bank_transactions")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects to login with preserved return_path when Supabase rejects an expired JWT", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(render({ filter: "suggested" })).rejects.toThrow(
      `NEXT_REDIRECT /auth/login?return_path=${encodeURIComponent(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop?filter=suggested`)}`
    )
    expect(state.dbServiceCalls).toBe(0)
  })
})

describe("unmatched page: KPI strip, smart candidate ranking, #199/#119/#148/#196 invariants & URL filters (DOS/Give#419)", () => {
  it("renders Reconciliation Health KPI strip, valid <dl> HTML, header audit CSV button, and ranked suggestion reasons", async () => {
    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const strip = section(html, "reconciliation-health-heading")
    expect(strip).toContain("Tình trạng đối soát tiền vào")
    expect(strip).toContain("4 khoản")
    expect(strip).toContain("1.000.000 ₫")
    expect(strip).toContain("1 khoản bị chặn khớp")
    expect(strip).toContain("Lọc 200.000 ₫ →")
    expect(strip).toContain("Lọc 500.000 ₫ →")
    expect(strip).toContain("Lọc 100.000 ₫ →")

    // Valid HTML inside <dl>: no direct <p> or bare <a> sibling after </dd>
    const dlMatch = strip.match(/<dl[^>]*>([\s\S]*?)<\/dl>/)
    expect(dlMatch).not.toBeNull()
    expect(dlMatch![1]).not.toMatch(/<p[\s>]/)
    expect(dlMatch![1]).not.toMatch(/<\/dd>\s*<a[\s>]/)

    // Full audit CSV link in PageHeader
    expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export"`)
    expect(html).toContain("Tải CSV kiểm toán")

    // Smart Reconciliation Queue (Give v34 Phase 3) is rendered above transaction cards
    expect(html).toContain('data-smart-reconcile-queue="true"')
    expect(html).toContain("Hàng đợi khớp nhanh thông minh")
    expect(html).toContain("Hàng đợi gợi ý khớp nhanh giao dịch chưa khớp")

    // Suggested card shows transparent Vietnamese smart reason badges and 1-click Radix quick-match trigger
    const suggestedCard = txCard(html, TX_SUGGESTED)
    expect(suggestedCard).toContain("Gợi ý lượt ủng hộ phù hợp")
    expect(suggestedCard).toContain("không tự động khớp")
    expect(suggestedCard).toContain("GVA7K3M9P")
    expect(suggestedCard).toContain("Trùng mã ủng hộ GV")
    expect(suggestedCard).toContain("Khớp chính xác số tiền chờ nhận")
    expect(suggestedCard).toContain("Trùng tên người ủng hộ")
    expect(suggestedCard).toContain("Gần thời điểm tạo lượt ủng hộ")
    expect(suggestedCard).toContain("Khớp chính xác (0 ₫)")
    expect(suggestedCard).toContain("Khớp nhanh…")

    // #119/#148 blocked card hides match form and suggestions, shows contact notice
    const blockedCard = txCard(html, TX_BLOCKED)
    expect(blockedCard).toContain("Không thể khớp")
    expect(blockedCard).toContain("mailto:hi@give.vn")
    expect(blockedCard).not.toContain("data-suggestions")
    expect(blockedCard).not.toContain("<form")

    // #196 returned explanation shows kind and timestamp, NEVER selects or renders private admin reason
    const returnedCard = txCard(html, TX_RETURNED)
    expect(returnedCard).toContain("Đưa về từ giải trình")
    expect(returnedCard).toContain("Ngân hàng hoàn phí hoặc điều chỉnh")
    expect(html).not.toContain("PRIVATE_ADMIN_NOTE_SECRET")
    for (const call of state.calls.filter((c) => c.target === "bank_transactions")) {
      expect(String(op(call, "select")?.[0] ?? "")).not.toContain("reason")
    }
  })

  it("enforces #199 own-contribution exclusion (signed-in id and guest email) and never leaks guest_email", async () => {
    state.handler = handler({
      open: [makeUnmatchedRow(TX_SUGGESTED, 200_000, { description: "GVMINE001 GVMINE002 GVLAN0003" })],
      candidates: [
        makeCandidateRow({
          id: "c-own-id",
          reference_code: "GVMINE001",
          public_name: "Tài khoản chủ",
          contributor_user_id: USER,
          guest_email: null,
        }),
        makeCandidateRow({
          id: "c-own-email",
          reference_code: "GVMINE002",
          public_name: null,
          guest_name: "Khách trùng email",
          contributor_user_id: null,
          guest_email: " to.chuc@EXAMPLE.vn ",
        }),
        makeCandidateRow({
          id: "c-other",
          reference_code: "GVLAN0003",
          public_name: "Lan",
          contributor_user_id: null,
          guest_email: "lan-private@example.vn",
        }),
      ],
    })

    const html = await render()
    expect(html).toContain("GVLAN0003")
    expect(html).not.toContain('data-suggestion="GVMINE001"')
    expect(html).not.toContain('data-suggestion="GVMINE002"')
    expect(html).not.toContain("Tài khoản chủ")
    expect(html).not.toContain("Khách trùng email")
    expect(html).not.toContain("lan-private@example.vn")
  })

  it("applies URL filters, search, and sort, keeps full CSV in header, and omits q from filtered CSV link", async () => {
    const html = await render({ filter: "after_close", q: "lê thị bình", sort: "amount_desc" })
    const unmatchedSec = section(html, "unmatched-heading")

    expect(unmatchedSec).toContain(TX_LATE)
    expect(unmatchedSec).not.toContain(TX_SUGGESTED)
    expect(unmatchedSec).not.toContain(TX_RETURNED)
    expect(unmatchedSec).toContain('role="group"')
    expect(unmatchedSec).toContain("Đang lọc (3):")
    expect(unmatchedSec).toContain("Nhóm: Tiền vào sau khi đóng")
    expect(unmatchedSec).toContain("Từ khóa: lê thị bình")
    expect(unmatchedSec).toContain("Sắp xếp: Số tiền lớn nhất")

    // Header keeps unfiltered export; active bar links filtered export WITHOUT q=
    expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export"`)
    expect(unmatchedSec).toContain(
      `href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export?filter=after_close&amp;sort=amount_desc"`
    )
    expect(unmatchedSec).toContain("Tải CSV nhóm này")
  })

  it("renders empty states for zero transactions and zero filter matches", async () => {
    state.handler = handler({ open: [], returned: [] })
    const emptyHtml = await render()
    expect(emptyHtml).toContain("Không có giao dịch nào chờ khớp.")

    state.handler = handler({ open: [makeUnmatchedRow(TX_SUGGESTED, 200_000)] })
    const noMatchHtml = await render({ q: "KHONGTONTAI999" })
    expect(noMatchHtml).toContain("Không có giao dịch chưa khớp nào khớp bộ lọc hiện tại.")
    expect(noMatchHtml).toContain("Xóa bộ lọc")
  })

  it("renders honest 100-row UI cap notice and 5,000-row scan cap truncation callout with '+' suffixes", async () => {
    const total = 5_001
    const base = handler({})
    state.handler = (call) => {
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("inbound_explanation_returns!inner")) return { data: [] }
        const [from, to] = op(call, "range") as [number, number]
        if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        const count = Math.min(to - from + 1, total - from)
        return {
          data: Array.from({ length: count }, (_, idx) =>
            makeUnmatchedRow(`44444444-4444-4444-8444-${String(from + idx + 1).padStart(12, "0")}`, 10_000)
          ),
        }
      }
      return base(call)
    }

    const html = await render()
    const strip = section(html, "reconciliation-health-heading")
    expect(strip).toContain("Đang tổng hợp trong giới hạn 5.000 giao dịch")
    expect(strip).toContain("5.000+ khoản")
    const unmatchedSec = section(html, "unmatched-heading")
    expect(unmatchedSec).toContain(
      "Đang hiện 100 / 5.000+ giao dịch. Tải CSV kiểm toán để xem tối đa 5.000 dòng gần nhất."
    )
  }, 15_000)

  it("masks Vietnamese phone and CCCD numbers under Decree 13 across SmartReconcileQueue and transaction cards (DOS/Give#688)", async () => {
    state.handler = handler({
      open: [
        makeUnmatchedRow(TX_SUGGESTED, 200_000, {
          description: "UNG HO GVA7K3M9P SDT 0912345678 CCCD 079095001234",
          counterparty_name: "NGUYEN VAN AN",
          booked_at: "2026-11-10T04:00:00.000Z",
        }),
      ],
      candidates: [makeCandidateRow()],
    })

    const html = await render()
    expect(state.dbServiceCalls).toBe(0)
    expect(html).not.toContain("0912345678")
    expect(html).not.toContain("079095001234")
    expect(html).toContain("GVA7K3M9P")
    expect(html).toContain("Đã ẩn thông tin nhạy cảm theo NĐ13")
  })

  it("renders candidate truncation callout when campaign has more than 1,000 open match candidates (DOS/Give#688)", async () => {
    const totalCandidates = 1_001
    const base = handler({
      open: [makeUnmatchedRow(TX_SUGGESTED, 200_000)],
    })
    state.handler = (call) => {
      if (call.target === "contributions") {
        const [from, to] = op(call, "range") as [number, number]
        if (from >= totalCandidates) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        const count = Math.min(to - from + 1, totalCandidates - from)
        return {
          data: Array.from({ length: count }, (_, idx) => {
            const n = from + idx + 1
            return makeCandidateRow({
              id: `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`,
              reference_code: `GV${String(n).padStart(7, "2")}`,
              public_name: `Người ủng hộ ${n}`,
              guest_email: null,
            })
          }),
        }
      }
      return base(call)
    }

    const html = await render()
    expect(state.dbServiceCalls).toBe(0)
    expect(html).toContain('data-candidates-truncated="true"')
    expect(html).toContain("Đang đối chiếu với 1.000 lượt ủng hộ mới nhất")
  })

  it("aligns KPI strip, ?filter=suggested, and ?q search with smart engine high-confidence suggestions (DOS/Give#688)", async () => {
    // Near-amount (-5.000 VND bank fee) + exact counterparty name + close date scores 78 (high)
    // in buildSmartUnmatchedSuggestions while legacy exact-amount-only ranking scored 50 (medium).
    state.handler = handler({
      open: [
        makeUnmatchedRow(TX_SUGGESTED, 195_000, {
          description: "UNG HO CHIEN DICH",
          counterparty_name: "NGUYEN VAN AN",
          booked_at: "2026-11-10T04:00:00.000Z",
        }),
      ],
      candidates: [makeCandidateRow({ intended_amount: 200_000 })],
    })

    const suggestedHtml = await render({ filter: "suggested" })
    const strip = section(suggestedHtml, "reconciliation-health-heading")
    expect(strip).toContain("1 khoản")
    expect(strip).toContain("Đang lọc gợi ý cao (bỏ lọc)")
    const unmatchedSec = section(suggestedHtml, "unmatched-heading")
    expect(unmatchedSec).toContain(TX_SUGGESTED)
    expect(unmatchedSec).toContain("Độ tin cậy cao")
    expect(unmatchedSec).toContain("Gần đúng số tiền (lệch nhỏ)")

    // Searching by the smart-suggested GV reference code finds the transaction too
    const searchHtml = await render({ q: "GVA7K3M9P" })
    expect(section(searchHtml, "unmatched-heading")).toContain(TX_SUGGESTED)
  })
})

describe("unmatched page: Wave 5A Next-Step Priority Card & progressive disclosure (DOS/Give#1073)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  it("renders batch_ready next-step card pointing to #smart-reconcile, collapses filter form when <=5 items, and discloses PaidBreakdownCard", async () => {
    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const nextStepSec = section(html, "unmatched-next-step-heading")
    expect(nextStepSec).toContain('data-unmatched-next-step="batch_ready"')
    expect(nextStepSec).toContain("Việc cần làm ngay")
    expect(nextStepSec).toContain('href="#smart-reconcile"')
    expect(nextStepSec).toContain("Mở hàng đợi khớp nhanh")

    // SmartReconcileQueue exposes matching #smart-reconcile anchor
    expect(html).toContain('id="smart-reconcile"')

    // PaidBreakdownCard guidance is progressively disclosed with InfoTip + <details> (no nested card)
    expect(html).toContain('data-paid-breakdown-disclosure="true"')
    expect(html).toContain("Tổng tiền đã vào: 3.000.000 ₫")
    expect(html).toContain("Xem chi tiết cơ cấu tiền đã vào tài khoản")
    expect(html).toContain("Giải thích cơ cấu tiền đã vào tài khoản khi khớp thủ công")

    // Default fixture has 4 items (<= 5) and no active filters -> filter <details> is collapsed (no open attribute)
    const filterDisclosureMatch = html.match(/<details\b[^>]*data-unmatched-filters-disclosure="true"[^>]*>/)
    expect(filterDisclosureMatch).not.toBeNull()
    expect(filterDisclosureMatch![0]).not.toMatch(/\bopen\b/)

    // High-confidence suggested card collapses manual fallback inside <details>; non-suggested card keeps form open
    const suggestedCard = txCard(html, TX_SUGGESTED)
    expect(suggestedCard).toContain('data-manual-fallback-disclosure="true"')
    expect(suggestedCard).toContain("Chọn lượt ủng hộ khác thủ công")

    const lateCard = txCard(html, TX_LATE)
    expect(lateCard).not.toContain('data-manual-fallback-disclosure="true"')
    expect(lateCard).toContain("<form")

    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("auto-opens filter <details> when filters are active or when items.length > 5", async () => {
    // 1. Active filter with <= 5 items -> auto-open
    const filteredHtml = await render({ filter: "returned" })
    const filteredDetails = filteredHtml.match(/<details\b[^>]*data-unmatched-filters-disclosure="true"[^>]*>/)
    expect(filteredDetails).not.toBeNull()
    expect(filteredDetails![0]).toMatch(/\bopen(?:=""|\b)/)

    // 2. 6 items (> 5) with no active filters -> auto-open
    state.handler = handler({
      open: Array.from({ length: 6 }, (_, idx) =>
        makeUnmatchedRow(`44444444-4444-4444-8444-00000000000${idx + 1}`, 100_000)
      ),
    })
    const largeQueueHtml = await render()
    const largeDetails = largeQueueHtml.match(/<details\b[^>]*data-unmatched-filters-disclosure="true"[^>]*>/)
    expect(largeDetails).not.toBeNull()
    expect(largeDetails![0]).toMatch(/\bopen(?:=""|\b)/)
  })

  it("renders returned_review, manual_pending, and all_clear next-step priority states accurately", async () => {
    // 1. returned_review -> ?filter=returned#unmatched-heading (never leaks private admin reason)
    state.handler = handler({
      open: [makeUnmatchedRow(TX_LATE, 500_000)],
      returned: [
        {
          ...makeUnmatchedRow(TX_RETURNED, 100_000),
          explanation: {
            kind: "bank_adjustment",
            returned: { returned_at: "2026-11-09T02:00:00.000Z", reason: "PRIVATE_ADMIN_NOTE_SECRET" },
          },
        },
      ],
      candidates: [],
    })
    const returnedHtml = await render()
    const returnedStep = section(returnedHtml, "unmatched-next-step-heading")
    expect(returnedStep).toContain('data-unmatched-next-step="returned_review"')
    expect(returnedStep).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop?filter=returned#unmatched-heading"`)
    expect(returnedHtml).not.toContain("PRIVATE_ADMIN_NOTE_SECRET")

    // 2. manual_pending -> #unmatched-heading
    state.handler = handler({
      open: [makeUnmatchedRow(TX_LATE, 500_000)],
      returned: [],
      candidates: [],
    })
    const manualHtml = await render()
    const manualStep = section(manualHtml, "unmatched-next-step-heading")
    expect(manualStep).toContain('data-unmatched-next-step="manual_pending"')
    expect(manualStep).toContain('href="#unmatched-heading"')

    // 3. all_clear (live public campaign) -> /giai-ngan + public /sao-ke
    state.handler = handler({ open: [], returned: [], candidates: [] })
    const clearHtml = await render()
    const clearStep = section(clearHtml, "unmatched-next-step-heading")
    expect(clearStep).toContain('data-unmatched-next-step="all_clear"')
    expect(clearStep).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan"`)
    expect(clearStep).toContain(`href="/chien-dich/${campaign.slug}/sao-ke"`)
  })

  it("uses gap-x-2 gap-y-4 on wrapped active filter TagLink chips (DOS/Give#1083)", async () => {
    const filteredHtml = await render({ filter: "returned", q: "nguyen", sort: "amount_desc" })
    const filterGroupMatch = filteredHtml.match(/<div\b[^>]*aria-label="Bộ lọc đang áp dụng"[^>]*>/)
    expect(filterGroupMatch).not.toBeNull()
    expect(filterGroupMatch![0]).toContain("gap-x-2 gap-y-4")
  })

  it("renders 1-tap CopyButtons on bank refs & GV suggestions plus owner-scoped /nguoi-ung-ho?q= links (DOS/Give#1264)", async () => {
    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const suggestedCard = txCard(html, TX_SUGGESTED)
    expect(suggestedCard).toMatch(
      /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép[\s\S]*?mã giao dịch FT-4401/
    )
    expect(suggestedCard).toMatch(/<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép[\s\S]*?mã GVA7K3M9P/)
    expect(suggestedCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?q=GVA7K3M9P"`)
    expect(suggestedCard).toContain("Xem người ủng hộ")

    // SmartReconcileQueue renders a disambiguated 1-tap GV CopyButton (DOS/Give#1283)
    const queueSec = section(html, "smart-reconcile")
    expect(queueSec).toMatch(
      /<button[^>]*type="button"[^>]*min-h-11[^>]*print:hidden[^>]*>[\s\S]*?Sao chép[\s\S]*?mã gợi ý GVA7K3M9P/
    )

    // Blocked card keeps bank ref CopyButton for support follow-up while hiding suggestions and cross-check links
    const blockedCard = txCard(html, TX_BLOCKED)
    expect(blockedCard).toMatch(
      /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép[\s\S]*?mã giao dịch FT-4404/
    )
    expect(blockedCard).not.toContain("nguoi-ung-ho")
    expect(blockedCard).not.toContain("Xem người ủng hộ")
    expect(blockedCard).not.toContain("<form")
  })
})

describe("unmatched page: Give v95E route-scoped A4 @page print CSS & print:hidden controls (DOS/Give#1313)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  function extractPrintCss(html: string): string {
    const match = html.match(/<style[^>]*data-unmatched-workbench-print-css[^>]*>([\s\S]*?)<\/style>/)
    return match?.[1] ?? ""
  }

  it("emits static route-scoped A4 @page print CSS with dark-on-white ink, multi-page safe breaks, and print:hidden chrome across populated, filtered, and empty states", async () => {
    const html = await render({ filter: "after_close", q: "lê thị bình" })
    expect(state.dbServiceCalls).toBe(0)
    expect(html).toContain("data-unmatched-workbench-root")

    const css = extractPrintCss(html)
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-unmatched-workbench-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-unmatched-workbench-root])")
    expect(css).not.toContain("> div:not(:has(")
    expect(css).toContain('[data-unmatched-workbench-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain("[data-unmatched-workbench-root] [data-unmatched-columns]")
    expect(css).toContain("[data-unmatched-workbench-root] [data-smart-reconcile-queue] [data-selected-summary]")
    expect(css).toContain("[data-unmatched-workbench-root] [data-smart-reconcile-queue],")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("[data-unmatched-next-step]")
    expect(css).toContain("[data-health-strip]")
    expect(css).toContain("[data-unmatched-tx]")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // CSV download link, filter disclosure, active filter chips, next-step CTAs, and KPI quick-filter links carry print:hidden
    expect(html).toMatch(/href="\/quan-ly\/chien-dich\/[^"]+\/chua-khop\/export"[^>]*class="[^"]*print:hidden[^"]*"/)
    expect(html).toMatch(/<details\b[^>]*class="[^"]*print:hidden[^"]*"[^>]*data-unmatched-filters-disclosure="true"/)
    expect(html).toMatch(/<div\b[^>]*class="[^"]*print:hidden[^"]*"[^>]*aria-label="Bộ lọc đang áp dụng"/)
    expect(html).toMatch(/data-unmatched-next-step-actions=""[^>]*class="[^"]*print:hidden[^"]*"/)
    const strip = section(html, "reconciliation-health-heading")
    expect(strip).toMatch(/<a[^>]*class="[^"]*print:hidden[^"]*"[^>]*href="[^"]*filter=suggested[^"]*"/)
    expect(strip).toMatch(/<a[^>]*class="[^"]*print:hidden[^"]*"[^>]*href="[^"]*filter=returned[^"]*"/)
    expect(strip).toContain("hidden print:inline")

    // Empty state also wraps in [data-unmatched-workbench-root] and emits static A4 @page CSS
    state.handler = handler({ open: [], returned: [], candidates: [] })
    const emptyHtml = await render()
    expect(emptyHtml).toContain("data-unmatched-workbench-root")
    expect(extractPrintCss(emptyHtml)).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")

    // Zero raw Tailwind palette classes and zero dbService calls
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(emptyHtml).not.toMatch(RAW_PALETTE_CLASS)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("wraps next-step and active-filter badges inside min-w-0 containers while preserving crisp numeric count pills (DOS/Give#1358)", async () => {
    const html = await render({ filter: "after_close" })
    const doc = new Window().document
    doc.body.innerHTML = html

    const heading = doc.querySelector("#unmatched-heading")
    expect(heading?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))
    const countPill = heading?.querySelector("span.rounded.font-semibold")
    expect(countPill).not.toBeNull()
    expect(countPill!.className.split(/\s+/)).toContain("whitespace-nowrap")

    const nextStepBadge = doc.querySelector("[data-unmatched-next-step] span.rounded.font-semibold")
    const filterBadge = Array.from(
      doc.querySelectorAll("[data-unmatched-filters-disclosure] summary span.rounded.font-semibold")
    ).find((el) => el.textContent?.includes("Đang lọc"))

    for (const badge of [nextStepBadge, filterBadge]) {
      expect(badge).toBeDefined()
      expect(badge).not.toBeNull()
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
})

describe("unmatched page: Give v129E 'In / Lưu PDF' print button (DOS/Give#1702)", () => {
  it("mounts PrintUnmatchedButton in PageHeader actions alongside audit CSV export across populated and empty states", async () => {
    const cases: Array<{ label: string; empty: boolean }> = [
      { label: "populated", empty: false },
      { label: "empty", empty: true },
    ]

    for (const c of cases) {
      if (c.empty) {
        state.handler = handler({ open: [], returned: [], candidates: [] })
      } else {
        state.handler = handler({
          open: [
            makeUnmatchedRow(TX_SUGGESTED, 200_000, {
              description: "UNG HO GVA7K3M9P",
              counterparty_name: "NGUYEN VAN AN",
            }),
          ],
          candidates: [makeCandidateRow()],
        })
      }

      const html = await render()
      const doc = new Window().document
      doc.body.innerHTML = html
      const header = doc.querySelector("[data-unmatched-workbench-root] > header")
      expect(header, c.label).not.toBeNull()

      const printButtons = header?.querySelectorAll("button[data-print-unmatched-button]")
      expect(printButtons?.length, c.label).toBe(1)
      const printBtn = printButtons?.[0] ?? null
      expect(printBtn, c.label).not.toBeNull()
      expect(printBtn?.getAttribute("type")).toBe("button")
      expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách giao dịch chưa khớp")
      expect(printBtn?.className).toContain("btn-secondary")
      expect(printBtn?.className).toContain("min-h-11")
      expect(printBtn?.className).not.toContain("min-h-9")
      expect(printBtn?.className).toContain("print:hidden")
      expect(printBtn?.className).toContain("[&_svg]:shrink-0")
      expect(printBtn?.textContent).toBe("In / Lưu PDF")
      expect(printBtn?.textContent).not.toContain("\u2014")
      const icon = printBtn?.querySelector("svg")
      expect(icon?.getAttribute("aria-hidden")).toBe("true")
      expect(icon?.getAttribute("width")).toBe("16")
      expect(icon?.getAttribute("height")).toBe("16")

      const actionsContainer = printBtn?.parentElement
      expect(actionsContainer, c.label).not.toBeNull()
      const csvLink = actionsContainer?.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop/export"]`)
      expect(csvLink, c.label).not.toBeNull()
      expect(state.dbServiceCalls).toBe(0)
    }
  })

  it("renders a print-only active-filters summary when filters are active, masks phone/CCCD under Decree 13, and omits it when unfiltered", async () => {
    const filteredHtml = await render({ filter: "after_close", q: "lê thị bình", sort: "amount_desc" })
    const filteredDoc = new Window().document
    filteredDoc.body.innerHTML = filteredHtml

    const printSummary = filteredDoc.querySelector("p[data-print-active-filters]")
    expect(printSummary).not.toBeNull()
    expect(printSummary?.className).toContain("hidden")
    expect(printSummary?.className).toContain("break-words")
    expect(printSummary?.className).toContain("print:block")
    expect(printSummary?.textContent).toBe(
      "Đang lọc (3): Nhóm: Tiền vào sau khi đóng · Từ khóa: lê thị bình · Sắp xếp: Số tiền lớn nhất"
    )
    expect(printSummary?.textContent).not.toContain("\u2014")

    const styleEl = filteredDoc.querySelector("style[data-unmatched-workbench-print-css]")
    expect(styleEl?.textContent).not.toContain("data-print-active-filters")

    const piiFilteredHtml = await render({ q: "SDT 0912345678 CCCD 079095001234" })
    const piiFilteredDoc = new Window().document
    piiFilteredDoc.body.innerHTML = piiFilteredHtml
    const piiSummary = piiFilteredDoc.querySelector("p[data-print-active-filters]")
    expect(piiSummary).not.toBeNull()
    expect(piiSummary?.textContent).not.toContain("0912345678")
    expect(piiSummary?.textContent).not.toContain("079095001234")
    expect(piiSummary?.textContent).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")

    for (const email of ["donor@example.com", "0912345678@example.vn"]) {
      const emailHtml = await render({ q: email })
      const emailDoc = new Window().document
      emailDoc.body.innerHTML = emailHtml
      const emailText = emailDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
      expect(emailText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
      expect(emailText).not.toContain(email)
      expect(emailText).not.toContain(email.split("@")[1])
      expect(emailText).not.toContain("0912345678")
    }

    for (const glued of ["lan0912345678", "GV0912345678", "0912345678lan"]) {
      const gluedHtml = await render({ q: glued })
      const gluedDoc = new Window().document
      gluedDoc.body.innerHTML = gluedHtml
      const gluedText = gluedDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
      expect(gluedText).not.toContain("0912345678")
      expect(gluedText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
    }

    const intlHtml = await render({ q: "+84.912.345.678" })
    const intlDoc = new Window().document
    intlDoc.body.innerHTML = intlHtml
    const intlText = intlDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(intlText).not.toContain("+84.912.345.678")
    expect(intlText).not.toContain("912.345.678")
    expect(intlText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")

    const unfilteredHtml = await render()
    const unfilteredDoc = new Window().document
    unfilteredDoc.body.innerHTML = unfilteredHtml
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()
  })

  it("masks phone, email, CCCD, and STK in visible filter chip and aria-label while keeping input value, clear href, and Vietnamese keywords intact (DOS/Give#1765)", async () => {
    state.handler = handler({ open: [], returned: [], candidates: [] })

    const piiCases = [
      {
        query: "0912345678",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "678"],
      },
      {
        query: "donor@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["donor@example.vn", "example.vn"],
      },
      {
        query: "0912345678@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "example.vn"],
      },
      {
        query: "CCCD 079095001234",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["079095001234", "0790", "1234"],
      },
      {
        query: "STK 19034567890123",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["19034567890123", "0123"],
      },
    ]

    for (const c of piiCases) {
      const html = await render({ q: c.query })
      const doc = new Window().document
      doc.body.innerHTML = html

      const chip = doc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)
      expect(chip, c.query).not.toBeNull()
      const ariaLabel = chip?.getAttribute("aria-label") ?? ""
      const chipText = chip?.textContent ?? ""

      expect(ariaLabel, c.query).toBe(`Bỏ tìm kiếm ${c.expected}`)
      expect(chipText, c.query).toBe(`Từ khóa: ${c.expected}`)
      expect(ariaLabel, c.query).not.toContain("\u2014")
      expect(chipText, c.query).not.toContain("\u2014")
      for (const secret of c.forbidden) {
        expect(ariaLabel, `${c.query} aria-label`).not.toContain(secret)
        expect(chipText, `${c.query} chip`).not.toContain(secret)
      }

      expect(chip?.getAttribute("href"), c.query).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop`)
      const input = doc.querySelector('input#unmatched-search[name="q"]')
      expect(input?.getAttribute("value"), c.query).toBe(c.query)
    }

    const viHtml = await render({ q: "cứu trợ miền Trung" })
    const viDoc = new Window().document
    viDoc.body.innerHTML = viHtml
    const viChip = viDoc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)
    expect(viChip?.getAttribute("aria-label")).toBe("Bỏ tìm kiếm cứu trợ miền Trung")
    expect(viChip?.textContent).toBe("Từ khóa: cứu trợ miền Trung")
    expect(viChip?.getAttribute("href")).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop`)
    expect(viDoc.querySelector('input#unmatched-search[name="q"]')?.getAttribute("value")).toBe("cứu trợ miền Trung")

    // Invisible-only query must omit the chip and print active-filters summary cleanly.
    const invisibleHtml = await render({ q: "\u200b\u200c\uFEFF" })
    const invisibleDoc = new Window().document
    invisibleDoc.body.innerHTML = invisibleHtml
    expect(invisibleDoc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)).toBeNull()
    expect(invisibleDoc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(invisibleDoc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')).toBeNull()
    expect(invisibleDoc.querySelector("[data-unmatched-filters-disclosure] summary")?.textContent ?? "").not.toContain(
      "Đang lọc"
    )
    expect(state.dbServiceCalls).toBe(0)
  })
})
