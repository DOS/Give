import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { parseLiveOverlayOptions } from "@/lib/live-overlay"
import { loadLiveOverlayPayload } from "@/lib/live-overlay-server"
import { dbAs } from "@/lib/supabase"

import { LiveOverlayClient } from "./LiveOverlayClient"

export const dynamic = "force-dynamic"

// Deduplicates DB reads between generateMetadata() and EmbedLiveOverlayPage().
const getCachedLiveOverlayPayload = cache(async (slug: string) => {
  return loadLiveOverlayPayload(dbAs(), slug)
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const payload = await getCachedLiveOverlayPayload((await params).slug)
  if (!payload) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  return {
    title: `${payload.title} (OBS Live)`,
    robots: { index: false, follow: false },
  }
}

/**
 * Transparent-capable OBS / livestream donation ticker overlay
 * (`/embed/[slug]/live`, DOS/Give#1777).
 *
 * Security & privacy invariants:
 * - Zero `getSession()`, zero cookie reads, zero `Set-Cookie`, zero `dbService()`.
 * - Inherits `Content-Security-Policy: frame-ancestors *`, `X-Robots-Tag: noindex, nofollow`,
 *   and omitted `X-Frame-Options` from `/embed/:path*` in `next.config.ts`.
 * - True HTTP `404`: parent `/embed/[slug]` widget lives inside `(widget)/` so
 *   zero `loading.tsx` wraps `/embed/[slug]/live` (`#1547`).
 * - Decree 13 zero-PII payload only (safe display names or `"Nhà hảo tâm ẩn danh"`).
 */
export default async function EmbedLiveOverlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const payload = await getCachedLiveOverlayPayload((await params).slug)
  if (!payload) notFound()

  const options = parseLiveOverlayOptions(searchParams ? await searchParams : {})

  return <LiveOverlayClient initialPayload={payload} options={options} />
}
