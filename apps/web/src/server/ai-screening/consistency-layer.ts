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
// Linear O(n) Vietnamese Normalization & Token Matching Helpers
// ---------------------------------------------------------------------------

function normalizeAsciiLower(raw: string | null | undefined, maxChars = MAX_TEXT_CHARS): string {
  if (!raw) return ""
  return raw
    .slice(0, maxChars)
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function tokenizeAlphaNum(normalizedAsciiLower: string): string[] {
  const tokens: string[] = []
  let start = -1
  for (let i = 0; i <= normalizedAsciiLower.length; i += 1) {
    const code = i < normalizedAsciiLower.length ? normalizedAsciiLower.charCodeAt(i) : 0
    const isAlphaNum = (code >= 0x30 && code <= 0x39) || (code >= 0x61 && code <= 0x7a)
    if (isAlphaNum) {
      if (start === -1) start = i
    } else if (start !== -1) {
      tokens.push(normalizedAsciiLower.slice(start, i))
      start = -1
    }
  }
  return tokens
}

function tokenizeUnicodeLower(raw: string, maxChars = MAX_NAME_CHARS): string[] {
  const bounded = raw.trim().slice(0, maxChars).normalize("NFC")
  if (!bounded) return []
  const matches = bounded.match(/[\p{L}\p{N}]+/gu)
  return matches ? matches.map((t) => t.toLocaleLowerCase("vi")) : []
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

const INSTITUTION_MULTI_WORD_PHRASES: readonly (readonly string[])[] = [
  ["hoi", "chu", "thap", "do"],
  ["mat", "tran", "to", "quoc"],
  ["uy", "ban", "nhan", "dan"],
  ["benh", "vien"],
  ["cong", "ty"],
  ["trach", "nhiem", "huu", "han"],
  ["co", "phan"],
  ["to", "chuc"],
  ["doanh", "nghiep"],
  ["hop", "tac", "xa"],
  ["tap", "doan"],
  ["hiep", "hoi"],
  ["chi", "hoi"],
  ["tong", "hoi"],
  ["ban", "van", "dong"],
  ["ban", "cuu", "tro"],
  ["trung", "tam"],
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
  "quy",
  "hoi",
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
  "ngo",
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
  ["trung", "tam"],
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

const PARTNER_OR_BENEFICIARY_PREFIX_RE =
  /(?:phoi\s*hop(?:\s*cung|\s*voi)?|xac\s*nhan(?:\s*cua|\s*tu)?|tai|o|cho(?:\s*hoc\s*sinh|\s*benh\s*nhan|\s*cac\s*em)?|hoc\s*sinh|benh\s*nhan|dieu\s*tri\s*tai|nam\s*tai|cap\s*cuu\s*tai)\s+$/

const EXPLICIT_SELF_CLAIM_RE =
  /(?:chung\s*toi\s*la|dai\s*dien(?:\s*chinh\s*thuc)?(?:\s*cua)?|thay\s*mat|keu\s*goi\s*chinh\s*thuc\s*(?:cua|tu)|phat\s*dong\s*boi|truc\s*thuoc|tai\s*khoan\s*chinh\s*thuc\s*cua)\s+(?:quy\b|hoi\s+chu\s+thap\s+do\b|mat\s+tran\s+to\s+quoc\b|mttq\b|benh\s+vien\b|ubnd\b|uy\s+ban\s+nhan\s+dan\b|truong\s+(?:tieu\s+hoc|thcs|thpt|dai\s+hoc|mam\s+non|cao\s+dang|trung\s+hoc)\b|cong\s+ty\b|to\s+chuc\b)/

const SUBJECT_FUNDRAISE_CLAIM_RE =
  /\b(?:quy\s+[a-z0-9]{2,}(?:\s+[a-z0-9]+){0,5}|hoi\s+chu\s+thap\s+do|mat\s+tran\s+to\s+quoc|mttq|benh\s+vien(?:\s+[a-z0-9]+){0,4}|ubnd(?:\s+[a-z0-9]+){0,3}|uy\s+ban\s+nhan\s+dan(?:\s+[a-z0-9]+){0,3}|cong\s+ty(?:\s+[a-z0-9]+){1,5}|to\s+chuc(?:\s+[a-z0-9]+){1,4})\s+(?:keu\s+goi|phat\s+dong|tiep\s+nhan\s+quyen\s+gop|van\s+dong\s+ung\s+ho|mo\s+dot\s+quyen\s+gop|chinh\s+thuc\s+keu\s+goi)\b/

const TITLE_INSTITUTION_LEAD_RE =
  /(?:^|[:\-–—]\s*)(quy\s+[a-z0-9]+(?:\s+[a-z0-9]+){0,5}|hoi\s+chu\s+thap\s+do(?:\s+[a-z0-9]+){0,4}|mat\s+tran\s+to\s+quoc(?:\s+[a-z0-9]+){0,4}|mttq(?:\s+[a-z0-9]+){0,4}|benh\s+vien(?:\s+[a-z0-9]+){0,4}|ubnd(?:\s+[a-z0-9]+){0,3}|uy\s+ban\s+nhan\s+dan(?:\s+[a-z0-9]+){0,3}|truong\s+(?:tieu\s+hoc|thcs|thpt|dai\s+hoc|mam\s+non|cao\s+dang|trung\s+hoc)(?:\s+[a-z0-9]+){0,4}|cong\s+ty(?:\s+[a-z0-9]+){1,5}|to\s+chuc(?:\s+[a-z0-9]+){1,4})\b/

/**
 * Checks whether an entity name (such as `organizerName` / `organizerLegalName`)
 * explicitly claims official organization or institutional status, while
 * avoiding Vietnamese personal-name lookalikes like `"Quý Nguyễn"`,
 * `"Trường Giang"`, or `"Hội Nguyễn"`.
 */
export function hasOfficialInstitutionClaimInName(rawName: string | null | undefined): boolean {
  if (!rawName?.trim()) return false
  const unicodeTokens = tokenizeUnicodeLower(rawName, MAX_NAME_CHARS)
  if (unicodeTokens.length === 0) return false

  const asciiLower = normalizeAsciiLower(rawName, MAX_NAME_CHARS)
  const asciiTokens = tokenizeAlphaNum(asciiLower)
  if (asciiTokens.length === 0) return false

  const hasDiacritics = unicodeTokens.some((tok, idx) => tok !== asciiTokens[idx])

  for (const token of asciiTokens) {
    if (INSTITUTION_UNAMBIGUOUS_TOKENS.has(token)) return true
  }

  for (const phrase of INSTITUTION_MULTI_WORD_PHRASES) {
    if (hasTokenPhrase(asciiTokens, phrase)) {
      // Guard unaccented "to chuc" against 3-word personal names like "To Chuc Linh"
      if (phrase[0] === "to" && phrase[1] === "chuc" && !hasDiacritics && asciiTokens.length < 4) {
        continue
      }
      // Guard unaccented "co phan" against "Co Phan Thi Hoa"
      if (phrase[0] === "co" && phrase[1] === "phan" && !hasDiacritics) {
        continue
      }
      // Guard "trung tam" unless leading with >= 3 tokens (blocks "Nguyễn Trung Tâm")
      if (
        phrase[0] === "trung" &&
        phrase[1] === "tam" &&
        !(asciiTokens.length >= 3 && matchesPhraseAt(asciiTokens, 0, phrase))
      ) {
        continue
      }
      return true
    }
  }

  // Exact accented "quỹ" (tilde, never "quý" acute)
  if (unicodeTokens.includes("quỹ")) return true

  // Unaccented leading "quy ..." with org qualifier (>= 3 tokens, blocks "Quy Nguyen")
  if (
    !hasDiacritics &&
    asciiTokens.length >= 3 &&
    asciiTokens[0] === "quy" &&
    QUY_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
  ) {
    return true
  }

  // Leading "hội ..." / "hoi ..." with explicit association qualifier (blocks "Hội Nguyễn")
  if (
    asciiTokens.length >= 3 &&
    (unicodeTokens[0] === "hội" || (!hasDiacritics && asciiTokens[0] === "hoi")) &&
    HOI_QUALIFIER_PHRASES.some((phrase) => matchesPhraseAt(asciiTokens, 1, phrase))
  ) {
    return true
  }

  // Leading "trường ..." / "truong ..." with explicit school qualifier (blocks "Trường Giang", "Trương Thị Hoa")
  if (asciiTokens.length >= 3 && (unicodeTokens[0] === "trường" || (!hasDiacritics && asciiTokens[0] === "truong"))) {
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

/** Returns true if a bank account holder name contains institutional/organization markers. */
export function hasOrgMarkerInAccountName(accountName: string | null | undefined): boolean {
  if (!accountName?.trim()) return false
  const asciiTokens = tokenizeAlphaNum(normalizeAsciiLower(accountName, MAX_NAME_CHARS))
  if (asciiTokens.length === 0) return false

  for (const token of asciiTokens) {
    if (BANK_ACCOUNT_ORG_TOKENS.has(token)) {
      // Avoid treating personal surname/given-name "Quy" as org when only 2-3 tokens with a VN surname
      if (token === "quy" && asciiTokens.length <= 3) {
        const otherIsSurname = asciiTokens.some(
          (t, i) => t !== "quy" && (i === 0 || i === asciiTokens.length - 1) && COMMON_VN_SURNAMES.has(t)
        )
        if (otherIsSurname && !QUY_QUALIFIER_PHRASES.some((p) => hasTokenPhrase(asciiTokens, p))) {
          continue
        }
      }
      if (
        token === "hoi" &&
        asciiTokens.length <= 3 &&
        !HOI_QUALIFIER_PHRASES.some((p) => hasTokenPhrase(asciiTokens, p))
      ) {
        continue
      }
      return true
    }
  }

  for (const phrase of BANK_ACCOUNT_ORG_PHRASES) {
    if (hasTokenPhrase(asciiTokens, phrase)) return true
  }

  return false
}

/**
 * Heuristic check for whether a bank account holder name looks like a natural
 * person's full name (e.g. `"NGUYEN VAN MINH"`, `"TRAN THI LAN"`), strictly
 * returning `false` when institutional markers are present.
 */
export function looksLikePersonalAccountName(accountName: string | null | undefined): boolean {
  if (!accountName?.trim()) return false
  if (hasOrgMarkerInAccountName(accountName)) return false

  const asciiTokens = tokenizeAlphaNum(normalizeAsciiLower(accountName, MAX_NAME_CHARS))
  if (asciiTokens.length < 2 || asciiTokens.length > 5) return false

  // Bank personal names are purely alphabetic tokens (no digits)
  for (const token of asciiTokens) {
    if (/[0-9]/.test(token)) return false
  }

  const first = asciiTokens[0] ?? ""
  const last = asciiTokens[asciiTokens.length - 1] ?? ""
  const hasVnSurname = COMMON_VN_SURNAMES.has(first) || COMMON_VN_SURNAMES.has(last)
  const hasVnMiddle = asciiTokens.slice(1, -1).some((tok) => COMMON_VN_MIDDLE_NAMES.has(tok))

  // Strong VN personal name shape (surname or middle name, or 2-4 plain alphabetic words with no org tokens)
  return hasVnSurname || hasVnMiddle || asciiTokens.length <= 4
}

interface ClaimedOrgContext {
  claimed: boolean
  claimedName?: string
  fromTextOnly: boolean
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

  // Check explicit fundraising-caller claims in title / summary / story
  // (carefully excluding beneficiary/partner mentions such as "tại Bệnh viện", "phối hợp UBND").
  const titleAscii = normalizeAsciiLower(input.campaignTitle, 500)
  if (titleAscii) {
    const titleMatch = TITLE_INSTITUTION_LEAD_RE.exec(titleAscii)
    if (titleMatch) {
      const prefix = titleAscii.slice(0, titleMatch.index)
      if (!PARTNER_OR_BENEFICIARY_PREFIX_RE.test(prefix)) {
        const matchedPhrase = titleMatch[1]
        // Ensure accented "Quý ..." in original title isn't misread as "Quỹ"
        const rawTitleTokens = tokenizeUnicodeLower(input.campaignTitle ?? "", 500)
        const isPersonalQuyInTitle =
          matchedPhrase.startsWith("quy ") && rawTitleTokens.includes("quý") && !rawTitleTokens.includes("quỹ")
        if (!isPersonalQuyInTitle) {
          return { claimed: true, claimedName: matchedPhrase, fromTextOnly: true }
        }
      }
    }
  }

  const bodyAscii = normalizeAsciiLower(
    [input.campaignTitle, input.campaignSummary, input.campaignStory].filter(Boolean).join("\n"),
    MAX_TEXT_CHARS
  )
  if (bodyAscii) {
    const selfClaim = EXPLICIT_SELF_CLAIM_RE.exec(bodyAscii)
    if (selfClaim) {
      return { claimed: true, claimedName: selfClaim[0], fromTextOnly: true }
    }
    const subjectClaim = SUBJECT_FUNDRAISE_CLAIM_RE.exec(bodyAscii)
    if (subjectClaim) {
      const prefix = bodyAscii.slice(Math.max(0, subjectClaim.index - 40), subjectClaim.index)
      if (!PARTNER_OR_BENEFICIARY_PREFIX_RE.test(prefix)) {
        return { claimed: true, claimedName: subjectClaim[0], fromTextOnly: true }
      }
    }
  }

  return { claimed: false, fromTextOnly: false }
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

  // Compare against explicit claimed organization name when available
  const comparison =
    orgClaim.claimedName && !orgClaim.fromTextOnly ? compareOrgLegalName(accountName, orgClaim.claimedName) : null

  if (comparison && (comparison.matchLevel === "exact" || comparison.matchLevel === "strong_match")) {
    return { signal: null, delta: 0 }
  }

  // Case A: Claimed official org/institution, but bank account looks like a personal name
  if (accountIsPersonal && !accountHasOrgMarker) {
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

  // Case B: Claimed explicit organization name, bank account is also non-personal (or different org)
  // but clearly mismatches the claimed organization name.
  if (comparison && comparison.matchLevel === "mismatch") {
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

  // Case C: Text-only claim of official institution with mismatched non-personal account name
  if (orgClaim.fromTextOnly && !accountHasOrgMarker && orgClaim.claimedName) {
    const textComparison = compareOrgLegalName(accountName, orgClaim.claimedName)
    if (textComparison.matchLevel === "mismatch") {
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
  }

  return { signal: null, delta: 0 }
}

// ---------------------------------------------------------------------------
// 2. High-Goal Missing Transparency Essentials (>= 50_000_000n via BigInt)
// ---------------------------------------------------------------------------

const BENEFICIARY_CUE_RE = /\b(?:doi\s+tuong\s+thu\s+huong|don\s+vi\s+tiep\s+nhan|nguoi\s+thu\s+huong)\b/
const TIMELINE_CUE_RE =
  /\b(?:\d{1,2}[/-]\d{1,2}[/-]20\d{2}|tu\s+ngay|den\s+ngay|thoi\s+gian\s+tiep\s+nhan|thoi\s+han\s+giai\s+ngan|han\s+cuoi|ket\s+thuc\s+vao)\b/
const STATEMENT_PLAN_CUE_RE =
  /\b(?:sao\s+ke|giai\s+ngan|hoa\s+don|bien\s+ban|chung\s+tu|cong\s+khai\s+thu\s+chi|minh\s+bach\s+tai\s+chinh)\b/

function hasBeneficiaryInfo(input: ConsistencyEvaluationInput, textAscii: string): boolean {
  return Boolean(input.beneficiaryName?.trim()) || BENEFICIARY_CUE_RE.test(textAscii)
}

function hasTimelineInfo(input: ConsistencyEvaluationInput, textAscii: string): boolean {
  return Boolean(input.endsAt?.trim()) || TIMELINE_CUE_RE.test(textAscii)
}

function hasStatementPlanInfo(input: ConsistencyEvaluationInput, textAscii: string): boolean {
  return (
    Boolean(input.statementFreshness?.trim()) ||
    Boolean(input.publicStatementUrl?.trim()) ||
    STATEMENT_PLAN_CUE_RE.test(textAscii)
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
  "duoc give.vn bao tro",
  "duoc give vn bao tro",
  "give.vn bao tro",
  "give vn bao tro",
  "duoc give.vn xac minh",
  "duoc give vn xac minh",
  "give.vn da xac minh",
  "give.vn xac minh",
  "duoc give.vn chung nhan",
  "give.vn chung nhan",
  "duoc give.vn bao lanh",
  "give.vn bao lanh",
  "give.vn bao chung",
  "chien dich chinh thuc give.vn",
  "chien dich chinh thuc cua give.vn",
  "doi tac chinh thuc give.vn",
  "doi tac chinh thuc cua give.vn",
  "dai dien give.vn",
  "dai dien chinh thuc give.vn",
  "nhan vien give.vn",
  "verified by give.vn",
  "official give.vn",
  "sponsored by give.vn",
]

function evaluateGiveImpersonation(input: ConsistencyEvaluationInput): { signal: RiskSignal | null; delta: number } {
  // Verified Give.vn campaign slug is present -> do not flag impersonation.
  if (input.campaignSlug?.trim()) {
    return { signal: null, delta: 0 }
  }

  const combinedAscii = normalizeAsciiLower(
    [input.campaignTitle, input.campaignSummary, input.campaignStory, input.organizerName].filter(Boolean).join("\n"),
    MAX_TEXT_CHARS
  )
  if (!combinedAscii) return { signal: null, delta: 0 }

  // Collapse repeated whitespace for deterministic O(n) substring check
  const normalizedSpaces = combinedAscii.replace(/\s+/g, " ")
  const matched = GIVE_IMPERSONATION_PHRASES.some((phrase) => normalizedSpaces.includes(phrase))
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

const URGENCY_PRESSURE_PHRASES: readonly string[] = [
  "khan cap",
  "nguy kich",
  "chuyen gap",
  "chuyen ngay hom nay",
  "chuyen tien ngay",
  "chuyen tien gap",
  "gap trong hom nay",
  "trong 1 gio",
  "trong 2 gio",
  "trong vai gio",
  "keo khong kip",
  "khong kip cho xac minh",
  "bo qua xac minh",
  "cuu mang gap",
  "cap cuu khan",
  "sap khong qua khoi",
]

const PERSONAL_TRANSFER_TEXT_PHRASES: readonly string[] = [
  "stk ca nhan",
  "tai khoan ca nhan",
  "chuyen thang",
  "chuyen truc tiep",
  "inbox nhan stk",
  "ib nhan stk",
  "nhan tin nhan stk",
  "nhan tin lay stk",
  "momo",
  "zalopay",
  "zalo pay",
  "vi dien tu ca nhan",
]

const GENERIC_TRANSFER_CUES: readonly string[] = ["chuyen khoan", "chuyen tien", "stk", "so tai khoan", "ung ho qua"]

const PUBLIC_STATEMENT_LINK_RE =
  /https:\/\/(?:(?:www\.)?give\.vn\/chien-dich\/|(?:www\.)?thiennguyen\.app\/|docs\.google\.com\/spreadsheets\/|[^\s<>"')\]}]*(?:sao-?ke|statement))/i

function hasPublicStatementLink(input: ConsistencyEvaluationInput, rawCombinedText: string): boolean {
  if (input.publicStatementUrl?.trim()) return true
  if (input.statementFreshness?.trim()) return true
  if (input.campaignSlug?.trim()) return true
  return PUBLIC_STATEMENT_LINK_RE.test(rawCombinedText)
}

function evaluateUrgencyPersonalTransferCombo(
  input: ConsistencyEvaluationInput,
  rawCombinedText: string,
  textAsciiSpaces: string
): { signal: RiskSignal | null; delta: number } {
  if (!textAsciiSpaces) return { signal: null, delta: 0 }

  const hasUrgency = URGENCY_PRESSURE_PHRASES.some((phrase) => textAsciiSpaces.includes(phrase))
  if (!hasUrgency) return { signal: null, delta: 0 }

  const hasTextPersonalTransfer = PERSONAL_TRANSFER_TEXT_PHRASES.some((phrase) => textAsciiSpaces.includes(phrase))
  const hasInputPersonalAccount =
    Boolean(input.accountNumber?.trim() || input.accountName?.trim()) &&
    input.organizerKind?.trim().toLowerCase() !== "organization" &&
    input.organizerVerificationStatus?.trim().toLowerCase() !== "verified" &&
    (!input.accountName?.trim() || looksLikePersonalAccountName(input.accountName)) &&
    GENERIC_TRANSFER_CUES.some((cue) => textAsciiSpaces.includes(cue))

  if (!hasTextPersonalTransfer && !hasInputPersonalAccount) {
    return { signal: null, delta: 0 }
  }

  if (hasPublicStatementLink(input, rawCombinedText)) {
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
  rawCombinedText: string,
  textAscii: string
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
  if (hasBeneficiaryInfo(input, textAscii)) transparencyCueCount += 1
  if (hasTimelineInfo(input, textAscii)) transparencyCueCount += 1
  if (hasStatementPlanInfo(input, textAscii)) transparencyCueCount += 1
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

  const highGoalCheck = evaluateHighGoalTransparency(input, textAscii)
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

  const completeness = computeCompleteness(input, rawCombinedText, textAscii)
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
