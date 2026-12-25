import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"
import {
  ADMIN_ROLE_CAPABILITY_MATRIX,
  ADMIN_ROLES_ACTION_FILTER_LABELS,
  ADMIN_ROLES_ACTION_FILTERS,
  ADMIN_ROLES_MAX_QUERY_LENGTH,
  ADMIN_ROLES_ROLE_FILTER_LABELS,
  ADMIN_ROLES_ROLE_FILTERS,
  ADMIN_ROLES_SORT_LABELS,
  ADMIN_ROLES_SORTS,
  adminRolesHref,
  countActiveAdminRolesFilters,
  hasActiveAdminRolesFilters,
  type AdminRolesFilters,
  type AdminRolesRoleFilter,
  type AdminRolesSummary,
  type AdminRolesWorkbenchData,
} from "@/lib/admin-roles-workbench"
import { formatDate } from "@/lib/format"
import {
  describeChange,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  STAFF_ROLES,
  type RoleChange,
  type StaffMember,
  type StaffRole,
} from "@/lib/staff"

import { AdminSection, DataTable } from "../_components/ui"
import { grantRole } from "./actions"
import { roleBadgeTone, StaffDirectoryList } from "./StaffDirectoryList"

const COUNT = new Intl.NumberFormat("vi-VN")

function roleFilterCount(summary: AdminRolesSummary, role: AdminRolesRoleFilter): number {
  switch (role) {
    case "all":
      return summary.totalStaff
    case "admin":
      return summary.adminCount
    case "finance":
      return summary.financeCount
    case "moderator":
      return summary.moderatorCount
  }
}

function roleCountByStaffRole(summary: AdminRolesSummary, role: StaffRole): number {
  switch (role) {
    case "admin":
      return summary.adminCount
    case "finance":
      return summary.financeCount
    case "moderator":
      return summary.moderatorCount
  }
}

function changeActionBadge(action: RoleChange["action"]): { label: string; tone: BadgeTone } {
  switch (action) {
    case "admin.grant":
      return { label: "Cấp mới", tone: "brand" }
    case "admin.change":
      return { label: "Đổi quyền", tone: "accent" }
    case "admin.revoke":
      return { label: "Thu quyền", tone: "danger" }
  }
}

/**
 * Admin Staff RBAC Directory & Role-Audit Governance Workbench 2.0 body
 * (`/admin/roles`, DOS/Give#481).
 */
export function AdminRolesWorkbench({
  workbench,
  filteredStaff,
  filteredChanges,
  filters,
  selfUserId,
}: {
  workbench: AdminRolesWorkbenchData
  filteredStaff: readonly StaffMember[]
  filteredChanges: readonly RoleChange[]
  filters: AdminRolesFilters
  selfUserId: string
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminRolesFilters(filters)
  const activeFilterCount = countActiveAdminRolesFilters(filters)
  const resetHref = adminRolesHref()
  const formKey = [filters.role, filters.action, filters.q, filters.sort].join("\0")
  const secondaryFilterCount = [filters.q !== "", filters.action !== "all", filters.sort !== "role"].filter(
    Boolean
  ).length
  const hasSecondaryFilters = secondaryFilterCount > 0

  return (
    <div className="space-y-12">
      {summary.isLastAdminRisk && (
        <Callout tone="warning" title="Cảnh báo dự phòng: chỉ còn một quản trị viên">
          <p className="text-sm">
            Hệ thống hiện có {COUNT.format(summary.adminCount)} quản trị viên. Cơ sở dữ liệu tự động chặn hạ quyền hoặc
            thu quyền quản trị viên cuối cùng, nhưng bạn nên cấp thêm ít nhất một quản trị viên dự phòng để tránh gián
            đoạn vận hành khi cần phân quyền khẩn cấp.
          </p>
        </Callout>
      )}

      <section aria-label="Tổng quan phân quyền nhân sự" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Tổng nhân sự</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.totalStaff)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.adminCount)} quản trị · {COUNT.format(summary.financeCount)} tài chính ·{" "}
              {COUNT.format(summary.moderatorCount)} kiểm duyệt
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <dt className="text-sm text-muted">{ROLE_LABELS.admin}</dt>
              {summary.isLastAdminRisk ? (
                <Badge tone="warning" wrap>
                  Cần dự phòng
                </Badge>
              ) : (
                <Badge tone="brand" wrap>
                  Đã có dự phòng
                </Badge>
              )}
            </div>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.adminCount)}</dd>
            <p className="mt-2 text-sm text-muted">
              {summary.isLastAdminRisk
                ? "Khuyến nghị có từ 2 quản trị viên trở lên"
                : "Đáp ứng nguyên tắc tối thiểu 2 quản trị viên"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">
              {ROLE_LABELS.finance} &amp; {ROLE_LABELS.moderator}
            </dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {COUNT.format(summary.financeCount + summary.moderatorCount)}
            </dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.financeCount)} tài chính · {COUNT.format(summary.moderatorCount)} kiểm duyệt viên
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Thay đổi quyền gần đây</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.recentChangesCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.grantCount)} cấp/đổi · {COUNT.format(summary.revokeCount)} thu quyền
            </p>
          </div>
        </dl>
      </section>

      <AdminSection id="capabilities" title="Ma trận quyền nhân sự">
        <div className="grid gap-4 md:grid-cols-3 [&>*]:min-w-0">
          {ADMIN_ROLE_CAPABILITY_MATRIX.map((spec) => {
            const count = roleCountByStaffRole(summary, spec.role)
            const active = filters.role === spec.role
            const href = adminRolesHref({
              role: active ? "all" : spec.role,
              action: filters.action,
              q: filters.q,
              sort: filters.sort,
            })
            return (
              <article key={spec.role} className="flex flex-col justify-between gap-4 card p-4 sm:p-6">
                <div className="space-y-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-fg">{spec.label}</h3>
                    <Badge tone={roleBadgeTone(spec.role)} wrap className="tabular-nums">
                      {COUNT.format(count)} người
                    </Badge>
                  </div>
                  <p className="text-sm text-fg">{spec.description}</p>
                  <ul className="list-disc space-y-1 pl-4 text-sm text-muted">
                    {spec.capabilities.map((cap) => (
                      <li key={cap}>{cap}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <TagLink href={href} current={active}>
                    {active ? `Đang lọc: ${spec.label}` : `Lọc ${spec.label}`}
                  </TagLink>
                </div>
              </article>
            )
          })}
        </div>
      </AdminSection>

      <AdminSection id="grant" title="Cấp quyền">
        <details
          className="group/grant-role max-w-160 rounded-md border border-border bg-surface/50 p-4 sm:p-6"
          data-roles-action="grant"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/grant-role:rotate-0 motion-reduce:transition-none"
            />
            <span>Mở biểu mẫu cấp quyền nhân sự mới</span>
          </summary>
          <ActionForm action={grantRole} resetOnSuccess className="mt-4 space-y-6 border-t border-border pt-4">
            <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
              <Field htmlFor="grant-user" label="Email hoặc mã người dùng DOS.Me">
                <input
                  id="grant-user"
                  name="user"
                  className="field"
                  required
                  maxLength={320}
                  autoComplete="off"
                  placeholder="ten@vidu.com"
                />
              </Field>
              <Field
                htmlFor="grant-role"
                label="Quyền"
                info="Nếu người này đã có quyền khác, quyền cũ sẽ được thay bằng quyền mới."
                infoLabel="Giải thích khi cấp quyền cho nhân sự đã có quyền"
              >
                <select id="grant-role" name="role" className="field" defaultValue="moderator">
                  {STAFF_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}: {ROLE_DESCRIPTIONS[role]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field htmlFor="grant-reason" label="Lý do (không bắt buộc)">
              <input id="grant-reason" name="reason" className="field" maxLength={500} />
            </Field>
            <SubmitButton>Cấp quyền</SubmitButton>
          </ActionForm>
        </details>
      </AdminSection>

      <section aria-label="Bộ lọc và tìm kiếm phân quyền" className="min-w-0 space-y-6">
        <div role="group" aria-label="Lọc nhanh theo vai trò" className="flex flex-wrap items-center gap-2">
          {ADMIN_ROLES_ROLE_FILTERS.map((roleKey) => {
            const active = roleKey === "all" ? !hasFilters : filters.role === roleKey
            const href =
              roleKey === "all"
                ? resetHref
                : adminRolesHref({
                    role: filters.role === roleKey ? "all" : roleKey,
                    action: filters.action,
                    q: filters.q,
                    sort: filters.sort,
                  })
            return (
              <TagLink key={roleKey} href={href} current={active}>
                {ADMIN_ROLES_ROLE_FILTER_LABELS[roleKey]} ({COUNT.format(roleFilterCount(summary, roleKey))})
              </TagLink>
            )
          })}
        </div>

        <details
          open={hasSecondaryFilters || undefined}
          className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6"
          data-roles-disclosure="filters"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
            />
            <span>Tìm kiếm &amp; lọc nâng cao</span>
            {secondaryFilterCount > 0 && (
              <Badge tone="brand" className="tabular-nums">
                {COUNT.format(secondaryFilterCount)}
              </Badge>
            )}
          </summary>

          <form key={formKey} method="get" action="/admin/roles" className="mt-4 space-y-6 border-t border-border pt-4">
            {filters.role !== "all" && <input type="hidden" name="role" value={filters.role} />}

            <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
              <Field htmlFor="roles-search" label="Tìm kiếm">
                <input
                  id="roles-search"
                  type="search"
                  name="q"
                  className="field"
                  defaultValue={filters.q}
                  maxLength={ADMIN_ROLES_MAX_QUERY_LENGTH}
                  placeholder="Tên, email, mã người dùng, người thao tác, lý do…"
                />
              </Field>

              <Field htmlFor="roles-action" label="Hành động trong nhật ký">
                <select id="roles-action" name="action" className="field" defaultValue={filters.action}>
                  {ADMIN_ROLES_ACTION_FILTERS.map((actionOption) => (
                    <option key={actionOption} value={actionOption}>
                      {ADMIN_ROLES_ACTION_FILTER_LABELS[actionOption]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field htmlFor="roles-sort" label="Sắp xếp">
                <select id="roles-sort" name="sort" className="field" defaultValue={filters.sort}>
                  {ADMIN_ROLES_SORTS.map((sortOption) => (
                    <option key={sortOption} value={sortOption}>
                      {ADMIN_ROLES_SORT_LABELS[sortOption]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {hasFilters && (
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
          </form>
        </details>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.role !== "all" && (
              <TagLink
                href={adminRolesHref({
                  role: "all",
                  action: filters.action,
                  q: filters.q,
                  sort: filters.sort,
                })}
                aria-label={`Bỏ lọc vai trò ${ADMIN_ROLES_ROLE_FILTER_LABELS[filters.role]}`}
              >
                <span>Vai trò: {ADMIN_ROLES_ROLE_FILTER_LABELS[filters.role]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.action !== "all" && (
              <TagLink
                href={adminRolesHref({
                  role: filters.role,
                  action: "all",
                  q: filters.q,
                  sort: filters.sort,
                })}
                aria-label={`Bỏ lọc hành động ${ADMIN_ROLES_ACTION_FILTER_LABELS[filters.action]}`}
              >
                <span>Hành động: {ADMIN_ROLES_ACTION_FILTER_LABELS[filters.action]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q !== "" && (
              <TagLink
                href={adminRolesHref({
                  role: filters.role,
                  action: filters.action,
                  q: "",
                  sort: filters.sort,
                })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.sort !== "role" && (
              <TagLink
                href={adminRolesHref({
                  role: filters.role,
                  action: filters.action,
                  q: filters.q,
                  sort: "role",
                })}
                aria-label={`Bỏ sắp xếp ${ADMIN_ROLES_SORT_LABELS[filters.sort]}`}
              >
                <span>Sắp xếp: {ADMIN_ROLES_SORT_LABELS[filters.sort]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      <AdminSection
        id="staff"
        title="Nhân sự hiện tại"
        count={
          hasFilters
            ? `${COUNT.format(filteredStaff.length)} / ${COUNT.format(summary.totalStaff)}`
            : summary.totalStaff
        }
      >
        {filteredStaff.length === 0 ? (
          hasFilters && summary.totalStaff > 0 ? (
            <EmptyState
              title="Không có nhân sự nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử đổi vai trò hoặc từ khóa tìm kiếm để xem danh sách nhân sự.
            </EmptyState>
          ) : (
            <EmptyState title="Chưa có nhân sự nào." />
          )
        ) : (
          <StaffDirectoryList staff={filteredStaff} selfUserId={selfUserId} />
        )}
      </AdminSection>

      <AdminSection
        id="changes"
        title="Nhật ký phân quyền"
        count={
          hasFilters
            ? `${COUNT.format(filteredChanges.length)} / ${COUNT.format(summary.recentChangesCount)}`
            : summary.recentChangesCount
        }
      >
        {filteredChanges.length === 0 ? (
          hasFilters && summary.recentChangesCount > 0 ? (
            <EmptyState
              title="Không có thay đổi phân quyền nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              }
            >
              Thử đổi vai trò, hành động hoặc từ khóa tìm kiếm để xem lại lịch sử phân quyền.
            </EmptyState>
          ) : (
            <EmptyState title="Chưa có thay đổi nào qua trang này." />
          )
        ) : (
          <DataTable label="Nhật ký phân quyền" head={["Thay đổi", "Bởi", "Lý do", "Ngày"]}>
            {filteredChanges.map((change) => {
              const actionBadge = changeActionBadge(change.action)
              return (
                <tr key={change.id}>
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge tone={actionBadge.tone} wrap>
                        {actionBadge.label}
                      </Badge>
                      <span>
                        <span className="font-semibold text-fg">{describeChange(change)}</span>{" "}
                        {change.action === "admin.revoke" ? "của" : "cho"} {change.user_email ?? change.user_id}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 break-words">{change.actor_email ?? change.actor_id ?? "hệ thống"}</td>
                  <td className="max-w-xs px-4 py-3 break-words">{change.reason || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDate(change.created_at)}</td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </AdminSection>
    </div>
  )
}
