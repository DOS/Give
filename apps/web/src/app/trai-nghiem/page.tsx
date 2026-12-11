import type { Metadata } from "next"
import Link from "next/link"

import { TypeBadge } from "@/components/badges"
import { SampleProjectCover } from "@/components/demo/SampleProjectCover"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { CheckBadgeIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { Separator } from "@/components/ui/Separator"
import {
  DEMO_DISCLAIMER_BODY,
  DEMO_DISCLAIMER_TITLE,
  demoCampaignHref,
  getDemoCampaignBySlug,
  SAMPLE_CAMPAIGNS,
  type DemoProjectSlug,
} from "@/lib/demo-campaign"
import { formatDateTime, formatVnd, progressPercent } from "@/lib/format"
import { cn } from "@/lib/utils"

import { DemoShowcase } from "./DemoShowcase"

const PAGE_TITLE = "Trải nghiệm 60 giây · Chiến dịch mẫu Nước sạch Vùng cao Bản Mây"
const PAGE_DESCRIPTION =
  "Trải nghiệm trực tiếp cơ chế minh bạch của Give.vn trong 60 giây với dữ liệu minh họa: mô phỏng tài trợ đối ứng CSR 1:1, lọc sao kê ngân hàng tức thì, chứng từ giải ngân theo mốc và mẫu Hồ sơ Nghị định 93/2021."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/trai-nghiem" },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: `${PAGE_TITLE} · Give`,
    description: PAGE_DESCRIPTION,
    url: "/trai-nghiem",
  },
}

const SWITCHER_LABELS: Readonly<Record<DemoProjectSlug, string>> = {
  "nuoc-sach-ban-may": "Nước sạch Bản Mây",
  "bua-com-vung-cao": "Bữa cơm Mường Tè",
  "nhip-cau-dan-sinh": "Cầu treo Nậm Păm",
  "anh-sang-hoc-duong": "Ánh sáng học đường",
  "ky-su-dai-viet": "Kỳ Sử Đại Việt",
  "lang-gom-cham": "Gốm Chăm Bàu Trúc",
}

/**
 * Interactive 60-Second Multi-Project Showcase Demo page (`/trai-nghiem?du-an=<slug>`,
 * DOS/Give#520 & #536).
 *
 * Strict invariants:
 * - Zero database queries (100% pure in-memory illustrative datasets).
 * - Unmistakable top & bottom demo non-payment Callout disclosures.
 * - Single `container-page`, semantic tokens only, zero nested bordered cards,
 *   1 primary CTA per screen region, sequential heading hierarchy (`h1` -> `h2` -> `h3` -> `h4`).
 */
export default async function DemoPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolved = searchParams ? await searchParams : {}
  const rawSlug = Array.isArray(resolved["du-an"]) ? resolved["du-an"][0] : resolved["du-an"]
  const dataset = getDemoCampaignBySlug(rawSlug)
  const { overview, statementRows, milestones, rewardTiers } = dataset
  const isGive = overview.type === "give"
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const disbursedPct = progressPercent(overview.disbursedVnd, overview.totalResourcesVnd)
  const reconciledCount = statementRows.filter((r) => r.reconciliationStatus === "reconciled").length

  return (
    <>
      {/* Hero section + 6-project switcher */}
      <section className="border-b border-border">
        <div className="container-page pt-8 pb-16 sm:pt-12 lg:pt-16 lg:pb-24">
          {/* 6-Project Switcher bar */}
          <div className="pb-6">
            <p className="text-sm font-medium text-muted">Chọn dự án mẫu để trải nghiệm (4 từ thiện · 2 sáng tạo):</p>
            <ScrollRow ringRoom wrapClassName="mt-2 -my-1" className="gap-2 py-1">
              <nav aria-label="Chọn dự án mẫu minh họa" data-demo-project-switcher className="flex items-center gap-2">
                {SAMPLE_CAMPAIGNS.map((project) => {
                  const active = project.overview.slug === overview.slug
                  const isProjectBack = project.overview.type === "back"
                  return (
                    <Link
                      key={project.overview.slug}
                      href={demoCampaignHref(project.overview.slug)}
                      aria-current={active ? "page" : undefined}
                      data-demo-switcher-item={project.overview.slug}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center gap-2 rounded px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                        active
                          ? isProjectBack
                            ? "bg-accent-soft text-accent"
                            : "bg-primary-soft text-primary"
                          : "bg-surface text-fg hover:bg-border"
                      )}
                    >
                      <span
                        className={cn("size-2 shrink-0 rounded-[2px]", isProjectBack ? "bg-accent" : "bg-primary")}
                        aria-hidden="true"
                      />
                      <span>{SWITCHER_LABELS[project.overview.slug]}</span>
                    </Link>
                  )
                })}
              </nav>
            </ScrollRow>
          </div>

          <div className="grid-page items-center gap-y-8">
            <div className="col-span-full min-w-0 lg:col-span-8">
              <div className="flex flex-wrap items-center gap-2">
                <TypeBadge type={overview.type} />
                <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
                  Trải nghiệm 60 giây · Dữ liệu minh họa
                </Badge>
              </div>
              <h1 className="mt-4 max-w-[26ch] text-h1-phone tracking-tight sm:text-h1">{overview.title}</h1>
              <p className="mt-4 max-w-[68ch] text-muted sm:mt-6">{overview.summary}</p>
              <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
                <ButtonLink href="#trai-nghiem" size="lg" className="max-sm:w-full">
                  Bắt đầu trải nghiệm
                </ButtonLink>
                <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
                  Thử đối soát file sao kê ngân hàng
                </Link>
                <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
                  Tài trợ đối ứng CSR
                </Link>
              </div>
            </div>

            <div className="col-span-full min-w-0 lg:col-span-4 lg:col-start-9">
              <div className="overflow-hidden rounded-md border border-border bg-raised">
                <SampleProjectCover slug={overview.slug} />
              </div>
            </div>
          </div>

          <Callout tone="warning" title={DEMO_DISCLAIMER_TITLE} data-demo-top-disclaimer className="mt-8">
            <p className="max-w-[68ch] text-sm text-fg">{DEMO_DISCLAIMER_BODY}</p>
          </Callout>
        </div>
      </section>

      {/* Campaign progress snapshot */}
      <section aria-labelledby="demo-snapshot-heading" className="container-page pt-16 lg:pt-24">
        <h2 id="demo-snapshot-heading" className="text-h2">
          Tổng quan tiến độ &amp; dòng tiền minh họa
        </h2>
        <p className="mt-2 max-w-[68ch] text-muted">
          Toàn bộ số liệu bên dưới khớp chính xác từng đồng giữa tổng nguồn lực, {statementRows.length} giao dịch sao
          kê, {milestones.length} mốc giải ngân và{" "}
          {isGive ? "Hồ sơ Nghị định 93/2021" : "Báo cáo minh bạch dự án sáng tạo"}.
        </p>

        <Card data-demo-progress-snapshot className="mt-6">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={isGive ? "brand" : "accent"} icon={<CheckBadgeIcon width={14} height={14} />}>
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
                  <span>
                    100% dòng tiền công khai · {reconciledCount}/{statementRows.length} khớp tự động,{" "}
                    {overview.needsReviewCount} cần đối soát
                  </span>
                </span>
              </div>

              <ProgressBar
                percent={goalPct}
                label={`Tiến độ nguồn lực dự án mẫu ${overview.shortTitle}: ${goalPct}%`}
                size="md"
              />
            </div>

            <Separator />

            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">
                  {isGive ? "Cộng đồng quyên góp" : "Cộng đồng cam kết"}
                </dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatVnd(overview.communityRaisedVnd)}
                </dd>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {overview.supportersCount} {isGive ? "lượt ủng hộ trực tiếp" : "người đồng hành"}
                </p>
              </div>

              {isGive ? (
                <div className="min-w-0 rounded-md bg-primary-soft p-4">
                  <dt className="text-sm font-medium text-primary">Doanh nghiệp đối ứng 1:1</dt>
                  <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">
                    {formatVnd(overview.sponsorMatchedVnd)}
                  </dd>
                  <p className="mt-1 text-sm text-fg">
                    {overview.sponsorMatchedVnd > 0
                      ? "Thực nhận & đối soát sao kê"
                      : "Sẵn sàng kích hoạt đối ứng CSR 1:1"}
                  </p>
                </div>
              ) : (
                <div className="min-w-0 rounded-md bg-accent-soft p-4">
                  <dt className="text-sm font-medium text-accent">Gói quà tri ân</dt>
                  <dd className="mt-1 text-h3 font-bold text-accent tabular-nums">
                    {rewardTiers.length} gói đồng hành
                  </dd>
                  <p className="mt-1 text-sm text-fg">Chỉ chuyển tiền khi đạt mục tiêu</p>
                </div>
              )}

              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">
                  {isGive ? "Đã giải ngân theo mốc" : "Đã giải ngân sản xuất"}
                </dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">{formatVnd(overview.disbursedVnd)}</dd>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {disbursedPct}% · {overview.evidenceDocumentCount} chứng từ · {overview.unexplainedOutCount} chưa giải
                  trình
                </p>
              </div>

              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Tồn quỹ minh bạch</dt>
                <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">{formatVnd(overview.remainingVnd)}</dd>
                <p className="mt-1 text-sm text-muted">
                  {overview.remainingVnd === 0
                    ? "Đã giải ngân & quyết toán 100%"
                    : "Lưu nguyên trạng trên tài khoản riêng"}
                </p>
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
          {isGive
            ? "Chuyển qua từng thẻ bên dưới để thử tính đối ứng 1:1, lọc sao kê ngân hàng theo thời gian thực, kiểm tra chứng từ theo mốc và xem cấu trúc Hồ sơ Nghị định 93/2021."
            : "Chuyển qua từng thẻ bên dưới để chọn gói quà tri ân mẫu, lọc sao kê minh bạch, kiểm tra chứng từ sản xuất theo mốc và xem báo cáo minh bạch dự án."}
        </p>

        <div className="mt-6">
          <DemoShowcase key={overview.slug} dataset={dataset} />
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
            <ButtonLink href="/tao-chien-dich" size="lg" className="max-sm:w-full">
              Tạo chiến dịch thật miễn phí
            </ButtonLink>
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center justify-center link">
              Thử đối soát file sao kê ngân hàng
            </Link>
            <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center justify-center link">
              Đăng ký tài trợ đối ứng CSR
            </Link>
            <Link href="/don-vi-to-chuc" className="inline-flex min-h-11 items-center justify-center link">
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
