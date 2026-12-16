import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { PartnerFaqAccordion, SPONSOR_FAQS } from "@/components/partners/PartnerFaqAccordion"
import { PilotInquiryForm } from "@/components/partners/PilotInquiryForm"
import { SponsorMatchCalculator } from "@/components/partners/SponsorMatchCalculator"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, CheckBadgeIcon, LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

const PAGE_TITLE = "Tài trợ đối ứng CSR 1:1 cho Doanh nghiệp"
const PAGE_DESCRIPTION =
  "Nhân đôi tác động CSR (2×) với chương trình tài trợ đối ứng 1:1 trên Give.vn. Không giữ tiền trung gian, đối soát sao kê ngân hàng công khai và xuất Hồ sơ minh bạch theo Nghị định 93/2021."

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
export default function ForSponsorsPage() {
  const faqJsonLd = buildFaqPageJsonLd(SPONSOR_FAQS)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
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
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <ButtonLink href="#dang-ky" size="lg" className="max-sm:w-full">
                Đăng ký thí điểm 1:1
              </ButtonLink>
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
          </div>
        </div>
      </section>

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

      <section className="container-page pt-16 lg:pt-24">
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
          <GovernancePoint icon={<ShieldIcon width={24} height={24} />} title="Không giữ tiền 100% (Zero-custody)">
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

        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/to-chuc" className="inline-flex min-h-11 items-center link">
            Xem danh bạ tổ chức đã xác minh →
          </Link>
          <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
            Tìm hiểu cơ chế đối soát sao kê →
          </Link>
          <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center link">
            Tạo đề xuất tài trợ CSR 1:1 (1 trang A4) →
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
        className="mt-16 scroll-mt-24 border-t border-border bg-surface lg:mt-24"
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
    </>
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
