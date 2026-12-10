import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import {
  ADMIN_ROLE_CAPABILITY_MATRIX,
  ADMIN_ROLES_CSV_HEADERS,
  ADMIN_ROLES_MAX_QUERY_LENGTH,
  adminRolesExportFilename,
  adminRolesExportHref,
  adminRolesHref,
  buildAdminRolesCsv,
  computeAdminRolesSummary,
  countActiveAdminRolesFilters,
  DEFAULT_ADMIN_ROLES_FILTERS,
  fetchAdminRolesWorkbench,
  filterAndSortRoleChanges,
  filterAndSortStaff,
  hasActiveAdminRolesFilters,
  isRolesAdminStrict,
  parseAdminRolesFilters,
} from "./admin-roles-workbench"
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type RoleChange, type StaffMember } from "./staff"
import { fakeDb, op, type Call } from "@/test/fake-db"

const ADMIN_1: StaffMember = {
  user_id: "11111111-1111-4111-8111-111111111111",
  role: "admin",
  created_at: "2026-10-01T08:00:00.000Z",
  email: "anh.admin@dos.me",
  display_name: "Đặng Minh Ánh",
}

const ADMIN_2: StaffMember = {
  user_id: "22222222-2222-4222-8222-222222222222",
  role: "admin",
  created_at: "2026-10-15T08:00:00.000Z",
  email: "backup.admin@dos.me",
  display_name: "Bùi Quốc Bảo",
}

const FINANCE_1: StaffMember = {
  user_id: "33333333-3333-4333-8333-333333333333",
  role: "finance",
  created_at: "2026-11-05T09:30:00.000Z",
  email: "thu.finance@dos.me",
  display_name: "Nguyễn Thị Thu",
}

const MOD_1: StaffMember = {
  user_id: "44444444-4444-4444-8444-444444444444",
  role: "moderator",
  created_at: "2026-12-01T10:00:00.000Z",
  email: "khanh.mod@dos.me",
  display_name: "Trần Gia Khánh",
}

const CHANGES: RoleChange[] = [
  {
    id: 103,
    created_at: "2026-12-05T11:00:00.000Z",
    action: "admin.revoke",
    user_id: "55555555-5555-4555-8555-555555555555",
    user_email: "cu.mod@dos.me",
    actor_id: ADMIN_1.user_id,
    actor_email: ADMIN_1.email,
    before_role: "moderator",
    after_role: null,
    reason: "Kết thúc đợt hỗ trợ chiến dịch mùa đông",
  },
  {
    id: 102,
    created_at: "2026-11-20T09:00:00.000Z",
    action: "admin.change",
    user_id: FINANCE_1.user_id,
    user_email: FINANCE_1.email,
    actor_id: ADMIN_1.user_id,
    actor_email: ADMIN_1.email,
    before_role: "moderator",
    after_role: "finance",
    reason: "Chuyển sang tổ đối soát tài chính",
  },
  {
    id: 101,
    created_at: "2026-11-01T08:00:00.000Z",
    action: "admin.grant",
    user_id: MOD_1.user_id,
    user_email: MOD_1.email,
    actor_id: ADMIN_2.user_id,
    actor_email: ADMIN_2.email,
    before_role: null,
    after_role: "moderator",
    reason: "Nhân sự kiểm duyệt mới",
  },
]

describe("admin-roles-workbench URL parsing & helpers", () => {
  it("parses valid filters, normalizes casing/whitespace, and rejects unknown values", () => {
    expect(parseAdminRolesFilters({})).toEqual(DEFAULT_ADMIN_ROLES_FILTERS)
    expect(
      parseAdminRolesFilters({
        role: " FINANCE ",
        action: ["REVOKE", "grant"],
        q: "  Nguyễn   Thu  ",
        sort: "NAME",
      })
    ).toEqual({
      role: "finance",
      action: "revoke",
      q: "Nguyễn Thu",
      sort: "name",
    })

    expect(
      parseAdminRolesFilters({
        role: "superadmin",
        action: "delete",
        sort: "random",
        q: "x".repeat(ADMIN_ROLES_MAX_QUERY_LENGTH + 40),
      })
    ).toEqual({
      role: "all",
      action: "all",
      sort: "role",
      q: "x".repeat(ADMIN_ROLES_MAX_QUERY_LENGTH),
    })
  })

  it("tracks active filter count and constructs clean page, export, and ASCII CSV filenames", () => {
    expect(hasActiveAdminRolesFilters(DEFAULT_ADMIN_ROLES_FILTERS)).toBe(false)
    expect(countActiveAdminRolesFilters(DEFAULT_ADMIN_ROLES_FILTERS)).toBe(0)
    expect(adminRolesHref()).toBe("/admin/roles")
    expect(adminRolesExportHref()).toBe("/admin/roles/export")
    expect(adminRolesExportFilename()).toBe("give-phan-quyen-nhan-su.csv")

    const active = { role: "finance" as const, action: "revoke" as const, q: "Đặng Ánh", sort: "newest" as const }
    expect(hasActiveAdminRolesFilters(active)).toBe(true)
    expect(countActiveAdminRolesFilters(active)).toBe(4)
    expect(adminRolesHref(active)).toBe(
      "/admin/roles?role=finance&action=revoke&q=%C4%90%E1%BA%B7ng+%C3%81nh&sort=newest"
    )
    expect(adminRolesExportHref(active)).toBe(
      "/admin/roles/export?role=finance&action=revoke&q=%C4%90%E1%BA%B7ng+%C3%81nh&sort=newest"
    )
    expect(adminRolesExportFilename(active)).toBe("give-phan-quyen-nhan-su-finance-revoke-tim-kiem-newest.csv")
    expect(adminRolesExportFilename(active)).toMatch(/^[a-z0-9-]+\.csv$/)
  })

  it("grounds ADMIN_ROLE_CAPABILITY_MATRIX directly in ROLE_LABELS and ROLE_DESCRIPTIONS", () => {
    expect(ADMIN_ROLE_CAPABILITY_MATRIX.map((r) => r.role)).toEqual(["admin", "finance", "moderator"])
    for (const item of ADMIN_ROLE_CAPABILITY_MATRIX) {
      expect(item.label).toBe(ROLE_LABELS[item.role])
      expect(item.description).toBe(ROLE_DESCRIPTIONS[item.role])
      expect(item.capabilities.length).toBeGreaterThanOrEqual(2)
    }
  })
})

describe("isRolesAdminStrict & fetchAdminRolesWorkbench", () => {
  it("calls is_admin strictly with p_roles=['admin'] and returns boolean", async () => {
    const calls: Call[] = []
    const dbAllow = fakeDb(() => ({ data: true }), calls) as unknown as Db
    expect(await isRolesAdminStrict(dbAllow)).toBe(true)
    expect(calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(calls[0], "args")).toEqual([{ p_roles: ["admin"] }])

    const dbDeny = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isRolesAdminStrict(dbDeny)).toBe(false)
  })

  it("rethrows PostgREST/JWT/DB errors from isRolesAdminStrict without swallowing them into false", async () => {
    for (const err of [
      { code: "PGRST301", message: "JWT expired" },
      { code: "PGRST303", message: "JWT invalid" },
      { code: "57014", message: "statement timeout" },
    ]) {
      const db = fakeDb(() => ({ error: err })) as unknown as Db
      await expect(isRolesAdminStrict(db)).rejects.toEqual(err)
    }
  })

  it("loads staff + role changes via list_admins & admin_role_history and preserves raw RPC error codes", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:list_admins") return { data: [ADMIN_1, FINANCE_1] }
      if (call.target === "rpc:admin_role_history") return { data: CHANGES }
      return undefined
    }, calls) as unknown as Db

    const data = await fetchAdminRolesWorkbench(db, 25)
    expect(calls.map((c) => c.target)).toEqual(["rpc:list_admins", "rpc:admin_role_history"])
    expect(op(calls[1], "args")).toEqual([{ p_limit: 25 }])
    expect(data.staff).toHaveLength(2)
    expect(data.changes).toHaveLength(3)
    expect(data.summary.isLastAdminRisk).toBe(true)

    // Expired JWT during list_admins preserves PGRST303 code
    const dbExpired = fakeDb((call) => {
      if (call.target === "rpc:list_admins") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }) as unknown as Db
    await expect(fetchAdminRolesWorkbench(dbExpired)).rejects.toMatchObject({ code: "PGRST303" })

    // Timeout during admin_role_history preserves 57014 code
    const dbTimeout = fakeDb((call) => {
      if (call.target === "rpc:list_admins") return { data: [ADMIN_1] }
      if (call.target === "rpc:admin_role_history") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }) as unknown as Db
    await expect(fetchAdminRolesWorkbench(dbTimeout)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("computeAdminRolesSummary", () => {
  it("computes role counts, last-admin risk threshold (<= 1), and grant vs revoke audit counts", () => {
    const safeSummary = computeAdminRolesSummary([ADMIN_1, ADMIN_2, FINANCE_1, MOD_1], CHANGES)
    expect(safeSummary).toEqual({
      totalStaff: 4,
      adminCount: 2,
      financeCount: 1,
      moderatorCount: 1,
      isLastAdminRisk: false,
      recentChangesCount: 3,
      grantCount: 2,
      grantOnlyCount: 1,
      changeCount: 1,
      revokeCount: 1,
    })

    const singleAdmin = computeAdminRolesSummary([ADMIN_1, FINANCE_1], CHANGES)
    expect(singleAdmin.adminCount).toBe(1)
    expect(singleAdmin.isLastAdminRisk).toBe(true)

    const zeroAdmin = computeAdminRolesSummary([], [])
    expect(zeroAdmin.adminCount).toBe(0)
    expect(zeroAdmin.isLastAdminRisk).toBe(true)
  })
})

describe("filterAndSortStaff & filterAndSortRoleChanges", () => {
  const allStaff = [MOD_1, FINANCE_1, ADMIN_2, ADMIN_1]

  it("filters staff by role and diacritic-insensitive Vietnamese search across name, email, and user ID", () => {
    expect(
      filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, role: "admin" }).map((s) => s.user_id)
    ).toEqual([ADMIN_1.user_id, ADMIN_2.user_id])

    // Diacritic-insensitive including đ/Đ
    expect(filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, q: "dang minh anh" })).toEqual([ADMIN_1])
    expect(filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, q: "thu.finance@" })).toEqual([FINANCE_1])
    expect(filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, q: "44444444-4444" })).toEqual([MOD_1])
  })

  it("sorts staff by role, newest, oldest, and Vietnamese name", () => {
    expect(
      filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, sort: "role" }).map((s) => s.user_id)
    ).toEqual([ADMIN_1.user_id, ADMIN_2.user_id, FINANCE_1.user_id, MOD_1.user_id])
    expect(
      filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, sort: "newest" }).map((s) => s.user_id)
    ).toEqual([MOD_1.user_id, FINANCE_1.user_id, ADMIN_2.user_id, ADMIN_1.user_id])
    expect(
      filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, sort: "oldest" }).map((s) => s.user_id)
    ).toEqual([ADMIN_1.user_id, ADMIN_2.user_id, FINANCE_1.user_id, MOD_1.user_id])
    expect(
      filterAndSortStaff(allStaff, { ...DEFAULT_ADMIN_ROLES_FILTERS, sort: "name" }).map((s) => s.user_id)
    ).toEqual([ADMIN_2.user_id, ADMIN_1.user_id, FINANCE_1.user_id, MOD_1.user_id])
  })

  it("filters role changes by role (before or after), action (grant vs revoke), and diacritic-insensitive query", () => {
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, action: "grant" }, allStaff).map((c) => c.id)
    ).toEqual([102, 101])
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, action: "revoke" }, allStaff).map((c) => c.id)
    ).toEqual([103])
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, role: "finance" }, allStaff).map((c) => c.id)
    ).toEqual([102])
    // Diacritic-insensitive search on reason
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, q: "doi soat tai chinh" }, allStaff).map(
        (c) => c.id
      )
    ).toEqual([102])
    // Search on actor display name resolved from staff directory
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, q: "bui quoc bao" }, allStaff).map(
        (c) => c.id
      )
    ).toEqual([101])
    // Sort oldest
    expect(
      filterAndSortRoleChanges(CHANGES, { ...DEFAULT_ADMIN_ROLES_FILTERS, sort: "oldest" }, allStaff).map((c) => c.id)
    ).toEqual([101, 102, 103])
  })
})

describe("buildAdminRolesCsv", () => {
  it("emits UTF-8 BOM, RFC-4180 CRLF quoting, unified staff + role_change rows, and neutralizes all formula vectors", () => {
    const riskyStaff: StaffMember[] = [
      {
        ...ADMIN_1,
        display_name: '=CMD|"/C calc"!A0',
        email: "+evil@dos.me",
      },
      {
        ...FINANCE_1,
        display_name: ' \t-1+1, "quoted"',
      },
      {
        ...MOD_1,
        display_name: "\u200B\nleading-newline-after-zwsp",
      },
    ]

    const riskyChanges: RoleChange[] = [
      {
        ...CHANGES[0],
        reason: "@SUM(A1:A5)",
      },
      {
        ...CHANGES[1],
        reason: '\r\n=HYPERLINK("https://evil.example")',
      },
      {
        ...CHANGES[2],
        reason: "\nplain-leading-newline",
      },
    ]

    const csv = buildAdminRolesCsv({ staff: riskyStaff, changes: riskyChanges, allStaff: riskyStaff })
    expect(csv.startsWith("\uFEFF")).toBe(true)

    const body = csv.slice(1)
    expect(body).toContain("\r\n")
    const firstLine = body.split("\r\n")[0]
    expect(firstLine).toBe(ADMIN_ROLES_CSV_HEADERS.join(","))

    // Unified governance rows present
    expect(body).toContain("staff,11111111-1111-4111-8111-111111111111")
    expect(body).toContain("role_change,55555555-5555-4555-8555-555555555555")

    // Formula triggers neutralized with single leading apostrophe (no double prefixing)
    expect(body).toContain(`"'=CMD|""/C calc""!A0"`)
    expect(body).toContain("'+evil@dos.me")
    expect(body).toContain(`"' \t-1+1, ""quoted"""`)
    expect(body).toContain(`"'\u200B\nleading-newline-after-zwsp"`)
    expect(body).toContain("'@SUM(A1:A5)")
    expect(body).toContain(`"'\r\n=HYPERLINK(""https://evil.example"")"`)
    expect(body).toContain(`"'\nplain-leading-newline"`)
    expect(body).not.toContain("''\n")
    expect(body).not.toContain("''=")
  })
})
