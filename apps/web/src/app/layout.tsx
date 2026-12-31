import type { Metadata } from "next"
import { Be_Vietnam_Pro } from "next/font/google"
import { headers } from "next/headers"
import type { ReactNode } from "react"

import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics"
import { RingBoxScroll } from "@/components/layout/RingBoxScroll"
import { SiteFooter } from "@/components/layout/SiteFooter"
import { SiteHeader } from "@/components/layout/SiteHeader"
import { Toaster } from "@/components/ui/Toaster"
import { resolveGaMeasurementId } from "@/lib/analytics/ga4"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession, type Session } from "@/lib/auth/session"
import { EMBED_HEADER } from "@/lib/embed"
import { countUnreadNotices, unreadBadge } from "@/lib/notices"
import { dbAs } from "@/lib/supabase"
import { THEME_INIT_SCRIPT } from "@/lib/theme"
import { OPENSEARCH_MIME_TYPE, OPENSEARCH_PATH, OPENSEARCH_SHORT_NAME } from "@/lib/well-known"

import "./globals.css"

// Be Vietnam Pro: drawn for Vietnamese, so stacked diacritics (ễ, ặ, ỗ) keep
// their spacing at every weight. Self-hosted by next/font with metric-adjusted
// swap fallback; preload: false avoids 8 competing .woff2 Link preloads (DOS/Give#776).
const font = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: false,
  variable: "--font-be-vietnam-pro",
})

export const metadata: Metadata = {
  // Absolute base for Open Graph images such as /media/public/... covers; an
  // unset or malformed NEXT_PUBLIC_SITE_URL leaves Next's default.
  metadataBase: ((origin) => (origin ? new URL(origin) : undefined))(siteOrigin()),
  title: { default: "Give – Gây quỹ minh bạch", template: "%s · Give" },
  description: "Gây quỹ từ thiện và dự án sáng tạo, minh bạch từng đồng. Một sản phẩm của DOS.",
}

/** The header badge; never fails the page (no badge on any error). */
async function unreadNotices(session: Session): Promise<string | null> {
  try {
    return unreadBadge(await countUnreadNotices(dbAs(session.accessToken), session.user.id))
  } catch {
    return null
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Strictly before getSession() / unreadNotices(): proxy.ts sets this header
  // exclusively on lowercase `/embed` and `/embed/*` and strips it elsewhere so
  // embedded widgets never read cookies or serialize user PII in RSC payloads (DOS/Give#335).
  if ((await headers()).get(EMBED_HEADER) === "1") {
    return (
      <html lang="vi" className={font.variable}>
        <body className="flex min-h-dvh flex-col overflow-x-clip">
          <main id="main" className="w-full min-w-0 flex-1">
            {children}
          </main>
        </body>
      </html>
    )
  }

  const session = await getSession()
  const unread = session ? await unreadNotices(session) : null
  const gaMeasurementId = resolveGaMeasurementId(process.env)

  return (
    <html lang="vi" className={font.variable} suppressHydrationWarning>
      <head>
        {/* Static inline script (zero cookies/PII/network) prevents FOUC for saved dark/system themes (DOS/Give#1595). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <link rel="search" type={OPENSEARCH_MIME_TYPE} href={OPENSEARCH_PATH} title={OPENSEARCH_SHORT_NAME} />
      </head>
      <body className="flex min-h-dvh flex-col overflow-x-clip">
        <SiteHeader session={session} unread={unread} />
        <main id="main" className="w-full min-w-0 flex-1">
          {children}
        </main>
        <SiteFooter />
        <RingBoxScroll />
        <Toaster />
        {gaMeasurementId ? <GoogleAnalytics measurementId={gaMeasurementId} /> : null}
      </body>
    </html>
  )
}
