import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const PENDING = "33333333-3333-4333-8333-333333333333"
const RETURNED = "44444444-4444-4444-8444-444444444444"
const EXPLAINED = "55555555-5555-4555-8555-555555555555"
const MILESTONE_1 = "66666666-6666-4666-8666-666666666666"
const MILESTONE_2 = "77777777-7777-4777-8777-777777777777"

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
  getSession: vi.fn(async () => ({ user: { id: USER, email: null, name: null }, accessToken: "token" })),
  requireSession: vi.fn(async () => ({
    user: { id: USER, email: "To.Chuc@Example.vn", name: null },
    accessToken: "token",
  })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must not be called on disbursements page")
  },
  MEDIA_BUCKET: "give-media",
}))

const { default: DisbursementsPage } = await import("./page")

const campaign = { id: CAMPAIGN, organizer_id: USER, slug: "quy-a", title: "Quỹ A", status: "live" }

const tx = (id: string, amount: number, booked_at: string) => ({
  id,
  campaign_id: CAMPAIGN,
  amount,
  asset: "VND",
  booked_at,
  booked_date_only: false,
  description: null,
  counterparty_name: `Người nhận ${id.slice(0, 4)}`,
  counterparty_account_masked: null,
})

const link = { linked_at: "2026-11-12T03:00:00Z", back: { amount: "289000", booked_at: "2026-11-10T03:00:00Z" } }

const defaultTotals = {
  id: CAMPAIGN,
  type: "give",
  asset: "VND",
  goal_amount: 10_000_000,
  pledged_amount: 0,
  paid_amount: 4_000_000,
  disbursable_amount: 4_000_000,
  disbursed_amount: 600_000,
  refunded_amount: 100_000,
  unexplained_out_amount: 100_000,
  unexplained_out_count: 1,
  supporters_count: 5,
  other_in_amount: 0,
  refund_owed_amount: 0,
  backers_count: 0,
  payments_stopped_at: null,
  payments_stopped_note: null,
  own_transfer_amount: 0,
}

/** The campaign, its unexplained transfers and its explained ones, as the organizer reads them. */
function handler({
  campaignRow = campaign as Record<string, unknown> | null,
  unexplained = [] as unknown[],
  explained = [] as unknown[],
  milestones = [] as unknown[],
  hidden = [] as unknown[],
  totals = defaultTotals as Record<string, unknown> | null,
} = {}): Handler {
  return (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: campaignRow }
    if (call.target === "public_campaigns") return { data: totals }
    if (call.target === "campaign_milestones") return { data: milestones }
    if (call.target === "evidence_moderation") return { data: hidden }
    if (call.target === "bank_transactions") {
      const select = String(op(call, "select")?.[0])
      const range = op(call, "range") as [number, number] | undefined
      const source = select.includes("disbursements!inner") ? explained : unexplained
      if (range) {
        const [from, to] = range
        return { data: source.slice(from, to + 1) }
      }
      return { data: source }
    }
    return { data: [] }
  }
}

async function render(searchParams?: Record<string, string | string[] | undefined>, id = CAMPAIGN): Promise<string> {
  const page = await DisbursementsPage({
    params: Promise.resolve({ id }),
    ...(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
  })
  return renderToStaticMarkup(page).replace(/ /g, " ")
}

/** The <li> card of one transaction, by its counterparty name. */
function card(html: string, id: string): string {
  const name = `Người nhận ${id.slice(0, 4)}`
  const start = html.lastIndexOf("<li", html.indexOf(name))
  return html.slice(start, html.indexOf("</li>", html.indexOf(name)) + 5)
}

/** The <section> with this heading id. */
function section(html: string, headingId: string): string {
  const at = html.indexOf(`id="${headingId}"`)
  if (at < 0) return ""
  return html.slice(html.lastIndexOf("<section", at), html.indexOf("</section>", at))
}

beforeEach(() => {
  state.calls.length = 0
  state.dbServiceCalls = 0
  state.handler = handler({
    unexplained: [
      { ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
      { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
    ],
    explained: [
      {
        ...tx(EXPLAINED, 500_000, "2026-11-03T02:00:00Z"),
        disbursement: {
          purpose: "Mua sách",
          category: "goods",
          recipient: null,
          is_refund: false,
          refund_contribution_id: null,
          milestone_id: null,
          explained_at: "2026-11-04T02:00:00Z",
          evidence: [],
        },
        returned: { linked_at: "2026-11-12T03:00:00Z", back: { amount: 500_000, booked_at: "2026-11-11T03:00:00Z" } },
      },
    ],
  })
})

describe("disbursements page: owner-only #264 isolation & security", () => {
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

  it("redirects to login when Supabase rejects an expired JWT", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(render({ missing: "evidence" })).rejects.toThrow("NEXT_REDIRECT /auth/login?return_path=")
    expect(state.dbServiceCalls).toBe(0)
  })
})

describe("disbursements page: transfers a bank returned (DOS/Give#194)", () => {
  it("marks a returned, unexplained transfer with the return day and never offers to explain it", async () => {
    const html = await render()
    const returned = section(html, "returned-heading")
    expect(returned).toContain("Bị ngân hàng trả lại")
    const row = card(html, RETURNED)
    expect(returned).toContain(row)
    expect(row).toContain('data-notice="returned"')
    expect(row).toContain('role="note"')
    expect(row).toContain("Give sẽ xử lý khoản này")
    expect(row).toContain("Ngân hàng đã trả lại +289.000 ₫ ngày 10/11/2026 và giữ 11.000 ₫ phí ngân hàng")
    expect(row).toContain(
      'hãy liên hệ Give qua email <a href="mailto:hi@give.vn" class="font-medium underline">hi@give.vn</a>.'
    )
    // No explain form, no overdue reminder.
    expect(row).not.toContain("Gửi giải trình")
    expect(row).not.toContain("<form")
    expect(row).not.toContain("hãy giải trình ngay")
  })

  it("counts only what is still to explain under Chưa giải trình", async () => {
    const html = await render()
    const pending = section(html, "pending-heading")
    expect(pending).toContain(card(html, PENDING))
    expect(pending).not.toContain(`Người nhận ${RETURNED.slice(0, 4)}`)
    // The heading's badge counts one transaction, not two.
    expect(pending).toMatch(/Chưa giải trình<span[^>]*>1<\/span>/)
    expect(pending.match(/Gửi giải trình/g)).toHaveLength(1)
  })

  it("keeps the marker on an explained transfer the bank returned", async () => {
    const row = card(await render(), EXPLAINED)
    expect(row).toContain('data-notice="returned"')
    expect(row).toContain("Bị ngân hàng trả lại")
    expect(row).toContain("Ngân hàng đã trả lại +500.000 ₫ ngày 11/11/2026")
  })

  it("shows no returned section when nothing was returned", async () => {
    state.handler = handler({
      unexplained: [{ ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, returned: null }],
    })
    const html = await render()
    expect(section(html, "returned-heading")).toBe("")
    expect(html).not.toContain('data-notice="returned"')
    expect(section(html, "pending-heading")).toMatch(/Chưa giải trình<span[^>]*>1<\/span>/)
  })
})

describe("disbursements page: health KPI strip, smart gap filters & honest cap counts (DOS/Give#407)", () => {
  it("renders the top Disbursement Health KPI strip and audit CSV export button without dbService", async () => {
    const EXP_NO_EV = "55555555-5555-4555-8555-555555555501"
    const EXP_COMPLETE = "55555555-5555-4555-8555-555555555502"
    state.handler = handler({
      milestones: [
        {
          id: MILESTONE_1,
          campaign_id: CAMPAIGN,
          title: "Mốc 1",
          description: null,
          target_amount: 2_000_000,
          unlock_note: null,
          sort_order: 1,
        },
      ],
      unexplained: [
        { ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
        { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
      ],
      explained: [
        {
          ...tx(EXP_NO_EV, 200_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua bàn ghế",
            category: "goods",
            recipient: "Xưởng mộc",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_COMPLETE, 300_000, "2026-11-04T02:00:00Z"),
          disbursement: {
            purpose: "Chuyển trợ cấp",
            category: "beneficiary",
            recipient: "Gia đình A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: MILESTONE_1,
            explained_at: "2026-11-05T02:00:00Z",
            evidence: [
              {
                id: "ev-1",
                storage_path: `disbursements/${CAMPAIGN}/${EXP_COMPLETE}/88888888-8888-4888-8888-888888888888.webp`,
                kind: "receipt",
                created_at: "2026-11-05T02:00:00Z",
              },
            ],
          },
          returned: null,
        },
      ],
    })

    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const strip = section(html, "health-strip-heading")
    expect(strip).toContain("Tình trạng giải ngân &amp; tuân thủ")
    // Remaining disbursable balance: 4,000,000 - 600,000 - 100,000 = 3,300,000 ₫
    expect(strip).toContain("3.300.000 ₫")
    // Total disbursed: 600,000 ₫
    expect(strip).toContain("600.000 ₫")
    // Pending = 1, Overdue > 7 days = 1 (never includes RETURNED)
    expect(strip).toContain("1 khoản")
    expect(strip).toContain("Quá hạn &gt; 7 ngày: 1 khoản")
    expect(strip).toContain("Không tính 1 khoản bị trả lại")
    // Missing evidence = 1, Missing milestone = 1
    expect(strip).toContain("Lọc khoản thiếu chứng từ →")
    expect(strip).toContain("Lọc khoản chưa gắn mốc →")
    // Valid HTML inside <dl>: every <div data-kpi="..."> contains only <dt> and <dd> (no direct <p> or <a>)
    const dlMatch = strip.match(/<dl[^>]*>([\s\S]*?)<\/dl>/)
    expect(dlMatch).not.toBeNull()
    expect(dlMatch![1]).not.toMatch(/<p[\s>]/)
    expect(dlMatch![1]).not.toMatch(/<\/dd>\s*<a[\s>]/)
    // Audit CSV download link
    expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export"`)
    expect(html).toContain("Tải CSV kiểm toán")
  })

  it("applies URL Smart Gap Filters cleanly, shows removable active chips, keeps full audit CSV + offers filtered CSV, and clears conflicting milestone filters", async () => {
    const EXP_GOODS = "55555555-5555-4555-8555-555555555511"
    const EXP_REFUND = "55555555-5555-4555-8555-555555555512"
    state.handler = handler({
      milestones: [
        {
          id: MILESTONE_1,
          campaign_id: CAMPAIGN,
          title: "Mốc xây phòng",
          description: null,
          target_amount: 2_000_000,
          unlock_note: null,
          sort_order: 1,
        },
        {
          id: MILESTONE_2,
          campaign_id: CAMPAIGN,
          title: "Mốc sách vở",
          description: null,
          target_amount: 1_000_000,
          unlock_note: null,
          sort_order: 2,
        },
      ],
      explained: [
        {
          ...tx(EXP_GOODS, 200_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua xi măng",
            category: "goods",
            recipient: "Cửa hàng VLXD",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: MILESTONE_1,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_REFUND, 150_000, "2026-11-04T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chuyển nhầm",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-1",
            milestone_id: null,
            explained_at: "2026-11-05T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx("55555555-5555-4555-8555-555555555513", 120_000, "2026-11-03T02:00:00Z"),
          disbursement: {
            purpose: "Chi chưa gắn mốc",
            category: "goods",
            recipient: "NCC 2",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-04T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
    })

    const html = await render({
      kind: "expense",
      category: "goods",
      milestone: MILESTONE_1,
      missing: "evidence",
    })

    const doneSec = section(html, "done-heading")
    expect(doneSec).toContain("Mua xi măng")
    expect(doneSec).not.toContain("Hoàn tiền chuyển nhầm")
    expect(doneSec).toContain('role="group"')
    expect(doneSec).toContain("Đang lọc (4):")
    expect(doneSec).toContain("Loại: Khoản chi")
    expect(doneSec).toContain("Danh mục: Mua hàng, vật phẩm")
    expect(doneSec).toContain("Mốc: Mốc xây phòng")
    expect(doneSec).toContain("Thiếu ảnh chứng từ")
    // Header button ALWAYS links to the full unfiltered audit CSV; active filter bar offers filtered CSV
    expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export"`)
    expect(html).toContain("Tải CSV kiểm toán")
    expect(doneSec).toContain(
      `href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export?kind=expense&amp;category=goods&amp;milestone=${MILESTONE_1}&amp;missing=evidence"`
    )
    expect(doneSec).toContain("Tải CSV đã lọc")

    // Health strip 1-click "Lọc khoản chưa gắn mốc →" clears conflicting milestone & refund filters
    const strip = section(html, "health-strip-heading")
    expect(strip).toContain(
      `href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan?kind=expense&amp;category=goods&amp;missing=milestone#done-heading"`
    )
  })

  it("renders '—' for missing-milestone KPI when campaign has zero milestones, surfaces truncation callout, and redirects on expired session during refund code lookup", async () => {
    // 1) Zero milestones -> KPI displays "—" instead of a confusing count
    state.handler = handler({
      milestones: [],
      explained: [
        {
          ...tx(EXPLAINED, 100_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua đồ",
            category: "goods",
            recipient: "NCC",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
    })
    const noMsHtml = await render()
    const missingMsMatch = noMsHtml.match(/data-kpi="missing-milestone"[\s\S]*?<\/div>/)
    expect(missingMsMatch).not.toBeNull()
    expect(missingMsMatch![0]).toContain(">—</dd>")
    expect(missingMsMatch![0]).toContain("Chiến dịch chưa thiết lập mốc mục tiêu")

    // 2) Session expiry (PGRST301) during listReferenceCodesChunked redirects cleanly to login
    const base = handler({
      explained: [
        {
          ...tx(EXPLAINED, 100_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-expired",
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
    })
    state.handler = (call) => {
      if (call.target === "contributions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select === "id, reference_code") {
          return { error: { code: "PGRST301", message: "JWT expired" } }
        }
      }
      return base(call)
    }
    await expect(render()).rejects.toThrow(
      `NEXT_REDIRECT /auth/login?return_path=%2Fquan-ly%2Fchien-dich%2F${CAMPAIGN}%2Fgiai-ngan`
    )
  })

  it("computes honest health KPIs and filter matches past the 100-row UI display cap", async () => {
    const manyExplained = Array.from({ length: 105 }, (_, i) => {
      const id = `55555555-5555-4555-8555-${String(i + 1).padStart(12, "0")}`
      const isOlderGap = i >= 100
      return {
        ...tx(id, 50_000, `2026-11-${String(1 + (i % 28)).padStart(2, "0")}T02:00:00Z`),
        disbursement: {
          purpose: isOlderGap ? `Khoản cũ thiếu chứng từ #${i}` : `Khoản đủ chứng từ #${i}`,
          category: "goods",
          recipient: "NCC",
          is_refund: false,
          refund_contribution_id: null,
          milestone_id: MILESTONE_1,
          explained_at: "2026-11-29T02:00:00Z",
          evidence: isOlderGap
            ? []
            : [
                {
                  id: `ev-${i}`,
                  storage_path: `disbursements/${CAMPAIGN}/${id}/88888888-8888-4888-8888-888888888888.webp`,
                  kind: "receipt",
                  created_at: "2026-11-29T02:00:00Z",
                },
              ],
        },
        returned: null,
      }
    })

    state.handler = handler({ explained: manyExplained })

    // Unfiltered: KPI strip reports all 5 missing-evidence items (even though they sit at indices 100..104)
    const fullHtml = await render()
    const strip = section(fullHtml, "health-strip-heading")
    expect(strip).toContain("5 khoản")
    expect(fullHtml).toContain("Đang hiện 100 / 105 khoản gần nhất. Tải CSV kiểm toán để xem đầy đủ.")

    // Filtering by ?missing=evidence surfaces all 5 older gap rows cleanly
    const gapHtml = await render({ missing: "evidence" })
    const doneSec = section(gapHtml, "done-heading")
    expect(doneSec).toContain("Khoản cũ thiếu chứng từ #100")
    expect(doneSec).toContain("Khoản cũ thiếu chứng từ #104")
    expect(doneSec).toContain("Khớp 5 / 105 khoản đã giải trình")
  })

  it("renders honest truncation callout and '+' suffixes when explained rows exceed the 5,000-row scan cap", async () => {
    const base = handler({})
    const total = 5_001
    state.handler = (call) => {
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("disbursements!inner")) {
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
          const count = Math.min(to - from + 1, total - from)
          return {
            data: Array.from({ length: count }, (_, idx) => ({
              ...tx(
                `66666666-6666-4666-8666-${String(from + idx + 1).padStart(12, "0")}`,
                10_000,
                "2026-11-10T02:00:00Z"
              ),
              disbursement: {
                purpose: `Chi #${from + idx}`,
                category: "goods",
                recipient: "NCC",
                is_refund: false,
                refund_contribution_id: null,
                milestone_id: null,
                explained_at: "2026-11-11T02:00:00Z",
                evidence: [],
              },
              returned: null,
            })),
          }
        }
      }
      return base(call)
    }

    const html = await render()
    const strip = section(html, "health-strip-heading")
    expect(strip).toContain("Đang tổng hợp trong giới hạn 5.000 dòng")
    expect(strip).toContain("5.000+ khoản")
    const doneSec = section(html, "done-heading")
    expect(doneSec).toContain(
      "Đang hiện 100 / 5.000+ khoản gần nhất. Tải CSV kiểm toán để xem tối đa 5.000 dòng gần nhất."
    )
  }, 15_000)
})

describe("disbursements page: the organizer's own contributions (DOS/Give#199)", () => {
  it("leaves the organizer's own contributions out of the refund picker and says why", async () => {
    const base = handler({
      unexplained: [{ ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, returned: null }],
    })
    state.handler = (call) =>
      call.target === "contributions"
        ? {
            data: [
              {
                id: "c1",
                kind: "donation",
                reference_code: "GVMINE001",
                public_name: "Tôi",
                is_anonymous: false,
                received_amount: 100_000,
                contributor_user_id: USER,
                guest_email: null,
              },
              {
                id: "c2",
                kind: "donation",
                reference_code: "GVMINE002",
                public_name: null,
                is_anonymous: true,
                received_amount: 100_000,
                contributor_user_id: null,
                guest_email: " to.chuc@EXAMPLE.vn ",
              },
              {
                id: "c3",
                kind: "donation",
                reference_code: "GVLAN0003",
                public_name: "Lan",
                is_anonymous: false,
                received_amount: 100_000,
                contributor_user_id: null,
                guest_email: "lan@example.vn",
              },
            ],
          }
        : base(call)
    const html = await render()
    expect(html).toContain("GVLAN0003")
    expect(html).not.toContain("GVMINE001")
    expect(html).not.toContain("GVMINE002")
    // The guest email is read only to filter: it never reaches the page.
    expect(html).not.toContain("lan@example.vn")
    expect(html).toContain(
      "Lượt ủng hộ của chính bạn (lượt bạn ủng hộ khi đăng nhập, hoặc khi không đăng nhập nhưng dùng email của bạn) không có trong danh sách"
    )
    // Give's contact address is a link where the hint sends the organizer to finance (DOS/Give#205).
    expect(html).toContain(
      'hãy báo bộ phận tài chính của Give qua email <a href="mailto:hi@give.vn" class="font-medium underline">hi@give.vn</a>, họ sẽ ghi nó'
    )
  })
})

describe("disbursements page: PII redaction & opt-in AI receipt assistant (DOS/Give#640)", () => {
  it("mounts the progressive-enhancement masker on pending ExplainForm and explained addEvidence forms, never on returned cards", async () => {
    state.handler = handler({
      unexplained: [
        { ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
        { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
      ],
      explained: [
        {
          ...tx(EXPLAINED, 500_000, "2026-11-03T02:00:00Z"),
          disbursement: {
            purpose: "Mua sách",
            category: "goods",
            recipient: null,
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-04T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
      milestones: [{ id: MILESTONE_1, title: "Đợt 1", target_amount: 500_000, sort_order: 1 }],
    })

    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const pendingCard = card(html, PENDING)
    expect(pendingCard).toContain('data-disbursement-ai-masker="true"')
    expect(pendingCard).toContain('data-mode="explain"')
    expect(pendingCard).toContain(`id="tx-${PENDING}-purpose"`)
    expect(pendingCard).toContain(`id="tx-${PENDING}-category"`)
    expect(pendingCard).toContain(`id="tx-${PENDING}-recipient"`)
    expect(pendingCard).toContain(`id="tx-${PENDING}-milestone"`)
    expect(pendingCard).toContain(`id="tx-${PENDING}-evidence"`)
    expect(pendingCard).toContain(`id="tx-${PENDING}-kind"`)
    expect(pendingCard.match(/Gửi giải trình/g)).toHaveLength(1)
    expect(pendingCard.match(/btn-primary/g)).toHaveLength(1)

    const explainedCard = card(html, EXPLAINED)
    expect(explainedCard).toContain('data-disbursement-ai-masker="true"')
    expect(explainedCard).toContain('data-mode="evidence_only"')
    expect(explainedCard).toContain(`id="add-${EXPLAINED}-evidence"`)
    expect(explainedCard).toContain(`id="add-${EXPLAINED}-kind"`)

    const returnedSection = section(html, "returned-heading")
    expect(returnedSection).not.toContain("<form")
    expect(returnedSection).not.toContain("data-disbursement-ai-masker")
  })
})

describe("disbursements page: Decree 93 report entry point (DOS/Give#648)", () => {
  it.each(["live", "settling", "succeeded", "failed", "closed"] as const)(
    "renders Decree 93 PDF report link for public status '%s'",
    async (status) => {
      state.handler = handler({ campaignRow: { ...campaign, status } })
      const html = await render()
      expect(html).toContain('href="/chien-dich/quy-a/bao-cao"')
      expect(html).toContain("Xem / In báo cáo Nghị định 93 (PDF)")
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "omits Decree 93 PDF report link for non-public status '%s'",
    async (status) => {
      state.handler = handler({ campaignRow: { ...campaign, status } })
      const html = await render()
      expect(html).not.toContain('href="/chien-dich/quy-a/bao-cao"')
      expect(html).not.toContain("Xem / In báo cáo Nghị định 93 (PDF)")
      expect(state.dbServiceCalls).toBe(0)
    }
  )
})

describe("disbursements page: UX Wave 4B guided next-step card & progressive disclosure (DOS/Give#1064)", () => {
  it("renders the top Next-Step Priority Card across overdue, pending, missing/hidden evidence, and all-clear states", async () => {
    // 1) Overdue (>7 days) unexplained takes highest priority
    const overdueHtml = await render()
    const overdueStep = section(overdueHtml, "disbursement-next-step-heading")
    expect(overdueStep).toContain('data-disbursement-next-step="overdue_unexplained"')
    expect(overdueStep).toContain("Việc cần làm ngay")
    expect(overdueStep).toContain("Quá hạn &gt; 7 ngày")
    expect(overdueStep).toContain('href="#pending-heading"')
    // Header rules & 7-day compliance notes live in InfoTip popovers
    expect(overdueHtml).toContain('data-slot="infotip"')
    expect(overdueHtml).toContain('aria-label="Quy định giải trình khoản chi trong 7 ngày và hiển thị công khai"')

    // 2) Pending within 7 days (not overdue)
    const recentBookedAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    state.handler = handler({
      unexplained: [{ ...tx(PENDING, 250_000, recentBookedAt), disbursements: null, own_out: null, returned: null }],
      explained: [],
    })
    const pendingHtml = await render()
    const pendingStep = section(pendingHtml, "disbursement-next-step-heading")
    expect(pendingStep).toContain('data-disbursement-next-step="pending_unexplained"')
    expect(pendingStep).toContain("Cần giải trình")
    expect(pendingStep).toContain("250.000 ₫")
    expect(pendingStep).toContain('href="#pending-heading"')

    // 3) Explained missing evidence (no pending items)
    state.handler = handler({
      unexplained: [],
      explained: [
        {
          ...tx(EXPLAINED, 400_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua gạo",
            category: "goods",
            recipient: "Xã A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
    })
    const missingHtml = await render()
    const missingStep = section(missingHtml, "disbursement-next-step-heading")
    expect(missingStep).toContain('data-disbursement-next-step="missing_evidence"')
    expect(missingStep).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan?missing=evidence#done-heading"`)

    // 3b) Moderation-hidden evidence even when another visible image remains -> does not link to 0-row ?missing=evidence
    state.handler = handler({
      unexplained: [],
      hidden: [{ evidence_id: "ev-hidden", hidden: true, reason: "Lộ CCCD" }],
      explained: [
        {
          ...tx(EXPLAINED, 400_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua gạo",
            category: "goods",
            recipient: "Xã A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [
              {
                id: "ev-visible",
                storage_path: `disbursements/${CAMPAIGN}/${EXPLAINED}/a.webp`,
                kind: "receipt",
                created_at: "2026-11-06T02:00:00Z",
              },
              {
                id: "ev-hidden",
                storage_path: `disbursements/${CAMPAIGN}/${EXPLAINED}/b.webp`,
                kind: "receipt",
                created_at: "2026-11-06T02:00:00Z",
              },
            ],
          },
          returned: null,
        },
      ],
    })
    const hiddenHtml = await render()
    const hiddenStep = section(hiddenHtml, "disbursement-next-step-heading")
    expect(hiddenStep).toContain('data-disbursement-next-step="missing_evidence"')
    expect(hiddenStep).toContain("Thay thế ảnh chứng từ đã bị ẩn")
    expect(hiddenStep).toContain('href="#done-heading"')
    expect(hiddenStep).not.toContain("?missing=evidence")

    // 4) All-clear (only bank-returned unexplained + explained with visible evidence) -> Decree 93 A4 PDF CTA
    state.handler = handler({
      unexplained: [
        { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
      ],
      explained: [
        {
          ...tx(EXPLAINED, 400_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua gạo",
            category: "goods",
            recipient: "Xã A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [
              {
                id: "ev-ok",
                storage_path: `disbursements/${CAMPAIGN}/${EXPLAINED}/ok.webp`,
                kind: "receipt",
                created_at: "2026-11-06T02:00:00Z",
              },
            ],
          },
          returned: null,
        },
      ],
    })
    const allClearHtml = await render()
    const allClearStep = section(allClearHtml, "disbursement-next-step-heading")
    expect(allClearStep).toContain('data-disbursement-next-step="all_clear"')
    expect(allClearStep).toContain("Hồ sơ giải ngân đã đầy đủ")
    expect(allClearStep).toContain('href="/chien-dich/quy-a/bao-cao"')
    expect(allClearStep).toContain("Xem / In báo cáo Nghị định 93 (PDF A4)")
    expect(allClearStep).toContain("1 khoản bị ngân hàng trả lại")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("declutters ExplainForm with 3 core inputs visible immediately and collapses optional refund/milestone/recipient controls into <details> with auto-badges", async () => {
    const base = handler({
      unexplained: [{ ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, returned: null }],
      milestones: [
        { id: MILESTONE_1, campaign_id: CAMPAIGN, title: "Mốc 1", target_amount: 500_000, sort_order: 1 },
        { id: MILESTONE_2, campaign_id: CAMPAIGN, title: "Mốc 2", target_amount: 800_000, sort_order: 2 },
      ],
    })
    state.handler = (call) =>
      call.target === "contributions"
        ? {
            data: [
              {
                id: "c-ref-1",
                kind: "donation",
                reference_code: "GVREF0001",
                public_name: "Minh",
                is_anonymous: false,
                received_amount: 150_000,
                contributor_user_id: null,
                guest_email: "minh@example.vn",
              },
            ],
          }
        : base(call)

    const html = await render()
    const pendingCard = card(html, PENDING)
    const optionsIdx = pendingCard.indexOf('data-explain-options="true"')
    expect(optionsIdx).toBeGreaterThan(-1)

    // The 3 core inputs sit BEFORE the collapsed optional <details>
    expect(pendingCard.indexOf(`id="tx-${PENDING}-purpose"`)).toBeLessThan(optionsIdx)
    expect(pendingCard.indexOf(`id="tx-${PENDING}-category"`)).toBeLessThan(optionsIdx)
    expect(pendingCard.indexOf(`id="tx-${PENDING}-evidence"`)).toBeLessThan(optionsIdx)
    expect(pendingCard.indexOf('data-disbursement-ai-masker="true"')).toBeLessThan(optionsIdx)

    // Optional controls live inside the collapsed (not open) <details> with auto-badges
    const optionsSlice = pendingCard.slice(pendingCard.lastIndexOf("<details", optionsIdx))
    expect(optionsSlice).not.toMatch(/^<details[^>]*\bopen\b/)
    expect(optionsSlice).toContain("Tùy chọn bổ sung (hoàn tiền, gắn mốc mục tiêu)")
    expect(optionsSlice).toContain("2 mốc")
    expect(optionsSlice).toContain("1 lượt hoàn tiền")
    expect(optionsSlice).toContain(`name="recipient"`)
    expect(optionsSlice).toContain(`name="milestone_id"`)
    expect(optionsSlice).toContain(`name="refund_contribution_id"`)
    expect(optionsSlice).toContain("GVREF0001")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("expands only the most urgent pending disbursement when pending.length > 1 and collapses subsequent items into scannable <details> rows", async () => {
    const PENDING_URGENT = "33313333-3333-4333-8333-333333333301"
    const PENDING_OVERDUE_2 = "33323333-3333-4333-8333-333333333302"
    const PENDING_RECENT = "33343333-3333-4333-8333-333333333303"
    const recentBookedAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()

    state.handler = handler({
      // Deliberately out of urgency order to verify deterministic urgency sorting
      unexplained: [
        { ...tx(PENDING_RECENT, 150_000, recentBookedAt), disbursements: null, own_out: null, returned: null },
        {
          ...tx(PENDING_OVERDUE_2, 250_000, "2026-11-05T02:00:00Z"),
          disbursements: null,
          own_out: null,
          returned: null,
        },
        { ...tx(PENDING_URGENT, 500_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
      ],
    })

    const html = await render()
    const pendingSec = section(html, "pending-heading")
    expect(pendingSec).toMatch(/Chưa giải trình<span[^>]*>3<\/span>/)

    // Urgent oldest overdue item renders first and expanded (not wrapped in data-pending-collapsed)
    const urgentPos = pendingSec.indexOf(`data-pending-item="${PENDING_URGENT}"`)
    const overdue2Pos = pendingSec.indexOf(`data-pending-item="${PENDING_OVERDUE_2}"`)
    const recentPos = pendingSec.indexOf(`data-pending-item="${PENDING_RECENT}"`)
    expect(urgentPos).toBeGreaterThan(-1)
    expect(urgentPos).toBeLessThan(overdue2Pos)
    expect(overdue2Pos).toBeLessThan(recentPos)

    const urgentLi = card(html, PENDING_URGENT)
    expect(urgentLi).toContain('data-pending-urgent="true"')
    expect(urgentLi).not.toContain('data-pending-collapsed="true"')
    expect(urgentLi).toContain("Ưu tiên · Quá hạn &gt; 7 ngày")

    // Subsequent pending items collapse into scannable <details> rows (date · amount · recipient · overdue badge)
    const overdue2Li = card(html, PENDING_OVERDUE_2)
    expect(overdue2Li).toContain('data-pending-collapsed="true"')
    const overdue2Summary = overdue2Li.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)?.[1] ?? ""
    expect(overdue2Summary).toContain("−250.000 ₫")
    expect(overdue2Summary).toContain(`Người nhận ${PENDING_OVERDUE_2.slice(0, 4)}`)
    expect(overdue2Summary).toContain("Quá hạn &gt; 7 ngày")
    // Full form stays in DOM inside <details> for 1-click zero-JS submit
    expect(overdue2Li).toContain(`id="tx-${PENDING_OVERDUE_2}-purpose"`)

    const recentLi = card(html, PENDING_RECENT)
    expect(recentLi).toContain('data-pending-collapsed="true"')
    const recentSummary = recentLi.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)?.[1] ?? ""
    expect(recentSummary).toContain("−150.000 ₫")
    expect(recentSummary).not.toContain("Quá hạn &gt; 7 ngày")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("collapses the 4-select explained filter bar into <details> when unfiltered and auto-opens when any filter is active", async () => {
    // Unfiltered -> collapsed (no `open` attribute on <details>)
    const unfilteredHtml = await render()
    const unfilteredDone = section(unfilteredHtml, "done-heading")
    const unfilteredTag = unfilteredDone.match(/<details[^>]*data-done-filters-disclosure[^>]*>/)?.[0] ?? ""
    expect(unfilteredTag).toContain("data-done-filters-disclosure")
    expect(unfilteredTag).not.toMatch(/\bopen\b/)

    // Filtered -> auto-opened (`open=""` attribute present on <details>)
    const filteredHtml = await render({ missing: "evidence" })
    const filteredDone = section(filteredHtml, "done-heading")
    const filteredTag = filteredDone.match(/<details[^>]*data-done-filters-disclosure[^>]*>/)?.[0] ?? ""
    expect(filteredTag).toContain("data-done-filters-disclosure")
    expect(filteredTag).toMatch(/\bopen(?:=""|(?=\s|>))/)
    expect(filteredDone).toContain("Đang lọc (1)")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders DisbursementExplainAssist quick-fill chips inside ExplainForm while preserving all native field names (DOS/Give#1200)", async () => {
    state.handler = handler({
      unexplained: [
        { ...tx(PENDING, 500_000, "2026-11-10T02:00:00Z"), disbursements: null, own_out: null, returned: null },
      ],
    })

    const html = await render()
    const pendingCard = card(html, PENDING)
    expect(pendingCard).toContain(`data-disbursement-explain-assist="true"`)
    expect(pendingCard).toContain(`data-id-prefix="tx-${PENDING}"`)
    expect(pendingCard).toContain('data-quick-fill-chip="supplies"')
    expect(pendingCard).toContain('data-quick-fill-chip="beneficiary_aid"')
    expect(pendingCard).toContain('data-quick-fill-chip="logistics"')
    expect(pendingCard).toContain('data-quick-fill-chip="vendor_payment"')
    expect(pendingCard).toContain('name="purpose"')
    expect(pendingCard).toContain('name="category"')
    expect(pendingCard).toContain('name="recipient"')
    expect(pendingCard).toContain('name="evidence"')
    expect(pendingCard).toContain('name="evidence_kind"')
    expect(pendingCard).toContain('name="refund_contribution_id"')
    expect(state.dbServiceCalls).toBe(0)
  })
})

describe("disbursements page: refund GV CopyButton parity (DOS/Give#1285)", () => {
  it("renders screen-only min-h-11 CopyButton with disambiguated Vietnamese name for trimmed non-blank refundCode and omits it when blank or non-refund", async () => {
    const EXP_REFUND_CLEAN = "55515555-5555-4555-8555-555555555501"
    const EXP_REFUND_PADDED = "55525555-5555-4555-8555-555555555502"
    const EXP_REFUND_BLANK = "55535555-5555-4555-8555-555555555503"
    const EXP_EXPENSE = "55545555-5555-4555-8555-555555555504"

    const base = handler({
      explained: [
        {
          ...tx(EXP_REFUND_CLEAN, 150_000, "2026-11-08T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chuyển nhầm #1",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-clean",
            milestone_id: null,
            explained_at: "2026-11-09T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_REFUND_PADDED, 200_000, "2026-11-07T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chuyển nhầm #2",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-padded",
            milestone_id: null,
            explained_at: "2026-11-08T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_REFUND_BLANK, 250_000, "2026-11-06T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chưa có mã",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-blank",
            milestone_id: null,
            explained_at: "2026-11-07T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_EXPENSE, 300_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Mua nhu yếu phẩm",
            category: "goods",
            recipient: "NCC",
            is_refund: false,
            refund_contribution_id: "c-ref-clean",
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
    })

    state.handler = (call) => {
      if (call.target === "contributions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select === "id, reference_code") {
          return {
            data: [
              { id: "c-ref-clean", reference_code: "GVREF0001" },
              { id: "c-ref-padded", reference_code: "  GVREF0002  " },
              { id: "c-ref-blank", reference_code: "   " },
            ],
          }
        }
      }
      return base(call)
    }

    const html = await render()
    expect(state.dbServiceCalls).toBe(0)

    const cleanCard = card(html, EXP_REFUND_CLEAN)
    expect(cleanCard).toContain("Hoàn tiền")
    expect(cleanCard).toContain("GVREF0001")
    const cleanBtn = cleanCard.match(/<button[^>]*type="button"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? ""
    expect(cleanBtn).toContain("min-h-11")
    expect(cleanBtn).toContain("px-3")
    expect(cleanBtn).toContain("text-sm")
    expect(cleanBtn).toContain("print:hidden")
    expect(cleanBtn).toContain("Sao chép")
    expect(cleanBtn).toContain("mã hoàn tiền GVREF0001")

    const paddedCard = card(html, EXP_REFUND_PADDED)
    expect(paddedCard).toContain(">GVREF0002<")
    expect(paddedCard).not.toContain(">  GVREF0002  <")
    const paddedBtn = paddedCard.match(/<button[^>]*type="button"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? ""
    expect(paddedBtn).toContain("min-h-11")
    expect(paddedBtn).toContain("print:hidden")
    expect(paddedBtn).toContain("mã hoàn tiền GVREF0002")
    expect(paddedBtn).not.toContain("mã hoàn tiền   GVREF0002")

    const blankCard = card(html, EXP_REFUND_BLANK)
    expect(blankCard).toContain("Hoàn tiền")
    expect(blankCard).not.toContain("cho lượt")
    expect(blankCard).not.toContain("mã hoàn tiền")

    const expenseCard = card(html, EXP_EXPENSE)
    expect(expenseCard).not.toContain("mã hoàn tiền")
    expect(expenseCard).not.toContain("cho lượt")
  })
})

describe("disbursements page: Give v94E route-scoped A4 @page print CSS & print:hidden controls (DOS/Give#1299)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  function extractPrintCss(html: string): string {
    const match = html.match(/<style[^>]*data-organizer-disbursements-print-css[^>]*>([\s\S]*?)<\/style>/)
    return match?.[1] ?? ""
  }

  it("emits static route-scoped A4 @page print CSS with dark-on-white ink, safe multi-page breaks, and print:hidden forms/filters/actions in populated and empty states", async () => {
    const EXP_REFUND = "55595555-5555-4555-8555-555555555509"
    const base = handler({
      unexplained: [
        { ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
        { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
      ],
      explained: [
        {
          ...tx(EXPLAINED, 500_000, "2026-11-03T02:00:00Z"),
          disbursement: {
            purpose: "Mua sách giáo khoa",
            category: "goods",
            recipient: "Trường A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: MILESTONE_1,
            explained_at: "2026-11-04T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_REFUND, 150_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chuyển nhầm",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-a4",
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
      milestones: [{ id: MILESTONE_1, title: "Đợt 1", target_amount: 5_000_000 }],
    })
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: [{ id: "c-ref-a4", reference_code: "GVA4REF01" }] }
      }
      return base(call)
    }

    const html = await render({ category: "goods" })
    expect(html).toContain("data-organizer-disbursements-root")
    const css = extractPrintCss(html)
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-organizer-disbursements-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain('[data-organizer-disbursements-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("[data-health-strip]")
    expect(css).toContain("[data-pending-item]")
    expect(css).toContain("[data-returned-item]")
    expect(css).toContain("[data-explained-item]")
    expect(css).not.toMatch(/ol\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)

    // Header actions, filter disclosure, active chips, explain/milestone/evidence forms carry print:hidden
    expect(html).toMatch(/<a[^>]*class="[^"]*print:hidden[^"]*"[^>]*href="\/chien-dich\/quy-a\/bao-cao"/)
    expect(html).toMatch(/download="giai-trinh-quy-a\.csv"[^>]*class="[^"]*print:hidden/)
    expect(html).toMatch(/class="[^"]*print:hidden[^"]*"[^>]*data-done-filters-disclosure/)
    expect(html).toMatch(/role="group"[^>]*class="[^"]*print:hidden[^"]*"[^>]*aria-label="Bộ lọc đang áp dụng"/)
    expect(html).toMatch(/<form[^>]*class="[^"]*print:hidden/)
    expect(html).toContain(`data-returned-item="${RETURNED}"`)
    expect(html).toContain(`data-explained-item="${EXPLAINED}"`)

    // Unfiltered render verifies refund CopyButton retains print:hidden
    const unfilteredHtml = await render()
    const refundCard = card(unfilteredHtml, EXP_REFUND)
    expect(refundCard).toContain("print:hidden")
    expect(refundCard).toContain("mã hoàn tiền GVA4REF01")

    // Empty state also emits static A4 print CSS and preserves owner-only isolation
    state.handler = handler()
    const emptyHtml = await render()
    expect(emptyHtml).toContain("data-organizer-disbursements-root")
    expect(extractPrintCss(emptyHtml)).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(emptyHtml).not.toMatch(RAW_PALETTE_CLASS)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("wraps workflow, overdue, filter, option, refund, and milestone badges inside min-w-0 containers while preserving crisp numeric count pills (DOS/Give#1358)", async () => {
    const PENDING_2 = "33333333-3333-4333-8333-333333333334"
    const EXP_REFUND = "55555555-5555-4555-8555-555555555557"
    const link = {
      id: "99999999-9999-4999-8999-999999999901",
      amount: 300_000,
      booked_at: "2026-11-05T02:00:00Z",
      booked_date_only: false,
      return_bank_fee: null,
    }
    const base = handler({
      unexplained: [
        { ...tx(PENDING, 100_000, "2020-01-01T02:00:00Z"), disbursements: null, own_out: null, returned: null },
        { ...tx(PENDING_2, 200_000, "2020-01-02T02:00:00Z"), disbursements: null, own_out: null, returned: null },
        { ...tx(RETURNED, 300_000, "2026-11-02T02:00:00Z"), disbursements: null, own_out: null, returned: link },
      ],
      explained: [
        {
          ...tx(EXPLAINED, 500_000, "2026-11-03T02:00:00Z"),
          disbursement: {
            purpose: "Mua sách giáo khoa",
            category: "goods",
            recipient: "Trường A",
            is_refund: false,
            refund_contribution_id: null,
            milestone_id: MILESTONE_1,
            explained_at: "2026-11-04T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
        {
          ...tx(EXP_REFUND, 150_000, "2026-11-05T02:00:00Z"),
          disbursement: {
            purpose: "Hoàn tiền chuyển nhầm",
            category: "refund",
            recipient: null,
            is_refund: true,
            refund_contribution_id: "c-ref-wrap",
            milestone_id: null,
            explained_at: "2026-11-06T02:00:00Z",
            evidence: [],
          },
          returned: null,
        },
      ],
      milestones: [{ id: MILESTONE_1, title: "Đợt 1 xây điểm trường vùng cao", target_amount: 5_000_000 }],
    })
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: [
            {
              id: "c-ref-wrap",
              kind: "donation",
              reference_code: "GVREFWRAP",
              status: "received",
              intended_amount: 150_000,
              received_amount: 150_000,
              public_name: "Anh Nam",
              is_anonymous: false,
              created_at: "2026-11-01T00:00:00Z",
              user_id: OTHER_USER,
              email: null,
            },
          ],
        }
      }
      return base(call)
    }

    const html = await render({ category: "goods" })
    const doc = new Window().document
    doc.body.innerHTML = html

    for (const headingId of ["pending-heading", "returned-heading", "done-heading"]) {
      const h2 = doc.querySelector(`#${headingId}`)
      expect(h2?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))
      const pill = h2?.querySelector("span.rounded.font-semibold")
      expect(pill).not.toBeNull()
      expect(pill!.className.split(/\s+/)).toContain("whitespace-nowrap")
    }

    const assertWrapped = (
      el: { className: string; parentElement?: { className: string } | null } | undefined | null
    ) => {
      expect(el).toBeDefined()
      expect(el).not.toBeNull()
      const classes = el!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
    }

    assertWrapped(doc.querySelector("[data-disbursement-next-step] span.rounded.font-semibold"))
    for (const substr of [
      "Ưu tiên · Quá hạn",
      "Quá hạn >",
      "Đang lọc (1)",
      "1 mốc",
      "1 lượt hoàn tiền",
      "Mốc: Đợt 1 xây điểm trường vùng cao",
    ]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find((el) =>
        el.textContent?.includes(substr)
      )
      assertWrapped(badge)
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    const unfilteredDoc = new Window().document
    unfilteredDoc.body.innerHTML = await render()
    const refundBadge = Array.from(unfilteredDoc.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Hoàn tiền"
    )
    assertWrapped(refundBadge)
  })
})

describe("disbursements page: Give v128D 'In / Lưu PDF' print button (DOS/Give#1691)", () => {
  it("mounts PrintDisbursementsButton in PageHeader actions alongside Decree 93 and CSV export across populated/empty and public/draft states", async () => {
    const cases: Array<{ label: string; status: string; empty: boolean }> = [
      { label: "public populated", status: "live", empty: false },
      { label: "public empty", status: "live", empty: true },
      { label: "draft empty", status: "draft", empty: true },
    ]

    for (const c of cases) {
      state.handler = handler({
        campaignRow: { ...campaign, status: c.status },
        unexplained: c.empty
          ? []
          : [{ ...tx(PENDING, 100_000, "2026-11-01T02:00:00Z"), disbursements: null, own_out: null, returned: null }],
        explained: c.empty
          ? []
          : [
              {
                ...tx(EXPLAINED, 500_000, "2026-11-03T02:00:00Z"),
                disbursement: {
                  purpose: "Mua sách",
                  category: "goods",
                  recipient: null,
                  is_refund: false,
                  refund_contribution_id: null,
                  milestone_id: null,
                  explained_at: "2026-11-04T02:00:00Z",
                  evidence: [],
                },
                returned: null,
              },
            ],
      })

      const html = await render()
      const doc = new Window().document
      doc.body.innerHTML = html
      const header = doc.querySelector("[data-organizer-disbursements-root] > header")
      expect(header, c.label).not.toBeNull()

      const printBtn = header?.querySelector("button[data-print-disbursements-button]")
      expect(printBtn, c.label).not.toBeNull()
      expect(printBtn?.getAttribute("type")).toBe("button")
      expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF bảng giải trình khoản chi")
      expect(printBtn?.className).toContain("btn-secondary")
      expect(printBtn?.className).toContain("min-h-11")
      expect(printBtn?.className).toContain("print:hidden")
      expect(printBtn?.className).toContain("[&_svg]:shrink-0")
      expect(printBtn?.textContent).toBe("In / Lưu PDF")
      expect(printBtn?.textContent).not.toContain("\u2014")
      expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")

      const actionsContainer = printBtn?.parentElement
      expect(actionsContainer, c.label).not.toBeNull()
      const csvLink = actionsContainer?.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export"]`)
      expect(csvLink, c.label).not.toBeNull()

      const decree93Link = actionsContainer?.querySelector('a[href="/chien-dich/quy-a/bao-cao"]')
      if (c.status === "live") {
        expect(decree93Link, c.label).not.toBeNull()
      } else {
        expect(decree93Link, c.label).toBeNull()
      }
      expect(state.dbServiceCalls).toBe(0)
    }
  })

  it("renders a print-only active-filters summary when Smart Gap Filters are active so filtered PDFs are labeled", async () => {
    state.handler = handler({
      milestones: [
        {
          id: MILESTONE_1,
          campaign_id: CAMPAIGN,
          title: "Mốc xây phòng",
          description: null,
          target_amount: 2_000_000,
          unlock_note: null,
          sort_order: 1,
        },
      ],
    })

    const filteredHtml = await render({
      kind: "expense",
      category: "goods",
      milestone: MILESTONE_1,
      missing: "evidence",
    })
    const filteredDoc = new Window().document
    filteredDoc.body.innerHTML = filteredHtml
    const printSummary = filteredDoc.querySelector("p[data-print-active-filters]")
    expect(printSummary).not.toBeNull()
    expect(printSummary?.className).toContain("hidden")
    expect(printSummary?.className).toContain("print:block")
    expect(printSummary?.textContent).toBe(
      "Đang lọc (4): Loại: Khoản chi · Danh mục: Mua hàng, vật phẩm · Mốc: Mốc xây phòng · Thiếu ảnh chứng từ"
    )
    expect(printSummary?.textContent).not.toContain("\u2014")

    const unfilteredHtml = await render()
    const unfilteredDoc = new Window().document
    unfilteredDoc.body.innerHTML = unfilteredHtml
    expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

    // Stale/unknown milestone filter falls back to the same visible chip label with no trailing colon
    const staleMilestoneHtml = await render({ milestone: "99999999-9999-4999-8999-999999999999" })
    const staleMilestoneDoc = new Window().document
    staleMilestoneDoc.body.innerHTML = staleMilestoneHtml
    const staleSummary = staleMilestoneDoc.querySelector("p[data-print-active-filters]")
    expect(staleSummary?.textContent).toBe("Đang lọc (1): Mốc: Mốc đã chọn")
    expect(staleSummary?.textContent?.endsWith(":")).toBe(false)
  })
})
