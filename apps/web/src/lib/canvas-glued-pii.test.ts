import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

import {
  containsGluedPhoneOrAccount,
  containsGluedTwoGroupAccount,
  stripGluedTwoGroupAccounts,
} from "./canvas-glued-pii"

describe("canvas-glued-pii (Give v127A, DOS/Give#1676)", () => {
  it("contains zero Safari < 16.4 lookbehinds, zero U+2014 em-dashes, and zero server/network/storage imports", () => {
    const source = readFileSync(resolve(__dirname, "./canvas-glued-pii.ts"), "utf8")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:server-only|react|next|node:|@supabase|ai)/)
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage|document\.cookie)\b/)
  })

  it("catches two-group letter-glued bank accounts including asymmetric splits, emoji separators, combining marks, and unicode dashes", () => {
    for (const sample of [
      "VCB19034567 890123",
      "VCB190345 678901",
      "VCB19 0345678",
      "MB01 23456789",
      "VCB19034567 89",
      "VCB19034567📞890123",
      "VCB19034567 890.000đ",
      "VCB190345 678.901đ",
      "TCB19034567-890123",
      "TCB19034567\u2013890123",
      "BIDV31410 00123",
      "MB012345 6789",
      "ACB1234 56789",
      "VCB19034567/890123",
      "Quỹ190345 678901",
      "VCB19034567 890123đ",
      "VCB190 3456 7890123",
      "VCB190 3456 789012345",
      "VCB1903 45678 901234567",
      "VCB19 345.678.901",
      "VCB19 345678901",
      "VCB1903456789 0123",
      "Tết2026 - 100000",
      "Tết2026 - 123456 VCB",
    ]) {
      expect(containsGluedTwoGroupAccount(sample), sample).toBe(true)
      expect(containsGluedPhoneOrAccount(sample), sample).toBe(true)
    }

    expect(containsGluedTwoGroupAccount("Tết2026 25/12/2026 - 20/12/2026")).toBe(true)
    expect(stripGluedTwoGroupAccounts("Tết2026 25/12/2026 - 20/12/2026")).toBe("Tết ")
    expect(containsGluedTwoGroupAccount("Tết2026 20/12/2026 25h30")).toBe(true)
    expect(containsGluedTwoGroupAccount("Tết2026 20/12/2026 18h99")).toBe(true)

    expect(stripGluedTwoGroupAccounts("Ủng hộ trẻ em VCB19034567 890123")).toBe("Ủng hộ trẻ em VCB ")
    expect(stripGluedTwoGroupAccounts("Ủng hộ VCB190345 678901 2345")).toBe("Ủng hộ VCB ")
    expect(stripGluedTwoGroupAccounts("VCB19034567 8901 234567")).toBe("VCB ")
    expect(stripGluedTwoGroupAccounts("VCB190 3456 7890123")).toBe("VCB ")
    expect(stripGluedTwoGroupAccounts("VCB1903 45678 901234567")).toBe("VCB ")
    expect(stripGluedTwoGroupAccounts("VCB1903456789 0123")).toBe("VCB ")
    expect(stripGluedTwoGroupAccounts("Học bổng K65 50.000.000 đ")).toBe("Học bổng K65 50.000.000 đ")
    expect(stripGluedTwoGroupAccounts("Học bổng K65 2025-2026")).toBe("Học bổng K65 2025-2026")
    // Mixed legitimate dotted VND amount + phone preserves the amount while phone detection stays true
    expect(stripGluedTwoGroupAccounts("Tết2026 50.000.000đ 0912345678")).toBe("Tết2026 50.000.000đ 0912345678")
    expect(stripGluedTwoGroupAccounts("Covid19 50.000.000đ 0912345678")).toBe("Covid19 50.000.000đ 0912345678")
    expect(containsGluedPhoneOrAccount("Tết2026 50.000.000đ 0912345678")).toBe(true)
    expect(containsGluedPhoneOrAccount("Covid19 50.000.000đ 0912345678")).toBe(true)

    for (const safe of [
      "K65 2025-2026",
      "T01 2025-2026",
      "A2025-2026",
      "Năm 2026 - 100.000.000",
      "Gói 1.050.000 - 2.000.000đ",
      "Tết2026 - 50000 suất quà",
      "Tết2026 - 50.000 suất quà",
      "Tết2026 - 50.000 học sinh",
      "Tết2026 - 100000 suất quà",
      "Tết2026 - 100.000 suất quà",
      "Tết2026 150000 cây xanh",
      "Tết2026 50.000.000đ",
      "Tết2026 - 50.000.000đ",
      "Tết2026 100.000.000 - 200.000.000đ",
      "Tết2026 500.000.000 - 1.000.000.000đ",
      "Học bổng K65 2025-2026 50.000.000đ",
      "Học bổng K65 2025-2026 - 50.000.000đ",
      "Học bổng K65 2025-2026 500 suất",
      "Lớp10 2025-2026 500 suất",
      "K65 09/2026 500 suất",
      "Học bổng K65 100000000đ",
      "Covid19 500000000đ",
      "Tết2026 - 500000000đ",
      "HK2025-2026 50.000.000đ",
      "K65-2025-2026 50.000.000đ",
      "T12/2026 10.000 suất",
      "T12/2026 - 50.000 suất quà",
      "Quỹ T12/2026 50.000.000đ",
      "Quỹ T12/2026 - 50.000.000đ",
      "Tết2026 20/12/2026 - 25/12/2026",
      "Tết2026 20/12/2026 50.000.000đ",
      "Covid19 50.000.000đ",
      "Covid19 50.000.000 - 100.000.000đ",
      "Covid19 50 000 000 đ",
      "K65 1.000.000 - 2.000.000đ",
      "K65 50.000.000",
      "Tết2026 20/12/2026",
      "Tết2026 20/12/2026 18h30",
      "Tết2026 20/12/2026 18:30",
      "Tết2026 20/12/2026 18 giờ",
      "Covid19 20/12/2026",
      "Quỹ2026 50.000.000 đ",
      "Mục tiêu VND500.000.000",
      "VND500.000.000 - 900.000.000đ",
      "VND500.000.000 - 1.000.000.000đ",
      "VND500000 - 1000000",
      "K65 5000000đ",
      "Covid19 5000000đ",
      "Quỹ2026 500000đ",
    ]) {
      expect(containsGluedTwoGroupAccount(safe), safe).toBe(false)
      expect(stripGluedTwoGroupAccounts(safe), safe).toBe(safe)
    }
  })

  it("skips mid-amount phone matches in dotted VND ranges and allows dotted VND after complete amounts or 20XX -", () => {
    for (const safe of [
      "Gói 1.050.000 - 2.000.000đ",
      "Gói 1.050.000 - 2.000.000",
      "Gói 1.050.000đ - 2.000.000đ",
      "Mức 100.000.000 - 200.000.000",
      "Mức 1.000.000 - 2.000.000 - 3.000.000",
      "Năm 2026 - 100.000.000",
      "2025 - 1.050.000",
      "2026 - 100.000.000 - 200.000.000",
      "2026 - 100.000.000 - 200.000.000đ",
      "2026 100.000.000 - 200.000.000đ",
      "Năm 2026 1.050.000 - 2.000.000đ",
      "Tết2026 - 50000 suất quà",
      "Tết2026 - 50.000 suất quà",
      "Tết2026 - 50.000 học sinh",
      "Tết2026 - 100000 suất quà",
      "Tết2026 - 100.000 suất quà",
      "Tết2026 50.000.000đ",
      "Tết2026 - 50.000.000đ",
      "Tết2026 100.000.000 - 200.000.000đ",
      "Tết2026 500.000.000 - 1.000.000.000đ",
      "Học bổng K65 2025-2026 50.000.000đ",
      "Học bổng K65 2025-2026 - 50.000.000đ",
      "Học bổng K65 2025-2026 500 suất",
      "Lớp10 2025-2026 500 suất",
      "K65 09/2026 500 suất",
      "Học bổng K65 100000000đ",
      "Covid19 500000000đ",
      "Tết2026 - 500000000đ",
      "HK2025-2026 50.000.000đ",
      "K65-2025-2026 50.000.000đ",
      "T12/2026 10.000 suất",
      "T12/2026 - 50.000 suất quà",
      "Quỹ T12/2026 50.000.000đ",
      "Quỹ T12/2026 - 50.000.000đ",
      "Tết2026 20/12/2026 - 25/12/2026",
      "Tết2026 20/12/2026 50.000.000đ",
      "Covid19 50.000.000đ",
      "Covid19 50.000.000 - 100.000.000đ",
      "Covid19 50 000 000 đ",
      "K65 1.000.000 - 2.000.000đ",
      "K65 50.000.000",
      "Tết2026 20/12/2026",
      "Tết2026 20/12/2026 18h30",
      "Tết2026 20/12/2026 18:30",
      "Tết2026 20/12/2026 18 giờ",
      "Covid19 20/12/2026",
      "Quỹ2026 50.000.000 đ",
      "Mục tiêu VND500.000.000",
      "VND500.000.000 - 900.000.000đ",
      "VND500.000.000 - 1.000.000.000đ",
      "VND500000 - 1000000",
      "CLB K65 2025-2026",
      "Nhóm T01 01/05/2026",
      "Xây cầu 150.000.000 đ",
      "Xây cầu 150 000 000 đ",
      "Trung thu 09/2026 - 1000 suất quà",
    ]) {
      expect(containsGluedPhoneOrAccount(safe), safe).toBe(false)
    }
  })

  it("keeps disguised phones, BIN prefixes like 1903 - 456.789.012, and mixed-separator accounts flagged", () => {
    for (const unsafe of [
      "Lan0912345678",
      "VCB19034567890123",
      "Lan0912 345 678",
      "Lan0912 345.678",
      "Lan0912–345–678",
      "VCB1903 456.789.012",
      "VCB1903 456.789.012đ",
      "VCB19 345.678.901",
      "VCB19 345678901",
      "VND1903 456.789.012",
      "VCB1903.456.789.012",
      "VCB190 3456 7890123",
      "1903 - 456.789.012",
      "TCB 1903 - 456.789.012",
      "1903 2026 - 456.789.012",
      "1903 2026 100.000.000 - 200.000.000đ",
      "1903 100.000.000 - 200.000.000",
      "1903 100.000.000 - 200.000.000đ",
      "VCB 1903 100.000.000 - 200.000.000đ",
      "2026 100.000.000 - 200.000.000",
      "Tết2026 - 100000",
      "Tết2026 - 50.000",
      "Tết2026 - 10.000.000 suất quà",
      "Tết2026 50.000.000",
      "Covid19 50 000 000",
      "Tết2026 - 1234567 suất quà",
      "1.0912345678",
      "VCB 1.050.000 - 2.000.000 0912345678",
      "1.050.000 - 0912345678",
      "2026 - 0912345678",
      "0912-01/05/2026",
      "1903 2025-2026",
      "1903 05/2026 1234",
      "Lan09/2026 1000",
      "Tết2026 20/12/2026 0901234567",
      "Tel+84912345678",
    ]) {
      expect(containsGluedPhoneOrAccount(unsafe), unsafe).toBe(true)
    }
  })
})
