import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { PartnerFaqAccordion, type PartnerFaqItem } from "@/components/partners/PartnerFaqAccordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import {
  BankIcon,
  CheckBadgeIcon,
  EyeIcon,
  HeartIcon,
  LedgerIcon,
  QrCodeIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { buildAboutPressFactSheet } from "@/lib/about-fact-card"
import { siteOrigin } from "@/lib/auth/origin"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import {
  buildBreadcrumbListJsonLd,
  buildFaqPageJsonLd,
  buildStaticWebPageJsonLd,
  canonicalJsonLdOrigin,
  safeJsonLd,
} from "@/lib/jsonld"
import {
  formatVietnameseBankList,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { AboutPressKitCard } from "./AboutPressKitCard"

const PAGE_TITLE = "Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền"

function buildPageDescription(realtime: PublicTingeeRealtimeSummary): string {
  return realtime.isRealtimeEnabled
    ? `Tìm hiểu mô hình Give không giữ tiền và 0% phí nền tảng của Give.vn: tiền ủng hộ đi thẳng tới tài khoản chiến dịch qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, hai hình thức Give (Từ thiện linh hoạt) & Back (Dự án sáng tạo chỉ thu khi đạt đủ 100% mục tiêu), hỗ trợ đọc file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam và Hồ sơ Nghị định 93/2021.`
    : "Tìm hiểu mô hình Give không giữ tiền và 0% phí nền tảng của Give.vn: tiền ủng hộ đi thẳng tới tài khoản chiến dịch qua VietQR, hai hình thức Give (Từ thiện linh hoạt) & Back (Dự án sáng tạo chỉ thu khi đạt đủ 100% mục tiêu), hỗ trợ đọc file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam và Hồ sơ Nghị định 93/2021."
}

export function generateMetadata(): Metadata {
  const description = buildPageDescription(getPublicTingeeRealtimeSummary())

  return {
    title: PAGE_TITLE,
    description,
    alternates: { canonical: "/gioi-thieu" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${PAGE_TITLE} · Give`,
      description,
      url: "/gioi-thieu",
      images: [
        {
          url: "/gioi-thieu/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Giới thiệu Give — Nền tảng gây quỹ minh bạch 0% phí, không giữ tiền · Give",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${PAGE_TITLE} · Give`,
      description,
      images: ["/gioi-thieu/opengraph-image"],
    },
  }
}

interface ArchitecturePillar {
  readonly id: string
  readonly icon: ReactNode
  readonly title: string
  readonly description: string
  readonly info: {
    readonly id: string
    readonly label: string
    readonly text: string
  }
}

const SUPPORTED_BANKS = [
  "MB Bank",
  "Vietcombank",
  "BIDV",
  "ACB",
  "Techcombank",
  "VPBank",
  "TPBank",
  "VietinBank",
  "Sacombank",
] as const

function buildBankSupportDetailsText(realtime: PublicTingeeRealtimeSummary): string {
  const notableStatementBanks = formatVietnameseBankList(realtime.statementOnlyNotableBankNames)
  const excludedWallets = formatVietnameseBankList(realtime.excludedWalletNames)
  const templatesNote = `Tích hợp sẵn mẫu sao kê 1 chạm cho các ngân hàng phổ biến (${SUPPORTED_BANKS.join(", ")}) cùng khả năng đọc file sao kê ngân hàng của hầu hết ngân hàng Việt Nam và xuất Hồ sơ công khai thu chi chuẩn Nghị định 93/2021/NĐ-CP.`

  if (!realtime.isRealtimeEnabled) {
    return templatesNote
  }

  const enabledBankLabels = realtime.enabledBanks.map((bank) => bank.displayLabel).join(", ")
  const lead =
    realtime.totalCount === 1
      ? `Đối soát tự động dưới 60 giây hiện bật cho ngân hàng ${enabledBankLabels}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`
      : `Đối soát tự động dưới 60 giây hiện bật cho ${realtime.totalCount} ngân hàng (${enabledBankLabels}), giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`

  const statementFallback =
    notableStatementBanks !== ""
      ? `Hầu hết ngân hàng Việt Nam (bao gồm ${notableStatementBanks}) đều hỗ trợ tải lên file sao kê ngân hàng kiêm lớp đối soát chéo chống trùng.`
      : "Hầu hết ngân hàng Việt Nam đều hỗ trợ tải lên file sao kê ngân hàng kiêm lớp đối soát chéo chống trùng."

  const walletExclusion =
    excludedWallets !== ""
      ? `Ví điện tử (như ${excludedWallets}) không được hỗ trợ để đảm bảo nguyên tắc không giữ tiền trung gian.`
      : ""

  return [lead, realtime.personalOnlyNote, statementFallback, templatesNote, walletExclusion]
    .filter((part) => part !== "")
    .join(" ")
}

function buildArchitecturePillars(realtime: PublicTingeeRealtimeSummary): readonly ArchitecturePillar[] {
  const bankDetailsText = buildBankSupportDetailsText(realtime)

  return [
    {
      id: "direct-bank",
      icon: <QrCodeIcon width={24} height={24} />,
      title: "Tiền đi thẳng qua VietQR",
      description: "Mọi khoản ủng hộ chuyển trực tiếp tới tài khoản ngân hàng riêng đã xác minh của chiến dịch.",
      info: {
        id: "about-pillar-direct-info",
        label: "Giải thích nguyên tắc Give không giữ tiền và tài khoản ngân hàng riêng",
        text: "Give không thu hộ, không giữ tiền và không đứng làm tài khoản trung gian. Mỗi chiến dịch sử dụng một tài khoản ngân hàng riêng đứng tên ban tổ chức và đã xác minh quyền sở hữu trước khi mở nhận ủng hộ.",
      },
    },
    {
      id: "zero-fee",
      icon: <HeartIcon width={24} height={24} />,
      title: "0% phí nền tảng cho cộng đồng",
      description: "100% số tiền bạn ủng hộ thuộc về chiến dịch; Give không trích phần trăm trên tiền thiện nguyện.",
      info: {
        id: "about-pillar-fee-info",
        label: "Nguồn lực duy trì vận hành Give.vn với 0% phí nền tảng",
        text: "Give.vn được DOS Labs Vietnam phát triển và duy trì thông qua gói phần mềm hỗ trợ vận hành tài trợ đối ứng CSR cho doanh nghiệp đối tác cùng các đóng góp tự nguyện cho hạ tầng công nghệ.",
      },
    },
    {
      id: "auto-reconcile",
      icon: <LedgerIcon width={24} height={24} />,
      title: realtime.isRealtimeEnabled
        ? `Đối soát tự động (${realtime.scopeShort}) & sao kê công khai`
        : "Đối soát sao kê & Hồ sơ Nghị định 93",
      description: realtime.isRealtimeEnabled
        ? `Tự động ghi nhận dưới 60 giây cho ${realtime.scopePhrase}, kết hợp tải file sao kê cho hầu hết ngân hàng Việt Nam.`
        : "Hỗ trợ tải file sao kê cho hầu hết ngân hàng Việt Nam để đối chiếu công khai và lập Hồ sơ Nghị định 93/2021.",
      info: {
        id: "about-pillar-banks-info",
        label: realtime.isRealtimeEnabled
          ? realtime.totalCount === 1
            ? `Chi tiết đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và mẫu sao kê ngân hàng`
            : `Danh sách ${realtime.totalCount} ngân hàng đối soát tự động dưới 60 giây và mẫu sao kê ngân hàng`
          : "Danh sách mẫu sao kê cho hầu hết ngân hàng Việt Nam và chuẩn Nghị định 93/2021",
        text: bankDetailsText,
      },
    },
  ] as const
}

export function buildAboutFaqs(realtime: PublicTingeeRealtimeSummary): readonly PartnerFaqItem[] {
  const notableStatementBanks = formatVietnameseBankList(realtime.statementOnlyNotableBankNames)
  const enabledBankLabels = realtime.enabledBanks.map((bank) => bank.displayLabel).join(", ")

  return [
    {
      id: "about-direct-bank",
      question: "“Give không giữ tiền” hoạt động như thế nào trong thực tế?",
      answer: realtime.isRealtimeEnabled
        ? `Mỗi chiến dịch trên Give.vn dùng một tài khoản ngân hàng riêng đứng tên ban tổ chức và đã xác minh quyền sở hữu. Khi bạn ủng hộ, hệ thống tạo mã VietQR kèm mã đối chiếu riêng để bạn chuyển khoản trực tiếp vào tài khoản chiến dịch; Give đối soát theo 2 lớp — tự động dưới 60 giây cho ${realtime.scopePhrase} và tải lên file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam (kiêm lớp đối soát chéo chống trùng) — rồi công khai cho cộng đồng cùng kiểm chứng.`
        : "Mỗi chiến dịch trên Give.vn dùng một tài khoản ngân hàng riêng đứng tên ban tổ chức và đã xác minh quyền sở hữu. Khi bạn ủng hộ, hệ thống tạo mã VietQR kèm mã đối chiếu riêng để bạn chuyển khoản trực tiếp vào tài khoản chiến dịch; Give đối soát qua file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam rồi công khai cho cộng đồng cùng kiểm chứng.",
    },
    {
      id: "about-zero-fee-sustainability",
      question: "Give thu 0% phí nền tảng thì duy trì vận hành bằng nguồn lực nào?",
      answer:
        "Give.vn thu 0% phí nền tảng trên tiền quyên góp thiện nguyện để 100% tấm lòng của cộng đồng đi trọn tới người thụ hưởng. Hệ thống được DOS Labs Vietnam phát triển và duy trì thông qua gói phần mềm hỗ trợ vận hành tài trợ đối ứng CSR cho doanh nghiệp đối tác cùng các đóng góp tự nguyện cho hạ tầng công nghệ.",
    },
    {
      id: "about-two-modes",
      question: "Khác biệt giữa hình thức Give (Từ thiện) và Back (Dự án sáng tạo) là gì?",
      answer:
        "Hình thức Give dành cho hoạt động thiện nguyện và cộng đồng với cơ chế linh hoạt: tiền ủng hộ đi thẳng vào tài khoản chiến dịch ngay khi bạn quét VietQR và được công khai sao kê liên tục. Hình thức Back dành cho dự án sáng tạo theo nguyên tắc chỉ thu khi đạt đủ 100% mục tiêu: bạn chỉ cam kết trước và chỉ chuyển tiền khi dự án gọi đủ 100% mục tiêu trước hạn; nếu không đạt, cam kết tự hủy và bạn không mất khoản tiền nào.",
    },
    {
      id: "about-banks-decree-93",
      question: "Give hỗ trợ những ngân hàng nào và có đáp ứng Nghị định 93/2021 không?",
      answer: realtime.isRealtimeEnabled
        ? `Give hỗ trợ 2 lớp đối soát: tự động dưới 60 giây cho ${realtime.scopePhrase} và tải lên file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam. Nền tảng thiết kế theo nguyên tắc mỗi chiến dịch một tài khoản riêng, tự động ẩn thông tin cá nhân nhạy cảm và cung cấp bộ công cụ lập Hồ sơ công khai thu chi tham chiếu Nghị định 93/2021/NĐ-CP.`
        : "Give hỗ trợ nhập file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam để đối soát giao dịch công khai. Nền tảng thiết kế theo nguyên tắc mỗi chiến dịch một tài khoản riêng, tự động ẩn thông tin cá nhân nhạy cảm và cung cấp bộ công cụ lập Hồ sơ công khai thu chi tham chiếu Nghị định 93/2021/NĐ-CP.",
      bullets: realtime.isRealtimeEnabled
        ? [
            [
              realtime.totalCount === 1
                ? `Đối soát tự động dưới 60 giây hiện bật cho ngân hàng ${enabledBankLabels}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`
                : `${realtime.totalCount} ngân hàng đối soát tự động dưới 60 giây (${enabledBankLabels}), giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`,
              realtime.personalOnlyNote,
            ]
              .filter((part) => part !== "")
              .join(" "),
            `Hầu hết ngân hàng Việt Nam (bao gồm ${notableStatementBanks} và các mẫu sao kê 1 chạm cho ${SUPPORTED_BANKS.join(", ")}) hỗ trợ tải lên file sao kê ngân hàng kiêm lớp đối soát chéo chống trùng; riêng /kiem-tra-sao-ke chạy trực tiếp trên trình duyệt mà không tải tệp lên máy chủ.`,
          ]
        : [
            `Hầu hết ngân hàng Việt Nam (với các mẫu sao kê 1 chạm cho ${SUPPORTED_BANKS.join(", ")}) hỗ trợ tải lên file sao kê ngân hàng; riêng /kiem-tra-sao-ke chạy trực tiếp trên trình duyệt mà không tải tệp lên máy chủ.`,
          ],
    },
    {
      id: "about-dos-labs",
      question: "Ai là đơn vị xây dựng và vận hành Give.vn?",
      answer:
        "Give.vn là sản phẩm thuộc hệ sinh thái DOS, được thiết kế và vận hành bởi đội ngũ DOS Labs Vietnam với mục tiêu xây dựng hạ tầng phần mềm minh bạch, tối giản và đáng tin cậy cho các hoạt động gây quỹ cộng đồng tại Việt Nam.",
    },
  ] as const
}

/** Fail-closed default About FAQs (Safe Mode, zero unverified realtime claims). */
export const ABOUT_FAQS: readonly PartnerFaqItem[] = buildAboutFaqs(SAFE_MODE_TINGEE_SUMMARY)

/**
 * Canonical Vietnamese About page (`/gioi-thieu`, DOS/Give#544, UX Wave 6A DOS/Give#1084).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, vertical rhythm 64px phone / 96px desktop.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - Progressive disclosure via `<InfoTip>` for supplemental bank/legal rationale.
 * - Max 1 primary CTA per visual region, `min-h-11` interactive targets, sequential headings.
 * - `FAQPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function AboutPage() {
  const realtime = getPublicTingeeRealtimeSummary()
  const architecturePillars = buildArchitecturePillars(realtime)
  const aboutFaqs = buildAboutFaqs(realtime)
  const faqJsonLd = buildFaqPageJsonLd(aboutFaqs)
  const canonicalOrigin = canonicalJsonLdOrigin(siteOrigin())
  const pressSheet = buildAboutPressFactSheet({
    origin: canonicalOrigin,
    realtimeEnabled: realtime.isRealtimeEnabled,
  })
  const webPageJsonLd = buildStaticWebPageJsonLd({
    origin: canonicalOrigin,
    type: "AboutPage",
    path: "/gioi-thieu",
    name: PAGE_TITLE,
    description: buildPageDescription(realtime),
  })
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Giới thiệu", path: "/gioi-thieu" },
      ])
    : null
  const bankDetailsText = buildBankSupportDetailsText(realtime)

  return (
    <>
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
            <Badge tone="brand" wrap icon={<ShieldIcon width={14} height={14} />}>
              Giới thiệu Give · DOS Labs Vietnam
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Nền tảng gây quỹ minh bạch không giữ tiền tại Việt Nam
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Tiền ủng hộ đi thẳng qua VietQR vào tài khoản riêng của chiến dịch với 0% phí nền tảng, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và công khai file sao kê cho hầu hết ngân hàng Việt Nam.`
                : "Tiền ủng hộ đi thẳng qua VietQR vào tài khoản riêng của chiến dịch với 0% phí nền tảng và công khai file sao kê cho hầu hết ngân hàng Việt Nam để ai cũng có thể tự kiểm chứng."}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <ButtonLink href="/chien-dich" size="lg" className="max-sm:w-full">
                Khám phá chiến dịch
              </ButtonLink>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Trải nghiệm chiến dịch mẫu 60 giây
              </Link>
              <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
                Xem sổ cái minh bạch
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section
        id="kien-truc"
        aria-labelledby="kien-truc-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="kien-truc-heading" className="text-h2 text-balance">
          Kiến trúc không giữ tiền và 0% phí nền tảng
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Give tách bạch hoàn toàn dòng tiền ngân hàng khỏi hạ tầng hiển thị để mọi khoản thu, chi đều tự kiểm chứng
          được.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {architecturePillars.map((pillar) => (
            <li key={pillar.id} className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6">
              <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                {pillar.icon}
              </span>
              <div className="mt-4 flex items-start justify-between gap-2">
                <h3 className="text-h3">{pillar.title}</h3>
                <InfoTip id={pillar.info.id} label={pillar.info.label} className="mt-1 shrink-0">
                  {pillar.info.text}
                </InfoTip>
              </div>
              <p className="mt-2 max-w-[68ch] text-muted">{pillar.description}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="hai-hinh-thuc"
        aria-labelledby="hai-hinh-thuc-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="hai-hinh-thuc-heading" className="text-h2 text-balance">
          Hai hình thức gây quỹ rõ ràng trên cùng một nền tảng
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mỗi chiến dịch công bố rõ cơ chế tiếp nhận ngay từ đầu để người ủng hộ biết chính xác dòng tiền vận hành ra
          sao.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6 lg:p-8">
            <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
              <HeartIcon width={24} height={24} />
            </span>
            <div className="mt-4 flex items-start justify-between gap-2">
              <h3 className="text-h3">Give — Từ thiện linh hoạt</h3>
              <InfoTip
                id="about-mode-give-info"
                label="Chi tiết đối soát sao kê và chứng từ Nghị định 93/2021 của hình thức Give"
                className="mt-1 shrink-0"
              >
                Tiền ủng hộ đi thẳng qua VietQR vào tài khoản riêng của chiến dịch, được đối soát sao kê liên tục và
                giải trình chứng từ chi công khai theo chuẩn Nghị định 93/2021/NĐ-CP.
              </InfoTip>
            </div>
            <p className="mt-2 max-w-[68ch] text-muted">
              Dành cho cứu trợ khẩn cấp, học bổng, y tế và hoạt động xã hội; tiền đi thẳng vào tài khoản riêng và công
              khai sao kê liên tục.
            </p>
            <div className="mt-4">
              <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center link">
                Dành cho Tổ chức &amp; Nhà vận động →
              </Link>
            </div>
          </div>

          <div className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6 lg:p-8">
            <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-accent-soft text-accent">
              <SparkIcon width={24} height={24} />
            </span>
            <div className="mt-4 flex items-start justify-between gap-2">
              <h3 className="text-h3">Back — Dự án sáng tạo</h3>
              <InfoTip
                id="about-mode-back-info"
                label="Chi tiết cơ chế chỉ thu khi đạt đủ 100% mục tiêu của hình thức Back"
                className="mt-1 shrink-0"
              >
                Người đồng hành cam kết trước và chỉ chuyển khoản qua VietQR khi dự án đạt đủ 100% mục tiêu trước thời
                hạn; nếu không đạt, cam kết tự hủy và không phát sinh thanh toán.
              </InfoTip>
            </div>
            <p className="mt-2 max-w-[68ch] text-muted">
              Dành cho xuất bản sách, phim độc lập và sản phẩm cộng đồng; chỉ thu khi đạt đủ 100% mục tiêu trước hạn.
            </p>
            <div className="mt-4">
              <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center link">
                Khởi tạo chiến dịch hoặc dự án mới →
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section
        id="cong-cu-minh-bach"
        aria-labelledby="cong-cu-minh-bach-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="cong-cu-minh-bach-heading" className="text-h2 text-balance">
            {realtime.isRealtimeEnabled
              ? "Bộ công cụ minh bạch & đối soát dưới 60 giây"
              : "Bộ công cụ minh bạch & kiểm tra sao kê"}
          </h2>
          <InfoTip
            id="about-supported-banks-info"
            label={
              realtime.isRealtimeEnabled
                ? realtime.totalCount === 1
                  ? `Chi tiết đối soát dưới 60 giây cho ${realtime.scopePhrase} và danh sách ngân hàng hỗ trợ sao kê`
                  : `Danh sách ${realtime.totalCount} ngân hàng đối soát dưới 60 giây và ngân hàng hỗ trợ sao kê`
                : "Danh sách mẫu sao kê cho hầu hết ngân hàng Việt Nam"
            }
          >
            {bankDetailsText}
          </InfoTip>
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          {realtime.isRealtimeEnabled
            ? `Kết hợp đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và bộ công cụ kiểm chứng độc lập cho người ủng hộ cùng ban tổ chức.`
            : "Kết hợp trình đọc file sao kê ngân hàng cho hầu hết ngân hàng Việt Nam và bộ công cụ kiểm chứng độc lập cho cộng đồng."}
        </p>

        <ul className="mt-6 grid gap-8 md:grid-cols-2 md:gap-6">
          <ExploreItem
            icon={<EyeIcon width={24} height={24} />}
            title="Sổ cái minh bạch trực tiếp"
            href="/minh-bach"
            linkLabel="Xem sổ cái minh bạch →"
          >
            Theo dõi tổng quan số liệu thực nhận toàn nền tảng, quy tắc xác minh tài khoản và cách mỗi giao dịch được
            đối soát công khai.
          </ExploreItem>

          <ExploreItem
            icon={<BankIcon width={24} height={24} />}
            title="Công cụ thử đọc & kiểm tra file sao kê ngân hàng"
            href="/kiem-tra-sao-ke"
            linkLabel="Thử kiểm tra sao kê (0 tải lên máy chủ) →"
          >
            Chạy 100% trên trình duyệt với file sao kê ngân hàng của hầu hết ngân hàng Việt Nam — tự động ẩn SĐT, CCCD
            và kiểm tra chuỗi số dư.
          </ExploreItem>

          <ExploreItem
            icon={<CheckBadgeIcon width={24} height={24} />}
            title="Bộ công cụ Nghị định 93/2021/NĐ-CP"
            href="/nghi-dinh-93"
            linkLabel="Mở hướng dẫn & công cụ Nghị định 93 →"
          >
            Hướng dẫn tách bạch tài khoản nhận tiền, quản lý chứng từ giải ngân và chuẩn bị hồ sơ công khai thu chi
            chuẩn Nghị định 93/2021.
          </ExploreItem>

          <ExploreItem
            icon={<ShieldIcon width={24} height={24} />}
            title="Kiểm tra rủi ro bằng AI cho người ủng hộ"
            href="/kiem-tra"
            linkLabel="Mở công cụ kiểm tra rủi ro AI →"
            infoId="about-tool-ai-checker-info"
            infoLabel="Cơ chế bảo vệ dữ liệu cá nhân theo Nghị định 13 khi quét ảnh"
            infoText="Ảnh chụp chỉ được thu gọn trên trình duyệt rồi gửi phân tích một lần để đọc thông tin; hệ thống không bao giờ lưu tệp ảnh gốc trên máy chủ, kho lưu trữ hay cơ sở dữ liệu theo Nghị định 13/2023/NĐ-CP."
          >
            Quét ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản (chỉ phân tích tạm thời, không lưu ảnh trên máy chủ)
            và đối chiếu số điện thoại, số tài khoản có dấu hiệu rủi ro.
          </ExploreItem>

          <ExploreItem
            icon={<SparkIcon width={24} height={24} />}
            title="Trợ lý AI soạn thảo & kiểm tra Nghị định 93"
            href="/tao-chien-dich"
            linkLabel="Thử Trợ lý AI khi tạo chiến dịch →"
            infoId="about-tool-ai-assistant-info"
            infoLabel="Quyền kiểm soát nội dung và bảo vệ dữ liệu cá nhân theo Nghị định 13"
            infoText="Mọi gợi ý chỉ áp dụng khi bạn chủ động chọn 1 chạm kèm nút Hoàn tác (không tự ghi đè nội dung gốc), đồng thời tự che ẩn dữ liệu cá nhân theo Nghị định 13 trước khi gửi AI."
          >
            Chấm điểm sẵn sàng Nghị định 93 theo thời gian thực, gợi ý biên tập 1 chạm kèm nút Hoàn tác và rà soát rủi
            ro trước khi gửi duyệt.
          </ExploreItem>

          <ExploreItem
            icon={<UsersIcon width={24} height={24} />}
            title="Kết nối tài trợ đối ứng CSR 1:1"
            href="/doanh-nghiep"
            linkLabel="Tìm hiểu chương trình doanh nghiệp CSR →"
          >
            Giúp doanh nghiệp nhân đôi tác động thiện nguyện cùng cộng đồng mà không qua trung gian giữ tiền, kèm đầy đủ
            báo cáo minh bạch cho doanh nghiệp.
          </ExploreItem>
        </ul>
      </section>

      <section id="dos-labs" aria-labelledby="dos-labs-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <div className="rounded-md bg-surface p-6 lg:p-8">
          <h2 id="dos-labs-heading" className="text-h2 text-balance">
            Về DOS Labs Vietnam
          </h2>
          <p className="mt-4 max-w-[68ch] text-fg">
            Give.vn được nghiên cứu, thiết kế và vận hành bởi đội ngũ{" "}
            <strong className="font-semibold">DOS Labs Vietnam</strong> — nhóm kỹ sư xây dựng hạ tầng số tối giản, lấy
            quyền riêng tư và tính kiểm chứng được làm mặc định, cùng hệ thống xác thực thống nhất DOS.Me.
          </p>
          <p className="mt-4 max-w-[68ch] text-muted">
            Chúng tôi tin rằng niềm tin trong hoạt động thiện nguyện và sáng tạo cộng đồng không nên dựa vào lời hứa
            suông, mà phải dựa trên cấu trúc kỹ thuật rõ ràng: tiền không qua trung gian, dữ liệu cá nhân được ẩn danh
            tự động và mọi con số đều có thể đối chiếu độc lập.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/dieu-khoan" className="inline-flex min-h-11 items-center link">
              Đọc Điều khoản sử dụng →
            </Link>
            <Link href="/bao-mat" className="inline-flex min-h-11 items-center link">
              Đọc Chính sách bảo mật →
            </Link>
            <Link href="/lien-he" className="inline-flex min-h-11 items-center link">
              Liên hệ đội ngũ Give →
            </Link>
          </div>
        </div>
        <AboutPressKitCard realtimeEnabled={realtime.isRealtimeEnabled} pressSheet={pressSheet} className="mt-6" />
      </section>

      <PartnerFaqAccordion
        id="hoi-dap-gioi-thieu"
        heading="Câu hỏi thường gặp về Give.vn"
        description="Giải đáp nhanh về kiến trúc không giữ tiền, chính sách 0% phí nền tảng, hai hình thức Give/Back và đội ngũ vận hành."
        items={aboutFaqs}
        className="container-page pt-16 lg:pt-24"
      />

      <section aria-labelledby="gioi-thieu-cta-heading" className="mt-16 border-t border-border bg-surface lg:mt-24">
        <div className="container-page py-16 lg:py-24">
          <h2 id="gioi-thieu-cta-heading" className="text-h2 text-balance">
            Sẵn sàng bắt đầu một chiến dịch minh bạch?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khởi tạo trang gây quỹ 0% phí nền tảng ngay hôm nay hoặc gửi trao đổi trực tiếp tới{" "}
            <a href={GIVE_CONTACT_HREF} className="link">
              {GIVE_CONTACT_EMAIL}
            </a>
            .
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch miễn phí
            </ButtonLink>
            <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
              Trải nghiệm chiến dịch mẫu 60 giây
            </Link>
            <Link href="/lien-he" className="inline-flex min-h-11 items-center justify-center link">
              Liên hệ đội ngũ Give
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}

function ExploreItem({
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
      <Link href={href} className="mt-2 inline-flex min-h-11 items-center justify-self-start link">
        {linkLabel}
      </Link>
    </li>
  )
}
