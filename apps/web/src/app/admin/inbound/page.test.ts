// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ParkedInboundEvent, TingeeReconcileAlert } from "@/lib/inbound"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const MOD_ID = "33333333-3333-4333-8333-333333333333"
const ACCOUNT_1 = "44444444-4444-4444-8444-444444444444"
const EVENT_1 = "55555555-5555-4555-8555-555555555555"
const EVENT_2 = "66666666-6666-4666-8666-666666666666"
const ALERT_1 = "77777777-7777-4777-8777-777777777777"
const ALERT_2 = "88888888-8888-4888-8888-888888888888"
const SHA = "cd".repeat(32)

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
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
    throw new Error("dbService must never be called in /admin/inbound page loader")
  },
}))

const { default: AdminInboundPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function makeEvent(overrides: Partial<ParkedInboundEvent> = {}): ParkedInboundEvent {
  return {
    id: EVENT_1,
    channel: "statement_import",
    dedupe_key: `v1:${ACCOUNT_1}:${SHA}:part2of5:2026-12-01..2026-12-02`,
    received_at: new Date(Date.now() - 40 * 3_600_000).toISOString(),
    attempts: 10,
    last_attempt_at: new Date(Date.now() - 30 * 3_600_000).toISOString(),
    last_error: "processing_timeout",
    parked_at: new Date(Date.now() - 30 * 3_600_000).toISOString(),
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminInboundPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Admin" },
    accessToken: "admin-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "parked_inbound_events") {
      return {
        data: [
          makeEvent(),
          makeEvent({
            id: EVENT_2,
            channel: "payos",
            dedupe_key: "payos:order-123",
            last_error: "processing_unfinished",
            parked_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          }),
        ],
        count: 2,
      }
    }
    if (call.target === "receiving_accounts") {
      return {
        data: [{ id: ACCOUNT_1, bank_bin: "970436", account_number: "0011009998888", account_name: "QUY GIVE" }],
      }
    }
    if (call.target === "audit_log") {
      return {
        data: [
          {
            id: 101,
            actor_id: ADMIN_ID,
            action: "inbound_event.dismiss",
            entity: "inbound_event",
            entity_id: EVENT_1,
            before: { error: "processing_timeout", attempts: 10 },
            after: { note: "Tải nhầm file thử" },
            created_at: "2026-12-08T12:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "rpc:list_admins") {
      return {
        data: [{ user_id: ADMIN_ID, email: "superadmin@dos.me", display_name: "Admin", role: "admin" }],
      }
    }
    return { data: [] }
  }
})

describe("AdminInboundPage (/admin/inbound, DOS/Give#467)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ channel: "payos", error: "timeout" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/inbound?channel=payos&error=timeout")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns notFound() for moderator-only callers BEFORE any parked-event query", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Mod" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login on expired JWT (PGRST301/PGRST303) and fails closed on DB error", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ channel: "statement_import" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/inbound?channel=statement_import")}`
    )

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "parked_inbound_events") return { error: { code: "57014", message: "timeout" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("STRICTLY gates audit_log, listStaff, and /admin/emails cross-link away from finance-only staff", async () => {
    state.session = {
      user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
      accessToken: "finance-jwt",
    }
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const arg = op(call, "args")?.[0] as { p_roles?: string[] } | undefined
        if (arg?.p_roles?.includes("finance")) return { data: true }
        return { data: false }
      }
      return baseHandler(call)
    }

    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    // Finance-only MUST NOT query audit_log or rpc:list_admins!
    expect(state.calls.some((c) => c.target === "audit_log")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:list_admins")).toBe(false)

    // Finance-only MUST NOT see /admin/emails link, audit section, or admin audit details!
    expect(doc.querySelector('a[href="/admin/emails"]')).toBeNull()
    expect(html).not.toContain("Nhật ký kiểm toán")
    expect(html).not.toContain("Tải nhầm file thử")
    expect(html).not.toContain("superadmin@dos.me")

    // Finance-only DOES see KPI strip, aging badges, export link, and preserved retry/dismiss actions
    expect(doc.querySelector('a[href="/admin/inbound/export"]')).not.toBeNull()
    expect(doc.querySelector("#admin-inbound-rules-info")).not.toBeNull()
    expect(html).toContain("****8888")
    expect(html).toContain("phần 2/5 của file")
    expect(html).toContain("Dừng 1 ngày")
    expect(doc.querySelector(`textarea#note-${EVENT_1}[name="note"][required]`)).not.toBeNull()
    expect(html).toContain("Gửi lại")
    expect(html).toContain("Bỏ qua")

    // v80B: named collapsible filter drawer and per-card retry/dismiss disclosures
    const filtersDetails = doc.querySelector("details[data-inbound-filters]")
    expect(filtersDetails?.hasAttribute("open")).toBe(false)
    expect(filtersDetails?.getAttribute("class")).toContain("group/filters")
    expect(filtersDetails?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )

    const retryDetails = doc.querySelectorAll('details[data-inbound-action="retry"]')
    const dismissDetails = doc.querySelectorAll('details[data-inbound-action="dismiss"]')
    expect(retryDetails).toHaveLength(2)
    expect(dismissDetails).toHaveLength(2)
    expect(retryDetails[0]?.hasAttribute("open")).toBe(false)
    expect(retryDetails[0]?.getAttribute("class")).toContain("group/retry")
    expect(retryDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(dismissDetails[0]?.hasAttribute("open")).toBe(false)
    expect(dismissDetails[0]?.getAttribute("class")).toContain("group/dismiss")
    expect(dismissDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
  })

  it("renders admin-only AuditTrail and /admin/emails cross-link for admin staff and preserves filters on export link", async () => {
    const { html, doc } = await renderPage({ channel: "statement_import", error: "timeout" })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.some((c) => c.target === "audit_log")).toBe(true)
    expect(state.calls.some((c) => c.target === "rpc:list_admins")).toBe(true)
    expect(doc.querySelector('a[href="/admin/emails"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/inbound/export?channel=statement_import&error=timeout"]')).not.toBeNull()
    expect(doc.querySelector("details[data-inbound-filters]")?.hasAttribute("open")).toBe(true)
    expect(html).toContain("Nhật ký kiểm toán")
    expect(html).toContain("Tải nhầm file thử")
    expect(html).toContain("superadmin@dos.me")
    expect(html).toContain(EVENT_1)
    expect(html).not.toContain(EVENT_2)
  })

  it("renders filter-empty state cleanly with reset action", async () => {
    const { html } = await renderPage({ channel: "crypto" })
    expect(html).toContain("Không có sự kiện tiền vào nào khớp bộ lọc hiện tại.")
  })

  it("surfaces open Tingee reconcile alerts for finance and admin staff with dismiss form and operational metadata", async () => {
    const openAlerts: TingeeReconcileAlert[] = [
      {
        id: ALERT_1,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "card_payment_refused",
        severity: "error",
        dedupe_ref: "tx:tx-card-99",
        transaction_id: "tx-card-99",
        details: { bankBin: "970436", cashFlowSource: "card" },
        occurrence_count: 3,
        first_seen_at: "2026-12-16T01:00:00.000Z",
        last_seen_at: "2026-12-17T02:00:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
      {
        id: ALERT_2,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "reconcile_ambiguous_for_staff",
        severity: "warning",
        dedupe_ref: "tx:tx-ambig-42",
        transaction_id: "tx-ambig-42",
        details: { bankBin: "970436", candidateCount: 2 },
        occurrence_count: 1,
        first_seen_at: "2026-12-17T02:00:00.000Z",
        last_seen_at: "2026-12-17T02:00:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
    ]

    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "tingee_reconcile_alerts") return { data: openAlerts }
      if (call.target === "audit_log") {
        return {
          data: [
            {
              id: 202,
              actor_id: ADMIN_ID,
              action: "tingee_reconcile_alert.dismiss",
              entity: "tingee_reconcile_alert",
              entity_id: ALERT_1,
              before: { alert_code: "card_payment_refused", occurrence_count: 3 },
              after: { dismiss_note: "Đã hoàn tiền thẻ ngoài hệ thống" },
              created_at: "2026-12-17T12:00:00.000Z",
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(html).toContain("Có 2 cảnh báo đối soát Tingee đang chờ xử lý")
    expect(html).toContain("Cảnh báo đối soát Tingee")
    expect(html).toContain("Từ chối giao dịch thanh toán bằng thẻ qua Tingee")
    expect(html).toContain("tx-card-99")
    expect(html).toContain("3 lần ghi nhận")
    expect(html).toContain("tx-ambig-42")
    expect(html).toContain("Số giao dịch trùng khả dĩ: 2")
    expect(doc.querySelector(`textarea#reconcile-alert-note-${ALERT_1}[name="note"][required]`)).not.toBeNull()
    const alertDismissDetails = doc.querySelectorAll('details[data-reconcile-alert-action="dismiss"]')
    expect(alertDismissDetails).toHaveLength(2)
    expect(alertDismissDetails[0]?.hasAttribute("open")).toBe(false)
    expect(alertDismissDetails[0]?.getAttribute("class")).toContain("group/dismiss-alert")
    expect(alertDismissDetails[0]?.querySelector("summary svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none"
    )
    expect(html).toContain("Đánh dấu đã xử lý")
    expect(html).toContain("Đánh dấu đã xử lý cảnh báo đối soát Tingee")
    expect(html).toContain("Đã hoàn tiền thẻ ngoài hệ thống")
  })

  it("indicates truncation clearly when more than RECONCILE_ALERTS_PAGE open alerts exist", async () => {
    const extraAlerts: TingeeReconcileAlert[] = Array.from({ length: 101 }, (_, idx) => ({
      id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(idx).padStart(12, "0")}`,
      receiving_account_id: ACCOUNT_1,
      tingee_link_id: null,
      alert_code: "reconcile_conflict_for_staff",
      severity: "error",
      dedupe_ref: `tx:tx-trunc-${idx}`,
      transaction_id: `tx-trunc-${idx}`,
      details: { bankBin: "970436" },
      occurrence_count: 1,
      first_seen_at: "2026-12-17T01:00:00.000Z",
      last_seen_at: "2026-12-17T02:00:00.000Z",
      dismissed_at: null,
      dismissed_by: null,
      dismiss_note: null,
    }))
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "tingee_reconcile_alerts") return { data: extraAlerts }
      return baseHandler(call)
    }

    const { html } = await renderPage()
    expect(html).toContain("Có hơn 100 cảnh báo đối soát Tingee đang chờ xử lý")
    expect(html).toContain("Danh sách vượt quá giới hạn hiển thị 100 cảnh báo")
    expect(html).toContain("100+")
  })

  it("degrades cleanly on 42P01 / PGRST205 for tingee_reconcile_alerts while failing closed on other DB errors", async () => {
    const baseHandler = state.handler
    for (const code of ["42P01", "PGRST205"]) {
      state.handler = (call) => {
        if (call.target === "tingee_reconcile_alerts") return { error: { code, message: "missing" } }
        return baseHandler(call)
      }
      const { html } = await renderPage()
      expect(html).toContain("Không có cảnh báo đối soát Tingee nào đang chờ xử lý.")
    }

    state.handler = (call) => {
      if (call.target === "tingee_reconcile_alerts") return { error: { code: "57014", message: "timeout" } }
      return baseHandler(call)
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("resolves resume_link:<uuid> paused account details cleanly on /admin/inbound with fallback and PII-safe reason formatting (DOS/Give#875)", async () => {
    const ACCOUNT_PAUSED = "44444444-4444-4444-8444-444444444499"
    const RESUME_LINK_FOUND = "99999999-9999-4999-8999-999999999999"
    const RESUME_LINK_MISSING = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const ALERT_DEADLINE_FOUND = "77777777-7777-4777-8777-777777777701"
    const ALERT_DEADLINE_MISSING = "77777777-7777-4777-8777-777777777702"
    const ALERT_API_ERR = "77777777-7777-4777-8777-777777777703"
    const ALERT_UNSAFE_REASON = "77777777-7777-4777-8777-777777777704"

    const alerts: TingeeReconcileAlert[] = [
      {
        id: ALERT_DEADLINE_FOUND,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "incomplete_paging",
        severity: "error",
        dedupe_ref: "link:pivot:deadline:2026-12-18",
        transaction_id: null,
        details: {
          bankBin: "970436",
          skippedCount: 4,
          sourceCode: "reconcile_deadline_exceeded",
          reason: `resume_link:${RESUME_LINK_FOUND}`,
        },
        occurrence_count: 1,
        first_seen_at: "2026-12-18T01:00:00.000Z",
        last_seen_at: "2026-12-18T01:00:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
      {
        id: ALERT_DEADLINE_MISSING,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "incomplete_paging",
        severity: "error",
        dedupe_ref: "link:pivot-2:deadline:2026-12-18",
        transaction_id: null,
        details: {
          bankBin: "970436",
          skippedCount: 2,
          sourceCode: "reconcile_deadline_exceeded",
          reason: `resume_link:${RESUME_LINK_MISSING}`,
        },
        occurrence_count: 1,
        first_seen_at: "2026-12-18T01:05:00.000Z",
        last_seen_at: "2026-12-18T01:05:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
      {
        id: ALERT_API_ERR,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "api_error",
        severity: "warning",
        dedupe_ref: "link:api:day:2026-12-18",
        transaction_id: null,
        details: {
          bankBin: "970436",
          reason: "TINGEE_API_TIMEOUT",
        },
        occurrence_count: 1,
        first_seen_at: "2026-12-18T01:10:00.000Z",
        last_seen_at: "2026-12-18T01:10:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
      {
        id: ALERT_UNSAFE_REASON,
        receiving_account_id: ACCOUNT_1,
        tingee_link_id: null,
        alert_code: "rpc_error",
        severity: "error",
        dedupe_ref: "link:rpc:day:2026-12-18",
        transaction_id: null,
        details: {
          bankBin: "970436",
          reason: "Error: leak alice@example.com 0011009998888\n    at internal.ts:99",
        },
        occurrence_count: 1,
        first_seen_at: "2026-12-18T01:15:00.000Z",
        last_seen_at: "2026-12-18T01:15:00.000Z",
        dismissed_at: null,
        dismissed_by: null,
        dismiss_note: null,
      },
    ]

    // Test as finance-only staff to confirm paused account resolution works without admin role or dbService().
    state.session = {
      user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
      accessToken: "finance-jwt",
    }
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const arg = op(call, "args")?.[0] as { p_roles?: string[] } | undefined
        return { data: Boolean(arg?.p_roles?.includes("finance")) }
      }
      if (call.target === "tingee_reconcile_alerts") return { data: alerts }
      if (call.target === "tingee_links") {
        return {
          data: [
            {
              id: RESUME_LINK_FOUND,
              receiving_account_id: ACCOUNT_PAUSED,
              bank_bin: "970416",
              account_number: "16881234",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") {
        return {
          data: [
            { id: ACCOUNT_1, bank_bin: "970436", account_number: "0011009998888", account_name: "QUY GIVE" },
            { id: ACCOUNT_PAUSED, bank_bin: "970416", account_number: "16881234", account_name: "QUY MINH BACH" },
          ],
        }
      }
      return baseHandler(call)
    }

    const { html } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.some((c) => c.target === "tingee_links")).toBe(true)
    expect(html).toContain("Chưa quét xong: 4 liên kết")
    expect(html).toContain("Tạm dừng tại tài khoản:")
    expect(html).toContain("ACB · ****1234 · QUY MINH BACH")
    // Unresolved link falls back cleanly to short link ID instead of leaking raw `resume_link:<uuid>`
    expect(html).toContain("Tạm dừng tại liên kết:")
    expect(html).toContain("aaaaaaaa")
    expect(html).not.toContain(`resume_link:${RESUME_LINK_FOUND}`)
    expect(html).not.toContain(`resume_link:${RESUME_LINK_MISSING}`)
    // Known reason renders in plain Vietnamese
    expect(html).toContain("Quá thời gian phản hồi từ hệ thống Tingee")
    // Raw stack trace and PII are never exposed
    expect(html).toContain("Chi tiết kỹ thuật đã được ẩn để bảo vệ dữ liệu")
    expect(html).not.toContain("alice@example.com")
    expect(html).not.toContain("0011009998888")
    expect(html).not.toContain("internal.ts:99")

    // Expired JWT on tingee_links lookup redirects cleanly to login.
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") {
        const arg = op(call, "args")?.[0] as { p_roles?: string[] } | undefined
        return { data: Boolean(arg?.p_roles?.includes("finance")) }
      }
      if (call.target === "tingee_reconcile_alerts") return { data: [alerts[0]] }
      if (call.target === "tingee_links") return { error: { code: "PGRST301", message: "JWT expired" } }
      return baseHandler(call)
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/inbound")}`)
  })

  it("renders M2 Tingee SLA panel in Safe Mode when credentials are unset and in live mode when configured without dbService() (DOS/Give#892)", async () => {
    const prevClientId = process.env.TINGEE_CLIENT_ID
    const prevSecret = process.env.TINGEE_SECRET_TOKEN
    delete process.env.TINGEE_CLIENT_ID
    delete process.env.TINGEE_SECRET_TOKEN

    try {
      const safeRendered = await renderPage()
      expect(state.dbServiceCalls).toBe(0)
      expect(safeRendered.html).toContain("Sức khỏe đối soát Tingee (M2)")
      expect(safeRendered.html).toContain("Chế độ an toàn")
      expect(safeRendered.html).toContain("Chưa có giao dịch")
      expect(safeRendered.html).toContain("Tải CSV SLA (7 ngày)")

      // Configure Tingee env vars and verify live caller-authenticated SLA aggregation for finance-only staff
      process.env.TINGEE_CLIENT_ID = "client-live"
      process.env.TINGEE_SECRET_TOKEN = "secret-live"

      const nowMs = Date.now()
      const recentBookedAt = new Date(nowMs - 2 * 3_600_000).toISOString()
      const recentMatchedAt = new Date(nowMs - 2 * 3_600_000 + 25_000).toISOString()

      state.session = {
        user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
        accessToken: "finance-jwt",
      }
      state.calls.length = 0
      const baseHandler = state.handler
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") {
          const arg = op(call, "args")?.[0] as { p_roles?: string[] } | undefined
          return { data: Boolean(arg?.p_roles?.includes("finance")) }
        }
        if (call.target === "tingee_links") {
          return {
            data: [
              { id: "link-1", link_mode: "real_account", status: "active" },
              { id: "link-2", link_mode: "va", status: "active" },
              { id: "link-3", link_mode: "va", status: "pending" },
            ],
          }
        }
        if (call.target === "bank_transactions") {
          return {
            data: [
              {
                id: "tx-1",
                booked_at: recentBookedAt,
                booked_date_only: false,
                recorded_at: recentMatchedAt,
                source: "webhook",
              },
              {
                id: "tx-2",
                booked_at: recentBookedAt,
                booked_date_only: true,
                recorded_at: recentMatchedAt,
                source: "statement_import",
              },
            ],
          }
        }
        if (call.target === "bank_transaction_sources") {
          return {
            data: [
              { bank_transaction_id: "tx-1", source: "tingee", via: "webhook", created_at: recentMatchedAt },
              { bank_transaction_id: "tx-2", source: "statement_import", via: "csv", created_at: recentMatchedAt },
            ],
          }
        }
        if (call.target === "transaction_matches") {
          return {
            data: [
              { bank_transaction_id: "tx-1", matched_by: "auto_reference", matched_at: recentMatchedAt },
              { bank_transaction_id: "tx-2", matched_by: "manual", matched_at: recentMatchedAt },
            ],
          }
        }
        return baseHandler(call)
      }

      const liveRendered = await renderPage()
      expect(state.dbServiceCalls).toBe(0)
      // DOS/Give#904: single FINANCE_ROLES rpc:is_admin gate in page.tsx (no duplicate RPC inside fetchTingeeSlaMetrics).
      const financeRoleChecks = state.calls.filter((c) => {
        if (c.target !== "rpc:is_admin") return false
        const arg = op(c, "args")?.[0] as { p_roles?: string[] } | undefined
        return Array.isArray(arg?.p_roles) && arg.p_roles.includes("finance")
      })
      const adminOnlyChecks = state.calls.filter((c) => {
        if (c.target !== "rpc:is_admin") return false
        const arg = op(c, "args")?.[0] as { p_roles?: string[] } | undefined
        return Array.isArray(arg?.p_roles) && arg.p_roles.length === 1 && arg.p_roles[0] === "admin"
      })
      expect(financeRoleChecks).toHaveLength(1)
      expect(adminOnlyChecks).toHaveLength(1)
      expect(liveRendered.html).toContain("Sức khỏe đối soát Tingee (M2)")
      expect(liveRendered.html).toContain("TK thực: 1 · VA: 1")
      expect(liveRendered.html).toContain("50%")
      expect(liveRendered.html).toContain("p50: 25 giây · p95: 25 giây")
      expect(liveRendered.html).toContain("Chỉ Tingee: 1 · Chỉ sao kê: 1 · Ghép chéo: 0")
      // Never select session_nonce or wildcard columns from tingee_links
      for (const call of state.calls.filter((c) => c.target === "tingee_links")) {
        const selectCols = String(op(call, "select")?.[0] ?? "")
        expect(selectCols).not.toContain("session_nonce")
        expect(selectCols).not.toContain("*")
      }

      // Expired JWT (PGRST303) during SLA fetch redirects cleanly to /auth/login
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") {
          const arg = op(call, "args")?.[0] as { p_roles?: string[] } | undefined
          return { data: Boolean(arg?.p_roles?.includes("finance")) }
        }
        if (call.target === "tingee_links") {
          return { error: { code: "PGRST303", message: "JWT expired" } }
        }
        return baseHandler(call)
      }
      await expect(renderPage()).rejects.toBe(REDIRECT)
      expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/inbound")}`)
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })

  it("wraps inbound health, parked-event, and Tingee reconcile-alert badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", async () => {
    const baseHandler = state.handler
    state.handler = (call) => {
      if (call.target === "tingee_reconcile_alerts") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777711",
              receiving_account_id: ACCOUNT_1,
              tingee_link_id: null,
              alert_code: "api_error",
              severity: "warning",
              dedupe_ref: "link:api:wrap-test",
              transaction_id: null,
              details: { bankBin: "970436" },
              occurrence_count: 2,
              first_seen_at: "2026-12-18T01:10:00.000Z",
              last_seen_at: "2026-12-18T01:10:00.000Z",
              dismissed_at: null,
              dismissed_by: null,
              dismiss_note: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("span"))
    for (const label of ["Cần xử lý khẩn", "Đối soát Tingee", "2 lần ghi nhận"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves admin/finance RBAC & zero raw palette (Give v99E, DOS/Give#1349)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-inbound-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-inbound-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-inbound-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-inbound-root]) > div:not(:has([data-admin-inbound-root]))")
    expect(css).toContain('[data-admin-inbound-root] section[aria-label="Bộ lọc sự kiện tiền vào"]')
    expect(css).toContain("[data-admin-inbound-root] [data-inbound-action]")
    expect(css).toContain("[data-admin-inbound-root] [data-reconcile-alert-action]")
    expect(css).toContain('[data-admin-inbound-root] [aria-label="Khung thời gian thống kê SLA Tingee"]')
    expect(css).toContain('[data-admin-inbound-root] section[aria-labelledby="tingee-sla-heading"] button')
    expect(css).toContain('[data-admin-inbound-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive header links, CSV export, and InfoTip carry print:hidden
    expect(doc.querySelector('a[href="/admin/emails"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/inbound/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-inbound-rules-info)')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc sự kiện tiền vào"]')).not.toBeNull()
    expect(doc.querySelector("[data-inbound-action]")).not.toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-inbound-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
