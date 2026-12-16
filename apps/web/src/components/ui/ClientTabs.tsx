"use client"

import { Tabs as TabsPrimitive } from "radix-ui"
import { useEffect, useRef, useState, type ComponentProps } from "react"

import { cn } from "@/lib/utils"

/** Width of each horizontal overflow fade (`w-6`), in pixels. */
const FADE = 24

/**
 * Client-side interactive tabs built on Radix Tabs (DESIGN.md 6, Tabs).
 *
 * Use `TabNav` / `SectionNav` / `FilterNav` / `SegmentedNav` in `Tabs.tsx` for
 * URL-driven navigation so SSR and no-JS links stay intact. Use `ClientTabs`
 * only for in-page stateful panels (e.g., previews or interactive widgets).
 */
export function ClientTabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("min-w-0", className)} {...props} />
}

/**
 * Tab bar on a 1px `border` baseline spanning the container (DESIGN.md 6).
 * Labels sit 24px apart (`gap-6`) and scroll sideways without wrapping on
 * narrow viewports, with semantic `from-bg` edge-fade overlays above the
 * baseline when overflowing and keyboard reveal clear of the fades. `-mx-1
 * px-1` preserves 4px room for the inside focus ring while keeping the first
 * label aligned to the container edge.
 */
export function ClientTabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const reveal = (event: FocusEvent) => {
      const focused = event.target
      if (!(focused instanceof HTMLElement) || focused === el || !focused.matches(":focus-visible")) return
      const box = el.getBoundingClientRect()
      const rect = focused.getBoundingClientRect()
      if (rect.left < box.left + FADE || rect.width > box.width - 2 * FADE) {
        el.scrollLeft += rect.left - box.left - FADE
      } else if (rect.right > box.right - FADE) {
        el.scrollLeft += rect.right - box.right + FADE
      }
    }
    el.addEventListener("focusin", reveal)
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null
    resize?.observe(el)
    if (resize) {
      for (const child of el.children) resize.observe(child)
    }
    return () => {
      el.removeEventListener("scroll", update)
      el.removeEventListener("focusin", reveal)
      resize?.disconnect()
    }
  }, [])

  const fade =
    "pointer-events-none absolute top-0 bottom-0.5 w-6 transition-opacity duration-150 motion-reduce:transition-none noscript:hidden"

  return (
    <div className="relative border-b border-border">
      <TabsPrimitive.List
        {...props}
        ref={listRef}
        data-slot="tabs-list"
        className={cn(
          "-mx-1 -mb-px flex [scrollbar-width:none] items-center gap-6 overflow-x-auto overscroll-x-contain px-1",
          className
        )}
      />
      <span
        aria-hidden="true"
        data-tabs-fade="left"
        className={cn(
          fade,
          "left-0 bg-linear-to-r from-bg via-bg/85 to-transparent",
          more.left ? "opacity-100" : "opacity-0"
        )}
      />
      <span
        aria-hidden="true"
        data-tabs-fade="right"
        className={cn(
          fade,
          "right-0 bg-linear-to-l from-bg via-bg/85 to-transparent",
          more.right ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  )
}

/**
 * 44px high text tab with a 2px `primary` active underline as wide as the label
 * and a keyboard-only inside focus ring (`focus-visible:-outline-offset-2`).
 */
export function ClientTabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative -mx-1 inline-flex h-11 shrink-0 cursor-pointer items-center gap-1 rounded px-1 pb-0.5 text-base font-semibold whitespace-nowrap text-muted transition-colors duration-150",
        "outline-none focus:outline-none",
        "focus-visible:outline-solid",
        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        "disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none",
        "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:transition-colors after:duration-150 motion-reduce:after:transition-none",
        "hover:text-fg hover:after:bg-border",
        "data-[state=active]:text-fg data-[state=active]:after:bg-primary",
        className
      )}
      {...props}
    />
  )
}

/** Tab panel paired with a `ClientTabsTrigger` (`24px` spacing per DESIGN.md 2.4). */
export function ClientTabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        "mt-6 min-w-0 outline-none focus:outline-none",
        "focus-visible:outline-solid",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className
      )}
      {...props}
    />
  )
}
