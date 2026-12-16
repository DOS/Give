import { formatTemplateGoal } from "@/lib/campaign-templates"
import type { CampaignType } from "@/lib/campaigns"
import { parseVnd } from "@/lib/format"
import { safeReturnPath } from "@/lib/return-path"

export type LaunchDraftKind = "charity" | "creative"

export const MAX_LAUNCH_DRAFT_TITLE_LENGTH = 120
export const MAX_LAUNCH_DRAFT_GOAL_DIGITS = 12
export const MAX_LAUNCH_DRAFT_GOAL_VND = 999_999_999_999

export interface SanitizedLaunchDraft {
  kind: LaunchDraftKind
  campaignType: CampaignType
  title: string
  goalVnd: number | null
  formattedGoal: string
  hasUserChoices: boolean
}

function firstParam(raw: string | string[] | null | undefined): string {
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : ""
  return typeof raw === "string" ? raw : ""
}

/** Maps public query `kind` (`charity` | `creative`, or `give` | `back`) to canonical kind. */
export function parseLaunchDraftKind(raw: string | string[] | null | undefined): LaunchDraftKind {
  const normalized = firstParam(raw).trim().toLowerCase()
  if (normalized === "creative" || normalized === "back") return "creative"
  return "charity"
}

export function launchKindToCampaignType(kind: LaunchDraftKind): CampaignType {
  return kind === "creative" ? "back" : "give"
}

function stripControlChars(value: string): string {
  let out = ""
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    out += code <= 0x1f || code === 0x7f ? " " : value[i]
  }
  return out
}

/**
 * Strips ASCII control characters, normalizes whitespace, and bounds length to
 * `MAX_LAUNCH_DRAFT_TITLE_LENGTH` (120 chars, matching `newCampaignSchema`).
 */
export function sanitizeLaunchDraftTitle(raw: string | string[] | null | undefined): string {
  const collapsed = stripControlChars(firstParam(raw)).replace(/\s+/g, " ")
  return collapsed.trim().slice(0, MAX_LAUNCH_DRAFT_TITLE_LENGTH)
}

/**
 * Parses a positive whole-VND goal from query params (`"50000000"` or `"50.000.000"`),
 * rejecting zero, negative, non-integer, or >12-digit numbers.
 */
export function parseLaunchDraftGoal(raw: string | string[] | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 && raw <= MAX_LAUNCH_DRAFT_GOAL_VND ? raw : null
  }
  const text = firstParam(raw).trim()
  if (!text) return null
  const parsed = parseVnd(text)
  if (parsed === null || parsed <= 0 || parsed > MAX_LAUNCH_DRAFT_GOAL_VND) return null
  return parsed
}

/** Parses live numeric typing inside the Step 1 goal input (up to 12 digits). */
export function parseGoalTypingDigits(raw: string): number | null {
  const digits = raw.replace(/\D/g, "").slice(0, MAX_LAUNCH_DRAFT_GOAL_DIGITS)
  if (!digits) return null
  const value = Number(digits)
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_LAUNCH_DRAFT_GOAL_VND ? value : null
}

/**
 * Whitelists and sanitizes only non-sensitive Step 1 draft fields (`kind`, `title`, `goal`)
 * from `/tao-chien-dich` searchParams. Unknown params, tokens, or PII keys are ignored.
 */
export function parseLaunchDraftSearchParams(
  params?: Record<string, string | string[] | undefined>
): SanitizedLaunchDraft {
  const kind = parseLaunchDraftKind(params?.kind ?? params?.type)
  const campaignType = launchKindToCampaignType(kind)
  const title = sanitizeLaunchDraftTitle(params?.title)
  const goalVnd = parseLaunchDraftGoal(params?.goal)
  const formattedGoal = goalVnd !== null ? formatTemplateGoal(goalVnd) : ""

  return {
    kind,
    campaignType,
    title,
    goalVnd,
    formattedGoal,
    hasUserChoices: kind === "creative" || title.length > 0 || goalVnd !== null,
  }
}

/**
 * Builds a guaranteed same-origin relative `/tao-chien-dich` return path carrying only
 * sanitized, length-bounded non-sensitive draft choices (`kind`, `title`, `goal`).
 * Validated through `safeReturnPath` so open-redirect is structurally impossible.
 */
export function buildLaunchReturnPath(input: {
  kind?: string | null
  title?: string | null
  goal?: string | number | null
}): string {
  const kind = parseLaunchDraftKind(input.kind)
  const title = sanitizeLaunchDraftTitle(input.title)
  const goalVnd =
    typeof input.goal === "string"
      ? (parseLaunchDraftGoal(input.goal) ?? parseGoalTypingDigits(input.goal))
      : parseLaunchDraftGoal(input.goal)

  const query = new URLSearchParams()
  if (kind === "creative" || title.length > 0 || goalVnd !== null) {
    query.set("kind", kind)
  }
  if (title.length > 0) {
    query.set("title", title)
  }
  if (goalVnd !== null) {
    query.set("goal", String(goalVnd))
  }

  const queryString = query.toString()
  const candidate = queryString ? `/tao-chien-dich?${queryString}` : "/tao-chien-dich"
  const safe = safeReturnPath(candidate)
  return safe.startsWith("/tao-chien-dich") ? safe : "/tao-chien-dich"
}

/** Builds Give's OIDC login URL (`/auth/login?return_path=...`) for the Step 1 draft. */
export function buildLaunchLoginHref(input: {
  kind?: string | null
  title?: string | null
  goal?: string | number | null
}): string {
  const returnPath = buildLaunchReturnPath(input)
  return `/auth/login?return_path=${encodeURIComponent(returnPath)}`
}
