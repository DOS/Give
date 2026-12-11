import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckBadgeIcon, LedgerIcon, ShieldIcon } from "@/components/ui/icons"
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

import { CampaignUpdatesTimeline } from "./CampaignUpdatesTimeline"
import { MilestoneExecutionTracker } from "./MilestoneExecutionTracker"

const COUNT = new Intl.NumberFormat("vi-VN")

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

  return (
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24" data-campaign-updates-hub>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionJsonLd) }} />

      {/* Breadcrumbs */}
      <nav aria-label="Đường dẫn" className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-2">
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
              <li aria-hidden>/</li>
              <li>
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
          <li className="min-w-0 truncate">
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
      <header className="mt-5 space-y-4 border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={model.type} size="md" />
            {model.isPrelaunch ? <Badge tone="info">Sắp ra mắt</Badge> : <StatusBadge status={model.status} />}
            {counts.latestPublishedAtText && (
              <span className="text-sm text-muted">Cập nhật gần nhất: {counts.latestPublishedAtText}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2" data-hub-nav-actions>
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
          </div>
        </div>

        <div>
          <p className="text-sm font-medium text-muted">Hành trình, lộ trình mốc &amp; nhật ký cập nhật</p>
          <h1 className="mt-1 text-h1-phone tracking-tight break-words sm:text-h1">{model.title}</h1>
          {model.summary && <p className="mt-2 max-w-[68ch] text-fg">{model.summary}</p>}
        </div>

        {(model.organizer || model.beneficiaryName) && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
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
      </header>

      {/* Journey Summary Strip */}
      {model.isPrelaunch ? (
        <section
          aria-label="Thông tin giai đoạn sắp ra mắt"
          data-prelaunch-banner
          className="mt-6 rounded-md bg-surface p-4 text-sm text-fg sm:p-5"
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
        <section aria-label="Tóm tắt tiến độ chiến dịch" data-money-summary-strip className="mt-6 card p-4 sm:p-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-sm text-muted">
                  {model.type === "back" ? "Tổng cam kết hiện tại" : "Đã gây quỹ (từ sao kê công khai)"}
                </p>
                <p className="mt-0.5 text-h2 text-fg tabular-nums">
                  {formatVnd(money.raisedVnd)}{" "}
                  <span className="text-base font-normal text-muted">/ {formatVnd(money.goalAmount)}</span>
                </p>
              </div>
              <Badge tone="brand" size="md" className="tabular-nums">
                {money.goalProgressPercent}% mục tiêu
              </Badge>
            </div>

            <ProgressBar percent={money.goalProgressPercent} label="Tiến độ gây quỹ của chiến dịch" />

            <dl className="grid grid-cols-2 gap-4 pt-1 sm:grid-cols-4">
              <div>
                <dt className="text-xs font-medium text-muted">
                  {model.type === "back" ? "Người đồng hành" : "Người ủng hộ"}
                </dt>
                <dd className="mt-0.5 text-base font-semibold text-fg tabular-nums">
                  {money.supportersCount !== null ? COUNT.format(money.supportersCount) : "—"}
                </dd>
              </div>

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
              <p className="border-t border-border pt-3 text-xs text-muted">
                {money.lastStatementAtText && <>Sao kê cập nhật tới ngày {money.lastStatementAtText}</>}
                {money.lastStatementAtText && money.evidenceCount !== null && " · "}
                {money.evidenceCount !== null && <>{COUNT.format(money.evidenceCount)} chứng từ công khai</>}
              </p>
            )}
          </div>
        </section>
      ) : null}

      {/* Main Content: Updates Timeline + Milestone Roadmap */}
      <div className="mt-8 grid gap-8 lg:grid-cols-12 lg:items-start">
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

        <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-5">
          <MilestoneExecutionTracker
            milestones={model.milestones}
            summary={model.roadmapSummary}
            money={model.money}
            statementPath={links.statementPath}
          />
        </aside>
      </div>
    </div>
  )
}
