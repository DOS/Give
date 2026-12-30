import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import type { ReactNode } from "react"

import { TypeBadge, VerificationBadge } from "@/components/badges"
import {
  listStatusEventsByCampaign,
  StatusHistory,
  type CampaignStatusEvent,
} from "@/components/campaign/StatusHistory"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import {
  buildAdminTriageSummary,
  formatQueueBadge,
  getCachedAdminQueueCounts,
  getCachedAdminRoles,
  type AdminTriageItem,
} from "@/lib/admin-queues"
import { requireSession } from "@/lib/auth/session"
import {
  accountProblemLabel,
  listCampaignsNeedingRecovery,
  listOrganizersToVerify,
  listReviewQueue,
  listWaitingForAccount,
  recoveryAdvice,
  waitingAdvice,
  type CampaignType,
  type RecoveryCampaign,
  type WaitingForAccount,
} from "@/lib/campaigns"
import { formatDate, formatVnd } from "@/lib/format"
import { dbAs } from "@/lib/supabase"

import { AdminPage, AdminSection, Fact, Facts, ItemActions, ItemCard, ItemList } from "./_components/ui"
import { approveCampaign, requestChanges, setVerification } from "./actions"

export const metadata: Metadata = { title: "Kiểm duyệt", robots: { index: false } }
export const maxDuration = 60

/**
 * Route-scoped A4 portrait print stylesheet for `/admin` (DOS/Give#1357).
 * Kept static and local inside `[data-admin-review-root]` so `globals.css`
 * stays untouched, unmounts cleanly on navigation, enforces A4 portrait
 * margins and dark-on-white ink, hides the `AdminLayout` sidebar and
 * interactive review/verification forms in print, keeps repeating
 * `thead`/`tfoot` and multi-page pagination rules intact, and avoids splitting
 * headings or individual campaign/organizer cards across pages.
 */
const ADMIN_REVIEW_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-review-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-review-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-review-root]) > div:not(:has([data-admin-review-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-review-root]) > div:has([data-admin-review-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-review-root] form,",
  "  [data-admin-review-root] [data-campaign-action] {",
  "    display: none !important;",
  "  }",
  "  [data-admin-review-root] .overflow-x-auto,",
  '  [data-admin-review-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-review-root] ul,",
  "  [data-admin-review-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-review-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-review-root] th,",
  "  [data-admin-review-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-review-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-review-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-review-root] h1,",
  "  [data-admin-review-root] h2,",
  "  [data-admin-review-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-review-root] ul > li,",
  "  [data-admin-review-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

export default async function AdminReviewPage() {
  const session = await requireSession("/admin")
  const roles = await getCachedAdminRoles(session.accessToken)
  // Finance-only staff work on receiving accounts; everyone else who is not
  // staff gets a plain 404 so the page does not advertise itself.
  if (!roles.moderates) {
    if (roles.finance) redirect("/admin/accounts")
    notFound()
  }

  const db = dbAs(session.accessToken)
  // Links to the other admin pages are the admin layout's tabs.
  const [queue, waiting, recovery, organizers] = await Promise.all([
    listReviewQueue(db),
    // A read error hides only this section, not the review queue.
    listWaitingForAccount(db).catch((e: { code?: string; message?: string } | null): WaitingForAccount[] | null => {
      console.error("campaigns_waiting_for_account failed", e?.code, e?.message)
      return null
    }),
    listCampaignsNeedingRecovery(db).catch(
      (e: { code?: string; message?: string } | null): RecoveryCampaign[] | null => {
        console.error("campaigns_needing_recovery failed", e?.code, e?.message)
        return null
      }
    ),
    listOrganizersToVerify(db),
  ])

  const [statusEventsByCampaign, sharedQueueCounts] = await Promise.all([
    listStatusEventsByCampaign(db, [
      ...queue.map((campaign) => campaign.id),
      ...(waiting ?? []).map((campaign) => campaign.id),
      ...(recovery ?? []).map((campaign) => campaign.id),
    ]).catch(() => new Map<string, CampaignStatusEvent[]>()),
    // Reuses the per-request memoized roles + counts fetched by `AdminLayout`
    // (zero duplicate `is_admin` or queue queries in RSC render).
    getCachedAdminQueueCounts(session.accessToken),
  ])

  // Overlay the page's loaded sections so TriageStrip stays exact even if a
  // list read failed or changed mid-request.
  const queueCounts = {
    ...sharedQueueCounts,
    reviewCampaigns: queue.length,
    waitingForAccount: waiting ? waiting.length : null,
    recoveryCampaigns: recovery ? recovery.length : null,
  }

  const triage = buildAdminTriageSummary(queueCounts, roles)

  return (
    <div data-admin-review-root="" className="min-w-0">
      <style data-admin-review-print-css="">{ADMIN_REVIEW_A4_PRINT_CSS}</style>
      <AdminPage title="Kiểm duyệt">
        <TriageStrip items={triage.items} failedCount={triage.failedCount} />

        <AdminSection id="queue" title="Chiến dịch chờ duyệt" count={queue.length}>
          {queue.length === 0 ? (
            <EmptyState title="Không có chiến dịch nào chờ duyệt.">
              Chiến dịch người tổ chức gửi duyệt sẽ hiện ở đây, gửi sớm nhất ở trên cùng.
            </EmptyState>
          ) : (
            <ItemList>
              {queue.map((campaign) => {
                const own = campaign.organizer_id === session.user.id
                return (
                  <ItemCard key={campaign.id}>
                    <CampaignHead
                      campaign={campaign}
                      meta={
                        campaign.category && (
                          <span className="text-sm text-muted">
                            {campaign.category.icon} {campaign.category.name}
                          </span>
                        )
                      }
                    >
                      <p className="mt-1 max-w-[68ch] break-words text-fg">{campaign.summary}</p>
                    </CampaignHead>
                    <Facts>
                      <Fact label="Mục tiêu">
                        <span className="font-semibold tabular-nums">{formatVnd(campaign.goal_amount)}</span>
                      </Fact>
                      <Fact label="Thời gian">
                        {campaign.starts_at ? formatDate(campaign.starts_at) : "Khi duyệt"} →{" "}
                        {formatDate(campaign.ends_at)}
                      </Fact>
                      <Fact label="Gửi duyệt">{formatDate(campaign.submitted_at)}</Fact>
                      {campaign.organizer && (
                        <Fact label="Người tổ chức" wide>
                          <span className="flex flex-wrap items-center gap-2">
                            {campaign.organizer.display_name} (tên pháp lý: {campaign.organizer.legal_name},{" "}
                            {campaign.organizer.kind === "organization" ? "tổ chức" : "cá nhân"})
                            <VerificationBadge status={campaign.organizer.verification_status} />
                          </span>
                        </Fact>
                      )}
                      {campaign.type === "give" && (
                        <Fact label="Người thụ hưởng" wide>
                          {campaign.beneficiary_name}
                          {campaign.beneficiary_relation ? ` (${campaign.beneficiary_relation})` : ""}
                        </Fact>
                      )}
                    </Facts>
                    <StatusHistory
                      events={statusEventsByCampaign.get(campaign.id) ?? []}
                      campaignTitle={campaign.title}
                    />
                    {own ? (
                      <Callout tone="warning">Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần duyệt.</Callout>
                    ) : (
                      <ItemActions className="print:hidden">
                        <ActionForm
                          action={approveCampaign.bind(null, campaign.id)}
                          confirm="Duyệt chiến dịch này? Nếu đã tới ngày bắt đầu, chiến dịch sẽ công khai ngay."
                          className="space-y-2"
                        >
                          <p className="label">Duyệt</p>
                          <p className="text-sm text-muted">
                            Nếu đã tới ngày bắt đầu, chiến dịch công khai ngay khi duyệt.
                          </p>
                          <SubmitButton>Duyệt</SubmitButton>
                        </ActionForm>
                        <details className="group/request-changes" data-campaign-action="request_changes">
                          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline [&::-webkit-details-marker]:hidden">
                            <ChevronDownIcon
                              width={20}
                              height={20}
                              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/request-changes:rotate-0 motion-reduce:transition-none"
                            />
                            <span>Yêu cầu chỉnh sửa</span>
                            <span className="sr-only">: {campaign.title}</span>
                          </summary>
                          <ActionForm
                            action={requestChanges.bind(null, campaign.id)}
                            resetOnSuccess
                            className="mt-4 space-y-6"
                          >
                            <input type="hidden" name="from_status" value="in_review" />
                            <Field htmlFor={`reason-${campaign.id}`} label="Yêu cầu chỉnh sửa">
                              <textarea
                                id={`reason-${campaign.id}`}
                                name="reason"
                                className="field"
                                rows={2}
                                required
                                maxLength={2000}
                                placeholder="Người tổ chức cần sửa gì?"
                              />
                            </Field>
                            <SubmitButton className="btn-secondary">Gửi yêu cầu</SubmitButton>
                          </ActionForm>
                        </details>
                      </ItemActions>
                    )}
                  </ItemCard>
                )
              })}
            </ItemList>
          )}
        </AdminSection>

        {waiting !== null && waiting.length === 0 ? (
          <CompactEmptySection
            id="waiting"
            title="Đã duyệt, chờ tài khoản nhận"
            message="Không có chiến dịch đã duyệt nào đang chờ tài khoản nhận."
          />
        ) : (
          <AdminSection
            id="waiting"
            title="Đã duyệt, chờ tài khoản nhận"
            count={waiting?.length}
            lead="Chiến dịch (từ thiện hoặc dự án có quà tặng) đã duyệt nhưng tài khoản nhận tiền không còn dùng được, nên hệ thống không tự mở. Chiến dịch tự mở nếu tài khoản dùng được trở lại; nếu không, hãy yêu cầu chỉnh sửa để người tổ chức nhả tài khoản cũ, gắn tài khoản khác rồi gửi duyệt lại."
          >
            {waiting === null ? (
              <Callout tone="danger" title="Chưa tải được danh sách này.">
                Các phần khác của trang vẫn dùng được. Hãy tải lại trang sau.
              </Callout>
            ) : (
              <ItemList>
                {waiting.map((campaign) => {
                  const own = campaign.organizer_id === session.user.id
                  const now = new Date()
                  const ended = campaign.ends_at !== null && new Date(campaign.ends_at) <= now
                  const due = !campaign.starts_at || new Date(campaign.starts_at) <= now
                  const advice = waitingAdvice(campaign, now)
                  return (
                    <ItemCard key={campaign.id}>
                      <CampaignHead campaign={campaign}>
                        <p className="mt-1 font-medium text-danger">{accountProblemLabel(campaign.account_problem)}</p>
                      </CampaignHead>
                      <Facts>
                        <Fact label="Ngày bắt đầu">
                          {campaign.starts_at ? formatDate(campaign.starts_at) : "Khi duyệt"}
                          {ended ? " (đã quá ngày kết thúc)" : due ? " (đã tới, đang chờ mở)" : ""}
                        </Fact>
                        <Fact label="Ngày kết thúc">{formatDate(campaign.ends_at)}</Fact>
                        <Fact label="Duyệt lúc">{formatDate(campaign.approved_at)}</Fact>
                        {campaign.organizer && (
                          <Fact label="Người tổ chức" wide>
                            <span className="flex flex-wrap items-center gap-2">
                              {campaign.organizer.display_name} (tên pháp lý: {campaign.organizer.legal_name})
                              <VerificationBadge status={campaign.organizer.verification_status} />
                            </span>
                          </Fact>
                        )}
                      </Facts>
                      <StatusHistory
                        events={statusEventsByCampaign.get(campaign.id) ?? []}
                        campaignTitle={campaign.title}
                      />
                      {advice.note && <Callout tone="warning">{advice.note}</Callout>}
                      {advice.sendBackReason === null ? null : own ? (
                        <Callout tone="warning">Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần xử lý.</Callout>
                      ) : (
                        <ActionForm
                          action={requestChanges.bind(null, campaign.id)}
                          confirm="Trả chiến dịch đã duyệt về cho người tổ chức chỉnh sửa? Chiến dịch sẽ phải gửi duyệt lại."
                          className="max-w-160 space-y-6 border-t border-border pt-6 print:hidden"
                        >
                          <input type="hidden" name="from_status" value="approved" />
                          <Field htmlFor={`waiting-reason-${campaign.id}`} label="Yêu cầu chỉnh sửa">
                            <textarea
                              id={`waiting-reason-${campaign.id}`}
                              name="reason"
                              className="field"
                              rows={4}
                              required
                              maxLength={2000}
                              defaultValue={advice.sendBackReason}
                            />
                          </Field>
                          <SubmitButton className="btn-secondary">Gửi yêu cầu</SubmitButton>
                        </ActionForm>
                      )}
                    </ItemCard>
                  )
                })}
              </ItemList>
            )}
          </AdminSection>
        )}

        {recovery !== null && recovery.length === 0 ? (
          <CompactEmptySection
            id="recovery"
            title="Cần xử lý trước khi mở"
            message="Không có chiến dịch nào cần xử lý trước khi mở."
          />
        ) : (
          <AdminSection
            id="recovery"
            title="Cần xử lý trước khi mở"
            count={recovery?.length}
            lead="Chiến dịch đã duyệt nhưng quá ngày kết thúc (dù tài khoản vẫn dùng được) hoặc bị tạm dừng trước ngày bắt đầu (chưa từng công khai và chưa có lượt ủng hộ). Bạn có thể yêu cầu chỉnh sửa để chủ chiến dịch cập nhật ngày, sửa nội dung hoặc thay tài khoản nhận tiền rồi gửi duyệt lại."
          >
            {recovery === null ? (
              <Callout tone="danger" title="Chưa tải được danh sách này.">
                Các phần khác của trang vẫn dùng được. Hãy tải lại trang sau.
              </Callout>
            ) : (
              <ItemList>
                {recovery.map((campaign) => {
                  const own = campaign.organizer_id === session.user.id
                  const isSuspended = campaign.recovery_kind === "suspended_before_start"
                  const advice = recoveryAdvice(campaign)
                  return (
                    <ItemCard key={campaign.id}>
                      <CampaignHead
                        campaign={campaign}
                        meta={
                          <span className="text-sm text-muted">
                            {isSuspended ? "Tạm dừng trước ngày bắt đầu" : "Đã duyệt nhưng quá ngày kết thúc"}
                          </span>
                        }
                      >
                        {campaign.account_problem !== null ? (
                          <p className="mt-1 font-medium text-danger">
                            {accountProblemLabel(campaign.account_problem)}
                          </p>
                        ) : !isSuspended ? (
                          <p className="mt-1 font-medium text-danger">
                            Chiến dịch đã quá ngày kết thúc nên hệ thống không tự mở.
                          </p>
                        ) : null}
                      </CampaignHead>
                      <Facts>
                        <Fact label="Ngày bắt đầu">
                          {campaign.starts_at ? formatDate(campaign.starts_at) : "Khi duyệt"}
                        </Fact>
                        <Fact label="Ngày kết thúc">
                          {formatDate(campaign.ends_at)}
                          {!isSuspended ? " (đã qua)" : ""}
                        </Fact>
                        <Fact label="Duyệt lúc">{formatDate(campaign.approved_at)}</Fact>
                        {isSuspended && campaign.review_note && (
                          <Fact label="Lý do tạm dừng" wide>
                            <span className="whitespace-pre-line">{campaign.review_note}</span>
                          </Fact>
                        )}
                        {campaign.organizer && (
                          <Fact label="Người tổ chức" wide>
                            <span className="flex flex-wrap items-center gap-2">
                              {campaign.organizer.display_name} (tên pháp lý: {campaign.organizer.legal_name})
                              <VerificationBadge status={campaign.organizer.verification_status} />
                            </span>
                          </Fact>
                        )}
                      </Facts>
                      <StatusHistory
                        events={statusEventsByCampaign.get(campaign.id) ?? []}
                        campaignTitle={campaign.title}
                      />
                      {advice.note && <Callout tone="warning">{advice.note}</Callout>}
                      {advice.sendBackReason === null ? null : own ? (
                        <Callout tone="warning">Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần xử lý.</Callout>
                      ) : (
                        <ActionForm
                          action={requestChanges.bind(null, campaign.id)}
                          confirm={
                            isSuspended
                              ? "Chuyển chiến dịch đang tạm dừng trước ngày bắt đầu về cho người tổ chức chỉnh sửa? Chiến dịch sẽ phải gửi duyệt lại."
                              : "Trả chiến dịch đã duyệt quá ngày kết thúc về cho người tổ chức chỉnh sửa? Chiến dịch sẽ phải gửi duyệt lại."
                          }
                          className="max-w-160 space-y-6 border-t border-border pt-6 print:hidden"
                        >
                          <input type="hidden" name="from_status" value={isSuspended ? "suspended" : "approved"} />
                          <Field htmlFor={`recovery-reason-${campaign.id}`} label="Yêu cầu chỉnh sửa">
                            <textarea
                              id={`recovery-reason-${campaign.id}`}
                              name="reason"
                              className="field"
                              rows={4}
                              required
                              maxLength={2000}
                              defaultValue={advice.sendBackReason || undefined}
                              placeholder={
                                advice.sendBackReason ? undefined : "Người tổ chức cần sửa gì trước khi gửi duyệt lại?"
                              }
                            />
                          </Field>
                          <SubmitButton className="btn-secondary">Gửi yêu cầu</SubmitButton>
                        </ActionForm>
                      )}
                    </ItemCard>
                  )
                })}
              </ItemList>
            )}
          </AdminSection>
        )}

        <AdminSection
          id="organizers"
          title="Xác minh người tổ chức"
          count={organizers.length}
          lead="Xác minh khi đã đối chiếu tên pháp lý với giấy tờ hoặc tài khoản ngân hàng. Nếu người tổ chức đổi tên sau khi trang này tải, thao tác sẽ bị từ chối để bạn xem lại."
        >
          {organizers.length === 0 ? (
            <EmptyState title="Không có hồ sơ nào chờ xác minh." />
          ) : (
            <ul className="divide-y divide-border card">
              {organizers.map((organizer) => {
                const own = organizer.user_id === session.user.id
                const statuses =
                  organizer.verification_status === "rejected"
                    ? (["verified"] as const)
                    : (["verified", "rejected"] as const)
                return (
                  <li key={organizer.user_id} className="flex flex-wrap items-center gap-4 p-4 sm:p-6">
                    <div className="min-w-0 flex-1 basis-60 text-sm">
                      <p className="text-base font-semibold break-words text-fg">{organizer.display_name}</p>
                      <p className="break-words text-fg">
                        Tên pháp lý: {organizer.legal_name} ·{" "}
                        {organizer.kind === "organization" ? "Tổ chức" : "Cá nhân"}
                        {organizer.phone ? ` · ${organizer.phone}` : ""}
                      </p>
                      <p className="mt-1">
                        <VerificationBadge status={organizer.verification_status} />
                      </p>
                    </div>
                    {own ? (
                      <Callout tone="warning">Đây là hồ sơ của bạn; một kiểm duyệt viên khác cần xác minh.</Callout>
                    ) : (
                      <div className="flex flex-wrap gap-2 print:hidden">
                        {statuses.map((status) => (
                          <ActionForm
                            key={status}
                            action={setVerification.bind(null, organizer.user_id)}
                            confirm={
                              status === "rejected" ? `Từ chối xác minh hồ sơ “${organizer.display_name}”?` : undefined
                            }
                          >
                            <input type="hidden" name="status" value={status} />
                            <input type="hidden" name="expected_legal_name" value={organizer.legal_name} />
                            <input type="hidden" name="expected_display_name" value={organizer.display_name} />
                            <input type="hidden" name="expected_kind" value={organizer.kind} />
                            <SubmitButton className={status === "verified" ? "btn-secondary" : "btn-danger"}>
                              {status === "verified" ? "Xác minh" : "Từ chối"}
                              <span className="sr-only">: {organizer.display_name}</span>
                            </SubmitButton>
                          </ActionForm>
                        ))}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </AdminSection>
      </AdminPage>
    </div>
  )
}

/** Compact 1-line status bar when an auxiliary moderation section has 0 items (DOS/Give#1120). */
function CompactEmptySection({ id, title, message }: { id: string; title: string; message: string }) {
  return (
    <section
      aria-labelledby={id}
      data-compact-empty="true"
      className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md bg-surface px-4 py-3"
    >
      <h2 id={id} className="flex scroll-mt-24 flex-wrap items-center gap-2 text-base font-semibold text-fg">
        <span>{title}</span>
        <Badge size="sm" className="bg-raised tabular-nums">
          0
        </Badge>
      </h2>
      <p className="text-sm text-muted">{message}</p>
    </section>
  )
}

/** Role-scoped summary of pending queues with 1-click jump links (DESIGN.md: flat .card, no nested bordered boxes). */
function TriageStrip({ items, failedCount }: { items: readonly AdminTriageItem[]; failedCount: number }) {
  const totalPending = items.reduce((sum, item) => sum + item.count, 0)
  const itemClassName =
    "flex min-h-11 items-center justify-between gap-3 rounded bg-surface px-3 py-2 transition-colors duration-150 hover:bg-border focus-visible:-outline-offset-2 motion-reduce:transition-none"

  return (
    <section aria-labelledby="triage" className="space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="triage" className="text-h2">
          Cần xử lý ngay
        </h2>
        {totalPending > 0 && (
          <p className="text-sm font-medium text-muted tabular-nums">
            {totalPending} mục · {items.length} hàng chờ
          </p>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted">
          {failedCount > 0
            ? `Chưa tải được ${failedCount} hàng chờ. Các danh sách bên dưới vẫn dùng được.`
            : "Không có hàng chờ tồn đọng."}
        </p>
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const badge = formatQueueBadge(item.count)
              const content = (
                <>
                  <span className="min-w-0 truncate text-sm font-medium text-fg">{item.label}</span>
                  {badge && (
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded bg-warning-soft px-2 text-xs font-semibold text-warning tabular-nums"
                      >
                        {badge}
                      </span>
                      <span className="sr-only"> ({item.count} mục chờ xử lý)</span>
                    </>
                  )}
                </>
              )

              return (
                <li key={item.id}>
                  {item.href.startsWith("#") ? (
                    <a href={item.href} className={itemClassName}>
                      {content}
                    </a>
                  ) : (
                    <Link href={item.href} className={itemClassName}>
                      {content}
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
          {failedCount > 0 && (
            <p className="text-sm text-muted">Chưa tải được {failedCount} hàng chờ khác; tải lại trang sau nếu cần.</p>
          )}
        </>
      )}
    </section>
  )
}

/** A campaign's type, title and a line under it, with AI screening and preview links on the right. */
function CampaignHead({
  campaign,
  meta,
  children,
}: {
  campaign: { id: string; type: CampaignType; title: string; slug: string }
  meta?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={campaign.type} />
          {meta}
        </div>
        <h3 className="mt-2 text-h3 break-words">{campaign.title}</h3>
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <ButtonLink
          href={`/admin/ai-screening?campaignId=${encodeURIComponent(campaign.id)}`}
          variant="secondary"
          className="min-h-11"
        >
          Thẩm định AI<span className="sr-only">: {campaign.title}</span>
        </ButtonLink>
        <ButtonLink href={`/chien-dich/${campaign.slug}`} variant="secondary" target="_blank" rel="noopener noreferrer">
          Xem trước<span className="sr-only">: {campaign.title} (mở thẻ mới)</span>
        </ButtonLink>
      </div>
    </div>
  )
}
