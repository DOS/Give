import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { BankIcon, LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { buildFaqPageJsonLd, safeJsonLd } from "@/lib/jsonld"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { AssistantPageClient } from "./AssistantPageClient"

const PAGE_TITLE = "Trợ lý AI Give · Hỏi đáp minh bạch thiện nguyện & Nghị định 93"

export function generateMetadata(): Metadata {
  const realtime = getPublicTingeeRealtimeSummary()
  const description = realtime.isRealtimeEnabled
    ? `Trợ lý AI tiếng Việt do DOS Claw vận hành giải đáp trực tiếp về Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê 47 ngân hàng NAPAS, lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện chiến dịch rủi ro trên Give.`
    : "Trợ lý AI tiếng Việt do DOS Claw vận hành giải đáp trực tiếp về Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát sao kê 47 ngân hàng NAPAS, lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện chiến dịch rủi ro trên Give."

  return {
    title: PAGE_TITLE,
    description,
    alternates: { canonical: "/tro-ly" },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${PAGE_TITLE} · Give`,
      description,
      url: "/tro-ly",
    },
  }
}

export function buildAssistantPageFaqs(realtime: PublicTingeeRealtimeSummary): readonly {
  id: string
  question: string
  answer: string
}[] {
  const reconciliationCopy = realtime.isRealtimeEnabled
    ? `đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) kết hợp sao kê 47 ngân hàng NAPAS`
    : "đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS"

  return [
    {
      id: "assistant-what-it-helps",
      question: "Trợ lý AI Give (vận hành bởi DOS Claw) hỗ trợ được những nội dung nào?",
      answer: `Trợ lý AI Give giải đáp nhanh bằng tiếng Việt các quy định chính của Nghị định 93/2021/NĐ-CP: tài khoản chuyên biệt (Điều 17), trần tiếp nhận không quá 90 ngày đối với tổ chức vận động thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8 (trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp; cá nhân thực hiện thông báo và dừng nhận đúng hạn theo Khoản 2 Điều 17; các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo theo Điều 22–24 và mục đích thiện nguyện ngoài phạm vi Nghị định 93 không chịu trần 90 ngày này), giải ngân và công khai sao kê (Điều 18–20). Ngoài ra trợ lý còn hướng dẫn về mô hình nền tảng không giữ tiền quyên góp, ${reconciliationCopy}, lập bảng dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện dấu hiệu cờ đỏ với DOSafe.`,
    },
    {
      id: "assistant-not-legal-advice",
      question: "Câu trả lời của Trợ lý AI có thay thế tư vấn pháp lý chính thức không?",
      answer:
        "Không. Mọi câu trả lời chỉ mang tính hướng dẫn tham khảo theo quy trình minh bạch của Give và các văn bản công khai như Nghị định 93/2021/NĐ-CP, không phải ý kiến tư vấn pháp lý chính thức hay quyết định thẩm định cuối cùng. Với trường hợp pháp lý đặc thù, tổ chức/cá nhân nên tham khảo cơ quan quản lý địa phương hoặc luật sư chuyên môn.",
    },
    {
      id: "assistant-privacy-decree13",
      question: "Hội thoại với Trợ lý AI có bị lưu dữ liệu cá nhân theo Nghị định 13/2023 không?",
      answer:
        "Hội thoại chỉ lưu tạm ngay trong phiên trang web đang mở và bị xóa hoàn toàn khi bạn bấm “Cuộc trò chuyện mới” hoặc tải lại trang; Give không ghi lịch sử hội thoại hay mã phiên vào bộ nhớ lưu trữ của trình duyệt. Trên máy chủ, câu hỏi được lọc dữ liệu cá nhân và xử lý tạm thời không lưu trữ qua trợ lý AI DOS Claw hoặc bộ hướng dẫn cục bộ tất định (không đi qua cổng chuyển tiếp AI bên thứ ba và không lưu nội dung trò chuyện vào cơ sở dữ liệu). Để bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, vui lòng không nhập số CCCD, số tài khoản ngân hàng đầy đủ, số điện thoại cá nhân hay hồ sơ y tế nhạy cảm.",
    },
    {
      id: "assistant-availability-fallback",
      question: "Điều gì xảy ra nếu dịch vụ trợ lý AI DOS Claw đang khởi động lại hoặc tạm bận?",
      answer:
        "Khi dịch vụ trợ lý AI DOS Claw đang khởi động lại hoặc tạm thời quá tải, hệ thống sẽ tự động chuyển liền mạch sang bộ hướng dẫn cục bộ tất định bằng tiếng Việt ngay trên Give (không phụ thuộc cổng trung gian AI bên ngoài) hoặc hiển thị thời gian chờ đề xuất để bạn thử lại câu hỏi vừa gửi mà không bị trùng lặp yêu cầu.",
    },
  ]
}

/** Fail-closed default assistant FAQs (Safe Mode, zero unverified realtime claims). */
export const ASSISTANT_PAGE_FAQS: readonly {
  id: string
  question: string
  answer: string
}[] = buildAssistantPageFaqs(SAFE_MODE_TINGEE_SUMMARY)

function buildAssistantTopics(realtime: PublicTingeeRealtimeSummary): readonly {
  id: string
  icon: ReactNode
  badge: string
  title: string
  description: string
  href: string
  linkLabel: string
}[] {
  return [
    {
      id: "topic-decree-93",
      icon: <LedgerIcon width={24} height={24} />,
      badge: "Nghị định 93/2021",
      title: realtime.isRealtimeEnabled
        ? "Tuân thủ tài khoản chuyên biệt, đối soát dưới 60 giây & sao kê"
        : "Tuân thủ tài khoản chuyên biệt & đối soát sao kê công khai",
      description: realtime.isRealtimeEnabled
        ? `Hỏi nhanh về Điều 17–20 Nghị định 93/2021/NĐ-CP, trần tiếp nhận tối đa 90 ngày đối với vận động thiên tai, dịch bệnh, sự cố (Khoản 2 Điều 8, phân biệt với hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24), đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê 47 ngân hàng NAPAS.`
        : "Hỏi nhanh về Điều 17–20 Nghị định 93/2021/NĐ-CP, trần tiếp nhận tối đa 90 ngày đối với vận động thiên tai, dịch bệnh, sự cố (Khoản 2 Điều 8, phân biệt với hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24) và đối soát sao kê công khai 47 ngân hàng NAPAS.",
      href: "/nghi-dinh-93",
      linkLabel: "Mở công cụ tự kiểm tra Nghị định 93 →",
    },
    {
      id: "topic-budget-csr",
      icon: <BankIcon width={24} height={24} />,
      badge: "Dự toán & CSR 1:1",
      title: "Lập dự toán minh bạch & tài trợ đối ứng doanh nghiệp",
      description:
        "Tìm hiểu cách tách hạng mục dự toán, chia mốc giải ngân gắn chứng từ kiểm chứng và chuẩn bị hồ sơ mời doanh nghiệp tài trợ đối ứng CSR 1:1.",
      href: "/du-toan",
      linkLabel: "Mở bảng tính dự toán minh bạch →",
    },
    {
      id: "topic-fraud-safety",
      icon: <ShieldIcon width={24} height={24} />,
      badge: "AI & DOSafe",
      title: "Nhận diện cờ đỏ gian lận & kiểm tra an toàn",
      description:
        "Rà soát các dấu hiệu giả mạo kêu gọi từ thiện, hiểu mô hình nền tảng không giữ tiền quyên góp và chuyển sang công cụ kiểm tra 4 lớp AI & DOSafe.",
      href: "/kiem-tra-ai",
      linkLabel: "Kiểm tra chiến dịch bằng AI & DOSafe →",
    },
  ]
}

/**
 * Public Vietnamese AI Assistant Page (`/tro-ly`, DOS/Give#574).
 *
 * Strict invariants:
 * - Single `container-page`, Give semantic tokens only, zero nested `.card .card`,
 *   strictly <= 1 `.btn-primary` per section region, sequential heading outline (`h1 -> h2 -> h3`).
 * - `FAQPage` JSON-LD serialized strictly via `safeJsonLd` (never raw `JSON.stringify`).
 * - Canonical Vietnamese links only (`/kiem-tra-ai`, `/nghi-dinh-93`, `/du-toan`,
 *   `/de-xuat-csr`, `/tao-poster-qr`, `/tao-chien-dich`, `/minh-bach`, `/bao-mat`).
 */
export default function PublicAssistantPage() {
  const realtime = getPublicTingeeRealtimeSummary()
  const assistantFaqs = buildAssistantPageFaqs(realtime)
  const assistantTopics = buildAssistantTopics(realtime)
  const faqJsonLd = buildFaqPageJsonLd(assistantFaqs)
  const assistantSubtitleVi = realtime.isRealtimeEnabled
    ? `Đặt câu hỏi bằng tiếng Việt về Nghị định 93/2021, mô hình không giữ tiền, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase}, dự toán, đối ứng CSR 1:1 và phòng chống gian lận.`
    : "Đặt câu hỏi bằng tiếng Việt về Nghị định 93/2021, mô hình không giữ tiền, đối soát sao kê 47 ngân hàng NAPAS, dự toán, đối ứng CSR 1:1 và phòng chống gian lận."

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero (strictly 1 .btn-primary) */}
      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
              Trợ lý AI Give · Vận hành bởi DOS Claw
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{PAGE_TITLE}</h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              {realtime.isRealtimeEnabled
                ? `Hỏi đáp tức thì bằng tiếng Việt về quy định Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} kèm sao kê 47 ngân hàng NAPAS, cách lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và kiểm tra độ tin cậy chiến dịch trên Give.`
                : "Hỏi đáp tức thì bằng tiếng Việt về quy định Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát sao kê 47 ngân hàng NAPAS, cách lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và kiểm tra độ tin cậy chiến dịch trên Give."}
            </p>

            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
              <ButtonLink href="#tro-chuyen-tro-ly" size="lg" className="min-h-11 max-sm:w-full">
                Bắt đầu hỏi trợ lý ngay
              </ButtonLink>
              <Link href="/kiem-tra-ai" className="inline-flex min-h-11 items-center justify-center link">
                Kiểm tra rủi ro AI &amp; DOSafe
              </Link>
              <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
                Tự kiểm tra Nghị định 93/2021
              </Link>
              <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
                Tạo Poster VietQR minh bạch
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Streaming Chat Workspace (strictly 1 .btn-primary inside DosClawChatPanel) */}
      <section
        id="tro-chuyen-tro-ly"
        aria-labelledby="assistant-workspace-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="assistant-workspace-heading" className="text-h2">
          Trò chuyện trực tiếp với Trợ lý AI Give
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Không cần đăng nhập để tra cứu công khai. Chọn câu hỏi gợi ý hoặc nhập thắc mắc của bạn để nhận câu trả lời
          trực tiếp từng phần.
        </p>

        <div className="mt-6">
          <AssistantPageClient subtitleVi={assistantSubtitleVi} />
        </div>

        {/* Calm non-legal-advice & Decree 13 privacy disclaimer */}
        <Callout
          tone="neutral"
          title="Lưu ý tham khảo & bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)"
          className="mt-6"
          data-assistant-disclaimer
        >
          <p className="max-w-[68ch] text-sm text-fg">
            Nội dung do Trợ lý AI Give (vận hành bởi DOS Claw kèm bộ hướng dẫn cục bộ tất định) cung cấp chỉ mang tính
            hướng dẫn tham khảo về quy trình minh bạch thiện nguyện, không thay thế tư vấn pháp lý chính thức hoặc kết
            luận thẩm định của cơ quan chức năng.
          </p>
          <p className="max-w-[68ch] text-sm text-muted">
            Vui lòng không nhập số CCCD, số tài khoản ngân hàng đầy đủ, số điện thoại cá nhân hoặc dữ liệu nhạy cảm. Hội
            thoại chỉ lưu tạm trong phiên hiện tại và không ghi vào bộ nhớ trình duyệt. Xem thêm{" "}
            <Link href="/bao-mat" className="link">
              Chính sách bảo mật
            </Link>
            .
          </p>
        </Callout>
      </section>

      {/* 3 Core Topics Supported */}
      <section
        id="chu-de-tro-ly-ho-tro"
        aria-labelledby="assistant-topics-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="assistant-topics-heading" className="text-h2">
            3 nhóm chủ đề Trợ lý AI Give hỗ trợ nhanh
          </h2>
          {realtime.isRealtimeEnabled && realtime.infoTipLabel && realtime.infoTipText ? (
            <InfoTip id="assistant-realtime-banks-info" label={realtime.infoTipLabel}>
              {realtime.infoTipText}
            </InfoTip>
          ) : null}
        </div>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mỗi câu trả lời đều bám sát bộ chuẩn minh bạch thực hành của Give và dẫn trực tiếp tới công cụ phù hợp để bạn
          kiểm tra hoặc lập hồ sơ ngay.
        </p>

        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {assistantTopics.map((topic) => (
            <li key={topic.id} className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-md bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded bg-primary-soft text-primary">
                  {topic.icon}
                </span>
                <Badge tone="neutral">{topic.badge}</Badge>
              </div>
              <h3 className="mt-4 text-h3 text-fg">{topic.title}</h3>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">{topic.description}</p>
              <Link
                href={topic.href}
                className="mt-3 inline-flex min-h-11 items-center justify-self-start text-sm link"
              >
                {topic.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Curated FAQ Accordion with forceMount + FAQPage JSON-LD */}
      <section
        id="hoi-dap-tro-ly"
        aria-labelledby="assistant-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="assistant-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp về Trợ lý AI Give
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về phạm vi hỗ trợ, nguyên tắc không thay thế tư vấn pháp lý và cách Give bảo vệ quyền riêng tư
          của bạn khi trò chuyện.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {assistantFaqs.map((item) => (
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
        aria-labelledby="assistant-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="assistant-next-steps-heading" className="text-h2">
            Áp dụng ngay với bộ công cụ minh bạch miễn phí của Give
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Từ lập dự toán, kiểm tra Nghị định 93 đến tạo đề xuất CSR 1:1 và mở chiến dịch không thu phí nền tảng — mọi
            công cụ đều minh bạch và sẵn sàng dùng ngay.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="min-h-11 max-sm:w-full">
              Tạo chiến dịch 0% phí trên Give
            </ButtonLink>
            <Link href="/kiem-tra-ai" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra AI &amp; DOSafe
            </Link>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Tự kiểm tra Nghị định 93/2021
            </Link>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
              Lập dự toán &amp; mốc giải ngân
            </Link>
            <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo đề xuất tài trợ CSR 1:1
            </Link>
            <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo Poster VietQR minh bạch
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Xem sổ cái minh bạch
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
