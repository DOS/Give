import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { csvFilenameSlug } from "./csv"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/huong-dan/[slug]` 1080x1080 PNG Guide Visual Checklist Card
 * ("Tóm tắt kiểm tra nhanh", Give v115E, DOS/Give#1550).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Derived strictly from static `PUBLIC_GUIDES` content.
 * - Strict Decree 13/2023/NĐ-CP zero-PII and zero-`GV…` fail-closed gate across
 *   every emitted field and the exported `.png` filename (`give-huong-dan-<slug>.png`).
 * - Strict `#1208` legal/tax neutrality with an explicit non-advisory disclaimer
 *   and zero banned internal/vendor jargon.
 * - Zero U+2014 em-dashes in any rendered text or filename.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and Be
 *   Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const GUIDE_CARD_SIZE = 1080 as const
export const GUIDE_CARD_EYEBROW = "TÓM TẮT KIỂM TRA NHANH"
export const GUIDE_CARD_STEPS_HEADING = "Các bước thực hiện nhanh"
export const GUIDE_CARD_CHECKLIST_HEADING = "Danh sách kiểm tra & lưu ý quan trọng"
export const GUIDE_CARD_DISCLAIMER =
  "Tài liệu tham khảo miễn phí trên Give.vn, không thay thế tư vấn pháp lý hay thuế chính thức. Luôn bảo mật thông tin cá nhân theo Nghị định 13/2023/NĐ-CP."
export const GUIDE_CARD_FOOTER_SUBLINE = "Hướng dẫn miễn phí · 0% phí nền tảng · Give không giữ tiền"

const DEFAULT_FILENAME_SLUG = "tom-tat"
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|khấu trừ thuế chắc chắn|khau tru thue chac chan|miễn thuế|mien thue|hoàn thuế|hoan thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/i
const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|AER|BIN)\b|gemini-|DOS\s*Claw|bốn mắt|bon mat|4\s*lớp|4\s*lop|Đăng nhập bằng DOS\.Me|Dang nhap bang DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|0%\s*giu\s*(?:ho\s*)?tien/i

const CARD_PAD_X = 64
const CARD_CONTENT_W = GUIDE_CARD_SIZE - CARD_PAD_X * 2
const CARD_INNER_PAD_X = 28
const STEP_BADGE_SIZE = 28
const CHECK_ICON_SIZE = 20
const FOOTER_DIVIDER_Y = 974

/** DESIGN.md semantic light palette for crisp Zalo / Facebook 1080x1080 export cards. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
} as const

export interface GuideChecklistCardStep {
  readonly index: number
  readonly title: string
}

export interface GuideChecklistCardModel {
  readonly width: typeof GUIDE_CARD_SIZE
  readonly height: typeof GUIDE_CARD_SIZE
  readonly slug: string
  readonly eyebrow: string
  readonly audienceLabel: string
  readonly title: string
  readonly metaLine: string
  readonly stepsHeading: string
  readonly steps: readonly GuideChecklistCardStep[]
  readonly checklistHeading: string
  readonly checklistItems: readonly string[]
  readonly disclaimer: string
  readonly footerUrl: string
  readonly footerSubline: string
}

export interface GuideCardWrappedStep {
  readonly index: number
  readonly lines: readonly string[]
  readonly rowY: number
  readonly rowHeight: number
}

export interface GuideCardWrappedCheck {
  readonly lines: readonly string[]
  readonly rowY: number
  readonly rowHeight: number
}

export interface GuideChecklistCardLayout {
  readonly compactMode: boolean
  readonly titleFontSize: number
  readonly titleLineHeight: number
  readonly titleY: number
  readonly titleLines: readonly string[]
  readonly metaY: number
  readonly stepsCardY: number
  readonly stepsCardH: number
  readonly stepsHeaderY: number
  readonly stepFontSize: number
  readonly stepLineHeight: number
  readonly stepTextX: number
  readonly stepTextW: number
  readonly wrappedSteps: readonly GuideCardWrappedStep[]
  readonly checklistCardY: number
  readonly checklistCardH: number
  readonly checklistHeaderY: number
  readonly checklistFontSize: number
  readonly checklistLineHeight: number
  readonly checklistTextX: number
  readonly checklistTextW: number
  readonly wrappedChecks: readonly GuideCardWrappedCheck[]
  readonly noteCardY: number
  readonly noteCardH: number
  readonly notePadY: number
  readonly noteFontSize: number
  readonly noteLineHeight: number
  readonly noteLines: readonly string[]
  readonly footerDividerY: number
  readonly footerUrlY: number
  readonly footerSublineY: number
  readonly contentBottomY: number
  readonly overflowsNote: boolean
  readonly overflowsFooter: boolean
  readonly hasTruncation: boolean
}

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

/**
 * Normalizes a static guide text field for canvas rendering: removes invisible
 * control chars, replaces any U+2014 em-dash with ` - `, strips raw angle
 * brackets, and collapses repeated whitespace.
 */
export function sanitizeGuideCardText(raw: string): string {
  if (typeof raw !== "string") return ""
  return raw
    .normalize("NFKC")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function isSafeGuideText(text: string): boolean {
  if (!text || text.includes("\u2014")) return false
  const folded = foldAsciiForGuard(text)
  if (detectTextPiiKinds(text).length > 0 || detectTextPiiKinds(folded).length > 0) return false
  if (containsGvCode(text) || containsGvCode(folded)) return false
  if (FORBIDDEN_LEGAL_TAX_RE.test(text) || FORBIDDEN_LEGAL_TAX_RE.test(folded)) return false
  if (FORBIDDEN_JARGON_RE.test(text) || FORBIDDEN_JARGON_RE.test(folded)) return false
  return true
}

function isSafeGuideSlug(rawSlug: unknown): rawSlug is string {
  if (typeof rawSlug !== "string") return false
  const trimmed = rawSlug.trim()
  if (!trimmed || !SLUG_RE.test(trimmed)) return false
  if (csvFilenameSlug(trimmed, "") !== trimmed) return false
  if (detectTextPiiKinds(trimmed).length > 0 || containsGvCode(trimmed)) return false
  const fullName = `give-huong-dan-${trimmed}.png`
  if (detectTextPiiKinds(fullName).length > 0 || containsGvCode(fullName)) return false
  return true
}

/**
 * Builds a Decree-13-safe ASCII dashed `.png` filename (`give-huong-dan-<slug>.png`)
 * with zero underscores, zero U+2014 em-dashes, zero PII, and zero `GV…` codes.
 */
export function buildGuideChecklistCardFilename(rawSlug?: string | null): string {
  if (typeof rawSlug !== "string") {
    return `give-huong-dan-${DEFAULT_FILENAME_SLUG}.png`
  }
  const clean = rawSlug.trim().toLowerCase()
  if (!isSafeGuideSlug(clean)) {
    return `give-huong-dan-${DEFAULT_FILENAME_SLUG}.png`
  }
  return `give-huong-dan-${clean}.png`
}

export interface GuideChecklistCardInput {
  readonly id: string
  readonly audienceLabel: string
  readonly title: string
  readonly estimatedTimeVi: string
  readonly steps: readonly { readonly title: string }[]
  readonly checklistItems: readonly string[]
}

/**
 * Pure, deterministic, fail-closed view-model builder for the 1080x1080 Guide
 * Visual Checklist Card. Returns `null` if the slug or any rendered field fails
 * Decree 13 zero-PII, zero-`GV…`, `#1208` neutrality, jargon, or em-dash checks.
 */
export function buildGuideChecklistCardModel(
  guide: GuideChecklistCardInput | null | undefined
): GuideChecklistCardModel | null {
  if (!guide || !isSafeGuideSlug(guide.id)) return null
  if (!Array.isArray(guide.steps) || guide.steps.length === 0) return null
  if (!Array.isArray(guide.checklistItems) || guide.checklistItems.length === 0) return null

  const slug = guide.id.trim()
  const audienceLabel = sanitizeGuideCardText(guide.audienceLabel)
  const title = sanitizeGuideCardText(guide.title)
  const estimatedTime = sanitizeGuideCardText(guide.estimatedTimeVi)
  const metaLine = `${guide.steps.length} bước · ${estimatedTime} · Miễn phí`
  const steps: GuideChecklistCardStep[] = guide.steps.map((step, idx) => ({
    index: idx + 1,
    title: sanitizeGuideCardText(step.title),
  }))
  const checklistItems = guide.checklistItems.map((item) => sanitizeGuideCardText(item))
  const footerUrl = `give.vn/huong-dan/${slug}`

  const fieldsToValidate = [
    GUIDE_CARD_EYEBROW,
    GUIDE_CARD_STEPS_HEADING,
    GUIDE_CARD_CHECKLIST_HEADING,
    GUIDE_CARD_DISCLAIMER,
    GUIDE_CARD_FOOTER_SUBLINE,
    audienceLabel,
    title,
    estimatedTime,
    metaLine,
    footerUrl,
    ...steps.map((step) => step.title),
    ...checklistItems,
  ]

  if (fieldsToValidate.some((field) => !isSafeGuideText(field))) {
    return null
  }

  return {
    width: GUIDE_CARD_SIZE,
    height: GUIDE_CARD_SIZE,
    slug,
    eyebrow: GUIDE_CARD_EYEBROW,
    audienceLabel,
    title,
    metaLine,
    stepsHeading: GUIDE_CARD_STEPS_HEADING,
    steps,
    checklistHeading: GUIDE_CARD_CHECKLIST_HEADING,
    checklistItems,
    disclaimer: GUIDE_CARD_DISCLAIMER,
    footerUrl,
    footerSubline: GUIDE_CARD_FOOTER_SUBLINE,
  }
}

interface LayoutPreset {
  readonly compactMode: boolean
  readonly titleFontSize: number
  readonly titleLineHeight: number
  readonly titleMaxLines: number
  readonly metaGap: number
  readonly sectionGap: number
  readonly stepsCardPadTop: number
  readonly stepsCardPadBottom: number
  readonly stepsHeaderH: number
  readonly stepFontSize: number
  readonly stepLineHeight: number
  readonly stepRowGap: number
  readonly stepMaxLines: number
  readonly checklistCardPadTop: number
  readonly checklistCardPadBottom: number
  readonly checklistHeaderH: number
  readonly checklistFontSize: number
  readonly checklistLineHeight: number
  readonly checklistRowGap: number
  readonly checklistMaxLines: number
  readonly noteFontSize: number
  readonly noteLineHeight: number
  readonly notePadY: number
  readonly noteMaxLines: number
}

const STANDARD_LAYOUT: LayoutPreset = {
  compactMode: false,
  titleFontSize: 34,
  titleLineHeight: 44,
  titleMaxLines: 3,
  metaGap: 8,
  sectionGap: 18,
  stepsCardPadTop: 22,
  stepsCardPadBottom: 20,
  stepsHeaderH: 38,
  stepFontSize: 21,
  stepLineHeight: 28,
  stepRowGap: 12,
  stepMaxLines: 2,
  checklistCardPadTop: 22,
  checklistCardPadBottom: 20,
  checklistHeaderH: 38,
  checklistFontSize: 18,
  checklistLineHeight: 25,
  checklistRowGap: 14,
  checklistMaxLines: 7,
  noteFontSize: 16,
  noteLineHeight: 22,
  notePadY: 12,
  noteMaxLines: 3,
}

const COMPACT_LAYOUT: LayoutPreset = {
  compactMode: true,
  titleFontSize: 29,
  titleLineHeight: 37,
  titleMaxLines: 3,
  metaGap: 6,
  sectionGap: 14,
  stepsCardPadTop: 18,
  stepsCardPadBottom: 16,
  stepsHeaderH: 32,
  stepFontSize: 19,
  stepLineHeight: 25,
  stepRowGap: 9,
  stepMaxLines: 3,
  checklistCardPadTop: 16,
  checklistCardPadBottom: 16,
  checklistHeaderH: 32,
  checklistFontSize: 16,
  checklistLineHeight: 21,
  checklistRowGap: 10,
  checklistMaxLines: 8,
  noteFontSize: 15,
  noteLineHeight: 19,
  notePadY: 10,
  noteMaxLines: 3,
}

function computeLayoutWithPreset(
  ctx: CanvasRenderingContext2D,
  model: GuideChecklistCardModel,
  sansFont: string,
  preset: LayoutPreset
): GuideChecklistCardLayout {
  const titleY = 108
  ctx.font = `700 ${preset.titleFontSize}px ${sansFont}`
  const titleLines = wrapCanvasLines(ctx, model.title, CARD_CONTENT_W, preset.titleMaxLines)
  const metaY = titleY + titleLines.length * preset.titleLineHeight + preset.metaGap
  const metaBottomY = metaY + 24

  // Note & footer anchored cleanly above bottom edge
  const noteInnerW = CARD_CONTENT_W - 44
  ctx.font = `500 ${preset.noteFontSize}px ${sansFont}`
  const noteLines = wrapCanvasLines(ctx, model.disclaimer, noteInnerW, preset.noteMaxLines)
  const noteCardH = noteLines.length * preset.noteLineHeight + preset.notePadY * 2
  const noteCardY = FOOTER_DIVIDER_Y - 14 - noteCardH

  // Steps bordered card
  const stepTextX = CARD_PAD_X + CARD_INNER_PAD_X + STEP_BADGE_SIZE + 14
  const stepTextW = CARD_PAD_X + CARD_CONTENT_W - CARD_INNER_PAD_X - stepTextX
  const stepsCardY = metaBottomY + preset.sectionGap
  const stepsHeaderY = stepsCardY + preset.stepsCardPadTop
  let stepCursorY = stepsHeaderY + preset.stepsHeaderH

  ctx.font = `600 ${preset.stepFontSize}px ${sansFont}`
  const wrappedSteps: GuideCardWrappedStep[] = model.steps.map((step, idx) => {
    const lines = wrapCanvasLines(ctx, step.title, stepTextW, preset.stepMaxLines)
    const rowHeight = Math.max(STEP_BADGE_SIZE, lines.length * preset.stepLineHeight)
    const entry: GuideCardWrappedStep = { index: step.index, lines, rowY: stepCursorY, rowHeight }
    stepCursorY += rowHeight + (idx < model.steps.length - 1 ? preset.stepRowGap : 0)
    return entry
  })
  const stepsCardH = stepCursorY - stepsCardY + preset.stepsCardPadBottom

  // Checklist surface panel
  const checklistTextX = CARD_PAD_X + CARD_INNER_PAD_X + CHECK_ICON_SIZE + 14
  const checklistTextW = CARD_PAD_X + CARD_CONTENT_W - CARD_INNER_PAD_X - checklistTextX
  const checklistCardY = stepsCardY + stepsCardH + preset.sectionGap
  const checklistHeaderY = checklistCardY + preset.checklistCardPadTop
  let checkCursorY = checklistHeaderY + preset.checklistHeaderH

  ctx.font = `400 ${preset.checklistFontSize}px ${sansFont}`
  const wrappedChecks: GuideCardWrappedCheck[] = model.checklistItems.map((item, idx) => {
    const lines = wrapCanvasLines(ctx, item, checklistTextW, preset.checklistMaxLines)
    const rowHeight = Math.max(CHECK_ICON_SIZE, lines.length * preset.checklistLineHeight)
    const entry: GuideCardWrappedCheck = { lines, rowY: checkCursorY, rowHeight }
    checkCursorY += rowHeight + (idx < model.checklistItems.length - 1 ? preset.checklistRowGap : 0)
    return entry
  })
  const checklistCardH = checkCursorY - checklistCardY + preset.checklistCardPadBottom
  const contentBottomY = checklistCardY + checklistCardH

  const hasTruncation =
    titleLines.some((line) => line.endsWith("…")) ||
    wrappedSteps.some((step) => step.lines.some((line) => line.endsWith("…"))) ||
    wrappedChecks.some((check) => check.lines.some((line) => line.endsWith("…"))) ||
    noteLines.some((line) => line.endsWith("…"))

  return {
    compactMode: preset.compactMode,
    titleFontSize: preset.titleFontSize,
    titleLineHeight: preset.titleLineHeight,
    titleY,
    titleLines,
    metaY,
    stepsCardY,
    stepsCardH,
    stepsHeaderY,
    stepFontSize: preset.stepFontSize,
    stepLineHeight: preset.stepLineHeight,
    stepTextX,
    stepTextW,
    wrappedSteps,
    checklistCardY,
    checklistCardH,
    checklistHeaderY,
    checklistFontSize: preset.checklistFontSize,
    checklistLineHeight: preset.checklistLineHeight,
    checklistTextX,
    checklistTextW,
    wrappedChecks,
    noteCardY,
    noteCardH,
    notePadY: preset.notePadY,
    noteFontSize: preset.noteFontSize,
    noteLineHeight: preset.noteLineHeight,
    noteLines,
    footerDividerY: FOOTER_DIVIDER_Y,
    footerUrlY: FOOTER_DIVIDER_Y + 20,
    footerSublineY: FOOTER_DIVIDER_Y + 54,
    contentBottomY,
    overflowsNote: contentBottomY + 14 > noteCardY,
    overflowsFooter: contentBottomY > FOOTER_DIVIDER_Y,
    hasTruncation,
  }
}

/**
 * Computes exact pixel geometry for the 1080x1080 Guide Visual Checklist Card
 * using the supplied Canvas2D context. Automatically selects a tighter compact
 * scale if standard sizing would approach the bottom disclaimer band.
 */
export function measureGuideChecklistCardLayout(
  ctx: CanvasRenderingContext2D,
  model: GuideChecklistCardModel,
  sansFont: string
): GuideChecklistCardLayout {
  const standard = computeLayoutWithPreset(ctx, model, sansFont, STANDARD_LAYOUT)
  if (!standard.overflowsNote && !standard.hasTruncation) {
    return standard
  }
  return computeLayoutWithPreset(ctx, model, sansFont, COMPACT_LAYOUT)
}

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
  options: {
    bg: string
    fg: string
    sansFont: string
    fontSize: number
    height: number
    padX: number
    maxWidth?: number
  }
): number {
  ctx.font = `700 ${options.fontSize}px ${options.sansFont}`
  const innerLimit = options.maxWidth !== undefined ? Math.max(0, options.maxWidth - options.padX * 2) : null
  const safeText = innerLimit !== null ? (wrapCanvasLines(ctx, text, innerLimit, 1)[0] ?? text) : text
  const measured = ctx.measureText(safeText).width
  const width = Math.ceil((innerLimit !== null ? Math.min(measured, innerLimit) : measured) + options.padX * 2)
  fillRoundedRect(ctx, x, y, width, options.height, 8, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(safeText, x + options.padX, y + options.height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string): number {
  ctx.font = `700 30px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 40
  const gap = 10
  const totalWidth = Math.ceil(markSize + gap + labelWidth)
  const startX = rightEdge - totalWidth

  fillRoundedRect(ctx, startX, y, markSize, markSize, 8, CARD_COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 24px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 30px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
  return totalWidth
}

function drawCheckmark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const canSave = typeof ctx.save === "function" && typeof ctx.restore === "function"
  if (canSave) ctx.save()
  ctx.beginPath()
  ctx.strokeStyle = CARD_COLORS.primary
  ctx.lineWidth = 3
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  ctx.moveTo(x + size * 0.14, y + size * 0.54)
  ctx.lineTo(x + size * 0.39, y + size * 0.78)
  ctx.lineTo(x + size * 0.86, y + size * 0.24)
  ctx.stroke()
  if (canSave) {
    ctx.restore()
  } else {
    ctx.lineWidth = 2
  }
}

/**
 * Renders the 1080x1080 Guide Visual Checklist Card PNG onto `canvas` using
 * `DESIGN.md` semantic light tokens and Be Vietnam Pro via `resolveCanvasSansFont()`.
 * Returns `false` if a 2D context is unavailable.
 */
export function renderGuideChecklistCardCanvas(canvas: HTMLCanvasElement, model: GuideChecklistCardModel): boolean {
  canvas.width = GUIDE_CARD_SIZE
  canvas.height = GUIDE_CARD_SIZE
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const layout = measureGuideChecklistCardLayout(ctx, model, sansFont)

  // 1. Clean white canvas + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, GUIDE_CARD_SIZE, GUIDE_CARD_SIZE)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, GUIDE_CARD_SIZE, 14)

  // 2. Header row: audience badge + eyebrow badge + Give wordmark (clamped to never overlap)
  const headerY = 44
  const brandW = drawGiveBrand(ctx, GUIDE_CARD_SIZE - CARD_PAD_X, headerY + 2, sansFont)
  const headerRightLimit = CARD_PAD_X + CARD_CONTENT_W - brandW - 16
  const audienceW = drawBadge(ctx, model.audienceLabel, CARD_PAD_X, headerY, {
    bg: CARD_COLORS.primarySoft,
    fg: CARD_COLORS.primary,
    sansFont,
    fontSize: 19,
    height: 44,
    padX: 16,
    maxWidth: Math.min(340, headerRightLimit - CARD_PAD_X),
  })
  const eyebrowX = CARD_PAD_X + audienceW + 12
  const eyebrowAvailW = headerRightLimit - eyebrowX
  if (eyebrowAvailW > 120) {
    drawBadge(ctx, model.eyebrow, eyebrowX, headerY, {
      bg: CARD_COLORS.surface,
      fg: CARD_COLORS.muted,
      sansFont,
      fontSize: 17,
      height: 44,
      padX: 14,
      maxWidth: eyebrowAvailW,
    })
  }

  // 3. Guide title + metadata line
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 ${layout.titleFontSize}px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  layout.titleLines.forEach((line, idx) => {
    ctx.fillText(line, CARD_PAD_X, layout.titleY + idx * layout.titleLineHeight)
  })

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.metaLine, CARD_PAD_X, layout.metaY, CARD_CONTENT_W)

  // 4. Numbered steps card (single border, zero nested cards)
  fillRoundedRect(
    ctx,
    CARD_PAD_X,
    layout.stepsCardY,
    CARD_CONTENT_W,
    layout.stepsCardH,
    12,
    CARD_COLORS.bg,
    CARD_COLORS.border,
    2
  )
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(
    model.stepsHeading,
    CARD_PAD_X + CARD_INNER_PAD_X,
    layout.stepsHeaderY,
    CARD_CONTENT_W - CARD_INNER_PAD_X * 2
  )

  layout.wrappedSteps.forEach((step) => {
    const badgeX = CARD_PAD_X + CARD_INNER_PAD_X
    const badgeY = step.rowY + Math.max(0, Math.floor((layout.stepLineHeight - STEP_BADGE_SIZE) / 2))
    fillRoundedRect(ctx, badgeX, badgeY, STEP_BADGE_SIZE, STEP_BADGE_SIZE, 6, CARD_COLORS.primarySoft)
    ctx.fillStyle = CARD_COLORS.primary
    ctx.font = `700 16px ${sansFont}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(String(step.index), badgeX + STEP_BADGE_SIZE / 2, badgeY + STEP_BADGE_SIZE / 2 + 1)

    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `600 ${layout.stepFontSize}px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    step.lines.forEach((line, lineIdx) => {
      ctx.fillText(line, layout.stepTextX, step.rowY + lineIdx * layout.stepLineHeight)
    })
  })

  // 5. Key checklist items panel (surface fill, zero border)
  fillRoundedRect(
    ctx,
    CARD_PAD_X,
    layout.checklistCardY,
    CARD_CONTENT_W,
    layout.checklistCardH,
    12,
    CARD_COLORS.surface
  )
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 20px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(
    model.checklistHeading,
    CARD_PAD_X + CARD_INNER_PAD_X,
    layout.checklistHeaderY,
    CARD_CONTENT_W - CARD_INNER_PAD_X * 2
  )

  layout.wrappedChecks.forEach((item) => {
    drawCheckmark(ctx, CARD_PAD_X + CARD_INNER_PAD_X, item.rowY + 2, CHECK_ICON_SIZE)
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.font = `400 ${layout.checklistFontSize}px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.text
    item.lines.forEach((line, lineIdx) => {
      ctx.fillText(line, layout.checklistTextX, item.rowY + lineIdx * layout.checklistLineHeight)
    })
  })

  // 6. Strict #1208 & Decree 13 neutrality note band
  fillRoundedRect(ctx, CARD_PAD_X, layout.noteCardY, CARD_CONTENT_W, layout.noteCardH, 10, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 ${layout.noteFontSize}px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  layout.noteLines.forEach((line, idx) => {
    ctx.fillText(line, CARD_PAD_X + 22, layout.noteCardY + layout.notePadY + idx * layout.noteLineHeight)
  })

  // 7. Footer attribution band
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(CARD_PAD_X, layout.footerDividerY)
  ctx.lineTo(GUIDE_CARD_SIZE - CARD_PAD_X, layout.footerDividerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerUrl, GUIDE_CARD_SIZE / 2, layout.footerUrlY, CARD_CONTENT_W)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, GUIDE_CARD_SIZE / 2, layout.footerSublineY, CARD_CONTENT_W)
  ctx.textAlign = "left"

  return true
}
