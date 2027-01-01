"use client"

import clsx from "clsx"
import Link from "next/link"
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CloseIcon, SearchIcon } from "@/components/ui/icons"
import { TagLink } from "@/components/ui/Tag"

export type StatementTimeRangeKey = "7d" | "30d" | "ytd"

export interface StatementTimeRangeChip {
  readonly key: StatementTimeRangeKey
  readonly label: string
  readonly from: string
  readonly to: string
  readonly ariaLabel: string
}

export interface StatementSearchFilterState {
  readonly filter: string
  readonly milestone: string | null
  readonly category: string | null
  readonly from: string | null
  readonly to: string | null
  readonly q: string | null
}

export interface StatementSearchBarProps {
  slug: string
  filter: string
  milestone: string | null
  category: string | null
  from: string | null
  to: string | null
  initialQuery?: string
  maxLength: number
  /** Current calendar date (`YYYY-MM-DD`) in Vietnam time (GMT+7), computed on the server to prevent hydration drift. */
  todayGmt7: string
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/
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

function parseYmdParts(ymd: string): { year: number; month: number; day: number } | null {
  const match = YMD_RE.exec(ymd.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  return { year, month, day }
}

function formatYmdUtc(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0")
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function shiftYmdDays(ymd: string, deltaDays: number): string {
  const parts = parseYmdParts(ymd)
  if (!parts) return ymd
  return formatYmdUtc(new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays)))
}

function formatYmdVi(ymd: string): string {
  const match = YMD_RE.exec(ymd)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ymd
}

/**
 * Builds deterministic GMT+7 time-range quick chips (`7 ngày`, `30 ngày`,
 * `Năm nay`) from a validated server-supplied `YYYY-MM-DD` Vietnam date.
 * Never reads `Date.now()` in render so SSR and client hydration always match.
 */
export function buildStatementTimeRangeChips(todayGmt7: string): readonly StatementTimeRangeChip[] {
  const parts = parseYmdParts(todayGmt7)
  if (!parts) return []
  const to = formatYmdUtc(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)))
  const from7d = shiftYmdDays(to, -6)
  const from30d = shiftYmdDays(to, -29)
  const fromYtd = `${String(parts.year).padStart(4, "0")}-01-01`
  const toVi = formatYmdVi(to)
  return [
    {
      key: "7d",
      label: "7 ngày",
      from: from7d,
      to,
      ariaLabel: `7 ngày gần nhất (từ ${formatYmdVi(from7d)} đến ${toVi}, GMT+7)`,
    },
    {
      key: "30d",
      label: "30 ngày",
      from: from30d,
      to,
      ariaLabel: `30 ngày gần nhất (từ ${formatYmdVi(from30d)} đến ${toVi}, GMT+7)`,
    },
    {
      key: "ytd",
      label: "Năm nay",
      from: fromYtd,
      to,
      ariaLabel: `Năm nay (từ ${formatYmdVi(fromYtd)} đến ${toVi}, GMT+7)`,
    },
  ] as const
}

/**
 * Builds a canonical `/chien-dich/[slug]/sao-ke` URL matching `statementHref`
 * param order (`filter`, `milestone`, `category`, `from`, `to`, `q`) and
 * resetting pagination to page 1.
 */
export function buildStatementSearchHref(slug: string, state: StatementSearchFilterState): string {
  const params = new URLSearchParams()
  if (state.filter && state.filter !== "all") params.set("filter", state.filter)
  if (state.milestone) params.set("milestone", state.milestone)
  if (state.category) params.set("category", state.category)
  if (state.from) params.set("from", state.from)
  if (state.to) params.set("to", state.to)
  if (state.q) params.set("q", state.q)
  const qs = params.toString()
  return `/chien-dich/${encodeURIComponent(slug)}/sao-ke${qs ? `?${qs}` : ""}`
}

/**
 * Progressive-enhancement search bar for `/chien-dich/[slug]/sao-ke`
 * (Give v125C, DOS/Give#1659), aligned with `ExploreSearchBar` (v124B) and
 * `OrganizerLiveSearch` (v121D).
 *
 * Invariants:
 * - Lives inside `<form role="search" data-statement-quick-lookup>` so zero-JS
 *   `GET /chien-dich/[slug]/sao-ke` and `gvLookup` ownership checks stay intact.
 * - Global `/` focus shortcut (ignored in editable elements, open modals,
 *   modifier combos, and IME composition) and IME-safe `Escape` clear
 *   (`isComposing || keyCode === 229` for Safari WebKit bug 165004).
 * - Deterministic GMT+7 time-range chips (`7 ngày`, `30 ngày`, `Năm nay`)
 *   preserving active `filter` / `category` / `milestone` / `q` params.
 * - Client-safe only: zero cookies, zero localStorage, zero analytics logging
 *   of `q`, semantic tokens only, no U+2014 em-dashes, and no Safari < 16.4
 *   regex lookbehinds.
 */
export function StatementSearchBar({
  slug,
  filter,
  milestone,
  category,
  from,
  to,
  initialQuery = "",
  maxLength,
  todayGmt7,
}: StatementSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const clearLinkRef = useRef<HTMLAnchorElement>(null)
  const shortcutHintId = useId()
  const filterKey = [filter, milestone ?? "", category ?? "", from ?? "", to ?? ""].join("\0")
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
      if (!input) return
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

  const activeQuery = initialQuery || null
  const clearQueryHref = buildStatementSearchHref(slug, {
    filter,
    milestone,
    category,
    from,
    to,
    q: null,
  })
  const timeRangeChips = buildStatementTimeRangeChips(todayGmt7)
  // Deduplicate active highlighting when `ytd` equals `7d` (Jan 7) or `30d` (Jan 30) GMT+7.
  const activeTimeRangeKey = timeRangeChips.find((chip) => from === chip.from && to === chip.to)?.key ?? null

  return (
    <div className="min-w-0">
      <label htmlFor="statement-q" className="label">
        Tìm khoản ủng hộ của tôi
      </label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch" onKeyDown={handleEscape}>
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="statement-q"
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
            placeholder="Tìm mã ủng hộ GV… hoặc tên của bạn"
            aria-describedby={shortcutHintId}
            className={clsx(
              "field min-h-11 pl-10",
              (isHydrated || initialQuery.length > 0) &&
                "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
              query.length > 0 ? "pr-11" : "sm:pr-11"
            )}
          />
          <span id={shortcutHintId} className="sr-only">
            Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Enter để tìm trong sao kê. Nhấn Escape để xoá từ
            khoá đang nhập.
          </span>
          {query.length === 0 && !isFocused && (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
              data-statement-search-shortcut-hint=""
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
                aria-label="Xoá từ khoá tìm kiếm"
                data-statement-search-clear=""
                className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
              >
                <CloseIcon width={16} height={16} />
              </Link>
            ) : (
              isHydrated && (
                <button
                  type="button"
                  onClick={handleClearDraft}
                  aria-label="Xoá từ khoá tìm kiếm"
                  data-statement-search-clear=""
                  className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
                >
                  <CloseIcon width={16} height={16} />
                </button>
              )
            ))}
        </div>
        <button type="submit" className={buttonClass({ variant: "primary", className: "min-h-11 shrink-0 sm:px-5" })}>
          Tìm kiếm
        </button>
      </div>

      {timeRangeChips.length > 0 && (
        <nav aria-label="Khoảng thời gian nhanh (GMT+7)" data-statement-time-chips="" className="mt-3">
          <ul className="flex flex-wrap items-center gap-x-2 gap-y-4 py-2">
            <li aria-hidden="true" className="shrink-0 text-sm whitespace-nowrap text-muted">
              Thời gian:
            </li>
            {timeRangeChips.map((chip) => {
              const active = chip.key === activeTimeRangeKey
              const href = buildStatementSearchHref(slug, {
                filter,
                milestone,
                category,
                from: active ? null : chip.from,
                to: active ? null : chip.to,
                q: activeQuery,
              })
              return (
                <li key={chip.key} data-statement-time-chip={chip.key} className="flex shrink-0">
                  <TagLink href={href} current={active} aria-label={chip.ariaLabel}>
                    {chip.label}
                  </TagLink>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </div>
  )
}
