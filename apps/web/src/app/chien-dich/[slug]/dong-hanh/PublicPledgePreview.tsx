import Link from "next/link"

import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { campaignPledgeHref, type PublicAmbassadorRef } from "@/lib/ambassadors"
import type { PublicCampaign } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { deliveryMonth, isSoldOut, isTierExpired, type PublicRewardTier } from "@/lib/pledges"

/** Accessible name for the `<60s` pledge reconciliation `<InfoTip>` trigger (DESIGN.md 6). */
export const PLEDGE_REALTIME_INFOTIP_LABEL = "Giải thích về đối soát tự động dưới 60 giây khi dự án đạt mục tiêu"

/** Plain-Vietnamese explanation combining 0 ₫ upfront guarantee with post-100% `<60s` VietQR reconciliation. */
export const PLEDGE_REALTIME_EXPLANATION =
  "Trong thời gian gọi vốn bạn cam kết 0 ₫ thu trước. Khi dự án đạt 100% mục tiêu và mở đợt thanh toán, khoản chuyển khoản VietQR đúng mã cam kết sẽ được xác nhận tự động dưới 60 giây và tiền đi thẳng vào tài khoản ngân hàng của dự án."

export interface PublicPledgePreviewProps {
  campaign: Pick<PublicCampaign, "slug" | "title" | "min_contribution" | "payment_window_days">
  tiers: readonly PublicRewardTier[]
  /** Validated available tier ID from `?tier=`, or `null` when absent/unavailable. */
  preselectedTierId: string | null
  /** Valid-UUID `?tier=` param from the URL so sold-out/expired deep links can be explained. */
  requestedTierId: string | null
  /** Whether the campaign currently accepts new pledges. */
  accepting: boolean
  /** DB-verified active ambassador record for `?ref=`, or `null` when absent/unverified. */
  activeAmbassadorRef: PublicAmbassadorRef | null
  /** Validated return path (`/chien-dich/[slug]/dong-hanh` with verified `?tier=` & `?ref=`). */
  loginReturnPath: string
  /** Server render timestamp ISO string for deterministic Early Bird expiry checks. */
  nowIso: string
  /** Whether the campaign's bound bank account has active `<60s` automatic reconciliation (DOS/Give#895). */
  isRealtimeReconciled?: boolean
}

function formatTierQuota(tier: Pick<PublicRewardTier, "quantity_limit" | "quantity_remaining">): string | null {
  if (tier.quantity_remaining === null) return null
  if (tier.quantity_limit !== null && tier.quantity_limit > 0) {
    return `Còn ${tier.quantity_remaining}/${tier.quantity_limit} suất`
  }
  return `Còn ${tier.quantity_remaining} suất`
}

function LoginActionBlock({
  loginHref,
  campaignSlug,
  hasSelectedTier,
}: {
  loginHref: string
  campaignSlug: string
  hasSelectedTier: boolean
}) {
  return (
    <div className="space-y-2">
      <ButtonLink data-pledge-login-cta href={loginHref} variant="primary" size="lg" full>
        Đăng nhập để xác nhận cam kết
      </ButtonLink>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <span className="text-muted">
          {hasSelectedTier
            ? "Phần quà bạn chọn sẽ được giữ nguyên sau khi đăng nhập."
            : "Sau khi đăng nhập, bạn chọn mức đồng hành và nhập thông tin nhận quà."}
        </span>
        <Link href={`/chien-dich/${campaignSlug}`} className="inline-flex min-h-11 items-center link">
          Về trang dự án
        </Link>
      </div>
    </div>
  )
}

/**
 * Unauthenticated public backer pledge preview on `/chien-dich/[slug]/dong-hanh`
 * (DOS/Give#820). Replaces the cold 307 redirect to `/auth/login` so visitors
 * arriving from campaign tier cards or social shares see the 0 ₫ upfront
 * guarantee, preselected reward tier details, available tiers summary, and
 * DB-verified ambassador attribution before signing in via DOS.Me.
 */
export function PublicPledgePreview({
  campaign,
  tiers,
  preselectedTierId,
  requestedTierId,
  accepting,
  activeAmbassadorRef,
  loginReturnPath,
  nowIso,
  isRealtimeReconciled = false,
}: PublicPledgePreviewProps) {
  const now = new Date(nowIso)
  const verifiedRefCode = activeAmbassadorRef?.ref_code ?? null
  const loginHref = `/auth/login?return_path=${encodeURIComponent(loginReturnPath)}`
  const selectedTier = preselectedTierId ? (tiers.find((t) => t.id === preselectedTierId) ?? null) : null
  const requestedTier = requestedTierId ? (tiers.find((t) => t.id === requestedTierId) ?? null) : null
  const requestedUnavailableTier = selectedTier ? null : requestedTier
  const availableTiersCount = tiers.filter((t) => !isSoldOut(t) && !isTierExpired(t, now)).length
  const selectedDelivery = selectedTier ? deliveryMonth(selectedTier.estimated_delivery) : null
  const selectedQuota = selectedTier ? formatTierQuota(selectedTier) : null

  const tiersSummary = (
    <div data-available-tiers-summary className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-h3 text-fg">Các mức đồng hành của dự án</h3>
        <p className="text-sm text-muted tabular-nums">
          {tiers.length > 0
            ? `${availableTiersCount}/${tiers.length} phần quà đang mở`
            : `Ủng hộ tự chọn từ ${formatVnd(campaign.min_contribution)}`}
        </p>
      </div>
      <ul className="divide-y divide-border border-y border-border">
        {tiers.map((tier) => {
          const expired = isTierExpired(tier, now)
          const soldOut = isSoldOut(tier)
          const unavailable = expired || soldOut
          const isSelected = selectedTier?.id === tier.id
          const delivery = deliveryMonth(tier.estimated_delivery)
          const quota = !unavailable ? formatTierQuota(tier) : null
          return (
            <li key={tier.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 font-semibold break-words text-fg">{tier.title}</span>
                  {tier.is_early_bird && (
                    <Badge tone="warning" wrap>
                      Ưu đãi Early Bird
                    </Badge>
                  )}
                  {isSelected && (
                    <Badge tone="brand" wrap>
                      Đang chọn
                    </Badge>
                  )}
                  {expired ? (
                    <Badge tone="danger" wrap>
                      Đã hết hạn ưu đãi
                    </Badge>
                  ) : soldOut ? (
                    <Badge tone="danger" wrap>
                      Đã hết suất
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
                  <span className="font-semibold text-fg">Từ {formatVnd(tier.min_amount)}</span>
                  {delivery && <span>Dự kiến giao: {delivery}</span>}
                  {quota && <span>{quota}</span>}
                </p>
              </div>
              {accepting && !unavailable && !isSelected && (
                <Link
                  href={campaignPledgeHref(campaign.slug, { tierId: tier.id, refCode: verifiedRefCode })}
                  className="inline-flex min-h-11 shrink-0 items-center link"
                >
                  Chọn mức này<span className="sr-only">: {tier.title}</span>
                </Link>
              )}
            </li>
          )
        })}
        <li className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-fg">Ủng hộ không nhận quà</span>
            <p className="mt-1 text-sm text-muted tabular-nums">
              Đồng hành cùng dự án với số tiền tự chọn, từ {formatVnd(campaign.min_contribution)}.
            </p>
          </div>
          {accepting && selectedTier && (
            <Link
              href={campaignPledgeHref(campaign.slug, { tierId: null, refCode: verifiedRefCode })}
              className="inline-flex min-h-11 shrink-0 items-center link"
            >
              Chọn không nhận quà
            </Link>
          )}
        </li>
      </ul>
    </div>
  )

  return (
    <div data-public-pledge-preview className="space-y-4 sm:space-y-6">
      <div className="space-y-1.5 sm:space-y-2">
        <h2 className="text-h3 text-fg sm:text-h2">Xem trước cam kết đồng hành</h2>
        <div data-upfront-guarantee className="flex flex-wrap items-center gap-1.5 text-sm text-fg sm:text-base">
          <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
          <span data-guarantee-headline className="font-semibold text-primary">
            0 ₫ thu trước — chỉ thanh toán khi dự án đạt 100% mục tiêu
          </span>
          <InfoTip
            id="pledge-upfront-guarantee-info"
            label="Giải thích cam kết 0 đồng thu trước khi đồng hành dự án"
            variant="info"
          >
            Bạn chưa phải chuyển tiền ngay lúc này. Chỉ khi dự án đạt đủ 100% mục tiêu trước thời hạn, Give mới thông
            báo để bạn chuyển khoản trực tiếp qua VietQR vào tài khoản người tạo dự án trong{" "}
            {campaign.payment_window_days} ngày; nếu dự án chưa đạt mục tiêu, cam kết tự động hủy.
          </InfoTip>
        </div>
        {isRealtimeReconciled && (
          <div data-pledge-realtime-reconcile className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <RealtimeReconcileBadge />
            <span className="min-w-0 text-muted">Xác nhận VietQR tự động dưới 60 giây sau khi đạt 100% mục tiêu.</span>
            <InfoTip id="pledge-preview-realtime-reconcile-info" label={PLEDGE_REALTIME_INFOTIP_LABEL} variant="info">
              {PLEDGE_REALTIME_EXPLANATION}
            </InfoTip>
          </div>
        )}
      </div>

      {activeAmbassadorRef && (
        <div
          data-ambassador-badge
          className="flex min-w-0 flex-wrap items-center gap-2 rounded-md bg-surface px-4 py-3 text-sm text-fg"
        >
          <Badge tone="brand" wrap>
            Người đồng hành lan tỏa
          </Badge>
          <span className="min-w-0">
            Bạn đang ủng hộ qua lời kêu gọi của{" "}
            <strong className="font-semibold">{activeAmbassadorRef.display_name}</strong>.
          </span>
        </div>
      )}

      {!accepting ? (
        <div className="space-y-4">
          <Callout title="Dự án hiện không nhận cam kết">
            <p>Thời gian nhận cam kết mới đã khép lại hoặc dự án chưa mở đợt nhận cam kết.</p>
            <p>
              <Link href={`/chien-dich/${campaign.slug}`} className="inline-flex min-h-11 items-center link">
                Về trang dự án
              </Link>
            </p>
          </Callout>
          <ButtonLink data-pledge-login-cta href={loginHref} variant="secondary" full>
            Đăng nhập để xem cam kết đã tạo
          </ButtonLink>
          {tiers.length > 0 && tiersSummary}
        </div>
      ) : (
        <>
          {requestedUnavailableTier && (
            <Callout tone="warning" title="Phần quà bạn chọn hiện không còn nhận cam kết mới">
              <p>
                Phần quà <span className="font-semibold">{requestedUnavailableTier.title}</span> hiện đã hết suất hoặc
                hết hạn ưu đãi. Bạn có thể chọn một mức khác bên dưới trước khi đăng nhập.
              </p>
            </Callout>
          )}

          {selectedTier ? (
            <>
              <div
                data-preselected-tier={selectedTier.id}
                className="min-w-0 rounded-md border border-primary bg-primary-soft p-4 sm:p-6"
              >
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="brand" wrap>
                      Phần quà đã chọn
                    </Badge>
                    {selectedTier.is_early_bird && (
                      <Badge tone="warning" wrap>
                        Ưu đãi Early Bird
                      </Badge>
                    )}
                  </div>
                  <span className="font-bold text-fg tabular-nums">Từ {formatVnd(selectedTier.min_amount)}</span>
                </div>
                <h3 className="mt-2 text-h3 break-words text-fg">{selectedTier.title}</h3>
                {selectedTier.available_until && (
                  <p className="mt-1 text-sm font-medium text-warning tabular-nums">
                    Ưu đãi đến {formatDateTime(selectedTier.available_until)}
                  </p>
                )}
                {selectedTier.description && (
                  <p className="mt-1 break-words whitespace-pre-line text-fg">{selectedTier.description}</p>
                )}
                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted tabular-nums">
                  <span>
                    Cam kết tối thiểu {formatVnd(Math.max(campaign.min_contribution, selectedTier.min_amount))}
                  </span>
                  {selectedDelivery && <span>Dự kiến giao: {selectedDelivery}</span>}
                  {selectedQuota && <span>{selectedQuota}</span>}
                  {selectedTier.requires_shipping && <span>Cần địa chỉ nhận quà</span>}
                </p>
              </div>

              <LoginActionBlock loginHref={loginHref} campaignSlug={campaign.slug} hasSelectedTier />

              {tiersSummary}
            </>
          ) : (
            <>
              {tiersSummary}

              <LoginActionBlock loginHref={loginHref} campaignSlug={campaign.slug} hasSelectedTier={false} />
            </>
          )}
        </>
      )}
    </div>
  )
}
