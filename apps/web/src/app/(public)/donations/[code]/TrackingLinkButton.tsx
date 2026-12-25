"use client"

import { useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"

const noSubscribe = () => () => {}

/**
 * Copies the guest's cross-device tracking link (DOS/Give#50, #785). Uses a
 * configured non-`*.vercel.app` canonical site origin when present, or prefers
 * the active custom host over a `*.vercel.app` preview alias.
 */
export function TrackingLinkButton({ path, origin: configuredOrigin }: { path: string; origin?: string }) {
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const origin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""
  return (
    <CopyButton
      value={`${origin}${path}`}
      label="Sao chép đường dẫn"
      name="theo dõi khoản ủng hộ"
      className="print:hidden"
    />
  )
}
