import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { ShareButtons } from "@/components/ShareButtons"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, ImageIcon, LedgerIcon, LockIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

import { StatementCheckerClient } from "./StatementCheckerClient"

const PAGE_TITLE = "Thử đọc & đối soát sao kê ngân hàng trong 5 giây"
const PAGE_DESCRIPTION =
  "Công cụ kiểm tra & đối soát sao kê ngân hàng PDF (gốc kỹ thuật số), CSV, TSV và Excel (.xlsx) 100% trên trình duyệt của Give.vn: tự động nhận diện cả 47 ngân hàng NAPAS Việt Nam (9 mẫu chuẩn chuyên biệt MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột bằng toán học), tự động ẩn SĐT/CCCD, khớp mã GV và kiểm tra số dư liên tục — 0 tải lên máy chủ theo Nghị định 13/2023."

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
  },
}

const HERO_FEATURE_BADGES: readonly {
  id: string
  icon: ReactNode
  label: string
}[] = [
  {
    id: "pdf-csv-excel",
    icon: <LedgerIcon width={16} height={16} />,
    label: "PDF gốc kỹ thuật số, CSV & Excel",
  },
  {
    id: "napas-47-banks",
    icon: <BankIcon width={16} height={16} />,
    label: "47 ngân hàng NAPAS",
  },
  {
    id: "decree-13-zero-upload",
    icon: <LockIcon width={16} height={16} />,
    label: "0 tải lên máy chủ (Nghị định 13)",
  },
  {
    id: "pii-masking-bigint",
    icon: <ShieldIcon width={16} height={16} />,
    label: "Tự ẩn SĐT/CCCD · BigInt",
  },
]

const STATEMENT_CHECKER_FAQS: readonly {
  id: string
  question: string
  answer: string
}[] = [
  {
    id: "decree-13-zero-upload",
    question: "Tệp PDF, CSV hay Excel (.xlsx) có bị tải lên máy chủ Give không?",
    answer:
      "Không. Toàn bộ quá trình đọc và đối soát tệp sao kê — kể cả bộ đọc PDF (chạy hoàn toàn cục bộ trong bộ nhớ RAM trình duyệt), CSV, TSV và Excel (.xlsx) — diễn ra 100% trên thiết bị của bạn. Tệp sao kê tuyệt đối không được tải lên máy chủ hay lưu trữ ở bất kỳ đâu, tuân thủ nguyên tắc bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP.",
  },
  {
    id: "digital-pdf-vs-scanned",
    question: "Tệp PDF bản scan hoặc ảnh chụp có đối soát trực tiếp được không?",
    answer:
      "Công cụ /kiem-tra-sao-ke đọc trực tiếp tệp PDF sao kê gốc kỹ thuật số (digital PDF) tải từ ứng dụng hoặc Internet Banking của ngân hàng vì dữ liệu văn bản và bảng biểu còn nguyên vẹn. Với tệp PDF bản scan (quét từ giấy in) hoặc ảnh chụp màn hình bài kêu gọi, biên nhận chuyển khoản không có lớp văn bản, bạn hãy chụp ảnh trang sao kê (JPEG/PNG/WebP) rồi dùng công cụ /kiem-tra-ai để quét ảnh bằng AI Vision và đối chiếu cảnh báo DOSafe (ảnh chỉ đọc tạm trên RAM).",
  },
  {
    id: "password-protected-pdf",
    question: "Làm sao nếu tệp PDF sao kê ngân hàng có đặt mật khẩu?",
    answer:
      "Nhiều ngân hàng đặt mật khẩu mặc định cho tệp PDF sao kê gửi qua email (thường là số CCCD, ngày sinh hoặc mã khách hàng). Vì công cụ xử lý 100% cục bộ và không giải mã mật khẩu hộ trên máy chủ, bạn hãy mở tệp trên thiết bị cá nhân, lưu hoặc in lại thành bản PDF không đặt mật khẩu, hoặc xuất trực tiếp tệp PDF không khóa, Excel (.xlsx) hay CSV từ ứng dụng/Internet Banking rồi kéo thả vào khung đối soát.",
  },
  {
    id: "napas-banks-bigint-ai-mapping",
    question: "Give hỗ trợ bao nhiêu ngân hàng và tùy chọn AI ghép cột hoạt động ra sao?",
    answer:
      "Công cụ tự động nhận diện cả 47 ngân hàng NAPAS tại Việt Nam (gồm 9 mẫu chuẩn chuyên biệt cho MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột bằng toán học cho các định dạng khác) và đối soát chuỗi số dư liên tục chính xác tuyệt đối bằng số nguyên BigInt. Với định dạng bảng lạ chưa nhận diện tự động, tùy chọn nhờ AI nhận diện cột hoàn toàn tự nguyện — chỉ khi bạn chủ động bấm chọn, hệ thống mới gửi phần tiêu đề và tối đa 3 dòng dữ liệu mẫu (tổng tối đa 15 dòng, ≤ 8 KB) đã che kín SĐT, CCCD và số tài khoản.",
  },
]

/**
 * Privacy-First In-Browser Statement Reconciliation Checker (`/kiem-tra-sao-ke`,
 * DOS/Give#528, DOS/Give#594, DOS/Give#607, DOS/Give#625).
 *
 * Strict invariants:
 * - 100% client-side processing; zero database queries and zero file uploads
 *   (including browser-local PDF parsing under Decree 13/2023/NĐ-CP).
 * - Supports all 47 Vietnamese NAPAS banks automatically (9 dedicated templates +
 *   deterministic mathematical column inference + 9 instant 1-tap demo samples).
 * - Single `container-page`, semantic Give tokens only, zero nested bordered cards,
 *   strictly 1 primary CTA per screen region, sequential headings (`h1` -> `h2` -> `h3` -> `h4`).
 */
export default function StatementCheckerPage() {
  const faqJsonLd = buildFaqPageJsonLd(STATEMENT_CHECKER_FAQS)
  const origin = siteOrigin()

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Hero section */}
      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
              Công cụ kiểm tra sao kê · PDF / CSV / Excel · 47 ngân hàng NAPAS
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-4 flex items-start gap-2 sm:mt-6">
              <p className="max-w-[68ch] text-muted">
                Kéo thả sao kê PDF gốc, CSV, TSV hoặc Excel (.xlsx) của 47 ngân hàng NAPAS để tự ẩn SĐT/CCCD, khớp mã GV
                và kiểm tra chuỗi số dư liên tục.
              </p>
              <InfoTip label="Danh sách 9 ngân hàng Việt Nam hỗ trợ nhận diện tự động" className="mt-0.5 shrink-0">
                Hỗ trợ 9 mẫu chuẩn chuyên biệt (MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank,
                VietinBank, Sacombank) cùng suy luận cấu trúc cột tự động bằng toán học cho toàn bộ 47 ngân hàng NAPAS.
              </InfoTip>
            </div>

            <ul
              aria-label="Tính năng nổi bật của công cụ kiểm tra sao kê"
              data-statement-checker-highlights
              className="mt-6 flex flex-wrap gap-2"
            >
              {HERO_FEATURE_BADGES.map((item) => (
                <li key={item.id} className="max-w-full">
                  <Badge
                    tone="info"
                    size="md"
                    icon={item.icon}
                    className="h-auto min-h-7 max-w-full py-1 whitespace-normal"
                  >
                    {item.label}
                  </Badge>
                </li>
              ))}
            </ul>

            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
              <ButtonLink href="#kiem-tra-sao-ke" size="lg" className="max-sm:w-full">
                Kiểm tra sao kê ngay
              </ButtonLink>
              <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
                Xem chiến dịch mẫu 60 giây
              </Link>
              <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
                Tạo Poster VietQR minh bạch
              </Link>
            </div>

            <div
              data-privacy-guarantee
              className="mt-6 flex items-center gap-2.5 rounded-md bg-primary-soft px-4 py-3 text-sm text-fg"
            >
              <LockIcon width={16} height={16} className="shrink-0 text-primary" />
              <span className="min-w-0">
                <strong className="font-semibold text-primary">100% xử lý ngay trên trình duyệt</strong> · 0 tải lên máy
                chủ theo Nghị định 13/2023.
              </span>
              <InfoTip
                label="Chi tiết cam kết bảo mật Nghị định 13/2023 và xử lý cục bộ trên trình duyệt"
                className="shrink-0"
              >
                100% xử lý ngay trên trình duyệt — kể cả bộ đọc PDF, tệp sao kê PDF (gốc kỹ thuật số), CSV, TSV hay
                Excel (.xlsx) của bạn KHÔNG bao giờ được tải lên máy chủ hay lưu trữ ở bất kỳ đâu theo Nghị định
                13/2023/NĐ-CP.
              </InfoTip>
            </div>

            <div
              data-statement-checker-share
              className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
            >
              <p className="text-xs font-medium text-muted">
                Chia sẻ công cụ kiểm tra sao kê (47 ngân hàng NAPAS · 0 tải tệp lên máy chủ):
              </p>
              <ShareButtons
                path="/kiem-tra-sao-ke"
                title={PAGE_TITLE}
                origin={origin}
                shareText="Công cụ đọc & đối soát sao kê ngân hàng (PDF gốc, CSV, Excel) của 47 ngân hàng NAPAS 100% cục bộ trên trình duyệt — 0 tải tệp lên máy chủ."
              />
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive checker workspace */}
      <section
        id="kiem-tra-sao-ke"
        aria-labelledby="statement-checker-workspace-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="statement-checker-workspace-heading" className="text-h2 text-balance">
            Trình đọc &amp; đối soát sao kê trên trình duyệt
          </h2>
          <InfoTip label="Cách tự động nhận diện định dạng sao kê và kiểm tra số dư" variant="help">
            Hệ thống đối khớp trước theo 9 mẫu chuẩn ngân hàng phổ biến, sau đó tự suy luận cấu trúc cột bằng toán học
            cho các ngân hàng NAPAS còn lại và kiểm chứng chuỗi số dư liên tục bằng số nguyên BigInt.
          </InfoTip>
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          Thả tệp PDF, CSV, TSV hoặc Excel (.xlsx) bên dưới, hoặc xem nhanh với 9 bộ sao kê mẫu 1 chạm.
        </p>

        <div className="mt-6">
          <StatementCheckerClient />
        </div>

        {/* Contextual cross-link for visitors with screenshots instead of CSV/XLSX statements (DOS/Give#617) */}
        <aside
          aria-labelledby="statement-screenshot-crosslink-heading"
          data-ai-image-crosslink
          className="mt-8 flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 print:hidden"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
              <ImageIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <h3 id="statement-screenshot-crosslink-heading" className="text-h3 text-fg">
                Chỉ có ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản?
              </h3>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                Dán ảnh vào AI + DOSafe để trích xuất SĐT, số tài khoản (47 ngân hàng) và cảnh báo rủi ro — ảnh chỉ đọc
                tạm trên RAM.
              </p>
            </div>
          </div>
          <Link href="/kiem-tra-ai" className="btn-secondary shrink-0 text-primary max-sm:w-full">
            Quét ảnh tại /kiem-tra-ai →
          </Link>
        </aside>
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
