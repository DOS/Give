"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import {
  CAMPAIGN_UPDATE_AI_DISCLAIMER_VI,
  CampaignUpdateAiErrorResponseSchema,
  CampaignUpdateAiResponseSchema,
  UPDATE_ASSISTANT_AI_MAX_BODY_CHARS,
  UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS,
  UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS,
  evaluateCampaignUpdateLocal,
  redactUpdateDraftPii,
  type CampaignUpdateAiRequest,
  type CampaignUpdateAiResponse,
  type CampaignUpdateCoachProvider,
  type CampaignUpdateMilestoneRef,
  type CampaignUpdateTone,
  type UpdateTransparencyCheckItem,
  type UpdateTransparencyTier,
} from "@/lib/campaign-update-assistant"
import type { CampaignType, CampaignUpdateVisibility } from "@/lib/campaigns"

export const CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID = "campaign-update-assistant"

export interface CampaignUpdateAssistantDomTargets {
  titleId?: string
  bodyId?: string
  visibilityRadioName?: string
}

export interface CampaignUpdateAssistantProps {
  campaignId: string
  campaignType: CampaignType
  /**
   * Whether the campaign can currently publish updates (`live` / `settling` / `funded` etc.).
   * When `false` (`draft`, `in_review`, `changes_requested`), the assistant keeps copy strictly
   * draft-oriented and never renders the literal phrase `"Đăng công khai"`.
   */
  canPublish: boolean
  /** `#264` co-organizer awareness: both owner and accepted editor share `content_only` scope. */
  isOwner?: boolean
  /** Non-sensitive milestone titles/amounts for local progress-matching checks. */
  milestones?: readonly CampaignUpdateMilestoneRef[]
  domTargets?: CampaignUpdateAssistantDomTargets
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
  className?: string
}

interface UpdateDraftSnapshot {
  title: string
  body: string
  visibility: CampaignUpdateVisibility
}

interface FieldUndoState {
  previousValue: string
  appliedValue: string
}

interface VisibilityUndoState {
  previousValue: CampaignUpdateVisibility
  appliedValue: CampaignUpdateVisibility
  source: "local" | "ai"
}

interface PiiMaskUndoState {
  previousTitle: string
  appliedTitle: string
  previousBody: string
  appliedBody: string
  redactedCount: number
}

const DEFAULT_DOM_TARGETS: Required<CampaignUpdateAssistantDomTargets> = {
  titleId: "update_title",
  bodyId: "update_body",
  visibilityRadioName: "visibility",
}

const PROVIDER_LABELS_VI: Record<CampaignUpdateCoachProvider, string> = {
  dosclaw: "Trợ lý AI Give",
  "ai-gateway": "AI Gateway",
  deterministic: "Quy tắc minh bạch Give",
}

const TONE_OPTIONS: ReadonlyArray<{ value: CampaignUpdateTone; labelVi: string }> = [
  { value: "neutral", labelVi: "Điềm tĩnh, minh bạch" },
  { value: "grateful", labelVi: "Tri ân người ủng hộ" },
  { value: "milestone", labelVi: "Báo cáo hoàn thành mốc" },
]

function tierBadgeTone(tier: UpdateTransparencyTier): BadgeTone {
  switch (tier) {
    case "ready":
      return "brand"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function tierLabelVi(tier: UpdateTransparencyTier, canPublish: boolean): string {
  switch (tier) {
    case "ready":
      return canPublish ? "Sẵn sàng chia sẻ" : "Bản nháp sẵn sàng"
    case "needs_polish":
      return "Cần hoàn thiện thêm"
    case "incomplete":
      return "Chưa đầy đủ"
  }
}

function tierProgressTone(tier: UpdateTransparencyTier): ProgressTone {
  switch (tier) {
    case "ready":
      return "primary"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function visibilityLabelVi(visibility: CampaignUpdateVisibility): string {
  return visibility === "backers" ? "Chỉ dành cho người ủng hộ" : "Công khai"
}

function setNativeControlValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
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

function parseRetryAfterSeconds(headerValue: string | null, bodySeconds?: number): number | null {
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

/**
 * Browser-local Decree 13 PII guard, 0–100 progress update transparency scorer,
 * and opt-in AI Update Coach mounted inside `<Panel id="updates">` on
 * `/quan-ly/chien-dich/[id]` (Give v31C Phase 2, DOS/Give#656).
 *
 * Invariants:
 * - Strictly client-safe: imports only from `@/lib/campaign-update-assistant`,
 *   `@/lib/campaigns`, and `@/components/ui/*`.
 * - Preserves every `/quan-ly/chien-dich/[id]/page.test.ts` DOM contract: zero
 *   `type="submit"`, zero `.btn-primary`, zero `<ol>`, zero `<details>`, zero
 *   `<fieldset>`, zero nested `.card`, zero `rounded-full`, and zero literal
 *   `"Đăng công khai"` when `!canPublish`.
 * - Layer 1 runs 100% locally in the browser with zero network requests and a
 *   Vietnamese Telex/VNI IME composition guard (`compositionstart`/`compositionend`).
 * - Layer 2 (`POST /api/campaigns/update-ai-check`) is explicit opt-in only,
 *   guarded by `AbortController`, monotonic `requestSeqRef`, and Zod `safeParse`.
 * - Every 1-click PII mask or AI suggestion Apply offers manual-edit-safe Undo
 *   that immediately clears if the organizer edits the field manually.
 */
export function CampaignUpdateAssistant({
  campaignId,
  campaignType,
  canPublish,
  isOwner = true,
  milestones,
  domTargets,
  fetchImpl,
  className,
}: CampaignUpdateAssistantProps) {
  const baseId = useId()
  const rootRef = useRef<HTMLElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const isComposingRef = useRef(false)
  const isApplyingRef = useRef(false)

  const resolvedTargets = useMemo<Required<CampaignUpdateAssistantDomTargets>>(
    () => ({ ...DEFAULT_DOM_TARGETS, ...domTargets }),
    [domTargets]
  )

  const [draft, setDraft] = useState<UpdateDraftSnapshot>({
    title: "",
    body: "",
    visibility: "public",
  })
  const [checklistOpen, setChecklistOpen] = useState(false)
  const [tone, setTone] = useState<CampaignUpdateTone>("neutral")

  // Layer 1 local PII mask Undo state
  const [piiMaskUndo, setPiiMaskUndo] = useState<PiiMaskUndoState | null>(null)

  // Layer 2 opt-in AI Coach state
  const [isLoading, setIsLoading] = useState(false)
  const [errorState, setErrorState] = useState<{ tone: "danger" | "warning"; messageVi: string } | null>(null)
  const [response, setResponse] = useState<CampaignUpdateAiResponse | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  // Independent manual-edit-safe Apply / Undo states
  const [titleUndo, setTitleUndo] = useState<FieldUndoState | null>(null)
  const [bodyUndo, setBodyUndo] = useState<FieldUndoState | null>(null)
  const [visibilityUndo, setVisibilityUndo] = useState<VisibilityUndoState | null>(null)

  const getControls = useCallback(() => {
    const doc = rootRef.current?.ownerDocument
    if (!doc) {
      return {
        titleEl: null as HTMLInputElement | null,
        bodyEl: null as HTMLTextAreaElement | null,
        formEl: null as HTMLFormElement | null,
        visibilityRadios: [] as HTMLInputElement[],
      }
    }

    const rawTitle = doc.getElementById(resolvedTargets.titleId)
    const rawBody = doc.getElementById(resolvedTargets.bodyId)
    const titleEl = rawTitle instanceof HTMLInputElement ? rawTitle : null
    const bodyEl = rawBody instanceof HTMLTextAreaElement ? rawBody : null
    const formEl = titleEl?.form ?? bodyEl?.form ?? null

    const radioScope: ParentNode = formEl ?? rootRef.current?.parentElement ?? doc
    const visibilityRadios = Array.from(
      radioScope.querySelectorAll<HTMLInputElement>(
        `input[type="radio"][name="${resolvedTargets.visibilityRadioName}"]`
      )
    )

    return { titleEl, bodyEl, formEl, visibilityRadios }
  }, [resolvedTargets])

  const readDraftFromDom = useCallback((): UpdateDraftSnapshot => {
    const { titleEl, bodyEl, visibilityRadios } = getControls()
    const checkedRadio = visibilityRadios.find((radio) => radio.checked)
    const visibility: CampaignUpdateVisibility = checkedRadio?.value === "backers" ? "backers" : "public"
    return {
      title: titleEl?.value ?? "",
      body: bodyEl?.value ?? "",
      visibility,
    }
  }, [getControls])

  const runProgrammaticDomWrite = useCallback((fn: () => void) => {
    isApplyingRef.current = true
    try {
      fn()
    } finally {
      isApplyingRef.current = false
    }
  }, [])

  // Sync live DOM values (zero network), guard Vietnamese IME composition,
  // clear Undo on manual edits, and clean up on form reset.
  useEffect(() => {
    const { titleEl, bodyEl, formEl, visibilityRadios } = getControls()

    const syncSnapshot = () => {
      setDraft(readDraftFromDom())
    }

    syncSnapshot()

    const handleCompositionStart = () => {
      isComposingRef.current = true
    }

    const clearPiiMaskUndoForField = (field: "title" | "body") => {
      setPiiMaskUndo((prev) => {
        if (!prev) return null
        const titleRedacted = prev.previousTitle !== prev.appliedTitle
        const bodyRedacted = prev.previousBody !== prev.appliedBody
        if ((field === "title" && titleRedacted) || (field === "body" && bodyRedacted)) {
          return null
        }
        return prev
      })
    }

    const handleCompositionEnd = (field: "title" | "body") => {
      isComposingRef.current = false
      const next = readDraftFromDom()
      setDraft(next)
      if (!isApplyingRef.current) {
        clearPiiMaskUndoForField(field)
        if (field === "title") setTitleUndo(null)
        if (field === "body") setBodyUndo(null)
      }
    }

    const handleFieldEvent = (field: "title" | "body", event: Event) => {
      const inputEvent = event as InputEvent
      if (isComposingRef.current || inputEvent.isComposing) {
        return
      }
      const next = readDraftFromDom()
      setDraft(next)
      if (!isApplyingRef.current) {
        clearPiiMaskUndoForField(field)
        if (field === "title") setTitleUndo(null)
        if (field === "body") setBodyUndo(null)
      }
    }

    const handleVisibilityChange = () => {
      const next = readDraftFromDom()
      setDraft(next)
      if (!isApplyingRef.current) {
        setVisibilityUndo(null)
      }
    }

    const handleFormReset = () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      isComposingRef.current = false
      setIsLoading(false)
      setErrorState(null)
      setResponse(null)
      setPiiMaskUndo(null)
      setTitleUndo(null)
      setBodyUndo(null)
      setVisibilityUndo(null)
      setStatusAnnouncement("")
      queueMicrotask(() => {
        setDraft(readDraftFromDom())
      })
    }

    const onTitleEvent = (event: Event) => handleFieldEvent("title", event)
    const onBodyEvent = (event: Event) => handleFieldEvent("body", event)
    const onTitleCompositionEnd = () => handleCompositionEnd("title")
    const onBodyCompositionEnd = () => handleCompositionEnd("body")

    if (titleEl) {
      titleEl.addEventListener("compositionstart", handleCompositionStart)
      titleEl.addEventListener("compositionend", onTitleCompositionEnd)
      titleEl.addEventListener("input", onTitleEvent)
      titleEl.addEventListener("change", onTitleEvent)
    }

    if (bodyEl) {
      bodyEl.addEventListener("compositionstart", handleCompositionStart)
      bodyEl.addEventListener("compositionend", onBodyCompositionEnd)
      bodyEl.addEventListener("input", onBodyEvent)
      bodyEl.addEventListener("change", onBodyEvent)
    }

    for (const radio of visibilityRadios) {
      radio.addEventListener("change", handleVisibilityChange)
    }

    if (formEl) {
      formEl.addEventListener("reset", handleFormReset)
    }

    return () => {
      if (titleEl) {
        titleEl.removeEventListener("compositionstart", handleCompositionStart)
        titleEl.removeEventListener("compositionend", onTitleCompositionEnd)
        titleEl.removeEventListener("input", onTitleEvent)
        titleEl.removeEventListener("change", onTitleEvent)
      }
      if (bodyEl) {
        bodyEl.removeEventListener("compositionstart", handleCompositionStart)
        bodyEl.removeEventListener("compositionend", onBodyCompositionEnd)
        bodyEl.removeEventListener("input", onBodyEvent)
        bodyEl.removeEventListener("change", onBodyEvent)
      }
      for (const radio of visibilityRadios) {
        radio.removeEventListener("change", handleVisibilityChange)
      }
      if (formEl) {
        formEl.removeEventListener("reset", handleFormReset)
      }
    }
  }, [getControls, readDraftFromDom])

  // Abort any in-flight AI request cleanly on unmount.
  useEffect(() => {
    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const localEval = useMemo(
    () =>
      evaluateCampaignUpdateLocal({
        title: draft.title,
        body: draft.body,
        visibility: draft.visibility,
        campaignType,
        canPublish,
        milestones,
      }),
    [draft, campaignType, canPublish, milestones]
  )

  const passedCount = localEval.checks.filter((c) => c.status === "pass").length
  const warnCount = localEval.checks.filter((c) => c.status === "warn").length
  const missingCount = localEval.checks.filter((c) => c.status === "missing").length

  // Derive active Undo snapshots defensively against live draft so manual user
  // edits can never be overwritten.
  const activePiiMaskUndo =
    piiMaskUndo &&
    (piiMaskUndo.previousTitle === piiMaskUndo.appliedTitle || draft.title === piiMaskUndo.appliedTitle) &&
    (piiMaskUndo.previousBody === piiMaskUndo.appliedBody || draft.body === piiMaskUndo.appliedBody)
      ? piiMaskUndo
      : null
  const activeTitleUndo = titleUndo && draft.title === titleUndo.appliedValue ? titleUndo : null
  const activeBodyUndo = bodyUndo && draft.body === bodyUndo.appliedValue ? bodyUndo : null
  const activeVisibilityUndo =
    visibilityUndo && draft.visibility === visibilityUndo.appliedValue ? visibilityUndo : null

  // Layer 1: 1-click browser-local PII masking + manual-edit-safe Undo
  const handleMaskPii = () => {
    if (isComposingRef.current) return
    const { titleEl, bodyEl } = getControls()
    const currentTitle = titleEl?.value ?? draft.title
    const currentBody = bodyEl?.value ?? draft.body

    const redacted = redactUpdateDraftPii({ title: currentTitle, body: currentBody })
    const nextTitle = redacted.title + currentTitle.slice(UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS)
    const nextBody = redacted.body + currentBody.slice(UPDATE_ASSISTANT_MAX_BODY_SCAN_CHARS)

    if (!redacted.changed || (nextTitle === currentTitle && nextBody === currentBody)) {
      setStatusAnnouncement("Không có dữ liệu cá nhân nào có thể che tự động trong bản nháp hiện tại.")
      return
    }

    const previousTitle =
      activePiiMaskUndo && activePiiMaskUndo.previousTitle !== activePiiMaskUndo.appliedTitle
        ? activePiiMaskUndo.previousTitle
        : currentTitle
    const previousBody =
      activePiiMaskUndo && activePiiMaskUndo.previousBody !== activePiiMaskUndo.appliedBody
        ? activePiiMaskUndo.previousBody
        : currentBody

    runProgrammaticDomWrite(() => {
      if (titleEl && nextTitle !== currentTitle) {
        setNativeControlValue(titleEl, nextTitle)
      }
      if (bodyEl && nextBody !== currentBody) {
        setNativeControlValue(bodyEl, nextBody)
      }
    })

    setDraft(readDraftFromDom())
    if (nextTitle !== currentTitle) setTitleUndo(null)
    if (nextBody !== currentBody) setBodyUndo(null)
    setPiiMaskUndo({
      previousTitle,
      appliedTitle: nextTitle,
      previousBody,
      appliedBody: nextBody,
      redactedCount: redacted.redactedCount,
    })
    setStatusAnnouncement(
      `Đã che mờ ${redacted.redactedCount} thông tin cá nhân trực tiếp trên trình duyệt. Bạn có thể bấm Hoàn tác che mờ bất kỳ lúc nào.`
    )
  }

  const handleUndoPiiMask = () => {
    if (!activePiiMaskUndo) return
    const { titleEl, bodyEl } = getControls()
    const currentTitle = titleEl?.value ?? draft.title
    const currentBody = bodyEl?.value ?? draft.body
    const titleRedacted = activePiiMaskUndo.previousTitle !== activePiiMaskUndo.appliedTitle
    const bodyRedacted = activePiiMaskUndo.previousBody !== activePiiMaskUndo.appliedBody
    if (
      (titleRedacted && currentTitle !== activePiiMaskUndo.appliedTitle) ||
      (bodyRedacted && currentBody !== activePiiMaskUndo.appliedBody)
    ) {
      setPiiMaskUndo(null)
      return
    }

    runProgrammaticDomWrite(() => {
      if (titleRedacted && titleEl && currentTitle !== activePiiMaskUndo.previousTitle) {
        setNativeControlValue(titleEl, activePiiMaskUndo.previousTitle)
      }
      if (bodyRedacted && bodyEl && currentBody !== activePiiMaskUndo.previousBody) {
        setNativeControlValue(bodyEl, activePiiMaskUndo.previousBody)
      }
    })

    setDraft(readDraftFromDom())
    setPiiMaskUndo(null)
    setStatusAnnouncement("Đã hoàn tác thao tác che mờ thông tin cá nhân về nội dung trước đó.")
  }

  // Layer 2: Explicit opt-in AI Update Coach
  const handleCancelAi = useCallback(() => {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsLoading(false)
    setErrorState(null)
    setStatusAnnouncement("Đã hủy yêu cầu gợi ý biên tập AI.")
  }, [])

  const handleAiCoach = useCallback(async () => {
    const freshDraft = readDraftFromDom()
    setDraft(freshDraft)

    if (!freshDraft.title.trim() && !freshDraft.body.trim()) {
      const msg = "Hãy nhập tiêu đề hoặc vài dòng nội dung bản nháp trước khi gọi gợi ý biên tập bằng AI."
      setErrorState({ tone: "warning", messageVi: msg })
      setStatusAnnouncement(msg)
      return
    }

    abortControllerRef.current?.abort()
    const requestId = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsLoading(true)
    setErrorState(null)
    setStatusAnnouncement("Đang chạy gợi ý biên tập cập nhật bằng AI…")

    const payload: CampaignUpdateAiRequest = {
      campaignId,
      title: freshDraft.title.trim().slice(0, UPDATE_ASSISTANT_MAX_TITLE_SCAN_CHARS),
      body: freshDraft.body.slice(0, UPDATE_ASSISTANT_AI_MAX_BODY_CHARS),
      visibility: freshDraft.visibility,
      tone,
    }

    const activeFetch = fetchImpl ?? fetch

    try {
      const res = await activeFetch("/api/campaigns/update-ai-check", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      let parsedJson: unknown = null
      try {
        parsedJson = await res.json()
      } catch {
        parsedJson = null
      }

      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }

      if (!res.ok) {
        const parsedError = CampaignUpdateAiErrorResponseSchema.safeParse(parsedJson)
        const serverMsg = parsedError.success ? parsedError.data.error : undefined
        const serverRetrySec = parsedError.success ? parsedError.data.retryAfterSeconds : undefined

        if (res.status === 401) {
          const msg =
            serverMsg || "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại (nhớ lưu bản nháp) để dùng gợi ý AI."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 403) {
          const msg = serverMsg || "Bạn không có quyền chạy trợ lý biên tập cập nhật AI cho chiến dịch này."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 413) {
          const msg =
            serverMsg ||
            "Nội dung bài cập nhật gửi kiểm tra vượt quá giới hạn tối đa 16 KB. Vui lòng rút gọn rồi thử lại."
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 429) {
          const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"), serverRetrySec)
          const msg =
            serverMsg ||
            (retryAfter
              ? `Bạn đã đạt giới hạn gợi ý biên tập AI tạm thời. Vui lòng thử lại sau ${retryAfter} giây; bộ kiểm tra và che PII trên trình duyệt vẫn hoạt động bình thường.`
              : "Bạn đã đạt giới hạn gợi ý biên tập AI (10 lượt / 15 phút). Vui lòng thử lại sau ít phút.")
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }

        const msg =
          serverMsg ||
          "Không thể hoàn tất gợi ý biên tập AI lúc này. Bản nháp của bạn vẫn nguyên vẹn và kiểm tra cục bộ vẫn hoạt động."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      const validated = CampaignUpdateAiResponseSchema.safeParse(parsedJson)
      if (!validated.success) {
        const msg = "Phản hồi từ trợ lý biên tập AI không đúng định dạng. Vui lòng thử lại sau."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      setResponse(validated.data)
      setTitleUndo(null)
      setBodyUndo(null)
      setVisibilityUndo(null)
      setStatusAnnouncement(
        `Đã hoàn tất gợi ý biên tập AI. Điểm minh bạch cập nhật: ${validated.data.local.score}/100.`
      )
    } catch (error: unknown) {
      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError")
      ) {
        return
      }
      const msg =
        "Không thể kết nối máy chủ gợi ý biên tập AI. Hãy kiểm tra mạng và thử lại sau — bản nháp của bạn vẫn nguyên vẹn."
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
  }, [campaignId, fetchImpl, readDraftFromDom, tone])

  // Independent manual-edit-safe Apply & Undo handlers
  const applySuggestedTitle = (suggested: string) => {
    if (isComposingRef.current) return
    const { titleEl } = getControls()
    if (!titleEl) return
    const previousValue = activeTitleUndo ? activeTitleUndo.previousValue : titleEl.value
    runProgrammaticDomWrite(() => {
      setNativeControlValue(titleEl, suggested)
    })
    setDraft(readDraftFromDom())
    setPiiMaskUndo((prev) => (prev && prev.previousTitle !== prev.appliedTitle ? null : prev))
    setTitleUndo({ previousValue, appliedValue: suggested })
    setStatusAnnouncement("Đã áp dụng tiêu đề gợi ý vào ô Tiêu đề. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.")
  }

  const undoSuggestedTitle = () => {
    if (!activeTitleUndo) return
    const { titleEl } = getControls()
    if (!titleEl) return
    if (titleEl.value !== activeTitleUndo.appliedValue) {
      setTitleUndo(null)
      return
    }
    runProgrammaticDomWrite(() => {
      setNativeControlValue(titleEl, activeTitleUndo.previousValue)
    })
    setDraft(readDraftFromDom())
    setTitleUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Tiêu đề về nội dung trước đó.")
  }

  const applySuggestedBody = (suggested: string) => {
    if (isComposingRef.current) return
    const { bodyEl } = getControls()
    if (!bodyEl) return
    const previousValue = activeBodyUndo ? activeBodyUndo.previousValue : bodyEl.value
    runProgrammaticDomWrite(() => {
      setNativeControlValue(bodyEl, suggested)
    })
    setDraft(readDraftFromDom())
    setPiiMaskUndo((prev) => (prev && prev.previousBody !== prev.appliedBody ? null : prev))
    setBodyUndo({ previousValue, appliedValue: suggested })
    setStatusAnnouncement("Đã áp dụng nội dung gợi ý vào ô Nội dung. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.")
  }

  const undoSuggestedBody = () => {
    if (!activeBodyUndo) return
    const { bodyEl } = getControls()
    if (!bodyEl) return
    if (bodyEl.value !== activeBodyUndo.appliedValue) {
      setBodyUndo(null)
      return
    }
    runProgrammaticDomWrite(() => {
      setNativeControlValue(bodyEl, activeBodyUndo.previousValue)
    })
    setDraft(readDraftFromDom())
    setBodyUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Nội dung về nội dung trước đó.")
  }

  const applySuggestedVisibility = (suggested: CampaignUpdateVisibility, source: "local" | "ai") => {
    const { visibilityRadios } = getControls()
    const targetRadio = visibilityRadios.find((radio) => radio.value === suggested)
    if (!targetRadio || targetRadio.disabled) {
      setStatusAnnouncement("Không thể đổi phạm vi hiển thị lúc này.")
      return
    }
    const currentChecked = visibilityRadios.find((radio) => radio.checked)
    const currentValue: CampaignUpdateVisibility = currentChecked?.value === "backers" ? "backers" : "public"
    const previousValue = activeVisibilityUndo ? activeVisibilityUndo.previousValue : currentValue

    runProgrammaticDomWrite(() => {
      targetRadio.checked = true
      targetRadio.dispatchEvent(new Event("input", { bubbles: true }))
      targetRadio.dispatchEvent(new Event("change", { bubbles: true }))
    })
    setDraft(readDraftFromDom())
    setVisibilityUndo({ previousValue, appliedValue: suggested, source })
    setStatusAnnouncement(
      `Đã chọn phạm vi hiển thị “${visibilityLabelVi(suggested)}”. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.`
    )
  }

  const undoSuggestedVisibility = () => {
    if (!activeVisibilityUndo) return
    const { visibilityRadios } = getControls()
    const currentChecked = visibilityRadios.find((radio) => radio.checked)
    const currentValue: CampaignUpdateVisibility = currentChecked?.value === "backers" ? "backers" : "public"
    if (currentValue !== activeVisibilityUndo.appliedValue) {
      setVisibilityUndo(null)
      return
    }
    const prevRadio = visibilityRadios.find((radio) => radio.value === activeVisibilityUndo.previousValue)
    if (!prevRadio || prevRadio.disabled) {
      setVisibilityUndo(null)
      return
    }
    runProgrammaticDomWrite(() => {
      prevRadio.checked = true
      prevRadio.dispatchEvent(new Event("input", { bubbles: true }))
      prevRadio.dispatchEvent(new Event("change", { bubbles: true }))
    })
    setDraft(readDraftFromDom())
    setVisibilityUndo(null)
    setStatusAnnouncement(`Đã hoàn tác phạm vi hiển thị về “${visibilityLabelVi(activeVisibilityUndo.previousValue)}”.`)
  }

  const headingId = `${baseId}-heading`
  const checklistId = `${baseId}-checklist`
  const toneSelectId = `${baseId}-tone`

  const showAiVisibilityBlock = Boolean(
    response &&
    (response.coach.recommendedVisibility !== draft.visibility ||
      (activeVisibilityUndo && activeVisibilityUndo.source === "ai"))
  )

  return (
    <section
      ref={rootRef}
      id={CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}
      aria-labelledby={headingId}
      data-campaign-update-assistant
      data-update-can-publish={String(canPublish)}
      className={`min-w-0 card p-4 sm:p-6 ${className ?? ""}`.trim()}
    >
      {/* Layer 1: Browser-Local Decree 13 PII Guard & Transparency Scorer */}
      <div className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id={headingId} className="flex min-w-0 items-center gap-2 text-h3 text-fg">
            <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
            <span className="min-w-0 break-words">Trợ lý kiểm tra NĐ 13 &amp; minh bạch cập nhật</span>
          </h3>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone={tierBadgeTone(localEval.tier)} wrap data-update-tier={localEval.tier}>
              {tierLabelVi(localEval.tier, canPublish)}
            </Badge>
            {!isOwner && (
              <Badge tone="info" wrap data-update-editor-badge>
                Đồng tổ chức
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-base text-fg">
              Điểm minh bạch cập nhật:{" "}
              <strong className="font-semibold text-fg tabular-nums" data-update-score>
                {localEval.score}/100
              </strong>
            </p>
            <p className="text-sm text-muted tabular-nums" data-update-counts>
              {passedCount}/{localEval.checks.length} tiêu chí đạt
              {warnCount > 0 ? ` · ${warnCount} cần lưu ý` : ""}
              {missingCount > 0 ? ` · ${missingCount} còn thiếu` : ""}
            </p>
          </div>
          <Progress
            value={localEval.score}
            max={100}
            tone={tierProgressTone(localEval.tier)}
            aria-label="Điểm minh bạch bài cập nhật tiến độ"
          />
          <p className="max-w-[68ch] text-sm text-muted" data-update-privacy-note>
            Kiểm tra lộ dữ liệu cá nhân (NĐ 13/2023) và chấm điểm chạy 100% cục bộ ngay trên trình duyệt — không gửi dữ
            liệu khi bạn đang gõ. Chỉ khi bấm gợi ý AI, bản nháp mới được gửi tới máy chủ Give để tự động lọc thông tin
            cá nhân trước khi chuyển tới AI (không kèm dữ liệu nhà tài trợ hay sao kê).
          </p>
        </div>

        {/* Non-blocking Decree 13 PII warning banner (masked samples only) */}
        {localEval.pii.findings.length > 0 && (
          <Callout
            tone={localEval.pii.hasHighSeverityPii || localEval.pii.hasOffPlatformSolicitation ? "danger" : "warning"}
            title="Cảnh báo lộ thông tin cá nhân trước khi lưu/chia sẻ (NĐ 13/2023/NĐ-CP)"
            data-update-pii-banner
          >
            <div className="space-y-3">
              <ul className="space-y-2 text-sm text-fg" data-update-pii-list>
                {localEval.pii.findings.map((finding) => (
                  <li key={`${finding.field}-${finding.kind}`} className="space-y-0.5 break-words">
                    <p className="font-semibold text-fg">
                      {finding.labelVi} ({finding.field === "title" ? "Tiêu đề" : "Nội dung"} ·{" "}
                      <span className="tabular-nums">{finding.count}</span> vị trí)
                    </p>
                    {finding.maskedSamples.length > 0 && (
                      <p className="font-mono text-xs text-muted" data-update-pii-samples>
                        Mẫu đã che: {finding.maskedSamples.join(", ")}
                      </p>
                    )}
                    <p className="text-fg">{finding.adviceVi}</p>
                  </li>
                ))}
              </ul>

              {localEval.pii.redactableMatches > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    data-update-mask-pii
                    onClick={handleMaskPii}
                  >
                    Che mờ thông tin nhạy cảm ({localEval.pii.redactableMatches})
                  </Button>
                  <span className="text-sm text-muted">
                    Xử lý ngay trên trình duyệt, giữ nguyên số tiền VNĐ, ngày tháng và liên kết.
                  </span>
                </div>
              )}
            </div>
          </Callout>
        )}

        {/* Persistent Undo confirmation after 1-click local PII masking */}
        {activePiiMaskUndo && (
          <Callout tone="success" title="Đã che mờ thông tin cá nhân trên trình duyệt" data-update-pii-masked-banner>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg">
                Đã che <span className="font-semibold tabular-nums">{activePiiMaskUndo.redactedCount}</span> mục thông
                tin nhạy cảm. Nếu cần chỉnh lại từ bản gốc, bạn có thể hoàn tác.
              </p>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 shrink-0"
                data-update-undo-pii
                onClick={handleUndoPiiMask}
              >
                Hoàn tác che mờ
              </Button>
            </div>
          </Callout>
        )}

        {/* Decree 93 Art. 19 visibility honesty nudge */}
        {localEval.visibilityHonestyNudgeVi && (
          <Callout tone="warning" title="Lưu ý phạm vi hiển thị (Điều 19 NĐ 93/2021)" data-update-visibility-nudge>
            <div className="space-y-2">
              <p className="text-sm text-fg">{localEval.visibilityHonestyNudgeVi}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  data-update-nudge-apply-public
                  onClick={() => applySuggestedVisibility("public", "local")}
                >
                  Chọn phạm vi Công khai
                </Button>
              </div>
            </div>
          </Callout>
        )}

        {/* Undo confirmation after 1-click local Decree 93 visibility switch */}
        {activeVisibilityUndo && activeVisibilityUndo.source === "local" && (
          <Callout tone="info" title="Đã đổi phạm vi hiển thị" data-update-nudge-undo-banner>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg">
                Đã chọn phạm vi{" "}
                <strong className="font-semibold text-fg">
                  {visibilityLabelVi(activeVisibilityUndo.appliedValue)}
                </strong>
                .
              </p>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 shrink-0"
                data-update-nudge-undo-visibility
                onClick={undoSuggestedVisibility}
              >
                Hoàn tác
              </Button>
            </div>
          </Callout>
        )}

        {/* Collapsible 5-item transparency checklist (button[aria-expanded] + ul, zero details/ol) */}
        <div>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 justify-start gap-2 px-2 text-left text-sm"
            aria-expanded={checklistOpen}
            aria-controls={checklistId}
            data-update-checklist-toggle
            onClick={() => setChecklistOpen((prev) => !prev)}
          >
            <span>
              {checklistOpen
                ? "Thu gọn 5 tiêu chí minh bạch bài cập nhật"
                : `Xem chi tiết ${localEval.checks.length} tiêu chí minh bạch (${passedCount} đạt)`}
            </span>
            <ChevronDownIcon width={16} height={16} className={checklistOpen ? "shrink-0 rotate-180" : "shrink-0"} />
          </Button>

          <div
            id={checklistId}
            hidden={!checklistOpen}
            className={checklistOpen ? "mt-3 border-t border-border pt-3" : undefined}
          >
            <ul className="divide-y divide-border" data-update-checklist>
              {localEval.checks.map((item) => (
                <TransparencyCheckRow key={item.id} item={item} />
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Layer 2: Explicit Opt-In AI Update Coach */}
      <div className="mt-4 space-y-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={toneSelectId} className="label">
              Giọng văn gợi ý
            </label>
            <select
              id={toneSelectId}
              className="field min-h-11 w-auto text-sm"
              value={tone}
              disabled={isLoading}
              data-update-ai-tone
              onChange={(event) => setTone(event.target.value as CampaignUpdateTone)}
            >
              {TONE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.labelVi}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="secondary"
            className="min-h-11 gap-2"
            disabled={isLoading}
            aria-busy={isLoading}
            data-update-ai-run
            onClick={() => {
              void handleAiCoach()
            }}
          >
            <SparkIcon width={20} height={20} />
            <span>
              {isLoading
                ? "Đang phân tích gợi ý AI…"
                : response
                  ? "Gợi ý biên tập lại bằng AI"
                  : "Gợi ý biên tập bằng AI"}
            </span>
          </Button>

          {isLoading && (
            <Button type="button" variant="ghost" className="min-h-11" data-update-ai-cancel onClick={handleCancelAi}>
              Hủy
            </Button>
          )}
        </div>

        <p className="text-sm text-muted">
          {isLoading
            ? "Đang rà soát bố cục và dữ liệu cá nhân, không làm thay đổi nội dung bạn đang soạn."
            : "Tối đa 10 lượt / 15 phút · Không tự ý ghi đè bản nháp của bạn."}
        </p>

        {/* Polite status announcer for local mask, AI coach, Apply & Undo actions */}
        <p aria-live="polite" aria-atomic="true" className="sr-only" data-update-live-status>
          {statusAnnouncement}
        </p>

        {errorState && (
          <Callout tone={errorState.tone} role="alert" data-update-ai-error>
            {errorState.messageVi}
          </Callout>
        )}

        {response && (
          <div className="space-y-5 border-t border-border pt-4" data-update-ai-results>
            <div className="space-y-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-fg">Nhận xét &amp; gợi ý biên tập</h4>
                <Badge tone="neutral" wrap data-update-ai-provider>
                  {PROVIDER_LABELS_VI[response.coach.provider]}
                </Badge>
              </div>

              <p className="max-w-[68ch] text-base text-fg" data-update-ai-summary>
                {response.coach.coachSummaryVi}
              </p>

              {response.coach.topTipsVi.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-fg">Điểm nên ưu tiên bổ sung:</p>
                  <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm text-fg" data-update-ai-tips>
                    {response.coach.topTipsVi.map((tip, idx) => (
                      <li key={`${idx}-${tip}`} className="break-words">
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {(response.coach.polishedTitle || response.coach.polishedBody || showAiVisibilityBlock) && (
              <div className="space-y-4 border-t border-border pt-4" data-update-ai-suggestions>
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-fg">Gợi ý biên tập (chỉ áp dụng khi bạn bấm chọn)</h4>
                  <p className="max-w-[68ch] text-sm text-muted">
                    Bấm &ldquo;Áp dụng&rdquo; để điền vào từng trường tương ứng và &ldquo;Hoàn tác&rdquo; nếu muốn quay
                    về nội dung cũ. Mọi chỉnh sửa thủ công của bạn sẽ được ưu tiên giữ nguyên.
                  </p>
                </div>

                {/* Suggested Title */}
                {response.coach.polishedTitle && (
                  <div className="space-y-2 border-t border-border pt-3" data-update-suggestion="title">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Tiêu đề gợi ý</p>
                      {activeTitleUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <p className="max-w-[68ch] rounded bg-surface p-3 text-base break-words text-fg">
                      {response.coach.polishedTitle}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-update="title"
                        onClick={() => applySuggestedTitle(response.coach.polishedTitle!)}
                      >
                        Áp dụng
                      </Button>
                      {activeTitleUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-update="title"
                          onClick={undoSuggestedTitle}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Body */}
                {response.coach.polishedBody && (
                  <div className="space-y-2 border-t border-border pt-3" data-update-suggestion="body">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Nội dung gợi ý (Markdown)</p>
                      {activeBodyUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <pre className="max-h-60 overflow-auto rounded bg-surface p-3 font-mono text-sm break-words whitespace-pre-wrap text-fg">
                      {response.coach.polishedBody}
                    </pre>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-update="body"
                        onClick={() => applySuggestedBody(response.coach.polishedBody!)}
                      >
                        Áp dụng
                      </Button>
                      {activeBodyUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-update="body"
                          onClick={undoSuggestedBody}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Visibility */}
                {showAiVisibilityBlock && (
                  <div className="space-y-2 border-t border-border pt-3" data-update-suggestion="visibility">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Phạm vi hiển thị khuyến nghị</p>
                      {activeVisibilityUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <p className="max-w-[68ch] rounded bg-surface p-3 text-sm text-fg">
                      Khuyến nghị chọn phạm vi{" "}
                      <strong className="font-semibold text-fg">
                        {visibilityLabelVi(response.coach.recommendedVisibility)}
                      </strong>{" "}
                      cho bản cập nhật này.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-update="visibility"
                        onClick={() => applySuggestedVisibility(response.coach.recommendedVisibility, "ai")}
                      >
                        Áp dụng ({visibilityLabelVi(response.coach.recommendedVisibility)})
                      </Button>
                      {activeVisibilityUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-update="visibility"
                          onClick={undoSuggestedVisibility}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="max-w-[68ch] border-t border-border pt-3 text-xs text-muted" data-update-ai-disclaimer>
              {response.disclaimerVi || CAMPAIGN_UPDATE_AI_DISCLAIMER_VI}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function TransparencyCheckRow({ item }: { item: UpdateTransparencyCheckItem }) {
  const isPass = item.status === "pass"
  const isWarn = item.status === "warn"
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <span
        className={
          isPass
            ? "mt-0.5 shrink-0 text-primary"
            : isWarn
              ? "mt-0.5 shrink-0 text-warning"
              : "mt-0.5 shrink-0 text-danger"
        }
        aria-hidden="true"
      >
        {isPass ? <CheckIcon width={16} height={16} /> : <AlertCircleIcon width={16} height={16} />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium text-fg">{item.labelVi}</p>
          <span className="text-xs text-muted tabular-nums">
            {item.points}/{item.maxPoints} điểm
          </span>
        </div>
        <p className="max-w-[68ch] break-words text-muted">{item.detailVi}</p>
        {item.articleRef && <p className="text-xs text-muted">Căn cứ: {item.articleRef}</p>}
      </div>
    </li>
  )
}
