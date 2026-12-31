import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/don-vi-to-chuc` 1080×1080 PNG Organizer Pitch Card (Give v115D,
 * DOS/Give#1549).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Zero PII by construction (Decree 13/2023): the only input is the
 *   `realtimeEnabled` flag, so no user text can reach the card or its filename.
 * - Truthful Safe Mode (#886): the "dưới 60 giây" wording appears only when
 *   `realtimeEnabled` is exactly `true`.
 * - `#1208` legal/tax neutrality: the Decree 93/2021 checklist is described as a
 *   self-check, and the card carries an explicit non-binding note.
 */

export const ORGANIZER_PITCH_CARD_SIZE = 1080
export const ORGANIZER_PITCH_CARD_FILENAME = "give-gioi-thieu-ban-dieu-hanh.png"
export const ORGANIZER_PITCH_CARD_FOOTER_URL = "give.vn/don-vi-to-chuc"

const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
} as const

export interface OrganizerPitchCardInput {
  /** Whether automatic reconciliation is live in this environment (`realtime.isRealtimeEnabled`). */
  readonly realtimeEnabled: boolean
}

export interface OrganizerPitchCardBenefit {
  readonly id: "direct-bank" | "public-statement" | "decree-93"
  readonly title: string
  readonly detail: string
}

export interface OrganizerPitchCardModel {
  readonly eyebrow: string
  readonly headline: string
  readonly feeFigure: string
  readonly feeLabel: string
  readonly feeDetail: string
  readonly benefits: readonly OrganizerPitchCardBenefit[]
  readonly disclaimer: string
  readonly footerLine: string
  readonly footerUrl: string
}

/** Builds the deterministic card copy; any flag value other than `true` is treated as Safe Mode. */
export function buildOrganizerPitchCardModel(input: OrganizerPitchCardInput): OrganizerPitchCardModel {
  const realtimeEnabled = input.realtimeEnabled === true

  return {
    eyebrow: "Gửi Ban điều hành / Ban chủ nhiệm CLB",
    headline: "Mở chiến dịch gây quỹ minh bạch cho hoạt động cộng đồng sắp tới",
    feeFigure: "0%",
    feeLabel: "phí nền tảng",
    feeDetail: "Give.vn không thu phần trăm trên tiền ủng hộ thiện nguyện.",
    benefits: [
      {
        id: "direct-bank",
        title: "Tiền về thẳng tài khoản của ban tổ chức",
        detail:
          "Người ủng hộ chuyển qua VietQR vào tài khoản ngân hàng đã xác minh của chiến dịch. Give không giữ tiền hộ.",
      },
      {
        id: "public-statement",
        title: "Sao kê công khai từng giao dịch",
        detail: realtimeEnabled
          ? "Đối chiếu tự động dưới 60 giây với ngân hàng hỗ trợ, kèm nhập sao kê cho 47 ngân hàng Việt Nam."
          : "Đối chiếu thu chi bằng cách nhập sao kê, hỗ trợ toàn bộ 47 ngân hàng Việt Nam.",
      },
      {
        id: "decree-93",
        title: "Tự rà soát theo Nghị định 93/2021",
        detail: "Có sẵn bảng tự kiểm tra tham khảo cho từng giai đoạn: trước, trong và sau khi vận động.",
      },
    ],
    disclaimer:
      "Bản tóm tắt tham khảo để Ban điều hành trao đổi nội bộ, không phải cam kết pháp lý ràng buộc và không thay thế tư vấn pháp lý.",
    footerLine: "Xem chi tiết và tạo bản nháp miễn phí",
    footerUrl: ORGANIZER_PITCH_CARD_FOOTER_URL,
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
 * Renders the 1080×1080 Organizer Pitch Card onto `canvas`. Returns `false`
 * when a 2D canvas context is unavailable.
 */
export function renderOrganizerPitchCardCanvas(canvas: HTMLCanvasElement, model: OrganizerPitchCardModel): boolean {
  const size = ORGANIZER_PITCH_CARD_SIZE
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

  // 1. White canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // 2. Audience eyebrow + Give wordmark
  const headerY = 52
  drawGiveBrand(ctx, size - padX, headerY, sansFont)
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.font = `600 24px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.eyebrow, padX, headerY + 22, contentW - 180)

  // 3. Headline (max 2 lines)
  ctx.textBaseline = "top"
  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  drawLines(model.headline, padX, 126, contentW, 2, 56)

  // 4. 0% platform fee panel
  const feeY = 264
  const feeH = 168
  const feeTextX = padX + 260
  fillRoundedRect(ctx, padX, feeY, contentW, feeH, 12, CARD_COLORS.primarySoft)
  ctx.textBaseline = "middle"
  ctx.font = `700 108px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.feeFigure, padX + 32, feeY + feeH / 2 + 4, 204)
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillText(model.feeLabel, feeTextX, feeY + 28)
  ctx.font = `500 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  drawLines(model.feeDetail, feeTextX, feeY + 82, padX + contentW - 32 - feeTextX, 2, 32)

  // 5. Numbered organizer benefits
  const benefitsY = 470
  const benefitStep = 124
  const benefitTextX = padX + 68
  model.benefits.forEach((benefit, index) => {
    const rowY = benefitsY + index * benefitStep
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
    ctx.fillText(benefit.title, benefitTextX, rowY + 4, padX + contentW - benefitTextX)
    ctx.font = `400 22px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    drawLines(benefit.detail, benefitTextX, rowY + 44, padX + contentW - benefitTextX, 2, 30)
  })

  // 6. #1208-neutral, non-binding note
  const noteY = 850
  fillRoundedRect(ctx, padX, noteY, contentW, 90, 8, CARD_COLORS.surface)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  drawLines(model.disclaimer, padX + 24, noteY + 18, contentW - 48, 2, 28)

  // 7. Footer attribution
  ctx.fillStyle = CARD_COLORS.border
  ctx.fillRect(padX, 968, contentW, 2)
  ctx.textAlign = "center"
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerUrl, size / 2, 986, contentW)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerLine, size / 2, 1026, contentW)
  ctx.textAlign = "left"

  return true
}
