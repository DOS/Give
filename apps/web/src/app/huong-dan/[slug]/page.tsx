import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import {
  BankIcon,
  CheckIcon,
  ChevronDownIcon,
  HeartIcon,
  LedgerIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { safeJsonLd } from "@/lib/jsonld"
import {
  buildPublicGuideDetailJsonLd,
  findPublicGuideBySlug,
  getRelatedPublicGuides,
  PUBLIC_GUIDE_SLUGS,
  PUBLIC_GUIDES,
  publicGuideHref,
  type PublicGuideAction,
  type PublicGuideIconKey,
  type PublicGuideId,
} from "@/lib/public-guides"

export const dynamicParams = false

export function generateStaticParams(): Array<{ slug: PublicGuideId }> {
  return PUBLIC_GUIDE_SLUGS.map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const guide = findPublicGuideBySlug(slug)
  if (!guide) {
    return {
      title: "Không tìm thấy hướng dẫn",
      robots: { index: false, follow: false },
    }
  }

  const canonicalPath = publicGuideHref(guide.id)
  const ogImagePath = `${canonicalPath}/opengraph-image`
  const ogImageAlt = `${guide.seoTitle} · Give.vn`
  return {
    title: guide.seoTitle,
    description: guide.seoDescription,
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${guide.seoTitle} · Give`,
      description: guide.seoDescription,
      url: canonicalPath,
      images: [
        {
          url: ogImagePath,
          width: 1200,
          height: 630,
          alt: ogImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${guide.seoTitle} · Give`,
      description: guide.seoDescription,
      images: [ogImagePath],
    },
  }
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
  }
}

function collectSecondaryLinks(
  toolHref: string,
  primaryAction: PublicGuideAction,
  secondaryActions: readonly PublicGuideAction[]
): PublicGuideAction[] {
  const seen = new Set<string>([toolHref])
  const links: PublicGuideAction[] = []
  for (const action of [primaryAction, ...secondaryActions]) {
    if (seen.has(action.href)) continue
    seen.add(action.href)
    links.push(action)
  }
  return links
}

/**
 * Dedicated Vietnamese Organic SEO Guide Detail page (`/huong-dan/[slug]`,
 * Give v106B, DOS/Give#1447).
 *
 * Strict invariants:
 * - Zero DB queries, zero AI Gateway calls, zero client JS required.
 * - Enumerates all 6 canonical slugs via `generateStaticParams()` with
 *   `dynamicParams = false` and `notFound()` guard (note: `RootLayout` reads
 *   `headers()`/`getSession()` for CSP and session chrome, so requests render
 *   dynamically with zero DB lookups in this route segment).
 * - Single `container-page`, Give semantic tokens only, zero raw Tailwind palette
 *   classes, zero `rounded-full` pills, zero nested `.card .card` borders,
 *   strictly 1 `.btn-primary` CTA linking directly to the matching Give.vn tool.
 * - Sequential heading hierarchy (`h1 -> h2 -> h3`), progressive disclosure via
 *   native `<details>`/`<summary>`, and Decree-13-safe `BreadcrumbList` + `HowTo`
 *   + `FAQPage` JSON-LD serialized via `safeJsonLd()`.
 */
export default async function PublicGuideDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const guide = findPublicGuideBySlug(slug)
  if (!guide) notFound()

  const jsonLd = buildPublicGuideDetailJsonLd(guide)
  const secondaryLinks = collectSecondaryLinks(guide.toolAction.href, guide.primaryAction, guide.secondaryActions)
  const relatedGuides = getRelatedPublicGuides(guide)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />

      {/* Breadcrumb + Editorial Guide Hero + Single Primary Tool CTA */}
      <section aria-labelledby="guide-detail-heading" className="border-b border-border">
        <div className="container-page pt-6 pb-8 sm:pt-8 sm:pb-12 lg:pb-16">
          <nav aria-label="Đường dẫn" className="text-sm text-muted">
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <li>
                <Link href="/" className="inline-flex min-h-11 items-center hover:text-fg hover:underline">
                  Trang chủ
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href="/huong-dan" className="inline-flex min-h-11 items-center hover:text-fg hover:underline">
                  Hướng dẫn
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="min-w-0 break-words text-fg">
                {guide.title}
              </li>
            </ol>
          </nav>

          <div className="mt-4 min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                {renderGuideIcon(guide.icon)}
              </span>
              <Badge tone="brand" wrap>
                {guide.audienceLabel} · Miễn phí
              </Badge>
              <span className="text-sm text-muted tabular-nums">
                {guide.steps.length} bước · {guide.estimatedTimeVi}
              </span>
            </div>

            <h1
              id="guide-detail-heading"
              className="mt-4 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1"
            >
              {guide.title}
            </h1>
            <p className="mt-3 max-w-[68ch] text-muted sm:mt-4">{guide.summary}</p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <ButtonLink href={guide.toolAction.href} size="lg" className="max-sm:w-full">
                {guide.toolAction.label}
              </ButtonLink>
              {secondaryLinks.map((action) => (
                <Link
                  key={action.href}
                  href={action.href}
                  className="inline-flex min-h-11 items-center justify-center link sm:justify-start"
                >
                  {action.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Step-by-step Action Checklist */}
      <section
        id="cac-buoc-thuc-hien"
        aria-labelledby="guide-steps-heading"
        className="container-page scroll-mt-24 pt-12 lg:pt-16"
      >
        <h2 id="guide-steps-heading" className="text-h2 text-balance">
          4 bước thực hiện chi tiết
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Thực hiện lần lượt từng bước để bảo đảm minh bạch dòng tiền và an toàn thông tin cá nhân.
        </p>

        <ol className="mt-6 grid gap-4 md:grid-cols-2 lg:gap-6" data-guide-steps>
          {guide.steps.map((step, index) => (
            <li key={step.id} id={step.id} className="min-w-0 scroll-mt-24 card p-4 sm:p-6">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded bg-primary-soft text-sm font-semibold text-primary tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="text-h3 text-fg">{step.title}</h3>
                  <p className="mt-2 max-w-[68ch] text-base text-muted">{step.summary}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Checklist & Important Notes Panel (surface fill, zero border, zero nested cards) */}
      <section
        id="luu-y-quan-trong"
        aria-labelledby="guide-checklist-heading"
        className="container-page scroll-mt-24 pt-12 lg:pt-16"
      >
        <h2 id="guide-checklist-heading" className="text-h2 text-balance">
          Danh sách kiểm tra &amp; lưu ý quan trọng
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">{guide.checklistSummary}</p>

        <div className="mt-6 rounded-md bg-surface p-4 sm:p-6" data-guide-checklist>
          <ul className="space-y-3">
            {guide.checklistItems.map((item) => (
              <li key={item} className="flex min-w-0 items-start gap-3">
                <CheckIcon width={18} height={18} className="mt-1 shrink-0 text-primary" />
                <p className="max-w-[68ch] min-w-0 text-base text-fg">{item}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Topic-Specific FAQ (<details>) matching FAQPage JSON-LD */}
      <section id="hoi-dap" aria-labelledby="guide-faq-heading" className="container-page scroll-mt-24 pt-12 lg:pt-16">
        <h2 id="guide-faq-heading" className="text-h2 text-balance text-fg">
          Câu hỏi thường gặp
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh các thắc mắc phổ biến liên quan trực tiếp đến chủ đề này.
        </p>

        <div className="mt-6 divide-y divide-border card" data-guide-detail-faq>
          {guide.faqs.map((item) => (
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

      {/* Related Guides Band (1/2/3 col grid per DESIGN.md 2.2) */}
      <section aria-labelledby="guide-related-heading" className="mt-16 border-t border-border bg-surface lg:mt-24">
        <div className="container-page py-12 lg:py-16">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="guide-related-heading" className="text-h2 text-balance">
              Hướng dẫn liên quan khác
            </h2>
            <Link href="/huong-dan" className="inline-flex min-h-11 items-center text-sm link">
              Xem tất cả {PUBLIC_GUIDES.length} hướng dẫn
            </Link>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6" data-related-guides>
            {relatedGuides.map((related) => (
              <Link
                key={related.id}
                href={publicGuideHref(related.id)}
                data-related-guide={related.id}
                className="group flex min-w-0 flex-col card p-4 transition-[border-color,box-shadow] duration-150 hover:border-primary hover:shadow-card-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:p-6"
              >
                <span className="text-sm font-medium text-muted">{related.audienceLabel}</span>
                <h3 className="mt-2 text-h3 text-fg transition-colors duration-150 group-hover:text-primary motion-reduce:transition-none">
                  {related.shortLabel}
                </h3>
                <p className="mt-2 text-sm text-muted">{related.summary}</p>
                <span className="mt-auto inline-flex min-h-11 items-end pt-3 text-sm font-semibold text-primary">
                  Đọc hướng dẫn →
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
