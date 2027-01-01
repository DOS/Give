"use client"

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, SearchIcon } from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import {
  buildGuideSearchIndex,
  countGuidesByAudienceRole,
  formatGuideResultCount,
  GUIDE_AUDIENCE_ROLE_LABELS,
  GUIDE_AUDIENCE_ROLES,
  GUIDE_SEARCH_MAX_QUERY_LENGTH,
  getMatchingPublicGuideIds,
  normalizeGuideSearchQuery,
  type GuideAudienceRole,
} from "@/lib/guides-search"
import { PUBLIC_GUIDES, type PublicGuideId } from "@/lib/public-guides"
import { cn } from "@/lib/utils"

export interface GuideTopicChip {
  readonly query: string
  readonly label: string
}

export const GUIDE_TOPIC_CHIPS: readonly GuideTopicChip[] = [
  { query: "Nghị định 93", label: "Nghị định 93" },
  { query: "Sao kê ngân hàng", label: "Sao kê" },
  { query: "VietQR", label: "VietQR" },
  { query: "CSR", label: "CSR" },
] as const

const GUIDE_ID_SET = new Set<string>(PUBLIC_GUIDES.map((guide) => guide.id))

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
 * Progressive-enhancement client filter for `/huong-dan` (Give v120D, DOS/Give#1603;
 * search-UX parity Give v126D, DOS/Give#1669).
 *
 * Strict invariants:
 * - Zero network requests, zero DB queries, zero cookies, zero `localStorage`.
 * - Wraps the server-rendered grid (`children`) so all 8 `<article data-guide-card>`
 *   guides stay intact in SSR HTML for Googlebot and browsers without JS.
 * - Global `/` focus shortcut (ignored in editable elements, open modals, modifier
 *   combos, and IME composition) and IME-safe `Escape` clear
 *   (`isComposing || keyCode === 229` for Safari WebKit bug 165004).
 * - Uses Give semantic tokens only, zero raw Tailwind palette classes, zero pills,
 *   zero nested `.card .card`, zero U+2014 em-dashes, no Safari < 16.4 lookbehinds,
 *   and strictly `secondary`/`ghost` buttons so the page retains exactly 1 `.btn-primary`.
 */
export function GuidesDirectoryFilter({ children }: { children: ReactNode }) {
  const inputId = useId()
  const shortcutHintId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const gridWrapperRef = useRef<HTMLDivElement>(null)
  const pendingScrollIdRef = useRef<string | null>(null)

  const [query, setQuery] = useState("")
  const [role, setRole] = useState<GuideAudienceRole>("all")
  const [isFocused, setIsFocused] = useState(false)
  const [scrollTick, setScrollTick] = useState(0)

  const indexById = useMemo(() => {
    const map = new Map<PublicGuideId, string>()
    for (const guide of PUBLIC_GUIDES) {
      map.set(guide.id, buildGuideSearchIndex(guide))
    }
    return map
  }, [])

  const roleCounts = useMemo(() => countGuidesByAudienceRole(PUBLIC_GUIDES), [])

  const matchedIds = useMemo(
    () => getMatchingPublicGuideIds(PUBLIC_GUIDES, { query, role }, indexById),
    [query, role, indexById]
  )

  const totalCount = PUBLIC_GUIDES.length
  const matchedCount = matchedIds.size
  const isFiltering = query.trim().length > 0 || role !== "all"
  const normalizedQuery = normalizeGuideSearchQuery(query)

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

  useEffect(() => {
    const wrapper = gridWrapperRef.current
    if (!wrapper) return
    const cards = wrapper.querySelectorAll<HTMLElement>("[data-guide-card]")
    for (const card of cards) {
      const id = card.getAttribute("data-guide-card")
      if (!id) continue
      const visible = !isFiltering || matchedIds.has(id as PublicGuideId)
      if (visible) {
        card.removeAttribute("data-guide-filtered")
        card.removeAttribute("aria-hidden")
        card.removeAttribute("inert")
        card.inert = false
      } else {
        card.setAttribute("data-guide-filtered", "true")
        card.setAttribute("aria-hidden", "true")
        card.setAttribute("inert", "")
        card.inert = true
      }
    }

    const pendingId = pendingScrollIdRef.current
    if (pendingId && !isFiltering && matchedCount > 0) {
      pendingScrollIdRef.current = null
      const target = document.getElementById(pendingId)
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "start" })
      }
    }
  }, [isFiltering, matchedIds, matchedCount, scrollTick])

  useEffect(() => {
    function matchesGuideAnchor(hashId: string): boolean {
      if (!hashId) return false
      return GUIDE_ID_SET.has(hashId) || PUBLIC_GUIDES.some((guide) => hashId.startsWith(`${guide.id}-`))
    }

    function isTargetHidden(hashId: string): boolean {
      const wrapper = gridWrapperRef.current
      if (!wrapper) return false
      if (wrapper.getAttribute("data-guides-empty") === "true") return true
      const el = document.getElementById(hashId)
      const card = el?.closest<HTMLElement>("[data-guide-card]")
      return card?.getAttribute("data-guide-filtered") === "true"
    }

    function revealAndScrollTo(hashId: string) {
      pendingScrollIdRef.current = hashId
      setQuery("")
      setRole("all")
      setScrollTick((tick) => tick + 1)
    }

    function handleHashChange() {
      const hashId = window.location.hash.replace(/^#/, "")
      if (!matchesGuideAnchor(hashId) || !isTargetHidden(hashId)) return
      revealAndScrollTo(hashId)
    }

    function handleAnchorClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target
      if (!(target instanceof Element)) return
      const link = target.closest<HTMLAnchorElement>('a[href^="#"]')
      if (!link) return
      const href = link.getAttribute("href") ?? ""
      const hashId = href.slice(1)
      if (!matchesGuideAnchor(hashId) || !isTargetHidden(hashId)) return

      event.preventDefault()
      if (window.location.hash !== `#${hashId}`) {
        window.history.pushState(null, "", `#${hashId}`)
      }
      revealAndScrollTo(hashId)
    }

    window.addEventListener("hashchange", handleHashChange)
    document.addEventListener("click", handleAnchorClick)
    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      document.removeEventListener("click", handleAnchorClick)
    }
  }, [])

  function handleClearQuery() {
    setQuery("")
    inputRef.current?.focus()
  }

  function handleResetAll() {
    setQuery("")
    setRole("all")
    inputRef.current?.focus()
  }

  function handleToggleTopic(chipQuery: string, active: boolean) {
    if (active) {
      setQuery("")
    } else {
      setRole("all")
      setQuery(chipQuery)
    }
  }

  return (
    <div className="mt-6 min-w-0" data-guides-filter-root>
      <div className="space-y-4 print:hidden" data-guides-filter-controls>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="search" aria-label="Tìm kiếm hướng dẫn" className="block w-full min-w-0 sm:max-w-lg">
            <label htmlFor={inputId} className="label">
              Tìm nhanh hướng dẫn
            </label>
            <div className="relative">
              <SearchIcon
                width={18}
                height={18}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              />
              <Input
                ref={inputRef}
                id={inputId}
                type="search"
                value={query}
                maxLength={GUIDE_SEARCH_MAX_QUERY_LENGTH}
                autoComplete="off"
                spellCheck={false}
                placeholder="Ví dụ: Nghị định 93, sao kê, VietQR, CSR…"
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Escape" &&
                    !event.defaultPrevented &&
                    !isImeEvent(event.nativeEvent) &&
                    query.length > 0
                  ) {
                    event.preventDefault()
                    setQuery("")
                  }
                }}
                aria-describedby={shortcutHintId}
                className={cn(
                  "pl-10 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
                  query.length > 0 ? "pr-12" : "sm:pr-11"
                )}
                data-guides-search-input
              />
              <span id={shortcutHintId} className="sr-only">
                Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Escape để xóa từ khóa đang nhập.
              </span>
              {query.length === 0 && !isFocused && (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
                  data-guides-search-shortcut-hint=""
                >
                  /
                </kbd>
              )}
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearQuery}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute inset-y-0 right-0 inline-flex size-11 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
                  data-guides-search-clear
                >
                  <CloseIcon width={18} height={18} />
                </button>
              )}
            </div>
          </div>

          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="shrink-0 text-sm text-muted tabular-nums sm:pb-3"
            data-guides-result-count
          >
            {formatGuideResultCount(matchedCount, totalCount)}
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-2.5"
          role="group"
          aria-label="Lọc hướng dẫn theo đối tượng"
        >
          {GUIDE_AUDIENCE_ROLES.map((roleKey) => {
            const active = role === roleKey
            return (
              <button
                key={roleKey}
                type="button"
                aria-pressed={active}
                onClick={() => setRole(roleKey)}
                data-guide-role-chip={roleKey}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded border px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-surface text-fg hover:border-primary hover:bg-primary-soft hover:text-primary"
                )}
              >
                <span>{GUIDE_AUDIENCE_ROLE_LABELS[roleKey]}</span>
                <span className={cn("tabular-nums", active ? "text-primary" : "text-muted")}>
                  ({roleCounts[roleKey]})
                </span>
              </button>
            )
          })}

          {isFiltering && (
            <button
              type="button"
              onClick={handleResetAll}
              data-guides-filter-reset-inline
              className="inline-flex min-h-11 items-center px-2 text-sm link"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-2.5"
          role="group"
          aria-label="Lọc nhanh theo chủ đề"
          data-guides-topic-chips
        >
          <span aria-hidden="true" className="shrink-0 text-sm whitespace-nowrap text-muted">
            Chủ đề:
          </span>
          {GUIDE_TOPIC_CHIPS.map((chip) => {
            const active = normalizedQuery.length > 0 && normalizedQuery === normalizeGuideSearchQuery(chip.query)
            return (
              <button
                key={chip.query}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleTopic(chip.query, active)}
                data-guide-topic-chip={chip.query}
                className={cn(
                  "inline-flex min-h-11 items-center rounded border px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-surface text-fg hover:border-primary hover:bg-primary-soft hover:text-primary"
                )}
              >
                {chip.label}
              </button>
            )
          })}
        </div>
      </div>

      {matchedCount === 0 && (
        <div className="mt-6 rounded-md bg-surface print:hidden" data-guides-empty-state>
          <EmptyState
            title="Không tìm thấy hướng dẫn phù hợp"
            icon={<SearchIcon width={40} height={40} />}
            action={
              <Button type="button" variant="secondary" onClick={handleResetAll} data-guides-empty-reset>
                Xem tất cả {totalCount} hướng dẫn
              </Button>
            }
          >
            Thử từ khóa ngắn hơn không dấu hoặc chọn lại nhóm đối tượng khác.
          </EmptyState>
        </div>
      )}

      <div
        ref={gridWrapperRef}
        inert={matchedCount === 0}
        data-guides-empty={matchedCount === 0 ? "true" : undefined}
        className={cn(
          'mt-6 not-print:[&_[data-guide-card][data-guide-filtered="true"]]:hidden',
          matchedCount === 0 && "not-print:hidden"
        )}
        data-guides-grid-wrapper
      >
        {children}
      </div>
    </div>
  )
}
