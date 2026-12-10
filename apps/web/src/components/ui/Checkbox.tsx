"use client"

import { Checkbox as CheckboxPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { CheckIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Accessible checkbox built on Radix UI Checkbox (DESIGN.md 4, 5, 6 & 10):
 * - Crisp 20px visual control with 4px radius and an invisible 44x44px hit area
 *   for mobile touch ergonomics without inflating layout spacing.
 * - Semantic `primary` checked fill with `primary-fg` checkmark icon.
 */
export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded border border-border bg-surface text-primary-fg transition-colors duration-150",
        "before:absolute before:top-1/2 before:left-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']",
        "hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-fg",
        "data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-fg",
        "disabled:opacity-60 aria-invalid:border-danger motion-reduce:transition-none",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        <CheckIcon width={14} height={14} strokeWidth={2.25} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
