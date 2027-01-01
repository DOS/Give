"use client"

import clsx from "clsx"
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { buttonClass } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, SearchIcon } from "@/components/ui/icons"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { normalizeVietnameseSearch } from "@/lib/demo-campaign-shared"
import { hasOpenModal, isEditableElement, isImeEvent } from "@/lib/keyboard-shortcuts"

/** Fewer public campaigns than this fit on one screen, so the page shows no search or filters. */
export const ORGANIZER_CAMPAIGNS_FILTER_MIN = 3

export type OrganizerCampaignsSectionStatus = "live" | "prelaunch" | "past"

export interface OrganizerCampaignsSection {
  status: OrganizerCampaignsSectionStatus
  /** The id of the section's H2. */
  id: string
  heading: string
  /** `card` is the server-rendered CampaignCard; this component only decides whether to show it. */
  items: readonly { id: string; title: string; card: ReactNode }[]
}

/**
 * The campaign sections of `/u/[handle]`, with an instant search by name and
 * status filters once the organizer has enough campaigns (DOS/Give#1651).
 *
 * The cards arrive as server-rendered slots and the first render always shows
 * all of them, so search engines and visitors without JavaScript get the full
 * list; the controls, which need JavaScript, are hidden from the latter
 * (`noscript:hidden`). Nothing is stored, sent or put in the URL.
 */
export function OrganizerCampaignsFilter({ sections }: { sections: readonly OrganizerCampaignsSection[] }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const shortcutHintId = useId()
  const [query, setQuery] = useState("")
  const [isFocused, setIsFocused] = useState(false)
  const [status, setStatus] = useState<OrganizerCampaignsSectionStatus | "all">("all")

  // Keep what the visitor typed before hydration: React would reset the field to "".
  useLayoutEffect(() => {
    const typed = inputRef.current?.value
    if (typed) setQuery(typed)
  }, [])

  const filled = sections.filter((section) => section.items.length > 0)
  const total = filled.reduce((sum, section) => sum + section.items.length, 0)
  const showControls = total >= ORGANIZER_CAMPAIGNS_FILTER_MIN

  useEffect(() => {
    if (!showControls) return
    function handleWindowKeyDown(event: globalThis.KeyboardEvent) {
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

    window.addEventListener("keydown", handleWindowKeyDown)
    return () => window.removeEventListener("keydown", handleWindowKeyDown)
  }, [showControls])

  const needle = normalizeVietnameseSearch(query)
  // A refresh can empty the selected section, which also removes its filter button.
  const activeStatus = filled.some((section) => section.status === status) ? status : "all"
  const filtering = showControls && (needle !== "" || activeStatus !== "all")
  const visible = filtering
    ? filled
        .filter((section) => activeStatus === "all" || section.status === activeStatus)
        .map((section) => ({
          ...section,
          items: section.items.filter((item) => normalizeVietnameseSearch(item.title).includes(needle)),
        }))
        .filter((section) => section.items.length > 0)
    : filled
  const shown = visible.reduce((sum, section) => sum + section.items.length, 0)

  function clearQuery() {
    setQuery("")
    inputRef.current?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // A key that ends an input-method composition is not ours; Safari reports it as keyCode 229.
    if (isImeEvent(event.nativeEvent)) return
    // Results are already filtered: the phone keyboard's search key only has to uncover them.
    if (event.key === "Enter") event.currentTarget.blur()
    if (event.key !== "Escape" || query === "") return
    event.preventDefault()
    setQuery("")
  }

  return (
    <div data-organizer-campaigns className="mt-8 space-y-12 sm:mt-12 lg:space-y-16">
      {showControls && (
        <search
          data-organizer-campaigns-filter
          aria-label="Tìm và lọc chiến dịch của người tổ chức"
          className={clsx("block print:hidden noscript:hidden", filled.length > 1 ? "mb-6" : "mb-8")}
        >
          <label htmlFor={inputId} className="sr-only">
            Tìm chiến dịch theo tên
          </label>
          <div className="relative sm:max-w-[480px]">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              id={inputId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onKeyDown={handleKeyDown}
              placeholder="Tìm chiến dịch theo tên"
              aria-describedby={shortcutHintId}
              className={clsx(
                "field min-h-11 pl-10 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
                query !== "" ? "pr-11" : "sm:pr-11"
              )}
              maxLength={80}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <span id={shortcutHintId} className="sr-only">
              Nhấn phím gạch chéo để đặt con trỏ vào ô tìm kiếm. Nhấn Escape để xoá từ khoá đang nhập.
            </span>
            {query === "" && !isFocused && (
              <kbd
                aria-hidden="true"
                data-organizer-campaigns-shortcut-hint=""
                className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-sm leading-none text-muted sm:inline-flex"
              >
                /
              </kbd>
            )}
            {query !== "" && (
              <button
                type="button"
                onClick={clearQuery}
                aria-label="Xoá từ khoá tìm kiếm"
                className="absolute top-1/2 right-0 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors duration-150 hover:text-fg focus-visible:-outline-offset-2 motion-reduce:transition-none"
              >
                <CloseIcon width={16} height={16} />
              </button>
            )}
          </div>
          {filled.length > 1 && (
            <div role="group" aria-label="Lọc theo trạng thái" className="mt-1">
              <ScrollRow ringRoom fadeClassName="" className="gap-2 py-2">
                <StatusButton active={activeStatus === "all"} onClick={() => setStatus("all")}>
                  Tất cả ({total})
                </StatusButton>
                {filled.map((section) => (
                  <StatusButton
                    key={section.status}
                    active={activeStatus === section.status}
                    onClick={() => setStatus(section.status)}
                  >
                    {section.heading} ({section.items.length})
                  </StatusButton>
                ))}
              </ScrollRow>
            </div>
          )}
          <p role="status" className="sr-only">
            {filtering ? `Tìm thấy ${shown} trên ${total} chiến dịch` : ""}
          </p>
        </search>
      )}

      {visible.map((section) => (
        <section key={section.status} aria-labelledby={section.id}>
          <h2 id={section.id} className="text-h2">
            {section.heading} <span className="font-normal text-muted">({section.items.length})</span>
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {section.items.map((item) => (
              <Fragment key={item.id}>{item.card}</Fragment>
            ))}
          </div>
        </section>
      ))}

      {filtering && shown === 0 && (
        <EmptyState
          level={2}
          title="Không có chiến dịch nào phù hợp."
          action={
            <button
              type="button"
              onClick={() => {
                setStatus("all")
                clearQuery()
              }}
              className={buttonClass({ variant: "secondary" })}
            >
              Xem tất cả chiến dịch
            </button>
          }
        >
          Thử từ khoá khác hoặc bỏ bớt bộ lọc.
        </EmptyState>
      )}
    </div>
  )
}

/** Looks like an interactive Tag (DESIGN.md 6), but filters in place instead of linking. */
function StatusButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "hit-area relative inline-flex h-7 shrink-0 items-center gap-1 rounded px-2.5 text-sm font-medium whitespace-nowrap tabular-nums transition-colors duration-150 motion-reduce:transition-none",
        active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
      )}
    >
      {children}
    </button>
  )
}
