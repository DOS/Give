import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"

import { BANK_DISPLAY_NAMES, detectBankLayout, identifyBankFromText, normalizeHeaderText } from "./bank-detector"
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
    expect(layout.bankName).toBe("Chưa xác định ngân hàng")
    expect(layout.confidence).toBe("fallback")
    expect(layout.columns.date).toBe(0)
    expect(layout.columns.description).toBe(1)
    expect(layout.columns.amount).toBe(2)
    expect(layout.columns.balance).toBeNull()
  })

  it("never falsely attributes generic debit/credit tables (CSV or TSV) to Sacombank or any other bank (DOS/Give#1846)", () => {
    const genericHeaderCases: readonly (readonly string[])[] = [
      ["Ngày", "Mô tả", "Thu", "Chi"],
      ["Ngày", "Mô tả", "Chi (VND)", "Thu (VND)"],
      ["Ngày", "Số phiếu", "Diễn giải", "Thu", "Chi"],
      ["Ngày chứng từ", "Chi tiết giao dịch", "Thu", "Chi"],
      ["Ngày", "Nội dung", "Tiền vào", "Tiền ra"],
      ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
      ["Ngày", "Mô tả", "Rút ra", "Nộp vào"],
      ["Ngày", "Mô tả", "Rút tiền", "Nộp tiền"],
      ["Ngày", "Mô tả", "Số tiền nợ", "Số tiền có"],
      ["Ngày", "Mô tả", "Số tiền ghi nợ", "Số tiền ghi có"],
      ["Ngày", "Mô tả", "Số tiền rút", "Số tiền gửi"],
      ["Ngày", "Ghi nợ", "Ghi có", "Số dư", "Nội dung"],
      ["Date", "Description", "Debit", "Credit"],
    ]

    for (const headers of genericHeaderCases) {
      const csvText = [
        headers.join(","),
        headers
          .map((_, idx) => (idx === 0 ? "02/01/2027" : idx === 1 ? "DEMO-THU" : idx === 2 ? "100000" : "0"))
          .join(","),
      ].join("\n")
      const tsvText = [
        headers.join("\t"),
        headers
          .map((_, idx) => (idx === 0 ? "02/01/2027" : idx === 1 ? "DEMO-THU" : idx === 2 ? "100000" : "0"))
          .join("\t"),
      ].join("\n")

      for (const rawText of [csvText, tsvText]) {
        const parsed = parseCsvText(rawText)
        const layout = detectBankLayout(parsed.rows)
        expect(layout.bankId, `Unexpected bank attribution for ${headers.join(" | ")}`).toBe("generic")
        expect(layout.bankName).toBe("Chưa xác định ngân hàng")
        expect(layout.bankBin).toBeNull()
        expect(layout.detectionMethod).toBe("header-generic")
        expect(layout.confidence).toBe("fallback")
      }
    }

    // Explicit bank evidence (preamble or filename) still identifies Sacombank even with Thu/Chi headers
    const withPreamble = detectBankLayout([
      ["NGAN HANG TMCP SAI GON THUONG TIN - SACOMBANK"],
      ["Ngày", "Mô tả", "Thu", "Chi"],
      ["02/01/2027", "DEMO-THU", "100000", "0"],
    ])
    expect(withPreamble.bankId).toBe("sacombank")
    expect(withPreamble.bankName).toBe("Sacombank")
    expect(withPreamble.confidence).toBe("high")

    const withFileName = detectBankLayout(
      [
        ["Ngày", "Mô tả", "Thu", "Chi"],
        ["02/01/2027", "DEMO-THU", "100000", "0"],
      ],
      { fileName: "saoke-sacombank-012027.csv" }
    )
    expect(withFileName.bankId).toBe("sacombank")
    expect(withFileName.bankName).toBe("Sacombank")
    expect(withFileName.confidence).toBe("high")

    // Exact score tie across two bank header fingerprints falls back cleanly to generic
    const tiedHeaders = detectBankLayout([
      ["Ngày giao dịch", "Số CT", "Số tham chiếu", "Số tiền ghi nợ", "Số tiền ghi có", "Nội dung"],
      ["02/01/2027", "CT01", "REF01", "0", "100000", "DEMO-THU"],
    ])
    expect(tiedHeaders.bankId).toBe("generic")
    expect(tiedHeaders.bankName).toBe("Chưa xác định ngân hàng")
    expect(tiedHeaders.bankBin).toBeNull()
    expect(tiedHeaders.confidence).toBe("fallback")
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

  it("identifies all 47 Vietnamese NAPAS banks from @/lib/banks by official name, shortName, and 6-digit BIN", () => {
    expect(BANKS).toHaveLength(47)
    const seenBins = new Set<string>()

    for (const bank of BANKS) {
      const byName = identifyBankFromText(`SAO KE TAI KHOAN - ${bank.name}`)
      expect(byName, `Failed to identify ${bank.shortName} by official name`).not.toBeNull()
      expect(byName!.bankBin).toBe(bank.bin)

      const byShort = identifyBankFromText(`STATEMENT ${bank.shortName} 2026`)
      expect(byShort, `Failed to identify ${bank.shortName} by shortName`).not.toBeNull()
      expect(byShort!.bankBin).toBe(bank.bin)

      const byBin = identifyBankFromText(`NAPAS BIN ${bank.bin} STATEMENT`)
      expect(byBin, `Failed to identify ${bank.shortName} by BIN ${bank.bin}`).not.toBeNull()
      expect(byBin!.bankBin).toBe(bank.bin)

      seenBins.add(bank.bin)
    }

    expect(seenBins.size).toBe(47)
  })

  it("detects non-top-9 NAPAS banks via aliases, preamble banners, and filenames without false-positive collisions", () => {
    const aliasCases: readonly { text: string; expectedBin: string }[] = [
      { text: "AGRIBANK - SAO KE TAI KHOAN", expectedBin: "970405" },
      { text: "HDBank eBanking Statement", expectedBin: "970437" },
      { text: "VIB - MyVIB Statement", expectedBin: "970441" },
      { text: "SHB Online Statement", expectedBin: "970443" },
      { text: "Eximbank EDigi EIB", expectedBin: "970431" },
      { text: "MSB Maritime Bank", expectedBin: "970426" },
      { text: "OCB OMNI Statement", expectedBin: "970448" },
      { text: "SeABank SeAMobile", expectedBin: "970440" },
      { text: "LienVietPostBank - LPBank", expectedBin: "970449" },
      { text: "Timo by BVBank", expectedBin: "970454" },
      { text: "Vietcombank Neo - CBBank", expectedBin: "970444" },
      { text: "Cake by VPBank", expectedBin: "970432" },
      { text: "DongA Bank - Vikki Digital Bank", expectedBin: "970406" },
      { text: "OceanBank - MBV", expectedBin: "970414" },
      { text: "Shinhan Bank Vietnam", expectedBin: "970424" },
      { text: "HSBC Vietnam Statement", expectedBin: "458761" },
      { text: "Kasikornbank KBank", expectedBin: "668888" },
    ]

    for (const testCase of aliasCases) {
      const hit = identifyBankFromText(testCase.text)
      expect(hit, `Expected match for "${testCase.text}"`).not.toBeNull()
      expect(hit!.bankBin).toBe(testCase.expectedBin)
    }

    // Word-boundary collision guards: ordinary Vietnamese words & size suffixes must NOT trigger any bank
    for (const safeText of [
      "sao-ke-5mb.csv",
      "Chi nhanh Sai Gon thang 11",
      "Sao ke quy tu thien an binh yen",
      "Mua sam tai co op mart",
      "Tai khoan 99704361234567",
      "Bao cao thu chi thang 11",
    ]) {
      expect(identifyBankFromText(safeText), `Unexpected false positive on "${safeText}"`).toBeNull()
    }

    // Disambiguation: Sacombank / SHB / Saigonbank must NEVER collide with SCB
    expect(identifyBankFromText("Ngân hàng TMCP Sài Gòn Thương Tín")?.bankBin).toBe("970403")
    expect(identifyBankFromText("Ngân hàng TMCP Sài Gòn – Hà Nội")?.bankBin).toBe("970443")
    expect(identifyBankFromText("Ngân hàng TMCP Sài Gòn Công Thương")?.bankBin).toBe("970400")
    expect(identifyBankFromText("Ngân hàng TMCP Sài Gòn")?.bankBin).toBe("970429")

    // Filename fallback identifies Agribank even with standard generic headers
    const gridWithGenericHeaders = [
      ["Ngày", "Ghi nợ", "Ghi có", "Số dư", "Nội dung"],
      ["01/11/2026", "0", "2.000.000", "12.000.000", "GV-DEMO-001 UNG HO"],
    ]
    const fromFilename = detectBankLayout(gridWithGenericHeaders, { fileName: "saoke-agribank-112026.xlsx" })
    expect(fromFilename.bankId).toBe("agribank")
    expect(fromFilename.bankName).toBe("Agribank")
    expect(fromFilename.bankBin).toBe("970405")
    expect(fromFilename.detectionMethod).toBe("header-generic")
    expect(fromFilename.confidence).toBe("high")
  })

  it("falls back to content-based mathematical column inference when headers are cryptic or missing", () => {
    const crypticAgribankGrid = [
      ["AGRIBANK - CHI NHANH HOAN KIEM"],
      ["D", "Ref", "Dr", "Cr", "Bal", "Txt"],
      ["01/11/2026", "AG01", "0", "2.000.000", "12.000.000", "GV-DEMO-001 UNG HO 1"],
      ["02/11/2026", "AG02", "0", "3.000.000", "15.000.000", "GV-DEMO-002 UNG HO 2"],
      ["03/11/2026", "AG03", "4.000.000", "0", "11.000.000", "CHI VAT TU MOC 1"],
      ["04/11/2026", "AG04", "0", "1.000.000", "12.000.000", "UNG HO AN DANH"],
    ]

    const layout = detectBankLayout(crypticAgribankGrid)
    expect(layout.bankId).toBe("agribank")
    expect(layout.bankName).toBe("Agribank")
    expect(layout.bankBin).toBe("970405")
    expect(layout.detectionMethod).toBe("content-math")
    expect(layout.confidence).toBe("high")
    expect(layout.columns.date).toBe(0)
    expect(layout.columns.debit).toBe(2)
    expect(layout.columns.credit).toBe(3)
    expect(layout.columns.balance).toBe(4)
    expect(layout.columns.description).toBe(5)

    // Generic cryptic headerless grid
    const genericHeaderless = [
      ["01/11/2026", "+2.000.000", "12.000.000", "GV-DEMO-101 UNG HO"],
      ["02/11/2026", "+1.000.000", "13.000.000", "GV-DEMO-102 UNG HO"],
      ["03/11/2026", "-3.000.000", "10.000.000", "CHI GIAI NGAN"],
      ["04/11/2026", "+500.000", "10.500.000", "UNG HO THEM"],
    ]
    const genericMath = detectBankLayout(genericHeaderless)
    expect(genericMath.bankId).toBe("generic")
    expect(genericMath.bankBin).toBeNull()
    expect(genericMath.detectionMethod).toBe("content-math")
    expect(genericMath.confidence).toBe("medium")
    expect(genericMath.headerRowIndex).toBe(-1)
    expect(genericMath.columns.amount).toBe(1)
    expect(genericMath.columns.balance).toBe(2)
  })
})
