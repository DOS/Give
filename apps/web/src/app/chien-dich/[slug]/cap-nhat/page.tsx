import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { ShareButtons } from "@/components/ShareButtons"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckBadgeIcon, CheckIcon, ChevronDownIcon, FlagIcon, LedgerIcon, ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import {
  buildCampaignUpdatesHubModel,
  buildUpdatesHubBreadcrumbJsonLd,
  buildUpdatesHubCollectionJsonLd,
  buildUpdatesHubMetadata,
  isValidCampaignSlug,
  parseUpdatesHubFilters,
  TYPE_BREADCRUMB_NAMES,
  type HubMoneySummary,
  type MilestoneExecutionItem,
  type MilestoneExecutionState,
  type MilestoneRoadmapSummary,
} from "@/lib/campaign-updates-hub"
import {
  discoveryHref,
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicCampaignVisible,
  isPublicStatus,
  listMilestones,
  listViewerCampaignUpdates,
  type PublicCampaign,
  type ViewerCampaignUpdate,
} from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { safeJsonLd } from "@/lib/jsonld"
import { getMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import { getCampaignTransparencySummary } from "@/lib/transparency"
import { isSessionRejected } from "@/server/contributions"

import { CampaignUpdatesCardExportButton } from "./CampaignUpdatesCardExportButton"
import { CampaignUpdatesTimeline } from "./CampaignUpdatesTimeline"
import { MilestoneExecutionTracker } from "./MilestoneExecutionTracker"
import { PrintUpdatesButton } from "./PrintUpdatesButton"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/chien-dich/[slug]/cap-nhat`
 * (DOS/Give#1337). Kept strictly static and route-local so `globals.css` stays
 * untouched while forcing dark-on-white ink, repeating table headers/footers,
 * clean update/milestone card pagination, unsticky full-width milestone roadmap,
 * and hidden breadcrumbs/nav/filter/share/pagination/permalink chrome.
 */
const CAMPAIGN_UPDATES_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-campaign-updates-hub] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    color-scheme: light;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "    padding-top: 8px !important;",
  "    padding-bottom: 12px !important;",
  "  }",
  "  [data-campaign-updates-hub] nav,",
  "  [data-campaign-updates-hub] [data-hub-nav-actions],",
  "  [data-campaign-updates-hub] [data-updates-hub-share],",
  "  [data-campaign-updates-hub] [data-updates-pagination],",
  "  [data-campaign-updates-hub] [data-mobile-milestone-roadmap],",
  "  [data-campaign-updates-hub] [data-update-item] button,",
  "  [data-campaign-updates-hub] [data-update-locked-teaser] a,",
  "  [data-campaign-updates-hub] [data-updates-empty] a,",
  "  [data-campaign-updates-hub] [data-updates-out-of-range] a,",
  "  [data-campaign-updates-hub] [data-updates-filtered-empty] a,",
  "  [data-campaign-updates-hub] [data-milestone-disbursement] a {",
  "    display: none !important;",
  "  }",
  "  [data-campaign-updates-hub] [data-updates-hub-layout] {",
  "    display: block !important;",
  "  }",
  "  [data-campaign-updates-hub] aside {",
  "    position: static !important;",
  "    margin-top: 16px !important;",
  "  }",
  "  [data-campaign-updates-hub] [data-desktop-milestone-roadmap] {",
  "    display: block !important;",
  "  }",
  "  [data-campaign-updates-hub] [data-updates-timeline] ol,",
  "  [data-campaign-updates-hub] [data-update-item],",
  "  [data-campaign-updates-hub] [data-update-body],",
  "  [data-campaign-updates-hub] [data-milestone-roadmap],",
  "  [data-campaign-updates-hub] [data-milestone-roadmap] ol {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-campaign-updates-hub] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-campaign-updates-hub] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-campaign-updates-hub] .overflow-x-auto,",
  '  [data-campaign-updates-hub] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "  }",
  "  [data-campaign-updates-hub] h1,",
  "  [data-campaign-updates-hub] h2,",
  "  [data-campaign-updates-hub] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-campaign-updates-hub] [data-prelaunch-banner],",
  "  [data-campaign-updates-hub] [data-money-summary-strip],",
  "  [data-campaign-updates-hub] [data-update-locked-teaser],",
  "  [data-campaign-updates-hub] [data-milestone-item],",
  "  [data-campaign-updates-hub] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const MOBILE_MILESTONE_BADGE: Record<MilestoneExecutionState, { label: string; tone: BadgeTone } | null> = {
  disbursed: { label: "Đã giải ngân", tone: "brand" },
  reached: { label: "Đã đạt mốc", tone: "brand" },
  in_progress: { label: "Mốc kế tiếp", tone: "info" },
  upcoming: { label: "Chưa đạt", tone: "neutral" },
  prelaunch: null,
  unavailable: null,
}

/**
 * Loads a publicly visible campaign (live/ended or opted-in future pre-launch)
 * via anonymous `dbAs()`. Validates `slug` strictly before touching DB and
 * fails closed on DB errors (rethrows to `error.tsx`).
 */
const loadPublicCampaign = cache(async (slug: string): Promise<PublicCampaign | null> => {
  if (!isValidCampaignSlug(slug)) return null
  const campaign = await getCampaignBySlug(dbAs(), slug)
  return campaign && isPublicCampaignVisible(campaign) ? campaign : null
})

function isAuthTokenRejected(error: unknown): boolean {
  if (isSessionRejected(error)) return true
  const code = (error as { code?: string } | null)?.code
  return typeof code === "string" && code.startsWith("PGRST30")
}

/**
 * Loads viewer-scoped published updates via `give.list_campaign_updates_for_viewer`:
 * - Uses the signed-in user's JWT when present so verified supporters, organizers,
 *   and staff see unlocked `backers` updates.
 * - If an expired/invalid JWT is rejected (`isSessionRejected` / `PGRST30*`),
 *   gracefully falls back to anonymous `dbAs()` instead of crashing a public page.
 * - Fails closed (rethrows to `error.tsx`) on all other DB/RPC errors rather than
 *   fabricating `0` updates.
 */
async function loadViewerUpdatesForHub(
  campaignId: string,
  token: string | undefined
): Promise<{ updates: ViewerCampaignUpdate[]; signedIn: boolean }> {
  if (token) {
    try {
      const updates = await listViewerCampaignUpdates(dbAs(token), campaignId)
      return { updates, signedIn: true }
    } catch (error: unknown) {
      if (isAuthTokenRejected(error)) {
        const updates = await listViewerCampaignUpdates(dbAs(), campaignId)
        return { updates, signedIn: false }
      }
      throw error
    }
  }
  const updates = await listViewerCampaignUpdates(dbAs(), campaignId)
  return { updates, signedIn: false }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const campaign = await loadPublicCampaign((await params).slug)
  return buildUpdatesHubMetadata(campaign)
}

/**
 * Public Campaign Journey, Milestone Roadmap & Updates Hub
 * (`/chien-dich/[slug]/cap-nhat`, DOS/Give#457).
 *
 * Security, privacy, SEO & money invariants:
 * - ZERO `dbService()`, ZERO PII (`organizer_id`, `review_note`, `author_id`, emails/phones).
 * - Strict slug validation (`SLUG_PATTERN`, `<= 80` chars) & `isPublicCampaignVisible` gate.
 * - Relies strictly on `list_campaign_updates_for_viewer` RPC redaction + expired-JWT
 *   anonymous fallback; fails closed on DB/RPC errors.
 * - Pre-launch (`approved`) campaigns strictly mask raised/disbursed/milestone monetary
 *   progress and hide statement/report links.
 * - Emits `BreadcrumbList` & `CollectionPage` JSON-LD strictly via `safeJsonLd()`.
 */
export default async function CampaignUpdatesHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ slug }, rawQuery] = await Promise.all([params, searchParams ? searchParams : Promise.resolve({})])
  const campaign = await loadPublicCampaign(slug)
  if (!campaign) notFound()

  const filters = parseUpdatesHubFilters(rawQuery)
  const isPublicLiveOrEnded = isPublicStatus(campaign.status)
  const anon = dbAs()

  const session = await getSession().catch(() => null)

  const [updatesResult, milestones, organizer, totals, transparency] = await Promise.all([
    loadViewerUpdatesForHub(campaign.id, session?.accessToken),
    listMilestones(anon, campaign.id),
    getPublicOrganizer(anon, campaign.id).catch(() => null),
    isPublicLiveOrEnded ? getMoneyTotals(anon, campaign.id).catch(() => null) : Promise.resolve(null),
    isPublicLiveOrEnded ? getCampaignTransparencySummary(anon, campaign.id).catch(() => null) : Promise.resolve(null),
  ])

  const model = buildCampaignUpdatesHubModel({
    campaign,
    organizer,
    milestones,
    updates: updatesResult.updates,
    totals,
    transparency,
    filters,
    signedIn: updatesResult.signedIn,
  })

  const origin = siteOrigin()
  const breadcrumbJsonLd = buildUpdatesHubBreadcrumbJsonLd({ origin, campaign })
  const collectionJsonLd = buildUpdatesHubCollectionJsonLd({
    origin,
    campaign,
    updates: model.publicUpdatesForJsonLd,
  })

  const { money, links, counts } = model
  const showProgressBar = campaign.display_options?.progress_bar !== false
  const showBackersCount = campaign.display_options?.backers_count !== false
  const desktopTracker = (
    <MilestoneExecutionTracker
      milestones={model.milestones}
      summary={model.roadmapSummary}
      money={model.money}
      statementPath={links.statementPath}
      showProgressBar={showProgressBar}
    />
  )

  return (
    <div className="container-page pt-4 pb-16 sm:pt-8 lg:pb-24" data-campaign-updates-hub>
      <style data-campaign-updates-print-css="">{CAMPAIGN_UPDATES_A4_PRINT_CSS}</style>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }} />

      {/* Breadcrumbs */}
      <nav aria-label="Đường dẫn" className="text-sm text-muted print:hidden">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-2">
          <li>
            <Link href="/chien-dich" className="hover:text-fg hover:underline">
              Khám phá
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href={discoveryHref({ type: model.type })} className="hover:text-fg hover:underline">
              {TYPE_BREADCRUMB_NAMES[model.type]}
            </Link>
          </li>
          {model.category && (
            <>
              <li aria-hidden className="hidden sm:list-item">
                /
              </li>
              <li className="hidden sm:list-item">
                <Link
                  href={discoveryHref({ type: model.type, category: model.category.slug })}
                  className="hover:text-fg hover:underline"
                >
                  {model.category.name}
                </Link>
              </li>
            </>
          )}
          <li aria-hidden>/</li>
          <li className="max-w-[14rem] min-w-0 truncate sm:max-w-none">
            <Link href={links.campaignPath} className="hover:text-fg hover:underline">
              {model.title}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="font-medium text-fg">
            Hành trình &amp; Cập nhật
          </li>
        </ol>
      </nav>

      {/* Header & Campaign Navigation */}
      <header className="mt-3 space-y-3 border-b border-border pb-4 sm:mt-5 sm:space-y-4 sm:pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <TypeBadge type={model.type} size="md" />
            {model.isPrelaunch ? <Badge tone="info">Sắp ra mắt</Badge> : <StatusBadge status={model.status} />}
            {counts.latestPublishedAtText && (
              <span className="hidden text-sm text-muted sm:inline print:inline">
                Cập nhật gần nhất: {counts.latestPublishedAtText}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 print:hidden" data-hub-nav-actions>
            <Link href={links.campaignPath} className={buttonClass({ variant: "secondary", size: "sm" })}>
              ← Trang chiến dịch
            </Link>
            {links.statementPath && (
              <Link href={links.statementPath} className={buttonClass({ variant: "secondary", size: "sm" })}>
                <LedgerIcon width={16} height={16} />
                <span>Sao kê công khai</span>
              </Link>
            )}
            {links.reportPath && (
              <Link href={links.reportPath} className={buttonClass({ variant: "secondary", size: "sm" })}>
                <ShieldIcon width={16} height={16} />
                <span>Hồ sơ Nghị định 93</span>
              </Link>
            )}
            <PrintUpdatesButton />
          </div>
        </div>

        <div>
          <p className="hidden text-sm font-medium text-muted sm:block print:block">
            Hành trình, lộ trình mốc &amp; nhật ký cập nhật
          </p>
          <h1 className="text-h1-phone tracking-tight break-words sm:mt-1 sm:text-h1">{model.title}</h1>
          {model.summary && (
            <p className="mt-1.5 line-clamp-2 max-w-[68ch] text-sm text-fg sm:mt-2 sm:line-clamp-none sm:text-base print:line-clamp-none">
              {model.summary}
            </p>
          )}
        </div>

        {(model.organizer || model.beneficiaryName) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm sm:gap-x-6 sm:gap-y-2">
            {model.organizer && (
              <div className="flex items-center gap-2">
                {model.organizer.initial && (
                  <span
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded bg-surface text-xs font-bold text-muted"
                    aria-hidden
                  >
                    {model.organizer.initial}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold text-fg">
                    {model.organizer.profilePath ? (
                      <Link href={model.organizer.profilePath} className="hover:text-primary hover:underline">
                        {model.organizer.displayName}
                      </Link>
                    ) : (
                      <span>{model.organizer.displayName}</span>
                    )}
                    {model.organizer.isVerified && (
                      <CheckBadgeIcon width={16} height={16} className="shrink-0 text-primary" />
                    )}
                  </p>
                  <p className="text-muted">
                    {model.organizer.kindLabel} · {model.organizer.verificationLabel}
                  </p>
                </div>
              </div>
            )}

            {model.beneficiaryName && (
              <p className="text-muted">
                Người thụ hưởng: <span className="font-medium text-fg">{model.beneficiaryName}</span>
                {model.beneficiaryRelation && ` (${model.beneficiaryRelation})`}
              </p>
            )}
          </div>
        )}

        <div data-updates-hub-share className="space-y-2 pt-1 print:hidden">
          <ShareButtons
            path={links.updatesPath}
            title={`Hành trình & Cập nhật: ${model.title}`}
            origin={origin}
            campaignId={model.campaignId}
            shareText={`Theo dõi hành trình, lộ trình mốc và cập nhật tiến độ của chiến dịch "${model.title}" trên Give.`}
          />
          <CampaignUpdatesCardExportButton
            input={{
              campaignTitle: model.title,
              slug: model.slug,
              campaignType: model.type,
              statusLabel: model.statusLabel,
              isPrelaunch: model.isPrelaunch,
              organizerName: model.organizer?.displayName ?? null,
              organizerVerified: model.organizer?.isVerified ?? false,
              organizerKindLabel: model.organizer?.kindLabel ?? null,
              moneyStatus: money.status,
              asset: money.asset,
              goalAmount: money.goalAmount,
              raisedVnd: money.raisedVnd,
              goalProgressPercent: money.goalProgressPercent,
              disbursedVnd: money.disbursedVnd,
              supportersCount: money.supportersCount,
              evidenceCount: money.evidenceCount,
              unexplainedOutCount: money.unexplainedOutCount,
              lastStatementAtText: money.lastStatementAtText,
              startsAtText: model.startsAtText,
              endsAtText: model.endsAtText,
              milestoneTotalCount: model.roadmapSummary.totalCount,
              milestoneReachedCount: model.roadmapSummary.reachedCount,
              milestoneDisbursedCount: model.roadmapSummary.disbursedMilestonesCount,
              nextMilestoneTitle: model.roadmapSummary.nextMilestone?.title ?? null,
              nextMilestoneFundingPercent: model.roadmapSummary.nextMilestone?.fundingPercent ?? null,
              publishedUpdatesCount: counts.totalAll,
              latestPublishedAtText: counts.latestPublishedAtText,
              displayOptions: campaign.display_options,
              origin,
            }}
          />
        </div>
      </header>

      {/* Journey Summary Strip */}
      {model.isPrelaunch ? (
        <section
          aria-label="Thông tin giai đoạn sắp ra mắt"
          data-prelaunch-banner
          className="mt-4 rounded-md bg-surface p-3.5 text-sm text-fg sm:mt-6 sm:p-5"
        >
          <p className="font-semibold text-fg">Chiến dịch sắp mở gây quỹ</p>
          <p className="mt-1 max-w-[68ch] text-muted">
            Mục tiêu dự kiến:{" "}
            <span className="font-semibold text-fg tabular-nums">
              {money.isVnd ? formatVnd(money.goalAmount) : `${COUNT.format(money.goalAmount)} ${money.asset}`}
            </span>
            {model.startsAtText && <> · Dự kiến mở ngày {model.startsAtText}</>}
            {model.endsAtText && <> · Kết thúc {model.endsAtText}</>}. Số tiền gây quỹ và tiến độ giải ngân sẽ được công
            khai minh bạch ngay khi chiến dịch bắt đầu.
          </p>
        </section>
      ) : money.showMoneyProgress && money.raisedVnd !== null && money.goalProgressPercent !== null ? (
        <section
          aria-label="Tóm tắt tiến độ chiến dịch"
          data-money-summary-strip
          className="mt-4 card p-3.5 sm:mt-6 sm:p-6"
        >
          <div className="space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-sm text-muted">
                  {model.type === "back" ? "Tổng cam kết hiện tại" : "Đã gây quỹ (từ sao kê công khai)"}
                </p>
                <p className="mt-0.5 text-h3 text-fg tabular-nums sm:text-h2">
                  {formatVnd(money.raisedVnd)}{" "}
                  <span className="text-sm font-normal text-muted sm:text-base">/ {formatVnd(money.goalAmount)}</span>
                </p>
              </div>
              {showProgressBar && (
                <Badge tone="brand" size="md" className="tabular-nums">
                  {money.goalProgressPercent}% mục tiêu
                </Badge>
              )}
            </div>

            {showProgressBar && (
              <ProgressBar percent={money.goalProgressPercent} label="Tiến độ gây quỹ của chiến dịch" />
            )}

            <dl
              className={`grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5 sm:gap-4 sm:pt-1 ${
                showBackersCount ? "sm:grid-cols-4" : "sm:grid-cols-3"
              }`}
            >
              {showBackersCount && (
                <div>
                  <dt className="text-xs font-medium text-muted">
                    {model.type === "back" ? "Người đồng hành" : "Người ủng hộ"}
                  </dt>
                  <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">
                    {money.supportersCount !== null ? COUNT.format(money.supportersCount) : "—"}
                  </dd>
                </div>
              )}

              <div>
                <dt className="text-xs font-medium text-muted">Đã giải ngân</dt>
                <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">
                  {money.disbursedVnd !== null ? formatVnd(money.disbursedVnd) : "—"}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-medium text-muted">Mốc đã đạt</dt>
                <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">
                  {model.roadmapSummary.totalCount > 0 && model.roadmapSummary.reachedCount !== null
                    ? `${COUNT.format(model.roadmapSummary.reachedCount)} / ${COUNT.format(model.roadmapSummary.totalCount)}`
                    : "Không đặt mốc"}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-medium text-muted">Cập nhật đã đăng</dt>
                <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">{COUNT.format(counts.totalAll)}</dd>
              </div>
            </dl>

            {(money.lastStatementAtText || money.evidenceCount !== null) && (
              <p className="border-t border-border pt-2.5 text-xs text-muted sm:pt-3">
                {money.lastStatementAtText && <>Sao kê cập nhật tới ngày {money.lastStatementAtText}</>}
                {money.lastStatementAtText && money.evidenceCount !== null && " · "}
                {money.evidenceCount !== null && <>{COUNT.format(money.evidenceCount)} chứng từ công khai</>}
              </p>
            )}
          </div>
        </section>
      ) : null}

      {/* Main Content: Updates Timeline + Milestone Roadmap */}
      <div
        data-updates-hub-layout=""
        className="mt-5 grid gap-6 sm:mt-8 lg:grid-cols-12 lg:items-start lg:gap-8 print:block print:space-y-6"
      >
        <div className="min-w-0 lg:col-span-7">
          <CampaignUpdatesTimeline
            slug={model.slug}
            campaignType={model.type}
            origin={origin}
            filters={model.filters}
            counts={model.counts}
            updatesPage={model.updatesPage}
            signedIn={model.signedIn}
            loginPath={links.loginPath}
            supportPath={links.supportPath}
            campaignPath={links.campaignPath}
          />
        </div>

        <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-5 print:static">
          {model.milestones.length > 0 ? (
            <>
              <MobileMilestoneRoadmap
                milestones={model.milestones}
                summary={model.roadmapSummary}
                money={model.money}
                showProgressBar={showProgressBar}
              />
              <div data-desktop-milestone-roadmap="" className="hidden lg:block print:block">
                {desktopTracker}
              </div>
            </>
          ) : (
            desktopTracker
          )}
        </aside>
      </div>
    </div>
  )
}

/**
 * Compact mobile (`< lg`) collapsible milestone roadmap for `/chien-dich/[slug]/cap-nhat`
 * (DOS/Give#1097, deduplicated helper DOS/Give#1105). Keeps zero HTML IDs so desktop
 * `MilestoneExecutionTracker` retains unique `#lo-trinh-moc` / `#milestone-roadmap-heading`.
 */
function MobileMilestoneRoadmap({
  milestones,
  summary,
  money,
  showProgressBar = true,
}: {
  milestones: readonly MilestoneExecutionItem[]
  summary: MilestoneRoadmapSummary
  money: HubMoneySummary
  showProgressBar?: boolean
}) {
  const statusNote =
    money.status === "prelaunch"
      ? "Chiến dịch đang ở giai đoạn sắp ra mắt — tiến độ mở khóa theo số tiền và lịch sử giải ngân từng mốc sẽ hiển thị ngay khi mở gây quỹ."
      : money.status === "unavailable"
        ? "Chưa tải được tổng thu chi công khai lúc này nên tạm ẩn thanh tiến độ theo từng mốc thay vì hiển thị số liệu chưa đầy đủ."
        : null

  return (
    <details data-mobile-milestone-roadmap className="group/mobile-roadmap card lg:hidden print:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <FlagIcon width={18} height={18} className="shrink-0 text-primary" />
          <span className="font-semibold text-fg">Lộ trình các mốc mục tiêu</span>
          <Badge tone="neutral" className="tabular-nums">
            {COUNT.format(milestones.length)} mốc
          </Badge>
          {money.showMoneyProgress && summary.reachedCount !== null && (
            <Badge tone={summary.reachedCount === summary.totalCount ? "brand" : "info"} className="tabular-nums">
              Đã đạt {COUNT.format(summary.reachedCount)}/{COUNT.format(summary.totalCount)}
            </Badge>
          )}
        </div>
        <ChevronDownIcon
          width={18}
          height={18}
          className="shrink-0 text-muted transition-transform duration-150 group-open/mobile-roadmap:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-3 border-t border-border px-4 pt-3 pb-4">
        <p className="text-sm text-muted">
          Tiến độ mở khóa từng mốc được tính trực tiếp từ tổng thu công khai trên sao kê.
        </p>

        {statusNote && (
          <p role="note" className="rounded-md bg-surface p-3 text-sm text-muted">
            {statusNote}
          </p>
        )}

        {money.status === "non_vnd" && (
          <p role="note" className="rounded-md bg-surface p-3 text-sm text-muted">
            Chiến dịch dùng đơn vị tiền tệ <span className="font-semibold text-fg">{money.asset}</span> (không phải
            VND), nên thanh tiến độ quy đổi VND được ẩn để đảm bảo tính chính xác.
          </p>
        )}

        <ol className="divide-y divide-border">
          {milestones.map((milestone) => (
            <MobileMilestoneRow
              key={milestone.id}
              milestone={milestone}
              showMoneyProgress={money.showMoneyProgress}
              showProgressBar={showProgressBar}
            />
          ))}
        </ol>
      </div>
    </details>
  )
}

function MobileMilestoneRow({
  milestone,
  showMoneyProgress,
  showProgressBar = true,
}: {
  milestone: MilestoneExecutionItem
  showMoneyProgress: boolean
  showProgressBar?: boolean
}) {
  const badge = MOBILE_MILESTONE_BADGE[milestone.executionState]
  const isComplete = milestone.reached
  const targetLabel = milestone.isVnd
    ? formatVnd(milestone.targetAmount)
    : `${COUNT.format(milestone.targetAmount)} ${milestone.asset}`

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start gap-2.5">
        <span
          className={
            isComplete
              ? "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-primary text-xs font-bold text-primary-fg"
              : "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-surface text-xs font-bold text-muted tabular-nums ring-1 ring-border"
          }
          aria-hidden
        >
          {isComplete ? <CheckIcon width={14} height={14} /> : milestone.stepNumber}
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-semibold break-words text-fg">{milestone.title}</span>
              {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
            </div>
            <span className="text-sm font-semibold text-fg tabular-nums">{targetLabel}</span>
          </div>
          {milestone.description && (
            <p className="text-sm break-words whitespace-pre-line text-muted">{milestone.description}</p>
          )}
          {showMoneyProgress &&
            milestone.fundingPercent !== null &&
            (showProgressBar || milestone.reached || milestone.remainingToUnlockVnd !== null) && (
              <div className="space-y-1 pt-0.5">
                {showProgressBar && (
                  <ProgressBar
                    percent={milestone.fundingPercent}
                    size="sm"
                    label={`Tiến độ mở khóa mốc ${milestone.title}`}
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                  {showProgressBar && (
                    <span className="font-medium text-fg">{milestone.fundingPercent}% mục tiêu mốc</span>
                  )}
                  {milestone.reached ? (
                    <span className="text-primary">Đã đạt ngưỡng mở khóa</span>
                  ) : milestone.remainingToUnlockVnd !== null ? (
                    <span>Còn thiếu {formatVnd(milestone.remainingToUnlockVnd)}</span>
                  ) : null}
                </div>
              </div>
            )}
          {milestone.reached && milestone.unlockNote && (
            <p className="rounded bg-surface px-2.5 py-1.5 text-sm break-words whitespace-pre-line text-fg">
              <span className="font-medium">Khi đạt mốc: </span>
              {milestone.unlockNote}
            </p>
          )}
          {showMoneyProgress &&
            milestone.disbursementCount !== null &&
            milestone.disbursementCount > 0 &&
            milestone.disbursedVnd !== null && (
              <p className="text-xs text-muted tabular-nums">
                Đã giải ngân <span className="font-semibold text-fg">{formatVnd(milestone.disbursedVnd)}</span> ·{" "}
                {COUNT.format(milestone.disbursementCount)} khoản chi
              </p>
            )}
        </div>
      </div>
    </li>
  )
}
