"use client"

import clsx from "clsx"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, HeartIcon, LedgerIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { CAMPAIGN_GOAL_PRESETS, VndAmountField } from "@/components/VndAmountField"
import { getCampaignStarterTemplate, type CampaignStarterTemplateId } from "@/lib/campaign-starter-templates"
import {
  CAMPAIGN_TEMPLATES,
  formatTemplateGoal,
  isTemplateCompatibleWithType,
  type CampaignTemplate,
  type CampaignTemplateId,
} from "@/lib/campaign-templates"
import type { CampaignType } from "@/lib/campaigns"
import type { ActionResult } from "@/lib/errors"
import { formatVnd } from "@/lib/format"
import { detectTextPiiKinds, formatPiiKindLabels } from "@/lib/pii-guard"
import { MIN_GOAL } from "@/lib/validation"
import { MAX_VND_AMOUNT } from "@/lib/vnd-amount"

import { DraftCampaignCardPreview, draftCategoryLabelFromSlug } from "./DraftCampaignCardPreview"
import {
  clearLaunchDraftSession,
  getBrowserSearchSnapshot,
  getClientHydratedSnapshot,
  getServerHydratedSnapshot,
  getServerLaunchDraftSnapshot,
  getServerSearchSnapshot,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  mergeLaunchDraftSnapshot,
  noOpSubscribe,
  parseLaunchDraftGoal,
  persistAndScrubLegacyUrlTitle,
  readAvailableLaunchDraftSnapshot,
  readLaunchDraftSession,
  sanitizeLaunchDraftTitle,
  subscribeLaunchDraftSession,
  type SanitizedLaunchDraft,
} from "./launch-draft"

/** A campaign type choice: a bordered option; the checked one takes the selected fill (DESIGN.md 6). */
const TYPE_CHOICE =
  "flex cursor-pointer gap-3 rounded-md border border-border bg-raised p-4 transition-colors duration-150 hover:bg-surface has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:ring-1 has-[:checked]:ring-primary"

const TITLE_MIN_LENGTH = 5
const TITLE_MAX_LENGTH = MAX_LAUNCH_DRAFT_TITLE_LENGTH
const TITLE_PII_WARNING_ID = "title_pii_warning"
const TITLE_LENGTH_HINT_ID = "title_length_hint"

export interface StartCampaignInitialDraft {
  campaignType?: CampaignType
  title?: string
  formattedGoal?: string
  hasExplicitKind?: boolean
}

function isNextRedirectError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const digest = (error as { digest?: unknown }).digest
  if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return true
  const message = (error as { message?: unknown }).message
  return typeof message === "string" && message.startsWith("NEXT_REDIRECT")
}

/**
 * Campaign creation form on /tao-chien-dich with optional quick-start Vietnamese
 * templates (DOS/Give#338) and safe post-login Step 1 draft pre-fill via browser-local
 * `sessionStorage` + structured URL params (DOS/Give#761 & #819).
 * Defaults to "blank" and keeps type/title/goal uncontrolled so pre-hydration edits
 * and zero-JS submissions remain intact.
 */
export function StartCampaignForm({
  action,
  initialDraft,
  initialTemplateId = null,
  organizerName = null,
  organizerVerified = false,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
  /** Optional sanitized Step 1 draft choices preserved across sign-in. */
  initialDraft?: StartCampaignInitialDraft
  /** Optional allowlisted `?template=` starter template ID from `/trai-nghiem/[slug]`. */
  initialTemplateId?: CampaignStarterTemplateId | null
  /** Optional organizer display name shown in the live campaign card preview. */
  organizerName?: string | null
  /** Whether the organizer's verification badge is verified for the live preview. */
  organizerVerified?: boolean
}) {
  const initialType: CampaignType = initialDraft?.campaignType === "back" ? "back" : "give"
  const initialTitle = sanitizeLaunchDraftTitle(initialDraft?.title)
  const initialGoalVnd = parseLaunchDraftGoal(initialDraft?.formattedGoal)
  const initialFormattedGoal =
    initialDraft?.formattedGoal !== undefined
      ? initialDraft.formattedGoal
      : initialGoalVnd !== null
        ? formatTemplateGoal(initialGoalVnd)
        : ""
  const hasExplicitInitialKind = initialDraft?.hasExplicitKind ?? initialDraft?.campaignType !== undefined

  const baseInitialDraft = useMemo<SanitizedLaunchDraft>(() => {
    const kind = initialType === "back" ? "creative" : "charity"
    return {
      kind,
      campaignType: initialType,
      title: initialTitle,
      goalVnd: initialGoalVnd,
      formattedGoal: initialFormattedGoal,
      hasUserChoices: kind === "creative" || initialTitle.length > 0 || initialFormattedGoal.length > 0,
      hasExplicitKind: hasExplicitInitialKind,
    }
  }, [hasExplicitInitialKind, initialFormattedGoal, initialGoalVnd, initialTitle, initialType])

  const ssrDraft = useMemo(
    () => mergeLaunchDraftSnapshot(baseInitialDraft, "", "", initialTemplateId),
    [baseInitialDraft, initialTemplateId]
  )
  const ssrType = ssrDraft.campaignType
  const ssrTitle = ssrDraft.title

  const isHydrated = useSyncExternalStore(noOpSubscribe, getClientHydratedSnapshot, getServerHydratedSnapshot)
  const rawSession = useSyncExternalStore(
    subscribeLaunchDraftSession,
    readAvailableLaunchDraftSnapshot,
    getServerLaunchDraftSnapshot
  )
  const browserSearch = useSyncExternalStore(noOpSubscribe, getBrowserSearchSnapshot, getServerSearchSnapshot)
  const hydratedDraft = useMemo(
    () => mergeLaunchDraftSnapshot(baseInitialDraft, rawSession, browserSearch, initialTemplateId),
    [baseInitialDraft, rawSession, browserSearch, initialTemplateId]
  )

  const [selectedIdOverride, setSelectedIdOverride] = useState<CampaignTemplateId | null>(null)
  const [previewType, setPreviewType] = useState<CampaignType>(ssrType)
  const [previewTitle, setPreviewTitle] = useState<string>(ssrTitle)
  const [goalOverride, setGoalOverride] = useState<{ amount: number | null; syncKey: number } | null>(null)
  const hydratedStarter = hydratedDraft.starterTemplateId
    ? getCampaignStarterTemplate(hydratedDraft.starterTemplateId)
    : null
  const initialTemplateIdForDraft: CampaignTemplateId =
    hydratedStarter && hydratedStarter.type === hydratedDraft.campaignType
      ? hydratedStarter.campaignTemplateId
      : "blank"
  const hydratedTemplateId: CampaignTemplateId =
    hydratedStarter && hydratedStarter.type === hydratedDraft.campaignType && hydratedStarter.type === previewType
      ? hydratedStarter.campaignTemplateId
      : "blank"
  const selectedId: CampaignTemplateId = selectedIdOverride ?? hydratedTemplateId
  const rawHydratedSummary = (hydratedDraft.summary ?? "").trim()
  const rawHydratedStory = (hydratedDraft.story ?? "").trim()
  const hasCustomHydratedOutline =
    (rawHydratedSummary.length > 0 || rawHydratedStory.length > 0) &&
    (!hydratedStarter ||
      (rawHydratedSummary !== "" && rawHydratedSummary !== hydratedStarter.summary.trim()) ||
      (rawHydratedStory !== "" && rawHydratedStory !== hydratedStarter.story.trim()))
  const shouldSubmitHydratedOutline =
    hasCustomHydratedOutline || (selectedId === hydratedTemplateId && previewType === hydratedDraft.campaignType)
  const hydratedSummary = shouldSubmitHydratedOutline ? rawHydratedSummary : ""
  const hydratedStory = shouldSubmitHydratedOutline ? rawHydratedStory : ""
  const effectiveGoalVnd: number | null = goalOverride ? goalOverride.amount : hydratedDraft.goalVnd
  const goalSyncKey: number = goalOverride?.syncKey ?? 0

  const isDirty =
    selectedId !== initialTemplateIdForDraft ||
    previewType !== hydratedDraft.campaignType ||
    previewTitle !== hydratedDraft.title ||
    effectiveGoalVnd !== hydratedDraft.goalVnd

  const optionRefs = useRef<(HTMLButtonElement | null)[]>([])
  const giveRadioRef = useRef<HTMLInputElement>(null)
  const backRadioRef = useRef<HTMLInputElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const appliedHydrationRef = useRef(false)
  const pendingHydrationSyncRef = useRef<{ title?: string; type?: CampaignType } | null>(null)
  const beforeUnloadHandlerRef = useRef<((event: BeforeUnloadEvent) => void) | null>(null)
  const suppressBeforeUnloadRef = useRef(false)
  const [submitSuppressed, setSubmitSuppressed] = useState(false)
  const isDirtyRef = useRef(isDirty)
  const isMountedRef = useRef(false)

  useEffect(() => {
    isDirtyRef.current = isDirty
  }, [isDirty])

  const clearSubmitSuppression = useCallback(() => {
    pendingHydrationSyncRef.current = null
    if (!suppressBeforeUnloadRef.current) return
    suppressBeforeUnloadRef.current = false
    setSubmitSuppressed(false)
  }, [])

  const detachBeforeUnload = useCallback(() => {
    const handler = beforeUnloadHandlerRef.current
    if (!handler) return
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", handler)
    }
    beforeUnloadHandlerRef.current = null
  }, [])

  const attachBeforeUnload = useCallback(() => {
    if (beforeUnloadHandlerRef.current || typeof window === "undefined") return
    const handler = (event: BeforeUnloadEvent) => {
      if (suppressBeforeUnloadRef.current) return
      event.preventDefault()
      event.returnValue = ""
    }
    beforeUnloadHandlerRef.current = handler
    window.addEventListener("beforeunload", handler)
  }, [])

  useEffect(() => {
    if (!isHydrated) return
    const titleEl = titleInputRef.current
    if (titleEl && titleEl.value !== ssrTitle) {
      setPreviewTitle(titleEl.value)
    }
    const backEl = backRadioRef.current
    if (backEl) {
      const domCheckedType: CampaignType = backEl.checked ? "back" : "give"
      if (domCheckedType !== ssrType) {
        setPreviewType(domCheckedType)
      }
    }
  }, [ssrTitle, ssrType, isHydrated])

  useEffect(() => {
    if (!isHydrated || appliedHydrationRef.current) return

    const hasDiff = hydratedDraft.title !== ssrTitle || hydratedDraft.campaignType !== ssrType
    if (!hasDiff) return
    appliedHydrationRef.current = true
    const pendingSync: { title?: string; type?: CampaignType } = {}

    const titleEl = titleInputRef.current
    if (titleEl && titleEl.value === ssrTitle && hydratedDraft.title !== ssrTitle) {
      titleEl.value = hydratedDraft.title
      titleEl.dispatchEvent(new Event("input", { bubbles: true }))
      setPreviewTitle(hydratedDraft.title)
      pendingSync.title = hydratedDraft.title
    }

    const giveEl = giveRadioRef.current
    const backEl = backRadioRef.current
    if (giveEl && backEl) {
      const domCheckedType: CampaignType = backEl.checked ? "back" : "give"
      if (domCheckedType === ssrType && hydratedDraft.campaignType !== ssrType) {
        giveEl.checked = hydratedDraft.campaignType === "give"
        backEl.checked = hydratedDraft.campaignType === "back"
        const activeRadio = hydratedDraft.campaignType === "back" ? backEl : giveEl
        activeRadio.dispatchEvent(new Event("change", { bubbles: true }))
        setPreviewType(hydratedDraft.campaignType)
        pendingSync.type = hydratedDraft.campaignType
      }
    }

    if (pendingSync.title !== undefined || pendingSync.type !== undefined) {
      pendingHydrationSyncRef.current = pendingSync
    }
  }, [hydratedDraft, ssrTitle, ssrType, isHydrated])

  useEffect(() => {
    if (!isHydrated) return
    const pendingSync = pendingHydrationSyncRef.current
    if (pendingSync) {
      const titleSynced = pendingSync.title === undefined || previewTitle === pendingSync.title
      const typeSynced = pendingSync.type === undefined || previewType === pendingSync.type
      if (!titleSynced || !typeSynced) return
      pendingHydrationSyncRef.current = null
    }
    if (isDirty && !submitSuppressed && !suppressBeforeUnloadRef.current) {
      attachBeforeUnload()
    } else {
      detachBeforeUnload()
    }
  }, [attachBeforeUnload, detachBeforeUnload, isDirty, isHydrated, previewTitle, previewType, submitSuppressed])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      detachBeforeUnload()
    }
  }, [detachBeforeUnload])

  useEffect(() => {
    if (!isHydrated) return
    readLaunchDraftSession()
    persistAndScrubLegacyUrlTitle(baseInitialDraft)
  }, [baseInitialDraft, isHydrated])

  useEffect(() => {
    if (!isHydrated) return
    const titleEl = titleInputRef.current
    const formEl = titleEl?.form
    if (!titleEl || !formEl) return

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const handleReset = () => {
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        if (!cancelled) {
          clearSubmitSuppression()
          setPreviewTitle(titleEl.value)
          if (backRadioRef.current) {
            setPreviewType(backRadioRef.current.checked ? "back" : "give")
          }
        }
      }, 0)
    }

    formEl.addEventListener("reset", handleReset)
    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      formEl.removeEventListener("reset", handleReset)
    }
  }, [clearSubmitSuppression, isHydrated])

  const titlePiiKinds = useMemo(() => detectTextPiiKinds(previewTitle), [previewTitle])
  const hasTitlePii = titlePiiKinds.length > 0
  const titleCharCount = previewTitle.length
  const trimmedTitleLength = previewTitle.trim().length
  const titleCharsRemaining = Math.max(0, TITLE_MIN_LENGTH - trimmedTitleLength)
  const isTitleBelowMin = trimmedTitleLength > 0 && trimmedTitleLength < TITLE_MIN_LENGTH
  const isTitleOverMax = titleCharCount > TITLE_MAX_LENGTH
  const titleMinHintText =
    trimmedTitleLength === 0
      ? `Tối thiểu ${TITLE_MIN_LENGTH} ký tự`
      : isTitleBelowMin
        ? `Cần thêm ${titleCharsRemaining} ký tự (tối thiểu ${TITLE_MIN_LENGTH} ký tự)`
        : `Đạt tối thiểu ${TITLE_MIN_LENGTH} ký tự`
  const titleDescribedBy = [TITLE_LENGTH_HINT_ID, hasTitlePii ? TITLE_PII_WARNING_ID : null].filter(Boolean).join(" ")

  const handleCreateAction = useCallback(
    async (prevState: ActionResult, formData: FormData): Promise<ActionResult> => {
      suppressBeforeUnloadRef.current = true
      setSubmitSuppressed(true)
      detachBeforeUnload()
      try {
        const result = await action(prevState, formData)
        if (result && !result.ok) {
          if (isMountedRef.current) {
            suppressBeforeUnloadRef.current = false
            setSubmitSuppressed(false)
            if (isDirtyRef.current) attachBeforeUnload()
          }
          return result
        }
        clearLaunchDraftSession()
        return result
      } catch (error) {
        if (isNextRedirectError(error)) {
          clearLaunchDraftSession()
        } else if (isMountedRef.current) {
          suppressBeforeUnloadRef.current = false
          setSubmitSuppressed(false)
          if (isDirtyRef.current) attachBeforeUnload()
        }
        throw error
      }
    },
    [action, attachBeforeUnload, detachBeforeUnload]
  )

  const selectedTemplate = CAMPAIGN_TEMPLATES.find((t) => t.id === selectedId) ?? CAMPAIGN_TEMPLATES[0]
  const activeTemplate = selectedTemplate.id === "blank" ? null : selectedTemplate
  const suggestedGoal = activeTemplate?.suggestedGoal ?? null

  function selectTemplate(template: CampaignTemplate) {
    if (template.id === selectedId) return
    clearSubmitSuppression()
    const previous = CAMPAIGN_TEMPLATES.find((t) => t.id === selectedId)
    setSelectedIdOverride(template.id)
    setPreviewType(template.type)

    if (giveRadioRef.current) giveRadioRef.current.checked = template.type === "give"
    if (backRadioRef.current) backRadioRef.current.checked = template.type === "back"

    if (template.suggestedGoal !== null) {
      setGoalOverride((prev) => ({
        amount: template.suggestedGoal,
        syncKey: (prev?.syncKey ?? 0) + 1,
      }))
    } else if (
      previous?.suggestedGoal !== null &&
      previous?.suggestedGoal !== undefined &&
      effectiveGoalVnd === previous.suggestedGoal
    ) {
      setGoalOverride((prev) => ({
        amount: null,
        syncKey: (prev?.syncKey ?? 0) + 1,
      }))
    }
  }

  function handleTypeChange(nextType: CampaignType) {
    clearSubmitSuppression()
    setPreviewType(nextType)
    if (activeTemplate && !isTemplateCompatibleWithType(activeTemplate, nextType)) {
      setSelectedIdOverride("blank")
      if (activeTemplate.suggestedGoal !== null && effectiveGoalVnd === activeTemplate.suggestedGoal) {
        setGoalOverride((prev) => ({
          amount: null,
          syncKey: (prev?.syncKey ?? 0) + 1,
        }))
      }
    }
  }

  function handleTemplateKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = CAMPAIGN_TEMPLATES.length
    let nextIndex: number | null = null
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count
    } else if (event.key === "Home") {
      nextIndex = 0
    } else if (event.key === "End") {
      nextIndex = count - 1
    }
    if (nextIndex === null) return
    event.preventDefault()
    const next = CAMPAIGN_TEMPLATES[nextIndex]
    selectTemplate(next)
    optionRefs.current[nextIndex]?.focus()
  }

  const activeHydratedStarter =
    hydratedStarter &&
    hydratedStarter.type === hydratedDraft.campaignType &&
    hydratedStarter.type === previewType &&
    selectedId === hydratedTemplateId
      ? hydratedStarter
      : null
  const previewCategorySlug = activeHydratedStarter ? activeHydratedStarter.categorySlug : activeTemplate?.categorySlug
  const previewCategoryLabel = draftCategoryLabelFromSlug(previewCategorySlug)

  return (
    <div className="mt-6 grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-6 [&>*]:min-w-0">
      <ActionForm action={isHydrated ? handleCreateAction : action} className="max-w-160 space-y-6 lg:col-span-8">
        <input type="hidden" name="template_id" value={selectedId} />
        {activeHydratedStarter && <input type="hidden" name="starter_template_id" value={activeHydratedStarter.id} />}
        {hydratedSummary.length > 0 && <input type="hidden" name="summary" value={hydratedSummary} />}
        {hydratedStory.length > 0 && <input type="hidden" name="story" value={hydratedStory} />}

        <div className="noscript:hidden">
          <div className="mb-2 flex items-center gap-1.5">
            <div id="template_picker_label" className="text-sm font-medium text-fg">
              Mẫu khởi tạo
            </div>
            <InfoTip id="template_hint" variant="help" label="Giải thích cách hoạt động của mẫu khởi tạo chiến dịch">
              {activeTemplate
                ? "Bản nháp sẽ được điền sẵn danh mục gợi ý, tóm tắt, khung câu chuyện và 3 câu hỏi thường gặp để bạn chỉnh sửa."
                : "Chọn một mẫu để gợi ý nhanh loại chiến dịch, mục tiêu và khung nội dung, hoặc tự tạo từ đầu."}
            </InfoTip>
          </div>
          <div
            role="radiogroup"
            aria-labelledby="template_picker_label"
            aria-describedby="template_hint"
            className="grid gap-2.5 sm:grid-cols-2 [&>*]:min-w-0"
          >
            {CAMPAIGN_TEMPLATES.map((template, index) => {
              const selected = selectedId === template.id
              const isBlank = template.id === "blank"
              const nameId = `template_name_${template.id}`
              const metaId = `template_meta_${template.id}`
              const descId = `template_desc_${template.id}`
              return (
                <button
                  key={template.id}
                  ref={(el) => {
                    optionRefs.current[index] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-labelledby={nameId}
                  aria-describedby={`${metaId} ${descId}`}
                  tabIndex={selected ? 0 : -1}
                  data-template-id={template.id}
                  onClick={() => selectTemplate(template)}
                  onKeyDown={(event) => handleTemplateKeyDown(event, index)}
                  className={clsx(
                    "flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-md border px-3.5 py-2.5 text-left transition-colors duration-150",
                    isBlank && "sm:col-span-2",
                    selected
                      ? "border-primary bg-primary-soft ring-1 ring-primary"
                      : "border-border bg-raised hover:bg-surface"
                  )}
                >
                  <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      {isBlank ? (
                        <LedgerIcon width={16} height={16} className="shrink-0 text-muted" />
                      ) : template.type === "give" ? (
                        <HeartIcon width={16} height={16} className="shrink-0 text-primary" />
                      ) : (
                        <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
                      )}
                      <span id={nameId} className="text-sm font-semibold break-words text-fg">
                        {template.name}
                      </span>
                    </span>
                    <span id={metaId} className="text-sm text-muted tabular-nums">
                      {isBlank
                        ? "Bắt đầu trống"
                        : template.suggestedGoal !== null
                          ? `${template.type === "give" ? "Từ thiện" : "Dự án sáng tạo"} · ${formatVnd(template.suggestedGoal)}`
                          : template.type === "give"
                            ? "Từ thiện"
                            : "Dự án sáng tạo"}
                    </span>
                  </span>
                  <span id={descId} className="line-clamp-1 text-sm text-muted">
                    {template.tagline}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <fieldset aria-describedby="campaign_type_hint">
          <legend className="sr-only">Loại chiến dịch</legend>
          <div className="mb-2 flex items-center gap-1.5">
            <span aria-hidden="true" className="text-sm font-medium text-fg">
              Loại chiến dịch
            </span>
            <InfoTip id="campaign_type_hint" label="Lưu ý về việc thay đổi loại chiến dịch sau khi gửi duyệt">
              Không đổi được loại sau khi gửi duyệt.
            </InfoTip>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <label className={TYPE_CHOICE}>
              <input
                ref={giveRadioRef}
                type="radio"
                name="type"
                value="give"
                defaultChecked={ssrType === "give"}
                onChange={() => handleTypeChange("give")}
                className="mt-1 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  <HeartIcon className="text-primary" />
                  Từ thiện
                </span>
                <span className="mt-1 block text-sm text-fg">Nhận ủng hộ linh hoạt, không cần đạt đủ mục tiêu.</span>
              </span>
            </label>
            <label className={TYPE_CHOICE}>
              <input
                ref={backRadioRef}
                type="radio"
                name="type"
                value="back"
                defaultChecked={ssrType === "back"}
                onChange={() => handleTypeChange("back")}
                className="mt-1 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  <SparkIcon className="text-accent" />
                  Dự án sáng tạo
                </span>
                <span className="mt-1 block text-sm text-fg">
                  Người ủng hộ cam kết trước, chỉ trả tiền khi dự án đạt mục tiêu.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div>
          <Field
            htmlFor="title"
            label="Tiêu đề"
            info={
              activeTemplate
                ? `Gợi ý theo mẫu ${activeTemplate.name}. Bạn có thể tự đặt tiêu đề riêng (5–120 ký tự).`
                : undefined
            }
            infoId="title_hint"
            infoLabel="Giải thích gợi ý tiêu đề theo mẫu"
          >
            <input
              ref={titleInputRef}
              id="title"
              name="title"
              className="field"
              defaultValue={ssrTitle}
              onChange={(event) => {
                clearSubmitSuppression()
                setPreviewTitle(event.target.value)
              }}
              aria-describedby={titleDescribedBy}
              required
              minLength={TITLE_MIN_LENGTH}
              maxLength={TITLE_MAX_LENGTH}
              placeholder={activeTemplate ? activeTemplate.titlePlaceholder : undefined}
            />
          </Field>
          <div
            id={TITLE_LENGTH_HINT_ID}
            className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-muted"
          >
            <span data-title-min-hint className={clsx(isTitleBelowMin && "text-warning")}>
              {titleMinHintText}
            </span>
            <span className="sr-only">. </span>
            <span
              data-title-counter
              className={clsx(
                "ml-auto shrink-0 tabular-nums",
                isTitleOverMax
                  ? "font-medium text-danger"
                  : titleCharCount === TITLE_MAX_LENGTH && "font-medium text-fg"
              )}
            >
              {titleCharCount} / {TITLE_MAX_LENGTH}
            </span>
          </div>
          <div role="status" aria-live="polite" className="empty:mt-0">
            {hasTitlePii && (
              <Callout
                id={TITLE_PII_WARNING_ID}
                tone="warning"
                title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(titlePiiKinds)}`}
                data-public-pii-warning="true"
                className="mt-2 text-sm"
              >
                <p className="max-w-[68ch]">
                  Tiêu đề chiến dịch sẽ hiển thị công khai khi phát hành. Để bảo vệ quyền riêng tư theo Nghị định
                  13/2023/NĐ-CP, hãy xóa SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân. Bạn vẫn có thể tiếp tục tạo
                  bản nháp nếu chắc chắn muốn giữ nguyên.
                </p>
              </Callout>
            )}
          </div>
        </div>

        <VndAmountField
          id="goal_amount"
          name="goal_amount"
          label="Mục tiêu (₫)"
          presetGroupLabel="Chọn nhanh mức mục tiêu"
          presets={CAMPAIGN_GOAL_PRESETS}
          minAmount={MIN_GOAL}
          maxAmount={MAX_VND_AMOUNT}
          placeholder={suggestedGoal !== null ? formatTemplateGoal(suggestedGoal) : "50.000.000"}
          value={effectiveGoalVnd}
          syncKey={goalSyncKey}
          onAmountChange={(nextAmount) => {
            clearSubmitSuppression()
            setGoalOverride((prev) => ({ amount: nextAmount, syncKey: prev?.syncKey ?? 0 }))
          }}
          info={
            suggestedGoal !== null
              ? `Mục tiêu gợi ý cho mẫu này (${formatVnd(suggestedGoal)}). Bạn có thể sửa lại bất kỳ mức nào từ 10.000 ₫.`
              : undefined
          }
          infoId="goal_amount_hint"
          infoLabel="Giải thích mục tiêu gợi ý theo mẫu"
        />

        {(hydratedSummary.length > 0 || hydratedStory.length > 0) && !activeHydratedStarter && (
          <details
            data-hydrated-outline-notice
            className="group rounded-md bg-primary-soft px-4 py-2.5 text-sm text-fg"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <span>Đã đính kèm tóm tắt &amp; khung mô tả đã phác thảo</span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-primary transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="space-y-2 pt-2 pb-1">
              {hydratedSummary.length > 0 && <p className="font-medium text-fg">{hydratedSummary}</p>}
              {hydratedStory.length > 0 && (
                <pre className="overflow-x-auto rounded bg-raised p-3 font-sans text-sm break-words whitespace-pre-wrap text-muted">
                  {hydratedStory}
                </pre>
              )}
            </div>
          </details>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Tạo bản nháp</SubmitButton>
          <span className="inline-flex items-center gap-1.5 text-sm text-muted">
            <span>Lưu ở chế độ bản nháp riêng tư</span>
            <InfoTip id="start_campaign_next_steps_info" variant="info" label="Giải thích trạng thái bản nháp riêng tư">
              Chiến dịch mới được lưu ở chế độ bản nháp riêng tư (chưa công khai) để bạn bổ sung câu chuyện và gắn tài
              khoản nhận tiền trước khi gửi duyệt.
            </InfoTip>
          </span>
        </div>
      </ActionForm>

      <DraftCampaignCardPreview
        type={previewType}
        title={previewTitle}
        goalVnd={effectiveGoalVnd}
        categoryLabel={previewCategoryLabel}
        organizerName={organizerName}
        organizerVerified={organizerVerified}
        className="lg:sticky lg:top-24 lg:col-span-4"
      />
    </div>
  )
}
