import Link from "next/link"

import { AccountStatusBadge, StatusBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { BankIcon, ClockIcon, LinkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import {
  ACCOUNT_BINDING_FILTER_LABELS,
  ACCOUNT_BINDING_FILTERS,
  ACCOUNT_STATUS_FILTER_LABELS,
  ACCOUNT_STATUS_FILTERS,
  accountsWorkbenchHref,
  hasActiveAccountsFilters,
  type AccountBindingFilter,
  type AccountStatusFilter,
  type AccountsWorkbenchFilters,
  type AccountsWorkbenchSummary,
  type AccountWorkbenchItem,
  type EnrichedSwapRequest,
  type LegalNameParityStatus,
  type ReleaseReadinessState,
} from "@/lib/accounts-workbench"
import type { SwapStatus } from "@/lib/account-swaps"
import { bankLabel } from "@/lib/banks"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { ACCOUNT_KIND_LABELS, VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"
import type { OrganizerTingeeLink, TingeeUiConfig } from "@/lib/tingee-links"

import { buildMaskedBankAccountToastLabel } from "./AccountReadinessChecklist"
import { bindAccount, releaseAccount, startTingeeBankLink, unlinkTingeeBankLink } from "./actions"
import { TingeeLinkPanel } from "./TingeeLinkPanel"

export interface BindChoice {
  id: string
  title: string
  /** Why the campaign cannot take this account now, or null when it can. */
  disabledReason: string | null
}

const COUNT = new Intl.NumberFormat("vi-VN")

const PARITY_TONES: Record<LegalNameParityStatus, BadgeTone> = {
  exact_match: "brand",
  normalized_match: "brand",
  mismatch: "danger",
  missing: "warning",
  not_applicable: "neutral",
}

const RELEASE_TONES: Record<ReleaseReadinessState, BadgeTone> = {
  unbound: "neutral",
  releasable_immediately: "brand",
  releasable_if_no_tx: "info",
  releasable_on_terms: "warning",
  locked_active_campaign: "neutral",
}

const SWAP_TONES: Record<SwapStatus, BadgeTone> = {
  pending: "warning",
  approved: "brand",
  rejected: "danger",
  cancelled: "neutral",
}

const DEFAULT_TINGEE_UI_CONFIG: TingeeUiConfig = {
  configured: false,
  enabledBankBins: [],
}

/**
 * Multi-bank receiving accounts workbench with allowlisted status/binding/bank
 * filters, clean "Tất cả" reset, active & historical binding lifecycle panels,
 * legal-name parity indicators, and live account swap request tracker
 * (`/quan-ly/tai-khoan`, DOS/Give#454).
 *
 * Preserves 100% of existing account card capabilities: verification transfer
 * code copy, rejected/disabled review note, active binding details, campaign
 * bind form, and release action form.
 */
export function AccountLifecycleWorkbench({
  items,
  filteredItems,
  swaps,
  summary,
  filters,
  bindChoices,
  tingeeLinksByAccount = {},
  tingeeUiConfig = DEFAULT_TINGEE_UI_CONFIG,
  showFullWorkbench = true,
  firstBindableAccountId = null,
  firstAutoNotifyAccountId = null,
}: {
  items: readonly AccountWorkbenchItem[]
  filteredItems: readonly AccountWorkbenchItem[]
  swaps: readonly EnrichedSwapRequest[]
  summary: AccountsWorkbenchSummary
  filters: AccountsWorkbenchFilters
  bindChoices: readonly BindChoice[]
  tingeeLinksByAccount?: Readonly<Record<string, OrganizerTingeeLink>>
  tingeeUiConfig?: TingeeUiConfig
  /** When false (simple organizer with <= 2 accounts, no filters, no swaps), hides 3-row filter chips and empty swap tracker. */
  showFullWorkbench?: boolean
  firstBindableAccountId?: string | null
  firstAutoNotifyAccountId?: string | null
}) {
  const isFiltered = hasActiveAccountsFilters(filters)

  const statusCounts: Record<AccountStatusFilter, number> = {
    all: summary.totalAccounts,
    verified: summary.verifiedCount,
    pending: summary.pendingCount,
    rejected: summary.rejectedCount,
    disabled: summary.disabledCount,
  }

  const bindingCounts: Record<AccountBindingFilter, number> = {
    all: summary.totalAccounts,
    bound: summary.boundActiveCount,
    available: summary.readyToBindCount,
    released_history: summary.releasedHistoryAccountCount,
  }

  const showBankFilter = summary.bankOptions.length > 1 || filters.bank !== "all"

  const activeFilterLabels = [
    filters.status !== "all" ? `Xác minh: ${ACCOUNT_STATUS_FILTER_LABELS[filters.status]}` : null,
    filters.binding !== "all" ? `Gắn kết: ${ACCOUNT_BINDING_FILTER_LABELS[filters.binding]}` : null,
    filters.bank !== "all" ? `Ngân hàng: ${bankLabel(filters.bank)}` : null,
  ].filter((label): label is string => label !== null)

  return (
    <div className="min-w-0 space-y-10">
      <section aria-labelledby="accounts-heading" className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 id="accounts-heading" className="text-h2">
            Tài khoản đã khai báo ({COUNT.format(items.length)})
          </h2>
          {isFiltered && (
            <Link href={accountsWorkbenchHref()} className="inline-flex min-h-11 items-center text-sm link">
              Tất cả (xóa bộ lọc)
            </Link>
          )}
        </div>

        {isFiltered && activeFilterLabels.length > 0 && (
          <p data-print-active-filters="" className="hidden text-sm text-muted tabular-nums print:block">
            Đang lọc ({activeFilterLabels.length}): {activeFilterLabels.join(" · ")} (
            {COUNT.format(filteredItems.length)}/{COUNT.format(items.length)} tài khoản)
          </p>
        )}

        {showFullWorkbench && items.length > 0 && (
          <div className="space-y-3 rounded border border-border bg-surface/50 p-4">
            <nav aria-label="Lọc theo trạng thái xác minh" className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold text-muted">Xác minh:</span>
              {ACCOUNT_STATUS_FILTERS.map((status) => (
                <TagLink
                  key={status}
                  href={accountsWorkbenchHref({ ...filters, status })}
                  current={filters.status === status}
                >
                  <span>{ACCOUNT_STATUS_FILTER_LABELS[status]}</span>
                  <span className="tabular-nums">({COUNT.format(statusCounts[status])})</span>
                </TagLink>
              ))}
            </nav>

            <nav aria-label="Lọc theo trạng thái gắn chiến dịch" className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold text-muted">Gắn kết:</span>
              {ACCOUNT_BINDING_FILTERS.map((binding) => (
                <TagLink
                  key={binding}
                  href={accountsWorkbenchHref({ ...filters, binding })}
                  current={filters.binding === binding}
                >
                  <span>{ACCOUNT_BINDING_FILTER_LABELS[binding]}</span>
                  <span className="tabular-nums">({COUNT.format(bindingCounts[binding])})</span>
                </TagLink>
              ))}
            </nav>

            {showBankFilter && (
              <nav aria-label="Lọc theo ngân hàng" className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-xs font-semibold text-muted">Ngân hàng:</span>
                <TagLink href={accountsWorkbenchHref({ ...filters, bank: "all" })} current={filters.bank === "all"}>
                  <span>Tất cả</span>
                </TagLink>
                {summary.bankOptions.map((option) => (
                  <TagLink
                    key={option.bin}
                    href={accountsWorkbenchHref({ ...filters, bank: option.bin })}
                    current={filters.bank === option.bin}
                  >
                    <span>{option.label}</span>
                    <span className="tabular-nums">({COUNT.format(option.count)})</span>
                  </TagLink>
                ))}
                {filters.bank !== "all" && !summary.bankOptions.some((o) => o.bin === filters.bank) && (
                  <TagLink href={accountsWorkbenchHref(filters)} current>
                    <span>{bankLabel(filters.bank)}</span>
                    <span className="tabular-nums">(0)</span>
                  </TagLink>
                )}
              </nav>
            )}
          </div>
        )}

        {items.length === 0 ? (
          <EmptyState title="Bạn chưa khai báo tài khoản nào.">
            Khai báo tài khoản ở mục Khai báo tài khoản mới, rồi chuyển khoản xác minh để Give xác nhận tài khoản là của
            bạn.
          </EmptyState>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            level={3}
            title="Không có tài khoản nào khớp với bộ lọc hiện tại."
            action={
              <ButtonLink href={accountsWorkbenchHref()} variant="secondary">
                Tất cả tài khoản
              </ButtonLink>
            }
          >
            Hãy đặt lại bộ lọc để xem đầy đủ danh sách {COUNT.format(items.length)} tài khoản nhận tiền đã khai báo.
          </EmptyState>
        ) : (
          <ul className="space-y-4">
            {filteredItems.map((item) => (
              <AccountCard
                key={item.account.id}
                item={item}
                bindChoices={bindChoices}
                tingeeLink={tingeeLinksByAccount[item.account.id] ?? null}
                tingeeUiConfig={tingeeUiConfig}
                showFullWorkbench={showFullWorkbench}
                isBindTarget={item.account.id === firstBindableAccountId}
                isAutoNotifyTarget={item.account.id === firstAutoNotifyAccountId}
              />
            ))}
          </ul>
        )}
      </section>

      {showFullWorkbench && <SwapRequestsTracker swaps={swaps} />}
    </div>
  )
}

function AccountCard({
  item,
  bindChoices,
  tingeeLink,
  tingeeUiConfig,
  showFullWorkbench,
  isBindTarget,
  isAutoNotifyTarget,
}: {
  item: AccountWorkbenchItem
  bindChoices: readonly BindChoice[]
  tingeeLink: OrganizerTingeeLink | null
  tingeeUiConfig: TingeeUiConfig
  showFullWorkbench: boolean
  isBindTarget: boolean
  isAutoNotifyTarget: boolean
}) {
  const { account, activeBinding: holder, historicalBindings, legalNameParity, unusableReason, canBind } = item
  const anyBindable = bindChoices.some((c) => !c.disabledReason)
  const showParityBadge = showFullWorkbench || !legalNameParity.isParityOk
  const trimmedAccountNumber = (account.account_number ?? "").trim()

  return (
    <li className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 gap-4">
          <span
            aria-hidden
            className="hidden size-11 shrink-0 items-center justify-center rounded bg-surface text-muted sm:flex"
          >
            <BankIcon width={20} height={20} />
          </span>
          <div className="min-w-0 space-y-1">
            {/* The owner's own page: the full number (RLS keeps other users out). */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="min-w-0 text-h3 break-words text-fg">
                {item.bankName}
                {trimmedAccountNumber.length > 0 && (
                  <>
                    {" "}
                    · <span className="tabular-nums">{trimmedAccountNumber}</span>
                  </>
                )}
              </p>
              {trimmedAccountNumber.length > 0 && (
                <CopyButton
                  value={trimmedAccountNumber}
                  name={`số tài khoản ${item.bankName} ${trimmedAccountNumber}`}
                  toastLabel={buildMaskedBankAccountToastLabel(item.bankName, trimmedAccountNumber)}
                  className="min-h-11 px-3 text-sm print:hidden"
                />
              )}
            </div>
            <p className="break-words text-fg">{account.account_name}</p>
            {(showParityBadge || item.pendingSwapCount > 0) && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 pt-0.5">
                {showParityBadge && (
                  <Badge tone={PARITY_TONES[legalNameParity.status]} wrap>
                    {legalNameParity.label}
                  </Badge>
                )}
                {item.pendingSwapCount > 0 && (
                  <Badge tone="warning" wrap>
                    <span className="tabular-nums">{item.pendingSwapCount} yêu cầu đổi chờ duyệt</span>
                  </Badge>
                )}
              </div>
            )}
            <p className="text-sm text-muted">
              {account.account_kind ? ACCOUNT_KIND_LABELS[account.account_kind] : ""} · Khai báo ngày{" "}
              {formatDate(account.created_at)}
              {account.verified_at ? ` · Xác minh ngày ${formatDate(account.verified_at)}` : ""}
            </p>
            {account.public_statement_url && (
              <a
                href={account.public_statement_url}
                className="inline-flex min-h-11 items-center link"
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                Trang sao kê công khai
              </a>
            )}
          </div>
        </div>
        <AccountStatusBadge status={account.verification_status} />
      </div>

      {!legalNameParity.isParityOk && (
        <Callout tone="warning" title="Lưu ý đối chiếu tên pháp lý (tham khảo)">
          <p>{legalNameParity.detail}</p>
        </Callout>
      )}

      {account.verification_status === "pending" && account.verification_code && (
        <Callout tone="warning" title="Chuyển khoản xác minh">
          <p>
            Từ chính tài khoản này, chuyển{" "}
            <span className="font-semibold">{formatVnd(VERIFICATION_TRANSFER_AMOUNT)}</span> tới một tài khoản khác của
            bạn, với nội dung đúng là:
          </p>
          <p className="flex flex-wrap items-center justify-between gap-3">
            <RefCode size="lg">{account.verification_code}</RefCode>
            <CopyButton
              value={account.verification_code}
              name="nội dung chuyển khoản xác minh"
              className="min-h-11 print:hidden"
            />
          </p>
          <p className="text-sm text-muted">
            Give kiểm tra giao dịch trên sao kê của tài khoản rồi xác minh; nếu cần sẽ liên hệ để xem biên lai.
          </p>
        </Callout>
      )}

      {(account.verification_status === "rejected" || account.verification_status === "disabled") &&
        account.review_note && (
          <Callout tone="danger" className="break-words">
            Lý do: {account.review_note}
          </Callout>
        )}

      {holder && (
        <div className="space-y-2 border-t border-border pt-4 text-fg">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0">
              Đang gắn với chiến dịch{" "}
              <Link href={`/quan-ly/chien-dich/${holder.campaign_id}`} className="link">
                {holder.campaignTitle}
              </Link>{" "}
              từ ngày {formatDate(holder.bound_at)}.
            </p>
            {holder.campaignStatus && <StatusBadge status={holder.campaignStatus} />}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Badge tone={RELEASE_TONES[item.releaseReadiness.state]} wrap>
              {item.releaseReadiness.label}
            </Badge>
            <InfoTip
              id={`release-rule-info-${account.id}`}
              variant="help"
              label="Giải thích khi nào có thể nhả tài khoản khỏi chiến dịch"
            >
              {item.releaseReadiness.detail} Khi chiến dịch còn là bản nháp, hoặc được yêu cầu chỉnh sửa mà chưa nhận
              giao dịch nào, bạn có thể nhả tài khoản ngay; sau khi gửi duyệt, tài khoản chỉ được nhả khi chiến dịch đã
              hoàn tất phần tiền.
            </InfoTip>
          </div>
          {(account.verification_status === "disabled" || unusableReason) && (
            <p className="font-semibold text-danger">
              Chiến dịch này hiện không nhận được tiền ủng hộ qua tài khoản này.
            </p>
          )}
        </div>
      )}

      {holder && item.releaseReadiness.canRequestRelease && (
        <ActionForm
          action={releaseAccount.bind(null, account.id)}
          confirm="Nhả tài khoản này khỏi chiến dịch? Chiến dịch sẽ không còn tài khoản nhận cho đến khi bạn gắn tài khoản khác."
        >
          <SubmitButton className={buttonClass({ variant: "secondary" })}>Nhả tài khoản</SubmitButton>
        </ActionForm>
      )}

      {unusableReason && <Callout tone="warning">Tài khoản tạm không dùng được: {unusableReason}</Callout>}

      <TingeeLinkPanel
        id={isAutoNotifyTarget ? "auto-notify" : undefined}
        bankBin={account.bank_bin}
        bankName={item.bankName}
        isCrypto={account.channel === "crypto"}
        isVerifiedAndUsable={account.verification_status === "verified" && unusableReason === null}
        link={tingeeLink}
        tingeeUiConfig={tingeeUiConfig}
        startAction={startTingeeBankLink.bind(null, account.id)}
        unlinkAction={unlinkTingeeBankLink.bind(null, account.id)}
      />

      {canBind &&
        (bindChoices.length === 0 ? (
          <p className="border-t border-border pt-4 text-fg">
            Tạo chiến dịch, rồi quay lại đây để gắn tài khoản trước khi gửi duyệt.{" "}
            <Link href="/tao-chien-dich" className="link">
              Tạo chiến dịch
            </Link>
          </p>
        ) : (
          <div id={isBindTarget ? "bind-account" : undefined} className="max-w-160 border-t border-border pt-4">
            <ActionForm
              action={bindAccount.bind(null, account.id)}
              confirm="Gắn tài khoản này với chiến dịch đã chọn? Sau khi gửi duyệt, tài khoản chỉ được nhả khi chiến dịch đã xong hẳn phần tiền, hoặc khi chiến dịch được yêu cầu chỉnh sửa mà tài khoản chưa nhận giao dịch nào."
            >
              <label htmlFor={`campaign-${account.id}`} className="label">
                Gắn với chiến dịch
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <select
                  id={`campaign-${account.id}`}
                  name="campaign_id"
                  className="field sm:flex-1"
                  required
                  defaultValue=""
                  disabled={!anyBindable}
                >
                  <option value="" disabled>
                    Chọn chiến dịch
                  </option>
                  {bindChoices.map((choice) => (
                    <option key={choice.id} value={choice.id} disabled={Boolean(choice.disabledReason)}>
                      {choice.title}
                      {choice.disabledReason ? ` (${choice.disabledReason})` : ""}
                    </option>
                  ))}
                </select>
                {anyBindable && (
                  <SubmitButton className={buttonClass({ variant: "secondary", className: "shrink-0" })}>
                    Gắn tài khoản
                  </SubmitButton>
                )}
              </div>
              {!anyBindable && (
                <p className="hint">
                  Chỉ gắn được tài khoản với chiến dịch chưa kết thúc (kể cả bản nháp) và chưa có tài khoản nhận khác.
                </p>
              )}
            </ActionForm>
          </div>
        ))}

      {historicalBindings.length > 0 && (
        <div className="border-t border-border pt-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <LinkIcon width={16} height={16} />
            <span>Lịch sử gắn kết đã nhả / đã đổi ({COUNT.format(historicalBindings.length)})</span>
          </p>
          <ul className="mt-2 space-y-1.5 text-sm text-muted">
            {historicalBindings.map((binding) => (
              <li key={binding.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Link href={`/quan-ly/chien-dich/${binding.campaign_id}`} className="link">
                  {binding.campaignTitle}
                </Link>
                <span className="tabular-nums">
                  ({formatDate(binding.bound_at)} → {formatDate(binding.released_at)})
                </span>
                {binding.campaignStatus && <StatusBadge status={binding.campaignStatus} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  )
}

function SwapRequestsTracker({ swaps }: { swaps: readonly EnrichedSwapRequest[] }) {
  return (
    <section aria-labelledby="swap-requests-heading" className="min-w-0 space-y-4 border-t border-border pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="swap-requests-heading" className="text-h2">
          Yêu cầu đổi tài khoản ({COUNT.format(swaps.length)})
        </h2>
      </div>
      <p className="max-w-[68ch] text-sm text-muted">
        Theo dõi tiến độ các yêu cầu đổi tài khoản cho chiến dịch đang hoạt động, tạm dừng, cần chỉnh sửa đã có giao
        dịch, hoặc dự án còn cam kết chờ thanh toán. Yêu cầu mới được gửi trực tiếp trong trang quản lý từng chiến dịch.
      </p>

      {swaps.length === 0 ? (
        <EmptyState level={3} icon={<ClockIcon width={32} height={32} />} title="Chưa có yêu cầu đổi tài khoản nào.">
          Khi tài khoản đang gắn với chiến dịch gặp sự cố và không thể nhả trực tiếp, bạn có thể gửi yêu cầu đổi sang
          một tài khoản đã xác minh khác từ trang quản lý chiến dịch.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {swaps.map((swap) => (
            <li key={swap.id} className="min-w-0 space-y-2 card p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Link href={`/quan-ly/chien-dich/${swap.campaign_id}`} className="link font-semibold">
                      {swap.campaignTitle}
                    </Link>
                    {swap.campaignStatus && <StatusBadge status={swap.campaignStatus} />}
                  </div>
                  <p className="text-sm text-fg tabular-nums">
                    {swap.oldAccountLabel} → {swap.newAccountLabel}
                  </p>
                  <p className="text-xs text-muted tabular-nums">
                    Gửi lúc {formatDateTime(swap.created_at)}
                    {swap.decided_at ? ` · Xử lý lúc ${formatDateTime(swap.decided_at)}` : ""}
                  </p>
                </div>
                <Badge tone={SWAP_TONES[swap.status]} wrap>
                  {swap.statusLabel}
                </Badge>
              </div>
              {swap.reason && <p className="text-sm break-words text-fg">Lý do gửi: {swap.reason}</p>}
              {swap.status === "rejected" && swap.decision_note && (
                <Callout tone="danger" className="break-words">
                  Phản hồi tài chính: {swap.decision_note}
                </Callout>
              )}
              {swap.status === "approved" && swap.public_note && (
                <p className="text-sm break-words text-muted">Ghi chú công khai: {swap.public_note}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
