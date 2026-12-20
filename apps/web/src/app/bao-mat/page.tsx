import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { LockIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { safeJsonLd } from "@/lib/jsonld"

const PAGE_TITLE = "Chính sách bảo mật & Bảo vệ dữ liệu cá nhân"
const PAGE_DESCRIPTION =
  "Chính sách bảo mật và bảo vệ dữ liệu cá nhân của Give.vn tuân thủ Nghị định 13/2023/NĐ-CP: tối thiểu hóa dữ liệu, tự động ẩn danh sao kê (****XXXX), công cụ kiểm tra cục bộ trên trình duyệt, kiến trúc AI không lưu trữ (DOSafe, DOS Claw và bộ hướng dẫn cục bộ tất định), xác thực DOS.Me OAuth 2.1 và quyền chủ thể dữ liệu."
const LAST_UPDATED_LABEL = "17/12/2026"
const LAST_UPDATED_ISO = "2026-12-17"
const POLICY_VERSION = "1.1"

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

const TOC_ITEMS = [
  { id: "toi-thieu-hoa-du-lieu", label: "1. Nguyên tắc tối thiểu hóa dữ liệu & phạm vi thu thập" },
  { id: "an-danh-sao-ke", label: "2. Tự động ẩn danh dữ liệu cá nhân nhạy cảm trên sao kê" },
  { id: "xu-ly-cuc-bo", label: "3. Xử lý cục bộ trên trình duyệt & kiến trúc AI không lưu trữ" },
  { id: "xac-thuc-luu-tru", label: "4. Xác thực DOS.Me OAuth 2.1 & thời hạn lưu giữ kiểm toán" },
  { id: "quyen-chu-the-du-lieu", label: "5. Quyền của chủ thể dữ liệu theo Điều 9 Nghị định 13/2023" },
] as const

/**
 * Canonical Vietnamese Privacy & Personal Data Protection Policy (`/bao-mat`, DOS/Give#544).
 * Aligned with Vietnam Decree 13/2023/NĐ-CP on Personal Data Protection.
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, readable `max-w-[68ch]` prose, vertical rhythm 64px/96px.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - `min-h-11` TOC and cross-page links, sequential headings (`h1 -> h2 -> h3`).
 * - `WebPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function PrivacyPage() {
  const origin = siteOrigin() ?? "https://give.vn"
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
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />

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

            <Callout
              tone="success"
              title="Cam kết xử lý cục bộ — 0 tải lên máy chủ cho công cụ kiểm tra"
              className="mt-8 max-w-[68ch]"
            >
              <p className="text-sm text-fg">
                Các công cụ <strong className="font-semibold">Kiểm tra sao kê</strong> (/kiem-tra-sao-ke) và{" "}
                <strong className="font-semibold">Hồ sơ Nghị định 93</strong> (/nghi-dinh-93) chạy 100% trên trình duyệt
                của bạn. Tệp sao kê PDF (gốc kỹ thuật số), CSV, TSV hay Excel (.xlsx) thử nghiệm không bao giờ được tải
                lên hay lưu trữ trên máy chủ Give.vn.
              </p>
            </Callout>
          </div>
        </div>
      </section>

      <div className="container-page pt-12 lg:pt-16">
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

      <article className="container-page space-y-16 pt-12 pb-16 lg:space-y-24 lg:pt-16 lg:pb-24">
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
                <strong className="font-semibold">Đo lường lưu lượng công khai (Google Analytics 4):</strong> Chỉ kích
                hoạt tùy chọn trên môi trường vận hành chính thức (give.vn) khi cấu hình NEXT_PUBLIC_GA_MEASUREMENT_ID
                và hoàn toàn tắt trên môi trường thử nghiệm hoặc cục bộ. Hệ thống luôn bật ẩn danh địa chỉ IP
                (anonymize_ip), tắt hoàn toàn Google Signals cùng cá nhân hóa quảng cáo
                (allow_ad_personalization_signals: false), tự động loại bỏ chuỗi truy vấn URL (query string), không bao
                giờ tải trên các đường dẫn nhạy cảm hay tiện ích nhúng (/embed/*, /donations/*, /invites/*, /auth/*,
                /admin/*, /quan-ly/*, /me/*) và tuyệt đối không nhận danh tính cá nhân người ủng hộ, số tài khoản ngân
                hàng hay nội dung chuyển khoản; bạn có thể từ chối bất kỳ lúc nào qua trình duyệt hoặc tiện ích Google
                Analytics Opt-out Browser Add-on.
              </li>
            </ul>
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
                  Che thông tin cá nhân trên ảnh chứng từ giải ngân &amp; xóa thông tin vị trí chụp:
                </strong>{" "}
                Trước khi công khai hóa đơn, ủy nhiệm chi hay biên bản bàn giao, chủ chiến dịch có thể bôi đen hoặc làm
                mờ số căn cước/CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã QR ngay trên
                trình duyệt của thiết bị đang dùng; đồng thời hệ thống tự động xóa thông tin thiết bị và tọa độ vị trí
                chụp đính kèm trong tệp ảnh khi lưu sang định dạng WebP.
              </li>
              <li>
                <strong className="font-semibold">
                  Báo cáo minh bạch Nghị định 93 công khai không chứa thông tin định danh cá nhân:
                </strong>{" "}
                Tại trang báo cáo công khai của từng chiến dịch, bản xem trên web, bản in khổ A4/PDF và tệp JSON tóm tắt
                tuyệt đối loại bỏ số tài khoản ngân hàng thô, danh tính cá nhân người ủng hộ và thông tin liên hệ riêng
                của ban tổ chức theo Nghị định 13/2023/NĐ-CP. Mã QR vector gắn trên báo cáo chỉ mã hóa đường dẫn đối
                chiếu công khai trên Give.vn (<strong className="font-semibold">/sao-ke</strong> và{" "}
                <strong className="font-semibold">/bao-cao</strong>) — tuyệt đối không phải mã QR chuyển khoản hay
                VietQR thanh toán.
              </li>
              <li>
                <strong className="font-semibold">Bảo vệ dữ liệu cá nhân trong bản tin cập nhật chiến dịch:</strong> Tại
                mục bản tin cập nhật trong trang quản lý chiến dịch, trước khi đăng công khai tiến độ, bộ quét dữ liệu
                cá nhân theo Nghị định 13/2023 và nút tự động che ẩn 1 chạm chạy{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> (0 cuộc gọi mạng khi gõ hoặc che
                ẩn) giúp phát hiện và che số điện thoại, số căn cước/CCCD/CMND, số tài khoản ngân hàng, email và mã bệnh
                nhân trong bản nháp trong khi vẫn giữ nguyên các con số tiền VNĐ. Nếu chủ chiến dịch hoặc đồng tổ chức
                biên tập viên chủ động bấm tùy chọn <strong className="font-semibold">Trợ lý biên tập AI</strong>, hệ
                thống lọc bỏ toàn bộ thông tin định danh cá nhân trước khi chuyển tới trợ lý AI DOS Claw (hoặc bộ hướng
                dẫn cục bộ tất định khi ngoại tuyến), chỉ đọc nội dung và các mốc của chiến dịch (tuyệt đối không đọc
                tài khoản ngân hàng hay số điện thoại cá nhân), không lưu trữ trong cơ sở dữ liệu/bộ nhớ tệp và không
                ghi nhật ký dữ liệu cá nhân.
              </li>
              <li>
                <strong className="font-semibold">Bảo vệ dữ liệu cá nhân trong báo cáo tổng kết tác động:</strong> Tại
                mục báo cáo tổng kết tác động trong trang quản lý chiến dịch, khi soạn báo cáo tổng kết cuối chiến dịch
                và tóm tắt tri ân, bộ quét dữ liệu cá nhân theo Nghị định 13/2023 và nút tự động che ẩn 1 chạm chạy{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> (0 cuộc gọi mạng khi gõ hoặc che
                ẩn) giúp phát hiện và che số điện thoại, số căn cước/CCCD/CMND, số tài khoản ngân hàng, email và mã bệnh
                nhân trong khi vẫn giữ nguyên các con số tiền VNĐ, ngày tháng và liên kết{" "}
                <strong className="font-semibold">@give.vn</strong>. Nếu chủ chiến dịch hoặc đồng tổ chức biên tập viên
                chủ động bấm tùy chọn <strong className="font-semibold">Trợ lý AI báo cáo tổng kết</strong>, hệ thống
                lọc bỏ toàn bộ thông tin định danh cá nhân trước khi chuyển tới trợ lý AI DOS Claw (hoặc bộ hướng dẫn
                cục bộ tất định khi ngoại tuyến), tuyệt đối không đọc tài khoản ngân hàng hay số điện thoại cá nhân,
                không lưu trữ bản nháp trong cơ sở dữ liệu/bộ nhớ tệp, không ghi nhật ký dữ liệu cá nhân và không bao
                giờ tự động đăng công khai.
              </li>
            </ul>
            <p className="text-sm text-muted">
              Lưu ý minh bạch: Chế độ ẩn danh trên Give.vn áp dụng cho toàn bộ trang web và tệp xuất từ Give.vn. Nếu
              ngân hàng của tài khoản thiện nguyện vận hành cổng tra cứu sao kê công khai riêng biệt, thông tin hiển thị
              trên cổng đó tuân theo chính sách của ngân hàng tương ứng.
            </p>
          </div>
        </section>

        <section id="xu-ly-cuc-bo" aria-labelledby="xu-ly-cuc-bo-heading" className="max-w-[68ch] scroll-mt-24">
          <h2 id="xu-ly-cuc-bo-heading" className="text-h2 text-balance">
            3. Xử lý cục bộ trên trình duyệt &amp; kiến trúc AI không lưu trữ
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <p>
              Give.vn tách bạch rõ ràng giữa các công cụ chạy hoàn toàn ngay trên trình duyệt thiết bị của bạn (0 tải
              lên máy chủ) và các tính năng hỗ trợ AI tùy chọn xử lý tức thời không lưu trữ trên máy chủ thông qua hệ
              thống đối chiếu rủi ro <strong className="font-semibold">DOSafe</strong>, trợ lý AI{" "}
              <strong className="font-semibold">DOS Claw</strong> cùng{" "}
              <strong className="font-semibold">bộ hướng dẫn cục bộ tất định</strong> (không sử dụng dịch vụ cổng chuyển
              tiếp AI trung gian của bên thứ ba):
            </p>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                Trang <strong className="font-semibold">Kiểm tra sao kê</strong> (/kiem-tra-sao-ke) thực hiện toàn bộ
                thao tác đọc PDF (gốc kỹ thuật số), CSV, TSV và Excel (.xlsx), tự động nhận diện 47 ngân hàng NAPAS (gồm
                9 mẫu chuẩn chuyên biệt: MB Bank, Vietcombank, BIDV, ACB, Techcombank, VPBank, TPBank, VietinBank,
                Sacombank), ẩn danh số điện thoại/CCCD và kiểm tra tính liên tục của số dư{" "}
                <strong className="font-semibold">100% trong bộ nhớ trình duyệt</strong> — 0 tải lên máy chủ.
              </li>
              <li>
                Trang <strong className="font-semibold">Công cụ Hồ sơ Nghị định 93</strong> (/nghi-dinh-93) xử lý việc
                tạo biểu mẫu, tổng hợp số liệu và chuẩn bị bản in cục bộ ngay trên trình duyệt người dùng mà không gửi
                dữ liệu nhạy cảm về máy chủ Give.vn.
              </li>
              <li>
                <strong className="font-semibold">
                  Báo cáo minh bạch khổ A4/PDF &amp; tệp JSON tóm tắt công khai (100% cục bộ trên trình duyệt):
                </strong>{" "}
                Tại trang báo cáo công khai của từng chiến dịch, thao tác in giấy, xuất tệp PDF khổ A4 qua hộp thoại in
                của trình duyệt và tải tệp JSON tóm tắt không chứa thông tin định danh cá nhân được tạo{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> — máy chủ Give.vn không tạo và
                không lưu trữ tệp PDF báo cáo. Mã QR vector nhúng trên bản in chỉ chứa đường dẫn đối chiếu công khai
                trên Give.vn (không chứa mã QR chuyển khoản / VietQR thanh toán) và loại bỏ hoàn toàn số tài khoản ngân
                hàng thô, danh tính cá nhân người ủng hộ cùng liên hệ riêng của ban tổ chức theo Nghị định
                13/2023/NĐ-CP.
              </li>
              <li>
                <strong className="font-semibold">
                  Công cụ che thông tin cá nhân trên ảnh chứng từ giải ngân (100% cục bộ trên trình duyệt):
                </strong>{" "}
                Bôi đen hoặc làm mờ số căn cước/CCCD/CMND, số điện thoại, địa chỉ nhà riêng, số tài khoản cá nhân và mã
                QR ngay trên trình duyệt thiết bị trước khi tải chứng từ lên, kết hợp tự động xóa thông tin thiết bị và
                tọa độ vị trí chụp đính kèm khi lưu ảnh WebP.
              </li>
              <li>
                <strong className="font-semibold">
                  Kiểm tra nội dung AI (/kiem-tra-ai) &amp; Trợ lý Give (/tro-ly) — xử lý tức thời không lưu trữ:
                </strong>{" "}
                Chỉ xử lý trong bộ nhớ tạm thời của máy chủ khi bạn chủ động gửi văn bản/hình ảnh đối chiếu dấu hiệu rủi
                ro qua <strong className="font-semibold">DOSafe</strong> hoặc đặt câu hỏi cho trợ lý AI{" "}
                <strong className="font-semibold">DOS Claw</strong> (kèm{" "}
                <strong className="font-semibold">bộ hướng dẫn cục bộ tất định</strong> khi ngoại tuyến). Hệ thống không
                lưu nội dung câu hỏi hay tệp kiểm tra vào hồ sơ cá nhân trong cơ sở dữ liệu và không dùng dữ liệu của
                bạn để huấn luyện mô hình AI bên ngoài.
              </li>
              <li>
                <strong className="font-semibold">
                  Ngoại lệ tùy chọn — AI đọc hóa đơn &amp; đối chiếu khoản chi giải ngân:
                </strong>{" "}
                Hoàn toàn tắt mặc định và chỉ chạy khi chủ chiến dịch chủ động bấm; ảnh chỉ được xử lý tức thời trong bộ
                nhớ tạm thời của máy chủ (không lưu ảnh gốc, không ghi nhật ký dữ liệu cá nhân) qua hệ thống{" "}
                <strong className="font-semibold">DOSafe</strong> và <strong className="font-semibold">DOS Claw</strong>{" "}
                để đối chiếu số tiền chính xác tuyệt đối đến từng đồng VNĐ và cảnh báo vùng dữ liệu cá nhân cần che theo
                Nghị định 13/2023 — mọi gợi ý áp dụng chủ động, có Hoàn tác, không tự ghi đè.
              </li>
              <li>
                <strong className="font-semibold">
                  Bộ quét dữ liệu cá nhân &amp; tự động che ẩn 1 chạm cho bản tin cập nhật chiến dịch (100% cục bộ trên
                  trình duyệt):
                </strong>{" "}
                Tại mục bản tin cập nhật trong trang quản lý chiến dịch, công cụ quét bản nháp theo Nghị định 13/2023 và
                tự động che ẩn 1 chạm số điện thoại, số căn cước/CCCD/CMND, số tài khoản, email, mã bệnh nhân trong khi
                giữ nguyên các con số tiền VNĐ — thực thi{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> với{" "}
                <strong className="font-semibold">0 cuộc gọi mạng</strong> khi đang gõ hoặc bấm che ẩn.
              </li>
              <li>
                <strong className="font-semibold">Ngoại lệ tùy chọn — Trợ lý biên tập AI cho bản tin cập nhật:</strong>{" "}
                Hoàn toàn tắt mặc định và chỉ chạy khi chủ chiến dịch hoặc đồng tổ chức biên tập viên chủ động bấm; hệ
                thống lọc bỏ thông tin định danh cá nhân trước khi chuyển tới trợ lý AI{" "}
                <strong className="font-semibold">DOS Claw</strong> (hoặc{" "}
                <strong className="font-semibold">bộ hướng dẫn cục bộ tất định</strong>), chỉ đọc nội dung và các mốc
                của chiến dịch (tuyệt đối không đọc tài khoản ngân hàng hay số điện thoại cá nhân), không lưu trữ trong
                cơ sở dữ liệu/bộ nhớ tệp và không ghi nhật ký dữ liệu cá nhân — mọi gợi ý áp dụng chủ động, có Hoàn tác,
                không tự ghi đè.
              </li>
              <li>
                <strong className="font-semibold">
                  Bộ quét dữ liệu cá nhân &amp; tự động che ẩn 1 chạm cho báo cáo tổng kết tác động (100% cục bộ trên
                  trình duyệt):
                </strong>{" "}
                Tại mục báo cáo tổng kết tác động trong trang quản lý chiến dịch, công cụ quét bản nháp báo cáo tổng kết
                và tóm tắt tri ân theo Nghị định 13/2023, tự động che ẩn 1 chạm số điện thoại, số căn cước/CCCD/CMND, số
                tài khoản ngân hàng, email và mã bệnh nhân trong khi vẫn giữ nguyên các con số tiền VNĐ, ngày tháng và
                liên kết <strong className="font-semibold">@give.vn</strong> — thực thi{" "}
                <strong className="font-semibold">100% cục bộ trên trình duyệt</strong> với{" "}
                <strong className="font-semibold">0 cuộc gọi mạng</strong> khi đang gõ hoặc bấm che ẩn.
              </li>
              <li>
                <strong className="font-semibold">Ngoại lệ tùy chọn — Trợ lý AI báo cáo tổng kết tác động:</strong> Hoàn
                toàn tắt mặc định và chỉ chạy khi chủ chiến dịch hoặc đồng tổ chức biên tập viên chủ động bấm nút Trợ lý
                AI; hệ thống lọc bỏ toàn bộ thông tin định danh cá nhân trước khi chuyển tới trợ lý AI{" "}
                <strong className="font-semibold">DOS Claw</strong> (hoặc{" "}
                <strong className="font-semibold">bộ hướng dẫn cục bộ tất định</strong>), tuyệt đối không đọc tài khoản
                ngân hàng hay số điện thoại cá nhân, không lưu trữ bản nháp trong cơ sở dữ liệu/bộ nhớ tệp, không ghi
                nhật ký dữ liệu cá nhân và tuyệt đối không tự động đăng công khai — mọi gợi ý áp dụng chủ động 1 chạm,
                luôn có Hoàn tác và không tự ghi đè.
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2">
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
            4. Xác thực DOS.Me OAuth 2.1 &amp; thời hạn lưu giữ kiểm toán
          </h2>
          <div className="mt-4 space-y-4 text-fg">
            <h3 className="pt-2 text-h3">4.1. Xác thực an toàn qua DOS.Me OAuth 2.1</h3>
            <p>
              Give.vn không tự lưu trữ mật khẩu người dùng. Mọi phiên đăng nhập được thực hiện qua hệ thống định danh
              trung tâm <strong className="font-semibold">DOS.Me</strong> sử dụng chuẩn bảo mật{" "}
              <strong className="font-semibold">OAuth 2.1</strong> kèm cơ chế khóa xác thực chống đánh cắp mã đăng nhập,
              kết hợp đường truyền mã hóa HTTPS/TLS, cookie phiên bảo vệ{" "}
              <strong className="font-semibold">HttpOnly</strong> và cơ chế phân quyền cô lập từng bản ghi dữ liệu theo
              đúng chủ sở hữu ngay tại tầng cơ sở dữ liệu.
            </p>

            <h3 className="pt-2 text-h3">4.2. Thời hạn lưu giữ dữ liệu và hồ sơ kiểm toán</h3>
            <ul className="list-disc space-y-3 pl-6">
              <li>
                <strong className="font-semibold">Dữ liệu tài khoản cá nhân:</strong> Được lưu giữ trong thời gian bạn
                duy trì tài khoản trên Give.vn và sẽ được xóa hoặc ẩn danh hóa không thể khôi phục khi bạn gửi yêu cầu
                xóa hợp lệ.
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
            <div className="pt-2">
              <a href={dataRightsHref} className="inline-flex min-h-11 items-center link">
                Gửi yêu cầu quyền dữ liệu cá nhân tới {GIVE_CONTACT_EMAIL} →
              </a>
            </div>
          </div>
        </section>
      </article>

      <section aria-labelledby="bao-mat-lien-quan-heading" className="border-t border-border bg-surface">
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
    </>
  )
}
