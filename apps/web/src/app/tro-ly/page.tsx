import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, LedgerIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { getPublicTingeeRealtimeSummary } from "@/server/channels/tingee/public-copy"

import { AssistantPageClient, type PublicAssistantRole } from "./AssistantPageClient"

export interface PublicAssistantPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export function resolveInitialAssistantRole(raw: string | string[] | undefined): PublicAssistantRole {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  if (typeof candidate !== "string") return "donor"
  switch (candidate.trim().toLowerCase()) {
    case "donor":
      return "donor"
    case "organizer":
      return "organizer"
    case "csr":
      return "csr"
    default:
      return "donor"
  }
}

const PAGE_TITLE = "Trợ lý AI Give · Hỏi đáp minh bạch thiện nguyện & Nghị định 93"

function toPlainVietnameseBankCopy(text: string): string {
  return text.replace(/\b47 ngân hàng NAPAS\b/gi, "47 ngân hàng tại Việt Nam").replace(/\s+NAPAS\b/gi, "")
}

function buildAssistantPageDescription(realtime: PublicTingeeRealtimeSummary): string {
  return realtime.isRealtimeEnabled
    ? `Trợ lý AI tiếng Việt của Give giải đáp trực tiếp về Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê 47 ngân hàng tại Việt Nam, lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện chiến dịch rủi ro.`
    : "Trợ lý AI tiếng Việt của Give giải đáp trực tiếp về Nghị định 93/2021/NĐ-CP, mô hình nền tảng không giữ tiền quyên góp, đối soát sao kê 47 ngân hàng tại Việt Nam, lập dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện chiến dịch rủi ro."
}

export function generateMetadata(): Metadata {
  const realtime = getPublicTingeeRealtimeSummary()
  const description = buildAssistantPageDescription(realtime)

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
      images: [
        {
          url: "/tro-ly/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Trợ lý AI Give — Hỏi đáp thiện nguyện minh bạch, Nghị định 93/2021 & kiểm tra an toàn",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${PAGE_TITLE} · Give`,
      description,
      images: ["/tro-ly/opengraph-image"],
    },
  }
}

export function buildAssistantPageFaqs(realtime: PublicTingeeRealtimeSummary): readonly {
  id: string
  question: string
  answer: string
}[] {
  const reconciliationCopy = realtime.isRealtimeEnabled
    ? `đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} (${realtime.breakdownSummary}) kết hợp sao kê 47 ngân hàng tại Việt Nam`
    : "đối soát sao kê công khai cho 47 ngân hàng tại Việt Nam"

  return [
    {
      id: "assistant-what-it-helps",
      question: "Trợ lý AI Give hỗ trợ được những nội dung nào?",
      answer: `Trợ lý AI Give giải đáp nhanh bằng tiếng Việt các quy định chính của Nghị định 93/2021/NĐ-CP: tài khoản chuyên biệt (Điều 17), trần tiếp nhận không quá 90 ngày đối với tổ chức vận động thiên tai, dịch bệnh, sự cố theo Khoản 2 Điều 8 (trừ trường hợp thực hiện theo cam kết với tổ chức, cá nhân đóng góp; cá nhân thực hiện thông báo và dừng nhận đúng hạn theo Khoản 2 Điều 17; các đợt hỗ trợ bệnh nhân mắc bệnh hiểm nghèo theo Điều 22–24 và mục đích thiện nguyện ngoài phạm vi Nghị định 93 không chịu trần 90 ngày này), giải ngân và công khai sao kê (Điều 18–20). Ngoài ra trợ lý còn hướng dẫn về mô hình nền tảng không giữ tiền quyên góp, ${reconciliationCopy}, lập bảng dự toán & mốc giải ngân, tài trợ đối ứng CSR 1:1 và nhận diện dấu hiệu rủi ro trước khi ủng hộ.`,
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
        "Hội thoại chỉ lưu tạm ngay trong phiên trang web đang mở và bị xóa hoàn toàn khi bạn bấm “Cuộc trò chuyện mới” hoặc tải lại trang; Give không ghi lịch sử hội thoại hay mã phiên vào bộ nhớ lưu trữ của trình duyệt. Trên máy chủ, câu hỏi được lọc dữ liệu cá nhân và xử lý tạm thời không lưu trữ qua hệ thống trợ lý AI nội bộ của Give hoặc bộ hướng dẫn cục bộ tích hợp sẵn (không đi qua cổng chuyển tiếp AI bên thứ ba và không lưu nội dung trò chuyện vào cơ sở dữ liệu). Để bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, vui lòng không nhập số CCCD, số tài khoản ngân hàng đầy đủ, số điện thoại cá nhân hay hồ sơ y tế nhạy cảm.",
    },
    {
      id: "assistant-availability-fallback",
      question: "Điều gì xảy ra nếu dịch vụ trợ lý AI đang khởi động lại hoặc tạm bận?",
      answer:
        "Khi hệ thống trợ lý AI đang khởi động lại hoặc tạm thời quá tải, Give sẽ tự động chuyển liền mạch sang bộ hướng dẫn cục bộ tích hợp sẵn bằng tiếng Việt (không phụ thuộc cổng trung gian AI bên ngoài) hoặc hiển thị thời gian chờ đề xuất để bạn thử lại câu hỏi vừa gửi mà không bị trùng lặp yêu cầu.",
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
        ? "Tài khoản chuyên biệt, đối soát dưới 60 giây & sao kê"
        : "Tài khoản chuyên biệt & đối soát sao kê công khai",
      description: realtime.isRealtimeEnabled
        ? `Hỏi nhanh về Điều 17–20 Nghị định 93/2021/NĐ-CP, trần tiếp nhận tối đa 90 ngày đối với vận động thiên tai, dịch bệnh, sự cố (Khoản 2 Điều 8, phân biệt với hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24), đối soát tự động dưới 60 giây cho ${realtime.scopePhrase} và sao kê 47 ngân hàng tại Việt Nam.`
        : "Hỏi nhanh về Điều 17–20 Nghị định 93/2021/NĐ-CP, trần tiếp nhận tối đa 90 ngày đối với vận động thiên tai, dịch bệnh, sự cố (Khoản 2 Điều 8, phân biệt với hỗ trợ bệnh nhân bệnh hiểm nghèo Điều 22–24) và đối soát sao kê công khai cho 47 ngân hàng tại Việt Nam.",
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
      badge: "Kiểm tra an toàn",
      title: "Nhận diện dấu hiệu rủi ro & kiểm tra an toàn",
      description:
        "Rà soát các dấu hiệu giả mạo kêu gọi từ thiện, hiểu mô hình nền tảng không giữ tiền quyên góp và mở công cụ kiểm tra độ tin cậy chiến dịch trên Give.",
      href: "/kiem-tra",
      linkLabel: "Kiểm tra độ tin cậy chiến dịch →",
    },
  ]
}

/**
 * Public Vietnamese AI Assistant Page (`/tro-ly`, DOS/Give#574, #1063).
 *
 * Strict invariants:
 * - Chat-first compact header so `AssistantPageClient` renders immediately above
 *   the fold on mobile & desktop with 1-tap role tabs and calm 1-line privacy footer.
 * - Single `container-page`, Give semantic tokens only, zero nested `.card .card`,
 *   strictly <= 1 `.btn-primary` per section region, sequential heading outline (`h1 -> h2 -> h3`).
 * - `FAQPage` JSON-LD serialized strictly via `safeJsonLd` (never raw `JSON.stringify`).
 * - Zero visible vendor/fintech jargon (`DOS Claw`, `NAPAS`, `DOSafe`, `4 lớp`).
 * - Canonical Vietnamese links only (`/kiem-tra`, `/nghi-dinh-93`, `/du-toan`,
 *   `/de-xuat-csr`, `/tao-poster-qr`, `/tao-chien-dich`, `/minh-bach`, `/bao-mat`).
 */
export default async function PublicAssistantPage({ searchParams }: PublicAssistantPageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined
  const initialRole = resolveInitialAssistantRole(resolvedSearchParams?.role)
  const realtime = getPublicTingeeRealtimeSummary()
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/tro-ly",
    name: PAGE_TITLE,
    alternateName: "Trợ lý AI Give",
    description: buildAssistantPageDescription(realtime),
    applicationCategory: "UtilitiesApplication",
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Trợ lý AI Give", path: "/tro-ly" },
  ])
  const assistantFaqs = buildAssistantPageFaqs(realtime)
  const assistantTopics = buildAssistantTopics(realtime)
  const faqJsonLd = buildFaqPageJsonLd(assistantFaqs)
  const realtimeInfoTip =
    realtime.isRealtimeEnabled && realtime.infoTipLabel && realtime.infoTipText
      ? {
          label: toPlainVietnameseBankCopy(realtime.infoTipLabel),
          text: toPlainVietnameseBankCopy(realtime.infoTipText),
        }
      : null

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Chat-First Workspace above the fold (strictly 1 .btn-primary inside DosClawChatPanel) */}
      <section
        id="tro-chuyen-tro-ly"
        aria-labelledby="assistant-page-heading"
        className="container-page scroll-mt-24 pt-6 pb-8 sm:pt-8 sm:pb-12"
      >
        <div className="min-w-0">
          <h1 id="assistant-page-heading" className="text-h1-phone tracking-tight sm:text-h1">
            Trợ lý AI Give
          </h1>
          <p className="mt-2 max-w-[68ch] text-sm text-muted sm:text-base">
            Hỏi nhanh bằng tiếng Việt về minh bạch sao kê, quy định thiện nguyện và cách kiểm tra chiến dịch — không cần
            đăng nhập.
          </p>
        </div>

        <div className="mt-4">
          <AssistantPageClient defaultRole={initialRole} />
        </div>

        {/* Calm 1-line Decree 13 & non-legal-advice privacy footer + progressive-disclosure InfoTip */}
        <div data-assistant-disclaimer className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          <span>Hội thoại chỉ tạm trong phiên, không lưu dữ liệu cá nhân · Nội dung chỉ mang tính tham khảo</span>
          <InfoTip
            id="assistant-privacy-info"
            label="Chi tiết quy tắc tham khảo và bảo vệ dữ liệu theo Nghị định 13/2023"
          >
            Nội dung do Trợ lý AI Give cung cấp chỉ mang tính hướng dẫn tham khảo theo quy trình minh bạch của Give,
            không thay thế tư vấn pháp lý chính thức hoặc kết luận thẩm định của cơ quan chức năng. Theo Nghị định
            13/2023/NĐ-CP, vui lòng không nhập số CCCD, số tài khoản ngân hàng đầy đủ, số điện thoại cá nhân hoặc dữ
            liệu nhạy cảm; hội thoại chỉ lưu tạm trong phiên hiện tại và không ghi vào bộ nhớ trình duyệt.
          </InfoTip>
          <span aria-hidden="true">·</span>
          <Link href="/bao-mat" className="inline-flex min-h-11 items-center link">
            Chính sách bảo mật
          </Link>
        </div>
      </section>

      {/* 3 Core Topics Supported */}
      <section
        id="chu-de-tro-ly-ho-tro"
        aria-labelledby="assistant-topics-heading"
        className="container-page scroll-mt-24 border-t border-border pt-16 lg:pt-24"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="assistant-topics-heading" className="text-h2">
            3 nhóm chủ đề Trợ lý AI Give hỗ trợ nhanh
          </h2>
          {realtimeInfoTip ? (
            <InfoTip id="assistant-realtime-banks-info" label={realtimeInfoTip.label}>
              {realtimeInfoTip.text}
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
            <Link href="/kiem-tra" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra độ tin cậy chiến dịch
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
