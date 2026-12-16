"use client"

import { usePathname } from "next/navigation"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"

let activeScrollLocks = 0
let savedBodyOverflow = ""

function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined") return () => {}
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
  }
  activeScrollLocks += 1
  let released = false
  return () => {
    if (released) return
    released = true
    activeScrollLocks = Math.max(0, activeScrollLocks - 1)
    if (activeScrollLocks === 0 && typeof document !== "undefined") {
      document.body.style.overflow = savedBodyOverflow
    }
  }
}

/**
 * A button that shows and hides a panel (the mobile menu, the mobile search
 * drawer, the account menu). The panel closes on navigation, on Escape or a
 * keyboard-chosen link (focus returns to the button), on backdrop tap / click
 * outside, and when viewport resize hides the responsive trigger. Without
 * JavaScript the button does nothing, so every link in a panel is also
 * reachable from a page of its own.
 */
export function Disclosure({
  label,
  openLabel,
  button,
  openButton,
  className,
  buttonClassName,
  panelClassName,
  backdropClassName,
  lockScroll = false,
  autoFocusSelector,
  children,
}: {
  /** Accessible name of the button while the panel is closed. */
  label: string
  /** Accessible name while open; defaults to `label`. */
  openLabel?: string
  /** What the button shows while closed, and while open (defaults to the same). */
  button: ReactNode
  openButton?: ReactNode
  className?: string
  buttonClassName?: string
  panelClassName?: string
  /** Optional dimming scrim rendered behind mobile drawers; tapping it closes the panel. */
  backdropClassName?: string
  /** Locks `document.body` scroll while the panel is open. */
  lockScroll?: boolean
  /** Optional CSS selector inside the panel to focus when opened (e.g. mobile search input). */
  autoFocusSelector?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  // Close after navigating (the layout, and so this component, persists).
  const [shownFor, setShownFor] = useState(pathname)
  if (shownFor !== pathname) {
    setShownFor(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const releaseScroll = lockScroll ? acquireBodyScrollLock() : undefined
    if (autoFocusSelector) {
      root.current?.querySelector<HTMLElement>(autoFocusSelector)?.focus()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    const onClick = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    const onResize = () => {
      for (let node: HTMLElement | null = trigger.current; node; node = node.parentElement) {
        if (getComputedStyle(node).display === "none") {
          setOpen(false)
          return
        }
      }
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("click", onClick)
    window.addEventListener("resize", onResize)
    return () => {
      releaseScroll?.()
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("click", onClick)
      window.removeEventListener("resize", onResize)
    }
  }, [autoFocusSelector, lockScroll, open])

  return (
    <div
      ref={root}
      className={cn("relative", className)}
      // Tabbing out of the menu closes it, so focus never sits under an open panel.
      onBlur={(event) => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? (openLabel ?? label) : label}
        onClick={() => setOpen((value) => !value)}
        className={cn("transition-colors duration-150 motion-reduce:transition-none", buttonClassName)}
      >
        {open ? (openButton ?? button) : button}
      </button>
      {backdropClassName && (
        <div
          hidden={!open}
          aria-hidden="true"
          data-disclosure-backdrop=""
          onClick={() => setOpen(false)}
          className={cn(
            "opacity-100 transition-opacity duration-150 motion-reduce:transition-none starting:opacity-0",
            backdropClassName
          )}
        />
      )}
      <div
        id={id}
        hidden={!open}
        data-menu-panel=""
        className={cn(
          "overscroll-contain opacity-100 transition-opacity duration-150 motion-reduce:transition-none starting:opacity-0",
          panelClassName
        )}
        // A link or a search inside closes the panel even when only the query
        // string changes (the pathname check above would miss that); a link
        // chosen from the keyboard (detail 0) gives focus back to the button.
        onClick={(event) => {
          const target =
            event.target instanceof Element
              ? event.target
              : event.target instanceof Node
                ? event.target.parentElement
                : null
          if (!target?.closest("a")) return
          setOpen(false)
          if (event.detail === 0) trigger.current?.focus()
        }}
        onSubmit={() => setOpen(false)}
      >
        {children}
      </div>
    </div>
  )
}
