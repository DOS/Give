import Link from "next/link"

import { ShieldIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/** Canonical plain-Vietnamese trust message shared across public Give surfaces (DOS/Give#1027). */
export const TRUST_LINE_COPY = "Tiền vào thẳng tài khoản người nhận · Ai cũng xem được sao kê"

/** Optional quiet legal reference link label pointing to `/minh-bach`. */
export const TRUST_LINE_LEGAL_LABEL = "Theo Nghị định 93 ↗"

export interface TrustLineProps {
  /** Shows one quiet legal reference link ("Theo Nghị định 93 ↗" -> `/minh-bach`). */
  showLegalLink?: boolean
  className?: string
}

/**
 * Shared plain-Vietnamese trust strip (DESIGN.md 4 & 6, DOS/Give#1027).
 * Styled strictly with Give semantic tokens and a >= 44px touch target (`hit-area`)
 * on the optional quiet legal link.
 */
export function TrustLine({ showLegalLink = false, className }: TrustLineProps) {
  return (
    <p data-trust-line className={cn("flex max-w-[68ch] items-start gap-2 text-sm text-muted", className)}>
      <span className="inline-flex h-[1.375rem] shrink-0 items-center" aria-hidden="true">
        <ShieldIcon width={16} height={16} className="text-primary" />
      </span>
      <span className="min-w-0">
        {TRUST_LINE_COPY}
        {showLegalLink && (
          <>
            {" "}
            <span aria-hidden="true">·</span>{" "}
            <Link
              href="/minh-bach"
              className="hit-area inline-flex items-center font-medium whitespace-nowrap text-muted underline underline-offset-4 transition-colors duration-150 hover:text-fg"
            >
              {TRUST_LINE_LEGAL_LABEL}
            </Link>
          </>
        )}
      </span>
    </p>
  )
}
