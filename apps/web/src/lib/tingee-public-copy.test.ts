import { describe, expect, it } from "vitest"

import {
  isTingeeLinkableBankBin,
  TINGEE_ACB_BIN,
  TINGEE_BANKS,
  TINGEE_BAOKIM_CODE,
  TINGEE_TECHCOMBANK_BIN,
  TINGEE_VIETINBANK_BIN,
} from "./tingee-banks"
import {
  ALL_LINKABLE_TINGEE_BANK_BINS,
  buildPublicTingeeRealtimeSummary,
  formatVietnameseBankList,
  isPersonalAccountOnlyTingeeBank,
  SAFE_MODE_TINGEE_SUMMARY,
} from "./tingee-public-copy"

const FORBIDDEN_JARGON_REGEX =
  /\b(?:webhook|HMAC-SHA512|sub-merchant|Master Merchant|zero-custody|BigInt|RAM|PII|AI Gateway|append-only|all-or-nothing)\b|đã gộp|\bgộp\b/i

describe("tingee-public-copy (DOS/Give#886)", () => {
  it("derives ALL_LINKABLE_TINGEE_BANK_BINS strictly from TINGEE_BANKS", () => {
    const expectedLinkable = TINGEE_BANKS.filter((bank) => isTingeeLinkableBankBin(bank.bankBin)).map(
      (bank) => bank.bankBin
    )
    expect(ALL_LINKABLE_TINGEE_BANK_BINS).toEqual(expectedLinkable)
    expect(ALL_LINKABLE_TINGEE_BANK_BINS).toHaveLength(15)
    expect(ALL_LINKABLE_TINGEE_BANK_BINS).not.toContain(TINGEE_VIETINBANK_BIN)
    expect(ALL_LINKABLE_TINGEE_BANK_BINS).not.toContain(TINGEE_TECHCOMBANK_BIN)
    expect(ALL_LINKABLE_TINGEE_BANK_BINS).not.toContain(TINGEE_BAOKIM_CODE)
  })

  it("formats Vietnamese bank lists naturally", () => {
    expect(formatVietnameseBankList([])).toBe("")
    expect(formatVietnameseBankList(["ACB"])).toBe("ACB")
    expect(formatVietnameseBankList(["Techcombank", "VietinBank"])).toBe("Techcombank và VietinBank")
    expect(formatVietnameseBankList(["ACB", "TPBank", "PGBank"])).toBe("ACB, TPBank và PGBank")
  })

  it("identifies personal-account-only banks strictly from allowedAccountTypes", () => {
    const personalOnlyNames = TINGEE_BANKS.filter(
      (bank) => isTingeeLinkableBankBin(bank.bankBin) && isPersonalAccountOnlyTingeeBank(bank)
    ).map((bank) => bank.name)
    expect(personalOnlyNames).toEqual(["VPBank", "Vietcombank"])
  })

  it("fails closed to Safe Mode (0 banks) when unconfigured or when zero linkable BINs are enabled", () => {
    const cases = [
      SAFE_MODE_TINGEE_SUMMARY,
      buildPublicTingeeRealtimeSummary({ configured: false, enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS }),
      buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: [] }),
      buildPublicTingeeRealtimeSummary({
        configured: true,
        enabledBankBins: [TINGEE_VIETINBANK_BIN, TINGEE_TECHCOMBANK_BIN, TINGEE_BAOKIM_CODE, "999999", "  "],
      }),
    ]

    for (const summary of cases) {
      expect(summary.isRealtimeEnabled).toBe(false)
      expect(summary.totalCount).toBe(0)
      expect(summary.realAccountCount).toBe(0)
      expect(summary.vaCount).toBe(0)
      expect(summary.hasRealAccount).toBe(false)
      expect(summary.hasVa).toBe(false)
      expect(summary.enabledBanks).toEqual([])
      expect(summary.bankNames).toEqual([])
      expect(summary.personalOnlyBankNames).toEqual([])
      expect(summary.scopeShort).toBe("47 ngân hàng NAPAS")
      expect(summary.scopePhrase).toBe("47 ngân hàng NAPAS qua sao kê")
      expect(summary.breakdownText).toBe("")
      expect(summary.breakdownSummary).toBe("")
      expect(summary.personalOnlyNote).toBe("")
      expect(summary.infoTipLabel).toBeNull()
      expect(summary.infoTipText).toBeNull()
      expect(summary.statementOnlyNotableBankNames).toEqual(["Techcombank", "VietinBank"])
      expect(summary.excludedWalletNames).toEqual(["Bảo Kim"])
    }
  })

  it("produces truthful 1-bank copy for Prod default (ACB only) with zero VA or 15-bank overclaiming", () => {
    const summary = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: [TINGEE_ACB_BIN, TINGEE_ACB_BIN, ` ${TINGEE_ACB_BIN} `],
    })

    expect(summary.isRealtimeEnabled).toBe(true)
    expect(summary.totalCount).toBe(1)
    expect(summary.realAccountCount).toBe(1)
    expect(summary.vaCount).toBe(0)
    expect(summary.hasRealAccount).toBe(true)
    expect(summary.hasVa).toBe(false)
    expect(summary.bankNames).toEqual(["ACB"])
    expect(summary.realAccountLabels).toEqual(["ACB"])
    expect(summary.vaLabels).toEqual([])
    expect(summary.personalOnlyBankNames).toEqual([])
    expect(summary.scopeShort).toBe("ACB")
    expect(summary.scopePhrase).toBe("ngân hàng ACB")
    expect(summary.breakdownText).toBe("ACB (liên kết tài khoản thực)")
    expect(summary.breakdownSummary).toBe("ACB liên kết tài khoản thực")
    expect(summary.personalOnlyNote).toBe("")
    expect(summary.infoTipLabel).toContain("ngân hàng ACB")
    expect(summary.infoTipLabel!.length).toBeGreaterThan(10)
    expect(summary.infoTipText).toContain("ACB (liên kết tài khoản thực)")
    expect(summary.infoTipText).toContain("47 ngân hàng NAPAS")
    expect(summary.infoTipText).toContain("Techcombank và VietinBank")
    expect(summary.infoTipText).toContain("Bảo Kim")

    // Zero VA mention, zero 15-bank overclaiming, zero disabled bank leakage
    const allCopy = [
      summary.scopeShort,
      summary.scopePhrase,
      summary.breakdownText,
      summary.breakdownSummary,
      summary.personalOnlyNote,
      summary.infoTipLabel ?? "",
      summary.infoTipText ?? "",
    ].join(" ")
    expect(allCopy).not.toContain("15 ngân hàng")
    expect(allCopy).not.toMatch(/tài khoản định danh|\bVA\b/)
    expect(allCopy).not.toMatch(/TPBank|PGBank|Co-opBank|VPBank|Vietcombank|MBBank|BIDV|ShinhanBank/)
    expect(allCopy).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("produces truthful 1-bank copy for a single personal-only VA bank (VPBank)", () => {
    const summary = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970432"], // VPBank
    })

    expect(summary.isRealtimeEnabled).toBe(true)
    expect(summary.totalCount).toBe(1)
    expect(summary.realAccountCount).toBe(0)
    expect(summary.vaCount).toBe(1)
    expect(summary.hasRealAccount).toBe(false)
    expect(summary.hasVa).toBe(true)
    expect(summary.scopeShort).toBe("VPBank (cá nhân)")
    expect(summary.scopePhrase).toBe("ngân hàng VPBank (cá nhân)")
    expect(summary.breakdownText).toBe(
      "VPBank (cá nhân) qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch"
    )
    expect(summary.personalOnlyBankNames).toEqual(["VPBank"])
    expect(summary.personalOnlyNote).toContain("VPBank")
    expect(summary.personalOnlyNote).not.toContain("Vietcombank")
    expect(summary.infoTipText).toContain("tài khoản định danh VA")
    expect(summary.infoTipText).not.toContain("liên kết tài khoản thực")
    expect(summary.infoTipText).not.toContain("ACB")
    expect(summary.infoTipText).not.toContain("15 ngân hàng")
    expect(summary.infoTipText).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("handles partial real-only, VA-only, and mixed rollouts with exact counts matching enabled linkable banks", () => {
    // Real-only partial (2 banks: ACB + TPBank)
    const realOnly = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: [TINGEE_ACB_BIN, "970423"],
    })
    expect(realOnly.totalCount).toBe(2)
    expect(realOnly.realAccountCount).toBe(2)
    expect(realOnly.vaCount).toBe(0)
    expect(realOnly.scopePhrase).toBe("2 ngân hàng")
    expect(realOnly.breakdownText).toBe("2 ngân hàng liên kết tài khoản thực (ACB, TPBank)")
    expect(realOnly.infoTipText).not.toMatch(/tài khoản định danh|\bVA\b/)
    expect(realOnly.infoTipText).not.toContain("15 ngân hàng")

    // VA-only partial (2 banks: BIDV + MBBank)
    const vaOnly = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970418", "970422"],
    })
    expect(vaOnly.totalCount).toBe(2)
    expect(vaOnly.realAccountCount).toBe(0)
    expect(vaOnly.vaCount).toBe(2)
    expect(vaOnly.scopePhrase).toBe("2 ngân hàng")
    expect(vaOnly.breakdownText).toBe(
      "2 ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch (BIDV, MBBank)"
    )
    expect(vaOnly.infoTipText).not.toContain("liên kết tài khoản thực")
    expect(vaOnly.infoTipText).not.toContain("ACB")

    // Mixed partial (3 banks: ACB + VPBank [personal] + BIDV)
    const mixed = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970418", "970432", TINGEE_ACB_BIN],
    })
    expect(mixed.totalCount).toBe(3)
    expect(mixed.realAccountCount).toBe(1)
    expect(mixed.vaCount).toBe(2)
    expect(mixed.scopeShort).toBe("3 ngân hàng")
    expect(mixed.scopePhrase).toBe("3 ngân hàng")
    expect(mixed.breakdownText).toBe(
      "1 ngân hàng liên kết tài khoản thực (ACB) và 2 ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch (VPBank (cá nhân), BIDV)"
    )
    expect(mixed.personalOnlyBankNames).toEqual(["VPBank"])
    expect(mixed.infoTipText).toContain("3 ngân hàng")
    expect(mixed.infoTipText).not.toContain("15 ngân hàng")
    expect(mixed.infoTipText).not.toContain("ShinhanBank")
    expect(mixed.infoTipText).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("handles full 15-bank rollout deriving every single bank name and (cá nhân) label from TINGEE_BANKS", () => {
    const full = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS,
    })

    expect(full.isRealtimeEnabled).toBe(true)
    expect(full.totalCount).toBe(15)
    expect(full.realAccountCount).toBe(4)
    expect(full.vaCount).toBe(11)
    expect(full.realAccountLabels).toEqual(["ACB", "TPBank", "PGBank", "Co-opBank"])
    expect(full.vaLabels).toEqual([
      "VPBank (cá nhân)",
      "OCB",
      "Vietcombank (cá nhân)",
      "BIDV",
      "MBBank",
      "Agribank",
      "Sacombank",
      "VIB",
      "MSB",
      "HDBank",
      "ShinhanBank",
    ])
    expect(full.personalOnlyBankNames).toEqual(["VPBank", "Vietcombank"])
    expect(full.scopeShort).toBe("15 ngân hàng")
    expect(full.scopePhrase).toBe("15 ngân hàng")
    expect(full.infoTipLabel).toBe("Danh sách 15 ngân hàng đối soát tự động dưới 60 giây và 47 ngân hàng NAPAS")
    expect(full.infoTipText).toContain("4 ngân hàng liên kết tài khoản thực (ACB, TPBank, PGBank, Co-opBank)")
    expect(full.infoTipText).toContain("11 ngân hàng qua tài khoản định danh VA chuyển thẳng về tài khoản chiến dịch")
    expect(full.infoTipText).toContain("VPBank (cá nhân)")
    expect(full.infoTipText).toContain("Vietcombank (cá nhân)")
    expect(full.infoTipText).toContain(
      "Riêng VPBank và Vietcombank hiện áp dụng đối soát tự động cho tài khoản cá nhân."
    )
    expect(full.infoTipText).toContain("Techcombank và VietinBank")
    expect(full.infoTipText).toContain("Bảo Kim")
    expect(full.infoTipText).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })
})
