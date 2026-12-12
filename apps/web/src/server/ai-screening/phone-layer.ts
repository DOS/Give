import "server-only"

import {
  maskPhoneForDisplay,
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
} from "@/lib/ai-screening/types"

import type { GiveDbCrossCheckResult } from "./db-crosscheck"

const VN_MOBILE_LOCAL_RE = /^0(?:3[2-9]|5[25689]|7[06-9]|8[1-9]|9[0-46-9])\d{7}$/
const VN_MOBILE_BROAD_LOCAL_RE = /^0[35789]\d{8}$/
const TEXT_PHONE_RE = /(?<![A-Z0-9])(?:\+?84|0)[\s.-]*(?:3|5|7|8|9)(?:[\s.-]*\d){8}(?![A-Z0-9])/gi

export interface NormalizedVnPhone {
  local: string
  e164: string
  strictCarrierMatch: boolean
}

/**
 * Normalizes a Vietnamese mobile number (`03|05|07|08|09` 10-digit or `+84`/`84`
 * prefix) into canonical `local` (`0XXXXXXXXX`) and `e164` (`+84XXXXXXXXX`).
 * Returns `null` when the input is not a valid 10-digit VN mobile number.
 */
export function normalizeVnPhone(raw: string | null | undefined): NormalizedVnPhone | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, "")

  let local: string | null = null
  if (digits.startsWith("84") && digits.length === 11) {
    local = `0${digits.slice(2)}`
  } else if (digits.startsWith("0") && digits.length === 10) {
    local = digits
  }

  if (!local || !VN_MOBILE_BROAD_LOCAL_RE.test(local)) {
    return null
  }

  return {
    local,
    e164: `+84${local.slice(1)}`,
    strictCarrierMatch: VN_MOBILE_LOCAL_RE.test(local),
  }
}

/**
 * Detects obviously synthetic, placeholder, or repeating digit phone numbers
 * (e.g. `0900000000`, `0911111111`, `0912345678`, `0987654321`, `0901010101`).
 */
export function isFakeOrRepeatingPhone(localPhone: string): boolean {
  const digits = localPhone.replace(/\D/g, "")
  if (digits.length !== 10) return false
  const tail8 = digits.slice(2)
  const tail7 = digits.slice(3)

  // All identical digits in the last 7 digits (e.g. 0900000000, 0911111111)
  if (/^(\d)\1{6}$/.test(tail7)) return true
  // Repeating 2-digit pattern across 8 digits (e.g. 0901010101, 0912121212)
  if (/^(\d{2})\1{3}$/.test(tail8)) return true
  // Strictly ascending or descending 8-digit sequence (e.g. 0912345678, 0987654321)
  if ("0123456789".includes(tail8) || "9876543210".includes(tail8)) return true
  // Very low entropy (<= 2 unique digits in the entire 10-digit number)
  if (new Set(digits.split("")).size <= 2) return true

  return false
}

/** Extracts unique normalized Vietnamese mobile numbers found in campaign text. */
export function extractVnPhonesFromText(text: string | null | undefined): NormalizedVnPhone[] {
  if (!text) return []
  const seen = new Set<string>()
  const results: NormalizedVnPhone[] = []
  for (const match of text.matchAll(TEXT_PHONE_RE)) {
    const normalized = normalizeVnPhone(match[0])
    if (normalized && !seen.has(normalized.local)) {
      seen.add(normalized.local)
      results.push(normalized)
    }
  }
  return results
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

export function evaluatePhoneLayer(
  input: ScreeningInput,
  dbCheck: GiveDbCrossCheckResult["phone"],
  dosafeVerdict?: DosafeEntityVerdict
): PillarSummary {
  const signals: RiskSignal[] = []
  let score = 0

  const combinedText = [input.campaignTitle, input.campaignSummary, input.campaignStory].filter(Boolean).join("\n")
  const textPhones = extractVnPhonesFromText(combinedText)
  const hasInputPhone = Boolean(input.phone?.trim())
  const normalized = normalizeVnPhone(input.phone)
  const checked = hasInputPhone || textPhones.length > 0 || Boolean(dosafeVerdict)

  if (hasInputPhone) {
    if (!normalized) {
      score += 35
      signals.push({
        id: "phone-invalid-vn-format",
        pillar: "phone",
        severity: "flag",
        titleVi: "Số điện thoại không đúng định dạng di động Việt Nam",
        detailVi:
          "Số điện thoại cung cấp không khớp đầu số di động Việt Nam (03/05/07/08/09, 10 chữ số hoặc +84). Cần kiểm tra lại thông tin liên hệ.",
        source: "rules",
      })
    } else if (isFakeOrRepeatingPhone(normalized.local)) {
      score += 20
      signals.push({
        id: "phone-fake-pattern",
        pillar: "phone",
        severity: "warn",
        titleVi: "Số điện thoại có mẫu lặp hoặc giả lập",
        detailVi: `Số ${maskPhoneForDisplay(normalized.local)} có chuỗi số lặp hoặc dãy tuần tự bất thường; cần xác nhận đây không phải số giữ chỗ/giả mạo.`,
        source: "rules",
      })
    } else if (!normalized.strictCarrierMatch) {
      score += 12
      signals.push({
        id: "phone-uncommon-prefix",
        pillar: "phone",
        severity: "warn",
        titleVi: "Đầu số di động ít phổ biến",
        detailVi: `Số ${maskPhoneForDisplay(normalized.local)} đủ 10 chữ số nhưng không thuộc các đầu số nhà mạng phổ biến hiện hành.`,
        source: "rules",
      })
    } else {
      signals.push({
        id: "phone-valid-vn-carrier",
        pillar: "phone",
        severity: "pass",
        titleVi: "Định dạng số điện thoại Việt Nam hợp lệ",
        detailVi: `Số ${maskPhoneForDisplay(normalized.local)} khớp định dạng thuê bao di động Việt Nam.`,
        source: "rules",
      })
    }
  }

  // Off-platform phones embedded in campaign copy
  if (textPhones.length > 0) {
    const foreignPhones = normalized ? textPhones.filter((p) => p.local !== normalized.local) : textPhones
    if (foreignPhones.length > 0) {
      score += 22
      const maskedList = foreignPhones
        .slice(0, 3)
        .map((p) => maskPhoneForDisplay(p.local))
        .join(", ")
      signals.push({
        id: "phone-offplatform-in-text",
        pillar: "phone",
        severity: "warn",
        titleVi: "Nội dung chiến dịch chứa số điện thoại liên hệ ngoài hồ sơ",
        detailVi: `Phát hiện ${foreignPhones.length} số điện thoại (${maskedList}) trong nội dung bài viết khác với số đã khai báo; người ủng hộ cần tránh trao đổi chuyển tiền ngoài nền tảng.`,
        source: "rules",
      })
    }
  }

  // Give DB cross-checks (RLS-scoped)
  if (dbCheck.matchedOrganizerCount > 1) {
    score += 28
    signals.push({
      id: "phone-db-duplicate-organizers",
      pillar: "phone",
      severity: "flag",
      titleVi: "Số điện thoại trùng lặp trên nhiều hồ sơ người tổ chức",
      detailVi: `Cơ sở dữ liệu Give ghi nhận ${dbCheck.matchedOrganizerCount} hồ sơ người tổ chức dùng chung số điện thoại này.`,
      source: "give_db",
    })
  }
  if (dbCheck.rejectedOrganizerCount > 0) {
    score += 35
    signals.push({
      id: "phone-db-rejected-organizer",
      pillar: "phone",
      severity: "flag",
      titleVi: "Số điện thoại gắn với hồ sơ từng bị từ chối xác minh",
      detailVi:
        "Số điện thoại này từng xuất hiện trên hồ sơ người tổ chức có trạng thái bị từ chối xác minh danh tính.",
      source: "give_db",
    })
  }
  if (dbCheck.haltedCampaignCount > 0) {
    score += 40
    signals.push({
      id: "phone-db-halted-campaign",
      pillar: "phone",
      severity: "flag",
      titleVi: "Số điện thoại liên quan tới chiến dịch từng bị tạm dừng",
      detailVi: `Ghi nhận ${dbCheck.haltedCampaignCount} chiến dịch bị tạm dừng hoặc dừng thanh toán liên kết với số điện thoại này.`,
      source: "give_db",
    })
  }

  // DOSafe threat-intel verdict
  if (dosafeVerdict) {
    if (dosafeVerdict.flagged || dosafeVerdict.riskScore >= 75) {
      score = Math.max(score + 55, dosafeVerdict.riskScore)
      signals.push({
        id: "phone-dosafe-flagged",
        pillar: "phone",
        severity: "flag",
        titleVi: "DOSafe cảnh báo rủi ro cao với số điện thoại",
        detailVi:
          dosafeVerdict.summary ||
          `Số ${dosafeVerdict.entityIdMasked} bị đánh dấu trên hệ thống DOSafe (điểm ${dosafeVerdict.riskScore}/100${dosafeVerdict.categories.length ? `, nhóm: ${dosafeVerdict.categories.join(", ")}` : ""}).`,
        source: "dosafe",
      })
    } else if (dosafeVerdict.riskScore >= 40 || dosafeVerdict.clusterLinked) {
      score = Math.max(score + 25, dosafeVerdict.riskScore)
      signals.push({
        id: "phone-dosafe-elevated",
        pillar: "phone",
        severity: "warn",
        titleVi: "DOSafe ghi nhận tín hiệu cần lưu ý với số điện thoại",
        detailVi:
          dosafeVerdict.summary ||
          `Số ${dosafeVerdict.entityIdMasked} có điểm rủi ro ${dosafeVerdict.riskScore}/100 trên DOSafe.`,
        source: "dosafe",
      })
    } else {
      signals.push({
        id: "phone-dosafe-clean",
        pillar: "phone",
        severity: "pass",
        titleVi: "Chưa ghi nhận cảnh báo lừa đảo trên DOSafe",
        detailVi: `Đối chiếu số ${dosafeVerdict.entityIdMasked} qua DOSafe không phát hiện cờ lừa đảo đã biết.`,
        source: "dosafe",
      })
    }
  }

  const finalScore = clampScore(score)
  return {
    pillar: "phone",
    labelVi: PILLAR_LABELS_VI.phone,
    score: finalScore,
    level: riskLevelFromScore(finalScore),
    checked,
    signals,
  }
}
