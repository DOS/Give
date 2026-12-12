import { describe, expect, it } from "vitest"

import { xlsxFile } from "@/test/xlsx-file"

import {
  analyzeLocalStatementFile,
  analyzeSampleBank,
  analyzeStatementGrid,
  countStatementRowsByFilter,
  extractAnonymizedPreview,
  filterStatementRows,
  makeReferenceCode,
  MAX_STATEMENT_FILE_BYTES,
  STATEMENT_SAMPLE_PRESETS,
  StatementCheckerError,
  type DetectedBankLayout,
} from "./index"

describe("statement-checker integration & samples", () => {
  it("parses all 9 1-tap bank samples with continuous running balances, matched GV codes, unmatched rows, and PII redaction", () => {
    expect(STATEMENT_SAMPLE_PRESETS).toHaveLength(9)
    expect(STATEMENT_SAMPLE_PRESETS.map((p) => p.id)).toEqual([
      "mb",
      "vcb",
      "bidv",
      "acb",
      "tcb",
      "vpbank",
      "tpbank",
      "vietinbank",
      "sacombank",
    ])

    const rawSyntheticPiiTokens = [
      "0900000123",
      "0900000456",
      "0900000789",
      "0900000321",
      "0900000654",
      "+84 900 000 123",
      "+84 900 000 456",
      "001200005678",
      "001200009876",
      "001200001234",
      "001200004321",
      "001200008765",
      "001200006789",
      "2800009988",
      "06000000991122",
    ]

    for (const preset of STATEMENT_SAMPLE_PRESETS) {
      const result = analyzeSampleBank(preset.id)
      expect(result.sourceKind).toBe("sample")
      expect(result.layout.bankId).toBe(preset.id)
      expect(result.layout.bankName).toBe(preset.bankName)
      expect(result.summary.balanceStatus).toBe("continuous")
      expect(result.summary.balanceDiscrepancies).toEqual([])
      expect(result.summary.matchedGvCount).toBeGreaterThanOrEqual(2)
      expect(result.summary.unmatchedInboundCount).toBeGreaterThanOrEqual(1)
      expect(result.summary.outboundCount).toBeGreaterThanOrEqual(1)
      expect(result.summary.piiRedactedItemsCount).toBeGreaterThanOrEqual(1)
      expect(result.summary.matchedGvVnd + result.summary.unmatchedInboundVnd).toBe(result.summary.totalInboundVnd)
      expect(result.rows.some((r) => r.gvCodeKind === "checksum")).toBe(true)

      // No raw unmasked synthetic phone, CCCD, or account number survives in masked descriptions or accounts
      for (const row of result.rows) {
        for (const token of rawSyntheticPiiTokens) {
          expect(row.maskedDescription).not.toContain(token)
        }
        if (row.counterpartyAccountRaw) {
          expect(row.counterpartyAccountMasked).toMatch(/^\*{4}\d{4}$/)
        }
      }

      // Filter counts sum cleanly to totalRows
      const counts = countStatementRowsByFilter(result.rows)
      expect(counts.all).toBe(result.summary.totalRows)
      expect(counts.matched_gv + counts.unmatched_in + counts.outbound).toBe(counts.all)
    }

    // Verify newest-first order detection on VietinBank & Vietcombank
    expect(analyzeSampleBank("vietinbank").summary.balanceOrder).toBe("newest_first")
    expect(analyzeSampleBank("vcb").summary.balanceOrder).toBe("newest_first")
    expect(analyzeSampleBank("vpbank").summary.balanceOrder).toBe("oldest_first")
    expect(analyzeSampleBank("tpbank").summary.balanceOrder).toBe("oldest_first")
    expect(analyzeSampleBank("sacombank").summary.balanceOrder).toBe("oldest_first")
  })

  it("filters rows by status and diacritic-insensitive query", () => {
    const mb = analyzeSampleBank("mb")
    expect(filterStatementRows(mb.rows, "matched_gv").length).toBe(mb.summary.matchedGvCount)
    expect(filterStatementRows(mb.rows, "unmatched_in").length).toBe(mb.summary.unmatchedInboundCount)
    expect(filterStatementRows(mb.rows, "outbound").length).toBe(mb.summary.outboundCount)

    const searched = filterStatementRows(mb.rows, "all", "nguyen minh anh", true)
    expect(searched).toHaveLength(1)
    expect(searched[0].gvCodeKind).toBe("checksum")
  })

  it("analyzes a local CSV File object completely in memory and enforces size & format errors", async () => {
    const csv = STATEMENT_SAMPLE_PRESETS[0].csv
    const validFile = new File([csv], "saoke-mb-demo.csv", { type: "text/csv" })
    const result = await analyzeLocalStatementFile(validFile)
    expect(result.sourceKind).toBe("local_file")
    expect(result.fileName).toBe("saoke-mb-demo.csv")
    expect(result.layout.bankId).toBe("mb")
    expect(result.summary.balanceStatus).toBe("continuous")

    // Rejects unsupported .pdf / .xls formats cleanly
    const pdfFile = new File(["%PDF-1.4"], "saoke.pdf", { type: "application/pdf" })
    await expect(analyzeLocalStatementFile(pdfFile)).rejects.toMatchObject({
      code: "UNSUPPORTED_FORMAT",
    })

    const xlsFile = new File(["binary"], "saoke.xls", { type: "application/vnd.ms-excel" })
    await expect(analyzeLocalStatementFile(xlsFile)).rejects.toMatchObject({
      code: "UNSUPPORTED_FORMAT",
    })

    // Rejects files > 5 MB before reading
    const bigFile = new File([new Uint8Array(MAX_STATEMENT_FILE_BYTES + 1)], "huge.csv", { type: "text/csv" })
    await expect(analyzeLocalStatementFile(bigFile)).rejects.toBeInstanceOf(StatementCheckerError)
    await expect(analyzeLocalStatementFile(bigFile)).rejects.toMatchObject({
      code: "FILE_TOO_LARGE",
    })
  })

  it("parses a real local .xlsx spreadsheet via lazy read-excel-file/browser", async () => {
    const validGv = makeReferenceCode("7K2M9Q")
    const xlsxBytes = xlsxFile([
      ["TRUY VẤN GIAO DỊCH TÀI KHOẢN / TRANSACTION ENQUIRY - TECHCOMBANK"],
      [
        "Ngày giao dịch/Transaction Date",
        "Số bút toán/Transaction No",
        "Đối tác giao dịch/Remitter",
        "Tài khoản đối ứng",
        "Diễn giải/Description",
        "Nợ/Debit",
        "Có/Credit",
        "Số dư/Running Balance",
      ],
      [
        { date: "2026-11-05T09:15:00" },
        "FT26309XLS01",
        "Nguyễn Văn Mẫu",
        "19030000111222",
        `${validGv} SDT 0900000123 UNG HO`,
        { n: "0" },
        { n: "3000000" },
        { n: "13000000" },
      ],
      [
        { date: "2026-11-06T14:30:00" },
        "FT26310XLS02",
        "Đơn vị cung cấp mẫu",
        "19030000999000",
        "CHI VAT TU MOC 1",
        { n: "1000000" },
        { n: "0" },
        { n: "12000000" },
      ],
    ])

    const xlsxBlob = new File([Buffer.from(xlsxBytes)], "sao-ke-tcb.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
    const result = await analyzeLocalStatementFile(xlsxBlob)

    expect(result.sourceKind).toBe("local_file")
    expect(result.fileName).toBe("sao-ke-tcb.xlsx")
    expect(result.layout.bankId).toBe("tcb")
    expect(result.summary.totalRows).toBe(2)
    expect(result.summary.matchedGvCount).toBe(1)
    expect(result.summary.outboundCount).toBe(1)
    expect(result.summary.totalInboundVnd).toBe(3_000_000)
    expect(result.summary.totalOutboundVnd).toBe(1_000_000)
    expect(result.summary.balanceStatus).toBe("continuous")
    expect(result.rows[0].maskedDescription).toContain("09****123")
    expect(result.rows[0].maskedDescription).not.toContain("0900000123")
    expect(result.rows[0].counterpartyAccountMasked).toBe("****1222")
  })

  it("auto-detects a local VPBank NEO .xlsx statement with continuous balance and Decree 13 masking", async () => {
    const validGv = makeReferenceCode("3K8P4M")
    const xlsxBytes = xlsxFile([
      ["NGAN HANG TMCP VIET NAM THINH VUONG - VPBANK NEO"],
      [
        "Ngày thực hiện",
        "Mã tham chiếu",
        "Nội dung chuyển khoản",
        "Rút ra (VND)",
        "Nộp vào (VND)",
        "Số dư khả dụng",
        "Tài khoản đối ứng",
      ],
      [
        { date: "2026-11-06T08:40:00" },
        "FT26310VPBX1",
        `${validGv} SDT 0900000789 CCCD 001200001234 UNG HO`,
        { n: "0" },
        { n: "2500000" },
        { n: "12500000" },
        "28000000112233",
      ],
      [
        { date: "2026-11-08T14:15:00" },
        "FT26312VPBX2",
        "CHI VAT TU DIEM TRUONG",
        { n: "1500000" },
        { n: "0" },
        { n: "11000000" },
        "28000000889900",
      ],
    ])

    const xlsxBlob = new File([Buffer.from(xlsxBytes)], "sao-ke-vpbank.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
    const result = await analyzeLocalStatementFile(xlsxBlob)

    expect(result.layout.bankId).toBe("vpbank")
    expect(result.layout.bankName).toBe("VPBank")
    expect(result.summary.balanceStatus).toBe("continuous")
    expect(result.summary.matchedGvCount).toBe(1)
    expect(result.summary.outboundCount).toBe(1)
    expect(result.rows[0].maskedDescription).toContain("09****789")
    expect(result.rows[0].maskedDescription).toContain("0012****1234")
    expect(result.rows[0].maskedDescription).not.toContain("0900000789")
    expect(result.rows[0].maskedDescription).not.toContain("001200001234")
    expect(result.rows[0].counterpartyAccountMasked).toBe("****2233")
  })

  it("parses cryptic/headerless non-top-9 bank files end-to-end via mathematical column inference", async () => {
    const validGv = makeReferenceCode("6M4P8R")
    const crypticCsv = [
      "HDBANK - BAO CAO GIAO DICH",
      "D,Ref,Dr,Cr,Bal,Txt,Acct",
      `01/11/2026,HDB01,0,2.000.000,12.000.000,"${validGv} SDT 0900000123 UNG HO",10900000112233`,
      `02/11/2026,HDB02,0,3.000.000,15.000.000,"GV-DEMO-112 CCCD 001200005678 UNG HO",10900000445566`,
      `03/11/2026,HDB03,4.000.000,0,11.000.000,"CHI VAT TU GIAI NGAN",10900000778899`,
      `04/11/2026,HDB04,0,1.000.000,12.000.000,"UNG HO KHONG MA",10900000990011`,
    ].join("\n")

    const file = new File([crypticCsv], "hdbank-custom.csv", { type: "text/csv" })
    const result = await analyzeLocalStatementFile(file)

    expect(result.layout.bankId).toBe("hdbank")
    expect(result.layout.bankName).toBe("HDBank")
    expect(result.layout.bankBin).toBe("970437")
    expect(result.layout.detectionMethod).toBe("content-math")
    expect(result.summary.balanceStatus).toBe("continuous")
    expect(result.summary.totalRows).toBe(4)
    expect(result.summary.matchedGvCount).toBe(2)
    expect(result.summary.unmatchedInboundCount).toBe(1)
    expect(result.summary.outboundCount).toBe(1)
    expect(result.summary.totalInboundVnd).toBe(6_000_000)
    expect(result.summary.totalOutboundVnd).toBe(4_000_000)
    expect(result.rows[0].maskedDescription).toContain("09****123")
    expect(result.rows[0].maskedDescription).not.toContain("0900000123")
    expect(result.rows[1].maskedDescription).toContain("0012****5678")
    expect(result.rows[0].counterpartyAccountMasked).toBe("****2233")
  })

  it("supports overrideLayout in analyzeStatementGrid and analyzeLocalStatementFile with strict validation and deterministic math", async () => {
    const validGv = makeReferenceCode("5R9K2T")
    // Table with only 2 rows and completely opaque headers (too short for content-math)
    const opaqueGrid = [
      ["Col1", "Col2", "Col3", "Col4", "Col5"],
      ["01/11/2026", "0", "2.500.000", "12.500.000", `${validGv} SDT 0900000456 UNG HO`],
      ["02/11/2026", "500.000", "0", "12.000.000", "CHI MUA SACH VO"],
    ]

    const overrideLayout: DetectedBankLayout = {
      bankId: "ocb",
      bankName: "OCB",
      bankBin: "970448",
      confidence: "high",
      headerRowIndex: 0,
      headers: opaqueGrid[0],
      columns: {
        date: 0,
        debit: 1,
        credit: 2,
        amount: null,
        balance: 3,
        ref: null,
        description: 4,
        counterpartyName: null,
        counterpartyAccount: null,
      },
    }

    const gridResult = analyzeStatementGrid(opaqueGrid, {
      sourceKind: "local_file",
      sourceLabel: "Tệp thử nghiệm",
      fileName: "ocb-opaque.csv",
      overrideLayout,
    })

    expect(gridResult.layout.bankId).toBe("ocb")
    expect(gridResult.layout.bankBin).toBe("970448")
    expect(gridResult.layout.detectionMethod).toBe("ai-override")
    expect(gridResult.summary.balanceStatus).toBe("continuous")
    expect(gridResult.summary.matchedGvCount).toBe(1)
    expect(gridResult.summary.outboundCount).toBe(1)
    expect(gridResult.rows[0].maskedDescription).toContain("09****456")
    expect(gridResult.rows[0].maskedDescription).not.toContain("0900000456")

    // Works via analyzeLocalStatementFile on both CSV and XLSX
    const csvText = opaqueGrid.map((r) => r.join(",")).join("\n")
    const file = new File([csvText], "ocb-opaque.csv", { type: "text/csv" })
    const fileResult = await analyzeLocalStatementFile(file, { overrideLayout })
    expect(fileResult.layout.detectionMethod).toBe("ai-override")
    expect(fileResult.summary.totalInboundVnd).toBe(2_500_000)
    expect(fileResult.summary.totalOutboundVnd).toBe(500_000)

    const xlsxBytes = xlsxFile([
      ["Col1", "Col2", "Col3", "Col4", "Col5"],
      [
        { date: "2026-11-01T08:00:00" },
        { n: "0" },
        { n: "2500000" },
        { n: "12500000" },
        `${validGv} SDT 0900000456 UNG HO`,
      ],
      [{ date: "2026-11-02T09:00:00" }, { n: "500000" }, { n: "0" }, { n: "12000000" }, "CHI MUA SACH VO"],
    ])
    const xlsxBlob = new File([Buffer.from(xlsxBytes)], "ocb-opaque.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
    const xlsxResult = await analyzeLocalStatementFile(xlsxBlob, { overrideLayout })
    expect(xlsxResult.layout.detectionMethod).toBe("ai-override")
    expect(xlsxResult.summary.balanceStatus).toBe("continuous")
    expect(xlsxResult.summary.matchedGvCount).toBe(1)

    // Rejects out-of-bounds, duplicate debit/credit, or overlapping balance indices cleanly
    for (const invalidCols of [
      { ...overrideLayout.columns, balance: 99 },
      { ...overrideLayout.columns, debit: 2, credit: 2 },
      { ...overrideLayout.columns, balance: 2 },
    ]) {
      expect(() =>
        analyzeStatementGrid(opaqueGrid, {
          sourceKind: "local_file",
          sourceLabel: "Tệp thử nghiệm",
          overrideLayout: { ...overrideLayout, columns: invalidCols },
        })
      ).toThrow(StatementCheckerError)
    }

    // Rejects foreign-currency statements even with overrideLayout
    const usdGrid = [
      ["Currency: USD"],
      ["Col1", "Col2", "Col3", "Col4", "Col5"],
      ["01/11/2026", "0", "100", "1100", `${validGv} USD TRANSFER`],
      ["02/11/2026", "50", "0", "1050", "USD FEE"],
    ]
    expect(() =>
      analyzeStatementGrid(usdGrid, {
        sourceKind: "local_file",
        sourceLabel: "USD test",
        overrideLayout: { ...overrideLayout, headerRowIndex: 1 },
      })
    ).toThrow(StatementCheckerError)
  })

  it("extracts PII-redacted previews via extractAnonymizedPreview", () => {
    const preview = extractAnonymizedPreview([
      ["Ngày", "Nội dung", "Số tiền"],
      ["01/11/2026", "NGUYEN A SDT 0900000123 CCCD 001200005678 TK 19030000112233", "2.000.000"],
    ])
    expect(preview.headers).toEqual(["Ngày", "Nội dung", "Số tiền"])
    expect(preview.sampleRows).toHaveLength(1)
    expect(preview.sampleRows[0][1]).not.toContain("0900000123")
    expect(preview.sampleRows[0][1]).not.toContain("001200005678")
    expect(preview.sampleRows[0][1]).not.toContain("19030000112233")
    expect(preview.sampleRows[0][1]).toContain("09****123")
    expect(preview.sampleRows[0][1]).toContain("0012****5678")
    expect(preview.sampleRows[0][1]).toContain("****2233")
  })
})
