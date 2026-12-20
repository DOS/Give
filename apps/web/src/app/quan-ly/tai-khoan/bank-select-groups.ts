import { BANKS, type Bank } from "@/lib/banks"
import { isTingeeLinkableBankBin, tingeeBankByBin, type TingeeBankCapability } from "@/lib/tingee-banks"
import type { TingeeUiConfig } from "@/lib/tingee-links"

/**
 * Deterministic bank `<select>` grouping for `/quan-ly/tai-khoan` ("Khai báo tài khoản
 * mới", DOS/Give#880).
 *
 * Partitions `BANKS` into up to 3 `<optgroup>` sections when Tingee automatic
 * reconciliation is configured and at least one linkable bank is enabled:
 * 1. Direct real-account realtime (`<60s`, `linkMode === "real_account"`).
 * 2. Virtual-account (VA) realtime (`<60s`, `linkMode === "va"`).
 * 3. CSV/Excel statement-import NAPAS banks (all remaining banks).
 *
 * Safe Mode invariant: when `!tingeeUiConfig.configured` or no linkable bank is
 * enabled, `grouped` is `false` so `/quan-ly/tai-khoan` renders the exact existing
 * flat `<option>` list with zero Tingee hints.
 */

export const BANK_SELECT_GROUP_LABELS = {
  real_account: "Hỗ trợ báo tiền tự động · kết nối trực tiếp",
  va: "Hỗ trợ báo tiền tự động · qua số nhận riêng",
  statement_import: "Cập nhật qua sao kê · các ngân hàng khác",
} as const

export type BankSelectGroupKey = keyof typeof BANK_SELECT_GROUP_LABELS

export interface BankSelectOption {
  bin: string
  shortName: string
  name: string
  label: string
  personalAccountOnly: boolean
}

export interface BankSelectGroup {
  key: BankSelectGroupKey
  label: string
  options: readonly BankSelectOption[]
}

export interface BankSelectModel {
  grouped: boolean
  flatOptions: readonly BankSelectOption[]
  groups: readonly BankSelectGroup[]
  personalOnlyBankNames: readonly string[]
  hasRealAccountGroup: boolean
  hasVaGroup: boolean
}

export function isPersonalAccountOnlyBank(capability: TingeeBankCapability | null | undefined): boolean {
  const allowed = capability?.allowedAccountTypes
  if (!allowed || allowed.length === 0) return false
  return allowed.every((type) => type === "personal-account")
}

export function formatBankOptionLabel(bank: Bank, personalAccountOnly = false): string {
  const base = `${bank.shortName} – ${bank.name}`
  return personalAccountOnly ? `${base} (chỉ TK cá nhân)` : base
}

export function formatVietnameseList(items: readonly string[]): string {
  if (items.length === 0) return ""
  if (items.length === 1) return items[0]
  if (items.length === 2) return `${items[0]} và ${items[1]}`
  return `${items.slice(0, -1).join(", ")} và ${items[items.length - 1]}`
}

export function buildBankSelectModel(
  tingeeUiConfig: Pick<TingeeUiConfig, "configured" | "enabledBankBins">,
  banks: readonly Bank[] = BANKS
): BankSelectModel {
  const flatOptions: BankSelectOption[] = banks.map((bank) => ({
    bin: bank.bin,
    shortName: bank.shortName,
    name: bank.name,
    label: formatBankOptionLabel(bank, false),
    personalAccountOnly: false,
  }))

  if (!tingeeUiConfig.configured) {
    return {
      grouped: false,
      flatOptions,
      groups: [],
      personalOnlyBankNames: [],
      hasRealAccountGroup: false,
      hasVaGroup: false,
    }
  }

  const enabledBins = new Set(
    tingeeUiConfig.enabledBankBins.map((bin) => bin.trim()).filter((bin) => isTingeeLinkableBankBin(bin))
  )

  if (enabledBins.size === 0) {
    return {
      grouped: false,
      flatOptions,
      groups: [],
      personalOnlyBankNames: [],
      hasRealAccountGroup: false,
      hasVaGroup: false,
    }
  }

  const realAccountOptions: BankSelectOption[] = []
  const vaOptions: BankSelectOption[] = []
  const statementOnlyOptions: BankSelectOption[] = []
  const personalOnlyBankNames: string[] = []

  for (const bank of banks) {
    const capability = enabledBins.has(bank.bin) ? tingeeBankByBin(bank.bin) : null
    if (capability && !capability.isWallet && capability.linkMode === "real_account") {
      const personalAccountOnly = isPersonalAccountOnlyBank(capability)
      if (personalAccountOnly) personalOnlyBankNames.push(bank.shortName)
      realAccountOptions.push({
        bin: bank.bin,
        shortName: bank.shortName,
        name: bank.name,
        label: formatBankOptionLabel(bank, personalAccountOnly),
        personalAccountOnly,
      })
    } else if (capability && !capability.isWallet && capability.linkMode === "va") {
      const personalAccountOnly = isPersonalAccountOnlyBank(capability)
      if (personalAccountOnly) personalOnlyBankNames.push(bank.shortName)
      vaOptions.push({
        bin: bank.bin,
        shortName: bank.shortName,
        name: bank.name,
        label: formatBankOptionLabel(bank, personalAccountOnly),
        personalAccountOnly,
      })
    } else {
      statementOnlyOptions.push({
        bin: bank.bin,
        shortName: bank.shortName,
        name: bank.name,
        label: formatBankOptionLabel(bank, false),
        personalAccountOnly: false,
      })
    }
  }

  if (realAccountOptions.length === 0 && vaOptions.length === 0) {
    return {
      grouped: false,
      flatOptions,
      groups: [],
      personalOnlyBankNames: [],
      hasRealAccountGroup: false,
      hasVaGroup: false,
    }
  }

  const groups: BankSelectGroup[] = []
  if (realAccountOptions.length > 0) {
    groups.push({
      key: "real_account",
      label: BANK_SELECT_GROUP_LABELS.real_account,
      options: realAccountOptions,
    })
  }
  if (vaOptions.length > 0) {
    groups.push({
      key: "va",
      label: BANK_SELECT_GROUP_LABELS.va,
      options: vaOptions,
    })
  }
  if (statementOnlyOptions.length > 0) {
    groups.push({
      key: "statement_import",
      label: BANK_SELECT_GROUP_LABELS.statement_import,
      options: statementOnlyOptions,
    })
  }

  return {
    grouped: true,
    flatOptions,
    groups,
    personalOnlyBankNames,
    hasRealAccountGroup: realAccountOptions.length > 0,
    hasVaGroup: vaOptions.length > 0,
  }
}

/**
 * Plain natural Vietnamese copy for the progressive-disclosure `<InfoTip>`
 * beside the "Ngân hàng" label (DESIGN.md Rule 4). Returns `null` in Safe Mode.
 */
export function buildBankSelectInfoCopy(model: BankSelectModel): string | null {
  if (!model.grouped) return null

  const sentences: string[] = []
  if (model.hasRealAccountGroup && model.hasVaGroup) {
    sentences.push("Nhóm kết nối trực tiếp tự động báo giao dịch ngay trên tài khoản ngân hàng của bạn.")
    sentences.push(
      "Nhóm qua số nhận riêng dùng số do ngân hàng cấp gắn vào tài khoản của bạn để báo giao dịch tự động — tiền ủng hộ vẫn về thẳng tài khoản của bạn ngay lập tức, Give không giữ tiền."
    )
  } else if (model.hasRealAccountGroup) {
    sentences.push(
      "Nhóm kết nối trực tiếp tự động báo giao dịch ngay trên tài khoản của bạn — tiền ủng hộ đi thẳng vào tài khoản của bạn, Give không giữ tiền."
    )
  } else if (model.hasVaGroup) {
    sentences.push(
      "Nhóm qua số nhận riêng dùng số do ngân hàng cấp gắn vào tài khoản của bạn để báo giao dịch tự động — tiền ủng hộ vẫn về thẳng tài khoản của bạn ngay lập tức, Give không giữ tiền."
    )
  }

  sentences.push("Các ngân hàng còn lại cập nhật giao dịch bằng cách tải sao kê ngân hàng.")

  if (model.personalOnlyBankNames.length > 0) {
    sentences.push(
      `Riêng ${formatVietnameseList(model.personalOnlyBankNames)} hiện chỉ hỗ trợ tài khoản cá nhân khi bật báo tiền tự động.`
    )
  }

  return sentences.join(" ")
}
