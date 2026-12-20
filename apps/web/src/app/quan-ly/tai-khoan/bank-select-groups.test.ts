import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"
import { isTingeeLinkableBankBin, TINGEE_BANKS, type TingeeBankCapability } from "@/lib/tingee-banks"

import {
  BANK_SELECT_GROUP_LABELS,
  buildBankSelectInfoCopy,
  buildBankSelectModel,
  formatBankOptionLabel,
  formatVietnameseList,
  isPersonalAccountOnlyBank,
} from "./bank-select-groups"

const ALL_15_LINKABLE_BINS = TINGEE_BANKS.filter((bank) => isTingeeLinkableBankBin(bank.bankBin)).map(
  (bank) => bank.bankBin
)

const BANNED_JARGON = [
  "webhook",
  "Master Merchant",
  "sub-merchant",
  "BIN",
  "Virtual Account",
  "Zero-Custody",
  "1133",
  "NAPAS",
  "Tingee",
  "đối soát",
  "<60 giây",
  "dưới 60 giây",
]

describe("bank-select-groups (DOS/Give#880)", () => {
  it("keeps exact flat BANKS list and omits InfoTip copy in Safe Mode", () => {
    for (const config of [
      { configured: false, enabledBankBins: ALL_15_LINKABLE_BINS },
      { configured: false, enabledBankBins: [] },
      { configured: true, enabledBankBins: [] },
      { configured: true, enabledBankBins: ["970415", "970407", "BAOKIM", "999999"] },
    ]) {
      const model = buildBankSelectModel(config)
      expect(model.grouped).toBe(false)
      expect(model.groups).toEqual([])
      expect(model.personalOnlyBankNames).toEqual([])
      expect(model.hasRealAccountGroup).toBe(false)
      expect(model.hasVaGroup).toBe(false)
      expect(model.flatOptions).toHaveLength(BANKS.length)
      expect(model.flatOptions.map((o) => o.bin)).toEqual(BANKS.map((b) => b.bin))
      expect(model.flatOptions.map((o) => o.label)).toEqual(BANKS.map((b) => `${b.shortName} – ${b.name}`))
      expect(model.flatOptions.some((o) => o.label.includes("chỉ TK cá nhân"))).toBe(false)
      expect(buildBankSelectInfoCopy(model)).toBeNull()
    }
  })

  it("partitions BANKS cleanly in 1-bank pilot mode (ACB only) without rendering an empty VA optgroup", () => {
    const model = buildBankSelectModel({
      configured: true,
      enabledBankBins: [" 970416 ", "970416", "970415"], // duplicate ACB + non-linkable VietinBank
    })

    expect(model.grouped).toBe(true)
    expect(model.hasRealAccountGroup).toBe(true)
    expect(model.hasVaGroup).toBe(false)
    expect(model.personalOnlyBankNames).toEqual([])
    expect(model.groups.map((g) => g.key)).toEqual(["real_account", "statement_import"])
    expect(model.groups[0]?.label).toBe(BANK_SELECT_GROUP_LABELS.real_account)
    expect(model.groups[0]?.options.map((o) => o.bin)).toEqual(["970416"])
    expect(model.groups[1]?.label).toBe(BANK_SELECT_GROUP_LABELS.statement_import)
    expect(model.groups[1]?.options).toHaveLength(BANKS.length - 1)
    expect(model.groups[1]?.options.some((o) => o.bin === "970415")).toBe(true)

    // Exact partition invariant
    const allGroupedBins = model.groups.flatMap((g) => g.options.map((o) => o.bin))
    expect(allGroupedBins).toHaveLength(BANKS.length)
    expect(new Set(allGroupedBins)).toEqual(new Set(BANKS.map((b) => b.bin)))

    const infoCopy = buildBankSelectInfoCopy(model)
    expect(infoCopy).not.toBeNull()
    expect(infoCopy).toContain("báo giao dịch")
    expect(infoCopy).toContain("Give không giữ tiền")
    expect(infoCopy).toContain("sao kê ngân hàng")
    expect(infoCopy).not.toContain("số nhận riêng")
    expect(infoCopy).not.toContain("Vietcombank")
    for (const banned of BANNED_JARGON) {
      expect(infoCopy).not.toContain(banned)
    }
    expect(infoCopy).not.toMatch(/\bVA\b/)
  })

  it("partitions BANKS deterministically into 3 groups for the full 15-bank Production config with dynamic personal-only annotations", () => {
    expect(ALL_15_LINKABLE_BINS).toHaveLength(15)

    const model = buildBankSelectModel({
      configured: true,
      enabledBankBins: ALL_15_LINKABLE_BINS,
    })

    expect(model.grouped).toBe(true)
    expect(model.hasRealAccountGroup).toBe(true)
    expect(model.hasVaGroup).toBe(true)
    expect(model.groups.map((g) => g.key)).toEqual(["real_account", "va", "statement_import"])
    expect(model.groups.map((g) => g.label)).toEqual([
      "Hỗ trợ báo tiền tự động · kết nối trực tiếp",
      "Hỗ trợ báo tiền tự động · qua số nhận riêng",
      "Cập nhật qua sao kê · các ngân hàng khác",
    ])

    const [realGroup, vaGroup, statementGroup] = model.groups
    // 4 real-account banks
    expect(realGroup.options.map((o) => o.shortName)).toEqual(["ACB", "TPBank", "PGBank", "Co-opBank"])
    // 11 VA banks
    expect(vaGroup.options).toHaveLength(11)
    expect(new Set(vaGroup.options.map((o) => o.shortName))).toEqual(
      new Set([
        "Vietcombank",
        "BIDV",
        "Agribank",
        "MBBank",
        "VPBank",
        "Sacombank",
        "HDBank",
        "VIB",
        "MSB",
        "OCB",
        "ShinhanBank",
      ])
    )
    // Remaining NAPAS banks include Techcombank & VietinBank
    expect(statementGroup.options).toHaveLength(BANKS.length - 15)
    expect(statementGroup.options.some((o) => o.shortName === "Techcombank")).toBe(true)
    expect(statementGroup.options.some((o) => o.shortName === "VietinBank")).toBe(true)

    // Exact partition invariant: every bank in BANKS appears exactly once
    const allGroupedOptions = model.groups.flatMap((g) => g.options)
    expect(allGroupedOptions).toHaveLength(BANKS.length)
    expect(new Set(allGroupedOptions.map((o) => o.bin)).size).toBe(BANKS.length)
    expect(new Set(allGroupedOptions.map((o) => o.bin))).toEqual(new Set(BANKS.map((b) => b.bin)))

    // Dynamic personal-account-only annotation derived from TINGEE_BANKS.allowedAccountTypes
    const expectedPersonalOnlyBins = new Set(
      TINGEE_BANKS.filter((cap) => isTingeeLinkableBankBin(cap.bankBin) && isPersonalAccountOnlyBank(cap)).map(
        (cap) => cap.bankBin
      )
    )
    expect(expectedPersonalOnlyBins).toEqual(new Set(["970436", "970432"]))

    for (const option of allGroupedOptions) {
      const shouldAnnotate = expectedPersonalOnlyBins.has(option.bin)
      expect(option.personalAccountOnly).toBe(shouldAnnotate)
      expect(option.label.endsWith(" (chỉ TK cá nhân)")).toBe(shouldAnnotate)
    }

    expect(model.personalOnlyBankNames).toEqual(["Vietcombank", "VPBank"])

    const infoCopy = buildBankSelectInfoCopy(model)
    expect(infoCopy).not.toBeNull()
    expect(infoCopy).toContain("kết nối trực tiếp")
    expect(infoCopy).toContain("số nhận riêng")
    expect(infoCopy).toContain("Give không giữ tiền")
    expect(infoCopy).toContain("sao kê ngân hàng")
    expect(infoCopy).toContain("Vietcombank và VPBank")
    for (const banned of BANNED_JARGON) {
      expect(infoCopy).not.toContain(banned)
    }
    expect(infoCopy).not.toMatch(/\bVA\b/)
  })

  it("handles VA-only enabled configs cleanly without rendering an empty real-account optgroup", () => {
    const model = buildBankSelectModel({
      configured: true,
      enabledBankBins: ["970422", "970436"],
    })

    expect(model.grouped).toBe(true)
    expect(model.hasRealAccountGroup).toBe(false)
    expect(model.hasVaGroup).toBe(true)
    expect(model.groups.map((g) => g.key)).toEqual(["va", "statement_import"])
    expect(model.personalOnlyBankNames).toEqual(["Vietcombank"])

    const infoCopy = buildBankSelectInfoCopy(model)
    expect(infoCopy).toContain("số nhận riêng")
    expect(infoCopy).toContain("Riêng Vietcombank hiện chỉ hỗ trợ tài khoản cá nhân")
    expect(infoCopy).not.toContain("VPBank")
  })

  it("detects personal-account-only capabilities purely from allowedAccountTypes metadata", () => {
    const baseCap: TingeeBankCapability = {
      bankBin: "970499",
      code: "TEST",
      name: "TestBank",
      linkMode: "va",
      supportsDebitWebhook: false,
      enabledByDefault: false,
      notes: "test",
    }

    expect(isPersonalAccountOnlyBank(null)).toBe(false)
    expect(isPersonalAccountOnlyBank(undefined)).toBe(false)
    expect(isPersonalAccountOnlyBank(baseCap)).toBe(false)
    expect(isPersonalAccountOnlyBank({ ...baseCap, allowedAccountTypes: [] })).toBe(false)
    expect(isPersonalAccountOnlyBank({ ...baseCap, allowedAccountTypes: ["personal-account"] })).toBe(true)
    expect(
      isPersonalAccountOnlyBank({ ...baseCap, allowedAccountTypes: ["personal-account", "business-account"] })
    ).toBe(false)
    expect(isPersonalAccountOnlyBank({ ...baseCap, allowedAccountTypes: ["business-account"] })).toBe(false)
  })

  it("formats option labels and Vietnamese lists cleanly", () => {
    expect(formatBankOptionLabel(BANKS[0], false)).toBe(`${BANKS[0].shortName} – ${BANKS[0].name}`)
    expect(formatBankOptionLabel(BANKS[0], true)).toBe(`${BANKS[0].shortName} – ${BANKS[0].name} (chỉ TK cá nhân)`)
    expect(formatVietnameseList([])).toBe("")
    expect(formatVietnameseList(["Vietcombank"])).toBe("Vietcombank")
    expect(formatVietnameseList(["Vietcombank", "VPBank"])).toBe("Vietcombank và VPBank")
    expect(formatVietnameseList(["Vietcombank", "VPBank", "OCB"])).toBe("Vietcombank, VPBank và OCB")
  })
})
