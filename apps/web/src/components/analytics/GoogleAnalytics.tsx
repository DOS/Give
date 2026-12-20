"use client"

import { usePathname } from "next/navigation"
import Script from "next/script"
import { useEffect, useRef } from "react"

import {
  buildGaInitScript,
  buildGaScriptSrc,
  isGaSuppressedPathname,
  normalizeGaPathname,
  parseGaMeasurementId,
  recordGaPageView,
} from "@/lib/analytics/ga4"

/**
 * Privacy-hardened Google Analytics 4 loader (DOS/Give#744).
 *
 * - Mounted by `RootLayout` strictly in Production when `NEXT_PUBLIC_GA_MEASUREMENT_ID`
 *   is valid, and strictly outside `/embed/*`.
 * - Suppresses script tags and `page_view` beacons on sensitive or authenticated routes
 *   (`/embed`, `/donations`, `/invites`, `/auth`, `/admin`, `/quan-ly`, `/me` and subpaths).
 * - Configures `gtag` with `anonymize_ip: true`, `allow_google_signals: false`,
 *   `allow_ad_personalization_signals: false`, and `send_page_view: false`, dispatching
 *   sanitized `page_view` events (without query strings or hashes) only on public paths.
 */
export function GoogleAnalytics({ measurementId }: { measurementId: string }) {
  const pathname = usePathname()
  const validId = parseGaMeasurementId(measurementId)
  const suppressed = isGaSuppressedPathname(pathname)
  const lastTrackedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!validId || suppressed) {
      lastTrackedKeyRef.current = null
      return
    }
    const cleanPath = normalizeGaPathname(pathname)
    if (!cleanPath) return
    const trackingKey = `${validId}:${cleanPath}`
    if (lastTrackedKeyRef.current === trackingKey) return
    lastTrackedKeyRef.current = trackingKey
    const origin = typeof window !== "undefined" ? window.location.origin : null
    recordGaPageView(validId, cleanPath, origin)
  }, [validId, pathname, suppressed])

  if (!validId || suppressed) return null

  const scriptSrc = buildGaScriptSrc(validId)
  const initScript = buildGaInitScript(validId)
  if (!scriptSrc || !initScript) return null

  return (
    <>
      <Script id="give-ga4-src" src={scriptSrc} strategy="afterInteractive" />
      <Script id="give-ga4-init" strategy="afterInteractive">
        {initScript}
      </Script>
    </>
  )
}
