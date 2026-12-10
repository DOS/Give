"use client"

import { Label as LabelPrimitive } from "radix-ui"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/**
 * Accessible form label built on Radix UI Label (DESIGN.md 6):
 * 14px weight 500 text, 8px above its input.
 */
export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn("mb-2 block text-sm font-medium text-fg peer-disabled:opacity-60", className)}
      {...props}
    />
  )
}
