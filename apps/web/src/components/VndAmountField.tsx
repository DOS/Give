"use client"

import clsx from "clsx"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ClipboardEvent,
  type CompositionEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { Field } from "@/components/ui/Field"
import { InfoTip, type InfoTipVariant } from "@/components/ui/InfoTip"
import { formatVnd, progressPercent } from "@/lib/format"
import { isImeEvent } from "@/lib/keyboard-shortcuts"
import { computeSponsorMatchPreview, formatSponsorMatchRatio } from "@/lib/sponsor-matching"
import {
  applyVndInputChange,
  applyVndPaste,
  applyVndSeparatorKey,
  formatVndDigits,
  formatVndPresetLabel,
  getValidVndPresets,
  matchVndPreset,
  MAX_VND_AMOUNT,
  parseVndPaste,
  sanitizeVndDigits,
  VND_AMOUNT_PRESETS,
} from "@/lib/vnd-amount"

const emptySubscribe = () => () => {}
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect

const INVALID_PASTE_MESSAGE = "Không thể dán định dạng này. Hãy nhập số tiền nguyên bằng đồng (ví dụ: 200.000)."

/**
 * Custom window event dispatched by `SponsorMatchCard` to prefill `#donate-amount`
 * without a full page reload (DOS/Give#796).
 */
export const PREFILL_DONATE_AMOUNT_EVENT = "give:prefill-donate-amount"

/** Quick-pick VND goal presets (10tr–200tr) for campaign creation (`/tao-chien-dich`, DOS/Give#837). */
export const CAMPAIGN_GOAL_PRESETS = [10_000_000, 20_000_000, 50_000_000, 100_000_000, 200_000_000] as const

const VND_FIELD_CHANGE_EVENT = "give:vnd-field-change"

const SPONSOR_ZERO_CUSTODY_NOTE =
  "Khoản cam kết đối ứng chưa cộng vào tổng tiền thực nhận trên sổ cái. Tiền đối ứng chỉ được xác nhận khi doanh nghiệp chuyển khoản trực tiếp vào tài khoản nhận của chiến dịch và được đối soát công khai trên sao kê."

export interface DonateSponsorMatchSummary {
  sponsorName: string
  ratioNum: number
  ratioDen: number
  matchCapVnd: number
  remainingCapVnd: number
}

export interface DonateMilestoneSummary {
  id: string
  title: string
  target_amount: number
  sort_order: number
}

export interface DonateImpactPreviewResult {
  donationVnd: number
  sponsorMatch: {
    sponsorName: string
    ratioLabel: string
    sponsorMatchVnd: number
    totalImpactVnd: number
    cappedByRemaining: boolean
  } | null
  nextMilestone: {
    id: string
    title: string
    targetAmountVnd: number
    remainingBeforeVnd: number
    remainingAfterVnd: number
    reachesMilestone: boolean
    percentAfter: number
  } | null
}

function isValidFieldAmount(amount: unknown, minAmount: number, maxAmount: number): amount is number {
  return (
    typeof amount === "number" &&
    Number.isSafeInteger(amount) &&
    amount >= 1 &&
    amount >= minAmount &&
    amount <= maxAmount &&
    amount <= MAX_VND_AMOUNT
  )
}

function parseCanonicalDigits(digits: string): number | null {
  if (digits === "") return null
  const parsed = Number(digits)
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_VND_AMOUNT ? parsed : null
}

function withEmittedAmount<T extends { value: number | null | undefined; emitted: number | null | undefined }>(
  prev: T,
  nextAmount: number | null
): T {
  return { ...prev, emitted: Object.is(nextAmount, prev.value) ? undefined : nextAmount }
}

/**
 * Pure calculator for `DonateForm`'s live impact preview strip (DOS/Give#796).
 *
 * - Returns `null` when `amountVnd` is empty/out of bounds or neither an active
 *   sponsor match nor an unreached milestone applies.
 * - Never double-counts unfulfilled corporate sponsor commitments into ledger
 *   `raised` when computing milestone progress.
 */
export function computeDonateImpactPreview({
  amountVnd,
  minAmount = 1,
  maxAmount = MAX_VND_AMOUNT,
  activeSponsorMatch,
  milestones,
  raised,
}: {
  amountVnd: number | null | undefined
  minAmount?: number
  maxAmount?: number
  activeSponsorMatch?: DonateSponsorMatchSummary | null
  milestones?: readonly DonateMilestoneSummary[]
  raised?: number | null
}): DonateImpactPreviewResult | null {
  const effectiveMin = Math.max(1, minAmount)
  const effectiveMax = Math.min(maxAmount, MAX_VND_AMOUNT)
  if (!isValidFieldAmount(amountVnd, effectiveMin, effectiveMax)) {
    return null
  }

  let sponsorMatch: DonateImpactPreviewResult["sponsorMatch"] = null
  if (activeSponsorMatch && activeSponsorMatch.remainingCapVnd > 0) {
    const matchPreview = computeSponsorMatchPreview(
      amountVnd,
      activeSponsorMatch.remainingCapVnd,
      activeSponsorMatch.ratioNum,
      activeSponsorMatch.ratioDen
    )
    if (matchPreview.sponsorMatchVnd > 0) {
      sponsorMatch = {
        sponsorName: activeSponsorMatch.sponsorName.trim(),
        ratioLabel: formatSponsorMatchRatio(activeSponsorMatch.ratioNum, activeSponsorMatch.ratioDen),
        sponsorMatchVnd: matchPreview.sponsorMatchVnd,
        totalImpactVnd: matchPreview.totalImpactVnd,
        cappedByRemaining: matchPreview.cappedByRemaining,
      }
    }
  }

  let nextMilestone: DonateImpactPreviewResult["nextMilestone"] = null
  if (
    raised !== null &&
    raised !== undefined &&
    Number.isFinite(raised) &&
    raised >= 0 &&
    milestones &&
    milestones.length > 0
  ) {
    const safeRaised = Math.trunc(raised)
    const unreached = milestones
      .filter(
        (milestone) =>
          Number.isSafeInteger(milestone.target_amount) &&
          milestone.target_amount > safeRaised &&
          milestone.title.trim().length > 0
      )
      .sort((a, b) => a.target_amount - b.target_amount || a.sort_order - b.sort_order)

    const target = unreached[0]
    if (target) {
      const afterRaised = safeRaised + amountVnd
      nextMilestone = {
        id: target.id,
        title: target.title.trim(),
        targetAmountVnd: target.target_amount,
        remainingBeforeVnd: target.target_amount - safeRaised,
        remainingAfterVnd: Math.max(0, target.target_amount - afterRaised),
        reachesMilestone: afterRaised >= target.target_amount,
        percentAfter: progressPercent(afterRaised, target.target_amount),
      }
    }
  }

  if (!sponsorMatch && !nextMilestone) {
    return null
  }

  return {
    donationVnd: amountVnd,
    sponsorMatch,
    nextMilestone,
  }
}

/**
 * Accessible VND amount input with one-tap preset chips and live Vietnamese
 * thousand-separator formatting (DOS/Give#357, #796).
 *
 * Progressive enhancement & hydration safety:
 * - The visible `<input>` is uncontrolled in React (`defaultValue`), so if a
 *   donor starts typing on a slow connection before JS hydrates, React never
 *   overwrites their typed value. On hydration, any pre-hydration value is
 *   adopted safely without silently mutating malformed inputs.
 * - Before hydration / with JavaScript disabled, the visible `<input>` carries
 *   `name="amount"` directly so native form submission posts what the donor
 *   typed to the server action (`parseVnd`).
 * - Once hydrated, a hidden `<input type="hidden" name="amount">` carries the
 *   exact clean integer VND digit string (e.g. `"200000"`) while the visible
 *   input displays live-formatted `"200.000"` with synchronous caret updates.
 */
export function VndAmountField({
  id,
  label,
  presetGroupLabel = "Chọn nhanh số tiền ủng hộ",
  placeholder = "Ví dụ: 200.000",
  name = "amount",
  presets = VND_AMOUNT_PRESETS,
  minAmount = 1,
  maxAmount = MAX_VND_AMOUNT,
  defaultAmount,
  value,
  syncKey,
  onAmountChange,
  hint,
  hintId,
  info,
  infoLabel,
  infoVariant,
  infoId,
  prefillEvent,
}: {
  id: string
  label: string
  presetGroupLabel?: string
  placeholder?: string
  name?: string
  presets?: readonly number[]
  minAmount?: number
  maxAmount?: number
  defaultAmount?: number
  value?: number | null
  syncKey?: string | number
  onAmountChange?: (amountVnd: number | null) => void
  hint?: string
  hintId?: string
  info?: ReactNode
  infoLabel?: string
  infoVariant?: InfoTipVariant
  infoId?: string
  prefillEvent?: string | null
}) {
  const hasExternalControl = value !== undefined
  const initialCandidate = hasExternalControl ? value : defaultAmount
  const computedInitialDigits = hasExternalControl
    ? isValidFieldAmount(initialCandidate, 1, MAX_VND_AMOUNT)
      ? sanitizeVndDigits(String(initialCandidate))
      : ""
    : isValidFieldAmount(initialCandidate, minAmount, maxAmount)
      ? sanitizeVndDigits(String(initialCandidate))
      : ""
  const [mountDigits] = useState(computedInitialDigits)
  const [mountFormatted] = useState(() => formatVndDigits(computedInitialDigits))
  const resolvedPrefillEvent =
    prefillEvent === undefined ? (id === "donate-amount" ? PREFILL_DONATE_AMOUNT_EVENT : null) : prefillEvent

  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const [rawDigits, setRawDigits] = useState(computedInitialDigits)
  const [unparsedFallback, setUnparsedFallback] = useState<string | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const [externalSyncEpoch, setExternalSyncEpoch] = useState(0)
  const [prevControl, setPrevControl] = useState<{
    value: number | null | undefined
    syncKey: string | number | undefined
    emitted: number | null | undefined
  }>(() => ({ value, syncKey, emitted: undefined }))

  if (hasExternalControl && (value !== prevControl.value || syncKey !== prevControl.syncKey)) {
    const syncKeyChanged = syncKey !== prevControl.syncKey
    const isEchoOfInternalEdit =
      !syncKeyChanged && prevControl.emitted !== undefined && Object.is(value, prevControl.emitted)
    setPrevControl({ value, syncKey, emitted: undefined })
    if (!isEchoOfInternalEdit) {
      const nextDigits = isValidFieldAmount(value, 1, MAX_VND_AMOUNT) ? sanitizeVndDigits(String(value)) : ""
      setRawDigits(nextDigits)
      setUnparsedFallback(null)
      setPasteError(null)
      setExternalSyncEpoch((epoch) => epoch + 1)
    }
  }

  const inputRef = useRef<HTMLInputElement>(null)
  const lastFormattedRef = useRef(mountFormatted)
  const lastInputTypeRef = useRef<string | null>(null)
  const isComposingRef = useRef(false)
  const didCheckPreHydrationRef = useRef(false)
  const appliedSyncEpochRef = useRef(0)
  const onAmountChangeRef = useRef(onAmountChange)
  const hasExternalControlRef = useRef(hasExternalControl)

  const validPresets = getValidVndPresets({ min: minAmount, max: maxAmount, presets })
  const submittedValue = unparsedFallback ?? rawDigits
  const selectedPreset = unparsedFallback
    ? null
    : matchVndPreset(rawDigits, validPresets, { min: minAmount, max: maxAmount })

  const parsedAmountVnd = unparsedFallback !== null ? null : parseCanonicalDigits(rawDigits)

  useIsomorphicLayoutEffect(() => {
    onAmountChangeRef.current = onAmountChange
    hasExternalControlRef.current = hasExternalControl
  })

  // Preserve any value the donor typed (or browser autofilled) before JS hydrated.
  useIsomorphicLayoutEffect(() => {
    if (didCheckPreHydrationRef.current) return
    didCheckPreHydrationRef.current = true
    const input = inputRef.current
    if (!input) return
    const domValue = input.value
    if (domValue === mountFormatted) return

    const emitPreHydration = (nextAmount: number | null) => {
      const cb = onAmountChangeRef.current
      if (!cb) return
      if (hasExternalControlRef.current) {
        setPrevControl((prev) => withEmittedAmount(prev, nextAmount))
      }
      cb(nextAmount)
    }

    if (domValue === "") {
      lastFormattedRef.current = ""
      setUnparsedFallback(null)
      setRawDigits("")
      emitPreHydration(null)
      return
    }

    const parsed = parseVndPaste(domValue)
    if (parsed !== null) {
      const formatted = formatVndDigits(parsed)
      input.value = formatted
      lastFormattedRef.current = formatted
      setUnparsedFallback(null)
      setRawDigits(parsed)
      emitPreHydration(parseCanonicalDigits(parsed))
    } else {
      // Never silently coerce a malformed pre-hydration value (e.g. "1.5" -> "15");
      // forward it as-is so server-side parseVnd rejects it transparently.
      lastFormattedRef.current = domValue
      setUnparsedFallback(domValue)
      setRawDigits("")
      emitPreHydration(null)
    }
  }, [mountFormatted])

  // Sync uncontrolled DOM input when external controlled `value` or `syncKey` changes (e.g. tier/template switch or restored draft).
  useIsomorphicLayoutEffect(() => {
    if (appliedSyncEpochRef.current === externalSyncEpoch) return
    appliedSyncEpochRef.current = externalSyncEpoch

    const formatted = formatVndDigits(rawDigits)
    lastFormattedRef.current = formatted
    lastInputTypeRef.current = null
    isComposingRef.current = false
    const input = inputRef.current
    if (input && input.value !== formatted) {
      input.value = formatted
    }
  }, [externalSyncEpoch, rawDigits])

  // Broadcast clean integer VND changes to sibling form components (such as `DonateImpactPreview`).
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.dispatchEvent(
      new CustomEvent(VND_FIELD_CHANGE_EVENT, { bubbles: true, detail: { id, amountVnd: parsedAmountVnd } })
    )
  }, [id, parsedAmountVnd])

  // Listen for same-page prefill events from `SponsorMatchCard` calculator CTA (DOS/Give#796).
  useEffect(() => {
    if (!resolvedPrefillEvent) return
    const handlePrefill = (event: Event) => {
      const detail = (event as CustomEvent<{ amount?: unknown }>).detail
      const candidate = detail?.amount
      if (!isValidFieldAmount(candidate, minAmount, maxAmount)) return
      const nextDigits = sanitizeVndDigits(String(candidate))
      const formatted = formatVndDigits(nextDigits)
      const input = inputRef.current
      if (input && input.value !== formatted) {
        input.value = formatted
      }
      lastFormattedRef.current = formatted
      lastInputTypeRef.current = null
      isComposingRef.current = false
      setUnparsedFallback(null)
      setPasteError(null)
      setRawDigits(nextDigits)
      const cb = onAmountChangeRef.current
      if (cb) {
        if (hasExternalControlRef.current) {
          setPrevControl((prev) => withEmittedAmount(prev, candidate))
        }
        cb(candidate)
      }
    }
    window.addEventListener(resolvedPrefillEvent, handlePrefill)
    return () => window.removeEventListener(resolvedPrefillEvent, handlePrefill)
  }, [maxAmount, minAmount, resolvedPrefillEvent])

  // Sync form.reset() and track native beforeinput inputType for mobile separator deletion and drop/paste defense.
  useEffect(() => {
    const input = inputRef.current
    if (!input) return

    const handleBeforeInput = (event: Event) => {
      lastInputTypeRef.current = (event as InputEvent).inputType ?? null
    }
    input.addEventListener("beforeinput", handleBeforeInput)

    const form = input.form
    const handleReset = () => {
      lastFormattedRef.current = mountFormatted
      lastInputTypeRef.current = null
      isComposingRef.current = false
      setUnparsedFallback(null)
      setPasteError(null)
      setRawDigits(mountDigits)
      const cb = onAmountChangeRef.current
      if (cb) {
        const resetAmount = parseCanonicalDigits(mountDigits)
        if (hasExternalControlRef.current) {
          setPrevControl((prev) => withEmittedAmount(prev, resetAmount))
        }
        cb(resetAmount)
      }
    }
    form?.addEventListener("reset", handleReset)

    return () => {
      input.removeEventListener("beforeinput", handleBeforeInput)
      form?.removeEventListener("reset", handleReset)
    }
  }, [mountDigits, mountFormatted])

  function notifyAmountChange(nextAmountVnd: number | null) {
    if (!onAmountChange) return
    if (hasExternalControl) {
      setPrevControl((prev) => withEmittedAmount(prev, nextAmountVnd))
    }
    onAmountChange(nextAmountVnd)
  }

  function applyDomEdit(formatted: string, caret: number, nextRawDigits: string) {
    const input = inputRef.current
    if (input) {
      if (input.value !== formatted) {
        input.value = formatted
      }
      if (document.activeElement === input && (input.selectionStart !== caret || input.selectionEnd !== caret)) {
        input.setSelectionRange(caret, caret)
      }
    }
    lastFormattedRef.current = formatted
    setUnparsedFallback(null)
    setPasteError(null)
    setRawDigits(nextRawDigits)
    notifyAmountChange(parseCanonicalDigits(nextRawDigits))
  }

  function applyValidatedTextInsertion(input: HTMLInputElement, insertedText: string) {
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    const next = applyVndPaste(input.value, insertedText, start, end)
    if (!next) {
      setPasteError(INVALID_PASTE_MESSAGE)
      return
    }
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
  }

  function handleCompositionStart() {
    isComposingRef.current = true
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
    isComposingRef.current = false
    lastInputTypeRef.current = null
    const input = event.currentTarget
    const next = applyVndInputChange(lastFormattedRef.current, input.value, input.selectionEnd)
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const inputType = lastInputTypeRef.current
    lastInputTypeRef.current = null

    if (isComposingRef.current || isImeEvent(event.nativeEvent as InputEvent)) {
      return
    }

    const input = event.currentTarget

    // Defense in depth: if a browser or synthetic drop/paste bypasses onPaste/onDrop,
    // reject malformed text instead of stripping non-digits and inflating decimals.
    if (inputType === "insertFromDrop" || inputType === "insertFromPaste") {
      const parsed = parseVndPaste(input.value)
      if (parsed === null) {
        input.value = lastFormattedRef.current
        setPasteError(INVALID_PASTE_MESSAGE)
        return
      }
      const formatted = formatVndDigits(parsed)
      applyDomEdit(formatted, formatted.length, parsed)
      return
    }

    const next = applyVndInputChange(lastFormattedRef.current, input.value, input.selectionEnd, inputType)
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isComposingRef.current || isImeEvent(event.nativeEvent)) return
    if (event.key !== "Backspace" && event.key !== "Delete") return
    const input = event.currentTarget
    if (input.selectionStart === null || input.selectionEnd === null) return
    const next = applyVndSeparatorKey(input.value, event.key, input.selectionStart, input.selectionEnd)
    if (!next) return
    event.preventDefault()
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData?.getData("text")
    if (pasted === undefined) return
    event.preventDefault()
    applyValidatedTextInsertion(event.currentTarget, pasted)
  }

  function handleDrop(event: DragEvent<HTMLInputElement>) {
    event.preventDefault()
    const dropped = event.dataTransfer?.getData("text/plain") || event.dataTransfer?.getData("text") || ""
    applyValidatedTextInsertion(event.currentTarget, dropped)
  }

  function handleBlur() {
    const input = inputRef.current
    if (!input || unparsedFallback !== null) return
    const normalized = formatVndDigits(rawDigits)
    if (input.value !== normalized) {
      input.value = normalized
      lastFormattedRef.current = normalized
    }
  }

  function handlePresetClick(preset: number) {
    const nextDigits = String(preset)
    const formatted = formatVndDigits(nextDigits)
    const input = inputRef.current
    if (input && input.value !== formatted) {
      input.value = formatted
    }
    lastFormattedRef.current = formatted
    setUnparsedFallback(null)
    setPasteError(null)
    setRawDigits(nextDigits)
    notifyAmountChange(parseCanonicalDigits(nextDigits))
  }

  const hasInfo =
    typeof info === "string" ? info.trim().length > 0 : info !== undefined && info !== null && info !== false
  const resolvedInfoId = hasInfo ? (infoId ?? `${id}-info`) : null
  const pasteErrorId = `${id}-paste-error`
  const describedBy = [hint && hintId ? hintId : null, resolvedInfoId, pasteError ? pasteErrorId : null]
    .filter(Boolean)
    .join(" ")

  return (
    <Field
      htmlFor={id}
      label={label}
      hint={hint}
      hintId={hintId}
      info={info}
      infoLabel={infoLabel}
      infoVariant={infoVariant}
      infoId={infoId}
    >
      {validPresets.length > 0 && (
        <div role="group" aria-label={presetGroupLabel} className="mb-3 flex flex-wrap gap-2">
          {validPresets.map((preset) => {
            const selected = selectedPreset === preset
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={selected}
                onClick={() => handlePresetClick(preset)}
                className={clsx(
                  "hit-area inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded px-3 text-sm font-medium whitespace-nowrap tabular-nums transition-colors duration-150 motion-reduce:transition-none sm:min-h-9",
                  selected ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                )}
              >
                {formatVndPresetLabel(preset)}
              </button>
            )
          })}
        </div>
      )}
      <input
        ref={inputRef}
        id={id}
        name={isHydrated ? undefined : name}
        type="text"
        required
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        aria-describedby={describedBy || undefined}
        aria-invalid={pasteError ? true : undefined}
        defaultValue={mountFormatted}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onDrop={handleDrop}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onBlur={handleBlur}
        className="field font-semibold tabular-nums placeholder:font-normal"
      />
      {isHydrated && <input type="hidden" name={name} value={submittedValue} />}
      {pasteError && (
        <p id={pasteErrorId} role="alert" className="mt-2 text-sm text-danger">
          {pasteError}
        </p>
      )}
    </Field>
  )
}

/**
 * Calm 1-line `aria-live="polite"` impact preview strip rendered above the
 * `DonateForm` submit button (DOS/Give#796).
 *
 * - Keeps `<p aria-live="polite">` mounted upfront (`sr-only` when inactive) so
 *   assistive technologies announce the first threshold crossing without extra
 *   empty spacing above the submit CTA.
 * - Keeps the zero-custody corporate sponsor disclosure inside a sibling
 *   `<InfoTip>` outside the live region so screen readers never read the full
 *   disclaimer paragraph on every keystroke.
 */
export function DonateImpactPreview({
  amountFieldId = "donate-amount",
  defaultAmount,
  minAmount = 1,
  maxAmount = MAX_VND_AMOUNT,
  activeSponsorMatch,
  milestones,
  raised,
}: {
  amountFieldId?: string
  defaultAmount?: number
  minAmount?: number
  maxAmount?: number
  activeSponsorMatch?: DonateSponsorMatchSummary | null
  milestones?: readonly DonateMilestoneSummary[]
  raised?: number | null
}) {
  const initialAmount = isValidFieldAmount(defaultAmount, minAmount, maxAmount) ? defaultAmount : null
  const [amountVnd, setAmountVnd] = useState<number | null>(initialAmount)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const form = containerRef.current?.closest("form") ?? null
    const scope: EventTarget = form ?? window

    const handleFieldChange = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; amountVnd?: number | null }>).detail
      if (!detail || detail.id !== amountFieldId) return
      setAmountVnd(typeof detail.amountVnd === "number" ? detail.amountVnd : null)
    }

    scope.addEventListener(VND_FIELD_CHANGE_EVENT, handleFieldChange)

    // Adopt any value typed before JS hydrated when `VndAmountField`'s layout effect normalized the input early.
    const fieldInput = form
      ? [...form.querySelectorAll("input")].find((el) => el.id === amountFieldId)
      : (document.getElementById(amountFieldId) as HTMLInputElement | null)
    if (fieldInput instanceof HTMLInputElement) {
      const raw = fieldInput.value.trim()
      if (raw === "") {
        setAmountVnd(null)
      } else {
        const parsed = parseVndPaste(raw)
        const num = parsed !== null ? Number(parsed) : NaN
        setAmountVnd(Number.isSafeInteger(num) && num >= 1 ? num : null)
      }
    }

    return () => {
      scope.removeEventListener(VND_FIELD_CHANGE_EVENT, handleFieldChange)
    }
  }, [amountFieldId])

  const preview = computeDonateImpactPreview({
    amountVnd,
    minAmount,
    maxAmount,
    activeSponsorMatch,
    milestones,
    raised,
  })

  if (!preview) {
    return (
      <div ref={containerRef} data-donate-impact-preview>
        <p aria-live="polite" aria-atomic="true" className="sr-only" />
      </div>
    )
  }

  const { sponsorMatch, nextMilestone } = preview

  return (
    <div
      ref={containerRef}
      data-donate-impact-preview
      data-active="true"
      className="mb-3 flex items-start justify-between gap-2 rounded-md bg-primary-soft px-3 py-2 text-sm text-fg tabular-nums"
    >
      <p aria-live="polite" aria-atomic="true" className="min-w-0">
        {sponsorMatch && (
          <>
            <span className="font-semibold text-primary">
              +{formatVnd(sponsorMatch.sponsorMatchVnd)} đối ứng {sponsorMatch.ratioLabel}
            </span>{" "}
            {sponsorMatch.cappedByRemaining ? "(chạm hạn mức còn lại · " : "("}
            tổng tác động <span className="font-semibold">{formatVnd(sponsorMatch.totalImpactVnd)}</span>)
          </>
        )}
        {sponsorMatch && nextMilestone && " · "}
        {nextMilestone &&
          (nextMilestone.reachesMilestone ? (
            <>
              Đủ đạt mốc <span className="font-semibold">“{nextMilestone.title}”</span>
              {!sponsorMatch && ` (${formatVnd(nextMilestone.targetAmountVnd)})`}
            </>
          ) : (
            <>
              {sponsorMatch ? "Mốc " : "Góp phần đạt "}
              {!sponsorMatch && <span className="font-semibold">{nextMilestone.percentAfter}%</span>}
              {!sponsorMatch && " mốc "}
              <span className="font-semibold">“{nextMilestone.title}”</span>
              {sponsorMatch && `: đạt ${nextMilestone.percentAfter}%`} (còn{" "}
              <span className="font-semibold">{formatVnd(nextMilestone.remainingAfterVnd)}</span>)
            </>
          ))}
      </p>
      {sponsorMatch && (
        <InfoTip
          id={`${amountFieldId}-match-disclosure`}
          label="Lưu ý hạch toán khoản tài trợ đối ứng"
          className="mt-0.5 shrink-0"
        >
          {SPONSOR_ZERO_CUSTODY_NOTE}
        </InfoTip>
      )}
    </div>
  )
}
