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
 * `wrap` is for variable-length text such as a legal citation: the badge keeps
 * its size as a minimum height and grows onto more lines instead of running
 * past its container. Merge the result with `cn()`, as `Badge` does.
 */
export const badgeVariants = cva("inline-flex items-center gap-1 rounded font-semibold", {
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
    wrap: {
      true: "h-auto max-w-full whitespace-normal [&>svg]:shrink-0",
      false: "whitespace-nowrap",
    },
  },
  compoundVariants: [
    { wrap: true, size: "sm", class: "min-h-6 py-0.5 leading-snug" },
    { wrap: true, size: "md", class: "min-h-7 py-0.75" },
  ],
  defaultVariants: {
    tone: "neutral",
    size: "sm",
    wrap: false,
  },
})

export type BadgeVariantProps = VariantProps<typeof badgeVariants>

/**
 * A status label (DESIGN.md 6): 24px high, 8px padding, 12px semibold, 4px
 * radius, never a pill. `md` is the 28px tag size (10px padding, 14px text).
 * Pass `wrap` when the text can be wider than a phone.
 */
export function Badge({
  tone = "neutral",
  size = "sm",
  wrap = false,
  icon,
  className,
  children,
  ...props
}: {
  tone?: BadgeTone
  size?: BadgeSize
  wrap?: boolean
  icon?: ReactNode
  className?: string
  children: ReactNode
} & Omit<ComponentProps<"span">, "children">) {
  return (
    <span className={cn(badgeVariants({ tone, size, wrap }), className)} {...props}>
      {icon}
      {children}
    </span>
  )
}
