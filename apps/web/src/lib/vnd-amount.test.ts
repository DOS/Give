import { describe, expect, it } from "vitest"

import { donationSchema, MAX_DONATION } from "./contributions"
import { parseVnd } from "./format"
import { PLAN_MAX_AMOUNT, PLAN_MIN_AMOUNT, planSignupSchema } from "./plans"
import {
  applyVndInputChange,
  applyVndSeparatorKey,
  caretIndexForDigitCount,
  formatVndDigits,
  formatVndPresetLabel,
  getValidVndPresets,
  matchVndPreset,
  MAX_VND_AMOUNT,
  MAX_VND_DIGITS,
  parseVndDigits,
  sanitizeVndDigits,
  VND_AMOUNT_PRESETS,
} from "./vnd-amount"

describe("VND_AMOUNT_PRESETS and schema alignment (DOS/Give#357)", () => {
  it("matches the platform 13-digit ceiling used by donations and monthly plans", () => {
    expect(MAX_VND_DIGITS).toBe(13)
    expect(MAX_VND_AMOUNT).toBe(MAX_DONATION)
    expect(MAX_VND_AMOUNT).toBe(PLAN_MAX_AMOUNT)
  })

  it("exposes strictly valid positive integer presets accepted by both donationSchema and planSignupSchema", () => {
    expect(VND_AMOUNT_PRESETS).toEqual([50_000, 100_000, 200_000, 500_000, 1_000_000])

    for (const preset of VND_AMOUNT_PRESETS) {
      expect(Number.isSafeInteger(preset)).toBe(true)
      expect(preset).toBeGreaterThanOrEqual(PLAN_MIN_AMOUNT)
      expect(preset).toBeLessThanOrEqual(MAX_DONATION)

      const raw = String(preset)
      const formatted = formatVndDigits(raw)
      expect(parseVnd(raw)).toBe(preset)
      expect(parseVnd(formatted)).toBe(preset)

      const donationRaw = donationSchema.safeParse({
        amount: raw,
        anonymous: "on",
        public_name: "",
        message: "",
      })
      expect(donationRaw.success).toBe(true)
      if (donationRaw.success) expect(donationRaw.data.amount).toBe(preset)

      const donationFormatted = donationSchema.safeParse({
        amount: formatted,
        anonymous: "on",
        public_name: "",
        message: "",
      })
      expect(donationFormatted.success).toBe(true)
      if (donationFormatted.success) expect(donationFormatted.data.amount).toBe(preset)

      const monthlyRaw = planSignupSchema.safeParse({
        amount: raw,
        day_of_month: "15",
        anonymous: "on",
        public_name: "",
        message: "",
        consent: "on",
      })
      expect(monthlyRaw.success).toBe(true)
      if (monthlyRaw.success) expect(monthlyRaw.data.amount).toBe(preset)
    }
  })

  it("formats deterministic Vietnamese preset chip labels with non-breaking space before ₫", () => {
    expect(VND_AMOUNT_PRESETS.map(formatVndPresetLabel)).toEqual([
      "50.000\u00a0₫",
      "100.000\u00a0₫",
      "200.000\u00a0₫",
      "500.000\u00a0₫",
      "1.000.000\u00a0₫",
    ])
    expect(formatVndPresetLabel(0)).toBe("")
    expect(formatVndPresetLabel(-50_000)).toBe("")
    expect(formatVndPresetLabel(12.5)).toBe("")
    expect(formatVndPresetLabel(Number.NaN)).toBe("")
    expect(formatVndPresetLabel(MAX_VND_AMOUNT + 1)).toBe("")
  })
})

describe("sanitizeVndDigits and formatVndDigits", () => {
  it.each([
    ["", "", ""],
    ["0", "", ""],
    ["0000", "", ""],
    ["0050000", "50000", "50.000"],
    ["200000", "200000", "200.000"],
    ["200.000", "200000", "200.000"],
    ["200,000", "200000", "200.000"],
    [" 200 000 ", "200000", "200.000"],
    ["1.000.000₫", "1000000", "1.000.000"],
    ["1,000,000 ₫", "1000000", "1.000.000"],
    ["500.000 đ", "500000", "500.000"],
    ["250.000 VND", "250000", "250.000"],
    ["00.100.000 ₫", "100000", "100.000"],
    ["abc₫đ ", "", ""],
    ["9999999999999", "9999999999999", "9.999.999.999.999"],
  ])("normalizes %j -> raw %j / display %j", (input, expectedRaw, expectedDisplay) => {
    expect(sanitizeVndDigits(input)).toBe(expectedRaw)
    expect(formatVndDigits(input)).toBe(expectedDisplay)
  })

  it("never silently truncates oversized pastes (e.g. a 16-digit bank account) into a valid 13-digit amount", () => {
    const bankAccount = "1903456789012345"
    expect(sanitizeVndDigits(bankAccount)).toBe(bankAccount)
    expect(formatVndDigits(bankAccount)).toBe("1.903.456.789.012.345")
    expect(parseVndDigits(sanitizeVndDigits(bankAccount))).toBeNull()

    // Giant paste is bounded for safety while remaining strictly invalid (> 13 digits).
    const huge = "9".repeat(500)
    const sanitizedHuge = sanitizeVndDigits(huge)
    expect(sanitizedHuge.length).toBeGreaterThan(MAX_VND_DIGITS)
    expect(sanitizedHuge.length).toBeLessThanOrEqual(18)
    expect(parseVndDigits(sanitizedHuge)).toBeNull()
  })

  it("strips leading zeros before retaining digits so zero-padded valid amounts are not lost", () => {
    expect(sanitizeVndDigits("0".repeat(30) + "200000")).toBe("200000")
    expect(formatVndDigits("0".repeat(30) + "200000")).toBe("200.000")
  })
})

describe("parseVndDigits, getValidVndPresets, and matchVndPreset", () => {
  it("enforces exact positive safe integers and min/max boundaries", () => {
    expect(parseVndDigits("1")).toBe(1)
    expect(parseVndDigits("10000", { min: PLAN_MIN_AMOUNT })).toBe(10_000)
    expect(parseVndDigits("9999", { min: PLAN_MIN_AMOUNT })).toBeNull()
    expect(parseVndDigits("9999999999999")).toBe(MAX_VND_AMOUNT)
    expect(parseVndDigits("10000000000000")).toBeNull()
    expect(parseVndDigits("")).toBeNull()
    expect(parseVndDigits("0")).toBeNull()
    expect(parseVndDigits("050000")).toBeNull()
    expect(parseVndDigits("200.000")).toBeNull()
    expect(parseVndDigits("-50000")).toBeNull()
    expect(parseVndDigits("1e6")).toBeNull()
    expect(parseVndDigits("100000", { min: 200_000, max: 100_000 })).toBeNull()
    expect(parseVndDigits("100000", { min: Number.NaN })).toBeNull()
  })

  it("filters presets strictly within min/max bounds", () => {
    expect(getValidVndPresets({ min: PLAN_MIN_AMOUNT, max: PLAN_MAX_AMOUNT })).toEqual([
      50_000, 100_000, 200_000, 500_000, 1_000_000,
    ])
    expect(getValidVndPresets({ min: 200_000, max: 500_000 })).toEqual([200_000, 500_000])
    expect(getValidVndPresets({ min: 2_000_000 })).toEqual([])
    expect(getValidVndPresets({ min: 100, max: 50 })).toEqual([])
    expect(getValidVndPresets({ presets: [0, -10, 10.5, 50_000, MAX_VND_AMOUNT + 1] })).toEqual([50_000])
  })

  it("matches active presets only for exact integer matches within bounds", () => {
    expect(matchVndPreset("200000")).toBe(200_000)
    expect(matchVndPreset("250000")).toBeNull()
    expect(matchVndPreset("")).toBeNull()
    expect(matchVndPreset("50000", VND_AMOUNT_PRESETS, { min: 100_000 })).toBeNull()
    expect(matchVndPreset("100000", VND_AMOUNT_PRESETS, { min: 100_000 })).toBe(100_000)
  })
})

describe("caret preservation and separator deletion", () => {
  it("maps digit offsets onto formatted caret positions", () => {
    expect(caretIndexForDigitCount("200.000", 0)).toBe(0)
    expect(caretIndexForDigitCount("200.000", 1)).toBe(1)
    expect(caretIndexForDigitCount("200.000", 3)).toBe(3)
    expect(caretIndexForDigitCount("200.000", 4)).toBe(5)
    expect(caretIndexForDigitCount("200.000", 6)).toBe(7)
    expect(caretIndexForDigitCount("200.000", 99)).toBe(7)
    expect(caretIndexForDigitCount("", 2)).toBe(0)
  })

  it("preserves caret when typing at the end or middle of a formatted amount", () => {
    // Typing 4th digit "200" -> "2000" -> "2.000|"
    expect(applyVndInputChange("200", "2000", 4)).toEqual({
      rawDigits: "2000",
      formatted: "2.000",
      caret: 5,
    })

    // Inserting "5" inside "20|0.000" -> "2050.000" -> "2.05|0.000"
    expect(applyVndInputChange("200.000", "2050.000", 3)).toEqual({
      rawDigits: "2050000",
      formatted: "2.050.000",
      caret: 4,
    })

    // Typing a leading zero before "50.000" -> "|50.000" (does not jump to end)
    expect(applyVndInputChange("50.000", "050.000", 1)).toEqual({
      rawDigits: "50000",
      formatted: "50.000",
      caret: 0,
    })

    // Typing an ignored letter in the middle "50|a.000" keeps caret at "50|.000"
    expect(applyVndInputChange("50.000", "50a.000", 3)).toEqual({
      rawDigits: "50000",
      formatted: "50.000",
      caret: 2,
    })
  })

  it("handles pasting formatted currency strings cleanly", () => {
    expect(applyVndInputChange("", " 1,000,000 ₫ ", 13)).toEqual({
      rawDigits: "1000000",
      formatted: "1.000.000",
      caret: 9,
    })

    expect(applyVndInputChange("", "00200.000đ", 10)).toEqual({
      rawDigits: "200000",
      formatted: "200.000",
      caret: 7,
    })
  })

  it("deletes the digit before a separator on mobile-keyboard Backspace over a dot", () => {
    // User had "200.|000" (caret 4), mobile Backspace removed "." -> "200000" (caret 3)
    expect(applyVndInputChange("200.000", "200000", 3)).toEqual({
      rawDigits: "20000",
      formatted: "20.000",
      caret: 2,
    })
  })

  it("handles desktop Backspace and Delete adjacent to thousand separators", () => {
    // "200.|000" + Backspace -> "20|.000"
    expect(applyVndSeparatorKey("200.000", "Backspace", 4, 4)).toEqual({
      rawDigits: "20000",
      formatted: "20.000",
      caret: 2,
    })

    // "1.|500" + Backspace -> "|500"
    expect(applyVndSeparatorKey("1.500", "Backspace", 2, 2)).toEqual({
      rawDigits: "500",
      formatted: "500",
      caret: 0,
    })

    // "1.|000" + Backspace -> "" (remaining zeros are stripped)
    expect(applyVndSeparatorKey("1.000", "Backspace", 2, 2)).toEqual({
      rawDigits: "",
      formatted: "",
      caret: 0,
    })

    // "200|.000" + Delete -> "20.0|00"
    expect(applyVndSeparatorKey("200.000", "Delete", 3, 3)).toEqual({
      rawDigits: "20000",
      formatted: "20.000",
      caret: 4,
    })

    // Non-collapsed selection or caret not next to separator delegates back to browser
    expect(applyVndSeparatorKey("200.000", "Backspace", 2, 4)).toBeNull()
    expect(applyVndSeparatorKey("200.000", "Backspace", 3, 3)).toBeNull()
    expect(applyVndSeparatorKey("200.000", "Delete", 4, 4)).toBeNull()
  })
})
