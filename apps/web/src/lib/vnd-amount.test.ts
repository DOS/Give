import { describe, expect, it } from "vitest"

import { donationSchema, MAX_DONATION } from "./contributions"
import { parseVnd } from "./format"
import { PLAN_MAX_AMOUNT, PLAN_MIN_AMOUNT, planSignupSchema } from "./plans"
import {
  applyVndInputChange,
  applyVndPaste,
  applyVndSeparatorKey,
  caretIndexForDigitCount,
  formatVndDigits,
  formatVndPresetLabel,
  getValidVndPresets,
  matchVndPreset,
  MAX_VND_AMOUNT,
  MAX_VND_DIGITS,
  parseVndDigits,
  parseVndPaste,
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

describe("parseVndPaste and applyVndPaste (money-safety against 100x decimal inflation)", () => {
  it.each([
    ["200000", "200000"],
    ["200.000", "200000"],
    ["200,000", "200000"],
    [" 200 000 ", "200000"],
    ["200\u00a0000", "200000"],
    ["200\u202f000", "200000"],
    ["1.000.000₫", "1000000"],
    ["1,000,000 ₫", "1000000"],
    ["500.000 đ", "500000"],
    ["250.000 VND", "250000"],
    ["250.000 vnđ", "250000"],
    ["0050.000", "50000"],
    ["00.100.000 ₫", "100000"],
    ["00500,000 ₫", "500000"],
    ["000", ""],
    ["1903456789012345", "1903456789012345"],
  ])("accepts valid VND paste %j -> %j", (pasted, expected) => {
    expect(parseVndPaste(pasted)).toBe(expected)
  })

  it.each([
    "",
    "   ",
    "₫",
    "50.000,00",
    "50,000.00",
    "200.000,00 ₫",
    "1.5",
    "1,5",
    "1.50",
    "1.5 triệu",
    "-50.000",
    "-50000",
    "+50000",
    "1e6",
    "12.5k",
    "50.000 VND - 2026",
    "50.000,000",
    "1.50.000",
    "20\t500",
    "1\n500",
    "1\r\n500",
    "20\t500 ₫",
    ",00",
    "abc",
  ])("rejects malformed or decimal paste %j to prevent silent mutation", (pasted) => {
    expect(parseVndPaste(pasted)).toBeNull()
    expect(applyVndPaste("", pasted, 0, 0)).toBeNull()
    expect(applyVndPaste("50.000", pasted, 6, 6)).toBeNull()
  })

  it("supports full-replace and partial mid-string valid pastes without dropping zeros or double-deleting", () => {
    expect(applyVndPaste("", " 1,000,000 ₫ ", 0, 0)).toEqual({
      editableDigits: "1000000",
      rawDigits: "1000000",
      formatted: "1.000.000",
      caret: 9,
    })

    // Replacing "200" inside "200.000" with "500"
    expect(applyVndPaste("200.000", "500", 0, 3)).toEqual({
      editableDigits: "500000",
      rawDigits: "500000",
      formatted: "500.000",
      caret: 3,
    })

    // Regression: "250.000" -> select "5" -> paste "0" => "200.000" (NOT 10x smaller "20.000")
    expect(applyVndPaste("250.000", "0", 1, 2)).toEqual({
      editableDigits: "200000",
      rawDigits: "200000",
      formatted: "200.000",
      caret: 2,
    })

    // Regression: "1.000.000" -> select "000" -> paste "050" => "1.050.000" (NOT "150.000")
    expect(applyVndPaste("1.000.000", "050", 2, 5)).toEqual({
      editableDigits: "1050000",
      rawDigits: "1050000",
      formatted: "1.050.000",
      caret: 5,
    })

    // Regression: "200" -> caret at end -> paste "000" => "200.000" (NOT unchanged "200")
    expect(applyVndPaste("200", "000", 3, 3)).toEqual({
      editableDigits: "200000",
      rawDigits: "200000",
      formatted: "200.000",
      caret: 7,
    })

    // Regression: "200.000" -> select "0." -> paste "0" => "200.000" (never triggers mobile dot-delete heuristic)
    expect(applyVndPaste("200.000", "0", 2, 4)).toEqual({
      editableDigits: "200000",
      rawDigits: "200000",
      formatted: "200.000",
      caret: 3,
    })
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

describe("caret preservation, mid-edit leading zeros, and separator deletion", () => {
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
      editableDigits: "2000",
      rawDigits: "2000",
      formatted: "2.000",
      caret: 5,
    })

    // Inserting "5" inside "20|0.000" -> "2050.000" -> "2.05|0.000"
    expect(applyVndInputChange("200.000", "2050.000", 3)).toEqual({
      editableDigits: "2050000",
      rawDigits: "2050000",
      formatted: "2.050.000",
      caret: 4,
    })

    // Typing an ignored letter in the middle "50|a.000" keeps caret at "50|.000"
    expect(applyVndInputChange("50.000", "50a.000", 3)).toEqual({
      editableDigits: "50000",
      rawDigits: "50000",
      formatted: "50.000",
      caret: 2,
    })
  })

  it("preserves trailing zeros when deleting the leading digit of a preset so donor can replace it", () => {
    // Donor picked 200.000, placed caret after "2", pressed Backspace -> "|00.000" (rawDigits "" so zero is never submitted)
    const afterDelete = applyVndInputChange("200.000", "00.000", 0)
    expect(afterDelete).toEqual({
      editableDigits: "00000",
      rawDigits: "",
      formatted: "00.000",
      caret: 0,
    })
    // Donor types "3" at caret 0 -> "3|00.000"
    expect(applyVndInputChange(afterDelete.formatted, "300.000", 1)).toEqual({
      editableDigits: "300000",
      rawDigits: "300000",
      formatted: "300.000",
      caret: 1,
    })

    // Deleting "1" from "105.000" keeps "05.000" during edit while canonical rawDigits is "5000"
    expect(applyVndInputChange("105.000", "05.000", 0)).toEqual({
      editableDigits: "05000",
      rawDigits: "5000",
      formatted: "05.000",
      caret: 0,
    })
  })

  it("handles mobile-keyboard Backspace vs forward-delete over a dot separator", () => {
    // Mobile Backspace removed "." in "200.|000" -> "200000" (caret 3) => deletes digit before dot
    expect(applyVndInputChange("200.000", "200000", 3, "deleteContentBackward")).toEqual({
      editableDigits: "20000",
      rawDigits: "20000",
      formatted: "20.000",
      caret: 2,
    })

    // Forward-delete removed "." in "200|.000" -> "200000" (caret 3) => deletes digit after dot
    expect(applyVndInputChange("200.000", "200000", 3, "deleteContentForward")).toEqual({
      editableDigits: "20000",
      rawDigits: "20000",
      formatted: "20.000",
      caret: 4,
    })

    // Insert operations (e.g. replacing "0." with "0") must NEVER trigger separator deletion
    expect(applyVndInputChange("200.000", "200000", 3, "insertText")).toEqual({
      editableDigits: "200000",
      rawDigits: "200000",
      formatted: "200.000",
      caret: 3,
    })
  })

  it("handles desktop Backspace and Delete adjacent to thousand separators", () => {
    // "200.|000" + Backspace -> "20|.000"
    expect(applyVndSeparatorKey("200.000", "Backspace", 4, 4)).toEqual({
      editableDigits: "20000",
      rawDigits: "20000",
      formatted: "20.000",
      caret: 2,
    })

    // "1.|500" + Backspace -> "|500"
    expect(applyVndSeparatorKey("1.500", "Backspace", 2, 2)).toEqual({
      editableDigits: "500",
      rawDigits: "500",
      formatted: "500",
      caret: 0,
    })

    // "1.|000" + Backspace -> "|000" (keeps editable zeros so user can type "2" -> "2.000", rawDigits is "")
    expect(applyVndSeparatorKey("1.000", "Backspace", 2, 2)).toEqual({
      editableDigits: "000",
      rawDigits: "",
      formatted: "000",
      caret: 0,
    })

    // "200|.000" + Delete -> "20.0|00"
    expect(applyVndSeparatorKey("200.000", "Delete", 3, 3)).toEqual({
      editableDigits: "20000",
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
