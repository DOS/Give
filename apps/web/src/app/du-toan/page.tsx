import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { BUDGET_PLANNER_FAQS } from "@/lib/budget-planner"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"

import { BudgetPlannerClient } from "./BudgetPlannerClient"

const PAGE_TITLE = "Lập dự toán & Lộ trình giải ngân chiến dịch minh bạch"
const PAGE_DESCRIPTION =
  "Công cụ lập dự toán chiến dịch thiện nguyện và dự án sáng tạo 100% trên trình duyệt: tính chính xác từng đồng VND bằng số nguyên, 4 mẫu dự toán chuẩn (Học bổng, Nước sạch, Cứu trợ khẩn cấp, Dự án sáng tạo Back), kiểm tra tỷ lệ dự phòng ≤ 15%, xuất bản dán Zalo/Facebook/Markdown và in A4 miễn phí."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/du-toan" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/du-toan",
    images: [
      {
        url: "/du-toan/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${PAGE_TITLE} · Give`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/du-toan/opengraph-image"],
  },
}

const BUDGET_PILLARS: readonly {
  id: string
  icon: ReactNode
  badge: string
  title: string
  description: string
  href: string
  linkLabel: string
}[] = [
  {
    id: "itemize-and-contingency",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Dự phòng ≤ 15%",
    title: "Bóc tách từng hạng mục & giữ dự phòng hợp lý",
    description:
      "Tách rõ phần chi trực tiếp cho người thụ hưởng, chi phí vật tư/vận chuyển và khoản dự phòng phát sinh ≤ 15% để người ủng hộ thấy rõ hiệu quả của mỗi đồng đóng góp.",
    href: "/minh-bach",
    linkLabel: "Xem sổ cái minh bạch trực tiếp →",
  },
  {
    id: "milestone-proof",
    icon: <BankIcon width={24} height={24} />,
    badge: "Nghị định 93/2021",
    title: "Chia đợt giải ngân gắn sẵn chứng từ đối chiếu",
    description:
      "Phân bổ đủ 100% ngân sách vào từng đợt chi kèm hóa đơn GTGT, biên bản bàn giao hoặc sao kê ngân hàng để thuận tiện công khai theo Điều 17 và Điều 19 NĐ 93/2021.",
    href: "/nghi-dinh-93",
    linkLabel: "Tự kiểm tra tuân thủ Nghị định 93 →",
  },
  {
    id: "verify-trust",
    icon: <ShieldIcon width={24} height={24} />,
    badge: "Minh bạch chủ động",
    title: "Kết hợp hồ sơ dự toán với xác thực chống giả mạo",
    description:
      "Bảng dự toán rõ ràng đi cùng tài khoản riêng và kiểm chứng ảnh/nội dung giúp chiến dịch dễ thuyết phục nhà hảo tâm cá nhân lẫn nhà tài trợ doanh nghiệp.",
    href: "/kiem-tra",
    linkLabel: "Kiểm tra độ tin cậy chiến dịch →",
  },
]

/**
 * Browser-Local Transparent Campaign Budget & Milestone Planner (`/du-toan`, DOS/Give#551).
 *
 * Strict invariants:
 * - 100% browser-local execution with zero DB queries, zero uploads, zero PII persisted.
 * - Single `container-page`, semantic Give tokens only, zero nested bordered cards,
 *   strictly <= 1 `.btn-primary` per screen region, sequential headings (`h1` -> `h2` -> `h3`).
 * - Canonical Vietnamese links only (`/tao-chien-dich`, `/nghi-dinh-93`, `/minh-bach`, `/kiem-tra`, `/de-xuat-csr`, `/tro-ly`, `/tao-poster-qr`).
 */
export default function BudgetPlannerPage() {
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/du-toan",
    name: PAGE_TITLE,
    alternateName: "Công cụ lập dự toán chiến dịch Give.vn",
    description: PAGE_DESCRIPTION,
    applicationCategory: "FinanceApplication",
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Lập dự toán chiến dịch", path: "/du-toan" },
  ])
  const faqJsonLd = buildFaqPageJsonLd(BUDGET_PLANNER_FAQS)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero */}
      <section className="decree93-report-root border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0">
            <Badge tone="brand" wrap icon={<LedgerIcon width={14} height={14} />}>
              Dự toán minh bạch · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-3 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-3 flex items-start gap-2 sm:mt-4">
              <p className="max-w-[68ch] text-muted">
                Lập bảng dự toán VND chính xác, kiểm tra dự phòng ≤ 15% và chia lộ trình giải ngân kèm chứng từ đối
                chiếu.
              </p>
              <InfoTip label="Chi tiết tính năng công cụ lập dự toán Give" className="mt-0.5 shrink-0">
                Tính toán bằng số nguyên VND ngay trên trình duyệt, xuất nhanh bản tóm tắt dán Zalo, Facebook, Markdown
                cho trang chiến dịch Give.vn hoặc in PDF A4 miễn phí.
              </InfoTip>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6 print:hidden">
              <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
                Tạo chiến dịch 0% phí trên Give
              </ButtonLink>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
                Tự kiểm tra Nghị định 93/2021
              </Link>
              <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
                Xem sổ cái minh bạch
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive budget & milestone planner workspace */}
      <section
        id="cong-cu-lap-du-toan"
        aria-labelledby="du-toan-workspace-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-8 sm:pt-12 lg:pt-16"
      >
        <style data-decree93-print-css>{DECREE_93_A4_PRINT_CSS}</style>

        <div className="flex items-center gap-2">
          <h2 id="du-toan-workspace-heading" className="text-h2 text-balance">
            Bảng tính dự toán &amp; lộ trình giải ngân trực tiếp
          </h2>
          <InfoTip
            id="du-toan-workspace-info"
            label="Cách sử dụng bảng tính dự toán và lộ trình giải ngân"
            variant="help"
            className="shrink-0"
          >
            Chọn 1 trong 4 mẫu chiến dịch hoặc tự thêm hạng mục — mọi phép tính dùng số nguyên VND chính xác ngay trên
            trình duyệt, không gửi dữ liệu lên máy chủ.
          </InfoTip>
        </div>

        <div className="mt-4 sm:mt-6">
          <BudgetPlannerClient />
        </div>
      </section>

      {/* 3 Practical Principles */}
      <section
        id="nguyen-tac-du-toan-minh-bach"
        aria-labelledby="du-toan-principles-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="du-toan-principles-heading" className="text-h2">
          3 nguyên tắc giúp bảng dự toán thuyết phục người ủng hộ
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Dự toán rõ ràng ngay từ đầu giúp giảm câu hỏi lặp lại và bảo vệ uy tín khi đối soát cuối kỳ.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {BUDGET_PILLARS.map((pillar) => (
            <li key={pillar.id} className="min-w-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
                  {pillar.icon}
                </span>
                <Badge tone="neutral">{pillar.badge}</Badge>
              </div>
              <h3 className="mt-4 text-h3 text-fg">{pillar.title}</h3>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">{pillar.description}</p>
              <Link href={pillar.href} className="mt-3 inline-flex min-h-11 items-center text-sm link print:hidden">
                {pillar.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ Accordion with forceMount + FAQPage JSON-LD */}
      <section
        id="hoi-dap-du-toan"
        aria-labelledby="du-toan-faq-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="du-toan-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp về lập dự toán &amp; giải ngân minh bạch
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về tỷ lệ dự phòng, chia đợt giải ngân và cách lưu bản nháp cục bộ.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {BUDGET_PLANNER_FAQS.map((item) => (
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
        aria-labelledby="du-toan-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="du-toan-next-steps-heading" className="text-h2">
            Sẵn sàng mở chiến dịch minh bạch 0% phí trên Give.vn?
          </h2>
          <div className="mt-2 flex items-start gap-2">
            <p className="max-w-[68ch] text-muted">
              Dán bảng dự toán Markdown vào trình tạo chiến dịch Give.vn để nhận tiền qua VietQR và công khai sao kê tự
              động.
            </p>
            <InfoTip label="Chi tiết công cụ tích hợp khi tạo chiến dịch trên Give.vn" className="mt-0.5 shrink-0">
              Tích hợp sẵn thang điểm sẵn sàng Nghị định 93 theo thời gian thực (0–100), kiểm tra độ tin cậy tự động và
              Trợ lý AI gợi ý hoàn thiện câu chuyện, chia mốc giải ngân (áp dụng 1 chạm, không tự ghi đè).
            </InfoTip>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch kèm Trợ lý AI &amp; kiểm tra NĐ 93
            </ButtonLink>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Tự kiểm tra Nghị định 93/2021
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Xem sổ cái minh bạch
            </Link>
            <Link href="/kiem-tra" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra độ tin cậy chiến dịch
            </Link>
            <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo đề xuất tài trợ CSR 1:1
            </Link>
            <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
              Hỏi Trợ lý Give
            </Link>
            <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo Poster VietQR minh bạch
            </Link>
            <Link href="/du-toan-goi-von" className="inline-flex min-h-11 items-center justify-center link">
              Dự toán gọi vốn sáng tạo &amp; hòa vốn
            </Link>
            <Link
              href="/huong-dan/lap-du-toan-giai-ngan"
              data-guide-deep-link="lap-du-toan-giai-ngan"
              className="inline-flex min-h-11 items-center justify-center link print:hidden"
            >
              Hướng dẫn lập dự toán &amp; giải ngân →
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
