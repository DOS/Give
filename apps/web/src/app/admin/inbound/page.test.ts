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
    expect(html).toContain("****8888")
    expect(html).toContain("phần 2/5 của file")
    expect(html).toContain("Dừng 1 ngày")
    expect(doc.querySelector(`textarea#note-${EVENT_1}[name="note"]`)).not.toBeNull()
    expect(html).toContain("Gửi lại")
    expect(html).toContain("Bỏ qua")
  })

  it("renders admin-only AuditTrail and /admin/emails cross-link for admin staff and preserves filters on export link", async () => {
    const { html, doc } = await renderPage({ channel: "statement_import", error: "timeout" })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.some((c) => c.target === "audit_log")).toBe(true)
    expect(state.calls.some((c) => c.target === "rpc:list_admins")).toBe(true)
    expect(doc.querySelector('a[href="/admin/emails"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/inbound/export?channel=statement_import&error=timeout"]')).not.toBeNull()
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
    expect(doc.querySelector(`textarea#reconcile-alert-note-${ALERT_1}[name="note"]`)).not.toBeNull()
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
})
