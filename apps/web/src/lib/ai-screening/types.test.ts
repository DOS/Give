import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"

import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  dosafeBankCodeFromBin,
  dosafeVerdictBadgeTone,
  formatDosafeEntityTypeVi,
  formatDosafeVerdictLabelVi,
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  riskLevelFromScore,
  SCREENING_DEMO_PRESETS,
  SCREENING_DISCLAIMER_VI,
  trustLabelFromRiskLevel,
  VN_BANK_BIN_TO_DOSAFE_CODE,
} from "./types"

describe("ai-screening/types", () => {
  it("stays strictly client-safe with zero server-only, supabase, or ai imports", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "types.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(source).not.toMatch(/from\s+["']ai["']/)
  })

  it("maps every NAPAS bank BIN in Give's BANKS list to a DOSafe code", () => {
    for (const bank of BANKS) {
      const code = VN_BANK_BIN_TO_DOSAFE_CODE[bank.bin]
      expect(code, `Missing DOSafe code for ${bank.shortName} (${bank.bin})`).toBeTruthy()
      expect(dosafeBankCodeFromBin(bank.bin)).toBe(code)
    }
    expect(dosafeBankCodeFromBin("970436")).toBe("VCB")
    expect(dosafeBankCodeFromBin("970422")).toBe("MB")
    expect(dosafeBankCodeFromBin("970407")).toBe("TCB")
    expect(dosafeBankCodeFromBin("970418")).toBe("BIDV")
    expect(dosafeBankCodeFromBin("970415")).toBe("ICB")
    expect(dosafeBankCodeFromBin("970405")).toBe("VBA")
    expect(dosafeBankCodeFromBin("000000")).toBeNull()
    expect(dosafeBankCodeFromBin(null)).toBeNull()
  })

  it("masks phone numbers and bank accounts keeping only the last 4 chars (Decree 13/2023)", () => {
    expect(maskPhoneForDisplay("0901234567")).toBe("****4567")
    expect(maskPhoneForDisplay("+84 912 345 678")).toBe("****5678")
    expect(maskPhoneForDisplay("1234")).toBe("****")
    expect(maskPhoneForDisplay("")).toBe("****")
    expect(maskPhoneForDisplay(undefined)).toBe("****")

    expect(maskBankAccountForDisplay("0011012345678")).toBe("****5678")
    expect(maskBankAccountForDisplay("DEMO-93-GIVE-2026")).toBe("****2026")
    expect(maskBankAccountForDisplay("1234")).toBe("****")
    expect(maskBankAccountForDisplay(null)).toBe("****")
  })

  it("maps composite scores deterministically to RiskLevel and Vietnamese trust labels", () => {
    expect(riskLevelFromScore(0)).toBe("low")
    expect(riskLevelFromScore(24)).toBe("low")
    expect(riskLevelFromScore(25)).toBe("medium")
    expect(riskLevelFromScore(49)).toBe("medium")
    expect(riskLevelFromScore(50)).toBe("high")
    expect(riskLevelFromScore(74)).toBe("high")
    expect(riskLevelFromScore(75)).toBe("critical")
    expect(riskLevelFromScore(100)).toBe("critical")
    expect(riskLevelFromScore(Number.NaN)).toBe("medium")

    expect(trustLabelFromRiskLevel("low")).toContain("minh bạch")
    expect(trustLabelFromRiskLevel("critical")).toContain("nghiêm trọng")
  })

  it("provides a calm legal disclaimer and strictly synthetic demo presets", () => {
    expect(SCREENING_DISCLAIMER_VI).toContain("tham khảo")
    expect(SCREENING_DISCLAIMER_VI).toContain("Nghị định 93")
    expect(SCREENING_DISCLAIMER_VI).toContain("không tự động khóa")

    for (const preset of Object.values(SCREENING_DEMO_PRESETS)) {
      expect(preset.input.phone).toBe("0900000000")
      expect(preset.input.accountNumber).toBe("DEMO-93-GIVE-2026")
      expect(preset.bankLabelVi).toContain("Ngân hàng Minh họa")
      expect(preset.input.skipExternalCalls).toBe(true)
    }
  })

  it("localizes DOSafe entity types and verdict labels honestly with neutral tone for safe/low verdicts", () => {
    expect(formatDosafeEntityTypeVi("phone")).toBe("Số điện thoại")
    expect(formatDosafeEntityTypeVi("domain")).toBe("Tên miền")
    expect(formatDosafeEntityTypeVi("bank_account")).toBe("Tài khoản ngân hàng")
    expect(formatDosafeEntityTypeVi("organization")).toBe("Tên tổ chức (nhập tay)")
    expect(formatDosafeEntityTypeVi("url")).toBe("Liên kết")
    expect(formatDosafeEntityTypeVi("email")).toBe("Email")
    expect(formatDosafeEntityTypeVi("facebook")).toBe("Facebook")
    expect(formatDosafeEntityTypeVi("telegram")).toBe("Telegram")
    expect(formatDosafeEntityTypeVi(" ORGANIZATION ")).toBe("Tên tổ chức (nhập tay)")
    expect(formatDosafeEntityTypeVi("custom_unknown")).toBe("custom_unknown")
    expect(formatDosafeEntityTypeVi("toString")).toBe("toString")

    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "safe", riskScore: 15 })).toBe("Chưa thấy cảnh báo")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "safe", riskScore: 39 })).toBe("Chưa thấy cảnh báo")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "safe", riskScore: 45 })).toBe("Rủi ro trung bình")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "low", riskScore: 40 })).toBe("Rủi ro trung bình")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "low", riskScore: 10 })).toBe("Rủi ro thấp")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "medium", riskScore: 45 })).toBe("Rủi ro trung bình")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "high", riskScore: 70 })).toBe("Rủi ro cao")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "critical", riskScore: 90 })).toBe("Rủi ro rất cao")
    expect(formatDosafeVerdictLabelVi({ flagged: true, riskLevel: "safe", riskScore: 10 })).toBe("Có cờ cảnh báo")
    expect(formatDosafeVerdictLabelVi({ flagged: false, riskLevel: "safe", riskScore: 80 })).toBe("Có cờ cảnh báo")
    expect(
      formatDosafeVerdictLabelVi({
        flagged: false,
        riskLevel: "unexpected" as "safe",
      })
    ).toBe("Chưa xác định")

    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "safe", riskScore: 15 })).toBe("neutral")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "safe", riskScore: 39 })).toBe("neutral")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "safe", riskScore: 45 })).toBe("warning")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "low", riskScore: 40 })).toBe("warning")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "low", riskScore: 10 })).toBe("neutral")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "medium", riskScore: 45 })).toBe("warning")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "high", riskScore: 70 })).toBe("danger")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "critical", riskScore: 90 })).toBe("danger")
    expect(dosafeVerdictBadgeTone({ flagged: true, riskLevel: "safe", riskScore: 10 })).toBe("danger")
    expect(dosafeVerdictBadgeTone({ flagged: false, riskLevel: "safe", riskScore: 80 })).toBe("danger")

    expect(DOSAFE_ORGANIZATION_VERDICT_NOTE_VI).toBe(
      "Chỉ quét trùng tên trong kho cảnh báo lừa đảo — không thay thế xác minh MST / giấy phép pháp nhân."
    )
  })
})
