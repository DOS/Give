"use client"

import { buttonClass } from "@/components/ui/Button"
import { PREFILL_DONATE_AMOUNT_EVENT } from "@/components/VndAmountField"
import { MAX_VND_AMOUNT } from "@/lib/vnd-amount"

export interface MilestonePushButtonProps {
  /** Suggested donation amount in whole VND, already clamped to valid positive integer bounds. */
  amountVnd: number
  /** Milestone title used for accessible screen-reader context. */
  milestoneTitle: string
}

/**
 * Lightweight client island for the active next milestone on `/chien-dich/[slug]`
 * (DOS/Give#1175). Dispatches `PREFILL_DONATE_AMOUNT_EVENT` so `DonateSheet`
 * opens in place with the suggested amount prefilled, falling back to revealing
 * and focusing the inline `#ung-ho` form when `DonateSheet` is absent.
 */
export function MilestonePushButton({ amountVnd, milestoneTitle }: MilestonePushButtonProps) {
  function handleClick() {
    if (!Number.isSafeInteger(amountVnd) || amountVnd < 1 || amountVnd > MAX_VND_AMOUNT) return
    if (typeof window === "undefined") return

    window.dispatchEvent(
      new CustomEvent<{ amount: number }>(PREFILL_DONATE_AMOUNT_EVENT, {
        detail: { amount: amountVnd },
      })
    )

    if (document.querySelector("[data-donate-sheet-trigger]")) {
      return
    }

    const donateSection = document.getElementById("ung-ho")
    if (!donateSection) return

    const enclosingDetails = donateSection.querySelector<HTMLDetailsElement>("details")
    if (enclosingDetails) {
      enclosingDetails.open = true
    }

    const prefersReducedMotion =
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    donateSection.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "start" })

    const amountInput = document.getElementById("donate-amount")
    if (amountInput instanceof HTMLElement) {
      amountInput.focus({ preventScroll: true })
    }
  }

  return (
    <button
      type="button"
      data-milestone-push-button
      data-suggested-amount={amountVnd}
      aria-label={`Góp phần chạm mốc này — ${milestoneTitle}`}
      onClick={handleClick}
      className={buttonClass({ variant: "secondary", size: "md", className: "w-full sm:w-auto" })}
    >
      Góp phần chạm mốc này
    </button>
  )
}
