"use client"

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react"

import { buttonClass } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { cn } from "@/lib/utils"

export type DonateSheetMode = "once" | "monthly"

export const GIVE_OPEN_DONATE_SHEET_EVENT = "give:open-donate-sheet"

export const MONTHLY_PLAIN_COPY = "Give nhắc bạn mỗi tháng. Không tự trừ tiền, dừng lúc nào cũng được."

interface OpenDonateSheetDetail {
  mode?: DonateSheetMode
}

function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

export function dispatchOpenDonateSheet(mode: DonateSheetMode = "once"): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent<OpenDonateSheetDetail>(GIVE_OPEN_DONATE_SHEET_EVENT, { detail: { mode } }))
}

/**
 * Progressive-enhancement `"Ủng hộ"` trigger (DOS/Give#1032).
 *
 * Keeps `href="#ung-ho"` so zero-JS visitors or middle-clicks navigate cleanly
 * to the server-rendered fallback form. With JS enabled, a plain left-click
 * intercepts navigation and opens `DonateSheet` right in place.
 */
export function DonateSheetTrigger({
  href = "#ung-ho",
  mode = "once",
  label = "Ủng hộ",
  size = "lg",
  full = false,
  className,
}: {
  href?: string
  mode?: DonateSheetMode
  label?: string
  size?: "sm" | "md" | "lg"
  full?: boolean
  className?: string
}) {
  return (
    <a
      href={href}
      data-donate-sheet-trigger={mode}
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return
        event.preventDefault()
        dispatchOpenDonateSheet(mode)
      }}
      className={buttonClass({ variant: "primary", size, full, className })}
    >
      {label}
    </a>
  )
}

export interface DonateSheetProps {
  campaignTitle: string
  minContributionLabel: string
  oneTimeForm: ReactNode
  monthlyForm?: ReactNode
  monthlyEndDateLabel?: string | null
}

/**
 * In-Place 3-Tap Donate Sheet for `/chien-dich/[slug]` (DOS/Give#1032).
 *
 * Built on Give's responsive Radix `Dialog` (centered modal on desktop/tablet,
 * `max-sm:` safe-area `dvh` Bottom Sheet on phones). Houses `DonateForm` and,
 * when monthly giving is enabled, a clean `[1 lần | Hằng tháng]` toggle
 * wrapping `MonthlyForm` with 1-sentence plain-Vietnamese copy.
 *
 * Also intercepts plain left-clicks on any `#ung-ho` / `#hang-thang` anchor on
 * the page (such as update CTAs) so donors stay right where they are.
 */
export function DonateSheet({
  campaignTitle,
  minContributionLabel,
  oneTimeForm,
  monthlyForm,
  monthlyEndDateLabel,
}: DonateSheetProps) {
  const uid = useId()
  const hasMonthly = Boolean(monthlyForm)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<DonateSheetMode>("once")
  const onceTabRef = useRef<HTMLButtonElement>(null)
  const monthlyTabRef = useRef<HTMLButtonElement>(null)

  const openInMode = useCallback(
    (requested: DonateSheetMode) => {
      setMode(requested === "monthly" && hasMonthly ? "monthly" : "once")
      setOpen(true)
    },
    [hasMonthly]
  )

  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      const custom = event as CustomEvent<OpenDonateSheetDetail>
      openInMode(custom.detail?.mode === "monthly" ? "monthly" : "once")
    }

    const onDocumentClick = (event: globalThis.MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest('a[href="#ung-ho"], a[href="#hang-thang"]')
      if (!anchor) return
      const href = anchor.getAttribute("href")
      if (href === "#hang-thang" && hasMonthly) {
        event.preventDefault()
        openInMode("monthly")
      } else if (href === "#ung-ho") {
        event.preventDefault()
        openInMode("once")
      }
    }

    const onHashChange = () => {
      if (window.location.hash === "#ung-ho") {
        openInMode("once")
      } else if (window.location.hash === "#hang-thang" && hasMonthly) {
        openInMode("monthly")
      }
    }

    window.addEventListener(GIVE_OPEN_DONATE_SHEET_EVENT, onOpenEvent)
    document.addEventListener("click", onDocumentClick)
    window.addEventListener("hashchange", onHashChange)
    return () => {
      window.removeEventListener(GIVE_OPEN_DONATE_SHEET_EVENT, onOpenEvent)
      document.removeEventListener("click", onDocumentClick)
      window.removeEventListener("hashchange", onHashChange)
    }
  }, [hasMonthly, openInMode])

  const activeMode: DonateSheetMode = hasMonthly ? mode : "once"
  const onceTabId = `${uid}-tab-once`
  const monthlyTabId = `${uid}-tab-monthly`
  const oncePanelId = `${uid}-panel-once`
  const monthlyPanelId = `${uid}-panel-monthly`

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!hasMonthly) return
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const next: DonateSheetMode =
        event.key === "Home" ? "once" : event.key === "End" ? "monthly" : activeMode === "once" ? "monthly" : "once"
      setMode(next)
      if (next === "once") {
        onceTabRef.current?.focus()
      } else {
        monthlyTabRef.current?.focus()
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-donate-sheet className="max-w-lg">
        <DialogHeader className="pr-10">
          <DialogTitle>Ủng hộ chiến dịch</DialogTitle>
          <DialogDescription className="line-clamp-2">
            {campaignTitle} · Góp từ {minContributionLabel}
          </DialogDescription>
        </DialogHeader>

        {hasMonthly && (
          <div
            role="tablist"
            aria-label="Hình thức ủng hộ"
            data-donate-mode-toggle
            className="mt-4 grid grid-cols-2 gap-1 rounded bg-surface p-1"
          >
            <button
              ref={onceTabRef}
              id={onceTabId}
              type="button"
              role="tab"
              aria-selected={activeMode === "once"}
              aria-controls={oncePanelId}
              tabIndex={activeMode === "once" ? 0 : -1}
              data-donate-mode="once"
              onClick={() => setMode("once")}
              onKeyDown={onTabKeyDown}
              className={cn(
                "min-h-11 cursor-pointer rounded px-3 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none",
                activeMode === "once"
                  ? "border border-border bg-raised text-fg"
                  : "border border-transparent text-muted hover:text-fg"
              )}
            >
              1 lần
            </button>
            <button
              ref={monthlyTabRef}
              id={monthlyTabId}
              type="button"
              role="tab"
              aria-selected={activeMode === "monthly"}
              aria-controls={monthlyPanelId}
              tabIndex={activeMode === "monthly" ? 0 : -1}
              data-donate-mode="monthly"
              onClick={() => setMode("monthly")}
              onKeyDown={onTabKeyDown}
              className={cn(
                "min-h-11 cursor-pointer rounded px-3 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none",
                activeMode === "monthly"
                  ? "border border-border bg-raised text-fg"
                  : "border border-transparent text-muted hover:text-fg"
              )}
            >
              Hằng tháng
            </button>
          </div>
        )}

        <div className="mt-5">
          {activeMode === "once" ? (
            <div
              id={hasMonthly ? oncePanelId : undefined}
              role={hasMonthly ? "tabpanel" : undefined}
              aria-labelledby={hasMonthly ? onceTabId : undefined}
              data-donate-sheet-panel="once"
            >
              {oneTimeForm}
            </div>
          ) : (
            <div
              id={monthlyPanelId}
              role="tabpanel"
              aria-labelledby={monthlyTabId}
              data-donate-sheet-panel="monthly"
              className="space-y-4"
            >
              <p className="rounded-md bg-surface px-3 py-2.5 text-sm text-fg">
                {MONTHLY_PLAIN_COPY}
                {monthlyEndDateLabel ? (
                  <span className="mt-1 block text-muted">
                    Tự dừng khi chiến dịch kết thúc ({monthlyEndDateLabel}).
                  </span>
                ) : null}
              </p>
              {monthlyForm}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
