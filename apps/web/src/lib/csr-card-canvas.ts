import { sanitizeCampaignShareSlug, scrubCampaignShareTitle } from "./campaign-share-caption"
import { resolveCanvasSansFont, wrapCanvasLines } from "./canvas-cards"
import { csvFilenameSlug } from "./csv"
import {
  CSR_SECTOR_PRESETS,
  clampDurationDays,
  computeCsrProposalMath,
  formatBigIntCount,
  formatBigIntVnd,
  getCsrSectorPreset,
  type CsrProposalInput,
  type CsrProposalMath,
  type CsrSectorPresetId,
} from "./csr-proposal"
import { containsGvCode } from "./give-share-origin"
import { INVISIBLE_CHARS_RE, detectTextPiiKinds } from "./pii-guard"
import { maskStatementDescription } from "./statement-checker/privacy-masker"

/**
 * Pure view-model builder and 100% browser-local HTML5 Canvas 2D renderer for
 * the `/de-xuat-csr` 1080×1080 PNG Corporate CSR 1:1 Impact Brief Card
 * ("Thẻ ảnh đề xuất CSR 1:1", Give v114C, DOS/Give#1537).
 *
 * Strict invariants:
 * - Zero `server-only`, Node, Supabase, React, or AI SDK imports; zero network
 *   requests; 0 VND Vercel AI Gateway spend.
 * - Exact `BigInt` VND arithmetic via `computeCsrProposalMath` — zero
 *   floating-point drift even at multi-trillion VND corporate scales.
 * - Strict Decree 13/2023/NĐ-CP zero-PII & zero-`GV…` isolation:
 *   - Type-system and runtime boundary NEVER accepts or reads `contactName`,
 *     `contactEmail`, or `contactPhone`.
 *   - Scrubs accidental phone/email/CCCD/bank numbers, pre-masked tokens, URLs,
 *     raw HTML brackets, vendor jargon, and `GV…` codes fail-closed from every
 *     free-text field (`campaignTitle`, `organizerName`, `sponsorCompanyName`,
 *     `targetLocality`, `impactSummary`) and `.png` filename
 *     (`detectTextPiiKinds === [] && !containsGvCode`).
 * - Strict `#1208` legal/tax neutrality: zero `20%` CIT savings, zero
 *   `TT 96/2015`, zero tax-deduction claims; always draws the explicit
 *   illustrative non-binding disclaimer.
 * - Follows `DESIGN.md` semantic light palette, low corner radii, and Be
 *   Vietnam Pro typography via `resolveCanvasSansFont()`.
 */

export const CSR_BRIEF_CARD_SIZE = 1080 as const
export const CSR_BRIEF_CARD_TITLE_MAX = 110
export const CSR_BRIEF_CARD_ORG_MAX = 80
export const CSR_BRIEF_CARD_LOCALITY_MAX = 100
export const CSR_BRIEF_CARD_SUMMARY_MAX = 180
export const CSR_BRIEF_CARD_EYEBROW = "ĐỀ XUẤT TÀI TRỢ ĐỐI ỨNG CSR"
export const CSR_BRIEF_CARD_FOOTER_URL = "give.vn/de-xuat-csr"
export const CSR_BRIEF_CARD_FOOTER_LINE = "give.vn/de-xuat-csr · Tạo đề xuất đối ứng CSR miễn phí"
export const CSR_BRIEF_CARD_FOOTER_SUBLINE = "100% tạo cục bộ trên trình duyệt · Không thu thập dữ liệu cá nhân"
export const CSR_BRIEF_CARD_TRUST_LINE =
  "0% phí nền tảng · Give không thu hộ, không giữ tiền · 100% chuyển thẳng tài khoản chiến dịch"
export const CSR_BRIEF_CARD_DISCLAIMER =
  "Số liệu minh họa dự kiến · Không phải cam kết tài trợ ràng buộc. Đối soát công khai trên sao kê ngân hàng riêng của chiến dịch."

const MAX_RAW_TEXT_CHARS = 2000
const URL_RE = /https?:\/\/[^\s<>"')\]}]+/gi
const EXTRA_INVISIBLE_FILLERS_RE = /[\u115f\u1160\u17b4\u17b5\u2065\u206a-\u206f]/g
const MASK_PII_LABEL_PREFIX_SRC =
  "(?:(?<![\\p{L}0-9])(?:số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|tài\\s+khoản|tai\\s+khoan|STK|số\\s*TK|so\\s*TK|TK|ACC|CCCD|CMND|SĐT|SDT|ĐTDĐ|DTDD|ĐT|DT|TEL|PHONE|Hotline|Zalo|Liên\\s+hệ|Lien\\s+he|LH|Email|Mail|mailto|VCB|Vietcombank|TCB|Techcombank|BIDV|MB\\s*Bank|ACB|VPBank|TPBank|VietinBank|Agribank|Sacombank)\\s*[:#.\\-=]?\\s*)?"
const DECREE_13_MASK_BRACKET_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}\\[\\s*đã\\s+ẩn(?:\\s+[^\\]]{1,40})?\\s*\\]`,
  "giu"
)
const DECREE_13_MASKED_TAIL_RE = new RegExp(
  `${MASK_PII_LABEL_PREFIX_SRC}(?:(?<!\\d)\\d{2,4}[\\s.\\-\\u2010-\\u2015\\u2212]*)?(?:•|\\*){3,}[\\s.\\-\\u2010-\\u2015\\u2212]*\\d{2,6}(?!\\d)`,
  "giu"
)
const PLACEHOLDER_BRACKET_RE = /^\[[^\]]{1,80}\]$/
const GV_DEMO_SPACED_RE =
  /(?<![\p{L}0-9])GV[\s_\-\u2010-\u2015\u2212]+DEMO[\s_\-\u2010-\u2015\u2212]+[A-Z0-9]{2,12}(?![\p{L}0-9])/giu
const GV_DEMO_SPACED_TEST_RE = new RegExp(GV_DEMO_SPACED_RE.source, "iu")
const VALID_SECTOR_IDS = new Set<string>(CSR_SECTOR_PRESETS.map((preset) => preset.id))

/** DESIGN.md semantic light palette for crisp 1080×1080 boardroom & chat PNG cards. */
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
 * Input accepted by `buildCsrBriefCardModel`. Intentionally omits
 * `contactName`, `contactEmail`, and `contactPhone` at the type level so
 * personal contact details can never enter the 1080×1080 PNG brief card.
 */
export type CsrBriefCardInput = Pick<
  CsrProposalInput,
  | "sectorId"
  | "campaignTitle"
  | "organizerName"
  | "sponsorCompanyName"
  | "targetLocality"
  | "impactSummary"
  | "communityTargetVnd"
  | "maxSponsorMatchVnd"
  | "ratioId"
  | "ratioNum"
  | "ratioDen"
  | "avgDonorGiftVnd"
  | "durationDays"
>

export interface CsrBriefCardModel {
  readonly width: typeof CSR_BRIEF_CARD_SIZE
  readonly height: typeof CSR_BRIEF_CARD_SIZE
  readonly eyebrow: string
  readonly sectorId: CsrSectorPresetId
  readonly sectorBadge: string
  readonly ratioLabel: string
  readonly ratioBadgeText: string
  readonly campaignTitle: string
  readonly sponsorCompanyName: string | null
  readonly organizerName: string | null
  readonly targetLocality: string | null
  readonly impactSummary: string | null
  readonly contextLine: string | null
  readonly math: CsrProposalMath
  readonly communityTargetVnd: bigint
  readonly communityTargetText: string
  readonly maxSponsorMatchVnd: bigint
  readonly maxSponsorMatchText: string
  readonly actualMatchedVnd: bigint
  readonly actualMatchedText: string
  readonly cappedByMatchCap: boolean
  readonly totalProjectedImpactVnd: bigint
  readonly totalProjectedImpactText: string
  readonly communityRowLabel: string
  readonly sponsorRowLabel: string
  readonly totalRowLabel: string
  readonly capStatusText: string
  readonly effectiveMultiplierLabel: string
  readonly singleDonorLine: string
  readonly communitySharePercent: number
  readonly sponsorSharePercent: number
  readonly durationDays: number
  readonly durationText: string
  readonly estimatedDonors: bigint
  readonly estimatedDonorsText: string
  readonly avgDonorGiftText: string
  readonly trustLine: string
  readonly disclaimerLine: string
  readonly footerUrl: string
  readonly footerLine: string
  readonly footerSubline: string
}

function stripDiacriticsForGvCheck(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
}

function hasAnyGvCode(raw: string): boolean {
  if (containsGvCode(raw) || GV_DEMO_SPACED_TEST_RE.test(raw)) return true
  const asciiFolded = stripDiacriticsForGvCheck(raw)
  return containsGvCode(asciiFolded) || GV_DEMO_SPACED_TEST_RE.test(asciiFolded)
}

function stripDiacriticGvTokens(raw: string): string {
  return raw
    .split(/\s+/)
    .filter((token) => !hasAnyGvCode(token))
    .join(" ")
}

function stripDecree13MaskArtifacts(raw: string): string {
  return raw.replace(DECREE_13_MASK_BRACKET_RE, " ").replace(DECREE_13_MASKED_TAIL_RE, " ")
}

function formatCleanVnd(amount: bigint): string {
  return formatBigIntVnd(amount).replace(/\u00a0/g, " ")
}

/**
 * Scrubs accidental Decree 13 PII (phones, CCCD/CMND, bank accounts, emails,
 * pre-masked tokens like `0792****1234` / `[đã ẩn]`), `GV…` codes, raw HTML
 * angle brackets, URLs, and internal vendor jargon from a free-text CSR brief
 * field before drawing onto the 1080×1080 PNG card or embedding in a filename.
 *
 * Enforces a strict fail-closed `detectTextPiiKinds(out).length === 0 && !containsGvCode(out)`
 * gate, returning `""` when nothing safe remains.
 */
export function scrubCsrCardText(raw?: string | null, maxLength = CSR_BRIEF_CARD_TITLE_MAX): string {
  if (typeof raw !== "string") return ""
  const preCleaned = stripDecree13MaskArtifacts(
    raw
      .slice(0, MAX_RAW_TEXT_CHARS)
      .normalize("NFKC")
      .replace(INVISIBLE_CHARS_RE, "")
      .replace(EXTRA_INVISIBLE_FILLERS_RE, "")
      .replace(/["“”]/g, "")
      .replace(/[<>]/g, " ")
      .replace(URL_RE, " ")
      .replace(GV_DEMO_SPACED_RE, " ")
  ).trim()
  if (!preCleaned || PLACEHOLDER_BRACKET_RE.test(preCleaned)) return ""

  const withoutDiacriticGv = hasAnyGvCode(preCleaned) ? stripDiacriticGvTokens(preCleaned).trim() : preCleaned
  if (!withoutDiacriticGv) return ""

  let scrubbed = scrubCampaignShareTitle(withoutDiacriticGv, maxLength)
  if (!scrubbed) return ""

  const afterArtifactStrip = stripDecree13MaskArtifacts(scrubbed).replace(/\s+/g, " ").trim()
  if (afterArtifactStrip !== scrubbed) {
    scrubbed = scrubCampaignShareTitle(afterArtifactStrip, maxLength)
  }

  if (scrubbed && (detectTextPiiKinds(scrubbed).length > 0 || hasAnyGvCode(scrubbed))) {
    const masked = stripDecree13MaskArtifacts(maskStatementDescription(scrubbed).masked)
    scrubbed = scrubCampaignShareTitle(masked, maxLength)
  }

  if (!scrubbed || PLACEHOLDER_BRACKET_RE.test(scrubbed)) return ""
  if (detectTextPiiKinds(scrubbed).length > 0 || hasAnyGvCode(scrubbed)) {
    return ""
  }
  return scrubbed
}

function isFilenameSegmentClean(segment: string): boolean {
  if (sanitizeCampaignShareSlug(segment) === null) return false
  const fullName = `give-csr-${segment}.png`
  return (
    detectTextPiiKinds(segment).length === 0 &&
    !hasAnyGvCode(segment) &&
    detectTextPiiKinds(fullName).length === 0 &&
    !hasAnyGvCode(fullName)
  )
}

/**
 * Builds a Decree-13-safe ASCII `.png` filename slug (dashes only, zero
 * underscores, zero raw PII, zero `GV…` codes, allowlisted sector fallback).
 */
export function buildCsrBriefCardFilename(input: Pick<CsrBriefCardInput, "campaignTitle" | "sectorId"> = {}): string {
  const safeSectorId = typeof input.sectorId === "string" && VALID_SECTOR_IDS.has(input.sectorId) ? input.sectorId : ""
  const fallbackSlug = safeSectorId ? csvFilenameSlug(safeSectorId, "de-xuat-csr") : "de-xuat-csr"
  const cleanTitle = scrubCsrCardText(input.campaignTitle, CSR_BRIEF_CARD_TITLE_MAX)
  if (!cleanTitle) {
    return `give-csr-${fallbackSlug}.png`
  }
  const candidateSlug = csvFilenameSlug(cleanTitle, fallbackSlug)
  const safeSlug = isFilenameSegmentClean(candidateSlug) ? candidateSlug : fallbackSlug
  return `give-csr-${safeSlug}.png`
}

function buildSingleDonorLine(math: CsrProposalMath): string {
  if (math.maxSponsorMatchVnd === 0n) {
    return "Chưa đặt trần đối ứng"
  }
  if (math.communityTargetVnd === 0n) {
    return "Chưa đặt mục tiêu cộng đồng"
  }
  if (math.singleDonorExample.sponsorMatchVnd === 0n) {
    return "Chưa phát sinh đối ứng"
  }
  return `Mỗi ${formatCleanVnd(math.singleDonorExample.donationVnd)} → ${formatCleanVnd(math.singleDonorExample.totalImpactVnd)}`
}

function assembleSafeContextLine(
  sponsorCompanyName: string | null,
  organizerName: string | null,
  targetLocality: string | null
): string | null {
  const contextParts: string[] = []
  if (sponsorCompanyName) contextParts.push(`Đồng hành: ${sponsorCompanyName}`)
  if (organizerName) contextParts.push(`Đơn vị: ${organizerName}`)
  if (targetLocality) contextParts.push(`Địa bàn: ${targetLocality}`)
  if (contextParts.length === 0) return null

  const candidate = contextParts.join(" · ")
  const flattened = candidate.replace(/\s*·\s*/g, " ")
  if (
    detectTextPiiKinds(candidate).length > 0 ||
    detectTextPiiKinds(flattened).length > 0 ||
    hasAnyGvCode(candidate) ||
    hasAnyGvCode(flattened)
  ) {
    return null
  }
  return candidate
}

function buildCapStatusText(math: CsrProposalMath, maxText: string): string {
  if (math.maxSponsorMatchVnd === 0n) {
    return "Chưa đặt trần ngân sách đối ứng"
  }
  if (math.cappedByMatchCap) {
    return `Khóa trần tối đa ${maxText}`
  }
  if (math.unusedMatchCapVnd > 0n) {
    return `Trần tối đa ${maxText}`
  }
  return `Kích hoạt 100% trần ${maxText}`
}

/**
 * Pure, deterministic view-model builder for the 1080×1080 Corporate CSR 1:1
 * Impact Brief Card. Never mutates inputs, never accesses contact PII fields,
 * preserves exact `BigInt` VND matching arithmetic, and guarantees Decree 13
 * zero-PII / zero-`GV…` / `#1208`-neutral text across every field.
 */
export function buildCsrBriefCardModel(input: CsrBriefCardInput = {}): CsrBriefCardModel {
  const preset = getCsrSectorPreset(input.sectorId)
  const ratioId = input.ratioId ?? preset.defaultRatioId

  const communityTargetVnd =
    input.communityTargetVnd !== undefined ? input.communityTargetVnd : preset.defaultCommunityTargetVnd
  const maxSponsorMatchVnd =
    input.maxSponsorMatchVnd !== undefined ? input.maxSponsorMatchVnd : preset.defaultMaxSponsorMatchVnd
  const avgDonorGiftVnd = input.avgDonorGiftVnd !== undefined ? input.avgDonorGiftVnd : preset.defaultAvgDonorGiftVnd

  const math = computeCsrProposalMath({
    communityTargetVnd,
    maxSponsorMatchVnd,
    ratioId,
    ratioNum: input.ratioNum,
    ratioDen: input.ratioDen,
    avgDonorGiftVnd,
  })

  const durationDays = clampDurationDays(input.durationDays, preset.defaultDurationDays)

  const scrubbedTitle = scrubCsrCardText(input.campaignTitle, CSR_BRIEF_CARD_TITLE_MAX)
  const campaignTitle = scrubbedTitle || preset.defaultCampaignTitle

  const sponsorCompanyName = scrubCsrCardText(input.sponsorCompanyName, CSR_BRIEF_CARD_ORG_MAX) || null
  const organizerName = scrubCsrCardText(input.organizerName, CSR_BRIEF_CARD_ORG_MAX) || null

  const targetLocality =
    input.targetLocality === undefined
      ? preset.defaultTargetLocality
      : scrubCsrCardText(input.targetLocality, CSR_BRIEF_CARD_LOCALITY_MAX) || null

  const impactSummary =
    input.impactSummary === undefined
      ? scrubCsrCardText(preset.defaultImpactSummary, CSR_BRIEF_CARD_SUMMARY_MAX) || null
      : scrubCsrCardText(input.impactSummary, CSR_BRIEF_CARD_SUMMARY_MAX) || null

  const contextLine = assembleSafeContextLine(sponsorCompanyName, organizerName, targetLocality)

  const communityTargetText = formatCleanVnd(math.communityTargetVnd)
  const maxSponsorMatchText = formatCleanVnd(math.maxSponsorMatchVnd)
  const actualMatchedText = formatCleanVnd(math.actualMatchedVnd)
  const totalProjectedImpactText = formatCleanVnd(math.totalProjectedImpactVnd)
  const avgDonorGiftText = formatCleanVnd(math.avgDonorGiftVnd)
  const singleDonorLine = buildSingleDonorLine(math)

  return {
    width: CSR_BRIEF_CARD_SIZE,
    height: CSR_BRIEF_CARD_SIZE,
    eyebrow: CSR_BRIEF_CARD_EYEBROW,
    sectorId: preset.id,
    sectorBadge: preset.shortLabel,
    ratioLabel: math.ratioLabel,
    ratioBadgeText: `Đối ứng ${math.ratioLabel}`,
    campaignTitle,
    sponsorCompanyName,
    organizerName,
    targetLocality,
    impactSummary,
    contextLine,
    math,
    communityTargetVnd: math.communityTargetVnd,
    communityTargetText,
    maxSponsorMatchVnd: math.maxSponsorMatchVnd,
    maxSponsorMatchText,
    actualMatchedVnd: math.actualMatchedVnd,
    actualMatchedText,
    cappedByMatchCap: math.cappedByMatchCap,
    totalProjectedImpactVnd: math.totalProjectedImpactVnd,
    totalProjectedImpactText,
    communityRowLabel: "Cộng đồng góp",
    sponsorRowLabel: `Doanh nghiệp đối ứng (${math.ratioLabel})`,
    totalRowLabel: "Tổng tác động dự kiến",
    capStatusText: buildCapStatusText(math, maxSponsorMatchText),
    effectiveMultiplierLabel: math.effectiveMultiplierLabel,
    singleDonorLine,
    communitySharePercent: math.communitySharePercent,
    sponsorSharePercent: math.sponsorSharePercent,
    durationDays,
    durationText: `${durationDays} ngày vận động`,
    estimatedDonors: math.estimatedDonors,
    estimatedDonorsText: `~${formatBigIntCount(math.estimatedDonors)} lượt ủng hộ`,
    avgDonorGiftText,
    trustLine: CSR_BRIEF_CARD_TRUST_LINE,
    disclaimerLine: CSR_BRIEF_CARD_DISCLAIMER,
    footerUrl: CSR_BRIEF_CARD_FOOTER_URL,
    footerLine: CSR_BRIEF_CARD_FOOTER_LINE,
    footerSubline: CSR_BRIEF_CARD_FOOTER_SUBLINE,
  }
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
  options: { bg: string; fg: string; fontSize?: number; height?: number; padX?: number; sansFont: string }
): number {
  const fontSize = options.fontSize ?? 22
  const height = options.height ?? 44
  const padX = options.padX ?? 18
  ctx.font = `700 ${fontSize}px ${options.sansFont}`
  const textWidth = ctx.measureText(text).width
  const width = Math.ceil(textWidth + padX * 2)
  fillRoundedRect(ctx, x, y, width, height, 6, options.bg)
  ctx.fillStyle = options.fg
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + padX, y + height / 2 + 1)
  return width
}

function drawGiveBrand(ctx: CanvasRenderingContext2D, rightEdge: number, y: number, sansFont: string) {
  ctx.font = `700 32px ${sansFont}`
  const labelWidth = ctx.measureText("Give").width
  const markSize = 42
  const gap = 12
  const startX = rightEdge - (markSize + gap + labelWidth)

  fillRoundedRect(ctx, startX, y, markSize, markSize, 6, CARD_COLORS.primary)
  ctx.fillStyle = "#FFFFFF"
  ctx.font = `700 26px ${sansFont}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText("G", startX + markSize / 2, y + markSize / 2 + 1)

  ctx.textAlign = "left"
  ctx.fillStyle = CARD_COLORS.text
  ctx.font = `700 32px ${sansFont}`
  ctx.fillText("Give", startX + markSize + gap, y + markSize / 2 + 1)
}

/**
 * Renders the crisp 1080×1080 Corporate CSR 1:1 Impact Brief Card PNG onto
 * `canvas` using `DESIGN.md` semantic light colors, Be Vietnam Pro font
 * resolution via `resolveCanvasSansFont()`, and zero external network requests.
 *
 * Returns `true` when rendered successfully, or `false` if a 2D canvas context
 * is unavailable.
 */
export function renderCsrBriefCardCanvas(canvas: HTMLCanvasElement, model: CsrBriefCardModel): boolean {
  const size = CSR_BRIEF_CARD_SIZE
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return false

  const sansFont = resolveCanvasSansFont()
  const padX = 72
  const contentW = size - padX * 2

  // 1. Clean white canvas + top green trust rule
  ctx.fillStyle = CARD_COLORS.bg
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillRect(0, 0, size, 16)

  // 2. Header row: ratio badge (1:1 / 1:2 / 2:1) + sector badge + Give wordmark
  const headerY = 44
  const ratioW = drawBadge(ctx, model.ratioBadgeText, padX, headerY, {
    bg: CARD_COLORS.primarySoft,
    fg: CARD_COLORS.primary,
    fontSize: 22,
    sansFont,
  })
  drawBadge(ctx, model.sectorBadge, padX + ratioW + 12, headerY, {
    bg: CARD_COLORS.surface,
    fg: CARD_COLORS.muted,
    fontSize: 19,
    sansFont,
  })
  drawGiveBrand(ctx, size - padX, headerY + 1, sansFont)

  // 3. Eyebrow + Campaign title (max 2 lines) + context & impact summary
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.eyebrow, padX, 106)

  let cursorY = 136
  ctx.font = `700 36px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  const titleLines = wrapCanvasLines(ctx, model.campaignTitle, contentW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += 44
  }

  if (model.contextLine) {
    cursorY += 4
    ctx.font = `600 19px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const ctxLine = wrapCanvasLines(ctx, model.contextLine, contentW, 1)[0] ?? ""
    if (ctxLine) {
      ctx.fillText(ctxLine, padX, cursorY)
      cursorY += 28
    }
  }

  if (model.impactSummary && cursorY < 292) {
    cursorY += 4
    ctx.font = `400 18px ${sansFont}`
    ctx.fillStyle = CARD_COLORS.muted
    const maxSummaryLines = cursorY <= 264 ? 2 : 1
    const summaryLines = wrapCanvasLines(ctx, model.impactSummary, contentW, maxSummaryLines)
    for (const line of summaryLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += 25
    }
  }

  // 4. Hero financial matching panel (exact BigInt equation + stacked funding bar)
  const heroY = 330
  const heroH = 348
  fillRoundedRect(ctx, padX, heroY, contentW, heroH, 6, CARD_COLORS.surface, CARD_COLORS.border, 2)

  const innerX = padX + 32
  const innerW = contentW - 64
  const innerRight = innerX + innerW

  const tileGap = 40
  const tileW = Math.floor((innerW - tileGap) / 2)
  const tileY = heroY + 26
  const tileH = 112

  // Left tile: Cộng đồng góp
  fillRoundedRect(ctx, innerX, tileY, tileW, tileH, 6, CARD_COLORS.bg)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.communityRowLabel, innerX + 20, tileY + 16, tileW - 40)

  ctx.font = `700 32px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.communityTargetText, innerX + 20, tileY + 44, tileW - 40)

  ctx.font = `500 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(`${model.estimatedDonorsText} · ${model.communitySharePercent}%`, innerX + 20, tileY + 84, tileW - 40)

  // Centered "+" symbol between community and corporate matching tiles
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = `700 34px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText("+", innerX + tileW + tileGap / 2, tileY + tileH / 2)

  // Right tile: Doanh nghiệp đối ứng (ratio)
  const rightTileX = innerX + tileW + tileGap
  fillRoundedRect(ctx, rightTileX, tileY, tileW, tileH, 6, CARD_COLORS.bg)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.sponsorRowLabel, rightTileX + 20, tileY + 16, tileW - 40)

  ctx.font = `700 32px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.actualMatchedText, rightTileX + 20, tileY + 44, tileW - 40)

  ctx.font = `500 16px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.capStatusText, rightTileX + 20, tileY + 84, tileW - 40)

  // Total projected impact highlight band (strictly disjoint left/right text budgets with 24px gutter)
  const totalBandY = tileY + tileH + 18
  const totalBandH = 104
  const totalPadX = 24
  const totalRightMaxW = 296
  const totalGap = 24
  const totalLeftX = innerX + totalPadX
  const totalRightX = innerRight - totalPadX
  const totalLeftMaxW = innerW - totalPadX * 2 - totalRightMaxW - totalGap
  fillRoundedRect(ctx, innerX, totalBandY, innerW, totalBandH, 6, CARD_COLORS.primarySoft)

  // Right side of total band: effective multiplier badge + single-donor example
  const multText = `Hệ số ${model.effectiveMultiplierLabel}`
  ctx.font = `700 18px ${sansFont}`
  const multPadX = 14
  const multW = Math.min(totalRightMaxW, Math.ceil(ctx.measureText(multText).width + multPadX * 2))
  const multX = totalRightX - multW
  fillRoundedRect(ctx, multX, totalBandY + 16, multW, 34, 6, CARD_COLORS.bg)
  ctx.fillStyle = CARD_COLORS.primary
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(multText, multX + multW / 2, totalBandY + 34, multW - multPadX)

  const totalLabelMaxW = Math.max(180, Math.min(totalLeftMaxW, multX - totalLeftX - 16))
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `700 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(`= ${model.totalRowLabel.toUpperCase()}`, totalLeftX, totalBandY + 16, totalLabelMaxW)

  ctx.font = `700 44px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.totalProjectedImpactText, totalLeftX, totalBandY + 42, totalLeftMaxW)

  ctx.textAlign = "right"
  ctx.textBaseline = "top"
  ctx.font = `600 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.singleDonorLine, totalRightX, totalBandY + 62, totalRightMaxW)
  ctx.textAlign = "left"

  // Visual stacked funding bar (Community + Corporate Matching)
  const barLabelY = totalBandY + totalBandH + 18
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(`Cộng đồng ${model.communitySharePercent}%`, innerX, barLabelY)

  ctx.textAlign = "right"
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(`Doanh nghiệp đối ứng ${model.sponsorSharePercent}%`, innerRight, barLabelY)
  ctx.textAlign = "left"

  const barY = barLabelY + 28
  const barH = 18
  fillRoundedRect(ctx, innerX, barY, innerW, barH, 6, CARD_COLORS.border)

  if (model.totalProjectedImpactVnd > 0n) {
    const commShare = Math.max(0, Math.min(100, model.communitySharePercent))
    const sponsorShare = Math.max(0, Math.min(100, model.sponsorSharePercent))
    const hasBoth = commShare > 0 && sponsorShare > 0
    const splitGap = hasBoth ? 4 : 0
    const usableW = innerW - splitGap
    const commW = commShare > 0 ? Math.max(12, Math.round((usableW * commShare) / 100)) : 0
    const clampedCommW = hasBoth ? Math.min(commW, usableW - 12) : Math.min(commW, innerW)
    const sponsorW = sponsorShare > 0 ? Math.max(12, usableW - clampedCommW) : 0

    if (clampedCommW > 0) {
      fillRoundedRect(ctx, innerX, barY, clampedCommW, barH, 6, CARD_COLORS.muted)
    }
    if (sponsorW > 0) {
      const sponsorX = innerX + clampedCommW + splitGap
      fillRoundedRect(ctx, sponsorX, barY, Math.min(sponsorW, innerRight - sponsorX), barH, 6, CARD_COLORS.primary)
    }
  }

  // 5. Campaign duration & estimated supporters strip
  const metaY = 698
  const metaH = 72
  const metaGap = 24
  const metaColW = Math.floor((contentW - metaGap) / 2)

  fillRoundedRect(ctx, padX, metaY, metaColW, metaH, 6, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("THỜI GIAN VẬN ĐỘNG", padX + 20, metaY + 12)
  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(model.durationText, padX + 20, metaY + 36, metaColW - 40)

  const metaRightX = padX + metaColW + metaGap
  fillRoundedRect(ctx, metaRightX, metaY, metaColW, metaH, 6, CARD_COLORS.surface)
  ctx.font = `600 15px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText("QUY MÔ HƯỞNG ỨNG ƯỚC TÍNH", metaRightX + 20, metaY + 12)
  ctx.font = `700 22px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.text
  ctx.fillText(
    `${model.estimatedDonorsText} (${model.avgDonorGiftText}/lượt)`,
    metaRightX + 20,
    metaY + 36,
    metaColW - 40
  )

  // 6. Zero-custody direct-transfer trust line band
  const trustY = 788
  const trustH = 68
  fillRoundedRect(ctx, padX, trustY, contentW, trustH, 6, CARD_COLORS.primarySoft)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `600 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  const trustLines = wrapCanvasLines(ctx, model.trustLine, contentW - 44, 2)
  const trustStartY = trustLines.length === 1 ? trustY + 23 : trustY + 11
  trustLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 22, trustStartY + idx * 24)
  })

  // 7. Illustrative non-binding disclaimer band (#1208 neutral)
  const disclaimerY = 870
  const disclaimerH = 78
  fillRoundedRect(ctx, padX, disclaimerY, contentW, disclaimerH, 6, CARD_COLORS.surface)
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.font = `500 17px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  const disclaimerLines = wrapCanvasLines(ctx, model.disclaimerLine, contentW - 44, 3)
  const disclaimerStartY = disclaimerLines.length <= 2 ? disclaimerY + 16 : disclaimerY + 9
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 22, disclaimerStartY + idx * 22)
  })

  // 8. Footer attribution band
  const footerDividerY = 970
  ctx.strokeStyle = CARD_COLORS.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, footerDividerY)
  ctx.lineTo(size - padX, footerDividerY)
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.font = `700 23px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.primary
  ctx.fillText(model.footerLine, size / 2, footerDividerY + 20, contentW)

  ctx.font = `500 18px ${sansFont}`
  ctx.fillStyle = CARD_COLORS.muted
  ctx.fillText(model.footerSubline, size / 2, footerDividerY + 56, contentW)
  ctx.textAlign = "left"

  return true
}
