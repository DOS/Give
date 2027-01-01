import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import {
  buildEntitySummaryItems,
  buildV101ContextPills,
  DARK_PALETTE,
  resolveCardVerdictTone,
  resolveFindingDotColor,
  resolveRiskTone,
  VERIFICATION_CARD_FORMATS,
  type VerificationCardFormatId,
  type VerificationCardModel,
} from "./verification-card"

// ---------------------------------------------------------------------------
// Canvas 2D PNG Renderer (1080px, Zero Network Fetches)
// ---------------------------------------------------------------------------

/**
 * Draws a filled (and optionally stroked) rounded rectangle onto a Canvas 2D context.
 */
export function fillRoundedRectCanvas(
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
 * Draws the Decree 13 verification card onto an `HTMLCanvasElement` at crisp
 * 1080px export resolution (`1080×1080` or `1080×1920`).
 */
export function renderVerificationCardToCanvas(
  canvas: HTMLCanvasElement,
  model: VerificationCardModel,
  format: VerificationCardFormatId = "square_1x1"
): void {
  const spec = VERIFICATION_CARD_FORMATS[format] ?? VERIFICATION_CARD_FORMATS.square_1x1
  canvas.width = spec.width
  canvas.height = spec.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const sansFont = resolveCanvasSansFont()
  const isStory = spec.id === "story_9x16"
  const tone = resolveCardVerdictTone(model.verdictTone, model.riskLevel)
  const padX = 64
  const contentW = spec.width - padX * 2
  const vPadX = padX + 36
  const vInnerW = contentW - 72
  const contextPills = buildV101ContextPills(model)
  const hasContextPills = contextPills.length > 0

  // Background + Top Risk Bar
  ctx.fillStyle = DARK_PALETTE.bg
  ctx.fillRect(0, 0, spec.width, spec.height)
  ctx.fillStyle = tone.bar
  ctx.fillRect(0, 0, spec.width, 14)

  // Brand Header
  const headerY = isStory ? 60 : 38
  fillRoundedRectCanvas(ctx, padX, headerY, 44, 44, 6, DARK_PALETTE.primary)
  ctx.fillStyle = DARK_PALETTE.primaryFg
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", padX + 22, headerY + 23)

  ctx.textAlign = "left"
  ctx.fillStyle = DARK_PALETTE.text
  ctx.font = `700 24px ${sansFont}`
  ctx.fillText("Give.vn · Kiểm tra an toàn thiện nguyện", padX + 58, headerY + 23)

  const privacyBadgeText = model.isDemo ? "HỒ SƠ GIẢ LẬP · NĐ 13" : "ẨN DANH NĐ 13"
  ctx.font = `700 16px ${sansFont}`
  const privacyBadgeW = Math.ceil(ctx.measureText(privacyBadgeText).width + 32)
  const privacyBadgeX = spec.width - padX - privacyBadgeW
  fillRoundedRectCanvas(ctx, privacyBadgeX, headerY + 4, privacyBadgeW, 36, 6, DARK_PALETTE.primarySoft)
  ctx.textAlign = "center"
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText(privacyBadgeText, privacyBadgeX + privacyBadgeW / 2, headerY + 23)

  // Verdict Card
  const verdictY = isStory ? 142 : 102
  const verdictH = isStory ? 344 : 260
  fillRoundedRectCanvas(ctx, padX, verdictY, contentW, verdictH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.textAlign = "left"
  ctx.font = `700 21px ${sansFont}`
  const riskBadgeW = Math.min(500, Math.ceil(ctx.measureText(model.riskBadgeLabel).width + 44))
  fillRoundedRectCanvas(ctx, vPadX, verdictY + 28, riskBadgeW, 44, 6, tone.bg)
  ctx.fillStyle = tone.fg
  ctx.textBaseline = "middle"
  ctx.fillText(model.riskBadgeLabel, vPadX + 22, verdictY + 51)

  // Score Right
  const scoreRightX = vPadX + vInnerW
  ctx.textAlign = "right"
  ctx.textBaseline = "top"
  ctx.font = `600 20px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  ctx.fillText("Chỉ số rủi ro", scoreRightX, verdictY + 30)

  ctx.font = `700 ${isStory ? 84 : 72}px ${sansFont}`
  ctx.fillStyle = tone.fg
  ctx.fillText(`${model.score}/100`, scoreRightX, verdictY + (isStory ? 66 : 58))

  // Trust Headline Left
  ctx.textAlign = "left"
  ctx.font = `700 ${isStory ? 34 : 29}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const trustLines = wrapCanvasLines(ctx, model.trustLabel, vInnerW - (isStory ? 340 : 290), 2)
  trustLines.forEach((line, idx) => {
    ctx.fillText(line, vPadX, verdictY + (isStory ? 96 : 86) + idx * (isStory ? 44 : 36))
  })

  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  const metaText = wrapCanvasLines(ctx, `${model.sourceLabel} · ${model.checkedAtDisplay}`, vInnerW, 1)[0] ?? ""
  ctx.fillText(metaText, vPadX, verdictY + (isStory ? 216 : 172))

  // Score Progress Bar
  const barY = verdictY + verdictH - (isStory ? 54 : 40)
  const barH = 16
  fillRoundedRectCanvas(ctx, vPadX, barY, vInnerW, barH, 6, DARK_PALETTE.border)
  const fillW = Math.round((vInnerW * model.score) / 100)
  if (fillW > 0) {
    fillRoundedRectCanvas(ctx, vPadX, barY, Math.max(16, fillW), barH, 6, tone.bar)
  }

  // Subject Summary Card
  const subjectY = verdictY + verdictH + (isStory ? 28 : 18)
  const subjectH = isStory ? (hasContextPills ? 276 : 228) : hasContextPills ? 204 : 166
  fillRoundedRectCanvas(ctx, padX, subjectY, contentW, subjectH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText("ĐỐI TƯỢNG ĐỐI CHIẾU (ĐÃ CHE THEO NGHỊ ĐỊNH 13)", vPadX, subjectY + 20)

  if (hasContextPills) {
    let pillCursorX = vPadX
    const pillY = subjectY + (isStory ? 52 : 48)
    const pillH = isStory ? 38 : 34
    ctx.font = `600 ${isStory ? 18 : 17}px ${sansFont}`
    for (const pill of contextPills) {
      const remaining = vInnerW - (pillCursorX - vPadX)
      if (remaining < 120) break
      const measuredW = Math.ceil(ctx.measureText(pill.text).width + 32)
      const pillW = Math.min(remaining, Math.max(140, measuredW))
      fillRoundedRectCanvas(ctx, pillCursorX, pillY, pillW, pillH, 6, pill.bg)
      ctx.fillStyle = pill.fg
      ctx.textBaseline = "middle"
      const fittedPillText = wrapCanvasLines(ctx, pill.text, pillW - 24, 1)[0] ?? pill.text
      ctx.fillText(fittedPillText, pillCursorX + 16, pillY + pillH / 2 + 1)
      pillCursorX += pillW + 14
    }
    ctx.textBaseline = "top"
  }

  ctx.font = `700 ${isStory ? 30 : 26}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const subjectLines = wrapCanvasLines(ctx, model.subjectLabel, vInnerW, isStory ? 2 : 1)
  const subjectTextTopY = hasContextPills ? subjectY + (isStory ? 102 : 94) : subjectY + (isStory ? 54 : 52)
  subjectLines.forEach((line, idx) => {
    ctx.fillText(line, vPadX, subjectTextTopY + idx * 38)
  })

  const entityLine = buildEntitySummaryItems(model).join("  ·  ")
  ctx.font = `600 ${isStory ? 22 : 21}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  const wrappedEntity = wrapCanvasLines(ctx, entityLine, vInnerW, 1)[0] ?? ""
  const entityY = hasContextPills ? subjectY + (isStory ? 188 : 134) : subjectY + (isStory ? 140 : 94)
  ctx.fillText(wrappedEntity, vPadX, entityY)

  ctx.font = `500 ${isStory ? 19 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.muted
  const wrappedStatus = wrapCanvasLines(ctx, model.dosafeStatusText, vInnerW, 1)[0] ?? ""
  ctx.fillText(wrappedStatus, vPadX, entityY + (isStory ? 36 : 30))

  // Story 9:16 4-Pillar Mini Scorecard
  let findingsY = subjectY + subjectH + (isStory ? 28 : 18)
  if (isStory) {
    const pillarsH = 178
    fillRoundedRectCanvas(ctx, padX, findingsY, contentW, pillarsH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)
    ctx.font = `700 17px ${sansFont}`
    ctx.fillStyle = DARK_PALETTE.primary
    ctx.fillText("MỨC RỦI RO THEO TỪNG TIÊU CHÍ", vPadX, findingsY + 22)

    const gap = 16
    const tileW = Math.floor((vInnerW - gap * 3) / 4)
    const tileY = findingsY + 58
    model.pillars.forEach((p, idx) => {
      const tx = vPadX + idx * (tileW + gap)
      const pTone = resolveRiskTone(p.level)
      const pillarScoreColor =
        !p.checked || (model.verdictTone !== "safe" && p.level === "low") ? DARK_PALETTE.muted : pTone.fg
      fillRoundedRectCanvas(ctx, tx, tileY, tileW, 94, 6, DARK_PALETTE.surfaceRaised)
      ctx.font = `500 17px ${sansFont}`
      ctx.fillStyle = DARK_PALETTE.muted
      ctx.fillText(p.label, tx + 16, tileY + 16)
      ctx.font = `700 28px ${sansFont}`
      ctx.fillStyle = pillarScoreColor
      ctx.fillText(p.checked ? `${p.score}/100` : "—", tx + 16, tileY + 48)
    })
    findingsY += pillarsH + 28
  }

  // Findings Panel
  const footerH = isStory ? 136 : 104
  const footerY = spec.height - footerH
  const findingsH = footerY - findingsY - (isStory ? 28 : 18)
  fillRoundedRectCanvas(ctx, padX, findingsY, contentW, findingsH, 8, DARK_PALETTE.surface, DARK_PALETTE.border, 2)

  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText("TÓM TẮT TÍN HIỆU NỔI BẬT", vPadX, findingsY + 22)

  let fy = findingsY + (isStory ? 64 : 54)
  const lineStep = isStory ? 34 : 28
  const findingGap = isStory ? 24 : 14
  const maxLines = isStory ? 3 : 2
  const maxFindings = isStory ? 4 : 3

  ctx.font = `500 ${isStory ? 24 : 21}px ${sansFont}`
  for (const finding of model.findings.slice(0, maxFindings)) {
    if (fy + lineStep > findingsY + findingsH - 18) break
    const lines = wrapCanvasLines(ctx, finding.text, vInnerW - 28, maxLines)
    ctx.beginPath()
    ctx.arc(vPadX + 8, fy + (isStory ? 14 : 12), 6, 0, Math.PI * 2)
    ctx.fillStyle = resolveFindingDotColor(finding.severity)
    ctx.fill()

    ctx.fillStyle = DARK_PALETTE.text
    lines.forEach((line, idx) => {
      ctx.fillText(line, vPadX + 28, fy + idx * lineStep)
    })
    fy += lines.length * lineStep + findingGap
  }

  // Mandatory Non-Custody Legal Footer
  ctx.strokeStyle = DARK_PALETTE.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerY)
  ctx.lineTo(spec.width - padX, footerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `600 ${isStory ? 20 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.text
  ctx.fillText(model.footerLine1, spec.width / 2, footerY + (isStory ? 32 : 22))

  ctx.font = `600 ${isStory ? 19 : 18}px ${sansFont}`
  ctx.fillStyle = DARK_PALETTE.primary
  ctx.fillText(model.footerLine2, spec.width / 2, footerY + (isStory ? 68 : 54))
  ctx.textAlign = "left"
}

/**
 * Renders the verification card onto an offscreen 1080px HTML5 Canvas and
 * resolves to a PNG `Blob` purely inside the browser.
 */
export async function renderVerificationCardPngBlob(
  model: VerificationCardModel,
  format: VerificationCardFormatId = "square_1x1"
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Canvas PNG rendering requires a browser DOM.")
  }

  if ("fonts" in document && document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // Fall back to system sans-serif if FontFaceSet rejects.
    }
  }

  const canvas = document.createElement("canvas")
  renderVerificationCardToCanvas(canvas, model, format)

  return new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob !== "function") {
      reject(new Error("Trình duyệt không hỗ trợ xuất ảnh PNG từ Canvas."))
      return
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Không thể tạo tệp ảnh PNG. Vui lòng thử lại."))
        return
      }
      resolve(blob)
    }, "image/png")
  })
}
