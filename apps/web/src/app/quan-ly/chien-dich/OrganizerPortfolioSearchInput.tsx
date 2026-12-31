"use client"

import clsx from "clsx"
import Link from "next/link"
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { CloseIcon, SearchIcon } from "@/components/ui/icons"

export interface OrganizerPortfolioSearchInputProps {
  id?: string
  initialQuery?: string
  /** Canonical `/quan-ly/chien-dich` URL with `q` cleared while preserving active filters and sort. */
  clearQueryHref: string
  /** Stable key representing active non-`q` filters/sort so stale drafts reset on filter changes. */
  filterKey: string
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
  if (!editableAncestor) return false
  const attr = editableAncestor.getAttribute("contenteditable")
  return attr !== "false"
}

function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector(
      'dialog[open], details[data-dropdown][open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
    )
  )
}

/**
 * Progressive-enhancement search input for `/quan-ly/chien-dich`
 * (Give v126C, DOS/Give#1668), matching `ExploreSearchBar` (v124B) and
 * `StatementSearchBar` (v125C).
 *
 * Invariants:
 * - Lives inside `CampaignFilterBar`'s `<form method="GET" action="/quan-ly/chien-dich" role="search">`
 *   so zero-JS GET search and hidden filter inputs remain intact.
 * - Does not nest a `<search>` landmark inside `<form role="search">`.
 * - Global `/` focus shortcut (ignored in editable elements, open modals,
 *   dropdowns, modifier combos, IME composition, and closed ancestor `<details>`)
 *   and IME-safe `Escape` clear (`isComposing || keyCode === 229` for Safari
 *   WebKit bug 165004).
 * - Hydration-safe clear control: zero dead SSR draft button; applied URL
 *   queries render a zero-JS `<Link>` back to `clearQueryHref`.
 * - Client-safe only: zero cookies, zero localStorage, zero sessionStorage,
 *   zero analytics logging of `q`, semantic tokens only, no U+2014 em-dashes,
 *   and no Safari < 16.4 regex lookbehinds.
 */
export function OrganizerPortfolioSearchInput({
  id = "campaigns-search-q",
  initialQuery = "",
  clearQueryHref,
  filterKey,
  maxLength,
}: OrganizerPortfolioSearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const clearLinkRef = useRef<HTMLAnchorElement>(null)
  const shortcutHintId = useId()
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  const [pendingClear, setPendingClear] = useState(false)
  const [query, setQuery] = useState(initialQuery)
  const [isFocused, setIsFocused] = useState(false)
  const isHydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )

  // Preserve any query typed before hydration before React reconciles the controlled input.
  useLayoutEffect(() => {
    const domValue = inputRef.current?.value
    if (domValue !== undefined && domValue !== initialQuery) {
      setQuery(domValue)
    }
    // Intentionally mount-only: adopt pre-hydration DOM text once on initial client mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (initialQuery !== prevInitialQuery || filterKey !== prevFilterKey) {
    const filterChanged = filterKey !== prevFilterKey
    setPrevInitialQuery(initialQuery)
    setPrevFilterKey(filterKey)
    if (!filterChanged && pendingClear && initialQuery === "") {
      setPendingClear(false)
    } else {
      setPendingClear(false)
      setQuery(initialQuery)
    }
  }

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key !== "/") return
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isImeEvent(event)) return
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return
      if (hasOpenModal()) return

      const input = inputRef.current
      if (!input || input.closest("details:not([open])")) return
      event.preventDefault()
      input.focus()
    }

    const form = inputRef.current?.form
    function handleFormSubmit() {
      setPendingClear(false)
    }

    window.addEventListener("keydown", handleWindowKeyDown)
    form?.addEventListener("submit", handleFormSubmit)
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown)
      form?.removeEventListener("submit", handleFormSubmit)
    }
  }, [])

  function handleClearDraft() {
    setQuery("")
    inputRef.current?.focus()
  }

  function handleEscape(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return
    if (event.defaultPrevented) return
    if (isImeEvent(event.nativeEvent)) return
    if (query.length === 0) return

    event.preventDefault()
    setQuery("")
    if (initialQuery) {
      setPendingClear(true)
      clearLinkRef.current?.click()
    }
    inputRef.current?.focus()
  }

  return (
    <div className="min-w-0 flex-1" onKeyDown={handleEscape}>
      <label htmlFor={id} className="label">
        Tìm theo tên chiến dịch hoặc đường dẫn (slug)
      </label>
      <div className="relative min-w-0">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={id}
          name="q"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          maxLength={maxLength}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Nhập tên chiến dịch hoặc slug…"
          aria-describedby={shortcutHintId}
          className={clsx(
            "field min-h-11 pl-10",
            (isHydrated || initialQuery.length > 0) &&
              "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
            query.length > 0 ? "pr-11" : "sm:pr-11"
          )}
        />
        <span id={shortcutHintId} className="sr-only">
          Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Enter để tìm chiến dịch. Nhấn Escape để xóa từ khóa
          đang nhập.
        </span>
        {query.length === 0 && !isFocused && (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
            data-campaigns-search-shortcut-hint=""
          >
            /
          </kbd>
        )}
        {query.length > 0 &&
          (initialQuery ? (
            <Link
              ref={clearLinkRef}
              href={clearQueryHref}
              onClick={(event) => {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                  setPendingClear(true)
                  setQuery("")
                  inputRef.current?.focus()
                }
              }}
              aria-label="Xóa từ khóa tìm kiếm"
              data-campaigns-search-clear=""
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
                data-campaigns-search-clear=""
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
