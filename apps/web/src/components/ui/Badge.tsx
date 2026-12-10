import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

export type BadgeTone = "neutral" | "brand" | "accent" | "info" | "warning" | "danger"
export type BadgeSize = "sm" | "md"

/**
 * Status badge variants (DESIGN.md 4 and 6):
 * 24px high, 8px padding, 12px semibold, 4px radius, never a pill.
 * `md` is the 28px tag size (10px padding, 14px text).
 * Fills come from the semantic soft colors.
 */
export const badgeVariants = cva("inline-flex items-center gap-1 rounded font-semibold whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-surface text-muted",
      brand: "bg-primary-soft text-primary",
      accent: "bg-accent-soft text-accent",
      info: "bg-surface text-fg",
      warning: "bg-warning-soft text-warning",
      danger: "bg-danger-soft text-danger",
    },
    size: {
      sm: "h-6 px-2 text-xs",
      md: "h-7 px-2.5 text-sm",
    },
  },
  defaultVariants: {
    tone: "neutral",
    size: "sm",
  },
})

export type BadgeVariantProps = VariantProps<typeof badgeVariants>

/**
 * A status label (DESIGN.md 6): 24px high, 8px padding, 12px semibold, 4px
 * radius, never a pill. `md` is the 28px tag size (10px padding, 14px text).
 */
export function Badge({
  tone = "neutral",
  size = "sm",
  icon,
  className,
  children,
  ...props
}: {
  tone?: BadgeTone
  size?: BadgeSize
  icon?: ReactNode
  className?: string
  children: ReactNode
} & Omit<ComponentProps<"span">, "children">) {
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {icon}
      {children}
    </span>
  )
}
