import { AccountStatusBadge, VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { RefCode } from "@/components/ui/RefCode"
import type { AdminAccountWorkbenchItem } from "@/lib/admin-accounts-workbench"
import { formatDate, formatVnd } from "@/lib/format"
import { ACCOUNT_KIND_LABELS, hostnameOf, VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"

import { Fact, Facts, ItemActions, ItemCard } from "../_components/ui"
import { reviewAccount } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Single receiving-account verification & governance card for `/admin/accounts`
 * (DOS/Give#466). Preserves 100% of the existing four-eyes `own` guard and all
 * `reviewAccount` server action forms (`verified`, `rejected`/`disabled`,
 * `pending` reopen).
 */
export function AccountGovernanceCard({ item }: { item: AdminAccountWorkbenchItem }) {
  const {
    account,
    bank,
    nameMatches,
    holder,
    boundCampaign,
    options,
    own,
    isPending,
    isBlockedPending,
    isReadyToVerify,
  } = item
  const organizer = account.organizer
  const status = account.verification_status

  return (
    <ItemCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-h3 break-words">
            {bank ? `${bank.shortName} – ${bank.name}` : account.bank_bin}{" "}
            <span className="font-medium text-fg tabular-nums">{account.account_number}</span>
          </h3>
          <p className="mt-1 text-sm text-muted">BIN {account.bank_bin ?? "—"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isPending && item.pendingWaitDays !== null && (
            <Badge tone={item.pendingWaitDays >= 3 ? "warning" : "neutral"} className="tabular-nums">
              {item.pendingWaitDays === 0 ? "Mới khai báo hôm nay" : `Chờ ${COUNT.format(item.pendingWaitDays)} ngày`}
            </Badge>
          )}
          {isPending && own && <Badge tone="warning">Kiểm tra bốn mắt</Badge>}
          {isPending && !own && isBlockedPending && <Badge tone="danger">Bị chặn xác minh</Badge>}
          {isReadyToVerify && <Badge tone="brand">Sẵn sàng xác minh</Badge>}
          <AccountStatusBadge status={status} />
          <ButtonLink
            href={`/admin/ai-screening?accountId=${encodeURIComponent(account.id)}`}
            variant="secondary"
            className="min-h-11"
          >
            Thẩm định AI / DOSafe
            <span className="sr-only">
              : {bank ? bank.shortName : (account.bank_bin ?? "")} {account.account_number ?? account.id}
            </span>
          </ButtonLink>
        </div>
      </div>

      <Facts columns={2}>
        <Fact label="Tên chủ tài khoản (người tổ chức khai)">
          <span className="flex flex-wrap items-center gap-2">
            {account.account_name}
            {nameMatches ? (
              <span className="text-sm text-muted">(tên khai trùng tên pháp lý)</span>
            ) : (
              <Badge tone="danger">✗ tên khai không trùng tên pháp lý</Badge>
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
              <>
                Sao kê công khai (người tổ chức cung cấp, chưa kiểm chứng; tên miền:{" "}
                <span className="font-semibold text-fg">{hostnameOf(account.public_statement_url)}</span>)
              </>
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
        {status === "pending" && (
          <Fact label="Giao dịch cần thấy" wide>
            Chuyển đi {formatVnd(VERIFICATION_TRANSFER_AMOUNT)}, nội dung <RefCode>{account.verification_code}</RefCode>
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
            <Callout tone="warning">Chưa xác minh được: {options.verifyBlocked}</Callout>
          )}
          {status === "pending" && !options.verifyBlocked && (
            <ActionForm
              action={reviewAccount.bind(null, account.id)}
              confirm="Xác minh tài khoản này? Sau đó người tổ chức có thể gắn nó với chiến dịch để nhận tiền."
              className="space-y-6"
            >
              <input type="hidden" name="decision" value="verified" />
              <input type="hidden" name="expected_code" value={account.verification_code} />
              <Field
                htmlFor={`sender-${account.id}`}
                label="Tên người chuyển trên giao dịch (đọc từ nguồn của ngân hàng)"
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
          )}
          {options.close && (
            <ActionForm
              action={reviewAccount.bind(null, account.id)}
              confirm={
                options.close === "rejected"
                  ? "Từ chối tài khoản này? Số tài khoản sẽ được giải phóng để khai báo lại."
                  : "Khóa tài khoản này? Chiến dịch đang gắn với nó sẽ không nhận được tiền ủng hộ mới."
              }
              className="space-y-4"
            >
              {/* Rejecting frees the number; an account that was ever bound can only be disabled. */}
              <input type="hidden" name="decision" value={options.close} />
              <Field
                htmlFor={`reason-${account.id}`}
                label={options.close === "rejected" ? "Từ chối" : "Khóa tài khoản"}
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
