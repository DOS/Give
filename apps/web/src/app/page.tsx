import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { CampaignCard } from "@/components/CampaignCard"
import { SampleFeaturedReceipt } from "@/components/demo/SampleFeaturedReceipt"
import { SampleShowcaseStrip } from "@/components/demo/SampleShowcaseStrip"
import { FeaturedReceipt } from "@/components/home/FeaturedReceipt"
import { MoneyFlowDiagram } from "@/components/home/MoneyFlowDiagram"
import { ButtonLink } from "@/components/ui/Button"
import { CheckBadgeIcon, HeartIcon, LedgerIcon, SparkIcon } from "@/components/ui/icons"
import { TrustLine } from "@/components/ui/TrustLine"
import { siteOrigin } from "@/lib/auth/origin"
import {
  DEFAULT_DISCOVERY,
  discoveryHref,
  listPublicCampaigns,
  type Db,
  type DiscoverySort,
  type ListedCampaign,
} from "@/lib/campaigns"
import { DEMO_CAMPAIGN } from "@/lib/demo-campaign"
import { homeSections } from "@/lib/home"
import { buildOrganizationJsonLd, buildWebsiteJsonLd, safeJsonLd } from "@/lib/jsonld"
import type { PublicSponsorMatchBadge } from "@/lib/sponsor-matching"
import { filterSponsorMatchCandidateIds, listPublicSponsorMatchBadges } from "@/lib/sponsor-matching.server"
import { listMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

import { filterActiveLiveCampaigns } from "./chien-dich/explore-filters"

export function generateMetadata(): Metadata {
  const title = "Give – Gây quỹ minh bạch"
  const description =
    "Gây quỹ từ thiện và dự án sáng tạo 0% phí nền tảng. Tiền đi thẳng vào tài khoản chiến dịch, ai cũng xem được từng đồng sao kê. Một sản phẩm của DOS."

  return {
    description,
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title,
      description,
      url: "/",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Give – Gây quỹ minh bạch, từng đồng đều có sao kê",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  }
}

const LOGIN_ERRORS: Record<string, string> = {
  denied: "Bạn đã hủy đăng nhập.",
  state: "Phiên đăng nhập đã hết hạn. Hãy thử lại.",
  tokens: "Không nhận được phiên đăng nhập từ DOS.Me. Hãy thử lại.",
  exchange: "Đăng nhập DOS.Me không thành công. Hãy thử lại.",
  unavailable: "Đăng nhập DOS.Me chưa được cấu hình trên môi trường này.",
}

const ROLE_QUICK_PATHS: readonly {
  id: "donor" | "organizer" | "csr"
  title: string
  summary: string
  links: readonly { href: string; label: string }[]
}[] = [
  {
    id: "donor",
    title: "Người ủng hộ",
    summary: "Xem chiến dịch đang mở và tự kiểm tra minh bạch miễn phí trước khi chuyển tiền.",
    links: [
      { href: "/chien-dich", label: "Xem chiến dịch →" },
      { href: "/kiem-tra", label: "Kiểm tra độ tin cậy bằng AI →" },
      { href: "/kiem-tra-sao-ke", label: "Kiểm tra sao kê ngân hàng →" },
    ],
  },
  {
    id: "organizer",
    title: "Người tổ chức",
    summary: "Mở chiến dịch 0% phí nền tảng, tiền về thẳng tài khoản và tự động đối soát.",
    links: [
      { href: "/tao-chien-dich", label: "Tạo chiến dịch 0% phí →" },
      { href: "/don-vi-to-chuc", label: "Hướng dẫn cho đơn vị tổ chức →" },
    ],
  },
  {
    id: "csr",
    title: "Doanh nghiệp CSR 1:1",
    summary: "Tài trợ đối ứng 1:1 minh bạch từng đồng, có đầy đủ hồ sơ xác nhận cho doanh nghiệp.",
    links: [
      { href: "/doanh-nghiep", label: "Tìm hiểu tài trợ đối ứng →" },
      { href: "/de-xuat-csr", label: "Tạo đề xuất CSR 1:1 →" },
    ],
  },
]

function roleQuickPathIcon(id: (typeof ROLE_QUICK_PATHS)[number]["id"]): ReactNode {
  switch (id) {
    case "donor":
      return <HeartIcon width={20} height={20} />
    case "organizer":
      return <LedgerIcon width={20} height={20} />
    case "csr":
      return <CheckBadgeIcon width={20} height={20} />
  }
}

/** How many live campaigns the home page loads: one featured, three for "Đang được quan tâm", the rest spare. */
const HOME_CAMPAIGNS = 10

/** Cards in "Đang được quan tâm" and each Discovery 2.0 highlight strip (DESIGN.md 8). */
const INTERESTING = 3

/** Live campaigns the hero and "Đang được quan tâm" need between them. */
const HOME_LIVE_NEEDED = INTERESTING + 1

/**
 * Live campaigns still inside their deadline. A campaign keeps `status = 'live'`
 * after `ends_at` until `/api/cron/finalize-ended` runs, so those rows are
 * dropped here. When that leaves fewer than `needed` and more rows exist, the
 * list is read once more with room for the dropped ones (as `/chien-dich` does).
 */
async function listActiveLiveCampaigns(
  db: Db,
  sort: DiscoverySort,
  limit: number,
  needed: number
): Promise<ListedCampaign[]> {
  const filters = { ...DEFAULT_DISCOVERY, sort }
  // DEFAULT_DISCOVERY.category is null, so listPublicCampaigns never inspects categories;
  // passing [] skips a sequential categories query before the parallel discovery RPCs.
  const page = await listPublicCampaigns(db, filters, [], limit)
  const active = filterActiveLiveCampaigns(page.campaigns, "live")
  if (active.droppedCount === 0 || active.campaigns.length >= needed || page.total <= limit) return active.campaigns
  const topUp = await listPublicCampaigns(db, filters, [], limit + active.droppedCount)
  return filterActiveLiveCampaigns(topUp.campaigns, "live").campaigns
}

/**
 * Home (DESIGN.md 8): hero with the statement card, 2 dynamic campaign strips
 * ("Đang được quan tâm" and "Sắp đạt mục tiêu", hidden when empty), "Hai cách
 * gây quỹ", the trust strip (`<TrustLine />` + `<MoneyFlowDiagram />`) and the
 * organizer band. Each section has one heading and one action.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ login_error?: string }> }) {
  const { login_error: loginError } = await searchParams
  const db = dbAs()
  const [campaigns, almostFundedLive] = await Promise.all([
    listActiveLiveCampaigns(db, "newest", HOME_CAMPAIGNS, HOME_LIVE_NEEDED),
    listActiveLiveCampaigns(db, "almost_funded", INTERESTING, INTERESTING),
  ])
  const almostFunded = almostFundedLive.slice(0, INTERESTING)
  const allListed = [...campaigns, ...almostFunded]
  const publicIds = [...new Set(allListed.filter((c) => c.status !== "approved").map((c) => c.id))]
  const sponsorMatchCandidateIds = filterSponsorMatchCandidateIds(allListed)
  const [totals, sponsorMatches] = await Promise.all([
    listMoneyTotals(db, publicIds),
    listPublicSponsorMatchBadges(db, sponsorMatchCandidateIds),
  ])
  const { featured, trending, newest } = homeSections(campaigns, totals)
  // Closest to their goal first, topped up with the newest so the row is full.
  const interesting = [...trending, ...newest].slice(0, INTERESTING)
  const origin = siteOrigin()
  const websiteJsonLd = origin ? buildWebsiteJsonLd(origin) : null
  const organizationJsonLd = origin ? buildOrganizationJsonLd(origin) : null

  return (
    <>
      {websiteJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(websiteJsonLd) }} />
      )}
      {organizationJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(organizationJsonLd) }} />
      )}
      {loginError && (
        <div role="alert" className="bg-danger-soft py-3 text-danger">
          <p className="container-page">
            {Object.hasOwn(LOGIN_ERRORS, loginError) ? LOGIN_ERRORS[loginError] : LOGIN_ERRORS.exchange}
          </p>
        </div>
      )}

      <section className="border-b border-border bg-linear-to-b from-primary-soft/40 via-surface/75 to-bg">
        {/* Tightened vertical rhythm keeps the headline, primary CTA, real campaign cover photo, and verified
            ledger rows visible above the fold on both 1440x900 desktop and 390x844 mobile (DESIGN.md v2 5 & 8). */}
        <div className="container-page grid-page items-center gap-y-6 pt-6 pb-12 sm:pt-12 sm:pb-16 lg:py-16">
          {/* Eight columns from 1024px (the receipt card keeps 9 to 12), so the headline's second line, about
              560px at 48px, fits from 1024px; the 18ch and 52ch measures still cap the headline and paragraph. */}
          <div className="col-span-full min-w-0 lg:col-span-8">
            <h1 className="max-w-[18ch] text-display-phone tracking-tight text-balance sm:text-display">
              Gây quỹ minh&nbsp;bạch, từng đồng đều có sao kê
            </h1>
            <p className="mt-3 max-w-[52ch] text-base text-muted sm:mt-6 sm:text-lg">
              Tiền đi thẳng vào tài khoản chiến dịch — 0% phí nền tảng, ai cũng xem được từng đồng sao kê.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:items-center sm:gap-6">
              {/* With 0 live campaigns, keep 1 primary CTA (/tao-chien-dich) + quiet link to interactive /demo. */}
              {campaigns.length === 0 ? (
                <>
                  <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
                    Tạo chiến dịch của bạn
                  </ButtonLink>
                  <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                    Xem trải nghiệm mẫu
                  </Link>
                </>
              ) : (
                <>
                  <ButtonLink href="/chien-dich" size="lg" className="max-sm:w-full">
                    Khám phá chiến dịch
                  </ButtonLink>
                  <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center justify-center link">
                    Tạo chiến dịch của bạn
                  </Link>
                </>
              )}
            </div>
          </div>
          {featured ? (
            <div className="col-span-full min-w-0 sm:col-span-6 md:col-span-5 lg:col-span-4 lg:col-start-9">
              <FeaturedReceipt campaign={featured} totals={totals.get(featured.id)} />
            </div>
          ) : (
            campaigns.length === 0 && (
              <div className="col-span-full min-w-0 sm:col-span-6 md:col-span-5 lg:col-span-4 lg:col-start-9">
                <SampleFeaturedReceipt dataset={DEMO_CAMPAIGN} />
              </div>
            )
          )}
        </div>
      </section>

      <RoleQuickPathStrip />

      {campaigns.length === 0 ? (
        <SampleShowcaseStrip />
      ) : (
        interesting.length > 0 && (
          <CampaignStrip
            id="quan-tam-heading"
            title="Đang được quan tâm"
            href="/chien-dich"
            campaigns={interesting}
            totals={totals}
            sponsorMatches={sponsorMatches}
            priorityCount={featured ? 0 : INTERESTING}
            viewTransition={true}
          />
        )
      )}

      {almostFunded.length > 0 && (
        <CampaignStrip
          id="sap-dat-muc-tieu-heading"
          title="Sắp đạt mục tiêu"
          href={discoveryHref({ sort: "almost_funded" })}
          campaigns={almostFunded}
          totals={totals}
          sponsorMatches={sponsorMatches}
          priorityCount={!featured && interesting.length === 0 ? INTERESTING : 0}
          viewTransition={interesting.length === 0}
        />
      )}

      <section
        id="hai-hinh-thuc"
        aria-labelledby="hai-cach-heading"
        className="container-page scroll-mt-20 pt-16 lg:pt-24"
      >
        <h2 id="hai-cach-heading" className="text-h2 text-balance">
          Hai cách gây quỹ trên Give
        </h2>
        <div className="mt-6 grid gap-4 sm:gap-6 md:grid-cols-2">
          <Way
            icon={<HeartIcon width={24} height={24} />}
            tone="primary"
            title="Từ thiện"
            href={discoveryHref({ type: "give" })}
            link="Xem chiến dịch từ thiện"
          >
            Góp bất kỳ số tiền nào bằng VietQR. Tiền vào thẳng tài khoản của chiến dịch, và người tổ chức phải giải
            trình từng khoản chi.
          </Way>
          <Way
            icon={<SparkIcon width={24} height={24} />}
            tone="accent"
            title="Dự án sáng tạo"
            href={discoveryHref({ type: "back" })}
            link="Xem dự án sáng tạo"
          >
            Chọn một mức ủng hộ và nhận quà từ người làm dự án. Bạn chỉ chuyển tiền khi dự án đạt mục tiêu.
          </Way>
        </div>
      </section>

      <section
        id="minh-bach"
        aria-labelledby="minh-bach-heading"
        className="container-page scroll-mt-20 py-16 lg:py-24"
      >
        <h2 id="minh-bach-heading" className="text-h2 text-balance">
          Tiền đi thẳng vào tài khoản chiến dịch
        </h2>
        <TrustLine showLegalLink className="mt-2" />
        <MoneyFlowDiagram />
        <div className="mt-6 flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
            Tìm hiểu cách Give đối soát →
          </Link>
          <Link href="/kiem-tra" className="inline-flex min-h-11 items-center link">
            Kiểm tra link Facebook, Threads, X hoặc số tài khoản trước khi chuyển tiền →
          </Link>
        </div>
      </section>

      <section aria-labelledby="to-chuc-heading" className="border-t border-border bg-surface">
        <div className="container-page flex flex-col gap-6 py-16 md:flex-row md:items-center md:justify-between md:gap-8">
          <div className="min-w-0">
            <h2 id="to-chuc-heading" className="text-h2 text-balance">
              Bạn có một việc cần gây quỹ?
            </h2>
            <p className="mt-2 max-w-[68ch] text-muted">
              Tạo chiến dịch trong vài phút với 0% phí nền tảng. Tiền về thẳng tài khoản của bạn.
            </p>
            <div className="mt-2">
              <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center link">
                Dành cho tổ chức gây quỹ →
              </Link>
            </div>
          </div>
          <ButtonLink href="/tao-chien-dich" size="lg" className="shrink-0 max-md:w-full">
            Tạo chiến dịch
          </ButtonLink>
        </div>
      </section>
    </>
  )
}

/**
 * A 3-card home strip ("Đang được quan tâm", "Sắp đạt mục tiêu"):
 * one heading, one "Xem tất cả" link, and up to three cards (two on 640–1023px so no card sits alone).
 */
function CampaignStrip({
  id,
  title,
  href,
  campaigns,
  totals,
  sponsorMatches,
  priorityCount = 0,
  viewTransition = false,
}: {
  id: string
  title: string
  href: string
  campaigns: readonly ListedCampaign[]
  totals: ReadonlyMap<string, MoneyTotals>
  sponsorMatches?: ReadonlyMap<string, PublicSponsorMatchBadge>
  /** Number of leading cards above the fold whose cover images get LCP priority. */
  priorityCount?: number
  /** Enables shared-element `<ViewTransition>` on this strip without duplicating transition names across strips. */
  viewTransition?: boolean
}) {
  return (
    <section aria-labelledby={id} className="container-page pt-16 lg:pt-24">
      {/* Phones get the 14px link from the HomeMobile mockup, so the heading keeps one line beside it
          from 375px. Below that the link wraps under the heading instead of breaking the heading.
          The link is one line of text with an invisible 44px hit area, so from 375px the row is as
          tall as the heading and the cards sit 24px below it; below 375px the wrapped link sits 8px
          under the heading and the cards 24px below the link. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <h2 id={id} className="text-h2 text-balance">
          {title}
        </h2>
        <Link
          href={href}
          aria-label={`Xem tất cả ${title}`}
          className="hit-area shrink-0 text-sm link whitespace-nowrap sm:text-base"
        >
          Xem tất cả
        </Link>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {campaigns.map((campaign, index) => {
          const t = totals.get(campaign.id)
          return (
            // Two columns from 640px show two cards, so no card sits alone on a row.
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              raised={raisedAmount(t, campaign.type)}
              people={t ? (campaign.type === "give" ? t.supporters_count : t.backers_count) : undefined}
              priority={index < priorityCount}
              viewTransition={viewTransition}
              sponsorMatch={sponsorMatches?.get(campaign.id) ?? null}
              className={index === 2 ? "sm:max-lg:hidden" : undefined}
            />
          )
        })}
      </div>
    </section>
  )
}

/** Compact 3-role quick-path strip giving donors, organizers, and CSR 1:1 sponsors a 1-tap entry path (DOS/Give#1201). */
function RoleQuickPathStrip() {
  return (
    <section
      id="loi-vao-nhanh"
      aria-labelledby="loi-vao-nhanh-heading"
      data-role-quick-paths
      className="container-page scroll-mt-20 pt-12 lg:pt-16"
    >
      <h2 id="loi-vao-nhanh-heading" className="text-h2 text-balance">
        Bắt đầu theo vai trò của bạn
      </h2>
      <div className="mt-6 grid gap-4 lg:grid-cols-3 lg:gap-6">
        {ROLE_QUICK_PATHS.map((role) => (
          <div
            key={role.id}
            data-role-quick-path-card={role.id}
            className="flex min-w-0 flex-col rounded-md border border-border bg-raised p-4 sm:p-6"
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                {roleQuickPathIcon(role.id)}
              </span>
              <h3 className="text-h3 text-balance">{role.title}</h3>
            </div>
            <p className="mt-3 text-sm text-pretty text-muted">{role.summary}</p>
            <ul className="mt-3 flex flex-col gap-1">
              {role.links.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="inline-flex min-h-11 items-center text-sm link">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

/** One of the two ways to raise money: a surface panel with an icon, an H3, one short paragraph and one link. */
function Way({
  icon,
  tone,
  title,
  href,
  link,
  children,
}: {
  icon: ReactNode
  tone: "primary" | "accent"
  title: string
  href: string
  link: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0 rounded-md bg-surface p-6 lg:p-8">
      <span
        className={`inline-flex size-11 items-center justify-center rounded ${tone === "primary" ? "bg-primary-soft text-primary" : "bg-accent-soft text-accent"}`}
      >
        {icon}
      </span>
      <h3 className="mt-4 text-h3">{title}</h3>
      <p className="mt-2 max-w-[46ch] text-muted">{children}</p>
      <Link href={href} className="mt-2 inline-flex min-h-11 items-center link">
        {link}
      </Link>
    </div>
  )
}
