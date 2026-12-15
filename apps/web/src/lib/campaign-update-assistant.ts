/**
 * Pure browser-local Decree 13/2023/NĐ-CP PII guard, VND/date/URL-safe
 * auto-masker, 0–100 progress update transparency scorer, shared Zod schemas,
 * and deterministic Vietnamese fallback coach (Give v31C Phase 1, DOS/Give#655).
 *
 * STRICT INVARIANT:
 * - 100% client-safe: zero `server-only`, `src/server/*`, `@/lib/supabase`,
 *   `ai`, or Node.js built-in imports (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - ReDoS-safe: inputs are linearly bounded (`title <= 240`, `body <= 50_000`)
 *   and every pattern avoids nested/overlapping quantifiers.
 * - `UpdatePiiFinding.maskedSamples` NEVER carries raw PII strings.
 */

import { z } from "zod"

import type { CampaignType, CampaignUpdateVisibility } from "./campaigns"

// ---------------------------------------------------------------------------
// Constants & domain enums
// ---------------------------------------------------------------------------

export const UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS = 240
export const UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS = 50_000
export const UPDATE_ASSISTANT_AI_MAX_BODY_CHARS = 12_000
export const UPDATE_ASSISTANT_AI_MAX_BODY_BYTES = 16 * 1024 // 16 KiB

export const UPDATE_TITLE_MIN_CHARS = 5
export const UPDATE_TITLE_RECOMMENDED_CHARS = 8
export const UPDATE_TITLE_MAX_CHARS = 200
export const UPDATE_BODY_MIN_CHARS = 80
export const UPDATE_BODY_RECOMMENDED_CHARS = 200

export const UPDATE_PII_KINDS = [
  "vn_phone",
  "cccd_cmnd",
  "bank_account",
  "off_platform_solicitation",
  "email",
  "beneficiary_sensitive_id",
] as const
export type UpdatePiiKind = (typeof UPDATE_PII_KINDS)[number]

export const UPDATE_PII_SEVERITIES = ["high", "medium"] as const
export type UpdatePiiSeverity = (typeof UPDATE_PII_SEVERITIES)[number]

export const UPDATE_PII_FIELDS = ["title", "body"] as const
export type UpdatePiiField = (typeof UPDATE_PII_FIELDS)[number]

export const UPDATE_CHECK_IDS = [
  "title_clarity",
  "body_substance",
  "concrete_progress",
  "milestone_or_next_step",
  "visibility_and_privacy",
] as const
export type UpdateCheckId = (typeof UPDATE_CHECK_IDS)[number]

export const UPDATE_CHECK_STATUSES = ["pass", "warn", "missing"] as const
export type UpdateCheckStatus = (typeof UPDATE_CHECK_STATUSES)[number]

export const UPDATE_TRANSPARENCY_TIERS = ["ready", "needs_polish", "incomplete"] as const
export type UpdateTransparencyTier = (typeof UPDATE_TRANSPARENCY_TIERS)[number]

export const UPDATE_COACH_TONES = ["neutral", "grateful", "milestone"] as const
export type CampaignUpdateTone = (typeof UPDATE_COACH_TONES)[number]

export const UPDATE_COACH_PROVIDERS = ["dosclaw", "ai-gateway", "deterministic"] as const
export type CampaignUpdateCoachProvider = (typeof UPDATE_COACH_PROVIDERS)[number]

export const CAMPAIGN_UPDATE_AI_ERROR_CODES = [
  "FORBIDDEN_ORIGIN",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CAMPAIGN_LOCKED",
  "INVALID_INPUT",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "AI_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const
export type CampaignUpdateAiErrorCode = (typeof CAMPAIGN_UPDATE_AI_ERROR_CODES)[number]

export const CAMPAIGN_UPDATE_AI_DISCLAIMER_VI =
  "Kết quả rà soát dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP), điểm minh bạch cập nhật và gợi ý biên tập từ AI chỉ mang tính chất hỗ trợ tham khảo, KHÔNG phải tư vấn pháp lý chính thức. Người tổ chức và đồng tổ chức chịu trách nhiệm kiểm tra tính trung thực của thông tin, số liệu và che kín dữ liệu cá nhân trước khi đăng tải."

// ---------------------------------------------------------------------------
// Shared Zod v4 schemas (used identically on server & Phase 2 client)
// ---------------------------------------------------------------------------

export const UpdatePiiFindingSchema = z.object({
  kind: z.enum(UPDATE_PII_KINDS),
  severity: z.enum(UPDATE_PII_SEVERITIES),
  field: z.enum(UPDATE_PII_FIELDS),
  count: z.number().int().min(1),
  maskedSamples: z.array(z.string().min(1).max(64)).max(5),
  labelVi: z.string().min(1).max(160),
  adviceVi: z.string().min(1).max(320),
})
export type UpdatePiiFinding = z.infer<typeof UpdatePiiFindingSchema>

export const UpdateDraftPiiScanResultSchema = z.object({
  findings: z.array(UpdatePiiFindingSchema),
  hasHighSeverityPii: z.boolean(),
  hasOffPlatformSolicitation: z.boolean(),
  totalMatches: z.number().int().min(0),
  redactableMatches: z.number().int().min(0),
})
export type UpdateDraftPiiScanResult = z.infer<typeof UpdateDraftPiiScanResultSchema>

export const UpdateTransparencyCheckItemSchema = z.object({
  id: z.enum(UPDATE_CHECK_IDS),
  labelVi: z.string().min(1).max(160),
  detailVi: z.string().min(1).max(400),
  status: z.enum(UPDATE_CHECK_STATUSES),
  points: z.number().int().min(0).max(25),
  maxPoints: z.number().int().min(1).max(25),
  articleRef: z.string().min(1).max(80).optional(),
})
export type UpdateTransparencyCheckItem = z.infer<typeof UpdateTransparencyCheckItemSchema>

export const CampaignUpdateLocalResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  tier: z.enum(UPDATE_TRANSPARENCY_TIERS),
  checks: z.array(UpdateTransparencyCheckItemSchema).length(5),
  pii: UpdateDraftPiiScanResultSchema,
  visibilityHonestyNudgeVi: z.string().min(1).max(400).nullable(),
  recommendedVisibility: z.enum(["public", "backers"]),
})
export type CampaignUpdateLocalResult = z.infer<typeof CampaignUpdateLocalResultSchema>

export const CampaignUpdateCoachSuggestionsSchema = z.object({
  provider: z.enum(UPDATE_COACH_PROVIDERS),
  model: z.string().min(1).max(120),
  coachSummaryVi: z.string().min(1).max(600),
  polishedTitle: z.string().min(2).max(200).nullable(),
  polishedBody: z.string().min(10).max(6_000).nullable(),
  recommendedVisibility: z.enum(["public", "backers"]),
  topTipsVi: z.array(z.string().min(1).max(240)).max(5),
})
export type CampaignUpdateCoachSuggestions = z.infer<typeof CampaignUpdateCoachSuggestionsSchema>

export const CampaignUpdateAiRequestSchema = z.object({
  campaignId: z.uuid(),
  title: z.string().trim().max(UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS),
  body: z.string().max(UPDATE_ASSISTANT_AI_MAX_BODY_CHARS),
  visibility: z.enum(["public", "backers"]),
  tone: z.enum(UPDATE_COACH_TONES).optional(),
})
export type CampaignUpdateAiRequest = z.infer<typeof CampaignUpdateAiRequestSchema>

export const CampaignUpdateAiResponseSchema = z.object({
  ok: z.literal(true),
  scope: z.literal("content_only"),
  local: CampaignUpdateLocalResultSchema,
  coach: CampaignUpdateCoachSuggestionsSchema,
  disclaimerVi: z.string().min(1).max(600),
  checkedAt: z.string().min(1).max(64),
})
export type CampaignUpdateAiResponse = z.infer<typeof CampaignUpdateAiResponseSchema>

export const CampaignUpdateAiErrorResponseSchema = z.object({
  ok: z.literal(false),
  code: z.enum(CAMPAIGN_UPDATE_AI_ERROR_CODES),
  error: z.string().min(1).max(400),
  retryAfterSeconds: z.number().int().positive().optional(),
})
export type CampaignUpdateAiErrorResponse = z.infer<typeof CampaignUpdateAiErrorResponseSchema>

export interface CampaignUpdateMilestoneRef {
  title: string
  targetAmountVnd?: string | number | null
  description?: string | null
}

export interface CampaignUpdateLocalInput {
  title: string
  body: string
  visibility: CampaignUpdateVisibility
  campaignType: CampaignType
  canPublish?: boolean
  milestones?: readonly CampaignUpdateMilestoneRef[]
}

export interface RedactUpdateDraftPiiResult {
  title: string
  body: string
  changed: boolean
  redactedCount: number
  findings: UpdatePiiFinding[]
  hasOffPlatformSolicitation: boolean
}

// ---------------------------------------------------------------------------
// PII metadata (Vietnamese copy — zero raw PII)
// ---------------------------------------------------------------------------

const PII_METADATA_VI: Readonly<
  Record<UpdatePiiKind, { severity: UpdatePiiSeverity; labelVi: string; adviceVi: string }>
> = {
  vn_phone: {
    severity: "high",
    labelVi: "Số điện thoại cá nhân",
    adviceVi:
      "Nên che số điện thoại cá nhân (****XXXX) trước khi đăng để bảo vệ quyền riêng tư của người thụ hưởng và người tổ chức (NĐ 13/2023/NĐ-CP).",
  },
  cccd_cmnd: {
    severity: "high",
    labelVi: "Số CCCD / CMND",
    adviceVi:
      "Tuyệt đối không công khai số CCCD/CMND của người thụ hưởng hoặc cá nhân trong bài cập nhật (NĐ 13/2023/NĐ-CP).",
  },
  bank_account: {
    severity: "high",
    labelVi: "Số tài khoản ngân hàng trong bài viết",
    adviceVi:
      "Nên che số tài khoản ngân hàng (****XXXX) trong nội dung cập nhật; mọi đóng góp nên đi qua tài khoản chuyên biệt đã xác minh trên trang chiến dịch.",
  },
  off_platform_solicitation: {
    severity: "high",
    labelVi: "Dấu hiệu kêu gọi chuyển tiền ngoài nền tảng",
    adviceVi:
      "Không kêu gọi chuyển khoản trực tiếp vào tài khoản cá nhân hay ví MoMo/ZaloPay trong bài cập nhật để giữ dòng tiền tập trung, đối soát minh bạch (Điều 17 NĐ 93/2021).",
  },
  email: {
    severity: "medium",
    labelVi: "Địa chỉ email cá nhân",
    adviceVi: "Nên che địa chỉ email cá nhân để tránh bị thu thập tự động hoặc gửi thư rác (NĐ 13/2023/NĐ-CP).",
  },
  beneficiary_sensitive_id: {
    severity: "high",
    labelVi: "Mã định danh nhạy cảm (bệnh nhân / BHYT / học sinh)",
    adviceVi:
      "Nên che mã bệnh nhân, số hồ sơ bệnh án, mã thẻ BHYT hoặc mã học sinh trước khi đăng công khai (NĐ 13/2023/NĐ-CP).",
  },
}

// ---------------------------------------------------------------------------
// ReDoS-safe PII patterns & zero-false-positive guards
// ---------------------------------------------------------------------------

/** Matches http(s) URLs in linear time while stopping before Markdown closing `)` / `]`. */
const HTTP_URL_SPAN_RE = /https?:\/\/[^\s<>)\]"'`]+/gi

/** Checks whether a currency unit immediately follows a numeric token. */
const VND_SUFFIX_AFTER_RE =
  /^[ \u00a0]*(?:vn[dđ]|đ[ồo]ng|dong|₫|đ|(?:tri[ệe]u|t[ỷy]|ngh[ìi]n|ng[àa]n)(?:[ \u00a0]+(?:đ[ồo]ng|vn[dđ]|₫|đ))?)(?![\p{L}\p{N}])/iu

/** Matches dot- or comma-grouped VND thousands (e.g. `15.000.000`, `500,000`, `100.000.000`). */
const GROUPED_THOUSANDS_RE = /^[1-9]\d{0,2}(?:(?:\.\d{3})+|(?:,\d{3})+)$/

/** Matches calendar dates (`13/12/2026`, `2026-12-13`, `13.12.2026`) and times (`14:30`, `14:30:00`). */
const CALENDAR_DATE_OR_TIME_RE =
  /^(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{1,2}:\d{2}(?::\d{2})?)$/

/** Matches strings that start with a calendar date (`dd.mm.yyyy`, `dd-mm-yyyy`, `yyyy-mm-dd`, `yyyy.mm.dd`). */
const DATE_PREFIX_RE =
  /^(?:(?:0?[1-9]|[12]\d|3[01])[.-](?:0?[1-9]|1[0-2])[.-](?:19|20)\d{2}|(?:19|20)\d{2}[.-](?:0?[1-9]|1[0-2])[.-](?:0?[1-9]|[12]\d|3[01]))(?:$|[ .-])/

/** Matches a `:mm` time continuation immediately following a numeric match (e.g. `14` in `14:30`). */
const TIME_CONTINUATION_AFTER_RE = /^:\d{2}(?![A-Za-z0-9])/

const BENEFICIARY_ID_LABEL_ALT = [
  "s[ốo][ \\t]+h[ồo][ \\t]+s[ơo][ \\t]+b[ệe]nh[ \\t]+[áa]n",
  "h[ồo][ \\t]+s[ơo][ \\t]+b[ệe]nh[ \\t]+[áa]n",
  "m[ãa][ \\t]+(?:s[ốo][ \\t]+)?b[ệe]nh[ \\t]+nh[âa]n",
  "(?:m[ãa]|s[ốo])[ \\t]+(?:th[ẻe][ \\t]+)?bhyt",
  "m[ãa][ \\t]+(?:s[ốo][ \\t]+)?h[ọo]c[ \\t]+sinh",
].join("|")

const BENEFICIARY_SENSITIVE_ID_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])((?:${BENEFICIARY_ID_LABEL_ALT})(?:[ \\t]+s[ốo])?[ \\t]{0,2}(?:[:#-][ \\t]{0,2})?)([A-Za-z0-9](?:[A-Za-z0-9._/-]{0,22}[A-Za-z0-9])?(?:[ \\t]\\d{2,6}){0,3})(?![A-Za-z0-9])`,
  "giu"
)

const LABELED_CCCD_CMND_RE =
  /(?<![\p{L}\p{N}])((?:cccd|cmnd|c[ăa]n[ \t]+c[ươu][ớo]c(?:[ \t]+c[ôo]ng[ \t]+d[âa]n)?|ch[ứu]ng[ \t]+minh(?:[ \t]+nh[âa]n[ \t]+d[âa]n|[ \t]+th[ưu])?)(?:[ \t]+s[ốo])?[ \t]{0,2}(?:[:#-][ \t]{0,2})?)(\d(?:[ .-]?\d){8,11})(?![A-Za-z0-9])/giu

const STANDALONE_CCCD_RE = /(?<![A-Za-z0-9+])(?<!\d[.,])0(?:[ .-]?\d){11}(?![A-Za-z0-9])/g

const EMAIL_RE =
  /(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,16})(?![A-Za-z0-9-])(?!\.[A-Za-z0-9])/g

const BANK_NAME_ALT = [
  "vietcombank",
  "vcb",
  "mbbank",
  "mb[ \\t]+bank",
  "mb",
  "bidv",
  "acb",
  "techcombank",
  "tcb",
  "vpbank",
  "tpbank",
  "vietinbank",
  "sacombank",
  "agribank",
  "ocb",
  "vib",
  "hdbank",
  "shb",
  "msb",
  "seabank",
  "eximbank",
  "lpbank",
].join("|")

const BANK_LABEL_ALT = [
  "s[ốo][ \\t]+t[àa]i[ \\t]+kho[ảa]n",
  "t[àa]i[ \\t]+kho[ảa]n(?:[ \\t]+(?:ng[âa]n[ \\t]+h[àa]ng|c[áa][ \\t]+nh[âa]n|nh[ậa]n[ \\t]+ti[ềe]n))?",
  "stk",
  "ng[âa]n[ \\t]+h[àa]ng",
  BANK_NAME_ALT,
].join("|")

const BANK_ACCOUNT_PREFIX_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])((?:${BANK_LABEL_ALT})(?:[ \\t]{1,2}(?:${BANK_NAME_ALT}))?[ \\t]{0,2}(?:[:#-][ \\t]{0,2})?)(\\d(?:[ .-]?\\d){7,18})(?![A-Za-z0-9])`,
  "giu"
)

const BANK_ACCOUNT_SUFFIX_RE = new RegExp(
  `(?<![A-Za-z0-9.,])(\\d(?:[ .-]?\\d){7,18})([ \\t]{0,2}(?:[-–—/(][ \\t]{0,2})?(?:ng[âa]n[ \\t]+h[àa]ng[ \\t]{1,2})?(?:${BANK_NAME_ALT})(?:[ \\t]*\\))?)(?![\\p{L}\\p{N}])`,
  "giu"
)

const VN_PHONE_RE = /(?<![A-Za-z0-9+])(?<!\d[.,])(?:\+84|84|0)[ .-]?(?:3|5|7|8|9)(?:[ .-]?\d){8}(?![A-Za-z0-9])/g

const OFF_PLATFORM_SOLICITATION_PATTERNS: readonly RegExp[] = [
  /chuy[ểe]n[ \t]+(?:kho[ảa]n|ti[ềe]n)[ \t]+(?:th[ẳa]ng|tr[ựu]c[ \t]+ti[ếe]p)(?:[ \t]+v[àa]o(?:[ \t]+(?:stk|s[ốo][ \t]+t[àa]i[ \t]+kho[ảa]n|t[àa]i[ \t]+kho[ảa]n|v[íi]))?)?|chuy[ểe]n[ \t]+(?:th[ẳa]ng|tr[ựu]c[ \t]+ti[ếe]p)[ \t]+v[àa]o[ \t]+(?:stk|s[ốo][ \t]+t[àa]i[ \t]+kho[ảa]n|t[àa]i[ \t]+kho[ảa]n|v[íi])/giu,
  /(?:inbox|ib|nh[ắa]n[ \t]+tin)[ \t]+(?:đ[ểe][ \t]+)?(?:nh[ậa]n|l[ấa]y)[ \t]+(?:stk|s[ốo][ \t]+t[àa]i[ \t]+kho[ảa]n)/giu,
  /(?<![\p{L}\p{N}])(?:momo|zalopay|zalo[ \t]+pay|vnpay[ \t]+c[áa][ \t]+nh[âa]n)(?![\p{L}\p{N}])/giu,
  /(?:t[àa]i[ \t]+kho[ảa]n|stk)[ \t]+c[áa][ \t]+nh[âa]n/giu,
]

interface TextSegment {
  text: string
  isUrl: boolean
}

function splitHttpUrlSegments(input: string): TextSegment[] {
  if (!input.includes("://")) {
    return [{ text: input, isUrl: false }]
  }
  const segments: TextSegment[] = []
  let lastIndex = 0
  HTTP_URL_SPAN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HTTP_URL_SPAN_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: input.slice(lastIndex, match.index), isUrl: false })
    }
    segments.push({ text: match[0], isUrl: true })
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < input.length) {
    segments.push({ text: input.slice(lastIndex), isUrl: false })
  }
  return segments
}

function isGroupedThousands(raw: string): boolean {
  return GROUPED_THOUSANDS_RE.test(raw.trim())
}

function isCalendarDateOrTime(raw: string): boolean {
  return CALENDAR_DATE_OR_TIME_RE.test(raw.trim())
}

function isDatePrefixOrTimeBoundary(raw: string, source: string, endOffset: number): boolean {
  if (TIME_CONTINUATION_AFTER_RE.test(source.slice(endOffset))) return true
  return DATE_PREFIX_RE.test(raw.trim())
}

function hasVndSuffixAfter(chunk: string, endOffset: number): boolean {
  return VND_SUFFIX_AFTER_RE.test(chunk.slice(endOffset))
}

function maskLast4(digitsOnly: string): string {
  const tail = digitsOnly.slice(-4)
  return `****${tail}`
}

interface FieldAccumulator {
  counts: Map<UpdatePiiKind, number>
  samples: Map<UpdatePiiKind, string[]>
}

function createFieldAccumulator(): FieldAccumulator {
  return {
    counts: new Map<UpdatePiiKind, number>(),
    samples: new Map<UpdatePiiKind, string[]>(),
  }
}

function recordMatch(acc: FieldAccumulator, kind: UpdatePiiKind, maskedSample: string): void {
  acc.counts.set(kind, (acc.counts.get(kind) ?? 0) + 1)
  const list = acc.samples.get(kind) ?? []
  if (list.length < 5 && !list.includes(maskedSample)) {
    list.push(maskedSample)
    acc.samples.set(kind, list)
  }
}

function processNonUrlChunk(chunk: string, acc: FieldAccumulator): string {
  if (!chunk) return chunk
  let text = chunk

  // 1. Labeled beneficiary sensitive IDs (medical/BHYT/student IDs)
  text = text.replace(
    BENEFICIARY_SENSITIVE_ID_RE,
    (full: string, prefix: string, rawToken: string, offset: number, source: string) => {
      const token = rawToken.trim()
      const firstPart = token.split(/[ \t]/)[0] ?? ""
      const digitMatches = firstPart.match(/\d/g)
      if (!digitMatches || digitMatches.length < 2) return full
      if (isCalendarDateOrTime(token) || isGroupedThousands(token)) return full
      if (hasVndSuffixAfter(source, offset + full.length)) return full
      recordMatch(acc, "beneficiary_sensitive_id", "[đã che mã định danh]")
      return `${prefix}[đã che mã định danh]`
    }
  )

  // 2. Labeled CCCD / CMND (9 or 12 digits, including dot-formatted 9-digit CMND)
  text = text.replace(
    LABELED_CCCD_CMND_RE,
    (full: string, prefix: string, rawDigits: string, offset: number, source: string) => {
      if (isCalendarDateOrTime(rawDigits)) return full
      if (hasVndSuffixAfter(source, offset + full.length)) return full
      const digitsOnly = rawDigits.replace(/\D/g, "")
      if (digitsOnly.length !== 9 && digitsOnly.length !== 12) return full
      recordMatch(acc, "cccd_cmnd", "[đã che CCCD/CMND]")
      return `${prefix}[đã che CCCD/CMND]`
    }
  )

  // 3. Email addresses (explicitly whitelisting `@give.vn`)
  if (text.includes("@")) {
    text = text.replace(EMAIL_RE, (match: string, _local: string, domain: string) => {
      const normalizedDomain = domain.toLowerCase()
      if (normalizedDomain.startsWith(".") || normalizedDomain.includes("..")) return match
      if (normalizedDomain === "give.vn") return match
      recordMatch(acc, "email", "[đã che email]")
      return "[đã che email]"
    })
  }

  // 4a. Bank accounts with leading bank/STK context (BEFORE standalone CCCD so
  //     12-digit 0-prefixed bank accounts like MBBank/VCB classify as bank_account)
  text = text.replace(
    BANK_ACCOUNT_PREFIX_RE,
    (full: string, prefix: string, rawNum: string, offset: number, source: string) => {
      const endOffset = offset + full.length
      if (isCalendarDateOrTime(rawNum) || isGroupedThousands(rawNum)) return full
      if (isDatePrefixOrTimeBoundary(rawNum, source, endOffset)) return full
      if (hasVndSuffixAfter(source, endOffset)) return full
      const digitsOnly = rawNum.replace(/\D/g, "")
      if (digitsOnly.length < 8 || digitsOnly.length > 19) return full
      const masked = maskLast4(digitsOnly)
      recordMatch(acc, "bank_account", masked)
      return `${prefix}${masked}`
    }
  )

  // 4b. Bank accounts with trailing bank name context (e.g. `012345678901 (MBBank)`)
  text = text.replace(
    BANK_ACCOUNT_SUFFIX_RE,
    (full: string, rawNum: string, suffix: string, offset: number, source: string) => {
      const endOffset = offset + rawNum.length
      if (isCalendarDateOrTime(rawNum) || isGroupedThousands(rawNum)) return full
      if (isDatePrefixOrTimeBoundary(rawNum, source, endOffset)) return full
      const digitsOnly = rawNum.replace(/\D/g, "")
      if (digitsOnly.length < 8 || digitsOnly.length > 19) return full
      const masked = maskLast4(digitsOnly)
      recordMatch(acc, "bank_account", masked)
      return `${masked}${suffix}`
    }
  )

  // 5. Standalone 12-digit CCCD starting with `0` (runs AFTER bank accounts)
  text = text.replace(STANDALONE_CCCD_RE, (match: string, offset: number, source: string) => {
    const endOffset = offset + match.length
    if (isCalendarDateOrTime(match) || isGroupedThousands(match)) return match
    if (isDatePrefixOrTimeBoundary(match, source, endOffset)) return match
    if (hasVndSuffixAfter(source, endOffset)) return match
    const digitsOnly = match.replace(/\D/g, "")
    if (digitsOnly.length !== 12) return match
    recordMatch(acc, "cccd_cmnd", "[đã che CCCD/CMND]")
    return "[đã che CCCD/CMND]"
  })

  // 6. Vietnamese mobile phone numbers (03/05/07/08/09, +84, 84) -> ****XXXX
  text = text.replace(VN_PHONE_RE, (match: string, offset: number, source: string) => {
    const endOffset = offset + match.length
    if (isCalendarDateOrTime(match) || isGroupedThousands(match)) return match
    if (isDatePrefixOrTimeBoundary(match, source, endOffset)) return match
    if (hasVndSuffixAfter(source, endOffset)) return match
    const digitsOnly = match.replace(/\D/g, "")
    if (digitsOnly.length !== 10 && digitsOnly.length !== 11) return match
    const masked = maskLast4(digitsOnly)
    recordMatch(acc, "vn_phone", masked)
    return masked
  })

  // 6. Off-platform solicitation (warning-only — never mutates prose)
  for (const pattern of OFF_PLATFORM_SOLICITATION_PATTERNS) {
    pattern.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = pattern.exec(text)) !== null) {
      recordMatch(acc, "off_platform_solicitation", "[kêu gọi chuyển ngoài nền tảng]")
      if (m[0].length === 0) break
    }
  }

  return text
}

function scanAndRedactSingleField(
  raw: string | null | undefined,
  field: UpdatePiiField,
  maxChars: number
): { redacted: string; findings: UpdatePiiFinding[] } {
  const bounded = (raw ?? "").slice(0, maxChars)
  if (!bounded) {
    return { redacted: "", findings: [] }
  }

  const acc = createFieldAccumulator()
  const segments = splitHttpUrlSegments(bounded)
  const outParts: string[] = []
  for (const seg of segments) {
    outParts.push(seg.isUrl ? seg.text : processNonUrlChunk(seg.text, acc))
  }

  const findings: UpdatePiiFinding[] = []
  for (const kind of UPDATE_PII_KINDS) {
    const count = acc.counts.get(kind) ?? 0
    if (count > 0) {
      const meta = PII_METADATA_VI[kind]
      findings.push({
        kind,
        severity: meta.severity,
        field,
        count,
        maskedSamples: acc.samples.get(kind) ?? [],
        labelVi: meta.labelVi,
        adviceVi: meta.adviceVi,
      })
    }
  }

  return {
    redacted: outParts.join(""),
    findings,
  }
}

function summarizeFindings(findings: readonly UpdatePiiFinding[]): UpdateDraftPiiScanResult {
  let hasHighSeverityPii = false
  let hasOffPlatformSolicitation = false
  let totalMatches = 0
  let redactableMatches = 0

  for (const finding of findings) {
    totalMatches += finding.count
    if (finding.kind === "off_platform_solicitation") {
      hasOffPlatformSolicitation = true
    } else {
      redactableMatches += finding.count
      if (finding.severity === "high") {
        hasHighSeverityPii = true
      }
    }
  }

  return {
    findings: [...findings],
    hasHighSeverityPii,
    hasOffPlatformSolicitation,
    totalMatches,
    redactableMatches,
  }
}

/**
 * Pure browser-local Decree 13/2023 PII detector for campaign update drafts.
 * Scans `title` (<= 240 chars) and `body` (<= 50,000 chars) independently and
 * never returns raw PII in `maskedSamples`.
 */
export function scanUpdateDraftPii(draft: { title?: string | null; body?: string | null }): UpdateDraftPiiScanResult {
  const titleScan = scanAndRedactSingleField(draft.title, "title", UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS)
  const bodyScan = scanAndRedactSingleField(draft.body, "body", UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS)
  return summarizeFindings([...titleScan.findings, ...bodyScan.findings])
}

/**
 * 1-click VND/date/URL-safe Decree 13 PII auto-masker for campaign update drafts.
 * Masks VN phones, CCCD/CMND, bank accounts (preserving prefix), personal emails
 * (whitelisting `@give.vn`), and beneficiary sensitive IDs while leaving
 * off-platform solicitation prose intact as a warning.
 */
export function redactUpdateDraftPii(draft: {
  title?: string | null
  body?: string | null
}): RedactUpdateDraftPiiResult {
  const boundedTitle = (draft.title ?? "").slice(0, UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS)
  const boundedBody = (draft.body ?? "").slice(0, UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS)

  const titleRes = scanAndRedactSingleField(boundedTitle, "title", UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS)
  const bodyRes = scanAndRedactSingleField(boundedBody, "body", UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS)
  const summary = summarizeFindings([...titleRes.findings, ...bodyRes.findings])

  return {
    title: titleRes.redacted,
    body: bodyRes.redacted,
    changed: titleRes.redacted !== boundedTitle || bodyRes.redacted !== boundedBody,
    redactedCount: summary.redactableMatches,
    findings: summary.findings,
    hasOffPlatformSolicitation: summary.hasOffPlatformSolicitation,
  }
}

/** Convenience helper for masking a single free-text string without corrupting VND/dates/URLs. */
export function redactUpdateTextPii(raw: string, maxChars = UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS): string {
  return scanAndRedactSingleField(raw, "body", maxChars).redacted
}

// ---------------------------------------------------------------------------
// Deterministic 0–100 Progress Update Transparency Scorer
// ---------------------------------------------------------------------------

const MARKDOWN_STRUCTURE_RE = /(?:^|\n)[ \t]*(?:#{1,3}[ \t]+\S|[-*+][ \t]+\S|\d+\.[ \t]+\S)/

const CONCRETE_VND_RE =
  /(?<![\p{L}\p{N}])\d{1,3}(?:[.,]\d{3})*[ \u00a0]*(?:vn[dđ]|đ[ồo]ng|₫|đ|tri[ệe]u|ngh[ìi]n|ng[àa]n|t[ỷy])(?![\p{L}\p{N}])/iu

const CONCRETE_DELIVERABLE_COUNT_RE =
  /(?<![\p{L}\p{N}])\d{1,6}[ \t]+(?:ph[ầa]n[ \t]+qu[àa]|su[ấa]t|h[ọo]c[ \t]+sinh|h[ộo](?:[ \t]+gia[ \t]+đ[ìi]nh)?|gia[ \t]+đ[ìi]nh|th[ùu]ng|kg|b[ộo]|cu[ốo]n|quy[ểe]n|chi[ếe]c|s[ảa]n[ \t]+ph[ẩa]m|đ[ơo]n[ \t]+h[àa]ng|g[óo]i|ng[ươu][ờo]i|em[ \t]+nh[ỏo]|b[ệe]nh[ \t]+nh[âa]n|ca|đ[ợo]t|h[óo]a[ \t]+đ[ơo]n|bi[êe]n[ \t]+b[ảa]n|b[ữũ]a[ \t]+c[ơo]m|chuy[ếe]n)(?![\p{L}\p{N}])/iu

const CONCRETE_DATE_OR_PERCENT_RE =
  /(?:\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|ng[àa]y[ \t]+\d{1,2}(?:[ \t]*[/.-][ \t]*\d{1,2})?|\b\d{1,3}[ \t]*%)/iu

const CONCRETE_LOCALITY_OR_ACTION_RE =
  /(?:b[ệe]nh[ \t]+vi[ệe]n|tr[ươu][ờo]ng[ \t]+|ubnd|m[ặa]t[ \t]+tr[ậa]n|x[ãa][ \t]+[\p{L}]+|ph[ươu][ờo]ng[ \t]+[\p{L}]+|huy[ệe]n[ \t]+[\p{L}]+|t[ỉi]nh[ \t]+[\p{L}]+|đ[ãa][ \t]+(?:trao|b[àa]n[ \t]+giao|chuy[ểe]n|thanh[ \t]+to[áa]n|ho[àa]n[ \t]+th[àa]nh|s[ảa]n[ \t]+xu[ấa]t|đ[óo]ng[ \t]+g[óo]i|giao|mua))/iu

const GENERAL_NEXT_STEP_PATTERNS: readonly RegExp[] = [
  /ti[ếe]p[ \t]+theo/iu,
  /d[ựư][ \t]+ki[ếe]n/iu,
  /(?<![\p{L}\p{N}])m[ốo]c(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])đ[ợo]t[ \t]*(?:\d+|ti[ếe]p|sau|t[ớo]i|1|2|3)/iu,
  /tu[ầa]n[ \t]+(?:t[ớo]i|sau|n[àa]y)/iu,
  /th[áa]ng[ \t]+(?:t[ớo]i|sau|\d{1,2})/iu,
  /s[ắa]p[ \t]+t[ớo]i|k[ếe][ \t]+ho[ạa]ch|l[ộo][ \t]+tr[ìi]nh|b[ươu][ớo]c[ \t]+ti[ếe]p/iu,
]

const BACK_NEXT_STEP_PATTERNS: readonly RegExp[] = [
  /s[ảa]n[ \t]+xu[ấa]t/iu,
  /giao[ \t]+qu[àa]|giao[ \t]+h[àa]ng/iu,
  /v[ậa]n[ \t]+chuy[ểe]n/iu,
  /đ[óo]ng[ \t]+g[óo]i/iu,
]

const FINANCIAL_SETTLEMENT_CUE_RE =
  /(?:gi[ảa]i[ \t]+ng[âa]n|sao[ \t]+k[êe]|h[óo]a[ \t]+đ[ơo]n|bi[êe]n[ \t]+b[ảa]n[ \t]+b[àa]n[ \t]+giao|t[ổo]ng[ \t]+k[ếe]t[ \t]+thu[ \t]+chi|quy[ếe]t[ \t]+to[áa]n|ch[ứu]ng[ \t]+t[ừu][ \t]+chi)/iu

function trimmedCodePointLength(value: string | null | undefined): number {
  const trimmed = (value ?? "").trim()
  return trimmed === "" ? 0 : Array.from(trimmed).length
}

function isShoutingAllCaps(text: string): boolean {
  const letters = text.match(/\p{L}/gu)
  if (!letters || letters.length < 10) return false
  let upperCount = 0
  for (const ch of letters) {
    if (ch === ch.toLocaleUpperCase("vi-VN") && ch !== ch.toLocaleLowerCase("vi-VN")) {
      upperCount += 1
    }
  }
  return upperCount / letters.length >= 0.75
}

function hasExcessiveExclamation(text: string): boolean {
  const marks = text.match(/!/g)
  return Boolean(marks && marks.length >= 3)
}

function foldForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function matchesAnyMilestoneTitle(
  combinedFolded: string,
  milestones: readonly CampaignUpdateMilestoneRef[] | undefined
): string | null {
  if (!milestones || milestones.length === 0 || !combinedFolded) return null
  for (const milestone of milestones.slice(0, 15)) {
    const foldedTitle = foldForMatch(milestone.title)
    if (foldedTitle.length < 3) continue
    if (combinedFolded.includes(foldedTitle)) {
      return milestone.title.trim()
    }
    const significantTokens = foldedTitle.split(/[^a-z0-9]+/).filter((t) => t.length >= 3)
    if (significantTokens.length >= 2) {
      const matched = significantTokens.filter((token) => combinedFolded.includes(token))
      if (matched.length >= Math.min(3, significantTokens.length)) {
        return milestone.title.trim()
      }
    }
  }
  return null
}

function tierFromScore(score: number): UpdateTransparencyTier {
  if (score >= 80) return "ready"
  if (score >= 50) return "needs_polish"
  return "incomplete"
}

/**
 * Deterministic 0–100 Progress Update Transparency Scorer (5 weighted checks
 * totaling 100 points):
 * 1. `title_clarity` (15)
 * 2. `body_substance` (25)
 * 3. `concrete_progress` (20)
 * 4. `milestone_or_next_step` (20)
 * 5. `visibility_and_privacy` (20) — includes Decree 13 PII guard & Decree 93
 *    Art. 19 visibility honesty nudge.
 *
 * Score is strictly capped at `<= 79` (`needs_polish` or `incomplete`) whenever
 * `pii.hasHighSeverityPii || pii.hasOffPlatformSolicitation`.
 */
export function evaluateCampaignUpdateLocal(input: CampaignUpdateLocalInput): CampaignUpdateLocalResult {
  const title = (input.title ?? "").slice(0, UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS).trim()
  const body = (input.body ?? "").slice(0, UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS).trim()
  const combined = [title, body].filter(Boolean).join("\n")
  const combinedFolded = foldForMatch(combined)
  const canPublish = input.canPublish ?? true

  const pii = scanUpdateDraftPii({ title, body })
  const checks: UpdateTransparencyCheckItem[] = []
  let totalPoints = 0

  // 1. title_clarity (15 pts)
  const titleLen = trimmedCodePointLength(title)
  const titleShouting = isShoutingAllCaps(title) || hasExcessiveExclamation(title)
  if (titleLen < UPDATE_TITLE_MIN_CHARS || titleLen > UPDATE_TITLE_MAX_CHARS) {
    checks.push({
      id: "title_clarity",
      labelVi: "Tiêu đề rõ ràng (5–200 ký tự)",
      detailVi:
        titleLen < UPDATE_TITLE_MIN_CHARS
          ? `Tiêu đề hiện có ${titleLen} ký tự, cần ít nhất ${UPDATE_TITLE_MIN_CHARS} ký tự (khuyến nghị từ ${UPDATE_TITLE_RECOMMENDED_CHARS} ký tự) để tóm gọn tiến độ chính.`
          : `Tiêu đề dài ${titleLen} ký tự, vượt giới hạn ${UPDATE_TITLE_MAX_CHARS} ký tự. Hãy rút gọn lại.`,
      status: "missing",
      points: 0,
      maxPoints: 15,
    })
  } else if (titleLen < UPDATE_TITLE_RECOMMENDED_CHARS || titleShouting) {
    const pts = 8
    totalPoints += pts
    const reasons: string[] = []
    if (titleLen < UPDATE_TITLE_RECOMMENDED_CHARS) reasons.push(`hơi ngắn (${titleLen} ký tự)`)
    if (titleShouting) reasons.push("viết hoa toàn bộ hoặc có quá nhiều dấu chấm than")
    checks.push({
      id: "title_clarity",
      labelVi: "Tiêu đề rõ ràng (5–200 ký tự)",
      detailVi: `Tiêu đề hợp lệ nhưng ${reasons.join(" và ")}. Nên viết điềm tĩnh, nêu rõ đợt/mốc tiến độ.`,
      status: "warn",
      points: pts,
      maxPoints: 15,
    })
  } else {
    const pts = 15
    totalPoints += pts
    checks.push({
      id: "title_clarity",
      labelVi: "Tiêu đề rõ ràng (5–200 ký tự)",
      detailVi: `Tiêu đề rõ ràng, dễ theo dõi (${titleLen}/${UPDATE_TITLE_MAX_CHARS} ký tự) với giọng văn điềm tĩnh.`,
      status: "pass",
      points: pts,
      maxPoints: 15,
    })
  }

  // 2. body_substance (25 pts)
  const bodyLen = trimmedCodePointLength(body)
  const hasMarkdown = MARKDOWN_STRUCTURE_RE.test(body)
  if (bodyLen < UPDATE_BODY_MIN_CHARS) {
    checks.push({
      id: "body_substance",
      labelVi: "Nội dung chi tiết & cấu trúc dễ đọc",
      detailVi: `Nội dung hiện có ${bodyLen} ký tự (cần tối thiểu ${UPDATE_BODY_MIN_CHARS} ký tự, khuyến nghị từ ${UPDATE_BODY_RECOMMENDED_CHARS} ký tự kèm mục hoặc gạch đầu dòng Markdown).`,
      status: "missing",
      points: 0,
      maxPoints: 25,
    })
  } else if (bodyLen < UPDATE_BODY_RECOMMENDED_CHARS) {
    const pts = hasMarkdown ? 18 : 15
    totalPoints += pts
    checks.push({
      id: "body_substance",
      labelVi: "Nội dung chi tiết & cấu trúc dễ đọc",
      detailVi: hasMarkdown
        ? `Bài viết đạt mức cơ bản (${bodyLen} ký tự) và có cấu trúc Markdown; nên bổ sung thêm chi tiết lên từ ${UPDATE_BODY_RECOMMENDED_CHARS} ký tự để người ủng hộ nắm trọn bối cảnh.`
        : `Bài viết đạt mức cơ bản (${bodyLen} ký tự); nên mở rộng lên từ ${UPDATE_BODY_RECOMMENDED_CHARS} ký tự và chia ý bằng tiêu đề (##) hoặc gạch đầu dòng (-).`,
      status: "warn",
      points: pts,
      maxPoints: 25,
    })
  } else {
    const pts = hasMarkdown ? 25 : 22
    totalPoints += pts
    checks.push({
      id: "body_substance",
      labelVi: "Nội dung chi tiết & cấu trúc dễ đọc",
      detailVi: hasMarkdown
        ? `Nội dung đầy đặn (${bodyLen} ký tự) và có cấu trúc Markdown rõ ràng, dễ quét nhanh.`
        : `Nội dung đủ độ sâu (${bodyLen} ký tự). Bạn có thể thêm tiêu đề (##) hoặc gạch đầu dòng (-) để người ủng hộ đọc nhanh hơn.`,
      status: "pass",
      points: pts,
      maxPoints: 25,
    })
  }

  // 3. concrete_progress (20 pts)
  const concreteCueMatches = [
    CONCRETE_VND_RE.test(combined),
    CONCRETE_DELIVERABLE_COUNT_RE.test(combined),
    CONCRETE_DATE_OR_PERCENT_RE.test(combined),
    CONCRETE_LOCALITY_OR_ACTION_RE.test(combined),
  ].filter(Boolean).length

  if (concreteCueMatches >= 2) {
    const pts = 20
    totalPoints += pts
    checks.push({
      id: "concrete_progress",
      labelVi: "Số liệu, ngày tháng hoặc kết quả cụ thể",
      detailVi:
        "Bài cập nhật đã nêu rõ số liệu cụ thể (số tiền, số lượng hạng mục, mốc ngày hoặc địa bàn/kết quả thực hiện).",
      status: "pass",
      points: pts,
      maxPoints: 20,
    })
  } else if (concreteCueMatches === 1) {
    const pts = 11
    totalPoints += pts
    checks.push({
      id: "concrete_progress",
      labelVi: "Số liệu, ngày tháng hoặc kết quả cụ thể",
      detailVi:
        "Đã có một phần thông tin cụ thể; nên bổ sung thêm ngày thực hiện, số tiền đã chi hoặc số lượng hạng mục đã hoàn thành để tăng độ tin cậy.",
      status: "warn",
      points: pts,
      maxPoints: 20,
    })
  } else {
    checks.push({
      id: "concrete_progress",
      labelVi: "Số liệu, ngày tháng hoặc kết quả cụ thể",
      detailVi:
        "Chưa thấy số liệu cụ thể (số tiền VNĐ, số lượng phần quà/sản phẩm, ngày tháng, tỷ lệ % hoặc địa điểm triển khai).",
      status: "missing",
      points: 0,
      maxPoints: 20,
    })
  }

  // 4. milestone_or_next_step (20 pts)
  const matchedMilestone = matchesAnyMilestoneTitle(combinedFolded, input.milestones)
  const generalStepCount = GENERAL_NEXT_STEP_PATTERNS.filter((re) => re.test(combined)).length
  const backStepCount =
    input.campaignType === "back" ? BACK_NEXT_STEP_PATTERNS.filter((re) => re.test(combined)).length : 0
  const totalStepCues = generalStepCount + backStepCount

  if (matchedMilestone || totalStepCues >= 2) {
    const pts = 20
    totalPoints += pts
    const safeMatchedMilestone = matchedMilestone
      ? redactUpdateTextPii(matchedMilestone, 120).replace(/\s+/g, " ").trim().slice(0, 120)
      : null
    checks.push({
      id: "milestone_or_next_step",
      labelVi: "Gắn mốc tiến độ & bước tiếp theo",
      detailVi: safeMatchedMilestone
        ? `Bài viết đã gắn trực tiếp với mốc "${safeMatchedMilestone}" và nêu rõ hướng triển khai tiếp theo.`
        : "Bài viết đã nêu rõ mốc thời gian hoặc kế hoạch hành động tiếp theo cho người ủng hộ.",
      status: "pass",
      points: pts,
      maxPoints: 20,
    })
  } else if (totalStepCues === 1) {
    const pts = 12
    totalPoints += pts
    checks.push({
      id: "milestone_or_next_step",
      labelVi: "Gắn mốc tiến độ & bước tiếp theo",
      detailVi:
        input.campaignType === "back"
          ? "Đã nhắc sơ qua tiến độ; nên ghi thêm thời gian dự kiến sản xuất, đóng gói hoặc giao quà ở bước kế tiếp."
          : "Đã nhắc sơ qua bước tiếp theo; nên nêu rõ mốc dự kiến (tuần tới / tháng tới / đợt tiếp theo) để người ủng hộ dễ theo dõi.",
      status: "warn",
      points: pts,
      maxPoints: 20,
    })
  } else {
    checks.push({
      id: "milestone_or_next_step",
      labelVi: "Gắn mốc tiến độ & bước tiếp theo",
      detailVi:
        input.campaignType === "back"
          ? "Chưa nêu bước tiếp theo hoặc lịch dự kiến sản xuất, đóng gói, vận chuyển và giao quà."
          : "Chưa nêu mốc giải ngân đang thực hiện hoặc kế hoạch dự kiến ở đợt tiếp theo.",
      status: "missing",
      points: 0,
      maxPoints: 20,
    })
  }

  // 5. visibility_and_privacy (20 pts)
  const mentionsFinancialSettlement = FINANCIAL_SETTLEMENT_CUE_RE.test(combined)
  const needsVisibilityHonestyNudge =
    input.campaignType === "give" && input.visibility === "backers" && mentionsFinancialSettlement

  const visibilityHonestyNudgeVi = needsVisibilityHonestyNudge
    ? canPublish
      ? "Bài viết có nội dung liên quan đến giải ngân, sao kê hoặc chứng từ tài chính. Với chiến dịch thiện nguyện (Điều 19 NĐ 93/2021), bạn nên cân nhắc đặt phạm vi hiển thị là Công khai để mọi người cùng dễ dàng đối chiếu minh bạch."
      : "Bài viết có nội dung liên quan đến giải ngân, sao kê hoặc chứng từ tài chính. Với chiến dịch thiện nguyện (Điều 19 NĐ 93/2021), bạn nên cân nhắc chọn phạm vi hiển thị công khai khi lưu bản nháp để mọi người dễ dàng đối chiếu minh bạch sau khi chiến dịch mở."
    : null

  const recommendedVisibility: CampaignUpdateVisibility = needsVisibilityHonestyNudge ? "public" : input.visibility

  if (pii.hasHighSeverityPii || pii.hasOffPlatformSolicitation) {
    const issues: string[] = []
    if (pii.hasHighSeverityPii) {
      issues.push("dữ liệu cá nhân nhạy cảm chưa được che (SĐT/CCCD/STK/mã định danh)")
    }
    if (pii.hasOffPlatformSolicitation) {
      issues.push("dấu hiệu kêu gọi chuyển tiền ngoài nền tảng")
    }
    checks.push({
      id: "visibility_and_privacy",
      labelVi: "Bảo vệ dữ liệu cá nhân (NĐ 13) & phạm vi hiển thị",
      detailVi: `Phát hiện ${issues.join(" và ")}. Hãy bấm che tự động thông tin cá nhân và gỡ bỏ kêu gọi chuyển tiền ngoài nền tảng trước khi chia sẻ.`,
      status: "missing",
      points: 0,
      maxPoints: 20,
      articleRef: pii.hasOffPlatformSolicitation ? "Điều 17 NĐ 93/2021 & NĐ 13/2023" : "NĐ 13/2023/NĐ-CP",
    })
  } else if (pii.findings.length > 0 || needsVisibilityHonestyNudge) {
    const pts = 12
    totalPoints += pts
    const details: string[] = []
    if (pii.findings.length > 0) {
      details.push("Phát hiện địa chỉ email cá nhân — nên che trước khi đăng.")
    }
    if (visibilityHonestyNudgeVi) {
      details.push(visibilityHonestyNudgeVi)
    }
    checks.push({
      id: "visibility_and_privacy",
      labelVi: "Bảo vệ dữ liệu cá nhân (NĐ 13) & phạm vi hiển thị",
      detailVi: details.join(" "),
      status: "warn",
      points: pts,
      maxPoints: 20,
      articleRef: needsVisibilityHonestyNudge ? "Điều 19 NĐ 93/2021" : "NĐ 13/2023/NĐ-CP",
    })
  } else {
    const pts = 20
    totalPoints += pts
    checks.push({
      id: "visibility_and_privacy",
      labelVi: "Bảo vệ dữ liệu cá nhân (NĐ 13) & phạm vi hiển thị",
      detailVi:
        "Không phát hiện dữ liệu cá nhân nhạy cảm chưa che (SĐT, CCCD, STK, email cá nhân, mã định danh) và phạm vi hiển thị phù hợp.",
      status: "pass",
      points: pts,
      maxPoints: 20,
      articleRef: "NĐ 13/2023/NĐ-CP",
    })
  }

  let score = Math.max(0, Math.min(100, Math.round(totalPoints)))
  if ((pii.hasHighSeverityPii || pii.hasOffPlatformSolicitation) && score > 79) {
    score = 79
  }

  return {
    score,
    tier: tierFromScore(score),
    checks,
    pii,
    visibilityHonestyNudgeVi,
    recommendedVisibility,
  }
}

// ---------------------------------------------------------------------------
// Deterministic Vietnamese Fallback Coach (zero fabricated facts, pre-redacted)
// ---------------------------------------------------------------------------

function buildDeterministicPolishedBody(
  campaignType: CampaignType,
  redactedBody: string,
  tone: CampaignUpdateTone
): string {
  const greeting =
    tone === "grateful"
      ? "Chân thành cảm ơn sự đồng hành của quý nhà hảo tâm và cộng đồng trong thời gian qua."
      : tone === "milestone"
        ? "Chiến dịch vừa hoàn thành một dấu mốc quan trọng và xin gửi báo cáo tiến độ chi tiết tới cộng đồng."
        : "Xin gửi đến cộng đồng và người ủng hộ bản cập nhật tiến độ mới nhất của chiến dịch."

  const draftSnippet = redactedBody.trim()
  const existingSection = draftSnippet ? ["## Nội dung hiện có (đã rà soát che dữ liệu cá nhân)", draftSnippet, ""] : []

  if (campaignType === "give") {
    return [
      greeting,
      "",
      ...existingSection,
      "## 1. Kết quả đã thực hiện",
      "- Thời gian thực hiện: [điền ngày/tháng thực tế].",
      "- Hạng mục & số lượng đã hoàn thành: [điền số phần quà / suất hỗ trợ / hạng mục viện phí].",
      "- Kinh phí đã chi trong đợt này: [điền số tiền VNĐ thực tế, đối chiếu sao kê công khai].",
      "- Địa bàn / đơn vị phối hợp xác nhận: [điền tên bệnh viện / nhà trường / UBND xã nếu có].",
      "",
      "## 2. Chứng từ & minh bạch",
      "- Hóa đơn, biên bản bàn giao và sao kê liên quan được cập nhật công khai trên tab Sao kê của chiến dịch (đã che thông tin cá nhân theo Nghị định 13/2023/NĐ-CP).",
      "",
      "## 3. Kế hoạch bước tiếp theo",
      "- Mốc dự kiến tiếp theo: [điền thời gian dự kiến và hạng mục sắp triển khai].",
    ]
      .join("\n")
      .slice(0, 6_000)
  }

  return [
    greeting,
    "",
    ...existingSection,
    "## 1. Tiến độ thực hiện hiện tại",
    "- Thời gian cập nhật: [điền ngày/tháng thực tế].",
    "- Hạng mục đã hoàn thành: [điền tiến độ thiết kế / nguyên mẫu / sản xuất / kiểm định].",
    "- Tỷ lệ hoàn thành ước tính: [điền % hoặc số lượng sản phẩm đã hoàn thiện].",
    "",
    "## 2. Lộ trình giao quà & rủi ro (nếu có)",
    "- Thời gian dự kiến đóng gói và vận chuyển: [điền tuần/tháng dự kiến].",
    "- Lưu ý hoặc điều chỉnh lịch trình (nếu có): [điền thông tin thực tế hoặc ghi 'Đang đúng tiến độ'].",
    "",
    "## 3. Kế hoạch bước tiếp theo",
    "- Bản cập nhật kế tiếp dự kiến vào: [điền mốc thời gian dự kiến].",
  ]
    .join("\n")
    .slice(0, 6_000)
}

/**
 * Deterministic calm Vietnamese coaching fallback used when DOS Claw and Vercel
 * AI Gateway are unconfigured or unavailable.
 * - Pre-redacts any PII from the user's draft before echoing.
 * - Uses `[điền ...]` placeholders and NEVER fabricates facts, amounts, or dates.
 */
export function buildDeterministicUpdateCoachFallback(
  input: CampaignUpdateLocalInput & { tone?: CampaignUpdateTone },
  localEval?: CampaignUpdateLocalResult
): CampaignUpdateCoachSuggestions {
  const local = localEval ?? evaluateCampaignUpdateLocal(input)
  const redacted = redactUpdateDraftPii({ title: input.title, body: input.body })
  const tone: CampaignUpdateTone = input.tone ?? "neutral"

  const tips: string[] = []

  if (local.pii.redactableMatches > 0) {
    tips.push(
      `Phát hiện ${local.pii.redactableMatches} thông tin cá nhân cần che (NĐ 13/2023/NĐ-CP). Hãy dùng nút che tự động trước khi lưu hoặc đăng.`
    )
  }
  if (local.pii.hasOffPlatformSolicitation) {
    tips.push(
      "Gỡ bỏ cụm từ kêu gọi chuyển khoản trực tiếp vào tài khoản cá nhân hoặc ví điện tử ngoài Give để giữ dòng tiền tập trung và minh bạch."
    )
  }
  if (local.visibilityHonestyNudgeVi) {
    tips.push(local.visibilityHonestyNudgeVi.slice(0, 240))
  }

  const nonPassChecks = [
    ...local.checks.filter((c) => c.status === "missing" && c.id !== "visibility_and_privacy"),
    ...local.checks.filter((c) => c.status === "warn" && c.id !== "visibility_and_privacy"),
  ]
  for (const check of nonPassChecks) {
    if (tips.length >= 5) break
    tips.push(`${check.labelVi}: ${check.detailVi}`.slice(0, 240))
  }

  if (tips.length === 0) {
    tips.push(
      input.campaignType === "give"
        ? "Kiểm tra lại các ảnh đính kèm (nếu có) đã che kín số CCCD, SĐT và số tài khoản cá nhân trước khi đăng."
        : "Rà soát lại mốc giao quà dự kiến và trả lời sớm các câu hỏi của người ủng hộ trong mục bình luận."
    )
  }

  const coachSummaryVi =
    local.tier === "ready"
      ? `Bản cập nhật đạt ${local.score}/100 điểm minh bạch (chế độ rà soát quy tắc tự động). Nội dung đã rõ ràng và chưa phát hiện thông tin cá nhân nhạy cảm cần che.`
      : local.tier === "needs_polish"
        ? `Bản cập nhật đạt ${local.score}/100 điểm minh bạch (chế độ rà soát quy tắc tự động). Hãy rà soát các gợi ý ưu tiên bên dưới để bài cập nhật đầy đủ và an toàn dữ liệu hơn.`
        : `Bản cập nhật hiện đạt ${local.score}/100 điểm (chế độ rà soát quy tắc tự động) và còn thiếu vài thông tin quan trọng. Bạn có thể áp dụng khung gợi ý sẵn bên dưới và điền số liệu thực tế.`

  const trimmedRedactedTitle = redacted.title.trim()
  const titleCheck = local.checks.find((c) => c.id === "title_clarity")
  let polishedTitle: string | null = null
  if (redacted.title !== (input.title ?? "").slice(0, UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS)) {
    polishedTitle =
      trimmedCodePointLength(trimmedRedactedTitle) >= 2
        ? trimmedRedactedTitle.slice(0, UPDATE_TITLE_MAX_CHARS)
        : "Cập nhật tiến độ [điền đợt / mốc] — [điền nội dung chính]"
  } else if (titleCheck && titleCheck.status !== "pass") {
    polishedTitle =
      trimmedCodePointLength(trimmedRedactedTitle) >= UPDATE_TITLE_MIN_CHARS && !isShoutingAllCaps(trimmedRedactedTitle)
        ? null
        : "Cập nhật tiến độ [điền đợt / mốc] — [điền kết quả chính]"
  }

  const needsBodyTemplate =
    redacted.changed ||
    local.checks.some(
      (c) =>
        (c.id === "body_substance" || c.id === "concrete_progress" || c.id === "milestone_or_next_step") &&
        c.status !== "pass"
    )

  const polishedBody = needsBodyTemplate
    ? buildDeterministicPolishedBody(input.campaignType, redacted.body, tone)
    : null

  return {
    provider: "deterministic",
    model: "give-update-rules-v1",
    coachSummaryVi,
    polishedTitle,
    polishedBody,
    recommendedVisibility: local.recommendedVisibility,
    topTipsVi: tips.slice(0, 5),
  }
}
