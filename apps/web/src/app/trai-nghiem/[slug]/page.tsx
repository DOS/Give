import type { Metadata } from "next"
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import { ViewTransition } from "react"

import { TypeBadge } from "@/components/badges"
import { CrowdfundingPressKitSection } from "@/components/campaign/CrowdfundingPressKitSection"
import { LazyTransparencyProofCardButton } from "@/components/campaign/LazyTransparencyProofCardButton"
import { StickyAside } from "@/components/campaign/StickyAside"
import { CopyButton } from "@/components/CopyButton"
import { DemoRecentDonorsCard } from "@/components/demo/DemoRecentDonorsCard"
import { sampleCoverTransitionName } from "@/components/demo/SampleCampaignCard"
import { SampleProjectCover } from "@/components/demo/SampleProjectCover"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { CheckBadgeIcon, ClockIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { siteOrigin } from "@/lib/auth/origin"
import {
  buildCampaignShareCaption,
  CAMPAIGN_SHARE_CAPTION_COPY_LABEL,
  CAMPAIGN_SHARE_CAPTION_TOAST_LABEL,
} from "@/lib/campaign-share-caption"
import { buildCreateFromDemoHref } from "@/lib/campaign-starter-templates"
import {
  DEMO_CAMPAIGN,
  demoCampaignHref,
  findDemoCampaignBySlug,
  resolveDemoCampaignSlug,
  SAMPLE_CAMPAIGN_SLUGS,
  SAMPLE_CAMPAIGNS,
  type DemoProjectSlug,
} from "@/lib/demo-campaign"
import { formatVnd, progressPercent } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildDemoCampaignJsonLd, safeJsonLd } from "@/lib/jsonld"
import { cn } from "@/lib/utils"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { DemoMobileActionBar, DemoShowcase } from "../DemoShowcase"

const PAGE_DESCRIPTION =
  "Trải nghiệm trực tiếp cơ chế minh bạch của Give.vn trong 60 giây: câu chuyện dự án chi tiết, mô phỏng tài trợ đối ứng 1:1, lọc sao kê ngân hàng tức thì, chứng từ giải ngân theo mốc và Hồ sơ Nghị định 93/2021."

export function generateStaticParams(): Array<{ slug: DemoProjectSlug }> {
  return SAMPLE_CAMPAIGN_SLUGS.map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const dataset = findDemoCampaignBySlug(slug)
  if (!dataset) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const { overview } = dataset
  const isDefault = overview.slug === DEMO_CAMPAIGN.overview.slug
  const canonicalUrl = demoCampaignHref(overview.slug)
  const ogImageUrl = `/trai-nghiem/${encodeURIComponent(overview.slug)}/opengraph-image`
  const realtime = getPublicTingeeRealtimeSummary()
  const defaultDescription = realtime.isRealtimeEnabled
    ? `Trải nghiệm trực tiếp cơ chế minh bạch của Give.vn trong 60 giây: câu chuyện dự án chi tiết, mô phỏng đối soát tự động dưới 60 giây (${realtime.scopePhrase}) & tài trợ đối ứng 1:1, lọc sao kê ngân hàng tức thì, chứng từ giải ngân theo mốc và Hồ sơ Nghị định 93/2021.`
    : PAGE_DESCRIPTION
  const description = isDefault ? defaultDescription : overview.summary
  const socialTitle = `${overview.title} · Give`

  return {
    title: overview.title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: socialTitle,
      description,
      url: canonicalUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: overview.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [ogImageUrl],
    },
  }
}

const SWITCHER_LABELS: Readonly<Record<DemoProjectSlug, string>> = {
  "nuoc-sach-ban-may": "Nước sạch Bản Mây",
  "bua-com-vung-cao": "Bữa cơm Mường Tè",
  "nhip-cau-dan-sinh": "Cầu treo Nậm Păm",
  "anh-sang-hoc-duong": "Ánh sáng học đường",
  "ky-su-dai-viet": "Kỳ Sử Đại Việt",
  "lang-gom-cham": "Gốm Chăm Bàu Trúc",
}

/**
 * Clean-URL Multi-Project Interactive Campaign Showcase (`/trai-nghiem/[slug]`,
 * DOS/Give#520, #536, #671, #761 & #984).
 *
 * Strict invariants:
 * - Zero database queries (100% pure in-memory illustrative datasets).
 * - Each project title carries `(Dự án mẫu)` directly, while the QR/account preview
 *   strictly preserves non-payment safety (fake bank account & non-scannable QR).
 * - Single `container-page`, semantic tokens only, zero nested bordered cards,
 *   1 primary CTA per screen region, sequential heading hierarchy (`h1` -> `h2` -> `h3` -> `h4`).
 */
export default async function DemoCampaignSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const dataset = findDemoCampaignBySlug(slug)
  if (!dataset) {
    const aliasSlug = resolveDemoCampaignSlug(slug)
    if (aliasSlug) {
      permanentRedirect(demoCampaignHref(aliasSlug))
    }
    notFound()
  }
  if (dataset.overview.slug !== slug) {
    permanentRedirect(demoCampaignHref(dataset.overview.slug))
  }

  const { overview, statementRows, rewardTiers, productionStages } = dataset
  const realtime = getPublicTingeeRealtimeSummary()
  const isGive = overview.type === "give"
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const reconciledCount = statementRows.filter((r) => r.reconciliationStatus === "reconciled").length
  const heroCoverTransitionName = sampleCoverTransitionName(overview.slug)
  const origin = siteOrigin()
  const canonicalPath = demoCampaignHref(overview.slug)
  const createFromDemoHref = buildCreateFromDemoHref(overview.slug)
  const availableDemoTiers = !isGive
    ? rewardTiers
        .filter((tier) => tier.limitedSlots === null || tier.backersCount < tier.limitedSlots)
        .toSorted((a, b) => Number(b.isEarlyBird === true) - Number(a.isEarlyBird === true))
    : []
  const demoPressKitInput = !isGive
    ? {
        title: overview.title,
        slug: overview.slug,
        type: overview.type,
        status: "live" as const,
        summary: overview.summary,
        categoryLabel: overview.categoryLabel,
        goalVnd: overview.goalVnd,
        stretchGoalVnd: overview.stretchGoalVnd ?? null,
        raisedVnd: overview.totalResourcesVnd,
        backersCount: overview.supportersCount,
        periodLabel: overview.periodLabel,
        hasActiveTiers: availableDemoTiers.length > 0,
        earlyBirdAvailable: availableDemoTiers.some((tier) => tier.isEarlyBird === true),
        rewardTiers: availableDemoTiers.slice(0, 3).map((tier) => ({
          title: tier.title,
          amountVnd: tier.amountVnd,
          isEarlyBird: tier.isEarlyBird === true,
          deliveryLabel: tier.deliveryLabel,
          remainingSlots: tier.limitedSlots !== null ? Math.max(0, tier.limitedSlots - tier.backersCount) : null,
          quantityLimit: tier.limitedSlots,
        })),
        milestones: (productionStages ?? []).map((stage) => ({
          title: stage.title,
          dateLabel: stage.dateLabel,
          detail: stage.detail,
        })),
        isDemo: true,
        origin,
      }
    : null
  const demoShareCaption = buildCampaignShareCaption({
    title: overview.title,
    slug: overview.slug,
    campaignType: overview.type,
    isDemo: true,
    goalVnd: overview.goalVnd,
    raisedVnd: overview.totalResourcesVnd,
    origin,
  })
  const demoOrganizerKind = overview.organizerKindLabel.toLowerCase().includes("cá nhân")
    ? "individual"
    : "organization"
  const demoJsonLd = buildDemoCampaignJsonLd({
    origin,
    slug: overview.slug,
    title: overview.title,
    summary: overview.summary,
    organizerName: overview.organizerName,
    organizerKind: demoOrganizerKind,
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(origin, [
    { name: "Trang chủ", path: "/" },
    { name: overview.title, path: canonicalPath },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(demoJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      <article>
        {/* Above-the-fold 8/4 Campaign Detail Hero + Sticky Fundraising & Donors Rail */}
        <section className="border-b border-border">
          <div className="container-page pt-6 pb-12 sm:pt-8 lg:pb-16">
            {/* 6-Project Switcher bar */}
            <div className="flex flex-col gap-2 pb-6 lg:flex-row lg:items-center lg:gap-4">
              <p className="shrink-0 text-sm font-medium text-muted">Chọn dự án mẫu (4 từ thiện · 2 sáng tạo):</p>
              <nav aria-label="Chọn dự án để xem" data-demo-project-switcher className="min-w-0 flex-1">
                <ScrollRow ringRoom fadeClassName="" wrapClassName="-my-1" className="gap-2 py-1">
                  {SAMPLE_CAMPAIGNS.map((project) => {
                    const active = project.overview.slug === overview.slug
                    const isProjectBack = project.overview.type === "back"
                    return (
                      <Link
                        key={project.overview.slug}
                        href={demoCampaignHref(project.overview.slug)}
                        aria-current={active ? "page" : undefined}
                        data-demo-switcher-item={project.overview.slug}
                        className={cn(
                          "inline-flex min-h-11 shrink-0 items-center gap-2 rounded px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                          "outline-none focus:outline-none",
                          "focus-visible:outline-solid",
                          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                          active
                            ? isProjectBack
                              ? "bg-accent-soft text-accent"
                              : "bg-primary-soft text-primary"
                            : "bg-surface text-fg hover:bg-border"
                        )}
                      >
                        <span
                          className={cn("size-2 shrink-0 rounded-[2px]", isProjectBack ? "bg-accent" : "bg-primary")}
                          aria-hidden="true"
                        />
                        <span>{SWITCHER_LABELS[project.overview.slug]}</span>
                      </Link>
                    )
                  })}
                </ScrollRow>
              </nav>
            </div>

            {/* The 1fr row takes the extra height of the taller right rail, so no gap opens above the cover. */}
            <div className="grid-page items-start gap-y-6 lg:grid-rows-[auto_1fr]">
              {/* Row 1 (Main 8 cols): Title, Summary, Organizer */}
              <header className="col-span-full min-w-0 lg:col-span-8">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <TypeBadge type={overview.type} />
                  <Badge tone={isGive ? "brand" : "accent"} wrap icon={<CheckBadgeIcon width={14} height={14} />}>
                    {overview.organizerKindLabel}
                  </Badge>
                  <Badge tone="neutral">{overview.periodLabel}</Badge>
                </div>
                <h1 className="mt-3 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{overview.title}</h1>
                <p className="mt-3 max-w-[68ch] text-muted">{overview.summary}</p>
                <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                  <span className="font-semibold text-fg">{overview.organizerName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{overview.locationLabel}</span>
                </p>
              </header>

              {/* Row 2 (Main 8 cols): Real 16:9 Editorial Campaign Cover */}
              <div
                data-cover-transition={heroCoverTransitionName}
                className="col-span-full min-w-0 overflow-hidden rounded-md bg-surface lg:col-span-8 lg:row-start-2"
              >
                <ViewTransition name={heroCoverTransitionName} share="give-cover-morph" default="none">
                  <SampleProjectCover slug={overview.slug} alt={overview.title} variant="hero" priority />
                </ViewTransition>
              </div>

              {/* Sticky Right Rail (4 cols on desktop): Funding Box + Sibling Recent/Top Donors Card */}
              <StickyAside className="col-span-full min-w-0 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1 lg:self-start">
                <aside
                  aria-label={isGive ? "Tiến độ gây quỹ và ủng hộ thử" : "Tiến độ dự án và ủng hộ thử"}
                  data-demo-funding-box
                  className="card p-4 sm:p-6 lg:shadow-float"
                >
                  <p className="text-figure text-fg tabular-nums">{formatVnd(overview.totalResourcesVnd)}</p>
                  <p className="mt-1 text-sm text-muted tabular-nums">
                    {isGive ? "Đã nhận" : "Đã cam kết"} / mục tiêu{" "}
                    <span className="font-semibold text-fg">{formatVnd(overview.goalVnd)}</span> ·{" "}
                    <span className="font-semibold text-primary">{goalPct}%</span>
                  </p>

                  <ProgressBar
                    percent={goalPct}
                    label={`Tiến độ nguồn lực ${overview.shortTitle}: ${goalPct}%`}
                    size="md"
                    className="mt-4"
                  />

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4">
                    <div className="min-w-0">
                      <dt className="text-sm text-muted">Đạt mục tiêu</dt>
                      <dd className="mt-1 text-lg font-bold text-fg tabular-nums">{goalPct}%</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-sm text-muted">{isGive ? "Lượt ủng hộ" : "Đồng hành"}</dt>
                      <dd className="mt-1 text-lg font-bold text-fg tabular-nums">{overview.supportersCount}</dd>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <dt className="text-sm text-muted">Thời hạn</dt>
                      <dd
                        data-demo-deadline
                        className="mt-1 text-base font-bold whitespace-nowrap text-fg tabular-nums"
                      >
                        {overview.daysRemainingLabel}
                      </dd>
                    </div>
                  </dl>

                  <div
                    className={cn(
                      "mt-4 flex items-center gap-2 rounded px-3 py-2 text-sm font-semibold",
                      isGive ? "bg-primary-soft text-primary" : "bg-accent-soft text-accent"
                    )}
                  >
                    <SparkIcon width={16} height={16} className="shrink-0" />
                    <span className="min-w-0 tabular-nums">
                      {isGive
                        ? overview.sponsorMatchedVnd > 0
                          ? `Đối ứng 1:1 thực nhận: ${formatVnd(overview.sponsorMatchedVnd)}`
                          : "Sẵn sàng thử mô phỏng đối ứng 1:1"
                        : `${rewardTiers.length} gói quà tri ân · Chỉ chuyển tiền khi đạt 100%`}
                    </span>
                  </div>

                  <div className="mt-6 space-y-2">
                    <ButtonLink href="#trai-nghiem" size="lg" full data-demo-hero-cta>
                      Ủng hộ thử ngay
                    </ButtonLink>
                    <LazyTransparencyProofCardButton
                      data={{
                        slug: overview.slug,
                        title: overview.title,
                        organizerName: overview.organizerName,
                        organizerVerified: true,
                        campaignType: overview.type,
                        raisedVnd: overview.totalResourcesVnd,
                        goalVnd: overview.goalVnd,
                        supportersCount: overview.supportersCount,
                        reconciledCount,
                        isSample: true,
                        origin,
                      }}
                      label="Thẻ minh bạch"
                      variant="secondary"
                      full
                    />
                    {demoShareCaption && (
                      <CopyButton
                        value={demoShareCaption}
                        label={CAMPAIGN_SHARE_CAPTION_COPY_LABEL}
                        toastLabel={CAMPAIGN_SHARE_CAPTION_TOAST_LABEL}
                        data-share-action="campaign-caption"
                        className="min-h-11 w-full print:hidden"
                      />
                    )}
                    <div className="flex flex-col pt-1 text-sm">
                      <Link
                        href={createFromDemoHref}
                        data-demo-create-similar-cta
                        className="inline-flex min-h-11 items-center justify-center link font-semibold"
                      >
                        Tạo chiến dịch giống mẫu này
                      </Link>
                      {!isGive && (
                        <Link
                          href="/huong-dan/nguoi-ung-ho-goi-von"
                          data-backer-safety-guide-link
                          className="inline-flex min-h-11 items-center justify-center link print:hidden"
                        >
                          Cách gọi vốn cộng đồng hoạt động an toàn?
                        </Link>
                      )}
                      <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
                        Thử đối soát file sao kê ngân hàng
                      </Link>
                      <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
                        Tài trợ đối ứng CSR
                      </Link>
                    </div>
                  </div>

                  <div className="mt-4 flex items-start gap-3 border-t border-border pt-4 text-sm">
                    <ShieldIcon width={16} height={16} className="mt-1 shrink-0 text-primary" />
                    <p className="min-w-0 text-muted tabular-nums">
                      <strong className="font-semibold text-fg">Không giữ tiền · 0% phí</strong> · {reconciledCount}/
                      {statementRows.length} giao dịch đã xác nhận, {overview.needsReviewCount} chờ xác nhận.
                    </p>
                  </div>
                </aside>

                <DemoRecentDonorsCard
                  slug={overview.slug}
                  projectShortTitle={overview.shortTitle}
                  isBack={!isGive}
                  initialStatementRows={statementRows}
                />
              </StickyAside>
            </div>
          </div>
        </section>

        {/* Interactive 4-Tab Campaign Showcase */}
        <section
          id="trai-nghiem"
          aria-labelledby="demo-interactive-heading"
          className="container-page scroll-mt-24 pt-12 pb-16 lg:pt-16 lg:pb-24"
        >
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="demo-interactive-heading" className="text-h2">
              Minh bạch dự án
            </h2>
            <div data-demo-realtime-scope className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-muted">
              {realtime.isRealtimeEnabled ? (
                <>
                  <Badge tone="brand" icon={<ClockIcon width={14} height={14} />}>
                    Tự cập nhật &lt;60 giây
                  </Badge>
                  <InfoTip label="Giải thích cơ chế tự cập nhật dưới 60 giây trên Give.vn">
                    Chiến dịch thật tự cập nhật dưới 60 giây cho {realtime.scopePhrase} ({realtime.breakdownText}), giữ
                    nguyên nguyên tắc không giữ tiền và 0% phí nền tảng. Các ngân hàng Việt Nam khác hỗ trợ tải lên sao
                    kê CSV/Excel để đối chiếu công khai.
                  </InfoTip>
                </>
              ) : (
                <>
                  <Badge tone="neutral" wrap>
                    Sao kê công khai · Ngân hàng Việt Nam
                  </Badge>
                  <InfoTip label="Giải thích cơ chế công khai sao kê ngân hàng trên Give.vn">
                    Chiến dịch thật đối chiếu sao kê CSV/Excel trực tiếp từ tài khoản ngân hàng của chiến dịch theo mã
                    chuyển khoản GV…, không giữ tiền trung gian.
                  </InfoTip>
                </>
              )}
            </div>
          </div>

          <div className="mt-6">
            <DemoShowcase key={overview.slug} dataset={dataset} realtimeSummary={realtime} />
          </div>
        </section>

        {demoPressKitInput && (
          <div className="border-t border-border print:hidden">
            <div className="container-page py-12 lg:py-16">
              <CrowdfundingPressKitSection
                key={overview.slug}
                input={demoPressKitInput}
                headingLevel="h2"
                variant="demo"
              />
            </div>
          </div>
        )}

        <DemoMobileActionBar dataset={dataset} />
      </article>

      {/* Bottom conversion strip */}
      <section aria-labelledby="demo-next-steps-heading" className="border-t border-border bg-surface print:hidden">
        <div className="container-page py-16 lg:py-24">
          <h2 id="demo-next-steps-heading" className="text-h2">
            Sẵn sàng áp dụng chuẩn minh bạch này cho chiến dịch thật?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khởi tạo chiến dịch miễn phí không trích phí từ thiện, thử kiểm tra file sao kê ngân hàng Việt Nam, hoặc
            đồng hành cùng Give.vn cho chương trình tài trợ đối ứng 1:1.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href={createFromDemoHref} size="lg" data-demo-bottom-create-cta className="max-sm:w-full">
              Tạo chiến dịch giống mẫu này
            </ButtonLink>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Thử đối soát file sao kê ngân hàng
            </Link>
            <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
              Đăng ký tài trợ đối ứng CSR
            </Link>
            <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
              Xem gói dành cho Tổ chức
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
