"use client"

import clsx from "clsx"
import Link from "next/link"
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { CloseIcon, SearchIcon } from "@/components/ui/icons"

export interface NoticeSearchInputProps {
  initialQuery: string
  /** Canonical `/quan-ly/thong-bao` URL with `q` cleared while preserving active filters. */
  clearQueryHref: string
  maxLength: number
}

const noSubscribe = () => () => {}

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
 * Progressive-enhancement search input for `/quan-ly/thong-bao` (Give v128B, DOS/Give#1689),
 * matching `FollowingSearchEnhancer` (v127D) and `OrganizerPortfolioSearchInput` (v126C).
 *
 * - Renders an uncontrolled `name="q"` input with `defaultValue={initialQuery}`, so the
 *   surrounding zero-JS GET form works intact and text typed before hydration is preserved.
 * - Global `/` opens the collapsed `<details data-notice-filters-disclosure>` and focuses
 *   `#notices-search-q`. Ignored in editable elements, open modals or dropdowns, with
 *   modifiers, when `defaultPrevented`, and during IME composition (`isComposing || keyCode === 229`).
 * - `Escape` clears the field in place and keeps focus (`isComposing || keyCode === 229` covers
 *   Safari WebKit bug 165004). It does not navigate because `NoticeFilterBar` remounts its
 *   `<details>` and `<form>` when `q` changes, which would drop focus.
 * - Hydration-safe clear control: zero dead SSR draft button; applied URL queries render a
 *   zero-JS `<Link>` back to `clearQueryHref` preserving active status, topic, and window filters.
 * - Client-safe only: never stores or logs `q` in cookies, browser storage, or analytics;
 *   semantic tokens only, no U+2014 em-dashes, no Safari < 16.4 lookbehinds.
 */
export function NoticeSearchInput({ initialQuery, clearQueryHref, maxLength }: NoticeSearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const shortcutHintId = useId()
  const [hasText, setHasText] = useState(initialQuery.length > 0)
  const isHydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )

  // Adopt pre-hydration DOM text presence without overwriting the uncontrolled input value.
  useLayoutEffect(() => {
    const domValue = inputRef.current?.value
    if (domValue !== undefined && domValue.length > 0 !== initialQuery.length > 0) {
      setHasText(domValue.length > 0)
    }
    // Intentionally mount-only: sync once on initial client mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      const disclosure = input.closest<HTMLDetailsElement>("details[data-notice-filters-disclosure]")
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
    setHasText(false)
  }

  function handleClearDraft() {
    if (!inputRef.current) return
    inputRef.current.value = ""
    setHasText(false)
    inputRef.current.focus()
  }

  return (
    <div className="min-w-0 flex-1">
      <label htmlFor="notices-search-q" className="label">
        Tìm trong tiêu đề và nội dung
      </label>
      <div className="relative min-w-0">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id="notices-search-q"
          name="q"
          type="search"
          defaultValue={initialQuery}
          onChange={(event) => setHasText(event.currentTarget.value.length > 0)}
          onKeyDown={handleEscape}
          maxLength={maxLength}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Tên chiến dịch, mã ủng hộ (GV…), khảo sát…"
          aria-describedby={shortcutHintId}
          className={clsx(
            "peer field min-h-11 pl-10",
            (isHydrated || initialQuery.length > 0) &&
              "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
            hasText ? "pr-11" : "sm:placeholder-shown:pr-11"
          )}
        />
        <span id={shortcutHintId} className="sr-only">
          Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Escape để xóa từ khóa. Nhấn Enter để tìm.
        </span>
        <kbd
          aria-hidden="true"
          data-notices-search-shortcut-hint=""
          className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:peer-[:placeholder-shown:not(:focus)]:inline-flex"
        >
          /
        </kbd>
        {hasText &&
          (initialQuery.length > 0 ? (
            <Link
              href={clearQueryHref}
              aria-label="Xóa từ khóa tìm kiếm"
              data-notices-search-clear=""
              className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
            >
              <CloseIcon width={16} height={16} />
            </Link>
          ) : (
            isHydrated && (
              <button
                type="button"
                onClick={handleClearDraft}
                aria-label="Xóa từ khóa tìm kiếm"
                data-notices-search-clear=""
                className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
              >
                <CloseIcon width={16} height={16} />
              </button>
            )
          ))}
      </div>
    </div>
  )
}
