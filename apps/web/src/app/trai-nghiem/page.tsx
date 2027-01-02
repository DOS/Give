import type { Metadata } from "next"
import Link from "next/link"
import { permanentRedirect } from "next/navigation"

import { TypeBadge } from "@/components/badges"
import { ProductionTimelineCard } from "@/components/campaign/ProductionTimelineCard"
import { TransparentProductionTrustBlock } from "@/components/campaign/TransparentProductionTrustBlock"
import { SampleCampaignCard } from "@/components/demo/SampleCampaignCard"
import { SAMPLE_CARD_COVER_SIZES, SampleProjectCover } from "@/components/demo/SampleProjectCover"
import { ProgressBar } from "@/components/ProgressBar"
import { StretchGoalProgressCard } from "@/components/StretchGoalProgressCard"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { ClockIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import {
  DEMO_CAMPAIGN,
  demoCampaignHref,
  getDemoCampaignBySlug,
  resolveDemoCampaignSlug,
  SAMPLE_CAMPAIGNS,
  type DemoCampaignDataset,
} from "@/lib/demo-campaign"
import { formatVnd, progressPercent } from "@/lib/format"
import { buildBreadcrumbListJsonLd, safeJsonLd } from "@/lib/jsonld"

const HUB_TITLE = "Trải nghiệm dự án mẫu: Gọi vốn cộng đồng & Từ thiện"
const HUB_DESCRIPTION =
  "Khám phá dự án mẫu gọi vốn cộng đồng (Kỳ Sử Đại Việt) với ưu đãi Early Bird, mục tiêu mở rộng, lộ trình sản xuất & hóa đơn xưởng công khai cùng các chiến dịch từ thiện minh bạch trên Give.vn."

export const metadata: Metadata = {
  title: HUB_TITLE,
  description: HUB_DESCRIPTION,
  alternates: { canonical: "/trai-nghiem" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${HUB_TITLE} · Give`,
    description: HUB_DESCRIPTION,
    url: "/trai-nghiem",
    images: [
      {
        url: "/trai-nghiem/opengraph-image",
        width: 1200,
        height: 630,
        alt: HUB_TITLE,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${HUB_TITLE} · Give`,
    description: HUB_DESCRIPTION,
    images: ["/trai-nghiem/opengraph-image"],
  },
}

function buildDemoTimelineStages(dataset: DemoCampaignDataset) {
  const milestones = dataset.milestones
  return [
    {
      id: "prototype" as const,
      step: 1 as const,
      title: "Nguyên mẫu",
      subtitle: "Thiết kế & bản mẫu",
      status: "completed" as const,
      dateLabel: "Hoàn tất 10/2026",
      detail: milestones[0]?.title ?? null,
    },
    {
      id: "pilot" as const,
      step: 2 as const,
      title: "Sản xuất thử",
      subtitle: "Duyệt khuôn & màu in",
      status: "completed" as const,
      dateLabel: "Hoàn tất 11/2026",
      detail: "Đã ký chốt duyệt màu bản in mẫu tại xưởng.",
    },
    {
      id: "mass-production" as const,
      step: 3 as const,
      title: "Sản xuất hàng loạt",
      subtitle: "Chạy xưởng theo mốc",
      status: "active" as const,
      dateLabel: "Đang thực hiện",
      detail: milestones[1]?.title ?? null,
    },
    {
      id: "fulfillment" as const,
      step: 4 as const,
      title: "Đóng gói & Giao hàng",
      subtitle: "Kiểm kê & gửi quà",
      status: "upcoming" as const,
      dateLabel: "Dự kiến 01/2027",
      detail: milestones[2]?.title ?? null,
    },
  ]
}

/**
 * True HTTP 200 `/trai-nghiem` Hub Page (DOS/Give#1809).
 *
 * - Legacy `?du-an=<valid-slug-or-alias>` links still receive a 308
 *   `permanentRedirect` to `/trai-nghiem/<canonical-slug>`.
 * - Bare `/trai-nghiem` (indexed by `sitemap.ts`) and unknown `?du-an=` params
 *   render a crisp HTTP 200 showcase hub featuring the flagship Vietnamese
 *   Crowdfunding (`back`) demo FIRST (`ky-su-dai-viet`), alongside the flagship
 *   Charity (`give`) demo (`nuoc-sach-ban-may`) and all 6 sample projects.
 * - Zero DB queries, zero `Set-Cookie`, pure server-rendered demo showcase.
 */
export default async function DemoHubPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolved = searchParams ? await searchParams : {}
  const rawSlug = Array.isArray(resolved["du-an"]) ? resolved["du-an"][0] : resolved["du-an"]
  const canonicalSlug = resolveDemoCampaignSlug(rawSlug)

  if (canonicalSlug) {
    permanentRedirect(demoCampaignHref(canonicalSlug))
  }

  const flagshipBack = getDemoCampaignBySlug("ky-su-dai-viet")
  const flagshipGive = DEMO_CAMPAIGN
  const orderedProjects = [
    ...SAMPLE_CAMPAIGNS.filter((p) => p.overview.type === "back"),
    ...SAMPLE_CAMPAIGNS.filter((p) => p.overview.type === "give"),
  ]
  const backPct = progressPercent(flagshipBack.overview.totalResourcesVnd, flagshipBack.overview.goalVnd)
  const givePct = progressPercent(flagshipGive.overview.totalResourcesVnd, flagshipGive.overview.goalVnd)
  const hasEarlyBird = flagshipBack.rewardTiers.some((tier) => tier.isEarlyBird)
  const origin = siteOrigin()
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(origin, [
    { name: "Trang chủ", path: "/" },
    { name: "Trải nghiệm dự án mẫu", path: "/trai-nghiem" },
  ])

  return (
    <>
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}

      {/* Hero header */}
      <section className="border-b border-border bg-linear-to-b from-accent-soft/35 to-bg">
        <div className="container-page pt-10 pb-12 sm:pt-14 lg:pb-16">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" wrap icon={<ShieldIcon width={14} height={14} />}>
              Dự án mẫu · Không chuyển tiền thật
            </Badge>
            <Badge tone="brand">0% phí nền tảng</Badge>
          </div>
          <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">
            Trải nghiệm gọi vốn cộng đồng &amp; từ thiện minh bạch
          </h1>
          <p className="mt-3 max-w-[68ch] text-muted">
            Chọn một dự án mẫu để tự tay xem bảng so sánh gói quà, mục tiêu mở rộng, lộ trình sản xuất &amp; hóa đơn
            xưởng công khai, đối ứng CSR 1:1 và sao kê ngân hàng tự động.
          </p>
        </div>
      </section>

      {/* Flagship Crowdfunding Demo FIRST */}
      <section aria-labelledby="flagship-back-heading" data-hub-flagship-back className="container-page pt-12 lg:pt-16">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type="back" size="md" />
          <Badge tone="accent" icon={<SparkIcon width={12} height={12} />}>
            Dự án gọi vốn nổi bật
          </Badge>
          {hasEarlyBird && (
            <Badge tone="warning" icon={<ClockIcon width={12} height={12} />}>
              Có ưu đãi Early Bird
            </Badge>
          )}
        </div>

        <article className="mt-4 grid gap-6 card p-4 sm:p-6 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 overflow-hidden rounded-md bg-surface lg:col-span-6">
            <SampleProjectCover
              slug={flagshipBack.overview.slug}
              alt={flagshipBack.overview.title}
              variant="hero"
              priority
            />
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:col-span-6">
            <div>
              <h2 id="flagship-back-heading" className="text-h2 text-fg">
                {flagshipBack.overview.shortTitle}
              </h2>
              <p className="mt-2 text-sm text-muted">{flagshipBack.overview.summary}</p>
            </div>

            <div>
              <p className="text-figure text-fg tabular-nums">{formatVnd(flagshipBack.overview.totalResourcesVnd)}</p>
              <p className="mt-1 text-sm text-muted tabular-nums">
                Đã cam kết / mục tiêu{" "}
                <span className="font-semibold text-fg">{formatVnd(flagshipBack.overview.goalVnd)}</span> ·{" "}
                <span className="font-semibold text-accent">{backPct}%</span> · {flagshipBack.overview.supportersCount}{" "}
                người đồng hành
              </p>
              <ProgressBar
                percent={backPct}
                size="md"
                label={`Tiến độ ${flagshipBack.overview.shortTitle}: ${backPct}%`}
                className="mt-3"
              />
            </div>

            {flagshipBack.overview.stretchGoalVnd && (
              <StretchGoalProgressCard
                goalAmount={flagshipBack.overview.goalVnd}
                stretchGoalAmount={flagshipBack.overview.stretchGoalVnd}
                committedAmount={flagshipBack.overview.totalResourcesVnd}
              />
            )}

            <ul className="grid gap-2 text-sm text-muted sm:grid-cols-2">
              <li>
                <span className="font-semibold text-fg tabular-nums">{flagshipBack.rewardTiers.length} gói quà</span>{" "}
                (gồm gói Combo &amp; Early Bird)
              </li>
              <li>
                <span className="font-semibold text-fg tabular-nums">
                  {flagshipBack.milestones.length} mốc sản xuất
                </span>{" "}
                kèm hóa đơn xưởng
              </li>
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ButtonLink href={demoCampaignHref(flagshipBack.overview.slug)} size="lg">
                Khám phá dự án gọi vốn
              </ButtonLink>
              <Link
                href="/tao-chien-dich?loai=back"
                className="inline-flex min-h-11 items-center text-sm link font-semibold"
              >
                Tạo dự án tương tự →
              </Link>
            </div>
          </div>
        </article>

        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <ProductionTimelineCard stages={buildDemoTimelineStages(flagshipBack)} headingLevel={3} />
          </div>
          <div className="min-w-0 lg:col-span-5">
            <TransparentProductionTrustBlock
              goalAmount={flagshipBack.overview.goalVnd}
              deliveryWindowLabel="tháng 01/2027"
              customRiskNote={flagshipBack.transparentProductionNote}
              headingLevel={3}
            />
          </div>
        </div>
      </section>

      {/* Flagship Charity Demo alongside */}
      <section aria-labelledby="flagship-give-heading" data-hub-flagship-give className="container-page pt-12 lg:pt-16">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type="give" size="md" />
          <Badge tone="brand">CSR 1:1 đối ứng · Hồ sơ Nghị định 93</Badge>
        </div>

        <article className="mt-4 grid gap-6 card p-4 sm:p-6 lg:grid-cols-12 lg:items-center">
          <div className="min-w-0 overflow-hidden rounded-md bg-surface lg:col-span-5">
            <SampleProjectCover slug={flagshipGive.overview.slug} alt={flagshipGive.overview.title} variant="hero" />
          </div>

          <div className="flex min-w-0 flex-col gap-3 lg:col-span-7">
            <h2 id="flagship-give-heading" className="text-h2 text-fg">
              {flagshipGive.overview.shortTitle}
            </h2>
            <p className="text-sm text-muted">{flagshipGive.overview.summary}</p>
            <p className="text-sm text-muted tabular-nums">
              <span className="font-bold text-fg">{formatVnd(flagshipGive.overview.totalResourcesVnd)}</span> /{" "}
              {formatVnd(flagshipGive.overview.goalVnd)} ({givePct}%) · {flagshipGive.overview.supportersCount} lượt ủng
              hộ ·{" "}
              <span className="font-semibold text-primary">
                Đối ứng 1:1: {formatVnd(flagshipGive.overview.sponsorMatchedVnd)}
              </span>
            </p>
            <ProgressBar
              percent={givePct}
              size="sm"
              label={`Tiến độ ${flagshipGive.overview.shortTitle}: ${givePct}%`}
            />
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ButtonLink href={demoCampaignHref(flagshipGive.overview.slug)} variant="secondary" size="md">
                Xem chiến dịch từ thiện mẫu
              </ButtonLink>
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center text-sm link">
                Thử đối soát sao kê →
              </Link>
            </div>
          </div>
        </article>
      </section>

      {/* All 6 sample projects: back first, give second */}
      <section aria-labelledby="all-demos-heading" className="container-page pt-12 pb-16 lg:pt-16 lg:pb-24">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="all-demos-heading" className="text-h2 text-fg">
            Tất cả 6 dự án mẫu trên Give
          </h2>
          <p className="text-sm text-muted">2 dự án gọi vốn sáng tạo · 4 chiến dịch từ thiện</p>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {orderedProjects.map((dataset) => (
            <SampleCampaignCard
              key={dataset.overview.slug}
              dataset={dataset}
              priority={false}
              sizes={SAMPLE_CARD_COVER_SIZES}
            />
          ))}
        </div>
      </section>
    </>
  )
}
