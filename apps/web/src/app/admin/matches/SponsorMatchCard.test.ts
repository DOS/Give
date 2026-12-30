// @vitest-environment happy-dom
import { createElement } from "react"
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import {
  buildAdminSponsorMatchWorkbenchItem,
  type AdminSponsorMatchRow,
  type ReconcilableBankTransaction,
} from "@/lib/admin-matches-workbench"

vi.mock("./actions", () => ({
  upsertSponsorMatch: vi.fn(),
  updateSponsorMatchStatus: vi.fn(),
  reconcileSponsorMatch: vi.fn(),
}))

const { SponsorMatchCard } = await import("./SponsorMatchCard")
const parser = new new Window().DOMParser()

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const OTHER_ORGANIZER = "22222222-2222-4222-8222-222222222222"
const CAMP_1 = "33333333-3333-4333-8333-333333333333"
const TX_1 = "66666666-6666-4666-8666-666666666666"

function makeRow(overrides: Partial<AdminSponsorMatchRow> = {}): AdminSponsorMatchRow {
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
    ends_at: "2099-12-31T16:59:59.000Z",
    status: "active",
    eligible_community_vnd: 20_000_000,
    matched_commitment_vnd: 20_000_000,
    remaining_cap_vnd: 30_000_000,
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

const SAMPLE_CANDIDATE: ReconcilableBankTransaction = {
  id: TX_1,
  campaign_id: CAMP_1,
  provider_tx_id: "FT20261209",
  amount: 50_000_000,
  asset: "VND",
  booked_at: "2026-12-09T02:00:00.000Z",
  booked_date_only: false,
  description: "Tai tro doi ung",
  counterparty_name: "CONG TY ANH DUONG",
  counterparty_account_masked: "***999",
}

function renderCard(
  rowOverrides: Partial<AdminSponsorMatchRow> = {},
  {
    selfId = FINANCE_ID,
    candidates = [SAMPLE_CANDIDATE],
    now,
  }: {
    selfId?: string
    candidates?: readonly ReconcilableBankTransaction[]
    now?: Date | number | string
  } = {}
) {
  const item = buildAdminSponsorMatchWorkbenchItem(makeRow(rowOverrides), selfId, candidates, now)
  const html = renderToStaticMarkup(createElement(SponsorMatchCard, { item })).replace(/\u00a0/g, " ")
  return { html, doc: parser.parseFromString(html, "text/html") }
}

describe("admin SponsorMatchCard (DOS/Give#956)", () => {
  it("renders Đang đối ứng (brand) for open active rounds with remaining_cap_vnd > 0", () => {
    const { doc, html } = renderCard({
      status: "active",
      remaining_cap_vnd: 30_000_000,
    })

    const badge = doc.querySelector("[data-admin-match-status-badge]")
    expect(badge?.textContent).toBe("Đang đối ứng")
    expect(badge?.className).toContain("bg-primary-soft")
    expect(badge?.className).toContain("text-primary")
    expect(badge?.className).not.toContain("border-border")
    expect(html).toContain("30.000.000 ₫")
  })

  it("renders Đã chạm trần đối ứng (neutral + border-border) for exhausted active rounds while keeping all transitions and reconcile form", () => {
    const { doc, html } = renderCard({
      status: "active",
      matched_commitment_vnd: 50_000_000,
      remaining_cap_vnd: 0,
    })

    const badge = doc.querySelector("[data-admin-match-status-badge]")
    expect(badge?.textContent).toBe("Đã chạm trần đối ứng")
    expect(badge?.className).toContain("bg-surface")
    expect(badge?.className).toContain("text-muted")
    expect(badge?.className).toContain("border-border")

    // Transition controls remain intact
    const transitionButtons = Array.from(doc.querySelectorAll('button[name="status"]')).map((b) => ({
      value: b.getAttribute("value"),
      label: b.textContent?.trim(),
    }))
    expect(transitionButtons).toEqual([
      { value: "paused", label: "Tạm dừng" },
      { value: "closed_pending_transfer", label: "Chốt đợt chờ chuyển khoản" },
      { value: "cancelled", label: "Hủy đợt" },
    ])

    // Reconcile form & remaining 0 ₫ remain intact inside named collapsed disclosures (v80B)
    expect(html).toContain("Đối soát chuyển khoản ngân hàng từ nhà tài trợ")
    expect(html).toContain("0 ₫")
    for (const [action, group] of [
      ["status", "group/status-match"],
      ["edit", "group/edit-match"],
      ["reconcile", "group/reconcile-match"],
    ] as const) {
      const details = doc.querySelector(`details[data-match-action="${action}"]`)
      expect(details).not.toBeNull()
      expect(details?.hasAttribute("open")).toBe(false)
      expect(details?.getAttribute("class")).toContain(group)
      expect(details?.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    }
    expect(doc.querySelectorAll('input[type="hidden"][name="campaign_slug"]')).toHaveLength(3)
  })

  it("preserves four-eyes guard on exhausted active rounds owned by the viewing finance staff", () => {
    const { doc, html } = renderCard({
      status: "active",
      campaign_organizer_id: FINANCE_ID,
      matched_commitment_vnd: 50_000_000,
      remaining_cap_vnd: 0,
    })

    const badge = doc.querySelector("[data-admin-match-status-badge]")
    expect(badge?.textContent).toBe("Đã chạm trần đối ứng")
    expect(badge?.className).toContain("border-border")
    expect(html).toContain("Kiểm tra bốn mắt")
    expect(html).toContain("Bạn là người tổ chức chiến dịch này — cần nhân sự tài chính khác thao tác/đối soát.")
    expect(doc.querySelectorAll("form")).toHaveLength(0)
  })

  it("does NOT falsely mark an active round as exhausted when remaining_cap_vnd is null or malformed", () => {
    for (const badRemaining of [null, Number.NaN, -100]) {
      const { doc } = renderCard({
        status: "active",
        remaining_cap_vnd: badRemaining,
      })

      const badge = doc.querySelector("[data-admin-match-status-badge]")
      expect(badge?.textContent).toBe("Đang đối ứng")
      expect(badge?.className).toContain("bg-primary-soft")
      expect(badge?.className).not.toContain("border-border")
      expect(doc.body.textContent).not.toContain("Đã chạm trần đối ứng")
    }
  })

  it("renders Đã đối soát sao kê (info) without warning callout for reconciled fulfilled rows, including explicit 0 ₫", () => {
    for (const amount of [30_000_000, 0]) {
      const { doc, html } = renderCard({
        status: "fulfilled",
        settlement_bank_transaction_id: TX_1,
        verified_amount_vnd: amount,
        fulfilled_at: "2026-12-08T10:00:00.000Z",
        settlement_booked_at: "2026-12-08T09:00:00.000Z",
      })

      const badge = doc.querySelector("[data-admin-match-status-badge]")
      expect(badge?.textContent).toBe("Đã đối soát sao kê")
      expect(badge?.className).toContain("bg-surface")
      expect(badge?.className).toContain("text-fg")
      expect(doc.querySelector("[data-admin-match-unreconciled-callout]")).toBeNull()
      expect(html).toContain(amount === 0 ? "0 ₫" : "30.000.000 ₫")
      expect(doc.querySelectorAll("form")).toHaveLength(0)
    }
  })

  it("renders Chờ đối soát (warning) and warning callout for unreconciled fulfilled rows (verified_amount_vnd === null)", () => {
    const { doc, html } = renderCard({
      status: "fulfilled",
      settlement_bank_transaction_id: null,
      verified_amount_vnd: null,
      fulfilled_at: "2026-12-08T10:00:00.000Z",
      settlement_booked_at: null,
    })

    const badge = doc.querySelector("[data-admin-match-status-badge]")
    expect(badge?.textContent).toBe("Chờ đối soát")
    expect(badge?.className).toContain("bg-warning-soft")
    expect(badge?.className).toContain("text-warning")

    const callout = doc.querySelector("[data-admin-match-unreconciled-callout]")
    expect(callout).not.toBeNull()
    expect(callout?.className).toContain("bg-warning-soft")
    expect(callout?.textContent).toContain("chưa ghi nhận số tiền thực nhận đã đối soát trên sao kê ngân hàng")
    expect(html).toContain("Chưa ghi nhận")
    expect(doc.querySelectorAll("form")).toHaveLength(0)
  })

  it("wraps ratio, four-eyes, and status badges inside min-w-0 flex containers and hides mutation actions in print (Give v98E, DOS/Give#1338)", () => {
    const assertWraps = (
      badge: { className: string; parentElement: { className: string } | null } | null | undefined
    ) => {
      expect(badge).not.toBeNull()
      expect(badge).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }

    const ownView = renderCard({
      status: "active",
      campaign_organizer_id: FINANCE_ID,
      matched_commitment_vnd: 50_000_000,
      remaining_cap_vnd: 0,
    })
    const spans = Array.from(ownView.doc.querySelectorAll("span"))
    assertWraps(spans.find((el) => el.textContent?.trim() === "Tỷ lệ 1:1"))
    assertWraps(spans.find((el) => el.textContent?.trim() === "Kiểm tra bốn mắt"))
    assertWraps(ownView.doc.querySelector("[data-admin-match-status-badge]"))

    const openView = renderCard({ status: "active" })
    expect(openView.doc.querySelector('details[data-match-action="status"]')?.parentElement?.className).toContain(
      "print:hidden"
    )
  })

  it("renders an actionable warning hint badge on expired active rounds in /admin/matches (DOS/Give#1410)", () => {
    const endsAt = "2026-01-31T23:59:59.000Z"
    const endsAtMs = Date.parse(endsAt)

    // 1ms after ends_at -> expired active round shows staff action hint badge
    const expiredView = renderCard(
      {
        status: "active",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: endsAt,
      },
      { now: endsAtMs + 1 }
    )
    const hintBadge = expiredView.doc.querySelector("[data-admin-match-expired-badge]")
    expect(hintBadge).not.toBeNull()
    expect(hintBadge?.textContent?.trim()).toBe("Đã quá hạn đối ứng — cần chốt chuyển khoản")
    expect(hintBadge?.className).toContain("bg-warning-soft")
    expect(hintBadge?.className).toContain("text-warning")
    expect(hintBadge?.className.split(/\s+/)).toContain("whitespace-normal")
    expect(hintBadge?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // Exactly at ends_at -> NOT expired yet
    const exactEndView = renderCard(
      {
        status: "active",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: endsAt,
      },
      { now: endsAtMs }
    )
    expect(exactEndView.doc.querySelector("[data-admin-match-expired-badge]")).toBeNull()

    // ends_at = null -> never expired
    const unboundedView = renderCard(
      {
        status: "active",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: null,
      },
      { now: endsAtMs + 1 }
    )
    expect(unboundedView.doc.querySelector("[data-admin-match-expired-badge]")).toBeNull()

    // Already moved to closed_pending_transfer -> no expired-active hint
    const closedPendingView = renderCard(
      {
        status: "closed_pending_transfer",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: endsAt,
      },
      { now: endsAtMs + 1 }
    )
    expect(closedPendingView.doc.querySelector("[data-admin-match-expired-badge]")).toBeNull()
  })
})
