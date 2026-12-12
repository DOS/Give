import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"

import {
  dosafeBankCodeFromBin,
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
})
