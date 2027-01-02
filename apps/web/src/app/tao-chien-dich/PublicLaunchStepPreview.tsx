"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react"

import { CampaignStarterTemplates } from "@/components/campaign/CampaignStarterTemplates"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, HeartIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  getCampaignStarterTemplate,
  type CampaignStarterTemplate,
  type CampaignStarterTemplateId,
} from "@/lib/campaign-starter-templates"
import { formatTemplateGoal } from "@/lib/campaign-templates"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"
import { MIN_GOAL } from "@/lib/validation"

import { DraftCampaignCardPreview, draftCategoryLabelFromSlug } from "./DraftCampaignCardPreview"
import {
  buildLaunchLoginHref,
  buildLaunchReturnPath,
  clearLaunchDraftSession,
  getBrowserSearchSnapshot,
  getClientHydratedSnapshot,
  getServerHydratedSnapshot,
  getServerLaunchDraftSnapshot,
  getServerSearchSnapshot,
  MAX_LAUNCH_DRAFT_STORY_LENGTH,
  MAX_LAUNCH_DRAFT_SUMMARY_LENGTH,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  mergeLaunchDraftSnapshot,
  noOpSubscribe,
  parseGoalTypingDigits,
  persistAndScrubLegacyUrlTitle,
  readAvailableLaunchDraftSnapshot,
  readLaunchDraftSession,
  subscribeLaunchDraftSession,
  writeLaunchDraftSession,
  type LaunchDraftKind,
  type SanitizedLaunchDraft,
} from "./launch-draft"

export const PUBLIC_LAUNCH_GOAL_PRESETS = [10_000_000, 50_000_000, 100_000_000, 300_000_000] as const

const TYPE_CHOICE =
  "flex cursor-pointer gap-3 rounded-md border border-border bg-raised p-4 transition-colors duration-150 hover:bg-surface has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:ring-1 has-[:checked]:ring-primary"

/**
 * Hydration-safe preserved Step 1 draft banner on organizer onboarding (`/tao-chien-dich`,
 * `DOS/Give#761` & `DOS/Give#819`). Displays structured URL choices on SSR and seamlessly
 * upgrades with browser-local `sessionStorage` title/draft choices post-hydration while
 * scrubbing any legacy `?title=` query parameter from the address bar.
 */
export function PreservedLaunchDraftNotice({
  initialDraft,
  initialTemplateId = null,
}: {
  initialDraft: SanitizedLaunchDraft
  initialTemplateId?: CampaignStarterTemplateId | null
}) {
  const isHydrated = useSyncExternalStore(noOpSubscribe, getClientHydratedSnapshot, getServerHydratedSnapshot)
  const rawSession = useSyncExternalStore(
    subscribeLaunchDraftSession,
    readAvailableLaunchDraftSnapshot,
    getServerLaunchDraftSnapshot
  )
  const browserSearch = useSyncExternalStore(noOpSubscribe, getBrowserSearchSnapshot, getServerSearchSnapshot)
  const draft = useMemo(
    () => mergeLaunchDraftSnapshot(initialDraft, rawSession, browserSearch, initialTemplateId),
    [initialDraft, rawSession, browserSearch, initialTemplateId]
  )

  useEffect(() => {
    if (!isHydrated) return
    readLaunchDraftSession()
    persistAndScrubLegacyUrlTitle(initialDraft)
  }, [initialDraft, isHydrated])

  const hasSavedDraftContent = Boolean(
    draft.title || draft.goalVnd !== null || draft.starterTemplateId || draft.summary?.trim() || draft.story?.trim()
  )
  if (!hasSavedDraftContent) return null

  return (
    <div data-preserved-draft-notice className="rounded-md bg-primary-soft p-4 text-sm text-fg">
      <p className="font-semibold text-primary">Đã giữ bản phác thảo Bước 1 của bạn</p>
      <p className="mt-1 tabular-nums">
        {[
          draft.kind === "creative" ? "Dự án sáng tạo" : "Từ thiện",
          draft.title ? `“${draft.title}”` : null,
          draft.goalVnd !== null ? `Mục tiêu ${formatVnd(draft.goalVnd)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}{" "}
        — hoàn tất hồ sơ người tổ chức bên dưới để chuyển thẳng sang tạo bản nháp.
      </p>
    </div>
  )
}

/**
 * Public Step 1 campaign launch preview on `/tao-chien-dich` for unauthenticated
 * visitors (DOS/Give#761, #819, #1028). Lets prospective organizers explore *Từ thiện*
 * vs *Dự án sáng tạo* and draft their title & VND goal with live formatting before
 * signing in — keeping free-form titles strictly in same-tab `sessionStorage` and out of
 * `/auth/login?return_path=...` URLs.
 */
export function PublicLaunchStepPreview({
  initialDraft,
  initialTemplateId = null,
}: {
  initialDraft: SanitizedLaunchDraft
  initialTemplateId?: CampaignStarterTemplateId | null
}) {
  const isHydrated = useSyncExternalStore(noOpSubscribe, getClientHydratedSnapshot, getServerHydratedSnapshot)
  const rawSession = useSyncExternalStore(
    subscribeLaunchDraftSession,
    readAvailableLaunchDraftSnapshot,
    getServerLaunchDraftSnapshot
  )
  const browserSearch = useSyncExternalStore(noOpSubscribe, getBrowserSearchSnapshot, getServerSearchSnapshot)
  const hydratedDraft = useMemo(
    () => mergeLaunchDraftSnapshot(initialDraft, rawSession, browserSearch, initialTemplateId),
    [initialDraft, rawSession, browserSearch, initialTemplateId]
  )

  const [kindOverride, setKindOverride] = useState<LaunchDraftKind | null>(null)
  const [titleOverride, setTitleOverride] = useState<string | null>(null)
  const [goalOverride, setGoalOverride] = useState<string | null>(null)
  const [summaryOverride, setSummaryOverride] = useState<string | null>(null)
  const [storyOverride, setStoryOverride] = useState<string | null>(null)
  const [starterOverride, setStarterOverride] = useState<CampaignStarterTemplateId | null | undefined>(undefined)
  const [goalBlurred, setGoalBlurred] = useState(false)
  const outlineDetailsRef = useRef<HTMLDetailsElement>(null)

  const hasExplicitOrStoredKind =
    Boolean(hydratedDraft.hasExplicitKind) || Boolean(hydratedDraft.starterTemplateId) || hydratedDraft.hasUserChoices
  const defaultPreviewKind: LaunchDraftKind = hasExplicitOrStoredKind ? hydratedDraft.kind : "creative"
  const kind = kindOverride ?? defaultPreviewKind
  const title = titleOverride ?? hydratedDraft.title
  const goalInput = goalOverride ?? hydratedDraft.formattedGoal
  const summary = summaryOverride ?? hydratedDraft.summary ?? ""
  const story = storyOverride ?? hydratedDraft.story ?? ""
  const activeStarterId = starterOverride !== undefined ? starterOverride : (hydratedDraft.starterTemplateId ?? null)
  const activeStarter = getCampaignStarterTemplate(activeStarterId)

  useEffect(() => {
    if (!isHydrated) return
    readLaunchDraftSession()
    persistAndScrubLegacyUrlTitle(initialDraft)
  }, [initialDraft, isHydrated])

  const goalVnd = parseGoalTypingDigits(goalInput)
  const isBelowMinGoal = goalBlurred && goalVnd !== null && goalVnd < MIN_GOAL
  const isCharity = kind === "charity"
  const previewType = isCharity ? "give" : "back"
  const previewCategoryLabel =
    activeStarter && activeStarter.type === previewType ? draftCategoryLabelFromSlug(activeStarter.categorySlug) : null

  const currentDraft = useMemo(() => ({ title, summary, story, goalVnd }), [goalVnd, story, summary, title])

  const handleApplyStarterTemplate = useCallback((template: CampaignStarterTemplate) => {
    setStarterOverride(template.id)
    setKindOverride(template.type === "back" ? "creative" : "charity")
    setTitleOverride(template.title)
    setGoalOverride(formatTemplateGoal(template.goalAmount))
    setSummaryOverride(template.summary)
    setStoryOverride(template.story)
    setGoalBlurred(false)
    if (outlineDetailsRef.current) {
      outlineDetailsRef.current.open = true
    }
  }, [])

  function handleKindChange(nextKind: LaunchDraftKind) {
    setKindOverride(nextKind)
    const nextType = nextKind === "creative" ? "back" : "give"
    if (activeStarter && activeStarter.type !== nextType) {
      setStarterOverride(null)
    }
  }

  const hasDraftPayload =
    title.trim().length > 0 ||
    goalVnd !== null ||
    Boolean(activeStarter && activeStarter.type === previewType) ||
    summary.trim().length > 0 ||
    story.trim().length > 0
  const explicitCharity = kind === "charity" && (kindOverride === "charity" || Boolean(hydratedDraft.hasExplicitKind))

  const returnPath = buildLaunchReturnPath({
    kind,
    title,
    goal: goalVnd,
    explicitKind: explicitCharity,
  })
  const loginHref = buildLaunchLoginHref({
    kind,
    title,
    goal: goalVnd,
    explicitKind: explicitCharity,
  })

  function persistDraftToSession() {
    // Only persist to sessionStorage when the user entered draft content or picked a starter template;
    // bare kind choices (`creative` or explicit `charity`) travel safely in `?kind=` without blocking later handoffs.
    if (!hasDraftPayload) {
      setKindOverride(kind)
      clearLaunchDraftSession()
      return
    }
    writeLaunchDraftSession({
      kind,
      title,
      goalVnd,
      starterTemplateId: activeStarter && activeStarter.type === previewType ? activeStarter.id : null,
      summary,
      story,
    })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    persistDraftToSession()
    if (typeof window !== "undefined") {
      window.location.assign(loginHref)
    }
  }

  return (
    <section aria-labelledby="public-launch-heading" data-public-launch-preview className="space-y-6">
      <div>
        <h2 id="public-launch-heading" className="text-h2">
          Bước 1: Phác thảo chiến dịch của bạn
        </h2>
        <p className="mt-2 max-w-[68ch] text-sm text-muted">
          Chọn hình thức gây quỹ, đặt tiêu đề và mục tiêu dự kiến — thông tin sẽ được tự động giữ lại khi bạn đăng nhập.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-6 [&>*]:min-w-0">
        <form
          action="/auth/login"
          method="get"
          onSubmit={handleSubmit}
          className="max-w-160 space-y-6 lg:col-span-8"
          noValidate
        >
          <input type="hidden" name="return_path" value={returnPath} />

          <CampaignStarterTemplates
            activeTemplateId={activeStarter && activeStarter.type === previewType ? activeStarter.id : null}
            defaultGroup={previewType}
            currentDraft={currentDraft}
            onApplyTemplate={handleApplyStarterTemplate}
          />

          <fieldset aria-describedby="public_campaign_kind_hint">
            <legend className="sr-only">Loại chiến dịch</legend>
            <div className="mb-2 flex items-center gap-2">
              <span aria-hidden="true" className="text-sm font-medium text-fg">
                Loại chiến dịch
              </span>
              <InfoTip
                id="public_campaign_kind_hint"
                label="Giải thích sự khác biệt giữa Từ thiện và Dự án sáng tạo"
                variant="help"
              >
                Từ thiện nhận ủng hộ linh hoạt, không cần đạt đủ mục tiêu; Dự án sáng tạo chỉ thu tiền khi đạt đủ 100%
                mục tiêu.
              </InfoTip>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
              <label className={TYPE_CHOICE}>
                <input
                  type="radio"
                  name="kind"
                  value="creative"
                  checked={!isCharity}
                  onChange={() => handleKindChange("creative")}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-semibold text-fg">
                    <SparkIcon className="shrink-0 text-accent" />
                    Dự án sáng tạo
                  </span>
                  <span className="mt-1 block text-sm text-fg">
                    Có gói quà tri ân; người ủng hộ chỉ chuyển tiền khi dự án đạt 100% mục tiêu.
                  </span>
                </span>
              </label>

              <label className={TYPE_CHOICE}>
                <input
                  type="radio"
                  name="kind"
                  value="charity"
                  checked={isCharity}
                  onChange={() => handleKindChange("charity")}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-semibold text-fg">
                    <HeartIcon className="shrink-0 text-primary" />
                    Từ thiện
                  </span>
                  <span className="mt-1 block text-sm text-fg">Nhận ủng hộ linh hoạt, không cần đạt đủ mục tiêu.</span>
                </span>
              </label>
            </div>
          </fieldset>

          <Field htmlFor="preview_title" label="Tiêu đề dự kiến">
            <input
              id="preview_title"
              type="text"
              className="field"
              maxLength={MAX_LAUNCH_DRAFT_TITLE_LENGTH}
              value={title}
              onChange={(event) => setTitleOverride(event.target.value)}
              placeholder={
                isCharity
                  ? "Ví dụ: Nước sạch đầu nguồn cho 42 hộ dân vùng cao"
                  : "Ví dụ: Kỳ Sử Đại Việt — Boardgame lịch sử tương tác"
              }
            />
            <p className="hint">Bạn có thể chỉnh sửa lại tiêu đề, bổ sung câu chuyện và ảnh bìa ở bước tiếp theo.</p>
          </Field>

          <Field htmlFor="preview_goal" label="Mục tiêu dự kiến (₫)">
            <input
              id="preview_goal"
              name="goal"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={isBelowMinGoal || undefined}
              aria-describedby="preview_goal_live"
              className="field tabular-nums"
              value={goalInput}
              onChange={(event) => {
                const raw = event.target.value
                if (raw.trim() === "") {
                  setGoalOverride("")
                  return
                }
                const parsed = parseGoalTypingDigits(raw)
                setGoalOverride(parsed !== null ? formatTemplateGoal(parsed) : "")
              }}
              onBlur={() => setGoalBlurred(true)}
              placeholder={isCharity ? "50.000.000" : "80.000.000"}
            />

            <div role="group" aria-label="Mức mục tiêu tham khảo" className="mt-2 flex flex-wrap gap-2">
              {PUBLIC_LAUNCH_GOAL_PRESETS.map((preset) => {
                const active = goalVnd === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    data-launch-goal-preset={preset}
                    onClick={() => {
                      setGoalOverride(formatTemplateGoal(preset))
                      setGoalBlurred(false)
                    }}
                    className={cn(
                      "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                      "outline-none focus:outline-none",
                      "focus-visible:outline-solid",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                    )}
                  >
                    {formatVnd(preset)}
                  </button>
                )
              })}
            </div>

            <p
              id="preview_goal_live"
              aria-live="polite"
              data-preview-goal-formatted
              className={cn("mt-2 text-sm tabular-nums", isBelowMinGoal ? "text-danger" : "text-muted")}
            >
              {isBelowMinGoal
                ? "Mục tiêu tối thiểu khi tạo bản nháp là 10.000 ₫."
                : goalVnd !== null
                  ? `Mục tiêu dự kiến: ${formatVnd(goalVnd)} · ${
                      isCharity
                        ? "Giải ngân linh hoạt theo từng mốc công trình."
                        : "Chỉ thu tiền người đồng hành khi đạt 100% mục tiêu."
                    }`
                  : "Nhập số tiền từ 10.000 ₫ hoặc chọn nhanh một mức tham khảo."}
            </p>
          </Field>

          <details ref={outlineDetailsRef} data-starter-outline-details className="group border-y border-border py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 break-words">
                Tóm tắt &amp; khung câu chuyện{" "}
                <span className="font-normal text-muted">
                  {summary.trim() || story.trim() ? "(đã có nội dung phác thảo)" : "(tùy chọn)"}
                </span>
              </span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="space-y-4 pt-3 pb-2">
              <Field htmlFor="preview_summary" label="Tóm tắt ngắn">
                <textarea
                  id="preview_summary"
                  rows={2}
                  maxLength={MAX_LAUNCH_DRAFT_SUMMARY_LENGTH}
                  className="field min-h-20 resize-y"
                  value={summary}
                  onChange={(event) => setSummaryOverride(event.target.value)}
                  placeholder="Mô tả ngắn gọn mục đích gây quỹ và đối tượng thụ hưởng (tối đa 200 ký tự)."
                />
              </Field>
              <Field htmlFor="preview_story" label="Khung câu chuyện & dự toán">
                <textarea
                  id="preview_story"
                  rows={8}
                  maxLength={MAX_LAUNCH_DRAFT_STORY_LENGTH}
                  className="field min-h-40 resize-y font-mono"
                  value={story}
                  onChange={(event) => setStoryOverride(event.target.value)}
                  placeholder="Điền hoàn cảnh, dự toán từng mốc chi tiêu và cam kết cập nhật sao kê công khai."
                />
                <p className="hint">
                  Thay các mục trong ngoặc vuông như [Tên địa phương], [Số em nhỏ] trước khi gửi duyệt.
                </p>
              </Field>
            </div>
          </details>

          <p
            data-launch-trust-note
            className="flex items-start gap-2.5 rounded-md bg-surface px-4 py-3 text-sm text-fg"
          >
            <ShieldIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
            <span>
              0% phí nền tảng · Tiền ủng hộ đi thẳng vào tài khoản ngân hàng đứng tên bạn qua VietQR; Give không giữ
              tiền.
            </span>
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
              <a
                href={loginHref}
                onClick={persistDraftToSession}
                data-launch-login-cta
                className={buttonClass({ variant: "primary", size: "lg", className: "max-sm:w-full" })}
              >
                Tiếp tục đăng nhập để tạo chiến dịch
              </a>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Xem thử dự án mẫu 60 giây
              </Link>
            </div>
            <div className="flex items-start gap-1.5 text-sm text-muted">
              <p className="max-w-[68ch]">
                Bạn sẽ đăng nhập và quay lại đúng bản nháp này để hoàn tất hồ sơ người tổ chức.
              </p>
              <InfoTip
                id="public_launch_next_steps_info"
                variant="info"
                label="Giải thích trạng thái bản nháp riêng tư sau khi đăng nhập"
                className="mt-0.5 shrink-0"
              >
                Chiến dịch mới luôn bắt đầu ở chế độ bản nháp riêng tư (chưa công khai) để bạn bổ sung câu chuyện và gắn
                tài khoản nhận tiền trước khi gửi duyệt.
              </InfoTip>
            </div>
          </div>
        </form>

        <DraftCampaignCardPreview
          type={previewType}
          title={title}
          goalVnd={goalVnd}
          categoryLabel={previewCategoryLabel}
          className="lg:sticky lg:top-24 lg:col-span-4"
        />
      </div>
    </section>
  )
}
