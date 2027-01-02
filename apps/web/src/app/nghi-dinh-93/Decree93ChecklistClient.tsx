"use client"

import { useId, useMemo, useState, useSyncExternalStore } from "react"

import {
  buildLaunchReturnPath,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Checkbox } from "@/components/ui/Checkbox"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { Field } from "@/components/ui/Field"
import {
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  LedgerIcon,
  PrinterIcon,
  ShareIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { Progress } from "@/components/ui/Progress"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { triggerBlobDownload } from "@/lib/client-download"
import {
  buildClosingReportTemplate,
  buildOpeningNoticeTemplate,
  DECREE_93_CRITERIA,
  DECREE_93_LEGAL_DISCLAIMER,
  DECREE_93_LEGAL_DISCLAIMER_TITLE,
  DECREE_93_PHASES,
  DECREE_93_STORAGE_KEY,
  type Decree93Article8ExtensionBasis,
  type Decree93CampaignPurpose,
  type Decree93DateRangeField,
  type Decree93OrganizerType,
  evaluateDecree93Checklist,
  evaluateDecree93DateRange,
  type NoticeTemplateInput,
  parseStoredChecklistState,
  serializeChecklistState,
} from "@/lib/decree-93-checklist"
import {
  buildDecree93ReadinessCaption,
  DECREE_93_SHARE_COPY_LABEL,
  DECREE_93_SHARE_TOAST_LABEL,
  sanitizeDecree93ShareOrigin,
} from "@/lib/decree-93-share-caption"
import { cn } from "@/lib/utils"

import { Decree93CardExportButton } from "./Decree93CardExportButton"

const noSubscribe = () => () => {}

const storageListeners = new Set<() => void>()

function emitStorageChange(): void {
  for (const listener of storageListeners) {
    listener()
  }
}

function subscribeChecklistStorage(onStoreChange: () => void): () => void {
  storageListeners.add(onStoreChange)
  if (typeof window === "undefined") {
    return () => {
      storageListeners.delete(onStoreChange)
    }
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DECREE_93_STORAGE_KEY) {
      onStoreChange()
    }
  }
  window.addEventListener("storage", handleStorage)
  return () => {
    storageListeners.delete(onStoreChange)
    window.removeEventListener("storage", handleStorage)
  }
}

function readRawLocalChecklist(): string {
  try {
    if (typeof window === "undefined" || !window.localStorage) return ""
    return window.localStorage.getItem(DECREE_93_STORAGE_KEY) ?? ""
  } catch {
    return ""
  }
}

function getServerChecklistSnapshot(): string {
  return ""
}

function writeLocalChecklist(ids: readonly string[]): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false
    window.localStorage.setItem(DECREE_93_STORAGE_KEY, serializeChecklistState(ids))
    emitStorageChange()
    return true
  } catch {
    // Ignore storage quota or private-browsing access errors gracefully.
    return false
  }
}

function removeLocalChecklist(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false
    window.localStorage.removeItem(DECREE_93_STORAGE_KEY)
    emitStorageChange()
    return true
  } catch {
    // Ignore storage access errors gracefully.
    return false
  }
}

const LAUNCH_TITLE_CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g
const LAUNCH_TITLE_EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const LAUNCH_TITLE_LABELED_ACCOUNT_OR_ID_RE =
  /((?:^|[^\p{L}\p{N}])(?:stk|số\s*tk|số\s*tài\s*khoản|tài\s*khoản|cccd|cmnd))[\s:#-]*\d(?:[\s.,()-]*\d){5,}(?!\d)/giu
const SAFE_VND_AMOUNT_RE =
  /(?<!\d)[1-9]\d{0,2}(?:(?:\.\d{3}){2,4}|(?:,\d{3}){2,4})[ \u00a0]*(?:₫|vn[dđ](?![\p{L}\p{N}])|đồng(?![\p{L}\p{N}])|đ(?![\p{L}\p{N}]))/giu
const SAFE_VND_GROUPED_AMOUNT_RE =
  /(?<![+\d])(?<!\d[.,])[1-9]\d{0,2}(?:(?:\.\d{3}){0,2}\.\d00\.000|(?:,\d{3}){0,2},\d00,000)(?![\d.,])/g
const SAFE_CALENDAR_DATE_RE =
  /(?<!\d)(?<!\d[./,-])(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d{2}(?!\d)(?![./,-]\d)/g
const LAUNCH_TITLE_COUNTRY_PHONE_RE = /(?:\(\+?\d{1,3}\)|(?<!\d)\+\d{1,3})(?:[\s.()-]*\d){7,}(?!\d)/g
const LAUNCH_TITLE_DIGIT_SPAN_RE = /(?<!\d)\(?\d(?:[\s.,()-]*\d){8,}\)?(?!\d)/g
const LAUNCH_TITLE_LONG_DIGITS_RE = /(?<!\d)\d{9,}(?!\d)/g
const ACCOUNT_OR_ID_PREFIX_RE = /(?:stk|số\s*tk|số\s*tài\s*khoản|tài\s*khoản|cccd|cmnd)\s*[:#-]?\s*$/iu
const ACCOUNT_OR_PHONE_PREFIX_RE =
  /(?:stk|số\s*tk|số\s*tài\s*khoản|tài\s*khoản|cccd|cmnd|sđt|điện\s*thoại|đt|liên\s*hệ|lh|hotline|tel|zalo)\s*[:#-]?\s*$/iu
const LEADING_PHONE_PREFIX_BEFORE_DATE_RE = /(?:^|[^\p{L}\p{N}])\(?(?:0\d{1,3})\)?[\s.,()-]+$/u

const MAX_RAW_LAUNCH_TITLE_SCAN_LENGTH = 4096
const OPENING_NOTICE_TXT_FILENAME = "mau-1-thong-bao-dieu-17-nd93.txt"
const CLOSING_REPORT_TXT_FILENAME = "mau-2-bao-cao-dieu-19-nd93.txt"
const DATE_RANGE_STATUS_ID = "nd93-date-range-status"

function encodePlaceholderKey(index: number): string {
  let n = index
  let key = ""
  do {
    key = String.fromCharCode(65 + (n % 26)) + key
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return key
}

/**
 * Scrubs control/HTML characters and accidental PII tokens from a draft campaign
 * title before bridging `/nghi-dinh-93` into `/tao-chien-dich` (Decree 13/2023).
 *
 * Preserves formatted VND amounts (`100.000.000 ₫`, `150.000.000`, `1.500.000.000`),
 * calendar dates, and campaign years (`2026`, `2026 - 2027`), while scrubbing emails,
 * labeled 6+ digit bank accounts/IDs (`STK12345678`, `STK: 1234 5678`), glued/contiguous
 * 9+ digit runs (`(?<!\d)\d{9,}(?!\d)`), multi-group bank accounts/CCCDs, and Vietnamese /
 * international phone numbers without leaving dangling `+84` or trailing digits.
 */
export function sanitizeDecree93LaunchTitle(rawTitle: string | null | undefined): string {
  if (typeof rawTitle !== "string") return ""

  const preservedTokens = new Map<string, string>()
  const stashToken = (token: string): string => {
    const key = encodePlaceholderKey(preservedTokens.size)
    preservedTokens.set(key, token)
    return `\uE000${key}\uE001`
  }
  const stashVndToken = (token: string, offset: number, source: string): string => {
    const before = source.slice(Math.max(0, offset - 24), offset)
    return ACCOUNT_OR_PHONE_PREFIX_RE.test(before) ? token : stashToken(token)
  }
  const stashDateToken = (token: string, _separator: string, offset: number, source: string): string => {
    const before = source.slice(Math.max(0, offset - 24), offset)
    if (ACCOUNT_OR_PHONE_PREFIX_RE.test(before) || LEADING_PHONE_PREFIX_BEFORE_DATE_RE.test(before)) {
      return token
    }
    return stashToken(token)
  }

  const stage1 = rawTitle
    .slice(0, MAX_RAW_LAUNCH_TITLE_SCAN_LENGTH)
    .replace(/[\uE000\uE001]/g, " ")
    .replace(LAUNCH_TITLE_CONTROL_RE, " ")
    .replace(/[<>]/g, " ")
    .replace(LAUNCH_TITLE_EMAIL_RE, " ")
    .replace(LAUNCH_TITLE_LABELED_ACCOUNT_OR_ID_RE, "$1 ")
    .replace(LAUNCH_TITLE_COUNTRY_PHONE_RE, " ")
    .replace(SAFE_VND_AMOUNT_RE, stashVndToken)
    .replace(SAFE_VND_GROUPED_AMOUNT_RE, stashVndToken)
    .replace(SAFE_CALENDAR_DATE_RE, stashDateToken)

  const stage2 = stage1
    .replace(LAUNCH_TITLE_DIGIT_SPAN_RE, (match, offset: number, source: string) => {
      const parts = match.split(/[\s.,()-]+/).filter(Boolean)
      if (parts.length >= 2 && parts.every((part) => /^20\d{2}$/.test(part))) {
        return match
      }
      const leadingYears = /^((?:20[23]\d[\s.,()-]+)+)([\s\S]+)$/.exec(match)
      if (leadingYears) {
        const remainderDigits = leadingYears[2].replace(/\D+/g, "")
        const before = source.slice(Math.max(0, offset - 24), offset)
        if (remainderDigits.length >= 9 && !ACCOUNT_OR_ID_PREFIX_RE.test(before)) {
          return `${leadingYears[1].replace(/[\s.,()-]+$/, "")} `
        }
      }
      return " "
    })
    .replace(LAUNCH_TITLE_LONG_DIGITS_RE, " ")
    .replace(/\uE000([A-Z]+)\uE001/g, (_, key: string) => preservedTokens.get(key) ?? "")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(?:[\s—–\-:|,;]+)$/g, "")
    .replace(/^(?:[\s—–\-:|,;]+)/g, "")
    .trim()

  const truncated = stage2.slice(0, MAX_LAUNCH_DRAFT_TITLE_LENGTH)
  return truncated.replace(/(?:[\s—–\-:|,;]+)$/g, "").trim()
}

/**
 * Builds a strictly zero-PII `/tao-chien-dich` launch URL from `/nghi-dinh-93`
 * (`DOS/Give#809` & `DOS/Give#819`).
 *
 * Emits `?kind=charity` so Step 1 opens with charity selected even when no draft title
 * is present (Step 1 defaults to crowdfunding on bare `/tao-chien-dich`); free-form titles
 * are handed off via same-tab `sessionStorage` and never placed into URLs. `organizerName`,
 * `bankAccountInfo`, `bankAccountNote`, and all other fields are structurally excluded
 * per Decree 13/2023/NĐ-CP.
 */
export function buildDecree93LaunchHref(
  input?: Pick<NoticeTemplateInput, "campaignTitle"> | Record<string, unknown> | null,
  options?: { preSanitized?: boolean }
): string {
  const rawTitle = input && typeof input.campaignTitle === "string" ? input.campaignTitle : ""
  const title = options?.preSanitized ? rawTitle : sanitizeDecree93LaunchTitle(rawTitle)
  return buildLaunchReturnPath({
    kind: "charity",
    title,
    explicitKind: true,
  })
}

/**
 * 100% browser-local interactive Decree 93/2021/NĐ-CP compliance self-assessment
 * and Vietnamese public notice template customizer (`/nghi-dinh-93`, DOS/Give#543).
 *
 * Strict invariants:
 * - Zero `fetch()`, zero server actions, zero uploads; optional safe localStorage
 *   persistence under `give_nd93_checklist_v1`.
 * - Semantic Give design tokens only, zero nested bordered cards, `min-w-0` on every
 *   grid child, `min-h-11` interactive targets, polite `aria-live` status regions.
 */
export function Decree93ChecklistClient() {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const rawStoredState = useSyncExternalStore(
    subscribeChecklistStorage,
    readRawLocalChecklist,
    getServerChecklistSnapshot
  )
  // In-memory fallback only when localStorage writes throw (e.g. private browsing).
  const [fallbackIds, setFallbackIds] = useState<string[] | null>(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState<{ seq: number; message: string }>({ seq: 0, message: "" })
  const [templateInput, setTemplateInput] = useState<NoticeTemplateInput>({
    organizerName: "",
    organizerType: "unspecified",
    campaignPurpose: "unspecified",
    extensionBasis: "none",
    campaignTitle: "",
    targetLocality: "",
    launchDate: "",
    startDate: "",
    endDate: "",
    bankAccountInfo: "",
  })
  const [touchedDateFields, setTouchedDateFields] = useState<{
    launchDate: boolean
    startDate: boolean
    endDate: boolean
  }>({
    launchDate: false,
    startDate: false,
    endDate: false,
  })

  const checkedIds = useMemo(
    () => (fallbackIds !== null ? fallbackIds : parseStoredChecklistState(rawStoredState)),
    [fallbackIds, rawStoredState]
  )
  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds])
  const evaluation = useMemo(() => evaluateDecree93Checklist(checkedIds), [checkedIds])

  const isArticle6DisasterScope =
    templateInput.organizerType === "article_6_organization" && templateInput.campaignPurpose === "disaster_relief"

  const effectiveTemplateInput = useMemo<NoticeTemplateInput>(
    () => ({
      ...templateInput,
      launchDate: isArticle6DisasterScope ? templateInput.launchDate : "",
      extensionBasis: isArticle6DisasterScope ? (templateInput.extensionBasis ?? "none") : "none",
    }),
    [isArticle6DisasterScope, templateInput]
  )

  const openingNoticeText = useMemo(() => buildOpeningNoticeTemplate(effectiveTemplateInput), [effectiveTemplateInput])
  const closingReportText = useMemo(() => buildClosingReportTemplate(effectiveTemplateInput), [effectiveTemplateInput])
  const dateRangeEvaluation = useMemo(
    () =>
      evaluateDecree93DateRange(effectiveTemplateInput.startDate, effectiveTemplateInput.endDate, {
        organizerType: effectiveTemplateInput.organizerType,
        campaignPurpose: effectiveTemplateInput.campaignPurpose,
        extensionBasis: effectiveTemplateInput.extensionBasis,
        launchDate: effectiveTemplateInput.launchDate,
      }),
    [
      effectiveTemplateInput.campaignPurpose,
      effectiveTemplateInput.endDate,
      effectiveTemplateInput.extensionBasis,
      effectiveTemplateInput.launchDate,
      effectiveTemplateInput.organizerType,
      effectiveTemplateInput.startDate,
    ]
  )
  const isLaunchDateInvalid =
    (dateRangeEvaluation.status === "reversed" && dateRangeEvaluation.reversedReason === "end_before_launch") ||
    (dateRangeEvaluation.status === "invalid_format" &&
      touchedDateFields.launchDate &&
      dateRangeEvaluation.invalidFields.includes("launchDate"))
  const isStartDateInvalid =
    (dateRangeEvaluation.status === "reversed" && dateRangeEvaluation.reversedReason === "end_before_start") ||
    (dateRangeEvaluation.status === "invalid_format" &&
      touchedDateFields.startDate &&
      dateRangeEvaluation.invalidFields.includes("startDate"))
  const isEndDateInvalid =
    dateRangeEvaluation.status === "reversed" ||
    (dateRangeEvaluation.status === "invalid_format" &&
      touchedDateFields.endDate &&
      dateRangeEvaluation.invalidFields.includes("endDate"))
  const visibleDateRangeStatus =
    dateRangeEvaluation.status === "invalid_format"
      ? isLaunchDateInvalid || isStartDateInvalid || isEndDateInvalid
        ? "invalid_format"
        : "empty"
      : dateRangeEvaluation.status
  const hasDateRangeStatus = visibleDateRangeStatus !== "empty"
  const scrubbedLaunchTitle = useMemo(
    () => sanitizeDecree93LaunchTitle(templateInput.campaignTitle),
    [templateInput.campaignTitle]
  )
  const launchHref = useMemo(
    () => buildDecree93LaunchHref({ campaignTitle: scrubbedLaunchTitle }, { preSanitized: true }),
    [scrubbedLaunchTitle]
  )
  const resolvedShareOrigin = useMemo(
    () => sanitizeDecree93ShareOrigin(resolveDisplayOrigin(undefined, browserOrigin)),
    [browserOrigin]
  )
  // Strict Decree 13 isolation: pass ONLY live checklist evaluation and the optional draft
  // campaign title (never organizerName, targetLocality, or bankAccountInfo from Mẫu 1/2).
  const readinessCaption = useMemo(
    () =>
      buildDecree93ReadinessCaption({
        evaluation,
        campaignTitle: templateInput.campaignTitle,
        origin: resolvedShareOrigin,
      }),
    [evaluation, resolvedShareOrigin, templateInput.campaignTitle]
  )

  function handleLaunchCtaClick() {
    writeLaunchDraftSession({
      kind: "charity",
      title: scrubbedLaunchTitle,
      goalVnd: null,
    })
  }

  function announceLiveMessage(message: string) {
    setLiveAnnouncement((prev) => ({ seq: prev.seq + 1, message }))
  }

  function applyCheckedIds(nextIds: string[], announcementPrefix?: string) {
    const persisted = nextIds.length === 0 ? removeLocalChecklist() : writeLocalChecklist(nextIds)
    setFallbackIds(persisted ? null : nextIds)
    const nextEval = evaluateDecree93Checklist(nextIds)
    const statusText = `Điểm tự rà soát: ${nextEval.score}/${nextEval.total} tiêu chí (${nextEval.percentage}%), mức ${nextEval.tierLabel}.`
    announceLiveMessage(announcementPrefix ? `${announcementPrefix} ${statusText}` : statusText)
  }

  function handleToggleCriterion(criterionId: string, criterionTitle: string, nextChecked: boolean) {
    const nextIds = nextChecked
      ? checkedSet.has(criterionId)
        ? checkedIds
        : [...checkedIds, criterionId]
      : checkedIds.filter((id) => id !== criterionId)
    applyCheckedIds(nextIds, nextChecked ? `Đã chọn "${criterionTitle}".` : `Đã bỏ chọn "${criterionTitle}".`)
  }

  function handleCheckAll() {
    applyCheckedIds(
      DECREE_93_CRITERIA.map((item) => item.id),
      "Đã đánh dấu đủ toàn bộ 10 tiêu chí."
    )
  }

  function handleResetChecklist() {
    applyCheckedIds([], "Đã đặt lại bảng tự rà soát về 0 tiêu chí.")
  }

  function isSingleDateInputInvalid(field: Decree93DateRangeField, rawValue: string): boolean {
    const singleEval =
      field === "launchDate"
        ? evaluateDecree93DateRange("", "", { launchDate: rawValue })
        : field === "startDate"
          ? evaluateDecree93DateRange(rawValue, "")
          : evaluateDecree93DateRange("", rawValue)
    return singleEval.status === "invalid_format"
  }

  function handleFieldChange<K extends keyof NoticeTemplateInput>(
    field: K,
    value: NonNullable<NoticeTemplateInput[K]>
  ) {
    setTemplateInput((prev) => ({ ...prev, [field]: value }))
    if (field === "launchDate" || field === "startDate" || field === "endDate") {
      const dateField: Decree93DateRangeField = field
      if (typeof value === "string" && !isSingleDateInputInvalid(dateField, value)) {
        setTouchedDateFields((prev) => (prev[dateField] ? { ...prev, [dateField]: false } : prev))
      }
    }
  }

  function handleDateFieldBlur(field: Decree93DateRangeField, rawValue: string) {
    if (isSingleDateInputInvalid(field, rawValue)) {
      setTouchedDateFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }))
    }
  }

  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  function handleDownloadTemplate(template: "opening" | "closing") {
    const isOpening = template === "opening"
    const content = isOpening ? openingNoticeText : closingReportText
    const filename = isOpening ? OPENING_NOTICE_TXT_FILENAME : CLOSING_REPORT_TXT_FILENAME
    const blob = new Blob([`\uFEFF${content}`], { type: "text/plain;charset=utf-8" })
    triggerBlobDownload(blob, filename)
    announceLiveMessage(
      isOpening
        ? `Đã tải xuống tệp ${OPENING_NOTICE_TXT_FILENAME} (Mẫu 1 Thông báo mở vận động Điều 17).`
        : `Đã tải xuống tệp ${CLOSING_REPORT_TXT_FILENAME} (Mẫu 2 Báo cáo công khai kết quả Điều 19).`
    )
  }

  return (
    <div data-decree93-tool className="space-y-12">
      {/* Centralized polite live region for screen-reader score & download announcements */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-checklist-live>
        <span key={liveAnnouncement.seq} data-live-seq={liveAnnouncement.seq}>
          {liveAnnouncement.message}
        </span>
      </p>

      {/* Live score summary card + compact 1-click readiness pledge share strip */}
      <div className="min-w-0 space-y-4">
        <div className="card p-4 sm:p-6" data-score-summary>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-h3 text-fg">Kết quả tự rà soát hiện tại</h3>
                <Badge tone={evaluation.badgeTone} wrap data-compliance-tier={evaluation.tier}>
                  {evaluation.tierLabel}
                </Badge>
              </div>
              <p className="max-w-[68ch] text-sm text-muted">{evaluation.tierDescription}</p>
            </div>

            <div className="flex shrink-0 items-baseline gap-2 sm:text-right">
              <span className="text-figure figure" data-score-value>
                {evaluation.score}/{evaluation.total}
              </span>
              <span className="text-sm font-semibold text-muted tabular-nums" data-score-percentage>
                ({evaluation.percentage}%)
              </span>
            </div>
          </div>

          <div className="mt-4">
            <Progress
              value={evaluation.percentage}
              max={100}
              size="lg"
              tone={evaluation.progressTone}
              aria-label="Tiến độ tự rà soát Nghị định 93/2021"
            />
          </div>

          {/* Per-phase sub-scores on borderless surface tiles (zero nested bordered cards) */}
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {evaluation.phaseScores.map(({ phase, completed, total, percentage }) => (
              <div key={phase.id} data-phase-score={phase.id} className="min-w-0 rounded-md bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-fg">{phase.shortTitle}</p>
                  <span className="text-sm font-semibold text-fg tabular-nums">
                    {completed}/{total}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {phase.articleSummary} · {percentage}%
                </p>
              </div>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCheckAll}
              disabled={evaluation.score === evaluation.total}
              data-check-all
              className="min-h-11"
            >
              <CheckIcon width={16} height={16} />
              Đánh dấu tất cả
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetChecklist}
              disabled={evaluation.score === 0}
              data-reset-checklist
              className="min-h-11"
            >
              Đặt lại danh sách
            </Button>
            <Button variant="secondary" size="sm" onClick={handlePrint} data-print-checklist className="min-h-11">
              <PrinterIcon width={16} height={16} />
              In bảng rà soát &amp; biểu mẫu
            </Button>
          </div>
        </div>

        {/* 1-click Decree 93 Transparency Readiness Pledge strip (Give v112D, DOS/Give#1516; v114B PNG card, #1536) */}
        <div data-nd93-share-pledge="" className="min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <ShareIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-fg">
                    Chia sẻ cam kết tự rà soát Nghị định 93 (
                    <span className="tabular-nums">
                      {evaluation.score}/{evaluation.total}
                    </span>
                    )
                  </p>
                  <InfoTip
                    id={`nd93-share-pledge-tip-${safeBaseId}`}
                    variant="help"
                    label="Giải thích nội dung cam kết tự rà soát Nghị định 93 và nguyên tắc ẩn dữ liệu cá nhân"
                  >
                    Nội dung chỉ gồm điểm tự rà soát tham khảo theo 3 giai đoạn, tên chiến dịch (nếu bạn có nhập, đã tự
                    động lọc bỏ số điện thoại, email, CCCD và số tài khoản) và liên kết công cụ trên Give.vn. Công cụ
                    không lấy họ tên người vận động, địa bàn hay số tài khoản ngân hàng từ biểu mẫu, và kết quả này
                    không phải chứng nhận pháp lý.
                  </InfoTip>
                </div>
                <p className="mt-1 max-w-[68ch] text-sm text-muted">
                  Tải thẻ ảnh PNG 1080×1080 hoặc sao chép 1 chạm bài đăng cam kết minh bạch cho Zalo / Facebook (tự cập
                  nhật theo điểm rà soát, không kèm dữ liệu cá nhân).
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">
              <Decree93CardExportButton
                evaluation={evaluation}
                organizerType={effectiveTemplateInput.organizerType}
                dateRange={dateRangeEvaluation}
                campaignTitle={templateInput.campaignTitle}
                className="max-sm:w-full"
              />
              <span data-nd93-share-pledge-copy-wrap="" className="inline-flex shrink-0 max-sm:w-full">
                <CopyButton
                  value={readinessCaption}
                  label={DECREE_93_SHARE_COPY_LABEL}
                  name="cam kết tự rà soát Nghị định 93 cho Zalo / Facebook"
                  toastLabel={DECREE_93_SHARE_TOAST_LABEL}
                  data-share-action="decree93-readiness-caption"
                  onCopy={() => recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })}
                  className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
                />
              </span>
            </div>
          </div>

          <details data-nd93-share-pledge-details="" className="group/nd93-pledge mt-3 border-t border-border pt-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <span>
                Xem trước nội dung cam kết (
                <span className="tabular-nums">
                  {evaluation.score}/{evaluation.total}
                </span>{" "}
                tiêu chí)
              </span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open/nd93-pledge:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <pre
              data-nd93-share-pledge-preview=""
              className="mt-3 rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
            >
              {readinessCaption}
            </pre>
          </details>
        </div>
      </div>

      {/* 3 Phase Checklists */}
      <div className="space-y-8">
        {DECREE_93_PHASES.map((phase) => {
          const items = DECREE_93_CRITERIA.filter((item) => item.phase === phase.id)
          const phaseSummary = evaluation.phaseScores.find((entry) => entry.phase.id === phase.id)
          const headingId = `nd93-phase-${phase.id}-heading`

          return (
            <div key={phase.id} role="group" aria-labelledby={headingId} className="min-w-0 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
                <div className="min-w-0">
                  <h3 id={headingId} className="text-h3 text-fg">
                    {phase.title}
                  </h3>
                  <p className="mt-1 max-w-[68ch] text-sm text-muted">{phase.subtitle}</p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-muted tabular-nums">
                  Đạt {phaseSummary?.completed ?? 0}/{phaseSummary?.total ?? items.length} · {phase.articleSummary}
                </span>
              </div>

              <div className="divide-y divide-border card">
                {items.map((criterion) => {
                  const isChecked = checkedSet.has(criterion.id)
                  const checkboxId = `nd93-check-${criterion.id}`
                  const descId = `nd93-desc-${criterion.id}`

                  return (
                    <div
                      key={criterion.id}
                      data-criterion-row={criterion.id}
                      data-checked={isChecked ? "true" : "false"}
                      className={cn(
                        "relative flex min-h-11 min-w-0 items-start gap-4 px-4 py-3 transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary focus-within:ring-inset motion-reduce:transition-none sm:px-6 sm:py-4",
                        isChecked ? "bg-primary-soft" : "hover:bg-surface"
                      )}
                    >
                      <div className="relative z-10 pt-2.5">
                        <Checkbox
                          id={checkboxId}
                          checked={isChecked}
                          aria-describedby={descId}
                          onCheckedChange={(state) =>
                            handleToggleCriterion(criterion.id, criterion.title, state === true)
                          }
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <label
                            htmlFor={checkboxId}
                            className="inline-flex min-h-11 cursor-pointer items-center text-base font-semibold text-fg before:absolute before:inset-0 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          >
                            <span>
                              {criterion.order}. {criterion.title}
                            </span>
                          </label>
                          <Badge tone={isChecked ? "brand" : "neutral"} wrap>
                            {criterion.articleRef}
                          </Badge>
                          <InfoTip
                            id={descId}
                            variant="help"
                            label={`Giải thích tiêu chí ${criterion.order} theo Nghị định 93/2021`}
                            className="relative z-10 shrink-0"
                          >
                            {criterion.explanation}
                          </InfoTip>
                        </div>

                        <details className="relative z-10 mt-1" data-criterion-automation={criterion.id}>
                          <summary className="cursor-pointer py-2.5 text-sm leading-6 font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                            Cách Give.vn tự động hóa
                          </summary>
                          <p className="mt-1 max-w-[68ch] text-sm text-fg">{criterion.giveAutomation}</p>
                        </details>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {/* Dynamic Prioritized Action Plan */}
      <div className="min-w-0 space-y-4" data-action-plan>
        <h3 className="text-h3 text-fg">Kế hoạch hành động ưu tiên ngay</h3>

        {evaluation.missingCriteria.length === 0 ? (
          <Callout tone="success" title="Hoàn tất 10/10 tiêu chí tự rà soát Nghị định 93/2021">
            <p className="max-w-[68ch] text-sm text-fg">
              Hồ sơ dự kiến của bạn đã bao phủ đủ cả 3 giai đoạn vận động, tiếp nhận và giải ngân công khai. Hãy sử dụng
              2 biểu mẫu bên dưới để ban hành thông báo Điều 17 và báo cáo tổng kết Điều 19 đúng chuẩn.
            </p>
          </Callout>
        ) : (
          <div className="card p-4 sm:p-6">
            <p className="max-w-[68ch] text-sm text-muted">
              Còn <strong className="font-semibold text-fg tabular-nums">{evaluation.missingCriteria.length}</strong>{" "}
              đầu mục chưa đánh dấu, được sắp xếp ưu tiên từ khâu chuẩn bị trước vận động đến giải ngân &amp; lưu trữ:
            </p>
            <ol className="mt-4 space-y-3" data-action-plan-list>
              {evaluation.missingCriteria.map((criterion, index) => (
                <li key={criterion.id} data-action-item={criterion.id} className="min-w-0 rounded-md bg-surface p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-fg tabular-nums">Ưu tiên {index + 1}:</span>
                    <span className="text-sm font-semibold text-fg">{criterion.title}</span>
                    <Badge tone="warning" wrap>
                      {criterion.articleRef}
                    </Badge>
                  </div>
                  <p className="mt-1.5 max-w-[68ch] text-sm text-muted">{criterion.actionHint}</p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Interactive Notice Templates Customizer (Article 17 & Article 19) */}
      <div id="bieu-mau-cong-khai" className="min-w-0 scroll-mt-24 space-y-6" data-templates-section>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-primary">
            <LedgerIcon width={20} height={20} />
            <h3 className="text-h3 text-fg">Biểu mẫu công khai Nghị định 93/2021 (Điều 17 &amp; Điều 19)</h3>
            <InfoTip label="Cách tạo và in biểu mẫu công khai Điều 17 và Điều 19 cục bộ">
              Điền thông tin đợt vận động ngay trên trình duyệt (không gửi đi đâu) để tạo sẵn bản thông báo văn bản
              thuần, sao chép một chạm hoặc in thành PDF gửi UBND cấp xã và công bố cộng đồng.
            </InfoTip>
          </div>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">
            Điền thông tin bên dưới để tạo sẵn Mẫu 1 (Điều 17) và Mẫu 2 (Điều 19) ngay trên trình duyệt.
          </p>
        </div>

        {/* Customizer inputs (hidden in print so paper printout stays clean) */}
        <div className="card p-4 sm:p-6 print:hidden">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="nd93-organizer-name">Cá nhân / Tổ chức vận động</Label>
              <Input
                id="nd93-organizer-name"
                type="text"
                value={templateInput.organizerName ?? ""}
                onChange={(event) => handleFieldChange("organizerName", event.target.value)}
                placeholder="VD: Nguyễn Văn An / CLB Tình nguyện Ánh Dương"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="nd93-campaign-title">Tên đợt vận động / chiến dịch</Label>
              <Input
                id="nd93-campaign-title"
                type="text"
                value={templateInput.campaignTitle ?? ""}
                onChange={(event) => handleFieldChange("campaignTitle", event.target.value)}
                placeholder="VD: Áo ấm vùng cao mùa đông 2026"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="nd93-target-locality">Địa bàn thụ hưởng (Xã/Phường, Tỉnh/TP)</Label>
              <Input
                id="nd93-target-locality"
                type="text"
                value={templateInput.targetLocality ?? ""}
                onChange={(event) => handleFieldChange("targetLocality", event.target.value)}
                placeholder="VD: Xã Mường Tè, Tỉnh Lai Châu"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="nd93-bank-account">Tài khoản ngân hàng riêng</Label>
              <Input
                id="nd93-bank-account"
                type="text"
                value={templateInput.bankAccountInfo ?? ""}
                onChange={(event) => handleFieldChange("bankAccountInfo", event.target.value)}
                placeholder="VD: 0123456789 — MB Bank — NGUYEN VAN AN"
              />
            </div>

            <Field
              htmlFor="nd93-organizer-type"
              label="Chủ thể vận động (tùy chọn)"
              info="Khoản 2 Điều 8 NĐ 93/2021 áp dụng cho cơ quan, tổ chức, đơn vị thuộc Điều 6. Cá nhân vận động thực hiện nghĩa vụ thông báo và dừng tiếp nhận riêng theo Điều 17 và Mẫu số 01 Phụ lục."
              infoLabel="Phân biệt chủ thể vận động theo Điều 6 và Điều 17 Nghị định 93/2021"
              infoVariant="help"
              className="min-w-0"
            >
              <select
                id="nd93-organizer-type"
                name="organizer_type"
                value={templateInput.organizerType ?? "unspecified"}
                onChange={(event) => handleFieldChange("organizerType", event.target.value as Decree93OrganizerType)}
                className={cn(FIELD_CONTROL_CLASS, "cursor-pointer")}
              >
                <option value="unspecified">Chưa xác định (chỉ tính số ngày lịch)</option>
                <option value="article_6_organization">Tổ chức, cơ quan, đơn vị (Điều 6)</option>
                <option value="individual">Cá nhân vận động (Điều 17)</option>
              </select>
            </Field>

            <Field
              htmlFor="nd93-campaign-purpose"
              label="Mục đích vận động (tùy chọn)"
              info="Mốc 90 ngày tại Khoản 2 Điều 8 gắn với đợt vận động khắc phục thiên tai, dịch bệnh, sự cố của tổ chức thuộc Điều 6. Mục đích khác ngoài Khoản 2 Điều 8 vẫn cần tuân thủ quy định pháp luật liên quan và thời hạn đã cam kết."
              infoLabel="Phạm vi mục đích vận động theo Nghị định 93/2021"
              infoVariant="help"
              className="min-w-0"
            >
              <select
                id="nd93-campaign-purpose"
                name="campaign_purpose"
                value={templateInput.campaignPurpose ?? "unspecified"}
                onChange={(event) =>
                  handleFieldChange("campaignPurpose", event.target.value as Decree93CampaignPurpose)
                }
                className={cn(FIELD_CONTROL_CLASS, "cursor-pointer")}
              >
                <option value="unspecified">Chưa xác định</option>
                <option value="disaster_relief">Khắc phục thiên tai, dịch bệnh, sự cố</option>
                <option value="serious_illness">Hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24)</option>
                <option value="other_charitable">Mục đích thiện nguyện / cộng đồng khác</option>
              </select>
            </Field>

            <Field
              htmlFor="nd93-start-date"
              label="Ngày bắt đầu tiếp nhận"
              info="Đây là ngày bắt đầu nhận đóng góp qua tài khoản. Lưu ý: Khoản 2 Điều 8 tính mốc 90 ngày kể từ ngày phát động cuộc vận động, có thể sớm hơn ngày bắt đầu tiếp nhận."
              infoLabel="Phân biệt ngày bắt đầu tiếp nhận và ngày phát động cuộc vận động"
              infoVariant="help"
              className="min-w-0"
            >
              <Input
                id="nd93-start-date"
                type="text"
                value={templateInput.startDate ?? ""}
                onChange={(event) => handleFieldChange("startDate", event.target.value)}
                onBlur={(event) => handleDateFieldBlur("startDate", event.currentTarget.value)}
                placeholder="VD: 15/12/2026"
                aria-invalid={isStartDateInvalid ? true : undefined}
                aria-describedby={hasDateRangeStatus ? DATE_RANGE_STATUS_ID : undefined}
              />
            </Field>

            <Field
              htmlFor="nd93-end-date"
              label="Ngày kết thúc tiếp nhận"
              info="Công cụ chỉ tính số ngày lịch tham khảo, không kết luận tuân thủ hay vi phạm và không chặn ngày dài hơn 90 ngày. Mốc 90 ngày (Khoản 2 Điều 8) áp dụng cho cơ quan, tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố, trừ trường hợp theo cam kết với bên đóng góp hoặc Ban Vận động cấp tỉnh trở lên quyết định kéo dài."
              infoLabel="Giải thích ngày kết thúc tiếp nhận và mốc tham chiếu 90 ngày"
              infoVariant="help"
              className="min-w-0"
            >
              <Input
                id="nd93-end-date"
                type="text"
                value={templateInput.endDate ?? ""}
                onChange={(event) => handleFieldChange("endDate", event.target.value)}
                onBlur={(event) => handleDateFieldBlur("endDate", event.currentTarget.value)}
                placeholder="VD: 15/02/2027"
                aria-invalid={isEndDateInvalid ? true : undefined}
                aria-describedby={hasDateRangeStatus ? DATE_RANGE_STATUS_ID : undefined}
              />
            </Field>

            {isArticle6DisasterScope && (
              <>
                <Field
                  htmlFor="nd93-launch-date"
                  label="Ngày phát động cuộc vận động (nếu khác ngày bắt đầu)"
                  info="Khoản 2 Điều 8 tính mốc 90 ngày kể từ ngày phát động cuộc vận động. Nếu ngày phát động sớm hơn ngày bắt đầu tiếp nhận, nhập thêm để công cụ tính đối chiếu chính xác hơn."
                  infoLabel="Giải thích ngày phát động cuộc vận động theo Khoản 2 Điều 8"
                  infoVariant="help"
                  className="min-w-0"
                >
                  <Input
                    id="nd93-launch-date"
                    type="text"
                    value={templateInput.launchDate ?? ""}
                    onChange={(event) => handleFieldChange("launchDate", event.target.value)}
                    onBlur={(event) => handleDateFieldBlur("launchDate", event.currentTarget.value)}
                    placeholder="VD: 10/12/2026"
                    aria-invalid={isLaunchDateInvalid ? true : undefined}
                    aria-describedby={hasDateRangeStatus ? DATE_RANGE_STATUS_ID : undefined}
                  />
                </Field>

                <Field
                  htmlFor="nd93-extension-basis"
                  label="Căn cứ kéo dài trên 90 ngày (nếu có)"
                  info="Theo Khoản 2 Điều 8, đơn vị vận động không tự quyết định gia hạn quá 90 ngày: chỉ áp dụng khi thực hiện theo cam kết với tổ chức, cá nhân đóng góp hoặc có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên (gắn với dừng nhận, đóng tài khoản theo Điểm a Khoản 1 Điều 9)."
                  infoLabel="Hai ngoại lệ kéo dài thời gian tiếp nhận theo Khoản 2 Điều 8"
                  infoVariant="help"
                  className="min-w-0"
                >
                  <select
                    id="nd93-extension-basis"
                    name="extension_basis"
                    value={templateInput.extensionBasis ?? "none"}
                    onChange={(event) =>
                      handleFieldChange("extensionBasis", event.target.value as Decree93Article8ExtensionBasis)
                    }
                    className={cn(FIELD_CONTROL_CLASS, "cursor-pointer")}
                  >
                    <option value="none">Chưa nêu căn cứ kéo dài</option>
                    <option value="donor_commitment">Thực hiện theo cam kết với tổ chức, cá nhân đóng góp</option>
                    <option value="committee_decision">Có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên</option>
                  </select>
                </Field>
              </>
            )}
          </div>

          <div aria-live="polite" aria-atomic="true">
            {visibleDateRangeStatus === "advisory_unspecified" &&
              dateRangeEvaluation.status === "advisory_unspecified" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="neutral"
                  data-date-range-status="advisory_unspecified"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    Khoảng thời gian tiếp nhận:{" "}
                    <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong> (tính
                    cả ngày bắt đầu và kết thúc). Đây chỉ là kết quả đếm ngày tham khảo — chưa chọn đủ chủ thể và mục
                    đích nên <strong className="font-semibold">không phải kết luận tuân thủ hay vi phạm</strong>.
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    Mốc 90 ngày (Khoản 2 Điều 8 NĐ 93/2021) chỉ áp dụng cho cơ quan, tổ chức thuộc Điều 6 cứu trợ thiên
                    tai, dịch bệnh, sự cố tính từ <strong className="font-semibold text-fg">ngày phát động</strong> (có
                    thể khác ngày bắt đầu tiếp nhận), trừ khi thực hiện theo cam kết với bên đóng góp hoặc có quyết định
                    kéo dài của <strong className="font-semibold text-fg">Ban Vận động cấp tỉnh trở lên</strong> (đơn vị
                    không tự gia hạn; dừng nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9).
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    Cá nhân cứu trợ thiên tai thực hiện riêng theo Điều 17 &amp; Mẫu số 01 Phụ lục; hỗ trợ bệnh nhân mắc
                    bệnh hiểm nghèo (Điều 22–24) hay mục đích khác ngoài Điều 8 vẫn cần tuân thủ quy định liên quan và
                    thời hạn đã cam kết. Chọn Chủ thể và Mục đích ở trên để xem hướng dẫn sát hơn.
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "advisory_individual" &&
              dateRangeEvaluation.status === "advisory_individual" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="neutral"
                  data-date-range-status="advisory_individual"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    Khoảng thời gian tiếp nhận:{" "}
                    <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong> (tính
                    cả ngày bắt đầu và kết thúc) — công cụ tính ngày tham khảo,{" "}
                    <strong className="font-semibold">không phải kết luận tuân thủ hay vi phạm</strong>.
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    {dateRangeEvaluation.campaignPurpose === "disaster_relief"
                      ? "Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố thực hiện nghĩa vụ thông báo công khai, gửi UBND cấp xã và báo ngân hàng dừng tiếp nhận khi hết thời hạn cam kết theo Điều 17 và Mẫu số 01 Phụ lục NĐ 93/2021 (quy định riêng, không tự động đồng nhất với mốc 90 ngày tại Khoản 2 Điều 8 dành cho tổ chức thuộc Điều 6)."
                      : dateRangeEvaluation.campaignPurpose === "serious_illness"
                        ? "Cá nhân vận động hỗ trợ bệnh nhân mắc bệnh hiểm nghèo thực hiện theo quy định riêng tại Chương III (Điều 22–24) NĐ 93/2021 — ngoài phạm vi Khoản 2 Điều 8 và thủ tục cứu trợ thiên tai tại Điều 17 & Mẫu số 01 Phụ lục. Ngoài phạm vi Khoản 2 Điều 8 không có nghĩa là không có quy định hay cam kết thời hạn áp dụng — vẫn cần dừng nhận đúng hạn đã công bố và công khai kết quả."
                        : dateRangeEvaluation.campaignPurpose === "other_charitable"
                          ? "Đợt vận động của cá nhân cho mục đích thiện nguyện, cộng đồng khác nằm ngoài phạm vi Khoản 2 Điều 8 và thủ tục cứu trợ thiên tai tại Điều 17 & Mẫu số 01 Phụ lục NĐ 93/2021. Tuy nhiên, ngoài phạm vi Khoản 2 Điều 8 không có nghĩa là không có quy định pháp luật hay cam kết thời hạn áp dụng — vẫn cần tuân thủ quy định liên quan, dừng nhận đúng hạn đã công bố và công khai minh bạch."
                          : "Cá nhân vận động khắc phục thiên tai, dịch bệnh, sự cố thực hiện thông báo công khai, gửi UBND cấp xã và báo ngân hàng dừng tiếp nhận theo Điều 17 và Mẫu số 01 Phụ lục NĐ 93/2021 (quy định riêng, không tự động đồng nhất với Khoản 2 Điều 8 của tổ chức thuộc Điều 6); hỗ trợ bệnh nhân mắc bệnh hiểm nghèo áp dụng riêng theo Điều 22–24, còn mục đích thiện nguyện khác vẫn phải tuân thủ quy định liên quan và thời hạn đã cam kết."}
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "advisory_outside_article_8" &&
              dateRangeEvaluation.status === "advisory_outside_article_8" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="neutral"
                  data-date-range-status="advisory_outside_article_8"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    Khoảng thời gian tiếp nhận:{" "}
                    <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong> (tính
                    cả ngày bắt đầu và kết thúc) — công cụ tính ngày tham khảo,{" "}
                    <strong className="font-semibold">không phải kết luận tuân thủ hay vi phạm</strong>.
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    Đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện, cộng đồng khác nằm
                    ngoài phạm vi mốc 90 ngày tại Khoản 2 Điều 8 NĐ 93/2021. Tuy nhiên, ngoài phạm vi Khoản 2 Điều 8{" "}
                    <strong className="font-semibold text-fg">
                      không có nghĩa là không có quy định pháp luật hay thời hạn cam kết áp dụng
                    </strong>{" "}
                    — đơn vị vẫn cần tuân thủ quy định liên quan, dừng nhận đúng hạn đã công bố và công khai sao kê minh
                    bạch.
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "article_8_within_90_days" &&
              dateRangeEvaluation.status === "article_8_within_90_days" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="info"
                  data-date-range-status="article_8_within_90_days"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    {dateRangeEvaluation.measuredFromLaunchDate ? (
                      <>
                        Khoảng thời gian tính từ ngày phát động:{" "}
                        <strong className="font-semibold tabular-nums">
                          {dateRangeEvaluation.launchToEndDays} ngày lịch
                        </strong>{" "}
                        (tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>,
                        tính cả ngày đầu và cuối) — nằm trong mốc tham chiếu 90 ngày của Khoản 2 Điều 8 NĐ 93/2021 đối
                        với cơ quan, tổ chức (Điều 6) cứu trợ thiên tai, dịch bệnh, sự cố.
                      </>
                    ) : (
                      <>
                        Khoảng thời gian tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>{" "}
                        (tính cả ngày bắt đầu và kết thúc) — nằm trong mốc tham chiếu 90 ngày của Khoản 2 Điều 8 NĐ
                        93/2021 đối với cơ quan, tổ chức (Điều 6) cứu trợ thiên tai, dịch bệnh, sự cố. Lưu ý: Khoản 2
                        Điều 8 tính từ <strong className="font-semibold">ngày phát động cuộc vận động</strong>; hãy nhập
                        thêm Ngày phát động ở trên nếu sớm hơn ngày bắt đầu tiếp nhận.
                      </>
                    )}
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    {dateRangeEvaluation.launchAfterReceivingStart &&
                      "Lưu ý: Ngày phát động đang nhập muộn hơn ngày bắt đầu tiếp nhận — vui lòng rà soát lại mốc ngày. "}
                    Đây chỉ là kết quả đếm ngày lịch tham khảo,{" "}
                    <strong className="font-semibold text-fg">không phải xác nhận tuân thủ pháp luật</strong>. Khi hết
                    thời hạn tiếp nhận, cần dừng nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9 &amp; Điều 17.
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "article_8_over_90_days" &&
              dateRangeEvaluation.status === "article_8_over_90_days" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="warning"
                  data-date-range-status="article_8_over_90_days"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    {dateRangeEvaluation.measuredFromLaunchDate ? (
                      <>
                        Khoảng thời gian tính từ ngày phát động:{" "}
                        <strong className="font-semibold tabular-nums">
                          {dateRangeEvaluation.launchToEndDays} ngày lịch
                        </strong>{" "}
                        (tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>) —
                        vượt mốc tham chiếu thông thường 90 ngày kể từ ngày phát động tại Khoản 2 Điều 8 NĐ 93/2021 đối
                        với cơ quan, tổ chức (Điều 6) cứu trợ thiên tai, dịch bệnh, sự cố.
                      </>
                    ) : (
                      <>
                        Khoảng thời gian tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>{" "}
                        (tính cả ngày bắt đầu và kết thúc) — vượt mốc tham chiếu thông thường 90 ngày tại Khoản 2 Điều 8
                        NĐ 93/2021 đối với cơ quan, tổ chức (Điều 6) cứu trợ thiên tai, dịch bệnh, sự cố (lưu ý: Khoản 2
                        Điều 8 tính từ <strong className="font-semibold">ngày phát động cuộc vận động</strong>, có thể
                        khác ngày bắt đầu tiếp nhận).
                      </>
                    )}
                  </p>
                  <p className="max-w-[68ch]">
                    {dateRangeEvaluation.launchAfterReceivingStart &&
                      "Lưu ý: Ngày phát động đang nhập muộn hơn ngày bắt đầu tiếp nhận — vui lòng kiểm tra lại. "}
                    Khoản 2 Điều 8 chỉ cho phép tiếp nhận trên 90 ngày theo 2 căn cứ: (1){" "}
                    <strong className="font-semibold">thực hiện theo cam kết với tổ chức, cá nhân đóng góp</strong>,
                    hoặc (2) trường hợp cần thiết,{" "}
                    <strong className="font-semibold">Ban Vận động cấp tỉnh trở lên quyết định kéo dài</strong> thời
                    gian tiếp nhận (
                    <strong className="font-semibold">đơn vị vận động không tự quyết định gia hạn</strong>
                    ). Khi hết thời hạn hoặc thời gian kéo dài theo quyết định của cấp có thẩm quyền, cần dừng tiếp nhận
                    và đóng tài khoản theo Điểm a Khoản 1 Điều 9. Đây là lưu ý tham khảo (không phải kết luận vi phạm và
                    không chặn tải biểu mẫu).
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "article_8_exception_documented" &&
              dateRangeEvaluation.status === "article_8_exception_documented" && (
                <Callout
                  id={DATE_RANGE_STATUS_ID}
                  tone="info"
                  data-date-range-status="article_8_exception_documented"
                  className="mt-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    {dateRangeEvaluation.measuredFromLaunchDate ? (
                      <>
                        Khoảng thời gian tính từ ngày phát động:{" "}
                        <strong className="font-semibold tabular-nums">
                          {dateRangeEvaluation.launchToEndDays} ngày lịch
                        </strong>{" "}
                        (tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>)
                      </>
                    ) : (
                      <>
                        Khoảng thời gian tiếp nhận:{" "}
                        <strong className="font-semibold tabular-nums">{dateRangeEvaluation.days} ngày lịch</strong>{" "}
                        (tính cả ngày bắt đầu và kết thúc)
                      </>
                    )}{" "}
                    — vượt mốc tham chiếu 90 ngày và bạn đã chọn căn cứ{" "}
                    <strong className="font-semibold">
                      {dateRangeEvaluation.extensionBasis === "committee_decision"
                        ? "có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên"
                        : "thực hiện theo cam kết với tổ chức, cá nhân đóng góp"}
                    </strong>{" "}
                    (Khoản 2 Điều 8 NĐ 93/2021
                    {dateRangeEvaluation.extensionBasis === "committee_decision"
                      ? "; đơn vị vận động không tự quyết định gia hạn"
                      : ""}
                    ).
                  </p>
                  <p className="max-w-[68ch] text-muted">
                    {dateRangeEvaluation.launchAfterReceivingStart &&
                      "Lưu ý: Ngày phát động đang nhập muộn hơn ngày bắt đầu tiếp nhận — vui lòng kiểm tra lại. "}
                    Đây chỉ là ghi nhận tham khảo theo thông tin bạn tự khai báo,{" "}
                    <strong className="font-semibold text-fg">không phải xác nhận hợp lệ về mặt pháp lý</strong>
                    {!dateRangeEvaluation.measuredFromLaunchDate &&
                      " (lưu ý Khoản 2 Điều 8 tính từ ngày phát động cuộc vận động)"}
                    . Hãy lưu giữ đầy đủ văn bản cam kết hoặc quyết định của cấp có thẩm quyền, và dừng tiếp nhận, đóng
                    tài khoản đúng thời hạn theo Điểm a Khoản 1 Điều 9.
                  </p>
                </Callout>
              )}

            {visibleDateRangeStatus === "reversed" && dateRangeEvaluation.status === "reversed" && (
              <Callout
                id={DATE_RANGE_STATUS_ID}
                tone="danger"
                data-date-range-status="reversed"
                className="mt-4 text-sm"
              >
                <p className="max-w-[68ch]">
                  {dateRangeEvaluation.reversedReason === "end_before_launch"
                    ? "Ngày kết thúc tiếp nhận đang sớm hơn ngày phát động cuộc vận động. Vui lòng kiểm tra lại để ngày kết thúc từ ngày phát động trở về sau."
                    : "Ngày kết thúc tiếp nhận đang sớm hơn ngày bắt đầu. Vui lòng kiểm tra lại để ngày kết thúc từ ngày bắt đầu trở về sau."}
                </p>
              </Callout>
            )}

            {visibleDateRangeStatus === "invalid_format" && (
              <Callout
                id={DATE_RANGE_STATUS_ID}
                tone="neutral"
                data-date-range-status="invalid_format"
                className="mt-4 text-sm"
              >
                <p className="max-w-[68ch]">
                  Nhập theo dạng DD/MM/YYYY, ví dụ 15/12/2026 (hỗ trợ cả DD-MM-YYYY và YYYY-MM-DD, ngày hợp lệ trên
                  lịch).
                </p>
              </Callout>
            )}
          </div>
        </div>

        {/* Two selectable templates using Give ClientTabs */}
        <ClientTabs defaultValue="opening">
          <ClientTabsList aria-label="Chọn biểu mẫu Nghị định 93/2021" className="print:hidden">
            <ClientTabsTrigger value="opening" data-template-tab="opening">
              Mẫu 1: Thông báo mở vận động (Điều 17)
            </ClientTabsTrigger>
            <ClientTabsTrigger value="closing" data-template-tab="closing">
              Mẫu 2: Báo cáo kết quả công khai (Điều 19)
            </ClientTabsTrigger>
          </ClientTabsList>

          <ClientTabsContent
            value="opening"
            forceMount
            className="data-[state=inactive]:hidden print:block"
            data-template-panel="opening"
          >
            <div className="card p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-fg">
                    Mẫu 1: Thông báo công khai mở đợt vận động (Điều 17 NĐ 93/2021)
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    Dùng để công khai trước khi kêu gọi và gửi văn bản thông báo tới UBND cấp xã.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <CopyButton
                    value={openingNoticeText}
                    label="Sao chép mẫu 1"
                    name="Mẫu 1 Thông báo mở vận động Điều 17"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => handleDownloadTemplate("opening")}
                    data-download-template="opening"
                    className="min-h-11"
                  >
                    <DownloadIcon width={20} height={20} />
                    Tải file .txt
                  </Button>
                  <Button variant="secondary" onClick={handlePrint} className="min-h-11">
                    <PrinterIcon width={20} height={20} />
                    In / Lưu PDF
                  </Button>
                </div>
              </div>

              <pre
                data-template-preview="opening"
                className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
              >
                {openingNoticeText}
              </pre>
            </div>
          </ClientTabsContent>

          <ClientTabsContent
            value="closing"
            forceMount
            className="data-[state=inactive]:hidden print:block"
            data-template-panel="closing"
          >
            <div className="card p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-fg">
                    Mẫu 2: Báo cáo công khai kết quả tiếp nhận &amp; phân phối (Điều 19 NĐ 93/2021)
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    Dùng để tổng hợp kết quả thu–chi, đính kèm sao kê ngân hàng và chứng từ sau khi hoàn tất phân phối.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <CopyButton
                    value={closingReportText}
                    label="Sao chép mẫu 2"
                    name="Mẫu 2 Báo cáo công khai kết quả Điều 19"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => handleDownloadTemplate("closing")}
                    data-download-template="closing"
                    className="min-h-11"
                  >
                    <DownloadIcon width={20} height={20} />
                    Tải file .txt
                  </Button>
                  <Button variant="secondary" onClick={handlePrint} className="min-h-11">
                    <PrinterIcon width={20} height={20} />
                    In / Lưu PDF
                  </Button>
                </div>
              </div>

              <pre
                data-template-preview="closing"
                className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
              >
                {closingReportText}
              </pre>
            </div>
          </ClientTabsContent>
        </ClientTabs>
      </div>

      {/* Zero-PII Direct Launch Bridge to /tao-chien-dich (DOS/Give#809) */}
      <div className="min-w-0 rounded-md bg-primary-soft p-4 sm:p-6 print:hidden" data-nd93-launch-bridge>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-h3 text-fg">Khởi tạo chiến dịch từ kết quả rà soát này</h3>
          <InfoTip
            id="nd93-launch-bridge-info"
            label="Quyền riêng tư Nghị định 13 khi chuyển sang trình tạo chiến dịch"
            variant="help"
          >
            Chỉ chuyển tên chiến dịch đã tự động lọc bỏ email, số điện thoại và chuỗi số tài khoản sang Bước 1. Họ tên
            người vận động và thông tin tài khoản ngân hàng không bao giờ đưa lên đường dẫn.
          </InfoTip>
        </div>
        <p className="mt-1 max-w-[68ch] text-sm text-fg">
          {scrubbedLaunchTitle
            ? `Điền sẵn tên chiến dịch “${scrubbedLaunchTitle}” vào Bước 1 tạo chiến dịch thiện nguyện (không đưa họ tên hay tài khoản ngân hàng lên đường dẫn).`
            : "Chuyển thẳng sang Bước 1 tạo chiến dịch thiện nguyện 0% phí nền tảng — nếu đã điền tên đợt vận động ở trên, tiêu đề đã lọc dữ liệu cá nhân sẽ được điền sẵn."}
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <ButtonLink
            href={launchHref}
            onClick={handleLaunchCtaClick}
            data-nd93-launch-cta
            className="min-h-11 max-sm:w-full"
          >
            Tạo chiến dịch từ bản rà soát này →
          </ButtonLink>
          <ButtonLink href="/du-toan" variant="secondary" data-nd93-budget-cta className="min-h-11 max-sm:w-full">
            Lập dự toán &amp; mốc giải ngân →
          </ButtonLink>
        </div>
      </div>

      {/* Explicit calm legal disclaimer strip */}
      <div data-legal-disclaimer className="flex items-center gap-2.5 rounded-md bg-surface px-4 py-3 text-sm text-fg">
        <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
        <span className="min-w-0">
          <strong className="font-semibold text-fg">{DECREE_93_LEGAL_DISCLAIMER_TITLE}</strong> · 100% xử lý cục bộ,
          không gửi dữ liệu lên máy chủ.
        </span>
        <InfoTip label="Chi tiết lưu ý pháp lý Nghị định 93/2021 và quyền riêng tư" className="shrink-0">
          {DECREE_93_LEGAL_DISCLAIMER}
        </InfoTip>
      </div>
    </div>
  )
}
