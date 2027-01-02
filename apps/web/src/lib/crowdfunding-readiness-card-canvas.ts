import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import type { PreLaunchTeaserCardModel } from "./crowdfunding-readiness"

/**
 * Lazy-loaded 100% browser-local HTML5 Canvas 2D renderer for the 1:1
 * (1080x1080) "Sắp ra mắt" Pre-Launch Teaser Share Card on `/du-toan-goi-von`
 * (Give v142B, DOS/Give#1849).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 đồng AI spend.
 * - Lookbehind-free, zero U+2014 em-dashes, DESIGN.md semantic light palette,
 *   low corner radii, and Be Vietnam Pro via `resolveCanvasSansFont()`.
 */

export const PRELAUNCH_TEASER_CARD_SIZE = 1080 as const

const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
  accent: "#C2410C",
  accentSoft: "#FFF7ED",
} as const

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number; sansFont: string }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const textWidth = ctx.measureText(text).width
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  const markSize = 44
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.font = `700 34px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const labelX = rightEdge - labelWidth
  const markX = labelX - 12 - markSize

  fillRoundedRect(ctx, markX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.textAlign = "center"
  ctx.font = `700 28px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillText("G", markX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Give", labelX, y + markSize / 2 + 1)
}

/**
 * Renders the 1080x1080 "Sắp ra mắt" Pre-Launch Teaser Card onto `canvas`.
 * Returns `false` if a 2D rendering context is unavailable.
 */
export function renderPreLaunchTeaserCardCanvas(canvas: HTMLCanvasElement, model: PreLaunchTeaserCardModel): boolean {
  const size = PRELAUNCH_TEASER_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 72
  const contentW = size - padX * 2

  // 1. Calm editorial background + accent top rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.accent
  ctx.fillRect(0, 0, size, 16)

  // 2. Top badges ("SẮP RA MẮT" + vertical) & Give wordmark
  const headerY = 56
  drawGiveBrand(ctx, size - padX, headerY, sansFont)
  const badgeW = drawBadge(ctx, "SẮP RA MẮT", padX, headerY, {
    bg: CARD_COLORS.accentSoft,
    fg: CARD_COLORS.accent,
    fontSize: 22,
    height: 44,
    padX: 18,
    sansFont,
  })
  drawBadge(ctx, model.verticalLabel, padX + badgeW + 14, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.text,
    fontSize: 21,
    height: 44,
    padX: 18,
    sansFont,
  })

  // 3. Project title (max 2 lines) & short tagline (max 2 lines)
  let cursorY = 148
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 52px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.title, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 66
  }

  cursorY += 16
  ctx.font = `400 28px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const taglineLines = wrapCanvasLines(ctx, model.tagline, contentW, 2)
  for (const line of taglineLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 40
  }

  // 4. Primary funding goal highlight panel
  const goalPanelY = Math.max(384, cursorY + 28)
  const goalPanelH = 204
  fillRoundedRect(ctx, padX, goalPanelY, contentW, goalPanelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("MỤC TIÊU GỌI VỐN DỰ KIẾN", padX + 36, goalPanelY + 32)

  ctx.font = `700 64px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.goalText, padX + 36, goalPanelY + 72, contentW - 72)

  ctx.font = `600 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.feeBadgeText, padX + 36, goalPanelY + 154, contentW - 72)

  // 5. Two side-by-side info tiles: Launch window + Readiness status
  const tilesY = goalPanelY + goalPanelH + 28
  const tileGap = 24
  const tileW = Math.floor((contentW - tileGap) / 2)
  const tileH = 148

  fillRoundedRect(ctx, padX, tilesY, tileW, tileH, 12, CARD_COLORS.primarySoft)
  ctx.font = `600 21px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText("THỜI ĐIỂM MỞ QUỸ", padX + 28, tilesY + 24)
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  wrapCanvasLines(ctx, model.launchWindowLabel, tileW - 56, 2).forEach((line, idx) => {
    ctx.fillText(line, padX + 28, tilesY + 60 + idx * 34)
  })

  const rightTileX = padX + tileW + tileGap
  fillRoundedRect(ctx, rightTileX, tilesY, tileW, tileH, 12, CARD_COLORS.surface)
  ctx.font = `600 21px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("LỘ TRÌNH & SẴN SÀNG", rightTileX + 28, tilesY + 24)
  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.durationText, rightTileX + 28, tilesY + 56, tileW - 56)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  wrapCanvasLines(ctx, model.readinessText, tileW - 56, 2).forEach((line, idx) => {
    ctx.fillText(line, rightTileX + 28, tilesY + 90 + idx * 24)
  })

  // 6. VIP Waitlist CTA strip
  const ctaY = tilesY + tileH + 28
  const ctaH = 92
  fillRoundedRect(ctx, padX, ctaY, contentW, ctaH, 12, CARD_COLORS.accentSoft)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.accent
  ctx.fillText(
    "Theo dõi sớm để nhận thông báo suất Early Bird khi dự án mở quỹ",
    size / 2,
    ctaY + ctaH / 2,
    contentW - 48
  )

  // 7. Footer branding
  const footerRuleY = 958
  ctx.fillStyle = CARD_COLORS.border
  ctx.fillRect(padX, footerRuleY, contentW, 2)

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerRuleY + 24, contentW)

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerRuleY + 62, contentW)
  ctx.textAlign = "left"

  return true
}
