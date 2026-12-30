import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { runPublicAiCheckAction } from "@/app/actions/ai-checker"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { BankIcon, ChevronDownIcon, LedgerIcon, ShieldIcon, UsersIcon } from "@/components/ui/icons"
import { buildKiemTraJsonLd, KIEM_TRA_FAQ_ITEMS } from "@/lib/ai-screening/checker-presets"
import { siteOrigin } from "@/lib/auth/origin"
import { safeJsonLd } from "@/lib/jsonld"

import { AiCheckerClient } from "./AiCheckerClient"
import { sanitizeDeepLinkUrl } from "./checker-shared"
import { KiemTraModToolkit } from "./KiemTraModToolkit"

const HERO_HEADING = "Kiểm tra độ tin cậy trước khi chuyển tiền"
const HERO_SUBTITLE =
  "Dán link bài kêu gọi từ Facebook, Threads, X, TikTok, trang web — hoặc SĐT, số tài khoản, ảnh chụp màn hình — để kiểm tra trước khi chuyển tiền."

const PAGE_TITLE = "Kiểm tra độ tin cậy bài kêu gọi thiện nguyện, link MXH, SĐT & tài khoản"
const PAGE_DESCRIPTION =
  "Công cụ cộng đồng miễn phí kiểm tra nhanh đường dẫn bài kêu gọi từ Facebook, Threads, X, TikTok, trang web, cùng số điện thoại, tài khoản ngân hàng và ảnh chụp màn hình trước khi chuyển tiền ủng hộ. Ảnh chỉ xử lý tạm thời, không lưu trữ, kèm thẻ kết quả ẩn danh chia sẻ nhanh lên Zalo và Facebook."

export const maxDuration = 90

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/kiem-tra" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/kiem-tra",
    images: [
      {
        url: "/kiem-tra/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Kiểm tra link kêu gọi thiện nguyện, SĐT, số tài khoản & ảnh chụp trước khi chuyển tiền · Give",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/kiem-tra/opengraph-image"],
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
    badge: "Bước 1 · SĐT",
    title: "Kiểm tra số điện thoại liên hệ",
    description:
      "Nhận diện định dạng số Việt Nam, phát hiện số giả lặp bất thường và đối chiếu tín hiệu cảnh báo lừa đảo cộng đồng.",
  },
  {
    id: "bank-layer",
    icon: <BankIcon width={24} height={24} />,
    badge: "Bước 2 · Tài khoản",
    title: "Đối chiếu tài khoản ngân hàng",
    description:
      "Kiểm tra cấu trúc số tài khoản theo 47 ngân hàng Việt Nam, phát hiện lệch tên chủ tài khoản và tra cứu cảnh báo tài khoản rủi ro tự động.",
  },
  {
    id: "organizer-layer",
    icon: <UsersIcon width={24} height={24} />,
    badge: "Bước 3 · Người gây quỹ",
    title: "Xác minh hồ sơ người tổ chức",
    description:
      "Đối chiếu trạng thái xác minh công khai, lịch sử cập nhật sao kê trên Give.vn và liên kết mạng xã hội đáng ngờ.",
  },
  {
    id: "content-layer",
    icon: <LedgerIcon width={24} height={24} />,
    badge: "Bước 4 · Nội dung & NĐ 93",
    title: "Phân tích nội dung & Nghị định 93",
    description:
      "Phát hiện mẫu dụ chuyển thẳng ví/tài khoản cá nhân, ép chuyển khẩn cấp và liệt kê các điểm công khai còn thiếu theo Nghị định 93/2021/NĐ-CP.",
  },
]

const MAX_PREFILL_QUERY_CHARS = 500

function sanitizePrefillQuery(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  if (typeof candidate !== "string") return ""
  let cleaned = ""
  for (let i = 0; i < candidate.length; i += 1) {
    const code = candidate.charCodeAt(i)
    if (code === 0x0d) continue
    if (code === 0x0a || code === 0x09) {
      cleaned += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    cleaned += candidate[i]
  }
  const sliced = cleaned.replace(/\s+/g, " ").trim().slice(0, MAX_PREFILL_QUERY_CHARS)
  const lastCode = sliced.length > 0 ? sliced.charCodeAt(sliced.length - 1) : 0
  const safeSliced = lastCode >= 0xd800 && lastCode <= 0xdbff ? sliced.slice(0, -1) : sliced
  return safeSliced.trim()
}

function resolveInitialCheckerQuery(searchParams: Record<string, string | string[] | undefined> | undefined): string {
  if (!searchParams) return ""
  const rawUrlCandidate = Array.isArray(searchParams.url) ? searchParams.url[0] : searchParams.url
  if (typeof rawUrlCandidate === "string" && rawUrlCandidate.trim().length > 0) {
    return sanitizeDeepLinkUrl(rawUrlCandidate)
  }
  return sanitizePrefillQuery(searchParams.q)
}

export interface PublicAiCheckerPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Public Community Smart AI Checker (`/kiem-tra`, DOS/Give#1034 — UX Wave 2C,
 * DOS/Give#1172 — Give v84A `?q=` prefill & proof image forgery verification,
 * DOS/Give#1382 — Give v102A SSRF-safe `?url=` deep links).
 *
 * Strict invariants:
 * - Server Component wrapper injects `runPublicAiCheckAction` into `AiCheckerClient`
 *   so client bundles stay completely isolated from `src/server/*` and `src/lib/supabase.ts`
 *   (`client-boundary.test.ts`).
 * - Opens directly to a clean plain-Vietnamese hero + 1 unified Zalo-style smart input bar
 *   (zero Decree 93/13 citations, zero feature badges, zero competing links in hero).
 * - `?url=` deep links are strictly validated against SSRF / PII rules and NEVER auto-submit on GET.
 * - Single `container-page`, Give semantic tokens only, zero nested `.card .card`,
 *   max 1 `.btn-primary` per visual section, sequential heading outline (`h1 -> h2 -> h3`).
 */
export default async function PublicAiCheckerPage({ searchParams }: PublicAiCheckerPageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined
  const initialQuery = resolveInitialCheckerQuery(resolvedSearchParams)
  const kiemTraJsonLd = buildKiemTraJsonLd(siteOrigin())

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(kiemTraJsonLd) }} />

      {/* Clean Hero + Direct 1-Box Smart Checker Workspace (strictly 1 .btn-primary) */}
      <section
        id="cong-cu-kiem-tra"
        aria-labelledby="ai-checker-hero-heading"
        className="container-page scroll-mt-24 pt-10 sm:pt-12 lg:pt-16"
      >
        <div className="min-w-0" data-ai-checker-hero>
          <h1
            id="ai-checker-hero-heading"
            className="max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1"
          >
            {HERO_HEADING}
          </h1>
          <p className="mt-3 max-w-[68ch] text-muted">{HERO_SUBTITLE}</p>
        </div>

        <div className="mt-6 sm:mt-8">
          <AiCheckerClient action={runPublicAiCheckAction} initialQuery={initialQuery} />
        </div>
      </section>

      {/* 4-Layer Architecture Explanation (below the fold) */}
      <section
        id="bon-lop-sang-loc"
        aria-labelledby="ai-checker-pillars-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="ai-checker-pillars-heading" className="text-h2 text-balance">
          Các bước kiểm tra bảo vệ người ủng hộ thiện nguyện
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Kết hợp quy tắc minh bạch Give, kiểm tra an toàn tự động và phân tích ngữ cảnh AI hỗ trợ người ủng hộ tự kiểm
          chứng.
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

        <div className="mt-4 print:hidden">
          <Link
            href="/huong-dan/kiem-tra-tu-thien"
            data-guide-deep-link="kiem-tra-tu-thien"
            className="inline-flex min-h-11 items-center text-sm link print:hidden"
          >
            Xem hướng dẫn chi tiết →
          </Link>
        </div>
      </section>

      {/* Curated 6-Question Progressive Disclosure FAQ (<details>) + FAQPage & WebApplication JSON-LD */}
      <section
        id="hoi-dap-kiem-tra"
        aria-labelledby="ai-checker-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="ai-checker-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp về công cụ kiểm tra AI
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về kiểm tra link mạng xã hội, tài khoản chuyên biệt, Nghị định 93/2021 và quyền riêng tư Nghị
          định 13/2023.
        </p>

        <div className="mt-6 divide-y divide-border card" data-faq-accordion>
          {KIEM_TRA_FAQ_ITEMS.map((item) => (
            <details key={item.id} className="group/faq-item px-4 py-1 sm:px-6" data-faq-item={item.id}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded py-3 text-left text-base font-semibold text-fg transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 break-words">{item.question}</span>
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/faq-item:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="pt-1 pb-4">
                <p className="max-w-[68ch] text-base break-words whitespace-pre-line text-fg">{item.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      {/* Progressive-Disclosure Community Mod Toolkit (<details>: iframe embed + 1-click Bookmarklet, DOS/Give#1415) */}
      <section
        id="cong-cu-admin-nhom"
        aria-labelledby="ai-checker-mod-toolkit-heading"
        className="container-page scroll-mt-24 pt-12 lg:pt-16"
      >
        <h2 id="ai-checker-mod-toolkit-heading" className="sr-only">
          Gắn lên website và dùng nhanh cho quản trị viên nhóm
        </h2>
        <KiemTraModToolkit />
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
              Hỏi Trợ lý AI Give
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
