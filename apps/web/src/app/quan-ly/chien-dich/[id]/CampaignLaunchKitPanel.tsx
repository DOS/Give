"use client"

import dynamic from "next/dynamic"
import { Component, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { CrowdfundingPressKitSection } from "@/components/campaign/CrowdfundingPressKitSection"
import { CopyButton } from "@/components/CopyButton"
import type { EmbedWidgetPanelProps } from "@/components/EmbedWidgetPanel"
import type { ObsLiveOverlayPanelProps } from "@/components/ObsLiveOverlayPanel"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { CodeIcon, LedgerIcon, PrinterIcon, QrCodeIcon, ShareIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Skeleton } from "@/components/ui/Skeleton"
import { siteOrigin } from "@/lib/auth/origin"
import { buildCrowdfundingLaunchKit, type CrowdfundingMilestoneId } from "@/lib/crowdfunding-launch-kit"
import {
  buildOrganizerLaunchKit,
  ORGANIZER_LAUNCH_KIT_SECTION_ID,
  type OrganizerLaunchKitCampaignInput,
  type OrganizerLaunchKitStage,
  type OrganizerLaunchKitTotalsInput,
  type PosterIneligibleReason,
} from "@/lib/organizer-launch-kit"

import { Panel } from "../../_components/Panel"

const noSubscribe = () => () => {}

const LazyEmbedWidgetPanel = dynamic<EmbedWidgetPanelProps>(
  () => import("@/components/EmbedWidgetPanel").then((mod) => mod.EmbedWidgetPanel),
  {
    ssr: false,
    loading: () => (
      <div
        data-launch-kit-embed-loading
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="mt-3 space-y-3 rounded bg-raised p-3 sm:p-4"
      >
        <span className="sr-only">Đang tải xem trước và mã nhúng chiến dịch…</span>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-20" />
        </div>
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    ),
  }
)

const preloadEmbedWidgetPanel = () => {
  if (typeof window !== "undefined") {
    void import("@/components/EmbedWidgetPanel").catch(() => {})
  }
}

const LazyObsLiveOverlayPanel = dynamic<ObsLiveOverlayPanelProps>(
  () => import("@/components/ObsLiveOverlayPanel").then((mod) => mod.ObsLiveOverlayPanel),
  {
    ssr: false,
    loading: () => (
      <div
        data-launch-kit-obs-loading
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="mt-3 space-y-3 rounded bg-raised p-3 sm:p-4"
      >
        <span className="sr-only">Đang tải cài đặt overlay OBS livestream…</span>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-24" />
        </div>
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    ),
  }
)

const preloadObsLiveOverlayPanel = () => {
  if (typeof window !== "undefined") {
    void import("@/components/ObsLiveOverlayPanel").catch(() => {})
  }
}

export class EmbedWidgetErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-launch-kit-embed-error
          className="mt-3 rounded border border-border bg-raised p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

const STAGE_BADGES: Record<OrganizerLaunchKitStage, { label: string; tone: "brand" | "info" | "neutral" }> = {
  live: { label: "Đang mở lan tỏa", tone: "brand" },
  prelaunch: { label: "Giai đoạn Sắp ra mắt", tone: "info" },
  ended: { label: "Lưu trữ & đối chiếu công khai", tone: "neutral" },
}

const POSTER_NOTE_BY_REASON: Record<PosterIneligibleReason, string> = {
  prelaunch: "Ấn phẩm in A4/A5 có mã QR sẽ tự động mở khi chiến dịch chuyển sang trạng thái Đang gây quỹ.",
  payments_stopped: "Ấn phẩm in A4/A5 đang tạm ẩn trong thời gian chiến dịch tạm dừng nhận thanh toán.",
  ended: "Đợt vận động đã khép lại nên ấn phẩm in mã QR kêu gọi đóng góp mới đã tự động đóng.",
  outside_dates: "Ấn phẩm in A4/A5 chỉ hiển thị trong khung thời gian chiến dịch đang mở nhận đóng góp.",
  unavailable: "Ấn phẩm in A4/A5 sẽ hiển thị khi dữ liệu sổ cái công khai của chiến dịch đang hoạt động sẵn sàng.",
}

export interface CampaignLaunchKitPanelProps {
  campaign: OrganizerLaunchKitCampaignInput
  totals?: OrganizerLaunchKitTotalsInput | null
  isOwner: boolean
  origin?: string
  /** Optional ISO timestamp override for deterministic SSR / unit tests. */
  nowIso?: string
}

/**
 * In-workbench Campaign Launch & Outreach Kit mounted at
 * `/quan-ly/chien-dich/[id]#lan-toa` (`DOS/Give#798`).
 *
 * Design, `#264` isolation & safety invariants:
 * - Zero nested `.card .card`: uses `Panel` (`border-t border-border pt-8`) and
 *   borderless `bg-surface` template tiles.
 * - Uses `variant="secondary"` on every action link/button so workbench form
 *   submit buttons remain the sole `.btn-primary` in their regions.
 * - Zero receiving-account numbers, zero static VietQR payloads, zero donor PII;
 *   100% safe for both `owner` and `#264` `content_only` co-organizers.
 * - Uses `resolveDisplayOrigin` via `buildOrganizerLaunchKit` so copied URLs
 *   match `https://give.vn` and `https://beta.give.vn`.
 */
export function CampaignLaunchKitPanel({
  campaign,
  totals = null,
  isOwner,
  origin,
  nowIso,
}: CampaignLaunchKitPanelProps) {
  const [embedOpen, setEmbedOpen] = useState(false)
  const [obsOpen, setObsOpen] = useState(false)
  const [pickedMilestone, setPickedMilestone] = useState<{
    scopeKey: string
    selectedId: CrowdfundingMilestoneId
  } | null>(null)
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")
  const embedDetailsRef = useRef<HTMLDetailsElement | null>(null)
  const obsDetailsRef = useRef<HTMLDetailsElement | null>(null)
  useEffect(() => {
    if (embedDetailsRef.current?.open) {
      setEmbedOpen(true)
    }
    if (obsDetailsRef.current?.open) {
      setObsOpen(true)
    }
  }, [])
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const parsedNow = useMemo(() => {
    const candidate = nowIso ? new Date(nowIso) : new Date()
    return Number.isNaN(candidate.getTime()) ? new Date() : candidate
  }, [nowIso])

  const model = useMemo(() => {
    return buildOrganizerLaunchKit({
      campaign,
      totals,
      isOwner,
      serverOrigin: origin,
      browserOrigin,
      now: parsedNow,
    })
  }, [browserOrigin, campaign, isOwner, origin, parsedNow, totals])

  const crowdfundingKit = useMemo(() => {
    if (!model || campaign.type !== "back" || model.stage === "ended") return null
    return buildCrowdfundingLaunchKit({
      title: campaign.title,
      slug: campaign.slug,
      type: campaign.type,
      status: campaign.status,
      goalVnd: campaign.goal_amount,
      stretchGoalVnd: campaign.stretch_goal_amount ?? null,
      hasActiveTiers: campaign.hasActiveTiers === true,
      earlyBirdAvailable: campaign.earlyBirdAvailable === true,
      raisedVnd: totals?.raisedVnd ?? null,
      backersCount: totals?.supportersCount ?? null,
      startsAt: campaign.starts_at,
      endsAt: campaign.ends_at,
      paymentsStoppedAt: campaign.payments_stopped_at ?? totals?.payments_stopped_at ?? null,
      origin: model.origin,
      now: parsedNow,
    })
  }, [campaign, model, parsedNow, totals])

  if (!model) return null

  const crowdfundingScopeKey = crowdfundingKit
    ? `${campaign.slug}:${campaign.status}:${crowdfundingKit.defaultMilestone}`
    : null
  const activeCrowdfundingMilestone: CrowdfundingMilestoneId | null = crowdfundingKit
    ? pickedMilestone && pickedMilestone.scopeKey === crowdfundingScopeKey
      ? pickedMilestone.selectedId
      : crowdfundingKit.defaultMilestone
    : null

  const stageBadge = STAGE_BADGES[model.stage]
  const isVndCampaign =
    (campaign.asset ?? "VND").trim().toUpperCase() === "VND" && (totals?.asset ?? "VND").trim().toUpperCase() === "VND"

  return (
    <Panel
      id={ORGANIZER_LAUNCH_KIT_SECTION_ID}
      title="Bộ công cụ lan tỏa chiến dịch"
      description={
        <span className="inline-flex flex-wrap items-center gap-1.5 text-sm text-muted">
          <span>
            Sao chép đường dẫn chính thức, in ấn phẩm mã QR và lấy mẫu bài đăng chuẩn minh bạch cho Zalo, Facebook.
          </span>
          <InfoTip
            id="launch_kit_overview_tip"
            variant="help"
            label="Giải thích nguyên tắc an toàn và mã QR của bộ công cụ lan tỏa"
          >
            Bộ công cụ chỉ sử dụng thông tin chiến dịch và sổ cái công khai — không bao giờ hiển thị hay sao chép số tài
            khoản ngân hàng cá nhân, mã VietQR tĩnh hoặc thông tin riêng tư của nhà hảo tâm.
          </InfoTip>
        </span>
      }
      action={
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={stageBadge.tone} wrap data-launch-kit-stage={model.stage}>
            {stageBadge.label}
          </Badge>
          {model.isRealtimeReconciled && <RealtimeReconcileBadge showInfoTip />}
          {model.scope === "content_only" && (
            <Badge tone="info" wrap data-launch-kit-editor-badge>
              Đồng tổ chức · Dữ liệu công khai
            </Badge>
          )}
        </div>
      }
    >
      <div
        data-campaign-launch-kit
        data-launch-kit-scope={model.scope}
        data-launch-kit-origin={model.origin}
        className="space-y-6"
      >
        {/* Quick canonical URL copy & distribution tools */}
        <div className="space-y-3" data-launch-kit-links>
          <div className="flex flex-wrap items-center gap-3">
            <span data-launch-kit-copy-campaign-url className="inline-flex max-sm:w-full">
              <CopyButton
                value={model.campaignUrl}
                label="Sao chép link chiến dịch"
                name="đường dẫn chiến dịch công khai"
                className="min-h-11 max-sm:w-full"
              />
            </span>
            {model.statementUrl && (
              <span data-launch-kit-copy-statement-url className="inline-flex max-sm:w-full">
                <CopyButton
                  value={model.statementUrl}
                  label="Sao chép link sao kê"
                  name="đường dẫn sao kê công khai"
                  className="min-h-11 max-sm:w-full"
                />
              </span>
            )}
            {model.posterA4Href && (
              <ButtonLink
                href={model.posterA4Href}
                variant="secondary"
                data-launch-kit-poster-a4
                className="min-h-11 max-sm:w-full"
              >
                <PrinterIcon width={20} height={20} />
                In áp phích QR (A4)
              </ButtonLink>
            )}
            {model.posterA5Href && (
              <ButtonLink
                href={model.posterA5Href}
                variant="secondary"
                data-launch-kit-poster-a5
                className="min-h-11 max-sm:w-full"
              >
                <QrCodeIcon width={20} height={20} />
                Standee để bàn (A5)
              </ButtonLink>
            )}
            {model.statementPath && (
              <ButtonLink
                href={model.statementPath}
                variant="secondary"
                data-launch-kit-statement-link
                className="min-h-11 max-sm:w-full"
              >
                <LedgerIcon width={20} height={20} />
                Mở trang sao kê
              </ButtonLink>
            )}
            {model.csrProposalHref && (
              <ButtonLink
                href={model.csrProposalHref}
                variant="secondary"
                data-launch-kit-csr-link
                className="min-h-11 max-sm:w-full"
              >
                <SparkIcon width={20} height={20} />
                Soạn đề xuất mời doanh nghiệp 1:1 (A4)
              </ButtonLink>
            )}
            <ButtonLink
              href={model.campaignPath}
              variant="secondary"
              data-launch-kit-public-link
              className="min-h-11 max-sm:w-full"
            >
              <ShareIcon width={20} height={20} />
              Xem trang công khai
            </ButtonLink>
          </div>

          {model.posterIneligibleReason && (
            <p className="max-w-[68ch] text-sm text-muted" data-launch-kit-poster-note={model.posterIneligibleReason}>
              {POSTER_NOTE_BY_REASON[model.posterIneligibleReason]}
            </p>
          )}
        </div>

        {/* 5-Milestone Crowdfunding Social Launch Kit for back campaigns (Give v141D, DOS/Give#1837) */}
        {crowdfundingKit && activeCrowdfundingMilestone && (
          <section
            aria-labelledby={`crowdfunding-launch-kit-heading-${safeBaseId}`}
            data-crowdfunding-launch-kit
            data-crowdfunding-default-milestone={crowdfundingKit.defaultMilestone}
            data-crowdfunding-active-milestone={activeCrowdfundingMilestone}
            className="min-w-0 space-y-4 border-t border-border pt-6 print:hidden"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h3 id={`crowdfunding-launch-kit-heading-${safeBaseId}`} className="text-h3 text-fg">
                  Bộ mẫu bài đăng 5 cột mốc gọi vốn
                </h3>
                <Badge tone="brand" wrap>
                  5 cột mốc · 1 chạm sao chép
                </Badge>
                <InfoTip
                  id={`crowdfunding-launch-kit-tip-${safeBaseId}`}
                  variant="help"
                  label="Giải thích bộ mẫu bài đăng 5 cột mốc gọi vốn cộng đồng"
                >
                  5 mẫu bài viết được tạo sẵn trên trình duyệt theo từng giai đoạn gọi vốn (từ VIP Waitlist đến 48 giờ
                  cuối), tự động lược bỏ thông tin cá nhân theo Nghị định 13/2023 và chỉ gắn đường dẫn HTTPS chính thức
                  trên Give.vn.
                </InfoTip>
              </div>
              <p className="max-w-[68ch] text-sm text-muted">
                Chọn cột mốc phù hợp để dán ngay lên Facebook, Zalo, Threads hoặc nhóm cộng đồng Discord.
              </p>
            </div>

            <ClientTabs
              value={activeCrowdfundingMilestone}
              onValueChange={(next) => {
                if (!crowdfundingScopeKey) return
                setPickedMilestone({
                  scopeKey: crowdfundingScopeKey,
                  selectedId: next as CrowdfundingMilestoneId,
                })
              }}
              className="min-w-0"
            >
              <ClientTabsList aria-label="Chọn cột mốc bài đăng gọi vốn">
                {crowdfundingKit.milestones.map((milestone) => (
                  <ClientTabsTrigger
                    key={milestone.id}
                    value={milestone.id}
                    data-crowdfunding-milestone-tab={milestone.id}
                  >
                    {milestone.tabLabel}
                  </ClientTabsTrigger>
                ))}
              </ClientTabsList>

              {crowdfundingKit.milestones.map((milestone) => (
                <ClientTabsContent
                  key={milestone.id}
                  value={milestone.id}
                  data-crowdfunding-milestone-panel={milestone.id}
                  className="mt-4 space-y-3"
                >
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h4 className="text-base font-semibold text-fg">{milestone.title}</h4>
                        <Badge tone="neutral" wrap>
                          {milestone.channelBadge}
                        </Badge>
                      </div>
                      <p className="max-w-[68ch] text-sm text-muted">{milestone.hint}</p>
                    </div>
                    <span
                      data-crowdfunding-milestone-copy={milestone.id}
                      className="inline-flex shrink-0 max-sm:w-full"
                    >
                      <CopyButton
                        value={milestone.body}
                        label={milestone.copyLabel}
                        name={milestone.copyName}
                        className="min-h-11 max-sm:w-full"
                      />
                    </span>
                  </div>

                  <pre
                    data-crowdfunding-milestone-preview={milestone.id}
                    className="overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg tabular-nums"
                  >
                    {milestone.body}
                  </pre>
                </ClientTabsContent>
              ))}
            </ClientTabs>
          </section>
        )}

        {/* Creator Press Kit & VN Community Pitch Generator for back campaigns (Give v142F, DOS/Give#1853) */}
        {campaign.type === "back" && model.stage !== "ended" && (
          <CrowdfundingPressKitSection
            input={{
              title: campaign.title,
              slug: campaign.slug,
              type: campaign.type,
              status: campaign.status,
              summary: campaign.summary ?? null,
              categoryLabel: campaign.categoryLabel ?? null,
              goalVnd: campaign.goal_amount,
              stretchGoalVnd: campaign.stretch_goal_amount ?? null,
              raisedVnd: totals?.raisedVnd ?? null,
              backersCount: totals?.supportersCount ?? null,
              startsAt: campaign.starts_at,
              endsAt: campaign.ends_at,
              paymentsStoppedAt: campaign.payments_stopped_at ?? totals?.payments_stopped_at ?? null,
              hasActiveTiers: campaign.hasActiveTiers === true,
              earlyBirdAvailable: campaign.earlyBirdAvailable === true,
              rewardTiers: campaign.pressKitTiers ?? null,
              milestones: campaign.pressKitMilestones ?? null,
              origin: model.origin,
            }}
            nowIso={nowIso}
            headingLevel="h3"
            variant="workbench"
          />
        )}

        {/* 3 copyable Vietnamese outreach templates */}
        <div className="grid gap-4" data-launch-kit-templates>
          {model.templates.map((tpl) => (
            <div key={tpl.id} data-launch-kit-template={tpl.id} className="min-w-0 rounded-md bg-surface p-4 sm:p-5">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h3 className="text-h3 text-fg">{tpl.title}</h3>
                  <Badge tone="neutral" wrap>
                    {tpl.channelBadge}
                  </Badge>
                  <InfoTip label={tpl.tipLabel} variant="help">
                    {tpl.tipBody}
                  </InfoTip>
                </div>
                <span data-launch-kit-copy={tpl.id} className="inline-flex max-sm:w-full">
                  <CopyButton
                    value={tpl.body}
                    label="Sao chép nội dung"
                    name={tpl.copyName}
                    className="min-h-11 max-sm:w-full"
                  />
                </span>
              </div>

              <pre
                data-launch-kit-preview={tpl.id}
                className="mt-3 overflow-x-auto rounded bg-raised p-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg tabular-nums sm:p-4"
              >
                {tpl.body}
              </pre>
            </div>
          ))}
        </div>

        {/* Campaign embed widget generator & live preview (DOS/Give#903) */}
        <div data-launch-kit-embed className="min-w-0 rounded-md bg-surface p-4 sm:p-6">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="text-h3 text-fg">Nhúng thẻ chiến dịch lên website / báo chí</h3>
              <Badge tone="neutral" wrap>
                Iframe công khai
              </Badge>
              <InfoTip
                id="launch_kit_embed_tip"
                variant="help"
                label="Giải thích cách hoạt động và tính an toàn của thẻ nhúng website"
              >
                Thẻ nhúng chỉ đọc số liệu công khai và luôn mở trang Give chính thức trong thẻ mới — không bao giờ hiển
                thị số tài khoản ngân hàng hay nhận tiền trực tiếp trong khung nhúng.
              </InfoTip>
            </div>
          </div>
          <details
            ref={embedDetailsRef}
            data-launch-kit-embed-disclosure
            className="group mt-3"
            onToggle={(event) => setEmbedOpen(event.currentTarget.open)}
          >
            <summary
              onMouseEnter={preloadEmbedWidgetPanel}
              onFocus={preloadEmbedWidgetPanel}
              className={buttonClass({
                variant: "secondary",
                size: "sm",
                className:
                  "min-h-11 cursor-pointer list-none max-sm:w-full sm:min-h-9 [&::-webkit-details-marker]:hidden",
              })}
            >
              <CodeIcon />
              {embedOpen ? "Ẩn xem trước & mã nhúng" : "Xem trước & lấy mã nhúng"}
            </summary>
            {embedOpen && (
              <EmbedWidgetErrorBoundary>
                <LazyEmbedWidgetPanel
                  slug={campaign.slug}
                  title={model.cleanTitle}
                  origin={model.origin}
                  showBadge={Boolean(model.statementPath && isVndCampaign)}
                  className="mt-3 space-y-4 rounded bg-raised p-3 sm:p-4"
                />
              </EmbedWidgetErrorBoundary>
            )}
          </details>
        </div>

        {/* OBS / livestream donation ticker overlay generator (DOS/Give#1777) */}
        {model.statementPath && isVndCampaign && (
          <div data-launch-kit-obs className="min-w-0 rounded-md bg-surface p-4 sm:p-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h3 className="text-h3 text-fg">Overlay chạy trực tiếp cho livestream (OBS)</h3>
                <Badge tone="neutral" wrap>
                  Nền trong suốt
                </Badge>
              </div>
            </div>
            <p className="mt-1 text-sm text-muted">
              Hiển thị tiến độ gây quỹ và lượt ủng hộ mới nhất trực tiếp trên Facebook, YouTube hoặc TikTok Live (khuyến
              nghị khung 800×200 hoặc 1920×1080).
            </p>
            <details
              ref={obsDetailsRef}
              data-launch-kit-obs-disclosure
              className="group mt-3"
              onToggle={(event) => setObsOpen(event.currentTarget.open)}
            >
              <summary
                onMouseEnter={preloadObsLiveOverlayPanel}
                onFocus={preloadObsLiveOverlayPanel}
                className={buttonClass({
                  variant: "secondary",
                  size: "sm",
                  className:
                    "min-h-11 cursor-pointer list-none max-sm:w-full sm:min-h-9 [&::-webkit-details-marker]:hidden",
                })}
              >
                <CodeIcon />
                {obsOpen ? "Ẩn cài đặt overlay OBS" : "Cài đặt overlay OBS & lấy link"}
              </summary>
              {obsOpen && (
                <EmbedWidgetErrorBoundary>
                  <LazyObsLiveOverlayPanel slug={campaign.slug} title={model.cleanTitle} origin={model.origin} />
                </EmbedWidgetErrorBoundary>
              )}
            </details>
          </div>
        )}
      </div>
    </Panel>
  )
}
