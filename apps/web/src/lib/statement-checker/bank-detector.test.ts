import { describe, expect, it } from "vitest"

import { detectBankLayout, normalizeHeaderText } from "./bank-detector"
import { parseCsvText } from "./csv-parser"
import { STATEMENT_SAMPLE_PRESETS } from "./samples"
import { StatementCheckerError } from "./types"

describe("statement-checker bank-detector", () => {
  it("normalizes Vietnamese headers including đ/Đ and bilingual separators", () => {
    expect(normalizeHeaderText("Ngày giao dịch/Transaction Date")).toBe("ngay giao dich transaction date")
    expect(normalizeHeaderText("Số dư (VND)")).toBe("so du vnd")
    expect(normalizeHeaderText("Diễn giải / Nội dung")).toBe("dien giai noi dung")
  })

  it("detects all 5 Vietnamese bank layouts from their sample CSVs with high confidence", () => {
    for (const preset of STATEMENT_SAMPLE_PRESETS) {
      const parsed = parseCsvText(preset.csv)
      const layout = detectBankLayout(parsed.rows)
      expect(layout.bankId).toBe(preset.id)
      expect(layout.bankName).toBe(preset.bankName)
      expect(layout.confidence).toBe("high")
      expect(layout.columns.date).not.toBeNull()
      expect(layout.columns.description).not.toBeNull()
      expect(layout.columns.balance).not.toBeNull()
      expect(layout.columns.debit).not.toBeNull()
      expect(layout.columns.credit).not.toBeNull()
    }
  })

  it("detects Techcombank bilingual headers even without a bank title preamble", () => {
    const grid = [
      [
        "Ngày giao dịch/Transaction Date",
        "Số bút toán/Transaction No",
        "Đối tác giao dịch/Remitter",
        "Diễn giải/Description",
        "Nợ/Debit",
        "Có/Credit",
        "Số dư/Running Balance",
      ],
      ["05/11/2026", "FT001", "Nguyễn A", "GV-DEMO-001", "0", "1.000.000", "5.000.000"],
    ]
    const layout = detectBankLayout(grid)
    expect(layout.bankId).toBe("tcb")
    expect(layout.columns.counterpartyName).toBe(2)
    expect(layout.columns.debit).toBe(4)
    expect(layout.columns.credit).toBe(5)
    expect(layout.columns.balance).toBe(6)
  })

  it("falls back cleanly to generic Vietnamese CSV layout with signed Amount column", () => {
    const grid = [
      ["Ngày", "Nội dung", "Số tiền"],
      ["01/11/2026", "GV-DEMO-001 UNG HO", "500000"],
    ]
    const layout = detectBankLayout(grid)
    expect(layout.bankId).toBe("generic")
    expect(layout.confidence).toBe("fallback")
    expect(layout.columns.date).toBe(0)
    expect(layout.columns.description).toBe(1)
    expect(layout.columns.amount).toBe(2)
    expect(layout.columns.balance).toBeNull()
  })

  it("throws NO_HEADER_FOUND when a CSV lacks recognizable financial columns", () => {
    const grid = [
      ["Họ tên", "Email", "Ghi chú"],
      ["Nguyễn Văn A", "a@example.com", "Không có số tiền"],
    ]
    expect(() => detectBankLayout(grid)).toThrow(StatementCheckerError)
    try {
      detectBankLayout(grid)
    } catch (error) {
      expect((error as StatementCheckerError).code).toBe("NO_HEADER_FOUND")
    }
  })
})
