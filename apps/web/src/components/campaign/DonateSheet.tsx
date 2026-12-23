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
import { ChevronDownIcon } from "@/components/ui/icons"
import { PREFILL_DONATE_AMOUNT_EVENT } from "@/components/VndAmountField"
import { cn } from "@/lib/utils"

export type DonateSheetMode = "once" | "monthly"

export const GIVE_OPEN_DONATE_SHEET_EVENT = "give:open-donate-sheet"

export const MONTHLY_PLAIN_COPY = "Give nhắc bạn mỗi tháng. Không tự trừ tiền, dừng lúc nào cũng được."

interface OpenDonateSheetDetail {
  mode?: DonateSheetMode
}

interface PrefillDonateDetail {
  amount?: number
  fromDonateSheet?: boolean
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

const DONATE_MESSAGE_ERROR_PATTERN = /lời nhắn|lời chúc/i

/**
 * 1-tap `<details>` disclosure for the optional donor message in `DonateForm`
 * (DOS/Give#1190). Keeps amount presets, display name/anonymous toggle, and
 * primary VietQR submit CTA above the fold on 375-390px mobile viewports.
 *
 * Automatically opens when a prefilled/default message is present, when native
 * constraint validation rejects the textarea, or when `ActionForm` renders a
 * server error referencing the message/note field.
 */
export function DonateMessageDisclosure({
  messageId,
  defaultMessage,
  children,
}: {
  messageId: string
  defaultMessage?: string
  children?: ReactNode
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const hasDefaultMessage = Boolean(defaultMessage && defaultMessage.trim().length > 0)

  useEffect(() => {
    const details = detailsRef.current
    if (!details) return

    const textarea = details.querySelector<HTMLTextAreaElement>(`#${CSS.escape(messageId)}`)
    if (textarea && textarea.value.trim().length > 0) {
      details.open = true
    }

    const onInvalid = () => {
      details.open = true
    }
    textarea?.addEventListener("invalid", onInvalid)

    const form = details.closest("form")
    const openOnNoteAlert = () => {
      if (!form) return
      const alerts = form.querySelectorAll('[role="alert"]')
      for (const alert of alerts) {
        if (DONATE_MESSAGE_ERROR_PATTERN.test(alert.textContent ?? "")) {
          details.open = true
          return
        }
      }
    }

    openOnNoteAlert()

    let observer: MutationObserver | null = null
    if (form && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        openOnNoteAlert()
      })
      observer.observe(form, { childList: true, subtree: true, characterData: true })
    }

    return () => {
      textarea?.removeEventListener("invalid", onInvalid)
      observer?.disconnect()
    }
  }, [messageId])

  return (
    <details
      ref={detailsRef}
      data-donate-message-disclosure
      open={hasDefaultMessage || undefined}
      className="group min-w-0 border-t border-border pt-2"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded py-2 text-sm font-medium text-fg transition-colors duration-150 hover:text-primary focus-visible:-outline-offset-2 motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span>+ Thêm lời chúc gửi chiến dịch</span>
        <ChevronDownIcon
          width={18}
          height={18}
          aria-hidden="true"
          className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  )
}

function DonateSheetPrefillSync({ pendingPrefill }: { pendingPrefill: { amount: number; nonce: number } | null }) {
  useEffect(() => {
    if (!pendingPrefill) return
    window.dispatchEvent(
      new CustomEvent<PrefillDonateDetail>(PREFILL_DONATE_AMOUNT_EVENT, {
        detail: { amount: pendingPrefill.amount, fromDonateSheet: true },
      })
    )
    const input = document.getElementById("sheet-donate-amount")
    if (input instanceof HTMLElement) {
      input.focus({ preventScroll: true })
    }
  }, [pendingPrefill])
  return null
}

/**
 * In-Place 3-Tap Donate Sheet for `/chien-dich/[slug]` (DOS/Give#1032).
 *
 * Built on Give's responsive Radix `Dialog` (centered modal on desktop/tablet,
 * `max-sm:` safe-area `dvh` Bottom Sheet on phones). Houses `DonateForm` and,
 * when monthly giving is enabled, a clean `[1 lần | Hằng tháng]` toggle
 * wrapping `MonthlyForm` with 1-sentence plain-Vietnamese copy.
 *
 * Keeps both mode panels mounted (hiding the inactive panel with `hidden`) so
 * switching between `1 lần` and `Hằng tháng` preserves typed donor inputs.
 * Opens automatically on initial `#ung-ho` / `#hang-thang` deep-link hashes,
 * delegated `#ung-ho` / `#hang-thang` clicks, and `PREFILL_DONATE_AMOUNT_EVENT`
 * from `SponsorMatchCard`.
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
  const [pendingPrefill, setPendingPrefill] = useState<{ amount: number; nonce: number } | null>(null)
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
    let cancelled = false

    const openForHash = () => {
      if (window.location.hash === "#ung-ho") {
        openInMode("once")
      } else if (window.location.hash === "#hang-thang" && hasMonthly) {
        openInMode("monthly")
      }
    }

    if (window.location.hash === "#ung-ho" || (window.location.hash === "#hang-thang" && hasMonthly)) {
      queueMicrotask(() => {
        if (!cancelled) openForHash()
      })
    }

    const onOpenEvent = (event: Event) => {
      const custom = event as CustomEvent<OpenDonateSheetDetail>
      openInMode(custom.detail?.mode === "monthly" ? "monthly" : "once")
    }

    const onPrefillEvent = (event: Event) => {
      const detail = (event as CustomEvent<PrefillDonateDetail>).detail
      if (!detail || detail.fromDonateSheet) return
      const amount = typeof detail.amount === "number" ? detail.amount : Number.NaN
      openInMode("once")
      if (Number.isSafeInteger(amount) && amount > 0) {
        setPendingPrefill((prev) => ({ amount, nonce: (prev?.nonce ?? 0) + 1 }))
      }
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

    window.addEventListener(GIVE_OPEN_DONATE_SHEET_EVENT, onOpenEvent)
    window.addEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefillEvent)
    document.addEventListener("click", onDocumentClick)
    window.addEventListener("hashchange", openForHash)
    return () => {
      cancelled = true
      window.removeEventListener(GIVE_OPEN_DONATE_SHEET_EVENT, onOpenEvent)
      window.removeEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefillEvent)
      document.removeEventListener("click", onDocumentClick)
      window.removeEventListener("hashchange", openForHash)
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

        <div className="mt-4 sm:mt-5">
          <div
            id={hasMonthly ? oncePanelId : undefined}
            role={hasMonthly ? "tabpanel" : undefined}
            aria-labelledby={hasMonthly ? onceTabId : undefined}
            data-donate-sheet-panel="once"
            hidden={activeMode !== "once"}
          >
            {oneTimeForm}
            <DonateSheetPrefillSync pendingPrefill={pendingPrefill} />
          </div>
          {hasMonthly && (
            <div
              id={monthlyPanelId}
              role="tabpanel"
              aria-labelledby={monthlyTabId}
              data-donate-sheet-panel="monthly"
              hidden={activeMode !== "monthly"}
              className="space-y-4"
            >
              <p className="rounded-md bg-surface px-3 py-3 text-sm text-fg">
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
