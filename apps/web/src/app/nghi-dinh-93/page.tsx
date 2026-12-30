import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, ShieldIcon, UsersIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { DECREE_93_FAQS } from "@/lib/decree-93-checklist"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"

import { Decree93ChecklistClient } from "./Decree93ChecklistClient"

const PAGE_TITLE = "Tự kiểm tra tuân thủ Nghị định 93/2021/NĐ-CP & Biểu mẫu công khai"
const PAGE_DESCRIPTION =
  "Công cụ tự rà soát 10 tiêu chí trọng yếu theo Nghị định 93/2021/NĐ-CP hoàn toàn trên trình duyệt: chấm điểm sẵn sàng qua 3 giai đoạn vận động – tiếp nhận – giải ngân, kèm Mẫu 1 thông báo mở vận động (Điều 17) và Mẫu 2 báo cáo công khai sao kê (Điều 19) sao chép và in PDF miễn phí."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/nghi-dinh-93" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/nghi-dinh-93",
    images: [
      {
        url: "/nghi-dinh-93/opengraph-image",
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
    images: ["/nghi-dinh-93/opengraph-image"],
  },
}

const PRACTICAL_PILLARS: readonly {
  id: string
  icon: ReactNode
  article: string
  title: string
  description: string
  details?: string
  detailsSummary?: string
  href: string
  linkLabel: string
}[] = [
  {
    id: "separate-account",
    icon: <BankIcon width={24} height={24} />,
    article: "Điều 8, 9 & Điều 17 NĐ 93/2021",
    title: "Tài khoản ngân hàng riêng & thời hạn tiếp nhận đúng phạm vi",
    description:
      "Mở 1 tài khoản riêng cho mỗi đợt, thông báo UBND cấp xã trước khi kêu gọi và dừng tiếp nhận đúng thời hạn công bố (đối chiếu mốc 90 ngày khi thuộc Điều 8).",
    detailsSummary: "Xem phạm vi áp dụng mốc 90 ngày & hai ngoại lệ",
    details:
      "Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP quy định thời gian tiếp nhận không quá 90 ngày kể từ ngày phát động cuộc vận động đối với cơ quan, tổ chức, đơn vị thuộc Điều 6 khi vận động khắc phục thiên tai, dịch bệnh, sự cố — có hai ngoại lệ: (1) thực hiện theo cam kết với tổ chức, cá nhân đóng góp, hoặc (2) trường hợp cần thiết, Ban Vận động cấp tỉnh trở lên quyết định kéo dài thời gian tiếp nhận (đơn vị vận động không tự quyết định gia hạn), gắn với nghĩa vụ dừng nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9. Cá nhân vận động thực hiện nghĩa vụ thông báo công khai, gửi UBND cấp xã và báo ngân hàng dừng nhận khi hết hạn cam kết theo quy định riêng tại Điều 17 và Mẫu số 01 Phụ lục (không tự động đồng nhất với Khoản 2 Điều 8). Các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hoặc mục đích thiện nguyện khác nằm ngoài phạm vi Khoản 2 Điều 8, nhưng vẫn cần tuân thủ quy định pháp luật liên quan và dừng nhận đúng thời hạn đã cam kết.",
    href: "/don-vi-to-chuc",
    linkLabel: "Xem quy trình 0% phí cho ban tổ chức →",
  },
  {
    id: "local-coordination",
    icon: <UsersIcon width={24} height={24} />,
    article: "Điều 18 NĐ 93/2021",
    title: "Phối hợp chính quyền & UBMTTQ địa phương thụ hưởng",
    description:
      "Thống nhất phạm vi, đối tượng và lịch bàn giao với UBND hoặc UBMTTQ địa phương để có biên bản xác nhận hợp lệ.",
    href: "/trai-nghiem",
    linkLabel: "Xem chiến dịch mẫu 60 giây →",
  },
  {
    id: "public-statement",
    icon: <LedgerIcon width={24} height={24} />,
    article: "Điều 19 & Điều 20 NĐ 93/2021",
    title: "Công khai sao kê, chứng từ & Báo cáo A4/PDF có mã QR đối chiếu",
    description:
      "Công khai sao kê đầu vào – đầu ra, chứng từ đã che CCCD/SĐT theo Nghị định 13/2023 và xuất Báo cáo A4/PDF kèm mã QR đối chiếu.",
    detailsSummary: "Xem chi tiết quy trình",
    details:
      "Bản tin cập nhật tài chính trong trang quản lý chiến dịch có bộ quét dữ liệu cá nhân cục bộ bảo vệ số điện thoại, CCCD và mã bệnh nhân mà vẫn giữ nguyên số tiền VNĐ; hóa đơn và biên bản giao nhận được che CCCD, số điện thoại trực tiếp ngay trên trình duyệt kèm tùy chọn AI đối chiếu hóa đơn; mục báo cáo tổng kết tác động hỗ trợ soạn báo cáo kết thúc chiến dịch và tóm tắt tri ân (đối soát số dư quyết toán chính xác đến từng đồng VNĐ, quét & che ẩn dữ liệu cá nhân 1 chạm cục bộ theo Nghị định 13/2023); đồng thời trang báo cáo minh bạch của từng chiến dịch cho phép in hoặc xuất PDF khổ A4 trực tiếp trên trình duyệt kèm mã QR đối chiếu về trang sao kê công khai (không tạo hay lưu tệp PDF trên máy chủ) và lưu trữ bản gốc.",
    href: "/minh-bach",
    linkLabel: "Xem sổ cái minh bạch trực tiếp →",
  },
]

/**
 * Interactive Decree 93/2021/NĐ-CP Compliance Self-Assessment Tool (`/nghi-dinh-93`, DOS/Give#543).
 *
 * Strict invariants:
 * - 100% browser-local execution with zero DB queries and zero file/form uploads.
 * - Single `container-page`, semantic Give tokens only, zero nested bordered cards,
 *   strictly 1 `.btn-primary` per screen region, sequential headings (`h1` -> `h2` -> `h3`).
 * - Canonical Vietnamese links only (`/tao-chien-dich`, `/kiem-tra-sao-ke`, `/kiem-tra`,
 *   `/du-toan`, `/de-xuat-csr`, `/tro-ly`, `/tao-poster-qr`, `/trai-nghiem`, `/minh-bach`, `/don-vi-to-chuc`).
 */
export default function Decree93ChecklistPage() {
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/nghi-dinh-93",
    name: PAGE_TITLE,
    alternateName: "Công cụ tự kiểm tra Nghị định 93/2021 Give.vn",
    description: PAGE_DESCRIPTION,
    applicationCategory: "UtilitiesApplication",
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Tự kiểm tra Nghị định 93/2021", path: "/nghi-dinh-93" },
  ])
  const faqJsonLd = buildFaqPageJsonLd(DECREE_93_FAQS)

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
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />} wrap>
              Nghị định 93/2021/NĐ-CP · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-3 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-3 flex items-start gap-2 sm:mt-4">
              <p className="max-w-[68ch] text-muted">
                Tự chấm điểm 10 tiêu chí Nghị định 93/2021 và tạo sẵn Mẫu 1 (Điều 17), Mẫu 2 (Điều 19) để sao chép hoặc
                in PDF miễn phí.
              </p>
              <InfoTip label="Chi tiết bộ công cụ tự rà soát Nghị định 93/2021" className="mt-0.5 shrink-0">
                Bao phủ 3 giai đoạn (Trước vận động · Trong vận động · Giải ngân &amp; Công khai sao kê), tự tổng hợp
                việc cần bổ sung ngay trên trình duyệt — không cần đăng nhập hay gửi dữ liệu lên máy chủ.
              </InfoTip>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6 print:hidden">
              <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
                Tạo chiến dịch chuẩn Nghị định 93
              </ButtonLink>
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
                Thử đọc &amp; đối soát sao kê PDF/CSV/Excel (47 ngân hàng)
              </Link>
              <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
                Lập dự toán chiến dịch
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive compliance self-assessment workspace */}
      <section
        id="bang-tu-ra-soat"
        aria-labelledby="nd93-workspace-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-8 sm:pt-12 lg:pt-16"
      >
        <style data-decree93-print-css>{DECREE_93_A4_PRINT_CSS}</style>

        <div className="flex items-center gap-2">
          <h2 id="nd93-workspace-heading" className="text-h2 text-balance">
            Bảng tự rà soát 10 tiêu chí Nghị định 93/2021/NĐ-CP
          </h2>
          <InfoTip
            id="nd93-workspace-info"
            label="Cách sử dụng bảng tự rà soát 10 tiêu chí Nghị định 93/2021"
            variant="help"
            className="shrink-0"
          >
            Đánh dấu các bước đã chuẩn bị — điểm số và kế hoạch ưu tiên cập nhật ngay trên thiết bị của bạn, không gửi
            dữ liệu lên máy chủ.
          </InfoTip>
        </div>

        <div className="mt-4 sm:mt-6">
          <Decree93ChecklistClient />
        </div>
      </section>

      {/* Concise Decree 93/2021 practical guide */}
      <section
        id="huong-dan-thuc-hanh"
        aria-labelledby="nd93-guide-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="nd93-guide-heading" className="text-h2">
          Tóm tắt thực hành 3 trục cốt lõi của Nghị định 93/2021
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Ba nguyên tắc cốt lõi giúp cá nhân và tổ chức vận động minh bạch trước cộng đồng và cơ quan quản lý.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {PRACTICAL_PILLARS.map((pillar) => (
            <li key={pillar.id} className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                  {pillar.icon}
                </span>
                <Badge tone="neutral" wrap>
                  {pillar.article}
                </Badge>
              </div>
              <h3 className="mt-4 text-h3 text-fg">{pillar.title}</h3>
              <div className="mt-2">
                <p className="max-w-[68ch] text-sm text-muted">{pillar.description}</p>
                {pillar.details && pillar.detailsSummary && (
                  <details className="mt-1">
                    <summary className="cursor-pointer py-2.5 text-sm leading-6 font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                      {pillar.detailsSummary}
                    </summary>
                    <p className="mt-1 max-w-[68ch] text-sm text-muted">{pillar.details}</p>
                  </details>
                )}
              </div>
              <Link
                href={pillar.href}
                className="mt-3 inline-flex min-h-11 items-center justify-self-start text-sm link print:hidden"
              >
                {pillar.linkLabel}
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-4 print:hidden">
          <Link
            href="/huong-dan/gay-quy-nghi-dinh-93"
            data-guide-deep-link="gay-quy-nghi-dinh-93"
            className="inline-flex min-h-11 items-center text-sm link print:hidden"
          >
            Xem hướng dẫn chi tiết →
          </Link>
        </div>
      </section>

      {/* FAQ Accordion with forceMount + print:block and FAQPage JSON-LD */}
      <section
        id="hoi-dap-nghi-dinh-93"
        aria-labelledby="nd93-faq-heading"
        className="decree93-report-root container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="nd93-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp về Nghị định 93/2021/NĐ-CP
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh các thắc mắc thường gặp khi mở đợt vận động và công khai sao kê.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {DECREE_93_FAQS.map((item) => (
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
        aria-labelledby="nd93-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="nd93-next-steps-heading" className="text-h2">
            Tự động hóa minh bạch Nghị định 93 ngay từ ngày đầu phát động
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khởi tạo chiến dịch 0% phí nền tảng trên Give.vn — nhận tiền thẳng qua VietQR, đối soát sao kê tự động và
            xuất Báo cáo A4/PDF kèm mã QR đối chiếu.
          </p>
          <details className="mt-1">
            <summary className="cursor-pointer py-2.5 text-sm leading-6 font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              Xem chi tiết bộ công cụ tự động hóa
            </summary>
            <p className="mt-1 max-w-[68ch] text-sm text-muted">
              Tích hợp sẵn thang điểm sẵn sàng Nghị định 93 theo thời gian thực (0–100) ngay khi soạn thảo, kiểm tra độ
              tin cậy tự động và Trợ lý AI gợi ý viết câu chuyện, chia mốc giải ngân (áp dụng 1 chạm, không tự ghi đè);
              đăng bản tin cập nhật tiến độ trong trang quản lý chiến dịch có bộ quét &amp; che ẩn dữ liệu cá nhân 1
              chạm cục bộ theo Nghị định 13/2023 (giữ nguyên số tiền VNĐ, nhắc đặt Công khai với cập nhật tài chính);
              soạn báo cáo tổng kết tác động &amp; tóm tắt tri ân cuối chiến dịch (đối soát số dư quyết toán chính xác
              đến từng đồng); đồng thời in hoặc xuất Báo cáo minh bạch khổ A4/PDF trực tiếp trên trình duyệt trên trang
              báo cáo công khai của từng chiến dịch kèm mã QR đối chiếu trực tiếp về sổ cái sao kê công khai.
            </p>
          </details>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch kèm Trợ lý AI &amp; kiểm tra NĐ 93
            </ButtonLink>
            <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
              Xem mẫu Báo cáo A4/PDF có mã QR
            </Link>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Thử kiểm tra sao kê PDF/CSV/Excel cục bộ
            </Link>
            <Link href="/kiem-tra" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra độ tin cậy chiến dịch
            </Link>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
              Lập dự toán chiến dịch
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
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Xem sổ cái minh bạch
            </Link>
            <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
              Giải pháp cho Tổ chức
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
