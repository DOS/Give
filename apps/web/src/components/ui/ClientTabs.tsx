"use client"

import { Tabs as TabsPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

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
 * narrow viewports; `-mx-1 px-1` preserves 4px room for the inside focus ring
 * while keeping the first label aligned to the container edge.
 */
export function ClientTabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <div className="border-b border-border">
      <TabsPrimitive.List
        data-slot="tabs-list"
        className={cn("-mx-1 -mb-px flex [scrollbar-width:none] items-center gap-6 overflow-x-auto px-1", className)}
        {...props}
      />
    </div>
  )
}

/**
 * 44px high text tab with a 2px `primary` active underline as wide as the label
 * and an inside keyboard focus ring (`focus-visible:-outline-offset-2`).
 */
export function ClientTabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative -mx-1 inline-flex h-11 shrink-0 cursor-pointer items-center gap-1 px-1 pb-0.5 text-base font-semibold whitespace-nowrap text-muted transition-colors duration-150 focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none",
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
        "mt-6 min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className
      )}
      {...props}
    />
  )
}
