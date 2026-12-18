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
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import type { PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

const PAGE_TITLE = "Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động"

export function generateMetadata(): Metadata {
  const realtime = getPublicTingeeRealtimeSummary()
  const description = realtime.isRealtimeEnabled
    ? `Gây quỹ thiện nguyện 0% phí nền tảng trên Give.vn. Tiền ủng hộ đi thẳng về tài khoản ngân hàng qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, sao kê 47 ngân hàng NAPAS và xuất Hồ sơ minh bạch theo Nghị định 93/2021.`
    : "Gây quỹ thiện nguyện 0% phí nền tảng trên Give.vn. Tiền ủng hộ đi thẳng về tài khoản ngân hàng qua VietQR, đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS và xuất Hồ sơ minh bạch theo Nghị định 93/2021."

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
              label: realtime.infoTipLabel,
              text: realtime.infoTipText,
            },
          }
        : {}),
    },
    {
      id: "decree-93",
      icon: <LedgerIcon width={24} height={24} />,
      title: "Hồ sơ Nghị định 93 (A4/PDF + QR) & đối soát sao kê tự động",
      description: realtime.isRealtimeEnabled
        ? "Nhập sao kê CSV/Excel tự động cho toàn bộ 47 ngân hàng NAPAS để khớp từng khoản thu, đối soát chéo chống trùng cho cả tài khoản đã bật tự động và công khai chứng từ giải ngân. In hoặc lưu Báo cáo minh bạch khổ A4/PDF ngay trên trình duyệt kèm mã QR đối chiếu trực tiếp với sổ cái công khai."
        : "Nhập sao kê CSV/Excel tự động cho toàn bộ 47 ngân hàng NAPAS để khớp từng khoản thu và công khai chứng từ giải ngân. In hoặc lưu Báo cáo minh bạch khổ A4/PDF ngay trên trình duyệt kèm mã QR đối chiếu trực tiếp với sổ cái công khai.",
      info: {
        id: "pillar-decree-93-info",
        label: "Danh sách ngân hàng có mẫu sao kê chuyên biệt và quy trình báo cáo Nghị định 93",
        text: "Tích hợp sẵn 9 mẫu sao kê chuyên biệt (MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank) cho 47 ngân hàng NAPAS. Báo cáo A4/PDF tạo trực tiếp trên trình duyệt, không tạo hay lưu tệp PDF trên máy chủ và tự ẩn dữ liệu cá nhân theo Nghị định 13/2023.",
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
 * - Zero nested bordered cards: borderless `bg-surface` panels for core pillars,
 *   open 2-column editorial grid for the organizer toolkit, single-Card fee
 *   comparator & inquiry form.
 * - Semantic tokens only, 44px touch targets (`min-h-11`), unique DOM IDs.
 */
export default function ForOrganizersPage() {
  const realtime = getPublicTingeeRealtimeSummary()
  const corePillars = buildCorePillars(realtime)
  const organizerFaqs = buildOrganizerFaqs(realtime)
  const faqJsonLd = buildFaqPageJsonLd(organizerFaqs)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<HeartIcon width={14} height={14} />}>
              Dành cho Tổ chức &amp; Nhà vận động
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Gây quỹ 0% phí nền tảng — tiền về thẳng tài khoản, sao kê công khai từng giao dịch
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Dành cho quỹ thiện nguyện, câu lạc bộ tình nguyện, tổ chức xã hội và cá nhân vận động cộng đồng. Nhận trọn vẹn 100% số tiền ủng hộ qua VietQR, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} kèm sao kê 47 ngân hàng NAPAS và công khai minh bạch chuẩn Nghị định 93/2021.`
                : "Dành cho quỹ thiện nguyện, câu lạc bộ tình nguyện, tổ chức xã hội và cá nhân vận động cộng đồng. Nhận trọn vẹn 100% số tiền ủng hộ qua VietQR, đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS và chuẩn Nghị định 93/2021."}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
                Tạo chiến dịch miễn phí
              </ButtonLink>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Trải nghiệm chiến dịch mẫu 60 giây
              </Link>
              <Link href="#dang-ky" className="inline-flex min-h-11 items-center justify-center link">
                Đăng ký gói đồng hành xác minh
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section id="cam-ket" aria-labelledby="cam-ket-heading" className="container-page scroll-mt-24 pt-16 lg:pt-24">
        <h2 id="cam-ket-heading" className="text-h2 text-balance">
          Ba cam kết cốt lõi cho ban tổ chức trên Give.vn
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          {realtime.isRealtimeEnabled
            ? `Không khấu trừ tiền thiện nguyện, không giam giữ dòng tiền, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và hỗ trợ sao kê toàn bộ 47 ngân hàng NAPAS.`
            : "Không khấu trừ tiền thiện nguyện, không giam giữ dòng tiền và hỗ trợ đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS."}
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

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center link">
            Thử đối soát sao kê PDF/CSV/Excel 47 ngân hàng NAPAS (100% trên trình duyệt) →
          </Link>
          <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
            Tự kiểm tra Nghị định 93 →
          </Link>
          <Link href="/kiem-tra-ai" className="inline-flex min-h-11 items-center link">
            Kiểm tra rủi ro AI &amp; DOSafe →
          </Link>
          <Link href="/du-toan" className="inline-flex min-h-11 items-center link">
            Lập dự toán &amp; lộ trình giải ngân →
          </Link>
          <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center link">
            Tạo đề xuất tài trợ CSR 1:1 →
          </Link>
        </div>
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
            title="Trợ lý AI tạo chiến dịch & Kiểm tra Nghị định 93 + DOSafe"
            href="/tao-chien-dich"
            linkLabel="Mở trình tạo chiến dịch kèm Trợ lý AI →"
            infoId="toolkit-ai-preflight-info"
            infoLabel="Quyền kiểm soát nội dung và bảo vệ dữ liệu cá nhân khi dùng Trợ lý AI"
            infoText="Bộ quét chạy 100% cục bộ trên trình duyệt giúp chủ chiến dịch và đồng tổ chức biên tập viên che 1 chạm dữ liệu cá nhân theo Nghị định 13/2023 mà vẫn giữ nguyên số tiền VNĐ và ngày tháng. Đồng tổ chức biên tập viên được tách biệt hoàn toàn với số điện thoại và tài khoản ngân hàng của chủ chiến dịch."
          >
            Chấm điểm sẵn sàng Nghị định 93/2021 (0–100) ngay trên trình duyệt khi soạn thảo và kiểm tra chéo qua DOSafe
            cho 47 ngân hàng NAPAS. Tùy chọn Trợ lý biên tập AI và Trợ lý AI báo cáo tổng kết chỉ áp dụng khi chọn 1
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
            href="/me/campaigns"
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
            ? `Giải đáp về chính sách 0% phí nền tảng, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, sao kê 47 ngân hàng NAPAS, quy trình xác minh và kết nối tài trợ đối ứng 1:1.`
            : "Giải đáp về chính sách 0% phí nền tảng, đối soát sao kê 47 ngân hàng NAPAS, quy trình xác minh và kết nối tài trợ đối ứng 1:1."
        }
        items={organizerFaqs}
        className="container-page pt-16 lg:pt-24"
      />

      <section
        id="dang-ky"
        aria-labelledby="dang-ky-heading"
        className="mt-16 scroll-mt-24 border-t border-border bg-surface lg:mt-24"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="dang-ky-heading" className="text-h2 text-balance">
            Đăng ký gói đồng hành xác minh cùng Give.vn
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            {realtime.isRealtimeEnabled
              ? `Cần hỗ trợ xác minh pháp nhân, bật đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, thiết lập sao kê 47 ngân hàng NAPAS hoặc giới thiệu chiến dịch tới doanh nghiệp tài trợ đối ứng 1:1? Để lại thông tin để đội ngũ Give.vn đồng hành từ ngày đầu.`
              : "Cần hỗ trợ xác minh pháp nhân, thiết lập sao kê 47 ngân hàng NAPAS hoặc giới thiệu chiến dịch tới doanh nghiệp tài trợ đối ứng 1:1? Để lại thông tin để đội ngũ Give.vn đồng hành từ ngày đầu."}
          </p>
          <div className="mt-6">
            <PilotInquiryForm track="organizer" id="organizer-pilot-form" />
          </div>
        </div>
      </section>
    </>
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
      <Link href={href} className="mt-2 inline-flex min-h-11 items-center justify-self-start link">
        {linkLabel}
      </Link>
    </li>
  )
}
