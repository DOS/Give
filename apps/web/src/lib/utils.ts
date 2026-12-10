import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      // Custom typography scale from apps/web/src/app/globals.css (@theme --text-*).
      // Registering these on the `text` scale prevents tailwind-merge from treating
      // them as text colors and stripping them when merged with semantic color tokens
      // such as text-fg, text-muted, or text-primary.
      text: ["h3", "h2", "h1", "h1-phone", "display", "display-phone", "figure"],
      // Custom floating elevation token from apps/web/src/app/globals.css (@theme --shadow-float).
      shadow: ["float"],
    },
  },
})

/**
 * Merges conditional class names and resolves Tailwind utility conflicts while
 * preserving Give's custom typography, semantic color, and shadow tokens.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
