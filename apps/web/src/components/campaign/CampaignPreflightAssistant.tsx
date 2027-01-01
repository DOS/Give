"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, InfoIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import { PILLAR_LABELS_VI, RISK_LEVEL_LABELS_VI, type RiskLevel, type ScreeningReport } from "@/lib/ai-screening/types"
import { BANKS } from "@/lib/banks"
import {
  CAMPAIGN_PREFLIGHT_DISCLAIMER_VI,
  DECREE93_DISCLOSURE_HEADING_VI,
  evaluateCampaignPreflightLocal,
  parsePreflightVndBigInt,
  type CampaignCoachProvider,
  type CampaignPreflightInput,
  type CampaignPreflightMilestoneInput,
  type CampaignPreflightRequest,
  type CampaignPreflightResponse,
  type CampaignPreflightSurface,
  type CampaignPreflightTier,
  type CampaignPreflightType,
  type PreflightCheckItem,
  type PreflightScreeningSignal,
  type SuggestedFaq,
  type SuggestedMilestone,
} from "@/lib/campaign-preflight"
import { isImeEvent } from "@/lib/keyboard-shortcuts"

export const CAMPAIGN_PREFLIGHT_SECTION_ID = "campaign-preflight-assistant"

export interface CampaignPreflightDraftSnapshot {
  campaignType: CampaignPreflightType
  title: string
  summary?: string
  story?: string
  beneficiaryName?: string
  beneficiaryRelation?: string
  goalAmountVnd?: string | number | null
  startsAt?: string | null
  endsAt?: string | null
  milestones?: CampaignPreflightMilestoneInput[]
  faqCount?: number
}

export interface CampaignPreflightDomTargets {
  titleId?: string
  summaryId?: string
  storyId?: string
  beneficiaryNameId?: string
  beneficiaryRelationId?: string
  goalAmountId?: string
  startsAtId?: string
  endsAtId?: string
  campaignTypeRadioName?: string
  milestoneTitleId?: string
  milestoneTargetId?: string
  milestoneDescriptionId?: string
  faqQuestionId?: string
  faqAnswerId?: string
}

export interface CampaignPreflightAssistantProps {
  surface: CampaignPreflightSurface
  campaignId?: string
  campaignType: CampaignPreflightType
  /**
   * `#264` co-organizer isolation:
   * - `true` (owner or create surface): full owner scope
   * - `false` (accepted co-organizer editor): `content_only` scope, hides all financial inputs
   */
  isOwner?: boolean
  /** Optional count of existing FAQs on `/quan-ly/chien-dich/[id]` (`surface="editor"`). */
  faqCount?: number
  initialDraft: CampaignPreflightDraftSnapshot
  /** Optional reactive overrides (e.g. template summary/story on `/tao-chien-dich`). */
  liveDraft?: Partial<CampaignPreflightDraftSnapshot>
  domTargets?: CampaignPreflightDomTargets
  /** Optional deterministic timestamp for SSR/hydration stability on date checks. */
  nowMs?: number
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
  headingLevel?: "h2" | "h3"
  className?: string
}

interface FieldUndoState {
  previousValue: string
  appliedValue: string
}

interface MilestoneUndoState {
  index: number
  prevTitle: string
  prevTarget: string
  prevDescription: string
}

interface FaqUndoState {
  index: number
  prevQuestion: string
  prevAnswer: string
}

const DEFAULT_CREATE_TARGETS: Required<
  Pick<CampaignPreflightDomTargets, "titleId" | "goalAmountId" | "campaignTypeRadioName">
> = {
  titleId: "title",
  goalAmountId: "goal_amount",
  campaignTypeRadioName: "type",
}

const DEFAULT_EDITOR_TARGETS: Required<Omit<CampaignPreflightDomTargets, "campaignTypeRadioName">> = {
  titleId: "title",
  summaryId: "summary",
  storyId: "story",
  beneficiaryNameId: "beneficiary_name",
  beneficiaryRelationId: "beneficiary_relation",
  goalAmountId: "goal_amount",
  startsAtId: "starts_at",
  endsAtId: "ends_at",
  milestoneTitleId: "milestone_title",
  milestoneTargetId: "milestone_target",
  milestoneDescriptionId: "milestone_description",
  faqQuestionId: "new_faq_question",
  faqAnswerId: "new_faq_answer",
}

const SOURCE_LABELS_VI: Record<PreflightScreeningSignal["source"], string> = {
  rules: "Quy tắc Give",
  give_db: "Dữ liệu Give",
  dosafe: "Hệ thống kiểm tra an toàn",
  ai: "Phân tích AI",
}

const PROVIDER_LABELS_VI: Record<CampaignCoachProvider, string> = {
  dosclaw: "Trợ lý AI Give",
  "ai-gateway": "AI Gateway",
  deterministic: "Quy tắc minh bạch Give",
}

function tierBadgeTone(tier: CampaignPreflightTier): BadgeTone {
  switch (tier) {
    case "ready":
      return "brand"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function tierLabelVi(tier: CampaignPreflightTier): string {
  switch (tier) {
    case "ready":
      return "Sẵn sàng minh bạch"
    case "needs_polish":
      return "Cần hoàn thiện thêm"
    case "incomplete":
      return "Chưa đầy đủ"
  }
}

function tierProgressTone(tier: CampaignPreflightTier): ProgressTone {
  switch (tier) {
    case "ready":
      return "primary"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function riskBadgeTone(level: RiskLevel): BadgeTone {
  switch (level) {
    case "low":
      return "brand"
    case "medium":
      return "warning"
    case "high":
    case "critical":
      return "danger"
  }
}

function dosafeStatusLabelVi(status: ScreeningReport["dosafe"]["status"]): string | null {
  switch (status) {
    case "ok":
      return "Đã đối chiếu qua hệ thống kiểm tra an toàn"
    case "partial":
      return "Đã đối chiếu một phần qua hệ thống kiểm tra an toàn"
    case "unavailable":
      return "Hệ thống kiểm tra an toàn tạm chưa phản hồi"
    case "rate_limited":
      return "Hệ thống kiểm tra an toàn đang giới hạn lưu lượng"
    case "skipped":
      return null
  }
}

/** Formats an integer VND string/number using exact BigInt grouping (zero floats). */
function formatVndExact(value: string | number | null | undefined): string {
  const parsed = parsePreflightVndBigInt(value)
  if (parsed === null) return "—"
  return `${parsed.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")} ₫`
}

function sumMilestonesExact(milestones: readonly SuggestedMilestone[]): string | null {
  if (milestones.length === 0) return null
  let total = 0n
  for (const item of milestones) {
    const parsed = parsePreflightVndBigInt(item.targetAmountVnd)
    if (parsed === null) return null
    total += parsed
  }
  return formatVndExact(total.toString())
}

function setDomControlValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) {
    setter.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

function parseRetryAfterSeconds(headerValue: string | null, bodySeconds?: unknown): number | null {
  if (headerValue) {
    const trimmed = headerValue.trim()
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10)
      if (Number.isFinite(parsed) && parsed > 0) return parsed
    } else {
      const dateMs = Date.parse(trimmed)
      if (Number.isFinite(dateMs)) {
        const diffSec = Math.ceil((dateMs - Date.now()) / 1000)
        if (diffSec > 0) return diffSec
      }
    }
  }
  if (typeof bodySeconds === "number" && Number.isFinite(bodySeconds) && bodySeconds > 0) {
    return Math.ceil(bodySeconds)
  }
  return null
}

function buildCopyMilestonesText(milestones: readonly SuggestedMilestone[]): string {
  return milestones
    .map((m, idx) => `${idx + 1}. ${m.title} — ${formatVndExact(m.targetAmountVnd)}\n   ${m.description}`)
    .join("\n\n")
}

function buildCopyFaqsText(faqs: readonly SuggestedFaq[]): string {
  return faqs.map((faq, idx) => `${idx + 1}. Hỏi: ${faq.question}\n   Đáp: ${faq.answer}`).join("\n\n")
}

function hasDecree93Disclosure(storyText: string, snippet: string): boolean {
  const trimmed = snippet.trim()
  if (!trimmed) return false
  if (storyText.includes(trimmed)) return true
  return trimmed.startsWith(DECREE93_DISCLOSURE_HEADING_VI) && storyText.includes(DECREE93_DISCLOSURE_HEADING_VI)
}

/**
 * Calm, opt-in AI Campaign Pre-Flight & Decree 93/2021 + DOSafe Assistant
 * (`DOS/Give#632`), reusable on both `/tao-chien-dich` (`surface="create"`) and
 * `/quan-ly/chien-dich/[id]` (`surface="editor"`).
 *
 * Invariants:
 * - Strictly client-safe: imports only pure helpers from `@/lib/campaign-preflight`,
 *   `@/lib/banks`, `@/lib/ai-screening/types`, and `@/components/ui/*`.
 * - Single flat `.card p-4 sm:p-6` with internal `border-t border-border` dividers
 *   (zero nested `.card .card`, semantic tokens only, `variant="secondary"` so
 *   page submit buttons remain the sole `.btn-primary`).
 * - Avoids fieldset/details elements, radio-role buttons, and bare phone IDs so
 *   existing `/tao-chien-dich` and `/quan-ly/chien-dich/[id]` DOM selectors stay 100% intact.
 * - Zero network requests while typing (Layer A runs deterministically locally).
 * - Layer B (`POST /api/campaigns/ai-preflight`) is opt-in on explicit button click,
 *   guarded by `AbortController` + monotonic request ID, and honors `#264`
 *   co-organizer isolation (`isOwner=false` => `content_only`, zero financial inputs).
 * - Layer C never silently overwrites organizer text: every suggestion requires
 *   explicit 1-tap "Áp dụng" and offers 1-tap "Hoàn tác".
 */
export function CampaignPreflightAssistant({
  surface,
  campaignId,
  campaignType,
  isOwner = true,
  faqCount,
  initialDraft,
  liveDraft,
  domTargets,
  nowMs,
  fetchImpl,
  headingLevel = "h3",
  className,
}: CampaignPreflightAssistantProps) {
  const baseId = useId()
  const rootRef = useRef<HTMLElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)

  const [stableNowMs] = useState<number>(() => nowMs ?? Date.now())
  const effectiveNowMs = nowMs ?? stableNowMs

  const resolvedTargets = useMemo<CampaignPreflightDomTargets>(() => {
    const defaults = surface === "editor" ? DEFAULT_EDITOR_TARGETS : DEFAULT_CREATE_TARGETS
    return { ...defaults, ...domTargets }
  }, [surface, domTargets])

  const effectiveIsOwner = surface === "create" ? true : isOwner
  const accessScope = effectiveIsOwner ? "full_owner" : "content_only"

  const [domSnapshot, setDomSnapshot] = useState<Partial<CampaignPreflightDraftSnapshot>>({})
  const [checklistOpen, setChecklistOpen] = useState(false)
  const [dosafeDrawerOpen, setDosafeDrawerOpen] = useState(false)

  // Optional DOSafe inputs on `surface="create"` — strictly in component RAM,
  // never persisted to browser storage and never given HTML `name` attributes.
  const [dosafePhone, setDosafePhone] = useState("")
  const [dosafeBankBin, setDosafeBankBin] = useState("")
  const [dosafeAccountNumber, setDosafeAccountNumber] = useState("")
  const [dosafeAccountName, setDosafeAccountName] = useState("")

  // Deep check state
  const [isLoading, setIsLoading] = useState(false)
  const [errorState, setErrorState] = useState<{ tone: "danger" | "warning"; messageVi: string } | null>(null)
  const [response, setResponse] = useState<CampaignPreflightResponse | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  // Layer C explicit Apply / Undo & Copy state
  const [titleUndo, setTitleUndo] = useState<FieldUndoState | null>(null)
  const [summaryUndo, setSummaryUndo] = useState<FieldUndoState | null>(null)
  const [storyUndo, setStoryUndo] = useState<FieldUndoState | null>(null)
  const [decree93Undo, setDecree93Undo] = useState<FieldUndoState | null>(null)
  const [milestoneUndo, setMilestoneUndo] = useState<MilestoneUndoState | null>(null)
  const [faqUndo, setFaqUndo] = useState<FaqUndoState | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const readDraftFromDom = useCallback((): Partial<CampaignPreflightDraftSnapshot> => {
    const doc = rootRef.current?.ownerDocument
    if (!doc) return {}

    const next: Partial<CampaignPreflightDraftSnapshot> = {}

    if (resolvedTargets.campaignTypeRadioName) {
      const checkedRadio = doc.querySelector<HTMLInputElement>(
        `input[type="radio"][name="${resolvedTargets.campaignTypeRadioName}"]:checked`
      )
      if (checkedRadio?.value === "give" || checkedRadio?.value === "back") {
        next.campaignType = checkedRadio.value
      }
    }

    const readValue = (id?: string): string | undefined => {
      if (!id) return undefined
      const el = doc.getElementById(id)
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        return el.value
      }
      return undefined
    }

    const titleVal = readValue(resolvedTargets.titleId)
    if (titleVal !== undefined) next.title = titleVal

    const summaryVal = readValue(resolvedTargets.summaryId)
    if (summaryVal !== undefined) next.summary = summaryVal

    const storyVal = readValue(resolvedTargets.storyId)
    if (storyVal !== undefined) next.story = storyVal

    const benNameVal = readValue(resolvedTargets.beneficiaryNameId)
    if (benNameVal !== undefined) next.beneficiaryName = benNameVal

    const benRelVal = readValue(resolvedTargets.beneficiaryRelationId)
    if (benRelVal !== undefined) next.beneficiaryRelation = benRelVal

    const goalVal = readValue(resolvedTargets.goalAmountId)
    if (goalVal !== undefined) next.goalAmountVnd = goalVal

    const startsVal = readValue(resolvedTargets.startsAtId)
    if (startsVal !== undefined) next.startsAt = startsVal

    const endsVal = readValue(resolvedTargets.endsAtId)
    if (endsVal !== undefined) next.endsAt = endsVal

    return next
  }, [resolvedTargets])

  // Sync live DOM values without making any network requests.
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument
    if (!doc) return

    const syncNow = () => {
      setDomSnapshot(readDraftFromDom())
    }

    syncNow()

    const trackedElements: HTMLElement[] = []
    const ids = [
      resolvedTargets.titleId,
      resolvedTargets.summaryId,
      resolvedTargets.storyId,
      resolvedTargets.beneficiaryNameId,
      resolvedTargets.beneficiaryRelationId,
      resolvedTargets.goalAmountId,
      resolvedTargets.startsAtId,
      resolvedTargets.endsAtId,
    ]
    for (const id of ids) {
      if (!id) continue
      const el = doc.getElementById(id)
      if (el) trackedElements.push(el)
    }

    if (resolvedTargets.campaignTypeRadioName) {
      const radios = doc.querySelectorAll<HTMLInputElement>(
        `input[type="radio"][name="${resolvedTargets.campaignTypeRadioName}"]`
      )
      for (const radio of radios) {
        trackedElements.push(radio)
      }
    }

    for (const el of trackedElements) {
      el.addEventListener("input", syncNow)
      el.addEventListener("change", syncNow)
    }

    return () => {
      for (const el of trackedElements) {
        el.removeEventListener("input", syncNow)
        el.removeEventListener("change", syncNow)
      }
    }
  }, [readDraftFromDom, resolvedTargets, liveDraft])

  // Abort any in-flight request cleanly on unmount.
  useEffect(() => {
    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const effectiveFaqCount = faqCount ?? liveDraft?.faqCount ?? initialDraft.faqCount

  const currentDraft = useMemo<CampaignPreflightInput>(() => {
    const mergedType = domSnapshot.campaignType ?? liveDraft?.campaignType ?? campaignType ?? initialDraft.campaignType
    return {
      surface,
      ...(campaignId ? { campaignId } : {}),
      campaignType: mergedType,
      title: domSnapshot.title ?? liveDraft?.title ?? initialDraft.title,
      summary: domSnapshot.summary ?? liveDraft?.summary ?? initialDraft.summary ?? "",
      story: domSnapshot.story ?? liveDraft?.story ?? initialDraft.story ?? "",
      beneficiaryName: domSnapshot.beneficiaryName ?? liveDraft?.beneficiaryName ?? initialDraft.beneficiaryName ?? "",
      beneficiaryRelation:
        domSnapshot.beneficiaryRelation ?? liveDraft?.beneficiaryRelation ?? initialDraft.beneficiaryRelation ?? "",
      goalAmountVnd: domSnapshot.goalAmountVnd ?? liveDraft?.goalAmountVnd ?? initialDraft.goalAmountVnd ?? "",
      startsAt: domSnapshot.startsAt ?? liveDraft?.startsAt ?? initialDraft.startsAt ?? null,
      endsAt: domSnapshot.endsAt ?? liveDraft?.endsAt ?? initialDraft.endsAt ?? null,
      milestones: liveDraft?.milestones ?? initialDraft.milestones,
      ...(typeof effectiveFaqCount === "number" ? { faqCount: effectiveFaqCount } : {}),
    }
  }, [surface, campaignId, campaignType, initialDraft, liveDraft, domSnapshot, effectiveFaqCount])

  const localEval = useMemo(
    () => evaluateCampaignPreflightLocal(currentDraft, { nowMs: effectiveNowMs }),
    [currentDraft, effectiveNowMs]
  )

  const passedCount = localEval.checks.filter((item) => item.status === "pass").length
  const warnCount = localEval.checks.filter((item) => item.status === "warn").length
  const missingCount = localEval.checks.filter((item) => item.status === "missing").length

  const findTargetControl = useCallback(
    (primaryId?: string, fallbackId?: string): HTMLInputElement | HTMLTextAreaElement | null => {
      const doc = rootRef.current?.ownerDocument
      if (!doc) return null
      for (const id of [primaryId, fallbackId]) {
        if (!id) continue
        const el = doc.getElementById(id)
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          return el
        }
      }
      return null
    },
    []
  )

  const hasSummaryDom = Boolean(resolvedTargets.summaryId && surface === "editor")
  const hasStoryDom = Boolean(resolvedTargets.storyId && surface === "editor")
  const hasMilestoneDom = Boolean(resolvedTargets.milestoneTitleId && surface === "editor")
  const hasFaqDom = Boolean(resolvedTargets.faqQuestionId && surface === "editor")

  const handleCancel = useCallback(() => {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsLoading(false)
    setErrorState(null)
    setStatusAnnouncement("Đã hủy yêu cầu kiểm tra chuyên sâu.")
  }, [])

  const handleDeepCheck = useCallback(async () => {
    // Abort any previous in-flight request and advance monotonic sequence ID.
    abortControllerRef.current?.abort()
    const requestId = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsLoading(true)
    setErrorState(null)
    setStatusAnnouncement("Đang kiểm tra an toàn chuyên sâu bằng AI…")

    // Capture the freshest live DOM values right before issuing the opt-in request.
    const freshDom = readDraftFromDom()
    const mergedType = freshDom.campaignType ?? liveDraft?.campaignType ?? campaignType ?? initialDraft.campaignType

    const rawMilestones = liveDraft?.milestones ?? initialDraft.milestones
    const boundedMilestones = rawMilestones
      ?.filter((m) => m.title.trim().length > 0)
      .slice(0, 12)
      .map((m) => ({
        title: m.title.trim().slice(0, 160),
        targetAmountVnd: m.targetAmountVnd,
        ...(m.description?.trim() ? { description: m.description.trim().slice(0, 1_000) } : {}),
      }))

    const rawStory = freshDom.story ?? liveDraft?.story ?? initialDraft.story
    const rawGoal = freshDom.goalAmountVnd ?? liveDraft?.goalAmountVnd ?? initialDraft.goalAmountVnd
    const boundedFaqCount =
      typeof effectiveFaqCount === "number" && Number.isFinite(effectiveFaqCount)
        ? Math.max(0, Math.trunc(effectiveFaqCount))
        : undefined

    const payload: CampaignPreflightRequest = {
      surface,
      ...(surface === "editor" && campaignId ? { campaignId } : {}),
      campaignType: mergedType,
      title: (freshDom.title ?? liveDraft?.title ?? initialDraft.title ?? "").trim().slice(0, 200),
      summary: (freshDom.summary ?? liveDraft?.summary ?? initialDraft.summary ?? "").trim().slice(0, 500) || undefined,
      story: rawStory ? rawStory.slice(0, 16_000) : undefined,
      beneficiaryName:
        (freshDom.beneficiaryName ?? liveDraft?.beneficiaryName ?? initialDraft.beneficiaryName ?? "")
          .trim()
          .slice(0, 160) || undefined,
      beneficiaryRelation:
        (freshDom.beneficiaryRelation ?? liveDraft?.beneficiaryRelation ?? initialDraft.beneficiaryRelation ?? "")
          .trim()
          .slice(0, 160) || undefined,
      goalAmountVnd: typeof rawGoal === "string" ? rawGoal.trim().slice(0, 32) || undefined : (rawGoal ?? undefined),
      startsAt:
        (freshDom.startsAt ?? liveDraft?.startsAt ?? initialDraft.startsAt ?? "")?.trim().slice(0, 64) || undefined,
      endsAt: (freshDom.endsAt ?? liveDraft?.endsAt ?? initialDraft.endsAt ?? "")?.trim().slice(0, 64) || undefined,
      ...(boundedMilestones && boundedMilestones.length > 0 ? { milestones: boundedMilestones } : {}),
      ...(boundedFaqCount !== undefined ? { faqCount: boundedFaqCount } : {}),
    }

    // Optional DOSafe financial/phone check inputs apply ONLY on `surface="create"` for owners.
    if (surface === "create" && effectiveIsOwner) {
      if (dosafePhone.trim()) payload.phone = dosafePhone.trim()
      if (dosafeBankBin.trim()) payload.bankBin = dosafeBankBin.trim()
      if (dosafeAccountNumber.trim()) payload.accountNumber = dosafeAccountNumber.trim()
      if (dosafeAccountName.trim()) payload.accountName = dosafeAccountName.trim()
    }

    const activeFetch = fetchImpl ?? fetch

    try {
      const res = await activeFetch("/api/campaigns/ai-preflight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      let parsedBody: unknown = null
      try {
        parsedBody = await res.json()
      } catch {
        parsedBody = null
      }

      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }

      const errorBody = parsedBody as { messageVi?: string; retryAfterSeconds?: number } | null

      if (!res.ok) {
        if (res.status === 401) {
          const msg =
            errorBody?.messageVi ||
            "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại (nhớ giữ bản nháp) để chạy kiểm tra AI."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 403) {
          const msg = errorBody?.messageVi || "Bạn không có quyền chạy kiểm tra tiền kiểm AI cho chiến dịch này."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 413) {
          const msg =
            errorBody?.messageVi ||
            "Nội dung bản nháp vượt quá giới hạn tối đa 24 KB. Vui lòng rút gọn nội dung trước khi thử lại."
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 429) {
          const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"), errorBody?.retryAfterSeconds)
          const serverMsg = errorBody?.messageVi?.trim()
          const msg =
            serverMsg ||
            (retryAfter
              ? `Bạn đã đạt giới hạn kiểm tra AI tạm thời. Vui lòng thử lại sau ${retryAfter} giây (bản nháp của bạn vẫn được giữ nguyên).`
              : "Bạn đã đạt giới hạn kiểm tra AI (8 lần mỗi 15 phút). Vui lòng thử lại sau ít phút.")
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        const msg =
          errorBody?.messageVi ||
          "Không thể hoàn tất kiểm tra an toàn AI lúc này. Bản nháp của bạn vẫn được giữ nguyên; vui lòng thử lại sau."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      const data = parsedBody as CampaignPreflightResponse | null
      if (
        !data ||
        !data.local ||
        !data.screening ||
        !data.coach ||
        !Array.isArray(data.screening.signals) ||
        !Array.isArray(data.coach.suggestedMilestones) ||
        !Array.isArray(data.coach.topFixesVi)
      ) {
        const msg = "Phản hồi từ máy chủ kiểm tra AI không đúng định dạng. Vui lòng thử lại sau."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      setResponse(data)
      setTitleUndo(null)
      setSummaryUndo(null)
      setStoryUndo(null)
      setDecree93Undo(null)
      setMilestoneUndo(null)
      setFaqUndo(null)
      setCopiedKey(null)
      setStatusAnnouncement(
        `Đã hoàn tất kiểm tra an toàn AI. Điểm sẵn sàng ${data.local.score}/100, mức rủi ro ${RISK_LEVEL_LABELS_VI[data.screening.riskLevel]}.`
      )
    } catch (error: unknown) {
      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        return
      }
      if (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError") {
        return
      }
      const msg =
        "Không thể kết nối máy chủ kiểm tra an toàn AI. Kiểm tra mạng và thử lại sau — bản nháp của bạn vẫn được giữ nguyên."
      setErrorState({ tone: "danger", messageVi: msg })
      setStatusAnnouncement(msg)
    } finally {
      if (requestId === requestSeqRef.current) {
        setIsLoading(false)
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
    }
  }, [
    campaignId,
    campaignType,
    dosafeAccountName,
    dosafeAccountNumber,
    dosafeBankBin,
    dosafePhone,
    effectiveIsOwner,
    effectiveFaqCount,
    fetchImpl,
    initialDraft,
    liveDraft,
    readDraftFromDom,
    surface,
  ])

  const handleDosafeInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !isImeEvent(event.nativeEvent)) {
      event.preventDefault()
      if (!isLoading) {
        void handleDeepCheck()
      }
    }
  }

  // Layer C: Derive active undo state from live draft so manual user edits after
  // Apply clear "Đã áp dụng" / "Hoàn tác" and are never silently overwritten.
  const activeTitleUndo = titleUndo && currentDraft.title === titleUndo.appliedValue ? titleUndo : null
  const activeSummaryUndo =
    summaryUndo && (currentDraft.summary ?? "") === summaryUndo.appliedValue ? summaryUndo : null
  const activeStoryUndo = storyUndo && (currentDraft.story ?? "") === storyUndo.appliedValue ? storyUndo : null
  const activeDecree93Undo =
    decree93Undo && (currentDraft.story ?? "") === decree93Undo.appliedValue ? decree93Undo : null

  // Layer C: Explicit 1-tap Apply & Undo handlers
  const applyTitle = (suggested: string) => {
    const input = findTargetControl(resolvedTargets.titleId)
    if (!input) return
    const previousValue = titleUndo && input.value === titleUndo.appliedValue ? titleUndo.previousValue : input.value
    setDomControlValue(input, suggested)
    setTitleUndo({ previousValue, appliedValue: suggested })
    setStatusAnnouncement("Đã áp dụng gợi ý tiêu đề vào ô Tiêu đề. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.")
  }

  const undoTitle = () => {
    if (!activeTitleUndo) return
    const input = findTargetControl(resolvedTargets.titleId)
    if (!input) return
    if (input.value !== activeTitleUndo.appliedValue) {
      setTitleUndo(null)
      return
    }
    setDomControlValue(input, activeTitleUndo.previousValue)
    setTitleUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Tiêu đề về nội dung trước đó.")
  }

  const applySummary = (suggested: string) => {
    const textarea = findTargetControl(resolvedTargets.summaryId)
    if (!textarea) return
    const previousValue =
      summaryUndo && textarea.value === summaryUndo.appliedValue ? summaryUndo.previousValue : textarea.value
    setDomControlValue(textarea, suggested)
    setSummaryUndo({ previousValue, appliedValue: suggested })
    setStatusAnnouncement("Đã áp dụng gợi ý tóm tắt vào ô Tóm tắt. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.")
  }

  const undoSummary = () => {
    if (!activeSummaryUndo) return
    const textarea = findTargetControl(resolvedTargets.summaryId)
    if (!textarea) return
    if (textarea.value !== activeSummaryUndo.appliedValue) {
      setSummaryUndo(null)
      return
    }
    setDomControlValue(textarea, activeSummaryUndo.previousValue)
    setSummaryUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Tóm tắt về nội dung trước đó.")
  }

  const applyStory = (suggested: string, mode: "append" | "replace") => {
    const textarea = findTargetControl(resolvedTargets.storyId)
    if (!textarea) return
    const previousValue =
      storyUndo && textarea.value === storyUndo.appliedValue ? storyUndo.previousValue : textarea.value
    const currentText = textarea.value
    const nextValue =
      mode === "append" && currentText.trim().length > 0 ? `${currentText.trimEnd()}\n\n${suggested}` : suggested
    setDomControlValue(textarea, nextValue)
    setStoryUndo({ previousValue, appliedValue: nextValue })
    setStatusAnnouncement(
      mode === "append"
        ? "Đã chèn khung câu chuyện gợi ý vào cuối ô Câu chuyện. Bạn có thể bấm Hoàn tác bất kỳ lúc nào."
        : "Đã thay thế ô Câu chuyện bằng khung gợi ý. Bạn có thể bấm Hoàn tác bất kỳ lúc nào."
    )
  }

  const undoStory = () => {
    if (!activeStoryUndo) return
    const textarea = findTargetControl(resolvedTargets.storyId)
    if (!textarea) return
    if (textarea.value !== activeStoryUndo.appliedValue) {
      setStoryUndo(null)
      return
    }
    setDomControlValue(textarea, activeStoryUndo.previousValue)
    setStoryUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Câu chuyện về nội dung trước đó.")
  }

  const applyMilestone = (milestone: SuggestedMilestone, index: number) => {
    const titleEl = findTargetControl(resolvedTargets.milestoneTitleId)
    const targetEl = findTargetControl(resolvedTargets.milestoneTargetId, "milestone_target_amount")
    const descEl = findTargetControl(resolvedTargets.milestoneDescriptionId)
    if (!titleEl && !targetEl && !descEl) return

    const prevState: MilestoneUndoState = milestoneUndo
      ? { ...milestoneUndo, index }
      : {
          index,
          prevTitle: titleEl?.value ?? "",
          prevTarget: targetEl?.value ?? "",
          prevDescription: descEl?.value ?? "",
        }

    if (titleEl) setDomControlValue(titleEl, milestone.title)
    if (targetEl) setDomControlValue(targetEl, milestone.targetAmountVnd)
    if (descEl) setDomControlValue(descEl, milestone.description)

    setMilestoneUndo(prevState)
    setStatusAnnouncement(
      `Đã điền mốc "${milestone.title}" vào biểu mẫu Thêm mốc bên dưới. Hãy kiểm tra rồi bấm Thêm mốc hoặc Hoàn tác.`
    )
  }

  const undoMilestone = () => {
    if (!milestoneUndo) return
    const titleEl = findTargetControl(resolvedTargets.milestoneTitleId)
    const targetEl = findTargetControl(resolvedTargets.milestoneTargetId, "milestone_target_amount")
    const descEl = findTargetControl(resolvedTargets.milestoneDescriptionId)

    if (titleEl) setDomControlValue(titleEl, milestoneUndo.prevTitle)
    if (targetEl) setDomControlValue(targetEl, milestoneUndo.prevTarget)
    if (descEl) setDomControlValue(descEl, milestoneUndo.prevDescription)

    setMilestoneUndo(null)
    setStatusAnnouncement("Đã hoàn tác biểu mẫu Thêm mốc về dữ liệu trước đó.")
  }

  const applyDecree93Disclosure = (snippet: string) => {
    const textarea = findTargetControl(resolvedTargets.storyId)
    if (!textarea) return
    const trimmedSnippet = snippet.trim()
    if (!trimmedSnippet) return

    const currentText = textarea.value
    if (hasDecree93Disclosure(currentText, trimmedSnippet)) {
      setStatusAnnouncement("Đoạn cam kết minh bạch Nghị định 93 đã có sẵn trong ô Câu chuyện.")
      return
    }

    const previousValue =
      decree93Undo && currentText === decree93Undo.appliedValue ? decree93Undo.previousValue : currentText
    const nextValue = currentText.trim().length > 0 ? `${currentText.trimEnd()}\n\n${trimmedSnippet}` : trimmedSnippet
    setDomControlValue(textarea, nextValue)
    setDecree93Undo({ previousValue, appliedValue: nextValue })
    setStatusAnnouncement(
      "Đã chèn cam kết minh bạch Nghị định 93 vào cuối ô Câu chuyện. Bạn có thể bấm Hoàn tác bất kỳ lúc nào."
    )
  }

  const undoDecree93Disclosure = () => {
    if (!activeDecree93Undo) return
    const textarea = findTargetControl(resolvedTargets.storyId)
    if (!textarea) return
    if (textarea.value !== activeDecree93Undo.appliedValue) {
      setDecree93Undo(null)
      return
    }
    setDomControlValue(textarea, activeDecree93Undo.previousValue)
    setDecree93Undo(null)
    setStatusAnnouncement("Đã hoàn tác đoạn cam kết minh bạch Nghị định 93 khỏi ô Câu chuyện.")
  }

  const applyFaq = (faq: SuggestedFaq, index: number) => {
    const questionEl = findTargetControl(resolvedTargets.faqQuestionId, "new_faq_question")
    const answerEl = findTargetControl(resolvedTargets.faqAnswerId, "new_faq_answer")
    if (!questionEl && !answerEl) return

    const prevState: FaqUndoState = faqUndo
      ? { ...faqUndo, index }
      : {
          index,
          prevQuestion: questionEl?.value ?? "",
          prevAnswer: answerEl?.value ?? "",
        }

    if (questionEl) setDomControlValue(questionEl, faq.question)
    if (answerEl) setDomControlValue(answerEl, faq.answer)

    const targetEl = questionEl ?? answerEl
    const parentDetails = targetEl?.closest("details")
    if (parentDetails) {
      parentDetails.open = true
    }
    const doc = rootRef.current?.ownerDocument
    const scrollTarget = targetEl ?? doc?.getElementById("faqs") ?? null
    if (scrollTarget && typeof scrollTarget.scrollIntoView === "function") {
      scrollTarget.scrollIntoView({ behavior: "smooth", block: "center" })
    }

    setFaqUndo(prevState)
    setStatusAnnouncement(
      `Đã điền câu hỏi "${faq.question}" vào biểu mẫu Câu hỏi thường gặp bên dưới. Hãy kiểm tra rồi bấm Thêm câu hỏi hoặc Hoàn tác.`
    )
  }

  const undoFaq = () => {
    if (!faqUndo) return
    const questionEl = findTargetControl(resolvedTargets.faqQuestionId, "new_faq_question")
    const answerEl = findTargetControl(resolvedTargets.faqAnswerId, "new_faq_answer")

    if (questionEl) setDomControlValue(questionEl, faqUndo.prevQuestion)
    if (answerEl) setDomControlValue(answerEl, faqUndo.prevAnswer)

    setFaqUndo(null)
    setStatusAnnouncement("Đã hoàn tác biểu mẫu Câu hỏi thường gặp về dữ liệu trước đó.")
  }

  const handleCopyText = async (key: string, text: string, labelVi: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        setCopiedKey(key)
        setStatusAnnouncement(`Đã sao chép ${labelVi}.`)
      } else {
        setStatusAnnouncement(`Trình duyệt không hỗ trợ sao chép tự động; bạn có thể bôi đen để sao chép ${labelVi}.`)
      }
    } catch {
      setStatusAnnouncement(`Không thể sao chép tự động ${labelVi}; bạn có thể bôi đen thủ công.`)
    }
  }

  const headingId = `${baseId}-heading`
  const checklistId = `${baseId}-checklist`
  const dosafeDrawerId = `${baseId}-safety-drawer`
  const dosafePhoneId = `${baseId}-safety-phone`
  const dosafeBankBinId = `${baseId}-safety-bank-bin`
  const dosafeAccountId = `${baseId}-safety-account`
  const dosafeAccountNameId = `${baseId}-safety-account-name`

  const HeadingTag = headingLevel
  const milestoneSumLabel = response ? sumMilestonesExact(response.coach.suggestedMilestones) : null
  const dosafeStatusNote = response ? dosafeStatusLabelVi(response.screening.dosafeStatus) : null
  const suggestedFaqs = response && Array.isArray(response.coach.suggestedFaqs) ? response.coach.suggestedFaqs : []
  const decree93Snippet =
    response && typeof response.coach.decree93DisclosureSnippetVi === "string"
      ? response.coach.decree93DisclosureSnippetVi.trim()
      : ""
  const isDecree93InStory = hasDecree93Disclosure(currentDraft.story ?? "", decree93Snippet)

  return (
    <section
      ref={rootRef}
      id={CAMPAIGN_PREFLIGHT_SECTION_ID}
      aria-labelledby={headingId}
      data-campaign-preflight-assistant
      data-preflight-surface={surface}
      data-preflight-scope={accessScope}
      className={`min-w-0 scroll-mt-24 card p-4 sm:p-6 ${className ?? ""}`.trim()}
    >
      {/* Header & Layer A: Instant Zero-Network Readiness Meter */}
      <div className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <HeadingTag id={headingId} className="flex items-center gap-2 text-h3 text-fg">
            <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
            <span>Trợ lý AI &amp; Kiểm tra an toàn theo Nghị định 93</span>
          </HeadingTag>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone={tierBadgeTone(localEval.tier)} wrap data-preflight-tier={localEval.tier}>
              {tierLabelVi(localEval.tier)}
            </Badge>
            {surface === "editor" && !effectiveIsOwner && (
              <Badge tone="info" wrap data-preflight-scope-badge>
                Đồng tổ chức · Chỉ kiểm tra nội dung
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-base text-fg">
              Điểm sẵn sàng minh bạch:{" "}
              <strong className="font-semibold text-fg tabular-nums" data-preflight-score>
                {localEval.score}/100
              </strong>
            </p>
            <p className="text-sm text-muted tabular-nums" data-preflight-counts>
              {passedCount}/{localEval.checks.length} tiêu chí đạt
              {warnCount > 0 ? ` · ${warnCount} cần lưu ý` : ""}
              {missingCount > 0 ? ` · ${missingCount} còn thiếu` : ""}
            </p>
          </div>
          <Progress
            value={localEval.score}
            max={100}
            tone={tierProgressTone(localEval.tier)}
            aria-label="Điểm sẵn sàng minh bạch theo Nghị định 93"
          />
          <p className="max-w-[68ch] text-sm text-muted" data-preflight-privacy-note>
            Chấm điểm cục bộ ngay trên trình duyệt — không gửi dữ liệu khi đang gõ; chỉ gọi kiểm tra an toàn AI khi bạn
            bấm kiểm tra chuyên sâu, che giấu PII theo NĐ 13/2023.
          </p>
        </div>

        {surface === "editor" && !effectiveIsOwner && (
          <Callout tone="info" title="Phạm vi đồng tổ chức (chỉ kiểm tra nội dung)" data-preflight-editor-notice>
            Công cụ chỉ rà soát nội dung và các mốc của chiến dịch. Xác minh số điện thoại, hồ sơ pháp lý và tài khoản
            nhận tiền thuộc quyền riêng của người tổ chức chính.
          </Callout>
        )}

        {localEval.riskHighlightsVi.length > 0 && (
          <Callout tone="warning" title="Lưu ý quan trọng phát hiện ngay trên bản nháp">
            <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
              {localEval.riskHighlightsVi.map((item) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </Callout>
        )}

        <div>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 justify-start gap-2 px-2 text-left text-sm"
            aria-expanded={checklistOpen}
            aria-controls={checklistId}
            data-preflight-checklist-toggle
            onClick={() => setChecklistOpen((prev) => !prev)}
          >
            <span>
              {checklistOpen
                ? "Thu gọn danh sách tiêu chí Nghị định 93"
                : `Xem chi tiết ${localEval.checks.length} tiêu chí minh bạch (${passedCount} đạt)`}
            </span>
            <ChevronDownIcon width={16} height={16} className={checklistOpen ? "shrink-0 rotate-180" : "shrink-0"} />
          </Button>

          <div
            id={checklistId}
            hidden={!checklistOpen}
            className={checklistOpen ? "mt-3 border-t border-border pt-3" : undefined}
          >
            <ul className="divide-y divide-border" data-preflight-checklist>
              {localEval.checks.map((item) => (
                <LocalCheckRow key={item.id} item={item} />
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Layer B: Opt-In Deep Check Controls */}
      <div className="mt-4 space-y-4 border-t border-border pt-4">
        {surface === "create" && effectiveIsOwner && (
          <div className="space-y-3">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 justify-start gap-2 px-2 text-left text-sm"
              aria-expanded={dosafeDrawerOpen}
              aria-controls={dosafeDrawerId}
              data-preflight-dosafe-toggle
              onClick={() => setDosafeDrawerOpen((prev) => !prev)}
            >
              <span>
                Tùy chọn: Đối chiếu SĐT &amp; tài khoản ngân hàng qua hệ thống kiểm tra an toàn (47 ngân hàng Việt Nam)
              </span>
              <ChevronDownIcon
                width={16}
                height={16}
                className={dosafeDrawerOpen ? "shrink-0 rotate-180" : "shrink-0"}
              />
            </Button>

            <div
              id={dosafeDrawerId}
              hidden={!dosafeDrawerOpen}
              data-preflight-dosafe-drawer
              className={dosafeDrawerOpen ? "space-y-4 border-t border-border pt-4" : undefined}
            >
              <p className="max-w-[68ch] text-sm text-muted">
                Các trường dưới đây là tùy chọn, chỉ dùng một lần trong bộ nhớ tạm khi bạn bấm kiểm tra chuyên sâu
                (không lưu vào trình duyệt, không gửi kèm biểu mẫu tạo bản nháp và được che giấu theo Nghị định
                13/2023).
              </p>

              <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                <div>
                  <label htmlFor={dosafePhoneId} className="label">
                    Số điện thoại đối chiếu (tùy chọn)
                  </label>
                  <input
                    id={dosafePhoneId}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    maxLength={20}
                    className="field"
                    placeholder="09xxxxxxxx"
                    value={dosafePhone}
                    onChange={(event) => setDosafePhone(event.target.value)}
                    onKeyDown={handleDosafeInputKeyDown}
                  />
                </div>

                <div>
                  <label htmlFor={dosafeBankBinId} className="label">
                    Ngân hàng nhận tiền (tùy chọn)
                  </label>
                  <select
                    id={dosafeBankBinId}
                    className="field"
                    value={dosafeBankBin}
                    onChange={(event) => setDosafeBankBin(event.target.value)}
                  >
                    <option value="">— Chọn ngân hàng Việt Nam —</option>
                    {BANKS.map((bank) => (
                      <option key={bank.bin} value={bank.bin}>
                        {bank.shortName} — {bank.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={dosafeAccountId} className="label">
                    Số tài khoản dự kiến (tùy chọn)
                  </label>
                  <input
                    id={dosafeAccountId}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={32}
                    className="field tabular-nums"
                    placeholder="Nhập số tài khoản cần đối chiếu"
                    value={dosafeAccountNumber}
                    onChange={(event) => setDosafeAccountNumber(event.target.value)}
                    onKeyDown={handleDosafeInputKeyDown}
                  />
                </div>

                <div>
                  <label htmlFor={dosafeAccountNameId} className="label">
                    Tên chủ tài khoản (tùy chọn)
                  </label>
                  <input
                    id={dosafeAccountNameId}
                    type="text"
                    autoComplete="off"
                    maxLength={120}
                    className="field"
                    placeholder="Ví dụ: NGUYEN VAN A"
                    value={dosafeAccountName}
                    onChange={(event) => setDosafeAccountName(event.target.value)}
                    onKeyDown={handleDosafeInputKeyDown}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 gap-2"
            disabled={isLoading}
            aria-busy={isLoading}
            data-preflight-run
            onClick={() => {
              void handleDeepCheck()
            }}
          >
            <SparkIcon width={20} height={20} />
            <span>
              {isLoading
                ? "Đang kiểm tra an toàn AI…"
                : response
                  ? "Kiểm tra lại bằng AI"
                  : "Kiểm tra an toàn chuyên sâu bằng AI"}
            </span>
          </Button>

          {isLoading && (
            <Button type="button" variant="ghost" className="min-h-11" data-preflight-cancel onClick={handleCancel}>
              Hủy kiểm tra
            </Button>
          )}

          <span className="text-sm text-muted">
            {isLoading
              ? "Đang rà soát Nghị định 93 và kiểm tra an toàn, không làm thay đổi dữ liệu bạn đang nhập."
              : "Tối đa 8 lượt / 15 phút · Không tự ý ghi đè bản nháp."}
          </span>
        </div>

        {/* Polite status announcer for deep check, apply & undo actions */}
        <p aria-live="polite" aria-atomic="true" className="sr-only" data-preflight-live-status>
          {statusAnnouncement}
        </p>

        {errorState && (
          <Callout tone={errorState.tone} role="alert" data-preflight-error>
            {errorState.messageVi}
          </Callout>
        )}

        {/* Deep Check Results & Layer C: Explicit 1-Tap Apply / Undo */}
        {response && (
          <div className="space-y-6 border-t border-border pt-4" data-preflight-results>
            {/* 1. DOSafe & Trust Screening Summary */}
            <div className="space-y-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-fg">Kết quả sàng lọc rủi ro &amp; kiểm tra an toàn</h4>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone={riskBadgeTone(response.screening.riskLevel)} wrap>
                    {RISK_LEVEL_LABELS_VI[response.screening.riskLevel]}
                  </Badge>
                  <span className="text-sm text-muted tabular-nums">
                    Điểm rủi ro: <strong className="font-semibold text-fg">{response.screening.riskScore}/100</strong>
                  </span>
                </div>
              </div>

              <p className="max-w-[68ch] text-sm text-fg" data-preflight-dosafe-summary>
                {response.screening.dosafeSummaryVi}
              </p>
              {dosafeStatusNote && <p className="text-sm text-muted">{dosafeStatusNote}</p>}

              {response.screening.signals.length > 0 && (
                <ul className="divide-y divide-border border-t border-border pt-2" data-preflight-signals>
                  {response.screening.signals.map((signal) => (
                    <ScreeningSignalRow key={signal.id} signal={signal} />
                  ))}
                </ul>
              )}
            </div>

            {/* 2. AI Coach Summary & Top Fixes */}
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-fg">Nhận xét &amp; ưu tiên chỉnh sửa</h4>
                <Badge tone="neutral" wrap>
                  {PROVIDER_LABELS_VI[response.coach.provider]}
                </Badge>
              </div>

              <p className="max-w-[68ch] text-base text-fg" data-preflight-coach-summary>
                {response.coach.coachSummaryVi}
              </p>

              {response.coach.topFixesVi.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-fg">Các mục nên ưu tiên hoàn thiện:</p>
                  <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm text-fg">
                    {response.coach.topFixesVi.map((fix, idx) => (
                      <li key={`${idx}-${fix}`} className="break-words">
                        {fix}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* 3. Explicit 1-Tap Apply / Undo Suggestion Blocks */}
            {(response.coach.improvedTitle ||
              response.coach.improvedSummary ||
              response.coach.polishedStoryOutline ||
              decree93Snippet.length > 0 ||
              response.coach.suggestedMilestones.length > 0 ||
              suggestedFaqs.length > 0) && (
              <div className="space-y-4 border-t border-border pt-4" data-preflight-suggestions>
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-fg">Gợi ý biên tập (chỉ áp dụng khi bạn bấm chọn)</h4>
                  <p className="max-w-[68ch] text-sm text-muted">
                    Mọi gợi ý chỉ mang tính tham khảo — bấm &ldquo;Áp dụng&rdquo; để điền vào biểu mẫu và &ldquo;Hoàn
                    tác&rdquo; nếu muốn quay về nội dung cũ.
                  </p>
                </div>

                {/* Suggested Title */}
                {response.coach.improvedTitle && (
                  <div className="space-y-2 border-t border-border pt-3" data-suggestion-block="title">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Tiêu đề gợi ý</p>
                      {activeTitleUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <p className="max-w-[68ch] rounded bg-surface p-3 text-base break-words text-fg">
                      {response.coach.improvedTitle}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-suggestion="title"
                        onClick={() => applyTitle(response.coach.improvedTitle!)}
                      >
                        Áp dụng tiêu đề
                      </Button>
                      {activeTitleUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-suggestion="title"
                          onClick={undoTitle}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Summary */}
                {response.coach.improvedSummary && (
                  <div className="space-y-2 border-t border-border pt-3" data-suggestion-block="summary">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Tóm tắt gợi ý</p>
                      {activeSummaryUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <p className="max-w-[68ch] rounded bg-surface p-3 text-sm break-words text-fg">
                      {response.coach.improvedSummary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {hasSummaryDom ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-apply-suggestion="summary"
                            onClick={() => applySummary(response.coach.improvedSummary!)}
                          >
                            Áp dụng tóm tắt
                          </Button>
                          {activeSummaryUndo && (
                            <Button
                              type="button"
                              variant="ghost"
                              className="min-h-11"
                              data-undo-suggestion="summary"
                              onClick={undoSummary}
                            >
                              Hoàn tác
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-copy-suggestion="summary"
                            onClick={() => {
                              void handleCopyText("summary", response.coach.improvedSummary!, "tóm tắt gợi ý")
                            }}
                          >
                            {copiedKey === "summary" ? "Đã sao chép tóm tắt" : "Sao chép tóm tắt"}
                          </Button>
                          <span className="text-sm text-muted">
                            Dùng ở bước chỉnh sửa chi tiết sau khi tạo bản nháp.
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Story Outline */}
                {response.coach.polishedStoryOutline && (
                  <div className="space-y-2 border-t border-border pt-3" data-suggestion-block="story">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Khung câu chuyện minh bạch (Markdown)</p>
                      {activeStoryUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <pre className="max-h-60 overflow-auto rounded bg-surface p-3 font-mono text-sm break-words whitespace-pre-wrap text-fg">
                      {response.coach.polishedStoryOutline}
                    </pre>
                    <div className="flex flex-wrap items-center gap-2">
                      {hasStoryDom ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-apply-suggestion="story-append"
                            onClick={() => applyStory(response.coach.polishedStoryOutline!, "append")}
                          >
                            Chèn vào cuối câu chuyện
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-apply-suggestion="story-replace"
                            onClick={() => applyStory(response.coach.polishedStoryOutline!, "replace")}
                          >
                            Thay thế câu chuyện
                          </Button>
                          {activeStoryUndo && (
                            <Button
                              type="button"
                              variant="ghost"
                              className="min-h-11"
                              data-undo-suggestion="story"
                              onClick={undoStory}
                            >
                              Hoàn tác
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-copy-suggestion="story"
                            onClick={() => {
                              void handleCopyText(
                                "story",
                                response.coach.polishedStoryOutline!,
                                "khung câu chuyện gợi ý"
                              )
                            }}
                          >
                            {copiedKey === "story" ? "Đã sao chép khung câu chuyện" : "Sao chép khung câu chuyện"}
                          </Button>
                          <span className="text-sm text-muted">
                            Dán vào phần Câu chuyện sau khi tạo bản nháp chiến dịch.
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* 1-Tap Non-Destructive Decree 93 Transparency Disclosure Snippet */}
                {decree93Snippet.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3" data-suggestion-block="decree93-disclosure">
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="text-sm font-semibold text-fg">
                          Cam kết minh bạch Nghị định 93/2021 (chèn 1 chạm)
                        </p>
                        <InfoTip label="Giải thích đoạn cam kết minh bạch Nghị định 93">
                          Tóm tắt Điều 17–19 NĐ 93/2021/NĐ-CP; chỉ nối vào cuối câu chuyện, không ghi đè bản nháp.
                        </InfoTip>
                      </div>
                      {activeDecree93Undo ? (
                        <Badge tone="brand">Đã áp dụng</Badge>
                      ) : isDecree93InStory ? (
                        <Badge tone="neutral" wrap>
                          Đã có trong câu chuyện
                        </Badge>
                      ) : null}
                    </div>
                    <pre className="max-h-56 overflow-auto rounded bg-surface p-3 font-mono text-sm break-words whitespace-pre-wrap text-fg">
                      {decree93Snippet}
                    </pre>
                    <div className="flex flex-wrap items-center gap-2">
                      {hasStoryDom ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-apply-suggestion="decree93-disclosure"
                            onClick={() => applyDecree93Disclosure(decree93Snippet)}
                          >
                            Chèn cam kết minh bạch NĐ 93 vào cuối câu chuyện
                          </Button>
                          {activeDecree93Undo && (
                            <Button
                              type="button"
                              variant="ghost"
                              className="min-h-11"
                              data-undo-suggestion="decree93-disclosure"
                              onClick={undoDecree93Disclosure}
                            >
                              Hoàn tác
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-11"
                            data-copy-suggestion="decree93-disclosure"
                            onClick={() => {
                              void handleCopyText(
                                "decree93-disclosure",
                                decree93Snippet,
                                "cam kết minh bạch Nghị định 93"
                              )
                            }}
                          >
                            {copiedKey === "decree93-disclosure"
                              ? "Đã sao chép cam kết NĐ 93"
                              : "Sao chép cam kết minh bạch NĐ 93"}
                          </Button>
                          <span className="text-sm text-muted">
                            Dán vào cuối phần Câu chuyện sau khi tạo bản nháp chiến dịch.
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Milestones */}
                {response.coach.suggestedMilestones.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-3" data-suggestion-block="milestones">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">
                        Đề xuất mốc giải ngân ({response.coach.suggestedMilestones.length} mốc)
                      </p>
                      {milestoneSumLabel && (
                        <span className="text-sm text-muted tabular-nums">
                          Tổng khớp mục tiêu: <strong className="font-semibold text-fg">{milestoneSumLabel}</strong>
                        </span>
                      )}
                    </div>

                    <ol className="divide-y divide-border rounded bg-surface px-3">
                      {response.coach.suggestedMilestones.map((milestone, index) => {
                        const isApplied = milestoneUndo?.index === index
                        return (
                          <li key={`${index}-${milestone.title}`} className="space-y-2 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                              <p className="min-w-0 flex-1 font-semibold break-words text-fg">{milestone.title}</p>
                              <span className="shrink-0 font-semibold text-fg tabular-nums">
                                {formatVndExact(milestone.targetAmountVnd)}
                              </span>
                            </div>
                            <p className="max-w-[68ch] text-sm break-words text-muted">{milestone.description}</p>
                            {hasMilestoneDom && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  className="min-h-11 text-sm"
                                  data-apply-milestone={index}
                                  onClick={() => applyMilestone(milestone, index)}
                                >
                                  Áp dụng vào biểu mẫu Thêm mốc
                                </Button>
                                {isApplied && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      className="min-h-11 text-sm"
                                      data-undo-suggestion="milestone"
                                      onClick={undoMilestone}
                                    >
                                      Hoàn tác
                                    </Button>
                                    <a
                                      href="#milestones"
                                      className="inline-flex min-h-11 items-center px-1 text-sm link"
                                    >
                                      Tới mục Các mốc mục tiêu →
                                    </a>
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ol>

                    {!hasMilestoneDom && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          className="min-h-11"
                          data-copy-suggestion="milestones"
                          onClick={() => {
                            void handleCopyText(
                              "milestones",
                              buildCopyMilestonesText(response.coach.suggestedMilestones),
                              "đề xuất mốc giải ngân"
                            )
                          }}
                        >
                          {copiedKey === "milestones" ? "Đã sao chép lộ trình mốc" : "Sao chép lộ trình mốc"}
                        </Button>
                        <span className="text-sm text-muted">
                          Bạn có thể thêm từng mốc ở bước chỉnh sửa chi tiết sau khi tạo bản nháp.
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Suggested FAQs (1-tap fill into #new_faq_question & #new_faq_answer) */}
                {suggestedFaqs.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-3" data-suggestion-block="faqs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-fg">
                          Gợi ý câu hỏi thường gặp (FAQ) ({suggestedFaqs.length} câu)
                        </p>
                        <InfoTip label="Giải thích cách điền nhanh câu hỏi thường gặp">
                          Điền sẵn câu hỏi và câu trả lời vào biểu mẫu bên dưới để bạn kiểm tra trước khi bấm Thêm.
                        </InfoTip>
                      </div>
                    </div>

                    <ol className="divide-y divide-border rounded bg-surface px-3">
                      {suggestedFaqs.map((faq, index) => {
                        const isApplied = faqUndo?.index === index
                        return (
                          <li key={`${index}-${faq.question}`} className="space-y-2 py-3">
                            <p className="font-semibold break-words text-fg">{faq.question}</p>
                            <p className="max-w-[68ch] text-sm break-words text-muted">{faq.answer}</p>
                            {hasFaqDom && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  className="min-h-11 text-sm"
                                  data-apply-faq={index}
                                  onClick={() => applyFaq(faq, index)}
                                >
                                  Điền vào biểu mẫu FAQ
                                </Button>
                                {isApplied && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      className="min-h-11 text-sm"
                                      data-undo-suggestion="faq"
                                      onClick={undoFaq}
                                    >
                                      Hoàn tác
                                    </Button>
                                    <a href="#faqs" className="inline-flex min-h-11 items-center px-1 text-sm link">
                                      Tới mục Câu hỏi thường gặp →
                                    </a>
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ol>

                    {!hasFaqDom && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          className="min-h-11"
                          data-copy-suggestion="faqs"
                          onClick={() => {
                            void handleCopyText("faqs", buildCopyFaqsText(suggestedFaqs), "gợi ý câu hỏi thường gặp")
                          }}
                        >
                          {copiedKey === "faqs" ? "Đã sao chép gợi ý FAQ" : "Sao chép gợi ý FAQ"}
                        </Button>
                        <span className="text-sm text-muted">
                          Bạn có thể thêm từng câu hỏi ở mục Câu hỏi thường gặp sau khi tạo bản nháp.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Disclaimer */}
            <p className="max-w-[68ch] border-t border-border pt-3 text-sm text-muted">
              {response.disclaimerVi || CAMPAIGN_PREFLIGHT_DISCLAIMER_VI}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function LocalCheckRow({ item }: { item: PreflightCheckItem }) {
  const statusLabel = item.status === "pass" ? "Đạt" : item.status === "warn" ? "Cần lưu ý" : "Còn thiếu"
  const toneClass = item.status === "pass" ? "text-primary" : item.status === "warn" ? "text-warning" : "text-danger"

  return (
    <li
      className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
      data-check-id={item.id}
      data-check-status={item.status}
    >
      <span aria-hidden className={`mt-0.5 flex size-5 shrink-0 items-center justify-center ${toneClass}`}>
        {item.status === "pass" ? <CheckIcon width={20} height={20} /> : <AlertCircleIcon width={20} height={20} />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-medium break-words text-fg">
            <span className="sr-only">{statusLabel}: </span>
            {item.labelVi}
          </p>
          {item.articleRef && <span className="text-sm text-muted">· {item.articleRef}</span>}
        </div>
        <p className="max-w-[68ch] text-sm break-words text-muted">{item.detailVi}</p>
      </div>
      <span aria-hidden className={`shrink-0 text-sm font-medium ${toneClass}`}>
        {statusLabel}
      </span>
    </li>
  )
}

function ScreeningSignalRow({ signal }: { signal: PreflightScreeningSignal }) {
  const statusLabel =
    signal.severity === "pass"
      ? "Đạt"
      : signal.severity === "info"
        ? "Thông tin"
        : signal.severity === "flag"
          ? "Cảnh báo rủi ro"
          : "Cần lưu ý"
  const toneClass =
    signal.severity === "pass"
      ? "text-primary"
      : signal.severity === "info"
        ? "text-muted"
        : signal.severity === "flag"
          ? "text-danger"
          : "text-warning"

  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" data-signal-id={signal.id}>
      <span aria-hidden className={`mt-0.5 flex size-5 shrink-0 items-center justify-center ${toneClass}`}>
        {signal.severity === "pass" ? (
          <CheckIcon width={20} height={20} />
        ) : signal.severity === "info" ? (
          <InfoIcon width={20} height={20} />
        ) : (
          <AlertCircleIcon width={20} height={20} />
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium break-words text-fg">
          <span className="sr-only">{statusLabel}: </span>
          {signal.titleVi}
        </p>
        <p className="max-w-[68ch] text-sm break-words text-muted">{signal.detailVi}</p>
        <p className="text-sm text-muted">
          {PILLAR_LABELS_VI[signal.pillar]} · {SOURCE_LABELS_VI[signal.source]}
          {signal.maskedSubject ? ` · ${signal.maskedSubject}` : ""}
        </p>
      </div>
    </li>
  )
}
