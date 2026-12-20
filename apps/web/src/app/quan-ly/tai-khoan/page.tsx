import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import {
  ACCOUNTS_MAX_ROWS,
  accountsExportFilename,
  accountsExportHref,
  accountsWorkbenchHref,
  buildDecree93ReadinessChecklist,
  CAMPAIGNS_MAX_ROWS,
  DECREE_93_ADVISORY_NOTE,
  fetchAccountsWorkbenchData,
  filterAccountWorkbenchItems,
  hasActiveAccountsFilters,
  parseAccountsWorkbenchFilters,
  SWAPS_MAX_ROWS,
  type AccountsWorkbenchData,
  type ChecklistTone,
} from "@/lib/accounts-workbench"
import { requireSession } from "@/lib/auth/session"
import { activeBinding, bindRefusalReason, MAX_PENDING_ACCOUNTS, normalizePersonName } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"
import {
  fetchMyOrganizerTingeeProfile,
  fetchMyTingeeLinkSummary,
  normalizeVnMobilePhone,
  type OrganizerTingeeLink,
  type OrganizerTingeeProfile,
  type TingeeUiConfig,
} from "@/lib/tingee-links"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { cn } from "@/lib/utils"
import { isTingeeLinkableBankBin } from "@/server/channels/tingee/banks"
import { isTingeeConfigured, loadTingeeConfig } from "@/server/channels/tingee/config"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"
import { checkInputClass, checkLabelClass } from "../_components/Panel"

import { AccountLifecycleWorkbench, type BindChoice } from "./AccountLifecycleWorkbench"
import {
  AccountReadinessChecklist,
  buildFirstAccountInfoCopy,
  type AccountReadinessMetrics,
  type PendingVerificationPreview,
} from "./AccountReadinessChecklist"
import { registerAccount } from "./actions"
import { buildBankSelectInfoCopy, buildBankSelectModel } from "./bank-select-groups"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Tài khoản nhận tiền",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

const CHECKLIST_TONE_MAP: Record<ChecklistTone, BadgeTone> = {
  pass: "brand",
  warning: "warning",
  danger: "danger",
  neutral: "neutral",
}

/**
 * Organizer Receiving Accounts & Lifecycle Workbench (`/quan-ly/tai-khoan`,
 * DOS/Give#454, UX Wave 2B DOS/Give#1033).
 *
 * Security, privacy & Decree 93 invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params (`status`, `binding`, `bank`) before
 *   passing `returnPath` to `requireSession`.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`.
 * - Non-auth DB/RPC errors fail closed to `error.tsx` (never swallowed into
 *   fake `0` counts or empty lists).
 */
export default async function MyAccountsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolvedSearch = searchParams ? await searchParams : {}
  const filters = parseAccountsWorkbenchFilters(resolvedSearch)
  const returnPath = accountsWorkbenchHref(filters)
  const session = await requireSession(returnPath)

  const tingeeConfig = isTingeeConfigured() ? loadTingeeConfig() : null

  const db = dbAs(session.accessToken)
  let data: AccountsWorkbenchData
  let tingeeLinksByAccount: Record<string, OrganizerTingeeLink> = {}
  let hasAnyTingeeLink = false
  let organizerTingeeProfile: OrganizerTingeeProfile | null = null
  try {
    data = await fetchAccountsWorkbenchData(db, session.user.id)
    if (data.organizer && data.accounts.length > 0) {
      const accountIds = data.accounts.map((a) => a.id)
      const [linkSummary, profile] = await Promise.all([
        fetchMyTingeeLinkSummary(db, accountIds),
        tingeeConfig?.autoProvisionSubMerchant
          ? fetchMyOrganizerTingeeProfile(db, session.user.id)
          : Promise.resolve(null),
      ])
      tingeeLinksByAccount = linkSummary.linksByAccount
      hasAnyTingeeLink = linkSummary.hasAnyLink
      organizerTingeeProfile = profile
    }
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const hasExistingSubMerchant = Boolean(organizerTingeeProfile?.tingeeMerchantId) || hasAnyTingeeLink
  const needsValidPhone = Boolean(
    tingeeConfig?.autoProvisionSubMerchant &&
    data.organizer &&
    data.accounts.length > 0 &&
    !hasExistingSubMerchant &&
    normalizeVnMobilePhone(organizerTingeeProfile?.phone) === null
  )
  const tingeeUiConfig: TingeeUiConfig =
    tingeeConfig && (tingeeConfig.merchantId !== undefined || tingeeConfig.autoProvisionSubMerchant)
      ? {
          configured: true,
          enabledBankBins: [...tingeeConfig.enabledBankBins].filter((bin) => isTingeeLinkableBankBin(bin)),
          ...(needsValidPhone ? { needsValidPhone: true } : {}),
        }
      : { configured: false, enabledBankBins: [] }
  const rawTingeeParam = Array.isArray(resolvedSearch.tingee) ? resolvedSearch.tingee[0] : resolvedSearch.tingee
  const returnedFromTingee = tingeeUiConfig.configured && rawTingeeParam === "returned"
  const realtimeSummary: PublicTingeeRealtimeSummary = tingeeUiConfig.configured
    ? getPublicTingeeRealtimeSummary()
    : SAFE_MODE_TINGEE_SUMMARY
  const bankSelectModel = buildBankSelectModel(tingeeUiConfig)
  const bankSelectInfoCopy = buildBankSelectInfoCopy(bankSelectModel)
  const firstAccountInfoCopy = buildFirstAccountInfoCopy(realtimeSummary)

  const { organizer, accounts, campaigns, swaps, items, summary, isTruncated, truncationFlags } = data

  if (!organizer) {
    return (
      <MePage section="accounts">
        <PageHeader title="Tài khoản nhận tiền" />
        <EmptyState
          level={2}
          title="Bạn chưa có hồ sơ người tổ chức."
          action={<ButtonLink href="/tao-chien-dich">Tạo hồ sơ</ButtonLink>}
        >
          Bạn cần tạo hồ sơ người tổ chức (tên pháp lý trùng với tên chủ tài khoản ngân hàng) trước khi khai báo tài
          khoản nhận.
        </EmptyState>
      </MePage>
    )
  }

  // Only the organizer's own accounts can be bound to their campaigns, so
  // their bindings tell which campaigns already have an account.
  const campaignsWithAccount = new Set(
    accounts.map((a) => activeBinding(a)?.campaign_id).filter((id): id is string => Boolean(id))
  )
  const bindChoices: BindChoice[] = campaigns.map((c) => ({
    id: c.id,
    title: c.title,
    disabledReason: bindRefusalReason(c.status, campaignsWithAccount.has(c.id)),
  }))

  const filteredItems = filterAccountWorkbenchItems(items, filters)
  const isFiltered = hasActiveAccountsFilters(filters)
  const showFullWorkbench = summary.totalAccounts >= 3 || isFiltered || swaps.length > 0
  const isFirstTimeZeroAccounts = summary.totalAccounts === 0 && !showFullWorkbench
  const exportHref = accountsExportHref(filters)
  const exportFilename = accountsExportFilename(filters)

  const enabledRealtimeBins = new Set(realtimeSummary.enabledBanks.map((bank) => bank.bankBin))
  let usableVerifiedAccounts = 0
  let realtimeLinkedAccounts = 0
  let realtimePendingAccounts = 0
  let realtimeEligibleVerifiedAccounts = 0
  let statementOnlyVerifiedAccounts = 0

  for (const item of items) {
    const isUsableVerified = item.account.verification_status === "verified" && item.unusableReason === null
    if (!isUsableVerified) continue

    usableVerifiedAccounts += 1
    const link = tingeeLinksByAccount[item.account.id]
    const bankEligible =
      realtimeSummary.isRealtimeEnabled &&
      item.account.channel !== "crypto" &&
      item.account.bank_bin !== null &&
      enabledRealtimeBins.has(item.account.bank_bin)

    if (realtimeSummary.isRealtimeEnabled && bankEligible && link?.status === "active") {
      realtimeLinkedAccounts += 1
    } else if (realtimeSummary.isRealtimeEnabled && bankEligible && link?.status === "pending") {
      realtimePendingAccounts += 1
    }

    if (bankEligible) {
      realtimeEligibleVerifiedAccounts += 1
    } else if (item.account.channel !== "crypto") {
      statementOnlyVerifiedAccounts += 1
    }
  }

  const readinessMetrics: AccountReadinessMetrics = {
    totalAccounts: summary.totalAccounts,
    verifiedAccounts: summary.verifiedCount,
    usableVerifiedAccounts,
    pendingAccounts: summary.pendingCount,
    boundActiveAccounts: summary.boundActiveCount,
    readyToBindAccounts: summary.readyToBindCount,
    realtimeLinkedAccounts,
    realtimePendingAccounts,
    realtimeEligibleVerifiedAccounts,
    statementOnlyVerifiedAccounts,
    campaignCount: campaigns.length,
  }

  const firstPendingItem = items.find(
    (item) => item.account.verification_status === "pending" && Boolean(item.account.verification_code)
  )
  const pendingVerification: PendingVerificationPreview | null = firstPendingItem?.account.verification_code
    ? {
        accountId: firstPendingItem.account.id,
        bankName: firstPendingItem.bankName,
        accountNumber: firstPendingItem.account.account_number,
        verificationCode: firstPendingItem.account.verification_code,
      }
    : null

  const anyBindable = bindChoices.some((c) => !c.disabledReason)
  const firstBindableItem = anyBindable ? filteredItems.find((item) => item.canBind) : undefined
  const bindTargetHref = firstBindableItem ? "#bind-account" : "#accounts-heading"

  const firstAutoNotifyItem = realtimeSummary.isRealtimeEnabled
    ? filteredItems.find((item) => {
        const isUsableVerified = item.account.verification_status === "verified" && item.unusableReason === null
        if (!isUsableVerified || item.account.channel === "crypto" || !item.account.bank_bin) return false
        if (!enabledRealtimeBins.has(item.account.bank_bin)) return false
        const link = tingeeLinksByAccount[item.account.id]
        return link?.status !== "active"
      })
    : undefined
  const autoNotifyHref = firstAutoNotifyItem ? "#auto-notify" : "#accounts-heading"

  const decreeItems = summary.totalAccounts > 0 ? buildDecree93ReadinessChecklist(organizer, summary) : []
  const hasDecreeDanger = decreeItems.some((item) => item.tone === "danger")
  const decreePassCount = decreeItems.filter((item) => item.tone === "pass").length
  const nextStepCoversUnverifiedOrganizer =
    !isFirstTimeZeroAccounts &&
    ((summary.pendingCount > 0 && usableVerifiedAccounts === 0) ||
      (summary.verifiedCount > 0 && usableVerifiedAccounts === 0))

  const headerActions = showFullWorkbench ? (
    <div className="flex flex-wrap items-center gap-2">
      <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
        <DownloadIcon aria-hidden />
        <span>{isFiltered ? "Tải CSV đang lọc" : "Tải CSV kiểm toán"}</span>
      </a>
      <ButtonLink href="/quan-ly/sao-ke" variant="secondary" size="sm">
        Tải sao kê
      </ButtonLink>
    </div>
  ) : summary.totalAccounts > 0 ? (
    <ButtonLink href="/quan-ly/sao-ke" variant="secondary" size="sm">
      Tải sao kê
    </ButtonLink>
  ) : undefined

  const newAccountSection = (
    <section
      aria-labelledby="new-account-heading"
      className={isFirstTimeZeroAccounts ? "min-w-0" : "min-w-0 border-t border-border pt-8"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="new-account-heading" className="text-h2">
          Khai báo tài khoản mới
        </h2>
        {isFirstTimeZeroAccounts && <Badge tone="info">Bước tiếp theo</Badge>}
      </div>
      <div className="mt-2 flex items-start gap-1.5">
        <p className="max-w-[68ch] text-fg">
          Dùng tài khoản ngân hàng đứng tên bạn, tách riêng khỏi tài khoản chi tiêu cá nhân.
        </p>
        <InfoTip
          id="new_account_separate_info"
          variant="info"
          label="Giải thích yêu cầu dùng tài khoản riêng khi gây quỹ"
          className="mt-0.5 shrink-0"
        >
          Tách riêng giúp sao kê minh bạch, không lẫn giao dịch cá nhân. Với chiến dịch thiên tai, dịch bệnh hoặc sự cố,
          mỗi chiến dịch cần một tài khoản riêng.
        </InfoTip>
      </div>
      <ActionForm action={registerAccount} resetOnSuccess className="mt-6 max-w-160 space-y-6">
        <div>
          {bankSelectModel.grouped && bankSelectInfoCopy ? (
            <div className="mb-2 flex items-center gap-1.5">
              <label htmlFor="bank_bin" className="block text-sm font-medium text-fg">
                Ngân hàng
              </label>
              <InfoTip
                id="bank_bin_info"
                variant="help"
                label="Giải thích các nhóm ngân hàng hỗ trợ báo tiền tự động và tải sao kê"
              >
                {bankSelectInfoCopy}
              </InfoTip>
            </div>
          ) : (
            <label htmlFor="bank_bin" className="label">
              Ngân hàng
            </label>
          )}
          <select
            id="bank_bin"
            name="bank_bin"
            className="field"
            required
            defaultValue=""
            aria-describedby={bankSelectModel.grouped && bankSelectInfoCopy ? "bank_bin_info" : undefined}
          >
            <option value="" disabled>
              Chọn ngân hàng
            </option>
            {bankSelectModel.grouped
              ? bankSelectModel.groups.map((group) => (
                  <optgroup key={group.key} label={group.label}>
                    {group.options.map((option) => (
                      <option key={option.bin} value={option.bin}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                ))
              : bankSelectModel.flatOptions.map((option) => (
                  <option key={option.bin} value={option.bin}>
                    {option.label}
                  </option>
                ))}
          </select>
        </div>
        <div>
          <label htmlFor="account_number" className="label">
            Số tài khoản
          </label>
          <input
            id="account_number"
            name="account_number"
            className="field"
            required
            autoComplete="off"
            maxLength={30}
          />
        </div>
        <div>
          <label htmlFor="account_name" className="label">
            Tên chủ tài khoản
          </label>
          <input
            id="account_name"
            name="account_name"
            className="field"
            required
            maxLength={120}
            aria-describedby="account_name_hint"
            defaultValue={normalizePersonName(organizer.legal_name)}
          />
          <p id="account_name_hint" className="hint">
            Đúng như ngân hàng hiển thị; phải trùng với tên pháp lý (không phân biệt dấu và hoa thường).
          </p>
        </div>
        <div>
          <label htmlFor="account_kind" className={cn(checkLabelClass, "cursor-pointer items-start py-2")}>
            <input
              id="account_kind"
              type="checkbox"
              name="account_kind"
              value="transparent_charity"
              className={cn(checkInputClass, "mt-0.5 cursor-pointer")}
            />
            <span>Đây là tài khoản thiện nguyện mở riêng có sao kê công khai từ ngân hàng (VD: tài khoản 4 số MB)</span>
          </label>
        </div>
        <div>
          <label htmlFor="public_statement_url" className="label">
            Trang sao kê công khai (nếu có)
          </label>
          <input
            id="public_statement_url"
            name="public_statement_url"
            type="url"
            className="field"
            maxLength={500}
            placeholder="https://"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton className={buttonClass()}>Khai báo tài khoản</SubmitButton>
          <span className="inline-flex items-center gap-1.5 text-sm text-muted">
            <span>Lưu ở trạng thái chờ xác minh</span>
            <InfoTip
              id="register_account_next_steps_info"
              variant="info"
              label="Giải thích các bước xác minh và cập nhật giao dịch sau khi khai báo tài khoản"
            >
              {firstAccountInfoCopy.text}
            </InfoTip>
          </span>
        </div>
      </ActionForm>
    </section>
  )

  return (
    <MePage section="accounts">
      <PageHeader title="Tài khoản nhận tiền" actions={headerActions}>
        Tiền ủng hộ đi thẳng vào tài khoản ngân hàng của bạn; Give không giữ tiền.
      </PageHeader>

      {returnedFromTingee && (
        <Callout tone="info" title="Đã quay lại từ trang xác nhận ngân hàng">
          <p>
            Give đang chờ ngân hàng gửi xác nhận kết nối tự động. Trạng thái sẽ tự cập nhật sau ít phút — bạn có thể tải
            lại trang để kiểm tra.
          </p>
        </Callout>
      )}

      {isTruncated && (
        <Callout tone="warning" title="Dữ liệu hiển thị đang được giới hạn">
          <p className="tabular-nums">
            {truncationFlags.accounts
              ? `Đang hiển thị tối đa ${COUNT.format(ACCOUNTS_MAX_ROWS)} tài khoản mới nhất. `
              : ""}
            {truncationFlags.campaigns
              ? `Danh sách chiến dịch đang giới hạn ở ${COUNT.format(CAMPAIGNS_MAX_ROWS)} chiến dịch mới nhất. `
              : ""}
            {truncationFlags.swaps
              ? `Lịch sử đổi tài khoản đang giới hạn ở ${COUNT.format(SWAPS_MAX_ROWS)} yêu cầu mới nhất.`
              : ""}
          </p>
        </Callout>
      )}

      {organizer.verification_status !== "verified" && !nextStepCoversUnverifiedOrganizer && (
        <Callout tone="warning">
          Give chỉ xác minh tài khoản nhận sau khi hồ sơ người tổ chức đã được xác minh. Bạn vẫn có thể khai báo tài
          khoản ngay bây giờ.
        </Callout>
      )}

      {isFirstTimeZeroAccounts ? (
        newAccountSection
      ) : (
        <>
          <AccountReadinessChecklist
            organizer={organizer}
            summary={summary}
            readiness={readinessMetrics}
            realtimeSummary={realtimeSummary}
            pendingVerification={pendingVerification}
            hasBindableCampaign={anyBindable}
            bindTargetHref={bindTargetHref}
            autoNotifyHref={autoNotifyHref}
            showDecreeChecklist={showFullWorkbench || hasDecreeDanger}
          />

          {showFullWorkbench && (
            <section aria-label="Hồ sơ người tổ chức" className="space-y-4">
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
                <div className="card p-4">
                  <dt className="text-sm text-muted">Tên pháp lý</dt>
                  <dd className="mt-1 text-h3 break-words text-fg">{organizer.legal_name}</dd>
                </div>
                <div className="card p-4">
                  <dt className="text-sm text-muted">Hồ sơ người tổ chức</dt>
                  <dd className="mt-1">
                    <VerificationBadge status={organizer.verification_status} />
                  </dd>
                </div>
                <div className="card p-4">
                  <dt className="text-sm text-muted">Tài khoản sẵn sàng / đang gắn</dt>
                  <dd className="mt-1 text-h3 text-fg tabular-nums">
                    {COUNT.format(summary.readyToBindCount)} sẵn sàng · {COUNT.format(summary.boundActiveCount)} đang
                    gắn
                  </dd>
                  <dd className="mt-0.5 text-xs text-muted tabular-nums">
                    {COUNT.format(summary.distinctBankCount)} ngân hàng · {COUNT.format(summary.verifiedCount)} đã xác
                    minh
                  </dd>
                </div>
                <div className="card p-4">
                  <dt className="text-sm text-muted">Hạn mức chờ xác minh</dt>
                  <dd className="mt-1 text-h3 text-fg tabular-nums">
                    {COUNT.format(summary.pendingCount)}/{COUNT.format(MAX_PENDING_ACCOUNTS)} đang chờ
                  </dd>
                  <dd className="mt-0.5 text-xs text-muted tabular-nums">
                    Còn {COUNT.format(summary.pendingSlotsRemaining)} lượt khai báo chờ duyệt ·{" "}
                    {COUNT.format(summary.pendingSwapCount)} yêu cầu đổi chờ duyệt
                  </dd>
                </div>
              </dl>
            </section>
          )}

          <AccountLifecycleWorkbench
            items={items}
            filteredItems={filteredItems}
            swaps={swaps}
            summary={summary}
            filters={filters}
            bindChoices={bindChoices}
            tingeeLinksByAccount={tingeeLinksByAccount}
            tingeeUiConfig={tingeeUiConfig}
            showFullWorkbench={showFullWorkbench}
            firstBindableAccountId={firstBindableItem?.account.id ?? null}
            firstAutoNotifyAccountId={firstAutoNotifyItem?.account.id ?? null}
          />

          {newAccountSection}

          {!showFullWorkbench && summary.totalAccounts > 0 && (
            <details className="group border-t border-border pt-6">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-muted transition-colors duration-150 hover:text-fg motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <span>Quản lý nâng cao</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>

              <div className="mt-4 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg">Xuất dữ liệu kiểm toán</p>
                    <p className="text-sm text-muted">Tải danh sách tài khoản nhận tiền dạng CSV để lưu trữ.</p>
                  </div>
                  <a
                    href={exportHref}
                    download={exportFilename}
                    className={buttonClass({ variant: "secondary", size: "sm" })}
                  >
                    <DownloadIcon aria-hidden />
                    <span>Tải CSV kiểm toán</span>
                  </a>
                </div>

                <div className="border-t border-border pt-4">
                  <p className="text-sm font-semibold text-fg">Lịch sử đổi tài khoản (0)</p>
                  <p className="mt-1 max-w-[68ch] text-sm text-muted">
                    Chưa có yêu cầu đổi tài khoản nào. Khi tài khoản đang gắn chiến dịch gặp sự cố và không thể nhả trực
                    tiếp, bạn gửi yêu cầu đổi từ trang quản lý chiến dịch.
                  </p>
                </div>

                {!hasDecreeDanger && decreeItems.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">
                        Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)
                      </p>
                      <Badge tone={decreePassCount === decreeItems.length ? "brand" : "info"}>
                        <span className="tabular-nums">
                          {decreePassCount}/{decreeItems.length} mục đạt
                        </span>
                      </Badge>
                    </div>
                    <ul className="divide-y divide-border border-t border-border">
                      {decreeItems.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-fg">{item.title}</p>
                            <p className="mt-0.5 text-sm text-muted">{item.detail}</p>
                          </div>
                          <div className="shrink-0">
                            <Badge
                              tone={CHECKLIST_TONE_MAP[item.tone]}
                              icon={
                                item.tone === "pass" ? (
                                  <CheckIcon width={14} height={14} />
                                ) : item.tone === "danger" || item.tone === "warning" ? (
                                  <AlertCircleIcon width={14} height={14} />
                                ) : undefined
                              }
                            >
                              {item.statusLabel}
                            </Badge>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className="border-t border-border pt-3 text-sm text-muted">{DECREE_93_ADVISORY_NOTE}</p>
                  </div>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </MePage>
  )
}
