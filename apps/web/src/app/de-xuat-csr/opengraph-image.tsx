import { buildCsrProposalOgCardModel, OG_IMAGE_CONTENT_TYPE, OG_IMAGE_SIZE, renderBrandOgCard } from "@/lib/og-cards"

export const alt = "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4) · Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

/**
 * Dedicated static-prerendered 1200x630 Open Graph card for `/de-xuat-csr`
 * (DOS/Give#553, hardened in Give v106E, DOS/Give#1450).
 *
 * Security & legal invariants:
 * - Zero SSRF: renders exclusively with bundled local Be Vietnam Pro TTFs and
 *   sanitized plain-Vietnamese text (zero outbound HTTP calls, zero PII).
 * - Strictly #1208 tax-neutral (never claims 20% CIT tax deductions or TT 96/2015).
 * - Public cache headers via `ogImageHeaders(true)` (`PUBLIC_COVER_CACHE`) + `nosniff`.
 */
export default async function CsrProposalOpenGraphImage() {
  return renderBrandOgCard(buildCsrProposalOgCardModel())
}
