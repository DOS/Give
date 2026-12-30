import {
  clampDurationDays,
  CSR_RATIO_OPTIONS,
  CSR_SECTOR_PRESETS,
  type CsrRatioPresetId,
  type CsrSectorPresetId,
  formatBigIntVnd,
  getCsrSectorPreset,
  parseVndBigInt,
} from "@/lib/csr-proposal"
import type { SponsorBudgetTier } from "@/lib/partner-inquiry"

/**
 * Pure Zero-PII Corporate CSR 1:1 Funnel Helpers (`DOS/Give#799`).
 *
 * Connects `/doanh-nghiep` (`SponsorMatchCalculator` & `PilotInquiryFormClient`)
 * and `/de-xuat-csr` (`CsrProposalClient`) while enforcing Give's strict
 * Decree 13/2023/NĐ-CP privacy invariant:
 * - ONLY the 6 allowlisted non-PII scenario parameters (`sector`, `cap`, `goal`,
 *   `ratio`, `title`, `days`) are ever parsed from or serialized into URLs or
 *   in-page custom events.
 * - Company names, organizer names, contact person names, emails, and phone
 *   numbers are NEVER accepted, read, or emitted in query strings or Web Storage.
 */

export const CSR_FUNNEL_PARAM_KEYS = ["sector", "cap", "goal", "ratio", "title", "days"] as const
export type CsrFunnelParamKey = (typeof CSR_FUNNEL_PARAM_KEYS)[number]

export const CSR_FUNNEL_PREFILL_EVENT = "give:csr-pilot-prefill"

export const MAX_CSR_FUNNEL_VND = BigInt("999999999999999")
export const MAX_CSR_FUNNEL_TITLE_LENGTH = 120

const VALID_SECTOR_IDS = new Set<string>(CSR_SECTOR_PRESETS.map((preset) => preset.id))
const VALID_RATIO_IDS = new Set<string>(CSR_RATIO_OPTIONS.map((option) => option.id))

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]/g
const FUNNEL_DATE_RANGE_RE =
  /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*[-–]\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?![\d/.-])/g
const FUNNEL_GROUPED_VND_RE = /(?<![\d.,+])[1-9]\d{0,2}(?:[.,]\d{3})+(?![\d.,])/g
const FUNNEL_PII_LABEL_BEFORE_RE =
  /(?:(?<!\p{L})(?:số\s+tài\s+khoản|so\s+tai\s+khoan|tài\s+khoản|tai\s+khoan|số\s*TK|so\s*TK|SOTK|STK|TK|ACC|CCCD|CMND|ĐTDĐ|DTDD|SĐT|SDT|ĐT|DT|TEL|PHONE|HOTLINE)(?:\s+(?:số|so))?)(?:\s*[:#.\-=])?\s*$/iu
const LONG_DIGIT_RUN_RE = /(?<!\d)\d{8,}(?!\d)/
const VN_PHONE_LIKE_RE = /(?<![\d+])(?:\+?84|0)(?:[\s.()-]*\d){8,11}(?!\d)/
const INTL_PHONE_LIKE_RE = /(?<!\d)(?:\(\s*\+[1-9]\d{0,2}\s*\)|\+[1-9]|00[1-9])(?:[ \t.()-]{0,3}\d){7,14}(?!\d)/
const AREA_CODE_PHONE_LIKE_RE = /(?<!\d)\(\s*\d{2,4}\s*\)[ \t.-]*\d{3,4}[ \t.-]+\d{3,4}(?!\d)/

export interface CsrFunnelScenario {
  readonly sector?: CsrSectorPresetId
  readonly cap?: bigint
  readonly goal?: bigint
  readonly ratio?: CsrRatioPresetId
  readonly title?: string
  readonly days?: number
}

export interface CsrFunnelScenarioInput {
  readonly sector?: string | null
  readonly cap?: bigint | number | string | null
  readonly goal?: bigint | number | string | null
  readonly ratio?: string | null
  readonly title?: string | null
  readonly days?: number | string | null
}

export function isCsrSectorPresetId(value: unknown): value is CsrSectorPresetId {
  return typeof value === "string" && VALID_SECTOR_IDS.has(value)
}

export function isCsrRatioPresetId(value: unknown): value is CsrRatioPresetId {
  return typeof value === "string" && VALID_RATIO_IDS.has(value)
}

/**
 * Sanitizes a public campaign title for URL scenario handoff.
 *
 * Strips control characters and HTML angle brackets, clamps to 120 chars, and
 * drops the title completely if it appears to contain an email address (`@`) or
 * phone number sequence (Decree 13 defense-in-depth).
 */
export function sanitizeCsrFunnelTitle(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const normalized = raw.replace(CONTROL_CHARS_RE, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim()

  if (!normalized || normalized.includes("@")) return undefined
  const withoutSafeRangesAndVnd = normalized
    .replace(new RegExp(FUNNEL_DATE_RANGE_RE.source, FUNNEL_DATE_RANGE_RE.flags), " ")
    .replace(new RegExp(FUNNEL_GROUPED_VND_RE.source, FUNNEL_GROUPED_VND_RE.flags), (match, ...args) => {
      const offset = args[args.length - 2] as number
      const before = normalized.slice(Math.max(0, offset - 40), offset)
      return FUNNEL_PII_LABEL_BEFORE_RE.test(before) ? match : " "
    })
  if (LONG_DIGIT_RUN_RE.test(withoutSafeRangesAndVnd)) return undefined
  if (VN_PHONE_LIKE_RE.test(withoutSafeRangesAndVnd)) return undefined
  if (INTL_PHONE_LIKE_RE.test(withoutSafeRangesAndVnd)) return undefined
  if (AREA_CODE_PHONE_LIKE_RE.test(withoutSafeRangesAndVnd)) return undefined

  const cleaned = normalized.slice(0, MAX_CSR_FUNNEL_TITLE_LENGTH).trim()
  return cleaned || undefined
}

/**
 * Parses a positive integer VND value (`1` .. `999_999_999_999_999`), rejecting
 * zero, negatives, decimals, malformed strings, and oversized values.
 */
export function parseCsrPositiveVnd(value: unknown): bigint | undefined {
  if (typeof value === "bigint") {
    return value > BigInt(0) && value <= MAX_CSR_FUNNEL_VND ? value : undefined
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) return undefined
    const asBigInt = BigInt(value)
    return asBigInt <= MAX_CSR_FUNNEL_VND ? asBigInt : undefined
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!trimmed || trimmed.startsWith("-") || trimmed.startsWith("+")) return undefined
    const parsed = parseVndBigInt(trimmed)
    return parsed > BigInt(0) && parsed <= MAX_CSR_FUNNEL_VND ? parsed : undefined
  }
  return undefined
}

/**
 * Parses a positive campaign duration and clamps it into Decree 93 bounds (`7..90`).
 */
export function parseCsrDurationDays(value: unknown): number | undefined {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) return undefined
    return clampDurationDays(value)
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!/^[1-9][0-9]{0,3}$/.test(trimmed)) return undefined
    return clampDurationDays(Number.parseInt(trimmed, 10))
  }
  return undefined
}

/**
 * Extracts and validates ONLY the 6 allowlisted non-PII CSR scenario fields,
 * discarding any extra or PII keys that might exist on an untrusted object.
 */
export function normalizeCsrFunnelScenario(
  input: CsrFunnelScenarioInput | Record<string, unknown> | null | undefined
): CsrFunnelScenario {
  if (!input || typeof input !== "object") return {}

  const raw = input as Record<string, unknown>
  const sector = isCsrSectorPresetId(raw.sector) ? raw.sector : undefined
  const cap = parseCsrPositiveVnd(raw.cap)
  const goal = parseCsrPositiveVnd(raw.goal)
  const ratio = isCsrRatioPresetId(raw.ratio) ? raw.ratio : undefined
  const title = sanitizeCsrFunnelTitle(raw.title)
  const days = parseCsrDurationDays(raw.days)

  return {
    ...(sector !== undefined ? { sector } : {}),
    ...(cap !== undefined ? { cap } : {}),
    ...(goal !== undefined ? { goal } : {}),
    ...(ratio !== undefined ? { ratio } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(days !== undefined ? { days } : {}),
  }
}

export function hasCsrFunnelScenario(scenario: CsrFunnelScenario | null | undefined): boolean {
  if (!scenario) return false
  return (
    scenario.sector !== undefined ||
    scenario.cap !== undefined ||
    scenario.goal !== undefined ||
    scenario.ratio !== undefined ||
    scenario.title !== undefined ||
    scenario.days !== undefined
  )
}

/**
 * Parses URL search parameters into a validated zero-PII `CsrFunnelScenario`.
 * Any unallowlisted or PII query keys (`companyName`, `email`, `phone`, etc.)
 * are ignored and never read.
 */
export function parseCsrFunnelSearchParams(search: string | URLSearchParams | null | undefined): CsrFunnelScenario {
  if (!search) return {}
  const params = typeof search === "string" ? new URLSearchParams(search) : search

  return normalizeCsrFunnelScenario({
    sector: params.get("sector"),
    cap: params.get("cap"),
    goal: params.get("goal"),
    ratio: params.get("ratio"),
    title: params.get("title"),
    days: params.get("days"),
  })
}

/**
 * Serializes ONLY validated non-PII scenario fields into a fresh `URLSearchParams`.
 */
export function buildCsrFunnelSearchParams(
  input: CsrFunnelScenarioInput | Record<string, unknown> = {}
): URLSearchParams {
  const scenario = normalizeCsrFunnelScenario(input)
  const params = new URLSearchParams()

  if (scenario.sector !== undefined) params.set("sector", scenario.sector)
  if (scenario.cap !== undefined) params.set("cap", scenario.cap.toString())
  if (scenario.goal !== undefined) params.set("goal", scenario.goal.toString())
  if (scenario.ratio !== undefined) params.set("ratio", scenario.ratio)
  if (scenario.title !== undefined) params.set("title", scenario.title)
  if (scenario.days !== undefined) params.set("days", String(scenario.days))

  return params
}

export function buildCsrProposalHref(input: CsrFunnelScenarioInput | Record<string, unknown> = {}): string {
  const query = buildCsrFunnelSearchParams(input).toString()
  return query ? `/de-xuat-csr?${query}` : "/de-xuat-csr"
}

export function buildCsrPilotHref(input: CsrFunnelScenarioInput | Record<string, unknown> = {}): string {
  const query = buildCsrFunnelSearchParams(input).toString()
  return query ? `/doanh-nghiep?${query}#dang-ky` : "/doanh-nghiep#dang-ky"
}

const TIER_50M = BigInt(50_000_000)
const TIER_200M = BigInt(200_000_000)
const TIER_500M = BigInt(500_000_000)

/**
 * Maps a positive VND sponsor cap to the corresponding `SPONSOR_BUDGET_OPTIONS`
 * tier value used by `PilotInquiryFormClient` (`track="sponsor"`).
 */
export function mapCapVndToSponsorScale(capVnd: bigint | number): SponsorBudgetTier {
  let normalized = BigInt(0)
  if (typeof capVnd === "bigint") {
    normalized = capVnd
  } else if (Number.isFinite(capVnd) && capVnd > 0) {
    normalized = BigInt(Math.trunc(capVnd))
  }

  if (normalized < TIER_50M) return "under_50m"
  if (normalized <= TIER_200M) return "50m_200m"
  if (normalized <= TIER_500M) return "200m_500m"
  return "over_500m"
}

/**
 * Builds a concise, zero-PII Vietnamese scenario summary (`10..1500` chars)
 * suitable for prefilling the `notes` textarea in `PilotInquiryFormClient`.
 */
export function buildSponsorPilotNotes(input: CsrFunnelScenarioInput | Record<string, unknown>): string {
  const scenario = normalizeCsrFunnelScenario(input)
  if (!hasCsrFunnelScenario(scenario)) return ""

  const ratioTag = scenario.ratio ? ` (${scenario.ratio})` : ""
  const sectorPart = scenario.sector ? ` — Lĩnh vực ${getCsrSectorPreset(scenario.sector).label}` : ""

  const details: string[] = []
  if (scenario.title) {
    details.push(`chiến dịch "${scenario.title}"`)
  }
  if (scenario.cap !== undefined) {
    details.push(`trần ngân sách đối ứng ${formatBigIntVnd(scenario.cap)}`)
  }
  if (scenario.goal !== undefined) {
    details.push(`mục tiêu cộng đồng ${formatBigIntVnd(scenario.goal)}`)
  }
  if (scenario.days !== undefined) {
    details.push(`thời gian dự kiến ${scenario.days} ngày`)
  }

  const summary =
    details.length > 0
      ? `Kịch bản đối ứng CSR${ratioTag}${sectorPart}: ${details.join(", ")}.`
      : `Kịch bản đối ứng CSR${ratioTag}${sectorPart} trên Give.vn.`

  return summary.slice(0, 1500)
}

/**
 * Dispatches an in-page zero-PII prefill event so `PilotInquiryFormClient` on
 * `/doanh-nghiep` updates immediately without requiring a full page reload.
 */
export function dispatchCsrPilotPrefill(input: CsrFunnelScenarioInput | Record<string, unknown>): CsrFunnelScenario {
  const scenario = normalizeCsrFunnelScenario(input)
  if (typeof window !== "undefined" && hasCsrFunnelScenario(scenario)) {
    window.dispatchEvent(
      new CustomEvent<CsrFunnelScenario>(CSR_FUNNEL_PREFILL_EVENT, {
        detail: scenario,
      })
    )
  }
  return scenario
}
