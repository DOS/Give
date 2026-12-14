import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { OrganizerFeeComparison } from "@/components/partners/OrganizerFeeComparison"
import { ORGANIZER_FAQS, PartnerFaqAccordion } from "@/components/partners/PartnerFaqAccordion"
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
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

const PAGE_TITLE = "Gây quỹ 0% phí nền tảng cho Tổ chức & Nhà vận động"
const PAGE_DESCRIPTION =
  "Gây quỹ thiện nguyện 0% phí nền tảng trên Give.vn. Tiền ủng hộ đi thẳng về tài khoản ngân hàng qua VietQR, đối soát sao kê tự động và xuất Hồ sơ minh bạch theo Nghị định 93/2021."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/don-vi-to-chuc" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/don-vi-to-chuc",
  },
}

const CORE_PILLARS = [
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
    title: "Tiền về thẳng tài khoản qua VietQR",
    description:
      "Give.vn không giữ hộ tiền. Người ủng hộ quét mã VietQR kèm mã đối chiếu riêng để chuyển trực tiếp vào tài khoản ngân hàng đã xác minh của ban tổ chức.",
  },
  {
    id: "decree-93",
    icon: <LedgerIcon width={24} height={24} />,
    title: "Hồ sơ Nghị định 93 (A4/PDF + QR) & đối soát sao kê tự động",
    description:
      "Hỗ trợ nhập sao kê CSV/Excel (.xlsx) tự động cho 47 ngân hàng NAPAS (gồm 9 mẫu chuẩn chuyên biệt: MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank) để tự khớp từng khoản thu, công khai chứng từ giải ngân và in/xuất Báo cáo minh bạch chuẩn khổ A4/PDF trực tiếp trên trình duyệt tại /chien-dich/[slug]/bao-cao kèm mã QR vector đối chiếu trực tiếp về sổ cái công khai /sao-ke.",
  },
] as const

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
  const faqJsonLd = buildFaqPageJsonLd(ORGANIZER_FAQS)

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
              Dành cho quỹ thiện nguyện, câu lạc bộ tình nguyện, tổ chức xã hội và cá nhân vận động cộng đồng. Nhận trọn
              vẹn 100% số tiền ủng hộ qua VietQR, đối soát sao kê tự động và công khai minh bạch chuẩn Nghị định
              93/2021.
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
          Không khấu trừ tiền thiện nguyện, không giam giữ dòng tiền và giảm tải công việc tổng hợp sao kê thủ công.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {CORE_PILLARS.map((pillar) => (
            <li key={pillar.id} className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6">
              <span className="inline-flex size-11 items-center justify-center justify-self-start rounded bg-primary-soft text-primary">
                {pillar.icon}
              </span>
              <h3 className="mt-4 text-h3">{pillar.title}</h3>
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
          >
            Chấm điểm sẵn sàng Nghị định 93/2021 (0–100) cục bộ ngay khi soạn thảo, bật tùy chọn gợi ý viết bài và mốc
            giải ngân áp dụng 1 chạm có nút Hoàn tác (không tự ghi đè, tự che ẩn dữ liệu cá nhân theo Nghị định 13) cùng
            kiểm tra chéo DOSafe cho 47 ngân hàng NAPAS. Khi đăng bản tin cập nhật tại /me/campaigns/[id] (#updates)
            hoặc soạn báo cáo tổng kết tác động tại /me/campaigns/[id]#impact-report, cả chủ chiến dịch và đồng tổ chức
            biên tập viên đều được hỗ trợ bộ quét PII &amp; tự động che ẩn 1 chạm chạy 100% cục bộ trên trình duyệt (giữ
            nguyên số tiền VNĐ, ngày tháng và @give.vn) cùng tùy chọn Trợ lý biên tập AI &amp; Trợ lý AI báo cáo tổng
            kết (áp dụng 1 chạm có Hoàn tác, không tự động đăng, tách biệt hoàn toàn dữ liệu ngân hàng và SĐT chủ chiến
            dịch).
          </ToolkitItem>

          <ToolkitItem
            icon={<LockIcon width={24} height={24} />}
            title="Trợ lý đọc hóa đơn giải ngân & Che dữ liệu cá nhân Nghị định 13"
            href="/bao-mat#xu-ly-cuc-bo"
            linkLabel="Xem cam kết bảo vệ PII & xử lý cục bộ →"
          >
            Bôi đen hoặc làm mờ CCCD/CMND, SĐT, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR 100% cục bộ bằng Canvas
            2D trước khi tải chứng từ giải ngân (tự động xóa EXIF/GPS khi lưu WebP); kèm tùy chọn AI đọc hóa đơn trên
            RAM đối chiếu số tiền chính xác (áp dụng chủ động, có Hoàn tác, không tự ghi đè, chỉ dành cho chủ chiến
            dịch).
          </ToolkitItem>

          <ToolkitItem
            icon={<UsersIcon width={24} height={24} />}
            title="Danh bạ Người tổ chức đã xác minh"
            href="/to-chuc"
            linkLabel="Xem danh bạ người tổ chức →"
          >
            Hồ sơ công khai tổng hợp lịch sử chiến dịch, tổng số tiền thực nhận qua sao kê và tỷ lệ giải trình, giúp
            cộng đồng và doanh nghiệp CSR tìm thấy tổ chức của bạn dễ dàng hơn.
          </ToolkitItem>

          <ToolkitItem
            icon={<ShieldIcon width={24} height={24} />}
            title="Thẻ điểm minh bạch & Sổ cái công khai"
            href="/minh-bach"
            linkLabel="Xem sổ cái minh bạch trực tiếp →"
          >
            Tự động tính tỷ lệ giải trình từng khoản chi, hiển thị dấu thời gian cập nhật sao kê mới nhất và cho phép
            người ủng hộ tải CSV hoặc in PDF để tự kiểm chứng độc lập.
          </ToolkitItem>

          <ToolkitItem
            icon={<PrinterIcon width={24} height={24} />}
            title="Thống kê tổ chức & Hồ sơ Nghị định 93"
            href="/me/campaigns"
            linkLabel="Mở bảng điều khiển chiến dịch →"
          >
            Theo dõi tiến độ gây quỹ, đối soát tổng thu–chi và số dư quyết toán cuối đợt bằng số nguyên chính xác
            (BigInt), soạn báo cáo tổng kết tác động kèm tóm tắt tri ân tại /me/campaigns/[id]#impact-report và in hoặc
            xuất Báo cáo minh bạch chuẩn khổ A4/PDF theo Nghị định 93/2021/NĐ-CP trực tiếp trên trình duyệt tại
            /chien-dich/[slug]/bao-cao (không tạo hay lưu tệp PDF trên máy chủ) — gắn sẵn mã QR vector trỏ về sổ cái
            công khai /sao-ke để nhà hảo tâm, doanh nghiệp tài trợ và cơ quan quản lý quét đối chiếu, đồng thời loại bỏ
            PII theo Nghị định 13/2023.
          </ToolkitItem>

          <ToolkitItem
            icon={<CodeIcon width={24} height={24} />}
            title="Thẻ minh bạch nhúng vào website riêng"
            href="/doanh-nghiep"
            linkLabel="Tìm hiểu kết nối tài trợ đối ứng 1:1 →"
          >
            Nhúng trực tiếp thẻ uy tín công khai lên trang web hoặc blog của tổ chức — tổng tiền đã xác thực và tỷ lệ
            giải trình tự động đồng bộ từ sao kê theo thời gian thực.
          </ToolkitItem>
        </ul>
      </section>

      <PartnerFaqAccordion
        id="hoi-dap-to-chuc"
        heading="Câu hỏi thường gặp cho Tổ chức & Nhà vận động"
        description="Giải đáp về chính sách 0% phí nền tảng, tài khoản nhận trực tiếp qua VietQR, quy trình xác minh và cơ hội kết nối tài trợ đối ứng 1:1."
        items={ORGANIZER_FAQS}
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
            Cần hỗ trợ xác minh pháp nhân, thiết lập mẫu nhập sao kê ngân hàng hoặc giới thiệu chiến dịch tới doanh
            nghiệp tài trợ đối ứng 1:1? Để lại thông tin để đội ngũ Give.vn đồng hành từ ngày đầu.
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
  children,
}: {
  icon: ReactNode
  title: string
  href: string
  linkLabel: string
  children: ReactNode
}) {
  return (
    <li className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0">
      <span className="justify-self-start text-primary">{icon}</span>
      <h3 className="mt-3 text-h3">{title}</h3>
      <p className="mt-2 max-w-[68ch] text-muted">{children}</p>
      <Link href={href} className="mt-2 inline-flex min-h-11 items-center justify-self-start link">
        {linkLabel}
      </Link>
    </li>
  )
}
