import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, LockIcon, QrCodeIcon } from "@/components/ui/icons"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

import { PosterStudioClient } from "./PosterStudioClient"

const PAGE_TITLE = "Tạo Poster VietQR gây quỹ minh bạch chuẩn Nghị định 93/2021"
const PAGE_DESCRIPTION =
  "Studio tạo Poster VietQR chuẩn EMVCo / NAPAS247 hoàn toàn trên trình duyệt (100% RAM theo Nghị định 13/2023): không giữ tiền, kiểm tra hạn 90 ngày Nghị định 93/2021, xuất ảnh PNG 1080px, SVG sắc nét, in A4 và bộ bài đăng Facebook/Zalo miễn phí."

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
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
  },
}

const POSTER_TRUST_PILLARS: readonly {
  readonly id: string
  readonly icon: ReactNode
  readonly badge: string
  readonly title: string
  readonly description: string
  readonly href: string
  readonly linkLabel: string
}[] = [
  {
    id: "zero-custody",
    icon: <BankIcon width={24} height={24} />,
    badge: "Không giữ tiền · Zero-Custody",
    title: "Tiền chuyển thẳng vào tài khoản chiến dịch, không qua trung gian",
    description:
      "Mã VietQR trỏ trực tiếp tới số tài khoản ngân hàng do người gây quỹ khai báo. Give.vn không thu hộ, không giữ tiền và gắn rõ lưu ý đối chiếu sao kê độc lập trên mọi poster.",
    href: "/tao-chien-dich",
    linkLabel: "Mở chiến dịch có xác minh sao kê trên Give →",
  },
  {
    id: "decree-93-standard",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Chuẩn Nghị định 93/2021",
    title: "Nhắc hạn 90 ngày, tài khoản riêng và nội dung chuyển khoản chuẩn",
    description:
      "Tự động cảnh báo nếu thời hạn tiếp nhận vượt quá 90 ngày (Điều 7), nhắc tách tài khoản ngân hàng riêng (Điều 17) và chuẩn hóa nội dung chuyển khoản ASCII ≤ 25 ký tự để lọc sao kê nhanh.",
    href: "/nghi-dinh-93",
    linkLabel: "Rà soát đầy đủ Nghị định 93/2021 →",
  },
  {
    id: "decree-13-browser-local",
    icon: <LockIcon width={24} height={24} />,
    badge: "Nghị định 13/2023 · 100% cục bộ",
    title: "Xử lý hoàn toàn trong bộ nhớ tạm trình duyệt, không gửi máy chủ",
    description:
      "Toàn bộ số tài khoản, tên chủ tài khoản, mã QR và tệp ảnh PNG/SVG được kết xuất ngay trên máy của bạn mà không truyền qua mạng hay lưu lại khi đóng trang.",
    href: "/kiem-tra-sao-ke",
    linkLabel: "Dùng công cụ kiểm tra sao kê cục bộ →",
  },
]

const POSTER_STUDIO_FAQS: readonly { readonly id: string; readonly question: string; readonly answer: string }[] = [
  {
    id: "vietqr-bank-compatibility",
    question: "Mã VietQR tạo từ công cụ này có quét được trên tất cả app ngân hàng Việt Nam không?",
    answer:
      "Có. Studio mã hóa chuỗi EMVCo / NAPAS247 (dịch vụ chuyển khoản tài khoản QRIBFTTA, mã tiền tệ 704 VNĐ, mã kiểm tra CRC-16/CCITT-FALSE) cho toàn bộ 47 ngân hàng thuộc hệ thống NAPAS. Bạn vẫn nên mở app ngân hàng quét thử trước khi phát hành poster.",
  },
  {
    id: "zero-custody-and-privacy",
    question: "Give.vn có thu hộ, giữ tiền hay lưu lại số tài khoản của tôi không?",
    answer:
      "Không. Give.vn theo nguyên tắc không giữ tiền (zero-custody) và công cụ này chạy 100% cục bộ trong bộ nhớ tạm (RAM) trên trình duyệt theo Nghị định 13/2023/NĐ-CP. Thông tin bạn nhập không được gửi lên máy chủ và không lưu lại trên trình duyệt sau khi đóng trang hoặc bấm Xóa sạch thông tin.",
  },
  {
    id: "decree-93-and-demo-watermark",
    question: "Vì sao poster hiển thị dấu 'MẪU MINH HỌA — KHÔNG CHUYỂN TIỀN' hoặc cảnh báo quá 90 ngày?",
    answer:
      "4 mẫu khởi động nhanh sử dụng số tài khoản giả định để bạn xem thử bố cục an toàn nên poster tự đóng dấu cảnh báo không chuyển tiền cho tới khi bạn nhập số tài khoản thật. Đồng thời, theo Điều 7 Nghị định 93/2021/NĐ-CP, thời gian tiếp nhận đóng góp không quá 90 ngày nên công cụ sẽ nhắc ngay nếu ngày hết hạn vượt mốc này.",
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
      "Một số ứng dụng ngân hàng sẽ từ chối hoặc cắt lỗi nếu trường nội dung trong mã VietQR chứa ký tự tiếng Việt có dấu hoặc quá dài. Chuẩn hóa về ASCII không dấu tối đa 25 ký tự giúp mọi app ngân hàng đọc ổn định và giúp bạn đối chiếu sao kê chính xác hơn.",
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
  const faqJsonLd = buildFaqPageJsonLd(POSTER_STUDIO_FAQS)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero (hidden in print so A4 printout contains only the clean poster) */}
      <section className="border-b border-border print:hidden">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<QrCodeIcon width={14} height={14} />}>
              VietQR EMVCo · 100% cục bộ trình duyệt
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{PAGE_TITLE}</h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Tạo poster kêu gọi quyên góp gắn mã VietQR chuẩn 47 ngân hàng NAPAS247, dải thông tin minh bạch theo Nghị
              định 93/2021 và bộ bài đăng Facebook/Zalo đồng bộ. Mọi thao tác diễn ra hoàn toàn trong bộ nhớ tạm trình
              duyệt theo Nghị định 13/2023 — không cần đăng nhập, không thu hộ, miễn phí 100%.
            </p>

            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
              <ButtonLink href="#studio-poster-qr" size="lg" className="max-sm:w-full">
                Tạo Poster VietQR ngay
              </ButtonLink>
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
                Kiểm tra sao kê ngân hàng
              </Link>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
                Tự rà soát Nghị định 93/2021
              </Link>
              <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center justify-center link">
                Mở chiến dịch minh bạch trên Give
              </Link>
              <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
                Hỏi Trợ lý AI DOS Claw
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive Poster Studio workspace */}
      <section
        id="studio-poster-qr"
        aria-labelledby="poster-studio-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:pt-0"
      >
        <div className="print:hidden">
          <h2 id="poster-studio-heading" className="text-h2">
            Studio tạo Poster VietQR minh bạch
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Chọn nhanh một kịch bản mẫu hoặc nhập số tài khoản riêng của chiến dịch — bản xem trước poster, file ảnh PNG
            1080px, SVG vector và bài đăng Facebook/Zalo sẽ cập nhật tức thì trên thiết bị của bạn.
          </p>
        </div>

        <div className="mt-6 print:mt-0">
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
          3 nguyên tắc an toàn &amp; minh bạch của Studio Poster VietQR
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Thiết kế dành riêng cho người gây quỹ cộng đồng tại Việt Nam: đúng chuẩn chuyển khoản ngân hàng, rõ trách
          nhiệm minh bạch và tôn trọng tối đa quyền riêng tư dữ liệu.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {POSTER_TRUST_PILLARS.map((pillar) => (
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
        id="hoi-dap-poster-vietqr"
        aria-labelledby="poster-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24 print:hidden"
      >
        <h2 id="poster-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp về tạo Poster VietQR minh bạch
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp về chuẩn mã VietQR 47 ngân hàng, nguyên tắc không giữ tiền, bảo mật dữ liệu theo Nghị định 13/2023 và
          quy định thời hạn 90 ngày theo Nghị định 93/2021.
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
            Tạo trang chiến dịch miễn phí 0% phí trên Give.vn để gắn tài khoản ngân hàng đã xác minh, công khai sao kê
            đầu vào – đầu ra và chia sẻ liên kết minh bạch lâu dài cùng cộng đồng.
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
              Hỏi Trợ lý AI DOS Claw
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
