import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { CSR_PROPOSAL_FAQS } from "@/lib/csr-proposal"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

import { CsrProposalClient } from "./CsrProposalClient"

const PAGE_TITLE = "Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4)"
const PAGE_DESCRIPTION =
  "Công cụ soạn đề xuất mời doanh nghiệp tài trợ đối ứng CSR 1:1 hoàn toàn trên trình duyệt: tính toán số nguyên VNĐ chính xác, 3 kịch bản lĩnh vực CSR Việt Nam, cam kết không giữ tiền & đối soát sao kê Nghị định 93/2021, sao chép tin nhắn Zalo/Email và in PDF A4 miễn phí."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/de-xuat-csr" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/de-xuat-csr",
  },
}

const CSR_TRUST_PILLARS: readonly {
  id: string
  icon: ReactNode
  badge: string
  title: string
  description: string
  href: string
  linkLabel: string
}[] = [
  {
    id: "matching-1-to-1",
    icon: <SparkIcon width={24} height={24} />,
    badge: "Bằng chứng AER 1:1",
    title: "Tỷ lệ đối ứng 1:1 tối ưu hiệu quả ngân sách CSR",
    description:
      "Thay vì tài trợ một lần khó đo lường, cơ chế đối ứng 1:1 biến ngân sách doanh nghiệp thành đòn bẩy nhân đôi sự tham gia của nhân viên, khách hàng và cộng đồng trong trần ngân sách khóa trước.",
    href: "/doanh-nghiep",
    linkLabel: "Tìm hiểu chương trình đối ứng 1:1 cho Doanh nghiệp →",
  },
  {
    id: "zero-custody-ledger",
    icon: <BankIcon width={24} height={24} />,
    badge: "0% giữ tiền trung gian",
    title: "Tiền về thẳng tài khoản chiến dịch & tách biệt cam kết",
    description:
      "Give.vn không thu hộ và không giữ tiền. Cam kết đối ứng được hiển thị tách bạch khỏi tiền thực nhận và chỉ ghi nhận hoàn tất sau khi doanh nghiệp chuyển khoản trực tiếp và khớp sao kê ngân hàng.",
    href: "/minh-bach",
    linkLabel: "Xem sổ cái minh bạch trực tiếp →",
  },
  {
    id: "decree-93-dossier",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Chuẩn Nghị định 93/2021",
    title: "Hồ sơ sao kê & chứng từ sẵn sàng cho báo cáo ESG",
    description:
      "Tài khoản ngân hàng tách biệt cho từng đợt vận động (≤ 90 ngày), công khai toàn bộ sao kê đầu vào – đầu ra dạng CSV/PDF kèm chứng từ giải ngân để bộ phận kiểm toán nội bộ tự đối chiếu độc lập.",
    href: "/nghi-dinh-93",
    linkLabel: "Rà soát 10 tiêu chí Nghị định 93/2021 →",
  },
]

/**
 * Browser-Local 1-Page Corporate 1:1 Sponsor Matching Proposal Generator
 * (`/de-xuat-csr`, DOS/Give#552).
 *
 * Strict invariants:
 * - 100% browser-local execution with zero DB queries, zero network calls, and
 *   zero `localStorage` persistence for sponsor/contact PII.
 * - Single `container-page`, semantic Give tokens only, zero nested bordered
 *   cards, max 1 `.btn-primary` per screen region, sequential headings.
 * - Canonical Vietnamese links only (`/doanh-nghiep`, `/minh-bach`,
 *   `/nghi-dinh-93`, `/don-vi-to-chuc`, `/tao-chien-dich`, `/du-toan`, `/tro-ly`).
 */
export default function CsrProposalPage() {
  const faqJsonLd = buildFaqPageJsonLd(CSR_PROPOSAL_FAQS)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero (hidden in print so PDF output is a clean 1-page A4 sheet) */}
      <section className="border-b border-border print:hidden">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
              Đề xuất CSR 1:1 · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Dành cho ban tổ chức chiến dịch chuẩn bị hồ sơ mời doanh nghiệp đồng hành tài trợ đối ứng 1:1. Tự động
              tính bài toán tác động bằng số nguyên VNĐ chính xác, tích hợp sẵn cam kết không giữ tiền (zero-custody) và
              đối soát sao kê chuẩn Nghị định 93/2021 để sao chép gửi Zalo/Email hoặc in PDF 1 trang A4 ngay lập tức.
            </p>

            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
              <ButtonLink href="#soan-de-xuat" size="lg" className="max-sm:w-full">
                Soạn đề xuất CSR ngay
              </ButtonLink>
              <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
                Xem trang Doanh nghiệp tài trợ 1:1
              </Link>
              <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
                Xem sổ cái minh bạch
              </Link>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
                Tự rà soát Nghị định 93/2021
              </Link>
              <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
                Hỏi Trợ lý AI DOS Claw
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive 1-page CSR proposal builder workspace */}
      <section
        id="soan-de-xuat"
        aria-labelledby="csr-workspace-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:pt-0"
      >
        <div className="print:hidden">
          <h2 id="csr-workspace-heading" className="text-h2 text-balance">
            Trình tạo đề xuất tài trợ đối ứng CSR 1:1
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Chọn kịch bản lĩnh vực CSR, điều chỉnh mục tiêu cộng đồng và trần ngân sách doanh nghiệp — bản xem trước A4
            cùng tin nhắn ngỏ lời Zalo/Email sẽ cập nhật tức thì hoàn toàn trên thiết bị của bạn.
          </p>
        </div>

        <div className="mt-6 print:mt-0">
          <CsrProposalClient />
        </div>
      </section>

      {/* 3 Pillars explaining why 1:1 + Zero-Custody wins corporate CSR approval */}
      <section
        id="nguyen-tac-de-xuat-csr"
        aria-labelledby="csr-pillars-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="csr-pillars-heading" className="text-h2 text-balance">
          3 nền tảng giúp đề xuất CSR 1:1 thuyết phục bộ phận tài chính &amp; kiểm toán
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mỗi bản đề xuất xuất từ Give.vn đều chuẩn hóa rõ bài toán ngân sách, luồng tiền không trung gian và bộ chứng
          từ giải trình sau chiến dịch.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {CSR_TRUST_PILLARS.map((pillar) => (
            <li key={pillar.id} className="min-w-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
                  {pillar.icon}
                </span>
                <Badge tone="neutral">{pillar.badge}</Badge>
              </div>
              <h3 className="mt-4 text-h3 text-fg">{pillar.title}</h3>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">{pillar.description}</p>
              <Link href={pillar.href} className="mt-3 inline-flex min-h-11 items-center text-sm link">
                {pillar.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ Accordion with forceMount and FAQPage JSON-LD */}
      <section
        id="hoi-dap-de-xuat-csr"
        aria-labelledby="csr-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="csr-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp về đề xuất tài trợ đối ứng CSR 1:1
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về cơ chế đối ứng 1:1, nguyên tắc không giữ tiền trung gian, chứng từ Nghị định 93/2021 và
          quyền riêng tư dữ liệu trên trình duyệt.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {CSR_PROPOSAL_FAQS.map((item) => (
            <AccordionItem key={item.id} value={item.id} className="px-4 py-1 sm:px-6">
              <AccordionTrigger>
                <span className="min-w-0 break-words">{item.question}</span>
              </AccordionTrigger>
              <AccordionContent forceMount>
                <p className="max-w-[68ch] text-base break-words whitespace-pre-line text-fg">{item.answer}</p>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      {/* Bottom calm conversion strip */}
      <section
        aria-labelledby="csr-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="csr-next-steps-heading" className="text-h2 text-balance">
            Sẵn sàng mở chiến dịch minh bạch 0% phí và kích hoạt đối ứng 1:1?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khởi tạo chiến dịch trực tiếp trên Give.vn với tài khoản ngân hàng riêng đã xác minh, mã VietQR tự đối soát
            sao kê và sẵn sàng đón nguồn lực đồng hành từ doanh nghiệp.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch miễn phí ngay
            </ButtonLink>
            <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
              Trang Doanh nghiệp CSR 1:1
            </Link>
            <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
              Giải pháp cho Đơn vị tổ chức
            </Link>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra Nghị định 93/2021
            </Link>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
              Lập dự toán chiến dịch
            </Link>
            <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
              Hỏi Trợ lý AI DOS Claw
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Sổ cái minh bạch trực tiếp
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
