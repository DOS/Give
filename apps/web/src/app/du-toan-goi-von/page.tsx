import type { Metadata } from "next"
import Link from "next/link"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { LedgerIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { siteOrigin } from "@/lib/auth/origin"
import { buildCrowdfundingHowToJsonLd, CROWDFUNDING_CALCULATOR_FAQS } from "@/lib/crowdfunding-calculator"
import { parseFoundingCreatorVertical, parseOptionalFoundingCreatorVertical } from "@/lib/founding-creator-verticals"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { buildBreadcrumbListJsonLd, buildFaqPageJsonLd, buildWebApplicationJsonLd, safeJsonLd } from "@/lib/jsonld"

import { CrowdfundingCalculatorClient } from "./CrowdfundingCalculatorClient"

const PAGE_TITLE = "Dự toán gọi vốn cộng đồng, phí ship & điểm hòa vốn"
const PAGE_DESCRIPTION =
  "Công cụ tính ngân sách gọi vốn cộng đồng miễn phí 100% trên trình duyệt cho creator Việt Nam: nhập MOQ, chi phí sản xuất, phí ship nội địa (GHTK, GHN, Viettel Post tham khảo), tính số suất hòa vốn, thang giá Early Bird/Combo, so sánh Give.vn 0% phí vs nền tảng quốc tế và xuất CSV/Excel."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/du-toan-goi-von" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/du-toan-goi-von",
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

export interface CrowdfundingCalculatorPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Browser-local Creator Crowdfunding Budget, Shipping & Break-Even Calculator
 * (`/du-toan-goi-von`, Give v139C, DOS/Give#1810; `?vertical=` preset hydration
 * in Give v142D, DOS/Give#1851).
 *
 * Strict invariants:
 * - Zero DB calls, zero network calls, zero `Set-Cookie`, 0 đồng AI spend.
 * - Single `container-page`, Give semantic tokens only, zero nested bordered cards,
 *   zero U+2014 em-dashes in rendered copy, neutral tax disclaimer per #1208.
 */
export default async function CrowdfundingCalculatorPage({ searchParams }: CrowdfundingCalculatorPageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined
  const matchedVertical = parseOptionalFoundingCreatorVertical(resolvedSearchParams?.vertical)
  const initialVertical = matchedVertical ? parseFoundingCreatorVertical(matchedVertical) : null
  const canonicalOrigin = sanitizeGiveShareOrigin(siteOrigin())
  const webAppJsonLd = buildWebApplicationJsonLd({
    origin: canonicalOrigin,
    path: "/du-toan-goi-von",
    name: PAGE_TITLE,
    alternateName: "Máy tính ngân sách gọi vốn cộng đồng Give.vn",
    description: PAGE_DESCRIPTION,
    applicationCategory: "FinanceApplication",
  })
  const howToJsonLd = buildCrowdfundingHowToJsonLd(canonicalOrigin)
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(canonicalOrigin, [
    { name: "Trang chủ", path: "/" },
    { name: "Lập dự toán chiến dịch", path: "/du-toan" },
    { name: "Dự toán gọi vốn cộng đồng", path: "/du-toan-goi-von" },
  ])
  const faqJsonLd = buildFaqPageJsonLd(CROWDFUNDING_CALCULATOR_FAQS)

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webAppJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(howToJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}

      {/* Editorial Hero */}
      <section className="border-b border-border">
        <div className="container-page py-8 sm:py-12 lg:py-14">
          <div className="min-w-0">
            <Badge tone="accent" wrap icon={<LedgerIcon width={14} height={14} />}>
              Dự án sáng tạo · 100% trên trình duyệt
            </Badge>
            <h1 className="mt-3 max-w-[26ch] text-h1-phone tracking-tight text-balance sm:text-h1">{PAGE_TITLE}</h1>
            <div className="mt-3 flex items-start gap-2 sm:mt-4">
              <p className="max-w-[68ch] text-muted">
                Tính mục tiêu gọi vốn tối thiểu, phí ship nội địa, thang giá Early Bird/Combo và số tiền tiết kiệm với
                Give.vn 0% phí nền tảng.
              </p>
              <InfoTip label="Chi tiết công cụ dự toán gọi vốn cộng đồng" className="mt-0.5 shrink-0">
                Mọi phép tính dùng số nguyên VND ngay trên trình duyệt, không gọi mạng, không đặt cookie và không gửi dữ
                liệu dự toán lên máy chủ.
              </InfoTip>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6 print:hidden">
              <ButtonLink href="#bang-tinh-goi-von" size="lg" className="max-sm:w-full">
                Bắt đầu tính dự toán
              </ButtonLink>
              <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
                Lập dự toán &amp; lộ trình giải ngân chung
              </Link>
              <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center justify-center link">
                Mở trình tạo chiến dịch
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main calculator workspace */}
      <section
        id="bang-tinh-goi-von"
        aria-labelledby="du-toan-goi-von-workspace-heading"
        className="container-page scroll-mt-24 pt-8 sm:pt-12 lg:pt-16"
      >
        <div className="flex items-center gap-2">
          <h2 id="du-toan-goi-von-workspace-heading" className="text-h2 text-balance">
            Bảng tính ngân sách, phí ship &amp; điểm hòa vốn
          </h2>
          <InfoTip
            id="du-toan-goi-von-workspace-info"
            label="Cách sử dụng bảng tính gọi vốn cộng đồng"
            variant="help"
            className="shrink-0"
          >
            Chọn mẫu dự án sáng tạo hoặc tự điền chi phí thực tế. Công cụ cập nhật tức thì mục tiêu tối thiểu, chênh
            lệch phí so với nền tảng quốc tế và thang giá 5 bậc.
          </InfoTip>
        </div>

        <div className="mt-4 sm:mt-6">
          <CrowdfundingCalculatorClient key={initialVertical ?? "default"} initialVertical={initialVertical} />
        </div>
      </section>

      {/* FAQ Accordion */}
      <section
        id="hoi-dap-du-toan-goi-von"
        aria-labelledby="du-toan-goi-von-faq-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="du-toan-goi-von-faq-heading" className="text-h2 text-fg">
          Câu hỏi thường gặp
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Giải đáp nhanh về cách tính hòa vốn, phí ship tham khảo, dự phòng thuế và so sánh phí nền tảng.
        </p>

        <Accordion type="multiple" className="mt-6 card">
          {CROWDFUNDING_CALCULATOR_FAQS.map((item) => (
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

      {/* Bottom conversion strip */}
      <section
        aria-labelledby="du-toan-goi-von-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="du-toan-goi-von-next-steps-heading" className="text-h2">
            Sẵn sàng khởi động dự án sáng tạo 0% phí nền tảng?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Nhận đóng góp trực tiếp qua VietQR về tài khoản của bạn, không giữ hộ tiền và công khai tiến độ minh bạch.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo dự án sáng tạo trên Give
            </ButtonLink>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center justify-center link">
              Lập dự toán &amp; lộ trình giải ngân
            </Link>
            <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center justify-center link">
              Tạo Poster VietQR
            </Link>
            <Link href="/minh-bach" className="inline-flex min-h-11 items-center justify-center link">
              Xem sổ cái minh bạch
            </Link>
            <Link
              href="/huong-dan/goi-von-cong-dong"
              data-guide-deep-link="goi-von-cong-dong"
              className="inline-flex min-h-11 items-center justify-center link print:hidden"
            >
              Đọc cẩm nang gọi vốn 30 ngày →
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
