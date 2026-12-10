import type { ComponentProps } from "react"

import { FIELD_CONTROL_CLASS } from "@/components/ui/Input"
import { cn } from "@/lib/utils"

/**
 * Multi-line text input primitive (DESIGN.md 4, 5, 6 & 10).
 * Keeps vertical resizing enabled (`resize-y`) per modern-web-guidance `forms`.
 */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea data-slot="textarea" className={cn(FIELD_CONTROL_CLASS, "min-h-24 resize-y", className)} {...props} />
  )
}
