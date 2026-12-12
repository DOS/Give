import "server-only"

import {
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
} from "@/lib/ai-screening/types"

export const MAX_EXTRACTED_EXTERNAL_URLS = 3
const HIGH_GOAL_WITHOUT_MILESTONES_VND = 100_000_000n

const OFF_PLATFORM_TRANSFER_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: "kêu gọi chuyển thẳng STK",
    regex:
      /chuy[ểe]n\s*(?:th[ẳa]ng|tr[ựu]c\s*ti[ếe]p)\s*(?:v[àa]o\s*)?(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n|t[àa]i\s*kho[ảa]n)/i,
  },
  {
    label: "yêu cầu inbox nhận STK",
    regex: /(?:inbox|ib|nh[ắa]n\s*tin)\s*(?:đ[ểe]\s*)?(?:nh[ậa]n|l[ấa]y)\s*(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n)/i,
  },
  {
    label: "kêu gọi chuyển qua ví điện tử MoMo/ZaloPay",
    regex: /\b(?:momo|zalopay|zalo\s*pay|vnpay\s*c[áa]\s*nh[âa]n)\b/i,
  },
  { label: "tài khoản cá nhân ngoài nền tảng", regex: /(?:t[àa]i\s*kho[ảa]n|stk)\s*c[áa]\s*nh[âa]n/i },
  {
    label: "chèn trực tiếp số tài khoản ngân hàng trong bài viết",
    regex:
      /\b(?:stk|s[ốo]\s*t[àa]i\s*kho[ảa]n|vietcombank|vcb|mbbank|techcombank|bidv|acb|vpbank)\s*[:#-]?\s*[0-9]{8,19}\b/i,
  },
]

const URGENCY_MANIPULATION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: "ép thời gian cực ngắn",
    regex:
      /(?:kh[ẩa]n\s*c[ấa]p|chuy[ểe]n\s*ngay|g[ấa]p)\s*(?:trong|ch[ỉi]\s*c[òo]n)\s*(?:[1-9]|1[0-2])\s*(?:gi[ờo]|ti[ếe]ng|ph[úu]t)/i,
  },
  { label: "thúc giục bỏ qua xác minh", regex: /(?:kh[ôo]ng\s*k[ịi]p|b[ỏo]\s*qua)\s*(?:ch[ờo]\s*)?x[áa]c\s*minh/i },
  { label: "tạo áp lực mất cơ hội", regex: /k[ẻe]o\s*kh[ôo]ng\s*k[ịi]p|chuy[ểe]n\s*g[ấa]p\s*trong\s*h[ôo]m\s*nay/i },
  {
    label: "hứa hẹn hoàn tiền/lợi nhuận bất thường",
    regex: /cam\s*k[ếe]t\s*ho[àa]n\s*ti[ềe]n|ho[àa]n\s*tr[ảa]\s*g[ấa]p\s*đ[ôo]i/i,
  },
]

const AUTHORITY_OR_INSTITUTION_CUE_RE =
  /\b(?:ubnd|ủy\s*ban\s*nhân\s*dân|mặt\s*trận\s*tổ\s*quốc|mttq|hội\s*chữ\s*thập\s*đỏ|chính\s*quyền\s*địa\s*phương|bệnh\s*viện|nhà\s*trường|trường\s*(?:tiểu\s*học|thcs|thpt|mầm\s*non))\b/i

const STATEMENT_OR_DISBURSEMENT_CUE_RE =
  /\b(?:sao\s*kê|giải\s*ngân|hóa\s*đơn|biên\s*bản|chứng\s*từ|công\s*khai\s*thu\s*chi)\b/i

const TIMELINE_CUE_RE =
  /\b(?:\d{1,2}[/-]\d{1,2}[/-]20\d{2}|từ\s*ngày|đến\s*ngày|thời\s*gian\s*tiếp\s*nhận|thời\s*hạn\s*giải\s*ngân)\b/i

const HTTPS_URL_RE = /https:\/\/[^\s<>"')\]}]+/gi

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

/**
 * Parses a VND amount into an exact non-negative `BigInt` without ever passing
 * through floating-point math. Accepts safe integers, plain digit strings, or
 * dot/comma thousand-grouped strings (`"50.000.000"`). Rejects decimals,
 * negatives, and non-numeric garbage by returning `null`.
 */
export function parseExactVndBigInt(value: string | number | null | undefined): bigint | null {
  if (value === null || value === undefined) return null
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) return null
    return BigInt(value)
  }
  const trimmed = value
    .trim()
    .replace(/[ \u00a0]*(?:vn[dđ]|₫|đ)$/i, "")
    .trim()
  if (!trimmed) return null

  const isPlain = /^[0-9]+$/.test(trimmed)
  const isDotGrouped = /^[0-9]{1,3}(?:\.[0-9]{3})+$/.test(trimmed)
  const isCommaGrouped = /^[0-9]{1,3}(?:,[0-9]{3})+$/.test(trimmed)

  if (!isPlain && !isDotGrouped && !isCommaGrouped) return null
  const digits = trimmed.replace(/[.,]/g, "")
  if (digits.length === 0 || digits.length > 18) return null
  return BigInt(digits)
}

function isGiveOrPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (lower === "give.vn" || lower.endsWith(".give.vn")) return true
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local")) return true
  if (/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(lower)) return true
  if (/^172\.(?:1[6-9]|2\d|3[0-1])\./.test(lower)) return true
  if (lower.startsWith("[") || lower.includes(":")) return true
  return false
}

/**
 * Extracts up to `maxCount` unique external HTTPS URLs from campaign text
 * (excluding `give.vn`, subdomains of `give.vn`, and loopback/private hosts)
 * for DOSafe `/url-check` verification.
 */
export function extractExternalUrls(text: string | null | undefined, maxCount = MAX_EXTRACTED_EXTERNAL_URLS): string[] {
  if (!text || maxCount <= 0) return []
  const seen = new Set<string>()
  const urls: string[] = []

  for (const match of text.matchAll(HTTPS_URL_RE)) {
    const cleaned = match[0].replace(/[.,;:!?]+$/, "")
    try {
      const parsed = new URL(cleaned)
      if (parsed.protocol !== "https:") continue
      if (isGiveOrPrivateHost(parsed.hostname)) continue
      const normalized = parsed.toString()
      if (!seen.has(normalized)) {
        seen.add(normalized)
        urls.push(normalized)
        if (urls.length >= maxCount) break
      }
    } catch {
      // Ignore malformed URLs in free text
    }
  }

  return urls
}

export interface ContentLayerEvaluation {
  summary: PillarSummary
  externalUrls: string[]
}

export function evaluateContentLayer(
  input: ScreeningInput,
  dosafeUrlVerdicts: readonly DosafeEntityVerdict[] = []
): ContentLayerEvaluation {
  const signals: RiskSignal[] = []
  let score = 0

  const combinedText = [input.campaignTitle, input.campaignSummary, input.campaignStory].filter(Boolean).join("\n")
  const externalUrls = extractExternalUrls(combinedText, MAX_EXTRACTED_EXTERNAL_URLS)

  const goalVnd = parseExactVndBigInt(input.goalAmountVnd)
  const milestones = input.milestones ?? []
  const hasContent = Boolean(combinedText.trim())
  const checked = hasContent || goalVnd !== null || milestones.length > 0 || dosafeUrlVerdicts.length > 0

  // 1. Off-platform transfer traps
  const matchedTraps: string[] = []
  for (const pattern of OFF_PLATFORM_TRANSFER_PATTERNS) {
    if (pattern.regex.test(combinedText)) {
      matchedTraps.push(pattern.label)
    }
  }
  if (matchedTraps.length > 0) {
    score += matchedTraps.length >= 2 ? 55 : 42
    signals.push({
      id: "content-offplatform-transfer-trap",
      pillar: "campaign_content",
      severity: "flag",
      titleVi: "Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give",
      detailVi: `Nội dung có dấu hiệu: ${matchedTraps.join(", ")}. Quyên góp trực tiếp ngoài tài khoản chuyên biệt đã xác minh làm mất khả năng đối soát sao kê công khai.`,
      source: "rules",
    })
  }

  // 2. Fake urgency / high-pressure manipulation
  const matchedUrgency: string[] = []
  for (const pattern of URGENCY_MANIPULATION_PATTERNS) {
    if (pattern.regex.test(combinedText)) {
      matchedUrgency.push(pattern.label)
    }
  }
  if (matchedUrgency.length > 0) {
    score += matchedUrgency.length >= 2 ? 28 : 18
    signals.push({
      id: "content-urgency-manipulation",
      pillar: "campaign_content",
      severity: matchedUrgency.length >= 2 ? "flag" : "warn",
      titleVi: "Ngôn từ thúc giục chuyển tiền khẩn cấp bất thường",
      detailVi: `Phát hiện mẫu ngôn từ gây áp lực thời gian (${matchedUrgency.join(", ")}) — thường xuất hiện trong các kịch bản lừa đảo lợi dụng lòng thương.`,
      source: "rules",
    })
  }

  // 3. Exact BigInt VND goal vs milestone sum reconciliation
  if (goalVnd !== null && goalVnd > 0n) {
    const validMilestoneAmounts = milestones
      .map((m) => parseExactVndBigInt(m.targetAmountVnd))
      .filter((amount): amount is bigint => amount !== null && amount > 0n)

    if (validMilestoneAmounts.length > 0) {
      let milestoneSum = 0n
      for (const amt of validMilestoneAmounts) {
        milestoneSum += amt
      }
      const diff = goalVnd >= milestoneSum ? goalVnd - milestoneSum : milestoneSum - goalVnd
      // > 25% discrepancy checked with exact BigInt integer cross-multiplication: diff * 100n > goalVnd * 25n
      if (diff * 100n > goalVnd * 25n) {
        score += 24
        signals.push({
          id: "content-goal-milestone-mismatch",
          pillar: "campaign_content",
          severity: "flag",
          titleVi: "Tổng ngân sách các mốc giải ngân chênh lệch trên 25% so với mục tiêu",
          detailVi: `Mục tiêu gây quỹ (${goalVnd.toString()} VND) và tổng các mốc giải ngân (${milestoneSum.toString()} VND) lệch đáng kể; cần giải trình chi tiết khoản chênh lệch.`,
          source: "rules",
        })
      } else {
        signals.push({
          id: "content-goal-milestone-aligned",
          pillar: "campaign_content",
          severity: "pass",
          titleVi: "Mục tiêu gây quỹ khớp hợp lý với các mốc giải ngân",
          detailVi: `Tổng ${validMilestoneAmounts.length} mốc giải ngân (${milestoneSum.toString()} VND) phù hợp với mục tiêu ${goalVnd.toString()} VND.`,
          source: "rules",
        })
      }
    } else if (goalVnd >= HIGH_GOAL_WITHOUT_MILESTONES_VND) {
      score += 18
      signals.push({
        id: "content-high-goal-no-milestones",
        pillar: "campaign_content",
        severity: "warn",
        titleVi: "Mục tiêu gây quỹ lớn nhưng chưa chia mốc giải ngân",
        detailVi:
          "Chiến dịch đặt mục tiêu từ 100 triệu đồng trở lên nhưng chưa công khai kế hoạch phân bổ theo từng mốc giải ngân.",
        source: "rules",
      })
    }
  }

  // 4. Decree 93/2021/NĐ-CP disclosure cues (primarily for charity / give campaigns)
  if (hasContent && input.campaignType !== "back") {
    const missingCues: string[] = []
    if (!input.beneficiaryName?.trim()) {
      missingCues.push("đối tượng thụ hưởng cụ thể")
    }
    if (!input.endsAt?.trim() && !TIMELINE_CUE_RE.test(combinedText)) {
      missingCues.push("thời gian tiếp nhận/kết thúc")
    }
    if (!AUTHORITY_OR_INSTITUTION_CUE_RE.test(combinedText)) {
      missingCues.push("phối hợp chính quyền địa phương/bệnh viện/nhà trường")
    }
    if (!STATEMENT_OR_DISBURSEMENT_CUE_RE.test(combinedText)) {
      missingCues.push("kế hoạch sao kê và chứng từ giải ngân")
    }

    if (missingCues.length === 0) {
      signals.push({
        id: "content-decree93-cues-present",
        pillar: "campaign_content",
        severity: "pass",
        titleVi: "Nội dung có đầy đủ thông tin công khai cốt lõi theo Nghị định 93",
        detailVi:
          "Bài viết nêu rõ đối tượng thụ hưởng, mốc thời gian, đơn vị phối hợp và cam kết sao kê/chứng từ giải ngân.",
        source: "rules",
      })
    } else if (missingCues.length >= 3) {
      score += 16
      signals.push({
        id: "content-decree93-cues-sparse",
        pillar: "campaign_content",
        severity: "warn",
        titleVi: "Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93",
        detailVi: `Chưa thấy rõ thông tin về: ${missingCues.join(", ")}.`,
        source: "rules",
      })
    }
  }

  // 5. DOSafe external URL check verdicts
  for (let i = 0; i < dosafeUrlVerdicts.length; i += 1) {
    const verdict = dosafeUrlVerdicts[i]
    if (verdict.flagged || verdict.riskScore >= 75) {
      score = Math.max(score + 55, verdict.riskScore)
      signals.push({
        id: `content-dosafe-url-flagged-${i + 1}`,
        pillar: "campaign_content",
        severity: "flag",
        titleVi: "Liên kết ngoài trong chiến dịch bị DOSafe cảnh báo lừa đảo/phishing",
        detailVi:
          verdict.summary ||
          `Liên kết ${verdict.entityIdMasked} bị đánh dấu rủi ro cao trên DOSafe (điểm ${verdict.riskScore}/100).`,
        source: "dosafe",
      })
    } else if (verdict.riskScore >= 40) {
      score = Math.max(score + 20, verdict.riskScore)
      signals.push({
        id: `content-dosafe-url-warn-${i + 1}`,
        pillar: "campaign_content",
        severity: "warn",
        titleVi: "Liên kết ngoài có tín hiệu rủi ro trên DOSafe",
        detailVi: `Liên kết ${verdict.entityIdMasked} có điểm rủi ro ${verdict.riskScore}/100 trên DOSafe.`,
        source: "dosafe",
      })
    } else {
      signals.push({
        id: `content-dosafe-url-clean-${i + 1}`,
        pillar: "campaign_content",
        severity: "pass",
        titleVi: "Liên kết ngoài chưa ghi nhận cảnh báo trên DOSafe",
        detailVi: `Kiểm tra liên kết ${verdict.entityIdMasked} qua DOSafe chưa thấy cảnh báo độc hại.`,
        source: "dosafe",
      })
    }
  }

  const finalScore = clampScore(score)
  return {
    summary: {
      pillar: "campaign_content",
      labelVi: PILLAR_LABELS_VI.campaign_content,
      score: finalScore,
      level: riskLevelFromScore(finalScore),
      checked,
      signals,
    },
    externalUrls,
  }
}
