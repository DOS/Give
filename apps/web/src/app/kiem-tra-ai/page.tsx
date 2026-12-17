import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { runPublicAiCheckAction } from "@/app/actions/ai-checker"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, ImageIcon, LedgerIcon, LockIcon, ShareIcon, ShieldIcon, UsersIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"

import { AiCheckerClient } from "./AiCheckerClient"
import { AI_CHECKER_FAQS, type AiCheckerFaqItem } from "./checker-shared"

const PAGE_TITLE = "Kiểm tra độ tin cậy & quét ảnh kêu gọi thiện nguyện bằng AI & DOSafe"
const PAGE_DESCRIPTION =
  "Công cụ cộng đồng miễn phí quét ảnh chụp bài kêu gọi Facebook/Zalo, biên nhận chuyển khoản (AI Vision) và sàng lọc 4 lớp rủi ro thiện nguyện qua DOSafe (SĐT & 47 ngân hàng NAPAS) theo Nghị định 93/2021. Ảnh chỉ xử lý tạm thời, không lưu trữ theo Nghị định 13/2023, kèm thẻ kết quả ẩn danh chia sẻ nhanh lên Zalo và Facebook."

export const maxDuration = 90

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/kiem-tra-ai" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/kiem-tra-ai",
  },
}

const FOUR_LAYER_PILLARS: readonly {
  id: string
  icon: ReactNode
  badge: string
  title: string
  description: string
}[] = [
  {
    id: "phone-layer",
    icon: <ShieldIcon width={24} height={24} />,
    badge: "Lớp 1 · SĐT",
    title: "Kiểm tra số điện thoại liên hệ",
    description:
      "Nhận diện định dạng số Việt Nam, phát hiện số giả lặp bất thường và đối chiếu tín hiệu cảnh báo lừa đảo từ hệ sinh thái DOSafe.",
  },
  {
    id: "bank-layer",
    icon: <BankIcon width={24} height={24} />,
    badge: "Lớp 2 · Tài khoản",
    title: "Đối chiếu tài khoản ngân hàng",
    description:
      "Kiểm tra cấu trúc số tài khoản theo 47 ngân hàng NAPAS, phát hiện lệch tên chủ tài khoản và tra cứu cảnh báo tài khoản rủi ro qua DOSafe.",
  },
  {
    id: "organizer-layer",
    icon: <UsersIcon width={24} height={24} />,
    badge: "Lớp 3 · Người gây quỹ",
    title: "Xác minh hồ sơ người tổ chức",
    description:
      "Đối chiếu trạng thái xác minh công khai, lịch sử cập nhật sao kê trên Give.vn và liên kết mạng xã hội đáng ngờ.",
  },
  {
    id: "content-layer",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Lớp 4 · Nội dung & NĐ 93",
    title: "Phân tích nội dung & Nghị định 93",
    description:
      "Phát hiện mẫu dụ chuyển thẳng ví/tài khoản cá nhân, ép chuyển khẩn cấp và liệt kê các điểm công khai còn thiếu theo Nghị định 93/2021/NĐ-CP.",
  },
]

const HERO_FEATURE_BADGES: readonly {
  id: string
  icon: ReactNode
  label: string
}[] = [
  {
    id: "ai-vision",
    icon: <ImageIcon width={16} height={16} />,
    label: "Quét ảnh bài kêu gọi & biên nhận (AI Vision)",
  },
  {
    id: "dosafe-lookup",
    icon: <ShieldIcon width={16} height={16} />,
    label: "Tra cứu DOSafe (SĐT & 47 ngân hàng)",
  },
  {
    id: "ephemeral-decree-13",
    icon: <LockIcon width={16} height={16} />,
    label: "Ảnh chỉ xử lý tạm thời, không lưu trữ (Nghị định 13)",
  },
  {
    id: "shareable-card",
    icon: <ShareIcon width={16} height={16} />,
    label: "Thẻ kết quả ẩn danh chia sẻ Zalo / Facebook",
  },
]

const IMAGE_PRIVACY_FAQ: AiCheckerFaqItem = {
  id: "decree-13-ephemeral-image",
  question: "Ảnh chụp bài kêu gọi hoặc biên nhận tải lên /kiem-tra-ai có bị lưu lại không?",
  answer:
    "Không. Ảnh chụp màn hình bài kêu gọi Facebook/Zalo hoặc biên nhận chuyển khoản bạn dán hoặc tải lên /kiem-tra-ai chỉ được máy chủ xử lý tạm thời trong phiên yêu cầu để AI trích xuất thông tin và đối chiếu DOSafe rồi hủy ngay — tuyệt đối không lưu vào cơ sở dữ liệu, tệp tin hay kho lưu trữ. Khi tạo thẻ kết quả kiểm tra để chia sẻ lên Zalo hoặc Facebook, hệ thống tự động che ẩn số điện thoại (09****678) và số tài khoản ngân hàng (****1234) theo Nghị định 13/2023/NĐ-CP.",
}

const PAGE_FAQS: readonly AiCheckerFaqItem[] = [...AI_CHECKER_FAQS, IMAGE_PRIVACY_FAQ]

/**
 * Public Community AI & DOSafe Trust Checker (`/kiem-tra-ai`, DOS/Give#555, DOS/Give#617).
 *
 * Strict invariants:
 * - Server Component wrapper injects `runPublicAiCheckAction` into `AiCheckerClient`
 *   so client bundles stay completely isolated from `src/server/*` and `src/lib/supabase.ts`
 *   (`client-boundary.test.ts`).
 * - Single `container-page`, Give semantic tokens only, zero nested `.card .card`,
 *   max 1 `.btn-primary` per visual section, sequential heading outline (`h1 -> h2 -> h3`).
 * - Canonical Vietnamese routes only (`/chien-dich`, `/nghi-dinh-93`, `/kiem-tra-sao-ke`,
 *   `/tro-ly`, `/minh-bach`, `/bao-mat`, `/lien-he#bao-cao-vi-pham`).
 */
export default function PublicAiCheckerPage() {
  const faqJsonLd = buildFaqPageJsonLd(PAGE_FAQS)

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero (strictly 1 .btn-primary) */}
      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />}>
              Give + DOSafe · Quét ảnh AI Vision &amp; Sàng lọc 4 lớp miễn phí
            </Badge>
            <h1 className="mt-4 max-w-[28ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-1.5 sm:mt-6">
              <p className="max-w-[68ch] text-muted">
                Quét ảnh bài kêu gọi hoặc tra cứu SĐT, tài khoản ngân hàng qua 4 lớp sàng lọc trước khi ủng hộ.
              </p>
              <InfoTip label="Giải thích cơ chế 4 lớp sàng lọc và quyền riêng tư Nghị định 13">
                Công cụ đối chiếu SĐT, 47 ngân hàng NAPAS qua DOSafe, hồ sơ người tổ chức và nội dung theo Nghị định
                93/2021. Ảnh chỉ được xử lý tạm thời để phân tích, không lưu trữ theo Nghị định 13/2023 và cho phép tạo
                thẻ kết quả ẩn danh chia sẻ nhanh lên Zalo, Facebook.
              </InfoTip>
            </div>

            <ul
              aria-label="Tính năng nổi bật của công cụ kiểm tra AI và DOSafe"
              data-ai-checker-highlights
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
              <ButtonLink href="#cong-cu-kiem-tra" size="lg" className="min-h-11 max-sm:w-full">
                Bắt đầu kiểm tra ngay
              </ButtonLink>
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
                Kiểm tra &amp; đối soát sao kê ngân hàng
              </Link>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
                Tự kiểm tra Nghị định 93/2021
              </Link>
              <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
                Hỏi Trợ lý AI DOS Claw
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 4-Layer AI & DOSafe Trust Checker Workspace */}
      <section
        id="cong-cu-kiem-tra"
        aria-labelledby="ai-checker-workspace-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="ai-checker-workspace-heading" className="text-h2 text-balance">
            Công cụ sàng lọc tín hiệu rủi ro 4 lớp
          </h2>
          <InfoTip label="Giải thích các đầu vào hỗ trợ kiểm tra">
            Bạn có thể dán hoặc thả ảnh chụp bài kêu gọi Facebook/Zalo, biên nhận chuyển khoản, đường dẫn chiến dịch
            Give.vn hoặc nhập thủ công SĐT, số tài khoản ngân hàng để xem phân tích tức thì.
          </InfoTip>
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          Quét ảnh, kiểm tra chiến dịch Give.vn hoặc nhập SĐT/STK để nhận báo cáo sàng lọc tức thì.
        </p>

        <div className="mt-6">
          <AiCheckerClient action={runPublicAiCheckAction} />
        </div>
      </section>

      {/* 4-Layer Architecture Explanation */}
      <section
        id="bon-lop-sang-loc"
        aria-labelledby="ai-checker-pillars-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="ai-checker-pillars-heading" className="text-h2 text-balance">
          4 lớp sàng lọc bảo vệ người ủng hộ thiện nguyện
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Kết hợp quy tắc minh bạch Give, cảnh báo DOSafe và phân tích ngữ cảnh AI hỗ trợ người ủng hộ tự kiểm chứng.
        </p>

        <ul className="mt-6 grid gap-6 sm:grid-cols-2">
          {FOUR_LAYER_PILLARS.map((item) => (
            <li key={item.id} className="min-w-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
                  {item.icon}
                </span>
                <Badge tone="neutral">{item.badge}</Badge>
              </div>
              <h3 className="mt-4 text-h3 text-fg">{item.title}</h3>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">{item.description}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Curated FAQ Accordion with forceMount + FAQPage JSON-LD */}
      <section
        id="hoi-dap-kiem-tra-ai"
        aria-labelledby="ai-checker-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="ai-checker-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp về kiểm tra AI &amp; DOSafe
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp về cách hoạt động, quyền riêng tư Nghị định 13/2023 và quy trình báo cáo vi phạm.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {PAGE_FAQS.map((item) => (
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

      {/* Bottom Calm Conversion Strip (strictly 1 .btn-primary) */}
      <section
        aria-labelledby="ai-checker-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="ai-checker-next-steps-heading" className="text-h2 text-balance">
            Ủng hộ an tâm hơn với sao kê đối chiếu công khai trên Give
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Mọi chiến dịch công khai trên Give.vn đều gắn tài khoản ngân hàng riêng đã xác minh, không thu phí nền tảng
            và công khai sao kê đối soát minh bạch từng giao dịch.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/chien-dich" size="lg" className="min-h-11 max-sm:w-full">
              Khám phá chiến dịch minh bạch
            </ButtonLink>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Xem sổ cái minh bạch
            </Link>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra sao kê cục bộ
            </Link>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Tự kiểm tra Nghị định 93
            </Link>
            <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
              Hỏi Trợ lý AI DOS Claw
            </Link>
            <Link href="/lien-he#bao-cao-vi-pham" className="inline-flex min-h-11 items-center justify-center link">
              Báo cáo vi phạm
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
