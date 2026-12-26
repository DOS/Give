// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { OutboxRow } from "@/lib/email-outbox"
import { buildPublicTingeeRealtimeSummary, SAFE_MODE_TINGEE_SUMMARY } from "@/lib/tingee-public-copy"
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
const { buildOnboardingEmailPreviews, SAMPLE_ONBOARDING_DISPLAY_NAME } = await import("./onboarding-preview")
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

  it("renders onboarding deliverability summary, one-click kind filter chips, and zero extra DB queries (DOS/Give#968)", async () => {
    const WELCOME_HELD_ID = "66666666-6666-4666-8666-666666666666"
    const ORGANIZER_DEAD_ID = "77777777-7777-4777-8777-777777777777"
    const WELCOME_RETRY_ID = "88888888-8888-4888-8888-888888888888"

    state.serviceHandler = (call) => {
      if (call.target !== "outbox") return { data: [], count: 0 }
      const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
      const eqStatus = call.ops.find(([name, col]) => name === "eq" && col === "status")?.[2]
      if (selectOpts?.head) {
        const map: Record<string, number> = { pending: 3, sending: 0, sent: 50, dead: 1, skipped: 0 }
        return { count: map[String(eqStatus)] ?? 0 }
      }
      if (eqStatus === "dead") {
        return {
          data: [
            makeOutboxRow({
              id: ORGANIZER_DEAD_ID,
              kind: "organizer_welcome",
              status: "dead",
              attempts: 7,
              last_error: "550 Hard bounce for org.private@secret.vn",
              recipient_email: "org.owner@secret.vn",
              dead_at: new Date(Date.now() - 3_600_000).toISOString(),
            }),
          ],
          count: 1,
        }
      }
      const isHeldQuery = call.ops.some(([name]) => name === "like")
      if (isHeldQuery) {
        return {
          data: [
            makeOutboxRow({
              id: WELCOME_HELD_ID,
              kind: "give_welcome",
              status: "pending",
              attempts: 0,
              last_error: "THROTTLE: SES limit",
              recipient_email: "welcome.held@secret.vn",
            }),
          ],
          count: 1,
        }
      }
      return {
        data: [
          makeOutboxRow({
            id: WELCOME_RETRY_ID,
            kind: "give_welcome",
            status: "pending",
            attempts: 2,
            last_error: "SMTP timeout",
            recipient_email: "welcome.retry@secret.vn",
          }),
        ],
        count: 1,
      }
    }

    const { html, doc } = await renderPage()

    // Strictly ZERO extra DB queries: 1 dbService() call, 8 outbox queries (held + dead + retrying + 5 status counts)
    expect(state.dbServiceCalls).toBe(1)
    expect(state.serviceCalls).toHaveLength(8)

    // Summary strip displays both onboarding kinds and their derived counts (never fabricating "Đã gửi: 0")
    expect(html).toContain("Email chào mừng (Onboarding)")
    expect(html).toContain("Chào mừng Give.vn")
    expect(html).toContain("Hướng dẫn Người tổ chức")
    expect(html).toContain("2 chờ / thử lại")
    expect(html).toContain("1 lỗi (Dead)")
    expect(html).not.toContain("<dt>Đã gửi:</dt>")

    // Non-onboarding kind filter does not duplicate the clear-kind chip inside onboarding quick-filter group
    const otherKindFiltered = await renderPage({ kind: "donation_received" })
    expect(
      otherKindFiltered.doc.querySelector(
        '[aria-label="Lọc nhanh theo loại email chào mừng"] a[aria-label="Xóa lọc theo loại email"]'
      )
    ).toBeNull()

    // One-click filter chips link directly into the existing `kind` filter
    const giveChip = doc.querySelector('a[href="/admin/emails?kind=give_welcome"]')
    const orgChip = doc.querySelector('a[href="/admin/emails?kind=organizer_welcome"]')
    expect(giveChip?.textContent).toContain("Chào mừng Give.vn (2)")
    expect(orgChip?.textContent).toContain("Hướng dẫn Người tổ chức (1)")

    // Active onboarding filter narrows queue, highlights active chip, provides toggle-off + clear chip, and preserves CSV export
    const filtered = await renderPage({ kind: "give_welcome", sort: "oldest" })
    const activeGiveChip = filtered.doc.querySelector(
      '[aria-label="Lọc nhanh theo loại email chào mừng"] a[aria-current="page"]'
    )
    expect(activeGiveChip?.getAttribute("href")).toBe("/admin/emails?sort=oldest")
    expect(filtered.doc.querySelector('a[aria-label="Xóa lọc theo loại email"]')?.getAttribute("href")).toBe(
      "/admin/emails?sort=oldest"
    )
    expect(filtered.doc.querySelector('a[href^="/admin/emails/export"]')?.getAttribute("href")).toBe(
      "/admin/emails/export?kind=give_welcome&sort=oldest"
    )
    expect(filtered.html).not.toContain(ORGANIZER_DEAD_ID)
    expect(filtered.html).toContain("SMTP timeout")

    // Zero raw recipient PII in HTML
    expect(html).not.toContain("org.private@secret.vn")
    expect(html).not.toContain("org.owner@secret.vn")
    expect(html).not.toContain("welcome.held@secret.vn")
    expect(html).not.toContain("welcome.retry@secret.vn")
  })

  it("renders collapsible safe read-only onboarding template previews with strict empty sandbox iframe and plain text fallback", async () => {
    const { html, doc } = await renderPage()

    // Collapsible <details> is closed by default and carries both preview cards
    const previewDetails = Array.from(doc.querySelectorAll("details")).find((el) =>
      el.querySelector("summary")?.textContent?.includes("Xem trước mẫu email chào mừng")
    )
    expect(previewDetails).toBeDefined()
    expect(previewDetails?.hasAttribute("open")).toBe(false)

    // Sender & live subjects rendered
    expect(html).toContain("Give &lt;no-reply@give.vn&gt;")
    expect(html).toContain("Chào mừng bạn đến với Give.vn")
    expect(html).toContain("Hướng dẫn bắt đầu tổ chức chiến dịch trên Give.vn")
    expect(html).toContain(SAMPLE_ONBOARDING_DISPLAY_NAME)

    // Strict empty sandbox="" iframe security invariant for BOTH templates
    const iframes = Array.from(previewDetails?.querySelectorAll("iframe") ?? [])
    expect(iframes).toHaveLength(2)
    for (const iframe of iframes) {
      expect(iframe.hasAttribute("sandbox")).toBe(true)
      expect(iframe.getAttribute("sandbox")).toBe("")
      expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer")
      expect(iframe.getAttribute("loading")).toBe("lazy")
      expect(iframe.getAttribute("title")).toBeTruthy()
      const srcdoc = iframe.getAttribute("srcdoc") ?? ""
      expect(srcdoc).toContain("<!DOCTYPE html>")
      expect(srcdoc).not.toContain("<script")
    }

    // Plain text fallback <pre role="region" tabindex="0"> rendered for BOTH templates
    const plainBlocks = Array.from(previewDetails?.querySelectorAll('pre[role="region"][tabindex="0"]') ?? [])
    expect(plainBlocks).toHaveLength(2)
    expect(plainBlocks[0]?.textContent).toContain("Chào mừng bạn đến với Give.vn")
    expect(plainBlocks[1]?.textContent).toContain(SAMPLE_ONBOARDING_DISPLAY_NAME)

    // Untruncated empty onboarding counts show honest "Không có mục cần chú ý" (never fabricating "Đã gửi: 0")
    expect(html).toContain("Không có mục cần chú ý")
    expect(html).not.toContain("<dt>Đã gửi:</dt>")
  })

  it("marks onboarding counts with ≥ and neutral badge when queue snapshot is truncated beyond OUTBOX_LIST_LIMIT", async () => {
    state.serviceHandler = (call) => {
      if (call.target !== "outbox") return { data: [], count: 0 }
      const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
      const eqStatus = call.ops.find(([name, col]) => name === "eq" && col === "status")?.[2]
      if (selectOpts?.head) {
        const map: Record<string, number> = { pending: 80, sending: 0, sent: 120, dead: 60, skipped: 0 }
        return { count: map[String(eqStatus)] ?? 0 }
      }
      if (eqStatus === "dead") {
        return {
          data: [
            makeOutboxRow({
              id: DEAD_ID,
              kind: "give_welcome",
              status: "dead",
              attempts: 7,
              last_error: "550 Hard bounce",
              dead_at: new Date().toISOString(),
            }),
          ],
          count: 60, // > 1 loaded row -> truncated!
        }
      }
      return { data: [], count: 0 }
    }

    const { html } = await renderPage()
    expect(html).toContain("≥ 1 lỗi (Dead)")
    expect(html).toContain("Chào mừng Give.vn (≥ 1)")
    expect(html).toContain("Không có trong tập tải")
  })
})

describe("buildOnboardingEmailPreviews (server-side preview helper, DOS/Give#968)", () => {
  it("escapes hostile HTML payloads in sample display_name, keeps links read-only in iframe HTML, and emits zero raw recipient PII", () => {
    const xssPayload = "<script>alert(\"xss\")</script> & 'Minh'"
    const previews = buildOnboardingEmailPreviews({
      origin: "https://give.vn",
      sampleDisplayName: xssPayload,
    })

    expect(previews).toHaveLength(2)
    const [welcome, organizer] = previews

    expect(welcome.kind).toBe("give_welcome")
    expect(welcome.from).toBe("Give <no-reply@give.vn>")
    expect(welcome.subject).toBe("Chào mừng bạn đến với Give.vn")
    expect(welcome.html).toContain("https://give.vn/chien-dich")
    expect(welcome.html).toContain("<style>a{pointer-events:none;cursor:default}</style></head>")
    expect(welcome.text).toContain("https://give.vn/minh-bach")

    expect(organizer.kind).toBe("organizer_welcome")
    expect(organizer.from).toBe("Give <no-reply@give.vn>")
    expect(organizer.subject).toBe("Hướng dẫn bắt đầu tổ chức chiến dịch trên Give.vn")
    expect(organizer.html).not.toContain("<script>")
    expect(organizer.html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;Minh&#39;")
    expect(organizer.html).toContain("https://give.vn/quan-ly/chien-dich")
    expect(organizer.html).toContain("https://give.vn/quan-ly/tai-khoan")
  })

  it("switches onboarding preview bank copy between Safe Mode and live realtimeSummary without stale cache (DOS/Give#1117)", () => {
    const safePreviews = buildOnboardingEmailPreviews({
      origin: "https://give.vn",
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })
    expect(safePreviews[0].text).toContain("47 ngân hàng")
    expect(safePreviews[0].text).not.toContain("NAPAS")
    expect(safePreviews[0].text).not.toContain("15 ngân hàng")
    expect(safePreviews[0].html).toContain("background-color:#047857")
    expect(safePreviews[0].html).not.toContain("#111827")

    const acbBase = buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: ["970416"] })
    const acbPreviews = buildOnboardingEmailPreviews({
      origin: "https://give.vn",
      realtimeSummary: acbBase,
    })
    expect(acbPreviews[0].text).toContain("< 60 giây — Đối chiếu tự động (ngân hàng ACB)")
    expect(acbPreviews[1].text).toContain("< 60 giây tại ngân hàng ACB")
    expect(acbPreviews[0].text).not.toContain("15 ngân hàng")

    // Copy-only scopePhrase updates with identical enabledBanks must bust the preview cache (DOS/Give#1127).
    const acbUpdatedCopyPreviews = buildOnboardingEmailPreviews({
      origin: "https://give.vn",
      realtimeSummary: { ...acbBase, scopePhrase: "ngân hàng ACB (thử nghiệm)" },
    })
    expect(acbUpdatedCopyPreviews).not.toBe(acbPreviews)
    expect(acbUpdatedCopyPreviews[0].text).toContain("< 60 giây — Đối chiếu tự động (ngân hàng ACB (thử nghiệm))")
    expect(acbUpdatedCopyPreviews[1].text).toContain("< 60 giây tại ngân hàng ACB (thử nghiệm)")
  })

  it("wraps SES throttle, onboarding status, expiring held, dead-card, and preview badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", async () => {
    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("span"))
    for (const label of ["SES giới hạn · sắp hết hạn", "Không có mục cần chú ý", "Không gửi được", "Chỉ đọc"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves admin-only RBAC & zero raw palette (Give v100B, DOS/Give#1357)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage()
    // Strict admin-only check ran via dbAs before dbService
    expect(state.userCalls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.userCalls[0], "args")).toEqual([{ p_roles: ["admin"] }])
    expect(state.dbServiceCalls).toBe(1)

    const root = doc.querySelector("[data-admin-emails-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-emails-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-emails-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-emails-root]) > div:not(:has([data-admin-emails-root]))")
    expect(css).toContain('[data-admin-emails-root] section[aria-label="Bộ lọc giám sát email"]')
    expect(css).toContain('[data-admin-emails-root] [aria-label="Lọc nhanh theo loại email chào mừng"]')
    expect(css).toContain("[data-admin-emails-root] form,")
    expect(css).toContain("[data-admin-emails-root] li > div:has(> form),")
    expect(css).toContain('[data-admin-emails-root] [data-slot="table-container"]')
    expect(css).toContain("[data-admin-emails-root] pre")
    expect(css).toContain("max-height: none !important;")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toContain("url(")
    expect(css).not.toContain("@import")

    // Header cross-link and CSV export link carry print:hidden
    expect(doc.querySelector('a[href="/admin/inbound"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/emails/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc giám sát email"]')).not.toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-emails-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
