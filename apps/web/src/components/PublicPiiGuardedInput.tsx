"use client"

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type InputHTMLAttributes, type Ref } from "react"

import { mergeAriaDescribedBy } from "@/components/PublicPiiGuardedTextarea"
import { Callout } from "@/components/ui/Callout"
import { detectTextPiiKinds, formatPiiKindLabels } from "@/lib/pii-guard"

export interface PublicPiiGuardedInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Unique DOM id for the inline Decree 13 warning box, merged into `aria-describedby` when active. */
  warningId: string
  /** Plain-Vietnamese description of the public surface (e.g. `"tiêu đề công khai của chiến dịch"`). */
  surfaceLabel?: string
  /**
   * Optional custom plain-Vietnamese Decree 13 warning body for non-public /
   * moderation / internal audit fields where the default public-display copy
   * would contradict the field's visibility.
   */
  warningMessage?: string
  /** Optional ref forwarded to the underlying `<input>` element. */
  ref?: Ref<HTMLInputElement>
}

function toTextValue(value: InputHTMLAttributes<HTMLInputElement>["value"]): string {
  if (typeof value === "string") return value
  if (typeof value === "number") return String(value)
  if (Array.isArray(value)) return value.join("")
  return ""
}

/**
 * Reusable client wrapper around a standard `<input>` that runs Give's
 * browser-local Decree 13/2023 PII detector (`detectTextPiiKinds`) on change
 * and renders an inline non-blocking warning (`role="status"`, `aria-live="polite"`)
 * when phone numbers, bank accounts, CCCD/CMND, or email addresses are detected
 * (Give v94D, DOS/Give#1298).
 *
 * Strictly non-blocking, zero network calls, zero-JS compatible (`<input name="...">`
 * submits natively), suppresses warnings when `disabled` or `readOnly`, never sets
 * `aria-invalid`, never echoes raw user text, and preserves any existing
 * `aria-describedby` tokens.
 */
export function PublicPiiGuardedInput({
  warningId,
  surfaceLabel = "nội dung công khai",
  warningMessage,
  value,
  defaultValue,
  onChange,
  "aria-describedby": ariaDescribedBy,
  ref,
  ...rest
}: PublicPiiGuardedInputProps) {
  const isControlled = value !== undefined
  const isLocked = Boolean(rest.disabled || rest.readOnly)
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() => toTextValue(defaultValue))
  const [inputEl, setInputEl] = useState<HTMLInputElement | null>(null)

  const setInputRef = useCallback(
    (node: HTMLInputElement | null) => {
      setInputEl(node)
      if (node && !isControlled) {
        const domVal = node.value
        setUncontrolledValue((prev) => (prev === domVal ? prev : domVal))
      }
      if (!node) {
        if (typeof ref === "function") {
          ref(null)
        } else if (ref && typeof ref === "object") {
          ref.current = null
        }
        return undefined
      }
      if (typeof ref === "function") {
        const cleanup = ref(node)
        return () => {
          setInputEl(null)
          if (typeof cleanup === "function") {
            cleanup()
          } else {
            ref(null)
          }
        }
      }
      if (ref && typeof ref === "object") {
        ref.current = node
        return () => {
          setInputEl(null)
          ref.current = null
        }
      }
      return undefined
    },
    [isControlled, ref]
  )

  useEffect(() => {
    if (isControlled || !inputEl) return

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const form = inputEl.form
    const handleReset = () => {
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      // Wait for native form.reset() to restore the input's DOM value.
      resetTimer = setTimeout(() => {
        if (!cancelled) {
          setUncontrolledValue(inputEl.value)
        }
      }, 0)
    }

    form?.addEventListener("reset", handleReset)
    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      form?.removeEventListener("reset", handleReset)
    }
  }, [isControlled, rest.form, inputEl])

  const currentText = isControlled ? toTextValue(value) : uncontrolledValue
  const piiKinds = useMemo(() => (isLocked ? [] : detectTextPiiKinds(currentText)), [currentText, isLocked])
  const hasPii = piiKinds.length > 0
  const describedBy = mergeAriaDescribedBy(ariaDescribedBy, hasPii ? warningId : undefined)

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!isControlled) {
      setUncontrolledValue(event.currentTarget.value)
    }
    onChange?.(event)
  }

  return (
    <>
      <input
        ref={setInputRef}
        {...rest}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        aria-describedby={describedBy}
      />
      <div role="status" aria-live="polite" className="print:hidden">
        {hasPii && (
          <Callout
            id={warningId}
            tone="warning"
            title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(piiKinds)}`}
            data-public-pii-warning="true"
            className="mt-2 text-sm"
          >
            <p className="max-w-[68ch]">
              {warningMessage ??
                `Nội dung này sẽ hiển thị ở ${surfaceLabel}. Để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP, hãy xóa SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân trước khi gửi. Bạn vẫn có thể gửi nếu chắc chắn muốn công khai.`}
            </p>
          </Callout>
        )}
      </div>
    </>
  )
}
