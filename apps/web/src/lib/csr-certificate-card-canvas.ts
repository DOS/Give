import { formatVndBigInt } from "./budget-planner"
import { sanitizeCampaignShareSlug } from "./campaign-share-caption"
import { drawQrMatrix, resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import {
  scrubCsrCertificateCampaignTitle,
  scrubCsrCertificateEntityName,
  type CsrCertificateAmountLike,
} from "./csr-certificate-caption"
import { CANONICAL_GIVE_SHARE_ORIGIN, containsGvCode, sanitizeGiveShareOrigin } from "./give-share-origin"
import { detectTextPiiKinds, INVISIBLE_CHARS_RE } from "./pii-guard"
import { encodeQrMatrix, type QrMatrix } from "./viral-sharing"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/chien-dich/[slug]/doi-ung` 1080x1080 PNG CSR Impact Certificate Proof
 * Card (Give v117C, DOS/Give#1569).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Exact `BigInt` VND arithmetic via `formatVndBigInt`: strictly separates
 *   bank-reconciled `verifiedSettledVnd`, unverified `pendingCommitmentVnd`,
 *   and `totalCapVnd`. Never adds pending pledges into verified settled totals.
 * - Fails closed (`null`) on invalid, negative, malformed, or contradictory
 *   inputs (e.g. `settledCount === 0 && verifiedSettledVnd > 0n`, or
 *   `settledCount === roundCount && pendingCommitmentVnd > 0n`).
 * - Non-payment QR ONLY pointing strictly to
 *   `<safeOrigin>/chien-dich/<slug>/doi-ung` (explicitly NOT VietQR).
 * - Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` fail-closed gate on every text
 *   field, assembled display string, and export filename.
 * - Strict `#1208` legal & tax neutrality; plain Vietnamese without U+2014
 *   em-dashes; exact phrase `Give không giữ tiền · 0% phí nền tảng`.
 */

export const CSR_CERTIFICATE_CARD_SIZE = 1080 as const
export const CSR_CERTIFICATE_CARD_FILENAME_FALLBACK = "give-chung-nhan-doi-ung.png"
export const CSR_CERTIFICATE_CARD_EXPORT_LABEL = "Tải thẻ chứng nhận PNG (1080×1080)"
export const CSR_CERTIFICATE_CARD_QR_EYEBROW = "MÃ QR XÁC THỰC (KHÔNG PHẢI VIETQR)"
export const CSR_CERTIFICATE_CARD_QR_CAPTION = "Quét để xem chứng nhận đối ứng công khai, không phải mã chuyển tiền"
export const CSR_CERTIFICATE_CARD_PRIVACY_NOTE = "Ẩn dữ liệu cá nhân (Nghị định 13) & không kèm mã biên nhận riêng"
export const CSR_CERTIFICATE_CARD_DISCLAIMER =
  "Give không giữ tiền · 0% phí nền tảng. Khoản đối ứng ghi sổ riêng, không cộng trùng tiền cộng đồng. Tổng hợp từ sổ cái và sao kê công khai, không thay thế hóa đơn tài chính hay chứng từ thuế."
export const CSR_CERTIFICATE_CARD_FOOTER_CTA = "Kiểm tra độ tin cậy tại give.vn/kiem-tra"
export const CSR_CERTIFICATE_CARD_FOOTER_SUBLINE = "give.vn · Sao kê công khai · Đối chiếu độc lập"

const DECIMAL_UINT_RE = /^\d{1,19}$/
const MAX_VND_BIGINT = 1_000_000_000_000_000_000n
const MAX_SAFE_ROUNDS = 10_000
const SAFE_RATIO_LABEL_RE = /^[1-9]\d{0,2}:[1-9]\d{0,2}$/
const MAX_DISPLAY_SPONSORS = 2
const FALLBACK_CAMPAIGN_TITLE = "Chiến dịch tài trợ đối ứng trên Give.vn"
const FORBIDDEN_LEGAL_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|Thong tu\s*96|96\/2015|thuế\s*TNDN|thue\s*TNDN|(?<![\p{L}\p{N}])khấu\s*trừ(?![\p{L}\p{N}])(?:\s+thuế(?![\p{L}\p{N}]))?|(?<![\p{L}\p{N}])khau\s*tru(?![\p{L}\p{N}])(?:\s+thue(?![\p{L}\p{N}]))?|giảm\s*thuế|giam\s*thue|miễn\s*thuế|mien\s*thue|hoàn\s*thuế|hoan\s*thue|tiết kiệm\s*thuế|tiet kiem\s*thue|ưu\s*đãi\s*thuế|uu\s*dai\s*thue|chứng nhận chính thức|chung nhan chinh thuc|được cấp phép|duoc cap phep|đã được duyệt pháp lý|da duoc duyet phap ly/iu
const FORBIDDEN_LEGAL_TAX_ACRONYM_RE = /\bCIT\b/
const ACCENTED_RENT_TERM_RE = /(?<![\p{L}\p{N}\p{M}])thuê(?![\p{L}\p{N}\p{M}])(?!\s*TNDN)/giu

function foldAsciiForGuard(raw: string): string {
  return raw
    .normalize("NFKC")
    .normalize("NFC")
    .replace(ACCENTED_RENT_TERM_RE, "_rent_")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐðÐ]/g, "d")
}

function hasForbiddenLegalTaxClaim(raw: string): boolean {
  const cleaned = raw.replace(INVISIBLE_CHARS_RE, "").replace(/\s+/g, " ")
  const nfkc = cleaned.normalize("NFKC").replace(/\s+/g, " ")
  const folded = foldAsciiForGuard(nfkc)
  return (
    FORBIDDEN_LEGAL_TAX_RE.test(cleaned) ||
    FORBIDDEN_LEGAL_TAX_RE.test(nfkc) ||
    FORBIDDEN_LEGAL_TAX_RE.test(folded) ||
    FORBIDDEN_LEGAL_TAX_ACRONYM_RE.test(cleaned) ||
    FORBIDDEN_LEGAL_TAX_ACRONYM_RE.test(nfkc)
  )
}

/** DESIGN.md semantic light palette aligned with `canvas-cards.ts`. */
const CARD_COLORS = {
  bg: "#FFFFFF",
  surface: "#F7F8FA",
  border: "#E6E8EC",
  text: "#111318",
  muted: "#5B6270",
  primary: "#047857",
  primarySoft: "#ECFDF5",
} as const

/**
 * Strictly public-aggregate input accepted by `buildCsrCertificateCardModel`.
 * Donor names, bank account numbers, transfer memos, contact details, and
 * `GV…` codes are excluded at the type level.
 */
export interface CsrCertificateCardInput {
  readonly campaignTitle: string
  readonly slug: string
  readonly sponsorNames?: readonly string[] | null
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly sharedRatioLabel?: string | null
  readonly roundCount: number
  readonly settledCount: number
  readonly openAccruingCount?: number | null
  readonly scheduledCount?: number | null
  readonly awaitingTransferCount?: number | null
  readonly verifiedSettledVnd: CsrCertificateAmountLike
  readonly pendingCommitmentVnd: CsrCertificateAmountLike
  readonly totalCapVnd: CsrCertificateAmountLike
  readonly origin?: string | null
}

export interface CsrCertificateCardModel {
  readonly width: typeof CSR_CERTIFICATE_CARD_SIZE
  readonly height: typeof CSR_CERTIFICATE_CARD_SIZE
  readonly slug: string
  readonly eyebrow: string
  readonly campaignTitle: string
  readonly sponsorSummary: string | null
  readonly organizerLabel: string | null
  readonly entitiesLine: string | null
  readonly roundCount: number
  readonly settledCount: number
  readonly pendingCount: number
  readonly verifiedSettledVnd: bigint
  readonly verifiedSettledLabel: string
  readonly verifiedSettledText: string
  readonly verifiedSettledSubtext: string
  readonly pendingCommitmentVnd: bigint
  readonly pendingCommitmentLabel: string
  readonly pendingCommitmentText: string
  readonly pendingCommitmentSubtext: string
  readonly totalCapVnd: bigint
  readonly totalCapLabel: string
  readonly totalCapText: string
  readonly totalCapSubtext: string
  readonly verificationUrl: string
  readonly shortVerificationUrl: string
  readonly qr: QrMatrix
  readonly qrEyebrow: string
  readonly qrCaption: string
  readonly privacyNote: string
  readonly disclaimerLine: string
  readonly footerCta: string
  readonly footerSubline: string
  readonly filename: string
}

function parseNonNegativeBigIntOrNull(value: CsrCertificateAmountLike | null | undefined): bigint | null {
  if (typeof value === "bigint") {
    return value >= 0n && value <= MAX_VND_BIGINT ? value : null
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!DECIMAL_UINT_RE.test(trimmed)) return null
    const parsed = BigInt(trimmed)
    return parsed <= MAX_VND_BIGINT ? parsed : null
  }
  return null
}

function parseStrictIntInRange(value: number | null | undefined, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

function parseOptionalBreakdownCount(value: number | null | undefined): { valid: boolean; count: number } {
  if (value === null || value === undefined) return { valid: true, count: 0 }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE_ROUNDS) {
    return { valid: false, count: 0 }
  }
  return { valid: true, count: value }
}

function formatGroupedInt(value: number): string {
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")
}

function formatCleanVndBigInt(amount: bigint): string {
  return formatVndBigInt(amount).replace(/\u00a0/g, " ")
}

function sanitizeRatioLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return SAFE_RATIO_LABEL_RE.test(trimmed) ? trimmed : null
}

function normalizeEmDashes(raw: string): string {
  return raw
    .replace(/\s*\u2014\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function stripSpoofedVerifiedBadge(raw: string): string {
  return raw
    .replace(/\(\s*đã\s+xác\s+minh\s*\)/giu, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function buildSponsorSummary(sponsorNames?: readonly string[] | null): string | null {
  if (!Array.isArray(sponsorNames) || sponsorNames.length === 0) return null
  const seen = new Set<string>()
  const uniqueNames: string[] = []
  for (const raw of sponsorNames) {
    if (typeof raw !== "string") continue
    const clean = scrubCsrCertificateEntityName(normalizeEmDashes(raw))
    if (!clean) continue
    const normalized = normalizeEmDashes(clean)
    if (!normalized || hasForbiddenLegalTaxClaim(normalized)) continue
    const key = normalized.toLocaleLowerCase("vi-VN")
    if (seen.has(key)) continue
    seen.add(key)
    uniqueNames.push(normalized)
  }
  if (uniqueNames.length === 0) return null
  if (uniqueNames.length <= MAX_DISPLAY_SPONSORS) {
    return uniqueNames.join(", ")
  }
  const head = uniqueNames.slice(0, MAX_DISPLAY_SPONSORS).join(", ")
  const remainder = uniqueNames.length - MAX_DISPLAY_SPONSORS
  return `${head} và ${formatGroupedInt(remainder)} đơn vị khác`
}

function buildPendingSubtext(
  pendingCount: number,
  openAccruingCount: number,
  scheduledCount: number,
  awaitingTransferCount: number
): string {
  if (pendingCount === 0) return "Đã hoàn tất đối soát các đợt"
  const breakdownSum = openAccruingCount + scheduledCount + awaitingTransferCount
  if (breakdownSum === 0 || breakdownSum > pendingCount) {
    return `Chưa cộng thực nhận · ${formatGroupedInt(pendingCount)} đợt chưa chuyển khoản`
  }
  const parts: string[] = []
  if (openAccruingCount > 0) parts.push(`${formatGroupedInt(openAccruingCount)} mở`)
  if (scheduledCount > 0) parts.push(`${formatGroupedInt(scheduledCount)} sắp mở`)
  if (awaitingTransferCount > 0) parts.push(`${formatGroupedInt(awaitingTransferCount)} chờ CK`)
  const remaining = pendingCount - breakdownSum
  if (remaining > 0) parts.push(`${formatGroupedInt(remaining)} chưa đối soát`)
  return `Chưa cộng thực nhận · ${parts.join(" · ")}`
}

/** Builds a Decree-13-safe, `GV…`-free PNG filename strictly from a validated slug. */
export function buildCsrCertificateCardFilename(slug?: string | null): string {
  const safeSlug = sanitizeCampaignShareSlug(slug)
  if (!safeSlug) return CSR_CERTIFICATE_CARD_FILENAME_FALLBACK
  const candidate = `give-chung-nhan-doi-ung-${safeSlug}.png`
  if (
    detectTextPiiKinds(safeSlug).length > 0 ||
    containsGvCode(safeSlug) ||
    detectTextPiiKinds(candidate).length > 0 ||
    containsGvCode(candidate)
  ) {
    return CSR_CERTIFICATE_CARD_FILENAME_FALLBACK
  }
  return candidate
}

function isNonUrlTextClean(texts: readonly string[], verificationUrl: string, shortVerificationUrl: string): boolean {
  const joined = texts.join("\n")
  const withoutValidatedUrls = joined
    .replaceAll(verificationUrl, CANONICAL_GIVE_SHARE_ORIGIN)
    .replaceAll(shortVerificationUrl, "give.vn")
  return (
    !withoutValidatedUrls.includes("\u2014") &&
    detectTextPiiKinds(withoutValidatedUrls).length === 0 &&
    !containsGvCode(withoutValidatedUrls)
  )
}

/**
 * Builds the deterministic, Decree-13-clean, exact-`BigInt` view model for
 * the 1080x1080 CSR Impact Certificate Proof Card.
 *
 * Returns `null` (fail-closed) when required inputs are blank/malformed,
 * money/round counts contradict each other, `slug` is invalid, or assembled
 * non-URL copy fails the zero-PII / zero-`GV…` gate.
 */
export function buildCsrCertificateCardModel(input: CsrCertificateCardInput): CsrCertificateCardModel | null {
  if (!input) return null

  const rawTitle = typeof input.campaignTitle === "string" ? input.campaignTitle.trim() : ""
  if (!rawTitle) return null

  const safeSlug = sanitizeCampaignShareSlug(input.slug)
  if (!safeSlug) return null

  const roundCount = parseStrictIntInRange(input.roundCount, 1, MAX_SAFE_ROUNDS)
  if (roundCount === null) return null

  const settledCount = parseStrictIntInRange(input.settledCount, 0, roundCount)
  if (settledCount === null) return null

  const verifiedSettledVnd = parseNonNegativeBigIntOrNull(input.verifiedSettledVnd)
  const pendingCommitmentVnd = parseNonNegativeBigIntOrNull(input.pendingCommitmentVnd)
  const totalCapVnd = parseNonNegativeBigIntOrNull(input.totalCapVnd)
  if (verifiedSettledVnd === null || pendingCommitmentVnd === null || totalCapVnd === null) {
    return null
  }

  const pendingCount = roundCount - settledCount
  // Fail closed on contradictory states so unverified promises never appear as settled inflows.
  if (settledCount === 0 && verifiedSettledVnd > 0n) return null
  if (pendingCount === 0 && pendingCommitmentVnd > 0n) return null

  const openAccruing = parseOptionalBreakdownCount(input.openAccruingCount)
  const scheduled = parseOptionalBreakdownCount(input.scheduledCount)
  const awaitingTransfer = parseOptionalBreakdownCount(input.awaitingTransferCount)
  const hasValidBreakdown = openAccruing.valid && scheduled.valid && awaitingTransfer.valid

  const safeOrigin = sanitizeGiveShareOrigin(input.origin)
  const verificationUrl = `${safeOrigin}/chien-dich/${safeSlug}/doi-ung`
  const shortVerificationUrl = verificationUrl.replace(/^https:\/\//, "")

  const sharedRatioLabel = sanitizeRatioLabel(input.sharedRatioLabel)
  const ratioSuffix = sharedRatioLabel ? ` ${sharedRatioLabel}` : ""
  const eyebrow = settledCount === 0 ? `CHỨNG NHẬN TẠM TÍNH CSR${ratioSuffix}` : `CHỨNG NHẬN TÁC ĐỘNG CSR${ratioSuffix}`

  const verifiedSettledSubtext =
    settledCount === 0
      ? "Chưa có đợt nào về tài khoản nhận"
      : verifiedSettledVnd > 0n
        ? `${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt đã ghi sổ ngân hàng`
        : `${formatGroupedInt(settledCount)}/${formatGroupedInt(roundCount)} đợt hoàn tất, không phát sinh thực chuyển`

  const pendingCommitmentSubtext = hasValidBreakdown
    ? buildPendingSubtext(pendingCount, openAccruing.count, scheduled.count, awaitingTransfer.count)
    : pendingCount > 0
      ? `Chưa cộng thực nhận · ${formatGroupedInt(pendingCount)} đợt chưa chuyển khoản`
      : "Đã hoàn tất đối soát các đợt"

  const rawCleanTitle =
    normalizeEmDashes(stripSpoofedVerifiedBadge(scrubCsrCertificateCampaignTitle(normalizeEmDashes(rawTitle)))) ||
    FALLBACK_CAMPAIGN_TITLE
  const cleanTitle = hasForbiddenLegalTaxClaim(rawCleanTitle) ? FALLBACK_CAMPAIGN_TITLE : rawCleanTitle
  const sponsorSummary = buildSponsorSummary(input.sponsorNames)
  const rawCleanOrganizer =
    typeof input.organizerName === "string" ? scrubCsrCertificateEntityName(normalizeEmDashes(input.organizerName)) : ""
  const normalizedOrganizer = normalizeEmDashes(rawCleanOrganizer)
  const cleanOrganizer =
    normalizedOrganizer && !hasForbiddenLegalTaxClaim(normalizedOrganizer) ? normalizedOrganizer : ""
  const organizerLabel = cleanOrganizer
    ? `${cleanOrganizer}${input.organizerVerified === true ? " (Đã xác minh)" : ""}`
    : null

  const entityParts: string[] = []
  if (sponsorSummary) entityParts.push(`Đồng hành: ${sponsorSummary}`)
  if (organizerLabel) entityParts.push(`Tổ chức: ${organizerLabel}`)
  const rawEntitiesLine = entityParts.length > 0 ? entityParts.join(" · ") : null
  const candidateEntitiesLine = rawEntitiesLine && !hasForbiddenLegalTaxClaim(rawEntitiesLine) ? rawEntitiesLine : null

  const baseModel = {
    width: CSR_CERTIFICATE_CARD_SIZE,
    height: CSR_CERTIFICATE_CARD_SIZE,
    slug: safeSlug,
    eyebrow,
    roundCount,
    settledCount,
    pendingCount,
    verifiedSettledVnd,
    verifiedSettledLabel: "THỰC CHUYỂN ĐÃ ĐỐI SOÁT SAO KÊ NGÂN HÀNG",
    verifiedSettledText: formatCleanVndBigInt(verifiedSettledVnd),
    verifiedSettledSubtext,
    pendingCommitmentVnd,
    pendingCommitmentLabel: "CAM KẾT TẠM TÍNH (TÁCH RIÊNG)",
    pendingCommitmentText: formatCleanVndBigInt(pendingCommitmentVnd),
    pendingCommitmentSubtext,
    totalCapVnd,
    totalCapLabel: "TỔNG HẠN MỨC CAM KẾT",
    totalCapText: formatCleanVndBigInt(totalCapVnd),
    totalCapSubtext: `Trên ${formatGroupedInt(roundCount)} đợt đối ứng công khai`,
    verificationUrl,
    shortVerificationUrl,
    qr: encodeQrMatrix(verificationUrl),
    qrEyebrow: CSR_CERTIFICATE_CARD_QR_EYEBROW,
    qrCaption: CSR_CERTIFICATE_CARD_QR_CAPTION,
    privacyNote: CSR_CERTIFICATE_CARD_PRIVACY_NOTE,
    disclaimerLine: CSR_CERTIFICATE_CARD_DISCLAIMER,
    footerCta: CSR_CERTIFICATE_CARD_FOOTER_CTA,
    footerSubline: CSR_CERTIFICATE_CARD_FOOTER_SUBLINE,
    filename: buildCsrCertificateCardFilename(safeSlug),
  }

  const staticTexts = [
    eyebrow,
    baseModel.verifiedSettledLabel,
    baseModel.verifiedSettledText,
    verifiedSettledSubtext,
    baseModel.pendingCommitmentLabel,
    baseModel.pendingCommitmentText,
    pendingCommitmentSubtext,
    baseModel.totalCapLabel,
    baseModel.totalCapText,
    baseModel.totalCapSubtext,
    baseModel.qrEyebrow,
    baseModel.qrCaption,
    baseModel.privacyNote,
    baseModel.disclaimerLine,
    baseModel.footerCta,
    baseModel.footerSubline,
  ]

  if (
    !hasForbiddenLegalTaxClaim(cleanTitle) &&
    isNonUrlTextClean(
      [...staticTexts, cleanTitle, ...(candidateEntitiesLine ? [candidateEntitiesLine] : [])],
      verificationUrl,
      shortVerificationUrl
    )
  ) {
    return {
      ...baseModel,
      campaignTitle: cleanTitle,
      sponsorSummary,
      organizerLabel,
      entitiesLine: candidateEntitiesLine,
    }
  }

  const fallbackTitle = FALLBACK_CAMPAIGN_TITLE
  if (isNonUrlTextClean([...staticTexts, fallbackTitle], verificationUrl, shortVerificationUrl)) {
    return {
      ...baseModel,
      campaignTitle: fallbackTitle,
      sponsorSummary: null,
      organizerLabel: null,
      entitiesLine: null,
    }
  }

  return null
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

function drawFittedSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  sansFont: string,
  baseSize: number,
  minSize: number,
  weight: string,
  color: string
) {
  let size = baseSize
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${sansFont}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  }
  ctx.font = `${weight} ${size}px ${sansFont}`
  ctx.fillStyle = color
  const line = ctx.measureText(text).width <= maxWidth ? text : (wrapCanvasLines(ctx, text, maxWidth, 1)[0] ?? text)
  ctx.fillText(line, x, y)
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
 * Renders the 1080x1080 CSR Impact Certificate Proof Card onto `canvas`.
 * Returns `false` when a 2D canvas context is unavailable.
 */
export function renderCsrCertificateCardCanvas(canvas: HTMLCanvasElement, model: CsrCertificateCardModel): boolean {
  const size = CSR_CERTIFICATE_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 64
  const contentW = size - padX * 2

  // 1. White background + top brand rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 14)

  // 2. Eyebrow badge + Give wordmark
  const headerY = 42
  drawGiveBrand(ctx, size - padX, headerY, sansFont)
  ctx.font = `700 18px ${sansFont}`
  const maxBadgeW = contentW - 180
  const badgeText = wrapCanvasLines(ctx, model.eyebrow, maxBadgeW - 36, 1)[0] ?? model.eyebrow
  const badgeW = Math.min(maxBadgeW, Math.ceil(ctx.measureText(badgeText).width + 36))
  fillRoundedRect(ctx, padX, headerY + 2, badgeW, 38, 8, CARD_COLORS.primarySoft)
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(badgeText, padX + 18, headerY + 22)

  // 3. Campaign title (max 2 lines)
  ctx.textBaseline = "top"
  ctx.font = `700 38px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  titleLines.forEach((line, index) => {
    ctx.fillText(line, padX, 106 + index * 48)
  })

  // 4. Sponsor & organizer line (max 2 lines)
  if (model.entitiesLine) {
    ctx.font = `500 21px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const entityLines = wrapCanvasLines(ctx, model.entitiesLine, contentW, 2)
    entityLines.forEach((line, index) => {
      ctx.fillText(line, padX, 210 + index * 28)
    })
  }

  // 5. Reconciled Money Separation Panel
  // Hero box: Verified bank-reconciled settled transfers ONLY
  const heroY = 286
  const heroH = 154
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 12, CARD_COLORS.primarySoft, CARD_COLORS.primary, 2)
  ctx.font = `700 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.verifiedSettledLabel, padX + 28, heroY + 22)
  drawFittedSingleLine(
    ctx,
    model.verifiedSettledText,
    padX + 28,
    heroY + 52,
    contentW - 56,
    sansFont,
    52,
    18,
    "700",
    model.verifiedSettledVnd > 0n ? CARD_COLORS.primary : CARD_COLORS.text
  )
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const settledSub = wrapCanvasLines(ctx, model.verifiedSettledSubtext, contentW - 56, 1)[0] ?? ""
  ctx.fillText(settledSub, padX + 28, heroY + 116)

  // Separated side-by-side boxes: Pending Commitment vs Total Cap
  const subY = 460
  const subH = 132
  const colGap = 24
  const colW = Math.floor((contentW - colGap) / 2)

  // Left: Pending commitment (strictly separated, never summed into settled)
  fillRoundedRect(ctx, padX, subY, colW, subH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  ctx.font = `700 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.pendingCommitmentLabel, padX + 24, subY + 18)
  drawFittedSingleLine(
    ctx,
    model.pendingCommitmentText,
    padX + 24,
    subY + 44,
    colW - 48,
    sansFont,
    34,
    14,
    "700",
    CARD_COLORS.text
  )
  ctx.font = `500 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const pendingSubLines = wrapCanvasLines(ctx, model.pendingCommitmentSubtext, colW - 48, 2)
  pendingSubLines.forEach((line, index) => {
    ctx.fillText(line, padX + 24, subY + 86 + index * 19)
  })

  // Right: Total cap
  const rightColX = padX + colW + colGap
  fillRoundedRect(ctx, rightColX, subY, colW, subH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)
  ctx.font = `700 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.totalCapLabel, rightColX + 24, subY + 18)
  drawFittedSingleLine(
    ctx,
    model.totalCapText,
    rightColX + 24,
    subY + 44,
    colW - 48,
    sansFont,
    34,
    14,
    "700",
    CARD_COLORS.text
  )
  ctx.font = `500 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const capSub = wrapCanvasLines(ctx, model.totalCapSubtext, colW - 48, 1)[0] ?? ""
  ctx.fillText(capSub, rightColX + 24, subY + 86)

  // 6. Non-payment QR Verification Panel
  const qrPanelY = 614
  const qrPanelH = 212
  fillRoundedRect(ctx, padX, qrPanelY, contentW, qrPanelH, 12, CARD_COLORS.surface, CARD_COLORS.border, 2)

  const qrSize = 164
  const qrX = padX + 28
  const qrY = qrPanelY + Math.floor((qrPanelH - qrSize) / 2)
  fillRoundedRect(ctx, qrX - 8, qrY - 8, qrSize + 16, qrSize + 16, 8, CARD_COLORS.bg, CARD_COLORS.border, 2)
  drawQrMatrix(ctx, model.qr, qrX, qrY, qrSize)

  const qrTextX = qrX + qrSize + 36
  const qrTextW = padX + contentW - 24 - qrTextX
  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const qrEye = wrapCanvasLines(ctx, model.qrEyebrow, qrTextW, 1)[0] ?? model.qrEyebrow
  ctx.fillText(qrEye, qrTextX, qrPanelY + 24)

  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const qrCapLines = wrapCanvasLines(ctx, model.qrCaption, qrTextW, 2)
  qrCapLines.forEach((line, index) => {
    ctx.fillText(line, qrTextX, qrPanelY + 56 + index * 30)
  })

  drawFittedSingleLine(
    ctx,
    model.shortVerificationUrl,
    qrTextX,
    qrPanelY + 130,
    qrTextW,
    sansFont,
    18,
    12,
    "600",
    CARD_COLORS.primary
  )

  ctx.font = `500 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const privacyLine = wrapCanvasLines(ctx, model.privacyNote, qrTextW, 1)[0] ?? model.privacyNote
  ctx.fillText(privacyLine, qrTextX, qrPanelY + 164)

  // 7. #1208-neutral & Decree 13 disclaimer strip
  const noteY = 846
  const noteH = 96
  fillRoundedRect(ctx, padX, noteY, contentW, noteH, 8, CARD_COLORS.surface)
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimerLine, contentW - 48, 3)
  const disclaimerTop = noteY + (disclaimerLines.length <= 2 ? 22 : 12)
  disclaimerLines.forEach((line, index) => {
    ctx.fillText(line, padX + 24, disclaimerTop + index * 24)
  })

  // 8. Footer growth & trust bar
  const footerY = 964
  const footerH = size - footerY
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, footerY, size, footerH)
  ctx.textAlign = "center"
  ctx.font = `700 26px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillText(model.footerCta, size / 2, footerY + 28)
  ctx.font = `500 19px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primarySoft
  ctx.fillText(model.footerSubline, size / 2, footerY + 68)
  ctx.textAlign = "left"

  return true
}
