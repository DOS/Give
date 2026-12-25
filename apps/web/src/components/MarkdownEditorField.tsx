"use client"

import clsx from "clsx"
import dynamic from "next/dynamic"
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"

import {
  detectTextPiiKinds,
  formatPiiKindLabels,
} from "@/app/quan-ly/chien-dich/[id]/giai-ngan/DisbursementExplainAssist"
import { Callout } from "@/components/ui/Callout"

const LazyMarkdown = dynamic(() => import("@/components/Markdown").then((mod) => mod.Markdown), {
  ssr: false,
  loading: () => (
    <p data-markdown-loading className="text-sm text-muted">
      Đang tải bản xem trước…
    </p>
  ),
})

type EditorTab = "write" | "preview"

/** Debounce interval (ms) for browser-local PII scanning on long Markdown inputs (up to 50,000 chars). */
export const MARKDOWN_PII_DEBOUNCE_MS = 200

export interface MarkdownPiiGuardOptions {
  /** Unique DOM id for the inline Decree 13 warning box, merged into `aria-describedby` when active. */
  warningId: string
  /** Plain-Vietnamese description of the public surface (e.g. `"câu chuyện công khai của chiến dịch"`). */
  surfaceLabel?: string
}

function mergeDescribedByTokens(existing: string | undefined, extraId: string | undefined): string | undefined {
  const tokens = (existing ?? "").split(/\s+/).filter(Boolean)
  if (extraId && !tokens.includes(extraId)) {
    tokens.push(extraId)
  }
  return tokens.length > 0 ? tokens.join(" ") : undefined
}

export interface MarkdownEditorFieldProps {
  id: string
  name: string
  label: string
  defaultValue?: string
  rows?: number
  required?: boolean
  maxLength?: number
  placeholder?: string
  hintId?: string
  hint?: string
  /** Extra classes merged onto the `<textarea>` (e.g. `font-mono leading-relaxed` for story). */
  textareaClassName?: string
  /** When true (locked campaign status), omits interactive preview tabs and keeps the textarea read-only/disabled. */
  disabled?: boolean
  /**
   * Opt-in browser-local Decree 13/2023 PII guard (strictly advisory, debounced for long text).
   * Enable ONLY on surfaces without an existing dedicated PII guard (e.g. campaign `story`,
   * NOT `UpdateFields` which already renders `UpdateQuickAssist`).
   */
  piiGuard?: MarkdownPiiGuardOptions
}

/**
 * Progressive-enhancement Markdown editor with accessible Write / Preview tabs
 * (DOS/Give#360).
 *
 * - Renders an uncontrolled `<textarea>` that stays mounted in the DOM (hidden
 *   on the Preview tab rather than unmounted), so zero-JS form submission,
 *   pre-hydration typing, direct DOM edits, `maxLength`, `required`, and
 *   `form.reset()` all work seamlessly.
 * - Preview uses Give's exact `<Markdown>` renderer (no raw HTML, unsafe link
 *   protocols stripped, images excluded) so organizers see identical output to
 *   public campaign pages.
 */
export function MarkdownEditorField({
  id,
  name,
  label,
  defaultValue = "",
  rows = 6,
  required,
  maxLength,
  placeholder,
  hintId,
  hint,
  textareaClassName,
  disabled = false,
  piiGuard,
}: MarkdownEditorFieldProps) {
  const piiGuardEnabled = Boolean(piiGuard) && !disabled
  const piiWarningId = piiGuard?.warningId
  const piiSurfaceLabel = piiGuard?.surfaceLabel ?? "nội dung công khai"

  const [mode, setMode] = useState<EditorTab>("write")
  const [previewText, setPreviewText] = useState("")
  const [scannedText, setScannedText] = useState<string>(() => (piiGuardEnabled ? defaultValue : ""))
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const writePanelRef = useRef<HTMLDivElement>(null)
  const writeTabRef = useRef<HTMLButtonElement>(null)
  const previewTabRef = useRef<HTMLButtonElement>(null)
  const piiDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const writeTabId = `${id}_tab_write`
  const previewTabId = `${id}_tab_preview`
  const writePanelId = `${id}_panel_write`
  const previewPanelId = `${id}_panel_preview`
  const showTabs = !disabled

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    const form = textarea.form
    if (!form) return
    const handleReset = () => {
      // `reset` fires just before controls revert to defaultValue.
      setPreviewText("")
      setMode("write")
    }
    form.addEventListener("reset", handleReset)
    return () => {
      form.removeEventListener("reset", handleReset)
    }
  }, [])

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || !showTabs || mode !== "preview") return
    const handleSync = () => {
      setPreviewText(textarea.value)
    }
    textarea.addEventListener("input", handleSync)
    textarea.addEventListener("change", handleSync)
    return () => {
      textarea.removeEventListener("input", handleSync)
      textarea.removeEventListener("change", handleSync)
    }
  }, [mode, showTabs])

  useEffect(() => {
    if (!showTabs) return
    const hashTarget = `#${id}`

    const revealWriteForAnchor = (scrollToTextarea: boolean) => {
      if (!writePanelRef.current?.hidden) return
      writePanelRef.current.hidden = false
      setMode("write")
      requestAnimationFrame(() => {
        if (scrollToTextarea) {
          textareaRef.current?.scrollIntoView?.({ block: "start" })
        }
        textareaRef.current?.focus()
      })
    }

    const handleHashChange = () => {
      if (window.location.hash === hashTarget) {
        revealWriteForAnchor(true)
      }
    }

    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest("a[href]")
      if (anchor?.getAttribute("href") === hashTarget) {
        // Unhide synchronously before the browser performs anchor scroll; also
        // scroll + focus explicitly when location.hash is already `#${id}`.
        revealWriteForAnchor(window.location.hash === hashTarget)
      }
    }

    window.addEventListener("hashchange", handleHashChange)
    document.addEventListener("click", handleDocumentClick)
    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      document.removeEventListener("click", handleDocumentClick)
    }
  }, [id, showTabs])

  useEffect(() => {
    if (!piiGuardEnabled) return
    const textarea = textareaRef.current
    if (!textarea) return

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const clearPendingDebounce = () => {
      if (piiDebounceTimerRef.current !== null) {
        clearTimeout(piiDebounceTimerRef.current)
        piiDebounceTimerRef.current = null
      }
    }

    const syncNow = () => {
      clearPendingDebounce()
      if (cancelled || !textareaRef.current) return
      const next = textareaRef.current.value
      setScannedText((prev) => (prev === next ? prev : next))
    }

    const scheduleScan = () => {
      clearPendingDebounce()
      piiDebounceTimerRef.current = setTimeout(() => {
        piiDebounceTimerRef.current = null
        if (!cancelled && textareaRef.current) {
          const next = textareaRef.current.value
          setScannedText((prev) => (prev === next ? prev : next))
        }
      }, MARKDOWN_PII_DEBOUNCE_MS)
    }

    // Catch pre-hydration typing or autofill values that differ from defaultValue.
    queueMicrotask(() => {
      if (!cancelled && textareaRef.current) {
        const domVal = textareaRef.current.value
        setScannedText((prev) => (prev === domVal ? prev : domVal))
      }
    })

    const form = textarea.form
    const handleReset = () => {
      clearPendingDebounce()
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      // Wait for native form.reset() to restore the textarea's DOM value.
      resetTimer = setTimeout(() => {
        if (!cancelled && textareaRef.current) {
          const next = textareaRef.current.value
          setScannedText((prev) => (prev === next ? prev : next))
        }
      }, 0)
    }

    textarea.addEventListener("input", scheduleScan)
    textarea.addEventListener("change", scheduleScan)
    textarea.addEventListener("blur", syncNow)
    form?.addEventListener("reset", handleReset)

    return () => {
      cancelled = true
      clearPendingDebounce()
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      textarea.removeEventListener("input", scheduleScan)
      textarea.removeEventListener("change", scheduleScan)
      textarea.removeEventListener("blur", syncNow)
      form?.removeEventListener("reset", handleReset)
    }
  }, [piiGuardEnabled])

  const piiKinds = useMemo(
    () => (piiGuardEnabled ? detectTextPiiKinds(scannedText) : []),
    [piiGuardEnabled, scannedText]
  )
  const hasPii = piiGuardEnabled && piiKinds.length > 0
  const describedBy = mergeDescribedByTokens(hintId, hasPii ? piiWarningId : undefined)

  const selectWrite = () => {
    setMode("write")
  }

  const selectPreview = () => {
    if (textareaRef.current) {
      const currentVal = textareaRef.current.value
      setPreviewText(currentVal)
      if (piiGuardEnabled) {
        if (piiDebounceTimerRef.current !== null) {
          clearTimeout(piiDebounceTimerRef.current)
          piiDebounceTimerRef.current = null
        }
        setScannedText((prev) => (prev === currentVal ? prev : currentVal))
      }
    }
    setMode("preview")
  }

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault()
      if (mode === "write") {
        selectPreview()
        previewTabRef.current?.focus()
      } else {
        selectWrite()
        writeTabRef.current?.focus()
      }
      return
    }
    if (event.key === "Home") {
      event.preventDefault()
      selectWrite()
      writeTabRef.current?.focus()
      return
    }
    if (event.key === "End") {
      event.preventDefault()
      selectPreview()
      previewTabRef.current?.focus()
    }
  }

  return (
    <div className="min-w-0">
      {showTabs ? (
        <div className="mb-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-border">
          <label
            htmlFor={id}
            onClick={() => {
              if (mode === "preview") {
                if (writePanelRef.current) writePanelRef.current.hidden = false
                setMode("write")
                requestAnimationFrame(() => textareaRef.current?.focus())
              }
            }}
            className="pb-2 text-sm font-medium text-fg"
          >
            {label}
          </label>
          <div
            role="tablist"
            aria-label={`Chế độ soạn thảo ${label.toLowerCase()}`}
            className="-mb-px flex items-center gap-6"
          >
            <button
              ref={writeTabRef}
              id={writeTabId}
              type="button"
              role="tab"
              aria-selected={mode === "write"}
              aria-controls={writePanelId}
              tabIndex={mode === "write" ? 0 : -1}
              onClick={selectWrite}
              onKeyDown={handleTabKeyDown}
              className={clsx(
                "relative -mx-1 inline-flex h-11 min-w-11 cursor-pointer items-center justify-center px-1 pb-0.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
                "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:transition-colors after:duration-150",
                mode === "write" ? "text-fg after:bg-primary" : "text-muted hover:text-fg hover:after:bg-border"
              )}
            >
              Viết
            </button>
            <button
              ref={previewTabRef}
              id={previewTabId}
              type="button"
              role="tab"
              aria-selected={mode === "preview"}
              aria-controls={previewPanelId}
              tabIndex={mode === "preview" ? 0 : -1}
              onClick={selectPreview}
              onKeyDown={handleTabKeyDown}
              className={clsx(
                "relative -mx-1 inline-flex h-11 min-w-11 cursor-pointer items-center justify-center px-1 pb-0.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
                "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:transition-colors after:duration-150",
                mode === "preview" ? "text-fg after:bg-primary" : "text-muted hover:text-fg hover:after:bg-border"
              )}
            >
              Xem trước
            </button>
          </div>
        </div>
      ) : (
        <label htmlFor={id} className="label">
          {label}
        </label>
      )}

      <div
        ref={writePanelRef}
        id={showTabs ? writePanelId : undefined}
        role={showTabs ? "tabpanel" : undefined}
        aria-labelledby={showTabs ? writeTabId : undefined}
        hidden={showTabs && mode === "preview"}
      >
        <textarea
          ref={textareaRef}
          id={id}
          name={name}
          className={clsx("field scroll-mt-32", textareaClassName)}
          rows={rows}
          required={required}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-describedby={describedBy}
          defaultValue={defaultValue}
          disabled={disabled}
          onInvalid={() => {
            if (mode === "preview") {
              if (writePanelRef.current) writePanelRef.current.hidden = false
              setMode("write")
              const textarea = textareaRef.current
              const firstInvalid = textarea?.form
                ? Array.from(textarea.form.elements).find(
                    (el): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
                      "validity" in el &&
                      "willValidate" in el &&
                      Boolean((el as HTMLInputElement).willValidate) &&
                      !(el as HTMLInputElement).validity.valid
                  )
                : null
              if (textarea && (!firstInvalid || firstInvalid === textarea)) {
                requestAnimationFrame(() => textarea.focus())
              }
            }
          }}
        />
      </div>

      {showTabs && (
        <div
          id={previewPanelId}
          role="tabpanel"
          aria-labelledby={previewTabId}
          tabIndex={0}
          hidden={mode !== "preview"}
          className={clsx(
            "min-w-0 rounded border border-border bg-surface p-4 focus-visible:-outline-offset-2",
            rows >= 10 ? "min-h-64" : "min-h-36"
          )}
        >
          {mode === "preview" ? (
            previewText.trim() ? (
              <div className="max-w-[68ch] break-words [&_pre]:overflow-x-auto">
                <LazyMarkdown>{previewText}</LazyMarkdown>
              </div>
            ) : (
              <p className="text-sm text-muted">Chưa có nội dung để xem trước.</p>
            )
          ) : null}
        </div>
      )}

      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}

      {piiGuardEnabled && (
        <div role="status" aria-live="polite">
          {hasPii && (
            <Callout
              id={piiWarningId}
              tone="warning"
              title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(piiKinds)}`}
              data-public-pii-warning="true"
              className="mt-2 text-sm"
            >
              <p className="max-w-[68ch]">
                Nội dung này sẽ hiển thị ở {piiSurfaceLabel}. Để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP, hãy
                xóa SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân trước khi lưu. Bạn vẫn có thể lưu nếu chắc chắn muốn
                công khai.
              </p>
            </Callout>
          )}
        </div>
      )}
    </div>
  )
}
