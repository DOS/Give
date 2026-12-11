import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { ActionForm, SubmitButton } from "@/components/forms"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Money } from "@/components/ui/Money"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import {
  campaignPledgeHref,
  getPublicAmbassadorRef,
  sanitizeAmbassadorRef,
  type PublicAmbassadorRef,
} from "@/lib/ambassadors"
import { requireSession } from "@/lib/auth/session"
import { getCampaignBySlug, isPublicStatus } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { acceptsPledges, isTierExpired, isTierUnavailable, NO_REWARD, readShippingAddress } from "@/lib/pledges"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { listPublicTiers, organizesCampaign, ownPledgesOnCampaign } from "@/server/pledges"

import { cancelPledge, savePledge } from "./actions"
import { PledgeForm, type PledgeDefaults } from "./PledgeForm"
import { RefCode } from "@/components/ui/RefCode"

export const metadata: Metadata = { title: "Ủng hộ dự án", robots: { index: false, follow: false } }

/**
 * "Ủng hộ dự án" for a back campaign (section 4.2 step 2), sign-in required.
 * `?tier=<id>` preselects a tier (the tier cards on the campaign page link
 * here). A backer with an open pledge changes or cancels it here until
 * ends_at; a pledge already past that stage links to its own page.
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
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let campaign, tiers, pledges, own
  let activeAmbassadorRef: PublicAmbassadorRef | null = null
  try {
    campaign = await getCampaignBySlug(db, slug)
    if (!campaign || !isPublicStatus(campaign.status)) notFound()
    if (campaign.type !== "back") redirect(`/chien-dich/${slug}`)
    ;[tiers, pledges, own, activeAmbassadorRef] = await Promise.all([
      listPublicTiers(db, campaign.id),
      ownPledgesOnCampaign(db, session.user.id, campaign.id),
      organizesCampaign(db, campaign.id, session.user.id),
      refParam ? getPublicAmbassadorRef(db, campaign.id, refParam).catch(() => null) : Promise.resolve(null),
    ])
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const now = new Date()
  const open = pledges.find((p) => p.status === "pledged") ?? null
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
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24">
      <header className="min-w-0">
        <p className="text-sm text-muted">Ủng hộ dự án</p>
        <h1 className="mt-2 text-h1-phone tracking-tight break-words sm:text-h1">
          <Link href={`/chien-dich/${campaign.slug}`} className="underline-offset-4 hover:underline">
            {campaign.title}
          </Link>
        </h1>
      </header>

      <div className="mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6">
        {/* First in DOM so phones read how payment works before the form; lg moves it to the right (8/4). */}
        <aside
          aria-labelledby="pledge-terms"
          className="min-w-0 card p-4 sm:p-6 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start"
        >
          <h2 id="pledge-terms" className="text-h3">
            Đạt mục tiêu mới thanh toán
          </h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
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
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <dt className="text-sm text-muted">Nếu đạt mục tiêu</dt>
              <dd className="font-semibold text-fg">Bạn chuyển khoản trong {campaign.payment_window_days} ngày</dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-border pt-4 text-fg">
            Bạn cam kết trước, chỉ trả tiền khi dự án đạt mục tiêu. Nếu không đạt, cam kết tự hủy.
          </p>
        </aside>

        <div className="max-w-160 min-w-0 space-y-6 lg:col-span-8 lg:row-start-1">
          {later && (
            <Callout title="Bạn đã có cam kết cho dự án này">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                Cam kết {formatVnd(later.intended_amount)} đang ở trạng thái <PledgeStatusBadge status={later.status} />
              </p>
              <p>
                <Link href={`/me/pledges/${later.reference_code}`} className="link">
                  Xem cam kết
                </Link>
              </p>
            </Callout>
          )}

          {open && (
            <Callout tone="info" title={`Bạn đã cam kết ${formatVnd(open.intended_amount)}`}>
              <p>
                Mã cam kết <RefCode>{open.reference_code}</RefCode>.
                {accepting
                  ? " Bạn có thể đổi phần quà, số tiền hoặc hủy cam kết cho tới khi dự án kết thúc. Đổi cam kết sẽ tạo mã mới."
                  : ""}
              </p>
              {openTierExpired && (
                <p>
                  Phần quà Early Bird bạn đã chọn đã hết hạn nhận cam kết mới, nhưng cam kết hiện tại của bạn vẫn giữ
                  nguyên hiệu lực.
                  {accepting ? " Bạn có thể giữ nguyên, hủy cam kết, hoặc chuyển sang một phần quà khác bên dưới." : ""}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <ButtonLink href={`/me/pledges/${open.reference_code}`} variant="secondary">
                  Xem cam kết
                </ButtonLink>
                {accepting && (
                  <ActionForm
                    action={cancelPledge.bind(null, open.id)}
                    confirm="Hủy cam kết này? Suất quà của bạn sẽ được nhả cho người khác."
                  >
                    <SubmitButton className={buttonClass({ variant: "danger" })}>Hủy cam kết</SubmitButton>
                  </ActionForm>
                )}
              </div>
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
        </div>
      </div>
    </div>
  )
}
