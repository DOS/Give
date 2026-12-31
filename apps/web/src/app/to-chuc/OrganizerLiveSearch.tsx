"use client"

import Link from "next/link"
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { Button } from "@/components/ui/Button"
import { CheckBadgeIcon, CloseIcon, SearchIcon } from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import { organizerProfileHref } from "@/lib/organizer-handle"
import {
  formatOrganizerLiveMatchSummary,
  ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS,
  ORGANIZER_SEARCH_MAX_QUERY_LENGTH,
  searchOrganizers,
  type OrganizerSearchItem,
} from "@/lib/organizer-search"
import { cn } from "@/lib/utils"

const LIVE_REGION_DEBOUNCE_MS = 180
const noSubscribe = () => () => {}

export interface OrganizerLiveSearchProps {
  initialQuery?: string
  kind?: "organization" | "individual" | null
  activity?: "all" | "live" | null
  verified?: boolean
  sort?: "transparency" | "raised" | "live" | "campaigns" | null
  items: readonly OrganizerSearchItem[]
  directoryAvailable: boolean
  hasMorePages: boolean
}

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
  return Boolean(document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'))
}

/**
 * Progressive-enhancement live Vietnamese search wrapper for `/to-chuc`
 * (Give v121D, DOS/Give#1615).
 *
 * Invariants:
 * - Wraps the native `GET /to-chuc?q=...` form with hidden filter fields so
 *   search works 100% without JavaScript and Enter always submits the full
 *   server-side query across pagination.
 * - Client-safe imports only (zero server/DB/AI imports, zero cookies, zero
 *   network requests).
 * - Semantic tokens only, `min-h-11 min-w-11` clear control, global `/` focus
 *   shortcut (ignored in editable elements/modals/IME), and IME-safe `Escape`
 *   to close and clear.
 */
export function OrganizerLiveSearch({
  initialQuery = "",
  kind = null,
  activity = null,
  verified = false,
  sort = null,
  items,
  directoryAvailable,
  hasMorePages,
}: OrganizerLiveSearchProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const shortcutHintId = useId()
  const [query, setQuery] = useState(initialQuery)
  const [isOpen, setIsOpen] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [announced, setAnnounced] = useState<{ key: string; text: string }>({ key: "", text: "" })
  const isHydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  )

  const trimmedQuery = query.trim()
  const result = useMemo(
    () =>
      searchOrganizers(items, query, {
        maxSuggestions: ORGANIZER_LIVE_SEARCH_MAX_SUGGESTIONS,
      }),
    [items, query]
  )

  const showDropdown = directoryAvailable && isOpen && result.query.length > 0
  const liveSummary = showDropdown ? formatOrganizerLiveMatchSummary(result.totalCount, items.length, hasMorePages) : ""
  const announceKey = showDropdown ? `${result.query}|${liveSummary}` : ""

  useEffect(() => {
    if (!showDropdown || !liveSummary) return
    const timer = window.setTimeout(() => {
      setAnnounced({ key: announceKey, text: liveSummary })
    }, LIVE_REGION_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [announceKey, liveSummary, showDropdown])

  const announcedText = showDropdown && announced.key === announceKey ? announced.text : ""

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
      input.focus()
    }

    function handlePointerDown(event: PointerEvent) {
      const form = formRef.current
      if (!form) return
      if (event.target instanceof Node && form.contains(event.target)) return
      setIsOpen(false)
      setAnnounced({ key: "", text: "" })
    }

    window.addEventListener("keydown", handleWindowKeyDown)
    document.addEventListener("pointerdown", handlePointerDown)
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown)
      document.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [])

  function handleClear() {
    setQuery("")
    setIsOpen(false)
    setAnnounced({ key: "", text: "" })
    inputRef.current?.focus()
  }

  function handleEscape(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Escape") return
    if (isImeEvent(event.nativeEvent)) return
    if (!isOpen && query.length === 0) return

    event.preventDefault()
    setIsOpen(false)
    setQuery("")
    setAnnounced({ key: "", text: "" })
    inputRef.current?.focus()
  }

  function handleFormBlur(event: React.FocusEvent<HTMLFormElement>) {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
      setIsOpen(false)
      setAnnounced({ key: "", text: "" })
    }
  }

  return (
    <form
      ref={formRef}
      action="/to-chuc"
      method="get"
      className="relative mt-6 max-w-[480px]"
      role="search"
      aria-label="Tìm người tổ chức"
      onKeyDown={handleEscape}
      onBlur={handleFormBlur}
      data-organizer-live-search=""
    >
      {kind && <input type="hidden" name="kind" value={kind} />}
      {activity && activity !== "all" && <input type="hidden" name="activity" value={activity} />}
      {verified && <input type="hidden" name="verified" value="1" />}
      {sort && sort !== "transparency" && <input type="hidden" name="sort" value={sort} />}

      <div className="flex gap-2">
        <label htmlFor="organizer-q" className="sr-only">
          Tìm người tổ chức theo tên hoặc @handle
        </label>
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            ref={inputRef}
            id="organizer-q"
            name="q"
            type="search"
            value={query}
            onChange={(event) => {
              const nextValue = event.target.value
              setQuery(nextValue)
              setIsOpen(directoryAvailable && nextValue.trim().length > 0)
            }}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            placeholder="Tìm theo tên hoặc @handle"
            autoComplete="off"
            spellCheck={false}
            maxLength={ORGANIZER_SEARCH_MAX_QUERY_LENGTH}
            aria-describedby={shortcutHintId}
            className={cn(
              "pl-10",
              isHydrated && "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
              isHydrated && query.length > 0 ? "pr-12" : "sm:pr-11"
            )}
            data-organizer-search-input=""
          />
          <span id={shortcutHintId} className="sr-only">
            Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Enter để tìm trên toàn bộ danh bạ.
          </span>
          {query.length === 0 && !isFocused && (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
              data-organizer-search-shortcut-hint=""
            >
              /
            </kbd>
          )}
          {isHydrated && query.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute inset-y-0 right-0 inline-flex min-h-11 min-w-11 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
              data-organizer-search-clear=""
            >
              <CloseIcon width={18} height={18} />
            </button>
          )}
        </div>
        <Button type="submit" variant="secondary" className="shrink-0">
          Tìm
        </Button>
      </div>

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-organizer-search-live-region="">
        {announcedText}
      </p>

      {showDropdown && (
        <div
          className="absolute right-0 left-0 z-20 mt-2 overflow-hidden rounded-md border border-border bg-raised shadow-card-hover print:hidden"
          data-organizer-search-dropdown=""
        >
          <p
            className="border-b border-border bg-surface px-3 py-2 text-sm text-muted tabular-nums"
            data-organizer-search-summary=""
          >
            {liveSummary}
          </p>

          {result.suggestions.length > 0 && (
            <ul className="divide-y divide-border" aria-label="Gợi ý người tổ chức khớp nhanh">
              {result.suggestions.map((entry) => (
                <li key={entry.handle}>
                  <Link
                    href={organizerProfileHref(entry.handle)}
                    onClick={() => setIsOpen(false)}
                    className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm transition-colors duration-150 hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
                    data-organizer-search-suggestion={entry.handle}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-fg">{entry.displayName}</span>
                        {entry.verificationStatus === "verified" && (
                          <>
                            <CheckBadgeIcon width={16} height={16} className="shrink-0 text-primary" />
                            <span className="sr-only">Đã xác minh</span>
                          </>
                        )}
                      </span>
                      <span className="block truncate text-sm text-muted">
                        @{entry.handle} · {entry.kind === "organization" ? "Tổ chức" : "Cá nhân"}
                      </span>
                    </span>
                    {entry.disbursementsExplainedPercent !== null && (
                      <span
                        className={cn(
                          "shrink-0 text-sm font-semibold tabular-nums",
                          entry.disbursementsExplainedPercent === 100 ? "text-primary" : "text-warning"
                        )}
                      >
                        {entry.disbursementsExplainedPercent}%
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <button
            type="submit"
            className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-border bg-surface px-3 py-2 text-left text-sm link hover:bg-primary-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            data-organizer-search-submit-all=""
          >
            <span className="min-w-0 truncate">
              Tìm toàn bộ danh bạ cho “{trimmedQuery.slice(0, ORGANIZER_SEARCH_MAX_QUERY_LENGTH)}”
            </span>
            <span className="shrink-0 text-sm text-muted">Enter</span>
          </button>
        </div>
      )}
    </form>
  )
}
