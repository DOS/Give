import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  detectTextPiiKinds,
  formatPiiKindLabels,
  INVISIBLE_CHARS_RE,
  isLikelyVnIntlPhoneDigits,
  PII_KIND_LABELS,
  replaceBracketedVnMobiles,
  stripUnlabeledCurrencyAmounts,
} from "./pii-guard"

describe("shared browser-local Decree 13 PII guard (apps/web/src/lib/pii-guard.ts, DOS/Give#1260)", () => {
  it("flags phones, CCCD/CMND, bank accounts, and emails across formats", () => {
    expect(detectTextPiiKinds("Gọi 0912345678 hoặc (024) 3812 3456")).toEqual(["phone"])
    expect(detectTextPiiKinds("CCCD 001203045678 và 0012 0304 5678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("STK 1903 4567 8901 23.")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Email: hotro@give.vn")).toEqual(["email"])
    expect(formatPiiKindLabels(["phone", "cccd", "email"])).toBe(
      `${PII_KIND_LABELS.phone}, ${PII_KIND_LABELS.cccd}, ${PII_KIND_LABELS.email}`
    )
  })

  it("programmatically handles MB megabyte units including 100-200 MB ranges while still flagging MB Bank accounts", () => {
    // Megabyte units & ranges must NOT trigger bank_account false positives
    expect(detectTextPiiKinds("Gói 100MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("100\u00a0MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("File 0.5 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("File 2.5 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("File 2,5 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100-200 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100–200 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100 - 200 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Dung lượng 1.5-2.5 MB 150000000 VND")).toEqual([])
    expect(detectTextPiiKinds("Gói 100-200 MB: 150000000 đ")).toEqual([])

    // Explicit MB Bank, bare MB, ordinal/date + MB, and newline + MB MUST still be flagged
    expect(detectTextPiiKinds("MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("MB Bank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("TK MB 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK MB 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngân hàng MB 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Đợt 2 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Đợt 1-2 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngày 20/05 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngày 20-05 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("20-05 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("2026-05-20 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("2026–05–20 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("20.05.2026 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Đợt 1\nMB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Gói 100-200 MB Bank 1023456789 đ")).toEqual(["bank_account"])
  })

  it("exempts round multi-billion 84... VND amounts (>=6 trailing zeros) while still flagging realistic 84... phones including 4–5 trailing zeros", () => {
    // Helper checks
    expect(isLikelyVnIntlPhoneDigits("84912345678")).toBe(true)
    expect(isLikelyVnIntlPhoneDigits("842438123456")).toBe(true)
    expect(isLikelyVnIntlPhoneDigits("84912340000")).toBe(true)
    expect(isLikelyVnIntlPhoneDigits("84912300000")).toBe(true)
    expect(isLikelyVnIntlPhoneDigits("842438120000")).toBe(true)
    expect(isLikelyVnIntlPhoneDigits("84912000000")).toBe(false)
    expect(isLikelyVnIntlPhoneDigits("84900000000")).toBe(false)
    expect(isLikelyVnIntlPhoneDigits("84500000000")).toBe(false)
    expect(isLikelyVnIntlPhoneDigits("842000000000")).toBe(false)

    // Round multi-billion 84... VND amounts (multiples of 1,000,000 VND) with currency suffix are NOT phone PII
    expect(detectTextPiiKinds("Giải ngân 84900000000 đ cho chương trình")).toEqual([])
    expect(detectTextPiiKinds("Tổng chi 84500000000 VND")).toEqual([])
    expect(detectTextPiiKinds("Quỹ 84300000000 đồng")).toEqual([])
    expect(detectTextPiiKinds("Ngân sách 842000000000₫")).toEqual([])
    expect(detectTextPiiKinds("Ngân sách 842000000000 VND")).toEqual([])
    expect(detectTextPiiKinds("Tổng 84912000000 đ")).toEqual([])

    // Realistic 84... phone numbers (including 4–5 trailing zeros), +84 prefix, labeled SĐT, or bare 84... remain flagged
    expect(detectTextPiiKinds("84912345678 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("842438123456 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("84912340000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("84912300000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("842438120000 VND")).toEqual(["phone"])
    expect(detectTextPiiKinds("+84900000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("SĐT 84900000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("Liên hệ 84900000000")).toEqual(["phone"])
    expect(stripUnlabeledCurrencyAmounts("84912345678 đ")).toContain("84912345678")
    expect(stripUnlabeledCurrencyAmounts("84912340000 đ")).toContain("84912340000")
    expect(stripUnlabeledCurrencyAmounts("84900000000 đ").trim()).toBe("")
    expect(stripUnlabeledCurrencyAmounts("842000000000 VND").trim()).toBe("")
  })

  it("stays pure, isomorphic, zero-network, zero-DB, zero-AI, and free of Safari <16.4 lookbehind assertions", () => {
    const src = readFileSync(resolve(__dirname, "./pii-guard.ts"), "utf8")
    expect(src).toContain('from "@/lib/statement-checker/privacy-masker"')
    expect(src).not.toContain('from "react"')
    expect(src).not.toContain("fetch(")
    expect(src).not.toContain("@/lib/supabase")
    expect(src).not.toContain('from "ai"')
    expect(src).not.toContain("@ai-sdk/")
    expect(src).not.toContain("(?<=")
    expect(src).not.toContain("(?<!")
  })

  it("preserves emoji ZWJ sequences, strips digit-attached variation selectors, and handles bracketed mobile boundary cases without lookbehinds (DOS/Give#1635)", () => {
    // Emoji ZWJ sequences stay intact; stray ZWJ next to digits is stripped
    expect("👨‍👩‍👧 👩‍❤️‍👨 👨🏽‍💻".replace(INVISIBLE_CHARS_RE, "")).toBe("👨‍👩‍👧 👩‍❤️‍👨 👨🏽‍💻")
    expect("0912\u200d🌱345678".replace(INVISIBLE_CHARS_RE, "")).toBe("0912🌱345678")
    expect("🌱\u200d345678".replace(INVISIBLE_CHARS_RE, "")).toBe("🌱345678")
    // Keycap combining sequences stay intact; bare variation selector after a digit is stripped
    expect("0️⃣9️⃣".replace(INVISIBLE_CHARS_RE, "")).toBe("0️⃣9️⃣")
    expect("0\ufe0f9".replace(INVISIBLE_CHARS_RE, "")).toBe("09")
    expect("a\ufe0fb".replace(INVISIBLE_CHARS_RE, "")).toBe("a\ufe0fb")

    // Bracketed mobile edge cases preserve preceding chars and match original boundary rules
    expect(replaceBracketedVnMobiles("Gọi (+84) (0) 912 345 678", "[ẩn]")).toBe("Gọi [ẩn]")
    expect(replaceBracketedVnMobiles("Gọi (+84)(0) 912 345 678", "[ẩn]")).toBe("Gọi [ẩn]")
    expect(replaceBracketedVnMobiles("Gọi (+84) 912 345 678", "[ẩn]")).toBe("Gọi [ẩn]")
    expect(replaceBracketedVnMobiles("Gọi [0912] 345 678", "[ẩn]")).toBe("Gọi [ẩn]")
    expect(replaceBracketedVnMobiles("184(0) 912 345 678", "[ẩn]")).toBe("184[ẩn]")
    expect(replaceBracketedVnMobiles("184(912) 345 678", "[ẩn]")).toBe("184(912) 345 678")
    expect(replaceBracketedVnMobiles("84(912) 345 678", "[ẩn]")).toBe("[ẩn]")
    expect(replaceBracketedVnMobiles("1.84(912) 345 678", "[ẩn]")).toBe("1.84(912) 345 678")
    // Differential parity against original single-pass regex across overlapping `+84`/`84` and whitespace replacer
    expect(replaceBracketedVnMobiles("1+84(912)345678", "[ẩn]")).toBe("1+[ẩn]")
    expect(replaceBracketedVnMobiles("1+84(0)912345678", "[ẩn]")).toBe("1+[ẩn]")
    expect(replaceBracketedVnMobiles("84(+84) 912 345 678 (912) 345 678", " ")).toBe("84  (912) 345 678")
    expect(replaceBracketedVnMobiles("84(0912) 345 678", "[ẩn]")).toBe("[ẩn]")
    expect(replaceBracketedVnMobiles("84[0912] 345 678", "[ẩn]")).toBe("[ẩn]")
    expect(replaceBracketedVnMobiles("84 (0912) 345 678 (0) 987 654 321", "[ẩn]")).toBe("[ẩn] [ẩn]")
    // Overlap-safe grouped CCCD & glued `+84` landline retries when a rejected span precedes a real PII token
    expect(detectTextPiiKinds("20260912 0012 0304 5678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("HD0123 0012 0304 5678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("Zalo+84 24 3825 1234")).toEqual(["phone"])

    // INVISIBLE_CHARS_RE.exec override matches .replace semantics and resets lastIndex (DOS/Give#1647)
    INVISIBLE_CHARS_RE.lastIndex = 0
    expect(INVISIBLE_CHARS_RE.exec("👨‍👩‍👧")).toBeNull()
    expect(INVISIBLE_CHARS_RE.exec("0️⃣9️⃣")).toBeNull()
    expect(INVISIBLE_CHARS_RE.exec("0912\u200d🌱345678")?.[0]).toBe("\u200d")
    expect(INVISIBLE_CHARS_RE.exec("0912\u200d🌱345678")).toBeNull()
    expect(INVISIBLE_CHARS_RE.lastIndex).toBe(0)
    expect(INVISIBLE_CHARS_RE.exec("0\ufe0f9")?.[0]).toBe("\ufe0f")
    INVISIBLE_CHARS_RE.lastIndex = 0

    // Sticky CURRENCY_SUFFIX_RE keeps exact 16-char slice parity without allocating slices (DOS/Give#1647)
    expect(stripUnlabeledCurrencyAmounts(`150000000${" ".repeat(15)}đ`).trim()).toBe("")
    expect(stripUnlabeledCurrencyAmounts(`150000000${" ".repeat(16)}đ`)).toContain("150000000")
    expect(stripUnlabeledCurrencyAmounts(`150000000${" ".repeat(12)}đồng`).trim()).toBe("")
    expect(stripUnlabeledCurrencyAmounts(`150000000${" ".repeat(13)}đồng`)).toContain("150000000")
    expect(detectTextPiiKinds("Gọi+84 24 3825 1234")).toEqual(["phone"])
    expect(detectTextPiiKinds("LH+84 28 3823 4567")).toEqual(["phone"])
  })

  it("stays linear-time (no quadratic backtracking) on 50,000-char stress inputs (DOS/Give#1260)", () => {
    const start = performance.now()
    expect(detectTextPiiKinds("a".repeat(50_000))).toEqual([])
    expect(detectTextPiiKinds(`GV-DEMO-${"A1".repeat(25_000)}`)).toEqual([])
    expect(detectTextPiiKinds(`a@${"a.".repeat(10_000)}!`)).toEqual([])
    expect(detectTextPiiKinds(`${"a".repeat(25_000)} hotro@give.vn`)).toEqual(["email"])
    expect(performance.now() - start).toBeLessThan(1_000)
  })

  it("detects phones split by emojis with typographic dashes without flagging dates or amounts (DOS/Give#1482)", () => {
    for (const dash of ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212"]) {
      const text = `Gọi 0912${dash}🌱${dash}345${dash}678 nhé`
      expect(detectTextPiiKinds(text), text).toEqual(["phone"])
    }
    expect(detectTextPiiKinds("0912\u2013🌱\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("0912 \u2013 🌱 345 678")).toEqual(["phone"])

    expect(detectTextPiiKinds("08.03.2026 \u2013 🌸 \u2013 20.10.2026")).toEqual([])
    expect(detectTextPiiKinds("08.03.2026\u201320.10.2026 🌸 2026")).toEqual([])
    expect(detectTextPiiKinds("Đợt 1 🌱 2: 50.000.000\u2013100.000.000 đ")).toEqual([])
    expect(detectTextPiiKinds("2025\u20132026 🌸 100 phần quà")).toEqual([])
    for (const text of [
      "Tết 2026 🌸 100 phần quà (01.01\u201315.01.2026)",
      "Khối 6 🌱 7 quyên góp 01.03\u201308.03.2026",
      "Trung thu 2026 🏮 200 suất quà, nhận từ 01.08\u201315.08.2026",
      "Tết 01\u201315 🌸 2026\u20132027",
    ]) {
      expect(detectTextPiiKinds(text), text).toEqual([])
    }
  })

  it("still detects emoji-split accounts and CCCDs followed by a typographic dash (DOS/Give#1482)", () => {
    expect(detectTextPiiKinds("19034567🌱890123\u20132")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("001200🌱005678\u20131")).toEqual(["cccd"])
    expect(detectTextPiiKinds("Số 19034567🌱890123\u20132024 VCB")).toEqual(["bank_account"])
  })

  it("scans the rest of an emoji-split number run that also holds a year range (DOS/Give#1491, DOS/Give#1502)", () => {
    expect(detectTextPiiKinds("2025\u20132026 🌱 0912\u2013🌱\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("0912\u2013🌱\u2013345\u2013678 🌱 2025\u20132026")).toEqual(["phone"])
    expect(detectTextPiiKinds("2024\u20132025 🌱 0912\u2013🌱\u2013345\u2013678 🌱 2025\u20132026")).toEqual(["phone"])
    expect(detectTextPiiKinds("2025\u20132026 🌱 0912\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("2025\u20132026 🌱 0912\u2014345\u2014678")).toEqual(["phone"])
    expect(detectTextPiiKinds("0912\u2013345\u2013678 🌱 2025\u20132026")).toEqual(["phone"])
    expect(detectTextPiiKinds("2025\u20132026 🌱 0012\u20130304\u20135678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("2025\u20132026 🌱 0012\u20132000\u20131995")).toEqual(["cccd"])
    for (const text of [
      "2025\u20132026 🌱 100\u2013200 suất",
      "Khóa 15 🌱 2025\u20132026 🌱 100\u2013150\u2013200 suất",
      "2024\u20132025 🌸 2025\u20132026",
      "Ngày 05\u201309 🌸 2025\u20132026 🌸 350\u2013500 suất",
      "05\u201309🌸2025\u20132026🌸350\u2013500",
      "2025\u20132026 🌱 05\u201309\u20132026\u201330\u201309\u20132026",
      "2025\u20132026 🌱 08\u201303\u20132026",
      "Quỹ 2026 🌱 150000000 đồng",
    ]) {
      expect(detectTextPiiKinds(text), text).toEqual([])
    }
  })

  it("detects plain typographic-dash phones, CCCDs, and labeled accounts with no emoji anywhere while preserving date-range, year-range, and currency exemptions (DOS/Give#1513)", () => {
    for (const dash of ["\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212"]) {
      const phone = `Liên hệ 0912${dash}345${dash}678`
      expect(detectTextPiiKinds(phone), phone).toEqual(["phone"])
      const cccd = `CCCD 0012${dash}0304${dash}5678`
      expect(detectTextPiiKinds(cccd), cccd).toEqual(["cccd"])
      const mbDate = `2026${dash}05${dash}20 MB 1023456789 đ`
      expect(detectTextPiiKinds(mbDate), mbDate).toEqual(["bank_account"])
    }
    expect(detectTextPiiKinds("Gọi +84\u2013912\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("Gọi +84\u2013912345678 đ")).toContain("phone")
    expect(detectTextPiiKinds("Gọi (0912) 345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("Gọi 024\u20133812\u20133456")).toEqual(["phone"])
    expect(detectTextPiiKinds("0012\u20130304\u20135678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("STK 1903\u20134567\u20138901\u201323")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK 2025\u20132026")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Cảm ơn 🌸 Liên hệ 0912\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("Đợt 1 🌱 2: Liên hệ 0912\u2013345\u2013678")).toEqual(["phone"])
    expect(detectTextPiiKinds("2025\u20132026: Liên hệ 0912\u2013345\u2013678")).toEqual(["phone"])

    // PII bypass guards: international/digit-group prefixes, bank/contact labels, plain ASCII, and non-chronological ranges stay flagged
    expect(detectTextPiiKinds("+84 9\u201312.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("+84 9-12.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("84 9-12.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("091 2\u20133.4.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("Liên hệ 091 23 4\u20135.6.78")).toEqual(["phone"])
    expect(detectTextPiiKinds("024 3-8.09.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("0012 03\u20134.5.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("0012 3.4\u20135.6.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("SĐT 09\u201312.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("Hotline: 09\u201312.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("Zalo: 09\u201312.03.2026")).toEqual(["phone"])
    expect(detectTextPiiKinds("VCB: 01.01\u201315.01.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("số tài khoản ngân hàng Vietcombank: 01.01\u201315.01.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("số tài khoản ngân hàng Techcombank: 01.2025\u201312.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("MB Bank 01.2025\u201312.2026")).toEqual(["cccd"])
    expect(detectTextPiiKinds("09\u201305.11.1990")).toEqual(["phone"])
    expect(detectTextPiiKinds("09-05.11.1990")).toEqual(["phone"])
    expect(detectTextPiiKinds("09-12.03.2026")).toEqual(["phone"])

    for (const benign of [
      "Năm học 2025\u20132026",
      "Sao kê tài khoản 2025\u20132026",
      "Sao kê TK 2025\u20132026",
      "Sao kê tài khoản 01.01\u201331.01.2026",
      "Từ 05.12\u201305.01.2027",
      "Thời gian 08.03.2026\u201320.10.2026",
      "Thời gian 08.03.2026\u201320.10.2026.",
      "Thời gian 08.03.2026\u201420.10.2026",
      "Từ 05\u201309\u20132026\u201330\u201309\u20132026",
      "Tết 2026: 100 phần quà (01.01\u201315.01.2026)",
      "Quyên góp 01.01\u201315.01.2026.",
      "Quyên góp 01.03\u201308.03.2026",
      "Từ 01-03\u201308-03-2026",
      "05.03\u201308.03.26",
      "03.05\u201308.05 20 suất",
      "Ngày 09\u201320.10.2026 trao quà",
      "Ngày 09\u201320.10.2026.",
      "Ngày 09\u201320-10-2026",
      "Giai đoạn 01.2025\u201312.2026",
      "Giai đoạn 01.2025\u201312.2026.",
      "Mục tiêu 50.000.000\u2013100.000.000 đ",
      "150000000 đ\u2013200000000 đ",
      "150000000 VND\u2013200000000 VND",
      "Quỹ\u2013150000000 đ",
      "Gói 100\u2013200 MB 150000000 đ",
      "Ngân sách 84900000000 đ (2025\u20132026)",
      "Giờ làm việc 08:00\u201317:30",
    ]) {
      expect(detectTextPiiKinds(benign), benign).toEqual([])
    }
  })

  it("stays linear-time on long digit, dash, variation-selector, and emoji runs (DOS/Give#1482, DOS/Give#1635)", () => {
    const start = performance.now()
    detectTextPiiKinds(`1${"\u2013".repeat(50_000)}`)
    detectTextPiiKinds(`${"1\u2013".repeat(25_000)}x`)
    detectTextPiiKinds("1🌱\u2013".repeat(15_000))
    detectTextPiiKinds(`${"1".repeat(50_000)}🌱`)
    detectTextPiiKinds(`${"9".repeat(50_000)}x`)
    detectTextPiiKinds("1".repeat(50_000))
    detectTextPiiKinds(`${"\ufe0f".repeat(50_000)}\u20e3`)
    expect(performance.now() - start).toBeLessThan(1_500)
  })
})
