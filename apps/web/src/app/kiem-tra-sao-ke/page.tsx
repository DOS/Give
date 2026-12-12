import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ImageIcon, ShieldIcon } from "@/components/ui/icons"

import { StatementCheckerClient } from "./StatementCheckerClient"

const PAGE_TITLE = "Thử đọc & đối soát sao kê ngân hàng trong 5 giây"
const PAGE_DESCRIPTION =
  "Công cụ kiểm tra & đối soát sao kê minh bạch 100% trên trình duyệt của Give.vn: tự động nhận diện cả 47 ngân hàng NAPAS Việt Nam (9 mẫu chuẩn chuyên biệt MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank cùng suy luận cấu trúc cột bằng toán học cho mọi tệp CSV/TSV/Excel), tự động ẩn SĐT/CCCD, khớp mã GV và kiểm tra số dư liên tục mà không tải lên máy chủ."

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

/**
 * Privacy-First In-Browser Statement Reconciliation Checker (`/kiem-tra-sao-ke`,
 * DOS/Give#528, DOS/Give#594, DOS/Give#607).
 *
 * Strict invariants:
 * - 100% client-side processing; zero database queries and zero file uploads.
 * - Supports all 47 Vietnamese NAPAS banks automatically (9 dedicated templates +
 *   deterministic mathematical column inference + 9 instant 1-tap demo samples).
 * - Single `container-page`, semantic Give tokens only, zero nested bordered cards,
 *   strictly 1 primary CTA per screen region, sequential headings (`h1` -> `h2` -> `h3` -> `h4`).
 */
export default function StatementCheckerPage() {
  return (
    <>
      {/* Hero section */}
      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
              Công cụ kiểm tra sao kê · 47 ngân hàng NAPAS · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{PAGE_TITLE}</h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Kéo thả tệp sao kê CSV, TSV hoặc Excel (.xlsx) của bất kỳ ngân hàng nào trong 47 ngân hàng NAPAS tại Việt
              Nam — với 9 mẫu chuẩn chuyên biệt (MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank,
              VietinBank, Sacombank) cùng suy luận cấu trúc cột tự động bằng toán học cho mọi định dạng khác. Công cụ tự
              động che thông tin cá nhân nhạy cảm (SĐT, CCCD, số tài khoản đối ứng), khớp mã ủng hộ GV và kiểm tra tính
              liên tục của chuỗi số dư chỉ trong vài giây.
            </p>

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

            <Callout
              tone="success"
              title="Cam kết quyền riêng tư tuyệt đối — 0 tải lên máy chủ"
              data-privacy-guarantee
              className="mt-8"
            >
              <p className="max-w-[68ch] text-sm text-fg">
                100% xử lý ngay trên trình duyệt — tệp sao kê của bạn KHÔNG bao giờ được tải lên máy chủ hay lưu trữ ở
                bất kỳ đâu. Toàn bộ việc phân tích, ẩn thông tin cá nhân và đối soát mã GV diễn ra cục bộ trong bộ nhớ
                thiết bị của bạn.
              </p>
            </Callout>
          </div>
        </div>
      </section>

      {/* Main interactive checker workspace */}
      <section
        id="kiem-tra-sao-ke"
        aria-labelledby="statement-checker-workspace-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="statement-checker-workspace-heading" className="text-h2">
          Trình đọc &amp; đối soát sao kê trực tiếp trên trình duyệt
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Thả tệp CSV, TSV hoặc Excel (.xlsx) từ bất kỳ ngân hàng Việt Nam nào vào khung bên dưới để tự động nhận diện —
          hoặc xem nhanh với 9 bộ sao kê mẫu 1 chạm.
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
                Dán hoặc thả ảnh trực tiếp vào công cụ AI + DOSafe để tự động trích xuất SĐT, số tài khoản (47 ngân
                hàng) và cảnh báo rủi ro — ảnh chỉ đọc tạm trên RAM.
              </p>
            </div>
          </div>
          <Link href="/kiem-tra-ai" className="btn-secondary shrink-0 text-primary max-sm:w-full">
            Quét ảnh tại /kiem-tra-ai →
          </Link>
        </aside>
      </section>

      {/* Bottom calm conversion strip */}
      <section
        aria-labelledby="statement-checker-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="statement-checker-next-steps-heading" className="text-h2">
            Sẵn sàng tự động hóa sao kê minh bạch cho chiến dịch thật?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Tạo chiến dịch miễn phí trên Give.vn để gắn tài khoản ngân hàng riêng, tự động khớp mã ủng hộ GV và công
            khai sổ cái chuẩn Nghị định 93/2021 cho cộng đồng và nhà tài trợ.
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
