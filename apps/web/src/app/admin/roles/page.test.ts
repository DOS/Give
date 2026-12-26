// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ROLE_DESCRIPTIONS, ROLE_LABELS, type RoleChange, type StaffMember } from "@/lib/staff"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const ADMIN_ID = "11111111-1111-4111-8111-111111111111"
const ADMIN_2_ID = "22222222-2222-4222-8222-222222222222"
const FINANCE_ID = "33333333-3333-4333-8333-333333333333"
const MOD_ID = "44444444-4444-4444-8444-444444444444"
const REVOKED_ID = "55555555-5555-4555-8555-555555555555"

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
    throw new Error("dbService must never be called in /admin/roles page loader")
  },
}))

const { default: StaffRolesPage, metadata } = await import("./page")
const parser = new new Window().DOMParser()

const STAFF_SINGLE_ADMIN: StaffMember[] = [
  {
    user_id: ADMIN_ID,
    role: "admin",
    created_at: "2026-10-01T08:00:00.000Z",
    email: "admin@dos.me",
    display_name: "Đặng Minh Ánh",
  },
  {
    user_id: FINANCE_ID,
    role: "finance",
    created_at: "2026-11-05T09:00:00.000Z",
    email: "finance@dos.me",
    display_name: "Nguyễn Thị Thu",
  },
  {
    user_id: MOD_ID,
    role: "moderator",
    created_at: "2026-12-01T10:00:00.000Z",
    email: "mod@dos.me",
    display_name: "Trần Gia Khánh",
  },
]

const ROLE_CHANGES_FIXTURE: RoleChange[] = [
  {
    id: 202,
    created_at: "2026-12-06T12:00:00.000Z",
    action: "admin.revoke",
    user_id: REVOKED_ID,
    user_email: "former.mod@dos.me",
    actor_id: ADMIN_ID,
    actor_email: "admin@dos.me",
    before_role: "moderator",
    after_role: null,
    reason: "Ngưng phụ trách kiểm duyệt",
  },
  {
    id: 201,
    created_at: "2026-11-05T09:00:00.000Z",
    action: "admin.grant",
    user_id: FINANCE_ID,
    user_email: "finance@dos.me",
    actor_id: ADMIN_ID,
    actor_email: "admin@dos.me",
    before_role: null,
    after_role: "finance",
    reason: "Bổ sung nhân sự đối soát tài chính",
  },
]

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const el = await StaffRolesPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {})
  const html = renderToStaticMarkup(el)
  return { html, doc: parser.parseFromString(html, "text/html") }
}

beforeEach(() => {
  state.session = {
    user: { id: ADMIN_ID, email: "admin@dos.me", name: "Đặng Minh Ánh" },
    accessToken: "admin-jwt",
  }
  state.redirectTo = null
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "rpc:list_admins") return { data: STAFF_SINGLE_ADMIN }
    if (call.target === "rpc:admin_role_history") return { data: ROLE_CHANGES_FIXTURE }
    return { data: [] }
  }
})

describe("StaffRolesPage (/admin/roles, DOS/Give#481)", () => {
  it("sets noindex/nofollow metadata and redirects guests preserving active filters without touching DB", async () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    state.session = null

    await expect(renderPage({ role: "finance", action: "revoke", q: "Thu" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(
      `/auth/login?return_path=${encodeURIComponent("/admin/roles?role=finance&action=revoke&q=Thu")}`
    )
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns notFound() for finance and moderator staff BEFORE any listStaff/listRoleChanges call", async () => {
    for (const [id, email, token] of [
      [FINANCE_ID, "finance@dos.me", "finance-jwt"],
      [MOD_ID, "mod@dos.me", "mod-jwt"],
    ] as const) {
      state.calls.length = 0
      state.tokens.length = 0
      state.dbServiceCalls = 0
      state.session = { user: { id, email, name: "Nhân sự" }, accessToken: token }
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: false }
        return undefined
      }

      await expect(renderPage()).rejects.toBe(NOT_FOUND)
      expect(state.tokens).toEqual([token])
      expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
      expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])
      expect(state.dbServiceCalls).toBe(0)
    }
  })

  it("redirects cleanly to login on expired JWT (PGRST301/PGRST303) and fails closed on DB errors (57014)", async () => {
    // Expired JWT on is_admin
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    await expect(renderPage({ role: "admin" })).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/roles?role=admin")}`)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // Expired JWT on list_admins
    state.redirectTo = null
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toBe(REDIRECT)
    expect(state.redirectTo).toBe(`/auth/login?return_path=${encodeURIComponent("/admin/roles")}`)

    // DB timeout on is_admin fails closed to error.tsx (never swallowed into notFound)
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "57014", message: "statement timeout" } }
      return undefined
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })

    // DB timeout on admin_role_history fails closed to error.tsx
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") return { data: STAFF_SINGLE_ADMIN }
      if (call.target === "rpc:admin_role_history") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }
    await expect(renderPage()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders KPI cards, single-admin warning, capability matrix, export link, and all preserved grantRole/revokeRole forms", async () => {
    const { html, doc } = await renderPage()

    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["admin-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin", "rpc:list_admins", "rpc:admin_role_history"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])

    // Single-admin redundancy warning shown when adminCount <= 1
    expect(html).toContain("Cảnh báo dự phòng: chỉ còn một quản trị viên")
    expect(html).toContain("Cần dự phòng")

    // KPI summary, capability matrix grounded in ROLE_LABELS/ROLE_DESCRIPTIONS
    expect(doc.querySelector('section[aria-label="Tổng quan phân quyền nhân sự"]')).not.toBeNull()
    expect(html).toContain("Ma trận quyền nhân sự")
    for (const role of ["admin", "finance", "moderator"] as const) {
      expect(html).toContain(ROLE_LABELS[role])
      expect(html).toContain(ROLE_DESCRIPTIONS[role])
    }

    // Cross-link & CSV export link
    expect(doc.querySelector('a[href="/admin/audit"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/admin/roles/export"]')).not.toBeNull()

    // Preserved top grantRole form
    expect(doc.querySelector('input[id="grant-user"][name="user"]')).not.toBeNull()
    expect(doc.querySelector('select[id="grant-role"][name="role"]')).not.toBeNull()
    expect(doc.querySelector('input[id="grant-reason"][name="reason"]')).not.toBeNull()

    // Preserved per-member role-change forms: self row has confirm_self="yes", peer rows do not
    expect(doc.querySelector(`select[id="role-${ADMIN_ID}"]`)).not.toBeNull()
    expect(doc.querySelector(`select[id="role-${FINANCE_ID}"]`)).not.toBeNull()
    expect(doc.querySelector(`select[id="role-${MOD_ID}"]`)).not.toBeNull()
    const confirmSelfInputs = doc.querySelectorAll('input[type="hidden"][name="confirm_self"][value="yes"]')
    expect(confirmSelfInputs).toHaveLength(1)
    expect(html).toContain("(bạn)")
    expect(html).toContain("Đổi quyền")
    expect(html).toContain("Thu quyền")

    // Progressive disclosure: intro InfoTip + named <details> disclosures for grant, filters & per-member role changes
    expect(doc.querySelector('#admin-roles-governance-info[data-slot="infotip-popover"]')).not.toBeNull()
    const grantDetails = doc.querySelector('details[data-roles-action="grant"]')!
    expect(grantDetails).not.toBeNull()
    expect(grantDetails.hasAttribute("open")).toBe(false)
    expect(grantDetails.getAttribute("class")).toContain("group/grant-role")
    expect(grantDetails.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")

    const filterDetails = doc.querySelector('details[data-roles-disclosure="filters"]')!
    expect(filterDetails).not.toBeNull()
    expect(filterDetails.hasAttribute("open")).toBe(false)
    expect(filterDetails.getAttribute("class")).toContain("group/filters")
    expect(filterDetails.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")

    const changeRoleDetails = doc.querySelectorAll('details[data-staff-action="change-role"]')
    const revokeRoleDetails = doc.querySelectorAll('details[data-staff-action="revoke-role"]')
    expect(changeRoleDetails).toHaveLength(3)
    expect(revokeRoleDetails).toHaveLength(3)
    expect(changeRoleDetails[0]?.getAttribute("class")).toContain("group/change-role")
    expect(changeRoleDetails[0]?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(revokeRoleDetails[0]?.getAttribute("class")).toContain("group/revoke-role")
    expect(revokeRoleDetails[0]?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none")

    // Audit table rows rendered
    expect(html).toContain("former.mod@dos.me")
    expect(html).toContain("Ngưng phụ trách kiểm duyệt")
  })

  it("hides single-admin redundancy warning when there are 2+ admins", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admins") {
        return {
          data: [
            ...STAFF_SINGLE_ADMIN,
            {
              user_id: ADMIN_2_ID,
              role: "admin",
              created_at: "2026-10-10T08:00:00.000Z",
              email: "admin2@dos.me",
              display_name: "Quản trị Dự phòng",
            },
          ],
        }
      }
      if (call.target === "rpc:admin_role_history") return { data: ROLE_CHANGES_FIXTURE }
      return { data: [] }
    }

    const { html } = await renderPage()
    expect(html).not.toContain("Cảnh báo dự phòng: chỉ còn một quản trị viên")
    expect(html).toContain("Đã có dự phòng")
  })

  it("propagates active filters to the CSV export link, filters directory & audit, and shows clear-filters empty states", async () => {
    const filtered = await renderPage({ role: "finance", action: "grant", q: "doi soat", sort: "newest" })
    const exportLink = filtered.doc.querySelector('a[href^="/admin/roles/export"]')!
    expect(exportLink.getAttribute("href")).toBe("/admin/roles/export?role=finance&action=grant&q=doi+soat&sort=newest")
    expect(filtered.doc.querySelector('details[data-roles-disclosure="filters"]')?.hasAttribute("open")).toBe(true)
    expect(filtered.html).toContain("Bổ sung nhân sự đối soát tài chính")
    expect(filtered.html).not.toContain("Ngưng phụ trách kiểm duyệt")

    const empty = await renderPage({ q: "khong-ton-tai-abc" })
    expect(empty.html).toContain("Không có nhân sự nào khớp bộ lọc hiện tại.")
    expect(empty.html).toContain("Không có thay đổi phân quyền nào khớp bộ lọc hiện tại.")
    expect(empty.doc.querySelector('a[href="/admin/roles"]')).not.toBeNull()
  })

  it("wraps redundancy, capability count, directory role, and audit action badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", async () => {
    const { doc } = await renderPage()
    const spans = Array.from(doc.querySelectorAll("span"))
    for (const label of ["Cần dự phòng", "1 người", "Quản trị viên", "Cấp mới"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("emits static route-scoped A4 @page print CSS, hides interactive chrome, and preserves admin-only RBAC, confirm_self, zero dbService & zero raw palette (Give v100B, DOS/Give#1357)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    const { html, doc } = await renderPage()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin", "rpc:list_admins", "rpc:admin_role_history"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: ["admin"] }])

    const root = doc.querySelector("[data-admin-roles-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-roles-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-roles-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-admin-roles-root]) > div:not(:has([data-admin-roles-root]))")
    expect(css).toContain('[data-admin-roles-root] section[aria-labelledby="grant"]')
    expect(css).toContain('[data-admin-roles-root] [data-roles-action="grant"]')
    expect(css).toContain('[data-admin-roles-root] section[aria-label="Bộ lọc và tìm kiếm phân quyền"]')
    expect(css).toContain('[data-admin-roles-root] [data-roles-disclosure="filters"]')
    expect(css).toContain("[data-admin-roles-root] [data-staff-action]")
    expect(css).toContain('[data-admin-roles-root] [data-slot="table-container"]')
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

    // Header cross-link, CSV export link, and InfoTip carry print:hidden
    expect(doc.querySelector('a[href="/admin/audit"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('a[href^="/admin/roles/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('span[data-slot="infotip"]:has(#admin-roles-governance-info)')?.getAttribute("class")
    ).toContain("print:hidden")

    // Preserved self-demotion confirm_self guard and interactive controls on screen
    expect(doc.querySelectorAll('input[type="hidden"][name="confirm_self"][value="yes"]')).toHaveLength(1)
    expect(doc.querySelector('details[data-roles-action="grant"]')).not.toBeNull()
    expect(doc.querySelector('[data-staff-action="change-role"]')).not.toBeNull()

    // Static CSS is completely invariant to untrusted searchParams input (zero interpolation)
    const injected = await renderPage({ q: "x } @import url(https://evil.example); <style>" })
    const injectedCss = injected.doc.querySelector("style[data-admin-roles-print-css]")?.textContent ?? ""
    expect(injectedCss).toBe(css)
    expect(injectedCss).not.toContain("evil.example")
    expect(state.dbServiceCalls).toBe(0)

    for (const rendered of [html, injected.html]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
