"use client"

import { Tooltip as TooltipPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/**
 * Shared delay and hoverable-content coordinator for `Tooltip` primitives.
 * Place once near a region that uses tooltips, or wrap individual tooltips.
 */
export function TooltipProvider({ delayDuration = 200, ...props }: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delayDuration={delayDuration} {...props} />
}

/** Root state container for an accessible hover/focus tooltip (Radix Tooltip). */
export function Tooltip(props: ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/** Element that opens the tooltip on hover or keyboard focus. */
export function TooltipTrigger(props: ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

/**
 * Floating tooltip surface (DESIGN.md v2 Sections 4, 5, 6 & 10):
 * - Semantic raised surface (`bg-raised`, `text-fg`, 1px `border`, `shadow-float`, 4px radius).
 * - Discrete 150ms top-layer entry/exit transition respecting `prefers-reduced-motion` and `@media print`.
 * - Viewport edge collision padding and `dvh` height cap so tips never clip off-screen.
 */
export function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "floating-surface",
          "z-50 max-h-[calc(100dvh-6rem)] max-w-xs overflow-y-auto rounded border border-border bg-raised px-3 py-2 text-sm text-fg shadow-float",
          "opacity-100 transition-opacity duration-150 ease-out data-[state=closed]:opacity-0 motion-reduce:transition-none starting:opacity-0",
          "[transition-behavior:allow-discrete]",
          "motion-reduce:animate-none",
          "print:hidden",
          className
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  )
}
