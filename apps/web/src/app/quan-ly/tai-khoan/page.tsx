import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import {
  ACCOUNTS_MAX_ROWS,
  accountsExportFilename,
  accountsExportHref,
  accountsWorkbenchHref,
  CAMPAIGNS_MAX_ROWS,
  fetchAccountsWorkbenchData,
  filterAccountWorkbenchItems,
  hasActiveAccountsFilters,
  parseAccountsWorkbenchFilters,
  SWAPS_MAX_ROWS,
  type AccountsWorkbenchData,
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
} from "./AccountReadinessChecklist"
import { registerAccount } from "./actions"
import { buildBankSelectInfoCopy, buildBankSelectModel } from "./bank-select-groups"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Tài khoản nhận tiền",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Organizer Multi-Bank Receiving Accounts & Lifecycle Verification Workbench
 * (`/quan-ly/tai-khoan`, DOS/Give#454).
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

  return (
    <MePage section="accounts">
      <PageHeader
        title="Tài khoản nhận tiền"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <DownloadIcon aria-hidden />
              <span>{isFiltered ? "Tải CSV đang lọc" : "Tải CSV kiểm toán"}</span>
            </a>
            <ButtonLink href="/quan-ly/sao-ke" variant="secondary" size="sm">
              Tải sao kê
            </ButtonLink>
          </div>
        }
      >
        Tiền ủng hộ đi thẳng vào tài khoản ngân hàng của bạn; Give không giữ tiền. Mỗi tài khoản cần được xác minh là
        của bạn, rồi gắn với một chiến dịch.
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
              {COUNT.format(summary.readyToBindCount)} sẵn sàng · {COUNT.format(summary.boundActiveCount)} đang gắn
            </dd>
            <dd className="mt-0.5 text-xs text-muted tabular-nums">
              {COUNT.format(summary.distinctBankCount)} ngân hàng · {COUNT.format(summary.verifiedCount)} đã xác minh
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

        {organizer.verification_status !== "verified" && (
          <Callout tone="warning">
            Give chỉ xác minh tài khoản nhận sau khi hồ sơ người tổ chức đã được xác minh. Bạn vẫn có thể khai báo tài
            khoản ngay bây giờ.
          </Callout>
        )}
      </section>

      <AccountReadinessChecklist
        organizer={organizer}
        summary={summary}
        readiness={readinessMetrics}
        realtimeSummary={realtimeSummary}
      />

      <AccountLifecycleWorkbench
        items={items}
        filteredItems={filteredItems}
        swaps={swaps}
        summary={summary}
        filters={filters}
        bindChoices={bindChoices}
        tingeeLinksByAccount={tingeeLinksByAccount}
        tingeeUiConfig={tingeeUiConfig}
      />

      <section aria-labelledby="new-account-heading" className="min-w-0 border-t border-border pt-8">
        <h2 id="new-account-heading" className="text-h2">
          Khai báo tài khoản mới
        </h2>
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
            Tách riêng giúp sao kê minh bạch, không lẫn giao dịch cá nhân. Với chiến dịch thiên tai, dịch bệnh hoặc sự
            cố, mỗi chiến dịch cần một tài khoản riêng.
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
                  label="Giải thích các nhóm ngân hàng tự động đối soát và tải sao kê"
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
              <span>
                Đây là tài khoản thiện nguyện mở riêng có sao kê công khai từ ngân hàng (VD: tài khoản 4 số MB)
              </span>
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
                label="Giải thích quy trình xác minh, email hướng dẫn 3 bước và ngân hàng hỗ trợ sau khi khai báo tài khoản"
              >
                {firstAccountInfoCopy.text}
              </InfoTip>
            </span>
          </div>
        </ActionForm>
      </section>
    </MePage>
  )
}
