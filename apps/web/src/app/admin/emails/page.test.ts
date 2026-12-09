// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { OutboxRow } from "@/lib/email-outbox"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const DEAD_ID = "33333333-3333-4333-8333-333333333333"
const HELD_ID = "44444444-4444-4444-8444-444444444444"
const RETRY_ID = "55555555-5555-4555-8555-555555555555"

const NOT_FOUND = Symbol("notFound")
const REDIRECT = Symbol("redirect")

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  redirectTo: null as string | null,
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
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
    return fakeDb((call) => state.userHandler(call), state.userCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    return fakeDb((call) => state.serviceHandler(call), state.serviceCalls)
  },
}))

const { default: AdminEmailsPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function makeOutboxRow(overrides: Partial<OutboxRow>): OutboxRow {
  return {
    id: HELD_ID,
    kind: "pledge_payment_reminder",
    status: "pending",
    attempts: 0,
    max_attempts: 7,
    last_error: "THROTTLE: Daily sending quota exceeded for inner.secret@example.com",
    recipient_email: "held.secret@example.com",
    recipient_user_id: null,
    campaign_id: null,
    next_attempt_at: new Date(Date.now() + 3_600_000).toISOString(),
    // Created 40 hours ago on a 2-day max-age reminder => expires in 8 hours (<= 24h urgent!)
    created_at: new Date(Date.now() - 40 * 3_600_000).toISOString(),
    updated_at: new Date(Date.now() - 3_600_000).toISOString(),
    dead_at: null,
    deferred_at: null,
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminEmailsPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Quản trị" },
    accessToken: "admin-jwt",
  }
  state.redirectTo = null
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.userHandler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    return undefined
  }
  state.serviceHandler = (call) => {
    if (call.target !== "outbox") return { data: [], count: 0 }
    const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
    const eqStatus = call.ops.find(([name, col]) => name === "eq" && col === "status")?.[2]
    if (selectOpts?.head) {
      const map: Record<string, number> = { pending: 5, sending: 1, sent: 99, dead: 1, skipped: 2 }
      return { count: map[String(eqStatus)] ?? 0 }
    }
    if (eqStatus === "dead") {
      return {
        data: [
          makeOutboxRow({
            id: DEAD_ID,
            kind: "donation_received",
            status: "dead",
            attempts: 7,
            last_error: "550 Hard bounce for bounce.target@secret.vn",
            recipient_email: "dead.secret@secret.vn",
            dead_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          }),
        ],
        count: 1,
      }
    }
    const isHeldQuery = call.ops.some(([name]) => name === "like")
    if (isHeldQuery) {
      return { data: [makeOutboxRow({ id: HELD_ID })], count: 1 }
    }
    return {
      data: [
        makeOutboxRow({
          id: RETRY_ID,
          kind: "campaign_approved",
          status: "pending",
          attempts: 3,
          last_error: "ECONNRESET",
          recipient_email: "retry.secret@example.org",
        }),
      ],
      count: 1,
    }
  }
})

describe("AdminEmailsPage (/admin/emails, DOS/Give#467)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving filters without touching DB or dbService", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ view: "held", kind: "donation_received" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/emails?view=held&kind=donation_received")}`
    )
    expect(state.userCalls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns notFound() for finance/moderator non-admin staff BEFORE touching dbService()", async () => {
    state.session = {
      user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
      accessToken: "finance-jwt",
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.tokens).toEqual(["finance-jwt"])
    expect(state.userCalls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.userCalls[0], "args")).toEqual([{ p_roles: ["admin"] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("redirects cleanly to login on expired JWT (PGRST301) without calling dbService()", async () => {
    state.userHandler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }

    await expect(renderPage({ view: "dead" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/emails?view=dead")}`)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("fails closed (rethrows to error.tsx) on DB outage instead of fabricating 0 counts", async () => {
    state.serviceHandler = () => ({ error: { code: "57014", message: "statement timeout" } })
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI strip, SES throttle + 24h urgency callout, cross-link to /admin/inbound, export link, retryEmail action, and ZERO raw emails", async () => {
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(1)
    expect(op(state.userCalls[0], "args")).toEqual([{ p_roles: ["admin"] }])

    // Cross-link to /admin/inbound and export link
    expect(doc.querySelector('a[href="/admin/inbound"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/emails/export"]')).not.toBeNull()

    // SES throttle callout + 24h expiry warning preserved
    expect(html).toContain("Tài khoản gửi email đã chạm giới hạn gửi")
    expect(html).toContain("THROTTLE:")
    expect(html).toContain("hết hạn trong vòng 24 giờ tới")
    expect(html).toContain("Hết hạn ≤ 24h")

    // KPI failure rate (1 / (99 + 1) = 1%)
    expect(html).toContain("Tỷ lệ lỗi: 1%")

    // Preserved retryEmail submit button on dead email card
    expect(html).toContain(DEAD_ID)
    expect(html).toContain("Gửi lại")

    // STRICT PRIVACY INVARIANT: ZERO raw email addresses anywhere in HTML!
    expect(html).not.toContain("held.secret@example.com")
    expect(html).not.toContain("inner.secret@example.com")
    expect(html).not.toContain("dead.secret@secret.vn")
    expect(html).not.toContain("bounce.target@secret.vn")
    expect(html).not.toContain("retry.secret@example.org")
    expect(html).toContain("h•••@example.com")
    expect(html).toContain("d•••@secret.vn")
    expect(html).toContain("r•••@example.org")
  })

  it("preserves filters on export link and renders filter-empty state cleanly", async () => {
    const { html, doc } = await renderPage({ view: "dead", kind: "plan_ended", q: "nonexistent" })
    const exportLink = doc.querySelector('a[href^="/admin/emails/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/emails/export?view=dead&kind=plan_ended&q=nonexistent")
    expect(html).toContain("Không có email nào khớp bộ lọc hiện tại.")
  })
})
