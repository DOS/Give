import "server-only"

import {
  dosafeBankCodeFromBin,
  maskBankAccountForDisplay,
  PILLAR_LABELS_VI,
  riskLevelFromScore,
  type DosafeEntityVerdict,
  type PillarSummary,
  type RiskSignal,
  type ScreeningInput,
} from "@/lib/ai-screening/types"
import { bankByBin } from "@/lib/banks"
import { accountNameMatches, normalizeAccountNumber } from "@/lib/receiving-accounts"

import type { GiveDbCrossCheckResult } from "./db-crosscheck"

const ACCOUNT_NUMBER_RE = /^[0-9A-Z]{6,20}$/

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

export function evaluateBankLayer(
  input: ScreeningInput,
  dbCheck: GiveDbCrossCheckResult["bankAccount"],
  dosafeVerdict?: DosafeEntityVerdict
): PillarSummary {
  const signals: RiskSignal[] = []
  let score = 0

  const hasBin = Boolean(input.bankBin?.trim())
  const hasBankCode = Boolean(input.bankCode?.trim())
  const hasAccountNumber = Boolean(input.accountNumber?.trim())
  const hasAccountName = Boolean(input.accountName?.trim())
  const checked = hasBin || hasBankCode || hasAccountNumber || hasAccountName || Boolean(dosafeVerdict)

  // 1. NAPAS BIN validation
  if (hasBin) {
    const bank = bankByBin(input.bankBin)
    const dosafeCode = dosafeBankCodeFromBin(input.bankBin)
    if (!bank && !dosafeCode) {
      score += 20
      signals.push({
        id: "bank-unknown-bin",
        pillar: "bank_account",
        severity: "warn",
        titleVi: "Mã BIN ngân hàng không nằm trong danh sách NAPAS chuẩn của Give",
        detailVi: `Mã BIN ${input.bankBin?.trim()} chưa khớp với danh sách ngân hàng thương mại NAPAS được hỗ trợ nhận quỹ trên Give.`,
        source: "rules",
      })
    } else {
      signals.push({
        id: "bank-valid-napas-bin",
        pillar: "bank_account",
        severity: "pass",
        titleVi: `Ngân hàng NAPAS hợp lệ (${bank?.shortName ?? dosafeCode})`,
        detailVi: `Mã BIN ${input.bankBin?.trim()} khớp ngân hàng thương mại hỗ trợ VietQR/NAPAS.`,
        source: "rules",
      })
    }
  }

  // 2. Account number format & length (6-20 alphanumeric/digits)
  if (hasAccountNumber) {
    const normalized = normalizeAccountNumber(input.accountNumber ?? "")
    if (!ACCOUNT_NUMBER_RE.test(normalized)) {
      score += 30
      signals.push({
        id: "bank-invalid-account-number",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Độ dài hoặc định dạng số tài khoản không hợp lệ",
        detailVi:
          "Số tài khoản ngân hàng cần gồm 6 đến 20 ký tự chữ số hoặc chữ cái in hoa (không chứa ký tự đặc biệt).",
        source: "rules",
      })
    } else {
      signals.push({
        id: "bank-valid-account-format",
        pillar: "bank_account",
        severity: "pass",
        titleVi: "Định dạng số tài khoản hợp lệ",
        detailVi: `Số tài khoản ${maskBankAccountForDisplay(normalized)} đạt chuẩn độ dài 6–20 ký tự.`,
        source: "rules",
      })
    }
  }

  // 3. Holder name vs organizer legal name (reusing Give's exact diacritic-folded matcher)
  const expectedLegalName = input.organizerLegalName?.trim() || input.organizerName?.trim()
  if (hasAccountName && expectedLegalName) {
    if (accountNameMatches(input.accountName, expectedLegalName)) {
      signals.push({
        id: "bank-holder-name-match",
        pillar: "bank_account",
        severity: "pass",
        titleVi: "Tên chủ tài khoản trùng khớp tên pháp lý người tổ chức",
        detailVi: "Tên chủ tài khoản sau khi chuẩn hóa dấu tiếng Việt khớp hoàn toàn với tên người tổ chức khai báo.",
        source: "rules",
      })
    } else {
      score += 38
      signals.push({
        id: "bank-holder-name-mismatch",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Tên chủ tài khoản KHÔNG trùng tên pháp lý người tổ chức",
        detailVi:
          "Theo quy tắc minh bạch Give và Nghị định 93, tài khoản nhận tiền cần đứng tên đúng người tổ chức hoặc tổ chức đứng ra vận động; sự sai khác tên chủ tài khoản là dấu hiệu cần thẩm định kỹ.",
        source: "rules",
      })
    }
  }

  // 4. Give DB cross-checks (RLS-scoped)
  if (dbCheck.priorRejectedOrDisabledCount > 0) {
    score += 45
    signals.push({
      id: "bank-db-prior-rejected-disabled",
      pillar: "bank_account",
      severity: "flag",
      titleVi: "Tài khoản từng bị từ chối hoặc khóa trên hệ thống Give",
      detailVi: `Hệ thống ghi nhận ${dbCheck.priorRejectedOrDisabledCount} lần tài khoản này bị từ chối xác minh hoặc bị khóa trước đó.`,
      source: "give_db",
    })
  }

  if (dbCheck.activeOtherCampaignBindingCount > 0) {
    score += 40
    signals.push({
      id: "bank-db-decree93-active-reuse",
      pillar: "bank_account",
      severity: "flag",
      titleVi: "Tài khoản đang gắn với chiến dịch khác (rủi ro trộn dòng tiền Nghị định 93)",
      detailVi: `Tài khoản này đang có ${dbCheck.activeOtherCampaignBindingCount} liên kết hoạt động với chiến dịch khác. Nghị định 93/2021/NĐ-CP yêu cầu mở tài khoản chuyên biệt cho từng đợt vận động.`,
      source: "give_db",
    })
  }

  if (dbCheck.distinctOwnerCount > 1) {
    score += 45
    signals.push({
      id: "bank-db-multiple-owners",
      pillar: "bank_account",
      severity: "flag",
      titleVi: "Cùng số tài khoản được đăng ký bởi nhiều người tổ chức khác nhau",
      detailVi: `Ghi nhận ${dbCheck.distinctOwnerCount} chủ sở hữu khác nhau khai báo cùng số tài khoản này trên Give.`,
      source: "give_db",
    })
  }

  if (
    dbCheck.matchedStatus === "verified" &&
    dbCheck.priorRejectedOrDisabledCount === 0 &&
    dbCheck.activeOtherCampaignBindingCount === 0 &&
    dbCheck.distinctOwnerCount <= 1
  ) {
    signals.push({
      id: "bank-db-verified-dedicated",
      pillar: "bank_account",
      severity: "pass",
      titleVi: "Tài khoản đã xác minh trên Give và không trùng đợt vận động",
      detailVi:
        dbCheck.matchedKind === "transparent_charity"
          ? "Tài khoản từ thiện minh bạch đã qua xác minh trên Give và hiện không trộn dòng tiền với chiến dịch khác."
          : "Tài khoản nhận tiền đã qua xác minh trên Give và không phát hiện xung đột liên kết.",
      source: "give_db",
    })
  }

  // 5. DOSafe bank_account threat-intel verdict
  if (dosafeVerdict) {
    if (dosafeVerdict.flagged || dosafeVerdict.riskScore >= 75) {
      score = Math.max(score + 60, dosafeVerdict.riskScore)
      signals.push({
        id: "bank-dosafe-flagged",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "DOSafe cảnh báo nghiêm trọng với tài khoản ngân hàng",
        detailVi:
          dosafeVerdict.summary ||
          `Tài khoản ${dosafeVerdict.entityIdMasked} bị đánh dấu rủi ro trên DOSafe (điểm ${dosafeVerdict.riskScore}/100${dosafeVerdict.categories.length ? `, nhóm: ${dosafeVerdict.categories.join(", ")}` : ""}).`,
        source: "dosafe",
      })
    } else if (dosafeVerdict.riskScore >= 40 || dosafeVerdict.clusterLinked) {
      score = Math.max(score + 28, dosafeVerdict.riskScore)
      signals.push({
        id: "bank-dosafe-elevated",
        pillar: "bank_account",
        severity: "warn",
        titleVi: "DOSafe ghi nhận tín hiệu rủi ro trung bình với tài khoản",
        detailVi:
          dosafeVerdict.summary ||
          `Tài khoản ${dosafeVerdict.entityIdMasked} có điểm rủi ro ${dosafeVerdict.riskScore}/100 trên DOSafe.`,
        source: "dosafe",
      })
    } else {
      signals.push({
        id: "bank-dosafe-clean",
        pillar: "bank_account",
        severity: "pass",
        titleVi: "Tài khoản chưa có cảnh báo lừa đảo trên DOSafe",
        detailVi: `Đối chiếu tài khoản ${dosafeVerdict.entityIdMasked} qua DOSafe chưa ghi nhận báo cáo gian lận.`,
        source: "dosafe",
      })
    }
  }

  const finalScore = clampScore(score)
  return {
    pillar: "bank_account",
    labelVi: PILLAR_LABELS_VI.bank_account,
    score: finalScore,
    level: riskLevelFromScore(finalScore),
    checked,
    signals,
  }
}
