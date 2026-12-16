import Image from "next/image"

import type { DemoProjectSlug } from "@/lib/demo-campaign-cards"
import { cn } from "@/lib/utils"

export interface SampleProjectCoverAsset {
  src: string
  alt: string
}

export type SampleProjectCoverVariant = "card" | "hero"

/**
 * Local 16:9 photorealistic Vietnamese editorial cover photography for all 6
 * sample projects (DOS/Give#671). Served from `apps/web/public/images/demo/`
 * and allowed through `next.config.ts` `images.localPatterns`.
 */
export const SAMPLE_PROJECT_COVERS: Readonly<Record<DemoProjectSlug, SampleProjectCoverAsset>> = {
  "nuoc-sach-ban-may": {
    src: "/images/demo/nuoc-sach-ban-may.jpg",
    alt: "Hệ thống cấp nước sạch tại bản vùng cao Bản Mây",
  },
  "bua-com-vung-cao": {
    src: "/images/demo/bua-com-vung-cao.jpg",
    alt: "Bữa cơm dinh dưỡng cho học sinh điểm trường vùng cao Mường Tè",
  },
  "nhip-cau-dan-sinh": {
    src: "/images/demo/nhip-cau-dan-sinh.jpg",
    alt: "Cầu treo dân sinh vượt suối tại bản vùng cao Nậm Păm",
  },
  "anh-sang-hoc-duong": {
    src: "/images/demo/anh-sang-hoc-duong.jpg",
    alt: "Học sinh vùng sâu được khám và chăm sóc thị lực học đường",
  },
  "ky-su-dai-viet": {
    src: "/images/demo/ky-su-dai-viet.jpg",
    alt: "Bộ trò chơi boardgame lịch sử tương tác Kỳ Sử Đại Việt thời Trần",
  },
  "lang-gom-cham": {
    src: "/images/demo/lang-gom-cham.jpg",
    alt: "Nghệ nhân chế tác gốm thủ công tại làng gốm Chăm Bàu Trúc",
  },
}

/**
 * Tight gutter-aware responsive `sizes` matching `DESIGN.md` 2.1/2.2
 * (`--container-max: 1200px`, outer padding `16px` `<640px`, `24px` `640..1023px`,
 * `32px` `>=1024px` -> `1264px` max outer viewport, DOS/Give#786).
 */
export const SAMPLE_CARD_COVER_SIZES =
  "(min-width: 1264px) 384px, (min-width: 1024px) calc((100vw - 112px) / 3), (min-width: 640px) calc(50vw - 36px), calc(100vw - 32px)"

export const SAMPLE_HERO_COVER_SIZES =
  "(min-width: 1264px) 792px, (min-width: 1024px) calc((100vw - 64px) * 2 / 3 - 8px), (min-width: 640px) calc(100vw - 48px), calc(100vw - 32px)"

export const SAMPLE_FEATURED_RECEIPT_COVER_SIZES =
  "(min-width: 1264px) 384px, (min-width: 1024px) calc((100vw - 112px) / 3), (min-width: 768px) calc(62.5vw - 36px), (min-width: 640px) calc(75vw - 40px), calc(100vw - 32px)"

export interface SampleProjectCoverProps {
  slug: DemoProjectSlug
  alt?: string
  /** Layout preset used when `sizes` is omitted (`"card"` by default). */
  variant?: SampleProjectCoverVariant
  /** Elevates loading priority (`fetchpriority="high"`, eager) for above-the-fold LCP covers. */
  priority?: boolean
  sizes?: string
  className?: string
}

export function SampleProjectCover({
  slug,
  alt,
  variant = "card",
  priority,
  sizes,
  className,
}: SampleProjectCoverProps) {
  const cover = SAMPLE_PROJECT_COVERS[slug]
  const resolvedSizes = sizes ?? (variant === "hero" ? SAMPLE_HERO_COVER_SIZES : SAMPLE_CARD_COVER_SIZES)

  return (
    <div data-sample-cover={slug} className={cn("relative aspect-video w-full overflow-hidden bg-surface", className)}>
      <Image
        src={cover.src}
        alt={alt ?? cover.alt}
        fill
        sizes={resolvedSizes}
        priority={priority}
        fetchPriority={priority ? "high" : undefined}
        loading={priority ? undefined : "lazy"}
        className="object-cover"
      />
    </div>
  )
}
