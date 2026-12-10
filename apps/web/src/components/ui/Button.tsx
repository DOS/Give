import { cva, type VariantProps } from "class-variance-authority"
import Link from "next/link"
import { Slot } from "radix-ui"
import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger"
export type ButtonSize = "sm" | "md" | "lg" | "icon"

/**
 * Button style variants (DESIGN.md 6):
 * - Variants use Give's `@utility btn-*` semantic tokens (4px radius, 150ms color transition).
 * - Sizes: sm 36px / 12px / 14px, md 44px / 16px / 16px, lg 52px / 24px / 16px, icon 52px square.
 */
export const buttonVariants = cva("", {
  variants: {
    variant: {
      primary: "btn-primary",
      secondary: "btn-secondary",
      ghost: "btn-ghost",
      danger: "btn-danger",
    },
    size: {
      sm: "min-h-9 px-3 text-sm",
      md: "",
      lg: "min-h-13 px-6",
      icon: "size-13 shrink-0 px-0",
    },
    full: {
      true: "w-full",
      false: "",
    },
  },
  defaultVariants: {
    variant: "primary",
    size: "md",
    full: false,
  },
})

export type ButtonVariantProps = VariantProps<typeof buttonVariants>

/** The class list of a button (DESIGN.md 6): one primary per screen region. */
export function buttonClass({
  variant = "primary",
  size = "md",
  full,
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; full?: boolean; className?: string } = {}): string {
  return cn(buttonVariants({ variant, size, full: Boolean(full) }), className)
}

type Style = Parameters<typeof buttonClass>[0]

export function Button({
  variant,
  size,
  full,
  asChild = false,
  className,
  type,
  ...props
}: ComponentProps<"button"> & Style & { asChild?: boolean }) {
  const classes = buttonClass({ variant, size, full, className })

  if (asChild) {
    return <Slot.Root data-slot="button" className={classes} {...(type !== undefined ? { type } : {})} {...props} />
  }

  return <button data-slot="button" type={type ?? "button"} className={classes} {...props} />
}

/** A link styled as a button, for actions that navigate. */
export function ButtonLink({
  href,
  variant,
  size,
  full,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Link>, "className"> & Style & { children: ReactNode }) {
  return (
    <Link data-slot="button-link" href={href} className={buttonClass({ variant, size, full, className })} {...props}>
      {children}
    </Link>
  )
}
