import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { OrganizerFeeComparison } from "@/components/partners/OrganizerFeeComparison"
import { buildOrganizerFaqs, PartnerFaqAccordion } from "@/components/partners/PartnerFaqAccordion"
import { PilotInquiryForm } from "@/components/partners/PilotInquiryForm"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import {
  CodeIcon,
  HeartIcon,
  LedgerIcon,
  LockIcon,
  PrinterIcon,
  QrCodeIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import {
  buildBreadcrumbListJsonLd,
  buildFaqPageJsonLd,
  buildStaticWebPageJsonLd,
  canonicalJsonLdOrigin,
  safeJsonLd,
} from "@/lib/jsonld"
import type { PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { OrganizerCommitteePitchCard } from "./OrganizerCommitteePitchCard"
import { PrintOrganizersButton } from "./PrintOrganizersButton"

const PAGE_TITLE = "Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động"

/**
 * Route-scoped A4 portrait print stylesheet for `/don-vi-to-chuc` (DOS/Give#1337).
 * Kept strictly static and route-local so `globals.css` stays untouched while
 * enforcing dark-on-white ink, repeating table headers/footers on the 0% fee
 * comparison table, hiding interactive goal-preset/form/CTA chrome, and
 * keeping core commitments, 4-step launch roadmap, toolkit, and FAQs crisp.
 */
const ORGANIZERS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-organizers-page-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    color-scheme: light;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-organizers-page-root] .container-page {",
  "    padding-top: 14px !important;",
  "    padding-bottom: 14px !important;",
  "  }",
  "  [data-organizers-page-root] form,",
  '  [data-organizers-page-root] [data-organizer-fee-comparison] div:has(> [role="group"]),',
  '  [data-organizers-page-root] [data-organizer-fee-comparison] [role="group"],',
  "  [data-organizers-page-root] [data-organizer-fee-comparison] [data-fee-launch-bridge],",
  '  [data-organizers-page-root] [data-slot="accordion-trigger"] svg {',
  "    display: none !important;",
  "  }",
  "  [data-organizers-page-root] [data-organizer-fee-comparison],",
  '  [data-organizers-page-root] [data-slot="accordion"],',
  "  [data-organizers-page-root] #cam-ket ul,",
  "  [data-organizers-page-root] #lo-trinh ol,",
  "  [data-organizers-page-root] #bo-cong-cu ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-organizers-page-root] #lo-trinh ol > li,",
  "  [data-organizers-page-root] #bo-cong-cu ul > li {",
  "    display: block !important;",
  "    grid-row: auto !important;",
  "  }",
  "  [data-organizers-page-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-organizers-page-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-organizers-page-root] table {",
  "    width: 100% !important;",
  "    min-width: 0 !important;",
  "  }",
  "  [data-organizers-page-root] .overflow-x-auto,",
  '  [data-organizers-page-root] [data-slot="table-container"],',
  '  [data-organizers-page-root] [data-slot="accordion-content"],',
  '  [data-organizers-page-root] [data-slot="accordion-content-grid"],',
  '  [data-organizers-page-root] [data-slot="accordion-content-grid"] > div {',
  "    overflow: visible !important;",
  "  }",
  "  [data-organizers-page-root] h1,",
  "  [data-organizers-page-root] h2,",
  "  [data-organizers-page-root] h3,",
  '  [data-organizers-page-root] [data-slot="accordion-trigger"] {',
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-organizers-page-root] #cam-ket ul > li,",
  "  [data-organizers-page-root] #lo-trinh ol > li,",
  "  [data-organizers-page-root] #bo-cong-cu ul > li,",
  '  [data-organizers-page-root] [data-slot="accordion-item"],',
  "  [data-organizers-page-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/** Replaces internal bank-network acronym with plain Vietnamese on public copy from shared helpers. */
function plainBankNetworkCopy(text: string): string {
  return text.replace(/\s+NAPAS\b/gi, " Việt Nam")
}

function buildPageDescription(realtime: PublicTingeeRealtimeSummary): string {
  return realtime.isRealtimeEnabled
    ? `Gây quỹ thiện nguyện 0% phí nền tảng trên Give.vn. Tiền ủng hộ đi thẳng về tài khoản ngân hàng qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, sao kê 47 ngân hàng Việt Nam và xuất Hồ sơ minh bạch theo Nghị định 93/2021.`
    : "Gây quỹ thiện nguyện 0% phí nền tảng trên Give.vn. Tiền ủng hộ đi thẳng về tài khoản ngân hàng qua VietQR, đối soát sao kê công khai cho toàn bộ 47 ngân hàng Việt Nam và xuất Hồ sơ minh bạch theo Nghị định 93/2021."
}

export function generateMetadata(): Metadata {
  const description = buildPageDescription(getPublicTingeeRealtimeSummary())

  return {
    title: PAGE_TITLE,
    description,
    alternates: { canonical: "/don-vi-to-chuc" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${PAGE_TITLE} · Give`,
      description,
      url: "/don-vi-to-chuc",
      images: [
        {
          url: "/don-vi-to-chuc/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Gây quỹ 0% phí nền tảng, tiền về thẳng tài khoản · Give",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${PAGE_TITLE} · Give`,
      description,
      images: ["/don-vi-to-chuc/opengraph-image"],
    },
  }
}

interface CorePillar {
  readonly id: string
  readonly icon: ReactNode
  readonly title: string
  readonly description: string
  readonly info?: {
    readonly id: string
    readonly label: string
    readonly text: string
  }
}

function buildCorePillars(realtime: PublicTingeeRealtimeSummary): readonly CorePillar[] {
  return [
    {
      id: "zero-fee",
      icon: <HeartIcon width={24} height={24} />,
      title: "0% phí nền tảng — trọn vẹn cho người thụ hưởng",
      description:
        "100% tấm lòng của nhà hảo tâm thuộc về chiến dịch. Give.vn không thu phần trăm và không khấu trừ bất kỳ khoản phí nào trên tiền quyên góp thiện nguyện.",
    },
    {
      id: "direct-bank",
      icon: <QrCodeIcon width={24} height={24} />,
      title: realtime.isRealtimeEnabled
        ? "Tiền về thẳng tài khoản & đối soát tự động dưới 60 giây"
        : "Tiền về thẳng tài khoản ngân hàng qua VietQR",
      description: realtime.isRealtimeEnabled
        ? `Give.vn không giữ hộ tiền. Người ủng hộ quét mã VietQR kèm mã đối chiếu riêng để chuyển trực tiếp vào tài khoản ngân hàng đã xác minh của ban tổ chức; giao dịch được ghi nhận tự động dưới 60 giây cho ${realtime.scopePhrase}.`
        : "Give.vn không giữ hộ tiền. Người ủng hộ quét mã VietQR kèm mã đối chiếu riêng để chuyển trực tiếp vào tài khoản ngân hàng đã xác minh của ban tổ chức để đối soát công khai qua sao kê.",
      ...(realtime.isRealtimeEnabled && realtime.infoTipLabel && realtime.infoTipText
        ? {
            info: {
              id: "pillar-realtime-banks-info",
              label: plainBankNetworkCopy(realtime.infoTipLabel),
              text: plainBankNetworkCopy(realtime.infoTipText),
            },
          }
        : {}),
    },
    {
      id: "decree-93",
      icon: <LedgerIcon width={24} height={24} />,
      title: "Hồ sơ Nghị định 93 (A4/PDF + QR) & đối soát sao kê tự động",
      description: realtime.isRealtimeEnabled
        ? "Nhập sao kê CSV/Excel tự động cho toàn bộ 47 ngân hàng Việt Nam để khớp từng khoản thu, đối soát chéo chống trùng cho cả tài khoản đã bật tự động và công khai chứng từ giải ngân. In hoặc lưu Báo cáo minh bạch khổ A4/PDF ngay trên trình duyệt kèm mã QR đối chiếu trực tiếp với sổ cái công khai."
        : "Nhập sao kê CSV/Excel tự động cho toàn bộ 47 ngân hàng Việt Nam để khớp từng khoản thu và công khai chứng từ giải ngân. In hoặc lưu Báo cáo minh bạch khổ A4/PDF ngay trên trình duyệt kèm mã QR đối chiếu trực tiếp với sổ cái công khai.",
      info: {
        id: "pillar-decree-93-info",
        label: "Danh sách ngân hàng có mẫu sao kê chuyên biệt và quy trình báo cáo Nghị định 93",
        text: "Tích hợp sẵn 9 mẫu sao kê chuyên biệt (MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank) cho 47 ngân hàng Việt Nam. Báo cáo A4/PDF tạo trực tiếp trên trình duyệt, không tạo hay lưu tệp PDF trên máy chủ và tự ẩn dữ liệu cá nhân theo Nghị định 13/2023.",
      },
    },
  ] as const
}

interface LaunchRoadmapStep {
  readonly id: string
  readonly stepNumber: 1 | 2 | 3 | 4
  readonly title: string
  readonly description: string
  readonly href: string
  readonly linkLabel: string
  readonly info: {
    readonly id: string
    readonly label: string
    readonly variant: "info" | "help"
    readonly text: string
  }
}

function buildLaunchRoadmapSteps(realtime: PublicTingeeRealtimeSummary): readonly LaunchRoadmapStep[] {
  const bankStepTitle = realtime.isRealtimeEnabled
    ? "Xác minh tài khoản nhận & bật đối soát dưới 60 giây"
    : "Xác minh tài khoản nhận & đối soát sao kê 47 ngân hàng"

  const bankStepDescription = realtime.isRealtimeEnabled
    ? realtime.totalCount === 1
      ? `Liên kết tài khoản ngân hàng chính chủ để nhận tiền trực tiếp qua VietQR (Give không giữ tiền). Hỗ trợ đối soát tự động dưới 60 giây cho ${realtime.breakdownSummary} và nhập sao kê cho toàn bộ 47 ngân hàng Việt Nam.`
      : `Liên kết tài khoản ngân hàng chính chủ để nhận tiền trực tiếp qua VietQR (Give không giữ tiền). Hỗ trợ đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) và nhập sao kê cho toàn bộ 47 ngân hàng Việt Nam.`
    : "Liên kết tài khoản ngân hàng chính chủ để nhận tiền trực tiếp qua VietQR (Give không giữ tiền) và tải lên sao kê CSV/Excel tự động cho toàn bộ 47 ngân hàng Việt Nam."

  const bankStepInfo =
    realtime.isRealtimeEnabled && realtime.infoTipText
      ? {
          id: "roadmap-step-2-info",
          label: `Chi tiết ngân hàng đối soát tự động cho ${realtime.scopePhrase} ở bước xác minh tài khoản nhận`,
          variant: "info" as const,
          text: plainBankNetworkCopy(realtime.infoTipText),
        }
      : {
          id: "roadmap-step-2-info",
          label: "Chi tiết quy trình xác minh tài khoản nhận và sao kê 47 ngân hàng Việt Nam",
          variant: "info" as const,
          text: "Mọi tài khoản thuộc 47 ngân hàng tại Việt Nam đều có thể nhận ủng hộ trực tiếp qua VietQR và đối soát công khai bằng sao kê CSV/Excel ngay trên trình duyệt. Give.vn không giữ tiền trung gian và không hỗ trợ ví điện tử.",
        }

  return [
    {
      id: "step-draft",
      stepNumber: 1,
      title: "Tạo nháp & gửi duyệt",
      description:
        "Phác thảo tiêu đề, mục tiêu và lộ trình giải ngân ngay trên trình duyệt, kèm điểm sẵn sàng Nghị định 93 và kiểm tra rủi ro tự động trước khi gửi duyệt.",
      href: "/tao-chien-dich",
      linkLabel: "Phác thảo chiến dịch ngay →",
      info: {
        id: "roadmap-step-1-info",
        label: "Cần chuẩn bị gì ở bước tạo bản nháp và gửi duyệt chiến dịch",
        variant: "help",
        text: "Bạn có thể phác thảo ngay trên trang Tạo chiến dịch trước khi đăng nhập; bản phác thảo được lưu cục bộ trong phiên trình duyệt. Hồ sơ người tổ chức dùng tên pháp lý trùng khớp chủ tài khoản nhận tiền để duyệt nhanh.",
      },
    },
    {
      id: "step-bank",
      stepNumber: 2,
      title: bankStepTitle,
      description: bankStepDescription,
      href: "/kiem-tra-sao-ke",
      linkLabel: "Kiểm tra tương thích sao kê →",
      info: bankStepInfo,
    },
    {
      id: "step-share",
      stepNumber: 3,
      title: "Lan tỏa qua áp phích QR A4/A5 & thẻ nhúng 2.0",
      description:
        "Ngay khi chiến dịch mở công khai, bộ công cụ lan tỏa trong bảng quản lý tạo sẵn áp phích VietQR khổ A4/A5 để in ấn, mã thẻ nhúng 2.0 cho website riêng và mẫu chia sẻ cộng đồng.",
      href: "/tao-poster-qr",
      linkLabel: "Mở trình tạo Poster VietQR →",
      info: {
        id: "roadmap-step-3-info",
        label: "Giải thích bộ công cụ lan tỏa áp phích QR A4/A5 và thẻ nhúng 2.0",
        variant: "help",
        text: "Khi chiến dịch đang gây quỹ, mục Lan tỏa trong bảng quản lý cung cấp áp phích VietQR A4/A5 sẵn sàng in, thẻ nhúng 2.0 đồng bộ số tiền theo thời gian thực và liên kết đại sứ lan tỏa mà không lộ thông tin cá nhân nhạy cảm.",
      },
    },
    {
      id: "step-transparency",
      stepNumber: 4,
      title: "Công khai sao kê, Hồ sơ Nghị định 93 & Chứng nhận CSR 1:1",
      description:
        "Cập nhật sao kê thu–chi, đăng chứng từ giải ngân đã che dữ liệu cá nhân, xuất Hồ sơ minh bạch Nghị định 93 khổ A4/PDF và kết nối Chứng nhận đối ứng CSR 1:1 cho doanh nghiệp.",
      href: "/de-xuat-csr",
      linkLabel: "Tạo đề xuất đối ứng CSR 1:1 →",
      info: {
        id: "roadmap-step-4-info",
        label: "Giải thích Hồ sơ Nghị định 93 và Chứng nhận đối ứng CSR 1:1",
        variant: "info",
        text: "Báo cáo Nghị định 93/2021 khổ A4/PDF được tạo trực tiếp trên trình duyệt kèm mã QR đối chiếu sổ cái công khai và tự ẩn dữ liệu cá nhân theo Nghị định 13/2023. Doanh nghiệp tài trợ đối ứng 1:1 có thể kiểm chứng trực tiếp và xuất Chứng nhận CSR.",
      },
    },
  ] as const
}

/**
 * Verified Charities, Volunteer Clubs, NGOs & KOLs landing page (`/don-vi-to-chuc`,
 * DOS/Give#513).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page` alignment, vertical rhythm 64px phone / 96px desktop.
 * - One primary CTA per screen region (`/tao-chien-dich` in Hero; submit button in `#dang-ky`).
 * - Zero nested bordered cards: borderless `bg-surface` panels for core pillars and
 *   4-step launch readiness strip, open 2-column editorial grid for the organizer
 *   toolkit, single-Card fee comparator & inquiry form.
 * - Semantic tokens only, 44px touch targets (`min-h-11`), unique DOM IDs.
 */
export default function ForOrganizersPage() {
  const realtime = getPublicTingeeRealtimeSummary()
  const corePillars = buildCorePillars(realtime)
  const launchRoadmapSteps = buildLaunchRoadmapSteps(realtime)
  const organizerFaqs = buildOrganizerFaqs(realtime)
  const faqJsonLd = buildFaqPageJsonLd(organizerFaqs)
  const canonicalOrigin = canonicalJsonLdOrigin(siteOrigin())
  const webPageJsonLd = buildStaticWebPageJsonLd({
    origin: canonicalOrigin,
    type: "WebPage",
    path: "/don-vi-to-chuc",
    name: PAGE_TITLE,
    description: buildPageDescription(realtime),
  })
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Dành cho tổ chức gây quỹ", path: "/don-vi-to-chuc" },
      ])
    : null

  return (
    <div data-organizers-page-root="" className="min-w-0">
      <style data-organizers-page-print-css="">{ORGANIZERS_A4_PRINT_CSS}</style>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}
      {webPageJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      )}
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" wrap icon={<HeartIcon width={14} height={14} />}>
              Dành cho Tổ chức &amp; Nhà vận động
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Gây quỹ 0% phí nền tảng — tiền về thẳng tài khoản, sao kê công khai từng giao dịch
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Dành cho quỹ thiện nguyện, câu lạc bộ tình nguyện, tổ chức xã hội và cá nhân vận động cộng đồng. Nhận trọn vẹn 100% số tiền ủng hộ qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} kèm sao kê 47 ngân hàng Việt Nam và công khai minh bạch chuẩn Nghị định 93/2021.`
                : "Dành cho quỹ thiện nguyện, câu lạc bộ tình nguyện, tổ chức xã hội và cá nhân vận động cộng đồng. Nhận trọn vẹn 100% số tiền ủng hộ qua VietQR, đối soát sao kê công khai cho toàn bộ 47 ngân hàng Việt Nam và chuẩn Nghị định 93/2021."}
            </p>
            <div
              data-organizers-hero-actions=""
              className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2 print:hidden"
            >
              <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
                Tạo chiến dịch miễn phí
              </ButtonLink>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Trải nghiệm chiến dịch mẫu 60 giây
              </Link>
              <Link href="#dang-ky" className="inline-flex min-h-11 items-center justify-center link">
                Đăng ký gói đồng hành xác minh
              </Link>
              <PrintOrganizersButton className="max-sm:w-full" />
            </div>
            <OrganizerCommitteePitchCard realtimeEnabled={realtime.isRealtimeEnabled} />
          </div>
        </div>
      </section>

      <section id="cam-ket" aria-labelledby="cam-ket-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <h2 id="cam-ket-heading" className="text-h2 text-balance">
          Ba cam kết cốt lõi cho ban tổ chức trên Give.vn
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          {realtime.isRealtimeEnabled
            ? `Không khấu trừ tiền thiện nguyện, không giam giữ dòng tiền, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và hỗ trợ sao kê toàn bộ 47 ngân hàng Việt Nam.`
            : "Không khấu trừ tiền thiện nguyện, không giam giữ dòng tiền và hỗ trợ đối soát sao kê công khai cho toàn bộ 47 ngân hàng Việt Nam."}
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {corePillars.map((pillar) => (
            <li key={pillar.id} className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6">
              <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                {pillar.icon}
              </span>
              <div className="mt-4 flex items-start justify-between gap-2">
                <h3 className="text-h3">{pillar.title}</h3>
                {pillar.info ? (
                  <InfoTip id={pillar.info.id} label={pillar.info.label} className="mt-1 shrink-0">
                    {pillar.info.text}
                  </InfoTip>
                ) : null}
              </div>
              <p className="mt-2 max-w-[68ch] text-muted">{pillar.description}</p>
            </li>
          ))}
        </ul>

        <div data-organizers-pillar-links="" className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 print:hidden">
          <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center link">
            Thử đối soát sao kê PDF/CSV/Excel 47 ngân hàng Việt Nam (100% trên trình duyệt) →
          </Link>
          <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
            Tự kiểm tra Nghị định 93 →
          </Link>
          <Link href="/kiem-tra" className="inline-flex min-h-11 items-center link">
            Kiểm tra rủi ro bằng AI →
          </Link>
          <Link href="/du-toan" className="inline-flex min-h-11 items-center link">
            Lập dự toán &amp; lộ trình giải ngân →
          </Link>
          <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center link">
            Tạo đề xuất tài trợ CSR 1:1 →
          </Link>
          <Link
            href="/huong-dan/tao-chien-dich-minh-bach"
            data-guide-deep-link="tao-chien-dich-minh-bach"
            className="inline-flex min-h-11 items-center link print:hidden"
          >
            Hướng dẫn tạo chiến dịch minh bạch trong 5 phút →
          </Link>
        </div>
      </section>

      <section
        id="lo-trinh"
        aria-labelledby="lo-trinh-heading"
        data-organizer-launch-roadmap
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="lo-trinh-heading" className="text-h2 text-balance">
          Lộ trình 4 bước sẵn sàng mở chiến dịch đầu tiên
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted tabular-nums">
          {realtime.isRealtimeEnabled
            ? `Chuẩn bị trọn vẹn từ bản nháp đến sao kê công khai — đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê 47 ngân hàng Việt Nam.`
            : "Chuẩn bị trọn vẹn từ bản nháp đến sao kê công khai — tiền về thẳng tài khoản qua VietQR và đối soát sao kê toàn bộ 47 ngân hàng Việt Nam."}
        </p>

        <ol className="mt-6 grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
          {launchRoadmapSteps.map((step) => (
            <li
              key={step.id}
              data-roadmap-step={step.stepNumber}
              className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6"
            >
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded bg-primary-soft text-sm font-semibold text-primary tabular-nums"
                >
                  {String(step.stepNumber).padStart(2, "0")}
                </span>
                <span className="text-sm font-medium text-muted tabular-nums">Bước {step.stepNumber}/4</span>
              </div>
              <div className="mt-4 flex items-start justify-between gap-2">
                <h3 className="text-h3">{step.title}</h3>
                <InfoTip
                  id={step.info.id}
                  label={step.info.label}
                  variant={step.info.variant}
                  className="mt-1 shrink-0"
                >
                  {step.info.text}
                </InfoTip>
              </div>
              <p className="mt-2 max-w-[68ch] text-muted tabular-nums">{step.description}</p>
              <Link
                href={step.href}
                className="mt-4 inline-flex min-h-11 items-center justify-self-start link print:hidden"
              >
                {step.linkLabel}
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="container-page pt-16 lg:pt-24">
        <OrganizerFeeComparison />
      </section>

      <section
        id="bo-cong-cu"
        aria-labelledby="bo-cong-cu-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="bo-cong-cu-heading" className="text-h2 text-balance">
          Bộ công cụ minh bạch có sẵn cho mọi chiến dịch
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mọi công cụ cần thiết để nhà hảo tâm và doanh nghiệp tài trợ dễ dàng kiểm chứng uy tín của ban tổ chức đều
          được tích hợp sẵn trên Give.vn.
        </p>

        <ul className="mt-6 grid gap-8 md:grid-cols-2 md:gap-6">
          <ToolkitItem
            icon={<SparkIcon width={24} height={24} />}
            title="Trợ lý AI tạo chiến dịch & Kiểm tra Nghị định 93 + rủi ro"
            href="/tao-chien-dich"
            linkLabel="Mở trình tạo chiến dịch kèm Trợ lý AI →"
            infoId="toolkit-ai-preflight-info"
            infoLabel="Quyền kiểm soát nội dung và bảo vệ dữ liệu cá nhân khi dùng Trợ lý AI"
            infoText="Bộ quét chạy 100% cục bộ trên trình duyệt giúp chủ chiến dịch và đồng tổ chức biên tập viên che 1 chạm dữ liệu cá nhân theo Nghị định 13/2023 mà vẫn giữ nguyên số tiền VNĐ và ngày tháng. Đồng tổ chức biên tập viên được tách biệt hoàn toàn với số điện thoại và tài khoản ngân hàng của chủ chiến dịch."
          >
            Chấm điểm sẵn sàng Nghị định 93/2021 (0–100) ngay trên trình duyệt khi soạn thảo và kiểm tra rủi ro tự động
            cho 47 ngân hàng Việt Nam. Tùy chọn Trợ lý biên tập AI và Trợ lý AI báo cáo tổng kết chỉ áp dụng khi chọn 1
            chạm kèm nút Hoàn tác, không tự ghi đè và không tự động đăng.
          </ToolkitItem>

          <ToolkitItem
            icon={<LockIcon width={24} height={24} />}
            title="Trợ lý đọc hóa đơn giải ngân & Che dữ liệu cá nhân Nghị định 13"
            href="/bao-mat#xu-ly-cuc-bo"
            linkLabel="Xem cam kết bảo vệ dữ liệu cá nhân & xử lý cục bộ →"
            infoId="toolkit-receipt-privacy-info"
            infoLabel="Cơ chế bảo mật ảnh chứng từ và quyền quản lý giải ngân"
            infoText="Ảnh chứng từ chỉ xử lý tạm thời mà không lưu ảnh gốc; mọi gợi ý từ AI đều áp dụng chủ động, có nút Hoàn tác và không tự ghi đè. Quyền quản lý giải ngân chỉ mở riêng cho chủ chiến dịch."
          >
            Bôi đen hoặc làm mờ CCCD, số điện thoại, địa chỉ, số tài khoản cá nhân và mã QR ngay trên trình duyệt trước
            khi đăng chứng từ giải ngân. Hệ thống tự động xóa vị trí chụp trên ảnh và hỗ trợ tùy chọn AI đọc hóa đơn để
            đối chiếu khớp số tiền.
          </ToolkitItem>

          <ToolkitItem
            icon={<UsersIcon width={24} height={24} />}
            title="Danh bạ Người tổ chức đã xác minh"
            href="/to-chuc"
            linkLabel="Xem danh bạ người tổ chức →"
          >
            Hồ sơ công khai tổng hợp lịch sử chiến dịch, tổng số tiền thực nhận qua sao kê và tỷ lệ giải trình. Cộng
            đồng và doanh nghiệp tài trợ CSR dễ dàng tra cứu, kiểm chứng uy tín của tổ chức.
          </ToolkitItem>

          <ToolkitItem
            icon={<ShieldIcon width={24} height={24} />}
            title="Thẻ điểm minh bạch & Sổ cái công khai"
            href="/minh-bach"
            linkLabel="Xem sổ cái minh bạch trực tiếp →"
          >
            Tự động tính tỷ lệ giải trình từng khoản chi và hiển thị thời điểm cập nhật sao kê mới nhất. Người ủng hộ có
            thể tải CSV hoặc in PDF để tự kiểm chứng độc lập.
          </ToolkitItem>

          <ToolkitItem
            icon={<PrinterIcon width={24} height={24} />}
            title="Thống kê tổ chức & Hồ sơ Nghị định 93"
            href="/quan-ly/chien-dich"
            linkLabel="Mở bảng điều khiển chiến dịch →"
            infoId="toolkit-decree-93-report-info"
            infoLabel="Cơ chế xuất Báo cáo minh bạch Nghị định 93 trên trình duyệt"
            infoText="Báo cáo A4/PDF được tạo trực tiếp trên trình duyệt (không tạo hay lưu tệp PDF trên máy chủ) và tự động ẩn số tài khoản thô cùng dữ liệu cá nhân theo Nghị định 13/2023."
          >
            Theo dõi tiến độ gây quỹ, đối soát chính xác từng đồng thu–chi, số dư cuối đợt và soạn báo cáo tổng kết tác
            động kèm tóm tắt tri ân. In hoặc xuất Báo cáo minh bạch khổ A4/PDF chuẩn Nghị định 93/2021 ngay trên trình
            duyệt, gắn sẵn mã QR đối chiếu trực tiếp với sổ cái công khai.
          </ToolkitItem>

          <ToolkitItem
            icon={<CodeIcon width={24} height={24} />}
            title="Thẻ minh bạch nhúng vào website riêng"
            href="/doanh-nghiep"
            linkLabel="Tìm hiểu kết nối tài trợ đối ứng 1:1 →"
          >
            Nhúng trực tiếp thẻ uy tín công khai lên trang web hoặc trang giới thiệu của tổ chức. Tổng tiền đã xác thực
            và tỷ lệ giải trình tự động đồng bộ từ sao kê theo thời gian thực.
          </ToolkitItem>
        </ul>
      </section>

      <PartnerFaqAccordion
        id="hoi-dap-to-chuc"
        heading="Câu hỏi thường gặp cho Tổ chức & Nhà vận động"
        description={
          realtime.isRealtimeEnabled
            ? `Giải đáp về chính sách 0% phí nền tảng, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, sao kê 47 ngân hàng Việt Nam, quy trình xác minh và kết nối tài trợ đối ứng 1:1.`
            : "Giải đáp về chính sách 0% phí nền tảng, đối soát sao kê 47 ngân hàng Việt Nam, quy trình xác minh và kết nối tài trợ đối ứng 1:1."
        }
        items={organizerFaqs}
        className="container-page pt-16 lg:pt-24"
      />

      <section
        id="dang-ky"
        aria-labelledby="dang-ky-heading"
        className="mt-16 scroll-mt-24 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="dang-ky-heading" className="text-h2 text-balance">
            Đăng ký gói đồng hành xác minh cùng Give.vn
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            {realtime.isRealtimeEnabled
              ? `Cần hỗ trợ xác minh pháp nhân, bật đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, thiết lập sao kê 47 ngân hàng Việt Nam hoặc giới thiệu chiến dịch tới doanh nghiệp tài trợ đối ứng 1:1? Để lại thông tin để đội ngũ Give.vn đồng hành từ ngày đầu.`
              : "Cần hỗ trợ xác minh pháp nhân, thiết lập sao kê 47 ngân hàng Việt Nam hoặc giới thiệu chiến dịch tới doanh nghiệp tài trợ đối ứng 1:1? Để lại thông tin để đội ngũ Give.vn đồng hành từ ngày đầu."}
          </p>
          <div className="mt-6">
            <PilotInquiryForm track="organizer" id="organizer-pilot-form" />
          </div>
        </div>
      </section>
    </div>
  )
}

function ToolkitItem({
  icon,
  title,
  href,
  linkLabel,
  infoId,
  infoLabel,
  infoText,
  children,
}: {
  icon: ReactNode
  title: string
  href: string
  linkLabel: string
  infoId?: string
  infoLabel?: string
  infoText?: string
  children: ReactNode
}) {
  return (
    <li className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0">
      <span className="justify-self-start text-primary">{icon}</span>
      <div className="mt-3 flex items-start gap-2">
        <h3 className="text-h3">{title}</h3>
        {infoLabel && infoText ? (
          <InfoTip id={infoId} label={infoLabel} className="mt-1 shrink-0">
            {infoText}
          </InfoTip>
        ) : null}
      </div>
      <p className="mt-2 max-w-[68ch] text-muted">{children}</p>
      <Link href={href} className="mt-2 inline-flex min-h-11 items-center justify-self-start link print:hidden">
        {linkLabel}
      </Link>
    </li>
  )
}
