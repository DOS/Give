"use client"

import clsx from "clsx"
import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type KeyboardEvent } from "react"

import { Field } from "@/components/ui/Field"
import {
  applyVndInputChange,
  applyVndSeparatorKey,
  formatVndDigits,
  formatVndPresetLabel,
  getValidVndPresets,
  matchVndPreset,
  MAX_VND_AMOUNT,
  sanitizeVndDigits,
  VND_AMOUNT_PRESETS,
} from "@/lib/vnd-amount"

const emptySubscribe = () => () => {}

/**
 * Accessible VND amount input with one-tap preset chips and live Vietnamese
 * thousand-separator formatting (DOS/Give#357).
 *
 * Progressive enhancement:
 * - Before hydration / with JavaScript disabled, the visible `<input>` carries
 *   `name="amount"` directly so native form submission posts what the donor
 *   typed to the server action (`parseVnd`).
 * - Once hydrated, a hidden `<input type="hidden" name="amount">` carries the
 *   exact clean integer VND digit string (e.g. `"200000"`) while the visible
 *   input displays live-formatted `"200.000"` without duplicating the field.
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
    defaultAmount !== undefined && Number.isSafeInteger(defaultAmount) && defaultAmount > 0
      ? sanitizeVndDigits(String(defaultAmount))
      : ""

  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const [rawDigits, setRawDigits] = useState(initialDigits)
  const [caretRevision, setCaretRevision] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCaretRef = useRef<number | null>(null)

  const validPresets = getValidVndPresets({ min: minAmount, max: maxAmount, presets })
  const formattedValue = formatVndDigits(rawDigits)
  const selectedPreset = matchVndPreset(rawDigits, validPresets, { min: minAmount, max: maxAmount })

  useEffect(() => {
    const caret = pendingCaretRef.current
    if (caret === null) return
    pendingCaretRef.current = null
    const input = inputRef.current
    if (input && document.activeElement === input) {
      input.setSelectionRange(caret, caret)
    }
  }, [rawDigits, caretRevision])

  useEffect(() => {
    const form = inputRef.current?.form
    if (!form) return
    const handleReset = () => {
      pendingCaretRef.current = null
      setRawDigits(initialDigits)
    }
    form.addEventListener("reset", handleReset)
    return () => form.removeEventListener("reset", handleReset)
  }, [initialDigits])

  function commitEdit(nextRawDigits: string, nextCaret: number) {
    pendingCaretRef.current = nextCaret
    setRawDigits(nextRawDigits)
    setCaretRevision((tick) => tick + 1)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = applyVndInputChange(formattedValue, event.target.value, event.target.selectionEnd)
    commitEdit(next.rawDigits, next.caret)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Backspace" && event.key !== "Delete") return
    const input = event.currentTarget
    if (input.selectionStart === null || input.selectionEnd === null) return
    const next = applyVndSeparatorKey(formattedValue, event.key, input.selectionStart, input.selectionEnd)
    if (!next) return
    event.preventDefault()
    commitEdit(next.rawDigits, next.caret)
  }

  function handlePresetClick(preset: number) {
    pendingCaretRef.current = null
    setRawDigits(String(preset))
  }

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
                  "hit-area inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded px-3 text-sm whitespace-nowrap tabular-nums transition-colors duration-150",
                  selected
                    ? "bg-primary-soft font-semibold text-primary"
                    : "bg-surface font-medium text-fg hover:bg-border"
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
        aria-describedby={hintId}
        value={formattedValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className="field font-semibold tabular-nums placeholder:font-normal"
      />
      {isHydrated && <input type="hidden" name={name} value={rawDigits} />}
    </Field>
  )
}
