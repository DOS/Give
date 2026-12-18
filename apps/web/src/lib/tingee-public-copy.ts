import {
  isTingeeLinkableBankBin,
  TINGEE_BANKS,
  TINGEE_UNSUPPORTED_BANKS,
  type TingeeBankCapability,
  type TingeeLinkMode,
} from "./tingee-banks"

/**
 * Single Source of Truth for public Vietnamese realtime-reconciliation copy
 * across public pages, SEO metadata, FAQs, and `/tro-ly` assistant copy
 * (DOS/Give#886).
 *
 * Pure module — safe to import from both Server Components and Client
 * Components without crossing the `src/server` bundle boundary. Every bank
 * count, real-account list, VA list, personal-only annotation, statement-only
 * notable bank list, and excluded wallet name is derived strictly from
 * `TINGEE_BANKS` + `TINGEE_UNSUPPORTED_BANKS` filtered by runtime enabled BINs.
 */

export interface PublicTingeeBankItem {
  readonly bankBin: string
  readonly code: string
  readonly name: string
  /** Display label such as "ACB" or "VPBank (cá nhân)" derived strictly from `allowedAccountTypes`. */
  readonly displayLabel: string
  readonly linkMode: TingeeLinkMode
  readonly personalAccountOnly: boolean
  readonly supportsDebitWebhook: boolean
}

export interface PublicTingeeConfigInput {
  readonly configured: boolean
  readonly enabledBankBins: Iterable<string>
}

export interface PublicTingeeRealtimeSummary {
  /** True only when Tingee is configured AND at least one linkable bank BIN is enabled. */
  readonly isRealtimeEnabled: boolean
  readonly totalCount: number
  readonly realAccountCount: number
  readonly vaCount: number
  readonly hasRealAccount: boolean
  readonly hasVa: boolean
  readonly enabledBanks: readonly PublicTingeeBankItem[]
  readonly realAccountBanks: readonly PublicTingeeBankItem[]
  readonly vaBanks: readonly PublicTingeeBankItem[]
  readonly bankNames: readonly string[]
  readonly realAccountLabels: readonly string[]
  readonly vaLabels: readonly string[]
  readonly personalOnlyBankNames: readonly string[]
  readonly statementOnlyNotableBankNames: readonly string[]
  readonly excludedWalletNames: readonly string[]
  /** Short scope label: "47 ngân hàng NAPAS" (Safe Mode), "ACB" (1 bank), or "N ngân hàng" (N > 1). */
  readonly scopeShort: string
  /** Natural Vietnamese object phrase: "47 ngân hàng NAPAS qua sao kê", "ngân hàng ACB", or "N ngân hàng". */
  readonly scopePhrase: string
  /** Detailed breakdown by linkMode derived strictly from enabled linkable banks (empty in Safe Mode). */
  readonly breakdownText: string
  /** Compact breakdown without individual bank names (empty in Safe Mode). */
  readonly breakdownSummary: string
  /** Personal-account-only caveat derived strictly from enabled banks (empty when none apply). */
  readonly personalOnlyNote: string
  /** Accessible `<InfoTip>` aria-label (>10 chars), or `null` in Safe Mode. */
  readonly infoTipLabel: string | null
  /** Plain-Vietnamese `<InfoTip>` description, or `null` in Safe Mode. */
  readonly infoTipText: string | null
}

/** All linkable Tingee bank BINs derived dynamically from `TINGEE_BANKS`. */
export const ALL_LINKABLE_TINGEE_BANK_BINS: readonly string[] = TINGEE_BANKS.filter((bank) =>
  isTingeeLinkableBankBin(bank.bankBin)
).map((bank) => bank.bankBin)

const STATEMENT_ONLY_NOTABLE_BANK_NAMES: readonly string[] = [
  ...TINGEE_UNSUPPORTED_BANKS.map((bank) => bank.name),
  ...TINGEE_BANKS.filter((bank) => !bank.isWallet && !isTingeeLinkableBankBin(bank.bankBin)).map((bank) => bank.name),
]

const EXCLUDED_WALLET_NAMES: readonly string[] = TINGEE_BANKS.filter((bank) => bank.isWallet).map((bank) => bank.name)

export function isPersonalAccountOnlyTingeeBank(bank: Pick<TingeeBankCapability, "allowedAccountTypes">): boolean {
  return (
    Array.isArray(bank.allowedAccountTypes) &&
    bank.allowedAccountTypes.length > 0 &&
    bank.allowedAccountTypes.every((accountType) => accountType === "personal-account")
  )
}

export function formatVietnameseBankList(names: readonly string[]): string {
  if (names.length === 0) return ""
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} và ${names[1]}`
  return `${names.slice(0, -1).join(", ")} và ${names[names.length - 1]}`
}

function toPublicBankItem(bank: TingeeBankCapability): PublicTingeeBankItem {
  const personalAccountOnly = isPersonalAccountOnlyTingeeBank(bank)
  return {
    bankBin: bank.bankBin,
    code: bank.code,
    name: bank.name,
    displayLabel: personalAccountOnly ? `${bank.name} (cá nhân)` : bank.name,
    linkMode: bank.linkMode,
    personalAccountOnly,
    supportsDebitWebhook: bank.supportsDebitWebhook,
  }
}

function buildBreakdownText(
  realAccountBanks: readonly PublicTingeeBankItem[],
  vaBanks: readonly PublicTingeeBankItem[]
): string {
  const totalCount = realAccountBanks.length + vaBanks.length
  if (totalCount === 0) return ""

  if (totalCount === 1) {
    const only = realAccountBanks[0] ?? vaBanks[0]
    if (only.linkMode === "real_account") {
      return `${only.displayLabel} (liên kết tài khoản thực)`
    }
    return `${only.displayLabel} qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch`
  }

  const parts: string[] = []
  if (realAccountBanks.length > 0) {
    const labels = realAccountBanks.map((bank) => bank.displayLabel).join(", ")
    parts.push(`${realAccountBanks.length} ngân hàng liên kết tài khoản thực (${labels})`)
  }
  if (vaBanks.length > 0) {
    const labels = vaBanks.map((bank) => bank.displayLabel).join(", ")
    parts.push(
      `${vaBanks.length} ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch (${labels})`
    )
  }
  return parts.join(" và ")
}

function buildBreakdownSummary(
  realAccountBanks: readonly PublicTingeeBankItem[],
  vaBanks: readonly PublicTingeeBankItem[]
): string {
  const totalCount = realAccountBanks.length + vaBanks.length
  if (totalCount === 0) return ""

  if (totalCount === 1) {
    const only = realAccountBanks[0] ?? vaBanks[0]
    if (only.linkMode === "real_account") {
      return `${only.displayLabel} liên kết tài khoản thực`
    }
    return `${only.displayLabel} qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch`
  }

  const parts: string[] = []
  if (realAccountBanks.length > 0) {
    parts.push(`${realAccountBanks.length} ngân hàng liên kết tài khoản thực`)
  }
  if (vaBanks.length > 0) {
    parts.push(`${vaBanks.length} ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch`)
  }
  return parts.join(" và ")
}

/**
 * Builds truthful public Vietnamese copy metadata strictly from Tingee
 * configuration state and `TINGEE_BANKS`. Fails closed to Safe Mode (0 realtime
 * banks, 47 NAPAS statement-only) when unconfigured or when zero linkable bank
 * BINs are enabled.
 */
export function buildPublicTingeeRealtimeSummary(input: PublicTingeeConfigInput): PublicTingeeRealtimeSummary {
  const normalizedBins = new Set<string>()
  if (input.configured) {
    for (const rawBin of input.enabledBankBins) {
      const trimmed = rawBin.trim()
      if (isTingeeLinkableBankBin(trimmed)) {
        normalizedBins.add(trimmed)
      }
    }
  }

  const enabledBanks: PublicTingeeBankItem[] = TINGEE_BANKS.filter(
    (bank) => isTingeeLinkableBankBin(bank.bankBin) && normalizedBins.has(bank.bankBin)
  ).map(toPublicBankItem)

  const realAccountBanks = enabledBanks.filter((bank) => bank.linkMode === "real_account")
  const vaBanks = enabledBanks.filter((bank) => bank.linkMode === "va")
  const totalCount = enabledBanks.length
  const isRealtimeEnabled = totalCount > 0

  const bankNames = enabledBanks.map((bank) => bank.name)
  const realAccountLabels = realAccountBanks.map((bank) => bank.displayLabel)
  const vaLabels = vaBanks.map((bank) => bank.displayLabel)
  const personalOnlyBankNames = enabledBanks.filter((bank) => bank.personalAccountOnly).map((bank) => bank.name)

  const scopeShort = !isRealtimeEnabled
    ? "47 ngân hàng NAPAS"
    : totalCount === 1
      ? enabledBanks[0].displayLabel
      : `${totalCount} ngân hàng`

  const scopePhrase = !isRealtimeEnabled
    ? "47 ngân hàng NAPAS qua sao kê"
    : totalCount === 1
      ? `ngân hàng ${enabledBanks[0].displayLabel}`
      : `${totalCount} ngân hàng`

  const breakdownText = buildBreakdownText(realAccountBanks, vaBanks)
  const breakdownSummary = buildBreakdownSummary(realAccountBanks, vaBanks)

  const personalOnlyNote =
    personalOnlyBankNames.length > 0
      ? `Riêng ${formatVietnameseBankList(personalOnlyBankNames)} hiện áp dụng đối soát tự động cho tài khoản cá nhân.`
      : ""

  const notableStatementBanks = formatVietnameseBankList(STATEMENT_ONLY_NOTABLE_BANK_NAMES)
  const excludedWallets = formatVietnameseBankList(EXCLUDED_WALLET_NAMES)

  let infoTipLabel: string | null = null
  let infoTipText: string | null = null

  if (isRealtimeEnabled) {
    infoTipLabel =
      totalCount === 1
        ? `Chi tiết đối soát tự động dưới 60 giây cho ${scopePhrase} và 47 ngân hàng NAPAS`
        : `Danh sách ${totalCount} ngân hàng đối soát tự động dưới 60 giây và 47 ngân hàng NAPAS`

    const lead =
      totalCount === 1
        ? `Đối soát tự động dưới 60 giây hiện bật cho ${breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`
        : `Đối soát tự động dưới 60 giây cho ${totalCount} ngân hàng: ${breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`

    const statementFallback =
      notableStatementBanks !== ""
        ? `Toàn bộ 47 ngân hàng NAPAS (bao gồm ${notableStatementBanks}) hỗ trợ tải lên sao kê CSV/Excel kiêm lớp đối soát chéo chống trùng.`
        : "Toàn bộ 47 ngân hàng NAPAS hỗ trợ tải lên sao kê CSV/Excel kiêm lớp đối soát chéo chống trùng."

    const walletExclusion =
      excludedWallets !== ""
        ? `Ví điện tử (như ${excludedWallets}) không được hỗ trợ để đảm bảo nguyên tắc không giữ tiền trung gian.`
        : ""

    infoTipText = [lead, personalOnlyNote, statementFallback, walletExclusion].filter((part) => part !== "").join(" ")
  }

  return {
    isRealtimeEnabled,
    totalCount,
    realAccountCount: realAccountBanks.length,
    vaCount: vaBanks.length,
    hasRealAccount: realAccountBanks.length > 0,
    hasVa: vaBanks.length > 0,
    enabledBanks,
    realAccountBanks,
    vaBanks,
    bankNames,
    realAccountLabels,
    vaLabels,
    personalOnlyBankNames,
    statementOnlyNotableBankNames: STATEMENT_ONLY_NOTABLE_BANK_NAMES,
    excludedWalletNames: EXCLUDED_WALLET_NAMES,
    scopeShort,
    scopePhrase,
    breakdownText,
    breakdownSummary,
    personalOnlyNote,
    infoTipLabel,
    infoTipText,
  }
}

/** Fail-closed Safe Mode summary (0 realtime banks, statement-only 47 NAPAS banks). */
export const SAFE_MODE_TINGEE_SUMMARY: PublicTingeeRealtimeSummary = buildPublicTingeeRealtimeSummary({
  configured: false,
  enabledBankBins: [],
})
