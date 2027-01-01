// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_AUDIT_COLUMNS, REDACTED_VALUE } from "@/lib/admin-audit"
import type { AuditEntry } from "@/lib/statement-import"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const ENTITY_ID = "33333333-3333-4333-8333-333333333333"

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
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async (nextPath: string) => {
    if (!state.session) {
      state.redirectTo = nextPath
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
    throw new Error("dbService must never be called in /admin/audit")
  },
}))

const { default: AdminAuditPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

function makeEntry(overrides: Partial<AuditEntry> & { id: number }): AuditEntry {
  return {
    actor_id: ADMIN_ID,
    action: "bank_transaction.explain_inbound",
    entity: "bank_transaction",
    entity_id: ENTITY_ID,
    before: { bucket: "unmatched_in", raw_memo: "SECRET_MEMO_123" },
    after: {
      bucket: "other_in",
      amount: 250_000,
      email: "hidden@example.vn",
      phone: "0912345678",
      account_number: "9876543210",
      reason: "Hoàn phí ngân hàng",
    },
    created_at: "2026-11-10T04:00:00.000Z",
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await AdminAuditPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Nguyễn An" },
    accessToken: "admin-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "rpc:list_admins") {
      return {
        data: [
          {
            user_id: ADMIN_ID,
            role: "admin",
            created_at: "2026-10-01T00:00:00Z",
            email: "admin@dos.me",
            display_name: "Nguyễn An",
          },
        ],
      }
    }
    if (call.target === "audit_log") return { data: [makeEntry({ id: 10 })], count: 1 }
    return undefined
  }
})

describe("AdminAuditPage (/admin/audit, DOS/Give#421)", () => {
  it("sets noindex metadata and redirects guests to login preserving filter URL", async () => {
    expect(metadata.robots).toEqual({ index: false })
    state.session = null

    await expect(renderPage({ domain: "roles", from: "2026-11-01" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe("/admin/audit?domain=roles&from=2026-11-01")
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 for non-admin staff (moderators/finance/regular users) without querying audit_log", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    await expect(renderPage()).rejects.toBe(NOT_FOUND)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders domain tabs, filter controls, CSV export link, and redacted audit entries for admins", async () => {
    const { html, doc } = await renderPage({
      domain: "reconciliation",
      from: "2026-11-01",
      to: "2026-11-30",
    })

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["admin-jwt"])

    const auditCall = state.calls.find((c) => c.target === "audit_log")!
    expect(op(auditCall, "select")?.[0]).toBe(ADMIN_AUDIT_COLUMNS)

    // 7 domain filter tabs present with reconciliation active
    const domainNav = doc.querySelector('nav[aria-label="Lọc theo miền kiểm toán"]')!
    const tabs = Array.from(domainNav.querySelectorAll("a"))
    expect(tabs).toHaveLength(7)
    expect(tabs.find((a) => a.getAttribute("aria-current") === "page")?.textContent).toBe("Đối soát")

    // Filter-aligned CSV export link omits page and carries active filters
    const exportLink = doc.querySelector('a[href^="/admin/audit/export"]')!
    expect(exportLink.getAttribute("href")).toBe(
      "/admin/audit/export?domain=reconciliation&from=2026-11-01&to=2026-11-30"
    )

    // Actor dropdown includes "system" option and staff display name without raw email
    const actorSelect = doc.querySelector('select[name="actor"]')!
    expect(actorSelect.querySelector('option[value="system"]')?.textContent).toContain("Hệ thống")
    expect(html).toContain("Nguyễn An (Quản trị viên)")

    // Sensitive keys and raw emails never appear in rendered HTML
    expect(html).toContain(REDACTED_VALUE)
    expect(html).toContain("Hoàn phí ngân hàng")
    expect(html).not.toContain("admin@dos.me")
    expect(html).not.toContain("hidden@example.vn")
    expect(html).not.toContain("0912345678")
    expect(html).not.toContain("SECRET_MEMO_123")
    expect(html).not.toContain("9876543210")

    // Progressive disclosure: concise intro + InfoTip + named <details> filter drawer
    expect(doc.querySelector('#admin-audit-privacy-info[data-slot="infotip-popover"]')).not.toBeNull()
    const filterDetails = doc.querySelector('details[data-audit-disclosure="filters"]')!
    expect(filterDetails).not.toBeNull()
    expect(filterDetails.hasAttribute("open")).toBe(true) // from/to active
    expect(filterDetails.getAttribute("class")).toContain("group/filters")
    expect(filterDetails.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    const filterSummary = filterDetails.querySelector("summary")!
    expect((filterSummary.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining([
        "min-h-11",
        "focus-visible:outline-2",
        "focus-visible:outline-offset-2",
        "focus-visible:outline-primary",
      ])
    )

    // Summary disclosure satisfies >= 44px touch target and keyboard focus ring (DOS/Give#676)
    const diffDetails = doc.querySelector('details[data-audit-disclosure="diff"]')!
    expect(diffDetails).not.toBeNull()
    expect(diffDetails.getAttribute("class")).toContain("group/diff")
    expect(diffDetails.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    const summary = diffDetails.querySelector("summary")!
    expect(summary).not.toBeNull()
    expect(summary.textContent?.trim()).toBe("Xem trước / sau")
    expect((summary.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining([
        "min-h-11",
        "focus-visible:outline-2",
        "focus-visible:outline-offset-2",
        "focus-visible:outline-primary",
      ])
    )

    // Default unfiltered view collapses secondary filter drawer
    const unfiltered = await renderPage()
    expect(unfiltered.doc.querySelector('details[data-audit-disclosure="filters"]')?.hasAttribute("open")).toBe(false)
  })

  it("shows validation callout and omits export link on malformed entity_id without querying audit_log", async () => {
    const { html, doc } = await renderPage({ entity_id: "bad-id" })

    expect(html).toContain("Mã đối tượng không hợp lệ")
    expect(doc.querySelector('a[href^="/admin/audit/export"]')).toBeNull()
    expect(doc.querySelector('details[data-audit-disclosure="filters"]')?.hasAttribute("open")).toBe(true)
    expect(state.calls.some((c) => c.target === "audit_log")).toBe(false)
  })

  it("recovers from PGRST103 out-of-range page and renders bounded pagination links preserving filters", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: [] }
      if (call.target === "audit_log") {
        const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
        if (selectOpts?.head) return { count: 120 }
        const range = op(call, "range") as [number, number] | undefined
        if (range && range[0] >= 120) {
          return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        }
        return { data: [makeEntry({ id: 5, actor_id: null })], count: 120 }
      }
      return undefined
    }

    const { html, doc } = await renderPage({ domain: "system", actor: "system", page: "99" })
    expect(html).toContain("Trang 3 / 3")
    expect(html).toContain("Hệ thống (tự động)")

    const pagination = doc.querySelector('nav[aria-label="Phân trang nhật ký kiểm toán"]')!
    const prevLink = pagination.querySelector('a[href*="page=2"]')!
    expect(prevLink.getAttribute("href")).toBe("/admin/audit?domain=system&actor=system&page=2")
  })

  it("emits static route-scoped A4 @page print CSS, repeating thead, and print:hidden chrome across populated, paginated, invalid, and empty states (Give v97E, DOS/Give#1327)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    // 1. Populated + paginated + filtered view
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: [] }
      if (call.target === "audit_log") return { data: [makeEntry({ id: 42 })], count: 120 }
      return undefined
    }

    const { html, doc } = await renderPage({ domain: "reconciliation", from: "2026-11-01" })
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-admin-audit-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-audit-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-audit-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-audit-root]) > div:not(:has([data-admin-audit-root]))")
    expect(css).toContain('[data-admin-audit-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Interactive CSV export, filter section/drawer, and pagination carry print:hidden
    expect(doc.querySelector('a[href^="/admin/audit/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('section[aria-label="Bộ lọc nhật ký kiểm toán"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('details[data-audit-disclosure="filters"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('nav[aria-label="Phân trang nhật ký kiểm toán"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )

    // Print-only pagination summary remains visible in print
    const printRange = doc.querySelector("[data-admin-audit-print-range]")
    expect(printRange?.getAttribute("class")).toContain("hidden")
    expect(printRange?.getAttribute("class")).toContain("print:block")
    expect(printRange?.textContent).toContain("Trang 1 / 3")

    // Domain badge in audit table wraps inside a min-w-0 container (Give v98E, DOS/Give#1338)
    const domainBadge = doc.querySelector("tbody tr td:nth-child(2) span")
    expect(domainBadge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(domainBadge?.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(domainBadge?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // 2. Empty filtered state emits root marker, static CSS, and print:hidden clear-filters link
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: [] }
      if (call.target === "audit_log") return { data: [], count: 0 }
      return undefined
    }
    const empty = await renderPage({ domain: "roles" })
    expect(empty.doc.querySelector("[data-admin-audit-root]")).not.toBeNull()
    expect(empty.doc.querySelector("style[data-admin-audit-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    expect(
      empty.doc.querySelector('section[aria-labelledby="entries"] a[href="/admin/audit"]')?.getAttribute("class")
    ).toContain("print:hidden")

    // 3. Invalid entity_id state still emits static print CSS without leaking raw palette classes
    const invalid = await renderPage({ entity_id: "not-a-uuid" })
    expect(invalid.doc.querySelector("style[data-admin-audit-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    for (const rendered of [html, empty.html, invalid.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
    expect(state.dbServiceCalls).toBe(0)
  })

  it("mounts PrintAuditButton beside Tải CSV and renders strictly non-PII data-print-active-filters only when filtered (Give v132B, DOS/Give#1739)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/
    const UNKNOWN_ACTOR_ID = "22222222-2222-4222-8222-222222222222"
    const EMAIL_NAME_ACTOR_ID = "44444444-4444-4444-8444-444444444444"

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") {
        return {
          data: [
            {
              user_id: ADMIN_ID,
              role: "admin",
              created_at: "2026-10-01T00:00:00Z",
              email: "admin@dos.me",
              display_name: "Nguyễn An",
            },
            {
              user_id: EMAIL_NAME_ACTOR_ID,
              role: "moderator",
              created_at: "2026-10-01T00:00:00Z",
              email: "mod@dos.me",
              display_name: "mod@dos.me",
            },
          ],
        }
      }
      if (call.target === "audit_log") return { data: [makeEntry({ id: 77 })], count: 1 }
      return undefined
    }

    // 1. Populated filtered view (domain + entity + entity_id + staff actor + date range)
    const filtered = await renderPage({
      domain: "reconciliation",
      entity: "bank_transaction",
      entity_id: ENTITY_ID,
      actor: ADMIN_ID,
      from: "2026-11-01",
      to: "2026-11-30",
    })
    const printBtn = filtered.doc.querySelector('header button[aria-label="In / Lưu PDF nhật ký kiểm toán"]')
    const csvLink = filtered.doc.querySelector('header a[href^="/admin/audit/export"]')
    expect(printBtn).not.toBeNull()
    expect(csvLink).not.toBeNull()
    expect(printBtn?.parentElement).toBe(csvLink?.parentElement)
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect((printBtn?.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining(["btn-secondary", "min-h-11", "print:hidden", "[&_svg]:shrink-0"])
    )
    expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")

    const summaryEl = filtered.doc.querySelector("p[data-print-active-filters]")
    expect(summaryEl).not.toBeNull()
    expect((summaryEl?.getAttribute("class") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
    )
    const summaryText = summaryEl?.textContent ?? ""
    expect(summaryText).toContain("Đang lọc (5):")
    expect(summaryText).toContain("Miền: Đối soát")
    expect(summaryText).toContain("Đối tượng: Giao dịch ngân hàng")
    expect(summaryText).toContain(`Mã đối tượng: ${ENTITY_ID}`)
    expect(summaryText).toContain("Người thực hiện: Nguyễn An (Quản trị viên)")
    expect(summaryText).toContain("Ngày (VN): 2026-11-01 đến 2026-11-30")
    expect(summaryText).not.toContain("admin@dos.me")
    expect(summaryText).not.toContain("\u2014")
    expect(filtered.doc.querySelector("style[data-admin-audit-print-css]")?.textContent ?? "").not.toContain(
      "data-print-active-filters"
    )

    // System actor & single-bound date range (from only)
    const sysFiltered = await renderPage({ actor: "system", from: "2026-11-05" })
    const sysSummary = sysFiltered.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(sysSummary).toContain("Người thực hiện: Hệ thống (tự động)")
    expect(sysSummary).toContain("Từ ngày (VN): 2026-11-05")

    // Unknown actor UUID renders non-PII 8-char prefix, never full UUID
    const unknownFiltered = await renderPage({ actor: UNKNOWN_ACTOR_ID, to: "2026-11-20" })
    const unknownSummary = unknownFiltered.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(unknownSummary).toContain(`Người thực hiện: Tài khoản khác (${UNKNOWN_ACTOR_ID.slice(0, 8)})`)
    expect(unknownSummary).not.toContain(UNKNOWN_ACTOR_ID)
    expect(unknownSummary).toContain("Đến ngày (VN): 2026-11-20")

    // Staff whose display_name is an email never leaks raw email in print summary
    const emailActorFiltered = await renderPage({ actor: EMAIL_NAME_ACTOR_ID })
    const emailActorSummary = emailActorFiltered.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(emailActorSummary).not.toContain("mod@dos.me")
    expect(emailActorSummary).toContain(`(${EMAIL_NAME_ACTOR_ID.slice(0, 8)})`)

    // Invalid entity_id containing PII never echoes raw input into print summary
    const invalidPii = await renderPage({ entity_id: "leak-check@example.vn" })
    expect(invalidPii.doc.querySelector('header button[aria-label="In / Lưu PDF nhật ký kiểm toán"]')).not.toBeNull()
    expect(invalidPii.doc.querySelector('header a[href^="/admin/audit/export"]')).toBeNull()
    const invalidSummary = invalidPii.doc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
    expect(invalidSummary).toContain("Mã đối tượng: không hợp lệ")
    expect(invalidSummary).not.toContain("leak-check@example.vn")

    // 2. Unfiltered populated view mounts PrintAuditButton and omits data-print-active-filters
    const unfiltered = await renderPage()
    expect(unfiltered.doc.querySelector('header button[aria-label="In / Lưu PDF nhật ký kiểm toán"]')).not.toBeNull()
    expect(unfiltered.doc.querySelector("p[data-print-active-filters]")).toBeNull()

    // 3. Empty filtered & unfiltered states
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: [] }
      if (call.target === "audit_log") return { data: [], count: 0 }
      return undefined
    }
    const emptyFiltered = await renderPage({ domain: "roles" })
    expect(emptyFiltered.doc.querySelector('header button[aria-label="In / Lưu PDF nhật ký kiểm toán"]')).not.toBeNull()
    expect(emptyFiltered.doc.querySelector("p[data-print-active-filters]")?.textContent).toContain("Miền: Phân quyền")

    const emptyUnfiltered = await renderPage()
    expect(
      emptyUnfiltered.doc.querySelector('header button[aria-label="In / Lưu PDF nhật ký kiểm toán"]')
    ).not.toBeNull()
    expect(emptyUnfiltered.doc.querySelector("p[data-print-active-filters]")).toBeNull()

    for (const rendered of [
      filtered.html,
      sysFiltered.html,
      unknownFiltered.html,
      emailActorFiltered.html,
      invalidPii.html,
      unfiltered.html,
      emptyFiltered.html,
      emptyUnfiltered.html,
    ]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
    expect(state.dbServiceCalls).toBe(0)
  })
})
