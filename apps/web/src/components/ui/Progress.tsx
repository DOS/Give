"use client"

import { cva, type VariantProps } from "class-variance-authority"
import { Progress as ProgressPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

export type ProgressSize = "sm" | "md" | "lg"
export type ProgressTrack = "border" | "surface"
export type ProgressTone = "primary" | "accent" | "warning" | "danger" | "neutral"

/**
 * Track variants for Give's `Progress` bar (DESIGN.md 4 & 5):
 * 4px radius, semantic `border` or `surface` track fill, print-exact coloring.
 */
export const progressVariants = cva("w-full overflow-hidden rounded [print-color-adjust:exact]", {
  variants: {
    size: {
      sm: "h-1.5",
      md: "h-2",
      lg: "h-3",
    },
    track: {
      border: "bg-border",
      surface: "bg-surface",
    },
  },
  defaultVariants: {
    size: "md",
    track: "border",
  },
})

/**
 * Indicator fill variants (DESIGN.md 4 & 10, DOS/Give#759):
 * Semantic tokens only, smooth 500ms `--ease-out-quart` width/transform/opacity
 * transition respecting `prefers-reduced-motion`, and print-exact fill so
 * progress bars stay legible on Decree 93 printouts.
 */
export const progressIndicatorVariants = cva(
  "h-full rounded duration-500 ease-[var(--ease-out-quart)] motion-safe:transition-[width,transform,opacity] motion-reduce:transition-none [print-color-adjust:exact]",
  {
    variants: {
      tone: {
        primary: "bg-primary",
        accent: "bg-accent",
        warning: "bg-warning",
        danger: "bg-danger",
        neutral: "bg-muted",
      },
    },
    defaultVariants: {
      tone: "primary",
    },
  }
)

export type ProgressVariantProps = VariantProps<typeof progressVariants>

function defaultValueLabel(val: number, maxVal: number): string {
  if (maxVal === 100) return `${val}%`
  return `${Math.round((val / maxVal) * 100)}%`
}

export interface ProgressProps
  extends Omit<ComponentProps<typeof ProgressPrimitive.Root>, "value" | "max">, ProgressVariantProps {
  /** Current progress value, clamped to `[0, max]`. Pass `null` for indeterminate state. */
  value?: number | null
  /** Maximum value (defaults to `100`). */
  max?: number
  /** Semantic color tone of the filled indicator. */
  tone?: ProgressTone
  /** Extra classes for the indicator element. */
  indicatorClassName?: string
}

/**
 * Accessible progress indicator built on Radix UI `Progress` (DESIGN.md 4, 5 & 10).
 *
 * Clamps numeric values into `[0, max]`, exposes accurate `aria-valuemin`,
 * `aria-valuemax`, `aria-valuenow`, and `aria-valuetext` (preserving fractional
 * percentages when `max === 100`), and supports print-exact fills.
 */
export function Progress({
  value = 0,
  max = 100,
  size = "md",
  track = "border",
  tone = "primary",
  getValueLabel,
  className,
  indicatorClassName,
  ...props
}: ProgressProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100
  const clamped =
    value === null || value === undefined ? null : Number.isFinite(value) ? Math.max(0, Math.min(safeMax, value)) : 0
  const widthPct = clamped === null ? 0 : safeMax === 100 ? clamped : (clamped / safeMax) * 100

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={clamped}
      max={safeMax}
      getValueLabel={getValueLabel ?? defaultValueLabel}
      className={cn(progressVariants({ size, track }), className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(progressIndicatorVariants({ tone }), indicatorClassName)}
        style={{ width: `${widthPct}%` }}
      />
    </ProgressPrimitive.Root>
  )
}
