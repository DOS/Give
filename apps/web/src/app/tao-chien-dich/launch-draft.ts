import {
  getCampaignStarterTemplate,
  parseStarterTemplateParam,
  type CampaignStarterTemplateId,
} from "@/lib/campaign-starter-templates"
import { formatTemplateGoal } from "@/lib/campaign-templates"
import type { CampaignType } from "@/lib/campaigns"
import { parseVnd } from "@/lib/format"
import { safeReturnPath } from "@/lib/return-path"

export type LaunchDraftKind = "charity" | "creative"

export const MAX_LAUNCH_DRAFT_TITLE_LENGTH = 120
export const MAX_LAUNCH_DRAFT_SUMMARY_LENGTH = 200
export const MAX_LAUNCH_DRAFT_STORY_LENGTH = 50_000
export const MAX_LAUNCH_DRAFT_GOAL_DIGITS = 12
export const MAX_LAUNCH_DRAFT_GOAL_VND = 999_999_999_999

export const LAUNCH_DRAFT_SESSION_STORAGE_KEY = "give_launch_draft_v1"
export const LAUNCH_DRAFT_SESSION_TTL_MS = 2 * 60 * 60 * 1000
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000

export interface SanitizedLaunchDraft {
  kind: LaunchDraftKind
  campaignType: CampaignType
  title: string
  goalVnd: number | null
  formattedGoal: string
  hasUserChoices: boolean
  hasExplicitKind?: boolean
  starterTemplateId?: CampaignStarterTemplateId | null
  summary?: string
  story?: string
}

export interface StoredLaunchDraftPayload {
  kind: LaunchDraftKind
  title: string
  goalVnd: number | null
  updatedAt: number
  starterTemplateId?: CampaignStarterTemplateId
  summary?: string
  story?: string
}

export interface LaunchDraftSession extends SanitizedLaunchDraft {
  updatedAt: number
}

interface ParsedRawLaunchDraftSession {
  session: LaunchDraftSession | null
  shouldEvict: boolean
}

const launchDraftListeners = new Set<() => void>()

function emitLaunchDraftChange(): void {
  for (const listener of launchDraftListeners) {
    listener()
  }
}

export function subscribeLaunchDraftSession(onStoreChange: () => void): () => void {
  launchDraftListeners.add(onStoreChange)
  return () => {
    launchDraftListeners.delete(onStoreChange)
  }
}

export function noOpSubscribe(): () => void {
  return () => {}
}

export function getClientHydratedSnapshot(): boolean {
  return true
}

export function getServerHydratedSnapshot(): boolean {
  return false
}

export function getServerLaunchDraftSnapshot(): string {
  return ""
}

export function getServerSearchSnapshot(): string {
  return ""
}

export function getBrowserSearchSnapshot(): string {
  try {
    return typeof window !== "undefined" && window.location ? window.location.search : ""
  } catch {
    return ""
  }
}

function firstParam(raw: string | string[] | null | undefined): string {
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : ""
  return typeof raw === "string" ? raw : ""
}

function hasExplicitLaunchKindParam(raw: string | string[] | null | undefined): boolean {
  const normalized = firstParam(raw).trim().toLowerCase()
  return normalized === "charity" || normalized === "creative" || normalized === "give" || normalized === "back"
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

function stripControlCharsPreserveNewlines(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n")
  let out = ""
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i)
    if (code === 0x0a) {
      out += "\n"
    } else {
      out += code <= 0x1f || code === 0x7f ? " " : normalized[i]
    }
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

export function sanitizeLaunchDraftSummary(raw: string | string[] | null | undefined): string {
  const collapsed = stripControlChars(firstParam(raw)).replace(/\s+/g, " ")
  return collapsed.trim().slice(0, MAX_LAUNCH_DRAFT_SUMMARY_LENGTH)
}

export function sanitizeLaunchDraftStory(raw: string | string[] | null | undefined): string {
  const cleaned = stripControlCharsPreserveNewlines(firstParam(raw))
  return cleaned.trim().slice(0, MAX_LAUNCH_DRAFT_STORY_LENGTH)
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
 * from `/tao-chien-dich` searchParams (preserving legacy `?title=` backward compatibility).
 * Unknown params, tokens, or PII keys are ignored.
 */
export function parseLaunchDraftSearchParams(
  params?: Record<string, string | string[] | undefined>
): SanitizedLaunchDraft {
  const rawKindParam = params?.kind ?? params?.type
  const hasExplicitKind = hasExplicitLaunchKindParam(rawKindParam)
  const kind = parseLaunchDraftKind(rawKindParam)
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
    hasExplicitKind,
  }
}

function parseRawLaunchDraftSession(raw: string, nowMs?: number): ParsedRawLaunchDraftSession {
  if (!raw) return { session: null, shouldEvict: false }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { session: null, shouldEvict: true }
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { session: null, shouldEvict: true }
  }

  const record = parsed as Record<string, unknown>
  const updatedAt = record.updatedAt
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt) || updatedAt <= 0) {
    return { session: null, shouldEvict: true }
  }

  if (typeof nowMs === "number" && Number.isFinite(nowMs)) {
    const ageMs = nowMs - updatedAt
    if (ageMs > LAUNCH_DRAFT_SESSION_TTL_MS || ageMs < -MAX_FUTURE_CLOCK_SKEW_MS) {
      return { session: null, shouldEvict: true }
    }
  }

  const kind = parseLaunchDraftKind(typeof record.kind === "string" ? record.kind : undefined)
  const campaignType = launchKindToCampaignType(kind)
  const title = sanitizeLaunchDraftTitle(typeof record.title === "string" ? record.title : undefined)
  const goalVnd = parseLaunchDraftGoal(
    typeof record.goalVnd === "number" || typeof record.goalVnd === "string" ? record.goalVnd : undefined
  )
  const formattedGoal = goalVnd !== null ? formatTemplateGoal(goalVnd) : ""
  const starterTemplateId = getCampaignStarterTemplate(record.starterTemplateId)?.id ?? null
  const summary = sanitizeLaunchDraftSummary(typeof record.summary === "string" ? record.summary : undefined)
  const story = sanitizeLaunchDraftStory(typeof record.story === "string" ? record.story : undefined)
  const hasUserChoices =
    kind === "creative" ||
    title.length > 0 ||
    goalVnd !== null ||
    starterTemplateId !== null ||
    summary.length > 0 ||
    story.length > 0

  if (!hasUserChoices) {
    return { session: null, shouldEvict: true }
  }

  return {
    session: {
      kind,
      campaignType,
      title,
      goalVnd,
      formattedGoal,
      hasUserChoices,
      ...(starterTemplateId ? { starterTemplateId } : {}),
      ...(summary ? { summary } : {}),
      ...(story ? { story } : {}),
      updatedAt,
    },
    shouldEvict: false,
  }
}

/**
 * Clears any stored Step 1 campaign launch draft from same-tab `sessionStorage`.
 * Private-browsing / storage-exception safe (`DOS/Give#819`).
 */
export function clearLaunchDraftSession(): boolean {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return false
    window.sessionStorage.removeItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)
    emitLaunchDraftChange()
    return true
  } catch {
    return false
  }
}

/**
 * Writes sanitized Step 1 campaign launch draft choices (`{ kind, title, goalVnd, updatedAt }`)
 * into same-tab `sessionStorage` so free-form titles survive navigation and DOS.Me OIDC
 * `/auth/login` redirects without touching URL query strings, server logs, browser history,
 * or `Referer` headers (`DOS/Give#819`).
 */
export function writeLaunchDraftSession(
  input: {
    kind?: string | null
    title?: string | null
    goal?: string | number | null
    goalVnd?: string | number | null
    starterTemplateId?: CampaignStarterTemplateId | null
    summary?: string | null
    story?: string | null
  },
  options?: { nowMs?: number }
): boolean {
  const kind = parseLaunchDraftKind(input.kind)
  const title = sanitizeLaunchDraftTitle(input.title)
  const rawGoal = input.goalVnd !== undefined ? input.goalVnd : input.goal
  const goalVnd = parseLaunchDraftGoal(rawGoal)
  const starterTemplateId = getCampaignStarterTemplate(input.starterTemplateId)?.id ?? null
  const summary = sanitizeLaunchDraftSummary(input.summary)
  const story = sanitizeLaunchDraftStory(input.story)
  const hasUserChoices =
    kind === "creative" ||
    title.length > 0 ||
    goalVnd !== null ||
    starterTemplateId !== null ||
    summary.length > 0 ||
    story.length > 0

  if (!hasUserChoices) {
    return clearLaunchDraftSession()
  }

  const rawNow = typeof options?.nowMs === "number" && Number.isFinite(options.nowMs) ? options.nowMs : Date.now()
  const updatedAt = Math.trunc(rawNow)

  const payload: StoredLaunchDraftPayload = {
    kind,
    title,
    goalVnd,
    updatedAt,
    ...(starterTemplateId ? { starterTemplateId } : {}),
    ...(summary ? { summary } : {}),
    ...(story ? { story } : {}),
  }

  try {
    if (typeof window === "undefined" || !window.sessionStorage) return false
    window.sessionStorage.setItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY, JSON.stringify(payload))
    emitLaunchDraftChange()
    return true
  } catch {
    return false
  }
}

/**
 * Reads and validates the same-tab `sessionStorage` launch draft, automatically evicting
 * expired (>2h TTL) or malformed entries and degrading gracefully to `null` when storage
 * access throws in private browsing (`DOS/Give#819`).
 */
export function readLaunchDraftSession(options?: { nowMs?: number }): LaunchDraftSession | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null
    const raw = window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)
    if (!raw) return null
    const nowMs = typeof options?.nowMs === "number" && Number.isFinite(options.nowMs) ? options.nowMs : Date.now()
    const { session, shouldEvict } = parseRawLaunchDraftSession(raw, nowMs)
    if (shouldEvict) {
      clearLaunchDraftSession()
    }
    return session
  } catch {
    return null
  }
}

/**
 * External-store client snapshot reader for `useSyncExternalStore`. Filters out expired or
 * malformed `sessionStorage` payloads outside React render so `useMemo` remains 100% pure.
 */
export function readAvailableLaunchDraftSnapshot(): string {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return ""
    const raw = window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)
    if (!raw) return ""
    const { session } = parseRawLaunchDraftSession(raw, Date.now())
    return session ? raw : ""
  } catch {
    return ""
  }
}

function resolvePreferredLaunchKind(input: {
  initialKind?: LaunchDraftKind
  hasExplicitInitialKind?: boolean
  locationKindRaw: string | null
  hasLocationKind: boolean
  fallbackKind?: LaunchDraftKind
}): LaunchDraftKind {
  if ((input.hasExplicitInitialKind || input.initialKind === "creative") && input.initialKind) {
    return input.initialKind
  }
  if (input.hasLocationKind) {
    return parseLaunchDraftKind(input.locationKindRaw)
  }
  return input.fallbackKind ?? input.initialKind ?? "charity"
}

/**
 * Pure render-safe merger combining server `initialDraft` (`searchParams`), optional legacy
 * client `window.location.search`, `sessionStorage` snapshot (`DOS/Give#819`), and an
 * optional allowlisted `?template=` starter template fallback (`DOS/Give#1427`) that never
 * overwrites explicit URL choices or an existing `sessionStorage` draft.
 */
export function mergeLaunchDraftSnapshot(
  initialDraft: SanitizedLaunchDraft,
  rawSessionSnapshot: string,
  browserSearch = "",
  initialTemplateId?: CampaignStarterTemplateId | null
): SanitizedLaunchDraft {
  const { session } = rawSessionSnapshot ? parseRawLaunchDraftSession(rawSessionSnapshot) : { session: null }
  const searchParams = browserSearch ? new URLSearchParams(browserSearch) : null
  const locationKindRaw = searchParams ? (searchParams.get("kind") ?? searchParams.get("type")) : null
  const hasLocationKind = hasExplicitLaunchKindParam(locationKindRaw)
  const locationTitle = searchParams ? sanitizeLaunchDraftTitle(searchParams.get("title")) : ""
  const locationGoal = searchParams ? parseLaunchDraftGoal(searchParams.get("goal")) : null
  const locationTemplateId = searchParams ? parseStarterTemplateParam(searchParams.get("template") ?? undefined) : null

  const resolvedTemplateId = initialTemplateId ?? locationTemplateId ?? null
  const candidateStarter = resolvedTemplateId ? getCampaignStarterTemplate(resolvedTemplateId) : null

  const hasExplicitContentChoices =
    initialDraft.title.length > 0 ||
    initialDraft.goalVnd !== null ||
    Boolean(initialDraft.starterTemplateId) ||
    Boolean(initialDraft.summary?.trim()) ||
    Boolean(initialDraft.story?.trim()) ||
    locationTitle.length > 0 ||
    locationGoal !== null

  const explicitKind: LaunchDraftKind | null =
    initialDraft.hasExplicitKind || initialDraft.kind === "creative"
      ? initialDraft.kind
      : hasLocationKind
        ? parseLaunchDraftKind(locationKindRaw)
        : null
  const explicitKindConflictsWithStarter =
    explicitKind !== null &&
    candidateStarter !== null &&
    launchKindToCampaignType(explicitKind) !== candidateStarter.type

  const initialStarter =
    !session && !hasExplicitContentChoices && !explicitKindConflictsWithStarter ? candidateStarter : null

  if (initialStarter) {
    const kind: LaunchDraftKind = initialStarter.type === "back" ? "creative" : "charity"
    return {
      kind,
      campaignType: initialStarter.type,
      title: initialStarter.title,
      goalVnd: initialStarter.goalAmount,
      formattedGoal: formatTemplateGoal(initialStarter.goalAmount),
      hasUserChoices: true,
      hasExplicitKind: explicitKind !== null,
      starterTemplateId: initialStarter.id,
      summary: initialStarter.summary,
      story: initialStarter.story,
    }
  }

  if (!rawSessionSnapshot && !browserSearch) {
    return initialDraft
  }

  const useInitialKind = Boolean(initialDraft.hasExplicitKind) || initialDraft.kind === "creative"
  const kind = resolvePreferredLaunchKind({
    initialKind: initialDraft.kind,
    hasExplicitInitialKind: useInitialKind,
    locationKindRaw,
    hasLocationKind,
    fallbackKind: session?.kind,
  })
  const campaignType = launchKindToCampaignType(kind)
  const title = initialDraft.title || locationTitle || session?.title || ""
  const goalVnd = initialDraft.goalVnd ?? locationGoal ?? session?.goalVnd ?? null
  const formattedGoal = goalVnd !== null ? formatTemplateGoal(goalVnd) : ""
  const starterTemplateId = initialDraft.starterTemplateId ?? session?.starterTemplateId ?? null
  const summary = initialDraft.summary || session?.summary || ""
  const story = initialDraft.story || session?.story || ""
  const hasUserChoices =
    kind === "creative" ||
    title.length > 0 ||
    goalVnd !== null ||
    starterTemplateId !== null ||
    summary.length > 0 ||
    story.length > 0

  return {
    kind,
    campaignType,
    title,
    goalVnd,
    formattedGoal,
    hasUserChoices,
    hasExplicitKind: useInitialKind || hasLocationKind,
    ...(starterTemplateId ? { starterTemplateId } : {}),
    ...(summary ? { summary } : {}),
    ...(story ? { story } : {}),
  }
}

/**
 * Strips legacy `?title=...` parameters from the browser address bar via
 * `window.history.replaceState` while preserving pathname, remaining params (`kind`, `goal`),
 * hash, and Next.js history state (`DOS/Give#819`).
 */
export function scrubLegacyLaunchTitleFromLocation(): boolean {
  try {
    if (typeof window === "undefined" || !window.location || typeof window.history?.replaceState !== "function") {
      return false
    }
    const params = new URLSearchParams(window.location.search)
    if (!params.has("title")) return false
    params.delete("title")
    const nextQuery = params.toString()
    const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}${window.location.hash}`
    window.history.replaceState(window.history.state, "", nextUrl)
    return true
  } catch {
    return false
  }
}

/**
 * Consumes any legacy `?title=...` bookmark parameter into same-tab `sessionStorage` and
 * immediately scrubs `title` from the browser address bar (`DOS/Give#819`).
 */
export function persistAndScrubLegacyUrlTitle(initialDraft?: Partial<SanitizedLaunchDraft>): boolean {
  const locationSearch = getBrowserSearchSnapshot()
  const locationParams = locationSearch ? new URLSearchParams(locationSearch) : null
  if (!locationParams?.has("title")) return false

  const locationLegacyTitle = sanitizeLaunchDraftTitle(locationParams.get("title"))
  const legacyTitle = locationLegacyTitle || sanitizeLaunchDraftTitle(initialDraft?.title)

  if (legacyTitle.length > 0) {
    const existing = readLaunchDraftSession()
    const locationKindRaw = locationParams.get("kind") ?? locationParams.get("type")
    const hasLocationKind = hasExplicitLaunchKindParam(locationKindRaw)
    const kind = resolvePreferredLaunchKind({
      initialKind: initialDraft?.kind,
      hasExplicitInitialKind: Boolean(initialDraft?.hasExplicitKind),
      locationKindRaw,
      hasLocationKind,
      fallbackKind: existing?.kind,
    })
    const locationGoal = parseLaunchDraftGoal(locationParams.get("goal"))
    const goalVnd = initialDraft?.goalVnd ?? locationGoal ?? existing?.goalVnd ?? null

    const existingStarter = existing?.starterTemplateId ? getCampaignStarterTemplate(existing.starterTemplateId) : null
    const preservedStarterId =
      existingStarter && existingStarter.type === launchKindToCampaignType(kind) ? existingStarter.id : null
    const preservedSummary = existing?.summary ?? ""
    const preservedStory = existing?.story ?? ""

    const alreadyStored =
      existing !== null &&
      existing.kind === kind &&
      existing.title === legacyTitle &&
      existing.goalVnd === goalVnd &&
      (existing.starterTemplateId ?? null) === preservedStarterId &&
      (existing.summary ?? "") === preservedSummary &&
      (existing.story ?? "") === preservedStory

    if (!alreadyStored) {
      writeLaunchDraftSession({
        kind,
        title: legacyTitle,
        goalVnd,
        starterTemplateId: preservedStarterId,
        summary: preservedSummary,
        story: preservedStory,
      })
    }
  }

  return scrubLegacyLaunchTitleFromLocation()
}

/**
 * Builds a guaranteed same-origin relative `/tao-chien-dich` return path carrying ONLY
 * structured non-PII draft parameters (`kind`, `goal`). Free-form `title` is handed off via
 * same-tab `sessionStorage` (`DOS/Give#819`) and never placed into URLs.
 * Validated through `safeReturnPath` so open-redirect is structurally impossible.
 */
export function buildLaunchReturnPath(input: {
  kind?: string | null
  title?: string | null
  goal?: string | number | null
  explicitKind?: boolean
}): string {
  const kind = parseLaunchDraftKind(input.kind)
  const hasTitle = sanitizeLaunchDraftTitle(input.title).length > 0
  const goalVnd = parseLaunchDraftGoal(input.goal)

  const query = new URLSearchParams()
  if (kind === "creative" || input.explicitKind || hasTitle || goalVnd !== null) {
    query.set("kind", kind)
  }
  if (goalVnd !== null) {
    query.set("goal", String(goalVnd))
  }

  const queryString = query.toString()
  const candidate = queryString ? `/tao-chien-dich?${queryString}` : "/tao-chien-dich"
  const safe = safeReturnPath(candidate)
  return safe.startsWith("/tao-chien-dich") ? safe : "/tao-chien-dich"
}

/**
 * Builds Give's OIDC login URL (`/auth/login?return_path=...`) for the Step 1 draft,
 * carrying only structured `kind` and `goal` params and never embedding `?title=`.
 */
export function buildLaunchLoginHref(input: {
  kind?: string | null
  title?: string | null
  goal?: string | number | null
  explicitKind?: boolean
}): string {
  const returnPath = buildLaunchReturnPath(input)
  return `/auth/login?return_path=${encodeURIComponent(returnPath)}`
}
