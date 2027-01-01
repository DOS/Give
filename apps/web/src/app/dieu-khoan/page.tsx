import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { CheckIcon, LedgerIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { buildBreadcrumbListJsonLd, canonicalJsonLdOrigin, safeJsonLd } from "@/lib/jsonld"

import { PrintTermsButton } from "./PrintTermsButton"

const PAGE_TITLE = "Điều khoản sử dụng"
const PAGE_DESCRIPTION =
  "Điều khoản sử dụng nền tảng gây quỹ minh bạch Give.vn: vai trò nền tảng công nghệ không giữ tiền, nghĩa vụ của đơn vị tổ chức theo Nghị định 93/2021/NĐ-CP, quyền lợi người ủng hộ, kiểm duyệt gian lận và giải quyết tranh chấp theo pháp luật Việt Nam."
const LAST_UPDATED_LABEL = "17/12/2026"
const LAST_UPDATED_ISO = "2026-12-17"
const TERMS_VERSION = "1.1"

/**
 * Route-scoped A4 portrait print stylesheet for `/dieu-khoan` (DOS/Give#1337).
 * Kept strictly static and route-local so `globals.css` stays untouched while
 * enforcing dark-on-white ink, clean clause pagination, and hidden TOC/nav chrome.
 */
const TERMS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-terms-page-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    color-scheme: light;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-terms-page-root] .container-page {",
  "    padding-top: 12px !important;",
  "    padding-bottom: 12px !important;",
  "  }",
  "  [data-terms-page-root] nav {",
  "    display: none !important;",
  "  }",
  "  [data-terms-page-root] article,",
  "  [data-terms-page-root] article > section,",
  "  [data-terms-page-root] article ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-terms-page-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-terms-page-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-terms-page-root] h1,",
  "  [data-terms-page-root] h2,",
  "  [data-terms-page-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-terms-page-root] [data-terms-summary="true"],',
  "  [data-terms-page-root] article li,",
  "  [data-terms-page-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/dieu-khoan" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/dieu-khoan",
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
    title: "Give không giữ tiền",
    body: "Tiền ủng hộ chuyển trực tiếp từ ngân hàng của bạn tới tài khoản ngân hàng riêng của đơn vị tổ chức; Give không phải tổ chức tín dụng hay trung gian thanh toán.",
  },
  {
    title: "Trách nhiệm của người tổ chức",
    body: "Phải dùng một tài khoản ngân hàng tách bạch cho mỗi chiến dịch, cập nhật sao kê trung thực kèm chứng từ giải ngân và tự chịu trách nhiệm tuân thủ Nghị định 93/2021/NĐ-CP.",
  },
  {
    title: "Quyền và lưu ý của người ủng hộ",
    body: "Chủ động đối chiếu tên chủ tài khoản, số tài khoản trước khi chuyển; có quyền theo dõi sao kê thực nhận và báo cáo bất thường. Với dự án sáng tạo, bạn chỉ chuyển tiền khi dự án đạt đủ 100% mục tiêu.",
  },
  {
    title: "Kiểm duyệt và xử lý vi phạm",
    body: "Give có quyền tạm dừng chiến dịch nếu phát hiện dấu hiệu gian lận hoặc chậm giải trình; mọi tranh chấp được giải quyết theo pháp luật Việt Nam.",
  },
] as const

const TOC_ITEMS = [
  { id: "vai-tro-phap-ly", label: "1. Vai trò pháp lý của Give (nền tảng công nghệ không giữ tiền)" },
  { id: "don-vi-to-chuc", label: "2. Quyền và nghĩa vụ của Đơn vị tổ chức chiến dịch" },
  { id: "nguoi-ung-ho", label: "3. Quyền và lưu ý của Người ủng hộ / Người đồng hành" },
  { id: "kiem-duyet-gian-lan", label: "4. Kiểm duyệt, phòng chống gian lận và tạm dừng chiến dịch" },
  { id: "trach-nhiem-tranh-chap", label: "5. Giới hạn trách nhiệm và giải quyết tranh chấp" },
] as const

/**
 * Canonical Vietnamese Terms of Service page (`/dieu-khoan`, DOS/Give#544, #1095).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, readable `max-w-[68ch]` legal prose, vertical rhythm 64px/96px.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - `min-h-11` TOC and cross-page links, sequential heading outline (`h1 -> h2 -> h3`).
 * - `WebPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function TermsPage() {
  const canonicalOrigin = canonicalJsonLdOrigin(siteOrigin())
  const origin = canonicalOrigin ?? "https://give.vn"
  const breadcrumbJsonLd = canonicalOrigin
    ? buildBreadcrumbListJsonLd(canonicalOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Điều khoản", path: "/dieu-khoan" },
      ])
    : null
  const webPageJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: `${origin}/dieu-khoan`,
    inLanguage: "vi-VN",
    dateModified: LAST_UPDATED_ISO,
    version: TERMS_VERSION,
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

  return (
    <div data-terms-page-root="" className="min-w-0">
      <style data-terms-page-print-css="">{TERMS_A4_PRINT_CSS}</style>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="info" icon={<LedgerIcon width={14} height={14} />}>
              Văn bản pháp lý · Phiên bản {TERMS_VERSION}
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">
              Điều khoản sử dụng nền tảng Give.vn
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Điều khoản này quy định quyền, nghĩa vụ và giới hạn trách nhiệm giữa người truy cập, người ủng hộ, đơn vị
              tổ chức chiến dịch và đội ngũ vận hành nền tảng Give.vn (thuộc DOS Labs Vietnam). Bằng việc truy cập hoặc
              sử dụng Give.vn, bạn xác nhận đã đọc, hiểu và đồng ý tuân thủ các nội dung dưới đây.
            </p>
            <p className="mt-4 text-sm text-muted">
              Cập nhật lần cuối: <time dateTime={LAST_UPDATED_ISO}>{LAST_UPDATED_LABEL}</time> · Phiên bản{" "}
              {TERMS_VERSION} · Áp dụng theo pháp luật Việt Nam
            </p>
            <div className="mt-4 print:hidden" data-terms-print-action="">
              <PrintTermsButton />
            </div>

            <section
              aria-labelledby="tom-tat-dieu-khoan-heading"
              data-terms-summary="true"
              className="mt-8 max-w-[68ch] rounded-md bg-surface p-6"
            >
              <h2 id="tom-tat-dieu-khoan-heading" className="text-h3 text-balance">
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

      <div className="container-page pt-12 lg:pt-16 print:hidden" data-terms-toc-wrapper="">
        <nav aria-label="Mục lục điều khoản" className="max-w-[68ch] rounded-md bg-surface p-6">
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
        <section id="vai-tro-phap-ly" aria-labelledby="vai-tro-phap-ly-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="vai-tro-phap-ly-heading" className="text-h2 text-balance">
            1. Vai trò pháp lý của Give (nền tảng công nghệ không giữ tiền)
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Give.vn (vận hành bởi DOS Labs Vietnam) là nền tảng phần mềm trung gian công nghệ phục vụ việc giới thiệu
              chiến dịch gây quỹ, tạo mã chuyển khoản VietQR kèm mã đối chiếu và tự động đối soát, công khai sao kê ngân
              hàng cho cộng đồng cùng theo dõi.
            </p>
            <p>
              Give.vn <strong className="font-semibold">không phải là tổ chức tín dụng</strong>,{" "}
              <strong className="font-semibold">không phải tổ chức cung ứng dịch vụ trung gian thanh toán</strong>,
              không mở ví điện tử, không nhận ủy thác và không giữ hộ tiền đóng góp dưới bất kỳ hình thức nào. Toàn bộ
              giao dịch chuyển tiền diễn ra trực tiếp giữa tài khoản ngân hàng của người ủng hộ và tài khoản ngân hàng
              riêng của đơn vị tổ chức chiến dịch thông qua hệ thống ngân hàng tại Việt Nam.
            </p>
            <p className="text-muted">
              Việc một chiến dịch xuất hiện trên Give.vn phản ánh quá trình rà soát thông tin hồ sơ và xác minh quyền sở
              hữu tài khoản nhận tiền tại thời điểm đăng ký, không đồng nghĩa với việc Give đứng ra bảo lãnh tài chính
              hay thay thế trách nhiệm pháp lý của đơn vị tổ chức.
            </p>
          </div>
        </section>

        <section id="don-vi-to-chuc" aria-labelledby="don-vi-to-chuc-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="don-vi-to-chuc-heading" className="text-h2 text-balance">
            2. Quyền và nghĩa vụ của Đơn vị tổ chức chiến dịch
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Cá nhân, câu lạc bộ, quỹ xã hội, quỹ từ thiện hoặc doanh nghiệp/nhóm sáng tạo khởi tạo chiến dịch trên
              Give.vn (gọi chung là <strong className="font-semibold">Đơn vị tổ chức</strong>) chịu trách nhiệm pháp lý
              độc lập và toàn diện đối với chiến dịch của mình:
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Tuân thủ Nghị định 93/2021/NĐ-CP và pháp luật Việt Nam:</strong> Với
                các chiến dịch vận động, tiếp nhận, phân phối nguồn đóng góp tự nguyện khắc phục thiên tai, dịch bệnh,
                sự cố hoặc hỗ trợ bệnh nhân mắc bệnh hiểm nghèo, Đơn vị tổ chức tự chịu trách nhiệm thực hiện đầy đủ
                điều kiện, thủ tục thông báo, tiếp nhận, phân phối và công khai quyết toán theo Nghị định 93/2021/NĐ-CP
                cùng các văn bản pháp luật liên quan.
              </li>
              <li>
                <strong className="font-semibold">Tài khoản ngân hàng tách bạch riêng:</strong> Sử dụng một tài khoản
                ngân hàng riêng cho mỗi chiến dịch đang hoạt động, đứng tên hợp pháp của tổ chức hoặc người đại diện và
                hoàn tất xác minh quyền sở hữu tài khoản trước khi mở công khai.
              </li>
              <li>
                <strong className="font-semibold">Công khai sao kê và chứng từ giải ngân trung thực:</strong> Định kỳ
                cập nhật tệp sao kê ngân hàng nguyên bản (không cắt xén hay chỉnh sửa sai lệch số liệu), giải trình rõ
                mục đích sử dụng và đính kèm chứng từ giải ngân hợp lệ cho mọi khoản tiền ra.
              </li>
              <li>
                <strong className="font-semibold">Nội dung trung thực và hợp pháp:</strong> Bảo đảm mọi câu chuyện, hình
                ảnh, hoàn cảnh thụ hưởng, dự toán chi phí và quyền sở hữu trí tuệ đều chính xác, có sự đồng thuận hợp
                pháp của nhân vật liên quan; nghiêm cấm hành vi lừa đảo, rửa tiền, tài trợ khủng bố hoặc huy động vốn
                trái phép.
              </li>
            </ul>
            <div className="pt-2 print:hidden" data-terms-clause-link="decree-93">
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
                Tham khảo hướng dẫn &amp; công cụ lập Hồ sơ Nghị định 93/2021 →
              </Link>
            </div>
          </div>
        </section>

        <section id="nguoi-ung-ho" aria-labelledby="nguoi-ung-ho-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="nguoi-ung-ho-heading" className="text-h2 text-balance">
            3. Quyền và lưu ý của Người ủng hộ / Người đồng hành
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Give.vn cung cấp dữ liệu sao kê và thông tin xác minh để bạn đưa ra quyết định ủng hộ có cơ sở. Trước khi
              thực hiện chuyển khoản, bạn cần lưu ý:
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Chủ động kiểm tra thông tin nhận tiền:</strong> Luôn đối chiếu đúng
                tên chủ tài khoản, số tài khoản, tên ngân hàng, trạng thái xác minh và lịch sử sao kê trên trang chiến
                dịch trước khi xác nhận giao dịch trên ứng dụng ngân hàng.
              </li>
              <li>
                <strong className="font-semibold">Chính sách chế độ Từ thiện linh hoạt (Give):</strong> Khoản ủng hộ
                được chuyển trực tiếp vào tài khoản chiến dịch ngay lúc giao dịch thành công và được Đơn vị tổ chức sử
                dụng cho mục tiêu đã công bố kể cả khi tổng số tiền thực nhận thấp hơn hoặc vượt mục tiêu dự kiến. Vì
                Give không giữ tiền, mọi đề nghị hoàn trả (ví dụ do chuyển nhầm số tiền) cần được liên hệ và xử lý trực
                tiếp với Đơn vị tổ chức kèm biên lai ngân hàng.
              </li>
              <li>
                <strong className="font-semibold">
                  Chính sách chế độ Dự án sáng tạo đạt đủ mục tiêu mới thu tiền (Back):
                </strong>{" "}
                Khi đồng hành cùng dự án sáng tạo, bạn chỉ tạo cam kết trong thời gian gọi vốn và chưa chuyển tiền ngay.
                Chỉ khi dự án đạt đủ 100% mục tiêu trước thời hạn, hệ thống mới mở đợt thanh toán trực tiếp qua VietQR.
                Nếu dự án không đạt mục tiêu, toàn bộ cam kết tự động hủy bỏ và bạn không phát sinh nghĩa vụ chuyển
                tiền. Đơn vị sáng tạo chịu trách nhiệm trực tiếp về tiến độ và việc bàn giao phần thưởng đã cam kết.
              </li>
              <li>
                <strong className="font-semibold">Quyền theo dõi và phản ánh:</strong> Bạn có quyền tra cứu sao kê thực
                nhận, kiểm tra tỷ lệ giải trình khoản chi của Đơn vị tổ chức và gửi phản ánh ngay nếu phát hiện dấu hiệu
                bất thường.
              </li>
            </ul>
            <div className="pt-2 print:hidden" data-terms-clause-link="transparency">
              <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
                Xem chi tiết cơ chế đối soát sao kê minh bạch →
              </Link>
            </div>
          </div>
        </section>

        <section
          id="kiem-duyet-gian-lan"
          aria-labelledby="kiem-duyet-gian-lan-heading"
          className="max-w-[68ch] scroll-mt-24"
        >
          <h2 id="kiem-duyet-gian-lan-heading" className="text-h2 text-balance">
            4. Kiểm duyệt, phòng chống gian lận và tạm dừng chiến dịch
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Nhằm bảo vệ cộng đồng người ủng hộ và uy tín của các tổ chức hoạt động nghiêm túc, Give.vn có quyền áp
              dụng các biện pháp kỹ thuật và kiểm duyệt sau mà không cần thông báo trước trong tình huống khẩn cấp:
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                Yêu cầu Đơn vị tổ chức bổ sung hồ sơ định danh, giấy phép liên quan, sao kê ngân hàng cập nhật hoặc
                chứng từ giải ngân khi xuất hiện giao dịch bất thường hoặc phản ánh có căn cứ.
              </li>
              <li>
                Tạm dừng hiển thị, đóng tính năng tạo mã ủng hộ mới hoặc chấm dứt chiến dịch nếu phát hiện dấu hiệu giả
                mạo, cung cấp thông tin sai sự thật, chỉnh sửa sao kê, chậm trễ giải trình khoản chi kéo dài hoặc theo
                yêu cầu bằng văn bản của cơ quan nhà nước có thẩm quyền.
              </li>
              <li>
                Từ chối cung cấp dịch vụ, hạn chế mở chiến dịch mới hoặc đình chỉ tài khoản đối với cá nhân, tổ chức vi
                phạm nghiêm trọng Điều khoản sử dụng này.
              </li>
              <li>
                Bảo lưu lịch sử sao kê công khai và nhật ký kiểm toán đã ghi nhận nhằm phục vụ cộng đồng đối chiếu và
                cung cấp cho cơ quan chức năng khi có yêu cầu hợp pháp.
              </li>
            </ul>
            <div className="pt-2 print:hidden" data-terms-clause-link="abuse-report">
              <Link href="/lien-he#bao-cao-vi-pham" className="inline-flex min-h-11 items-center link">
                Báo cáo dấu hiệu gian lận hoặc vi phạm khẩn cấp →
              </Link>
            </div>
          </div>
        </section>

        <section
          id="trach-nhiem-tranh-chap"
          aria-labelledby="trach-nhiem-tranh-chap-heading"
          className="max-w-[68ch] scroll-mt-24"
        >
          <h2 id="trach-nhiem-tranh-chap-heading" className="text-h2 text-balance">
            5. Giới hạn trách nhiệm và giải quyết tranh chấp
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <h3 className="pt-2 text-h3">5.1. Giới hạn trách nhiệm</h3>
            <p>
              Give.vn nỗ lực duy trì hệ thống vận hành ổn định, an toàn và công cụ đối soát chính xác. Trong phạm vi tối
              đa pháp luật cho phép, Give.vn không chịu trách nhiệm bồi thường đối với: (a) các gián đoạn từ hệ thống
              ngân hàng, mạng viễn thông hoặc nhà cung cấp hạ tầng bên thứ ba; (b) sai sót nhập liệu hoặc chuyển nhầm
              tài khoản phát sinh từ phía người chuyển; (c) hành vi sử dụng sai mục đích, chậm trễ phân phối hoặc không
              thực hiện cam kết của Đơn vị tổ chức ngoài phạm vi kiểm soát kỹ thuật của nền tảng.
            </p>

            <h3 className="pt-2 text-h3">5.2. Cập nhật điều khoản</h3>
            <p>
              Give.vn có thể sửa đổi Điều khoản sử dụng để phù hợp với quy định pháp luật và thực tiễn vận hành. Phiên
              bản mới sẽ ghi rõ ngày cập nhật ở đầu trang này. Việc tiếp tục sử dụng nền tảng sau thời điểm bản cập nhật
              có hiệu lực được hiểu là bạn đồng ý với nội dung sửa đổi.
            </p>

            <h3 className="pt-2 text-h3">5.3. Luật áp dụng và giải quyết tranh chấp</h3>
            <p>
              Điều khoản sử dụng này được điều chỉnh và giải thích theo{" "}
              <strong className="font-semibold">pháp luật nước Cộng hòa Xã hội Chủ nghĩa Việt Nam</strong>. Mọi tranh
              chấp phát sinh giữa người dùng và Give.vn trước hết được ưu tiên giải quyết thông qua thương lượng, hòa
              giải thiện chí trong vòng 30 ngày kể từ ngày nhận được thông báo bằng văn bản qua email chính thức{" "}
              <a href={GIVE_CONTACT_HREF} className="link">
                {GIVE_CONTACT_EMAIL}
              </a>
              . Trường hợp không đạt được thỏa thuận, tranh chấp sẽ được đưa ra giải quyết tại Tòa án nhân dân có thẩm
              quyền tại Việt Nam.
            </p>
          </div>
        </section>
      </article>

      <section
        aria-labelledby="dieu-khoan-lien-quan-heading"
        data-terms-related-links=""
        className="border-t border-border bg-surface print:hidden"
      >
        <div className="container-page py-12 lg:py-16">
          <h2 id="dieu-khoan-lien-quan-heading" className="text-h3 text-balance">
            Tài liệu và trang liên quan
          </h2>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/bao-mat" className="inline-flex min-h-11 items-center link">
              Chính sách bảo mật (Nghị định 13/2023) →
            </Link>
            <Link href="/gioi-thieu" className="inline-flex min-h-11 items-center link">
              Giới thiệu Give.vn →
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
              Cam kết minh bạch &amp; sổ cái →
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
