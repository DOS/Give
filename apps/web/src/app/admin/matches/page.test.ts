// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AdminSponsorMatchRow } from "@/lib/admin-matches-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const OTHER_ORGANIZER = "22222222-2222-4222-8222-222222222222"
const CAMP_1 = "33333333-3333-4333-8333-333333333333"
const CAMP_2 = "44444444-4444-4444-8444-444444444444"
const CAMP_3 = "55555555-5555-4555-8555-555555555555"
const TX_1 = "66666666-6666-4666-8666-666666666666"
const TX_2 = "77777777-7777-4777-8777-777777777777"

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  redirectTo: null as string | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw NOT_FOUND
  },
  redirect: (url: string) => {
    state.redirectTo = url
    throw REDIRECT
  },
  usePathname: () => "/admin/matches",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async (nextPath: string) => {
    if (!state.session) {
      state.redirectTo = `/auth/login?return_path=${encodeURIComponent(nextPath)}`
      throw REDIRECT
    }
    return state.session
  }),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called in /admin/matches page loader")
  },
}))

const { default: AdminMatchesPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function matchRow(overrides: Partial<AdminSponsorMatchRow> = {}): AdminSponsorMatchRow {
  return {
    id: "m-1",
    campaign_id: CAMP_1,
    campaign_slug: "hoc-bong-vung-cao",
    campaign_title: "Học bổng vùng cao",
    campaign_status: "live",
    campaign_organizer_id: OTHER_ORGANIZER,
    sponsor_name: "Công ty Ánh Dương",
    sponsor_tagline: "Nhân đôi yêu thương",
    sponsor_website_url: "https://anhduong.example.vn",
    sponsor_logo_url: null,
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    starts_at: "2026-12-01T00:00:00.000Z",
    ends_at: "2026-12-31T16:59:59.000Z",
    status: "closed_pending_transfer",
    eligible_community_vnd: 40_000_000,
    matched_commitment_vnd: 40_000_000,
    remaining_cap_vnd: 10_000_000,
    settlement_bank_transaction_id: null,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    reconciliation_note: null,
    fulfilled_at: null,
    settlement_booked_at: null,
    created_at: "2026-12-01T01:00:00.000Z",
    updated_at: "2026-12-07T01:00:00.000Z",
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminMatchesPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el).replace(/\u00a0/g, " ")
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => undefined
})

describe("AdminMatchesPage (/admin/matches, DOS/Give#491)", () => {
  it("exports noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata).toEqual({
      title: "Tài trợ đối ứng",
      robots: { index: false, follow: false },
    })
    state.session = null

    await expect(renderPage({ status: "closed_pending_transfer", q: "Ánh Dương" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/matches?status=closed_pending_transfer&q=%C3%81nh+D%C6%B0%C6%A1ng")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-finance callers BEFORE querying matches, campaigns, or bank transactions", async () => {
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)
    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects on PGRST301/PGRST303 and rethrows other DB errors to error.tsx", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    await expect(renderPage({ status: "active" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/matches?status=active")}`)

    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { error: { code: "PGRST303", message: "JWT expired" } }
      }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/matches")}`)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI strip, reconcile candidates with over-cap note, four-eyes guard, and fulfilled read-only audit panel", async () => {
    const pendingMatch = matchRow({
      id: "m-pending",
      campaign_id: CAMP_1,
      status: "closed_pending_transfer",
      match_cap_vnd: 50_000_000,
      matched_commitment_vnd: 40_000_000,
    })
    const ownMatch = matchRow({
      id: "m-own",
      campaign_id: CAMP_2,
      campaign_slug: "chien-dich-cua-toi",
      campaign_title: "Chiến dịch của nhân sự tài chính",
      campaign_organizer_id: FINANCE_ID,
      sponsor_name: "Công ty Tự Sở Hữu",
      sponsor_website_url: "https://127.0.0.1/unsafe",
      status: "active",
      match_cap_vnd: 20_000_000,
      matched_commitment_vnd: 5_000_000,
    })
    const fulfilledMatch = matchRow({
      id: "m-fulfilled",
      campaign_id: CAMP_3,
      campaign_slug: "ao-am-ban-cao",
      campaign_title: "Áo ấm bản cao",
      sponsor_name: "Ngân hàng Xanh",
      status: "fulfilled",
      match_cap_vnd: 30_000_000,
      matched_commitment_vnd: 30_000_000,
      remaining_cap_vnd: 0,
      settlement_bank_transaction_id: TX_1,
      verified_amount_vnd: 30_000_000,
      eligible_at_fulfillment_vnd: 35_000_000,
      fulfilled_at: "2026-12-08T10:00:00.000Z",
      settlement_booked_at: "2026-12-08T09:00:00.000Z",
      reconciliation_note: "Đã đối soát sao kê Vietcombank",
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { data: [pendingMatch, ownMatch, fulfilledMatch] }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            {
              id: CAMP_1,
              slug: "hoc-bong-vung-cao",
              title: "Học bổng vùng cao",
              status: "live",
              organizer_id: OTHER_ORGANIZER,
            },
            {
              id: CAMP_2,
              slug: "chien-dich-cua-toi",
              title: "Chiến dịch của nhân sự tài chính",
              status: "live",
              organizer_id: FINANCE_ID,
            },
          ],
        }
      }
      if (call.target === "bank_transactions") {
        return {
          data: [
            {
              id: TX_2,
              campaign_id: CAMP_1,
              provider_tx_id: "FT20261209",
              amount: 60_000_000, // exceeds 50M cap -> tagged [Vượt hạn mức cam kết]
              asset: "VND",
              booked_at: "2026-12-09T02:00:00.000Z",
              booked_date_only: false,
              description: "Tai tro doi ung",
              counterparty_name: "CONG TY ANH DUONG",
              counterparty_account_masked: "***999",
            },
          ],
        }
      }
      return undefined
    }

    const { doc, html } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["finance-jwt"])

    // Native CSV download anchor
    const exportLink = doc.querySelector('a[href="/admin/matches/export"]')
    expect(exportLink?.getAttribute("download")).toBe("give-tai-tro-doi-ung.csv")

    // Cards list (priority order: pending -> active own -> fulfilled)
    const cards = Array.from(doc.querySelectorAll('section[aria-labelledby="matches-list"] ul > li'))
    expect(cards).toHaveLength(3)

    // 1) Pending transfer card has reconcile select with over-cap warning label
    expect(cards[0]?.textContent).toContain("Công ty Ánh Dương")
    expect(cards[0]?.textContent).toContain("Đối soát chuyển khoản ngân hàng từ nhà tài trợ")
    expect(cards[0]?.textContent).toContain("[Vượt hạn mức cam kết]")
    expect(cards[0]?.querySelector('select[name="bank_transaction_id"] option[value="' + TX_2 + '"]')).not.toBeNull()

    // 2) Self-owned campaign card shows four-eyes callout, ZERO forms, and omits unsafe external website link
    expect(cards[1]?.textContent).toContain(
      "Bạn là người tổ chức chiến dịch này — cần nhân sự tài chính khác thao tác/đối soát."
    )
    expect(cards[1]?.querySelectorAll("form")).toHaveLength(0)
    expect(cards[1]?.querySelector('a[href="https://127.0.0.1/unsafe"]')).toBeNull()

    // 3) Fulfilled card renders read-only audit panel & public statement link, ZERO forms
    expect(cards[2]?.textContent).toContain("Hồ sơ đối soát sao kê ngân hàng (chỉ đọc)")
    expect(cards[2]?.textContent).toContain("Đã đối soát sao kê Vietcombank")
    expect(cards[2]?.querySelector('a[href="/chien-dich/ao-am-ban-cao/sao-ke"]')).not.toBeNull()
    expect(cards[2]?.querySelectorAll("form")).toHaveLength(0)

    // KPI totals present
    expect(html).toContain("70.000.000 ₫") // openCommittedCapVnd: 50M + 20M
    expect(html).toContain("45.000.000 ₫") // openAccruedCommitmentVnd: 40M + 5M
    expect(html).toContain("30.000.000 ₫") // totalVerifiedVnd

    // DOS/Give#677: Progress primitive, normalized disclosure summary, tabular figures & zero rounded-full/transition-[width]
    const pendingBar = cards[0]?.querySelector('[data-slot="progress"][role="progressbar"]')
    expect(pendingBar).not.toBeNull()
    expect(pendingBar?.getAttribute("aria-label")).toBe("Tiến độ đối ứng của Công ty Ánh Dương")
    expect(pendingBar?.getAttribute("aria-valuenow")).toBe("80")
    expect(pendingBar?.getAttribute("aria-valuemin")).toBe("0")
    expect(pendingBar?.getAttribute("aria-valuemax")).toBe("100")
    expect(pendingBar?.className).toContain("rounded")
    expect(pendingBar?.className).not.toContain("rounded-full")
    const pendingIndicator = pendingBar?.querySelector('[data-slot="progress-indicator"]')
    expect(pendingIndicator?.className).toContain("motion-reduce:transition-none")
    expect(pendingIndicator?.className).not.toContain("rounded-full")

    const editSummary = cards[0]?.querySelector("details > summary")
    expect(editSummary).not.toBeNull()
    expect(editSummary?.className).toContain("min-h-11")
    expect(editSummary?.className).toContain("focus-visible:outline-2")
    expect(editSummary?.className).toContain("focus-visible:outline-primary")
    expect(editSummary?.className).toContain("motion-reduce:transition-none")

    // v80B: InfoTip disclosures + named collapsed <details> for create, filters, status, edit, and reconcile
    expect(doc.querySelector("#admin-matches-rules-info")).not.toBeNull()
    expect(doc.querySelector("#admin-matches-create-info")).not.toBeNull()

    const createDetails = doc.querySelector('details[data-match-action="create"]')
    expect(createDetails?.hasAttribute("open")).toBe(false)
    expect(createDetails?.getAttribute("class")).toContain("group/create-match")
    expect(createDetails?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )

    const filtersDetails = doc.querySelector("details[data-matches-filters]")
    expect(filtersDetails?.hasAttribute("open")).toBe(false)
    expect(filtersDetails?.getAttribute("class")).toContain("group/filters")

    for (const [action, group] of [
      ["status", "group/status-match"],
      ["edit", "group/edit-match"],
      ["reconcile", "group/reconcile-match"],
    ] as const) {
      const details = cards[0]?.querySelector(`details[data-match-action="${action}"]`)
      expect(details).not.toBeNull()
      expect(details?.hasAttribute("open")).toBe(false)
      expect(details?.getAttribute("class")).toContain(group)
      expect(details?.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    }
    expect(cards[1]?.querySelectorAll("details")).toHaveLength(0)

    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("transition-[width]")
  })

  it("separates exhausted active and unreconciled fulfilled badges and KPI counts on /admin/matches (DOS/Give#956)", async () => {
    const exhaustedActive = matchRow({
      id: "m-exhausted",
      campaign_id: CAMP_1,
      status: "active",
      match_cap_vnd: 50_000_000,
      matched_commitment_vnd: 50_000_000,
      remaining_cap_vnd: 0,
      updated_at: "2026-12-09T01:00:00.000Z",
    })
    const reconciledFulfilled = matchRow({
      id: "m-settled",
      campaign_id: CAMP_2,
      campaign_slug: "ao-am-ban-cao",
      campaign_title: "Áo ấm bản cao",
      sponsor_name: "Ngân hàng Xanh",
      status: "fulfilled",
      match_cap_vnd: 30_000_000,
      matched_commitment_vnd: 30_000_000,
      remaining_cap_vnd: 0,
      settlement_bank_transaction_id: TX_1,
      verified_amount_vnd: 30_000_000,
      fulfilled_at: "2026-12-08T10:00:00.000Z",
      settlement_booked_at: "2026-12-08T09:00:00.000Z",
      updated_at: "2026-12-08T10:00:00.000Z",
    })
    const unreconciledFulfilled = matchRow({
      id: "m-unreconciled",
      campaign_id: CAMP_3,
      campaign_slug: "nuoc-sach-vung-cao",
      campaign_title: "Nước sạch vùng cao",
      sponsor_name: "Tập đoàn Sao Mai",
      status: "fulfilled",
      match_cap_vnd: 25_000_000,
      matched_commitment_vnd: 25_000_000,
      remaining_cap_vnd: 0,
      settlement_bank_transaction_id: null,
      verified_amount_vnd: null,
      fulfilled_at: "2026-12-09T10:00:00.000Z",
      settlement_booked_at: null,
      updated_at: "2026-12-09T10:00:00.000Z",
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { data: [reconciledFulfilled, exhaustedActive, unreconciledFulfilled] }
      }
      if (call.target === "campaigns") return { data: [] }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }

    const { doc, html } = await renderPage()

    // KPI card 4 ("Đã đối soát sao kê") strictly counts only reconciledSettled (1), surfacing "1 chờ đối soát"
    const kpiCards = Array.from(doc.querySelectorAll('section[aria-label="Tổng quan tài trợ đối ứng 1:1"] dl > div'))
    expect(kpiCards[0]?.textContent).toContain("1 đã chạm trần")
    expect(kpiCards[3]?.querySelector("dd")?.textContent?.trim()).toBe("1")
    expect(kpiCards[3]?.textContent).toContain("30.000.000 ₫")
    expect(kpiCards[3]?.textContent).toContain("1 chờ đối soát")

    // Priority order places unreconciled fulfilled anomaly first, then exhausted active, then reconciled fulfilled
    const cards = Array.from(doc.querySelectorAll('section[aria-labelledby="matches-list"] ul > li'))
    expect(cards).toHaveLength(3)
    expect(cards[0]?.querySelector("[data-admin-match-status-badge]")?.textContent).toBe("Chờ đối soát")
    expect(cards[0]?.querySelector("[data-admin-match-unreconciled-callout]")).not.toBeNull()
    expect(cards[1]?.querySelector("[data-admin-match-status-badge]")?.textContent).toBe("Đã chạm trần đối ứng")
    expect(cards[1]?.querySelector('button[name="status"][value="closed_pending_transfer"]')).not.toBeNull()
    expect(cards[2]?.querySelector("[data-admin-match-status-badge]")?.textContent).toBe("Đã đối soát sao kê")
    expect(cards[2]?.querySelector("[data-admin-match-unreconciled-callout]")).toBeNull()

    // Status filter pill for fulfilled clearly separates bank-verified settled count from unreconciled anomaly count
    expect(html).toContain("Đã đối soát sao kê (1 + 1 chờ đối soát)")
  })

  it("keeps SponsorMatchCard.tsx free of rounded-full pills and layout transition-[width] (DOS/Give#677)", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "SponsorMatchCard.tsx"), "utf8")
    expect(src).not.toMatch(/\brounded-full\b/)
    expect(src).not.toContain("transition-[width]")
    expect(src).toContain('from "@/components/ui/Progress"')
  })

  it("emits static route-scoped A4 @page print CSS, hides create/filter/mutation chrome, and preserves four-eyes & zero raw palette (Give v98E, DOS/Give#1338)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const pendingMatch = matchRow({ id: "m-pending", campaign_id: CAMP_1, status: "closed_pending_transfer" })
    const ownMatch = matchRow({
      id: "m-own",
      campaign_id: CAMP_2,
      campaign_organizer_id: FINANCE_ID,
      status: "active",
    })
    const fulfilledMatch = matchRow({
      id: "m-fulfilled",
      campaign_id: CAMP_3,
      campaign_slug: "ao-am-ban-cao",
      status: "fulfilled",
      settlement_bank_transaction_id: TX_1,
      verified_amount_vnd: 30_000_000,
    })

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { data: [pendingMatch, ownMatch, fulfilledMatch] }
      }
      if (call.target === "campaigns") return { data: [] }
      if (call.target === "bank_transactions") return { data: [] }
      return undefined
    }

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-matches-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-matches-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-matches-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-matches-root]) > div:not(:has([data-admin-matches-root]))")
    expect(css).toContain('[data-admin-matches-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive header links, create section, filter section, fulfilled statement link, and card mutations carry print:hidden
    expect(doc.querySelector('a[href="/admin/unmatched"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/matches/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('section[aria-labelledby="create-match"]')?.parentElement?.getAttribute("class")
    ).toContain("print:hidden")
    expect(
      doc.querySelector('section[aria-label="Bộ lọc và tìm kiếm đợt tài trợ đối ứng"]')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('a[href="/chien-dich/ao-am-ban-cao/sao-ke"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('details[data-match-action="status"]')?.parentElement?.getAttribute("class")).toContain(
      "print:hidden"
    )

    // Four-eyes own card still renders its warning callout without forms
    const cards = Array.from(doc.querySelectorAll('section[aria-labelledby="matches-list"] ul > li'))
    expect(cards[1]?.textContent).toContain("Bạn là người tổ chức chiến dịch này")
    expect(cards[1]?.querySelectorAll("form")).toHaveLength(0)

    // Empty filtered state still emits root marker, static CSS, and print:hidden clear-filters link
    const emptyFiltered = await renderPage({ q: "khong-ton-tai-xyz" })
    expect(emptyFiltered.doc.querySelector("[data-admin-matches-root]")).not.toBeNull()
    expect(emptyFiltered.doc.querySelector("style[data-admin-matches-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    expect(
      emptyFiltered.doc
        .querySelector('section[aria-labelledby="matches-list"] a[href="/admin/matches"]')
        ?.getAttribute("class")
    ).toContain("print:hidden")

    for (const rendered of [html, emptyFiltered.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
