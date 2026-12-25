"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type Ref,
  type TextareaHTMLAttributes,
} from "react"

import { Callout } from "@/components/ui/Callout"
import { detectTextPiiKinds, formatPiiKindLabels } from "@/lib/pii-guard"

export interface PublicPiiGuardedTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Unique DOM id for the inline Decree 13 warning box, merged into `aria-describedby` when active. */
  warningId: string
  /** Plain-Vietnamese description of the public surface (e.g. `"lời chúc công khai"`, `"bình luận công khai"`). */
  surfaceLabel?: string
  /**
   * Optional custom plain-Vietnamese Decree 13 warning body for non-public /
   * moderation / internal audit fields where the default public-display copy
   * would contradict the field's visibility.
   */
  warningMessage?: string
  /** Optional ref forwarded to the underlying `<textarea>` element. */
  ref?: Ref<HTMLTextAreaElement>
}

function toTextValue(value: TextareaHTMLAttributes<HTMLTextAreaElement>["value"]): string {
  if (typeof value === "string") return value
  if (typeof value === "number") return String(value)
  if (Array.isArray(value)) return value.join("")
  return ""
}

/**
 * Merges an optional `extraId` into an existing space-separated `aria-describedby`
 * token list without clobbering existing hint/info/error IDs or introducing duplicates.
 */
export function mergeAriaDescribedBy(existing: string | undefined, extraId: string | undefined): string | undefined {
  const tokens = (existing ?? "").split(/\s+/).filter(Boolean)
  if (extraId && !tokens.includes(extraId)) {
    tokens.push(extraId)
  }
  return tokens.length > 0 ? tokens.join(" ") : undefined
}

/**
 * Reusable client wrapper around a standard `<textarea>` that runs Give's
 * browser-local Decree 13/2023 PII detector (`detectTextPiiKinds`) on change
 * and renders an inline non-blocking warning (`role="status"`, `aria-live="polite"`)
 * when phone numbers, bank accounts, CCCD/CMND, or email addresses are detected
 * (Give v90C, DOS/Give#1249).
 *
 * Strictly non-blocking, zero network calls, zero-JS compatible (`<textarea name="...">`
 * submits natively), and preserves any existing `aria-describedby` tokens.
 */
export function PublicPiiGuardedTextarea({
  warningId,
  surfaceLabel = "nội dung công khai",
  warningMessage,
  value,
  defaultValue,
  onChange,
  "aria-describedby": ariaDescribedBy,
  ref,
  ...rest
}: PublicPiiGuardedTextareaProps) {
  const isControlled = value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() => toTextValue(defaultValue))
  const [textareaEl, setTextareaEl] = useState<HTMLTextAreaElement | null>(null)

  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      setTextareaEl(node)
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
          setTextareaEl(null)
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
          setTextareaEl(null)
          ref.current = null
        }
      }
      return undefined
    },
    [isControlled, ref]
  )

  useEffect(() => {
    if (isControlled || !textareaEl) return

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const form = textareaEl.form
    const handleReset = () => {
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      // Wait for native form.reset() to restore the textarea's DOM value.
      resetTimer = setTimeout(() => {
        if (!cancelled) {
          setUncontrolledValue(textareaEl.value)
        }
      }, 0)
    }

    form?.addEventListener("reset", handleReset)
    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      form?.removeEventListener("reset", handleReset)
    }
  }, [isControlled, rest.form, textareaEl])

  const currentText = isControlled ? toTextValue(value) : uncontrolledValue
  const piiKinds = useMemo(() => detectTextPiiKinds(currentText), [currentText])
  const hasPii = piiKinds.length > 0
  const describedBy = mergeAriaDescribedBy(ariaDescribedBy, hasPii ? warningId : undefined)

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    if (!isControlled) {
      setUncontrolledValue(event.currentTarget.value)
    }
    onChange?.(event)
  }

  return (
    <>
      <textarea
        ref={setTextareaRef}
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
