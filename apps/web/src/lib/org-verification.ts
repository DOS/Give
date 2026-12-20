/**
 * Pure, client-safe utilities, normalizers, name comparator, and Zod schemas
 * for Give.vn's 3-Layer Organization Verification engines (DOS/Give#1013).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `node:*`, `src/server/*`, `@/lib/supabase`, or `ai` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - Linear O(n) string/token processing with bounded lengths (no ReDoS, no O(n^2) DP).
 * - Never leaks raw PII or verification secrets in schemas/reports.
 */

import { z } from "zod"

import {
  DOSAFE_DOC_FORGERY_ALLOWED_MIMES,
  DosafeDocForgeryResultSchema,
  scrubDosafeDocForgeryText,
  type DosafeDocForgeryResult,
} from "@/lib/dosafe-doc-forgery"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum GPKD / QĐTL upload size accepted by Give's Vercel Functions (4 MB). */
export const ORG_LICENSE_MAX_UPLOAD_BYTES = 4 * 1024 * 1024

export const ORG_LICENSE_ALLOWED_MIMES = DOSAFE_DOC_FORGERY_ALLOWED_MIMES
export type OrgLicenseMimeType = (typeof ORG_LICENSE_ALLOWED_MIMES)[number]

export const DOMAIN_VERIFICATION_TXT_PREFIX = "_give-verification"
export const DOMAIN_VERIFICATION_TOKEN_PREFIX = "give-verify-"
export const DOMAIN_VERIFICATION_TOKEN_RE = /^give-verify-[a-f0-9]{32}$/

export const VIETNAMESE_TAX_CODE_RE = /^\d{10}(?:-\d{3})?$/

export const ORG_VERIFICATION_DISCLAIMER_VI =
  "Kết quả xác minh tổ chức 3 lớp (tra cứu mã số thuế VietQR, bản ghi DNS TXT tên miền và sàng lọc tính toàn vẹn ảnh giấy phép qua DOSafe) chỉ mang tính chất hỗ trợ tham khảo, KHÔNG thay thế Cổng thông tin quốc gia về đăng ký doanh nghiệp, Tổng cục Thuế hay quyết định pháp lý theo Nghị định 93/2021/NĐ-CP. Đội ngũ kiểm duyệt vẫn cần đối chiếu trực tiếp hồ sơ pháp lý gốc."

// ---------------------------------------------------------------------------
// Public Client-Safe Schemas & Types
// ---------------------------------------------------------------------------

export const ORG_LEGAL_NAME_MATCH_LEVELS = ["exact", "strong_match", "partial_match", "mismatch"] as const
export type OrgLegalNameMatchLevel = (typeof ORG_LEGAL_NAME_MATCH_LEVELS)[number]

export const OrgLegalNameComparisonSchema = z.object({
  matchLevel: z.enum(ORG_LEGAL_NAME_MATCH_LEVELS),
  detailVi: z.string().min(1).max(400),
})
export type OrgLegalNameComparison = z.infer<typeof OrgLegalNameComparisonSchema>

export const TaxLookupSnapshotSchema = z.object({
  taxCode: z.string().regex(VIETNAMESE_TAX_CODE_RE),
  officialName: z.string().min(1).max(300),
  internationalName: z.string().max(300).nullable(),
  shortName: z.string().max(160).nullable(),
  address: z.string().max(500).nullable(),
  taxStatus: z.string().max(200).nullable(),
  provider: z.literal("vietqr_business"),
  fetchedAtIso: z.string().min(1).max(64),
  legalNameComparison: OrgLegalNameComparisonSchema.optional(),
  bankAccountHolderComparison: OrgLegalNameComparisonSchema.optional(),
})
export type TaxLookupSnapshot = z.infer<typeof TaxLookupSnapshotSchema>

export const TaxLookupResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("found"),
    snapshot: TaxLookupSnapshotSchema,
  }),
  z.object({ status: z.literal("not_found") }),
  z.object({ status: z.literal("rate_limited") }),
  z.object({ status: z.literal("timeout") }),
  z.object({ status: z.literal("unavailable") }),
  z.object({ status: z.literal("invalid_tax_code") }),
])
export type TaxLookupResult = z.infer<typeof TaxLookupResultSchema>

export const DomainVerificationResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("verified"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
    verifiedAtIso: z.string().min(1).max(64),
  }),
  z.object({
    status: z.literal("not_found"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("timeout"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("unavailable"),
    domain: z.string().min(1).max(253),
    txtHost: z.string().min(1).max(253),
  }),
  z.object({
    status: z.literal("invalid_input"),
  }),
])
export type DomainVerificationResult = z.infer<typeof DomainVerificationResultSchema>

export const ORG_LICENSE_SERVICE_STATUSES = [
  "ok",
  "timeout",
  "rate_limited",
  "unavailable",
  "skipped",
  "invalid_file",
] as const
export type OrgLicenseServiceStatus = (typeof ORG_LICENSE_SERVICE_STATUSES)[number]

export const ORG_LICENSE_OVERALL_STATUSES = [
  "passed",
  "needs_review",
  "warning",
  "unavailable",
  "invalid_file",
] as const
export type OrgLicenseOverallStatus = (typeof ORG_LICENSE_OVERALL_STATUSES)[number]

export const ORG_LICENSE_TONES = ["brand", "warning", "danger", "neutral"] as const
export type OrgLicenseTone = (typeof ORG_LICENSE_TONES)[number]

export const ORG_LICENSE_CHECK_KEYS = ["file_validation", "authenticity"] as const
export type OrgLicenseCheckKey = (typeof ORG_LICENSE_CHECK_KEYS)[number]

export const ORG_LICENSE_CHECK_STATUSES = ["pass", "warn", "fail", "unknown"] as const
export type OrgLicenseCheckStatus = (typeof ORG_LICENSE_CHECK_STATUSES)[number]

export const OrgLicenseCheckItemSchema = z.object({
  key: z.enum(ORG_LICENSE_CHECK_KEYS),
  labelVi: z.string().min(1).max(120),
  status: z.enum(ORG_LICENSE_CHECK_STATUSES),
  detailVi: z.string().min(1).max(400),
})
export type OrgLicenseCheckItem = z.infer<typeof OrgLicenseCheckItemSchema>

export const OrgLicenseVerificationReportSchema = z.object({
  serviceStatus: z.enum(ORG_LICENSE_SERVICE_STATUSES),
  overallStatus: z.enum(ORG_LICENSE_OVERALL_STATUSES),
  tone: z.enum(ORG_LICENSE_TONES),
  badgeLabelVi: z.string().min(1).max(120),
  headlineVi: z.string().min(1).max(200),
  summaryVi: z.string().min(1).max(600),
  checks: z.array(OrgLicenseCheckItemSchema),
  dosafe: DosafeDocForgeryResultSchema.nullable(),
  checkedAtIso: z.string().min(1).max(64),
  disclaimerVi: z.string().min(1).max(600),
})
export type OrgLicenseVerificationReport = z.infer<typeof OrgLicenseVerificationReportSchema>

// ---------------------------------------------------------------------------
// Layer 1: Vietnamese Tax Code (MST) Normalization & Validation
// ---------------------------------------------------------------------------

const MAX_RAW_TAX_CODE_CHARS = 32
const TAX_CODE_ALLOWED_CHARS_RE = /^[0-9 \-\u2010-\u2015\u2212]+$/
const UNICODE_DASH_RE = /[\u2010-\u2015\u2212]/g
const TEN_DIGIT_RE = /^\d{10}$/
const THIRTEEN_DIGIT_HYPHEN_RE = /^(\d{10})-(\d{3})$/
const THIRTEEN_DIGIT_COMPACT_RE = /^(\d{10})(\d{3})$/

function hasControlChars(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Normalizes a Vietnamese tax code (Mã số thuế / MST) into canonical form:
 * - 10-digit main enterprise MST: `"0123456789"`
 * - 13-digit branch MST: `"0123456789-001"`
 *
 * Accepts surrounding/internal spaces and Unicode dashes, but rejects any
 * control characters, non-digit/non-separator characters, misplaced hyphens,
 * or invalid lengths.
 */
export function normalizeVietnameseTaxCode(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  if (hasControlChars(raw)) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_RAW_TAX_CODE_CHARS) return null
  if (!TAX_CODE_ALLOWED_CHARS_RE.test(trimmed)) return null

  const compact = trimmed.replace(UNICODE_DASH_RE, "-").replace(/ +/g, "")
  if (TEN_DIGIT_RE.test(compact)) {
    return compact
  }

  const hyphenMatch = THIRTEEN_DIGIT_HYPHEN_RE.exec(compact)
  if (hyphenMatch) {
    return `${hyphenMatch[1]}-${hyphenMatch[2]}`
  }

  const compactBranchMatch = THIRTEEN_DIGIT_COMPACT_RE.exec(compact)
  if (compactBranchMatch) {
    return `${compactBranchMatch[1]}-${compactBranchMatch[2]}`
  }

  return null
}

/** Returns true if `raw` normalizes to a valid 10-digit or 13-digit Vietnamese MST. */
export function isValidVietnameseTaxCode(raw: string | null | undefined): boolean {
  return normalizeVietnameseTaxCode(raw) !== null
}

// ---------------------------------------------------------------------------
// Layer 2A: Official Domain Normalization, Validation & DNS TXT Helpers
// ---------------------------------------------------------------------------

const MAX_FQDN_CHARS = 253
const MAX_LABEL_CHARS = 63
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/

const RESERVED_INTERNAL_TLDS = new Set([
  "localhost",
  "local",
  "internal",
  "arpa",
  "localdomain",
  "invalid",
  "lan",
  "home",
  "corp",
])

function hasControlOrWhitespace(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Normalizes and strictly validates a public lowercase FQDN (hostname only).
 *
 * Rejects:
 * - IPv4 and IPv6 literals (including numeric TLDs)
 * - `localhost`, `.localhost`, `.local`, `.internal`, `.arpa` (incl. `.home.arpa`),
 *   `.localdomain`, `.invalid`, `.lan`, `.home`, `.corp`
 * - Single-label hostnames (e.g. `intranet`, `com`)
 * - URLs with schemes, paths, ports, queries, fragments, credentials, or whitespace/control chars
 * - Hostnames exceeding 253 chars, labels exceeding 63 chars, empty labels, or leading/trailing hyphens
 */
export function normalizeOfficialDomain(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  if (hasControlChars(raw)) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (hasControlOrWhitespace(trimmed)) return null

  // Allow a single trailing DNS root dot, never double dots.
  const withoutTrailingDot = trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed
  if (!withoutTrailingDot || withoutTrailingDot.length > MAX_FQDN_CHARS) return null

  // Fast reject of URL/scheme/port/path/auth/bracket syntax.
  if (/[:/?#@\\[\]_%]/.test(withoutTrailingDot)) return null

  const lower = withoutTrailingDot.toLowerCase()
  const labels = lower.split(".")
  if (labels.length < 2) return null

  for (const label of labels) {
    if (!label || label.length > MAX_LABEL_CHARS) return null
    if (!DNS_LABEL_RE.test(label)) return null
  }

  const tld = labels[labels.length - 1]
  // Public ICANN TLDs are purely alphabetic (>= 2 chars) or Punycode IDN (`xn--...`);
  // this also rejects decimal and hex/octal IPv4 literals (e.g. `127.0.0.1`, `127.0.0.0x1`).
  if (!PUBLIC_TLD_RE.test(tld)) return null
  if (RESERVED_INTERNAL_TLDS.has(tld)) return null

  return lower
}

/** Returns true if `raw` normalizes to a valid public official domain hostname. */
export function isValidOfficialDomain(raw: string | null | undefined): boolean {
  return normalizeOfficialDomain(raw) !== null
}

/**
 * Builds the `_give-verification.<domain>` DNS TXT lookup hostname for a valid
 * public domain, ensuring the final FQDN stays within the 253-character DNS limit.
 */
export function buildDomainVerificationTxtHost(domain: string | null | undefined): string | null {
  const normalized = normalizeOfficialDomain(domain)
  if (!normalized) return null
  const txtHost = `${DOMAIN_VERIFICATION_TXT_PREFIX}.${normalized}`
  if (txtHost.length > MAX_FQDN_CHARS) return null
  return txtHost
}

/**
 * Strictly validates a Give domain ownership verification token
 * (`give-verify-<32 lowercase hex chars>`).
 */
export function isValidDomainVerificationToken(token: string | null | undefined): token is string {
  return typeof token === "string" && DOMAIN_VERIFICATION_TOKEN_RE.test(token)
}

// ---------------------------------------------------------------------------
// Layer 1 Helper: O(n) Vietnamese Organization Legal Name Comparator
// ---------------------------------------------------------------------------

const MAX_ORG_NAME_CHARS = 512

const LEGAL_PREFIX_PHRASES: readonly (readonly string[])[] = [
  ["CONG", "TY", "TRACH", "NHIEM", "HUU", "HAN", "MOT", "THANH", "VIEN"],
  ["CONG", "TY", "TRACH", "NHIEM", "HUU", "HAN"],
  ["CONG", "TY", "CO", "PHAN"],
  ["CONG", "TY", "HOP", "DANH"],
  ["TRACH", "NHIEM", "HUU", "HAN", "MOT", "THANH", "VIEN"],
  ["TRACH", "NHIEM", "HUU", "HAN"],
  ["DOANH", "NGHIEP", "TU", "NHAN"],
  ["DOANH", "NGHIEP", "XA", "HOI"],
  ["HOP", "TAC", "XA"],
  ["CONG", "TY"],
]

const LEGAL_SUFFIX_PHRASES: readonly (readonly string[])[] = [
  ["TRACH", "NHIEM", "HUU", "HAN", "MOT", "THANH", "VIEN"],
  ["TRACH", "NHIEM", "HUU", "HAN"],
  ["MOT", "THANH", "VIEN"],
  ["COMPANY", "LIMITED"],
  ["CO", "PHAN"],
  ["CO", "LTD"],
  ["CORPORATION"],
  ["LIMITED"],
  ["COMPANY"],
  ["CORP"],
  ["LTD"],
  ["LLC"],
  ["JSC"],
  ["INC"],
]

function matchesPhraseAt(tokens: readonly string[], offset: number, phrase: readonly string[]): boolean {
  if (offset < 0 || offset + phrase.length > tokens.length) return false
  for (let i = 0; i < phrase.length; i += 1) {
    if (tokens[offset + i] !== phrase[i]) return false
  }
  return true
}

function stripLegalFormAffixes(canonical: readonly string[]): string[] {
  let left = 0
  let right = canonical.length

  let matchedPrefix = true
  while (matchedPrefix && left < right) {
    matchedPrefix = false
    for (const phrase of LEGAL_PREFIX_PHRASES) {
      if (right - left >= phrase.length && matchesPhraseAt(canonical, left, phrase)) {
        left += phrase.length
        matchedPrefix = true
        break
      }
    }
  }

  let matchedSuffix = true
  while (matchedSuffix && left < right) {
    matchedSuffix = false
    for (const phrase of LEGAL_SUFFIX_PHRASES) {
      if (right - left >= phrase.length && matchesPhraseAt(canonical, right - phrase.length, phrase)) {
        right -= phrase.length
        matchedSuffix = true
        break
      }
    }
  }

  return left < right ? canonical.slice(left, right) : [...canonical]
}

interface NormalizedOrgName {
  fullString: string
  canonicalString: string
  coreTokens: string[]
  coreString: string
  legalFormKind: "tnhh" | "cp" | "dntn" | "htx" | "hd" | null
}

function normalizeVietnameseAsciiTokens(raw: string): string[] {
  const bounded = raw.slice(0, MAX_ORG_NAME_CHARS)
  const ascii = bounded
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()

  const tokens: string[] = []
  let start = -1
  for (let i = 0; i <= ascii.length; i += 1) {
    const code = i < ascii.length ? ascii.charCodeAt(i) : 0
    const isAlphaNum = (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a)
    if (isAlphaNum) {
      if (start === -1) start = i
    } else if (start !== -1) {
      tokens.push(ascii.slice(start, i))
      start = -1
    }
  }
  return tokens
}

function detectLegalFormKind(canonicalTokens: readonly string[]): NormalizedOrgName["legalFormKind"] {
  for (let i = 0; i < canonicalTokens.length; i += 1) {
    const t = canonicalTokens[i]
    const next = canonicalTokens[i + 1]
    const next2 = canonicalTokens[i + 2]
    const next3 = canonicalTokens[i + 3]
    if (t === "TRACH" && next === "NHIEM" && next2 === "HUU" && next3 === "HAN") {
      return "tnhh"
    }
    if (t === "CO" && next === "PHAN") {
      return "cp"
    }
    if (t === "DOANH" && next === "NGHIEP" && next2 === "TU" && next3 === "NHAN") {
      return "dntn"
    }
    if (t === "HOP" && next === "TAC" && next2 === "XA") {
      return "htx"
    }
    if (t === "HOP" && next === "DANH") {
      return "hd"
    }
  }
  return null
}

function expandLegalAbbreviations(tokens: readonly string[]): string[] {
  const expanded: string[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    const prev = i > 0 ? tokens[i - 1] : ""
    const prev2 = i > 1 ? tokens[i - 2] : ""

    if (token === "CTY" || (token === "CT" && i === 0)) {
      expanded.push("CONG", "TY")
      continue
    }
    if (token === "TNHH") {
      expanded.push("TRACH", "NHIEM", "HUU", "HAN")
      continue
    }
    if (token === "MTV" || token === "1TV") {
      expanded.push("MOT", "THANH", "VIEN")
      continue
    }
    if (token === "DNTN") {
      expanded.push("DOANH", "NGHIEP", "TU", "NHAN")
      continue
    }
    if (token === "DNXH") {
      expanded.push("DOANH", "NGHIEP", "XA", "HOI")
      continue
    }
    if (token === "HTX") {
      expanded.push("HOP", "TAC", "XA")
      continue
    }
    // Expand `CP` -> `CO PHAN` only immediately after `CONG TY` / `CTY` / leading `CT`
    // so brand acronyms like `CP GROUP` are not altered erroneously.
    if (token === "CP" && (prev === "CTY" || (prev === "CT" && i === 1) || (prev2 === "CONG" && prev === "TY"))) {
      expanded.push("CO", "PHAN")
      continue
    }
    expanded.push(token)
  }
  return expanded
}

function parseOrgName(raw: string | null | undefined): NormalizedOrgName | null {
  if (typeof raw !== "string") return null
  const tokens = normalizeVietnameseAsciiTokens(raw)
  if (tokens.length === 0) return null

  const canonical = expandLegalAbbreviations(tokens)
  const legalFormKind = detectLegalFormKind(canonical)
  const coreTokens = stripLegalFormAffixes(canonical)

  return {
    fullString: tokens.join(" "),
    canonicalString: canonical.join(" "),
    coreTokens,
    coreString: coreTokens.join(" "),
    legalFormKind,
  }
}

interface MultisetOverlapResult {
  overlap: number
  sharedCounts: Map<string, number>
}

function computeMultisetOverlap(a: readonly string[], b: readonly string[]): MultisetOverlapResult {
  const counts = new Map<string, number>()
  for (const token of a) {
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  let overlap = 0
  const sharedCounts = new Map<string, number>()
  for (const token of b) {
    const remaining = counts.get(token) ?? 0
    if (remaining > 0) {
      overlap += 1
      counts.set(token, remaining - 1)
      sharedCounts.set(token, (sharedCounts.get(token) ?? 0) + 1)
    }
  }
  return { overlap, sharedCounts }
}

/** Linear `O(|needle| + |haystack|)` subsequence check. */
function isTokenSubsequence(needle: readonly string[], haystack: readonly string[]): boolean {
  let i = 0
  for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
    if (haystack[j] === needle[i]) i += 1
  }
  return i === needle.length
}

function projectFirstSharedTokens(tokens: readonly string[], sharedCounts: ReadonlyMap<string, number>): string[] {
  const remaining = new Map(sharedCounts)
  const projected: string[] = []
  for (const token of tokens) {
    const count = remaining.get(token) ?? 0
    if (count > 0) {
      projected.push(token)
      remaining.set(token, count - 1)
    }
  }
  return projected
}

/**
 * Verifies in linear `O(|a| + |b|)` time that the overlapping core tokens
 * appear in the same relative order in both names so transposed names (e.g.
 * `"Dương Ánh"` vs `"Ánh Dương"`) cannot qualify for `"strong_match"`.
 */
function areOverlappingTokensInOrder(
  a: readonly string[],
  b: readonly string[],
  sharedCounts: ReadonlyMap<string, number>,
  overlap: number
): boolean {
  const filteredA = a.filter((token) => sharedCounts.has(token))
  const filteredB = b.filter((token) => sharedCounts.has(token))

  if (filteredA.length === overlap && filteredB.length === overlap) {
    for (let i = 0; i < overlap; i += 1) {
      if (filteredA[i] !== filteredB[i]) return false
    }
    return true
  }

  if (filteredA.length === overlap) {
    return isTokenSubsequence(filteredA, filteredB)
  }

  if (filteredB.length === overlap) {
    return isTokenSubsequence(filteredB, filteredA)
  }

  const projectedA = projectFirstSharedTokens(filteredA, sharedCounts)
  const projectedB = projectFirstSharedTokens(filteredB, sharedCounts)
  if (projectedA.length !== projectedB.length) return false
  for (let i = 0; i < projectedA.length; i += 1) {
    if (projectedA[i] !== projectedB[i]) return false
  }
  return true
}

/**
 * Compares a declared organizer legal name (or bank account holder name) against
 * an official Vietnamese business registry name in strictly linear `O(n)` time.
 *
 * Handles Vietnamese diacritics, punctuation, case differences, and common
 * Vietnamese legal-form abbreviations (`CÔNG TY TNHH`, `CTY TNHH`, `CÔNG TY CỔ PHẦN`,
 * `CTY CP`, `MTV`/`1TV`, `DNTN`, `HTX`, etc.).
 */
export function compareOrgLegalName(
  declaredName: string | null | undefined,
  officialBusinessName: string | null | undefined
): OrgLegalNameComparison {
  const declared = parseOrgName(declaredName)
  const official = parseOrgName(officialBusinessName)

  if (!declared || !official) {
    return {
      matchLevel: "mismatch",
      detailVi: "Thiếu tên tổ chức khai báo hoặc tên doanh nghiệp chính thức để đối chiếu.",
    }
  }

  if (declared.fullString === official.fullString) {
    return {
      matchLevel: "exact",
      detailVi: "Tên khai báo khớp chính xác với tên doanh nghiệp trên hệ thống thuế.",
    }
  }

  if (declared.canonicalString === official.canonicalString) {
    return {
      matchLevel: "strong_match",
      detailVi:
        "Tên khai báo khớp hoàn toàn với tên doanh nghiệp chính thức sau khi chuẩn hóa viết tắt loại hình pháp lý.",
    }
  }

  const legalFormsConflict =
    declared.legalFormKind !== null &&
    official.legalFormKind !== null &&
    declared.legalFormKind !== official.legalFormKind

  if (declared.coreString === official.coreString) {
    if (legalFormsConflict) {
      return {
        matchLevel: "partial_match",
        detailVi:
          "Phần tên chính trùng khớp nhưng khác loại hình pháp lý (ví dụ TNHH so với Cổ phần). Cần kiểm tra kỹ giấy phép gốc.",
      }
    }
    return {
      matchLevel: "strong_match",
      detailVi:
        "Tên tổ chức khớp mạnh với tên chính thức trên hệ thống thuế (chỉ khác tiền tố/hậu tố loại hình pháp lý).",
    }
  }

  const { overlap, sharedCounts } = computeMultisetOverlap(declared.coreTokens, official.coreTokens)
  if (overlap === 0) {
    return {
      matchLevel: "mismatch",
      detailVi: "Tên khai báo không khớp với tên doanh nghiệp chính thức gắn với mã số thuế này.",
    }
  }

  const totalCoreTokens = declared.coreTokens.length + official.coreTokens.length
  const dice = (2 * overlap) / totalCoreTokens
  const minLen = Math.min(declared.coreTokens.length, official.coreTokens.length)
  const containment = overlap / minLen
  const overlappingInOrder = areOverlappingTokensInOrder(
    declared.coreTokens,
    official.coreTokens,
    sharedCounts,
    overlap
  )

  if (!legalFormsConflict && overlappingInOrder && dice >= 0.8 && overlap >= 2) {
    return {
      matchLevel: "strong_match",
      detailVi: "Tên khai báo khớp mạnh với tên doanh nghiệp chính thức (chỉ khác chi tiết phụ nhỏ).",
    }
  }

  if (dice >= 0.45 || (containment === 1 && overlap >= 2)) {
    return {
      matchLevel: "partial_match",
      detailVi: legalFormsConflict
        ? "Tên khai báo chỉ khớp một phần và khác loại hình pháp lý với dữ liệu thuế. Cần kiểm duyệt thủ công."
        : !overlappingInOrder && dice >= 0.8 && overlap >= 2
          ? "Tên khai báo có các từ trùng khớp nhưng khác thứ tự từ so với tên doanh nghiệp chính thức. Cần kiểm duyệt thủ công để tránh nhầm pháp nhân khác."
          : "Tên khai báo chỉ khớp một phần với tên doanh nghiệp chính thức. Cần kiểm tra xem đây có phải tên viết tắt hay chi nhánh.",
    }
  }

  return {
    matchLevel: "mismatch",
    detailVi: "Tên khai báo không khớp với tên doanh nghiệp chính thức gắn với mã số thuế này.",
  }
}

// ---------------------------------------------------------------------------
// Layer 2B Helper: Pure GPKD / QĐTL License Verification Report Builder
// ---------------------------------------------------------------------------

export type OrgLicenseInvalidFileReason = "empty" | "too_large" | "unsupported_format"

export interface BuildOrgLicenseReportInput {
  serviceStatus: OrgLicenseServiceStatus
  dosafe: DosafeDocForgeryResult | null
  checkedAtIso: string
  invalidFileReason?: OrgLicenseInvalidFileReason
}

function sanitizeDosafeResult(dosafe: DosafeDocForgeryResult): DosafeDocForgeryResult {
  const safeReasoningVi = scrubDosafeDocForgeryText(dosafe.reasoningVi, 600) || null
  const safeReasons: string[] = []
  for (const reason of dosafe.reasons) {
    const clean = scrubDosafeDocForgeryText(reason, 300)
    if (clean) safeReasons.push(clean)
  }
  return {
    ...dosafe,
    reasoningVi: safeReasoningVi,
    reasons: safeReasons,
  }
}

/**
 * Builds a deterministic, client-safe Vietnamese `OrgLicenseVerificationReport`
 * for an uploaded GPKD / QĐTL image from DOSafe's forgery screening result.
 */
export function buildOrgLicenseVerificationReport(input: BuildOrgLicenseReportInput): OrgLicenseVerificationReport {
  const { serviceStatus, checkedAtIso, invalidFileReason } = input

  if (serviceStatus === "invalid_file") {
    const fileDetailVi =
      invalidFileReason === "too_large"
        ? "Tệp ảnh giấy phép vượt quá giới hạn dung lượng 4 MB. Vui lòng nén hoặc chụp lại ảnh rõ nét dưới 4 MB."
        : invalidFileReason === "empty"
          ? "Tệp ảnh giấy phép bị trống. Vui lòng tải lên ảnh định dạng JPEG, PNG hoặc WebP."
          : "Định dạng ảnh giấy phép không hợp lệ (chỉ hỗ trợ ảnh gốc JPEG, PNG hoặc WebP theo magic bytes)."

    return {
      serviceStatus: "invalid_file",
      overallStatus: "invalid_file",
      tone: "warning",
      badgeLabelVi: "Tệp ảnh không hợp lệ",
      headlineVi: "Chưa thể kiểm tra ảnh giấy phép do tệp không đạt điều kiện",
      summaryVi: fileDetailVi,
      checks: [
        {
          key: "file_validation",
          labelVi: "Kiểm tra định dạng & dung lượng tệp",
          status: "fail",
          detailVi: fileDetailVi,
        },
      ],
      dosafe: null,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  const fileCheckPass: OrgLicenseCheckItem = {
    key: "file_validation",
    labelVi: "Kiểm tra định dạng & dung lượng tệp",
    status: "pass",
    detailVi: "Ảnh giấy phép đạt chuẩn định dạng (JPEG/PNG/WebP) và dung lượng ≤ 4 MB.",
  }

  const dosafe = serviceStatus === "ok" && input.dosafe ? sanitizeDosafeResult(input.dosafe) : null

  if (!dosafe) {
    const detailVi =
      serviceStatus === "rate_limited"
        ? "Hệ thống sàng lọc DOSafe đang tạm quá tải. Vui lòng thử lại sau ít phút hoặc chuyển kiểm duyệt thủ công hồ sơ gốc."
        : serviceStatus === "timeout"
          ? "Hệ thống sàng lọc DOSafe phản hồi quá thời gian chờ. Vui lòng thử lại sau ít phút hoặc kiểm duyệt thủ công hồ sơ gốc."
          : serviceStatus === "skipped"
            ? "Ảnh giấy phép chưa được gửi sàng lọc tự động qua DOSafe. Vui lòng kiểm duyệt thủ công hồ sơ gốc."
            : "Dịch vụ sàng lọc tính toàn vẹn ảnh giấy phép DOSafe tạm thời chưa sẵn sàng. Vui lòng kiểm duyệt thủ công hồ sơ gốc."

    const badgeLabelVi =
      serviceStatus === "rate_limited"
        ? "DOSafe tạm quá tải"
        : serviceStatus === "timeout"
          ? "DOSafe quá thời gian chờ"
          : serviceStatus === "skipped"
            ? "Chưa gửi sàng lọc DOSafe"
            : "DOSafe tạm gián đoạn"

    return {
      serviceStatus: serviceStatus === "ok" ? "unavailable" : serviceStatus,
      overallStatus: "unavailable",
      tone: "neutral",
      badgeLabelVi,
      headlineVi: "Chưa thể sàng lọc tự động ảnh giấy phép bằng DOSafe lúc này",
      summaryVi: detailVi,
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "unknown",
          detailVi,
        },
      ],
      dosafe: null,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  if (dosafe.verdict === "PASS") {
    return {
      serviceStatus: "ok",
      overallStatus: "passed",
      tone: "brand",
      badgeLabelVi: "Chưa phát hiện dấu hiệu chỉnh sửa",
      headlineVi: "Ảnh giấy phép vượt qua bước sàng lọc toàn vẹn ban đầu",
      summaryVi:
        dosafe.reasoningVi ||
        "DOSafe chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh GPKD/QĐTL. Vẫn cần đối chiếu thông tin pháp lý trên bản gốc.",
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "pass",
          detailVi: "Chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh giấy phép.",
        },
      ],
      dosafe,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  if (dosafe.verdict === "REVIEW") {
    const authDetailVi =
      dosafe.tamperRegions.length > 0
        ? `DOSafe ghi nhận ${dosafe.tamperRegions.length} vùng cần kiểm tra kỹ hơn trên ảnh giấy phép. Nên đối chiếu bản gốc hoặc yêu cầu ảnh chụp rõ nét hơn.`
        : "DOSafe ghi nhận dấu hiệu chưa chắc chắn trên ảnh giấy phép. Đội ngũ kiểm duyệt cần rà soát thủ công bản gốc."

    return {
      serviceStatus: "ok",
      overallStatus: "needs_review",
      tone: "warning",
      badgeLabelVi: "Cần kiểm duyệt kỹ",
      headlineVi: "Ảnh giấy phép cần được kiểm duyệt thủ công kỹ hơn",
      summaryVi: dosafe.reasoningVi || authDetailVi,
      checks: [
        fileCheckPass,
        {
          key: "authenticity",
          labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
          status: "warn",
          detailVi: authDetailVi,
        },
      ],
      dosafe,
      checkedAtIso,
      disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
    }
  }

  const rejectDetailVi =
    dosafe.tamperRegions.length > 0
      ? `Cảnh báo nghi vấn chỉnh sửa tại ${dosafe.tamperRegions.length} vùng trên ảnh giấy phép. Không duyệt tự động — cần đối chiếu trực tiếp bản gốc.`
      : "Cảnh báo nghi vấn chỉnh sửa hoặc làm giả ảnh giấy phép. Không duyệt tự động — cần đối chiếu trực tiếp hồ sơ pháp lý gốc."

  return {
    serviceStatus: "ok",
    overallStatus: "warning",
    tone: "danger",
    badgeLabelVi: "Cảnh báo nghi vấn chỉnh sửa",
    headlineVi: "Cảnh báo: DOSafe phát hiện dấu hiệu nghi vấn chỉnh sửa trên ảnh giấy phép",
    summaryVi: dosafe.reasoningVi || rejectDetailVi,
    checks: [
      fileCheckPass,
      {
        key: "authenticity",
        labelVi: "Sàng lọc dấu hiệu chỉnh sửa (DOSafe)",
        status: "fail",
        detailVi: rejectDetailVi,
      },
    ],
    dosafe,
    checkedAtIso,
    disclaimerVi: ORG_VERIFICATION_DISCLAIMER_VI,
  }
}
