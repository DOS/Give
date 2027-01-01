import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { CheckIcon, ChevronDownIcon, LockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { buildBreadcrumbListJsonLd, canonicalJsonLdOrigin, safeJsonLd } from "@/lib/jsonld"

import { PrintPrivacyButton } from "./PrintPrivacyButton"

const PAGE_TITLE = "Chính sách bảo mật & Bảo vệ dữ liệu cá nhân"
const PAGE_DESCRIPTION =
  "Chính sách bảo mật và bảo vệ dữ liệu cá nhân của Give.vn tuân thủ Nghị định 13/2023/NĐ-CP: chỉ thu thập thông tin tối thiểu, tự động che dữ liệu nhạy cảm trên sao kê (****XXXX), công cụ kiểm tra chạy cục bộ trên trình duyệt, trợ lý AI không lưu dữ liệu cá nhân, đăng nhập an toàn và quyền chủ thể dữ liệu."
const LAST_UPDATED_LABEL = "30/12/2026"
const LAST_UPDATED_ISO = "2026-12-30"
const POLICY_VERSION = "1.3"

/**
 * Route-scoped A4 portrait print stylesheet for `/bao-mat` (DOS/Give#1337).
 * Kept strictly static and route-local so `globals.css` stays untouched while
 * enforcing dark-on-white ink, clean legal clause pagination, expanded
 * `<details>` disclosures where supported, and hidden navigation chrome.
 */
const PRIVACY_POLICY_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-privacy-policy-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    color-scheme: light;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-privacy-policy-root] .container-page {",
  "    padding-top: 12px !important;",
  "    padding-bottom: 12px !important;",
  "  }",
  "  [data-privacy-policy-root] nav {",
  "    display: none !important;",
  "  }",
  "  [data-privacy-policy-root] article,",
  "  [data-privacy-policy-root] article > section,",
  "  [data-privacy-policy-root] article ul,",
  "  [data-privacy-policy-root] details {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-privacy-policy-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-privacy-policy-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-privacy-policy-root] h1,",
  "  [data-privacy-policy-root] h2,",
  "  [data-privacy-policy-root] h3,",
  "  [data-privacy-policy-root] details > summary {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-privacy-policy-root] [data-privacy-summary="true"],',
  "  [data-privacy-policy-root] article li,",
  "  [data-privacy-policy-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-privacy-policy-root] details > summary svg {",
  "    display: none !important;",
  "  }",
  "  @supports selector(::details-content) {",
  "    [data-privacy-policy-root] details::details-content {",
  "      display: block !important;",
  "      opacity: 1 !important;",
  "      block-size: auto !important;",
  "      content-visibility: visible !important;",
  "      overflow: visible !important;",
  "      contain: none !important;",
  "    }",
  "  }",
  "}",
].join("\n")

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/bao-mat" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/bao-mat",
    images: [
      {
        url: "/opengraph-image",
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
    images: ["/opengraph-image"],
  },
}

const SUMMARY_POINTS = [
  {
    title: "Chỉ thu thập thông tin tối thiểu",
    body: "Bạn có thể xem chiến dịch và tra cứu sao kê mà không cần đăng nhập; Give.vn không bán hay chia sẻ dữ liệu cá nhân cho quảng cáo.",
  },
  {
    title: "Tự động che thông tin nhạy cảm & công cụ che ảnh chứng từ",
    body: "Số điện thoại, CCCD/CMND và số tài khoản đối ứng (****XXXX) trên sao kê và báo cáo công khai được tự động che; ảnh chứng từ có công cụ bôi đen/làm mờ ngay trên trình duyệt kèm tự động xóa vị trí chụp; hỗ trợ ủng hộ ẩn danh.",
  },
  {
    title: "Công cụ kiểm tra chạy ngay trên trình duyệt — 0 tải lên máy chủ",
    body: "Công cụ Kiểm tra sao kê (/kiem-tra-sao-ke) và Hồ sơ Nghị định 93 (/nghi-dinh-93) xử lý 100% trên thiết bị của bạn; các tính năng AI chỉ chạy khi bạn chủ động bấm và không lưu dữ liệu cá nhân.",
  },
  {
    title: "Bạn toàn quyền kiểm soát dữ liệu",
    body: "Theo Điều 9 Nghị định 13/2023/NĐ-CP, bạn có quyền xem, sửa, rút lại đồng ý hoặc yêu cầu xóa dữ liệu — Give.vn tiếp nhận và xử lý yêu cầu hợp lệ trong vòng 72 giờ làm việc.",
  },
] as const

const TOC_ITEMS = [
  { id: "toi-thieu-hoa-du-lieu", label: "1. Nguyên tắc tối thiểu hóa dữ liệu & phạm vi thu thập" },
  { id: "an-danh-sao-ke", label: "2. Tự động ẩn danh dữ liệu cá nhân nhạy cảm trên sao kê" },
  { id: "xu-ly-cuc-bo", label: "3. Xử lý cục bộ trên trình duyệt & tính năng AI không lưu trữ" },
  { id: "xac-thuc-luu-tru", label: "4. Đăng nhập an toàn & thời hạn lưu giữ hồ sơ kiểm toán" },
  { id: "quyen-chu-the-du-lieu", label: "5. Quyền của chủ thể dữ liệu theo Điều 9 Nghị định 13/2023" },
] as const

/**
 * Canonical Vietnamese Privacy & Personal Data Protection Policy (`/bao-mat`, DOS/Give#544, #1095).
 * Aligned with Vietnam Decree 13/2023/NĐ-CP on Personal Data Protection.
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, readable `max-w-[68ch]` prose, vertical rhythm 64px/96px.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - `min-h-11` TOC, `<details>` disclosure summaries, and cross-page links; sequential headings (`h1 -> h2 -> h3`).
 * - `WebPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function PrivacyPage() {
  const canonicalOrigin = canonicalJsonLdOrigin(siteOrigin())
  const origin = canonicalOrigin ?? "https://give.vn"
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Bảo mật", path: "/bao-mat" },
      ])
    : null
  const webPageJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: `${origin}/bao-mat`,
    inLanguage: "vi-VN",
    dateModified: LAST_UPDATED_ISO,
    version: POLICY_VERSION,
    isPartOf: {
      "@type": "WebSite",
      name: "Give",
      url: origin,
    },
    publisher: {
      "@type": "Organization",
      name: "DOS Labs Vietnam",
      url: origin,
    },
  }

  const dataRightsHref = `${GIVE_CONTACT_HREF}?subject=${encodeURIComponent("[DỮ LIỆU CÁ NHÂN] Yêu cầu thực hiện quyền theo Nghị định 13/2023")}`

  return (
    <div data-privacy-policy-root="" className="min-w-0">
      <style data-privacy-policy-print-css="">{PRIVACY_POLICY_A4_PRINT_CSS}</style>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<LockIcon width={14} height={14} />}>
              Nghị định 13/2023/NĐ-CP · Phiên bản {POLICY_VERSION}
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Chính sách bảo mật &amp; Bảo vệ dữ liệu cá nhân
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Give.vn (vận hành bởi DOS Labs Vietnam) cam kết minh bạch dòng tiền cộng đồng song hành với bảo vệ tuyệt
              đối quyền riêng tư cá nhân, tuân thủ{" "}
              <strong className="font-semibold text-fg">Nghị định 13/2023/NĐ-CP</strong> của Chính phủ về Bảo vệ dữ liệu
              cá nhân.
            </p>
            <p className="mt-4 text-sm text-muted">
              Cập nhật lần cuối: <time dateTime={LAST_UPDATED_ISO}>{LAST_UPDATED_LABEL}</time> · Phiên bản{" "}
              {POLICY_VERSION} · Tuân thủ Nghị định 13/2023/NĐ-CP
            </p>
            <div className="mt-4 print:hidden" data-privacy-print-action="">
              <PrintPrivacyButton />
            </div>

            <section
              aria-labelledby="tom-tat-bao-mat-heading"
              data-privacy-summary="true"
              className="mt-8 max-w-[68ch] rounded-md bg-primary-soft p-6"
            >
              <h2 id="tom-tat-bao-mat-heading" className="text-h3 text-balance">
                Tóm tắt dễ hiểu trong 30 giây
              </h2>
              <ul className="mt-4 space-y-3 text-sm text-fg">
                {SUMMARY_POINTS.map((point) => (
                  <li key={point.title} className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0 text-primary">
                      <CheckIcon width={16} height={16} />
                    </span>
                    <span className="min-w-0">
                      <strong className="font-semibold">{point.title}:</strong> {point.body}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </section>

      <div className="container-page pt-12 lg:pt-16 print:hidden" data-privacy-toc-wrapper="">
        <nav aria-label="Mục lục chính sách bảo mật" className="max-w-[68ch] rounded-md bg-surface p-6">
          <h2 className="text-h3">Mục lục</h2>
          <ol className="mt-3 space-y-1">
            {TOC_ITEMS.map((item) => (
              <li key={item.id}>
                <a href={`#${item.id}`} className="inline-flex min-h-11 items-center link">
                  {item.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <article className="container-page space-y-16 pt-12 pb-16 lg:space-y-24 lg:pt-16 lg:pb-24 print:space-y-6">
        <section
          id="toi-thieu-hoa-du-lieu"
          aria-labelledby="toi-thieu-hoa-du-lieu-heading"
          className="max-w-[68ch] scroll-mt-24"
        >
          <h2 id="toi-thieu-hoa-du-lieu-heading" className="text-h2 text-balance">
            1. Nguyên tắc tối thiểu hóa dữ liệu &amp; phạm vi thu thập
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Give.vn áp dụng nguyên tắc <strong className="font-semibold">tối thiểu hóa dữ liệu</strong>: chúng tôi chỉ
              thu thập những thông tin thật sự cần thiết để vận hành minh bạch chiến dịch và thực hiện yêu cầu do chính
              bạn khởi tạo. Give.vn không mua bán, cho thuê hoặc chia sẻ dữ liệu cá nhân cho bên thứ ba phục vụ quảng
              cáo.
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Khách truy cập công khai:</strong> Có thể xem chiến dịch, tra cứu sao
                kê và dùng công cụ kiểm tra cục bộ mà không cần đăng nhập hay cung cấp thông tin cá nhân.
              </li>
              <li>
                <strong className="font-semibold">Người ủng hộ / Người đồng hành:</strong> Chỉ lưu tên hiển thị do bạn
                chọn (hoặc trạng thái ẩn danh), lời nhắn tự nguyện, số tiền dự kiến/cam kết và mã đối chiếu giao dịch
                nhằm khớp tự động trên sao kê.
              </li>
              <li data-privacy-email-subscribers="collection">
                <strong className="font-semibold">
                  Người đăng ký nhận email thông báo chiến dịch (không cần tài khoản):
                </strong>{" "}
                Lưu địa chỉ email, chiến dịch bạn chọn cùng trạng thái và thời điểm đăng ký, xác nhận hoặc hủy, để gửi
                thông báo của đúng chiến dịch đó. Give chỉ gửi thông báo sau khi bạn mở liên kết trong hộp thư và bấm
                xác nhận. Bạn có thể hủy nhận bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi email thông báo.
              </li>
              <li>
                <strong className="font-semibold">Đơn vị tổ chức chiến dịch:</strong> Lưu thông tin tài khoản đăng nhập
                DOS.Me, hồ sơ định danh tổ chức/người đại diện, tài khoản ngân hàng nhận tiền của chiến dịch, tệp sao kê
                đã tải lên và chứng từ giải ngân.
              </li>
              <li>
                <strong className="font-semibold">Đối tác liên hệ thí điểm:</strong> Chỉ lưu họ tên, tên tổ chức, email
                công việc, số điện thoại (nếu cung cấp) và nội dung trao đổi khi bạn chủ động gửi biểu mẫu đăng ký hoặc
                email tới đội ngũ Give.
              </li>
              <li>
                <strong className="font-semibold">Đo lường lưu lượng công khai (Google Analytics 4):</strong> Chỉ bật
                tùy chọn trên trang vận hành chính thức (give.vn) với chế độ bảo vệ quyền riêng tư nghiêm ngặt: ẩn địa
                chỉ mạng, tắt hoàn toàn cá nhân hóa quảng cáo, không tải trên các trang cá nhân hay trang quản trị và
                tuyệt đối không nhận danh tính người ủng hộ, số tài khoản ngân hàng hay nội dung chuyển khoản.
              </li>
            </ul>

            <details
              data-privacy-analytics-details="true"
              className="group/analytics rounded-md bg-surface px-4 py-1 sm:px-6"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-fg transition-colors duration-150 select-none hover:text-primary [&::-webkit-details-marker]:hidden">
                <span>Xem chi tiết kỹ thuật về đo lường lưu lượng &amp; danh sách trang không theo dõi</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/analytics:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="space-y-3 pt-1 pb-4 text-sm text-fg">
                <p>
                  Đo lường lưu lượng công khai hoàn toàn tắt trên môi trường thử nghiệm và máy cục bộ. Khi bật trên
                  give.vn, hệ thống luôn bật ẩn danh địa chỉ IP, tắt hoàn toàn Google Signals cùng tín hiệu cá nhân hóa
                  quảng cáo, đồng thời tự động cắt bỏ phần tham số đính kèm trên đường dẫn trước khi ghi nhận lượt xem.
                </p>
                <p>
                  Hệ thống không bao giờ tải mã đo lường trên các đường dẫn nhạy cảm, trang quản lý cá nhân hoặc tiện
                  ích nhúng: <strong className="font-semibold">/embed/*</strong>,{" "}
                  <strong className="font-semibold">/donations/*</strong>,{" "}
                  <strong className="font-semibold">/invites/*</strong>,{" "}
                  <strong className="font-semibold">/auth/*</strong>,{" "}
                  <strong className="font-semibold">/admin/*</strong>,{" "}
                  <strong className="font-semibold">/quan-ly/*</strong> và{" "}
                  <strong className="font-semibold">/me/*</strong>. Bạn có thể từ chối bất kỳ lúc nào qua cài đặt trình
                  duyệt hoặc tiện ích Google Analytics Opt-out Browser Add-on.
                </p>
              </div>
            </details>
          </div>
        </section>

        <section id="an-danh-sao-ke" aria-labelledby="an-danh-sao-ke-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="an-danh-sao-ke-heading" className="text-h2 text-balance">
            2. Tự động ẩn danh dữ liệu cá nhân nhạy cảm trên sao kê
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Sao kê ngân hàng thô thường chứa nhiều thông tin định danh cá nhân ngoài ý muốn trong phần nội dung chuyển
              khoản. Hệ thống của Give.vn tự động lọc và che ẩn dữ liệu cá nhân nhạy cảm trước khi hiển thị công khai:
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Ẩn số điện thoại và số CCCD/CMND:</strong> Tự động phát hiện và che
                các chuỗi số điện thoại, số căn cước công dân xuất hiện trong nội dung giao dịch.
              </li>
              <li>
                <strong className="font-semibold">Che số tài khoản đối ứng (****XXXX):</strong> Không bao giờ hiển thị
                đầy đủ số tài khoản người chuyển tiền; mọi số tài khoản đối ứng đều được rút gọn theo định dạng che chắn{" "}
                <strong className="font-semibold tabular-nums">****XXXX</strong>.
              </li>
              <li>
                <strong className="font-semibold">Hỗ trợ ủng hộ ẩn danh:</strong> Khi bạn chọn ủng hộ ẩn danh, sổ cái
                công khai và tệp CSV tải về chỉ hiển thị thời gian, số tiền, trạng thái khớp và nhãn{" "}
                <strong className="font-semibold">“Ẩn danh”</strong> — tuyệt đối không công khai email, tên chủ tài
                khoản ngân hàng hay nội dung chuyển khoản gốc.
              </li>
              <li>
                <strong className="font-semibold">
                  Che thông tin cá nhân trên ảnh chứng từ giải ngân &amp; xóa vị trí chụp:
                </strong>{" "}
                Trước khi công khai hóa đơn, ủy nhiệm chi hay biên bản bàn giao, chủ chiến dịch có thể bôi đen hoặc làm
                mờ số căn cước/CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR ngay trên
                trình duyệt của thiết bị đang dùng; đồng thời hệ thống tự động xóa thông tin thiết bị và tọa độ vị trí
                chụp đính kèm khi nén lưu ảnh.
              </li>
              <li>
                <strong className="font-semibold">
                  Báo cáo minh bạch Nghị định 93 công khai không chứa thông tin định danh cá nhân:
                </strong>{" "}
                Tại trang báo cáo công khai của từng chiến dịch, bản xem trên web, bản in khổ A4/PDF và tệp tóm tắt
                tuyệt đối loại bỏ số tài khoản ngân hàng thô, danh tính cá nhân người ủng hộ và thông tin liên hệ riêng
                của ban tổ chức theo Nghị định 13/2023/NĐ-CP. Mã QR trên báo cáo chỉ dẫn tới trang đối chiếu công khai
                trên Give.vn (<strong className="font-semibold">/sao-ke</strong> và{" "}
                <strong className="font-semibold">/bao-cao</strong>) — tuyệt đối không phải mã QR chuyển khoản hay
                VietQR thanh toán.
              </li>
              <li>
                <strong className="font-semibold">
                  Tự động quét và che dữ liệu cá nhân khi soạn bản tin cập nhật &amp; báo cáo tổng kết:
                </strong>{" "}
                Trước khi đăng công khai tiến độ hoặc báo cáo tổng kết tác động, bộ quét dữ liệu cá nhân theo Nghị định
                13/2023 và nút tự động che ẩn 1 chạm chạy{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> (0 cuộc gọi mạng khi gõ hoặc che
                ẩn), giúp phát hiện và che số điện thoại, CCCD/CMND, số tài khoản ngân hàng, email và mã bệnh nhân trong
                khi vẫn giữ nguyên số tiền VNĐ, ngày tháng và liên kết{" "}
                <strong className="font-semibold">@give.vn</strong>.
              </li>
            </ul>

            <details
              data-privacy-pii-scanner-details="true"
              className="group/scanner rounded-md bg-surface px-4 py-1 sm:px-6"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-fg transition-colors duration-150 select-none hover:text-primary [&::-webkit-details-marker]:hidden">
                <span>Xem chi tiết cơ chế lọc dữ liệu cho bản tin cập nhật &amp; báo cáo tổng kết</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/scanner:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="space-y-3 pt-1 pb-4 text-sm text-fg">
                <p>
                  <strong className="font-semibold">Bản tin cập nhật chiến dịch:</strong> Tại mục bản tin cập nhật trong
                  trang quản lý chiến dịch, công cụ kiểm tra và che ẩn 1 chạm hoạt động hoàn toàn trên trình duyệt khi
                  bạn soạn thảo. Nếu chủ chiến dịch hoặc đồng tổ chức biên tập viên chủ động bấm tùy chọn{" "}
                  <strong className="font-semibold">Trợ lý biên tập AI</strong>, hệ thống lọc bỏ toàn bộ thông tin định
                  danh cá nhân trước khi xử lý, chỉ đọc nội dung và các mốc của chiến dịch (tuyệt đối không đọc tài
                  khoản ngân hàng hay số điện thoại cá nhân), không lưu trữ trong cơ sở dữ liệu/bộ nhớ tệp và không ghi
                  nhật ký dữ liệu cá nhân.
                </p>
                <p>
                  <strong className="font-semibold">Báo cáo tổng kết tác động &amp; tóm tắt tri ân:</strong> Tại mục báo
                  cáo tổng kết tác động trong trang quản lý chiến dịch, cơ chế quét cục bộ giữ nguyên số tiền VNĐ, ngày
                  tháng và liên kết <strong className="font-semibold">@give.vn</strong>. Khi chủ chiến dịch hoặc đồng tổ
                  chức biên tập viên chủ động bấm tùy chọn{" "}
                  <strong className="font-semibold">Trợ lý AI báo cáo tổng kết</strong>, hệ thống áp dụng cùng nguyên
                  tắc lọc sạch thông tin định danh trước khi xử lý, không lưu bản nháp vào cơ sở dữ liệu/bộ nhớ tệp,
                  không ghi nhật ký dữ liệu cá nhân và không bao giờ tự động đăng công khai.
                </p>
              </div>
            </details>

            <p className="text-sm text-muted">
              Lưu ý minh bạch: Chế độ ẩn danh trên Give.vn áp dụng cho toàn bộ trang web và tệp xuất từ Give.vn. Nếu
              ngân hàng của tài khoản thiện nguyện vận hành cổng tra cứu sao kê công khai riêng biệt, thông tin hiển thị
              trên cổng đó tuân theo chính sách của ngân hàng tương ứng.
            </p>
          </div>
        </section>

        <section id="xu-ly-cuc-bo" aria-labelledby="xu-ly-cuc-bo-heading" className="max-w-[68ch] scroll-mt-24">
          <div className="flex items-start gap-2">
            <h2 id="xu-ly-cuc-bo-heading" className="text-h2 text-balance">
              3. Xử lý cục bộ trên trình duyệt &amp; tính năng AI không lưu trữ
            </h2>
            <InfoTip
              label="Giải thích cách tách bạch công cụ cục bộ trên trình duyệt và tính năng AI tùy chọn"
              className="mt-1.5"
            >
              Các công cụ kiểm tra sao kê, lập hồ sơ Nghị định 93 và che ảnh chứng từ chạy hoàn toàn trên thiết bị của
              bạn (0 tải lên máy chủ). Các nút hỗ trợ AI luôn tắt mặc định, chỉ chạy khi bạn chủ động bấm và không lưu
              lại dữ liệu cá nhân.
            </InfoTip>
          </div>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Give.vn tách bạch rõ ràng giữa các công cụ chạy hoàn toàn ngay trên trình duyệt thiết bị của bạn (0 tải
              lên máy chủ) và các tính năng hỗ trợ AI tùy chọn do{" "}
              <strong className="font-semibold">DOS Labs Vietnam trực tiếp vận hành</strong>, xử lý tức thời không lưu
              trữ trên máy chủ (không sử dụng dịch vụ cổng chuyển tiếp AI trung gian của bên thứ ba):
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">
                  Kiểm tra sao kê (/kiem-tra-sao-ke) &amp; Hồ sơ Nghị định 93 (/nghi-dinh-93):
                </strong>{" "}
                Đọc tệp PDF (gốc kỹ thuật số), CSV, TSV và Excel (.xlsx), tự động nhận diện sao kê của các ngân hàng phổ
                biến tại Việt Nam, ẩn danh số điện thoại/CCCD, kiểm tra tính liên tục của số dư và lập biểu mẫu Nghị
                định 93 <strong className="font-semibold">100% trong bộ nhớ trình duyệt</strong> — 0 tải lên máy chủ.
              </li>
              <li>
                <strong className="font-semibold">
                  In báo cáo minh bạch A4/PDF &amp; che ảnh chứng từ ngay trên thiết bị:
                </strong>{" "}
                Bản in A4/PDF và tệp tóm tắt công khai được tạo trực tiếp qua hộp thoại in của trình duyệt (máy chủ
                Give.vn không tạo và không lưu trữ tệp PDF báo cáo). Công cụ che ảnh chứng từ giúp bôi đen/làm mờ thông
                tin cá nhân và tự động xóa tọa độ vị trí chụp ngay trên trình duyệt trước khi tải lên.
              </li>
              <li>
                <strong className="font-semibold">Quét &amp; che dữ liệu cá nhân 1 chạm khi soạn thảo:</strong> Khi soạn
                bản tin cập nhật chiến dịch hoặc báo cáo tổng kết tác động, bộ quét theo Nghị định 13/2023 chạy{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> với{" "}
                <strong className="font-semibold">0 cuộc gọi mạng</strong> khi đang gõ hoặc bấm che ẩn.
              </li>
              <li>
                <strong className="font-semibold">
                  Các tính năng hỗ trợ AI tùy chọn (/kiem-tra, /tro-ly, đọc hóa đơn &amp; gợi ý biên tập):
                </strong>{" "}
                Hoàn toàn tắt mặc định và chỉ chạy khi bạn chủ động bấm. Dữ liệu chỉ được xử lý tức thời trong bộ nhớ
                tạm thời của máy chủ, không lưu ảnh gốc hay bản nháp vào cơ sở dữ liệu/bộ nhớ tệp, không ghi nhật ký dữ
                liệu cá nhân và không dùng dữ liệu của bạn để huấn luyện mô hình AI bên ngoài.
              </li>
            </ul>

            <details
              data-privacy-ai-local-details="true"
              className="group/ai-details rounded-md bg-surface px-4 py-1 sm:px-6"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-fg transition-colors duration-150 select-none hover:text-primary [&::-webkit-details-marker]:hidden">
                <span>Xem chi tiết kỹ thuật: ngân hàng hỗ trợ &amp; từng tính năng AI tùy chọn</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/ai-details:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <ul className="list-disc space-y-3 pt-1 pb-4 pl-6 text-sm text-fg">
                <li>
                  <strong className="font-semibold">Nhận diện sao kê ngân hàng cục bộ:</strong> Hỗ trợ 9 mẫu sao kê
                  chuyên biệt gồm MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank, Sacombank
                  cùng các ngân hàng nội địa phổ biến khác tại Việt Nam — toàn bộ xử lý diễn ra ngay trong trình duyệt.
                </li>
                <li>
                  <strong className="font-semibold">
                    Kiểm tra nội dung AI (/kiem-tra) &amp; Trợ lý Give (/tro-ly) — xử lý tức thời không lưu trữ:
                  </strong>{" "}
                  Chỉ xử lý trong bộ nhớ tạm thời của máy chủ khi bạn chủ động gửi văn bản/hình ảnh đối chiếu dấu hiệu
                  rủi ro hoặc đặt câu hỏi cho trợ lý (có kèm hướng dẫn quy chuẩn sẵn khi ngoại tuyến). Hệ thống không
                  lưu câu hỏi hay tệp kiểm tra vào hồ sơ cá nhân trong cơ sở dữ liệu.
                </li>
                <li>
                  <strong className="font-semibold">
                    Ngoại lệ tùy chọn — AI đọc hóa đơn &amp; đối chiếu khoản chi giải ngân:
                  </strong>{" "}
                  Tắt mặc định và chỉ chạy khi chủ chiến dịch chủ động bấm; ảnh chỉ được xử lý tức thời trong bộ nhớ tạm
                  thời của máy chủ (không lưu ảnh gốc, không ghi nhật ký dữ liệu cá nhân) để đối chiếu số tiền chính xác
                  tuyệt đối đến từng đồng VNĐ và cảnh báo vùng dữ liệu cá nhân cần che theo Nghị định 13/2023 — mọi gợi
                  ý áp dụng chủ động, có Hoàn tác, không tự ghi đè.
                </li>
                <li>
                  <strong className="font-semibold">
                    Ngoại lệ tùy chọn — Trợ lý biên tập AI cho bản tin cập nhật &amp; báo cáo tổng kết tác động:
                  </strong>{" "}
                  Chỉ chạy khi chủ chiến dịch hoặc đồng tổ chức biên tập viên chủ động bấm; hệ thống lọc bỏ toàn bộ
                  thông tin định danh cá nhân trước khi xử lý, chỉ đọc nội dung và các mốc của chiến dịch (tuyệt đối
                  không đọc tài khoản ngân hàng hay số điện thoại cá nhân), không lưu trữ trong cơ sở dữ liệu/bộ nhớ
                  tệp, không ghi nhật ký dữ liệu cá nhân và tuyệt đối không tự động đăng công khai — mọi gợi ý áp dụng
                  chủ động 1 chạm, luôn có Hoàn tác và không tự ghi đè.
                </li>
              </ul>
            </details>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 print:hidden" data-privacy-local-links="">
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center link">
                Mở công cụ kiểm tra sao kê cục bộ →
              </Link>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
                Mở công cụ Hồ sơ Nghị định 93 →
              </Link>
            </div>
          </div>
        </section>

        <section id="xac-thuc-luu-tru" aria-labelledby="xac-thuc-luu-tru-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="xac-thuc-luu-tru-heading" className="text-h2 text-balance">
            4. Đăng nhập an toàn &amp; thời hạn lưu giữ hồ sơ kiểm toán
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <div className="flex items-center gap-2 pt-2">
              <h3 className="text-h3">4.1. Đăng nhập an toàn, không lưu mật khẩu</h3>
              <InfoTip label="Giải thích cơ chế bảo vệ phiên đăng nhập và phân quyền dữ liệu">
                Phiên đăng nhập được lưu trong cookie bảo mật mà mã chạy trên trình duyệt không thể đọc trộm, và mỗi bản
                ghi dữ liệu trong cơ sở dữ liệu đều được khóa theo đúng chủ sở hữu.
              </InfoTip>
            </div>
            <p>
              Give.vn không tự lưu trữ mật khẩu người dùng. Mọi phiên đăng nhập được thực hiện qua hệ thống tài khoản
              trung tâm <strong className="font-semibold">DOS.Me</strong> kèm cơ chế khóa xác thực chống đánh cắp mã
              đăng nhập, kết hợp đường truyền mã hóa HTTPS/TLS, phiên đăng nhập bảo vệ chống truy cập trái phép từ trình
              duyệt và cơ chế phân quyền cô lập từng bản ghi dữ liệu theo đúng chủ sở hữu ngay tại tầng cơ sở dữ liệu.
            </p>

            <h3 className="pt-2 text-h3">4.2. Thời hạn lưu giữ dữ liệu và hồ sơ kiểm toán</h3>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Dữ liệu tài khoản cá nhân:</strong> Được lưu giữ trong thời gian bạn
                duy trì tài khoản trên Give.vn và sẽ được xóa hoặc ẩn danh hóa không thể khôi phục khi bạn gửi yêu cầu
                xóa hợp lệ.
              </li>
              <li data-privacy-email-subscribers="retention">
                <strong className="font-semibold">Email đăng ký nhận thông báo chiến dịch:</strong> Email chưa xác nhận
                tự xóa sau <strong className="font-semibold">7 ngày</strong> kể từ khi liên kết xác nhận (hiệu lực 48
                giờ) hết hạn; email đã hủy nhận tự xóa sau <strong className="font-semibold">30 ngày</strong> kể từ ngày
                hủy. Email đã xác nhận được lưu, kể cả sau khi chiến dịch kết thúc, cho đến khi bạn hủy nhận hoặc gửi
                yêu cầu xóa theo{" "}
                <a href="#quyen-chu-the-du-lieu" className="link">
                  mục 5
                </a>
                .
              </li>
              <li>
                <strong className="font-semibold">Hồ sơ kiểm toán &amp; sổ cái công khai:</strong> Đối với chiến dịch đã
                tiếp nhận đóng góp từ cộng đồng, nhật ký sao kê đã ẩn danh dữ liệu cá nhân, tỷ lệ giải trình và chứng từ
                giải ngân được lưu giữ tối thiểu <strong className="font-semibold">05 năm</strong> kể từ ngày kết thúc
                chiến dịch (hoặc lâu hơn nếu pháp luật về kế toán và Nghị định 93/2021 có yêu cầu) nhằm bảo vệ quyền đối
                chiếu minh bạch của người ủng hộ và đáp ứng yêu cầu kiểm tra hợp pháp.
              </li>
            </ul>
          </div>
        </section>

        <section
          id="quyen-chu-the-du-lieu"
          aria-labelledby="quyen-chu-the-du-lieu-heading"
          className="max-w-[68ch] scroll-mt-24"
        >
          <h2 id="quyen-chu-the-du-lieu-heading" className="text-h2 text-balance">
            5. Quyền của chủ thể dữ liệu theo Điều 9 Nghị định 13/2023/NĐ-CP
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Theo Điều 9 Nghị định 13/2023/NĐ-CP về Bảo vệ dữ liệu cá nhân, bạn có đầy đủ các quyền sau đối với dữ liệu
              cá nhân của mình trên Give.vn:
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Quyền được biết:</strong> Được thông báo rõ ràng về mục đích, phạm vi
                và cách thức Give.vn xử lý dữ liệu cá nhân của bạn.
              </li>
              <li>
                <strong className="font-semibold">Quyền truy cập và chỉnh sửa:</strong> Xem, cập nhật hoặc yêu cầu chỉnh
                sửa thông tin cá nhân chưa chính xác.
              </li>
              <li>
                <strong className="font-semibold">Quyền yêu cầu xóa dữ liệu:</strong> Đề nghị xóa dữ liệu cá nhân không
                còn cần thiết cho mục đích ban đầu (trừ dữ liệu sổ cái đã ẩn danh bắt buộc lưu giữ phục vụ nghĩa vụ kiểm
                toán theo pháp luật).
              </li>
              <li>
                <strong className="font-semibold">Quyền rút lại sự đồng ý, hạn chế hoặc phản đối xử lý:</strong> Rút lại
                sự đồng ý đã cấp hoặc yêu cầu hạn chế xử lý dữ liệu cá nhân bất kỳ lúc nào.
              </li>
              <li>
                <strong className="font-semibold">Quyền yêu cầu cung cấp dữ liệu và quyền khiếu nại:</strong> Yêu cầu
                trích xuất bản sao dữ liệu cá nhân của bạn, hoặc thực hiện quyền khiếu nại, tố cáo, khởi kiện theo quy
                định pháp luật Việt Nam.
              </li>
            </ul>

            <h3 className="pt-2 text-h3">Kênh tiếp nhận yêu cầu bảo vệ dữ liệu cá nhân</h3>
            <p>
              Để thực hiện bất kỳ quyền nào nêu trên hoặc phản ánh nghi ngại về an toàn thông tin, vui lòng gửi yêu cầu
              tới kênh liên hệ chính thức của Give.vn qua email{" "}
              <a href={GIVE_CONTACT_HREF} className="link">
                {GIVE_CONTACT_EMAIL}
              </a>{" "}
              với tiêu đề khuyến nghị <strong className="font-semibold">[DỮ LIỆU CÁ NHÂN]</strong>. Chúng tôi xác nhận
              tiếp nhận và xử lý yêu cầu hợp lệ trong vòng <strong className="font-semibold">72 giờ</strong> làm việc
              theo quy định tại Nghị định 13/2023/NĐ-CP.
            </p>
            <div className="pt-2 print:hidden" data-privacy-rights-cta="">
              <a href={dataRightsHref} className="inline-flex min-h-11 items-center link">
                Gửi yêu cầu quyền dữ liệu cá nhân tới {GIVE_CONTACT_EMAIL} →
              </a>
            </div>
          </div>
        </section>
      </article>

      <section
        aria-labelledby="bao-mat-lien-quan-heading"
        data-privacy-related-links=""
        className="border-t border-border bg-surface print:hidden"
      >
        <div className="container-page py-12 lg:py-16">
          <h2 id="bao-mat-lien-quan-heading" className="text-h3 text-balance">
            Tài liệu và công cụ liên quan
          </h2>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/dieu-khoan" className="inline-flex min-h-11 items-center link">
              Điều khoản sử dụng →
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
              Cam kết minh bạch &amp; sổ cái →
            </Link>
            <Link href="/gioi-thieu" className="inline-flex min-h-11 items-center link">
              Giới thiệu Give.vn →
            </Link>
            <Link href="/lien-he" className="inline-flex min-h-11 items-center link">
              Liên hệ &amp; hỗ trợ →
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
