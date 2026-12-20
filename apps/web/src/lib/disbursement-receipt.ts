/**
 * Pure client-safe disbursement receipt reconciliation & Decree 13 PII risk
 * domain types, Zod v4 schemas, exact BigInt amount matching, and Vietnam
 * (+07:00) calendar-date reconciliation (Give v31A Phase 1, DOS/Give#639).
 *
 * STRICT INVARIANT:
 * - Zero `server-only`, `src/server/*`, `@/lib/supabase`, or `ai` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - All VND calculations use exact `BigInt` integer math (never floats).
 * - `DetectedPiiRiskItem` NEVER carries raw PII strings.
 */

import { z } from "zod"

import { parsePreflightVndBigInt } from "@/lib/campaign-preflight"
import { ReceiptValidityReportSchema } from "@/lib/dosafe-doc-forgery"

/** Matches `MAX_EVIDENCE_BYTES` (4 MB) to stay safely under Vercel's 4.5 MB body cap. */
export const DISBURSEMENT_AI_MAX_BYTES = 4 * 1024 * 1024

export const DISBURSEMENT_AI_ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"] as const
export type DisbursementAiMimeType = (typeof DISBURSEMENT_AI_ALLOWED_MIMES)[number]

/** Non-refund disbursement categories matching `DISBURSEMENT_CATEGORIES` in `@/lib/statement`. */
export const DISBURSEMENT_AI_NON_REFUND_CATEGORIES = [
  "beneficiary",
  "goods",
  "services",
  "logistics",
  "bank_fee",
  "other",
] as const
export type DisbursementAiSuggestedCategory = (typeof DISBURSEMENT_AI_NON_REFUND_CATEGORIES)[number]

/** Evidence kinds matching `EVIDENCE_KINDS` in `@/lib/statement`. */
export const DISBURSEMENT_AI_EVIDENCE_KINDS = ["invoice", "receipt", "photo"] as const
export type DisbursementAiEvidenceKind = (typeof DISBURSEMENT_AI_EVIDENCE_KINDS)[number]

export const PII_RISK_KINDS = [
  "cccd_cmnd",
  "phone",
  "bank_account",
  "personal_address",
  "email",
  "qr_code",
  "medical_record",
] as const
export type PiiRiskKind = (typeof PII_RISK_KINDS)[number]
export const PiiRiskKindSchema = z.enum(PII_RISK_KINDS)

export const PII_RISK_LABELS_VI: Readonly<Record<PiiRiskKind, string>> = {
  cccd_cmnd: "Số CCCD / CMND hoặc giấy tờ tùy thân",
  phone: "Số điện thoại cá nhân",
  bank_account: "Số tài khoản ngân hàng cá nhân",
  personal_address: "Địa chỉ nhà riêng",
  email: "Địa chỉ email cá nhân",
  qr_code: "Mã QR chứa thông tin tài khoản / định danh",
  medical_record: "Thông tin hồ sơ bệnh án / mã bệnh nhân",
}

export const PII_RISK_SEVERITIES = ["high", "medium"] as const
export type PiiRiskSeverity = (typeof PII_RISK_SEVERITIES)[number]

export const RECONCILIATION_STATUSES = ["exact_match", "minor_diff", "mismatch", "missing_amount"] as const
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number]

export const DATE_RECONCILIATION_STATUSES = ["same_day", "within_window", "date_mismatch", "missing_date"] as const
export type DateReconciliationStatus = (typeof DATE_RECONCILIATION_STATUSES)[number]

export const DISBURSEMENT_AI_CONFIDENCE_LEVELS = ["high", "medium", "low"] as const
export type DisbursementAiConfidence = (typeof DISBURSEMENT_AI_CONFIDENCE_LEVELS)[number]

export const DISBURSEMENT_AI_ERROR_CODES = [
  "FORBIDDEN_ORIGIN",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "RETURNED_TRANSACTION",
  "INVALID_INPUT",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "AI_UNAVAILABLE",
  "SCAN_FAILED",
  "INTERNAL_ERROR",
] as const
export type DisbursementAiErrorCode = (typeof DISBURSEMENT_AI_ERROR_CODES)[number]

/** Maximum absolute VND difference tolerated as `minor_diff` (e.g., bank transfer fee / rounding). */
export const DISBURSEMENT_AI_MINOR_DIFF_ABS_VND = 50_000n

/** Maximum Vietnam calendar-day delta tolerated as `within_window`. */
export const DISBURSEMENT_AI_DATE_WINDOW_DAYS = 7

/** Minimum normalized width or height kept by `clampNormalizedBox`. */
export const DISBURSEMENT_AI_MIN_BOX_SIZE = 0.005

export const DISBURSEMENT_AI_DISCLAIMER_VI =
  "Kết quả đọc chứng từ và cảnh báo dữ liệu cá nhân từ AI chỉ mang tính chất hỗ trợ tham khảo, KHÔNG thay thế việc kiểm tra trực tiếp của người tổ chức. Trước khi đăng tải công khai, bạn cần tự đối chiếu số tiền, ngày chi, nội dung giải trình và che kín toàn bộ thông tin cá nhân theo Nghị định 13/2023/NĐ-CP."

/** Normalized [0, 1] bounding box inside an image. */
export const NormalizedBBoxSchema = z
  .object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    width: z.number().finite().gt(0).max(1),
    height: z.number().finite().gt(0).max(1),
  })
  .refine((box) => box.x + box.width <= 1 && box.y + box.height <= 1, {
    message: "Normalized bounding box must fit inside [0, 1].",
  })

export type NormalizedBBox = z.infer<typeof NormalizedBBoxSchema>

/**
 * Unredacted Decree 13 personal-data warning on a receipt image.
 * INVARIANT: Never includes raw extracted PII strings.
 */
export const DetectedPiiRiskItemSchema = z.object({
  id: z.string().min(1).max(64),
  kind: PiiRiskKindSchema,
  severity: z.enum(PII_RISK_SEVERITIES),
  labelVi: z.string().min(1).max(160),
  adviceVi: z.string().min(1).max(320),
  approxBox: NormalizedBBoxSchema.nullable(),
})

export type DetectedPiiRiskItem = z.infer<typeof DetectedPiiRiskItemSchema>

export const AmountReconciliationResultSchema = z.object({
  status: z.enum(RECONCILIATION_STATUSES),
  txAmountVnd: z.string().nullable(),
  receiptAmountVnd: z.string().nullable(),
  /** Signed difference `receiptAmountVnd - txAmountVnd` as canonical integer string, or null. */
  diffVnd: z.string().nullable(),
  /** Absolute difference `|receiptAmountVnd - txAmountVnd|` as canonical integer string, or null. */
  absDiffVnd: z.string().nullable(),
  summaryVi: z.string(),
})

export type AmountReconciliationResult = z.infer<typeof AmountReconciliationResultSchema>

export const DateReconciliationResultSchema = z.object({
  status: z.enum(DATE_RECONCILIATION_STATUSES),
  /** Vietnam (+07:00) calendar date of the bank transaction (`YYYY-MM-DD`), or null. */
  txDateVn: z.string().nullable(),
  /** Vietnam (+07:00) calendar date extracted from the receipt (`YYYY-MM-DD`), or null. */
  receiptDateVn: z.string().nullable(),
  /** Signed calendar-day difference (`receiptDateVn - txDateVn`), or null. */
  diffDays: z.number().int().nullable(),
  summaryVi: z.string(),
})

export type DateReconciliationResult = z.infer<typeof DateReconciliationResultSchema>

export const DisbursementAiCheckResponseSchema = z.object({
  ok: z.literal(true),
  reconciliation: AmountReconciliationResultSchema,
  dateReconciliation: DateReconciliationResultSchema,
  piiRisks: z.array(DetectedPiiRiskItemSchema),
  suggestedCategory: z.enum(DISBURSEMENT_AI_NON_REFUND_CATEGORIES).nullable(),
  suggestedEvidenceKind: z.enum(DISBURSEMENT_AI_EVIDENCE_KINDS).nullable(),
  suggestedMilestoneId: z.uuid().nullable(),
  suggestedPurposeVi: z.string().nullable(),
  suggestedRecipientVi: z.string().nullable(),
  summaryVi: z.string(),
  confidence: z.enum(DISBURSEMENT_AI_CONFIDENCE_LEVELS),
  disclaimerVi: z.string(),
  checkedAt: z.string(),
  /** Optional DOSafe document-forgery & validity screening report (DOS/Give#985). */
  forgeryCheck: ReceiptValidityReportSchema.optional(),
})

export type DisbursementAiCheckResponse = z.infer<typeof DisbursementAiCheckResponseSchema>

export interface DisbursementAiCheckErrorResponse {
  ok: false
  code: DisbursementAiErrorCode
  error: string
  retryAfterSeconds?: number
}

export type DisbursementAiCheckApiResponse = DisbursementAiCheckResponse | DisbursementAiCheckErrorResponse

export interface ReceiptReconciliationInput {
  txAmountVnd: string | number | bigint | null | undefined
  /** Currency/asset code of the outgoing bank transaction (defaults to `"VND"`). */
  txAsset?: string | null
  txBookedAt: string | null | undefined
  receiptAmountVnd: string | number | bigint | null | undefined
  receiptDateIso: string | null | undefined
}

export interface ReceiptReconciliationOutput {
  reconciliation: AmountReconciliationResult
  dateReconciliation: DateReconciliationResult
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const MS_PER_DAY = 24 * 60 * 60 * 1000
const MIN_VALID_YEAR = 2000
const MAX_VALID_YEAR = 2100
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/
const ISO_OFFSET_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|([+-])(\d{2})(?::?(\d{2}))?)$/

function parseVndAmount(value: string | number | bigint | null | undefined): bigint | null {
  if (typeof value === "bigint") {
    return value >= 0n ? value : null
  }
  return parsePreflightVndBigInt(value)
}

function formatVndBigInt(amount: bigint): string {
  const negative = amount < 0n
  const digits = (negative ? -amount : amount).toString()
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return negative ? `−${grouped} ₫` : `${grouped} ₫`
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function validateCalendarYmd(year: number, month: number, day: number): string | null {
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
 * Extracts a validated Vietnam (`+07:00`) calendar date (`YYYY-MM-DD`) strictly
 * from an ISO-8601 / PostgreSQL `timestamptz` timestamp or calendar date string.
 * Rejects impossible calendar dates (e.g. `2026-02-30`), ambiguous slash dates
 * (`10/12/2026`), invalid offsets, and out-of-range years cleanly by returning `null`.
 */
export function toVietnamCalendarDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const dateOnly = DATE_ONLY_RE.exec(trimmed)
  if (dateOnly) {
    return validateCalendarYmd(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]))
  }

  // Wall-clock timestamp without timezone designator: interpret in Vietnam local time (+07:00).
  const localMatch = LOCAL_DATETIME_RE.exec(trimmed)
  if (localMatch) {
    const validDate = validateCalendarYmd(Number(localMatch[1]), Number(localMatch[2]), Number(localMatch[3]))
    if (!validDate) return null
    const hour = Number(localMatch[4])
    const minute = Number(localMatch[5])
    const second = localMatch[6] ? Number(localMatch[6]) : 0
    if (hour > 23 || minute > 59 || second > 59) return null
    return validDate
  }

  // Strict ISO-8601 / PostgreSQL timestamptz with explicit `Z`/`z` or `[+-]HH(:?MM)?` offset.
  const offsetMatch = ISO_OFFSET_DATETIME_RE.exec(trimmed)
  if (!offsetMatch) return null

  const year = Number(offsetMatch[1])
  const month = Number(offsetMatch[2])
  const day = Number(offsetMatch[3])
  if (!validateCalendarYmd(year, month, day)) return null

  const hour = Number(offsetMatch[4])
  const minute = Number(offsetMatch[5])
  const second = offsetMatch[6] ? Number(offsetMatch[6]) : 0
  if (hour > 23 || minute > 59 || second > 59) return null

  const fracMs = offsetMatch[7] ? Number(offsetMatch[7].slice(0, 3).padEnd(3, "0")) : 0

  let offsetMinutes = 0
  const tzToken = offsetMatch[8]
  if (tzToken !== "Z" && tzToken !== "z") {
    const sign = offsetMatch[9] === "+" ? 1 : -1
    const offsetH = Number(offsetMatch[10])
    const offsetM = offsetMatch[11] ? Number(offsetMatch[11]) : 0
    if (offsetH > 23 || offsetM > 59) return null
    offsetMinutes = sign * (offsetH * 60 + offsetM)
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, fracMs) - offsetMinutes * 60 * 1000
  const vnDate = new Date(utcMs + VIETNAM_OFFSET_MS)
  return validateCalendarYmd(vnDate.getUTCFullYear(), vnDate.getUTCMonth() + 1, vnDate.getUTCDate())
}

function ymdToUtcDayNumber(ymd: string): number {
  const match = DATE_ONLY_RE.exec(ymd)!
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY)
}

function formatYmdVi(ymd: string): string {
  const match = DATE_ONLY_RE.exec(ymd)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ymd
}

/**
 * Clamps an arbitrary candidate bounding box strictly to `[0, 1]` and drops
 * invalid, non-finite, out-of-bounds, or tiny boxes (`< minSize`, default `0.005`).
 * Guarantees `x >= 0`, `y >= 0`, `width >= minSize`, `height >= minSize`,
 * `x + width <= 1`, and `y + height <= 1`.
 */
export function clampNormalizedBox(
  box: Partial<NormalizedBBox> | null | undefined,
  minSize = DISBURSEMENT_AI_MIN_BOX_SIZE
): NormalizedBBox | null {
  if (!box || typeof box !== "object") return null
  const { x, y, width, height } = box
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null
  }

  const effectiveMinSize = Number.isFinite(minSize) && minSize > 0 ? minSize : DISBURSEMENT_AI_MIN_BOX_SIZE

  const x1 = Math.max(0, Math.min(1, x))
  const y1 = Math.max(0, Math.min(1, y))
  const x2 = Math.max(0, Math.min(1, x + width))
  const y2 = Math.max(0, Math.min(1, y + height))

  let clampedWidth = x >= 0 && x + width <= 1 ? width : x2 - x1
  let clampedHeight = y >= 0 && y + height <= 1 ? height : y2 - y1

  if (x1 + clampedWidth > 1) {
    clampedWidth = Math.max(0, 1 - x1)
  }
  if (y1 + clampedHeight > 1) {
    clampedHeight = Math.max(0, 1 - y1)
  }

  if (clampedWidth < effectiveMinSize || clampedHeight < effectiveMinSize) {
    return null
  }

  return {
    x: x1,
    y: y1,
    width: clampedWidth,
    height: clampedHeight,
  }
}

/**
 * Pure deterministic reconciliation of a receipt's extracted amount and date
 * against the authoritative outgoing bank transaction in Give.
 *
 * Amount rules (100% exact `BigInt` math):
 * - `absDiff === 0n` -> `"exact_match"`
 * - `absDiff > 0n` and (`absDiff <= 50_000n` or `absDiff * 100n <= txVnd`) -> `"minor_diff"`
 * - Otherwise -> `"mismatch"`
 * - Missing or unreadable positive VND amount -> `"missing_amount"`
 *
 * Date rules (Vietnam `+07:00` calendar dates `YYYY-MM-DD`):
 * - `diffDays === 0` -> `"same_day"`
 * - `1 <= |diffDays| <= 7` -> `"within_window"`
 * - `|diffDays| > 7` -> `"date_mismatch"`
 * - Missing or invalid date -> `"missing_date"`
 */
export function reconcileReceiptWithTransaction(input: ReceiptReconciliationInput): ReceiptReconciliationOutput {
  const normalizedAsset = (input.txAsset ?? "VND").trim().toUpperCase()
  const txVnd = parseVndAmount(input.txAmountVnd)
  const receiptVnd = parseVndAmount(input.receiptAmountVnd)
  const validReceiptVndStr = receiptVnd !== null && receiptVnd > 0n ? receiptVnd.toString() : null

  let reconciliation: AmountReconciliationResult
  if (normalizedAsset !== "VND") {
    reconciliation = {
      status: "missing_amount",
      txAmountVnd: null,
      receiptAmountVnd: validReceiptVndStr,
      diffVnd: null,
      absDiffVnd: null,
      summaryVi: `Giao dịch ngân hàng sử dụng đơn vị ${normalizedAsset || "khác VND"}, nên hệ thống bỏ qua bước tự động đối chiếu số tiền VNĐ. Vui lòng tự kiểm tra số tiền trên chứng từ.`,
    }
  } else if (txVnd === null || txVnd <= 0n) {
    reconciliation = {
      status: "missing_amount",
      txAmountVnd: null,
      receiptAmountVnd: validReceiptVndStr,
      diffVnd: null,
      absDiffVnd: null,
      summaryVi:
        "Số tiền giao dịch ngân hàng không hợp lệ để đối chiếu tự động. Vui lòng tự kiểm tra trực tiếp trên sao kê và chứng từ.",
    }
  } else if (receiptVnd === null || receiptVnd <= 0n) {
    reconciliation = {
      status: "missing_amount",
      txAmountVnd: txVnd.toString(),
      receiptAmountVnd: null,
      diffVnd: null,
      absDiffVnd: null,
      summaryVi:
        "Không đọc được rõ tổng số tiền VNĐ trên chứng từ để đối chiếu với giao dịch ngân hàng. Vui lòng tự kiểm tra lại số tiền trên ảnh.",
    }
  } else {
    const diff = receiptVnd - txVnd
    const absDiff = diff < 0n ? -diff : diff

    if (absDiff === 0n) {
      reconciliation = {
        status: "exact_match",
        txAmountVnd: txVnd.toString(),
        receiptAmountVnd: receiptVnd.toString(),
        diffVnd: "0",
        absDiffVnd: "0",
        summaryVi: `Số tiền trên chứng từ (${formatVndBigInt(receiptVnd)}) khớp chính xác 100% với giao dịch ngân hàng.`,
      }
    } else if (absDiff <= DISBURSEMENT_AI_MINOR_DIFF_ABS_VND || absDiff * 100n <= txVnd) {
      const directionVi = diff > 0n ? "cao hơn" : "thấp hơn"
      reconciliation = {
        status: "minor_diff",
        txAmountVnd: txVnd.toString(),
        receiptAmountVnd: receiptVnd.toString(),
        diffVnd: diff.toString(),
        absDiffVnd: absDiff.toString(),
        summaryVi: `Số tiền trên chứng từ (${formatVndBigInt(receiptVnd)}) ${directionVi} giao dịch ngân hàng ${formatVndBigInt(absDiff)} (trong ngưỡng chênh lệch nhỏ ≤ 50.000 ₫ hoặc ≤ 1%). Hãy ghi rõ lý do nếu có phí chuyển khoản hoặc làm tròn.`,
      }
    } else {
      const directionVi = diff > 0n ? "cao hơn" : "thấp hơn"
      reconciliation = {
        status: "mismatch",
        txAmountVnd: txVnd.toString(),
        receiptAmountVnd: receiptVnd.toString(),
        diffVnd: diff.toString(),
        absDiffVnd: absDiff.toString(),
        summaryVi: `Cảnh báo lệch số tiền: chứng từ ghi ${formatVndBigInt(receiptVnd)}, ${directionVi} giao dịch ngân hàng (${formatVndBigInt(txVnd)}) là ${formatVndBigInt(absDiff)}. Vui lòng kiểm tra xem bạn có tải đúng hóa đơn của khoản chi này không.`,
      }
    }
  }

  const txDateVn = toVietnamCalendarDate(input.txBookedAt)
  const receiptDateVn = toVietnamCalendarDate(input.receiptDateIso)

  let dateReconciliation: DateReconciliationResult
  if (!txDateVn || !receiptDateVn) {
    dateReconciliation = {
      status: "missing_date",
      txDateVn,
      receiptDateVn,
      diffDays: null,
      summaryVi: "Không xác định rõ ngày lập chứng từ để đối chiếu với ngày giao dịch ngân hàng.",
    }
  } else {
    const diffDays = ymdToUtcDayNumber(receiptDateVn) - ymdToUtcDayNumber(txDateVn)
    const absDiffDays = Math.abs(diffDays)

    if (diffDays === 0) {
      dateReconciliation = {
        status: "same_day",
        txDateVn,
        receiptDateVn,
        diffDays: 0,
        summaryVi: `Ngày trên chứng từ (${formatYmdVi(receiptDateVn)}) trùng khớp cùng ngày giao dịch ngân hàng (giờ Việt Nam).`,
      }
    } else if (absDiffDays <= DISBURSEMENT_AI_DATE_WINDOW_DAYS) {
      const timingVi =
        diffDays > 0 ? `sau ngày giao dịch ${absDiffDays} ngày` : `trước ngày giao dịch ${absDiffDays} ngày`
      dateReconciliation = {
        status: "within_window",
        txDateVn,
        receiptDateVn,
        diffDays,
        summaryVi: `Ngày trên chứng từ (${formatYmdVi(receiptDateVn)}) cách ngày giao dịch (${formatYmdVi(txDateVn)}) trong phạm vi hợp lý (${timingVi}).`,
      }
    } else {
      const timingVi =
        diffDays > 0 ? `sau ngày giao dịch ${absDiffDays} ngày` : `trước ngày giao dịch ${absDiffDays} ngày`
      dateReconciliation = {
        status: "date_mismatch",
        txDateVn,
        receiptDateVn,
        diffDays,
        summaryVi: `Cảnh báo lệch ngày: chứng từ ghi ngày ${formatYmdVi(receiptDateVn)} (${timingVi}, vượt ngưỡng ±${DISBURSEMENT_AI_DATE_WINDOW_DAYS} ngày so với ngày giao dịch ${formatYmdVi(txDateVn)}). Vui lòng kiểm tra lại đúng chứng từ.`,
      }
    }
  }

  return { reconciliation, dateReconciliation }
}
