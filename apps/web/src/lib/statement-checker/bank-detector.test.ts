import { describe, expect, it } from "vitest"

import { BANK_DISPLAY_NAMES, detectBankLayout, normalizeHeaderText } from "./bank-detector"
import { parseCsvText } from "./csv-parser"
import { STATEMENT_SAMPLE_PRESETS } from "./samples"
import { StatementCheckerError, type SampleBankId } from "./types"

describe("statement-checker bank-detector", () => {
  it("normalizes Vietnamese headers including đ/Đ and bilingual separators", () => {
    expect(normalizeHeaderText("Ngày giao dịch/Transaction Date")).toBe("ngay giao dich transaction date")
    expect(normalizeHeaderText("Số dư (VND)")).toBe("so du vnd")
    expect(normalizeHeaderText("Diễn giải / Nội dung")).toBe("dien giai noi dung")
  })

  it("detects all 9 Vietnamese bank layouts from their sample CSVs with high confidence", () => {
    expect(STATEMENT_SAMPLE_PRESETS).toHaveLength(9)
    const detectedIds = new Set<string>()

    for (const preset of STATEMENT_SAMPLE_PRESETS) {
      const parsed = parseCsvText(preset.csv)
      const layout = detectBankLayout(parsed.rows)
      detectedIds.add(layout.bankId)
      expect(layout.bankId).toBe(preset.id)
      expect(layout.bankName).toBe(preset.bankName)
      expect(layout.bankName).toBe(BANK_DISPLAY_NAMES[preset.id])
      expect(layout.confidence).toBe("high")
      expect(layout.columns.date).not.toBeNull()
      expect(layout.columns.description).not.toBeNull()
      expect(layout.columns.balance).not.toBeNull()
      expect(layout.columns.debit).not.toBeNull()
      expect(layout.columns.credit).not.toBeNull()
    }

    expect([...detectedIds]).toEqual(["mb", "vcb", "bidv", "acb", "tcb", "vpbank", "tpbank", "vietinbank", "sacombank"])
  })

  it("detects all 9 Vietnamese banks unambiguously from header rows alone without preamble banners", () => {
    const headerOnlyCases: readonly { expectedBank: SampleBankId; headers: readonly string[] }[] = [
      {
        expectedBank: "mb",
        headers: [
          "Ngày giao dịch",
          "Số bút toán",
          "Phát sinh nợ",
          "Phát sinh có",
          "Số dư",
          "Nội dung giao dịch",
          "Tài khoản đối ứng",
        ],
      },
      {
        expectedBank: "vcb",
        headers: ["Ngày GD", "Số CT", "Ghi nợ", "Ghi có", "Số dư", "Nội dung chi tiết"],
      },
      {
        expectedBank: "bidv",
        headers: ["Ngày giao dịch", "Số tham chiếu", "Số tiền ghi nợ", "Số tiền ghi có", "Số dư", "Nội dung giao dịch"],
      },
      {
        expectedBank: "acb",
        headers: ["Ngày giao dịch", "Mã giao dịch", "Số tiền rút", "Số tiền gửi", "Số dư", "Diễn giải"],
      },
      {
        expectedBank: "tcb",
        headers: [
          "Ngày giao dịch/Transaction Date",
          "Số bút toán/Transaction No",
          "Đối tác giao dịch/Remitter",
          "Diễn giải/Description",
          "Nợ/Debit",
          "Có/Credit",
          "Số dư/Running Balance",
        ],
      },
      {
        expectedBank: "vpbank",
        headers: [
          "Ngày thực hiện",
          "Mã tham chiếu",
          "Nội dung chuyển khoản",
          "Rút ra (VND)",
          "Nộp vào (VND)",
          "Số dư khả dụng",
          "Tài khoản đối ứng",
        ],
      },
      {
        expectedBank: "tpbank",
        headers: [
          "Thời gian giao dịch",
          "Mã giao dịch",
          "Tiền ra (VND)",
          "Tiền vào (VND)",
          "Số dư sau giao dịch",
          "Nội dung giao dịch",
          "Tên tài khoản đối ứng",
          "Tài khoản đối ứng",
        ],
      },
      {
        expectedBank: "vietinbank",
        headers: [
          "STT",
          "Ngày hạch toán",
          "Số chứng từ",
          "Số tiền nợ",
          "Số tiền có",
          "Số dư",
          "Mô tả giao dịch",
          "Tài khoản đối ứng",
          "Ngân hàng đối ứng",
        ],
      },
      {
        expectedBank: "sacombank",
        headers: [
          "Ngày chứng từ",
          "Số chứng từ",
          "Rút tiền (VND)",
          "Nộp tiền (VND)",
          "Số dư cuối",
          "Chi tiết giao dịch",
          "Tài khoản đối ứng",
        ],
      },
    ]

    for (const testCase of headerOnlyCases) {
      const dummyRow = testCase.headers.map((_, idx) => (idx === 0 ? "05/11/2026" : "100000"))
      const layout = detectBankLayout([testCase.headers, dummyRow])
      expect(layout.bankId).toBe(testCase.expectedBank)
      expect(layout.confidence).toBe("high")
    }
  })

  it("detects bilingual Vietnamese/English headers for VPBank, TPBank, VietinBank, Sacombank, and Techcombank", () => {
    // Techcombank bilingual
    const tcbLayout = detectBankLayout([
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
    ])
    expect(tcbLayout.bankId).toBe("tcb")
    expect(tcbLayout.columns.counterpartyName).toBe(2)
    expect(tcbLayout.columns.debit).toBe(4)
    expect(tcbLayout.columns.credit).toBe(5)
    expect(tcbLayout.columns.balance).toBe(6)

    // VPBank NEOBiz bilingual
    const vpLayout = detectBankLayout([
      [
        "Ngày giá trị / Value Date",
        "Mã FT",
        "Nội dung chuyển khoản / Narrative",
        "Ghi nợ / Debit",
        "Ghi có / Credit",
        "Số dư khả dụng / Available Balance",
      ],
      ["06/11/2026", "FT26310", "GV-DEMO-701", "0", "2.000.000", "12.000.000"],
    ])
    expect(vpLayout.bankId).toBe("vpbank")
    expect(vpLayout.columns.date).toBe(0)
    expect(vpLayout.columns.ref).toBe(1)
    expect(vpLayout.columns.description).toBe(2)
    expect(vpLayout.columns.debit).toBe(3)
    expect(vpLayout.columns.credit).toBe(4)
    expect(vpLayout.columns.balance).toBe(5)

    // TPBank Phát sinh giảm / Phát sinh tăng variant
    const tpLayout = detectBankLayout([
      ["Ngày giờ giao dịch", "Mã giao dịch", "Phát sinh giảm", "Phát sinh tăng", "Số dư sau GD", "Nội dung"],
      ["07/11/2026 09:00", "TPB01", "0", "1.500.000", "9.500.000", "GV-DEMO-801"],
    ])
    expect(tpLayout.bankId).toBe("tpbank")
    expect(tpLayout.columns.debit).toBe(2)
    expect(tpLayout.columns.credit).toBe(3)
    expect(tpLayout.columns.balance).toBe(4)

    // VietinBank eFAST bilingual
    const vtbLayout = detectBankLayout([
      [
        "Ngày hạch toán / Posting Date",
        "Số giao dịch / Transaction No",
        "Số tiền nợ / Debit",
        "Số tiền có / Credit",
        "Số dư / Balance",
        "Mô tả giao dịch / Transaction Description",
        "Tài khoản đối ứng / Offset Account",
      ],
      ["08/11/2026", "VTB01", "0", "3.000.000", "18.000.000", "GV-DEMO-901", "10900000112233"],
    ])
    expect(vtbLayout.bankId).toBe("vietinbank")
    expect(vtbLayout.columns.debit).toBe(2)
    expect(vtbLayout.columns.credit).toBe(3)
    expect(vtbLayout.columns.description).toBe(5)
    expect(vtbLayout.columns.counterpartyAccount).toBe(6)

    // Sacombank bilingual Chi/Thu + Voucher No variant
    const stbLayout = detectBankLayout([
      [
        "Ngày chứng từ / Document Date",
        "Số phiếu / Voucher No",
        "Chi / Debit",
        "Thu / Credit",
        "Số dư cuối / Closing Balance",
        "Chi tiết giao dịch / Transaction Details",
      ],
      ["09/11/2026", "STB01", "0", "4.000.000", "16.000.000", "GV-DEMO-951"],
    ])
    expect(stbLayout.bankId).toBe("sacombank")
    expect(stbLayout.columns.ref).toBe(1)
    expect(stbLayout.columns.debit).toBe(2)
    expect(stbLayout.columns.credit).toBe(3)
    expect(stbLayout.columns.balance).toBe(4)
    expect(stbLayout.columns.description).toBe(5)
  })

  it("prioritizes explicit bank preamble banners over generic overlapping column names", () => {
    const preambleCases: readonly { banner: string; expectedBank: SampleBankId }[] = [
      { banner: "NGAN HANG TMCP VIET NAM THINH VUONG - VPBANK", expectedBank: "vpbank" },
      { banner: "NGAN HANG TMCP TIEN PHONG - TPBANK EBANK", expectedBank: "tpbank" },
      { banner: "NGAN HANG TMCP CONG THUONG VIET NAM - VIETINBANK", expectedBank: "vietinbank" },
      { banner: "NGAN HANG TMCP SAI GON THUONG TIN - SACOMBANK", expectedBank: "sacombank" },
    ]

    for (const { banner, expectedBank } of preambleCases) {
      const layout = detectBankLayout([
        [banner],
        ["Ngày GD", "Số CT", "Ghi nợ", "Ghi có", "Số dư", "Nội dung chi tiết"],
        ["10/11/2026", "CT01", "0", "1.000.000", "10.000.000", "GV-DEMO-100"],
      ])
      expect(layout.bankId).toBe(expectedBank)
      expect(layout.confidence).toBe("high")
    }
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
