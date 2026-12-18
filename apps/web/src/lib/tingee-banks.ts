/**
 * Tingee bank capability registry (docs/research/tingee.md §§4, 8.1).
 *
 * Pure shared metadata usable from both server modules and client components
 * without crossing the `src/server` bundle boundary.
 *
 * Give enforces zero custody (Founder Decisions D3 & D8): every contribution
 * transfers directly into the organizer's own bank account. E-wallets such as
 * Bảo Kim hold funds outside a bank account and are listed here only so the
 * channel explicitly rejects them. Techcombank (970407) is unsupported by
 * Tingee and remains on statement_import.
 */

export type TingeeLinkMode = "real_account" | "va"
export type TingeeBankAccountType = "personal-account" | "business-account" | "business-household-account"

export const ALL_TINGEE_BANK_ACCOUNT_TYPES: readonly TingeeBankAccountType[] = [
  "personal-account",
  "business-household-account",
  "business-account",
]

export interface TingeeBankCapability {
  bankBin: string
  code: string
  name: string
  linkMode: TingeeLinkMode
  supportsDebitWebhook: boolean
  enabledByDefault: boolean
  /**
   * Account types accepted under Give's Master Merchant / sub-merchant bank-link
   * integration. When omitted, all three Tingee account types are allowed.
   * Vietcombank (970436) and VPBank (970432) restrict linking to personal accounts
   * until individual merchant API credentials are supported.
   */
  allowedAccountTypes?: readonly TingeeBankAccountType[]
  isWallet?: boolean
  aliases?: readonly string[]
  notes: string
}

export const TINGEE_ACB_BIN = "970416"
export const TINGEE_VIETINBANK_BIN = "970415"
export const TINGEE_TECHCOMBANK_BIN = "970407"
export const TINGEE_BAOKIM_CODE = "BAOKIM"

/**
 * The 16 Tingee-supported banks plus Bảo Kim (listed with isWallet: true and
 * disabled so wallet linking is always refused under zero custody).
 */
export const TINGEE_BANKS: readonly TingeeBankCapability[] = [
  {
    bankBin: TINGEE_ACB_BIN,
    code: "ACB",
    name: "ACB",
    linkMode: "real_account",
    supportsDebitWebhook: true,
    enabledByDefault: true,
    aliases: ["ACB", "NGAN HANG TMCP A CHAU", "A CHAU", "ASIA COMMERCIAL BANK"],
    notes: "Phase 1 pilot bank: real account number on VietQR plus real-time debit webhook via create-debit.",
  },
  {
    bankBin: "970423",
    code: "TPB",
    name: "TPBank",
    linkMode: "real_account",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["TPB", "TPBANK", "TIEN PHONG", "NGAN HANG TMCP TIEN PHONG"],
    notes: "Real account number mode; debit transactions remain on statement_import.",
  },
  {
    bankBin: "970430",
    code: "PGB",
    name: "PGBank",
    linkMode: "real_account",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["PGB", "PGBANK", "THINH VUONG VA PHAT TRIEN"],
    notes: "Real account number mode; debit transactions remain on statement_import.",
  },
  {
    bankBin: "970446",
    code: "COOPBANK",
    name: "Co-opBank",
    linkMode: "real_account",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["COOPBANK", "CO-OPBANK", "NGAN HANG HOP TAC XA VIET NAM"],
    notes: "Real account number mode; debit transactions remain on statement_import.",
  },
  {
    bankBin: "970432",
    code: "VPB",
    name: "VPBank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    allowedAccountTypes: ["personal-account"],
    aliases: ["VPB", "VPBANK", "VIET NAM THINH VUONG"],
    notes: "VA for personal accounts; corporate/HKD linking fails under Master Merchant (code 1133).",
  },
  {
    bankBin: "970448",
    code: "OCB",
    name: "OCB",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["OCB", "PHUONG DONG", "NGAN HANG TMCP PHUONG DONG"],
    notes: "VA for personal accounts (real account for corporate DN/HKD); instant credit settlement.",
  },
  {
    bankBin: TINGEE_VIETINBANK_BIN,
    code: "ICB",
    name: "VietinBank",
    linkMode: "real_account",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["ICB", "VIETINBANK", "CTG", "CONG THUONG", "NGAN HANG TMCP CONG THUONG VIET NAM"],
    notes: "Excluded initially: VietinBank omits transfer content unless dynamic QR / billId matching is used.",
  },
  {
    bankBin: "970436",
    code: "VCB",
    name: "Vietcombank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    allowedAccountTypes: ["personal-account"],
    aliases: ["VCB", "VIETCOMBANK", "NGOAI THUONG", "NGAN HANG TMCP NGOAI THUONG VIET NAM"],
    notes:
      "VA mode for personal accounts with instant settlement; corporate/HKD fails under Master Merchant (code 1133).",
  },
  {
    bankBin: "970418",
    code: "BIDV",
    name: "BIDV",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["BIDV", "DAU TU VA PHAT TRIEN", "NGAN HANG TMCP DAU TU VA PHAT TRIEN VIET NAM"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970422",
    code: "MB",
    name: "MBBank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["MB", "MBBANK", "QUAN DOI", "NGAN HANG TMCP QUAN DOI"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970405",
    code: "VBA",
    name: "Agribank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["VBA", "AGRIBANK", "NONG NGHIEP", "NGAN HANG NONG NGHIEP VA PHAT TRIEN NONG THON VIET NAM"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970403",
    code: "STB",
    name: "Sacombank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["STB", "SACOMBANK", "SAI GON THUONG TIN"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970441",
    code: "VIB",
    name: "VIB",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["VIB", "QUOC TE", "NGAN HANG TMCP QUOC TE VIET NAM"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970426",
    code: "MSB",
    name: "MSB",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["MSB", "HANG HAI", "MARITIME BANK", "NGAN HANG TMCP HANG HAI"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970437",
    code: "HDB",
    name: "HDBank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["HDB", "HDBANK", "PHAT TRIEN THANH PHO HO CHI MINH"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: "970424",
    code: "SHBVN",
    name: "ShinhanBank",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    aliases: ["SHBVN", "SHINHAN", "SHINHANBANK", "SHINHAN VIET NAM"],
    notes: "VA mode with instant pass-through settlement to the organizer's real account.",
  },
  {
    bankBin: TINGEE_BAOKIM_CODE,
    code: TINGEE_BAOKIM_CODE,
    name: "Bảo Kim",
    linkMode: "va",
    supportsDebitWebhook: false,
    enabledByDefault: false,
    isWallet: true,
    aliases: ["BAOKIM", "BAO KIM"],
    notes: "E-wallet (holds funds outside a bank account); always disabled under Give zero-custody invariant D3.",
  },
]

/** Banks explicitly excluded from Tingee that must use statement_import. */
export const TINGEE_UNSUPPORTED_BANKS = [
  {
    bankBin: TINGEE_TECHCOMBANK_BIN,
    code: "TCB",
    name: "Techcombank",
    fallbackChannel: "statement_import" as const,
    notes: "Unsupported by Tingee; use statement_import.",
  },
] as const

const NAPAS_BIN_RE = /^\d{6}$/

function normalizeLookupKey(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
}

const BY_BIN = new Map<string, TingeeBankCapability>(TINGEE_BANKS.map((bank) => [bank.bankBin, bank]))

const BY_ALIAS = new Map<string, TingeeBankCapability>()
const ALIAS_ENTRIES: Array<{ phrase: string; bank: TingeeBankCapability }> = []
for (const bank of TINGEE_BANKS) {
  const keys = [bank.bankBin, bank.code, bank.name, ...(bank.aliases ?? [])]
  for (const rawKey of keys) {
    const phrase = normalizeLookupKey(rawKey)
    BY_ALIAS.set(phrase, bank)
    if (phrase.length >= 2) {
      ALIAS_ENTRIES.push({ phrase, bank })
    }
  }
}

const REJECTED_BANK_PHRASES = [TINGEE_TECHCOMBANK_BIN, "TCB", "TECHCOMBANK", "KY THUONG", TINGEE_BAOKIM_CODE, "BAO KIM"]

export function tingeeBankByBin(bankBin: string | null | undefined): TingeeBankCapability | null {
  if (!bankBin) return null
  return BY_BIN.get(bankBin.trim()) ?? null
}

/**
 * True only for the 16 real bank BINs supported by Tingee (never Bảo Kim
 * e-wallet and never Techcombank 970407).
 */
export function isTingeeSupportedBankBin(bankBin: string | null | undefined): boolean {
  if (!bankBin) return false
  const trimmed = bankBin.trim()
  if (!NAPAS_BIN_RE.test(trimmed)) return false
  const entry = BY_BIN.get(trimmed)
  return Boolean(entry && !entry.isWallet)
}

export function isTechcombankBin(bankBin: string | null | undefined): boolean {
  return (bankBin ?? "").trim() === TINGEE_TECHCOMBANK_BIN
}

export function isVietinBankBin(bankBin: string | null | undefined): boolean {
  return (bankBin ?? "").trim() === TINGEE_VIETINBANK_BIN
}

/**
 * True for Tingee banks eligible for organizer bank-link onboarding under Give's
 * `GV` reference-code reconciliation model: excludes Bảo Kim e-wallet (zero
 * custody), Techcombank (970407, unsupported by Tingee), and VietinBank (970415,
 * which omits transfer content and breaks `GV` code matching until Dynamic QR /
 * `billId` reconciliation is built).
 */
export function isTingeeLinkableBankBin(bankBin: string | null | undefined): boolean {
  return isTingeeSupportedBankBin(bankBin) && !isVietinBankBin(bankBin)
}

/**
 * Account types supported for Tingee bank-link onboarding for a given bank BIN.
 * Returns an empty list for non-linkable banks (wallet, Techcombank, VietinBank,
 * or unknown BINs).
 */
export function allowedTingeeAccountTypesForBank(bankBin: string | null | undefined): readonly TingeeBankAccountType[] {
  if (!isTingeeLinkableBankBin(bankBin)) return []
  const cap = tingeeBankByBin(bankBin)
  if (!cap) return []
  return cap.allowedAccountTypes ?? ALL_TINGEE_BANK_ACCOUNT_TYPES
}

export function isTingeeAccountTypeAllowedForBank(
  bankBin: string | null | undefined,
  accountType: TingeeBankAccountType
): boolean {
  return allowedTingeeAccountTypesForBank(bankBin).includes(accountType)
}

/** True when a bank identifier explicitly names Techcombank (970407) or Bảo Kim e-wallet. */
export function isExplicitlyUnsupportedTingeeBank(bankOrBin: string | null | undefined): boolean {
  if (!bankOrBin) return false
  const normalized = normalizeLookupKey(bankOrBin)
  if (normalized === "") return false
  const padded = ` ${normalized} `
  return REJECTED_BANK_PHRASES.some((phrase) => padded.includes(` ${phrase} `))
}

/**
 * Resolves a 6-digit NAPAS BIN, bank code, or bank name (as sent in Tingee
 * webhook `bank` / `bankBin` fields, including verbose display strings like
 * `"Ngân hàng TMCP Á Châu (ACB)"`) to a supported 6-digit NAPAS BIN.
 * Returns null for unknown banks, Techcombank (970407), and Bảo Kim wallet.
 */
export function resolveTingeeBankBin(bankOrBin: string | null | undefined): string | null {
  if (!bankOrBin) return null
  const trimmed = bankOrBin.trim()
  if (trimmed === "") return null
  if (NAPAS_BIN_RE.test(trimmed)) {
    return isTingeeSupportedBankBin(trimmed) ? trimmed : null
  }
  const normalized = normalizeLookupKey(trimmed)
  if (normalized === "" || isExplicitlyUnsupportedTingeeBank(trimmed)) {
    return null
  }
  const exact = BY_ALIAS.get(normalized)
  if (exact) {
    return !exact.isWallet && NAPAS_BIN_RE.test(exact.bankBin) ? exact.bankBin : null
  }

  const padded = ` ${normalized} `
  const candidateBins = new Set<string>()
  for (const { phrase, bank } of ALIAS_ENTRIES) {
    if (!bank.isWallet && NAPAS_BIN_RE.test(bank.bankBin) && padded.includes(` ${phrase} `)) {
      candidateBins.add(bank.bankBin)
    }
  }
  if (candidateBins.size === 1) {
    return [...candidateBins][0]
  }
  return null
}

export function defaultEnabledTingeeBankBins(): string[] {
  return TINGEE_BANKS.filter((bank) => bank.enabledByDefault && !bank.isWallet).map((bank) => bank.bankBin)
}

/**
 * Banks whose Tingee `POST /v1/delete-va` endpoint requires a bank OTP
 * (`confirmId` + `/v1/confirm-delete-va`) or TPBank BIZ web login
 * (`authorizeLink`). Per Give's zero-OTP rule, Give never triggers unsolicited
 * bank OTPs for these banks when unlinking; Give immediately stops storing
 * webhooks for unlinked accounts and guides the organizer if they also want to
 * revoke notification sharing inside their bank app.
 */
const OTP_OR_WEB_DELETE_BANK_BINS: ReadonlySet<string> = new Set([
  TINGEE_ACB_BIN, // ACB (970416)
  "970448", // OCB
  "970430", // PGBank
  TINGEE_VIETINBANK_BIN, // VietinBank (970415)
  "970403", // Sacombank
  "970441", // VIB
  "970423", // TPBank (BIZ authorizeLink)
])

export function tingeeBankRequiresOtpToDelete(bankBin: string | null | undefined): boolean {
  if (!bankBin) return true
  return OTP_OR_WEB_DELETE_BANK_BINS.has(bankBin.trim())
}
