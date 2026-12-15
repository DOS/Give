import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { PartnerFaqAccordion, type PartnerFaqItem } from "@/components/partners/PartnerFaqAccordion"
import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { HeartIcon, MessageIcon, ShieldIcon, SparkIcon, UsersIcon } from "@/components/ui/icons"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

const PAGE_TITLE = "Liên hệ & Hỗ trợ"
const PAGE_DESCRIPTION =
  "Kênh liên hệ chính thức của Give.vn qua email hi@give.vn: hỗ trợ người ủng hộ, tư vấn tổ chức mở chiến dịch 0% phí, hợp tác tài trợ đối ứng CSR doanh nghiệp, báo chí truyền thông và tiếp nhận báo cáo vi phạm khẩn cấp."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/lien-he" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/lien-he",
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

const SUPPORT_EMAIL_HREF = `${GIVE_CONTACT_HREF}?subject=${encodeURIComponent("[HỖ TRỢ NGƯỜI ỦNG HỘ] Tra cứu giao dịch trên Give.vn")}`
const PRESS_EMAIL_HREF = `${GIVE_CONTACT_HREF}?subject=${encodeURIComponent("[BÁO CHÍ & TRUYỀN THÔNG] Liên hệ Give.vn")}`
const ABUSE_REPORT_HREF = `${GIVE_CONTACT_HREF}?subject=${encodeURIComponent("[BÁO CÁO VI PHẠM] Báo cáo dấu hiệu gian lận trên Give.vn")}`

export const CONTACT_FAQS: readonly PartnerFaqItem[] = [
  {
    id: "contact-official-email",
    question: "Địa chỉ liên hệ chính thức duy nhất của Give.vn là gì và thời gian phản hồi bao lâu?",
    answer: `Kênh email chính thức của đội ngũ Give.vn là ${GIVE_CONTACT_EMAIL}. Yêu cầu hỗ trợ thông thường và hợp tác đối tác được phản hồi trong vòng 1–2 ngày làm việc; các báo cáo có tiêu đề [BÁO CÁO VI PHẠM] được ưu tiên kiểm tra sớm nhất trong ngày.`,
  },
  {
    id: "contact-missing-ref-code",
    question: "Tôi lỡ chuyển khoản ủng hộ nhưng quên ghi mã đối chiếu GV… thì cần gửi gì?",
    answer: `Tiền của bạn vẫn đi thẳng vào tài khoản ngân hàng của chiến dịch và vẫn xuất hiện trên sao kê công khai. Bạn có thể gửi email tới ${GIVE_CONTACT_EMAIL} kèm đường dẫn chiến dịch, thời gian chuyển khoản, số tiền và ảnh biên lai (đã che thông tin riêng tư không cần thiết) để đội ngũ hướng dẫn đối chiếu cùng ban tổ chức.`,
  },
  {
    id: "contact-abuse-report",
    question: "Give.vn xử lý như thế nào khi tôi gửi báo cáo dấu hiệu gian lận?",
    answer:
      "Mọi báo cáo gửi với tiêu đề [BÁO CÁO VI PHẠM] đều được bảo mật danh tính người phản ánh. Đội ngũ Give.vn đối chiếu sao kê ngân hàng, chứng từ giải ngân và thông tin xác minh pháp nhân; nếu có căn cứ vi phạm hoặc rủi ro cho cộng đồng, Give có quyền tạm dừng hiển thị chiến dịch ngay để bảo vệ người ủng hộ.",
  },
  {
    id: "contact-data-privacy",
    question: "Làm sao gửi yêu cầu chỉnh sửa hoặc xóa dữ liệu cá nhân theo Nghị định 13/2023?",
    answer: `Bạn gửi email tới ${GIVE_CONTACT_EMAIL} với tiêu đề [DỮ LIỆU CÁ NHÂN] nêu rõ yêu cầu thực hiện quyền chủ thể dữ liệu theo Điều 9 Nghị định 13/2023/NĐ-CP. Give.vn sẽ xác nhận và xử lý yêu cầu hợp lệ trong vòng 72 giờ làm việc.`,
  },
] as const

/**
 * Canonical Vietnamese Contact & Support Hub (`/lien-he`, DOS/Give#544).
 *
 * Strictly adheres to DESIGN.md:
 * - Single `container-page`, vertical rhythm 64px phone / 96px desktop.
 * - Uses `GIVE_CONTACT_EMAIL` / `GIVE_CONTACT_HREF` from `@/lib/contact` everywhere.
 * - Semantic tokens only, zero raw palette classes, zero nested bordered cards.
 * - Max 1 primary CTA per visual region, `min-h-11` interactive targets, sequential headings.
 * - `FAQPage` JSON-LD serialized via `safeJsonLd`.
 */
export default function ContactPage() {
  const faqJsonLd = buildFaqPageJsonLd(CONTACT_FAQS)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<MessageIcon width={14} height={14} />}>
              Liên hệ chính thức · Give.vn
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">
              Liên hệ &amp; Hỗ trợ đội ngũ Give
            </h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Cần hỗ trợ tra cứu giao dịch ủng hộ, tư vấn mở chiến dịch 0% phí nền tảng, kết nối tài trợ đối ứng CSR 1:1
              hoặc báo cáo dấu hiệu vi phạm? Chọn đúng kênh bên dưới hoặc gửi trực tiếp tới{" "}
              <strong className="font-semibold text-fg">{GIVE_CONTACT_EMAIL}</strong>.
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <a href={GIVE_CONTACT_HREF} className="btn-primary min-h-13 px-6 max-sm:w-full">
                Gửi email tới {GIVE_CONTACT_EMAIL}
              </a>
              <a href="#bao-cao-vi-pham" className="inline-flex min-h-11 items-center justify-center link">
                Báo cáo dấu hiệu gian lận khẩn cấp
              </a>
              <a href="#dang-ky-nhanh" className="inline-flex min-h-11 items-center justify-center link">
                Gửi đăng ký đối tác trực tuyến
              </a>
            </div>
          </div>
        </div>
      </section>

      <section
        id="kenh-lien-he"
        aria-labelledby="kenh-lien-he-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="kenh-lien-he-heading" className="text-h2">
          Các kênh hỗ trợ và hợp tác
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mọi trao đổi chính thức của Give.vn được tiếp nhận tập trung qua địa chỉ{" "}
          <strong className="font-semibold text-fg">{GIVE_CONTACT_EMAIL}</strong> và các biểu mẫu chuyên biệt để bảo đảm
          phản hồi nhanh, không thất lạc thông tin.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-2">
          <ChannelPanel
            icon={<HeartIcon width={24} height={24} />}
            title="Hỗ trợ người ủng hộ"
            description="Giải đáp về mã VietQR, trường hợp quên ghi mã đối chiếu GV…, chế độ ủng hộ ẩn danh hoặc cách tự kiểm tra sao kê chiến dịch."
            action={
              <a href={SUPPORT_EMAIL_HREF} className="inline-flex min-h-11 items-center link">
                Gửi yêu cầu hỗ trợ người ủng hộ →
              </a>
            }
          />

          <ChannelPanel
            icon={<UsersIcon width={24} height={24} />}
            title="Tư vấn Tổ chức & CLB mở chiến dịch"
            description="Đồng hành xác minh pháp nhân/người đại diện, thiết lập tài khoản nhận tiền riêng, nhập sao kê 9 ngân hàng và lập Hồ sơ Nghị định 93/2021."
            action={
              <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center link">
                Xem trang dành cho Tổ chức &amp; Nhà vận động →
              </Link>
            }
          />

          <ChannelPanel
            icon={<SparkIcon width={24} height={24} />}
            title="Hợp tác tài trợ đối ứng CSR doanh nghiệp"
            description="Thiết kế chiến dịch tài trợ đối ứng 1:1 không qua trung gian giữ tiền, theo dõi tiến độ sao kê trực tiếp và xuất chứng từ CSV/PDF cho kiểm toán ESG."
            action={
              <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center link">
                Xem giải pháp CSR 1:1 cho Doanh nghiệp →
              </Link>
            }
          />

          <ChannelPanel
            icon={<MessageIcon width={24} height={24} />}
            title="Báo chí, Truyền thông & Đối tác công nghệ"
            description="Liên hệ phỏng vấn, trích dẫn số liệu minh bạch công khai, hợp tác truyền thông cộng đồng hoặc trao đổi kỹ thuật với DOS Labs Vietnam."
            action={
              <a href={PRESS_EMAIL_HREF} className="inline-flex min-h-11 items-center link">
                Gửi liên hệ báo chí &amp; truyền thông →
              </a>
            }
          />
        </ul>
      </section>

      <section
        id="bao-cao-vi-pham"
        aria-labelledby="bao-cao-vi-pham-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="bao-cao-vi-pham-heading" className="text-h2">
          Kênh báo cáo dấu hiệu gian lận &amp; vi phạm khẩn cấp
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Nếu bạn phát hiện chiến dịch có dấu hiệu giả mạo danh tính, chỉnh sửa sao kê, sử dụng sai mục đích gây quỹ
          hoặc xâm phạm quyền lợi người ủng hộ, hãy báo ngay cho đội ngũ Give.vn.
        </p>

        <Callout tone="danger" title="Ưu tiên xử lý với tiêu đề [BÁO CÁO VI PHẠM]" className="mt-6 max-w-[68ch]">
          <p className="text-sm text-fg">
            Gửi email tới <strong className="font-semibold">{GIVE_CONTACT_EMAIL}</strong> với tiêu đề bắt đầu bằng{" "}
            <strong className="font-semibold">[BÁO CÁO VI PHẠM]</strong> và kèm tối đa các thông tin sau để đội ngũ kiểm
            tra ngay:
          </p>
          <ul className="list-disc space-y-2 pl-6 text-sm text-fg">
            <li>Đường dẫn (link) đầy đủ của chiến dịch hoặc trang hồ sơ người tổ chức bị phản ánh.</li>
            <li>Mô tả cụ thể dấu hiệu gian lận hoặc nội dung vi phạm mà bạn phát hiện.</li>
            <li>
              Bằng chứng đi kèm (ảnh chụp màn hình, sao kê đối chứng, thông báo từ cơ quan/tổ chức liên quan nếu có).
            </li>
          </ul>
          <p className="text-sm text-muted">
            Danh tính và thông tin liên hệ của người báo cáo được Give.vn bảo mật theo{" "}
            <Link href="/bao-mat" className="link">
              Chính sách bảo mật
            </Link>
            .
          </p>
          <div className="pt-1">
            <a href={ABUSE_REPORT_HREF} className="inline-flex min-h-11 items-center link">
              Soạn email [BÁO CÁO VI PHẠM] tới {GIVE_CONTACT_EMAIL} →
            </a>
          </div>
        </Callout>
      </section>

      <section
        id="dang-ky-nhanh"
        aria-labelledby="dang-ky-nhanh-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="dang-ky-nhanh-heading" className="text-h2">
          Gửi đăng ký đồng hành trực tuyến ngay
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Chọn đúng biểu mẫu theo vai trò để đội ngũ Give.vn tiếp nhận đầy đủ thông tin và chủ động liên hệ lại trong
          vòng 2 ngày làm việc.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="min-w-0 rounded-md bg-surface p-6">
            <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
              <ShieldIcon width={24} height={24} />
            </span>
            <h3 className="mt-4 text-h3">Tổ chức thiện nguyện, CLB &amp; Nhà vận động</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Đăng ký gói đồng hành xác minh 0% phí nền tảng, hướng dẫn tách bạch tài khoản nhận tiền và thiết lập mẫu
              nhập sao kê tự động.
            </p>
            <div className="mt-4">
              <Link href="/don-vi-to-chuc#dang-ky" className="inline-flex min-h-11 items-center link">
                Mở biểu mẫu đăng ký cho Tổ chức →
              </Link>
            </div>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-6">
            <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
              <SparkIcon width={24} height={24} />
            </span>
            <h3 className="mt-4 text-h3">Doanh nghiệp &amp; Quỹ CSR</h3>
            <p className="mt-2 max-w-[68ch] text-muted">
              Đăng ký chương trình thí điểm tài trợ đối ứng 1:1 cùng các chiến dịch đã xác minh trên Give.vn, triển khai
              trong 5–7 ngày làm việc.
            </p>
            <div className="mt-4">
              <Link href="/doanh-nghiep#dang-ky" className="inline-flex min-h-11 items-center link">
                Mở biểu mẫu đăng ký CSR 1:1 →
              </Link>
            </div>
          </div>
        </div>
      </section>

      <PartnerFaqAccordion
        id="hoi-dap-lien-he"
        heading="Câu hỏi thường gặp về liên hệ & hỗ trợ"
        description="Thông tin nhanh về kênh liên hệ chính thức, xử lý sự cố chuyển khoản, báo cáo vi phạm và quyền dữ liệu cá nhân."
        items={CONTACT_FAQS}
        className="container-page pt-16 lg:pt-24"
      />

      <section aria-labelledby="lien-he-lien-quan-heading" className="mt-16 border-t border-border bg-surface lg:mt-24">
        <div className="container-page py-12 lg:py-16">
          <h2 id="lien-he-lien-quan-heading" className="text-h3">
            Tìm hiểu thêm về Give.vn
          </h2>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/gioi-thieu" className="inline-flex min-h-11 items-center link">
              Giới thiệu Give.vn →
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center link">
              Cam kết minh bạch &amp; sổ cái →
            </Link>
            <Link href="/dieu-khoan" className="inline-flex min-h-11 items-center link">
              Điều khoản sử dụng →
            </Link>
            <Link href="/bao-mat" className="inline-flex min-h-11 items-center link">
              Chính sách bảo mật →
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}

function ChannelPanel({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action: ReactNode
}) {
  return (
    <li className="min-w-0 rounded-md bg-surface p-6">
      <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
        {icon}
      </span>
      <h3 className="mt-4 text-h3">{title}</h3>
      <p className="mt-2 max-w-[68ch] text-muted">{description}</p>
      <div className="mt-3">{action}</div>
    </li>
  )
}
