import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildSyntheticPdf,
  createEncryptedPdfStub,
  createScannedImageOnlyPdf,
  createVietnameseBankStatementPdf,
} from "@/test/pdf-file"
import { xlsxFile } from "@/test/xlsx-file"

import {
  analyzeLocalStatementFile,
  analyzeSampleBank,
  analyzeStatementGrid,
  countStatementRowsByFilter,
  extractAnonymizedPreview,
  extractLocalStatementGrid,
  filterStatementRows,
  makeReferenceCode,
  MAX_PDF_STATEMENT_FILE_BYTES,
  MAX_STATEMENT_FILE_BYTES,
  STATEMENT_SAMPLE_PRESETS,
  StatementCheckerError,
  type DetectedBankLayout,
  type ParsedStatementRow,
  type PdfExtractionProgress,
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

  it("filters rows by status and diacritic-insensitive query using precomputed haystacks with safe synthetic fallback (DOS/Give#776)", () => {
    const mb = analyzeSampleBank("mb")
    expect(filterStatementRows(mb.rows, "matched_gv").length).toBe(mb.summary.matchedGvCount)
    expect(filterStatementRows(mb.rows, "unmatched_in").length).toBe(mb.summary.unmatchedInboundCount)
    expect(filterStatementRows(mb.rows, "outbound").length).toBe(mb.summary.outboundCount)

    // Precomputed searchTextMasked & searchTextRaw are populated once during analyzeStatementGrid
    for (const row of mb.rows) {
      expect(typeof row.searchTextMasked).toBe("string")
      expect(typeof row.searchTextRaw).toBe("string")
      expect(row.searchTextMasked).not.toContain("0900000123")
    }

    const searched = filterStatementRows(mb.rows, "all", "nguyen minh anh", true)
    expect(searched).toHaveLength(1)
    expect(searched[0].gvCodeKind).toBe("checksum")

    // Masked mode never matches raw redacted phone digits, while unmasked local mode matches raw digits
    expect(filterStatementRows(mb.rows, "all", "0900000123", true)).toHaveLength(0)
    expect(filterStatementRows(mb.rows, "all", "0900000123", false).length).toBeGreaterThanOrEqual(1)

    // Precomputed path performs zero NFD normalization on row fields during filterStatementRows
    const normalizeSpy = vi.spyOn(String.prototype, "normalize")
    try {
      const fastMatches = filterStatementRows(mb.rows, "all", "Nguyễn Minh Anh", true)
      expect(fastMatches).toHaveLength(1)
      // Called strictly once for the user's query string — zero times for any of the rows
      expect(normalizeSpy).toHaveBeenCalledTimes(1)
    } finally {
      normalizeSpy.mockRestore()
    }

    // Safe fallback when a synthetic test row omits precomputed searchTextMasked / searchTextRaw
    const syntheticRow: ParsedStatementRow = {
      ...mb.rows[0],
      rawDescription: "Đặng Quốc Bảo SDT 0911222333 ủng hộ",
      maskedDescription: "Đặng Quốc Bảo SDT 09****333 ủng hộ",
      searchTextMasked: undefined,
      searchTextRaw: undefined,
    }
    expect(filterStatementRows([syntheticRow], "all", "dang quoc bao", true)).toHaveLength(1)
    expect(filterStatementRows([syntheticRow], "all", "0911222333", true)).toHaveLength(0)
    expect(filterStatementRows([syntheticRow], "all", "0911222333", false)).toHaveLength(1)
  })

  it("analyzes a local CSV File object completely in memory and enforces size & format errors", async () => {
    const csv = STATEMENT_SAMPLE_PRESETS[0].csv
    const validFile = new File([csv], "saoke-mb-demo.csv", { type: "text/csv" })
    const result = await analyzeLocalStatementFile(validFile)
    expect(result.sourceKind).toBe("local_file")
    expect(result.fileName).toBe("saoke-mb-demo.csv")
    expect(result.layout.bankId).toBe("mb")
    expect(result.summary.balanceStatus).toBe("continuous")

    // Rejects unsupported .docx / .xls formats cleanly
    const docxFile = new File(["PK\x03\x04"], "saoke.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    })
    await expect(analyzeLocalStatementFile(docxFile)).rejects.toMatchObject({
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

describe("browser-local PDF statement extraction (DOS/Give#623)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("extracts multi-page Vietcombank PDF with Vietnamese diacritics, wrapped descriptions, split doc codes, continuous balance, and 0 network calls", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("PDF statement parser must never issue network requests")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const validGv1 = makeReferenceCode("7K2M9Q")
    const validGv2 = makeReferenceCode("3K8P4M")

    const pdfBytes = createVietnameseBankStatementPdf({
      preambleLines: [
        "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
        "SAO KÊ TÀI KHOẢN TIỀN GỬI THANH TOÁN (VND)",
      ],
      columns: [
        { label: ["Ngày giao dịch", "(Date)"], x: 36 },
        { label: ["Số CT", "(Doc No)"], x: 130 },
        { label: ["Số tiền", "ghi nợ"], x: 295, align: "right" },
        { label: ["Số tiền", "ghi có"], x: 395, align: "right" },
        { label: ["Số dư", "(VND)"], x: 505, align: "right" },
        { label: ["Nội dung chi tiết", "(Transactions in detail)"], x: 525 },
      ],
      rows: [
        [
          ["01/11/2026", "09:15:23", "5241.10001"],
          "",
          "0",
          "2.500.000",
          "12.500.000",
          [
            `Nguyễn Văn Mẫu ủng hộ nước sạch ${validGv1.slice(0, 5)}`,
            `${validGv1.slice(5)} SDT 0900000123 CCCD 001200005678`,
          ],
        ],
        [
          ["02/11/2026", "14:20:00"],
          "5241.10002",
          "0",
          "1.500.000",
          "14.000.000",
          ["Trần Thị Bình chuyển khoản", `ủng hộ ${validGv2} điểm trường`],
        ],
        ["03/11/2026", "5241.10003", "3.000.000", "0", "11.000.000", ["Chi giải ngân đợt 1", "mua vật tư xây lớp học"]],
        ["04/11/2026", "5241.10004", "0", "500.000", "11.500.000", "Ủng hộ tự do không có mã tham chiếu"],
      ],
      summaryRow: ["Tổng cộng", "", "3.000.000", "4.500.000", "11.500.000", ""],
      rowsPerPage: 2,
      repeatBannerOnPages: true,
      repeatHeaderOnPages: true,
      showPageNumbers: true,
      footerText: "Chứng từ điện tử in tự động - Hotline 1900545413 - www.vietcombank.com.vn",
    })

    const file = new File([Buffer.from(pdfBytes)], "sao-ke-vcb-thang-11.pdf", { type: "application/pdf" })
    const progressEvents: PdfExtractionProgress[] = []

    const result = await analyzeLocalStatementFile(file, {
      onProgress: (p) => progressEvents.push(p),
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(progressEvents).toEqual([
      { currentPage: 1, totalPages: 2 },
      { currentPage: 2, totalPages: 2 },
    ])
    expect(result.pdfMeta).toEqual({
      totalPages: 2,
      processedPages: 2,
      truncatedByPages: false,
    })
    expect(result.layout.bankId).toBe("vcb")
    expect(result.layout.bankBin).toBe("970436")
    expect(result.summary.totalRows).toBe(4)
    expect(result.summary.matchedGvCount).toBe(2)
    expect(result.summary.unmatchedInboundCount).toBe(1)
    expect(result.summary.outboundCount).toBe(1)
    expect(result.summary.totalInboundVnd).toBe(4_500_000)
    expect(result.summary.totalOutboundVnd).toBe(3_000_000)
    expect(result.summary.balanceStatus).toBe("continuous")
    expect(result.summary.balanceDiscrepancies).toEqual([])

    // Verify wrapped Vietnamese diacritics, split date+time, VCB doc code, GV checksum, and Decree 13 PII masking
    expect(result.rows[0].dateText).toBe("01/11/2026 09:15:23")
    expect(result.rows[0].refNo).toBe("5241.10001")
    expect(result.rows[0].primaryGvCode).toBe(validGv1)
    expect(result.rows[0].gvCodeKind).toBe("checksum")
    expect(result.rows[0].rawDescription).toContain("Nguyễn Văn Mẫu ủng hộ nước sạch")
    expect(result.rows[0].maskedDescription).toContain("09****123")
    expect(result.rows[0].maskedDescription).toContain("0012****5678")
    expect(result.rows[0].maskedDescription).not.toContain("0900000123")
    expect(result.rows[0].maskedDescription).not.toContain("001200005678")
    expect(result.rows[1].primaryGvCode).toBe(validGv2)
  })

  it("detects broken running balance discrepancies on MB Bank PDF statements", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("Zero network calls allowed")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const validGv = makeReferenceCode("5R9K2T")
    const pdfBytes = createVietnameseBankStatementPdf({
      preambleLines: ["NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK", "SAO KÊ TÀI KHOẢN THANH TOÁN"],
      columns: [
        { label: "Ngày giao dịch", x: 36 },
        { label: "Số bút toán", x: 130 },
        { label: "Phát sinh nợ", x: 300, align: "right" },
        { label: "Phát sinh có", x: 400, align: "right" },
        { label: "Số dư", x: 505, align: "right" },
        { label: "Nội dung giao dịch", x: 525 },
      ],
      rows: [
        ["05/11/2026", "FT26309MB01", "0", "3.000.000", "13.000.000", `${validGv} SDT 0900000456 ủng hộ`],
        // Tampered balance: expected 13,000,000 - 1,000,000 = 12,000,000, actual says 11,500,000 (-500,000 delta)
        ["06/11/2026", "FT26310MB02", "1.000.000", "0", "11.500.000", "Chi mua sách vở cho học sinh"],
      ],
    })

    const file = new File([Buffer.from(pdfBytes)], "saoke-mbbank.pdf", { type: "application/pdf" })
    const result = await analyzeLocalStatementFile(file)

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(result.layout.bankId).toBe("mb")
    expect(result.summary.balanceStatus).toBe("discrepancy")
    expect(result.summary.balanceDiscrepancies).toHaveLength(1)
    expect(result.summary.balanceDiscrepancies[0]).toEqual({
      rowNumber: 2,
      expectedVnd: 12_000_000,
      actualVnd: 11_500_000,
      deltaVnd: -500_000,
    })
    expect(result.rows[0].maskedDescription).toContain("09****456")
    expect(result.rows[0].maskedDescription).not.toContain("0900000456")
  })

  it("extracts multi-page BIDV and Agribank (47-bank NAPAS catalog) PDFs including headerless fallback", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("Zero network calls allowed")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const validGv = makeReferenceCode("6M4P8R")

    // BIDV multi-page statement
    const bidvPdf = createVietnameseBankStatementPdf({
      preambleLines: ["NGÂN HÀNG TMCP ĐẦU TƯ VÀ PHÁT TRIỂN VIỆT NAM - BIDV"],
      columns: [
        { label: "Ngày giao dịch", x: 36 },
        { label: "Số tham chiếu", x: 130 },
        { label: "Số tiền ghi nợ", x: 300, align: "right" },
        { label: "Số tiền ghi có", x: 400, align: "right" },
        { label: "Số dư", x: 505, align: "right" },
        { label: "Diễn giải", x: 525 },
      ],
      rows: [
        ["07/11/2026", "BIDV001", "0", "4.000.000", "14.000.000", `${validGv} ủng hộ mái ấm`],
        ["08/11/2026", "BIDV002", "1.500.000", "0", "12.500.000", "Thanh toán hóa đơn lương thực"],
        ["09/11/2026", "BIDV003", "0", "500.000", "13.000.000", "Chuyển khoản ủng hộ"],
      ],
      rowsPerPage: 2,
    })

    const bidvResult = await analyzeLocalStatementFile(
      new File([Buffer.from(bidvPdf)], "sao-ke-bidv.pdf", { type: "application/pdf" })
    )
    expect(bidvResult.layout.bankId).toBe("bidv")
    expect(bidvResult.layout.bankBin).toBe("970418")
    expect(bidvResult.summary.balanceStatus).toBe("continuous")
    expect(bidvResult.summary.totalRows).toBe(3)
    expect(bidvResult.pdfMeta?.totalPages).toBe(2)

    // Agribank (BIN 970405) headerless/cryptic PDF solved by content-math inference
    const agribankPdf = createVietnameseBankStatementPdf({
      preambleLines: ["NGÂN HÀNG NÔNG NGHIỆP VÀ PHÁT TRIỂN NÔNG THÔN - AGRIBANK"],
      columns: [
        { label: "C1", x: 36 },
        { label: "C2", x: 130 },
        { label: "C3", x: 295, align: "right" },
        { label: "C4", x: 395, align: "right" },
        { label: "C5", x: 505, align: "right" },
        { label: "C6", x: 525 },
      ],
      rows: [
        ["01/11/2026", "AGR01", "0", "2.000.000", "12.000.000", `${validGv} Nguyễn Văn Mẫu`],
        ["02/11/2026", "AGR02", "0", "3.000.000", "15.000.000", "Ủng hộ nước sạch miền Trung"],
        ["03/11/2026", "AGR03", "4.000.000", "0", "11.000.000", "Chi mua thiết bị lọc nước"],
        ["04/11/2026", "AGR04", "0", "1.000.000", "12.000.000", "Ủng hộ thêm đợt 2"],
      ],
    })

    const agribankFile = new File([Buffer.from(agribankPdf)], "agribank.pdf", { type: "application/pdf" })
    const rawGrid = await extractLocalStatementGrid(agribankFile)
    expect(rawGrid.grid.length).toBeGreaterThanOrEqual(5)
    expect(rawGrid.pdfMeta).toEqual({ totalPages: 1, processedPages: 1, truncatedByPages: false })

    const agribankResult = await analyzeLocalStatementFile(agribankFile)
    expect(agribankResult.layout.bankId).toBe("agribank")
    expect(agribankResult.layout.bankBin).toBe("970405")
    expect(agribankResult.layout.detectionMethod).toBe("content-math")
    expect(agribankResult.summary.balanceStatus).toBe("continuous")
    expect(agribankResult.summary.matchedGvCount).toBe(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("rejects scanned PDFs, encrypted PDFs, spoofed .pdf bytes, oversized >15 MB PDFs, foreign currency PDFs, and AbortSignal", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("Zero network calls allowed")
    })
    vi.stubGlobal("fetch", fetchSpy)

    // 1. Scanned / image-only PDF -> PDF_SCANNED_NO_TEXT
    const scannedPdf = createScannedImageOnlyPdf(2)
    await expect(
      analyzeLocalStatementFile(new File([Buffer.from(scannedPdf)], "scan.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ code: "PDF_SCANNED_NO_TEXT" })

    // 2. Encrypted PDF -> PDF_ENCRYPTED
    const encryptedPdf = createEncryptedPdfStub()
    await expect(
      analyzeLocalStatementFile(new File([Buffer.from(encryptedPdf)], "locked.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ code: "PDF_ENCRYPTED" })

    // 3. Spoofed .pdf without %PDF- magic bytes -> UNSUPPORTED_FORMAT
    const spoofedPdf = new File(["NOT A REAL PDF FILE CONTENT"], "fake.pdf", { type: "application/pdf" })
    await expect(analyzeLocalStatementFile(spoofedPdf)).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT" })

    // 4. Oversized > 15 MB PDF -> FILE_TOO_LARGE (both via File and direct extractPdfStatementGrid)
    const hugeBytes = new Uint8Array(MAX_PDF_STATEMENT_FILE_BYTES + 1)
    const hugePdf = new File([hugeBytes], "huge.pdf", {
      type: "application/pdf",
    })
    await expect(analyzeLocalStatementFile(hugePdf)).rejects.toMatchObject({ code: "FILE_TOO_LARGE" })

    const { extractPdfStatementGrid } = await import("./pdf-parser")
    await expect(extractPdfStatementGrid(hugeBytes)).rejects.toMatchObject({ code: "FILE_TOO_LARGE" })
    await expect(extractPdfStatementGrid(new Uint8Array(0))).rejects.toMatchObject({ code: "EMPTY_FILE" })

    // 5. Foreign currency PDF -> UNSUPPORTED_FORMAT
    const usdPdf = createVietnameseBankStatementPdf({
      preambleLines: ["VIETCOMBANK STATEMENT", "Currency: USD"],
      columns: [
        { label: "Date", x: 36 },
        { label: "Debit", x: 220, align: "right" },
        { label: "Credit", x: 320, align: "right" },
        { label: "Balance", x: 420, align: "right" },
        { label: "Description", x: 450 },
      ],
      rows: [
        ["01/11/2026", "0", "500", "1500", "USD INBOUND"],
        ["02/11/2026", "100", "0", "1400", "USD OUTBOUND"],
      ],
    })
    await expect(
      analyzeLocalStatementFile(new File([Buffer.from(usdPdf)], "usd.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT" })

    // 5b. Foreign currency headerless PDF with "Currency: USD" on the sole preamble row -> UNSUPPORTED_FORMAT
    const headerlessUsdPdf = buildSyntheticPdf([
      {
        width: 842,
        height: 595,
        texts: [
          { text: "VIETCOMBANK STATEMENT - Currency: USD", x: 36, y: 550, fontSize: 10 },
          // Headerless rows with valid continuous balances so inferColumnsFromContent sets headerRowIndex=0, headers=[]
          { text: "01/11/2026", x: 36, y: 510, fontSize: 9 },
          { text: "0", x: 220, y: 510, fontSize: 9 },
          { text: "2.000.000", x: 310, y: 510, fontSize: 9 },
          { text: "12.000.000", x: 420, y: 510, fontSize: 9 },
          { text: "Inbound wire transfer 1", x: 520, y: 510, fontSize: 9 },

          { text: "02/11/2026", x: 36, y: 490, fontSize: 9 },
          { text: "500.000", x: 220, y: 490, fontSize: 9 },
          { text: "0", x: 310, y: 490, fontSize: 9 },
          { text: "11.500.000", x: 420, y: 490, fontSize: 9 },
          { text: "Outbound wire transfer 2", x: 520, y: 490, fontSize: 9 },

          { text: "03/11/2026", x: 36, y: 470, fontSize: 9 },
          { text: "0", x: 220, y: 470, fontSize: 9 },
          { text: "1.000.000", x: 310, y: 470, fontSize: 9 },
          { text: "12.500.000", x: 420, y: 470, fontSize: 9 },
          { text: "Inbound wire transfer 3", x: 520, y: 470, fontSize: 9 },

          { text: "04/11/2026", x: 36, y: 450, fontSize: 9 },
          { text: "0", x: 220, y: 450, fontSize: 9 },
          { text: "500.000", x: 310, y: 450, fontSize: 9 },
          { text: "13.000.000", x: 420, y: 450, fontSize: 9 },
          { text: "Inbound wire transfer 4", x: 520, y: 450, fontSize: 9 },
        ],
      },
    ])
    await expect(
      analyzeLocalStatementFile(
        new File([Buffer.from(headerlessUsdPdf)], "headerless-usd.pdf", { type: "application/pdf" })
      )
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT" })

    // 6. Pre-aborted AbortSignal -> ABORTED
    const validPdf = createVietnameseBankStatementPdf({
      preambleLines: ["MB BANK"],
      columns: [
        { label: "Ngày giao dịch", x: 36 },
        { label: "Phát sinh nợ", x: 250, align: "right" },
        { label: "Phát sinh có", x: 350, align: "right" },
        { label: "Số dư", x: 450, align: "right" },
        { label: "Nội dung", x: 470 },
      ],
      rows: [
        ["01/11/2026", "0", "1.000.000", "2.000.000", "Row 1"],
        ["02/11/2026", "0", "1.000.000", "3.000.000", "Row 2"],
        ["03/11/2026", "0", "1.000.000", "4.000.000", "Row 3"],
      ],
      rowsPerPage: 1,
    })
    const validPdfFile = new File([Buffer.from(validPdf)], "abort-test.pdf", { type: "application/pdf" })

    const preAborted = new AbortController()
    preAborted.abort()
    await expect(analyzeLocalStatementFile(validPdfFile, { signal: preAborted.signal })).rejects.toMatchObject({
      code: "ABORTED",
    })

    // 7. Mid-extraction AbortSignal (abort after page 1 of 3) -> ABORTED
    const midAbort = new AbortController()
    await expect(
      analyzeLocalStatementFile(validPdfFile, {
        signal: midAbort.signal,
        onProgress: (p) => {
          if (p.currentPage === 1) midAbort.abort()
        },
      })
    ).rejects.toMatchObject({ code: "ABORTED" })

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("supports overrideLayout on PDF statements (AI-assisted / manual column mapping) while preserving pdfMeta", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("Zero network calls allowed")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const validGv = makeReferenceCode("9Q3W7E")
    const customPdf = createVietnameseBankStatementPdf({
      preambleLines: ["SAO KÊ NGÂN HÀNG ĐẶC THÙ"],
      columns: [
        { label: "X1", x: 36 },
        { label: "X2", x: 140 },
        { label: "X3", x: 290, align: "right" },
        { label: "X4", x: 390, align: "right" },
        { label: "X5", x: 495, align: "right" },
        { label: "X6", x: 520 },
      ],
      rows: [
        ["10/11/2026", "REF01", "0", "2.500.000", "12.500.000", `${validGv} Ủng hộ đợt đặc biệt`],
        ["11/11/2026", "REF02", "500.000", "0", "12.000.000", "Chi mua nhu yếu phẩm"],
      ],
    })

    const file = new File([Buffer.from(customPdf)], "custom-layout.pdf", { type: "application/pdf" })
    const raw = await extractLocalStatementGrid(file)
    const headerRowIndex = raw.grid.findIndex((row) => row.includes("X1"))
    expect(headerRowIndex).toBeGreaterThanOrEqual(0)

    const overrideLayout: DetectedBankLayout = {
      bankId: "generic",
      bankName: "Sao kê ngân hàng (AI gợi ý)",
      bankBin: null,
      headerRowIndex,
      headers: raw.grid[headerRowIndex],
      columns: {
        date: 0,
        ref: 1,
        debit: 2,
        credit: 3,
        amount: null,
        balance: 4,
        description: 5,
        counterpartyName: null,
        counterpartyAccount: null,
      },
      confidence: "medium",
      detectionMethod: "ai-override",
    }

    const result = await analyzeLocalStatementFile(file, { overrideLayout })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(result.layout.detectionMethod).toBe("ai-override")
    expect(result.summary.totalRows).toBe(2)
    expect(result.summary.totalInboundVnd).toBe(2_500_000)
    expect(result.summary.totalOutboundVnd).toBe(500_000)
    expect(result.summary.balanceStatus).toBe("continuous")
    expect(result.summary.matchedGvCount).toBe(1)
    expect(result.rows[0].primaryGvCode).toBe(validGv)
    expect(result.pdfMeta).toEqual({
      totalPages: 1,
      processedPages: 1,
      truncatedByPages: false,
    })
  })
})
