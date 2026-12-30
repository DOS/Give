import Link from "next/link"

import { StatusBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { Progress } from "@/components/ui/Progress"
import {
  adminSponsorMatchStatusLabel,
  MIN_SPONSOR_MATCH_CAP_VND,
  SPONSOR_LOGO_URL_MAX,
  SPONSOR_NAME_MAX,
  SPONSOR_NAME_MIN,
  SPONSOR_NOTE_MAX,
  SPONSOR_TAGLINE_MAX,
  SPONSOR_WEBSITE_URL_MAX,
  validateOptionalHttpsUrl,
  type AdminSponsorMatchWorkbenchItem,
  type SponsorMatchStatus,
} from "@/lib/admin-matches-workbench"
import { formatDateTime, formatVnd, toVietnamLocalInput } from "@/lib/format"

import { Fact, Facts, ItemCard } from "../_components/ui"
import { reconcileSponsorMatch, updateSponsorMatchStatus, upsertSponsorMatch } from "./actions"
import { ReconcileMatchForm } from "./ReconcileMatchForm"

const MATCH_STATUS_TONES: Record<SponsorMatchStatus, BadgeTone> = {
  draft: "neutral",
  active: "brand",
  paused: "accent",
  closed_pending_transfer: "warning",
  fulfilled: "info",
  cancelled: "danger",
}

interface TransitionSpec {
  nextStatus: Exclude<SponsorMatchStatus, "fulfilled">
  label: string
  className: string
  confirm?: string
}

function transitionsFor(status: SponsorMatchStatus): readonly TransitionSpec[] {
  switch (status) {
    case "draft":
      return [
        { nextStatus: "active", label: "Kích hoạt", className: "btn-primary" },
        {
          nextStatus: "cancelled",
          label: "Hủy đợt",
          className: "btn-danger",
          confirm: "Hủy đợt tài trợ đối ứng này? Trạng thái Đã hủy không thể hoàn tác.",
        },
      ]
    case "active":
      return [
        { nextStatus: "paused", label: "Tạm dừng", className: "btn-secondary" },
        {
          nextStatus: "closed_pending_transfer",
          label: "Chốt đợt chờ chuyển khoản",
          className: "btn-primary",
          confirm: "Chốt đợt và chuyển sang trạng thái Chờ chuyển khoản từ nhà tài trợ?",
        },
        {
          nextStatus: "cancelled",
          label: "Hủy đợt",
          className: "btn-danger",
          confirm: "Hủy đợt tài trợ đối ứng này? Trạng thái Đã hủy không thể hoàn tác.",
        },
      ]
    case "paused":
      return [
        { nextStatus: "active", label: "Kích hoạt", className: "btn-primary" },
        {
          nextStatus: "closed_pending_transfer",
          label: "Chốt đợt chờ chuyển khoản",
          className: "btn-secondary",
          confirm: "Chốt đợt và chuyển sang trạng thái Chờ chuyển khoản từ nhà tài trợ?",
        },
        {
          nextStatus: "cancelled",
          label: "Hủy đợt",
          className: "btn-danger",
          confirm: "Hủy đợt tài trợ đối ứng này? Trạng thái Đã hủy không thể hoàn tác.",
        },
      ]
    case "closed_pending_transfer":
      return [
        { nextStatus: "active", label: "Kích hoạt lại", className: "btn-secondary" },
        {
          nextStatus: "cancelled",
          label: "Hủy đợt",
          className: "btn-danger",
          confirm: "Hủy đợt tài trợ đối ứng đang chờ chuyển khoản này? Không thể hoàn tác.",
        },
      ]
    default:
      return []
  }
}

/**
 * Per-match corporate sponsor matching governance & bank transfer
 * reconciliation card for `/admin/matches` (DOS/Give#491).
 */
export function SponsorMatchCard({ item }: { item: AdminSponsorMatchWorkbenchItem }) {
  const {
    match,
    own,
    isOpen,
    isReconcilable,
    isExhaustedActive,
    isExpiredActive,
    isReconciledFulfilled,
    isUnreconciledFulfilled,
    accrualPercent,
    candidateTransactions,
  } = item
  const transitions = transitionsFor(match.status)
  const statusTone: BadgeTone = isExhaustedActive
    ? "neutral"
    : isUnreconciledFulfilled
      ? "warning"
      : MATCH_STATUS_TONES[match.status]
  const statusLabel = adminSponsorMatchStatusLabel(item)
  const remainingCapVnd =
    typeof match.remaining_cap_vnd === "number" &&
    Number.isFinite(match.remaining_cap_vnd) &&
    match.remaining_cap_vnd >= 0
      ? Math.trunc(match.remaining_cap_vnd)
      : null
  const verifiedAmountVnd =
    isReconciledFulfilled &&
    typeof match.verified_amount_vnd === "number" &&
    Number.isFinite(match.verified_amount_vnd) &&
    match.verified_amount_vnd >= 0
      ? Math.trunc(match.verified_amount_vnd)
      : null
  const websiteValidation = match.sponsor_website_url
    ? validateOptionalHttpsUrl(match.sponsor_website_url, "Website nhà tài trợ", {
        maxLength: SPONSOR_WEBSITE_URL_MAX,
      })
    : null
  const safeWebsiteUrl = websiteValidation?.ok ? websiteValidation.value : null

  return (
    <ItemCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-h3 break-words">
            <Link href={`/chien-dich/${match.campaign_slug}`} className="link">
              {match.campaign_title}
            </Link>
            <StatusBadge status={match.campaign_status} />
          </h3>
          <p className="text-sm text-muted">
            Nhà tài trợ: <strong className="text-fg">{match.sponsor_name}</strong>
            {match.sponsor_tagline ? ` · ${match.sponsor_tagline}` : ""}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone="neutral" wrap className="tabular-nums">
            Tỷ lệ {match.ratio_num}:{match.ratio_den}
          </Badge>
          {isOpen && own && (
            <Badge tone="warning" wrap>
              Kiểm tra bốn mắt
            </Badge>
          )}
          {isExpiredActive && (
            <Badge data-admin-match-expired-badge tone="warning" wrap>
              Đã quá hạn đối ứng — cần chốt chuyển khoản
            </Badge>
          )}
          <Badge
            data-admin-match-status-badge
            tone={statusTone}
            wrap
            className={isExhaustedActive ? "border border-border" : undefined}
          >
            {statusLabel}
          </Badge>
        </div>
      </div>

      <Facts columns={4}>
        <Fact label="Hạn mức cam kết">
          <span className="font-medium tabular-nums">{formatVnd(match.match_cap_vnd)}</span>
        </Fact>
        <Fact label="Cộng đồng đủ điều kiện">
          <span className="tabular-nums">{formatVnd(match.eligible_community_vnd)}</span>
        </Fact>
        <Fact label="Cam kết đối ứng tích lũy">
          <span className="font-medium tabular-nums">
            {formatVnd(match.matched_commitment_vnd)} ({accrualPercent}%)
          </span>
        </Fact>
        <Fact label="Hạn mức còn lại">
          <span className="tabular-nums">{remainingCapVnd !== null ? formatVnd(remainingCapVnd) : "—"}</span>
        </Fact>
        <Fact label="Thời gian áp dụng" wide>
          <span className="tabular-nums">
            {formatDateTime(match.starts_at)} →{" "}
            {match.ends_at ? formatDateTime(match.ends_at) : "Không giới hạn ngày kết thúc"}
          </span>
          {safeWebsiteUrl && (
            <span className="mt-1 block text-sm">
              Website:{" "}
              <a href={safeWebsiteUrl} target="_blank" rel="noopener noreferrer" className="link break-all">
                {safeWebsiteUrl}
              </a>
            </span>
          )}
        </Fact>
      </Facts>

      <div className="space-y-1">
        <Progress
          value={accrualPercent}
          max={100}
          size="md"
          track="surface"
          tone="primary"
          aria-label={`Tiến độ đối ứng của ${match.sponsor_name}`}
        />
      </div>

      {match.status === "fulfilled" && (
        <div className="space-y-4 rounded-md border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-medium text-fg">Hồ sơ đối soát sao kê ngân hàng (chỉ đọc)</h4>
            <Link href={`/chien-dich/${match.campaign_slug}/sao-ke`} className="text-sm link print:hidden">
              Xem sao kê công khai →
            </Link>
          </div>
          {isUnreconciledFulfilled && (
            <Callout tone="warning" data-admin-match-unreconciled-callout>
              Đợt này đang ở trạng thái hoàn tất nhưng chưa ghi nhận số tiền thực nhận đã đối soát trên sao kê ngân
              hàng. Hệ thống không tính đợt này vào số đợt đã đối soát sao kê và tổng thực nhận đã đối soát cho đến khi
              dữ liệu đối soát sao kê được xác minh đầy đủ.
            </Callout>
          )}
          <Facts columns={3}>
            <Fact label="Thực nhận đã đối soát">
              {verifiedAmountVnd !== null ? (
                <span className="font-semibold text-primary tabular-nums">{formatVnd(verifiedAmountVnd)}</span>
              ) : (
                <span className="font-medium text-warning">Chưa ghi nhận</span>
              )}
            </Fact>
            <Fact label="Cộng đồng đủ điều kiện lúc chốt">
              <span className="tabular-nums">
                {match.eligible_at_fulfillment_vnd !== null ? formatVnd(match.eligible_at_fulfillment_vnd) : "—"}
              </span>
            </Fact>
            <Fact label="Ngày ghi sổ giao dịch">
              <span className="tabular-nums">{formatDateTime(match.settlement_booked_at)}</span>
            </Fact>
            <Fact label="Hoàn tất đối soát lúc">
              <span className="tabular-nums">{formatDateTime(match.fulfilled_at)}</span>
            </Fact>
            <Fact label="Ghi chú đối soát" wide>
              {match.reconciliation_note ?? "—"}
            </Fact>
          </Facts>
        </div>
      )}

      {match.status === "cancelled" && (
        <p className="text-sm text-muted">
          Đợt tài trợ đối ứng đã hủy (cập nhật lúc{" "}
          <span className="tabular-nums">{formatDateTime(match.updated_at)}</span>
          ).{match.reconciliation_note ? ` Ghi chú: ${match.reconciliation_note}` : ""}
        </p>
      )}

      {isOpen &&
        (own ? (
          <Callout tone="warning">
            Bạn là người tổ chức chiến dịch này — cần nhân sự tài chính khác thao tác/đối soát.
          </Callout>
        ) : (
          <div className="space-y-4 border-t border-border pt-6 print:hidden">
            {transitions.length > 0 && (
              <details
                className="group/status-match rounded-md border border-border bg-surface/50 p-4"
                data-match-action="status"
              >
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon
                    width={20}
                    height={20}
                    className="shrink-0 -rotate-90 transition-transform duration-150 group-open/status-match:rotate-0 motion-reduce:transition-none"
                  />
                  <span>Chuyển trạng thái đợt tài trợ</span>
                  <span className="sr-only">: {match.sponsor_name}</span>
                </summary>
                <ActionForm action={updateSponsorMatchStatus.bind(null, match.id)} className="mt-4 space-y-3">
                  <input type="hidden" name="campaign_slug" value={match.campaign_slug} />
                  <Field htmlFor={`status-reason-${match.id}`} label="Ghi chú chuyển trạng thái (không bắt buộc)">
                    <input
                      id={`status-reason-${match.id}`}
                      name="reason"
                      className="field"
                      maxLength={SPONSOR_NOTE_MAX}
                      placeholder="Ví dụ: Đã hết hạn đợt tài trợ, chuyển chờ nhà tài trợ chuyển khoản."
                    />
                  </Field>
                  <div className="flex flex-wrap gap-3">
                    {transitions.map((t) => (
                      <SubmitButton
                        key={t.nextStatus}
                        name="status"
                        value={t.nextStatus}
                        className={t.className}
                        confirm={t.confirm}
                      >
                        {t.label}
                      </SubmitButton>
                    ))}
                  </div>
                </ActionForm>
              </details>
            )}

            <details
              className="group/edit-match rounded-md border border-border bg-surface/50 p-4"
              data-match-action="edit"
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded font-medium text-fg transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/edit-match:rotate-0 motion-reduce:transition-none"
                />
                <span>Chỉnh sửa thông tin đợt tài trợ ({match.sponsor_name})</span>
              </summary>
              <ActionForm action={upsertSponsorMatch} className="mt-4 space-y-4">
                <input type="hidden" name="match_id" value={match.id} />
                <input type="hidden" name="campaign_id" value={match.campaign_id} />
                <input type="hidden" name="campaign_slug" value={match.campaign_slug} />
                <input type="hidden" name="status" value={match.status} />

                <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                  <Field htmlFor={`edit-name-${match.id}`} label="Tên nhà tài trợ">
                    <input
                      id={`edit-name-${match.id}`}
                      name="sponsor_name"
                      className="field"
                      required
                      minLength={SPONSOR_NAME_MIN}
                      maxLength={SPONSOR_NAME_MAX}
                      defaultValue={match.sponsor_name}
                    />
                  </Field>
                  <Field htmlFor={`edit-cap-${match.id}`} label="Hạn mức cam kết (VND, tối thiểu 100.000 ₫)">
                    <input
                      id={`edit-cap-${match.id}`}
                      name="match_cap_vnd"
                      className="field tabular-nums"
                      required
                      defaultValue={String(match.match_cap_vnd)}
                      placeholder={String(MIN_SPONSOR_MATCH_CAP_VND)}
                    />
                  </Field>
                  <Field htmlFor={`edit-tagline-${match.id}`} label="Khẩu hiệu (không bắt buộc)">
                    <input
                      id={`edit-tagline-${match.id}`}
                      name="sponsor_tagline"
                      className="field"
                      maxLength={SPONSOR_TAGLINE_MAX}
                      defaultValue={match.sponsor_tagline ?? ""}
                    />
                  </Field>
                  <Field htmlFor={`edit-website-${match.id}`} label="Website nhà tài trợ (https://, không bắt buộc)">
                    <input
                      id={`edit-website-${match.id}`}
                      name="sponsor_website_url"
                      type="url"
                      className="field"
                      maxLength={SPONSOR_WEBSITE_URL_MAX}
                      defaultValue={match.sponsor_website_url ?? ""}
                      placeholder="https://example.vn"
                    />
                  </Field>
                  <Field htmlFor={`edit-logo-${match.id}`} label="URL logo (https://, không bắt buộc)">
                    <input
                      id={`edit-logo-${match.id}`}
                      name="sponsor_logo_url"
                      type="url"
                      className="field"
                      maxLength={SPONSOR_LOGO_URL_MAX}
                      defaultValue={match.sponsor_logo_url ?? ""}
                      placeholder="https://example.vn/logo.png"
                    />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field htmlFor={`edit-starts-${match.id}`} label="Bắt đầu (giờ VN)">
                      <input
                        id={`edit-starts-${match.id}`}
                        name="starts_at"
                        type="datetime-local"
                        className="field tabular-nums"
                        required
                        defaultValue={toVietnamLocalInput(match.starts_at)}
                      />
                    </Field>
                    <Field htmlFor={`edit-ends-${match.id}`} label="Kết thúc (giờ VN, tùy chọn)">
                      <input
                        id={`edit-ends-${match.id}`}
                        name="ends_at"
                        type="datetime-local"
                        className="field tabular-nums"
                        defaultValue={toVietnamLocalInput(match.ends_at)}
                      />
                    </Field>
                  </div>
                </div>

                <SubmitButton className="btn-secondary">Lưu thay đổi đợt tài trợ</SubmitButton>
              </ActionForm>
            </details>

            {isReconcilable && (
              <ReconcileMatchForm
                matchId={match.id}
                campaignSlug={match.campaign_slug}
                matchCapVnd={match.match_cap_vnd}
                matchedCommitmentVnd={match.matched_commitment_vnd}
                candidates={candidateTransactions}
                action={reconcileSponsorMatch.bind(null, match.id)}
              />
            )}
          </div>
        ))}
    </ItemCard>
  )
}
