import type { ComponentProps } from "react"

import { FIELD_CONTROL_CLASS } from "@/components/ui/Input"
import { cn } from "@/lib/utils"

/**
 * Multi-line text input primitive (DESIGN.md 4, 5, 6 & 10).
 * Progressively auto-grows via `[field-sizing:content]` up to `max-h-[min(32rem,60dvh)]`
 * while preserving manual vertical resizing (`resize-y`) per modern-web-guidance `forms`.
 */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        FIELD_CONTROL_CLASS,
        "max-h-[min(32rem,60dvh)] min-h-24 resize-y",
        "[field-sizing:content]",
        className
      )}
      {...props}
    />
  )
}
