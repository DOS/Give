import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { CANONICAL_GIVE_SHARE_ORIGIN, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

/**
 * Pure, client-safe view-model builder, 5-line press/community fact sheet
 * generator, and 100% browser-local HTML5 Canvas 2D renderer for the
 * `/gioi-thieu` 1080x1080 PNG Fact Card (Give v116E, DOS/Give#1559).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Zero PII and zero `GV...` receipt/demo codes by construction (Decree 13/2023):
 *   the card takes only the `realtimeEnabled` flag, and the 5-line intro
 *   sanitizes `origin` strictly to `https://give.vn` or safe `https://*.give.vn`
 *   with a fail-closed fallback on `detectTextPiiKinds`.
 * - Honest Safe Mode (#886): automatic `< 60 giây` matching appears ONLY when
 *   `realtimeEnabled === true`.
 * - Legal/tax neutrality (#1208): no TNDN tax-deduction promises, no binding
 *   legal commitments, and no internal vendor/technical jargon.
 * - Plain Vietnamese without U+2014 em-dashes; exact phrase
 *   `Không giữ tiền · 0% phí nền tảng`.
 */

export const ABOUT_FACT_CARD_SIZE = 1080
export const ABOUT_FACT_CARD_FILENAME = "give-thong-tin-bao-chi-cong-dong.png"
export const ABOUT_FACT_CARD_FOOTER_URL = "give.vn/gioi-thieu"
export const ABOUT_PRESS_KIT_CANONICAL_ORIGIN = CANONICAL_GIVE_SHARE_ORIGIN
export const ABOUT_PRESS_KIT_COPY_LABEL = "Chép giới thiệu 5 dòng"
export const ABOUT_PRESS_KIT_TOAST_LABEL = "giới thiệu 5 dòng về Give.vn"
export const ABOUT_PRESS_KIT_EXPORT_BUTTON_LABEL = "Tải thẻ thông tin PNG (1080×1080)"

const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
} as const

export interface AboutPressFactSheetInput {
  /** Optional site origin; sanitized strictly to `https://give.vn` or safe `https://*.give.vn`. */
  readonly origin?: string | null
  /**
   * Whether automatic `< 60 giây` matching is active in this environment.
   * Fails closed to Safe Mode for any value other than strictly `true`.
   */
  readonly realtimeEnabled?: boolean
}

export interface AboutFactCardInput {
  /**
   * Whether automatic `< 60 giây` matching is active in this environment.
   * Fails closed to Safe Mode for any value other than strictly `true`.
   */
  readonly realtimeEnabled?: boolean
}

export interface AboutFactCardPillar {
  readonly id: "direct-bank" | "modes" | "verification"
  readonly title: string
  readonly detail: string
}

export interface AboutFactCardModel {
  readonly eyebrow: string
  readonly headline: string
  readonly tagline: string
  readonly feeFigure: string
  readonly feeDetail: string
  readonly pillars: readonly AboutFactCardPillar[]
  readonly disclaimer: string
  readonly footerUrl: string
  readonly footerLine: string
}

/**
 * Sanitizes an origin strictly to `https://give.vn` (canonicalizing
 * `https://www.give.vn`) or a safe non-PII, non-`GV` `https://<subdomain>.give.vn`.
 */
export function sanitizeAboutPressOrigin(origin?: string | null): string {
  return sanitizeGiveShareOrigin(origin)
}

function assemblePressSheetLines(safeOrigin: string, realtimeEnabled: boolean): string {
  const aboutUrl = `${safeOrigin}/gioi-thieu`
  const ledgerUrl = `${safeOrigin}/minh-bach`
  const decree93Url = `${safeOrigin}/nghi-dinh-93`

  return [
    "Give.vn (vận hành bởi DOS Labs Vietnam): Không giữ tiền · 0% phí nền tảng.",
    "Dòng tiền minh bạch: Tiền ủng hộ đi thẳng qua VietQR vào tài khoản ngân hàng riêng đã xác minh của từng chiến dịch.",
    realtimeEnabled
      ? "Đối soát công khai: Tự động khớp < 60 giây cho ngân hàng hỗ trợ và đọc file sao kê cho hầu hết ngân hàng Việt Nam."
      : "Đối soát công khai: Hỗ trợ đọc file sao kê cho hầu hết ngân hàng Việt Nam để ai cũng tự kiểm chứng.",
    `Hai hình thức & tham chiếu: Give (từ thiện linh hoạt), Back (chỉ thu khi đạt đủ 100% mục tiêu), công cụ Nghị định 93/2021 (${decree93Url}).`,
    `Tìm hiểu & kiểm chứng: ${aboutUrl} · ${ledgerUrl} (thông tin tham khảo, không kèm dữ liệu cá nhân).`,
  ].join("\n")
}

/**
 * Builds a crisp, scannable 5-line plain-Vietnamese intro for journalists,
 * clubs, and community partners. Fails closed to Safe Mode unless
 * `input.realtimeEnabled === true`, and falls back to `https://give.vn` if a
 * candidate ever trips the Decree 13 PII guard.
 */
export function buildAboutPressFactSheet(input: AboutPressFactSheetInput = {}): string {
  const safeOrigin = sanitizeAboutPressOrigin(input.origin)
  const realtimeEnabled = input.realtimeEnabled === true
  const candidate = assemblePressSheetLines(safeOrigin, realtimeEnabled)
  if (detectTextPiiKinds(candidate).length > 0) {
    return assemblePressSheetLines(ABOUT_PRESS_KIT_CANONICAL_ORIGIN, realtimeEnabled)
  }
  return candidate
}

/** Builds the deterministic 1080x1080 Fact Card copy; fails closed to Safe Mode unless `realtimeEnabled === true`. */
export function buildAboutFactCardModel(input: AboutFactCardInput = {}): AboutFactCardModel {
  const realtimeEnabled = input.realtimeEnabled === true

  return {
    eyebrow: "Thông tin nhanh cho báo chí & cộng đồng",
    headline: "Give.vn: Nền tảng gây quỹ minh bạch tại Việt Nam",
    tagline: "Không giữ tiền · 0% phí nền tảng",
    feeFigure: "0%",
    feeDetail: "100% tiền ủng hộ đi thẳng tới tài khoản chiến dịch qua VietQR.",
    pillars: [
      {
        id: "direct-bank",
        title: "Tiền đi thẳng, Give không giữ tiền",
        detail: "Mỗi chiến dịch dùng tài khoản ngân hàng riêng đã xác minh, không qua trung gian.",
      },
      {
        id: "modes",
        title: "Hai hình thức: Give & Back",
        detail: "Give linh hoạt cho thiện nguyện; Back chỉ thu khi dự án đạt đủ 100% mục tiêu.",
      },
      {
        id: "verification",
        title: "Sao kê công khai & Nghị định 93/2021",
        detail: realtimeEnabled
          ? "Đối soát tự động < 60 giây cho ngân hàng hỗ trợ, kèm đọc file sao kê cho hầu hết ngân hàng Việt Nam."
          : "Hỗ trợ đọc file sao kê cho hầu hết ngân hàng Việt Nam để cộng đồng tự kiểm chứng.",
      },
    ],
    disclaimer:
      "Thông tin tham khảo do DOS Labs Vietnam vận hành; không kèm dữ liệu cá nhân và không phải tư vấn pháp lý.",
    footerUrl: ABOUT_FACT_CARD_FOOTER_URL,
    footerLine: "Xem chi tiết và bộ công cụ minh bạch công khai",
  }
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string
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
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  const markSize = 42
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.font = `700 32px ${sansFont}`
  const labelX = rightEdge - ctx.measureText("Give").width
  const markX = labelX - 12 - markSize
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText("Give", labelX, y + markSize / 2 + 1)

  fillRoundedRect(ctx, markX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.textAlign = "center"
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillText("G", markX + markSize / 2, y + markSize / 2 + 1)
}

/**
 * Renders the 1080x1080 About Press & Community Fact Card onto `canvas`.
 * Returns `false` when a 2D canvas context is unavailable.
 */
export function renderAboutFactCardCanvas(canvas: HTMLCanvasElement, model: AboutFactCardModel): boolean {
  const size = ABOUT_FACT_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 72
  const contentW = size - padX * 2

  function drawLines(text: string, x: number, y: number, maxWidth: number, maxLines: number, lineHeight: number) {
    wrapCanvasLines(ctx!, text, maxWidth, maxLines).forEach((line, index) => {
      ctx!.fillText(line, x, y + index * lineHeight)
    })
  }

  // 1. White background + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // 2. Eyebrow + Give wordmark
  const headerY = 48
  drawGiveBrand(ctx, size - padX, headerY, sansFont)
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.font = `600 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.eyebrow, padX, headerY + 22, contentW - 180)

  // 3. Headline (max 2 lines)
  ctx.textBaseline = "top"
  ctx.font = `700 42px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  drawLines(model.headline, padX, 120, contentW, 2, 54)

  // 4. Core promise panel ("Không giữ tiền · 0% phí nền tảng")
  const panelY = 250
  const panelH = 180
  const panelTextX = padX + 252
  fillRoundedRect(ctx, padX, panelY, contentW, panelH, 12, CARD_COLORS.primarySoft)
  ctx.textBaseline = "middle"
  ctx.font = `700 100px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.feeFigure, padX + 32, panelY + panelH / 2 + 4, 200)
  ctx.textBaseline = "top"
  ctx.font = `700 28px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.tagline, panelTextX, panelY + 34, padX + contentW - 32 - panelTextX)
  ctx.font = `500 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  drawLines(model.feeDetail, panelTextX, panelY + 86, padX + contentW - 32 - panelTextX, 2, 31)

  // 5. Three numbered fact pillars
  const pillarsY = 466
  const pillarStep = 124
  const pillarTextX = padX + 68
  model.pillars.forEach((pillar, index) => {
    const rowY = pillarsY + index * pillarStep
    fillRoundedRect(ctx, padX, rowY, 44, 44, 8, CARD_COLORS.primarySoft)
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.font = `700 24px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.primary
    ctx.fillText(String(index + 1), padX + 22, rowY + 23)

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `700 28px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    ctx.fillText(pillar.title, pillarTextX, rowY, padX + contentW - pillarTextX)
    ctx.font = `400 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    drawLines(pillar.detail, pillarTextX, rowY + 46, padX + contentW - pillarTextX, 2, 30)
  })

  // 6. #1208-neutral reference note
  const noteY = 846
  fillRoundedRect(ctx, padX, noteY, contentW, 92, 8, CARD_COLORS.surface)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  drawLines(model.disclaimer, padX + 24, noteY + 18, contentW - 48, 2, 27)

  // 7. Footer attribution
  ctx.fillStyle = CARD_COLORS.border
  ctx.fillRect(padX, 964, contentW, 2)
  ctx.textAlign = "center"
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerUrl, size / 2, 982, contentW)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerLine, size / 2, 1022, contentW)
  ctx.textAlign = "left"

  return true
}
