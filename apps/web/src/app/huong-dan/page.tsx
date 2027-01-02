import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import {
  BankIcon,
  ChevronDownIcon,
  HeartIcon,
  LedgerIcon,
  QrCodeIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { GUIDES_JSON_FEED_PATH, GUIDES_JSON_FEED_TITLE } from "@/lib/json-feed"
import { safeJsonLd } from "@/lib/jsonld"
import {
  buildPublicGuidesJsonLd,
  PUBLIC_GUIDES,
  PUBLIC_GUIDES_FAQS,
  publicGuideHref,
  type PublicGuideIconKey,
} from "@/lib/public-guides"
import { GUIDES_RSS_PATH, GUIDES_RSS_TITLE } from "@/lib/rss-feed"

import { GuidesDirectoryFilter } from "./GuidesDirectoryFilter"

const PAGE_TITLE = "Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch: dự toán, NĐ 93, sao kê & CSR"
const PAGE_DESCRIPTION =
  "10 hướng dẫn từng bước bằng tiếng Việt dễ hiểu: cẩm nang gọi vốn cộng đồng 30 ngày cho nhà sáng tạo, hướng dẫn ủng hộ gọi vốn an toàn trên Give Back, kiểm tra bài kêu gọi từ thiện thật hay giả, ủng hộ an toàn và tra cứu biên nhận, tạo chiến dịch minh bạch trong 5 phút, gây quỹ chuẩn Nghị định 93/2021, lập dự toán giải ngân, tạo poster VietQR an toàn, sao kê công khai và tài trợ đối ứng CSR 1:1."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: "/huong-dan",
    types: {
      "application/rss+xml": [{ url: GUIDES_RSS_PATH, title: GUIDES_RSS_TITLE }],
      "application/feed+json": [{ url: GUIDES_JSON_FEED_PATH, title: GUIDES_JSON_FEED_TITLE }],
    },
  },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/huong-dan",
    images: [
      {
        url: "/huong-dan/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Hướng dẫn thiện nguyện minh bạch · Give.vn",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    images: ["/huong-dan/opengraph-image"],
  },
}

function renderGuideIcon(icon: PublicGuideIconKey): ReactNode {
  switch (icon) {
    case "shield":
      return <ShieldIcon width={24} height={24} />
    case "bank":
      return <BankIcon width={24} height={24} />
    case "ledger":
      return <LedgerIcon width={24} height={24} />
    case "users":
      return <UsersIcon width={24} height={24} />
    case "heart":
      return <HeartIcon width={24} height={24} />
    case "spark":
      return <SparkIcon width={24} height={24} />
    case "qrcode":
      return <QrCodeIcon width={24} height={24} />
  }
}

/**
 * Public Vietnamese Organic SEO Guide Hub (`/huong-dan`, Give v104B, DOS/Give#1425).
 *
 * Strict invariants:
 * - Zero DB queries, zero cookies, zero AI Gateway calls, zero client JS required.
 * - Single `container-page`, Give semantic tokens only, zero raw Tailwind palette
 *   classes, zero `rounded-full` pills, zero nested `.card .card` borders.
 * - Sequential heading hierarchy (`h1 -> h2 -> h3`), progressive disclosure via
 *   native `<details>`/`<summary>`, and Decree-13-safe `BreadcrumbList` + `HowTo` +
 *   `FAQPage` JSON-LD serialized via `safeJsonLd()`.
 */
export default function PublicGuideHubPage() {
  const jsonLd = buildPublicGuidesJsonLd()

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />

      {/* Editorial Hero + Quick Jump Anchors */}
      <section aria-labelledby="huong-dan-hero-heading" className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0">
            <Badge tone="brand" icon={<ShieldIcon width={14} height={14} />} wrap>
              Trung tâm hướng dẫn Give · Miễn phí
            </Badge>
            <h1
              id="huong-dan-hero-heading"
              className="mt-3 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1"
            >
              Hướng dẫn gọi vốn cộng đồng &amp; thiện nguyện minh bạch
            </h1>
            <p className="mt-3 max-w-[68ch] text-muted sm:mt-4">
              Từ cẩm nang gọi vốn cộng đồng 30 ngày cho nhà sáng tạo và hướng dẫn ủng hộ gọi vốn an toàn trên Give Back
              đến kiểm tra bài kêu gọi từ thiện, ủng hộ an toàn, mở chiến dịch minh bạch trong 5 phút, lập dự toán, tạo
              poster VietQR, rà soát Nghị định 93/2021, kiểm tra sao kê và tài trợ đối ứng CSR 1:1.
            </p>

            <nav aria-label="Chuyển nhanh tới từng hướng dẫn" className="mt-6">
              <ul className="flex flex-wrap gap-2 sm:gap-3">
                {PUBLIC_GUIDES.map((guide, index) => (
                  <li key={guide.id} className="min-w-0">
                    <a
                      href={`#${guide.id}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded border border-border bg-surface px-3.5 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:border-primary hover:bg-primary-soft hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
                    >
                      <span className="text-muted tabular-nums">{index + 1}.</span>
                      <span>{guide.shortLabel}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
      </section>

      {/* 10 Step-by-Step Progressive-Disclosure Guides (Crowdfunding Creator & Backer guides featured first) */}
      <section
        id="danh-sach-huong-dan"
        aria-labelledby="huong-dan-list-heading"
        className="container-page scroll-mt-24 pt-10 sm:pt-12 lg:pt-16"
      >
        <h2 id="huong-dan-list-heading" className="text-h2 text-balance">
          {PUBLIC_GUIDES.length} hướng dẫn thực hành theo đúng nhu cầu của bạn
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Mỗi hướng dẫn gồm 4 bước ngắn gọn, kèm danh sách lưu ý mở rộng ngay bên dưới và lối tắt tới công cụ miễn phí.
        </p>

        <GuidesDirectoryFilter>
          <div className="grid gap-6 lg:grid-cols-2">
            {PUBLIC_GUIDES.map((guide, guideIndex) => {
              const isFeatured = guide.id === "goi-von-cong-dong" || guide.id === "nguoi-ung-ho-goi-von"
              return (
                <article
                  key={guide.id}
                  id={guide.id}
                  aria-labelledby={`guide-heading-${guide.id}`}
                  className={
                    isFeatured
                      ? "flex min-w-0 scroll-mt-24 flex-col card border-primary/40 p-4 sm:p-6"
                      : "flex min-w-0 scroll-mt-24 flex-col card p-4 sm:p-6"
                  }
                  data-guide-card={guide.id}
                  data-guide-featured={isFeatured ? "true" : undefined}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                        {renderGuideIcon(guide.icon)}
                      </span>
                      <Badge tone={isFeatured ? "brand" : "neutral"} wrap>
                        {isFeatured
                          ? `Nổi bật · Hướng dẫn ${guideIndex + 1} · ${guide.audienceLabel}`
                          : `Hướng dẫn ${guideIndex + 1} · ${guide.audienceLabel}`}
                      </Badge>
                    </div>
                    <span className="text-sm text-muted tabular-nums">
                      {guide.steps.length} bước · {guide.estimatedTimeVi}
                    </span>
                  </div>

                  <h3 id={`guide-heading-${guide.id}`} className="mt-4 text-h3 text-fg">
                    {guide.title}
                  </h3>
                  <p className="mt-2 max-w-[68ch] text-sm text-muted">{guide.summary}</p>

                  <ol className="mt-4 space-y-3">
                    {guide.steps.map((step, stepIndex) => (
                      <li
                        key={step.id}
                        id={`${guide.id}-${step.id}`}
                        className="flex min-w-0 scroll-mt-24 items-start gap-3"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-surface text-xs font-semibold text-fg tabular-nums"
                        >
                          {stepIndex + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-fg">{step.title}</p>
                          <p className="mt-0.5 max-w-[68ch] text-sm text-muted">{step.summary}</p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  <details className="group/checklist mt-4 border-t border-border pt-2" data-guide-details={guide.id}>
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded py-2 text-left text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 break-words">{guide.checklistSummary}</span>
                      <ChevronDownIcon
                        width={18}
                        height={18}
                        className="shrink-0 text-primary transition-transform duration-150 group-open/checklist:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <ul className="mt-1 list-disc space-y-2 pb-2 pl-5 text-sm text-muted">
                      {guide.checklistItems.map((item) => (
                        <li key={item} className="max-w-[68ch]">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </details>

                  <div className="mt-auto flex flex-col gap-2 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
                    <ButtonLink href={guide.primaryAction.href} variant="secondary" className="min-h-11 max-sm:w-full">
                      {guide.primaryAction.label}
                    </ButtonLink>
                    {guide.secondaryActions.map((action) => (
                      <Link
                        key={action.href}
                        href={action.href}
                        className="inline-flex min-h-11 items-center justify-center text-sm link sm:justify-start"
                      >
                        {action.label}
                      </Link>
                    ))}
                    <Link
                      href={publicGuideHref(guide.id)}
                      aria-label={`Đọc trang hướng dẫn đầy đủ → (${guide.shortLabel})`}
                      data-guide-detail-link={guide.id}
                      className="inline-flex min-h-11 items-center justify-center text-sm link font-medium sm:justify-start"
                    >
                      Đọc trang hướng dẫn đầy đủ →
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        </GuidesDirectoryFilter>
      </section>

      {/* Progressive-Disclosure FAQ (<details>) matching FAQPage JSON-LD */}
      <section
        id="hoi-dap-huong-dan"
        aria-labelledby="huong-dan-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="huong-dan-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp khi dùng Give.vn
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về chi phí, dòng tiền trực tiếp và quyền riêng tư theo Nghị định 13/2023/NĐ-CP.
        </p>

        <div className="mt-6 divide-y divide-border card" data-guide-faq>
          {PUBLIC_GUIDES_FAQS.map((item) => (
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
                <p className="max-w-[68ch] text-base break-words text-fg">{item.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      {/* Bottom Calm Conversion Strip (strictly 1 .btn-primary) */}
      <section
        aria-labelledby="huong-dan-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="huong-dan-next-steps-heading" className="text-h2 text-balance">
            Thực hành thiện nguyện minh bạch ngay hôm nay
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Toàn bộ công cụ kiểm tra, rà soát Nghị định 93 và kiểm tra sao kê đều miễn phí, không thu phí nền tảng và
            tiền ủng hộ đi thẳng vào tài khoản chiến dịch.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/du-toan-goi-von" size="lg" className="max-sm:w-full">
              Dự toán gọi vốn cộng đồng
            </ButtonLink>
            <Link href="/nha-sang-tao" className="inline-flex min-h-11 items-center justify-center link">
              Nhà sáng tạo tiên phong
            </Link>
            <Link href="/kiem-tra" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra bài kêu gọi miễn phí
            </Link>
            <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center justify-center link">
              Tạo chiến dịch minh bạch
            </Link>
            <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center justify-center link">
              Tự kiểm tra Nghị định 93
            </Link>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Kiểm tra sao kê cục bộ
            </Link>
            <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
              Tài trợ đối ứng CSR 1:1
            </Link>
            <Link href="/tro-ly" className="inline-flex min-h-11 items-center justify-center link">
              Hỏi Trợ lý AI Give
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
