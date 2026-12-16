"use client"

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type ToggleEvent } from "react"

import { HelpCircleIcon, InfoIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

export type InfoTipVariant = "info" | "help"

export interface InfoTipProps {
  /** Required accessible name describing what this tip explains (never bare "?" or "i"). */
  label: string
  /** Supplemental explanation content shown on click, tap, or keyboard toggle. */
  children: ReactNode
  /** Icon variant: `"info"` renders `(i)` (default), `"help"` renders `(?)`. */
  variant?: InfoTipVariant
  /** Optional deterministic ID for the popover panel (e.g. for `aria-describedby` wiring). */
  id?: string
  /** Optional extra classes on the outer inline wrapper. */
  className?: string
}

type AnchorStyle = CSSProperties & { "--infotip-anchor": string }

function supportsPopoverApi(): boolean {
  return typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover")
}

function supportsAnchorPositioning(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("position-area", "block-end")
}

function toSafeAnchorName(id: string): string {
  const token = id.replace(/[^a-zA-Z0-9_-]/g, "")
  return `--infotip-${token || "default"}`
}

/**
 * Progressive-disclosure toggletip (`(i)` / `(?)`, DESIGN.md 6 &
 * `modern-web-guidance` `tooltip` + `viewport-aware-dropdowns`).
 *
 * Uses the native HTML Popover API (`popover="auto"` + `popoverTarget`) with
 * `role="tooltip"` placed immediately after the trigger in DOM order, never
 * stealing focus on open and never setting `aria-haspopup`. CSS Anchor
 * Positioning is strictly gated inside `@supports (position-area: block-end)`
 * in `globals.css`; browsers lacking Anchor Positioning receive viewport-clamped
 * `getBoundingClientRect()` coordinates while open, and pre-Popover browsers
 * fall back to React state + `Escape` / outside-click dismissal.
 */
export function InfoTip({ label, children, variant = "info", id, className }: InfoTipProps) {
  const generatedId = useId()
  const popoverId = id ?? `infotip-${generatedId.replace(/[^a-zA-Z0-9_-]/g, "")}`
  const anchorStyle: AnchorStyle = { "--infotip-anchor": toSafeAnchorName(popoverId) }

  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const popover = popoverRef.current
    const trigger = triggerRef.current
    if (!popover || !trigger) return

    const clearPosition = () => {
      popover.style.position = ""
      popover.style.inset = ""
      popover.style.margin = ""
      popover.style.top = ""
      popover.style.left = ""
    }

    if (!open) {
      clearPosition()
      return
    }

    const useNativePopover = supportsPopoverApi()
    const useCssAnchor = useNativePopover && supportsAnchorPositioning()

    const positionPopover = () => {
      if (useCssAnchor) return
      const margin = 12
      const gap = 6
      const triggerRect = trigger.getBoundingClientRect()

      popover.style.position = "fixed"
      popover.style.inset = "auto"
      popover.style.margin = "0"

      const popoverRect = popover.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight

      const maxLeft = Math.max(margin, viewportWidth - popoverRect.width - margin)
      const left = Math.min(Math.max(margin, triggerRect.left), maxLeft)

      const maxTop = Math.max(margin, viewportHeight - popoverRect.height - margin)
      const spaceBelow = viewportHeight - triggerRect.bottom - gap - margin
      const spaceAbove = triggerRect.top - gap - margin
      const rawTop =
        popoverRect.height <= spaceBelow || spaceBelow >= spaceAbove
          ? triggerRect.bottom + gap
          : triggerRect.top - popoverRect.height - gap
      const top = Math.min(Math.max(margin, rawTop), maxTop)

      popover.style.left = `${Math.round(left)}px`
      popover.style.top = `${Math.round(top)}px`
    }

    positionPopover()

    const cleanups: Array<() => void> = []

    if (!useCssAnchor) {
      window.addEventListener("resize", positionPopover)
      window.addEventListener("scroll", positionPopover, true)
      cleanups.push(() => {
        window.removeEventListener("resize", positionPopover)
        window.removeEventListener("scroll", positionPopover, true)
      })
    }

    if (!useNativePopover) {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setOpen(false)
          trigger.focus()
        }
      }
      const handleDocumentClick = (event: MouseEvent) => {
        const target = event.target
        if (!(target instanceof Node)) return
        if (trigger.contains(target) || popover.contains(target)) return
        setOpen(false)
      }
      document.addEventListener("keydown", handleKeyDown)
      document.addEventListener("click", handleDocumentClick)
      cleanups.push(() => {
        document.removeEventListener("keydown", handleKeyDown)
        document.removeEventListener("click", handleDocumentClick)
      })
    }

    return () => {
      for (const cleanup of cleanups) cleanup()
      clearPosition()
    }
  }, [open])

  const handleTriggerClick = () => {
    if (!supportsPopoverApi()) {
      setOpen((prev) => !prev)
    }
  }

  const handleToggle = (event: ToggleEvent<HTMLDivElement>) => {
    const nextState = event.newState ?? (event.nativeEvent as Event & { newState?: string }).newState
    setOpen(nextState === "open")
  }

  const IconComponent = variant === "help" ? HelpCircleIcon : InfoIcon

  return (
    <span data-slot="infotip" className={cn("inline-flex items-center", className)}>
      <button
        ref={triggerRef}
        type="button"
        data-slot="infotip-trigger"
        popoverTarget={popoverId}
        aria-label={label}
        aria-expanded={open}
        onClick={handleTriggerClick}
        style={anchorStyle}
        className={cn(
          "infotip-trigger relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted transition-colors duration-150",
          "before:absolute before:top-1/2 before:left-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']",
          "hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none print:hidden"
        )}
      >
        <IconComponent width={16} height={16} />
      </button>
      <div
        ref={popoverRef}
        id={popoverId}
        data-slot="infotip-popover"
        data-open={open ? "true" : undefined}
        popover="auto"
        role="tooltip"
        onToggle={handleToggle}
        style={anchorStyle}
        className={cn(
          "infotip-popover",
          "z-50 max-h-[calc(100dvh-6rem)] max-w-[min(20rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain",
          "rounded-md border border-border bg-raised p-3 text-left text-sm leading-relaxed font-normal text-fg shadow-float",
          "motion-reduce:transition-none print:hidden"
        )}
      >
        {children}
      </div>
    </span>
  )
}
