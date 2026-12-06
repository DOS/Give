"use client"

import clsx from "clsx"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import { Markdown } from "@/components/Markdown"

type EditorTab = "write" | "preview"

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
}: MarkdownEditorFieldProps) {
  const [mode, setMode] = useState<EditorTab>("write")
  const [previewText, setPreviewText] = useState(defaultValue)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const writePanelRef = useRef<HTMLDivElement>(null)
  const writeTabRef = useRef<HTMLButtonElement>(null)
  const previewTabRef = useRef<HTMLButtonElement>(null)

  const writeTabId = `${id}_tab_write`
  const previewTabId = `${id}_tab_preview`
  const writePanelId = `${id}_panel_write`
  const previewPanelId = `${id}_panel_preview`

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    // Pick up any text typed before hydration.
    if (textarea.value !== previewText) {
      setPreviewText(textarea.value)
    }

    const form = textarea.form
    if (!form) return
    const handleReset = () => {
      // `reset` fires just before controls revert to defaultValue.
      setPreviewText(textarea.defaultValue)
      setMode("write")
    }
    form.addEventListener("reset", handleReset)
    return () => {
      form.removeEventListener("reset", handleReset)
    }
    // Only bind once per mounted textarea/form; previewText is read only on initial sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectWrite = () => {
    setMode("write")
  }

  const selectPreview = () => {
    if (textareaRef.current) {
      setPreviewText(textareaRef.current.value)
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

  const showTabs = !disabled

  return (
    <div>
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
                "relative -mx-1 inline-flex h-11 cursor-pointer items-center px-1 pb-0.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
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
                "relative -mx-1 inline-flex h-11 cursor-pointer items-center px-1 pb-0.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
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
          className={clsx("field scroll-mt-24", textareaClassName)}
          rows={rows}
          required={required}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-describedby={hintId}
          defaultValue={defaultValue}
          disabled={disabled}
          onChange={(event) => setPreviewText(event.target.value)}
          onInvalid={() => {
            if (mode === "preview") {
              if (writePanelRef.current) writePanelRef.current.hidden = false
              setMode("write")
              requestAnimationFrame(() => textareaRef.current?.focus())
            }
          }}
        />
      </div>

      {showTabs && (
        <div
          id={previewPanelId}
          role="tabpanel"
          aria-labelledby={previewTabId}
          hidden={mode !== "preview"}
          className={clsx("rounded border border-border bg-surface p-4", rows >= 10 ? "min-h-64" : "min-h-36")}
        >
          {previewText.trim() ? (
            <div className="max-w-[68ch] break-words">
              <Markdown>{previewText}</Markdown>
            </div>
          ) : (
            <p className="text-sm text-muted">Chưa có nội dung để xem trước.</p>
          )}
        </div>
      )}

      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
    </div>
  )
}
