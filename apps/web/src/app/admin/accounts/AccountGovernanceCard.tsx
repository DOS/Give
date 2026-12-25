import { AccountStatusBadge, VerificationBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import type { AdminAccountWorkbenchItem } from "@/lib/admin-accounts-workbench"
import { formatDate, formatVnd } from "@/lib/format"
import { ACCOUNT_KIND_LABELS, hostnameOf, VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"

import { Fact, Facts, ItemActions, ItemCard } from "../_components/ui"
import { reviewAccount } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Single receiving-account verification & governance card for `/admin/accounts`
 * (DOS/Give#466, decluttered in DOS/Give#1026). Preserves 100% of the existing
 * four-eyes `own` guard and all `reviewAccount` server action forms
 * (`verified`, `rejected`/`disabled`, `pending` reopen).
 */
export function AccountGovernanceCard({
  item,
  canModerate = false,
}: {
  item: AdminAccountWorkbenchItem
  canModerate?: boolean
}) {
  const { account, bank, nameMatches, holder, boundCampaign, options, own, isPending } = item
  const organizer = account.organizer
  const status = account.verification_status
  const accountContextLabel = `${bank ? bank.shortName : (account.bank_bin ?? "")} ${account.account_number ?? account.id}`
  const trimmedVerificationCode = account.verification_code.trim()
  const organizerNotVerified =
    status === "pending" && Boolean(options.verifyBlocked) && organizer?.verification_status !== "verified"

  return (
    <ItemCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-h3 break-words">
            {bank ? `${bank.shortName} – ${bank.name}` : account.bank_bin}{" "}
            <span className="font-medium text-fg tabular-nums">{account.account_number}</span>
          </h3>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isPending && item.pendingWaitDays !== null && item.pendingWaitDays >= 3 && (
            <Badge tone="warning" wrap className="tabular-nums">
              Chờ {COUNT.format(item.pendingWaitDays)} ngày
            </Badge>
          )}
          <AccountStatusBadge status={status} />
          <ButtonLink
            href={`/admin/ai-screening?accountId=${encodeURIComponent(account.id)}`}
            variant="secondary"
            size="sm"
            className="min-h-11"
          >
            Kiểm tra AI
            <span className="sr-only">: {accountContextLabel}</span>
          </ButtonLink>
        </div>
      </div>

      {status === "pending" && (
        <div
          role="group"
          aria-label="Điều kiện đối chiếu xác minh"
          data-verification-checklist
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-surface px-4 py-3 text-sm text-fg"
        >
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
            <span aria-hidden="true" className="font-semibold text-primary">
              ✓
            </span>
            <span>{formatVnd(VERIFICATION_TRANSFER_AMOUNT)}</span>
          </span>
          {trimmedVerificationCode.length > 0 && (
            <>
              <span aria-hidden="true" className="text-muted">
                ·
              </span>
              <span className="inline-flex min-w-0 flex-wrap items-center gap-2 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="font-semibold text-primary">
                    ✓
                  </span>
                  <span>
                    Mã <RefCode>{trimmedVerificationCode}</RefCode>
                  </span>
                </span>
                <CopyButton
                  value={trimmedVerificationCode}
                  name={`mã xác minh ${trimmedVerificationCode}`}
                  toastLabel="mã xác minh"
                  className="min-h-11 px-3 text-sm print:hidden"
                />
              </span>
            </>
          )}
          <span aria-hidden="true" className="text-muted">
            ·
          </span>
          {account.channel === "crypto" || nameMatches ? (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span aria-hidden="true" className="font-semibold text-primary">
                ✓
              </span>
              <span>Khớp tên</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-semibold text-danger">
              <span aria-hidden="true">✗</span>
              <span>Chưa khớp tên</span>
            </span>
          )}
        </div>
      )}

      <Facts columns={2}>
        <Fact
          label={
            <div className="inline-flex items-center gap-1.5">
              <span>Chủ tài khoản</span>
              <InfoTip label="Lưu ý về tên chủ tài khoản do người tổ chức khai">
                Tên do người tổ chức tự khai báo, chưa được kiểm chứng. Cần đối chiếu đúng với tên người chuyển trên sao
                kê do ngân hàng phát hành.
              </InfoTip>
            </div>
          }
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            {account.account_name}
            {nameMatches ? (
              <span className="text-sm text-muted">(khớp tên pháp lý)</span>
            ) : (
              <Badge tone="danger" wrap>
                Không khớp tên pháp lý
              </Badge>
            )}
          </span>
        </Fact>
        <Fact label="Người tổ chức">
          {organizer ? (
            <span className="flex flex-wrap items-center gap-2">
              {organizer.display_name} (tên pháp lý: {organizer.legal_name})
              {organizer.phone ? ` · ${organizer.phone}` : ""}
              <VerificationBadge status={organizer.verification_status} />
            </span>
          ) : (
            "—"
          )}
        </Fact>
        <Fact label="Loại">{account.account_kind ? ACCOUNT_KIND_LABELS[account.account_kind] : "—"}</Fact>
        <Fact label="Khai báo">{formatDate(account.created_at)}</Fact>
        {account.public_statement_url && (
          <Fact
            wide
            label={
              <div className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
                <span>Link sao kê</span>
                <Badge tone="info" wrap className="break-all">
                  {hostnameOf(account.public_statement_url)}
                </Badge>
                <InfoTip label="Lưu ý về link sao kê do người tổ chức cung cấp">
                  Đường dẫn do người tổ chức tự cung cấp, chưa được kiểm chứng. Hãy kiểm tra tên miền chính thức của
                  ngân hàng trước khi mở.
                </InfoTip>
              </div>
            }
          >
            <a
              href={account.public_statement_url}
              className="link break-all"
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {account.public_statement_url}
              <span className="sr-only"> (mở thẻ mới)</span>
            </a>
          </Fact>
        )}
        {account.review_note && (
          <Fact label="Lý do" wide>
            {account.review_note}
          </Fact>
        )}
        {status === "verified" && <Fact label="Xác minh ngày">{formatDate(account.verified_at)}</Fact>}
        <Fact label="Chiến dịch đang gắn" wide>
          {holder ? (boundCampaign?.title ?? holder.campaign_id) : "Chưa gắn"}
        </Fact>
      </Facts>

      {own ? (
        <Callout tone="warning">Đây là tài khoản của bạn; một nhân viên khác cần xử lý.</Callout>
      ) : (
        <ItemActions>
          {status === "pending" && options.verifyBlocked && (
            <Callout tone="warning" className="sm:col-span-full">
              <p>Chưa xác minh được: {options.verifyBlocked}</p>
              {organizerNotVerified &&
                (canModerate ? (
                  <div>
                    <ButtonLink href="/admin#organizers" variant="secondary" size="sm" className="min-h-11">
                      Mở hồ sơ người tổ chức để duyệt →
                    </ButtonLink>
                  </div>
                ) : (
                  <p className="text-sm text-muted">
                    Cần kiểm duyệt viên hoặc quản trị viên duyệt hồ sơ người tổ chức trước.
                  </p>
                ))}
            </Callout>
          )}
          {status === "pending" && !options.verifyBlocked && (
            <details className="group" data-account-action="verify">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open:rotate-0 motion-reduce:transition-none"
                />
                <span>Xác minh tài khoản</span>
                <span className="sr-only">: {accountContextLabel}</span>
              </summary>
              <ActionForm
                action={reviewAccount.bind(null, account.id)}
                confirm="Xác minh tài khoản này? Sau đó người tổ chức có thể gắn nó với chiến dịch để nhận tiền."
                className="mt-4 space-y-6"
              >
                <input type="hidden" name="decision" value="verified" />
                <input type="hidden" name="expected_code" value={account.verification_code} />
                <Field
                  htmlFor={`sender-${account.id}`}
                  label="Tên người chuyển trên giao dịch"
                  info="Đọc đúng tên người chuyển hiển thị trên sao kê hoặc biên lai do ngân hàng phát hành."
                  infoLabel="Giải thích cách đọc tên người chuyển"
                >
                  <input id={`sender-${account.id}`} name="sender_name" className="field" required maxLength={120} />
                </Field>
                <Field htmlFor={`evidence-${account.id}`} label="Bằng chứng giao dịch xác minh">
                  <textarea
                    id={`evidence-${account.id}`}
                    name="evidence"
                    className="field"
                    rows={2}
                    required
                    maxLength={350}
                    placeholder="Mã giao dịch ngân hàng, ngày giờ, nguồn (trang sao kê của ngân hàng, biên lai đã đối chiếu)"
                  />
                </Field>
                <SubmitButton>Xác minh</SubmitButton>
              </ActionForm>
            </details>
          )}
          {options.close && (
            <details className="group" data-account-action={options.close}>
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open:rotate-0 motion-reduce:transition-none"
                />
                <span>{options.close === "rejected" ? "Từ chối" : "Khóa tài khoản"}</span>
                <span className="sr-only">: {accountContextLabel}</span>
              </summary>
              <ActionForm
                action={reviewAccount.bind(null, account.id)}
                confirm={
                  options.close === "rejected"
                    ? "Từ chối tài khoản này? Số tài khoản sẽ được giải phóng để khai báo lại."
                    : "Khóa tài khoản này? Chiến dịch đang gắn với nó sẽ không nhận được tiền ủng hộ mới."
                }
                className="mt-4 space-y-4"
              >
                {/* Rejecting frees the number; an account that was ever bound can only be disabled. */}
                <input type="hidden" name="decision" value={options.close} />
                <Field
                  htmlFor={`reason-${account.id}`}
                  label={options.close === "rejected" ? "Lý do từ chối" : "Lý do khóa tài khoản"}
                >
                  <textarea
                    id={`reason-${account.id}`}
                    name="reason"
                    className="field"
                    rows={2}
                    required
                    maxLength={1000}
                    placeholder="Lý do (người tổ chức sẽ thấy)"
                  />
                </Field>
                <SubmitButton className="btn-danger">{options.close === "rejected" ? "Từ chối" : "Khóa"}</SubmitButton>
              </ActionForm>
            </details>
          )}
          {options.reopen && (
            <ActionForm
              action={reviewAccount.bind(null, account.id)}
              confirm="Mở lại tài khoản để xác minh? Người tổ chức sẽ nhận mã xác minh mới."
              className="space-y-2"
            >
              <input type="hidden" name="decision" value="pending" />
              <p className="label">Mở lại</p>
              <p className="text-sm text-muted">Người tổ chức sẽ nhận mã xác minh mới.</p>
              <SubmitButton className="btn-secondary">Mở lại để xác minh</SubmitButton>
            </ActionForm>
          )}
        </ItemActions>
      )}
    </ItemCard>
  )
}
