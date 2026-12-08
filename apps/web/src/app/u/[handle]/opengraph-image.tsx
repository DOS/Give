import { ImageResponse } from "next/og"

import { isPublicStatus } from "@/lib/campaigns"
import {
  buildOrganizerOgCardModel,
  countVisiblePrelaunchCampaigns,
  hasCompletePublicTotals,
  isValidOgOrganizerHandle,
  loadOgFonts,
  OG_COLORS,
  OG_FONT_FAMILY,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  ogFontsOption,
  ogImageHeaders,
  ogNotFoundResponse,
  ogUnavailableResponse,
  type OgMetricTone,
} from "@/lib/og-cards"
import { getPublicOrganizerProfile, listOrganizerPublicCampaigns } from "@/lib/organizer-profile"
import {
  computeOrganizerScorecard,
  ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
  type OrganizerScorecard,
} from "@/lib/organizer-scorecard"
import { listMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"
export const alt = "Hồ sơ người tổ chức minh bạch trên Give"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

function metricColor(tone: OgMetricTone): string {
  if (tone === "primary") return OG_COLORS.primary
  if (tone === "warning") return OG_COLORS.warning
  if (tone === "muted") return OG_COLORS.muted
  return OG_COLORS.text
}

/**
 * Dynamic Open Graph card for `/u/[handle]` organizer profiles (DOS/Give#396).
 *
 * Security & privacy invariants:
 * - ZERO SSRF: NEVER fetches `avatar_url` or any remote asset; renders pure
 *   initials tile + bundled local Be Vietnam Pro TTF fonts.
 * - Strictly anonymous `dbAs()` ONLY (`public_organizer_profile`,
 *   `list_organizer_public_campaigns`, `public_campaigns`). Zero `dbService()`,
 *   zero legal_name/phone/email/user_id or draft/private campaign leakage.
 * - Returns HTTP 404 (`Cache-Control: no-store`) for hidden, nonexistent,
 *   reserved, non-canonical, or invalid handles.
 * - Honest cache headers: returns `Cache-Control: no-store` whenever campaign
 *   or money totals reads fail or return incomplete data, never caching `0 ₫`.
 */
export default async function OrganizerOpenGraphImage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle: rawHandle } = await params
  if (!isValidOgOrganizerHandle(rawHandle)) return ogNotFoundResponse()

  let anon: ReturnType<typeof dbAs>
  let profile: Awaited<ReturnType<typeof getPublicOrganizerProfile>>
  try {
    anon = dbAs()
    profile = await getPublicOrganizerProfile(anon, rawHandle)
  } catch {
    return ogUnavailableResponse()
  }
  if (!profile || profile.handle !== rawHandle) return ogNotFoundResponse()

  const [campaignsResult, fonts] = await Promise.all([
    listOrganizerPublicCampaigns(anon, profile.handle)
      .then((campaigns) => ({ ok: true as const, campaigns }))
      .catch(() => ({ ok: false as const, campaigns: [] })),
    loadOgFonts(),
  ])

  let scorecard: OrganizerScorecard | null = null
  let prelaunchCount = 0

  if (campaignsResult.ok) {
    const campaigns = campaignsResult.campaigns
    prelaunchCount = countVisiblePrelaunchCampaigns(campaigns)
    const publicIds = [...new Set(campaigns.filter((c) => isPublicStatus(c.status)).map((c) => c.id))]

    if (publicIds.length === 0) {
      scorecard = computeOrganizerScorecard([], new Map(), new Set(), {
        campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
      })
    } else {
      const totalsResult = await listMoneyTotals(anon, publicIds)
        .then((totals) => ({ ok: true as const, totals }))
        .catch(() => ({ ok: false as const, totals: new Map() }))

      if (totalsResult.ok && hasCompletePublicTotals(campaigns, totalsResult.totals)) {
        scorecard = computeOrganizerScorecard(campaigns, totalsResult.totals, new Set(), {
          campaignLimitReached: campaigns.length >= ORGANIZER_SCORECARD_CAMPAIGN_LIMIT,
        })
      }
    }
  }

  const model = buildOrganizerOgCardModel({
    profile: {
      handle: profile.handle,
      display_name: profile.display_name,
      kind: profile.kind,
      verification_status: profile.verification_status,
      bio: profile.bio,
      created_at: profile.created_at,
    },
    scorecard,
    prelaunchCount,
  })

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: OG_COLORS.bg,
        color: OG_COLORS.text,
        fontFamily: `"${OG_FONT_FAMILY}"`,
      }}
    >
      <div style={{ width: "100%", height: "10px", backgroundColor: OG_COLORS.primary, display: "flex" }} />
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "44px 64px 40px",
        }}
      >
        {/* Top row: verification + kind badges and Give wordmark */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {model.verified && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: OG_COLORS.primarySoft,
                  color: OG_COLORS.primary,
                  fontSize: "18px",
                  fontWeight: 700,
                  padding: "8px 16px",
                  borderRadius: "4px",
                  marginRight: "12px",
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={OG_COLORS.primary}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ marginRight: "8px" }}
                >
                  <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6Z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                Đã xác minh
              </div>
            )}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: OG_COLORS.surface,
                color: OG_COLORS.muted,
                border: `1px solid ${OG_COLORS.border}`,
                fontSize: "18px",
                fontWeight: 700,
                padding: "7px 14px",
                borderRadius: "4px",
              }}
            >
              {model.kindLabel}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "4px",
                backgroundColor: OG_COLORS.primary,
                color: OG_COLORS.primaryFg,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "22px",
                fontWeight: 700,
                marginRight: "10px",
              }}
            >
              G
            </div>
            <div style={{ display: "flex", fontSize: "28px", fontWeight: 700, color: OG_COLORS.text }}>Give</div>
          </div>
        </div>

        {/* Organizer identity: pure initials tile (zero avatar_url fetch) + name, handle, bio */}
        <div style={{ display: "flex", flexDirection: "column", marginTop: "12px", marginBottom: "12px" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <div
              style={{
                width: "76px",
                height: "76px",
                borderRadius: "6px",
                backgroundColor: model.verified ? OG_COLORS.primarySoft : OG_COLORS.surface,
                border: `1px solid ${OG_COLORS.border}`,
                color: model.verified ? OG_COLORS.primary : OG_COLORS.muted,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "34px",
                fontWeight: 700,
                marginRight: "22px",
                flexShrink: 0,
              }}
            >
              {model.initial}
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  fontSize: model.displayName.length > 30 ? "36px" : "44px",
                  fontWeight: 700,
                  lineHeight: 1.18,
                  color: OG_COLORS.text,
                  overflowWrap: "break-word",
                  wordBreak: "break-word",
                }}
              >
                {model.displayName}
              </div>
              <div style={{ display: "flex", marginTop: "8px", fontSize: "20px", color: OG_COLORS.muted }}>
                {model.joinedText ? `@${model.handle} · ${model.joinedText}` : `@${model.handle}`}
              </div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              marginTop: "18px",
              fontSize: "21px",
              lineHeight: 1.45,
              color: OG_COLORS.muted,
              overflowWrap: "break-word",
              wordBreak: "break-word",
            }}
          >
            {model.bio}
          </div>
        </div>

        {/* Transparency scorecard summary panel */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            backgroundColor: OG_COLORS.surface,
            border: `1px solid ${OG_COLORS.border}`,
            borderRadius: "6px",
            padding: "24px 28px 20px",
          }}
        >
          {model.metrics ? (
            <div style={{ display: "flex", alignItems: "stretch" }}>
              {model.metrics.map((metric, index) => (
                <div
                  key={metric.label}
                  style={{
                    flex: index === 0 ? 1.35 : 1,
                    display: "flex",
                    flexDirection: "column",
                    paddingLeft: index > 0 ? "24px" : "0px",
                    paddingRight: index < model.metrics!.length - 1 ? "20px" : "0px",
                    borderLeft: index > 0 ? `1px solid ${OG_COLORS.border}` : "none",
                  }}
                >
                  <div style={{ display: "flex", fontSize: "16px", color: OG_COLORS.muted }}>{metric.label}</div>
                  <div
                    style={{
                      display: "flex",
                      marginTop: "8px",
                      fontSize: metric.value.length > 14 ? "28px" : "34px",
                      fontWeight: 700,
                      color: metricColor(metric.tone),
                    }}
                  >
                    {metric.value}
                  </div>
                  <div style={{ display: "flex", marginTop: "6px", fontSize: "15px", color: OG_COLORS.muted }}>
                    {metric.helper}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: "24px", fontWeight: 700, color: OG_COLORS.text }}>
                {model.emptyStateTitle}
              </div>
              <div
                style={{
                  display: "flex",
                  marginTop: "8px",
                  fontSize: "18px",
                  lineHeight: 1.45,
                  color: OG_COLORS.muted,
                }}
              >
                {model.emptyStateBody}
              </div>
            </div>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: "18px",
              paddingTop: "14px",
              borderTop: `1px solid ${OG_COLORS.border}`,
              fontSize: "17px",
            }}
          >
            <span style={{ display: "flex", color: OG_COLORS.primary, fontWeight: 700 }}>{model.footerLeft}</span>
            <span style={{ display: "flex", color: OG_COLORS.muted }}>{model.footerRight}</span>
          </div>
        </div>
      </div>
    </div>,
    {
      ...size,
      headers: ogImageHeaders(model.cacheable),
      fonts: ogFontsOption(fonts),
    }
  )
}
