import { notFound } from "next/navigation"

import {
  buildPublicGuideDetailOgCardModel,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderBrandOgCard,
} from "@/lib/og-cards"
import { findPublicGuideBySlug, PUBLIC_GUIDE_SLUGS, type PublicGuideId } from "@/lib/public-guides"

export const alt = "Hướng dẫn thiện nguyện minh bạch · Give.vn"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE
export const dynamicParams = false

export function generateStaticParams(): Array<{ slug: PublicGuideId }> {
  return PUBLIC_GUIDE_SLUGS.map((slug) => ({ slug }))
}

/**
 * Dedicated static-prerendered 1200x630 Open Graph card for each
 * `/huong-dan/[slug]` guide page (Give v107B, DOS/Give#1458).
 *
 * Security & caching invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero DB queries,
 *   zero PII).
 * - Enumerates all 4 canonical slugs via `generateStaticParams()` with
 *   `dynamicParams = false` and fails closed via `notFound()` for unknown slugs.
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function PublicGuideDetailOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const guide = findPublicGuideBySlug(slug)
  if (!guide) notFound()

  return renderBrandOgCard(buildPublicGuideDetailOgCardModel(guide), { cacheable: true })
}
