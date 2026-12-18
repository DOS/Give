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
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import {
  formatVietnameseBankList,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

const PAGE_TITLE = "Giới thiệu Give — Nền tảng gây quỹ minh bạch không giữ tiền"

export function generateMetadata(): Metadata {
  const realtime = getPublicTingeeRealtimeSummary()
  const description = realtime.isRealtimeEnabled
    ? `Tìm hiểu mô hình Give không giữ tiền (không giữ hộ tiền) và 0% phí nền tảng của Give.vn: tiền đi thẳng tới tài khoản chiến dịch qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, hai hình thức Give (Từ thiện linh hoạt) & Back (Dự án sáng tạo chỉ thu khi đạt đủ 100% mục tiêu), hỗ trợ sao kê 47 ngân hàng NAPAS Việt Nam (CSV/Excel cho chiến dịch và PDF/CSV/Excel ngay trên trình duyệt) và Hồ sơ Nghị định 93/2021.`
    : "Tìm hiểu mô hình Give không giữ tiền (không giữ hộ tiền) và 0% phí nền tảng của Give.vn: tiền đi thẳng tới tài khoản chiến dịch qua VietQR, hai hình thức Give (Từ thiện linh hoạt) & Back (Dự án sáng tạo chỉ thu khi đạt đủ 100% mục tiêu), hỗ trợ sao kê 47 ngân hàng NAPAS Việt Nam (CSV/Excel cho chiến dịch và PDF/CSV/Excel ngay trên trình duyệt) và Hồ sơ Nghị định 93/2021."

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
    },
  }
}

interface ArchitecturePillar {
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

function buildArchitecturePillars(realtime: PublicTingeeRealtimeSummary): readonly ArchitecturePillar[] {
  const templatesNote = `Tích hợp sẵn 9 mẫu sao kê chuyên biệt (${SUPPORTED_BANKS.join(", ")}) cho toàn bộ 47 ngân hàng thành viên NAPAS.`

  return [
    {
      id: "direct-bank",
      icon: <QrCodeIcon width={24} height={24} />,
      title: "Give không giữ tiền — đi thẳng qua VietQR",
      description:
        "Mọi khoản đóng góp được chuyển trực tiếp từ ứng dụng ngân hàng của người ủng hộ tới tài khoản ngân hàng riêng đã xác minh của chiến dịch qua VietQR. Give không thu hộ, không giữ hộ tiền và không đứng làm tài khoản trung gian.",
    },
    {
      id: "zero-fee",
      icon: <HeartIcon width={24} height={24} />,
      title: "0% phí nền tảng cho cộng đồng",
      description:
        "100% số tiền nhà hảo tâm ủng hộ thuộc về chiến dịch và người thụ hưởng. Give không trích phần trăm và không khấu trừ bất kỳ khoản phí nào trên tiền quyên góp thiện nguyện.",
    },
    {
      id: "auto-reconcile",
      icon: <LedgerIcon width={24} height={24} />,
      title: realtime.isRealtimeEnabled
        ? `Đối soát tự động dưới 60 giây (${realtime.scopeShort}) & sao kê 47 ngân hàng NAPAS`
        : "Đối soát sao kê 47 ngân hàng NAPAS & Hồ sơ Nghị định 93",
      description: realtime.isRealtimeEnabled
        ? `Tự động ghi nhận giao dịch dưới 60 giây cho ${realtime.scopePhrase}, kết hợp tải lên sao kê CSV/Excel (.xlsx) cho toàn bộ 47 ngân hàng NAPAS (kiêm lớp đối soát chéo chống trùng) và xuất Hồ sơ công khai thu chi chuẩn Nghị định 93/2021/NĐ-CP.`
        : "Hỗ trợ tải lên sao kê CSV/Excel (.xlsx) cho toàn bộ 47 ngân hàng NAPAS để khớp giao dịch công khai và xuất Hồ sơ công khai thu chi chuẩn Nghị định 93/2021/NĐ-CP.",
      info: {
        id: "about-pillar-napas-info",
        label: realtime.isRealtimeEnabled
          ? realtime.totalCount === 1
            ? `Chi tiết đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và 9 mẫu sao kê chuyên biệt`
            : `Danh sách ${realtime.totalCount} ngân hàng đối soát tự động dưới 60 giây và 9 mẫu sao kê chuyên biệt`
          : "Danh sách 9 mẫu sao kê chuyên biệt cho toàn bộ 47 ngân hàng NAPAS",
        text:
          realtime.isRealtimeEnabled && realtime.infoTipText
            ? `${realtime.infoTipText} Ngoài ra, Give ${templatesNote.charAt(0).toLowerCase()}${templatesNote.slice(1)}`
            : templatesNote,
      },
    },
  ] as const
}

export function buildAboutFaqs(realtime: PublicTingeeRealtimeSummary): readonly PartnerFaqItem[] {
  const notableStatementBanks = formatVietnameseBankList(realtime.statementOnlyNotableBankNames)

  return [
    {
      id: "about-direct-bank",
      question: "“Give không giữ tiền” hoạt động như thế nào trong thực tế?",
      answer: realtime.isRealtimeEnabled
        ? `Mỗi chiến dịch trên Give.vn sử dụng một tài khoản ngân hàng riêng đứng tên ban tổ chức và đã qua bước xác minh quyền sở hữu. Khi bạn ủng hộ, hệ thống tạo mã VietQR kèm mã đối chiếu riêng để bạn chuyển khoản trực tiếp vào tài khoản của chiến dịch; Give đối soát theo 2 lớp — tự động dưới 60 giây cho ${realtime.scopePhrase} và tải lên sao kê CSV/Excel cho toàn bộ 47 ngân hàng NAPAS (kiêm lớp đối soát chéo chống trùng) — rồi công khai cho cộng đồng cùng kiểm chứng.`
        : "Mỗi chiến dịch trên Give.vn sử dụng một tài khoản ngân hàng riêng đứng tên ban tổ chức và đã qua bước xác minh quyền sở hữu. Khi bạn ủng hộ, hệ thống tạo mã VietQR kèm mã đối chiếu riêng để bạn chuyển khoản trực tiếp vào tài khoản của chiến dịch; Give đối soát qua sao kê CSV/Excel cho toàn bộ 47 ngân hàng NAPAS rồi công khai cho cộng đồng cùng kiểm chứng.",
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
        "Hình thức Give dành cho hoạt động thiện nguyện và cộng đồng với cơ chế linh hoạt: tiền ủng hộ được chuyển trực tiếp vào tài khoản chiến dịch ngay khi bạn quét VietQR và được công khai sao kê liên tục. Hình thức Back dành cho dự án sáng tạo theo nguyên tắc chỉ thu khi đạt đủ 100% mục tiêu: bạn chỉ cam kết trước và chỉ chuyển tiền khi dự án gọi đủ 100% mục tiêu trước thời hạn; nếu không đạt, cam kết tự hủy và bạn không mất khoản tiền nào.",
    },
    {
      id: "about-banks-decree-93",
      question: "Give hỗ trợ những ngân hàng nào và có đáp ứng Nghị định 93/2021 không?",
      answer: realtime.isRealtimeEnabled
        ? `Give hỗ trợ 2 lớp đối soát: tự động dưới 60 giây cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) và tải lên sao kê CSV/Excel (.xlsx) cho toàn bộ 47 ngân hàng NAPAS tại Việt Nam. Nền tảng thiết kế theo nguyên tắc mỗi chiến dịch một tài khoản riêng, tự động ẩn thông tin cá nhân nhạy cảm và cung cấp bộ công cụ lập Hồ sơ công khai thu chi tham chiếu Nghị định 93/2021/NĐ-CP.`
        : "Give hỗ trợ nhập sao kê CSV/Excel (.xlsx) cho toàn bộ 47 ngân hàng NAPAS tại Việt Nam để đối soát giao dịch công khai. Nền tảng thiết kế theo nguyên tắc mỗi chiến dịch một tài khoản riêng, tự động ẩn thông tin cá nhân nhạy cảm và cung cấp bộ công cụ lập Hồ sơ công khai thu chi tham chiếu Nghị định 93/2021/NĐ-CP.",
      bullets: realtime.isRealtimeEnabled
        ? [
            [
              realtime.totalCount === 1
                ? `Đối soát tự động dưới 60 giây hiện bật cho ${realtime.breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`
                : `${realtime.totalCount} ngân hàng đối soát tự động dưới 60 giây: ${realtime.breakdownText}, giữ nguyên nguyên tắc không giữ tiền và 0% phí nền tảng.`,
              realtime.personalOnlyNote,
            ]
              .filter((part) => part !== "")
              .join(" "),
            `Toàn bộ 47 ngân hàng NAPAS (bao gồm ${notableStatementBanks} và 9 mẫu sao kê chuyên biệt: ${SUPPORTED_BANKS.join(", ")}) hỗ trợ nhập sao kê CSV/Excel kiêm lớp đối soát chéo chống trùng; riêng /kiem-tra-sao-ke hỗ trợ kiểm tra cục bộ trên trình duyệt với PDF gốc kỹ thuật số, CSV, TSV và Excel (.xlsx).`,
          ]
        : [
            `Toàn bộ 47 ngân hàng NAPAS (với 9 mẫu sao kê chuyên biệt: ${SUPPORTED_BANKS.join(", ")}) hỗ trợ nhập sao kê CSV/Excel; riêng /kiem-tra-sao-ke hỗ trợ kiểm tra cục bộ trên trình duyệt với PDF gốc kỹ thuật số, CSV, TSV và Excel (.xlsx).`,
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
 * Canonical Vietnamese About page (`/gioi-thieu`, DOS/Give#544).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, vertical rhythm 64px phone / 96px desktop.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - Max 1 primary CTA per visual region, `min-h-11` interactive targets, sequential headings.
 * - `FAQPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function AboutPage() {
  const realtime = getPublicTingeeRealtimeSummary()
  const architecturePillars = buildArchitecturePillars(realtime)
  const aboutFaqs = buildAboutFaqs(realtime)
  const faqJsonLd = buildFaqPageJsonLd(aboutFaqs)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
              Giới thiệu Give · DOS Labs Vietnam
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Nền tảng gây quỹ minh bạch không giữ tiền tại Việt Nam
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Give.vn được xây dựng với một nguyên tắc nhất quán: Give không giữ tiền — tiền đi thẳng tới tài khoản chiến dịch qua VietQR, với 0% phí nền tảng, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sổ cái sao kê 47 ngân hàng NAPAS để bất kỳ ai cũng có thể tự kiểm chứng từng khoản thu, chi.`
                : "Give.vn được xây dựng với một nguyên tắc nhất quán: Give không giữ tiền — tiền đi thẳng tới tài khoản chiến dịch qua VietQR, với 0% phí nền tảng và sổ cái sao kê 47 ngân hàng NAPAS để bất kỳ ai cũng có thể tự kiểm chứng từng khoản thu, chi."}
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
          Thay vì thu hộ qua ví trung gian, Give tách bạch hoàn toàn dòng tiền ngân hàng khỏi hạ tầng công nghệ hiển thị
          và đối soát sao kê công khai.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {architecturePillars.map((pillar) => (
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
          Mỗi chiến dịch công bố rõ cơ chế tiếp nhận ngay từ đầu để người ủng hộ và người đồng hành biết chính xác dòng
          tiền vận hành ra sao.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6 lg:p-8">
            <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
              <HeartIcon width={24} height={24} />
            </span>
            <h3 className="mt-4 text-h3">Give — Từ thiện linh hoạt</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Dành cho cứu trợ khẩn cấp, học bổng, y tế và hoạt động xã hội. Tiền ủng hộ chuyển thẳng qua VietQR vào tài
              khoản riêng của chiến dịch, được đối soát sao kê tự động và giải trình chứng từ chi công khai theo chuẩn
              Nghị định 93/2021.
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
            <h3 className="mt-4 text-h3">Back — Dự án sáng tạo (Chỉ thu khi đạt đủ 100% mục tiêu)</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Dành cho xuất bản sách, phim độc lập, thiết kế văn hóa và sản phẩm cộng đồng. Người đồng hành cam kết
              trước và chỉ chuyển khoản qua VietQR khi dự án đạt đủ 100% mục tiêu trước hạn; nếu không đạt mục tiêu, cam
              kết tự hủy và không phát sinh thanh toán.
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
              ? "Bộ công cụ minh bạch, đối soát dưới 60 giây & 47 ngân hàng NAPAS"
              : "Bộ công cụ minh bạch & sao kê 47 ngân hàng NAPAS"}
          </h2>
          <InfoTip
            id="about-supported-banks-info"
            label={
              realtime.isRealtimeEnabled
                ? realtime.totalCount === 1
                  ? `Chi tiết đối soát dưới 60 giây cho ${realtime.scopePhrase}, 9 mẫu sao kê chuyên biệt và định dạng hỗ trợ`
                  : `Danh sách ${realtime.totalCount} ngân hàng đối soát dưới 60 giây, 9 mẫu sao kê chuyên biệt và định dạng hỗ trợ`
                : "Danh sách 9 mẫu sao kê chuyên biệt cho 47 ngân hàng NAPAS và định dạng hỗ trợ"
            }
          >
            {realtime.isRealtimeEnabled && realtime.infoTipText
              ? `${realtime.infoTipText} Ngoài ra hỗ trợ 9 mẫu sao kê chuyên biệt (${SUPPORTED_BANKS.join(", ")}) cho toàn bộ 47 ngân hàng NAPAS: nhập sao kê chiến dịch bằng CSV/Excel (.xlsx), và kiểm tra trực tiếp trên trình duyệt với PDF gốc kỹ thuật số, CSV, TSV, Excel (.xlsx).`
              : `Hỗ trợ 9 mẫu sao kê chuyên biệt (${SUPPORTED_BANKS.join(", ")}) cho toàn bộ 47 ngân hàng NAPAS: nhập sao kê chiến dịch bằng CSV/Excel (.xlsx), và kiểm tra trực tiếp trên trình duyệt với PDF gốc kỹ thuật số, CSV, TSV, Excel (.xlsx).`}
          </InfoTip>
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          {realtime.isRealtimeEnabled
            ? `Kết hợp đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, trình phân tích sao kê 47 ngân hàng NAPAS và bộ công cụ kiểm chứng độc lập cho người ủng hộ cùng ban tổ chức.`
            : "Kết hợp trình phân tích sao kê 47 ngân hàng NAPAS và bộ công cụ kiểm chứng độc lập cho người ủng hộ cùng ban tổ chức."}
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
            title="Công cụ thử đọc & đối soát sao kê PDF / CSV / Excel"
            href="/kiem-tra-sao-ke"
            linkLabel="Thử kiểm tra sao kê (0 tải lên máy chủ) →"
          >
            Chạy 100% trên trình duyệt với tệp PDF gốc kỹ thuật số, CSV, TSV, Excel (.xlsx) của 47 ngân hàng NAPAS hoặc
            9 mẫu sao kê 1 chạm — tự động ẩn SĐT, CCCD và kiểm tra chuỗi số dư.
          </ExploreItem>

          <ExploreItem
            icon={<CheckBadgeIcon width={24} height={24} />}
            title="Bộ công cụ Nghị định 93/2021/NĐ-CP"
            href="/nghi-dinh-93"
            linkLabel="Mở hướng dẫn & công cụ Nghị định 93 →"
          >
            Hướng dẫn thực hành tách bạch tài khoản nhận tiền, quản lý chứng từ giải ngân và chuẩn bị hồ sơ công khai
            thu chi chuẩn Nghị định 93/2021.
          </ExploreItem>

          <ExploreItem
            icon={<ShieldIcon width={24} height={24} />}
            title="Kiểm tra rủi ro AI Vision & DOSafe cho người ủng hộ"
            href="/kiem-tra-ai"
            linkLabel="Mở công cụ kiểm tra AI & DOSafe →"
            infoId="about-tool-ai-checker-info"
            infoLabel="Cơ chế bảo vệ dữ liệu cá nhân theo Nghị định 13 khi quét ảnh"
            infoText="Ảnh chụp chỉ được thu gọn trên trình duyệt rồi gửi phân tích một lần bằng AI Vision để đọc thông tin; hệ thống không bao giờ lưu tệp ảnh gốc trên máy chủ, kho lưu trữ hay cơ sở dữ liệu theo Nghị định 13/2023/NĐ-CP."
          >
            Quét ảnh chụp bài kêu gọi, biên nhận chuyển khoản (chỉ phân tích tạm thời, không lưu ảnh trên máy chủ) và
            đối chiếu số điện thoại, số tài khoản 47 ngân hàng NAPAS qua DOSafe.
          </ExploreItem>

          <ExploreItem
            icon={<SparkIcon width={24} height={24} />}
            title="Trợ lý AI viết chiến dịch & Kiểm tra Nghị định 93 + DOSafe"
            href="/tao-chien-dich"
            linkLabel="Thử Trợ lý AI khi tạo chiến dịch →"
            infoId="about-tool-ai-assistant-info"
            infoLabel="Quyền kiểm soát nội dung và bảo vệ dữ liệu cá nhân theo Nghị định 13"
            infoText="Mọi gợi ý chỉ áp dụng khi bạn chủ động chọn 1 chạm kèm nút Hoàn tác (không tự ghi đè nội dung gốc), đồng thời tự che ẩn dữ liệu cá nhân theo Nghị định 13 trước khi gửi AI."
          >
            Chấm điểm sẵn sàng Nghị định 93 theo thời gian thực ngay trên trình duyệt, gợi ý biên tập 1 chạm kèm nút
            Hoàn tác và kiểm tra chéo DOSafe trước khi gửi duyệt.
          </ExploreItem>

          <ExploreItem
            icon={<UsersIcon width={24} height={24} />}
            title="Kết nối tài trợ đối ứng CSR 1:1"
            href="/doanh-nghiep"
            linkLabel="Tìm hiểu chương trình doanh nghiệp CSR →"
          >
            Giúp doanh nghiệp nhân đôi tác động thiện nguyện cùng cộng đồng mà không qua trung gian giữ tiền, đầy đủ dữ
            liệu CSV/PDF cho kiểm toán ESG.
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
