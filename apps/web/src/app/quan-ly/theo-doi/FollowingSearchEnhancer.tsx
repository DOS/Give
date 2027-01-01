"use client"

import { useEffect, useId, useRef } from "react"

export interface FollowingSearchEnhancerProps {
  initialQuery: string
  maxLength: number
}

function isImeEvent(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest("input, textarea, select")) return true
  const editableAncestor = target.closest("[contenteditable]")
  return editableAncestor !== null && editableAncestor.getAttribute("contenteditable") !== "false"
}

function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector(
      'dialog[open], details[data-dropdown][open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
    )
  )
}

/**
 * Search field of `/quan-ly/theo-doi` (Give v127D, DOS/Give#1679), on par with
 * `ExploreSearchBar` (v124B), `StatementSearchBar` (v125C) and
 * `OrganizerPortfolioSearchInput` (v126C).
 *
 * - Renders a plain uncontrolled `name="q"` input, so the surrounding GET form
 *   works without JavaScript and text typed before hydration is kept.
 * - `/` opens the collapsed filter `<details>` and focuses the field. It is
 *   ignored in editable elements, open modals or dropdowns, with modifiers and
 *   during IME composition.
 * - `Escape` empties the field and keeps focus (`isComposing || keyCode === 229`
 *   covers Safari, WebKit bug 165004). It does not navigate: `FollowingFilterBar`
 *   remounts its form and `<details>` when `q` changes, which would drop focus.
 *   Enter then submits the empty query.
 * - The query is never stored or logged.
 */
export function FollowingSearchEnhancer({ initialQuery, maxLength }: FollowingSearchEnhancerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const shortcutHintId = useId()

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key !== "/") return
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isImeEvent(event)) return
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return
      if (hasOpenModal()) return

      const input = inputRef.current
      if (!input) return
      event.preventDefault()
      const disclosure = input.closest<HTMLDetailsElement>("details[data-following-filters-disclosure]")
      if (disclosure) disclosure.open = true
      input.focus()
    }

    window.addEventListener("keydown", handleWindowKeyDown)
    return () => window.removeEventListener("keydown", handleWindowKeyDown)
  }, [])

  function handleEscape(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape" || event.defaultPrevented) return
    if (isImeEvent(event.nativeEvent)) return
    if (event.currentTarget.value.length === 0) return

    event.preventDefault()
    event.currentTarget.value = ""
  }

  return (
    <div className="min-w-0 flex-1">
      <label htmlFor="following-search-q" className="label">
        Tìm kiếm chiến dịch và người tổ chức
      </label>
      <div className="relative min-w-0">
        <input
          ref={inputRef}
          id="following-search-q"
          name="q"
          type="search"
          defaultValue={initialQuery}
          onKeyDown={handleEscape}
          maxLength={maxLength}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Tên chiến dịch, người tổ chức hoặc @handle…"
          aria-describedby={shortcutHintId}
          className="peer field min-h-11 sm:placeholder-shown:pr-11"
        />
        <span id={shortcutHintId} className="sr-only">
          Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Escape để xóa từ khóa. Nhấn Enter để tìm.
        </span>
        <kbd
          aria-hidden="true"
          data-following-search-shortcut-hint=""
          className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:peer-[:placeholder-shown:not(:focus)]:inline-flex"
        >
          /
        </kbd>
      </div>
    </div>
  )
}
