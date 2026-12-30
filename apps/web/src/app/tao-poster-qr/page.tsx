import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, LockIcon, QrCodeIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"

import { PosterStudioClient } from "./PosterStudioClient"

const PAGE_TITLE = "Tạo Poster VietQR gây quỹ minh bạch chuẩn Nghị định 93/2021"
const PAGE_DESCRIPTION =
  "Studio tạo Poster VietQR chuẩn ngân hàng Việt Nam hoàn toàn trên trình duyệt (xử lý cục bộ theo Nghị định 13/2023): hỗ trợ 47 ngân hàng tại Việt Nam, không giữ tiền, nhắc tham khảo mốc 90 ngày Khoản 2 Điều 8 Nghị định 93/2021 cho tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố, xuất ảnh PNG 1080px, SVG sắc nét, in A4 và bộ bài đăng Facebook/Zalo miễn phí."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/tao-poster-qr" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/tao-poster-qr",
    images: [
      {
        url: "/tao-poster-qr/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Tạo Poster VietQR Minh Bạch · 47 ngân hàng tại Việt Nam · 100% cục bộ trên trình duyệt · Chuẩn Nghị định 93/2021",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/tao-poster-qr/opengraph-image"],
  },
}

const POSTER_TRUST_PILLARS: readonly {
  readonly id: string
  readonly icon: ReactNode
  readonly badge: string
  readonly title: string
  readonly summary: string
  readonly detailLabel: string
  readonly detail: string
  readonly href: string
  readonly linkLabel: string
}[] = [
  {
    id: "zero-custody",
    icon: <BankIcon width={24} height={24} />,
    badge: "Không giữ tiền",
    title: "Tiền chuyển thẳng tài khoản nhận",
    summary: "Give.vn không thu hộ và không giữ tiền.",
    detailLabel: "Chi tiết nguyên tắc không giữ tiền của Give.vn",
    detail:
      "Mã VietQR trỏ trực tiếp tới số tài khoản ngân hàng do người gây quỹ khai báo. Give.vn không thu hộ, không giữ tiền và gắn sẵn lưu ý đối chiếu sao kê độc lập trên mọi poster.",
    href: "/tao-chien-dich",
    linkLabel: "Mở chiến dịch có sao kê trên Give →",
  },
  {
    id: "decree-93-standard",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Nghị định 93/2021",
    title: "Nhắc mốc 90 ngày & chuẩn sao kê",
    summary: "Tự rà soát hạn tiếp nhận theo loại vận động và chuẩn hóa nội dung chuyển khoản.",
    detailLabel: "Chi tiết kiểm tra theo Nghị định 93/2021",
    detail:
      "Tự động nhắc tham khảo mốc 90 ngày kể từ ngày phát động (Khoản 2 Điều 8 NĐ 93/2021 đối với cơ quan, tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố — trừ cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên; cá nhân thực hiện riêng theo Điều 17 & Mẫu số 01; hỗ trợ bệnh hiểm nghèo hay mục đích khác vẫn theo quy định và thời hạn cam kết), nhắc tách tài khoản riêng (Điều 17) và chuẩn hóa nội dung chuyển khoản không dấu ≤ 25 ký tự.",
    href: "/nghi-dinh-93",
    linkLabel: "Rà soát Nghị định 93/2021 →",
  },
  {
    id: "decree-13-browser-local",
    icon: <LockIcon width={24} height={24} />,
    badge: "Nghị định 13/2023",
    title: "Xử lý 100% cục bộ trình duyệt",
    summary: "Không gửi máy chủ và tự xóa sạch khi đóng trang.",
    detailLabel: "Chi tiết xử lý cục bộ theo Nghị định 13/2023",
    detail:
      "Toàn bộ số tài khoản, tên chủ tài khoản, mã QR và tệp ảnh PNG/SVG được kết xuất hoàn toàn trong bộ nhớ tạm trên thiết bị của bạn, không truyền qua mạng hay lưu lại khi đóng trang.",
    href: "/kiem-tra-sao-ke",
    linkLabel: "Kiểm tra sao kê cục bộ →",
  },
]

const POSTER_STUDIO_FAQS: readonly { readonly id: string; readonly question: string; readonly answer: string }[] = [
  {
    id: "vietqr-bank-compatibility",
    question: "Mã VietQR tạo từ công cụ này có quét được trên tất cả app ngân hàng Việt Nam không?",
    answer:
      "Có. Studio tạo Mã VietQR chuẩn ngân hàng Việt Nam, hỗ trợ 47 ngân hàng tại Việt Nam để quét trực tiếp trên hầu hết ứng dụng ngân hàng. Bạn vẫn nên mở app ngân hàng quét thử trước khi phát hành poster.",
  },
  {
    id: "zero-custody-and-privacy",
    question: "Give.vn có thu hộ, giữ tiền hay lưu lại số tài khoản của tôi không?",
    answer:
      "Không. Give.vn theo nguyên tắc không giữ tiền và công cụ này chạy 100% cục bộ trong bộ nhớ tạm trên trình duyệt theo Nghị định 13/2023/NĐ-CP. Thông tin bạn nhập không được gửi lên máy chủ và không lưu lại trên trình duyệt sau khi đóng trang hoặc bấm Xóa trắng.",
  },
  {
    id: "decree-93-and-demo-watermark",
    question: "Vì sao poster hiển thị dấu 'MẪU MINH HỌA — KHÔNG CHUYỂN TIỀN' hoặc cảnh báo quá 90 ngày?",
    answer:
      "4 mẫu khởi động nhanh sử dụng số tài khoản giả định để bạn xem thử bố cục an toàn nên poster tự đóng dấu cảnh báo không chuyển tiền cho tới khi bạn nhập số tài khoản thật. Riêng lưu ý quá 90 ngày chỉ mang tính tham khảo (không kết luận vi phạm hay chặn tải poster) theo Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP: cơ quan, tổ chức thuộc Điều 6 vận động khắc phục thiên tai, dịch bệnh, sự cố tiếp nhận tối đa 90 ngày kể từ ngày phát động cuộc vận động, trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp hoặc có quyết định kéo dài của Ban Vận động cấp tỉnh trở lên khi cần thiết (đơn vị không tự gia hạn; dừng nhận và đóng tài khoản theo Điểm a Khoản 1 Điều 9). Cá nhân vận động thực hiện nghĩa vụ thông báo và dừng tiếp nhận riêng theo Điều 17 & Mẫu số 01 Phụ lục; các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo (Điều 22–24) hay thiện nguyện giáo dục, cộng đồng ngoài phạm vi Khoản 2 Điều 8 vẫn cần tuân thủ quy định liên quan và thời hạn đã cam kết.",
  },
  {
    id: "static-vs-dynamic-vietqr",
    question: "Nên tạo VietQR tĩnh (không cố định số tiền) hay VietQR động (điền sẵn số tiền)?",
    answer:
      "VietQR tĩnh (để trống ô Số tiền gợi ý) phù hợp với hầu hết chiến dịch cứu trợ hoặc cộng đồng để mỗi người tùy tâm nhập số tiền. VietQR động (chọn 100.000 ₫, 200.000 ₫, 500.000 ₫ hoặc mức cụ thể) phù hợp khi kêu gọi theo từng suất học bổng, phần quà hay suất cơm.",
  },
  {
    id: "ascii-transfer-note",
    question: "Vì sao nội dung chuyển khoản tự động bỏ dấu tiếng Việt và rút gọn còn tối đa 25 ký tự?",
    answer:
      "Một số ứng dụng ngân hàng sẽ từ chối hoặc cắt lỗi nếu trường nội dung trong mã VietQR chứa ký tự tiếng Việt có dấu hoặc quá dài. Chuẩn hóa thành chữ không dấu tối đa 25 ký tự giúp mọi app ngân hàng đọc ổn định và giúp bạn đối chiếu sao kê chính xác hơn.",
  },
  {
    id: "format-and-file-type",
    question: "Nên chọn khổ 4:5, 9:16 hay 1:1 và khi nào dùng PNG, SVG hoặc In A4?",
    answer:
      "Khổ 4:5 Feed tối ưu cho bài đăng Facebook và nhóm Zalo; khổ 9:16 Story tối ưu cho Facebook Story, Zalo Khoảnh khắc và Reels; khổ 1:1 Vuông gọn cho ảnh gửi nhóm. Hãy tải ảnh PNG 1080px để đăng mạng xã hội, tải SVG sắc nét khi gửi nhà in băng rôn/tờ rơi, hoặc bấm In Poster A4 để in trực tiếp tại văn phòng.",
  },
]

/**
 * Browser-Local Transparent VietQR Poster Studio (`/tao-poster-qr`, DOS/Give#586).
 *
 * Strict invariants:
 * - Zero DB queries, zero network calls, 100% browser-local RAM state per Decree 13/2023.
 * - Single `container-page`, semantic Give tokens only, zero nested `.card .card`,
 *   max 1 `.btn-primary` per top-level section, sequential headings, FAQPage JSON-LD.
 */
export default function VietQrPosterStudioPage() {
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/tao-poster-qr",
    name: PAGE_TITLE,
    alternateName: "Studio tạo Poster VietQR minh bạch Give.vn",
    description: PAGE_DESCRIPTION,
    applicationCategory: "DesignApplication",
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Tạo Poster VietQR minh bạch", path: "/tao-poster-qr" },
  ])
  const faqJsonLd = buildFaqPageJsonLd(POSTER_STUDIO_FAQS)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero (hidden in print so A4 printout contains only the clean poster) */}
      <section className="border-b border-border print:hidden">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0">
            <Badge tone="brand" size="md" wrap icon={<QrCodeIcon width={14} height={14} />}>
              Mã VietQR chuẩn ngân hàng Việt Nam · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-3 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-3 flex items-start gap-2 sm:mt-4">
              <p className="max-w-[68ch] text-muted">
                Tạo poster VietQR hỗ trợ 47 ngân hàng tại Việt Nam, tải ảnh PNG/SVG sắc nét và bộ bài đăng Facebook/Zalo
                miễn phí.
              </p>
              <InfoTip
                id="poster-hero-scope-info"
                label="Chi tiết xử lý cục bộ và chuẩn Nghị định 93/2021 của công cụ tạo Poster VietQR"
                className="mt-0.5 shrink-0"
              >
                Chạy 100% trên trình duyệt theo Nghị định 13/2023, không thu hộ hay giữ tiền và tự nhắc tham khảo mốc 90
                ngày cho tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố theo Nghị định 93/2021.
              </InfoTip>
            </div>

            <div className="mt-4 sm:mt-6">
              <ButtonLink href="#studio-poster-qr" size="lg" className="max-sm:w-full">
                Tạo Poster VietQR ngay
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive Poster Studio workspace */}
      <section
        id="studio-poster-qr"
        aria-labelledby="poster-studio-heading"
        className="container-page scroll-mt-24 pt-8 sm:pt-12 lg:pt-16 print:pt-0"
      >
        <div className="flex items-center gap-2 print:hidden">
          <h2 id="poster-studio-heading" className="text-h2 text-balance">
            Studio tạo Poster VietQR
          </h2>
          <InfoTip
            id="poster-studio-intro-info"
            label="Cách hoạt động của Studio tạo Poster VietQR"
            variant="help"
            className="shrink-0"
          >
            Chọn nhanh kịch bản mẫu hoặc nhập số tài khoản riêng của chiến dịch. Bản xem trước poster, ảnh PNG 1080px,
            tệp SVG sắc nét và bài đăng Facebook/Zalo đều cập nhật tức thì trên thiết bị của bạn.
          </InfoTip>
        </div>

        <div className="mt-4 sm:mt-6 print:mt-0">
          <PosterStudioClient />
        </div>
      </section>

      {/* 3 Trust Pillars */}
      <section
        id="nguyen-tac-minh-bach-poster"
        aria-labelledby="poster-pillars-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="poster-pillars-heading" className="text-h2">
          3 nguyên tắc an toàn &amp; minh bạch
        </h2>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {POSTER_TRUST_PILLARS.map((pillar) => (
            <li key={pillar.id} className="min-w-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
                  {pillar.icon}
                </span>
                <Badge tone="neutral">{pillar.badge}</Badge>
              </div>
              <div className="mt-4 flex items-center gap-1.5">
                <h3 className="text-h3 text-fg">{pillar.title}</h3>
                <InfoTip id={`poster-pillar-${pillar.id}-info`} label={pillar.detailLabel} className="shrink-0">
                  {pillar.detail}
                </InfoTip>
              </div>
              <p className="mt-2 text-sm text-muted">{pillar.summary}</p>
              <Link href={pillar.href} className="mt-3 inline-flex min-h-11 items-center text-sm link">
                {pillar.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ Accordion with forceMount and FAQPage JSON-LD */}
      <section
        id="hoi-dap-poster-vietqr"
        aria-labelledby="poster-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="poster-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về mã VietQR, nguyên tắc không giữ tiền và chuẩn Nghị định 93/2021.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {POSTER_STUDIO_FAQS.map((item) => (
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

      {/* Bottom contextual cross-links strip */}
      <section
        aria-labelledby="poster-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="poster-next-steps-heading" className="text-h2">
            Muốn công khai sao kê đối chiếu tự động cho chiến dịch?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Mở trang chiến dịch 0% phí trên Give.vn để xác minh tài khoản và công khai sao kê minh bạch lâu dài.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch miễn phí ngay
            </ButtonLink>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra sao kê ngân hàng
            </Link>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Tự rà soát Nghị định 93/2021
            </Link>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
              Lập dự toán chiến dịch
            </Link>
            <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
              Hỏi Trợ lý Give
            </Link>
            <Link
              href="/huong-dan/tao-poster-vietqr"
              data-guide-deep-link="tao-poster-vietqr"
              className="inline-flex min-h-11 items-center justify-center link print:hidden"
            >
              Hướng dẫn tạo poster &amp; mã VietQR an toàn →
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
