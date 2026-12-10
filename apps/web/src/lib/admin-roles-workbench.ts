import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  describeChange,
  listRoleChanges,
  listStaff,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  roleLabel,
  STAFF_ROLES,
  type RoleChange,
  type StaffMember,
  type StaffRole,
} from "./staff"

/**
 * Admin Staff RBAC Directory & Role-Audit Governance Workbench 2.0
 * (`/admin/roles` and `GET /admin/roles/export`, DOS/Give#481).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly `["admin"]`-only RBAC verified via `isRolesAdminStrict(db)` BEFORE
 *   any `listStaff` or `listRoleChanges` call. Throws on PostgREST/JWT/DB errors
 *   (never swallows errors into `false`) so expired JWTs (`PGRST301`/`PGRST303`)
 *   redirect to login (page) or return `401` (export), and outages fail closed.
 * - CSV export emits UTF-8 BOM, RFC-4180 CRLF quoting, and formula neutralization
 *   covering `=`, `+`, `-`, `@`, `\t`, `\r`, `\n`, and leading whitespace/control/format
 *   characters.
 */

export const ADMIN_ROLES_PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

export const ADMIN_ROLES_ROLE_FILTERS = ["all", "admin", "finance", "moderator"] as const
export type AdminRolesRoleFilter = (typeof ADMIN_ROLES_ROLE_FILTERS)[number]

export const ADMIN_ROLES_ACTION_FILTERS = ["all", "grant", "revoke"] as const
export type AdminRolesActionFilter = (typeof ADMIN_ROLES_ACTION_FILTERS)[number]

export const ADMIN_ROLES_SORTS = ["role", "newest", "oldest", "name"] as const
export type AdminRolesSort = (typeof ADMIN_ROLES_SORTS)[number]

export const ADMIN_ROLES_DISPLAY_ORDER: readonly StaffRole[] = ["admin", "finance", "moderator"] as const
export const ADMIN_ROLES_MAX_QUERY_LENGTH = 120
export const ADMIN_ROLES_DEFAULT_HISTORY_LIMIT = 50

const ROLE_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_ROLES_ROLE_FILTERS)
const ACTION_FILTER_SET: ReadonlySet<string> = new Set(ADMIN_ROLES_ACTION_FILTERS)
const SORT_SET: ReadonlySet<string> = new Set(ADMIN_ROLES_SORTS)

const ROLE_PRIORITY: Readonly<Record<string, number>> = {
  admin: 0,
  finance: 1,
  moderator: 2,
}

const STANDARD_FORMULA_TRIGGER = /^[\p{Cc}\p{Cf}\s]*[=+\-@\t\r]/u
const EXTRA_FORMULA_NEWLINE = /^[\p{Cc}\p{Cf}\s]*\n/u

export const ADMIN_ROLES_ROLE_FILTER_LABELS: Readonly<Record<AdminRolesRoleFilter, string>> = {
  all: "Tất cả vai trò",
  admin: ROLE_LABELS.admin,
  finance: ROLE_LABELS.finance,
  moderator: ROLE_LABELS.moderator,
}

export const ADMIN_ROLES_ACTION_FILTER_LABELS: Readonly<Record<AdminRolesActionFilter, string>> = {
  all: "Tất cả hành động",
  grant: "Cấp / đổi quyền",
  revoke: "Thu quyền",
}

export const ADMIN_ROLES_SORT_LABELS: Readonly<Record<AdminRolesSort, string>> = {
  role: "Theo vai trò (Quản trị → Tài chính → Kiểm duyệt)",
  newest: "Mới nhất trước",
  oldest: "Cũ nhất trước",
  name: "Theo tên (A–Z)",
}

export interface RoleCapabilitySpec {
  role: StaffRole
  label: string
  description: string
  capabilities: readonly string[]
}

/**
 * Concise role-capabilities matrix grounded in `ROLE_LABELS` and
 * `ROLE_DESCRIPTIONS` from `@/lib/staff`.
 */
export const ADMIN_ROLE_CAPABILITY_MATRIX: readonly RoleCapabilitySpec[] = ADMIN_ROLES_DISPLAY_ORDER.map((role) => {
  switch (role) {
    case "admin":
      return {
        role,
        label: ROLE_LABELS[role],
        description: ROLE_DESCRIPTIONS[role],
        capabilities: [
          "Cấp, đổi và thu quyền nhân sự; truy cập nhật ký kiểm toán",
          "Giám sát sức khỏe gửi email, tiền vào và vận hành hệ thống",
          "Toàn quyền kiểm duyệt chiến dịch, tổ chức và tài chính",
        ],
      }
    case "finance":
      return {
        role,
        label: ROLE_LABELS[role],
        description: ROLE_DESCRIPTIONS[role],
        capabilities: [
          "Xác minh tài khoản nhận tiền và xử lý đổi tài khoản nhận",
          "Đối soát giao dịch chưa khớp, yêu cầu thanh toán và hoàn tiền",
          "Không có quyền cấp hoặc thu quyền nhân sự",
        ],
      }
    case "moderator":
      return {
        role,
        label: ROLE_LABELS[role],
        description: ROLE_DESCRIPTIONS[role],
        capabilities: [
          "Duyệt chiến dịch, xác minh hồ sơ người tổ chức và chứng từ",
          "Xử lý hàng đợi kiểm duyệt nội dung và báo cáo vi phạm",
          "Không có quyền xác minh tài khoản nhận hay phân quyền nhân sự",
        ],
      }
  }
})

export interface AdminRolesFilters {
  role: AdminRolesRoleFilter
  action: AdminRolesActionFilter
  q: string
  sort: AdminRolesSort
}

export const DEFAULT_ADMIN_ROLES_FILTERS: Readonly<AdminRolesFilters> = {
  role: "all",
  action: "all",
  q: "",
  sort: "role",
}

export interface AdminRolesSummary {
  totalStaff: number
  adminCount: number
  financeCount: number
  moderatorCount: number
  isLastAdminRisk: boolean
  recentChangesCount: number
  grantCount: number
  grantOnlyCount: number
  changeCount: number
  revokeCount: number
}

export interface AdminRolesWorkbenchData {
  staff: StaffMember[]
  changes: RoleChange[]
  summary: AdminRolesSummary
}

export type RawSearchParams = Record<string, string | string[] | undefined>

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

/**
 * Parses and allowlist-validates URL searchParams for `/admin/roles` and
 * `/admin/roles/export`.
 */
export function parseAdminRolesFilters(raw: RawSearchParams = {}): AdminRolesFilters {
  const rawRole = firstParam(raw.role).trim().toLowerCase()
  const rawAction = firstParam(raw.action).trim().toLowerCase()
  const rawSort = firstParam(raw.sort).trim().toLowerCase()
  const rawQuery = firstParam(raw.q).replace(/\s+/g, " ").trim().slice(0, ADMIN_ROLES_MAX_QUERY_LENGTH)

  return {
    role: ROLE_FILTER_SET.has(rawRole) ? (rawRole as AdminRolesRoleFilter) : "all",
    action: ACTION_FILTER_SET.has(rawAction) ? (rawAction as AdminRolesActionFilter) : "all",
    q: rawQuery,
    sort: SORT_SET.has(rawSort) ? (rawSort as AdminRolesSort) : "role",
  }
}

export function hasActiveAdminRolesFilters(filters: AdminRolesFilters): boolean {
  return filters.role !== "all" || filters.action !== "all" || filters.q !== "" || filters.sort !== "role"
}

export function countActiveAdminRolesFilters(filters: AdminRolesFilters): number {
  let count = 0
  if (filters.role !== "all") count += 1
  if (filters.action !== "all") count += 1
  if (filters.q !== "") count += 1
  if (filters.sort !== "role") count += 1
  return count
}

function buildFilterSearchParams(filters: Partial<AdminRolesFilters> = {}): URLSearchParams {
  const params = new URLSearchParams()
  const role = filters.role ?? "all"
  const action = filters.action ?? "all"
  const q = (filters.q ?? "").replace(/\s+/g, " ").trim().slice(0, ADMIN_ROLES_MAX_QUERY_LENGTH)
  const sort = filters.sort ?? "role"

  if (role !== "all") params.set("role", role)
  if (action !== "all") params.set("action", action)
  if (q !== "") params.set("q", q)
  if (sort !== "role") params.set("sort", sort)
  return params
}

export function adminRolesHref(filters: Partial<AdminRolesFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/admin/roles?${qs}` : "/admin/roles"
}

export function adminRolesExportHref(filters: Partial<AdminRolesFilters> = {}): string {
  const qs = buildFilterSearchParams(filters).toString()
  return qs ? `/admin/roles/export?${qs}` : "/admin/roles/export"
}

export function adminRolesExportFilename(filters: Partial<AdminRolesFilters> = {}): string {
  const parts = ["give-phan-quyen-nhan-su"]
  if (filters.role && filters.role !== "all") parts.push(filters.role)
  if (filters.action && filters.action !== "all") parts.push(filters.action)
  if (filters.q && filters.q.trim() !== "") parts.push("tim-kiem")
  if (filters.sort && filters.sort !== "role") parts.push(filters.sort)
  return `${csvFilenameSlug(parts.join("-"), "give-phan-quyen-nhan-su")}.csv`
}

// ---------------------------------------------------------------------------
// Strict Fail-Closed Admin-Only RBAC + Caller-RLS Workbench Loader
// ---------------------------------------------------------------------------

/**
 * Strictly verifies `give.is_admin(p_roles => ["admin"])` using the caller's
 * JWT (`dbAs`). Rethrows any PostgREST/JWT/DB error instead of swallowing it
 * into `false`, ensuring expired JWTs (`PGRST301`/`PGRST303`) redirect to login
 * (page) or return `401` (export) and DB failures fail closed.
 */
export async function isRolesAdminStrict(db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: ["admin"] })
  if (error) throw error
  return data === true
}

/**
 * Wraps `db.rpc` transparently while invoking `@/lib/staff` loaders so the raw
 * PostgREST error object (with `.code` such as `PGRST301`/`PGRST303`/`57014`)
 * is preserved if `listStaff` or `listRoleChanges` throws a stringified Error.
 */
async function runPreservingRpcError<T>(db: Db, loader: (wrappedDb: Db) => Promise<T>): Promise<T> {
  let capturedError: unknown = null
  const wrapped = new Proxy(db, {
    get(target, prop) {
      if (prop === "rpc") {
        return (...args: Parameters<Db["rpc"]>) => {
          const result = Reflect.apply(target.rpc, target, args)
          return Promise.resolve(result).then((res) => {
            if (res && typeof res === "object" && "error" in res && res.error) {
              capturedError = res.error
            }
            return res
          })
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })

  try {
    return await loader(wrapped)
  } catch (err) {
    if (capturedError) throw capturedError
    throw err
  }
}

export function computeAdminRolesSummary(
  staff: readonly StaffMember[],
  changes: readonly RoleChange[]
): AdminRolesSummary {
  let adminCount = 0
  let financeCount = 0
  let moderatorCount = 0

  for (const member of staff) {
    switch (member.role) {
      case "admin":
        adminCount += 1
        break
      case "finance":
        financeCount += 1
        break
      case "moderator":
        moderatorCount += 1
        break
    }
  }

  let grantOnlyCount = 0
  let changeCount = 0
  let revokeCount = 0

  for (const change of changes) {
    switch (change.action) {
      case "admin.grant":
        grantOnlyCount += 1
        break
      case "admin.change":
        changeCount += 1
        break
      case "admin.revoke":
        revokeCount += 1
        break
    }
  }

  return {
    totalStaff: staff.length,
    adminCount,
    financeCount,
    moderatorCount,
    isLastAdminRisk: adminCount <= 1,
    recentChangesCount: changes.length,
    grantCount: grantOnlyCount + changeCount,
    grantOnlyCount,
    changeCount,
    revokeCount,
  }
}

export function buildAdminRolesWorkbench(params: {
  staff: readonly StaffMember[]
  changes: readonly RoleChange[]
}): AdminRolesWorkbenchData {
  const staff = [...params.staff]
  const changes = [...params.changes]
  return {
    staff,
    changes,
    summary: computeAdminRolesSummary(staff, changes),
  }
}

/**
 * Loads the staff directory and recent role-change audit log strictly under
 * caller RLS (`dbAs`), reusing `listStaff` and `listRoleChanges` from `@/lib/staff`.
 */
export async function fetchAdminRolesWorkbench(
  db: Db,
  historyLimit = ADMIN_ROLES_DEFAULT_HISTORY_LIMIT
): Promise<AdminRolesWorkbenchData> {
  const [staff, changes] = await Promise.all([
    runPreservingRpcError(db, (wrappedDb) => listStaff(wrappedDb)),
    runPreservingRpcError(db, (wrappedDb) => listRoleChanges(wrappedDb, historyLimit)),
  ])
  return buildAdminRolesWorkbench({ staff, changes })
}

// ---------------------------------------------------------------------------
// Diacritic-Insensitive Filtering & Deterministic Sorting
// ---------------------------------------------------------------------------

/** Normalizes Vietnamese diacritics (including đ/Đ) for case-insensitive search. */
export function foldVietnameseText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
}

function matchesSearchFields(fields: readonly (string | null | undefined)[], query: string): boolean {
  const trimmed = query.trim()
  if (trimmed === "") return true
  const rawNeedle = trimmed.toLowerCase()
  const foldedNeedle = foldVietnameseText(trimmed)

  return fields.some((field) => {
    if (!field) return false
    if (field.toLowerCase().includes(rawNeedle)) return true
    return foldVietnameseText(field).includes(foldedNeedle)
  })
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

export function staffDisplayLabel(member: Pick<StaffMember, "display_name" | "email" | "user_id">): string {
  return member.display_name || member.email || member.user_id
}

function roleRank(role: string): number {
  return Object.hasOwn(ROLE_PRIORITY, role) ? ROLE_PRIORITY[role] : 99
}

export function filterAndSortStaff(staff: readonly StaffMember[], filters: AdminRolesFilters): StaffMember[] {
  const filtered = staff.filter((member) => {
    if (filters.role !== "all" && member.role !== filters.role) return false
    return matchesSearchFields(
      [member.display_name, member.email, member.user_id, member.role, ROLE_LABELS[member.role]],
      filters.q
    )
  })

  return [...filtered].sort((a, b) => {
    if (filters.sort === "name") {
      const nameDiff = staffDisplayLabel(a).localeCompare(staffDisplayLabel(b), "vi", { sensitivity: "base" })
      if (nameDiff !== 0) return nameDiff
      return a.user_id.localeCompare(b.user_id)
    }

    if (filters.sort === "newest" || filters.sort === "oldest") {
      const aMs = timestampMs(a.created_at)
      const bMs = timestampMs(b.created_at)
      if (aMs !== bMs) return filters.sort === "newest" ? bMs - aMs : aMs - bMs
      return a.user_id.localeCompare(b.user_id)
    }

    const rankDiff = roleRank(a.role) - roleRank(b.role)
    if (rankDiff !== 0) return rankDiff
    const createdDiff = timestampMs(a.created_at) - timestampMs(b.created_at)
    if (createdDiff !== 0) return createdDiff
    return a.user_id.localeCompare(b.user_id)
  })
}

export function matchesRoleChangeActionFilter(action: RoleChange["action"], filter: AdminRolesActionFilter): boolean {
  switch (filter) {
    case "all":
      return true
    case "grant":
      return action === "admin.grant" || action === "admin.change"
    case "revoke":
      return action === "admin.revoke"
  }
}

export function filterAndSortRoleChanges(
  changes: readonly RoleChange[],
  filters: AdminRolesFilters,
  staff: readonly StaffMember[] = []
): RoleChange[] {
  const staffById = new Map<string, StaffMember>()
  for (const member of staff) staffById.set(member.user_id, member)

  const filtered = changes.filter((change) => {
    if (filters.role !== "all" && change.before_role !== filters.role && change.after_role !== filters.role) {
      return false
    }
    if (!matchesRoleChangeActionFilter(change.action, filters.action)) return false

    const targetMember = staffById.get(change.user_id)
    const actorMember = change.actor_id ? staffById.get(change.actor_id) : undefined

    return matchesSearchFields(
      [
        targetMember?.display_name,
        change.user_email,
        change.user_id,
        actorMember?.display_name,
        change.actor_email,
        change.actor_id,
        change.reason,
        describeChange(change),
        change.before_role,
        change.after_role,
        change.before_role ? roleLabel(change.before_role) : null,
        change.after_role ? roleLabel(change.after_role) : null,
      ],
      filters.q
    )
  })

  return [...filtered].sort((a, b) => {
    if (filters.sort === "oldest") {
      const timeDiff = timestampMs(a.created_at) - timestampMs(b.created_at)
      if (timeDiff !== 0) return timeDiff
      return a.id - b.id
    }

    if (filters.sort === "name") {
      const aTarget = staffById.get(a.user_id)?.display_name || a.user_email || a.user_id
      const bTarget = staffById.get(b.user_id)?.display_name || b.user_email || b.user_id
      const nameDiff = aTarget.localeCompare(bTarget, "vi", { sensitivity: "base" })
      if (nameDiff !== 0) return nameDiff
    }

    const timeDiff = timestampMs(b.created_at) - timestampMs(a.created_at)
    if (timeDiff !== 0) return timeDiff
    return b.id - a.id
  })
}

// ---------------------------------------------------------------------------
// Safe Governance CSV Serializer (Staff Directory + Role-Change Audit View)
// ---------------------------------------------------------------------------

export const ADMIN_ROLES_CSV_HEADERS = [
  "record_type",
  "user_id",
  "display_name",
  "email",
  "role",
  "role_label",
  "change_id",
  "action",
  "action_description",
  "before_role",
  "after_role",
  "actor_id",
  "actor_email",
  "reason",
  "created_at",
] as const

/**
 * Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`),
 * including values with leading whitespace, control chars (`\p{Cc}`), or format
 * chars (`\p{Cf}`). Delegates standard triggers to `buildCsv` to avoid double
 * quoting while neutralizing leading-newline payloads `buildCsv` skips.
 */
export function neutralizeRolesCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string") return value
  if (STANDARD_FORMULA_TRIGGER.test(value)) return value
  if (EXTRA_FORMULA_NEWLINE.test(value)) return `'${value}`
  return value
}

/**
 * Serializes the filtered staff directory and role-change governance audit log
 * into a UTF-8 BOM, RFC-4180 CRLF, formula-neutralized CSV document.
 */
export function buildAdminRolesCsv(params: {
  staff: readonly StaffMember[]
  changes: readonly RoleChange[]
  allStaff?: readonly StaffMember[]
}): string {
  const staffById = new Map<string, StaffMember>()
  for (const member of params.allStaff ?? params.staff) {
    staffById.set(member.user_id, member)
  }

  const rows: CsvCell[][] = [
    [...ADMIN_ROLES_CSV_HEADERS],
    ...params.staff.map((member): CsvCell[] => [
      "staff",
      member.user_id,
      member.display_name ?? "",
      member.email ?? "",
      member.role,
      roleLabel(member.role),
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      member.created_at,
    ]),
    ...params.changes.map((change): CsvCell[] => {
      const effectiveRole = change.after_role ?? change.before_role ?? ""
      return [
        "role_change",
        change.user_id,
        staffById.get(change.user_id)?.display_name ?? "",
        change.user_email ?? "",
        effectiveRole,
        effectiveRole ? roleLabel(effectiveRole) : "",
        String(change.id),
        change.action,
        describeChange(change),
        change.before_role ?? "",
        change.after_role ?? "",
        change.actor_id ?? "",
        change.actor_email ?? "",
        change.reason ?? "",
        change.created_at,
      ]
    }),
  ]

  return buildCsv(
    rows.map((row) => row.map(neutralizeRolesCsvCell)),
    { bom: true, newline: "\r\n" }
  )
}

export { describeChange, ROLE_DESCRIPTIONS, ROLE_LABELS, STAFF_ROLES }
