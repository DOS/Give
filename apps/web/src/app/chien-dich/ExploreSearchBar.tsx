"use client"

import clsx from "clsx"
import Link from "next/link"
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CloseIcon, SearchIcon } from "@/components/ui/icons"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { TagLink } from "@/components/ui/Tag"

export interface ExploreTopicChip {
  readonly query: string
  readonly label: string
}

export const EXPLORE_SEARCH_TOPIC_CHIPS: readonly ExploreTopicChip[] = [
  { query: "học bổng", label: "Học bổng" },
  { query: "nước sạch", label: "Nước sạch" },
  { query: "y tế", label: "Y tế" },
  { query: "vùng cao", label: "Vùng cao" },
  { query: "sách", label: "Sách" },
  { query: "mái ấm", label: "Mái ấm" },
] as const

export interface ExploreSearchHiddenInput {
  readonly name: string
  readonly value: string
}

export interface ExploreSearchBarProps {
  initialQuery?: string
  hiddenInputs: readonly ExploreSearchHiddenInput[]
  clearHref: string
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

function normalizeTopicQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
}

const CANONICAL_BEFORE_Q = ["type", "category"] as const
const CANONICAL_AFTER_Q = ["status", "sort", "match", "realtime"] as const

/**
 * Builds a canonical `/chien-dich` URL for a curated topic chip while
 * preserving active filters from the GET search form and resetting `page`.
 */
export function buildExploreTopicChipHref(
  hiddenInputs: readonly ExploreSearchHiddenInput[],
  query: string | null
): string {
  const byName = new Map<string, string>()
  for (const input of hiddenInputs) {
    if (input.name === "q" || input.name === "page") continue
    byName.set(input.name, input.value)
  }

  const params = new URLSearchParams()
  for (const name of CANONICAL_BEFORE_Q) {
    const value = byName.get(name)
    if (value !== undefined) params.set(name, value)
  }
  if (query) params.set("q", query)
  for (const name of CANONICAL_AFTER_Q) {
    const value = byName.get(name)
    if (value !== undefined) params.set(name, value)
  }
  for (const [name, value] of byName) {
    if (
      !CANONICAL_BEFORE_Q.includes(name as (typeof CANONICAL_BEFORE_Q)[number]) &&
      !CANONICAL_AFTER_Q.includes(name as (typeof CANONICAL_AFTER_Q)[number])
    ) {
      params.set(name, value)
    }
  }
  const qs = params.toString()
  return qs ? `/chien-dich?${qs}` : "/chien-dich"
}

/**
 * Progressive-enhancement search bar for `/chien-dich` (Give v124B, DOS/Give#1648).
 *
 * Invariants:
 * - Preserves `data-explore-search`, `id="explore-search-q"`,
 *   `data-explore-search-clear`, and hidden filter inputs so zero-JS
 *   `GET /chien-dich` works identically.
 * - Global `/` focus shortcut (ignored in editable elements, open modals,
 *   modifier combos, and IME composition) and IME-safe `Escape` clear
 *   (`isComposing || keyCode === 229` for Safari WebKit bug 165004).
 * - Static curated Vietnamese topic chips linking cleanly via
 *   `/chien-dich?q=...` while preserving active filters.
 * - Zero cookies, zero localStorage, zero analytics logging of `q`,
 *   semantic tokens only, and no Safari < 16.4 regex lookbehinds.
 */
export function ExploreSearchBar({ initialQuery = "", hiddenInputs, clearHref }: ExploreSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const clearLinkRef = useRef<HTMLAnchorElement>(null)
  const shortcutHintId = useId()
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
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

  if (initialQuery !== prevInitialQuery) {
    setPrevInitialQuery(initialQuery)
    if (pendingClear && initialQuery === "") {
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

    window.addEventListener("keydown", handleWindowKeyDown)
    return () => window.removeEventListener("keydown", handleWindowKeyDown)
  }, [])

  function handleClearDraft() {
    setQuery("")
    inputRef.current?.focus()
  }

  function handleEscape(event: React.KeyboardEvent<HTMLFormElement>) {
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

  const normalizedActiveQuery = normalizeTopicQuery(initialQuery)

  return (
    <search data-explore-search aria-label="Tìm kiếm chiến dịch" className="mt-4 sm:mt-5">
      <form
        action="/chien-dich"
        method="get"
        className="flex items-center gap-2"
        onKeyDown={handleEscape}
        onSubmit={() => setPendingClear(false)}
      >
        {hiddenInputs.map((input) => (
          <input key={`${input.name}:${input.value}`} type="hidden" name={input.name} value={input.value} />
        ))}
        <label htmlFor="explore-search-q" className="sr-only">
          Tìm kiếm chiến dịch
        </label>
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="explore-search-q"
            name="q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            placeholder="Tìm theo tên chiến dịch, địa phương, tổ chức"
            className={clsx(
              "field min-h-11 pl-10",
              (isHydrated || initialQuery.length > 0) &&
                "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
              query.length > 0 ? "pr-11" : "sm:pr-11"
            )}
            minLength={2}
            maxLength={80}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={shortcutHintId}
          />
          <span id={shortcutHintId} className="sr-only">
            Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Enter để tìm chiến dịch. Nhấn Escape để xoá từ khoá
            đang nhập.
          </span>
          {query.length === 0 && !isFocused && (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
              data-explore-search-shortcut-hint=""
            >
              /
            </kbd>
          )}
          {query.length > 0 &&
            (initialQuery ? (
              <Link
                ref={clearLinkRef}
                href={clearHref}
                onClick={(event) => {
                  if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                    setPendingClear(true)
                    setQuery("")
                  }
                }}
                aria-label="Xoá từ khoá tìm kiếm"
                data-explore-search-clear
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
                  data-explore-search-clear
                  className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
                >
                  <CloseIcon width={16} height={16} />
                </button>
              )
            ))}
        </div>
        <button
          type="submit"
          className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 px-4 text-sm" })}
        >
          Tìm
        </button>
      </form>

      <nav aria-label="Gợi ý chủ đề tìm kiếm" data-explore-topic-chips className="mt-1.5">
        <ScrollRow as="ul" ringRoom fadeClassName="" className="gap-2 py-2">
          <li aria-hidden="true" className="shrink-0 text-sm whitespace-nowrap text-muted">
            Gợi ý:
          </li>
          {EXPLORE_SEARCH_TOPIC_CHIPS.map((chip) => {
            const active = normalizedActiveQuery.length > 0 && normalizedActiveQuery === normalizeTopicQuery(chip.query)
            const href = active ? clearHref : buildExploreTopicChipHref(hiddenInputs, chip.query)
            return (
              <li key={chip.query} data-explore-topic-chip={chip.query} className="flex shrink-0">
                <TagLink href={href} current={active}>
                  {chip.label}
                </TagLink>
              </li>
            )
          })}
        </ScrollRow>
      </nav>
    </search>
  )
}
