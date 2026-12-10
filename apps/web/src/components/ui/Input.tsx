import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/**
 * Shared form field styling (DESIGN.md 4, 5, 6 & 10):
 * - 44px minimum height, 4px radius, 1px `border` on `surface` fill, 16px body text.
 * - 2px `primary` focus ring on the field's edge with no offset (all focus inputs).
 * - Post-interaction `:user-invalid` and programmatic `aria-invalid` error state
 *   in `danger` (never raw `:invalid`, per modern-web-guidance `validate-input-after-interaction`).
 */
export const FIELD_CONTROL_CLASS =
  "block min-h-11 w-full rounded border border-border bg-surface px-3 py-2 text-base text-fg transition-colors duration-150 placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary focus:outline-none disabled:opacity-60 aria-invalid:border-danger aria-invalid:focus:border-danger aria-invalid:focus:ring-danger user-invalid:border-danger user-invalid:focus:border-danger user-invalid:focus:ring-danger motion-reduce:transition-none"

/**
 * Standard text input primitive styled exclusively with Give semantic tokens.
 */
export function Input({ className, type, ...props }: ComponentProps<"input">) {
  return <input type={type} data-slot="input" className={cn(FIELD_CONTROL_CLASS, className)} {...props} />
}
