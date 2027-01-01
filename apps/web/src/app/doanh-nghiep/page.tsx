import type { Metadata } from "next"
import { unstable_cache } from "next/cache"
import Link from "next/link"
import type { ReactNode } from "react"

import { PartnerFaqAccordion, SPONSOR_FAQS } from "@/components/partners/PartnerFaqAccordion"
import { PilotInquiryForm } from "@/components/partners/PilotInquiryForm"
import { SponsorMatchCalculator } from "@/components/partners/SponsorMatchCalculator"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { BankIcon, CheckBadgeIcon, CheckIcon, LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { listPublicCampaigns, type ListedCampaign } from "@/lib/campaigns"
import { buildCsrCorporateWebPageJsonLd, type CsrExecutiveBriefStats } from "@/lib/csr-executive-brief"
import { buildCsrPilotHref, buildCsrProposalHref } from "@/lib/csr-funnel"
import { formatBigIntVnd } from "@/lib/csr-proposal"
import { daysLeft, formatVnd, progressPercent } from "@/lib/format"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import { buildCampaignCsrScenario } from "@/lib/organizer-launch-kit"
import {
  formatSponsorMatchRatio,
  getSponsorMatchWindowState,
  SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS,
  SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT,
  sponsorMatchStatusMeta,
  sponsorMonogram,
  type PublicCsrShowcase,
  type PublicCsrShowcaseCampaign,
} from "@/lib/sponsor-matching"
import { loadPublicCsrShowcase } from "@/lib/sponsor-matching.server"
import { listMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

import { CsrExecutiveBriefCard } from "./CsrExecutiveBriefCard"
import { CsrPilotPrefillLink } from "./CsrPilotPrefillLink"
import { PrintSponsorsButton } from "./PrintSponsorsButton"

const COUNT = new Intl.NumberFormat("vi-VN")
const OPEN_GIVE_DISCOVERY_LIMIT = 3
const OPEN_GIVE_SCAN_LIMIT = 6

function extractErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === "string" && code.trim() !== "") return code.trim()
  }
  return "UNKNOWN"
}

function isMissingNextCacheContextError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("incrementalCache")
}

function isLiveOpenGiveCampaign(campaign: ListedCampaign, now: Date): boolean {
  if (campaign.type !== "give" || campaign.status !== "live") return false
  if (campaign.starts_at) {
    const startsAtMs = new Date(campaign.starts_at).getTime()
    if (Number.isNaN(startsAtMs) || startsAtMs > now.getTime()) return false
  }
  if (campaign.ends_at) {
    const endsAtMs = new Date(campaign.ends_at).getTime()
    if (Number.isNaN(endsAtMs) || endsAtMs <= now.getTime()) return false
  }
  return true
}

async function fetchOpenGiveCampaignsStrict(now: Date): Promise<ListedCampaign[]> {
  const db = dbAs()
  const page = await listPublicCampaigns(
    db,
    { type: "give", category: null, q: null, status: "live", sort: "featured" },
    [],
    OPEN_GIVE_SCAN_LIMIT
  )
  const dateEligible = page.campaigns.filter((campaign) => isLiveOpenGiveCampaign(campaign, now))
  if (dateEligible.length === 0) return []

  // No `.catch` here: a transient totals error must throw out of the
  // `unstable_cache` callback (fail closed) so unfiltered rows, possibly with
  // payments stopped, are never cached. `loadOpenGiveCampaigns` returns `[]`.
  const totalsById = await listMoneyTotals(
    db,
    dateEligible.map((campaign) => campaign.id)
  )

  return dateEligible
    .filter((campaign) => totalsById.get(campaign.id)?.payments_stopped_at == null)
    .slice(0, OPEN_GIVE_DISCOVERY_LIMIT)
}

// Errors thrown by the cached callback itself (DB errors), so a callback error
// whose message happens to mention `incrementalCache` is never retried directly.
const openGiveCallbackErrors = new WeakSet<object>()

const loadOpenGiveCampaignsCached = unstable_cache(
  async () => {
    try {
      return await fetchOpenGiveCampaignsStrict(new Date())
    } catch (error) {
      if (typeof error === "object" && error !== null) openGiveCallbackErrors.add(error)
      throw error
    }
  },
  ["give-public-open-give-csr-v1"],
  { revalidate: SPONSOR_MATCH_SHOWCASE_REVALIDATE_SECONDS }
)

async function loadOpenGiveCampaigns(now: Date): Promise<ListedCampaign[]> {
  try {
    let candidates: ListedCampaign[]
    try {
      candidates = await loadOpenGiveCampaignsCached()
    } catch (cacheError) {
      const fromCallback =
        typeof cacheError === "object" && cacheError !== null && openGiveCallbackErrors.has(cacheError)
      // Outside a Next request (tests, scripts) unstable_cache throws
      // "incrementalCache missing" before invoking the callback.
      if (!fromCallback && isMissingNextCacheContextError(cacheError)) {
        candidates = await fetchOpenGiveCampaignsStrict(now)
      } else {
        throw cacheError
      }
    }
    return candidates.filter((campaign) => isLiveOpenGiveCampaign(campaign, now)).slice(0, OPEN_GIVE_DISCOVERY_LIMIT)
  } catch (error) {
    console.error("doanh-nghiep: open give campaigns lookup failed", {
      code: extractErrorCode(error),
    })
    return []
  }
}

const PAGE_TITLE = "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp"
const PAGE_DESCRIPTION =
  "Nhân đôi tác động CSR (2×) với chương trình tài trợ đối ứng 1:1 trên Give.vn. Không giữ tiền trung gian, đối soát sao kê ngân hàng công khai và xuất Hồ sơ minh bạch theo Nghị định 93/2021."

/**
 * Route-scoped A4 portrait print stylesheet for `/doanh-nghiep` (DOS/Give#1337).
 * Kept strictly static and route-local so `globals.css` stays untouched while
 * enforcing dark-on-white ink, hiding interactive calculator/form/CTA chrome,
 * and preserving CSR 1:1 showcase facts, 3-step flow, governance guarantees,
 * and expanded FAQ answers cleanly across A4 pages.
 */
const SPONSORS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-sponsors-page-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    color-scheme: light;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-sponsors-page-root] .container-page {",
  "    padding-top: 14px !important;",
  "    padding-bottom: 14px !important;",
  "  }",
  "  [data-sponsors-page-root] form,",
  "  [data-sponsors-page-root] [data-sponsor-csr-simulator],",
  '  [data-sponsors-page-root] [data-slot="accordion-trigger"] svg {',
  "    display: none !important;",
  "  }",
  "  [data-sponsors-page-root] [data-csr-showcase-grid],",
  "  [data-sponsors-page-root] [data-csr-open-campaigns-grid],",
  '  [data-sponsors-page-root] [data-slot="accordion"],',
  "  [data-sponsors-page-root] #quy-trinh ol,",
  "  [data-sponsors-page-root] #quan-tri ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  '  [data-sponsors-page-root] [data-slot="accordion-content"],',
  '  [data-sponsors-page-root] [data-slot="accordion-content-grid"],',
  '  [data-sponsors-page-root] [data-slot="accordion-content-grid"] > div {',
  "    overflow: visible !important;",
  "  }",
  "  [data-sponsors-page-root] [data-csr-showcase-card],",
  "  [data-sponsors-page-root] [data-csr-open-campaign-card] {",
  "    display: block !important;",
  "    grid-row: auto !important;",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-sponsors-page-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-sponsors-page-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-sponsors-page-root] h1,",
  "  [data-sponsors-page-root] h2,",
  "  [data-sponsors-page-root] h3,",
  '  [data-sponsors-page-root] [data-slot="accordion-trigger"] {',
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-sponsors-page-root] [data-csr-showcase-totals],",
  "  [data-sponsors-page-root] [data-csr-showcase-empty],",
  "  [data-sponsors-page-root] #quy-trinh ol > li,",
  "  [data-sponsors-page-root] #quan-tri ul > li,",
  '  [data-sponsors-page-root] [data-slot="accordion-item"],',
  "  [data-sponsors-page-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/doanh-nghiep" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/doanh-nghiep",
    images: [
      {
        url: "/doanh-nghiep/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Tài trợ đối ứng 1:1 minh bạch từng giao dịch · Give",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/doanh-nghiep/opengraph-image"],
  },
}

const MATCHING_STEPS = [
  {
    number: "01",
    title: "Chọn chiến dịch đã xác minh & chốt hạn mức 1:1",
    description:
      "Lựa chọn chiến dịch cộng đồng phù hợp mục tiêu CSR từ danh bạ tổ chức đã xác minh, thống nhất hạn mức đối ứng 1:1 và khung thời gian triển khai trong 5–7 ngày làm việc.",
  },
  {
    number: "02",
    title: "Cộng đồng quyên góp trực tiếp qua VietQR",
    description:
      "Nhân viên, khách hàng và công chúng chuyển khoản thẳng vào tài khoản ngân hàng của chiến dịch qua VietQR. Give.vn hiển thị tiến độ đối ứng 1:1 theo thời gian thực dựa trên giao dịch thực nhận.",
  },
  {
    number: "03",
    title: "Đối soát sao kê ngân hàng & xuất Hồ sơ Nghị định 93",
    description:
      "Doanh nghiệp chuyển phần đối ứng trực tiếp vào tài khoản chiến dịch, khớp bút toán công khai trên sổ cái và tải trọn bộ chứng từ CSV/PDF chuẩn Nghị định 93/2021 cho kiểm toán ESG.",
  },
] as const

/**
 * Corporate CSR 1:1 Sponsor Matching landing page (`/doanh-nghiep`, DOS/Give#513).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page` alignment, vertical rhythm 64px phone / 96px desktop.
 * - One primary CTA per screen region (`#dang-ky` in Hero; submit button in `#dang-ky`).
 * - Zero nested bordered cards: borderless `bg-surface` panels for steps, open
 *   2-column editorial grid for governance guarantees, single-Card simulator & form.
 * - Semantic tokens only, 44px touch targets (`min-h-11`), unique DOM IDs.
 */
// RootLayout reads headers()/cookies() for CSP and session chrome, so route-segment ISR is bypassed;
// loadPublicCsrShowcase() caches the anonymous public CSR snapshot for 180s via unstable_cache.
export default async function ForSponsorsPage() {
  const [faqJsonLd, showcase] = await Promise.all([
    Promise.resolve(buildFaqPageJsonLd(SPONSOR_FAQS)),
    loadPublicCsrShowcase(dbAs),
  ])

  const now = new Date()
  const openGiveCampaigns = showcase !== null && showcase.campaigns.length === 0 ? await loadOpenGiveCampaigns(now) : []
  const configuredOrigin = siteOrigin()
  const canonicalOrigin = sanitizeGiveShareOrigin(configuredOrigin)
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: PAGE_TITLE, path: "/doanh-nghiep" },
  ])
  const webPageJsonLd = buildCsrCorporateWebPageJsonLd({
    origin: canonicalOrigin,
    name: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
  })
  const executiveBriefStats: CsrExecutiveBriefStats | null =
    showcase !== null
      ? showcase.campaigns.length > 0
        ? {
            matchedCampaignCount: showcase.totals.matchedCampaignCount,
            activeCampaignCount: showcase.totals.activeCampaignCount,
            distinctSponsorCount: showcase.totals.distinctSponsorCount,
            totalMatchCapVnd: showcase.totals.totalMatchCapVnd,
            totalVerifiedMatchedVnd: showcase.totals.totalVerifiedMatchedVnd,
            isTruncated: showcase.isTruncated,
            scanLimit: SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT,
          }
        : {
            matchedCampaignCount: 0,
            activeCampaignCount: 0,
            distinctSponsorCount: 0,
            totalMatchCapVnd: 0n,
            totalVerifiedMatchedVnd: 0n,
            isTruncated: showcase.isTruncated,
            scanLimit: SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT,
          }
      : null

  return (
    <div data-sponsors-page-root="" className="min-w-0">
      <style data-sponsors-page-print-css="">{SPONSORS_A4_PRINT_CSS}</style>
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" wrap icon={<SparkIcon width={14} height={14} />}>
              Dành cho Doanh nghiệp · CSR 1:1
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Nhân đôi tác động CSR với chiến dịch tài trợ đối ứng 1:1 minh bạch sao kê
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Mỗi đồng doanh nghiệp cam kết kích hoạt thêm một đồng từ cộng đồng. Give.vn vận hành theo nguyên tắc không
              thu hộ và không giữ tiền — mọi khoản đóng góp đi thẳng vào tài khoản chiến dịch qua VietQR, đối soát tự
              động theo sao kê ngân hàng và công khai minh bạch cho kiểm toán.
            </p>
            <div
              data-sponsors-hero-actions=""
              className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2 print:hidden"
            >
              <ButtonLink href="#dang-ky" size="lg" className="max-sm:w-full">
                Đăng ký thí điểm 1:1
              </ButtonLink>
              <PrintSponsorsButton className="max-sm:w-full" />
              <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center justify-center link">
                Tạo đề xuất CSR 1:1 (A4)
              </Link>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Xem chiến dịch mẫu 60 giây
              </Link>
              <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
                Xem sổ minh bạch trực tiếp
              </Link>
            </div>
            <CsrExecutiveBriefCard origin={configuredOrigin} stats={executiveBriefStats} />
          </div>
        </div>
      </section>

      <LiveCsrShowcaseSection showcase={showcase} openCampaigns={openGiveCampaigns} now={now} />

      <section
        id="quy-trinh"
        aria-labelledby="quy-trinh-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="quy-trinh-heading" className="text-h2 text-balance">
          Quy trình đối ứng 1:1 không qua trung gian giữ tiền
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Từ lúc chốt ngân sách CSR đến khi hoàn tất đối soát sao kê, dòng tiền luôn đi thẳng tới tài khoản ngân hàng đã
          xác minh của chiến dịch.
        </p>

        <ol className="mt-6 grid gap-6 md:grid-cols-3">
          {MATCHING_STEPS.map((step) => (
            <li
              key={step.number}
              className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6"
            >
              <span className="inline-flex size-9 items-center justify-center justify-self-start rounded bg-primary-soft text-sm font-semibold text-primary tabular-nums">
                {step.number}
              </span>
              <h3 className="mt-4 text-h3">{step.title}</h3>
              <p className="mt-2 max-w-[68ch] text-muted">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section data-sponsors-calculator-section="" className="container-page pt-16 lg:pt-24 print:hidden">
        <SponsorMatchCalculator />
      </section>

      <section id="quan-tri" aria-labelledby="quan-tri-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <h2 id="quan-tri-heading" className="text-h2 text-balance">
          Chuẩn quản trị minh bạch cho ngân sách CSR doanh nghiệp
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Thiết kế cho bộ phận CSR, tài chính và kiểm toán nội bộ cần bằng chứng dòng tiền rõ ràng, có thể tự đối chiếu
          độc lập bất kỳ lúc nào.
        </p>

        <ul className="mt-6 grid gap-8 md:grid-cols-2 md:gap-6">
          <GovernancePoint icon={<ShieldIcon width={24} height={24} />} title="Give không giữ tiền 100%">
            Give.vn không thu hộ và không đứng làm tài khoản trung gian. Cả tiền cộng đồng lẫn phần đối ứng của doanh
            nghiệp đều chuyển thẳng vào tài khoản ngân hàng đã xác minh của chiến dịch.
          </GovernancePoint>

          <GovernancePoint
            icon={<LedgerIcon width={24} height={24} />}
            title="Sao kê ngân hàng & dữ liệu CSV/PDF công khai"
          >
            Mọi giao dịch vào và ra được đối soát tự động từ sao kê ngân hàng trên sổ cái bất biến. Doanh nghiệp và công
            chúng có thể tải tệp CSV hoặc lưu bản PDF để tự kiểm chứng độc lập.
          </GovernancePoint>

          <GovernancePoint icon={<BankIcon width={24} height={24} />} title="Hồ sơ minh bạch theo Nghị định 93/2021">
            Mỗi chiến dịch vận hành trên một tài khoản ngân hàng tách bạch, công khai mục đích chi kèm chứng từ giải
            ngân và xuất trọn bộ Hồ sơ Nghị định 93/2021/NĐ-CP cho báo cáo ESG và kiểm toán nội bộ.
          </GovernancePoint>

          <GovernancePoint
            icon={<CheckBadgeIcon width={24} height={24} />}
            title="0% trích phí tiền từ thiện — gói đồng hành CSR tách bạch"
          >
            100% tiền quyên góp cộng đồng và tiền tài trợ đối ứng đi tới người thụ hưởng. Give.vn duy trì hạ tầng thông
            qua gói phần mềm hỗ trợ vận hành CSR tách biệt hoàn toàn khỏi quỹ thiện nguyện.
          </GovernancePoint>
        </ul>

        <div
          data-sponsors-governance-links=""
          className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 print:hidden"
        >
          <Link href="/to-chuc" className="inline-flex min-h-11 items-center link">
            Xem danh bạ tổ chức đã xác minh →
          </Link>
          <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
            Tìm hiểu cơ chế đối soát sao kê →
          </Link>
          <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center link">
            Tạo đề xuất tài trợ CSR 1:1 (1 trang A4) →
          </Link>
          <Link
            href="/huong-dan/tai-tro-doi-ung-csr"
            data-guide-deep-link="tai-tro-doi-ung-csr"
            className="inline-flex min-h-11 items-center link print:hidden"
          >
            Hướng dẫn tài trợ đối ứng CSR 1:1 →
          </Link>
        </div>
      </section>

      <PartnerFaqAccordion
        id="hoi-dap-tai-tro"
        heading="Câu hỏi thường gặp cho Doanh nghiệp tài trợ"
        description="Giải đáp về cơ chế không giữ tiền, tỷ lệ đối ứng 1:1, chứng từ kiểm toán Nghị định 93 và tiến độ triển khai thí điểm."
        items={SPONSOR_FAQS}
        className="container-page pt-16 lg:pt-24"
      />

      <section
        id="dang-ky"
        aria-labelledby="dang-ky-heading"
        className="mt-16 scroll-mt-24 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="dang-ky-heading" className="text-h2 text-balance">
            Bắt đầu chương trình thí điểm đối ứng 1:1
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Chia sẻ định hướng CSR và ngân sách dự kiến — đội ngũ Give.vn sẽ đề xuất chiến dịch đã xác minh phù hợp cùng
            lịch trình đối soát sao kê trong 2 ngày làm việc.
          </p>
          <div className="mt-6">
            <PilotInquiryForm track="sponsor" id="sponsor-pilot-form" />
          </div>
        </div>
      </section>
    </div>
  )
}

function LiveCsrShowcaseSection({
  showcase,
  openCampaigns,
  now,
}: {
  showcase: PublicCsrShowcase | null
  openCampaigns: readonly ListedCampaign[]
  now: Date
}) {
  const hasMatches = showcase !== null && showcase.campaigns.length > 0
  const hasOpenGiveCampaigns = !hasMatches && openCampaigns.length > 0

  return (
    <section
      id="chien-dich-doi-ung"
      data-csr-live-showcase
      aria-labelledby="chien-dich-doi-ung-heading"
      className="container-page scroll-mt-24 pt-16 lg:pt-24"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="chien-dich-doi-ung-heading" className="text-h2 text-balance">
          Chiến dịch đối ứng 1:1 trên sổ cái công khai
        </h2>
        <InfoTip
          id="csr-showcase-ledger-info"
          label="Giải thích cách tổng hợp số liệu đối ứng 1:1 trên sổ cái công khai"
        >
          Số liệu được đọc trực tiếp từ sổ cái công khai của các chiến dịch từ thiện trên Give.vn. Khoản cam kết đối ứng
          chưa cộng vào tổng tiền cộng đồng thực nhận; phần đã đối soát chỉ ghi nhận khi giao dịch chuyển khoản của
          doanh nghiệp khớp sao kê ngân hàng.
        </InfoTip>
      </div>
      <p className="mt-2 max-w-[68ch] text-muted">
        {hasMatches
          ? "Theo dõi trực tiếp các chiến dịch đang mở hoặc đã hoàn tất đối ứng 1:1 cùng chứng nhận minh bạch cho kiểm toán ESG."
          : hasOpenGiveCampaigns
            ? "Chưa có đợt đối ứng 1:1 nào đang mở — doanh nghiệp có thể chọn ngay một chiến dịch từ thiện đang gây quỹ bên dưới để đăng ký đối ứng hoặc tạo đề xuất 1 trang A4."
            : "Mọi số liệu hiển thị tại đây đều đọc trực tiếp từ sổ cái chiến dịch công khai — tuyệt đối không dùng số ước lượng hay giả lập."}
      </p>

      {hasMatches ? (
        <>
          <div data-csr-showcase-totals className="mt-6 rounded-md bg-surface p-6">
            <dl className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                <dt className="text-sm text-muted">Chiến dịch có đối ứng 1:1</dt>
                <dd className="mt-1 text-h2 font-bold text-fg tabular-nums lg:text-figure">
                  {COUNT.format(showcase.totals.matchedCampaignCount)}
                </dd>
                <dd className="mt-1 text-sm text-muted tabular-nums">
                  {COUNT.format(showcase.totals.activeCampaignCount)} đang mở ·{" "}
                  {COUNT.format(showcase.totals.distinctSponsorCount)} doanh nghiệp đồng hành
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-muted">Tổng hạn mức cam kết 1:1</dt>
                <dd className="mt-1 text-h2 font-bold text-primary tabular-nums lg:text-figure">
                  {formatVnd(showcase.totals.totalMatchCapVnd)}
                </dd>
                <dd className="mt-1 text-sm text-muted tabular-nums">
                  {showcase.totals.totalOpenCommitmentVnd > 0
                    ? `Đang kích hoạt theo sao kê: ${formatVnd(showcase.totals.totalOpenCommitmentVnd)}`
                    : `Từ ${COUNT.format(showcase.totals.totalMatchRounds)} đợt tài trợ công khai`}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="flex items-center gap-1 text-sm text-muted">
                  <span>Đã đối soát sao kê ngân hàng</span>
                  <InfoTip
                    id="csr-showcase-verified-info"
                    label="Giải thích khoản đối ứng đã đối soát sao kê ngân hàng"
                  >
                    Chỉ tính các đợt đã hoàn tất chuyển khoản trực tiếp từ doanh nghiệp vào tài khoản chiến dịch và được
                    khớp bút toán công khai trên sao kê ngân hàng.
                  </InfoTip>
                </dt>
                <dd className="mt-1 text-h2 font-bold text-fg tabular-nums lg:text-figure">
                  {formatVnd(showcase.totals.totalVerifiedMatchedVnd)}
                </dd>
                <dd className="mt-1 text-sm text-muted tabular-nums">
                  Cộng đồng đủ điều kiện: {formatVnd(showcase.totals.totalEligibleCommunityVnd)}
                </dd>
              </div>
            </dl>
            {showcase.isTruncated && (
              <p className="mt-4 text-sm text-muted tabular-nums">
                Tổng hợp từ {COUNT.format(SPONSOR_MATCH_SHOWCASE_SCAN_LIMIT)} chiến dịch từ thiện công khai mới nhất.
              </p>
            )}
          </div>

          <div data-csr-showcase-grid className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {showcase.campaigns.map((item) => (
              <CsrShowcaseCampaignCard key={item.campaignId} item={item} now={now} />
            ))}
          </div>
        </>
      ) : hasOpenGiveCampaigns ? (
        <>
          <div data-csr-open-campaigns-grid className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {openCampaigns.map((campaign) => (
              <OpenGiveCsrCampaignCard key={campaign.id} campaign={campaign} now={now} />
            ))}
          </div>
          <div
            data-csr-open-campaigns-links=""
            className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 print:hidden"
          >
            <Link href="/chien-dich?type=give" className="inline-flex min-h-11 items-center link">
              Khám phá thêm chiến dịch từ thiện →
            </Link>
            <Link href="#mo-phong-doi-ung" className="inline-flex min-h-11 items-center link">
              Thử công cụ mô phỏng ngân sách 1:1 →
            </Link>
          </div>
        </>
      ) : (
        <div data-csr-showcase-empty className="mt-6 rounded-md bg-surface p-6 sm:p-8">
          <SparkIcon width={40} height={40} className="text-muted" />
          <h3 className="mt-4 text-h3">
            {showcase === null
              ? "Tạm thời chưa tải được danh sách đợt đối ứng công khai"
              : "Chưa có chiến dịch đối ứng 1:1 công khai nào đang mở"}
          </h3>
          <p className="mt-2 max-w-[68ch] text-muted">
            {showcase === null
              ? "Bạn vẫn có thể ước tính tác động CSR 1:1 bằng công cụ mô phỏng bên dưới hoặc đăng ký để đội ngũ Give.vn gửi danh sách chiến dịch phù hợp."
              : "Doanh nghiệp của bạn có thể trở thành đơn vị tiên phong mở đợt tài trợ đối ứng 1:1 minh bạch sao kê đầu tiên trên Give.vn."}
          </p>
          <div data-csr-empty-links="" className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 print:hidden">
            <Link href="#mo-phong-doi-ung" className="inline-flex min-h-11 items-center link">
              Thử công cụ mô phỏng ngân sách 1:1 →
            </Link>
            <Link href="#dang-ky" className="inline-flex min-h-11 items-center link">
              Đăng ký thí điểm 1:1 →
            </Link>
            <Link href="/chien-dich" className="inline-flex min-h-11 items-center link">
              Khám phá chiến dịch đang gây quỹ →
            </Link>
          </div>
        </div>
      )}
    </section>
  )
}

function CsrShowcaseCampaignCard({ item, now }: { item: PublicCsrShowcaseCampaign; now: Date }) {
  const { primaryMatch } = item
  const statusMeta = sponsorMatchStatusMeta(primaryMatch.status)
  const ratioLabel = formatSponsorMatchRatio(primaryMatch.ratio_num, primaryMatch.ratio_den)
  const verifiedAmountVnd = primaryMatch.status === "fulfilled" ? primaryMatch.verified_amount_vnd : null
  const isFulfilled = verifiedAmountVnd !== null
  const isUnreconciledFulfilled = primaryMatch.status === "fulfilled" && !isFulfilled
  const windowState = getSponsorMatchWindowState(primaryMatch, now)
  const hasKnownRemainingCap = primaryMatch.remaining_cap_known !== false
  const isExhaustedActive =
    primaryMatch.status === "active" && hasKnownRemainingCap && primaryMatch.remaining_cap_vnd <= 0
  const isEndedActive =
    primaryMatch.status === "active" && !isExhaustedActive && (windowState === "ended" || windowState === "invalid")
  const isNotStartedActive = primaryMatch.status === "active" && !isExhaustedActive && windowState === "not_started"
  const badgeTone =
    isExhaustedActive || isEndedActive
      ? "neutral"
      : isNotStartedActive
        ? "info"
        : isUnreconciledFulfilled
          ? "warning"
          : statusMeta.tone
  const badgeLabel = isExhaustedActive
    ? "Đã chạm trần đối ứng"
    : isEndedActive
      ? "Đã hết thời gian đối ứng"
      : isNotStartedActive
        ? "Sắp mở đối ứng"
        : isUnreconciledFulfilled
          ? "Chờ đối soát"
          : statusMeta.shortLabel
  const isPausedEnded = primaryMatch.status === "paused" && (windowState === "ended" || windowState === "invalid")
  const showsRemainingCap =
    hasKnownRemainingCap &&
    ((primaryMatch.status === "active" && !isEndedActive && !isNotStartedActive) ||
      (primaryMatch.status === "paused" && !isPausedEnded))
  const progressStatusLabel = isFulfilled
    ? "đã đối soát"
    : isUnreconciledFulfilled
      ? "chờ đối soát"
      : primaryMatch.status === "paused"
        ? "tạm dừng đối ứng"
        : primaryMatch.status === "closed_pending_transfer"
          ? "đã chốt, chờ chuyển khoản"
          : isExhaustedActive
            ? "đã chạm trần đối ứng"
            : isEndedActive
              ? "đã hết thời gian đối ứng"
              : isNotStartedActive
                ? "sắp mở đối ứng"
                : "đang đối ứng"
  const progressValue = isFulfilled ? verifiedAmountVnd : primaryMatch.matched_commitment_vnd
  const matchPercent = progressPercent(progressValue, primaryMatch.match_cap_vnd)

  return (
    <article data-csr-showcase-card className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 card p-4 sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={badgeTone}>{badgeLabel}</Badge>
          <Badge tone="brand" icon={<SparkIcon width={14} height={14} className="shrink-0" />}>
            {`Đối ứng ${ratioLabel}`}
          </Badge>
        </div>
        <h3 className="mt-3 line-clamp-2 text-h3 text-balance print:line-clamp-none">{item.title}</h3>
        {item.organizerName && (
          <p className="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="truncate">{item.organizerName}</span>
            {item.organizerVerified && (
              <CheckIcon
                width={16}
                height={16}
                className="shrink-0 text-primary"
                role="img"
                aria-hidden={false}
                aria-label="Đã xác minh"
              />
            )}
          </p>
        )}
      </div>

      <div className="mt-4 flex min-w-0 items-center gap-3 self-start rounded bg-surface p-3">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded bg-primary-soft text-sm font-bold text-primary"
        >
          {sponsorMonogram(primaryMatch.sponsor_name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-fg">{primaryMatch.sponsor_name}</p>
          <p className="truncate text-sm text-muted">
            {item.matchCount > 1
              ? `${COUNT.format(item.matchCount)} đợt tài trợ công khai`
              : (primaryMatch.sponsor_tagline ?? `Doanh nghiệp tài trợ đối ứng ${ratioLabel}`)}
          </p>
        </div>
      </div>

      <div className="mt-4 min-w-0 self-end">
        <ProgressBar percent={matchPercent} size="sm" />
        <p className="mt-2 text-sm tabular-nums">
          <span className="font-semibold text-fg">{formatVnd(progressValue)}</span>{" "}
          <span className="text-muted">
            {progressStatusLabel} · {matchPercent}%
          </span>
        </p>
        <p className="mt-1 text-sm text-muted tabular-nums">
          Hạn mức {formatVnd(primaryMatch.match_cap_vnd)}
          {showsRemainingCap && ` · Còn lại ${formatVnd(primaryMatch.remaining_cap_vnd)}`}
        </p>
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-sm print:hidden">
        <Link
          href={`/chien-dich/${item.slug}`}
          aria-label={`Xem chiến dịch ${item.title}`}
          className="inline-flex min-h-11 items-center link"
        >
          Xem chiến dịch
        </Link>
        <Link
          href={`/chien-dich/${item.slug}/doi-ung`}
          aria-label={`Xem chứng nhận đối ứng 1:1 của ${item.title}`}
          className="inline-flex min-h-11 items-center link"
        >
          Chứng nhận 1:1 →
        </Link>
      </footer>
    </article>
  )
}

function OpenGiveCsrCampaignCard({ campaign, now }: { campaign: ListedCampaign; now: Date }) {
  const scenario = buildCampaignCsrScenario(
    {
      title: campaign.title,
      goal_amount: campaign.goal_amount,
      starts_at: campaign.starts_at,
      ends_at: campaign.ends_at,
    },
    now
  )
  const pilotHref = buildCsrPilotHref(scenario)
  const proposalHref = buildCsrProposalHref(scenario)
  const suggestedCap = scenario.cap ?? null
  const remainingDays = campaign.display_options?.time_remaining !== false ? daysLeft(campaign.ends_at, now) : null
  const serializableScenario = {
    ...(scenario.cap !== undefined ? { cap: scenario.cap.toString() } : {}),
    ...(scenario.goal !== undefined ? { goal: scenario.goal.toString() } : {}),
    ...(scenario.ratio !== undefined ? { ratio: scenario.ratio } : {}),
    ...(scenario.title !== undefined ? { title: scenario.title } : {}),
    ...(scenario.days !== undefined ? { days: scenario.days } : {}),
  }

  return (
    <article data-csr-open-campaign-card className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 card p-4 sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">Đang gây quỹ</Badge>
          <Badge tone="neutral" icon={<SparkIcon width={14} height={14} className="shrink-0" />}>
            Sẵn sàng đối ứng 1:1
          </Badge>
        </div>
        <h3 className="mt-3 line-clamp-2 text-h3 text-balance print:line-clamp-none">{campaign.title}</h3>
        {campaign.organizer && (
          <p className="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="truncate">{campaign.organizer.display_name}</span>
            {campaign.organizer.verification_status === "verified" && (
              <CheckIcon
                width={16}
                height={16}
                className="shrink-0 text-primary"
                role="img"
                aria-hidden={false}
                aria-label="Đã xác minh"
              />
            )}
          </p>
        )}
      </div>

      <div className="mt-4 min-w-0 self-start rounded bg-surface p-3 text-sm tabular-nums">
        <p className="text-muted">
          Mục tiêu cộng đồng: <span className="font-semibold text-fg">{formatVnd(campaign.goal_amount)}</span>
        </p>
        {suggestedCap !== null && (
          <p className="mt-1 text-muted">
            Gợi ý trần đối ứng 1:1 (50%):{" "}
            <span className="font-semibold text-primary">{formatBigIntVnd(suggestedCap)}</span>
          </p>
        )}
        {remainingDays !== null && remainingDays > 0 && (
          <p className="mt-1 text-muted">Còn {COUNT.format(remainingDays)} ngày</p>
        )}
      </div>

      <div className="mt-4 self-end print:hidden">
        <CsrPilotPrefillLink
          href={pilotHref}
          scenario={serializableScenario}
          ariaLabel={`Đăng ký đối ứng cho chiến dịch này: ${campaign.title}`}
          className={buttonClass({ variant: "secondary", size: "sm", full: true, className: "min-h-11" })}
        >
          Đăng ký đối ứng cho chiến dịch này
        </CsrPilotPrefillLink>
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border pt-3 text-sm print:hidden">
        <Link
          href={`/chien-dich/${campaign.slug}`}
          aria-label={`Xem chiến dịch ${campaign.title}`}
          className="inline-flex min-h-11 items-center link"
        >
          Xem chiến dịch
        </Link>
        <Link
          href={proposalHref}
          data-csr-open-proposal-cta
          aria-label={`Tạo đề xuất A4 cho chiến dịch ${campaign.title}`}
          className="inline-flex min-h-11 items-center link"
        >
          Tạo đề xuất A4 →
        </Link>
      </footer>
    </article>
  )
}

function GovernancePoint({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0">
      <span className="justify-self-start text-primary">{icon}</span>
      <h3 className="mt-3 text-h3">{title}</h3>
      <p className="mt-2 max-w-[68ch] text-muted">{children}</p>
    </li>
  )
}
