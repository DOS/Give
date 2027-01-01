import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import {
  DEMO_WATERMARK_TEXT,
  getDeadlineSummaryText,
  MONO_FONT,
  NON_CUSTODY_FOOTER_LINE_1,
  NON_CUSTODY_FOOTER_LINE_2,
  resolvePosterLayout,
  type PosterRenderOptions,
  type VietQrPosterModel,
} from "./vietqr-poster"

// ---------------------------------------------------------------------------
// Canvas 2D Poster Renderer (Crisp 1080px PNG Output)
// ---------------------------------------------------------------------------

function fillRoundedRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2
): void {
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

/**
 * Renders the VietQR Poster onto an `HTMLCanvasElement` at full 1080px export
 * resolution (`1080×1350`, `1080×1920`, or `1080×1080`) ready for `exportCanvasPng()`.
 */
export function renderPosterToCanvas(
  canvas: HTMLCanvasElement,
  model: VietQrPosterModel,
  options: PosterRenderOptions
): void {
  const layout = resolvePosterLayout(options)
  const { spec, theme, padX, contentW } = layout

  canvas.width = spec.width
  canvas.height = spec.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const sansFont = resolveCanvasSansFont()
  const isCompact = spec.id === "square_1x1"

  // Background + top accent bar
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, spec.width, spec.height)
  ctx.fillStyle = theme.accentBar
  ctx.fillRect(0, 0, spec.width, 16)

  // Header badge
  const badgeText = model.isDemoPlaceholder ? DEMO_WATERMARK_TEXT : "VIETQR MINH BẠCH · NĐ 93/2021"
  const badgeBg = model.isDemoPlaceholder ? theme.dangerBg : theme.primarySoft
  const badgeFg = model.isDemoPlaceholder ? theme.dangerText : theme.primary
  ctx.font = `700 20px ${sansFont}`
  const badgeW = Math.min(contentW - 180, Math.ceil(ctx.measureText(badgeText).width + 40))
  fillRoundedRectCanvas(ctx, padX, layout.headerY, badgeW, 44, 6, badgeBg)
  ctx.fillStyle = badgeFg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(badgeText, padX + 20, layout.headerY + 23)

  // Give.vn brand mark top-right
  const brandMarkX = spec.width - padX - 148
  fillRoundedRectCanvas(ctx, brandMarkX, layout.headerY + 2, 40, 40, 6, theme.primary)
  ctx.fillStyle = theme.primaryFg
  ctx.font = `700 24px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", brandMarkX + 20, layout.headerY + 23)

  ctx.textAlign = "left"
  ctx.fillStyle = theme.text
  ctx.font = `700 28px ${sansFont}`
  ctx.fillText("Give.vn", brandMarkX + 52, layout.headerY + 23)

  // Campaign title
  ctx.textBaseline = "top"
  ctx.fillStyle = theme.text
  ctx.font = `700 ${layout.titleFontSize}px ${sansFont}`
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, layout.titleMaxLines)
  let cursorY = layout.titleY
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += layout.titleLineHeight
  }

  // Organizer line
  if (model.organizerName) {
    ctx.font = `500 ${layout.organizerFontSize}px ${sansFont}`
    ctx.fillStyle = theme.muted
    const orgLine = wrapCanvasLines(ctx, `Đơn vị tổ chức: ${model.organizerName}`, contentW, 1)[0] ?? ""
    ctx.fillText(orgLine, padX, cursorY + 10)
  }

  // Main VietQR + Bank Details Card
  fillRoundedRectCanvas(ctx, padX, layout.mainCardY, contentW, layout.mainCardH, 8, theme.surface, theme.border, 2)

  let qrBoxX: number
  let qrBoxY: number
  let detailsX: number
  let detailsY: number
  let detailsW: number

  if (layout.isStackedQr) {
    qrBoxX = Math.floor(padX + (contentW - layout.qrSize) / 2)
    qrBoxY = layout.mainCardY + 34
    detailsX = padX + 44
    detailsY = qrBoxY + layout.qrSize + 34
    detailsW = contentW - 88
  } else {
    const innerPad = isCompact ? 32 : 40
    qrBoxX = padX + innerPad
    qrBoxY = Math.floor(layout.mainCardY + (layout.mainCardH - layout.qrSize) / 2)
    detailsX = qrBoxX + layout.qrSize + (isCompact ? 36 : 44)
    detailsY = layout.mainCardY + (isCompact ? 28 : 32)
    detailsW = padX + contentW - innerPad - detailsX
  }

  // QR white frame + sharp modules
  const qrFramePad = 14
  fillRoundedRectCanvas(
    ctx,
    qrBoxX - qrFramePad,
    qrBoxY - qrFramePad,
    layout.qrSize + qrFramePad * 2,
    layout.qrSize + qrFramePad * 2,
    6,
    theme.qrCardBg,
    theme.qrCardBorder,
    2
  )
  drawQrMatrix(ctx, model.qrMatrix, qrBoxX, qrBoxY, layout.qrSize)

  // Demo watermark stamp over QR when isDemoPlaceholder === true
  if (model.isDemoPlaceholder) {
    const cx = qrBoxX + layout.qrSize / 2
    const cy = qrBoxY + layout.qrSize / 2
    const stampW = layout.qrSize + 28
    const stampH = 58
    const canTransform =
      typeof ctx.save === "function" &&
      typeof ctx.translate === "function" &&
      typeof ctx.rotate === "function" &&
      typeof ctx.restore === "function"

    if (canTransform) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate((-18 * Math.PI) / 180)
      fillRoundedRectCanvas(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 6, theme.dangerBg, theme.dangerText, 3)
      ctx.fillStyle = theme.dangerText
      ctx.font = `700 18px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(DEMO_WATERMARK_TEXT, 0, 1)
      ctx.restore()
    } else {
      fillRoundedRectCanvas(
        ctx,
        cx - stampW / 2,
        cy - stampH / 2,
        stampW,
        stampH,
        6,
        theme.dangerBg,
        theme.dangerText,
        3
      )
      ctx.fillStyle = theme.dangerText
      ctx.font = `700 18px ${sansFont}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(DEMO_WATERMARK_TEXT, cx, cy + 1)
    }
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
  }

  // Bank Details column / block
  let dy = detailsY
  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  ctx.font = `700 18px ${sansFont}`
  ctx.fillStyle = theme.primary
  ctx.fillText(model.isDynamicQr ? "QUÉT VIETQR (ĐÃ ĐIỀN SỐ TIỀN)" : "QUÉT VIETQR CHUYỂN KHOẢN", detailsX, dy)
  dy += isCompact ? 34 : 40

  ctx.font = `700 ${isCompact ? 30 : 34}px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(model.bankShortName, detailsX, dy)
  dy += isCompact ? 44 : 50

  if (!isCompact) {
    ctx.font = `400 19px ${sansFont}`
    ctx.fillStyle = theme.muted
    const fullBank = wrapCanvasLines(ctx, model.bankFullName, detailsW, 1)[0] ?? model.bankFullName
    ctx.fillText(fullBank, detailsX, dy)
    dy += 34
  }

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Số tài khoản nhận", detailsX, dy)
  dy += 28

  ctx.font = `700 ${isCompact ? 34 : 40}px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(model.accountNumber, detailsX, dy)
  dy += isCompact ? 50 : 58

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Chủ tài khoản", detailsX, dy)
  dy += 26

  ctx.font = `700 ${isCompact ? 23 : 25}px ${sansFont}`
  ctx.fillStyle = theme.text
  const holderLines = wrapCanvasLines(ctx, model.accountHolderName, detailsW, 2)
  for (const line of holderLines) {
    ctx.fillText(line, detailsX, dy)
    dy += 30
  }
  dy += isCompact ? 12 : 18

  if (model.presetAmountText) {
    const pillH = isCompact ? 46 : 52
    fillRoundedRectCanvas(ctx, detailsX, dy, detailsW, pillH, 6, theme.primarySoft)
    ctx.fillStyle = theme.primary
    ctx.font = `700 ${isCompact ? 20 : 22}px ${sansFont}`
    ctx.textBaseline = "middle"
    ctx.fillText(`Số tiền gợi ý: ${model.presetAmountText}`, detailsX + 18, dy + pillH / 2 + 1)
    ctx.textBaseline = "top"
    dy += pillH + (isCompact ? 14 : 18)
  }

  // ASCII transfer note box
  const noteBoxH = isCompact ? 82 : 94
  fillRoundedRectCanvas(ctx, detailsX, dy, detailsW, noteBoxH, 6, theme.noteBg, theme.noteBorder, 2)
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText("Nội dung chuyển khoản (không dấu)", detailsX + 18, dy + 14)

  ctx.font = `700 ${isCompact ? 22 : 25}px ${MONO_FONT}`
  ctx.fillStyle = theme.text
  const noteDisplay = model.transferNoteAscii || "(Không đặt sẵn — người gửi tự ghi)"
  const noteLine = wrapCanvasLines(ctx, noteDisplay, detailsW - 36, 1)[0] ?? noteDisplay
  ctx.fillText(noteLine, detailsX + 18, dy + (isCompact ? 46 : 50))

  // Decree 93 Transparency Strip
  fillRoundedRectCanvas(ctx, padX, layout.decreeY, contentW, layout.decreeH, 8, theme.surface, theme.border, 2)
  const decPadX = padX + 32
  const decInnerW = contentW - 64

  ctx.font = `700 20px ${sansFont}`
  ctx.fillStyle = theme.primary
  ctx.fillText("THÔNG TIN MINH BẠCH THEO NGHỊ ĐỊNH 93/2021/NĐ-CP", decPadX, layout.decreeY + (isCompact ? 20 : 26))

  const colGap = 24
  const colW = Math.floor((decInnerW - colGap * 2) / 3)
  const colY = layout.decreeY + (isCompact ? 58 : 68)
  const deadlineText = getDeadlineSummaryText(model)
  const targetText = model.targetAmountText ?? "Tự do theo nhu cầu thực tế"
  const dedicatedText = model.dedicatedAccountDeclared
    ? "Tài khoản ngân hàng riêng (Điều 17)"
    : "Khuyến nghị tách tài khoản riêng (Điều 17)"

  const columns = [
    { label: "Mục tiêu vận động", value: targetText, color: theme.text },
    {
      label: "Hạn tiếp nhận",
      value: deadlineText,
      color: model.isPastDeadline ? theme.warningText : theme.text,
    },
    {
      label: "Nguyên tắc tài khoản",
      value: dedicatedText,
      color: model.dedicatedAccountDeclared ? theme.text : theme.warningText,
    },
  ] as const

  columns.forEach((col, idx) => {
    const cx = decPadX + idx * (colW + colGap)
    ctx.font = `500 17px ${sansFont}`
    ctx.fillStyle = theme.muted
    ctx.fillText(col.label, cx, colY)

    ctx.font = `700 ${isCompact ? 20 : 22}px ${sansFont}`
    ctx.fillStyle = col.color
    const lines = wrapCanvasLines(ctx, col.value, colW, 2)
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, cx, colY + 28 + lIdx * 28)
    })
  })

  if (!isCompact && model.beneficiaryNote) {
    ctx.font = `400 19px ${sansFont}`
    ctx.fillStyle = theme.muted
    const lines = wrapCanvasLines(ctx, `Ghi chú thụ hưởng & chứng từ: ${model.beneficiaryNote}`, decInnerW, 2)
    const noteStartY = layout.decreeY + layout.decreeH - (lines.length > 1 ? 66 : 42)
    lines.forEach((line, idx) => {
      ctx.fillText(line, decPadX, noteStartY + idx * 28)
    })
  }

  // Mandatory Non-Custody Footer
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, layout.footerY)
  ctx.lineTo(spec.width - padX, layout.footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 19px ${sansFont}`
  ctx.fillStyle = theme.text
  ctx.fillText(NON_CUSTODY_FOOTER_LINE_1, spec.width / 2, layout.footerY + (isCompact ? 24 : 30))

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = theme.muted
  ctx.fillText(`${NON_CUSTODY_FOOTER_LINE_2} · give.vn`, spec.width / 2, layout.footerY + (isCompact ? 56 : 64))
  ctx.textAlign = "left"
}
