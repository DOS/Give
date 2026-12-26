import "server-only"

import type { RiskSignal, ScreeningInput } from "@/lib/ai-screening/types"
import { compareOrgLegalName } from "@/lib/org-verification-pure"

import { parseExactVndBigInt } from "./content-layer"

export const HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND = 50_000_000n
const VERY_HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND = 200_000_000n
const MAX_TEXT_CHARS = 8_000
const MAX_NAME_CHARS = 300
const MIN_SUBSTANTIVE_CONTENT_CHARS = 40
const MAX_CONSISTENCY_SCORE_DELTA = 60

export interface ConsistencyEvaluationInput extends ScreeningInput {
  /** Optional public statement URL if already resolved for the campaign/account. */
  publicStatementUrl?: string | null
  /** Optional explicit server-resolved flag confirming this is an approved/live Give.vn campaign. */
  verifiedGiveCampaign?: boolean
  /** Optional count of phone numbers extracted from an inspected external link. */
  extractedPhoneCount?: number
  /** Optional count of bank accounts extracted from an inspected external link. */
  extractedBankAccountCount?: number
}

export interface ConsistencyCompletenessSummary {
  score: number
  providedCount: number
  totalCount: number
  missingFactsVi: string[]
  providedFactsVi: string[]
}

export interface ConsistencyEvaluationResult {
  completenessScore: number
  providedFactsCount: number
  totalFactsCount: number
  missingFactsVi: string[]
  providedFactsVi: string[]
  completeness: ConsistencyCompletenessSummary
  consistencySignals: RiskSignal[]
  scoreDelta: number
}

// ---------------------------------------------------------------------------
// Linear O(n) Vietnamese Tokenization & Alignment Helpers
// ---------------------------------------------------------------------------

interface AlignedTokens {
  unicodeTokens: string[]
  asciiTokens: string[]
  hasDiacritics: boolean
}

function foldTokenToAsciiLower(token: string): string {
  return token
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function normalizeAsciiLower(raw: string | null | undefined, maxChars = MAX_TEXT_CHARS): string {
  if (!raw) return ""
  return foldTokenToAsciiLower(raw.slice(0, maxChars))
}

/**
 * Produces 1-to-1 index-aligned `unicodeTokens` (NFC, Vietnamese lowercase) and
 * `asciiTokens` (diacritic-folded ASCII lowercase) in strictly linear `O(n)` time.
 */
function tokenizeAligned(raw: string | null | undefined, maxChars = MAX_TEXT_CHARS): AlignedTokens {
  if (!raw?.trim()) {
    return { unicodeTokens: [], asciiTokens: [], hasDiacritics: false }
  }
  const bounded = raw.trim().slice(0, maxChars).normalize("NFC")
  const rawTokens = bounded.match(/[\p{L}\p{N}]+/gu)
  if (!rawTokens || rawTokens.length === 0) {
    return { unicodeTokens: [], asciiTokens: [], hasDiacritics: false }
  }

  const unicodeTokens: string[] = []
  const asciiTokens: string[] = []
  let hasDiacritics = false

  for (const rawToken of rawTokens) {
    // Normalize standard Vietnamese orthographic tone placement variants (e.g. "uỷ" -> "ủy")
    const uni = rawToken.toLocaleLowerCase("vi").replace(/uỷ/g, "ủy")
    const asc = foldTokenToAsciiLower(uni)
    if (uni !== asc) hasDiacritics = true
    unicodeTokens.push(uni)
    asciiTokens.push(asc)
  }

  return { unicodeTokens, asciiTokens, hasDiacritics }
}

function matchesPhraseAt(tokens: readonly string[], offset: number, phrase: readonly string[]): boolean {
  if (offset < 0 || offset + phrase.length > tokens.length) return false
  for (let i = 0; i < phrase.length; i += 1) {
    if (tokens[offset + i] !== phrase[i]) return false
  }
  return true
}

function hasTokenPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (tokens.length < phrase.length) return false
  for (let i = 0; i <= tokens.length - phrase.length; i += 1) {
    if (matchesPhraseAt(tokens, i, phrase)) return true
  }
  return false
}

function formatBigIntVnd(amount: bigint): string {
  const digits = amount.toString()
  let out = ""
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += "."
    out += digits[i]
  }
  return `${out} VND`
}

// ---------------------------------------------------------------------------
// 1. Official Organization vs Personal / Mismatched Account Detection
// ---------------------------------------------------------------------------

const INSTITUTION_ACCENTED_PHRASES: readonly (readonly string[])[] = [
  ["hội", "chữ", "thập", "đỏ"],
  ["mặt", "trận", "tổ", "quốc"],
  ["ủy", "ban", "nhân", "dân"],
  ["bệnh", "viện"],
  ["công", "ty"],
  ["trách", "nhiệm", "hữu", "hạn"],
  ["cổ", "phần"],
  ["tổ", "chức"],
  ["doanh", "nghiệp"],
  ["hợp", "tác", "xã"],
  ["tập", "đoàn"],
  ["hiệp", "hội"],
  ["chi", "hội"],
  ["tổng", "hội"],
  ["ban", "vận", "động"],
  ["ban", "cứu", "trợ"],
]

const INSTITUTION_UNACCENTED_ANYWHERE_PHRASES: readonly (readonly string[])[] = [
  ["hoi", "chu", "thap", "do"],
  ["mat", "tran", "to", "quoc"],
  ["uy", "ban", "nhan", "dan"],
  ["benh", "vien"],
  ["trach", "nhiem", "huu", "han"],
  ["doanh", "nghiep"],
  ["hop", "tac", "xa"],
  ["tap", "doan"],
  ["ban", "van", "dong"],
  ["ban", "cuu", "tro"],
]

const INSTITUTION_UNACCENTED_LEADING_3_PHRASES: readonly (readonly string[])[] = [
  ["cong", "ty"],
  ["trung", "tam"],
  ["hiep", "hoi"],
  ["chi", "hoi"],
]

const INSTITUTION_UNACCENTED_LEADING_4_PHRASES: readonly (readonly string[])[] = [
  ["to", "chuc"],
  ["tong", "hoi"],
]

const INSTITUTION_UNAMBIGUOUS_TOKENS = new Set([
  "ubnd",
  "mttq",
  "cty",
  "tnhh",
  "htx",
  "dntn",
  "dnxh",
  "vnrc",
  "foundation",
  "charity",
  "association",
  "organization",
  "organisation",
  "hospital",
  "university",
  "corporation",
  "company",
  "limited",
  "ltd",
  "llc",
  "jsc",
  "corp",
  "fund",
  "committee",
])

const SCHOOL_MULTI_QUALIFIERS: readonly (readonly string[])[] = [
  ["tieu", "hoc"],
  ["dai", "hoc"],
  ["cao", "dang"],
  ["mam", "non"],
  ["mau", "giao"],
  ["pho", "thong"],
  ["trung", "hoc"],
  ["trung", "cap"],
  ["noi", "tru"],
  ["dan", "toc"],
  ["quoc", "te"],
  ["lien", "cap"],
  ["day", "nghe"],
  ["chuyen", "biet"],
]

const SCHOOL_ACRONYM_QUALIFIERS = new Set(["thcs", "thpt", "ptth", "ptdtbt", "ptdtnt", "dh", "cd"])

const QUY_QUALIFIER_PHRASES: readonly (readonly string[])[] = [
  ["tu", "thien"],
  ["thien", "nguyen"],
  ["bao", "tro"],
  ["khuyen", "hoc"],
  ["hoc", "bong"],
  ["cong", "dong"],
  ["xa", "hoi"],
  ["phat", "trien"],
  ["nhan", "ai"],
  ["hy", "vong"],
  ["anh", "sang"],
  ["viet", "nam"],
  ["ho", "tro"],
  ["cham", "soc"],
  ["giao", "duc"],
  ["y", "te"],
  ["vi", "nguoi"],
  ["vi", "tre"],
  ["minh", "hoa"],
  ["trai", "tim"],
  ["nhi", "dong"],
  ["cuu", "tro"],
  ["thanh", "nien"],
]

const HOI_QUALIFIER_PHRASES: readonly (readonly string[])[] = [
  ["chu", "thap", "do"],
  ["bao", "tro"],
  ["bao", "ve"],
  ["tu", "thien"],
  ["thien", "nguyen"],
  ["khuyen", "hoc"],
  ["lien", "hiep"],
  ["phu", "nu"],
  ["nong", "dan"],
  ["cuu", "chien", "binh"],
  ["thanh", "nien"],
  ["sinh", "vien"],
  ["doanh", "nhan"],
  ["doanh", "nghiep"],
  ["nguoi", "khuyet", "tat"],
  ["nguoi", "mu"],
  ["nan", "nhan"],
  ["dong", "huong"],
  ["y", "hoc"],
  ["dong"],
]

const BANK_ACCOUNT_ORG_TOKENS = new Set([
  "ubnd",
  "mttq",
  "cty",
  "tnhh",
  "htx",
  "dntn",
  "dnxh",
  "vnrc",
  "bv",
  "bvdk",
  "foundation",
  "charity",
  "association",
  "organization",
  "organisation",
  "hospital",
  "university",
  "school",
  "company",
  "corporation",
  "limited",
  "ltd",
  "llc",
  "jsc",
  "corp",
  "org",
  "fund",
  "committee",
])

const BANK_ACCOUNT_ORG_PHRASES: readonly (readonly string[])[] = [
  ["cong", "ty"],
  ["co", "phan"],
  ["trach", "nhiem", "huu", "han"],
  ["to", "chuc"],
  ["benh", "vien"],
  ["uy", "ban"],
  ["mat", "tran"],
  ["chu", "thap", "do"],
  ["hoi", "ctd"],
  ["ban", "van", "dong"],
  ["ban", "cuu", "tro"],
  ["doanh", "nghiep"],
  ["hop", "tac", "xa"],
  ["hiep", "hoi"],
  ["chi", "hoi"],
  ["truong", "tieu", "hoc"],
  ["truong", "dai", "hoc"],
  ["truong", "mam", "non"],
  ["truong", "thcs"],
  ["truong", "thpt"],
  ["truong", "th"],
  ["truong", "mn"],
  ["truong", "cd"],
  ["truong", "dh"],
]

const COMMON_VN_SURNAMES = new Set([
  "nguyen",
  "tran",
  "le",
  "pham",
  "hoang",
  "huynh",
  "phan",
  "vu",
  "vo",
  "dang",
  "bui",
  "do",
  "ho",
  "ngo",
  "duong",
  "ly",
  "dinh",
  "truong",
  "doan",
  "trinh",
  "mai",
  "lam",
  "cao",
  "ta",
  "chau",
  "quach",
  "luu",
  "luong",
  "tong",
  "thai",
  "ha",
  "chu",
  "la",
  "khuat",
  "phung",
  "vuong",
  "ton",
  "nghiem",
  "bach",
  "mac",
  "kieu",
  "trieu",
  "dam",
  "nguy",
])

const COMMON_VN_MIDDLE_NAMES = new Set(["van", "thi", "duc", "minh", "quoc", "ngoc", "thanh", "xuan", "huu", "gia"])

const UNCONDITIONAL_SELF_CLAIM_LEAD_PHRASES: readonly (readonly string[])[] = [
  ["chung", "toi", "la"],
  ["toi", "la", "dai", "dien"],
  ["em", "la", "dai", "dien"],
  ["chung", "toi", "dai", "dien"],
  ["chung", "toi", "thay", "mat"],
  ["keu", "goi", "chinh", "thuc", "cua"],
  ["keu", "goi", "chinh", "thuc", "tu"],
  ["phat", "dong", "boi"],
  ["truc", "thuoc"],
  ["tai", "khoan", "chinh", "thuc", "cua"],
]

const QUALIFIED_SELF_CLAIM_LEAD_PHRASES: readonly (readonly string[])[] = [
  ["dai", "dien", "chinh", "thuc", "cua"],
  ["dai", "dien", "chinh", "thuc"],
  ["dai", "dien", "cua"],
  ["dai", "dien"],
  ["thay", "mat"],
]

const REPORTING_VERB_PHRASES: readonly (readonly string[])[] = [
  ["cho", "biet"],
  ["xac", "nhan"],
  ["thong", "bao"],
  ["chia", "se"],
  ["phat", "bieu"],
  ["cho", "hay"],
  ["noi"],
]

const FUNDRAISING_VERB_PHRASES: readonly (readonly string[])[] = [
  ["chinh", "thuc", "keu", "goi"],
  ["keu", "goi"],
  ["phat", "dong"],
  ["tiep", "nhan", "quyen", "gop"],
  ["van", "dong", "ung", "ho"],
  ["mo", "dot", "quyen", "gop"],
]

const PARTNER_OR_BENEFICIARY_BEFORE_PHRASES: readonly (readonly string[])[] = [
  ["phoi", "hop", "cung"],
  ["phoi", "hop", "voi"],
  ["phoi", "hop"],
  ["xac", "nhan", "cua"],
  ["xac", "nhan", "tu"],
  ["xac", "nhan"],
  ["dieu", "tri", "tai"],
  ["cap", "cuu", "tai"],
  ["chuyen", "den"],
  ["nhap", "vien"],
  ["nam", "tai"],
  ["hoc", "sinh"],
  ["benh", "nhan"],
  ["tai"],
  ["o"],
  ["cho"],
  ["den"],
  ["vao"],
  ["tu"],
  ["cua"],
]

const SUBJECT_BOUNDARY_WORDS = new Set(["va", "nen", "nhung", "ma", "toi", "em", "cha", "me", "bo"])
const SUBJECT_BOUNDARY_PHRASES: readonly (readonly string[])[] = [
  ["gia", "dinh"],
  ["nguoi", "nha"],
  ["chung", "toi"],
]

/**
 * Checks whether aligned token position `idx` starts a genuine official
 * organization / institution reference (and returns the matched head token length,
 * or `0` if not an institution). Strictly distinguishes:
 * - `"quỹ"` (fund) vs `"quý"` (honorific / personal name) and `"quy nhơn"` (city)
 * - `"cổ phần"` / `"tổ chức"` (accented) vs `"Cô Phan Thị Hoa"` / `"Tô Chúc Linh"`
 * - `"trường tiểu học"` (school) vs `"Trường Giang"` / `"Trương Thị Hoa"`
 * - `"hội chữ thập đỏ"` (association) vs `"Hội Nguyễn"`
 */
function institutionHeadLengthAt(tokens: AlignedTokens, idx: number): number {
  const { unicodeTokens, asciiTokens } = tokens
  if (idx < 0 || idx >= asciiTokens.length) return 0

  const uni = unicodeTokens[idx]!
  const asc = asciiTokens[idx]!

  // 1. Exact accented "quỹ" (tilde, never "quý" acute)
  if (uni === "quỹ") return 1

  // 2. Unaccented "quy" requires an explicit fund qualifier (blocks "Quy Nhơn", "Quy Nguyen", "Quy manh thuong quan")
  if (uni === "quy") {
    for (const q of QUY_QUALIFIER_PHRASES) {
      if (matchesPhraseAt(asciiTokens, idx + 1, q)) {
        return 1 + q.length
      }
    }
    return 0
  }

  // 3. Unambiguous ASCII institutional tokens (`ubnd`, `mttq`, `tnhh`, `foundation`, etc.)
  if (uni === asc && INSTITUTION_UNAMBIGUOUS_TOKENS.has(asc)) {
    return 1
  }

  // 4. Multi-word official institution phrases (diacritic-strict when token carries diacritics)
  if (matchesPhraseAt(asciiTokens, idx, ["hoi", "chu", "thap", "do"])) return 4
  if (matchesPhraseAt(asciiTokens, idx, ["mat", "tran", "to", "quoc"])) return 4
  if (matchesPhraseAt(asciiTokens, idx, ["uy", "ban", "nhan", "dan"])) return 4
  if (matchesPhraseAt(asciiTokens, idx, ["benh", "vien"])) return 2
  if (matchesPhraseAt(asciiTokens, idx, ["ban", "van", "dong"])) return 3
  if (matchesPhraseAt(asciiTokens, idx, ["ban", "cuu", "tro"])) return 3
  if (matchesPhraseAt(asciiTokens, idx, ["doanh", "nghiep"])) return 2
  if (matchesPhraseAt(asciiTokens, idx, ["hop", "tac", "xa"])) return 3
  if (matchesPhraseAt(asciiTokens, idx, ["cong", "ty"])) {
    // Reject accented personal lookalike like "Công Tý"
    const nextUni = unicodeTokens[idx + 1]!
    if ((uni === "công" || uni === "cong") && nextUni === "ty") {
      return 2
    }
    return 0
  }
  if (matchesPhraseAt(unicodeTokens, idx, ["tổ", "chức"])) return 2
  if (matchesPhraseAt(asciiTokens, idx, ["to", "chuc"]) && uni === "to" && unicodeTokens[idx + 1] === "chuc") {
    // Unaccented "to chuc" requires >= 4 tokens starting here (blocks "To Chuc Linh")
    if (asciiTokens.length - idx >= 4) return 2
  }
  if (matchesPhraseAt(unicodeTokens, idx, ["cổ", "phần"])) return 2

  // 5. Qualified "hội ..." / "hoi ..." (blocks "Hội Nguyễn")
  if (uni === "hội" || uni === "hoi") {
    for (const q of HOI_QUALIFIER_PHRASES) {
      if (matchesPhraseAt(asciiTokens, idx + 1, q)) {
        return 1 + q.length
      }
    }
  }

  // 6. Qualified "trường ..." / "truong ..." (blocks "Trường Giang", "Trương Thị Hoa")
  if (uni === "trường" || uni === "truong") {
    const nextAsc = asciiTokens[idx + 1] ?? ""
    if (SCHOOL_ACRONYM_QUALIFIERS.has(nextAsc)) return 2
    for (const q of SCHOOL_MULTI_QUALIFIERS) {
      if (matchesPhraseAt(asciiTokens, idx + 1, q)) {
        return 1 + q.length
      }
    }
  }

  return 0
}

function hasPartnerOrBeneficiaryPrefixBefore(asciiTokens: readonly string[], idx: number): boolean {
  for (const phrase of PARTNER_OR_BENEFICIARY_BEFORE_PHRASES) {
    if (idx >= phrase.length && matchesPhraseAt(asciiTokens, idx - phrase.length, phrase)) {
      return true
    }
  }
  return false
}

/**
 * Checks whether an entity name (such as `organizerName` / `organizerLegalName`)
 * explicitly claims official organization or institutional status, while
 * avoiding Vietnamese personal-name lookalikes like `"Quý Nguyễn"`,
 * `"Cô Phan Thị Hoa"`, `"Tô Chúc Linh"`, `"Trường Giang"`, or `"Hội Nguyễn"`.
 */
export function hasOfficialInstitutionClaimInName(rawName: string | null | undefined): boolean {
  const tokens = tokenizeAligned(rawName, MAX_NAME_CHARS)
  const { unicodeTokens, asciiTokens, hasDiacritics } = tokens
  if (asciiTokens.length === 0) return false

  // 1. Unambiguous ASCII institutional tokens
  for (let i = 0; i < asciiTokens.length; i += 1) {
    if (unicodeTokens[i] === asciiTokens[i] && INSTITUTION_UNAMBIGUOUS_TOKENS.has(asciiTokens[i]!)) {
      return true
    }
  }

  // 2. Diacritic-strict multi-word phrases when diacritics exist; position-guarded when unaccented
  if (hasDiacritics) {
    for (const phrase of INSTITUTION_ACCENTED_PHRASES) {
      if (hasTokenPhrase(unicodeTokens, phrase)) return true
    }
    if (unicodeTokens.length >= 3 && matchesPhraseAt(unicodeTokens, 0, ["trung", "tâm"])) {
      return true
    }
  } else {
    for (const phrase of INSTITUTION_UNACCENTED_ANYWHERE_PHRASES) {
      if (hasTokenPhrase(asciiTokens, phrase)) return true
    }
    if (asciiTokens.length >= 3) {
      for (const phrase of INSTITUTION_UNACCENTED_LEADING_3_PHRASES) {
        if (matchesPhraseAt(asciiTokens, 0, phrase)) return true
      }
    }
    if (asciiTokens.length >= 4) {
      for (const phrase of INSTITUTION_UNACCENTED_LEADING_4_PHRASES) {
        if (matchesPhraseAt(asciiTokens, 0, phrase)) return true
      }
    }
  }

  // 3. Per-token institutional heads (supports mixed diacritics like "Quy Từ Thiện Ánh Sáng"
  //    or "Truong Tiểu Học Minh Họa" while strictly rejecting "Quý Nguyễn", "Trường Giang", "Hội Nguyễn").
  if (unicodeTokens.includes("quỹ")) return true

  if (
    asciiTokens.length >= 3 &&
    unicodeTokens[0] === "quy" &&
    QUY_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
  ) {
    return true
  }

  if (
    asciiTokens.length >= 3 &&
    (unicodeTokens[0] === "hội" || unicodeTokens[0] === "hoi") &&
    HOI_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
  ) {
    return true
  }

  if (asciiTokens.length >= 3 && (unicodeTokens[0] === "trường" || unicodeTokens[0] === "truong")) {
    const second = asciiTokens[1] ?? ""
    if (
      SCHOOL_ACRONYM_QUALIFIERS.has(second) ||
      SCHOOL_MULTI_QUALIFIERS.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
    ) {
      return true
    }
  }

  return false
}

/**
 * Returns true if a bank account holder name contains institutional/organization
 * markers. Guards `"quy"`, `"hoi"`, and `"trung tam"` so personal bank account
 * names like `"NGUYEN THI NGOC QUY"`, `"NGUYEN THI KIM HOI"`, and
 * `"NGUYEN TRUNG TAM"` are never misclassified as organization accounts.
 */
export function hasOrgMarkerInAccountName(accountName: string | null | undefined): boolean {
  const { asciiTokens } = tokenizeAligned(accountName, MAX_NAME_CHARS)
  if (asciiTokens.length === 0) return false

  for (const token of asciiTokens) {
    if (BANK_ACCOUNT_ORG_TOKENS.has(token)) return true
  }

  for (const phrase of BANK_ACCOUNT_ORG_PHRASES) {
    if (hasTokenPhrase(asciiTokens, phrase)) return true
  }

  // Leading "TRUNG TAM ..." / "MAI AM ..." (>= 3 tokens) are institutional; "NGUYEN TRUNG TAM" is personal.
  if (
    asciiTokens.length >= 3 &&
    (matchesPhraseAt(asciiTokens, 0, ["trung", "tam"]) || matchesPhraseAt(asciiTokens, 0, ["mai", "am"]))
  ) {
    return true
  }

  // "QUY" is institutional when leading with a non-personal/org qualifier or anywhere followed by a fund qualifier.
  for (let i = 0; i < asciiTokens.length; i += 1) {
    if (asciiTokens[i] === "quy") {
      if (QUY_QUALIFIER_PHRASES.some((p) => matchesPhraseAt(asciiTokens, i + 1, p))) {
        return true
      }
      if (
        i === 0 &&
        asciiTokens.length >= 3 &&
        !COMMON_VN_SURNAMES.has(asciiTokens[1]!) &&
        !COMMON_VN_MIDDLE_NAMES.has(asciiTokens[1]!)
      ) {
        return true
      }
    }
    if (asciiTokens[i] === "hoi") {
      if (HOI_QUALIFIER_PHRASES.some((p) => matchesPhraseAt(asciiTokens, i + 1, p))) {
        return true
      }
    }
  }

  return false
}

/**
 * Returns true ONLY when the bank account name has positive Vietnamese personal
 * name evidence (a common Vietnamese surname or middle name) and zero
 * institutional markers — without the 2–4-word generic fallback.
 */
function hasPositivePersonalNameEvidence(accountName: string | null | undefined): boolean {
  if (!accountName?.trim()) return false
  if (hasOrgMarkerInAccountName(accountName)) return false

  const { asciiTokens } = tokenizeAligned(accountName, MAX_NAME_CHARS)
  if (asciiTokens.length < 2 || asciiTokens.length > 5) return false
  for (const token of asciiTokens) {
    if (/[0-9]/.test(token)) return false
  }

  const first = asciiTokens[0] ?? ""
  const last = asciiTokens[asciiTokens.length - 1] ?? ""
  const hasVnSurname = COMMON_VN_SURNAMES.has(first) || COMMON_VN_SURNAMES.has(last)
  const hasVnMiddle = asciiTokens.slice(1, -1).some((tok) => COMMON_VN_MIDDLE_NAMES.has(tok))
  return hasVnSurname || hasVnMiddle
}

/**
 * Heuristic check for whether a bank account holder name looks like a natural
 * person's full name (e.g. `"NGUYEN VAN MINH"`, `"TRAN THI LAN"`), strictly
 * returning `false` when institutional markers are present.
 */
export function looksLikePersonalAccountName(accountName: string | null | undefined): boolean {
  if (!accountName?.trim()) return false
  if (hasOrgMarkerInAccountName(accountName)) return false

  const { asciiTokens } = tokenizeAligned(accountName, MAX_NAME_CHARS)
  if (asciiTokens.length < 2 || asciiTokens.length > 5) return false

  for (const token of asciiTokens) {
    if (/[0-9]/.test(token)) return false
  }

  return hasPositivePersonalNameEvidence(accountName) || asciiTokens.length <= 4
}

interface ClaimedOrgContext {
  claimed: boolean
  claimedName?: string
  fromTextOnly: boolean
}

const CLAIMED_NAME_STOP_WORDS = new Set(["dang", "xin", "can", "se", "da", "vua", "hien", "duoc", "la", "de"])

const LEGAL_FORM_PHRASES: readonly (readonly string[])[] = [
  ["trach", "nhiem", "huu", "han"],
  ["mot", "thanh", "vien"],
  ["co", "phan"],
  ["hop", "danh"],
  ["tu", "nhan"],
  ["lien", "doanh"],
  ["tnhh"],
  ["mtv"],
  ["1tv"],
  ["cp"],
]

function skipLegalFormTokens(asciiTokens: readonly string[], startIdx: number): number {
  let cursor = startIdx
  let advanced = true
  while (advanced && cursor < asciiTokens.length) {
    advanced = false
    for (const phrase of LEGAL_FORM_PHRASES) {
      if (matchesPhraseAt(asciiTokens, cursor, phrase)) {
        cursor += phrase.length
        advanced = true
        break
      }
    }
  }
  return cursor
}

function sliceClaimedOrgName(asciiTokens: readonly string[], instStart: number, instLen: number): string | undefined {
  const afterLegal = skipLegalFormTokens(asciiTokens, instStart + instLen)
  let endIdx = Math.min(asciiTokens.length, afterLegal + 4)
  for (let j = afterLegal; j < endIdx; j += 1) {
    if (
      CLAIMED_NAME_STOP_WORDS.has(asciiTokens[j]!) ||
      FUNDRAISING_VERB_PHRASES.some((v) => matchesPhraseAt(asciiTokens, j, v)) ||
      REPORTING_VERB_PHRASES.some((v) => matchesPhraseAt(asciiTokens, j, v))
    ) {
      endIdx = j
      break
    }
  }
  // If only head + legal-form tokens remain with zero distinctive name tokens, treat the name as unknown
  // so generic "Công ty TNHH" does not trigger a false org-vs-org mismatch.
  if (endIdx <= afterLegal) {
    return undefined
  }
  return asciiTokens.slice(instStart, endIdx).join(" ")
}

interface TextOfficialClaimMatch {
  claimedName?: string
}

function detectTextOfficialClaimInClause(tokens: AlignedTokens): TextOfficialClaimMatch | null {
  const { asciiTokens } = tokens
  if (asciiTokens.length === 0) return null

  // 1. Explicit first-person / official self-claim phrase ("chúng tôi là ...", "phát động bởi ...", "tài khoản chính thức của ...")
  //    immediately followed by a genuine official institution head.
  //    For bare "đại diện ..." / "thay mặt ...", require a following fundraising verb and reject reporting quotes
  //    ("Đại diện Bệnh viện Nhi Đồng cho biết chi phí phẫu thuật...").
  for (let i = 0; i < asciiTokens.length; i += 1) {
    let matchedUnconditional = false
    for (const lead of UNCONDITIONAL_SELF_CLAIM_LEAD_PHRASES) {
      if (matchesPhraseAt(asciiTokens, i, lead)) {
        const instStart = i + lead.length
        const instLen = institutionHeadLengthAt(tokens, instStart)
        if (instLen > 0) {
          return { claimedName: sliceClaimedOrgName(asciiTokens, instStart, instLen) }
        }
        matchedUnconditional = true
        break
      }
    }
    if (matchedUnconditional) continue

    for (const lead of QUALIFIED_SELF_CLAIM_LEAD_PHRASES) {
      if (matchesPhraseAt(asciiTokens, i, lead)) {
        const instStart = i + lead.length
        const instLen = institutionHeadLengthAt(tokens, instStart)
        if (instLen > 0) {
          const verbStart = skipLegalFormTokens(asciiTokens, instStart + instLen)
          const verbEnd = Math.min(asciiTokens.length, verbStart + 6)
          let hasReportingVerb = false
          let hasFundraisingVerb = false
          for (let j = verbStart; j < verbEnd; j += 1) {
            if (REPORTING_VERB_PHRASES.some((v) => matchesPhraseAt(asciiTokens, j, v))) {
              hasReportingVerb = true
              break
            }
            if (FUNDRAISING_VERB_PHRASES.some((v) => matchesPhraseAt(asciiTokens, j, v))) {
              hasFundraisingVerb = true
              break
            }
          }
          if (hasFundraisingVerb && !hasReportingVerb) {
            return { claimedName: sliceClaimedOrgName(asciiTokens, instStart, instLen) }
          }
        }
        break
      }
    }
  }

  // 2. Official institution subject followed within the SAME clause (0..5 tokens after legal form) by an explicit fundraising verb
  //    ("Quỹ X kêu gọi", "Hội Chữ thập đỏ tỉnh X kêu gọi", "Bệnh viện Y phát động"),
  //    excluding partner/beneficiary prefixes ("phối hợp UBND", "tại Bệnh viện").
  //    Running per clause prevents cross-sentence false positives like
  //    "Theo bác sĩ Bệnh viện Nhi Đồng. Gia đình kêu gọi giúp đỡ" and beneficiary-only titles like
  //    "Trường Tiểu học Bản Cao cần xây lại mái trường".
  for (let i = 0; i < asciiTokens.length; i += 1) {
    const instLen = institutionHeadLengthAt(tokens, i)
    if (instLen === 0) continue
    if (hasPartnerOrBeneficiaryPrefixBefore(asciiTokens, i)) continue

    const afterLegal = skipLegalFormTokens(asciiTokens, i + instLen)
    const verbWindowEnd = Math.min(asciiTokens.length, afterLegal + 6)
    for (let j = afterLegal; j < verbWindowEnd; j += 1) {
      // Stop scanning when a conjunction or new subject starts (e.g. "... Bệnh viện Chợ Rẫy và gia đình kêu gọi ...")
      if (
        SUBJECT_BOUNDARY_WORDS.has(asciiTokens[j]!) ||
        SUBJECT_BOUNDARY_PHRASES.some((p) => matchesPhraseAt(asciiTokens, j, p))
      ) {
        break
      }
      if (FUNDRAISING_VERB_PHRASES.some((verb) => matchesPhraseAt(asciiTokens, j, verb))) {
        return { claimedName: j > afterLegal ? asciiTokens.slice(i, j).join(" ") : undefined }
      }
    }
  }

  return null
}

function detectTextOfficialClaim(rawText: string | null | undefined, maxChars: number): TextOfficialClaimMatch | null {
  if (!rawText?.trim()) return null
  const bounded = rawText.slice(0, maxChars)
  for (const clause of splitClauses(bounded)) {
    const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
    const claim = detectTextOfficialClaimInClause(tokens)
    if (claim) return claim
  }
  return null
}

function detectClaimedOrganization(input: ConsistencyEvaluationInput): ClaimedOrgContext {
  const organizerLegal = input.organizerLegalName?.trim()
  const organizerDisplay = input.organizerName?.trim()
  const organizerKind = input.organizerKind?.trim().toLowerCase()

  if (organizerKind === "organization") {
    return {
      claimed: true,
      claimedName: organizerLegal || organizerDisplay || undefined,
      fromTextOnly: false,
    }
  }

  if (hasOfficialInstitutionClaimInName(organizerLegal)) {
    return { claimed: true, claimedName: organizerLegal, fromTextOnly: false }
  }
  if (hasOfficialInstitutionClaimInName(organizerDisplay)) {
    return { claimed: true, claimedName: organizerDisplay, fromTextOnly: false }
  }

  const titleClaim = detectTextOfficialClaim(input.campaignTitle, 500)
  if (titleClaim) {
    return { claimed: true, claimedName: titleClaim.claimedName, fromTextOnly: true }
  }

  const bodyText = [input.campaignSummary, input.campaignStory].filter(Boolean).join("\n")
  const bodyClaim = detectTextOfficialClaim(bodyText, MAX_TEXT_CHARS)
  if (bodyClaim) {
    return { claimed: true, claimedName: bodyClaim.claimedName, fromTextOnly: true }
  }

  return { claimed: false, fromTextOnly: false }
}

const GENERIC_ORG_COMPARISON_TOKENS = new Set([
  "quy",
  "tu",
  "thien",
  "nguyen",
  "xa",
  "hoi",
  "cong",
  "dong",
  "ho",
  "tro",
  "nhan",
  "ai",
  "dao",
  "benh",
  "vien",
  "truong",
  "hoc",
  "tieu",
  "trung",
  "dai",
  "cao",
  "dang",
  "mam",
  "non",
  "chu",
  "thap",
  "do",
  "ctd",
  "ubnd",
  "uy",
  "ban",
  "mat",
  "tran",
  "to",
  "quoc",
  "doan",
  "thanh",
  "nien",
  "ty",
  "cty",
  "tnhh",
  "co",
  "phan",
  "cp",
  "mtv",
  "1tv",
  "mot",
  "trach",
  "nhiem",
  "huu",
  "han",
  "chuc",
  "tam",
  "mai",
  "am",
  "chua",
  "nha",
  "tho",
  "tinh",
  "huyen",
  "phuong",
  "quan",
  "tp",
  "pho",
  "th",
  "thcs",
  "thpt",
  "viet",
  "nam",
  "vn",
])

function hasSharedDistinctiveOrgToken(accountName: string, claimedName: string | undefined): boolean {
  if (!claimedName?.trim()) return false
  const accountTokens = tokenizeAligned(accountName, MAX_NAME_CHARS).asciiTokens.filter(
    (t) => !GENERIC_ORG_COMPARISON_TOKENS.has(t)
  )
  const claimedSet = new Set(
    tokenizeAligned(claimedName, MAX_NAME_CHARS).asciiTokens.filter((t) => !GENERIC_ORG_COMPARISON_TOKENS.has(t))
  )
  if (accountTokens.length === 0 || claimedSet.size === 0) return false
  return accountTokens.some((t) => claimedSet.has(t))
}

function claimedNameIndicatesFund(claimedName: string | undefined): boolean {
  if (!claimedName?.trim()) return false
  const tokens = tokenizeAligned(claimedName, MAX_NAME_CHARS)
  if (tokens.hasDiacritics) {
    return tokens.unicodeTokens.includes("quỹ")
  }
  return tokens.asciiTokens.includes("quy") && hasOfficialInstitutionClaimInName(claimedName)
}

function evaluateOrgVsAccountConsistency(input: ConsistencyEvaluationInput): {
  signal: RiskSignal | null
  delta: number
} {
  const accountName = input.accountName?.trim()
  if (!accountName) return { signal: null, delta: 0 }

  const orgClaim = detectClaimedOrganization(input)
  if (!orgClaim.claimed) return { signal: null, delta: 0 }

  const accountHasOrgMarker = hasOrgMarkerInAccountName(accountName)
  const accountIsPersonal = looksLikePersonalAccountName(accountName)

  const comparison = orgClaim.claimedName ? compareOrgLegalName(accountName, orgClaim.claimedName) : null
  const positivePersonalAccount = hasPositivePersonalNameEvidence(accountName)
  const firstAccountToken = tokenizeAligned(accountName, MAX_NAME_CHARS).asciiTokens[0] ?? ""
  const hasDistinctiveOverlap =
    comparison?.matchLevel === "partial_match" ? hasSharedDistinctiveOrgToken(accountName, orgClaim.claimedName) : true
  const isMatchedFundAccount =
    firstAccountToken === "quy" &&
    claimedNameIndicatesFund(orgClaim.claimedName) &&
    (comparison?.matchLevel === "strong_match" || (comparison?.matchLevel === "partial_match" && hasDistinctiveOverlap))
  const effectiveAccountHasOrgMarker = accountHasOrgMarker || isMatchedFundAccount

  // Exact diacritic-folded match (e.g. "Quỹ Minh Tâm" === "QUY MINH TAM", "Quỹ Phạm Văn An" === "QUY PHAM VAN AN",
  // "Mái Ấm Ánh Dương" === "MAI AM ANH DUONG") always matches without penalty.
  if (comparison?.matchLevel === "exact") {
    return { signal: null, delta: 0 }
  }

  // For `strong_match`, override the early return ONLY when there is positive Vietnamese personal-name
  // evidence lacking institutional markers (e.g. "Công ty TNHH Nguyễn Văn An" / "Quỹ Nguyễn Văn An" paired
  // with personal bank account "NGUYEN VAN AN").
  if (comparison?.matchLevel === "strong_match" && !(positivePersonalAccount && !effectiveAccountHasOrgMarker)) {
    return { signal: null, delta: 0 }
  }

  // Abbreviated org bank account (e.g. "HOI CTD TINH MINH HOA", "TRUONG TH MINH HOA") or matched `QUY ...` fund account:
  // on `partial_match` WITH at least one shared distinctive (non-generic) token and either an institutional marker
  // or no leading personal surname, emit a softer "needs verification" warn rather than a fraud/mismatch flag.
  // Two different organizations sharing only generic qualifiers ("Quỹ Từ Thiện Ánh Sáng" vs "QUY TU THIEN HY VONG")
  // fall through as a mismatch.
  if (
    comparison?.matchLevel === "partial_match" &&
    hasDistinctiveOverlap &&
    (effectiveAccountHasOrgMarker || (!positivePersonalAccount && !COMMON_VN_SURNAMES.has(firstAccountToken)))
  ) {
    return {
      delta: 12,
      signal: {
        id: "consistency-org-account-partial-match",
        pillar: "bank_account",
        severity: "warn",
        titleVi: "Tên chủ tài khoản chỉ khớp một phần với tên tổ chức (có thể viết tắt)",
        detailVi:
          "Tên chủ tài khoản ngân hàng chỉ trùng một phần từ khóa với tên tổ chức khai báo. Nên đối chiếu lại tên đầy đủ hoặc giấy xác nhận tài khoản của tổ chức trước khi chuyển tiền.",
        source: "rules",
      },
    }
  }

  // Case A: Claimed official org/institution, but bank account looks like a personal name
  if (accountIsPersonal && !effectiveAccountHasOrgMarker) {
    return {
      delta: 32,
      signal: {
        id: "consistency-org-personal-account-mismatch",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Danh nghĩa tổ chức/cơ quan nhưng tài khoản nhận tiền đứng tên cá nhân",
        detailVi:
          "Chiến dịch nêu danh nghĩa quỹ, tổ chức, bệnh viện, trường học hoặc cơ quan nhưng tên chủ tài khoản ngân hàng lại mang dạng tên cá nhân và không khớp tổ chức công bố. Đây là dấu hiệu rủi ro rất cao cần xác minh trực tiếp.",
        source: "rules",
      },
    }
  }

  const isEffectiveMismatch =
    Boolean(comparison) &&
    (comparison!.matchLevel === "mismatch" || (comparison!.matchLevel === "partial_match" && !hasDistinctiveOverlap))

  // Case B: Explicit organization name clearly mismatches a different non-personal account name
  if (!orgClaim.fromTextOnly && isEffectiveMismatch) {
    return {
      delta: 28,
      signal: {
        id: "consistency-org-account-name-mismatch",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Tên chủ tài khoản không khớp với tên tổ chức đứng ra kêu gọi",
        detailVi:
          "Tên chủ tài khoản nhận tiền khác biệt rõ rệt so với tên tổ chức/đơn vị kêu gọi được khai báo. Người ủng hộ nên đối chiếu trực tiếp giấy phép hoặc xác nhận chính thức của tổ chức trước khi chuyển tiền.",
        source: "rules",
      },
    }
  }

  // Case C: Text-only claim of official institution with mismatched account name
  if (orgClaim.fromTextOnly && isEffectiveMismatch) {
    if (!accountHasOrgMarker) {
      return {
        delta: 28,
        signal: {
          id: "consistency-org-personal-account-mismatch",
          pillar: "bank_account",
          severity: "flag",
          titleVi: "Nội dung mang danh nghĩa tổ chức nhưng tên chủ tài khoản không tương ứng",
          detailVi:
            "Bài kêu gọi nêu danh nghĩa tổ chức/đơn vị chính thức nhưng tên chủ tài khoản nhận tiền không thể hiện tên tổ chức tương ứng. Cần xác minh trực tiếp qua kênh chính thức của tổ chức.",
          source: "rules",
        },
      }
    }
    return {
      delta: 16,
      signal: {
        id: "consistency-org-account-name-mismatch",
        pillar: "bank_account",
        severity: "warn",
        titleVi: "Tên tổ chức chủ tài khoản không trùng với đơn vị được nêu trong bài kêu gọi",
        detailVi:
          "Bài kêu gọi nhắc danh nghĩa một tổ chức/đơn vị chính thức nhưng tài khoản nhận tiền lại đứng tên một tổ chức khác. Nên xác nhận quan hệ ủy quyền chính thức trước khi chuyển tiền.",
        source: "rules",
      },
    }
  }

  return { signal: null, delta: 0 }
}

// ---------------------------------------------------------------------------
// 2. High-Goal Missing Transparency Essentials (>= 50_000_000n via BigInt)
// ---------------------------------------------------------------------------

const BENEFICIARY_CUE_PHRASES: readonly (readonly string[])[] = [
  ["doi", "tuong", "thu", "huong"],
  ["don", "vi", "tiep", "nhan"],
  ["nguoi", "thu", "huong"],
]
const TIMELINE_CUE_PHRASES: readonly (readonly string[])[] = [
  ["thoi", "gian", "tiep", "nhan"],
  ["thoi", "han", "giai", "ngan"],
  ["han", "cuoi"],
  ["ket", "thuc", "vao"],
]
const STATEMENT_PLAN_CUE_PHRASES: readonly (readonly string[])[] = [
  ["sao", "ke"],
  ["giai", "ngan"],
  ["hoa", "don"],
  ["bien", "ban"],
  ["chung", "tu"],
  ["cong", "khai", "thu", "chi"],
  ["minh", "bach", "tai", "chinh"],
]
const DATE_LITERAL_RE = /\b\d{1,2}[/.-]\d{1,2}[/.-]20\d{2}\b/
const DATED_RANGE_ACCENTED_RE = /(?:^|[^\p{L}\p{N}])(?:từ|đến)\s+ngày\s+\d{1,2}\b/iu
const DATED_RANGE_UNACCENTED_RE = /\b(?:tu|den)\s+ngay\s+\d{1,2}\b/i
const TIMELINE_DATE_CONTEXT_PHRASES: readonly (readonly string[])[] = [
  ["den"],
  ["han"],
  ["ket", "thuc"],
  ["tiep", "nhan"],
  ["giai", "ngan"],
  ["thoi", "gian"],
  ["thoi", "han"],
  ["dong", "dot"],
]
const BIRTH_OR_INCIDENT_DATE_PHRASES: readonly (readonly string[])[] = [
  ["sinh", "ngay"],
  ["chao", "doi"],
  ["nhap", "vien"],
  ["tai", "nan"],
]

const TRANSPARENCY_NEGATION_ACCENTED: readonly (readonly string[])[] = [
  ["không", "thể", "cung", "cấp"],
  ["không", "thể", "công", "khai"],
  ["không", "cung", "cấp"],
  ["chưa", "cung", "cấp"],
  ["không", "công", "khai"],
  ["chưa", "công", "khai"],
  ["không", "cam", "kết"],
  ["không", "gửi"],
  ["chưa", "gửi"],
  ["không", "đăng"],
  ["chưa", "đăng"],
  ["không", "xuất"],
  ["chưa", "xuất"],
  ["không", "có"],
  ["không", "cần"],
  ["không", "phải"],
  ["không", "hề"],
  ["chưa", "có"],
  ["chưa", "hề"],
  ["không"],
  ["chưa"],
  ["thiếu"],
]

const TRANSPARENCY_NEGATION_UNACCENTED: readonly (readonly string[])[] = [
  ["khong", "the", "cung", "cap"],
  ["khong", "the", "cong", "khai"],
  ["khong", "cung", "cap"],
  ["chua", "cung", "cap"],
  ["khong", "cong", "khai"],
  ["chua", "cong", "khai"],
  ["khong", "cam", "ket"],
  ["khong", "gui"],
  ["chua", "gui"],
  ["khong", "dang"],
  ["chua", "dang"],
  ["khong", "xuat"],
  ["chua", "xuat"],
  ["khong", "co"],
  ["khong", "can"],
  ["khong", "phai"],
  ["khong", "he"],
  ["chua", "co"],
  ["chua", "he"],
  ["khong"],
  ["chua"],
  ["thieu"],
]

const TRANSPARENCY_POST_NEGATION_ACCENTED: readonly (readonly string[])[] = [
  ["không", "được", "công", "khai"],
  ["chưa", "được", "công", "khai"],
  ["không", "công", "khai"],
  ["chưa", "công", "khai"],
  ["không", "có"],
  ["chưa", "có"],
  ["chưa", "cập", "nhật"],
]

const TRANSPARENCY_POST_NEGATION_UNACCENTED: readonly (readonly string[])[] = [
  ["khong", "duoc", "cong", "khai"],
  ["chua", "duoc", "cong", "khai"],
  ["khong", "cong", "khai"],
  ["chua", "cong", "khai"],
  ["khong", "co"],
  ["chua", "co"],
  ["chua", "cap", "nhat"],
]

const TRANSPARENCY_POST_NEGATION_FILLERS = new Set(["hien", "la", "dang", "van"])

function hasTransparencyNegationAfter(tokens: AlignedTokens, matchEndIdx: number): boolean {
  let pos = matchEndIdx
  if (pos < tokens.asciiTokens.length && TRANSPARENCY_POST_NEGATION_FILLERS.has(tokens.asciiTokens[pos]!)) {
    pos += 1
  }
  if (pos >= tokens.asciiTokens.length) return false

  if (tokens.hasDiacritics) {
    for (const neg of TRANSPARENCY_POST_NEGATION_ACCENTED) {
      if (matchesPhraseAt(tokens.unicodeTokens, pos, neg)) return true
    }
    if (tokens.unicodeTokens[pos] === tokens.asciiTokens[pos]) {
      for (const neg of TRANSPARENCY_POST_NEGATION_UNACCENTED) {
        if (matchesPhraseAt(tokens.asciiTokens, pos, neg)) return true
      }
    }
    return false
  }

  for (const neg of TRANSPARENCY_POST_NEGATION_UNACCENTED) {
    if (matchesPhraseAt(tokens.asciiTokens, pos, neg)) return true
  }
  return false
}

function splitClauses(rawText: string): string[] {
  // Split on `.` only when followed by whitespace or end-of-text so abbreviations like `TP.HCM` stay intact.
  return rawText.split(/[,;!?\n]+|\.(?=\s|$)/).filter((part) => part.trim().length > 0)
}

const TRANSPARENCY_NEGATION_GAP_WORDS = new Set([
  "co",
  "can",
  "cong",
  "khai",
  "ke",
  "hoach",
  "thong",
  "tin",
  "ro",
  "rang",
  "ve",
  "ban",
  "cu",
  "the",
  "link",
  "duong",
  "dan",
  "cho",
  "cua",
  "cac",
  "moi",
  "bat",
  "ky",
  "sao",
  "giai",
  "ngan",
  "hoa",
  "don",
  "bien",
  "chung",
  "tu",
  "hay",
  "hoac",
  "va",
  "thoi",
  "han",
  "gian",
  "doi",
  "tuong",
  "thu",
  "huong",
  "ngay",
])

function isTransparencyNegationGoverning(tokens: AlignedTokens, negEndIdx: number, matchIdx: number): boolean {
  if (negEndIdx > matchIdx) return false
  if (matchIdx - negEndIdx > 8) return false
  for (let i = negEndIdx; i < matchIdx; i += 1) {
    if (!TRANSPARENCY_NEGATION_GAP_WORDS.has(tokens.asciiTokens[i]!)) {
      return false
    }
  }
  return true
}

function hasTransparencyNegationBefore(tokens: AlignedTokens, matchIdx: number): boolean {
  let windowStart = Math.max(0, matchIdx - 10)
  for (let pos = matchIdx - 1; pos >= windowStart; pos -= 1) {
    const asc = tokens.asciiTokens[pos]
    if (asc === "nhung" || asc === "ma") {
      if (asc === "nhung" && pos > 0 && tokens.asciiTokens[pos - 1] === "khong") continue
      windowStart = pos + 1
      break
    }
  }
  if (tokens.hasDiacritics) {
    for (let pos = windowStart; pos < matchIdx; pos += 1) {
      if (
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "chỉ"]) ||
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "những"])
      ) {
        continue
      }
      for (const neg of TRANSPARENCY_NEGATION_ACCENTED) {
        if (
          matchesPhraseAt(tokens.unicodeTokens, pos, neg) &&
          isTransparencyNegationGoverning(tokens, pos + neg.length, matchIdx)
        ) {
          return true
        }
      }
      // Also support mixed-diacritic clauses (e.g. "Khong có sao kê") when the negation token itself is plain ASCII
      // while preserving the "chữa" != "chưa" distinction.
      if (tokens.unicodeTokens[pos] === tokens.asciiTokens[pos]) {
        if (matchesPhraseAt(tokens.asciiTokens, pos, ["chua", "benh"])) continue
        if (
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "chi"]) ||
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "nhung"])
        ) {
          continue
        }
        for (const neg of TRANSPARENCY_NEGATION_UNACCENTED) {
          if (
            matchesPhraseAt(tokens.asciiTokens, pos, neg) &&
            isTransparencyNegationGoverning(tokens, pos + neg.length, matchIdx)
          ) {
            return true
          }
        }
      }
    }
    return false
  }
  for (let pos = windowStart; pos < matchIdx; pos += 1) {
    if (
      matchesPhraseAt(tokens.asciiTokens, pos, ["chua", "benh"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "chi"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "nhung"])
    ) {
      continue
    }
    for (const neg of TRANSPARENCY_NEGATION_UNACCENTED) {
      if (
        matchesPhraseAt(tokens.asciiTokens, pos, neg) &&
        isTransparencyNegationGoverning(tokens, pos + neg.length, matchIdx)
      ) {
        return true
      }
    }
  }
  return false
}

function hasPositivePhraseInRawText(rawText: string, phrases: readonly (readonly string[])[]): boolean {
  for (const clause of splitClauses(rawText)) {
    const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
    for (let i = 0; i < tokens.asciiTokens.length; i += 1) {
      for (const phrase of phrases) {
        if (
          matchesPhraseAt(tokens.asciiTokens, i, phrase) &&
          !hasTransparencyNegationBefore(tokens, i) &&
          !hasTransparencyNegationAfter(tokens, i + phrase.length)
        ) {
          return true
        }
      }
    }
  }
  return false
}

function hasBeneficiaryInfo(input: ConsistencyEvaluationInput, rawCombinedText: string): boolean {
  return Boolean(input.beneficiaryName?.trim()) || hasPositivePhraseInRawText(rawCombinedText, BENEFICIARY_CUE_PHRASES)
}

function hasDatedRangeCue(rawText: string): boolean {
  for (const clause of splitClauses(rawText)) {
    const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
    const isBirthOrIncident = BIRTH_OR_INCIDENT_DATE_PHRASES.some((p) => hasTokenPhrase(tokens.asciiTokens, p))
    if (isBirthOrIncident) continue

    const hasRange = tokens.hasDiacritics
      ? DATED_RANGE_ACCENTED_RE.test(clause.normalize("NFC"))
      : DATED_RANGE_UNACCENTED_RE.test(clause)
    if (hasRange) return true

    if (
      DATE_LITERAL_RE.test(clause) &&
      TIMELINE_DATE_CONTEXT_PHRASES.some((p) => hasTokenPhrase(tokens.asciiTokens, p))
    ) {
      return true
    }
  }
  return false
}

function hasTimelineInfo(input: ConsistencyEvaluationInput, rawCombinedText: string): boolean {
  return (
    Boolean(input.endsAt?.trim()) ||
    hasDatedRangeCue(rawCombinedText) ||
    hasPositivePhraseInRawText(rawCombinedText, TIMELINE_CUE_PHRASES)
  )
}

function hasStatementPlanInfo(input: ConsistencyEvaluationInput, rawCombinedText: string): boolean {
  return (
    Boolean(input.statementFreshness?.trim()) ||
    Boolean(input.publicStatementUrl?.trim()) ||
    hasPositivePhraseInRawText(rawCombinedText, STATEMENT_PLAN_CUE_PHRASES)
  )
}

function hasVerifiableContactChannel(input: ConsistencyEvaluationInput): boolean {
  if (input.phone?.trim() || (input.extractedPhoneCount ?? 0) > 0) return true
  if (input.organizerVerificationStatus?.trim().toLowerCase() === "verified") return true
  const hasOrgIdentity = Boolean(input.organizerName?.trim() || input.organizerLegalName?.trim())
  const hasChannel = Boolean(input.socialUrl?.trim() || input.organizerHandle?.trim() || input.campaignSlug?.trim())
  return hasOrgIdentity && hasChannel
}

function evaluateHighGoalTransparency(
  input: ConsistencyEvaluationInput,
  textAscii: string
): { signal: RiskSignal | null; delta: number } {
  const goalVnd = parseExactVndBigInt(input.goalAmountVnd)
  if (goalVnd === null || goalVnd < HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND) {
    return { signal: null, delta: 0 }
  }

  const missing: string[] = []
  if (!hasBeneficiaryInfo(input, textAscii)) {
    missing.push("đối tượng thụ hưởng cụ thể")
  }
  if (!hasTimelineInfo(input, textAscii)) {
    missing.push("thời hạn tiếp nhận/kết thúc")
  }
  if (!hasStatementPlanInfo(input, textAscii)) {
    missing.push("kế hoạch sao kê và chứng từ minh bạch")
  }
  if (!hasVerifiableContactChannel(input)) {
    missing.push("kênh liên hệ hoặc danh tính người tổ chức có thể đối chiếu")
  }

  if (missing.length === 0) {
    return { signal: null, delta: 0 }
  }

  const isFlag = missing.length >= 3 || (goalVnd >= VERY_HIGH_GOAL_TRANSPARENCY_THRESHOLD_VND && missing.length >= 2)
  const formattedGoal = formatBigIntVnd(goalVnd)

  return {
    delta: isFlag ? 24 : 14,
    signal: {
      id: "consistency-high-goal-missing-transparency",
      pillar: "campaign_content",
      severity: isFlag ? "flag" : "warn",
      titleVi: isFlag
        ? "Mục tiêu kêu gọi lớn nhưng thiếu nhiều thông tin minh bạch thiết yếu"
        : "Mục tiêu kêu gọi từ 50 triệu đồng trở lên nhưng còn thiếu chi tiết xác minh",
      detailVi: `Chiến dịch đặt mục tiêu ${formattedGoal} nhưng chưa thấy rõ: ${missing.join(", ")}. Với khoản kêu gọi lớn, cần có đầy đủ kế hoạch công khai và đối chiếu trước khi ủng hộ.`,
      source: "rules",
    },
  }
}

// ---------------------------------------------------------------------------
// 3. Give.vn Impersonation / Unverified Official Claim
// ---------------------------------------------------------------------------

const GIVE_IMPERSONATION_PHRASES: readonly string[] = [
  "chinh thuc tren give.vn",
  "chinh thuc cua give.vn",
  "chinh thuc tai give.vn",
  "chinh thuc tren give vn",
  "chinh thuc tren nen tang give.vn",
  "chinh thuc cua nen tang give.vn",
  "duoc give.vn bao tro",
  "duoc give vn bao tro",
  "duoc nen tang give.vn bao tro",
  "give.vn bao tro",
  "give vn bao tro",
  "duoc bao tro boi give.vn",
  "da duoc bao tro boi give.vn",
  "duoc bao tro boi nen tang give.vn",
  "bao tro boi give.vn",
  "bao tro boi nen tang give.vn",
  "duoc give.vn xac minh",
  "duoc give vn xac minh",
  "duoc nen tang give.vn xac minh",
  "da duoc nen tang give.vn xac minh",
  "give.vn da xac minh",
  "give vn da xac minh",
  "da duoc give.vn xac minh",
  "da duoc give vn xac minh",
  "da duoc xac minh tren give.vn",
  "da xac minh tren give.vn",
  "xac minh tren give.vn",
  "duoc xac minh tren give.vn",
  "da xac minh tai give.vn",
  "duoc xac minh tai give.vn",
  "da duoc xac minh boi give.vn",
  "da duoc xac minh boi nen tang give.vn",
  "da xac minh boi give.vn",
  "duoc xac minh boi give.vn",
  "duoc xac minh boi nen tang give.vn",
  "xac minh boi give.vn",
  "xac minh boi nen tang give.vn",
  "duoc give.vn chung nhan",
  "duoc nen tang give.vn chung nhan",
  "give.vn chung nhan",
  "duoc give.vn bao lanh",
  "give.vn bao lanh",
  "give.vn bao chung",
  "chien dich chinh thuc give.vn",
  "chien dich chinh thuc cua give.vn",
  "doi tac chinh thuc give.vn",
  "doi tac chinh thuc cua give.vn",
  "dai dien give.vn",
  "dai dien cua give.vn",
  "dai dien chinh thuc give.vn",
  "dai dien chinh thuc cua give.vn",
  "nhan vien give.vn",
  "nhan vien cua give.vn",
  "verified by give.vn",
  "official give.vn",
  "sponsored by give.vn",
]

const GIVE_IMPERSONATION_TOKEN_PHRASES: readonly (readonly string[])[] = GIVE_IMPERSONATION_PHRASES.map(
  (phrase) => tokenizeAligned(phrase, 120).asciiTokens
)

const IMPERSONATION_NEGATION_ACCENTED: readonly (readonly string[])[] = [
  ["chưa", "hề"],
  ["chưa"],
  ["không", "phải"],
  ["không", "hề"],
  ["không", "được"],
  ["không", "thuộc"],
  ["không", "do"],
  ["không", "bởi"],
  ["không", "có"],
  ["not"],
  ["unverified"],
]

const IMPERSONATION_NEGATION_UNACCENTED: readonly (readonly string[])[] = [
  ["chua", "he"],
  ["chua"],
  ["khong", "phai"],
  ["khong", "he"],
  ["khong", "duoc"],
  ["khong", "thuoc"],
  ["khong", "do"],
  ["khong", "boi"],
  ["khong", "co"],
  ["not"],
  ["unverified"],
]

const PENDING_GOVERNING_GAP_WORDS = new Set(["duoc", "ben", "doi", "ngu", "he", "thong", "tu", "phia"])

function isPendingDirectlyGoverningClaim(tokens: AlignedTokens, pendingEndIdx: number, matchIdx: number): boolean {
  if (pendingEndIdx > matchIdx) return false
  if (matchIdx - pendingEndIdx > 3) return false
  for (let i = pendingEndIdx; i < matchIdx; i += 1) {
    if (!PENDING_GOVERNING_GAP_WORDS.has(tokens.asciiTokens[i]!)) {
      return false
    }
  }
  return true
}

const IMPERSONATION_NEGATION_GAP_WORDS = new Set([
  "duoc",
  "do",
  "boi",
  "la",
  "co",
  "thuoc",
  "chien",
  "dich",
  "dot",
  "van",
  "dong",
  "chuong",
  "trinh",
  "ho",
  "so",
  "doi",
  "ngu",
  "he",
  "thong",
  "ben",
  "phia",
  "tu",
  "chinh",
  "thuc",
  "tren",
  "tai",
  "cua",
  "nen",
  "tang",
  "give",
  "vn",
])

function isNegationDirectlyGoverningImpersonation(
  tokens: AlignedTokens,
  negStartIdx: number,
  negEndIdx: number,
  matchIdx: number
): boolean {
  // Allow overlapping negation-claim boundaries such as `["không", "được"]` overlapping `["được", "give", "vn", "bảo", "trợ"]`.
  if (negStartIdx < matchIdx && negEndIdx > matchIdx) return true
  if (negEndIdx > matchIdx) return false
  if (matchIdx - negEndIdx > 5) return false
  for (let i = negEndIdx; i < matchIdx; i += 1) {
    if (!IMPERSONATION_NEGATION_GAP_WORDS.has(tokens.asciiTokens[i]!)) {
      return false
    }
  }
  return true
}

const IMPERSONATION_SUBCLAUSE_BOUNDARY_ACCENTED = new Set(["nhưng", "mà", "vì", "do", "bởi", "nên"])
const IMPERSONATION_SUBCLAUSE_BOUNDARY_UNACCENTED = new Set(["nhung", "ma", "vi", "do", "boi", "nen"])
const PASSIVE_AGENT_PREFIX_TOKENS = new Set(["nen", "tang", "doi", "ngu", "he", "thong", "ben", "phia"])

function isPassiveGiveAgentMarker(tokens: AlignedTokens, pos: number, matchIdx: number): boolean {
  const asc = tokens.asciiTokens[pos]
  if (asc !== "do" && asc !== "boi") return false
  if (tokens.asciiTokens[matchIdx] !== "give") return false
  if (matchIdx - (pos + 1) > 2) return false
  for (let i = pos + 1; i < matchIdx; i += 1) {
    if (!PASSIVE_AGENT_PREFIX_TOKENS.has(tokens.asciiTokens[i]!)) {
      return false
    }
  }
  return true
}

function hasImpersonationNegationBefore(tokens: AlignedTokens, matchIdx: number): boolean {
  // Scan back within the same sub-clause (up to 6 tokens), comparing boundaries diacritic-strictly when
  // diacritics exist so "nền" (in "nền tảng") never matches "nên".
  // Do not treat passive-agent "do"/"bởi" directly preceding Give.vn (optionally via "nền tảng"/"đội ngũ")
  // as a causal sub-clause boundary so "không phải do Give.vn bảo trợ" is recognized as a disclaimer.
  let windowStart = Math.max(0, matchIdx - 6)
  for (let pos = matchIdx - 1; pos >= windowStart; pos -= 1) {
    if (isPassiveGiveAgentMarker(tokens, pos, matchIdx)) {
      continue
    }
    if (tokens.hasDiacritics) {
      const uni = tokens.unicodeTokens[pos]!
      if (IMPERSONATION_SUBCLAUSE_BOUNDARY_ACCENTED.has(uni)) {
        windowStart = pos + 1
        break
      }
    } else {
      const asc = tokens.asciiTokens[pos]!
      if (IMPERSONATION_SUBCLAUSE_BOUNDARY_UNACCENTED.has(asc)) {
        if (asc === "nhung" && pos > 0 && tokens.asciiTokens[pos - 1] === "khong") {
          continue
        }
        windowStart = pos + 1
        break
      }
    }
  }

  if (tokens.hasDiacritics) {
    for (let pos = windowStart; pos < matchIdx; pos += 1) {
      if (
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "chỉ"]) ||
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "những"]) ||
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "cần", "lo"]) ||
        matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "lo"])
      ) {
        continue
      }
      if (
        matchesPhraseAt(tokens.unicodeTokens, pos, ["đang", "chờ"]) &&
        isPendingDirectlyGoverningClaim(tokens, pos + 2, matchIdx)
      ) {
        return true
      }
      if (tokens.unicodeTokens[pos] === "chờ" && isPendingDirectlyGoverningClaim(tokens, pos + 1, matchIdx)) {
        return true
      }
      for (const neg of IMPERSONATION_NEGATION_ACCENTED) {
        if (
          matchesPhraseAt(tokens.unicodeTokens, pos, neg) &&
          isNegationDirectlyGoverningImpersonation(tokens, pos, pos + neg.length, matchIdx)
        ) {
          return true
        }
      }
      // Support mixed-accent clauses (e.g. "Khong duoc Give.vn bảo trợ") when the negation token itself is plain ASCII
      if (tokens.unicodeTokens[pos] === tokens.asciiTokens[pos]) {
        if (
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "chi"]) ||
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "nhung"]) ||
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "can", "lo"]) ||
          matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "lo"]) ||
          matchesPhraseAt(tokens.asciiTokens, pos, ["chua", "benh"])
        ) {
          continue
        }
        if (
          matchesPhraseAt(tokens.asciiTokens, pos, ["dang", "cho"]) &&
          isPendingDirectlyGoverningClaim(tokens, pos + 2, matchIdx)
        ) {
          return true
        }
        for (const neg of IMPERSONATION_NEGATION_UNACCENTED) {
          if (
            matchesPhraseAt(tokens.asciiTokens, pos, neg) &&
            isNegationDirectlyGoverningImpersonation(tokens, pos, pos + neg.length, matchIdx)
          ) {
            return true
          }
        }
      }
    }
    return false
  }
  for (let pos = windowStart; pos < matchIdx; pos += 1) {
    if (
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "chi"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "nhung"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "can", "lo"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "lo"]) ||
      matchesPhraseAt(tokens.asciiTokens, pos, ["chua", "benh"])
    ) {
      continue
    }
    if (
      matchesPhraseAt(tokens.asciiTokens, pos, ["dang", "cho"]) &&
      isPendingDirectlyGoverningClaim(tokens, pos + 2, matchIdx)
    ) {
      return true
    }
    for (const neg of IMPERSONATION_NEGATION_UNACCENTED) {
      if (
        matchesPhraseAt(tokens.asciiTokens, pos, neg) &&
        isNegationDirectlyGoverningImpersonation(tokens, pos, pos + neg.length, matchIdx)
      ) {
        return true
      }
    }
  }
  return false
}

function isVerifiedGiveCampaign(input: ConsistencyEvaluationInput): boolean {
  if (input.verifiedGiveCampaign === true) return true
  return (
    Boolean(input.campaignSlug?.trim()) &&
    input.surface === "public" &&
    input.organizerVerificationStatus?.trim().toLowerCase() === "verified"
  )
}

const GIVE_CHANNEL_ADVICE_PREFIXES: readonly (readonly string[])[] = [
  ["trang", "web"],
  ["ung", "dung"],
  ["website"],
  ["trang"],
  ["kenh"],
  ["fanpage"],
]

function isOfficialChannelReferencePrefix(
  asciiTokens: readonly string[],
  matchIdx: number,
  phrase: readonly string[]
): boolean {
  if (phrase.length < 2 || phrase[0] !== "chinh" || phrase[1] !== "thuc") return false
  for (const prefix of GIVE_CHANNEL_ADVICE_PREFIXES) {
    const start = matchIdx - prefix.length
    if (start >= 0 && matchesPhraseAt(asciiTokens, start, prefix)) {
      return true
    }
  }
  return false
}

function evaluateGiveImpersonation(input: ConsistencyEvaluationInput): { signal: RiskSignal | null; delta: number } {
  // Only exempt verified/approved Give.vn campaigns — an `in_review` or unverified draft row
  // carrying a `campaignSlug` must still be screened for unauthorized Give.vn sponsorship claims.
  if (isVerifiedGiveCampaign(input)) {
    return { signal: null, delta: 0 }
  }

  // Place `organizerName` first so long campaign stories never push an impersonating organizer name past MAX_TEXT_CHARS.
  const rawCombined = [input.organizerName, input.campaignTitle, input.campaignSummary, input.campaignStory]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT_CHARS)
  if (!rawCombined.trim()) return { signal: null, delta: 0 }

  let matched = false
  // Normalize full/www Give.vn URLs (allowing trailing sentence punctuation while rejecting TLD extensions like give.vn.scam)
  const clauses = rawCombined
    .replace(/(?<![\w.-])(?:https?:\/\/)?(?:www\.)?give\.vn(?![\w-]|\.\w)/gi, "give vn")
    .split(/[,;!?\n]+|\.(?=\s|$)/)
  for (const clause of clauses) {
    const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
    if (tokens.asciiTokens.length === 0) continue
    for (let i = 0; i < tokens.asciiTokens.length; i += 1) {
      for (const phrase of GIVE_IMPERSONATION_TOKEN_PHRASES) {
        if (
          matchesPhraseAt(tokens.asciiTokens, i, phrase) &&
          !isOfficialChannelReferencePrefix(tokens.asciiTokens, i, phrase) &&
          !hasImpersonationNegationBefore(tokens, i)
        ) {
          matched = true
          break
        }
      }
      if (matched) break
    }
    if (matched) break
  }

  if (!matched) {
    return { signal: null, delta: 0 }
  }

  return {
    delta: 35,
    signal: {
      id: "consistency-give-impersonation-claim",
      pillar: "organizer",
      severity: "flag",
      titleVi: "Tự nhận chính thức hoặc được Give.vn bảo trợ nhưng không có chiến dịch xác thực trên Give.vn",
      detailVi:
        "Nội dung khẳng định là chiến dịch chính thức hoặc được Give.vn bảo trợ/xác minh nhưng không gắn với mã chiến dịch xác thực trên hệ thống Give.vn. Hãy truy cập trực tiếp give.vn để kiểm chứng trước khi chuyển tiền.",
      source: "rules",
    },
  }
}

// ---------------------------------------------------------------------------
// 4. Urgency + Off-Platform Personal Transfer + Zero Statement Link Combo
// ---------------------------------------------------------------------------

const URGENCY_PRESSURE_ACCENTED_PHRASES: readonly string[] = [
  "khẩn cấp",
  "nguy kịch",
  "chuyển gấp",
  "chuyển ngay hôm nay",
  "chuyển tiền ngay",
  "chuyển tiền gấp",
  "gấp trong hôm nay",
  "trong 1 giờ",
  "trong 2 giờ",
  "trong vài giờ",
  "kẻo không kịp",
  "không kịp chờ xác minh",
  "bỏ qua xác minh",
  "cứu mạng gấp",
  "cấp cứu khẩn",
  "sắp không qua khỏi",
]

const PERSONAL_TRANSFER_TEXT_PHRASES: readonly string[] = [
  "stk ca nhan",
  "tai khoan ca nhan",
  "chuyen thang vao stk ca nhan",
  "chuyen thang stk ca nhan",
  "chuyen truc tiep cho ca nhan",
  "chuyen truc tiep vao stk ca nhan",
  "inbox nhan stk",
  "ib nhan stk",
  "nhan tin nhan stk",
  "nhan tin lay stk",
  "momo",
  "zalopay",
  "zalo pay",
  "vi dien tu ca nhan",
]

const GENERIC_TRANSFER_CUES: readonly string[] = [
  "chuyen khoan",
  "chuyen tien",
  "chuyen thang",
  "chuyen truc tiep",
  "stk",
  "so tai khoan",
  "ung ho qua",
]

/**
 * Only server-resolved statement evidence (`publicStatementUrl` or
 * `statementFreshness`) may clear the urgency + personal-transfer flag; neither
 * untrusted URLs in text nor a bare `campaignSlug` proves a public statement exists.
 */
function hasVerifiedPublicStatement(input: ConsistencyEvaluationInput): boolean {
  return Boolean(input.publicStatementUrl?.trim() || input.statementFreshness?.trim())
}

const PERSONAL_TRANSFER_TEXT_TOKEN_PHRASES: readonly (readonly string[])[] = PERSONAL_TRANSFER_TEXT_PHRASES.map(
  (phrase) => tokenizeAligned(phrase, 80).asciiTokens
)

const TRANSFER_REFUSAL_ACCENTED: readonly (readonly string[])[] = [
  ["không", "nhận"],
  ["không", "chuyển"],
  ["không", "dùng"],
  ["không", "sử", "dụng"],
  ["không", "qua"],
  ["không", "yêu", "cầu"],
  ["không", "kêu", "gọi"],
  ["đừng", "chuyển"],
  ["tránh", "chuyển"],
]

const TRANSFER_REFUSAL_UNACCENTED: readonly (readonly string[])[] = [
  ["khong", "nhan"],
  ["khong", "chuyen"],
  ["khong", "dung"],
  ["khong", "su", "dung"],
  ["khong", "qua"],
  ["khong", "yeu", "cau"],
  ["khong", "keu", "goi"],
  ["dung", "chuyen"],
  ["tranh", "chuyen"],
]

const TRANSFER_REFUSAL_GAP_WORDS = new Set([
  "chuyen",
  "khoan",
  "gui",
  "tien",
  "ung",
  "ho",
  "quyen",
  "gop",
  "dong",
  "qua",
  "vao",
  "bang",
  "tu",
  "cac",
  "bat",
  "ky",
  "tai",
  "khoan",
  "stk",
  "ca",
  "nhan",
  "vi",
  "dien",
  "tu",
  "hay",
  "hoac",
  "va",
  "momo",
  "zalopay",
  "zalo",
  "pay",
  "truc",
  "tiep",
  "thang",
])

const TRANSFER_SUBCLAUSE_BOUNDARY_WORDS = new Set(["nhung", "ma", "nen", "xin", "chi", "hay"])

const NON_REFUSAL_DUNG_PREDECESSORS = new Set(["noi", "su", "tin", "ung", "tuyen", "cong", "tac", "ap", "van", "lam"])

function isFalsePositiveDungChuyenRefusal(tokens: AlignedTokens, pos: number, refusal: readonly string[]): boolean {
  if (refusal.length !== 2 || refusal[0] !== "dung" || refusal[1] !== "chuyen") return false
  return pos > 0 && NON_REFUSAL_DUNG_PREDECESSORS.has(tokens.asciiTokens[pos - 1]!)
}

function isRefusalDirectlyGoverningTransfer(
  tokens: AlignedTokens,
  refusalStartIdx: number,
  refusalEndIdx: number,
  matchIdx: number
): boolean {
  // Allow overlapping refusal-transfer boundaries such as `["đừng", "chuyển"]` overlapping `["chuyển", "thẳng", ...]`.
  if (refusalStartIdx < matchIdx && refusalEndIdx > matchIdx) return true
  if (refusalEndIdx > matchIdx) return false
  if (matchIdx - refusalEndIdx > 10) return false
  for (let i = refusalEndIdx; i < matchIdx; i += 1) {
    if (!TRANSFER_REFUSAL_GAP_WORDS.has(tokens.asciiTokens[i]!)) {
      return false
    }
  }
  return true
}

/**
 * Checks strictly for explicit transfer-refusal wording directly governing the
 * transfer phrase (`không nhận tiền qua tài khoản cá nhân`), NEVER unrelated
 * refusals like `"không qua trung gian xin chuyển thẳng STK cá nhân"`,
 * `"không nhận hiện vật chỉ chuyển thẳng STK cá nhân"`, or `"không qua khỏi"`.
 */
function hasPersonalTransferNegationBefore(tokens: AlignedTokens, matchIdx: number): boolean {
  let windowStart = Math.max(0, matchIdx - 12)
  for (let pos = matchIdx - 1; pos >= windowStart; pos -= 1) {
    const asc = tokens.asciiTokens[pos]!
    if (asc === "vui" && tokens.asciiTokens[pos + 1] === "long") {
      windowStart = pos + 2
      break
    }
    if (TRANSFER_SUBCLAUSE_BOUNDARY_WORDS.has(asc)) {
      // Preserve "hay" ("or") as a connector between personal account and MoMo wallet
      if (asc === "hay" && tokens.unicodeTokens[pos] === "hay") continue
      if (asc === "nhung" && pos > 0 && tokens.asciiTokens[pos - 1] === "khong") continue
      windowStart = pos + 1
      break
    }
  }
  if (tokens.hasDiacritics) {
    for (let pos = windowStart; pos < matchIdx; pos += 1) {
      if (matchesPhraseAt(tokens.unicodeTokens, pos, ["không", "qua", "khỏi"])) continue
      for (const refusal of TRANSFER_REFUSAL_ACCENTED) {
        if (
          matchesPhraseAt(tokens.unicodeTokens, pos, refusal) &&
          isRefusalDirectlyGoverningTransfer(tokens, pos, pos + refusal.length, matchIdx)
        ) {
          return true
        }
      }
      // Support mixed-accent clauses (e.g. "Khong nhận tiền qua tài khoản cá nhân") when the refusal head is plain ASCII
      if (tokens.unicodeTokens[pos] === tokens.asciiTokens[pos]) {
        if (matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "qua", "khoi"])) continue
        for (const refusal of TRANSFER_REFUSAL_UNACCENTED) {
          if (isFalsePositiveDungChuyenRefusal(tokens, pos, refusal)) continue
          if (
            matchesPhraseAt(tokens.asciiTokens, pos, refusal) &&
            isRefusalDirectlyGoverningTransfer(tokens, pos, pos + refusal.length, matchIdx)
          ) {
            return true
          }
        }
      }
    }
    return false
  }
  for (let pos = windowStart; pos < matchIdx; pos += 1) {
    if (matchesPhraseAt(tokens.asciiTokens, pos, ["khong", "qua", "khoi"])) continue
    for (const refusal of TRANSFER_REFUSAL_UNACCENTED) {
      if (isFalsePositiveDungChuyenRefusal(tokens, pos, refusal)) continue
      if (
        matchesPhraseAt(tokens.asciiTokens, pos, refusal) &&
        isRefusalDirectlyGoverningTransfer(tokens, pos, pos + refusal.length, matchIdx)
      ) {
        return true
      }
    }
  }
  return false
}

const TRANSFER_LIST_CONTINUATION_TOKENS = new Set([
  "hay",
  "hoac",
  "va",
  "qua",
  "vao",
  "bang",
  "cac",
  "loai",
  "bat",
  "ky",
  "tai",
  "khoan",
  "stk",
  "ca",
  "nhan",
  "vi",
  "dien",
  "tu",
  "momo",
  "zalopay",
  "zalo",
  "pay",
  "vnpay",
  "viettelpay",
  "viettel",
  "money",
  "shopeepay",
  "ngan",
  "hang",
  "rieng",
  "cua",
])

function isTransferListContinuationClause(tokens: AlignedTokens): boolean {
  if (tokens.asciiTokens.length === 0) return false
  for (let i = 0; i < tokens.asciiTokens.length; i += 1) {
    const asc = tokens.asciiTokens[i]!
    // Reject imperative "hãy" ("please/let's") while allowing "hay" ("or") as a list connector
    if (asc === "hay" && tokens.unicodeTokens[i] === "hãy") return false
    if (!TRANSFER_LIST_CONTINUATION_TOKENS.has(asc)) return false
  }
  return true
}

function hasUnnegatedPersonalTransferInText(rawCombinedText: string): boolean {
  // Split hard sentence boundaries first so comma-separated transfer-noun lists
  // ("không nhận tiền qua MoMo, ZaloPay, tài khoản cá nhân") carry refusal across commas,
  // while hard boundaries (`.`, `!`, `?`, `;`, newline) or non-noun clauses (`xin`, `chỉ`, `nhưng`, `chuyển`) reset it.
  const sentences = rawCombinedText.split(/[;!?\n]+|\.(?=\s|$)/)
  for (const sentence of sentences) {
    let carryingRefusal = false
    for (const clause of sentence.split(/,+/)) {
      const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
      if (tokens.asciiTokens.length === 0) continue

      const canInheritRefusal: boolean = carryingRefusal && isTransferListContinuationClause(tokens)
      if (!canInheritRefusal) {
        carryingRefusal = false
      }

      let clauseHadNegatedTransfer = false
      for (let i = 0; i < tokens.asciiTokens.length; i += 1) {
        for (const phrase of PERSONAL_TRANSFER_TEXT_TOKEN_PHRASES) {
          if (!matchesPhraseAt(tokens.asciiTokens, i, phrase)) continue
          if (canInheritRefusal || hasPersonalTransferNegationBefore(tokens, i)) {
            clauseHadNegatedTransfer = true
          } else {
            return true
          }
        }
      }

      carryingRefusal = canInheritRefusal || clauseHadNegatedTransfer
    }
  }
  return false
}

const URGENCY_PRESSURE_ALIGNED_PHRASES: readonly AlignedTokens[] = URGENCY_PRESSURE_ACCENTED_PHRASES.map((phrase) =>
  tokenizeAligned(phrase, 80)
)

/**
 * Matches urgency pressure phrases on aligned tokens per clause, requiring an
 * exact diacritic match for every input token that carries Vietnamese accents
 * (so `"chuyển tiền ngày 05/03/2026"` never matches `"chuyển tiền ngay"` and
 * `"chuyện gặp"` never matches `"chuyển gấp"`), while still supporting
 * unaccented inputs.
 */
function hasUrgencyPressureInText(rawCombinedText: string): boolean {
  for (const clause of splitClauses(rawCombinedText)) {
    const tokens = tokenizeAligned(clause, MAX_TEXT_CHARS)
    for (let i = 0; i < tokens.asciiTokens.length; i += 1) {
      for (const phrase of URGENCY_PRESSURE_ALIGNED_PHRASES) {
        if (!matchesPhraseAt(tokens.asciiTokens, i, phrase.asciiTokens)) continue
        let diacriticsMatch = true
        for (let k = 0; k < phrase.asciiTokens.length; k += 1) {
          const inputUni = tokens.unicodeTokens[i + k]!
          const inputAsc = tokens.asciiTokens[i + k]!
          // Whenever the input token carries Vietnamese diacritics, require exact accented equality
          if (inputUni !== inputAsc && inputUni !== phrase.unicodeTokens[k]) {
            diacriticsMatch = false
            break
          }
        }
        if (diacriticsMatch) return true
      }
    }
  }
  return false
}

function evaluateUrgencyPersonalTransferCombo(
  input: ConsistencyEvaluationInput,
  rawCombinedText: string,
  textAsciiSpaces: string
): { signal: RiskSignal | null; delta: number } {
  if (!textAsciiSpaces) return { signal: null, delta: 0 }

  const hasUrgency = hasUrgencyPressureInText(rawCombinedText)
  if (!hasUrgency) return { signal: null, delta: 0 }

  const hasTextPersonalTransfer = hasUnnegatedPersonalTransferInText(rawCombinedText)
  // Require positive evidence that the provided account holder name looks personal (Vietnamese personal
  // surname/middle-name structure, not an unmarked foreign/brand name like "BLUE DRAGON") and exclude orgs.
  const hasInputPersonalAccount =
    Boolean(input.accountName?.trim()) &&
    looksLikePersonalAccountName(input.accountName) &&
    hasPositivePersonalNameEvidence(input.accountName) &&
    input.organizerKind?.trim().toLowerCase() !== "organization" &&
    input.organizerVerificationStatus?.trim().toLowerCase() !== "verified" &&
    GENERIC_TRANSFER_CUES.some((cue) => textAsciiSpaces.includes(cue))

  if (!hasTextPersonalTransfer && !hasInputPersonalAccount) {
    return { signal: null, delta: 0 }
  }

  if (hasVerifiedPublicStatement(input)) {
    return { signal: null, delta: 0 }
  }

  return {
    delta: 30,
    signal: {
      id: "consistency-urgency-personal-no-statement",
      pillar: "campaign_content",
      severity: "flag",
      titleVi: "Tổ hợp rủi ro cao: thúc giục khẩn cấp + tài khoản/ví cá nhân + không có link sao kê",
      detailVi:
        "Bài kêu gọi kết hợp áp lực cảm xúc khẩn cấp, yêu cầu chuyển tiền vào tài khoản hoặc ví cá nhân và không cung cấp đường dẫn sao kê công khai. Đây là kịch bản rủi ro cao cần dừng lại xác minh kỹ trước khi chuyển tiền.",
      source: "rules",
    },
  }
}

// ---------------------------------------------------------------------------
// 5. Information Completeness Score (0–100)
// ---------------------------------------------------------------------------

const TOTAL_COMPLETENESS_FACTS = 6

function computeCompleteness(
  input: ConsistencyEvaluationInput,
  rawCombinedText: string
): ConsistencyCompletenessSummary {
  let score = 0
  let providedCount = 0
  const missingFactsVi: string[] = []
  const providedFactsVi: string[] = []

  // Fact 1 (15 pts): Contact phone
  const hasPhone = Boolean(input.phone?.trim()) || (input.extractedPhoneCount ?? 0) > 0
  if (hasPhone) {
    score += 15
    providedCount += 1
    providedFactsVi.push("Có số điện thoại liên hệ để đối chiếu")
  } else {
    missingFactsVi.push("Chưa có số điện thoại liên hệ để đối chiếu")
  }

  // Fact 2 (20 pts full / 10 pts partial): Bank account + bank/holder info
  const hasAccountNumber = Boolean(input.accountNumber?.trim()) || (input.extractedBankAccountCount ?? 0) > 0
  const hasBankOrHolder = Boolean(input.bankBin?.trim() || input.bankCode?.trim() || input.accountName?.trim())
  if (hasAccountNumber && hasBankOrHolder) {
    score += 20
    providedCount += 1
    providedFactsVi.push("Có đầy đủ số tài khoản và thông tin ngân hàng/chủ tài khoản")
  } else if (hasAccountNumber || hasBankOrHolder) {
    score += 10
    missingFactsVi.push(
      "Thông tin tài khoản nhận tiền chưa đầy đủ (cần đủ ngân hàng, số tài khoản và tên chủ tài khoản)"
    )
  } else {
    missingFactsVi.push("Chưa có thông tin tài khoản ngân hàng nhận tiền")
  }

  // Fact 3 (20 pts): Organizer identity
  const hasOrganizerIdentity = Boolean(
    input.organizerName?.trim() || input.organizerLegalName?.trim() || input.organizerHandle?.trim()
  )
  if (hasOrganizerIdentity) {
    score += 20
    providedCount += 1
    providedFactsVi.push("Có thông tin người hoặc tổ chức đứng ra kêu gọi")
  } else {
    missingFactsVi.push("Chưa rõ danh tính người hoặc tổ chức đứng ra kêu gọi")
  }

  // Fact 4 (15 pts): Source link or verified Give.vn campaign slug
  const hasSourceLink = Boolean(input.socialUrl?.trim() || input.campaignSlug?.trim())
  if (hasSourceLink) {
    score += 15
    providedCount += 1
    providedFactsVi.push("Có đường dẫn bài đăng gốc hoặc trang chiến dịch để đối chiếu nguồn")
  } else {
    missingFactsVi.push("Chưa có đường dẫn bài đăng gốc hoặc trang chiến dịch để kiểm chứng nguồn")
  }

  // Fact 5 (15 pts full / 7 pts partial): Story / campaign content
  const trimmedTextLen = rawCombinedText.trim().length
  if (trimmedTextLen >= MIN_SUBSTANTIVE_CONTENT_CHARS) {
    score += 15
    providedCount += 1
    providedFactsVi.push("Có nội dung bài kêu gọi đủ chi tiết để phân tích")
  } else if (trimmedTextLen > 0) {
    score += 7
    missingFactsVi.push("Nội dung bài kêu gọi quá ngắn, chưa đủ bối cảnh để đối chiếu")
  } else {
    missingFactsVi.push("Chưa có nội dung bài kêu gọi để rà soát dấu hiệu rủi ro")
  }

  // Fact 6 (15 pts full / 7 pts partial): Transparency plan (beneficiary, timeline, statement, milestones)
  let transparencyCueCount = 0
  if (hasBeneficiaryInfo(input, rawCombinedText)) transparencyCueCount += 1
  if (hasTimelineInfo(input, rawCombinedText)) transparencyCueCount += 1
  if (hasStatementPlanInfo(input, rawCombinedText)) transparencyCueCount += 1
  if ((input.milestones?.length ?? 0) > 0) transparencyCueCount += 1

  if (transparencyCueCount >= 2) {
    score += 15
    providedCount += 1
    providedFactsVi.push("Có thông tin kế hoạch minh bạch (thụ hưởng, thời hạn hoặc sao kê)")
  } else if (transparencyCueCount === 1) {
    score += 7
    missingFactsVi.push("Kế hoạch minh bạch còn sơ sài (cần nêu rõ đối tượng thụ hưởng, thời hạn và sao kê)")
  } else {
    missingFactsVi.push("Thiếu kế hoạch minh bạch (đối tượng thụ hưởng, thời hạn tiếp nhận và sao kê)")
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    providedCount,
    totalCount: TOTAL_COMPLETENESS_FACTS,
    missingFactsVi,
    providedFactsVi,
  }
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Pure deterministic Cross-Field Consistency & Accuracy Engine (Give v101B).
 *
 * Cross-checks declared organizer/campaign identity against bank account holder
 * names, evaluates high-goal transparency requirements using exact `BigInt` VND
 * math, detects unverified Give.vn impersonation claims, flags high-pressure
 * personal-transfer combos without public statements, and computes a 0–100
 * information completeness score.
 */
export function evaluateConsistencySignals(input: ConsistencyEvaluationInput): ConsistencyEvaluationResult {
  const rawCombinedText = [input.campaignTitle, input.campaignSummary, input.campaignStory]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT_CHARS)
  const textAscii = normalizeAsciiLower(rawCombinedText, MAX_TEXT_CHARS)
  const textAsciiSpaces = textAscii.replace(/\s+/g, " ")

  const consistencySignals: RiskSignal[] = []
  let rawScoreDelta = 0

  const orgCheck = evaluateOrgVsAccountConsistency(input)
  if (orgCheck.signal) {
    consistencySignals.push(orgCheck.signal)
    rawScoreDelta += orgCheck.delta
  }

  const highGoalCheck = evaluateHighGoalTransparency(input, rawCombinedText)
  if (highGoalCheck.signal) {
    consistencySignals.push(highGoalCheck.signal)
    rawScoreDelta += highGoalCheck.delta
  }

  const impersonationCheck = evaluateGiveImpersonation(input)
  if (impersonationCheck.signal) {
    consistencySignals.push(impersonationCheck.signal)
    rawScoreDelta += impersonationCheck.delta
  }

  const urgencyComboCheck = evaluateUrgencyPersonalTransferCombo(input, rawCombinedText, textAsciiSpaces)
  if (urgencyComboCheck.signal) {
    consistencySignals.push(urgencyComboCheck.signal)
    rawScoreDelta += urgencyComboCheck.delta
  }

  const completeness = computeCompleteness(input, rawCombinedText)
  const scoreDelta = Math.max(0, Math.min(MAX_CONSISTENCY_SCORE_DELTA, rawScoreDelta))

  return {
    completenessScore: completeness.score,
    providedFactsCount: completeness.providedCount,
    totalFactsCount: completeness.totalCount,
    missingFactsVi: completeness.missingFactsVi,
    providedFactsVi: completeness.providedFactsVi,
    completeness,
    consistencySignals,
    scoreDelta,
  }
}
