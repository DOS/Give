// @vitest-environment happy-dom
/**
 * Covers `/admin/refunds/[id]` RSC (`AdminCampaignRefundsPage`, DOS/Give#203 &
 * DOS/Give#1130):
 * - Enforces `FINANCE_ROLES` RBAC (`notFound()` for non-finance/non-admin)
 * - Rejects non-UUID campaign ids with `notFound()`
 * - Passes `session.user` to `listRefundable` to preserve the 4-eyes own guard
 * - Renders `RefundsIntro` with `<InfoTip>` policy disclosure
 * - Collapses irreversible `recordStaffRefund` form inside a named `<details>`
 *   group (`group/refund`, `motion-reduce:transition-none`) while keeping the
 *   zero-option info callout and returned-transfer section visible
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import type { OutgoingTransaction, RefundableContribution } from "@/lib/statement"

const FINANCE_USER = { id: "11111111-1111-4111-8111-111111111111", email: "finance@give.vn", name: "Tài chính" }
const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

const NOT_FOUND = Symbol("notFound")

const state = vi.hoisted(() => ({
  isFinance: true,
  campaign: {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "quy-hoan-tien",
    title: "Quỹ Hoàn Tiền Minh Bạch",
    status: "live",
  } as { id: string; slug: string; title: string; status: string } | null,
  pending: [] as OutgoingTransaction[],
  returned: [] as OutgoingTransaction[],
  refundable: [] as RefundableContribution[],
}))

const isStaffMock = vi.hoisted(() => vi.fn(async () => state.isFinance))
const listRefundableMock = vi.hoisted(() => vi.fn(async () => state.refundable))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw NOT_FOUND
  },
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: FINANCE_USER, accessToken: "finance-jwt" })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => ({})),
}))
vi.mock("@/lib/campaigns", async (original) => ({
  ...(await original<typeof import("@/lib/campaigns")>()),
  isStaff: isStaffMock,
  getCampaignById: vi.fn(async () => state.campaign),
}))
vi.mock("@/lib/statement", async (original) => ({
  ...(await original<typeof import("@/lib/statement")>()),
  listUnexplainedOutgoing: vi.fn(async () => ({ pending: state.pending, returned: state.returned })),
  listRefundable: listRefundableMock,
}))
vi.mock("./actions", () => ({
  recordStaffRefund: vi.fn(async () => null),
}))

const { default: AdminCampaignRefundsPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function outgoingTx(overrides: Partial<OutgoingTransaction> = {}): OutgoingTransaction {
  return {
    id: "tx-pending-1",
    campaign_id: CAMPAIGN_ID,
    booked_at: "2026-12-01T08:00:00.000Z",
    booked_date_only: false,
    amount: 500_000,
    asset: "VND",
    description: "HOAN TIEN UNG HO",
    counterparty_name: "NGUYEN VAN A",
    counterparty_account_masked: "****1234",
    ...overrides,
  }
}

function refundableContribution(overrides: Partial<RefundableContribution> = {}): RefundableContribution {
  return {
    id: "contrib-1",
    kind: "donation",
    reference_code: "GV-123456",
    public_name: "Nguyễn Văn A",
    is_anonymous: false,
    received_amount: 1_000_000,
    refundable_amount: 1_000_000,
    ...overrides,
  }
}

async function renderPage(id = CAMPAIGN_ID) {
  const el = await AdminCampaignRefundsPage({ params: Promise.resolve({ id }) })
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.isFinance = true
  state.campaign = {
    id: CAMPAIGN_ID,
    slug: "quy-hoan-tien",
    title: "Quỹ Hoàn Tiền Minh Bạch",
    status: "live",
  }
  state.pending = []
  state.returned = []
  state.refundable = []
  isStaffMock.mockClear()
  listRefundableMock.mockClear()
})

describe("AdminCampaignRefundsPage (/admin/refunds/[id], DOS/Give#203 & #1130)", () => {
  it("sets noindex metadata and enforces FINANCE_ROLES + UUID validation", async () => {
    expect(metadata.robots).toEqual({ index: false })

    state.isFinance = false
    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(isStaffMock).toHaveBeenCalledWith(expect.anything(), FINANCE_ROLES)

    state.isFinance = true
    await expect(renderPage("not-a-uuid")).rejects.toBe(NOT_FOUND)
  })

  it("renders RefundsIntro InfoTip, collapses recordStaffRefund inside named <details>, and keeps 4-eyes + zero-option callout", async () => {
    state.pending = [
      outgoingTx({ id: "tx-matchable", amount: 500_000 }),
      outgoingTx({ id: "tx-too-large", amount: 5_000_000, counterparty_name: "NGUYEN VAN B" }),
    ]
    state.returned = [outgoingTx({ id: "tx-returned", amount: 200_000, counterparty_name: "NGAN HANG TRA LAI" })]
    state.refundable = [refundableContribution()]

    const { html, doc } = await renderPage()

    // 4-eyes own-contribution exclusion receives session.user
    expect(listRefundableMock).toHaveBeenCalledWith(expect.anything(), CAMPAIGN_ID, FINANCE_USER)

    // RefundsIntro InfoTip disclosure
    const infoTrigger = doc.querySelector('button[popovertarget="admin-refunds-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định ghi khoản hoàn tiền và nguyên tắc bốn mắt")
    expect(doc.querySelector("#admin-refunds-rules-info")?.textContent).toContain(
      "Bạn không ghi được khoản hoàn cho lượt ủng hộ của chính mình."
    )

    // Matchable transfer gets collapsed named <details> with required inputs
    const refundDetails = doc.querySelectorAll('details[data-refund-action="record"]')
    expect(refundDetails).toHaveLength(1)
    expect(refundDetails[0]?.hasAttribute("open")).toBe(false)
    expect(refundDetails[0]?.getAttribute("class")).toContain("group/refund")
    expect(refundDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(refundDetails[0]?.querySelector('select[name="refund_contribution_id"][required]')).not.toBeNull()
    expect(refundDetails[0]?.querySelector('textarea[name="purpose"][required]')).not.toBeNull()
    expect(refundDetails[0]?.querySelector('select[name="evidence_kind"]')).not.toBeNull()

    // Unmatchable transfer shows info callout without form
    expect(html).toContain("Không có lượt ủng hộ nào của chiến dịch còn hoàn được từ")
    expect(doc.querySelector("#tx-tx-too-large-refund")).toBeNull()

    // Returned transfer section rendered separately without form
    expect(doc.querySelector('section[aria-labelledby="returned"]')?.textContent).toContain("NGAN HANG TRA LAI")
  })

  it("emits static route-scoped A4 @page print CSS, hides back link/statement link/refund forms, keeps status & 4-eyes intact across populated and empty states (Give v97E, DOS/Give#1327)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    state.pending = [
      outgoingTx({ id: "tx-matchable", amount: 500_000 }),
      outgoingTx({ id: "tx-unmatchable", amount: 5_000_000 }),
    ]
    state.returned = [outgoingTx({ id: "tx-returned", amount: 200_000 })]
    state.refundable = [refundableContribution()]

    const { html, doc } = await renderPage()

    // 4-eyes guard preserved
    expect(isStaffMock).toHaveBeenCalledWith(expect.anything(), FINANCE_ROLES)
    expect(listRefundableMock).toHaveBeenCalledWith(expect.anything(), CAMPAIGN_ID, FINANCE_USER)

    const root = doc.querySelector("[data-admin-refund-dossier-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-refund-dossier-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-refund-dossier-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-refund-dossier-root]) > div:not(:has([data-admin-refund-dossier-root]))"
    )
    expect(css).toContain('[data-admin-refund-dossier-root] > a[href="/admin/refunds"]')
    expect(css).toContain('[data-admin-refund-dossier-root] [data-refund-action="record"]')
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("[data-admin-refund-dossier-root] ul > li")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)

    // Back link, public statement link, and record-refund disclosure wrapper carry print:hidden
    expect(doc.querySelector('a[href="/admin/refunds"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href="/chien-dich/quy-hoan-tien/sao-ke"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    const refundDetails = doc.querySelector('details[data-refund-action="record"]')
    expect(refundDetails?.parentElement?.getAttribute("class")).toContain("print:hidden")

    // Empty pending state still wraps in [data-admin-refund-dossier-root] and emits static A4 @page CSS
    state.pending = []
    state.returned = []
    state.refundable = []
    const empty = await renderPage()
    expect(empty.doc.querySelector("[data-admin-refund-dossier-root]")).not.toBeNull()
    expect(empty.doc.querySelector("style[data-admin-refund-dossier-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    for (const rendered of [html, empty.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
