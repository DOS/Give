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
  type KeyboardEvent,
} from "react"

import { Field } from "@/components/ui/Field"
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
 * Accessible VND amount input with one-tap preset chips and live Vietnamese
 * thousand-separator formatting (DOS/Give#357).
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
  hint,
  hintId,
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
  hint?: string
  hintId?: string
}) {
  const initialDigits =
    defaultAmount !== undefined &&
    Number.isSafeInteger(defaultAmount) &&
    defaultAmount >= minAmount &&
    defaultAmount <= maxAmount &&
    defaultAmount <= MAX_VND_AMOUNT
      ? sanitizeVndDigits(String(defaultAmount))
      : ""
  const initialFormatted = formatVndDigits(initialDigits)

  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const [rawDigits, setRawDigits] = useState(initialDigits)
  const [unparsedFallback, setUnparsedFallback] = useState<string | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const lastFormattedRef = useRef(initialFormatted)
  const lastInputTypeRef = useRef<string | null>(null)

  const validPresets = getValidVndPresets({ min: minAmount, max: maxAmount, presets })
  const submittedValue = unparsedFallback ?? rawDigits
  const selectedPreset = unparsedFallback
    ? null
    : matchVndPreset(rawDigits, validPresets, { min: minAmount, max: maxAmount })

  // Preserve any value the donor typed (or browser autofilled) before JS hydrated.
  useIsomorphicLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    const domValue = input.value
    if (domValue === initialFormatted) return

    const parsed = parseVndPaste(domValue)
    if (parsed !== null) {
      const formatted = formatVndDigits(parsed)
      input.value = formatted
      lastFormattedRef.current = formatted
      setUnparsedFallback(null)
      setRawDigits(parsed)
    } else {
      // Never silently coerce a malformed pre-hydration value (e.g. "1.5" -> "15");
      // forward it as-is so server-side parseVnd rejects it transparently.
      lastFormattedRef.current = domValue
      setUnparsedFallback(domValue)
      setRawDigits("")
    }
  }, [initialFormatted])

  // Sync form.reset() and track native beforeinput inputType for mobile separator deletion.
  useEffect(() => {
    const input = inputRef.current
    if (!input) return

    const handleBeforeInput = (event: Event) => {
      lastInputTypeRef.current = (event as InputEvent).inputType ?? null
    }
    input.addEventListener("beforeinput", handleBeforeInput)

    const form = input.form
    const handleReset = () => {
      lastFormattedRef.current = initialFormatted
      lastInputTypeRef.current = null
      setUnparsedFallback(null)
      setPasteError(null)
      setRawDigits(initialDigits)
    }
    form?.addEventListener("reset", handleReset)

    return () => {
      input.removeEventListener("beforeinput", handleBeforeInput)
      form?.removeEventListener("reset", handleReset)
    }
  }, [initialDigits, initialFormatted])

  function applyDomEdit(formatted: string, caret: number, nextRawDigits: string) {
    const input = inputRef.current
    if (input) {
      input.value = formatted
      if (document.activeElement === input) {
        input.setSelectionRange(caret, caret)
      }
    }
    lastFormattedRef.current = formatted
    setUnparsedFallback(null)
    setPasteError(null)
    setRawDigits(nextRawDigits)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const next = applyVndInputChange(
      lastFormattedRef.current,
      input.value,
      input.selectionEnd,
      lastInputTypeRef.current
    )
    lastInputTypeRef.current = null
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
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

    const input = event.currentTarget
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    const next = applyVndPaste(input.value, pasted, start, end)
    if (!next) {
      setPasteError(INVALID_PASTE_MESSAGE)
      return
    }
    applyDomEdit(next.formatted, next.caret, next.rawDigits)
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
    if (input) {
      input.value = formatted
    }
    lastFormattedRef.current = formatted
    setUnparsedFallback(null)
    setPasteError(null)
    setRawDigits(nextDigits)
  }

  const pasteErrorId = `${id}-paste-error`
  const describedBy = [hint && hintId ? hintId : null, pasteError ? pasteErrorId : null].filter(Boolean).join(" ")

  return (
    <Field htmlFor={id} label={label} hint={hint} hintId={hintId}>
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
                  "hit-area inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded px-3 text-sm font-medium whitespace-nowrap tabular-nums transition-colors duration-150",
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
        defaultValue={initialFormatted}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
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
