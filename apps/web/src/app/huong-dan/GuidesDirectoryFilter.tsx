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
  type GuideAudienceRole,
} from "@/lib/guides-search"
import { PUBLIC_GUIDES, type PublicGuideId } from "@/lib/public-guides"
import { cn } from "@/lib/utils"

const GUIDE_ID_SET = new Set<string>(PUBLIC_GUIDES.map((guide) => guide.id))

/**
 * Progressive-enhancement client filter for `/huong-dan` (Give v120D, DOS/Give#1603).
 *
 * Strict invariants:
 * - Zero network requests, zero DB queries, zero cookies, zero `localStorage`.
 * - Wraps the server-rendered grid (`children`) so all 8 `<article data-guide-card>`
 *   guides stay intact in SSR HTML for Googlebot and browsers without JS.
 * - Uses Give semantic tokens only, zero raw Tailwind palette classes, zero pills,
 *   zero nested `.card .card`, and strictly `secondary`/`ghost` buttons so the page
 *   retains exactly 1 `.btn-primary`.
 */
export function GuidesDirectoryFilter({ children }: { children: ReactNode }) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const gridWrapperRef = useRef<HTMLDivElement>(null)

  const [query, setQuery] = useState("")
  const [role, setRole] = useState<GuideAudienceRole>("all")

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

  useEffect(() => {
    const wrapper = gridWrapperRef.current
    if (!wrapper) return
    const cards = wrapper.querySelectorAll<HTMLElement>("[data-guide-card]")
    for (const card of cards) {
      const id = card.getAttribute("data-guide-card")
      if (!id) continue
      const visible = !isFiltering || matchedIds.has(id as PublicGuideId)
      card.hidden = !visible
    }
  }, [isFiltering, matchedIds])

  useEffect(() => {
    function handleHashChange() {
      const hashId = window.location.hash.replace(/^#/, "")
      if (!hashId) return
      const matchesGuide = GUIDE_ID_SET.has(hashId) || PUBLIC_GUIDES.some((guide) => hashId.startsWith(`${guide.id}-`))
      if (!matchesGuide) return
      setQuery("")
      setRole("all")
    }
    window.addEventListener("hashchange", handleHashChange)
    return () => window.removeEventListener("hashchange", handleHashChange)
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
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query.length > 0) {
                    event.preventDefault()
                    setQuery("")
                  }
                }}
                className={cn(
                  "pl-10 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
                  query.length > 0 && "pr-12"
                )}
                data-guides-search-input
              />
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
            className="shrink-0 text-sm text-muted tabular-nums sm:pb-2.5"
            data-guides-result-count
          >
            {formatGuideResultCount(matchedCount, totalCount)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc hướng dẫn theo đối tượng">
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
                  "inline-flex min-h-11 items-center gap-1.5 rounded border px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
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
      </div>

      {matchedCount === 0 && (
        <div className="mt-6 rounded-md bg-surface" data-guides-empty-state>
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
        hidden={matchedCount === 0}
        className="mt-6 [&_[data-guide-card][hidden]]:hidden"
        data-guides-grid-wrapper
      >
        {children}
      </div>
    </div>
  )
}
