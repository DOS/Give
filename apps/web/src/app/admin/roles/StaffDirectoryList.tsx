import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { ChevronDownIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import { staffDisplayLabel } from "@/lib/admin-roles-workbench"
import { formatDate } from "@/lib/format"
import { ROLE_LABELS, STAFF_ROLES, type StaffMember, type StaffRole } from "@/lib/staff"

import { grantRole, revokeRole } from "./actions"

export function roleBadgeTone(role: StaffRole | string | null | undefined): BadgeTone {
  switch (role) {
    case "admin":
      return "brand"
    case "finance":
      return "accent"
    case "moderator":
      return "info"
    default:
      return "neutral"
  }
}

/**
 * Staff directory list with per-member role-change (`grantRole` with
 * `confirm_self` self-demotion guard) and revoke (`revokeRole`) forms preserved
 * verbatim from `/admin/roles`.
 */
export function StaffDirectoryList({ staff, selfUserId }: { staff: readonly StaffMember[]; selfUserId: string }) {
  return (
    <ul className="divide-y divide-border card">
      {staff.map((member) => {
        const self = member.user_id === selfUserId
        const name = staffDisplayLabel(member)
        return (
          <li key={member.user_id} className="flex flex-wrap items-start gap-4 p-4 sm:p-6">
            <div className="min-w-0 flex-1 basis-60 text-sm">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="text-base font-semibold break-words text-fg">
                  {name}
                  {self && <span className="ml-2 font-normal text-muted">(bạn)</span>}
                </p>
                <Badge tone={roleBadgeTone(member.role)} wrap>
                  {ROLE_LABELS[member.role] ?? member.role}
                </Badge>
              </div>
              {member.email && member.email !== name && <p className="text-muted">{member.email}</p>}
              <p className="text-muted">
                {ROLE_LABELS[member.role] ?? member.role} · từ {formatDate(member.created_at)}
              </p>
              <p className="mt-1 text-muted">
                <MachineId>{member.user_id}</MachineId>
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <details
                className="group/change-role rounded-md border border-border bg-surface/50 px-3 py-1"
                data-staff-action="change-role"
              >
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded text-sm font-semibold text-primary underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    className="shrink-0 -rotate-90 transition-transform duration-150 group-open/change-role:rotate-0 motion-reduce:transition-none"
                  />
                  <span>Đổi quyền</span>
                  <span className="sr-only"> của {name}</span>
                </summary>
                <ActionForm
                  action={grantRole}
                  className="mt-2 flex flex-wrap items-start gap-2 border-t border-border pt-3 pb-2"
                  confirm={
                    self
                      ? "Đổi quyền của chính bạn? Nếu hạ quyền, bạn sẽ mất quyền truy cập trang này ngay."
                      : undefined
                  }
                >
                  <input type="hidden" name="user" value={member.user_id} />
                  {self && <input type="hidden" name="confirm_self" value="yes" />}
                  <label htmlFor={`role-${member.user_id}`} className="sr-only">
                    Đổi quyền của {name}
                  </label>
                  <div className="w-44">
                    <select id={`role-${member.user_id}`} name="role" className="field" defaultValue={member.role}>
                      {STAFF_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <SubmitButton className="btn-secondary">Đổi quyền</SubmitButton>
                </ActionForm>
              </details>
              <details
                className="group/revoke-role rounded-md border border-border bg-surface/50 px-3 py-1"
                data-staff-action="revoke-role"
              >
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded text-sm font-semibold text-danger underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    className="shrink-0 -rotate-90 transition-transform duration-150 group-open/revoke-role:rotate-0 motion-reduce:transition-none"
                  />
                  <span>Thu quyền</span>
                  <span className="sr-only"> của {name}</span>
                </summary>
                <ActionForm
                  action={revokeRole.bind(null, member.user_id)}
                  className="mt-2 border-t border-border pt-3 pb-2"
                  confirm={
                    self
                      ? "Thu quyền của chính bạn? Bạn sẽ mất quyền truy cập trang này ngay."
                      : `Thu quyền ${ROLE_LABELS[member.role] ?? member.role} của ${name}?`
                  }
                >
                  <SubmitButton className="btn-danger">Thu quyền</SubmitButton>
                </ActionForm>
              </details>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
