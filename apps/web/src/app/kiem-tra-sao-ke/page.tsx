import type { Metadata } from "next"
import Link from "next/link"

import { BankStatementExportGuide } from "@/components/statement/BankStatementExportGuide"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { ImageIcon, LockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { DECREE_93_A4_PRINT_CSS } from "@/lib/decree-93-report"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"

import { StatementCheckerClient } from "./StatementCheckerClient"

const PAGE_TITLE = "Thử đọc & đối soát sao kê ngân hàng trong 5 giây"
const PAGE_DESCRIPTION =
  "Công cụ kiểm tra & đối soát sao kê ngân hàng PDF (gốc kỹ thuật số), CSV, TSV và Excel (.xlsx) 100% trên trình duyệt của Give.vn: tự động nhận diện cả 47 ngân hàng Việt Nam (9 mẫu chuẩn chuyên biệt MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột tự động), tự động ẩn SĐT/CCCD, khớp mã GV, kiểm tra số dư liên tục, tạo mã vân tay SHA-256, tải CSV đã ẩn thông tin cá nhân và in biên bản A4 — 0 tải lên máy chủ theo Nghị định 13/2023."

const PRIVACY_GUARANTEE_INFOTIP =
  "100% xử lý ngay trên trình duyệt của bạn (kể cả bộ đọc PDF) — tệp sao kê KHÔNG bao giờ được tải lên máy chủ hay lưu trữ ở bất kỳ đâu theo Nghị định 13/2023/NĐ-CP. Hỗ trợ PDF gốc kỹ thuật số (≤ 15 MB · 150 trang), CSV, TSV và Excel (.xlsx, ≤ 5 MB · 5.000 dòng); tự nhận diện 47 ngân hàng Việt Nam (9 mẫu chuẩn MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột tự động), tính toán chính xác tuyệt đối đến từng đồng, tạo mã vân tay SHA-256, tải CSV đã ẩn thông tin cá nhân và in biên bản đối soát A4."

const HERO_SUBTITLE =
  "Tự động ẩn SĐT/CCCD, khớp mã ủng hộ GV và kiểm chứng chuỗi số dư liên tục chính xác tuyệt đối đến từng đồng mà không tải tệp lên máy chủ."

const AI_IMAGE_CROSSLINK_DESCRIPTION =
  "Dán ảnh vào trợ lý phân tích ảnh AI để trích xuất SĐT, số tài khoản (47 ngân hàng Việt Nam) và cảnh báo rủi ro — chỉ phân tích tạm thời, không lưu ảnh trên máy chủ."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/kiem-tra-sao-ke" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/kiem-tra-sao-ke",
    images: [
      {
        url: "/kiem-tra-sao-ke/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Thử đọc & đối soát sao kê PDF, CSV, Excel 47 ngân hàng Việt Nam · Give",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/kiem-tra-sao-ke/opengraph-image"],
  },
}

const STATEMENT_CHECKER_FAQS: readonly {
  id: string
  question: string
  answer: string
}[] = [
  {
    id: "decree-13-zero-upload",
    question: "Tệp PDF, CSV hay Excel (.xlsx) có bị tải lên máy chủ Give không?",
    answer:
      "Không. Toàn bộ quá trình đọc và đối soát tệp sao kê — kể cả bộ đọc PDF (chạy hoàn toàn cục bộ ngay trên trình duyệt của bạn), CSV, TSV và Excel (.xlsx) — diễn ra 100% trên thiết bị của bạn. Tệp sao kê tuyệt đối không được tải lên máy chủ hay lưu trữ ở bất kỳ đâu, tuân thủ nguyên tắc bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.",
  },
  {
    id: "digital-pdf-vs-scanned",
    question: "Tệp PDF bản scan hoặc ảnh chụp có đối soát trực tiếp được không?",
    answer:
      "Công cụ /kiem-tra-sao-ke đọc trực tiếp tệp PDF sao kê gốc kỹ thuật số tải từ ứng dụng hoặc Internet Banking của ngân hàng vì dữ liệu văn bản và bảng biểu còn nguyên vẹn. Với tệp PDF bản scan (quét từ giấy in) hoặc ảnh chụp màn hình bài kêu gọi, biên nhận chuyển khoản không có lớp văn bản, bạn hãy chụp ảnh trang sao kê (JPEG/PNG/WebP) rồi dùng công cụ /kiem-tra để quét ảnh bằng AI và đối chiếu cảnh báo rủi ro (chỉ phân tích tạm thời, không lưu ảnh trên máy chủ).",
  },
  {
    id: "password-protected-pdf",
    question: "Làm sao nếu tệp PDF sao kê ngân hàng có đặt mật khẩu?",
    answer:
      "Nhiều ngân hàng đặt mật khẩu mặc định cho tệp PDF sao kê gửi qua email (thường là số CCCD, ngày sinh hoặc mã khách hàng). Vì công cụ xử lý 100% cục bộ và không giải mã mật khẩu hộ trên máy chủ, bạn hãy mở tệp trên thiết bị cá nhân, lưu hoặc in lại thành bản PDF không đặt mật khẩu, hoặc xuất trực tiếp tệp PDF không khóa, Excel (.xlsx) hay CSV từ ứng dụng/Internet Banking rồi kéo thả vào khung đối soát.",
  },
  {
    id: "vn-banks-ai-mapping",
    question: "Give hỗ trợ bao nhiêu ngân hàng và tùy chọn AI ghép cột hoạt động ra sao?",
    answer:
      "Công cụ tự động nhận diện cả 47 ngân hàng tại Việt Nam (gồm 9 mẫu chuẩn chuyên biệt cho MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột tự động cho các định dạng khác) và đối soát chuỗi số dư liên tục chính xác tuyệt đối đến từng đồng (không sai số làm tròn). Với định dạng bảng lạ chưa nhận diện tự động, tùy chọn nhờ AI nhận diện cột hoàn toàn tự nguyện — chỉ khi bạn chủ động bấm chọn, hệ thống mới gửi phần tiêu đề và tối đa 3 dòng dữ liệu mẫu (tổng tối đa 15 dòng, ≤ 8 KB) đã che kín SĐT, CCCD và số tài khoản.",
  },
]

/**
 * Privacy-First In-Browser Statement Reconciliation Checker (`/kiem-tra-sao-ke`,
 * DOS/Give#528, DOS/Give#594, DOS/Give#607, DOS/Give#625, DOS/Give#755).
 *
 * Strict invariants:
 * - Above-the-fold tool workspace: compact Decree 13 eyebrow + 1 consolidated InfoTip,
 *   concise H1, and 1-line subtitle lead directly into the interactive dashed dropzone
 *   and 9 NAPAS bank quick-chips with zero premature share bars or nested boxed headings.
 * - 100% client-side processing; zero database queries and zero file uploads
 *   (including browser-local PDF parsing under Decree 13/2023/NĐ-CP).
 * - Supports all 47 Vietnamese NAPAS banks automatically (9 dedicated templates +
 *   deterministic mathematical column inference + 9 instant 1-tap demo samples).
 * - Single `container-page`, semantic Give tokens only, zero nested bordered cards,
 *   strictly 1 primary CTA per screen region, sequential headings (`h1` -> `h2` -> `h3`).
 */
export default function StatementCheckerPage() {
  const origin = siteOrigin()
  const canonicalOrigin = sanitizeGiveShareOrigin(origin)
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/kiem-tra-sao-ke",
    name: PAGE_TITLE,
    alternateName: "Kiểm tra sao kê ngân hàng Give.vn",
    description: PAGE_DESCRIPTION,
    applicationCategory: "FinanceApplication",
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Kiểm tra sao kê ngân hàng", path: "/kiem-tra-sao-ke" },
  ])
  const faqJsonLd = buildFaqPageJsonLd(STATEMENT_CHECKER_FAQS)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Compact workspace header + above-the-fold interactive statement checker */}
      <section
        id="kiem-tra-sao-ke"
        aria-labelledby="statement-checker-heading"
        className="container-page scroll-mt-24 pt-6 sm:pt-8 lg:pt-12 print:pt-0"
      >
        <style data-decree93-print-css>{DECREE_93_A4_PRINT_CSS}</style>

        <div className="min-w-0 print:hidden">
          <div data-privacy-guarantee className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone="brand" size="md" wrap icon={<LockIcon width={14} height={14} />}>
              47 ngân hàng Việt Nam · 100% trên trình duyệt · NĐ13
            </Badge>
            <InfoTip label="Cam kết bảo mật 0 tải lên máy chủ theo Nghị định 13/2023 và định dạng sao kê hỗ trợ">
              {PRIVACY_GUARANTEE_INFOTIP}
            </InfoTip>
          </div>

          <h1 id="statement-checker-heading" className="mt-3 text-h1-phone tracking-tight text-balance sm:text-h1">
            {PAGE_TITLE}
          </h1>
          <p className="mt-2 max-w-[68ch] text-muted">{HERO_SUBTITLE}</p>
        </div>

        <div className="mt-6 print:mt-0">
          <StatementCheckerClient origin={origin} />
        </div>

        {/* Collapsible 3-step export guide for 9 major Vietnamese mobile banking apps (DOS/Give#1215) */}
        <BankStatementExportGuide
          as="aside"
          defaultOpen={false}
          showTryCheckerLink={false}
          className="mt-6 print:hidden"
        />

        {/* Contextual cross-link for visitors with screenshots instead of CSV/XLSX/PDF statements (DOS/Give#617) */}
        <aside
          aria-labelledby="statement-screenshot-crosslink-heading"
          data-ai-image-crosslink
          className="mt-8 flex flex-col gap-4 rounded-md bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 print:hidden"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
              <ImageIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <h2 id="statement-screenshot-crosslink-heading" className="text-h3 text-fg">
                Chỉ có ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản?
              </h2>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">{AI_IMAGE_CROSSLINK_DESCRIPTION}</p>
            </div>
          </div>
          <Link href="/kiem-tra" className="btn-secondary shrink-0 text-primary max-sm:w-full">
            Quét ảnh tại /kiem-tra →
          </Link>
        </aside>

        {/* Secondary navigation links placed below the tool workspace so they never compete with the dropzone */}
        <nav
          aria-label="Công cụ minh bạch liên quan"
          data-checker-secondary-links
          className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm print:hidden"
        >
          <span className="text-muted">Khám phá thêm:</span>
          <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center link">
            Xem chiến dịch mẫu 60 giây
          </Link>
          <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center link">
            Tạo Poster VietQR minh bạch
          </Link>
          <Link
            href="/huong-dan/sao-ke-cong-khai"
            data-guide-deep-link="sao-ke-cong-khai"
            className="inline-flex min-h-11 items-center link print:hidden"
          >
            Xem hướng dẫn chi tiết →
          </Link>
        </nav>
      </section>

      {/* Curated Decree 13 & PDF Verification FAQ Accordion (forceMount + FAQPage JSON-LD, DOS/Give#625) */}
      <section
        id="hoi-dap-kiem-tra-sao-ke"
        aria-labelledby="statement-checker-faq-heading"
        data-statement-checker-faq
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="statement-checker-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp về đối soát sao kê PDF &amp; Nghị định 13
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về cam kết 0 tải lên máy chủ theo Nghị định 13/2023, PDF gốc và tùy chọn AI ghép cột.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {STATEMENT_CHECKER_FAQS.map((item) => (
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
        aria-labelledby="statement-checker-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="statement-checker-next-steps-heading" className="text-h2 text-balance">
            Sẵn sàng tự động hóa sao kê minh bạch cho chiến dịch thật?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Gắn tài khoản riêng, tự động khớp mã GV và công khai sổ cái chuẩn Nghị định 93/2021 miễn phí trên Give.vn.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch thật miễn phí
            </ButtonLink>
            <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
              Xem giải pháp cho Tổ chức
            </Link>
            <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
              Tài trợ đối ứng CSR 1:1
            </Link>
            <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo Poster VietQR minh bạch
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
