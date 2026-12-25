import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { cache, type ReactNode } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Money } from "@/components/ui/Money"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import { RefCode } from "@/components/ui/RefCode"
import {
  campaignPledgeHref,
  getPublicAmbassadorRef,
  sanitizeAmbassadorRef,
  type PublicAmbassadorRef,
} from "@/lib/ambassadors"
import { getSession } from "@/lib/auth/session"
import { getCampaignBySlug, isPublicStatus, type PublicCampaign } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { acceptsPledges, isTierExpired, isTierUnavailable, NO_REWARD, readShippingAddress } from "@/lib/pledges"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs, dbService } from "@/lib/supabase"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"
import { isSessionRejected } from "@/server/contributions"
import { listPublicTiers, organizesCampaign, ownPledgesOnCampaign } from "@/server/pledges"

import { cancelPledge, savePledge } from "./actions"
import { PledgeForm, type PledgeDefaults } from "./PledgeForm"
import { PLEDGE_REALTIME_EXPLANATION, PLEDGE_REALTIME_INFOTIP_LABEL, PublicPledgePreview } from "./PublicPledgePreview"

const FALLBACK_METADATA: Metadata = {
  title: "Ủng hộ dự án",
  robots: { index: false, follow: false },
}

const loadPublicCampaign = cache(async (slug: string) => {
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  return { campaign, db }
})

async function loadCampaignRealtimeReconcile(publicCampaignId: string): Promise<boolean> {
  if (!isTingeeConfigured()) return false
  try {
    return await hasCampaignRealtimeReconcile(dbService(), publicCampaignId)
  } catch (error: unknown) {
    console.error("pledge page: realtime reconciliation status lookup failed", error)
    return false
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const loaded = await loadPublicCampaign(slug).catch(() => null)
  if (!loaded?.campaign || !isPublicStatus(loaded.campaign.status) || loaded.campaign.type !== "back") {
    return FALLBACK_METADATA
  }

  const { campaign } = loaded
  const encodedSlug = encodeURIComponent(campaign.slug)
  const pageUrl = `/chien-dich/${encodedSlug}/dong-hanh`
  const ogImageUrl = `/chien-dich/${encodedSlug}/opengraph-image`
  const title = `Đồng hành: ${campaign.title}`
  const summary = campaign.summary?.trim()
  const shortSummary = summary && summary.length > 120 ? `${summary.slice(0, 119).trimEnd()}…` : summary
  const guarantee = "0 ₫ thu trước — chỉ thanh toán khi dự án đạt 100% mục tiêu trên Give."
  const description = shortSummary
    ? `${shortSummary} (${guarantee})`
    : `Chọn phần quà tri ân và đồng hành cùng dự án “${campaign.title}”. ${guarantee}`

  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title,
      description,
      url: pageUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: campaign.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  }
}

function PledgePageShell({ campaign, children }: { campaign: PublicCampaign; children: ReactNode }) {
  return (
    <div className="container-page pt-4 pb-16 sm:pt-8 lg:pb-24">
      <header className="min-w-0">
        <p className="text-sm text-muted">Ủng hộ dự án</p>
        <h1 className="mt-1 text-h1-phone tracking-tight break-words sm:mt-2 sm:text-h1">
          <Link href={`/chien-dich/${campaign.slug}`} className="underline-offset-4 hover:underline">
            {campaign.title}
          </Link>
        </h1>
      </header>

      <div className="mt-4 flex flex-col gap-4 lg:mt-8 lg:grid lg:grid-cols-12 lg:gap-x-6 lg:gap-y-8">
        {/* Mobile (< lg): compact 1-line 0 ₫ thu trước strip + InfoTip so reward tier & primary CTA stay above the fold. */}
        <div
          data-pledge-terms-mobile
          className="flex items-center justify-between gap-2 rounded-md bg-primary-soft px-3 py-2 text-sm text-fg lg:hidden"
        >
          <div className="flex min-w-0 items-center gap-2">
            <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
            <p className="min-w-0 truncate">
              <strong className="font-semibold text-primary">0 ₫ thu trước</strong>
              <span className="text-muted"> · Đạt mục tiêu mới thanh toán</span>
            </p>
          </div>
          <InfoTip id="pledge-terms-mobile-info" label="Xem chi tiết điều kiện cam kết 0 đồng thu trước" variant="info">
            Mục tiêu {formatVnd(campaign.goal_amount)} · Nhận cam kết tới {formatDateTime(campaign.ends_at)}. Nếu dự án
            đạt mục tiêu, bạn chuyển khoản trong {campaign.payment_window_days} ngày; nếu không đạt, cam kết tự hủy.
          </InfoTip>
        </div>

        {/* Desktop (lg:): full sticky terms card in the right 4-column sidebar. */}
        <aside
          aria-labelledby="pledge-terms"
          className="hidden min-w-0 card p-6 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:block lg:self-start"
        >
          <h2 id="pledge-terms" className="text-h3">
            Đạt mục tiêu mới thanh toán
          </h2>
          <dl className="mt-4 grid gap-4">
            <div className="min-w-0">
              <dt className="text-sm text-muted">Mục tiêu</dt>
              <dd>
                <Money amount={campaign.goal_amount} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted">Nhận cam kết tới</dt>
              <dd className="font-semibold text-fg">{formatDateTime(campaign.ends_at)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted">Nếu đạt mục tiêu</dt>
              <dd className="font-semibold text-fg">Bạn chuyển khoản trong {campaign.payment_window_days} ngày</dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-border pt-4 text-fg">
            Bạn cam kết trước, chỉ trả tiền khi dự án đạt mục tiêu. Nếu không đạt, cam kết tự hủy.
          </p>
        </aside>

        <div className="max-w-160 min-w-0 space-y-5 sm:space-y-6 lg:col-span-8 lg:row-start-1">{children}</div>
      </div>
    </div>
  )
}

/**
 * "Ủng hộ dự án" for a back campaign (section 4.2 step 2).
 * Unauthenticated visitors see `PublicPledgePreview` with the preselected reward
 * tier, DB-verified `?ref=` ambassador attribution, and 0 ₫ upfront guarantee
 * before signing in via DOS.Me (DOS/Give#820). Signed-in backers enter `PledgeForm`
 * directly, or change/cancel an open pledge until `ends_at`.
 */
export default async function PledgePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { slug } = await params
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) notFound()
  const query = await searchParams
  const tierParam = typeof query.tier === "string" && isUuid(query.tier) ? query.tier.toLowerCase() : null
  const refParam = sanitizeAmbassadorRef(query.ref)
  const returnPath = campaignPledgeHref(slug, { tierId: tierParam, refCode: refParam })
  const session = await getSession()

  if (!session) {
    const loaded = await loadPublicCampaign(slug)
    if (!loaded?.campaign || !isPublicStatus(loaded.campaign.status)) notFound()
    const { campaign, db: anonDb } = loaded
    if (campaign.type !== "back") redirect(`/chien-dich/${slug}`)

    const [tiers, activeAmbassadorRef, isRealtimeReconciled] = await Promise.all([
      listPublicTiers(anonDb, campaign.id),
      refParam ? getPublicAmbassadorRef(anonDb, campaign.id, refParam).catch(() => null) : Promise.resolve(null),
      loadCampaignRealtimeReconcile(campaign.id),
    ])

    const now = new Date()
    const accepting = acceptsPledges(campaign, now)
    const hasOpenTier = !!tierParam && tiers.some((t) => t.id === tierParam && !isTierUnavailable(t, now))
    const preselectedTierId = accepting && hasOpenTier ? tierParam : null
    const loginReturnPath = campaignPledgeHref(campaign.slug, {
      tierId: preselectedTierId,
      refCode: activeAmbassadorRef?.ref_code ?? null,
    })

    return (
      <PledgePageShell campaign={campaign}>
        <PublicPledgePreview
          campaign={campaign}
          tiers={tiers}
          preselectedTierId={preselectedTierId}
          requestedTierId={tierParam}
          accepting={accepting}
          activeAmbassadorRef={activeAmbassadorRef}
          loginReturnPath={loginReturnPath}
          nowIso={now.toISOString()}
          isRealtimeReconciled={isRealtimeReconciled}
        />
      </PledgePageShell>
    )
  }

  const db = dbAs(session.accessToken)

  let campaign, tiers, pledges, own
  let activeAmbassadorRef: PublicAmbassadorRef | null = null
  let isRealtimeReconciled = false
  try {
    campaign = await getCampaignBySlug(db, slug)
    if (!campaign || !isPublicStatus(campaign.status)) notFound()
    if (campaign.type !== "back") redirect(`/chien-dich/${slug}`)
    ;[tiers, pledges, own, activeAmbassadorRef, isRealtimeReconciled] = await Promise.all([
      listPublicTiers(db, campaign.id),
      ownPledgesOnCampaign(db, session.user.id, campaign.id),
      organizesCampaign(db, campaign.id, session.user.id),
      refParam ? getPublicAmbassadorRef(db, campaign.id, refParam).catch(() => null) : Promise.resolve(null),
      loadCampaignRealtimeReconcile(campaign.id),
    ])
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const now = new Date()
  const open = pledges.find((p) => p.status === "pledged") ?? null
  const openReferenceCode = open?.reference_code.trim() ?? ""
  // A pledge that has moved on (payment due, paid, ...) since the campaign ended.
  const later = open ? null : (pledges.find((p) => p.status !== "cancelled" && p.status !== "pledged") ?? null)
  const accepting = acceptsPledges(campaign, now)

  const chosen = tierParam && tiers.some((t) => t.id === tierParam && !isTierUnavailable(t, now)) ? tierParam : null
  const openTierExpired =
    !!open?.reward_tier_id && tiers.some((t) => t.id === open.reward_tier_id && isTierExpired(t, now))
  const openTier = open ? (openTierExpired ? null : (open.reward_tier_id ?? NO_REWARD)) : null
  const defaults: PledgeDefaults = {
    tier: chosen ?? openTier ?? (tiers.length === 0 ? NO_REWARD : ""),
    amount: open && !openTierExpired && (!chosen || chosen === open.reward_tier_id) ? open.intended_amount : null,
    public_name: open ? (open.public_name ?? "") : (session.user.name ?? ""),
    anonymous: open?.is_anonymous ?? false,
    message: open?.message ?? "",
    shipping: open ? readShippingAddress(open.shipping_address) : null,
  }

  return (
    <PledgePageShell campaign={campaign}>
      {isRealtimeReconciled && (
        <div
          data-pledge-realtime-reconcile
          className="flex flex-wrap items-center gap-2 rounded-md bg-surface px-4 py-3 text-sm text-fg"
        >
          <RealtimeReconcileBadge />
          <span className="text-muted">
            0 ₫ thu trước · Xác nhận VietQR tự động dưới 60 giây sau khi đạt 100% mục tiêu.
          </span>
          <InfoTip id="pledge-auth-realtime-reconcile-info" label={PLEDGE_REALTIME_INFOTIP_LABEL} variant="info">
            {PLEDGE_REALTIME_EXPLANATION}
          </InfoTip>
        </div>
      )}

      {later && (
        <Callout title="Bạn đã có cam kết cho dự án này">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            Cam kết {formatVnd(later.intended_amount)} đang ở trạng thái <PledgeStatusBadge status={later.status} />
          </p>
          <p>
            <Link href={`/quan-ly/ung-ho/${later.reference_code}`} className="link">
              Xem cam kết
            </Link>
          </p>
        </Callout>
      )}

      {open && (
        <Callout tone="info" title={`Bạn đã cam kết ${formatVnd(open.intended_amount)}`}>
          {openReferenceCode.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span>
                Mã cam kết <RefCode>{openReferenceCode}</RefCode>.
              </span>
              <CopyButton
                value={openReferenceCode}
                name={`mã cam kết ${openReferenceCode}`}
                className="min-h-11 px-3 text-sm print:hidden"
              />
            </div>
          )}
          {accepting && (
            <p>
              Bạn có thể đổi phần quà, số tiền hoặc hủy cam kết cho tới khi dự án kết thúc. Đổi cam kết sẽ tạo mã mới.
            </p>
          )}
          {openTierExpired && (
            <p>
              Phần quà Early Bird bạn đã chọn đã hết hạn nhận cam kết mới, nhưng cam kết hiện tại của bạn vẫn giữ nguyên
              hiệu lực.
              {accepting ? " Bạn có thể giữ nguyên, hủy cam kết, hoặc chuyển sang một phần quà khác bên dưới." : ""}
            </p>
          )}
          {(openReferenceCode.length > 0 || accepting) && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {openReferenceCode.length > 0 && (
                <ButtonLink href={`/quan-ly/ung-ho/${encodeURIComponent(openReferenceCode)}`} variant="secondary">
                  Xem cam kết
                </ButtonLink>
              )}
              {accepting && (
                <ActionForm
                  action={cancelPledge.bind(null, open.id)}
                  confirm="Hủy cam kết này? Suất quà của bạn sẽ được nhả cho người khác."
                >
                  <SubmitButton className={buttonClass({ variant: "danger" })}>Hủy cam kết</SubmitButton>
                </ActionForm>
              )}
            </div>
          )}
        </Callout>
      )}

      {own ? (
        <Callout title="Đây là dự án của bạn">
          <p>Bạn không cam kết ủng hộ dự án của chính mình được.</p>
          <p>
            <Link href={`/chien-dich/${campaign.slug}`} className="link">
              Về trang dự án
            </Link>
          </p>
        </Callout>
      ) : accepting && !later ? (
        <>
          {!open && activeAmbassadorRef && (
            <p className="rounded-md bg-primary-soft px-4 py-3 text-sm text-fg">
              Bạn đang ủng hộ qua lời kêu gọi của{" "}
              <span className="font-semibold">{activeAmbassadorRef.display_name}</span>.
            </p>
          )}
          <PledgeForm
            action={savePledge.bind(null, campaign.id, open?.id ?? null)}
            changing={!!open}
            tiers={tiers}
            minContribution={campaign.min_contribution}
            defaults={defaults}
            currentTierId={open?.reward_tier_id ?? null}
            nowIso={now.toISOString()}
            ambassadorRef={open ? null : (activeAmbassadorRef?.ref_code ?? null)}
          />
        </>
      ) : (
        !later && (
          <Callout title="Dự án hiện không nhận cam kết">
            <p>
              <Link href={`/chien-dich/${campaign.slug}`} className="link">
                Về trang dự án
              </Link>
            </p>
          </Callout>
        )
      )}
    </PledgePageShell>
  )
}
