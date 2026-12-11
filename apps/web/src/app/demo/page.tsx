import type { Metadata } from "next"
import Link from "next/link"

import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { CheckBadgeIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { Separator } from "@/components/ui/Separator"
import { DEMO_CAMPAIGN, DEMO_DISCLAIMER_BODY, DEMO_DISCLAIMER_TITLE } from "@/lib/demo-campaign"
import { formatDateTime, formatVnd, progressPercent } from "@/lib/format"

import { DemoShowcase } from "./DemoShowcase"

const PAGE_TITLE = "Trải nghiệm 60 giây · Chiến dịch mẫu Nước sạch Vùng cao Bản Mây"
const PAGE_DESCRIPTION =
  "Trải nghiệm trực tiếp cơ chế minh bạch của Give.vn trong 60 giây với dữ liệu minh họa: mô phỏng tài trợ đối ứng CSR 1:1, lọc sao kê ngân hàng tức thì, chứng từ giải ngân theo mốc và mẫu Hồ sơ Nghị định 93/2021."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/demo" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/demo",
  },
}

/**
 * Interactive 60-Second Showcase Demo page (`/demo`, DOS/Give#520).
 *
 * Strict invariants:
 * - Zero database queries (100% pure in-memory illustrative dataset).
 * - Unmistakable top & bottom demo non-payment Callout disclosures.
 * - Single `container-page`, semantic tokens only, zero nested bordered cards,
 *   1 primary CTA per screen region, sequential heading hierarchy (`h1` -> `h2` -> `h3` -> `h4`).
 */
export default function DemoPage() {
  const { overview } = DEMO_CAMPAIGN
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const disbursedPct = progressPercent(overview.disbursedVnd, overview.totalResourcesVnd)

  return (
    <>
      {/* Hero section */}
      <section className="border-b border-border">
        <div className="container-page pt-12 pb-16 sm:pt-16 lg:py-24">
          <div className="min-w-0">
            <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
              Trải nghiệm 60 giây · Dữ liệu minh họa
            </Badge>
            <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{overview.title}</h1>
            <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">
              Khám phá trọn vẹn vòng lặp minh bạch tài chính trên Give.vn ngay tại đây mà không cần đăng nhập: thử mô
              phỏng tài trợ đối ứng CSR 1:1, lọc sao kê đối soát tức thì, kiểm tra chứng từ giải ngân theo mốc và xem
              trước Hồ sơ Nghị định 93/2021.
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
              <ButtonLink href="#trai-nghiem" size="lg" className="max-sm:w-full">
                Bắt đầu trải nghiệm
              </ButtonLink>
              <Link href="/demo/statement-checker" className="inline-flex min-h-11 items-center justify-center link">
                Thử đối soát file sao kê ngân hàng
              </Link>
              <Link href="/for-sponsors" className="inline-flex min-h-11 items-center justify-center link">
                Tài trợ đối ứng CSR
              </Link>
            </div>

            <Callout tone="warning" title={DEMO_DISCLAIMER_TITLE} data-demo-top-disclaimer className="mt-8">
              <p className="max-w-[68ch] text-sm text-fg">{DEMO_DISCLAIMER_BODY}</p>
            </Callout>
          </div>
        </div>
      </section>

      {/* Campaign progress snapshot */}
      <section aria-labelledby="demo-snapshot-heading" className="container-page pt-16 lg:pt-24">
        <h2 id="demo-snapshot-heading" className="text-h2">
          Tổng quan tiến độ &amp; dòng tiền minh họa
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Toàn bộ số liệu bên dưới khớp chính xác từng đồng giữa tổng nguồn lực, 12 giao dịch sao kê, 3 mốc giải ngân và
          Hồ sơ Nghị định 93/2021.
        </p>

        <Card data-demo-progress-snapshot className="mt-6">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand" icon={<CheckBadgeIcon width={14} height={14} />}>
                  {overview.organizerKindLabel}
                </Badge>
                <Badge tone="neutral">{overview.periodLabel}</Badge>
              </div>
              <span className="text-sm text-muted tabular-nums">
                Cập nhật mẫu: {formatDateTime(overview.lastStatementAt)}
              </span>
            </div>
            <CardTitle as="h3">{overview.organizerName}</CardTitle>
            <CardDescription>{overview.locationLabel}</CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-figure text-fg tabular-nums">
                  {formatVnd(overview.totalResourcesVnd)}{" "}
                  <span className="text-base font-normal text-muted">
                    / mục tiêu {formatVnd(overview.goalVnd)} ({goalPct}%)
                  </span>
                </p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary tabular-nums">
                  <ShieldIcon width={16} height={16} />
                  <span>100% dòng tiền công khai · 11/12 khớp tự động, {overview.needsReviewCount} cần đối soát</span>
                </span>
              </div>

              <ProgressBar percent={goalPct} label={`Tiến độ nguồn lực chiến dịch mẫu: ${goalPct}%`} size="md" />
            </div>

            <Separator />

            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Cộng đồng quyên góp</dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatVnd(overview.communityRaisedVnd)}
                </dd>
                <p className="mt-1 text-sm text-muted tabular-nums">{overview.supportersCount} lượt ủng hộ trực tiếp</p>
              </div>

              <div className="min-w-0 rounded-md bg-primary-soft p-4">
                <dt className="text-sm font-medium text-primary">Doanh nghiệp đối ứng 1:1</dt>
                <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">
                  {formatVnd(overview.sponsorMatchedVnd)}
                </dd>
                <p className="mt-1 text-sm text-fg">Thực nhận &amp; đối soát sao kê</p>
              </div>

              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Đã giải ngân theo mốc</dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">{formatVnd(overview.disbursedVnd)}</dd>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {disbursedPct}% · {overview.evidenceDocumentCount} chứng từ · {overview.unexplainedOutCount} chưa giải
                  trình
                </p>
              </div>

              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Tồn quỹ minh bạch</dt>
                <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">{formatVnd(overview.remainingVnd)}</dd>
                <p className="mt-1 text-sm text-muted">Lưu nguyên trạng trên tài khoản riêng</p>
              </div>
            </dl>
          </CardContent>
        </Card>
      </section>

      {/* Interactive 4-tab showcase */}
      <section
        id="trai-nghiem"
        aria-labelledby="demo-interactive-heading"
        className="container-page scroll-mt-24 pt-16 lg:pt-24"
      >
        <h2 id="demo-interactive-heading" className="text-h2">
          Trải nghiệm 4 bước minh bạch trong 60 giây
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Chuyển qua từng thẻ bên dưới để thử tính đối ứng 1:1, lọc sao kê ngân hàng theo thời gian thực, kiểm tra chứng
          từ theo mốc và xem cấu trúc Hồ sơ Nghị định 93/2021.
        </p>

        <div className="mt-6">
          <DemoShowcase dataset={DEMO_CAMPAIGN} />
        </div>
      </section>

      {/* Bottom conversion strip + bottom disclaimer */}
      <section
        aria-labelledby="demo-next-steps-heading"
        className="mt-16 border-t border-border bg-surface lg:mt-24 print:hidden"
      >
        <div className="container-page py-16 lg:py-24">
          <h2 id="demo-next-steps-heading" className="text-h2">
            Sẵn sàng áp dụng chuẩn minh bạch này cho chiến dịch thật?
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Khởi tạo chiến dịch miễn phí không trích phí từ thiện, tự kiểm thử file sao kê ngân hàng Việt Nam 100% trên
            trình duyệt không tải lên máy chủ, hoặc đồng hành cùng Give.vn cho chương trình tài trợ đối ứng CSR 1:1.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <ButtonLink href="/start" size="lg" className="max-sm:w-full">
              Tạo chiến dịch thật miễn phí
            </ButtonLink>
            <Link href="/demo/statement-checker" className="inline-flex min-h-11 items-center justify-center link">
              Thử đối soát file sao kê ngân hàng
            </Link>
            <Link href="/for-sponsors" className="inline-flex min-h-11 items-center justify-center link">
              Đăng ký tài trợ đối ứng CSR
            </Link>
            <Link href="/for-organizers" className="inline-flex min-h-11 items-center justify-center link">
              Xem gói dành cho Tổ chức
            </Link>
          </div>

          <Callout tone="warning" title={DEMO_DISCLAIMER_TITLE} data-demo-bottom-disclaimer className="mt-8">
            <p className="max-w-[68ch] text-sm text-fg">{DEMO_DISCLAIMER_BODY}</p>
          </Callout>
        </div>
      </section>
    </>
  )
}
