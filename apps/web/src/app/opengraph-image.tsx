import { ImageResponse } from "next/og"

import {
  buildHomeOgCardModel,
  loadOgFonts,
  OG_COLORS,
  OG_FONT_FAMILY,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  ogFontsOption,
  ogImageHeaders,
  type OgMetricTone,
} from "@/lib/og-cards"
import { loadPlatformStats } from "@/lib/platform-stats"

export const dynamic = "force-dynamic"
export const alt = "Give – Gây quỹ minh bạch, từng đồng đều có sao kê"
export const size = OG_IMAGE_SIZE
export const contentType = OG_IMAGE_CONTENT_TYPE

function metricColor(tone: OgMetricTone): string {
  if (tone === "primary") return OG_COLORS.primary
  if (tone === "warning") return OG_COLORS.warning
  if (tone === "muted") return OG_COLORS.muted
  return OG_COLORS.text
}

/**
 * Dynamic Open Graph card for the Give Home page (`/`, DOS/Give#396).
 *
 * Security invariants:
 * - Zero SSRF: renders solely with bundled local Be Vietnam Pro TTF fonts and
 *   inline SVG/text (never calls `fetch()` or loads external images).
 * - Anonymous `dbAs()` only via `loadPlatformStats()` (`give.public_campaigns`).
 * - Honest CDN caching: returns `Cache-Control: no-store` whenever stats fail
 *   to load so CDNs never cache degraded or `0 ₫` fallback cards.
 */
export default async function HomeOpenGraphImage() {
  const [stats, fonts] = await Promise.all([loadPlatformStats(), loadOgFonts()])
  const model = buildHomeOgCardModel(stats)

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
        {/* Top row: Give brand + fundraising mode badges */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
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
              Không giữ tiền hộ
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: OG_COLORS.primarySoft,
                color: OG_COLORS.primary,
                fontSize: "18px",
                fontWeight: 700,
                padding: "8px 14px",
                borderRadius: "4px",
                marginRight: "12px",
              }}
            >
              Từ thiện
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                backgroundColor: OG_COLORS.accentSoft,
                color: OG_COLORS.accent,
                fontSize: "18px",
                fontWeight: 700,
                padding: "8px 14px",
                borderRadius: "4px",
              }}
            >
              Dự án sáng tạo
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

        {/* Hero headline + subtitle */}
        <div style={{ display: "flex", flexDirection: "column", marginTop: "12px", marginBottom: "12px" }}>
          <div
            style={{
              display: "flex",
              fontSize: "48px",
              fontWeight: 700,
              lineHeight: 1.2,
              color: OG_COLORS.text,
            }}
          >
            {model.headline}
          </div>
          <div
            style={{
              display: "flex",
              marginTop: "16px",
              fontSize: "22px",
              lineHeight: 1.45,
              color: OG_COLORS.muted,
            }}
          >
            {model.subtitle}
          </div>
        </div>

        {/* Bottom surface panel: live platform metrics or trust pillars */}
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
            <div style={{ display: "flex", alignItems: "stretch" }}>
              {(model.pillars ?? []).map((pillar, index, arr) => (
                <div
                  key={pillar.title}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    paddingLeft: index > 0 ? "24px" : "0px",
                    paddingRight: index < arr.length - 1 ? "20px" : "0px",
                    borderLeft: index > 0 ? `1px solid ${OG_COLORS.border}` : "none",
                  }}
                >
                  <div style={{ display: "flex", fontSize: "20px", fontWeight: 700, color: OG_COLORS.text }}>
                    {pillar.title}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      marginTop: "8px",
                      fontSize: "16px",
                      lineHeight: 1.4,
                      color: OG_COLORS.muted,
                    }}
                  >
                    {pillar.description}
                  </div>
                </div>
              ))}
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
            <span style={{ display: "flex", color: OG_COLORS.muted }}>{model.footerLeft}</span>
            <span style={{ display: "flex", color: OG_COLORS.primary, fontWeight: 700 }}>{model.footerRight}</span>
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
