/**
 * Pure client-safe DOSafe document forgery detection parser, PII scrubber,
 * and deterministic receipt validity cross-checker (DOS/Give#985).
 *
 * STRICT INVARIANTS:
 * - Zero `server-only`, `src/server/*`, `@/lib/supabase`, or `ai` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - NEVER returns raw unredacted CCCD/CMND, phone numbers, emails, or full
 *   bank account numbers from upstream `extracted_fields`, `reasons`, or
 *   `reasoning_vi`.
 * - All VND comparisons use exact `BigInt` integer math (never floats).
 */

import { z } from "zod"

import { dosafeBankCodeFromBin, maskBankAccountForDisplay } from "@/lib/ai-screening/types"
import { bankByBin } from "@/lib/banks"
import { parsePreflightVndBigInt } from "@/lib/campaign-preflight"

/** Matches upstream DOSafe `detect-doc-forgery` gateway cap (10 MB). */
export const DOSAFE_DOC_FORGERY_MAX_BYTES = 10 * 1024 * 1024

/**
 * Maximum upload size accepted by Give's `/api/me/statements/verify-receipt`
 * Vercel Function (4 MB), matching `DISBURSEMENT_AI_MAX_BYTES` to stay safely
 * under Vercel's 4.5 MB request body limit.
 */
export const VERIFY_RECEIPT_MAX_UPLOAD_BYTES = 4 * 1024 * 1024

export const DOSAFE_DOC_FORGERY_ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"] as const
export type DosafeDocForgeryMimeType = (typeof DOSAFE_DOC_FORGERY_ALLOWED_MIMES)[number]

export const DOSAFE_DOC_FORGERY_VERDICTS = ["PASS", "REVIEW", "REJECT"] as const
export type DosafeDocForgeryVerdict = (typeof DOSAFE_DOC_FORGERY_VERDICTS)[number]

export const DOSAFE_DOC_FORGERY_SERVICE_STATUSES = ["ok", "rate_limited", "timeout", "unavailable", "skipped"] as const
export type DosafeDocForgeryServiceStatus = (typeof DOSAFE_DOC_FORGERY_SERVICE_STATUSES)[number]

export const RECEIPT_VALIDITY_STATUSES = ["verified", "needs_review", "warning", "unavailable"] as const
export type ReceiptValidityStatus = (typeof RECEIPT_VALIDITY_STATUSES)[number]

export const RECEIPT_VALIDITY_TONES = ["brand", "warning", "danger", "neutral"] as const
export type ReceiptValidityTone = (typeof RECEIPT_VALIDITY_TONES)[number]

export const RECEIPT_VALIDITY_CHECK_KEYS = ["authenticity", "amount", "date", "bank_account", "reference_code"] as const
export type ReceiptValidityCheckKey = (typeof RECEIPT_VALIDITY_CHECK_KEYS)[number]

export const RECEIPT_VALIDITY_CHECK_STATUSES = ["pass", "warn", "fail", "unknown"] as const
export type ReceiptValidityCheckStatus = (typeof RECEIPT_VALIDITY_CHECK_STATUSES)[number]

export const VERIFY_RECEIPT_ERROR_CODES = [
  "FORBIDDEN_ORIGIN",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "INVALID_INPUT",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const
export type VerifyReceiptErrorCode = (typeof VERIFY_RECEIPT_ERROR_CODES)[number]

export const DOSAFE_DOC_FORGERY_DISCLAIMER_VI =
  "Kết quả kiểm tra tính xác thực chứng từ tự động từ DOSafe chỉ mang tính chất sàng lọc hỗ trợ tham khảo, KHÔNG thay thế sao kê gốc từ ngân hàng và KHÔNG phải kết luận pháp lý theo Nghị định 93/2021/NĐ-CP. Người tổ chức và đội tài chính luôn cần đối chiếu trực tiếp với chứng từ gốc."

export const RECEIPT_MINOR_DIFF_ABS_VND = 50_000n
export const RECEIPT_DATE_WINDOW_DAYS = 7

const MAX_REASONS = 12
const MAX_REASON_CHARS = 300
const MAX_REASONING_VI_CHARS = 600
const MAX_TAMPER_REGIONS = 24
const MAX_BANK_HINT_CHARS = 80
const MAX_REFERENCE_CODES = 6
const MAX_FIELD_CHECKS = 20

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const MS_PER_DAY = 24 * 60 * 60 * 1000
const MIN_VALID_YEAR = 2000
const MAX_VALID_YEAR = 2100

// ---------------------------------------------------------------------------
// Public Client-Safe Schemas & Types
// ---------------------------------------------------------------------------

export const DosafeDocForgeryVerdictSchema = z.enum(DOSAFE_DOC_FORGERY_VERDICTS)

export const DosafeLayerScoresSchema = z.object({
  classical: z.number().finite().min(0).max(1).optional(),
  vlmSemantic: z.number().finite().min(0).max(1).optional(),
  ruleBased: z.number().finite().min(0).max(1).optional(),
  ttd: z.number().finite().min(0).max(1).optional(),
})
export type DosafeLayerScores = z.infer<typeof DosafeLayerScoresSchema>

export const DosafeTamperRegionSchema = z.object({
  x: z.number().finite().min(0),
  y: z.number().finite().min(0),
  w: z.number().finite().gt(0),
  h: z.number().finite().gt(0),
  score: z.number().finite().min(0).max(1).optional(),
})
export type DosafeTamperRegion = z.infer<typeof DosafeTamperRegionSchema>

export const DosafeSafeExtractedHintsSchema = z.object({
  amountVnd: z.string().regex(/^\d+$/).nullable(),
  dateVn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  bankHint: z.string().max(MAX_BANK_HINT_CHARS).nullable(),
  accountLast4: z
    .string()
    .regex(/^\d{4}$/)
    .nullable(),
  referenceCodes: z.array(z.string().min(3).max(32)).max(MAX_REFERENCE_CODES),
})
export type DosafeSafeExtractedHints = z.infer<typeof DosafeSafeExtractedHintsSchema>

export const DosafeDocForgeryResultSchema = z.object({
  verdict: DosafeDocForgeryVerdictSchema,
  finalScore: z.number().finite().min(0).max(1),
  layerScores: DosafeLayerScoresSchema,
  extractedHints: DosafeSafeExtractedHintsSchema,
  fieldChecks: z.record(z.string(), z.boolean()),
  reasons: z.array(z.string().max(MAX_REASON_CHARS)).max(MAX_REASONS),
  reasoningVi: z.string().max(MAX_REASONING_VI_CHARS).nullable(),
  tamperRegions: z.array(DosafeTamperRegionSchema).max(MAX_TAMPER_REGIONS),
  model: z.string().max(120).optional(),
  durationMs: z.number().int().min(0).max(600_000).optional(),
})
export type DosafeDocForgeryResult = z.infer<typeof DosafeDocForgeryResultSchema>

export const ReceiptValidityCheckItemSchema = z.object({
  key: z.enum(RECEIPT_VALIDITY_CHECK_KEYS),
  labelVi: z.string().min(1).max(120),
  status: z.enum(RECEIPT_VALIDITY_CHECK_STATUSES),
  detailVi: z.string().min(1).max(400),
})
export type ReceiptValidityCheckItem = z.infer<typeof ReceiptValidityCheckItemSchema>

export const ReceiptValidityReportSchema = z.object({
  serviceStatus: z.enum(DOSAFE_DOC_FORGERY_SERVICE_STATUSES),
  overallStatus: z.enum(RECEIPT_VALIDITY_STATUSES),
  tone: z.enum(RECEIPT_VALIDITY_TONES),
  badgeLabelVi: z.string().min(1).max(120),
  headlineVi: z.string().min(1).max(200),
  summaryVi: z.string().min(1).max(MAX_REASONING_VI_CHARS),
  checks: z.array(ReceiptValidityCheckItemSchema),
  dosafe: DosafeDocForgeryResultSchema.nullable(),
  disclaimerVi: z.string().min(1).max(600),
})
export type ReceiptValidityReport = z.infer<typeof ReceiptValidityReportSchema>

export const VerifyReceiptResponseSchema = z.object({
  ok: z.literal(true),
  validity: ReceiptValidityReportSchema,
  accountLabel: z.string().max(160).nullable(),
  checkedAt: z.string().min(1),
})
export type VerifyReceiptResponse = z.infer<typeof VerifyReceiptResponseSchema>

export interface VerifyReceiptErrorResponse {
  ok: false
  code: VerifyReceiptErrorCode
  error: string
  retryAfterSeconds?: number
}

export type VerifyReceiptApiResponse = VerifyReceiptResponse | VerifyReceiptErrorResponse

// ---------------------------------------------------------------------------
// Upstream DOSafe JSON Validation Schema
// ---------------------------------------------------------------------------

const RawTamperRegionSchema = z.object({
  x: z.number().finite().min(0),
  y: z.number().finite().min(0),
  w: z.number().finite().gt(0).optional(),
  h: z.number().finite().gt(0).optional(),
  width: z.number().finite().gt(0).optional(),
  height: z.number().finite().gt(0).optional(),
  score: z.number().finite().min(0).max(1).optional(),
})

const RawLayerScoresSchema = z
  .object({
    classical: z.number().finite().min(0).max(1).optional(),
    vlm_semantic: z.number().finite().min(0).max(1).optional(),
    vlmSemantic: z.number().finite().min(0).max(1).optional(),
    rule_based: z.number().finite().min(0).max(1).optional(),
    ruleBased: z.number().finite().min(0).max(1).optional(),
    ttd: z.number().finite().min(0).max(1).optional(),
  })
  .partial()

const UpstreamDosafeDocForgerySchema = z.object({
  verdict: DosafeDocForgeryVerdictSchema,
  final_score: z.number().finite().min(0).max(1),
  layer_scores: RawLayerScoresSchema.nullish(),
  extracted_fields: z.record(z.string(), z.unknown()).nullish(),
  field_checks: z.record(z.string(), z.unknown()).nullish(),
  reasons: z.array(z.unknown()).nullish(),
  reasoning_vi: z.string().nullish(),
  tamper_regions: z.array(z.unknown()).nullish(),
  model: z.string().nullish(),
  duration_ms: z.number().finite().min(0).nullish(),
})

// ---------------------------------------------------------------------------
// PII Scrubbing (CCCD/CMND, VN Phone, Bank Account, Email, XML Tags)
// ---------------------------------------------------------------------------

const XML_TAG_RE = /<\/?[a-zA-Z!|][^>]*>/g
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const PLUS84_PHONE_RE = /(?<![A-Za-z0-9])(?:\+84|0084)[\s.-]*(?:0)?(?:2\d|3|5|7|8|9)(?:[\s.-]*\d){7,9}(?![A-Za-z0-9])/g
const BARE84_PHONE_RE = /(?<![A-Za-z0-9])84(?:3|5|7|8|9)\d{8}(?![A-Za-z0-9])/g
const LABELED_ID_RE =
  /\b(CCCD|CMND|ID\s*(?:NO|NUMBER)?|SỐ\s*(?:CCCD|CMND|ĐỊNH\s*DANH))(\s*[:#=-]?\s*)(\d(?:[\s.-]?\d){7,14})(?![A-Za-z0-9])/gi
const LABELED_ACCOUNT_RE =
  /\b(STK|SỐ\s*TK|SỐ\s*TÀI\s*KHOẢN|TÀI\s*KHOẢN|ACCOUNT(?:\s*NO|\s*NUMBER)?)(\s*[:#=-]?\s*)(\d(?:[\s.-]?\d){5,18})(?![A-Za-z0-9])/gi
const LEADING_ZERO_ID_OR_PHONE_RE = /(?<![A-Za-z0-9])0(?:[\s.-]?\d){8,18}(?![A-Za-z0-9])/g
const GENERIC_DIGIT_SEQ_RE = /(?<![A-Za-z0-9])(\d(?:[\s.-]?\d){7,18})(?![A-Za-z0-9])/g
const CURRENCY_SUFFIX_RE = /^\s*(?:vnđ|vnd|đồng|dong|đ|₫)\b/i
const GROUPED_THOUSANDS_RE = /^\d{1,3}(?:[.,]\d{3})+$/
const VLM_REASON_PREFIX_RE = /^\[VLM\]\s*verdict=[A-Z_]+(?:\s*\([^)]*\))?:\s*(.+)$/i
const REF_CODE_RE = /(?:GV|XM)[A-Z0-9]{4,24}/gi

function stripControlChars(raw: string): string {
  let out = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    out += raw[i]
  }
  return out
}

function maskPhoneDigits(digits: string): string {
  const clean = digits.replace(/\D/g, "")
  if (clean.length < 7) return "***"
  return `***${clean.slice(-4)}`
}

/**
 * Scrubs accidental PII (CCCD/CMND 9–12 digits, VN phone numbers, full bank
 * account numbers, email addresses) and XML/control characters from DOSafe
 * text (`reasoning_vi`, `reasons`, bank hints) while keeping genuine formatted
 * VND currency amounts (e.g. `15.000.000 VNĐ`, `500.000 ₫`) readable.
 */
export function scrubDosafeDocForgeryText(raw: string | null | undefined, maxChars = MAX_REASONING_VI_CHARS): string {
  if (!raw) return ""
  const collapsed = stripControlChars(raw).replace(/\s+/g, " ").trim()
  if (!collapsed) return ""

  let scrubbed = collapsed
    .replace(XML_TAG_RE, "")
    .replace(/[<>]/g, "")
    .replace(EMAIL_RE, "[email-redacted]")
    .replace(LABELED_ID_RE, (_m, label: string, sep: string) => `${label}${sep}[id-redacted]`)
    .replace(
      LABELED_ACCOUNT_RE,
      (_m, label: string, sep: string, num: string) =>
        `${label}${sep}${maskBankAccountForDisplay(num.replace(/\D/g, ""))}`
    )
    .replace(PLUS84_PHONE_RE, (match) => maskPhoneDigits(match))
    .replace(BARE84_PHONE_RE, (match) => maskPhoneDigits(match))
    .replace(LEADING_ZERO_ID_OR_PHONE_RE, (match) => {
      const digits = match.replace(/\D/g, "")
      if (digits.length === 12) return "[id-redacted]"
      if (digits.length === 10 && /^0(?:3|5|7|8|9)/.test(digits)) return maskPhoneDigits(digits)
      return maskBankAccountForDisplay(digits)
    })

  // Mask any remaining 8–19 digit sequences unless they are genuine formatted
  // currency amounts (e.g. `15.000.000 VNĐ` or `1.500.000 ₫`).
  scrubbed = scrubbed.replace(GENERIC_DIGIT_SEQ_RE, (match, digitsGroup: string, offset: number, full: string) => {
    const trailing = full.slice(offset + match.length, offset + match.length + 12)
    const cleanDigits = digitsGroup.replace(/\D/g, "")
    if (CURRENCY_SUFFIX_RE.test(trailing) && (GROUPED_THOUSANDS_RE.test(digitsGroup) || cleanDigits.length <= 10)) {
      return match
    }
    if (GROUPED_THOUSANDS_RE.test(digitsGroup) && cleanDigits.length <= 10) {
      return match
    }
    if (cleanDigits.length === 9 || cleanDigits.length === 12) {
      return "[id-redacted]"
    }
    return maskBankAccountForDisplay(cleanDigits)
  })

  return scrubbed.replace(/\s+/g, " ").trim().slice(0, maxChars).trim()
}

// ---------------------------------------------------------------------------
// Date & Amount Helpers (Vietnam +07:00 calendar dates & exact BigInt VND)
// ---------------------------------------------------------------------------

const YMD_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/
const DMY_RE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T\s]+\d{1,2}:\d{2}(?::\d{2})?)?$/
const LOCAL_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/
const OFFSET_ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|([+-])(\d{2})(?::?(\d{2}))?)$/

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function validateYmd(year: number, month: number, day: number): string | null {
  if (year < MIN_VALID_YEAR || year > MAX_VALID_YEAR || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`
}

/**
 * Parses a receipt or transaction date into a validated Vietnam (`+07:00`)
 * calendar date (`YYYY-MM-DD`). Supports ISO-8601 (`YYYY-MM-DD`, timestamptz)
 * and Vietnamese receipt date formats (`DD/MM/YYYY`, `DD-MM-YYYY HH:mm:ss`).
 */
export function parseReceiptDateToVietnamYmd(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 64) return null

  const ymdMatch = YMD_RE.exec(trimmed)
  if (ymdMatch) {
    return validateYmd(Number(ymdMatch[1]), Number(ymdMatch[2]), Number(ymdMatch[3]))
  }

  const dmyMatch = DMY_RE.exec(trimmed)
  if (dmyMatch) {
    return validateYmd(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]))
  }

  const localMatch = LOCAL_ISO_RE.exec(trimmed)
  if (localMatch) {
    const valid = validateYmd(Number(localMatch[1]), Number(localMatch[2]), Number(localMatch[3]))
    if (!valid) return null
    const hour = Number(localMatch[4])
    const minute = Number(localMatch[5])
    const second = localMatch[6] ? Number(localMatch[6]) : 0
    if (hour > 23 || minute > 59 || second > 59) return null
    return valid
  }

  const offsetMatch = OFFSET_ISO_RE.exec(trimmed)
  if (!offsetMatch) return null

  const year = Number(offsetMatch[1])
  const month = Number(offsetMatch[2])
  const day = Number(offsetMatch[3])
  if (!validateYmd(year, month, day)) return null

  const hour = Number(offsetMatch[4])
  const minute = Number(offsetMatch[5])
  const second = offsetMatch[6] ? Number(offsetMatch[6]) : 0
  if (hour > 23 || minute > 59 || second > 59) return null

  const fracMs = offsetMatch[7] ? Number(offsetMatch[7].slice(0, 3).padEnd(3, "0")) : 0
  let offsetMinutes = 0
  const tz = offsetMatch[8]
  if (tz !== "Z" && tz !== "z") {
    const sign = offsetMatch[9] === "+" ? 1 : -1
    const offH = Number(offsetMatch[10])
    const offM = offsetMatch[11] ? Number(offsetMatch[11]) : 0
    if (offH > 23 || offM > 59) return null
    offsetMinutes = sign * (offH * 60 + offM)
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, fracMs) - offsetMinutes * 60 * 1000
  const vnDate = new Date(utcMs + VIETNAM_OFFSET_MS)
  return validateYmd(vnDate.getUTCFullYear(), vnDate.getUTCMonth() + 1, vnDate.getUTCDate())
}

function nowToVietnamYmd(nowMs: number): string {
  const vnDate = new Date(nowMs + VIETNAM_OFFSET_MS)
  return `${String(vnDate.getUTCFullYear()).padStart(4, "0")}-${pad2(vnDate.getUTCMonth() + 1)}-${pad2(vnDate.getUTCDate())}`
}

function ymdToDayNumber(ymd: string): number {
  const parts = ymd.split("-")
  return Math.floor(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) / MS_PER_DAY)
}

function formatYmdVi(ymd: string): string {
  const parts = ymd.split("-")
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : ymd
}

function formatVndBigInt(amount: bigint): string {
  const negative = amount < 0n
  const digits = (negative ? -amount : amount).toString()
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return negative ? `−${grouped} ₫` : `${grouped} ₫`
}

function parsePositiveVndBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") {
    return value > 0n ? value : null
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) return null
    return BigInt(value)
  }
  if (typeof value !== "string") return null
  const parsed = parsePreflightVndBigInt(value)
  if (parsed !== null && parsed > 0n) return parsed
  // Also tolerate formatted currency strings like "15.000.000 VND" or "15,000,000 đ"
  const stripped = value
    .replace(/(?:vnđ|vnd|đồng|dong|đ|₫)/gi, "")
    .replace(/[+\s]/g, "")
    .trim()
  if (!stripped) return null
  const retry = parsePreflightVndBigInt(stripped)
  return retry !== null && retry > 0n ? retry : null
}

// ---------------------------------------------------------------------------
// Upstream Response Parser
// ---------------------------------------------------------------------------

const AMOUNT_FIELD_KEYS = [
  "amount",
  "amount_vnd",
  "total_amount",
  "transfer_amount",
  "transaction_amount",
  "so_tien",
  "tong_tien",
] as const

const DATE_FIELD_KEYS = [
  "transaction_date",
  "transfer_date",
  "date",
  "created_at",
  "timestamp",
  "datetime",
  "ngay_giao_dich",
  "ngay_lap",
] as const

const BANK_FIELD_KEYS = ["receiving_bank", "beneficiary_bank", "bank_name", "bank_code", "bank", "ngan_hang"] as const

const ACCOUNT_FIELD_KEYS = [
  "receiving_account",
  "beneficiary_account",
  "to_account",
  "destination_account",
  "account_number",
  "so_tai_khoan",
  "stk",
] as const

const REFERENCE_FIELD_KEYS = [
  "reference_code",
  "reference",
  "transfer_content",
  "description",
  "memo",
  "remark",
  "content",
  "noi_dung",
] as const

const SAFE_FIELD_CHECK_KEY_RE = /^[a-z0-9_.-]{1,64}$/i

function pickFirstField(fields: Record<string, unknown>, keys: readonly string[]): unknown {
  const lowerMap = new Map<string, unknown>()
  for (const [k, v] of Object.entries(fields)) {
    lowerMap.set(k.toLowerCase(), v)
  }
  for (const key of keys) {
    const val = lowerMap.get(key)
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val
    }
  }
  return undefined
}

function extractLast4Digits(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null
  const digits = String(raw).replace(/\D/g, "")
  if (digits.length < 4) return null
  return digits.slice(-4)
}

function extractReferenceCodesFromStrings(texts: readonly string[]): string[] {
  const found = new Set<string>()
  for (const text of texts) {
    const matches = text.match(REF_CODE_RE)
    if (!matches) continue
    for (const match of matches) {
      const normalized = match.trim().toUpperCase()
      if (normalized.length >= 4 && normalized.length <= 32) {
        found.add(normalized)
        if (found.size >= MAX_REFERENCE_CODES) return [...found]
      }
    }
  }
  return [...found]
}

function extractSafeHints(
  extractedFields: Record<string, unknown> | null | undefined,
  rawReasons: readonly string[],
  rawReasoningVi: string | null | undefined
): DosafeSafeExtractedHints {
  const fields = extractedFields ?? {}

  const rawAmount = pickFirstField(fields, AMOUNT_FIELD_KEYS)
  const parsedAmount = parsePositiveVndBigInt(rawAmount)

  const rawDate = pickFirstField(fields, DATE_FIELD_KEYS)
  const parsedDate = parseReceiptDateToVietnamYmd(rawDate)

  const rawBank = pickFirstField(fields, BANK_FIELD_KEYS)
  const bankHint = typeof rawBank === "string" ? scrubDosafeDocForgeryText(rawBank, MAX_BANK_HINT_CHARS) || null : null

  const rawAccount = pickFirstField(fields, ACCOUNT_FIELD_KEYS)
  const accountLast4 = extractLast4Digits(rawAccount)

  const refCandidates: string[] = []
  for (const key of REFERENCE_FIELD_KEYS) {
    const val = pickFirstField(fields, [key])
    if (typeof val === "string" && val.trim()) {
      refCandidates.push(val)
    }
  }
  if (rawReasoningVi) refCandidates.push(rawReasoningVi)
  for (const reason of rawReasons) {
    refCandidates.push(reason)
  }

  return {
    amountVnd: parsedAmount ? parsedAmount.toString() : null,
    dateVn: parsedDate,
    bankHint,
    accountLast4,
    referenceCodes: extractReferenceCodesFromStrings(refCandidates),
  }
}

/**
 * Strictly validates and sanitizes a raw JSON payload from DOSafe
 * `POST /v1/dosafe/detect-doc-forgery`.
 *
 * Returns `null` on malformed payloads or out-of-range scores. Discards raw
 * `extracted_fields` after extracting only safe non-PII hints (`amountVnd`,
 * `dateVn`, `bankHint`, `accountLast4`, `referenceCodes`) and scrubs PII from
 * `reasoningVi` and `reasons`.
 */
export function parseDosafeDocForgeryResponse(rawJson: unknown): DosafeDocForgeryResult | null {
  const parsed = UpstreamDosafeDocForgerySchema.safeParse(rawJson)
  if (!parsed.success) return null

  const data = parsed.data
  const rawLayer = data.layer_scores ?? {}
  const layerScores: DosafeLayerScores = {}
  if (rawLayer.classical !== undefined) layerScores.classical = Number(rawLayer.classical.toFixed(4))
  const vlmSemantic = rawLayer.vlm_semantic ?? rawLayer.vlmSemantic
  if (vlmSemantic !== undefined) layerScores.vlmSemantic = Number(vlmSemantic.toFixed(4))
  const ruleBased = rawLayer.rule_based ?? rawLayer.ruleBased
  if (ruleBased !== undefined) layerScores.ruleBased = Number(ruleBased.toFixed(4))
  if (rawLayer.ttd !== undefined) layerScores.ttd = Number(rawLayer.ttd.toFixed(4))

  const rawReasonStrings: string[] = []
  if (Array.isArray(data.reasons)) {
    for (const entry of data.reasons) {
      if (typeof entry === "string" && entry.trim()) {
        rawReasonStrings.push(entry.trim())
      }
    }
  }

  // Extract safe hints BEFORE discarding raw extracted_fields.
  const extractedHints = extractSafeHints(data.extracted_fields, rawReasonStrings, data.reasoning_vi)

  // Prefer explicit top-level `reasoning_vi`; otherwise extract from VLM reason line.
  let rawReasoningCandidate = data.reasoning_vi?.trim() || ""
  if (!rawReasoningCandidate) {
    for (const reason of rawReasonStrings) {
      const vlmMatch = VLM_REASON_PREFIX_RE.exec(reason)
      if (vlmMatch?.[1]?.trim()) {
        rawReasoningCandidate = vlmMatch[1].trim()
        break
      }
    }
  }
  const reasoningVi = scrubDosafeDocForgeryText(rawReasoningCandidate, MAX_REASONING_VI_CHARS) || null

  const scrubbedReasons: string[] = []
  const seenReasons = new Set<string>()
  for (const rawReason of rawReasonStrings) {
    const clean = scrubDosafeDocForgeryText(rawReason, MAX_REASON_CHARS)
    if (!clean || seenReasons.has(clean)) continue
    seenReasons.add(clean)
    scrubbedReasons.push(clean)
    if (scrubbedReasons.length >= MAX_REASONS) break
  }

  const fieldChecks: Record<string, boolean> = {}
  if (data.field_checks) {
    let count = 0
    for (const [key, val] of Object.entries(data.field_checks)) {
      if (typeof val !== "boolean") continue
      if (!SAFE_FIELD_CHECK_KEY_RE.test(key)) continue
      fieldChecks[key] = val
      count += 1
      if (count >= MAX_FIELD_CHECKS) break
    }
  }

  const tamperRegions: DosafeTamperRegion[] = []
  if (Array.isArray(data.tamper_regions)) {
    for (const item of data.tamper_regions) {
      const regionParsed = RawTamperRegionSchema.safeParse(item)
      if (!regionParsed.success) continue
      const r = regionParsed.data
      const w = r.w ?? r.width
      const h = r.h ?? r.height
      if (w === undefined || h === undefined || w <= 0 || h <= 0) continue
      tamperRegions.push({
        x: r.x,
        y: r.y,
        w,
        h,
        ...(r.score !== undefined ? { score: Number(r.score.toFixed(4)) } : {}),
      })
      if (tamperRegions.length >= MAX_TAMPER_REGIONS) break
    }
  }

  const model = data.model ? scrubDosafeDocForgeryText(data.model, 120) || undefined : undefined
  const durationMs =
    data.duration_ms !== undefined && data.duration_ms !== null
      ? Math.min(600_000, Math.max(0, Math.round(data.duration_ms)))
      : undefined

  return {
    verdict: data.verdict,
    finalScore: Number(data.final_score.toFixed(4)),
    layerScores,
    extractedHints,
    fieldChecks,
    reasons: scrubbedReasons,
    reasoningVi,
    tamperRegions,
    ...(model ? { model } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  }
}

// ---------------------------------------------------------------------------
// Deterministic Receipt Validity Cross-Checker
// ---------------------------------------------------------------------------

export interface EvaluateReceiptValidityInput {
  serviceStatus: DosafeDocForgeryServiceStatus
  dosafe: DosafeDocForgeryResult | null
  expectedAmountVnd?: string | number | bigint | null
  expectedDateIso?: string | null
  expectedBankBin?: string | null
  expectedBankName?: string | null
  /** Full or partial receiving account number; ONLY last 4 digits are compared/displayed. */
  expectedAccountNumber?: string | null
  expectedReferenceCode?: string | null
  nowMs?: number
}

function normalizeForMatch(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
}

const GENERIC_BANK_TOKENS = new Set(["BANK", "NGANHANG", "NH", "TMCP", "VN", "VIETNAM", "NGANHANGTMCP", "NHTMCP"])
const FULL_GIVE_REF_CODE_RE = /^(?:GV|XM)[A-Z0-9]{6,}$/
const REF_CODE_TOKEN_DELIMITERS_RE = /[\s.,;:|()[\]{}<>"'!?/\\]+/
const CONCATENATED_MEMO_SUFFIX_RE = /^[A-Z]{2,}/

/**
 * Strictly compares an extracted receipt reference code (or raw transfer memo
 * snippet) against an expected Give reference code (`GV…` / `XM…`).
 *
 * Matching rules (fail-closed against adjacent-code collisions):
 * 1. Exact normalized match (`normCode === normExpected`) -> `true`.
 * 2. Separator-delimited token match (whitespace / punctuation delimiters that
 *    preserve internal hyphens, e.g. `GV2026-ABCD UNG HO` -> `GV2026ABCD`) -> `true`.
 * 3. Concatenated Vietnamese bank memo prefix fallback (e.g. `GV2026ABCDUNGHO`
 *    matching `GV2026ABCD`): allowed ONLY when `normExpected` matches full Give
 *    reference code format (`/^(?:GV|XM)[A-Z0-9]{6,}$/`, >= 8 normalized chars)
 *    AND the immediately following suffix starts with at least two uppercase
 *    letters (`/^[A-Z]{2,}/`), rejecting numeric/single-char ID extensions
 *    (`GV123` vs `GV1234`, `GV2026` vs `GV20261`, `GV2026ABCD` vs `GV2026ABCD2`,
 *    `GV2026ABCD` vs `GV2026ABCDA`) as well as shorter extracted prefixes
 *    (`GV2026` vs `GV2026ABCD`).
 */
export function referenceCodeMatches(extractedCode: string, expectedCode: string): boolean {
  const normExpected = normalizeForMatch(expectedCode)
  const normCode = normalizeForMatch(extractedCode)
  if (!normExpected || !normCode) return false
  if (normCode === normExpected) return true

  const rawTokens = extractedCode.split(REF_CODE_TOKEN_DELIMITERS_RE).filter(Boolean)
  for (const token of rawTokens) {
    if (normalizeForMatch(token) === normExpected) {
      return true
    }
  }

  if (!FULL_GIVE_REF_CODE_RE.test(normExpected)) {
    return false
  }

  for (const token of rawTokens) {
    const normToken = normalizeForMatch(token)
    if (
      normToken.length > normExpected.length &&
      normToken.startsWith(normExpected) &&
      CONCATENATED_MEMO_SUFFIX_RE.test(normToken.slice(normExpected.length))
    ) {
      return true
    }
  }

  return false
}

function bankHintMatchesExpected(
  hint: string,
  expectedBankBin?: string | null,
  expectedBankName?: string | null
): boolean {
  const normHint = normalizeForMatch(hint)
  if (!normHint || GENERIC_BANK_TOKENS.has(normHint)) return false

  const candidates = new Set<string>()
  if (expectedBankName) {
    const norm = normalizeForMatch(expectedBankName)
    if (norm.length >= 2 && !GENERIC_BANK_TOKENS.has(norm)) candidates.add(norm)
  }
  const bank = bankByBin(expectedBankBin)
  if (bank) {
    const shortNorm = normalizeForMatch(bank.shortName)
    const fullNorm = normalizeForMatch(bank.name)
    if (shortNorm && !GENERIC_BANK_TOKENS.has(shortNorm)) candidates.add(shortNorm)
    if (fullNorm && !GENERIC_BANK_TOKENS.has(fullNorm)) candidates.add(fullNorm)
  }
  const dosafeCode = dosafeBankCodeFromBin(expectedBankBin)
  if (dosafeCode) {
    const codeNorm = normalizeForMatch(dosafeCode)
    if (codeNorm && !GENERIC_BANK_TOKENS.has(codeNorm)) candidates.add(codeNorm)
  }

  for (const candidate of candidates) {
    if (!candidate) continue
    // Exact normalized match (supports short bank codes like MB, VCB, ACB, TCB) OR
    // full hint containing a specific >=4-char bank name (e.g. "NGAN HANG AGRIBANK CHI NHANH HN").
    // Never check `candidate.includes(normHint)` so vague hints like "BANK" or "NH" cannot match.
    if (normHint === candidate || (candidate.length >= 4 && normHint.includes(candidate))) {
      return true
    }
  }
  return false
}

/**
 * Deterministic validity cross-checker combining DOSafe document authenticity
 * (`PASS` / `REVIEW` / `REJECT`) with exact BigInt VND amount matching,
 * Vietnam (+07:00) calendar-date sanity, receiving bank / last-4 consistency,
 * and `GV...` reference code consistency.
 */
export function evaluateReceiptValidity(input: EvaluateReceiptValidityInput): ReceiptValidityReport {
  const nowMs = input.nowMs ?? Date.now()
  const checks: ReceiptValidityCheckItem[] = []
  let hasUnverifiedRequestedCheck = false
  let hasVerifiedRequestedCheck = false
  const dosafe = input.serviceStatus === "ok" ? input.dosafe : null

  // 1. DOSafe document authenticity verdict
  if (!dosafe) {
    const detailVi =
      input.serviceStatus === "rate_limited"
        ? "Hệ thống DOSafe đang tạm quá tải. Vui lòng thử lại sau ít phút hoặc tự đối chiếu chứng từ gốc."
        : input.serviceStatus === "timeout"
          ? "Hệ thống DOSafe phản hồi quá thời gian chờ. Vui lòng thử lại sau ít phút hoặc tự đối chiếu trực tiếp với sao kê ngân hàng gốc."
          : input.serviceStatus === "skipped"
            ? "Ảnh chưa đạt điều kiện định dạng hoặc dung lượng (JPEG/PNG/WebP tối đa 10 MB) để gửi kiểm tra DOSafe."
            : "Dịch vụ kiểm tra xác thực chứng từ DOSafe tạm thời chưa sẵn sàng. Vui lòng tự đối chiếu trực tiếp với sao kê ngân hàng gốc."

    checks.push({
      key: "authenticity",
      labelVi: "Xác thực ảnh chứng từ (DOSafe)",
      status: "unknown",
      detailVi,
    })

    return {
      serviceStatus: input.serviceStatus,
      overallStatus: "unavailable",
      tone: "neutral",
      badgeLabelVi:
        input.serviceStatus === "rate_limited"
          ? "DOSafe tạm quá tải"
          : input.serviceStatus === "timeout"
            ? "DOSafe phản hồi quá thời gian"
            : input.serviceStatus === "skipped"
              ? "Chưa gửi kiểm tra DOSafe"
              : "DOSafe tạm gián đoạn",
      headlineVi: "Chưa thể xác thực tự động bằng DOSafe lúc này",
      summaryVi: detailVi,
      checks,
      dosafe: null,
      disclaimerVi: DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
    }
  }

  if (dosafe.verdict === "PASS") {
    checks.push({
      key: "authenticity",
      labelVi: "Xác thực ảnh chứng từ (DOSafe)",
      status: "pass",
      detailVi: "Chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh chứng từ.",
    })
  } else if (dosafe.verdict === "REVIEW") {
    checks.push({
      key: "authenticity",
      labelVi: "Xác thực ảnh chứng từ (DOSafe)",
      status: "warn",
      detailVi:
        dosafe.tamperRegions.length > 0
          ? `Phát hiện ${dosafe.tamperRegions.length} vùng cần kiểm tra kỹ hơn. Nên đối chiếu với bản sao kê gốc từ ngân hàng.`
          : "Hệ thống ghi nhận dấu hiệu chưa chắc chắn; người tổ chức và đội tài chính nên kiểm tra kỹ lại bản gốc.",
    })
  } else {
    checks.push({
      key: "authenticity",
      labelVi: "Xác thực ảnh chứng từ (DOSafe)",
      status: "fail",
      detailVi:
        dosafe.tamperRegions.length > 0
          ? `Cảnh báo nghi vấn chỉnh sửa tại ${dosafe.tamperRegions.length} vùng trên ảnh chứng từ. Cần đối chiếu trực tiếp sao kê gốc từ ngân hàng.`
          : "Cảnh báo nghi vấn chỉnh sửa hoặc làm giả chứng từ. Không sử dụng ảnh này làm căn cứ duy nhất — cần đối chiếu sao kê gốc.",
    })
  }

  // 2. Amount consistency (exact BigInt VND math)
  const expectedAmount = parsePositiveVndBigInt(input.expectedAmountVnd)
  const extractedAmount = parsePositiveVndBigInt(dosafe.extractedHints.amountVnd)
  if (expectedAmount !== null && extractedAmount !== null) {
    const diff = extractedAmount - expectedAmount
    const absDiff = diff < 0n ? -diff : diff
    if (absDiff === 0n) {
      hasVerifiedRequestedCheck = true
      checks.push({
        key: "amount",
        labelVi: "Đối chiếu số tiền VNĐ",
        status: "pass",
        detailVi: `Số tiền trích xuất từ chứng từ (${formatVndBigInt(extractedAmount)}) khớp chính xác 100% với số tiền dự kiến.`,
      })
    } else if (absDiff <= RECEIPT_MINOR_DIFF_ABS_VND) {
      const dir = diff > 0n ? "cao hơn" : "thấp hơn"
      checks.push({
        key: "amount",
        labelVi: "Đối chiếu số tiền VNĐ",
        status: "warn",
        detailVi: `Số tiền trên chứng từ (${formatVndBigInt(extractedAmount)}) ${dir} số tiền dự kiến (${formatVndBigInt(expectedAmount)}) là ${formatVndBigInt(absDiff)} (chênh lệch nhỏ ≤ 50.000 ₫).`,
      })
    } else {
      const dir = diff > 0n ? "cao hơn" : "thấp hơn"
      checks.push({
        key: "amount",
        labelVi: "Đối chiếu số tiền VNĐ",
        status: "fail",
        detailVi: `Số tiền trên chứng từ (${formatVndBigInt(extractedAmount)}) ${dir} số tiền dự kiến (${formatVndBigInt(expectedAmount)}) là ${formatVndBigInt(absDiff)}. Vui lòng kiểm tra lại đúng chứng từ.`,
      })
    }
  } else if (expectedAmount !== null) {
    hasUnverifiedRequestedCheck = true
    checks.push({
      key: "amount",
      labelVi: "Đối chiếu số tiền VNĐ",
      status: "unknown",
      detailVi: `Chưa trích xuất rõ số tiền VNĐ từ ảnh để tự động so khớp với ${formatVndBigInt(expectedAmount)}.`,
    })
  } else if (extractedAmount !== null) {
    checks.push({
      key: "amount",
      labelVi: "Số tiền trên chứng từ",
      status: "unknown",
      detailVi: `Đọc được số tiền ${formatVndBigInt(extractedAmount)} trên chứng từ (chưa nhập số tiền đối chiếu).`,
    })
  }

  // 3. Date sanity & window consistency (Vietnam +07:00)
  const expectedDateVn = parseReceiptDateToVietnamYmd(input.expectedDateIso)
  const extractedDateVn = dosafe.extractedHints.dateVn
  const todayVn = nowToVietnamYmd(nowMs)

  if (extractedDateVn) {
    const daysFromToday = ymdToDayNumber(extractedDateVn) - ymdToDayNumber(todayVn)
    if (daysFromToday > 1) {
      checks.push({
        key: "date",
        labelVi: "Kiểm tra ngày chứng từ",
        status: "fail",
        detailVi: `Ngày trên chứng từ (${formatYmdVi(extractedDateVn)}) nằm trong tương lai so với ngày hiện tại (${formatYmdVi(todayVn)}).`,
      })
    } else if (expectedDateVn) {
      const diffDays = ymdToDayNumber(extractedDateVn) - ymdToDayNumber(expectedDateVn)
      const absDiff = Math.abs(diffDays)
      if (diffDays === 0) {
        hasVerifiedRequestedCheck = true
        checks.push({
          key: "date",
          labelVi: "Đối chiếu ngày giao dịch",
          status: "pass",
          detailVi: `Ngày trên chứng từ (${formatYmdVi(extractedDateVn)}) trùng khớp cùng ngày giao dịch.`,
        })
      } else if (absDiff <= RECEIPT_DATE_WINDOW_DAYS) {
        hasVerifiedRequestedCheck = true
        checks.push({
          key: "date",
          labelVi: "Đối chiếu ngày giao dịch",
          status: "pass",
          detailVi: `Ngày trên chứng từ (${formatYmdVi(extractedDateVn)}) cách ngày giao dịch (${formatYmdVi(expectedDateVn)}) ${absDiff} ngày (trong phạm vi ±${RECEIPT_DATE_WINDOW_DAYS} ngày).`,
        })
      } else {
        checks.push({
          key: "date",
          labelVi: "Đối chiếu ngày giao dịch",
          status: "fail",
          detailVi: `Ngày trên chứng từ (${formatYmdVi(extractedDateVn)}) lệch ${absDiff} ngày so với ngày giao dịch (${formatYmdVi(expectedDateVn)}), vượt ngưỡng ±${RECEIPT_DATE_WINDOW_DAYS} ngày.`,
        })
      }
    } else {
      checks.push({
        key: "date",
        labelVi: "Kiểm tra ngày chứng từ",
        status: "pass",
        detailVi: `Ngày trên chứng từ (${formatYmdVi(extractedDateVn)}) hợp lệ về mốc thời gian.`,
      })
    }
  } else if (expectedDateVn) {
    hasUnverifiedRequestedCheck = true
    checks.push({
      key: "date",
      labelVi: "Đối chiếu ngày giao dịch",
      status: "unknown",
      detailVi: `Chưa đọc được ngày lập chứng từ để so khớp với ngày ${formatYmdVi(expectedDateVn)}.`,
    })
  }

  // 4. Receiving bank / account last-4 consistency (NEVER echo full account number)
  const expectedLast4 = extractLast4Digits(input.expectedAccountNumber)
  const hasExpectedBank = Boolean(input.expectedBankBin || input.expectedBankName || expectedLast4)
  if (hasExpectedBank) {
    const extractedLast4 = dosafe.extractedHints.accountLast4
    const extractedBank = dosafe.extractedHints.bankHint
    if (expectedLast4) {
      if (extractedLast4) {
        if (expectedLast4 === extractedLast4) {
          hasVerifiedRequestedCheck = true
          checks.push({
            key: "bank_account",
            labelVi: "Đối chiếu tài khoản nhận",
            status: "pass",
            detailVi: `4 số cuối tài khoản trên chứng từ khớp với tài khoản đã chọn (****${expectedLast4}).`,
          })
        } else {
          checks.push({
            key: "bank_account",
            labelVi: "Đối chiếu tài khoản nhận",
            status: "fail",
            detailVi: `4 số cuối tài khoản đọc được (****${extractedLast4}) không khớp với tài khoản đã chọn (****${expectedLast4}).`,
          })
        }
      } else {
        // Account number was requested but DOSafe could not extract last-4 digits:
        // NEVER mark pass via bank-name match alone (fail-closed to needs_review).
        hasUnverifiedRequestedCheck = true
        if (extractedBank && (input.expectedBankBin || input.expectedBankName)) {
          if (bankHintMatchesExpected(extractedBank, input.expectedBankBin, input.expectedBankName)) {
            checks.push({
              key: "bank_account",
              labelVi: "Đối chiếu tài khoản nhận",
              status: "unknown",
              detailVi: `Tên ngân hàng (${extractedBank}) khớp, nhưng chưa trích xuất được 4 số cuối tài khoản (****${expectedLast4}) để đối chiếu tự động.`,
            })
          } else {
            checks.push({
              key: "bank_account",
              labelVi: "Đối chiếu tài khoản nhận",
              status: "warn",
              detailVi: `Chưa trích xuất được 4 số cuối tài khoản (****${expectedLast4}) và tên ngân hàng đọc được (${extractedBank}) khác với tài khoản đã chọn.`,
            })
          }
        } else {
          checks.push({
            key: "bank_account",
            labelVi: "Đối chiếu tài khoản nhận",
            status: "unknown",
            detailVi: `Chưa trích xuất được 4 số cuối tài khoản từ ảnh để so khớp với tài khoản đã chọn (****${expectedLast4}).`,
          })
        }
      }
    } else if (extractedBank && (input.expectedBankBin || input.expectedBankName)) {
      if (bankHintMatchesExpected(extractedBank, input.expectedBankBin, input.expectedBankName)) {
        hasVerifiedRequestedCheck = true
        checks.push({
          key: "bank_account",
          labelVi: "Đối chiếu ngân hàng",
          status: "pass",
          detailVi: `Tên ngân hàng trên chứng từ (${extractedBank}) khớp với tài khoản đã chọn.`,
        })
      } else {
        checks.push({
          key: "bank_account",
          labelVi: "Đối chiếu ngân hàng",
          status: "warn",
          detailVi: `Ngân hàng đọc được trên chứng từ (${extractedBank}) khác với ngân hàng của tài khoản đã chọn; hãy kiểm tra xem đây có phải ngân hàng người chuyển tiền hay không.`,
        })
      }
    } else {
      hasUnverifiedRequestedCheck = true
      checks.push({
        key: "bank_account",
        labelVi: "Đối chiếu tài khoản nhận",
        status: "unknown",
        detailVi: "Chưa trích xuất được tên ngân hàng từ ảnh để so khớp tự động.",
      })
    }
  }

  // 5. Reference code (`GV...` / `XM...`) consistency
  const expectedRef = input.expectedReferenceCode?.trim().toUpperCase() || ""
  if (expectedRef) {
    const extractedRefs = dosafe.extractedHints.referenceCodes
    if (extractedRefs.length === 0) {
      hasUnverifiedRequestedCheck = true
      checks.push({
        key: "reference_code",
        labelVi: "Đối chiếu mã tham chiếu",
        status: "unknown",
        detailVi: `Chưa đọc được mã tham chiếu trên ảnh để so khớp tự động với mã ${expectedRef}.`,
      })
    } else {
      const matched = extractedRefs.some((code) => referenceCodeMatches(code, expectedRef))
      if (matched) {
        hasVerifiedRequestedCheck = true
        checks.push({
          key: "reference_code",
          labelVi: "Đối chiếu mã tham chiếu",
          status: "pass",
          detailVi: `Tìm thấy mã tham chiếu ${expectedRef} khớp trên nội dung chứng từ.`,
        })
      } else {
        checks.push({
          key: "reference_code",
          labelVi: "Đối chiếu mã tham chiếu",
          status: "fail",
          detailVi: `Mã tham chiếu đọc được (${extractedRefs.join(", ")}) không khớp với mã kỳ vọng (${expectedRef}).`,
        })
      }
    }
  }

  const hasFail = checks.some((c) => c.status === "fail")
  const hasWarn = checks.some((c) => c.status === "warn")

  const safeReasoningVi = scrubDosafeDocForgeryText(dosafe.reasoningVi, MAX_REASONING_VI_CHARS) || null
  const normalizedDosafe: DosafeDocForgeryResult =
    safeReasoningVi === dosafe.reasoningVi ? dosafe : { ...dosafe, reasoningVi: safeReasoningVi }

  let overallStatus: ReceiptValidityStatus
  let tone: ReceiptValidityTone
  let badgeLabelVi: string
  let headlineVi: string
  let summaryVi: string

  if (dosafe.verdict === "REJECT") {
    overallStatus = "warning"
    tone = "danger"
    badgeLabelVi = "Cảnh báo nghi vấn chỉnh sửa"
    headlineVi = "Cảnh báo: DOSafe phát hiện dấu hiệu nghi vấn chỉnh sửa trên chứng từ"
    summaryVi =
      safeReasoningVi ||
      "Chứng từ có dấu hiệu bất thường về tính toàn vẹn ảnh. Vui lòng đối chiếu trực tiếp với sao kê ngân hàng gốc trước khi ghi nhận."
  } else if (hasFail) {
    overallStatus = "warning"
    tone = "danger"
    badgeLabelVi = "Phát hiện điểm không khớp"
    headlineVi = "Phát hiện thông tin không khớp giữa chứng từ và dữ liệu đối chiếu"
    summaryVi =
      "Ảnh chứng từ chưa bị đánh dấu chỉnh sửa nhưng có thông tin số tiền, ngày, tài khoản hoặc mã tham chiếu không khớp. Vui lòng kiểm tra lại."
  } else if (dosafe.verdict === "REVIEW" || hasWarn || hasUnverifiedRequestedCheck) {
    overallStatus = "needs_review"
    tone = "warning"
    badgeLabelVi = "Cần kiểm tra kỹ"
    headlineVi = hasUnverifiedRequestedCheck
      ? "Chưa đủ dữ liệu trích xuất để tự động đối chiếu toàn bộ tiêu chí"
      : "Cần kiểm tra kỹ chứng từ trước khi xác nhận"
    summaryVi = hasUnverifiedRequestedCheck
      ? "Ảnh chứng từ chưa bị đánh dấu chỉnh sửa, nhưng hệ thống chưa trích xuất đủ thông tin (số tiền, ngày, tài khoản hoặc mã tham chiếu) để đối chiếu tự động. Vui lòng kiểm tra kỹ bản gốc trước khi xác nhận."
      : safeReasoningVi ||
        "DOSafe hoặc bước đối chiếu ghi nhận điểm cần rà soát thủ công. Vui lòng kiểm tra kỹ bản gốc trước khi công khai."
  } else {
    overallStatus = "verified"
    tone = "brand"
    badgeLabelVi = "Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa"
    headlineVi = "Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa"
    summaryVi =
      safeReasoningVi ||
      (hasVerifiedRequestedCheck
        ? "DOSafe không phát hiện dấu hiệu chỉnh sửa bất thường trên ảnh chứng từ và các tiêu chí đối chiếu đều nhất quán."
        : "DOSafe không phát hiện dấu hiệu chỉnh sửa bất thường trên ảnh chứng từ.")
  }

  return {
    serviceStatus: "ok",
    overallStatus,
    tone,
    badgeLabelVi,
    headlineVi,
    summaryVi,
    checks,
    dosafe: normalizedDosafe,
    disclaimerVi: DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
  }
}
