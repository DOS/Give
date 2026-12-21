"use client"

import type { MouseEvent, ReactNode } from "react"

import { dispatchCsrPilotPrefill } from "@/lib/csr-funnel"
import type { CsrRatioPresetId, CsrSectorPresetId } from "@/lib/csr-proposal"

export interface SerializableCsrPilotScenario {
  readonly sector?: CsrSectorPresetId
  readonly cap?: string
  readonly goal?: string
  readonly ratio?: CsrRatioPresetId
  readonly title?: string
  readonly days?: number
}

export interface CsrPilotPrefillLinkProps {
  href: string
  scenario: SerializableCsrPilotScenario
  ariaLabel: string
  className?: string
  children?: ReactNode
}

/**
 * Progressive-enhancement in-page CTA link for `/doanh-nghiep` open charity
 * campaign cards (`DOS/Give#1053`).
 *
 * Keeps a standard `<a href={href}>` for no-JS, middle-click, and Cmd/Ctrl-click
 * navigation, while plain left-clicks update the URL via `history.replaceState`,
 * dispatch `dispatchCsrPilotPrefill()` to prefill `#dang-ky` in-place (without
 * reloading or wiping typed contact fields, and working on repeated clicks),
 * and scroll smoothly to `#dang-ky` respecting `prefers-reduced-motion`.
 */
export function CsrPilotPrefillLink({ href, scenario, ariaLabel, className, children }: CsrPilotPrefillLinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    event.preventDefault()
    window.history.replaceState(null, "", href)
    dispatchCsrPilotPrefill(scenario)

    const inquirySection = document.getElementById("dang-ky")
    if (inquirySection && typeof inquirySection.scrollIntoView === "function") {
      const reducedMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      inquirySection.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })
    }
  }

  return (
    <a href={href} data-csr-open-pilot-cta aria-label={ariaLabel} onClick={handleClick} className={className}>
      {children}
    </a>
  )
}
