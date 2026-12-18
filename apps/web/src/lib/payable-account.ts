import type { OrganizerTingeeLinkMode } from "./tingee-links"

/**
 * Single source of truth for resolving which bank account number donors and
 * backers transfer to (and encode into VietQR payloads).
 *
 * - When the campaign's bound receiving account has an active Tingee link in
 *   `va` mode with a non-empty `tingee_va_account_number`, donors transfer to
 *   that bank-issued automated receiving number (which credits straight into
 *   the organizer's own bank account under Give's zero-custody architecture).
 * - Otherwise (`real_account`, `statement_import`, `null`, or pre-migration
 *   DB rows where the columns are omitted), donors transfer directly to the
 *   organizer's `account_number`.
 *
 * Public statements, campaign verification, and organizer account records keep
 * using `receiving_accounts.account_number` as the canonical real account.
 */

export interface PayableBankAccountInput {
  bank_bin: string
  account_number: string
  account_name: string
  tingee_va_account_number?: string | null
  tingee_link_mode?: OrganizerTingeeLinkMode | null
}

export interface ResolvedPayableBankAccount {
  bankBin: string
  accountNumber: string
  accountName: string
  /**
   * True when donors pay into a distinct bank-issued automated receiving number
   * routed to the organizer's real bank account.
   */
  isAutomatedReceivingNumber: boolean
}

export function resolvePayableBankAccount(account: PayableBankAccountInput): ResolvedPayableBankAccount {
  const realAccountNumber = account.account_number.trim()
  const vaAccountNumber =
    typeof account.tingee_va_account_number === "string" ? account.tingee_va_account_number.trim() : ""
  const usesVa = account.tingee_link_mode === "va" && vaAccountNumber !== ""
  const payableAccountNumber = usesVa ? vaAccountNumber : realAccountNumber

  return {
    bankBin: account.bank_bin.trim(),
    accountNumber: payableAccountNumber,
    accountName: account.account_name,
    isAutomatedReceivingNumber: usesVa && vaAccountNumber !== realAccountNumber,
  }
}
