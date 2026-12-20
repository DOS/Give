import type { CampaignStatus, Db } from "./campaigns"
import type { CsvCell } from "./csv"
import { formatDateTime } from "./format"
import { fulfillmentLabel, type FulfillmentFilters, type FulfillmentPledge } from "./fulfillment"

/**
 * Post-funding Backer Surveys for `back` campaigns (DOS/Give#339).
 *
 * Mirrors the schema, RLS, and RPC constraints defined in DOS/DOS.Me migration
 * `20261228120000_give_backer_surveys.sql`.
 *
 * Security invariants:
 * - Explicit column lists ONLY (never `*`). `SURVEY_RESPONSE_COLUMNS`
 *   deliberately omits `user_id` because `authenticated` column-level SELECT
 *   grants on `give.pledge_survey_responses` exclude `user_id`.
 * - Every DB read runs through the caller's token (`dbAs(token)`) under RLS.
 * - Strict DOS/Give#264 owner-only boundary: co-organizer editors never read
 *   responses or manage surveys.
 */

export const SURVEY_TITLE_MAX = 160
export const SURVEY_INTRO_MAX = 2000
export const SURVEY_MIN_QUESTIONS = 1
export const SURVEY_MAX_QUESTIONS = 15
export const SURVEY_QUESTION_ID_PATTERN = /^[a-z0-9_]{1,40}$/
export const SURVEY_LABEL_MAX = 200
export const SURVEY_HELP_TEXT_MAX = 300
export const SURVEY_PLACEHOLDER_MAX = 120
export const SURVEY_OPTION_MIN = 2
export const SURVEY_OPTION_MAX = 20
export const SURVEY_OPTION_LEN_MAX = 120
export const SURVEY_QUESTIONS_MAX_BYTES = 16_384
export const SURVEY_TEXT_ANSWER_MAX = 300
export const SURVEY_TEXTAREA_ANSWER_MAX = 2000
export const SURVEY_ANSWERS_MAX_BYTES = 32_768

export const SURVEY_EXPORT_BATCH_SIZE = 500
export const SURVEY_EXPORT_MAX_ROWS = 10_000
const QUERY_CHUNK_SIZE = 100

export const SURVEY_QUESTION_TYPES = ["text", "textarea", "choice"] as const
export type SurveyQuestionType = (typeof SURVEY_QUESTION_TYPES)[number]

export const SURVEY_QUESTION_TYPE_LABELS: Record<SurveyQuestionType, string> = {
  text: "Văn bản ngắn",
  textarea: "Đoạn văn bản",
  choice: "Chọn một phương án",
}

export interface SurveyQuestion {
  id: string
  label: string
  type: SurveyQuestionType
  required: boolean
  options?: string[]
  help_text?: string
  placeholder?: string
}

export interface CampaignSurvey {
  id: string
  campaign_id: string
  title: string
  intro: string | null
  questions: SurveyQuestion[]
  published_at: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
}

export interface PledgeSurveyResponse {
  id: string
  survey_id: string
  campaign_id: string
  contribution_id: string
  answers: Record<string, string>
  submitted_at: string
  updated_at: string
}

export type SurveyState = "none" | "draft" | "open" | "closed"

/** Explicit column list for `give.campaign_surveys` (never `*`). */
export const CAMPAIGN_SURVEY_COLUMNS =
  "id, campaign_id, title, intro, questions, published_at, closed_at, created_at, updated_at"

/**
 * Explicit column list for `give.pledge_survey_responses` (never `*`).
 * Intentionally omits `user_id` to match `authenticated` column-level SELECT grants.
 */
export const SURVEY_RESPONSE_COLUMNS = "id, survey_id, campaign_id, contribution_id, answers, submitted_at, updated_at"

const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])
const UTF8_ENCODER = new TextEncoder()

function utf8Bytes(value: unknown): number {
  return UTF8_ENCODER.encode(JSON.stringify(value)).byteLength
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isSafeQuestionId(value: unknown): value is string {
  return typeof value === "string" && SURVEY_QUESTION_ID_PATTERN.test(value) && !RESERVED_KEYS.has(value)
}

export function isSurveyQuestionType(value: unknown): value is SurveyQuestionType {
  return typeof value === "string" && (SURVEY_QUESTION_TYPES as readonly string[]).includes(value)
}

/** True when a campaign can create or edit a draft survey (`live` or `succeeded` `back` campaign). */
export function canDraftSurvey(campaign: { type: string; status: CampaignStatus }): boolean {
  return campaign.type === "back" && (campaign.status === "live" || campaign.status === "succeeded")
}

/** True when a campaign can publish, edit a published survey, or close/reopen it (`succeeded` `back`). */
export function canPublishSurvey(campaign: { type: string; status: CampaignStatus }): boolean {
  return campaign.type === "back" && campaign.status === "succeeded"
}

/** True when fulfillment has reached `shipped` or `delivered` (locks backer survey edits). */
export function isSurveyFulfillmentLocked(status: string | null | undefined): boolean {
  return status === "shipped" || status === "delivered"
}

/** Coarse lifecycle state of a campaign survey for UI labels and badges. */
export function surveyState(survey: Pick<CampaignSurvey, "published_at" | "closed_at"> | null): SurveyState {
  if (!survey) return "none"
  if (!survey.published_at) return "draft"
  if (survey.closed_at) return "closed"
  return "open"
}

/**
 * True when a backer may submit or edit their response right now.
 * Mirrors `give.submit_pledge_survey_response` checks; the database remains authoritative.
 */
export function canBackerSubmitSurvey(params: {
  pledgeStatus: string
  fulfillmentStatus: string | null | undefined
  campaignType: string
  campaignStatus: string
  survey: Pick<CampaignSurvey, "published_at" | "closed_at"> | null
}): boolean {
  return (
    params.campaignType === "back" &&
    params.campaignStatus === "succeeded" &&
    params.pledgeStatus === "paid" &&
    !isSurveyFulfillmentLocked(params.fulfillmentStatus) &&
    params.survey !== null &&
    params.survey.published_at !== null &&
    params.survey.closed_at === null
  )
}

/**
 * Turns a free-form label or identifier into a valid `^[a-z0-9_]{1,40}$`
 * question ID, deduplicating against `existingIds`.
 */
export function generateQuestionId(seed: string, existingIds: ReadonlySet<string>, fallbackIndex = 1): string {
  const base = seed
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32)
    .replace(/_+$/g, "")

  const prefix = base && !RESERVED_KEYS.has(base) ? base : `cau_${Math.max(1, Math.trunc(fallbackIndex))}`
  if (!existingIds.has(prefix) && isSafeQuestionId(prefix)) return prefix
  for (let i = 2; i < 1000; i += 1) {
    const suffix = `_${i}`
    const candidate = `${prefix.slice(0, 40 - suffix.length)}${suffix}`
    if (!existingIds.has(candidate) && isSafeQuestionId(candidate)) return candidate
  }
  return `q_${Date.now().toString(36).slice(-10)}`
}

/** Safely parses `questions` JSONB returned by Postgres into typed `SurveyQuestion[]`. */
export function parseSurveyQuestions(raw: unknown): SurveyQuestion[] {
  if (!Array.isArray(raw)) return []
  const result: SurveyQuestion[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isPlainObject(item)) continue
    if (!isSafeQuestionId(item.id) || seen.has(item.id)) continue
    if (typeof item.label !== "string" || !item.label.trim()) continue
    if (!isSurveyQuestionType(item.type)) continue
    const required = Boolean(item.required)
    const question: SurveyQuestion = {
      id: item.id,
      label: item.label.trim(),
      type: item.type,
      required,
    }
    if (typeof item.help_text === "string" && item.help_text.trim()) {
      question.help_text = item.help_text.trim()
    }
    if (typeof item.placeholder === "string" && item.placeholder.trim()) {
      question.placeholder = item.placeholder.trim()
    }
    if (item.type === "choice") {
      if (!Array.isArray(item.options)) continue
      const options = item.options
        .filter((opt): opt is string => typeof opt === "string" && opt.trim().length > 0)
        .map((opt) => opt.trim())
      if (options.length < SURVEY_OPTION_MIN) continue
      question.options = options
    }
    seen.add(question.id)
    result.push(question)
  }
  return result
}

/** Safely parses `answers` JSONB returned by Postgres, rejecting unsafe keys. */
export function parseSurveyAnswers(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) return {}
  const clean: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isSafeQuestionId(key)) continue
    if (typeof value !== "string") continue
    clean[key] = value
  }
  return clean
}

function toCampaignSurvey(row: Record<string, unknown>): CampaignSurvey {
  return {
    id: String(row.id),
    campaign_id: String(row.campaign_id),
    title: String(row.title ?? ""),
    intro: typeof row.intro === "string" ? row.intro : null,
    questions: parseSurveyQuestions(row.questions),
    published_at: typeof row.published_at === "string" ? row.published_at : null,
    closed_at: typeof row.closed_at === "string" ? row.closed_at : null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  }
}

function toSurveyResponse(row: Record<string, unknown>): PledgeSurveyResponse {
  return {
    id: String(row.id),
    survey_id: String(row.survey_id),
    campaign_id: String(row.campaign_id),
    contribution_id: String(row.contribution_id),
    answers: parseSurveyAnswers(row.answers),
    submitted_at: String(row.submitted_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  }
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string }

/**
 * Validates and canonicalizes a campaign survey draft/publish payload before
 * calling `give.save_campaign_survey`, mirroring every SQL constraint in
 * `give.validate_survey_questions(jsonb)`.
 */
export function validateSurveyDraftInput(input: {
  title: unknown
  intro?: unknown
  questions: unknown
}): ValidationResult<{ title: string; intro: string | null; questions: SurveyQuestion[] }> {
  const title = typeof input.title === "string" ? input.title.trim() : ""
  if (title.length < 1 || title.length > SURVEY_TITLE_MAX) {
    return { ok: false, error: `Tiêu đề khảo sát phải từ 1 đến ${SURVEY_TITLE_MAX} ký tự.` }
  }

  let intro: string | null = null
  if (input.intro !== undefined && input.intro !== null) {
    if (typeof input.intro !== "string") {
      return { ok: false, error: "Lời giới thiệu khảo sát không hợp lệ." }
    }
    const trimmed = input.intro.trim()
    if (trimmed.length > SURVEY_INTRO_MAX) {
      return { ok: false, error: "Lời giới thiệu khảo sát tối đa 2.000 ký tự." }
    }
    intro = trimmed || null
  }

  if (!Array.isArray(input.questions)) {
    return { ok: false, error: "Danh sách câu hỏi không hợp lệ." }
  }
  if (input.questions.length < SURVEY_MIN_QUESTIONS || input.questions.length > SURVEY_MAX_QUESTIONS) {
    return {
      ok: false,
      error: `Khảo sát cần từ ${SURVEY_MIN_QUESTIONS} đến ${SURVEY_MAX_QUESTIONS} câu hỏi.`,
    }
  }

  const normalized: SurveyQuestion[] = []
  const seenIds = new Set<string>()

  for (let i = 0; i < input.questions.length; i += 1) {
    const raw = input.questions[i]
    const n = i + 1
    if (!isPlainObject(raw)) {
      return { ok: false, error: `Câu hỏi số ${n} không hợp lệ.` }
    }
    if (!isSafeQuestionId(raw.id)) {
      return { ok: false, error: `Mã câu hỏi số ${n} chỉ gồm chữ thường a-z, số 0-9 và dấu gạch dưới (1–40 ký tự).` }
    }
    if (seenIds.has(raw.id)) {
      return { ok: false, error: `Mã câu hỏi số ${n} bị trùng với một câu hỏi khác.` }
    }
    seenIds.add(raw.id)

    const label = typeof raw.label === "string" ? raw.label.trim() : ""
    if (label.length < 1 || label.length > SURVEY_LABEL_MAX) {
      return { ok: false, error: `Nội dung câu hỏi số ${n} phải từ 1 đến ${SURVEY_LABEL_MAX} ký tự.` }
    }
    if (!isSurveyQuestionType(raw.type)) {
      return { ok: false, error: `Loại câu hỏi số ${n} không hợp lệ.` }
    }
    if (typeof raw.required !== "boolean") {
      return { ok: false, error: `Trường bắt buộc của câu hỏi số ${n} không hợp lệ.` }
    }

    const question: SurveyQuestion = {
      id: raw.id,
      label,
      type: raw.type,
      required: raw.required,
    }

    if (raw.help_text !== undefined && raw.help_text !== null) {
      if (typeof raw.help_text !== "string") {
        return { ok: false, error: `Ghi chú hướng dẫn của câu hỏi số ${n} không hợp lệ.` }
      }
      const help = raw.help_text.trim()
      if (help.length > SURVEY_HELP_TEXT_MAX) {
        return { ok: false, error: `Ghi chú hướng dẫn của câu hỏi số ${n} tối đa ${SURVEY_HELP_TEXT_MAX} ký tự.` }
      }
      if (help) question.help_text = help
    }

    if (raw.placeholder !== undefined && raw.placeholder !== null) {
      if (typeof raw.placeholder !== "string") {
        return { ok: false, error: `Gợi ý nhập của câu hỏi số ${n} không hợp lệ.` }
      }
      const placeholder = raw.placeholder.trim()
      if (placeholder.length > SURVEY_PLACEHOLDER_MAX) {
        return { ok: false, error: `Gợi ý nhập của câu hỏi số ${n} tối đa ${SURVEY_PLACEHOLDER_MAX} ký tự.` }
      }
      if (placeholder && raw.type !== "choice") question.placeholder = placeholder
    }

    if (raw.type === "choice") {
      if (!Array.isArray(raw.options)) {
        return { ok: false, error: `Câu hỏi số ${n} cần ít nhất ${SURVEY_OPTION_MIN} phương án lựa chọn.` }
      }
      if (raw.options.length < SURVEY_OPTION_MIN || raw.options.length > SURVEY_OPTION_MAX) {
        return {
          ok: false,
          error: `Câu hỏi số ${n} cần từ ${SURVEY_OPTION_MIN} đến ${SURVEY_OPTION_MAX} phương án lựa chọn.`,
        }
      }
      const options: string[] = []
      const seenOptions = new Set<string>()
      for (let j = 0; j < raw.options.length; j += 1) {
        const opt = raw.options[j]
        if (typeof opt !== "string") {
          return { ok: false, error: `Phương án ${j + 1} của câu hỏi số ${n} không hợp lệ.` }
        }
        const trimmedOpt = opt.trim()
        if (trimmedOpt.length < 1 || trimmedOpt.length > SURVEY_OPTION_LEN_MAX) {
          return {
            ok: false,
            error: `Mỗi phương án của câu hỏi số ${n} phải từ 1 đến ${SURVEY_OPTION_LEN_MAX} ký tự.`,
          }
        }
        if (seenOptions.has(trimmedOpt)) {
          return { ok: false, error: `Các phương án của câu hỏi số ${n} không được trùng nhau.` }
        }
        seenOptions.add(trimmedOpt)
        options.push(trimmedOpt)
      }
      question.options = options
    } else if (raw.options !== undefined && raw.options !== null) {
      return { ok: false, error: `Câu hỏi số ${n} không phải dạng lựa chọn nên không thể có danh sách phương án.` }
    }

    normalized.push(question)
  }

  if (utf8Bytes(normalized) > SURVEY_QUESTIONS_MAX_BYTES) {
    return { ok: false, error: "Nội dung danh sách câu hỏi vượt quá dung lượng cho phép." }
  }

  return { ok: true, data: { title, intro, questions: normalized } }
}

/**
 * Validates and trims backer survey answers against the published survey's
 * question schema before calling `give.submit_pledge_survey_response`.
 */
export function validateSurveyAnswersInput(
  questions: readonly SurveyQuestion[],
  rawAnswers: Record<string, unknown>
): ValidationResult<Record<string, string>> {
  const questionById = new Map(questions.map((q) => [q.id, q]))

  for (const key of Object.keys(rawAnswers)) {
    if (!questionById.has(key)) {
      return { ok: false, error: "Có câu hỏi không tồn tại trong khảo sát hiện tại. Hãy tải lại trang và thử lại." }
    }
  }

  const clean: Record<string, string> = {}

  for (const q of questions) {
    const raw = Object.hasOwn(rawAnswers, q.id) ? rawAnswers[q.id] : undefined
    if (raw === undefined || raw === null) {
      if (q.required) {
        return { ok: false, error: `Vui lòng trả lời câu hỏi bắt buộc: “${q.label}”.` }
      }
      continue
    }
    if (typeof raw !== "string") {
      return { ok: false, error: `Câu trả lời cho “${q.label}” không hợp lệ.` }
    }
    const trimmed = raw.trim()
    if (trimmed === "") {
      if (q.required) {
        return { ok: false, error: `Vui lòng trả lời câu hỏi bắt buộc: “${q.label}”.` }
      }
      continue
    }

    if (q.type === "text" && trimmed.length > SURVEY_TEXT_ANSWER_MAX) {
      return { ok: false, error: `Câu trả lời cho “${q.label}” tối đa ${SURVEY_TEXT_ANSWER_MAX} ký tự.` }
    }
    if (q.type === "textarea" && trimmed.length > SURVEY_TEXTAREA_ANSWER_MAX) {
      return { ok: false, error: `Câu trả lời cho “${q.label}” tối đa 2.000 ký tự.` }
    }
    if (q.type === "choice" && !(q.options ?? []).includes(trimmed)) {
      return { ok: false, error: `Phương án bạn chọn cho “${q.label}” không hợp lệ.` }
    }

    clean[q.id] = trimmed
  }

  if (utf8Bytes(clean) > SURVEY_ANSWERS_MAX_BYTES) {
    return { ok: false, error: "Tổng dung lượng câu trả lời vượt quá giới hạn cho phép." }
  }

  return { ok: true, data: clean }
}

/** Set of question IDs that already have at least one recorded answer (cannot be deleted or re-typed). */
export function answeredQuestionIds(responses: readonly Pick<PledgeSurveyResponse, "answers">[]): Set<string> {
  const locked = new Set<string>()
  for (const r of responses) {
    for (const [qid, value] of Object.entries(r.answers)) {
      if (typeof value === "string" && value.trim() !== "") locked.add(qid)
    }
  }
  return locked
}

/**
 * Map of `questionId -> chosenOption[]` across recorded responses, strictly
 * scoped to `type === "choice"` questions and intersected with `q.options`.
 * Free-text (`text` / `textarea`) backer answers are never included, preventing
 * backer PII over-exposure in RSC payloads and bounding the map to valid choice
 * options only.
 */
export function chosenOptionsByQuestion(
  responses: readonly Pick<PledgeSurveyResponse, "answers">[],
  questions: readonly Pick<SurveyQuestion, "id" | "type" | "options">[]
): Record<string, string[]> {
  const allowedByChoiceId = new Map<string, Set<string>>()
  for (const q of questions) {
    if (q.type === "choice" && Array.isArray(q.options) && q.options.length > 0) {
      allowedByChoiceId.set(q.id, new Set(q.options))
    }
  }
  if (allowedByChoiceId.size === 0) return {}

  const sets = new Map<string, Set<string>>()
  for (const r of responses) {
    for (const [qid, allowed] of allowedByChoiceId) {
      const value = Object.hasOwn(r.answers, qid) ? r.answers[qid] : undefined
      const trimmed = typeof value === "string" ? value.trim() : ""
      if (!trimmed || !allowed.has(trimmed)) continue
      let set = sets.get(qid)
      if (!set) {
        set = new Set<string>()
        sets.set(qid, set)
      }
      set.add(trimmed)
    }
  }
  const result: Record<string, string[]> = {}
  for (const [qid, set] of sets) {
    result[qid] = [...set]
  }
  return result
}

/** Builds the authenticated owner-only CSV download URL, preserving active tier/status filters. */
export function fulfillmentExportHref(
  campaignId: string,
  filters: Partial<Pick<FulfillmentFilters, "tier" | "status">> = {}
): string {
  const params = new URLSearchParams()
  if (filters.tier) params.set("tier", filters.tier)
  if (filters.status) params.set("status", filters.status)
  const query = params.toString()
  const base = `/quan-ly/chien-dich/${campaignId}/giao-qua/export`
  return query ? `${base}?${query}` : base
}

function shippingFieldsForCsv(address: Record<string, unknown> | null): {
  recipient: string
  phone: string
  address: string
} {
  if (!isPlainObject(address)) return { recipient: "", phone: "", address: "" }
  const text = (v: unknown) =>
    (typeof v === "string" && v.trim() !== "") || typeof v === "number" ? String(v).trim() : ""
  const recipient = text(address.recipient)
  const phone = text(address.phone)
  const parts: string[] = []
  const mainAddress = text(address.address)
  if (mainAddress) parts.push(mainAddress)
  for (const [key, value] of Object.entries(address)) {
    if (key === "recipient" || key === "phone" || key === "address") continue
    const extra = text(value)
    if (extra) parts.push(extra)
  }
  return { recipient, phone, address: parts.join(" · ") }
}

/**
 * Builds the consolidated fulfillment + backer survey CSV matrix (header row + data rows).
 * Pass the result to `buildCsv()` from `@/lib/csv` for UTF-8 BOM + RFC-4180 + formula neutralization.
 */
export function buildFulfillmentCsvRows(params: {
  pledges: readonly FulfillmentPledge[]
  tierTitle: ReadonlyMap<string, string>
  survey: Pick<CampaignSurvey, "questions" | "published_at"> | null
  responsesByContributionId: ReadonlyMap<string, PledgeSurveyResponse>
}): CsvCell[][] {
  const publishedSurvey = params.survey && params.survey.published_at !== null ? params.survey : null
  const includeSurvey = publishedSurvey !== null
  const questions = publishedSurvey ? publishedSurvey.questions : []

  const labelCounts = new Map<string, number>()
  for (const q of questions) {
    labelCounts.set(q.label, (labelCounts.get(q.label) ?? 0) + 1)
  }
  const questionHeaders = questions.map((q) => ((labelCounts.get(q.label) ?? 0) > 1 ? `${q.label} (${q.id})` : q.label))

  const headerRow: CsvCell[] = [
    "Mã cam kết",
    "Người ủng hộ",
    "Ẩn danh công khai",
    "Phần thưởng",
    "Số tiền cam kết (VND)",
    "Số tiền đã nhận (VND)",
    "Người nhận quà",
    "Số điện thoại",
    "Địa chỉ giao quà",
    "Tình trạng giao quà",
    "Ghi chú giao quà",
    "Cập nhật giao quà lúc",
    ...(includeSurvey ? ["Trạng thái khảo sát", "Thời điểm trả lời khảo sát", ...questionHeaders] : []),
  ]

  const dataRows: CsvCell[][] = params.pledges.map((pledge) => {
    const shipping = shippingFieldsForCsv(pledge.shipping_address)
    const response = includeSurvey ? (params.responsesByContributionId.get(pledge.id) ?? null) : null
    const baseRow: CsvCell[] = [
      pledge.reference_code,
      pledge.public_name ?? "Người ủng hộ",
      pledge.is_anonymous ? "Có" : "Không",
      pledge.reward_tier_id ? (params.tierTitle.get(pledge.reward_tier_id) ?? "Phần thưởng") : "Không nhận quà",
      pledge.intended_amount,
      pledge.received_amount,
      shipping.recipient,
      shipping.phone,
      shipping.address,
      fulfillmentLabel(pledge.fulfillment_status),
      pledge.fulfillment_note ?? "",
      pledge.fulfillment_updated_at ? formatDateTime(pledge.fulfillment_updated_at) : "",
    ]
    if (!includeSurvey) return baseRow
    return [
      ...baseRow,
      response ? "Đã trả lời" : "Chưa trả lời",
      response ? formatDateTime(response.updated_at || response.submitted_at) : "",
      ...questions.map((q) => (response ? (response.answers[q.id] ?? "") : "")),
    ]
  })

  return [headerRow, ...dataRows]
}

// ---------------------------------------------------------------------------
// Authenticated RLS data access helpers (explicit column lists, never `*`)
// ---------------------------------------------------------------------------

/** Reads the survey of one campaign under the caller's token (owner, staff, or paid backer if published). */
export async function getCampaignSurvey(db: Db, campaignId: string): Promise<CampaignSurvey | null> {
  const { data, error } = await db
    .from("campaign_surveys")
    .select(CAMPAIGN_SURVEY_COLUMNS)
    .eq("campaign_id", campaignId)
    .maybeSingle()
  if (error) throw error
  return data ? toCampaignSurvey(data as unknown as Record<string, unknown>) : null
}

/** Counts recorded responses for a campaign under the caller's token (owner or finance/admin staff). */
export async function countCampaignSurveyResponses(db: Db, campaignId: string): Promise<number> {
  const { count, error } = await db
    .from("pledge_survey_responses")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
  if (error) throw error
  return typeof count === "number" ? count : 0
}

/**
 * Loads responses for a specific list of `contributionIds` of a campaign under the caller's token.
 * Chunks `.in()` queries to avoid PostgREST URL-length limits and NEVER selects `user_id`.
 */
export async function listCampaignSurveyResponses(
  db: Db,
  campaignId: string,
  contributionIds: readonly string[]
): Promise<Map<string, PledgeSurveyResponse>> {
  const uniqueIds = [...new Set(contributionIds)]
  const result = new Map<string, PledgeSurveyResponse>()
  if (uniqueIds.length === 0) return result

  for (let i = 0; i < uniqueIds.length; i += QUERY_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + QUERY_CHUNK_SIZE)
    const { data, error } = await db
      .from("pledge_survey_responses")
      .select(SURVEY_RESPONSE_COLUMNS)
      .eq("campaign_id", campaignId)
      .in("contribution_id", chunk)
    if (error) throw error
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const parsed = toSurveyResponse(row)
      result.set(parsed.contribution_id, parsed)
    }
  }
  return result
}

/**
 * Loads all recorded responses of a campaign (paginated, bounded by `maxRows`) under the caller's token.
 * Used by the Survey Builder to mark answered questions/options as locked.
 */
export async function listAllCampaignSurveyResponses(
  db: Db,
  campaignId: string,
  maxRows = SURVEY_EXPORT_MAX_ROWS
): Promise<PledgeSurveyResponse[]> {
  const rows: PledgeSurveyResponse[] = []
  const pageSize = Math.min(SURVEY_EXPORT_BATCH_SIZE, Math.max(1, maxRows))
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1)
    const { data, error } = await db
      .from("pledge_survey_responses")
      .select(SURVEY_RESPONSE_COLUMNS)
      .eq("campaign_id", campaignId)
      .order("submitted_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, end)
    if (error?.code === "PGRST103") break
    if (error) throw error
    const batch = ((data ?? []) as unknown as Record<string, unknown>[]).map(toSurveyResponse)
    rows.push(...batch)
    if (batch.length < pageSize) break
  }
  return rows
}

/** Reads the signed-in backer's response for one pledge under RLS (never selects `user_id`). */
export async function getPledgeSurveyResponse(db: Db, contributionId: string): Promise<PledgeSurveyResponse | null> {
  const { data, error } = await db
    .from("pledge_survey_responses")
    .select(SURVEY_RESPONSE_COLUMNS)
    .eq("contribution_id", contributionId)
    .maybeSingle()
  if (error) throw error
  return data ? toSurveyResponse(data as unknown as Record<string, unknown>) : null
}

/**
 * Loads published, open surveys for a set of campaigns under the backer's token.
 * Used by `/quan-ly/dong-gop` to display pending-survey banners for every
 * eligible paid pledge regardless of `'survey_ready'` notice delivery.
 */
export async function listOpenSurveysForCampaigns(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, CampaignSurvey>> {
  const uniqueIds = [...new Set(campaignIds)]
  const result = new Map<string, CampaignSurvey>()
  if (uniqueIds.length === 0) return result

  for (let i = 0; i < uniqueIds.length; i += QUERY_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + QUERY_CHUNK_SIZE)
    const { data, error } = await db
      .from("campaign_surveys")
      .select(CAMPAIGN_SURVEY_COLUMNS)
      .in("campaign_id", chunk)
      .not("published_at", "is", null)
      .is("closed_at", null)
    if (error) throw error
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const survey = toCampaignSurvey(row)
      result.set(survey.campaign_id, survey)
    }
  }
  return result
}

/**
 * Returns the set of `contribution_id` values among `contributionIds` that already
 * have a saved survey response under the backer's token.
 */
export async function listRespondedContributionIds(db: Db, contributionIds: readonly string[]): Promise<Set<string>> {
  const uniqueIds = [...new Set(contributionIds)]
  const responded = new Set<string>()
  if (uniqueIds.length === 0) return responded

  for (let i = 0; i < uniqueIds.length; i += QUERY_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + QUERY_CHUNK_SIZE)
    const { data, error } = await db
      .from("pledge_survey_responses")
      .select("contribution_id")
      .in("contribution_id", chunk)
    if (error) throw error
    for (const row of (data ?? []) as unknown as { contribution_id?: unknown }[]) {
      if (typeof row.contribution_id === "string") responded.add(row.contribution_id)
    }
  }
  return responded
}
