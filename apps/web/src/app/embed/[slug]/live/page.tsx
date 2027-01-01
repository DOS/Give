import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { parseLiveOverlayOptions } from "@/lib/live-overlay"
import { loadLiveOverlayPayload } from "@/lib/live-overlay-server"
import { dbAs } from "@/lib/supabase"

import { LiveOverlayClient } from "./LiveOverlayClient"

export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const payload = await loadLiveOverlayPayload(dbAs(), (await params).slug)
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
 * - Inherits `Content-Security-Policy: frame-ancestors *` and omitted
 *   `X-Frame-Options` from `/embed/:path*` in `next.config.ts`.
 * - `robots: { index: false, follow: false }`, true `notFound()` for unknown,
 *   private, unlisted, or pre-launch (`approved`) campaigns.
 * - Decree 13 zero-PII payload only (safe display names or `"Nhà hảo tâm ẩn danh"`).
 * - Zero `loading.tsx` inside `/embed/[slug]/live/`.
 */
export default async function EmbedLiveOverlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const payload = await loadLiveOverlayPayload(dbAs(), (await params).slug)
  if (!payload) notFound()

  const options = parseLiveOverlayOptions(searchParams ? await searchParams : {})

  return <LiveOverlayClient initialPayload={payload} options={options} />
}
