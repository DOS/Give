import { createHash } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildReconciliationPrintModel,
  buildRedactedStatementCsv,
  computeFileSha256Hex,
  computeStatementPeriod,
  deriveStatementPeriodLabel,
  extractCanonicalStatementDates,
  formatCanonicalStatementDate,
  MAX_PRINT_DISCREPANCY_ROWS,
  parseFirstCanonicalStatementDate,
  REDACTED_STATEMENT_CSV_HEADERS,
  scrubDecree13ExportText,
  STATEMENT_CHECKER_CANONICAL_URL,
  STATEMENT_PERIOD_FALLBACK_LABEL,
  ZERO_MEMO_UNMATCHED_LABEL,
} from "./export"
import { analyzeSampleBank, analyzeStatementCsv, analyzeStatementGrid } from "./index"
import { makeReferenceCode } from "./reconciliation-matcher"
import type { ParsedStatementRow, StatementCheckResult } from "./types"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("computeFileSha256Hex (DOS/Give#797)", () => {
  it("computes exact lowercase 64-char SHA-256 hex for UTF-8 CSV bytes, PDF bytes, and empty buffers", async () => {
    const csvPayload = "Ngày GD,Ghi nợ,Ghi có,Số dư,Nội dung\n16/12/2026,0,2.500.000,12.500.000,Ủng hộ đồng bào\n"
    const csvBytes = new TextEncoder().encode(csvPayload)
    const expectedCsvHex = createHash("sha256").update(csvBytes).digest("hex")

    const arrayBuffer = csvBytes.buffer.slice(csvBytes.byteOffset, csvBytes.byteOffset + csvBytes.byteLength)
    expect(await computeFileSha256Hex(arrayBuffer)).toBe(expectedCsvHex)
    expect(await computeFileSha256Hex(csvBytes)).toBe(expectedCsvHex)

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x00, 0xff, 0x7f])
    const expectedPdfHex = createHash("sha256").update(pdfBytes).digest("hex")
    expect(await computeFileSha256Hex(pdfBytes)).toBe(expectedPdfHex)

    expect(await computeFileSha256Hex(new ArrayBuffer(0))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    )
  })

  it("returns null gracefully without throwing when Web Crypto subtle.digest is unavailable or fails", async () => {
    vi.stubGlobal("crypto", undefined)
    expect(await computeFileSha256Hex(new ArrayBuffer(8))).toBeNull()

    vi.stubGlobal("crypto", { subtle: undefined })
    expect(await computeFileSha256Hex(new ArrayBuffer(8))).toBeNull()

    vi.stubGlobal("crypto", {
      subtle: {
        digest: vi.fn().mockRejectedValue(new Error("WebCrypto unavailable in non-secure context")),
      },
    })
    expect(await computeFileSha256Hex(new ArrayBuffer(8))).toBeNull()

    vi.stubGlobal("crypto", {
      subtle: {
        digest: vi.fn().mockResolvedValue(new ArrayBuffer(16)),
      },
    })
    expect(await computeFileSha256Hex(new ArrayBuffer(8))).toBeNull()

    vi.unstubAllGlobals()
    expect(await computeFileSha256Hex("not-a-buffer" as unknown as ArrayBuffer)).toBeNull()
  })
})

describe("buildRedactedStatementCsv Decree 13 & Excel formula invariants (DOS/Give#797)", () => {
  it("always serializes masked PII and sanitized filename, never leaking raw phones, CCCDs, accounts, emails, names, or local filename", () => {
    const gvCode = makeReferenceCode("5H9K2M")
    const csvInput = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Tên người chuyển,Tài khoản đối ứng,Nội dung giao dịch",
      `10/12/2026,VCB01,0,3.500.000,13.500.000,"NGUYEN VAN BI MAT",19034567890123,"${gvCode} NGUYEN VAN BI MAT 0912345678 CCCD 079123456789 STK 19034567890123 donor.secret@give.vn"`,
      '11/12/2026,VCB02,1.500.000,0,12.000.000,"CONG TY VAT TU Y TE",0071009876543,"Chi mua vật tư +84 987 654 321"',
    ].join("\n")

    const result = analyzeStatementCsv(csvInput, {
      sourceKind: "local_file",
      sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
      fileName: "sao-ke-nguyen-van-bi-mat-0912345678-19034567890123.pdf",
    })

    const fixedNow = new Date("2026-12-16T10:30:00Z")
    const exported = buildRedactedStatementCsv(result, { now: fixedNow })

    expect(exported.rowCount).toBe(2)
    expect(exported.filename).toBe("sao-ke-da-che-pii-vietcombank-2026-12-16.csv")
    expect(exported.csv.startsWith("\uFEFF")).toBe(true)

    const lines = exported.csv.slice(1).split("\r\n")
    expect(REDACTED_STATEMENT_CSV_HEADERS[5]).toBe("Nội dung đã che dữ liệu cá nhân")
    expect(lines[0]).toBe(REDACTED_STATEMENT_CSV_HEADERS.join(","))
    expect(lines[0]).toContain("Nội dung đã che dữ liệu cá nhân")
    expect(exported.csv).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )
    expect(lines).toHaveLength(3)

    // CRITICAL PRIVACY INVARIANT: ZERO raw PII or local filename anywhere in CSV or download filename
    const combinedOutput = `${exported.filename}\n${exported.csv}`
    expect(combinedOutput).not.toContain("0912345678")
    expect(combinedOutput).not.toContain("987 654 321")
    expect(combinedOutput).not.toContain("0987654321")
    expect(combinedOutput).not.toContain("079123456789")
    expect(combinedOutput).not.toContain("19034567890123")
    expect(combinedOutput).not.toContain("0071009876543")
    expect(combinedOutput).not.toContain("donor.secret@give.vn")
    expect(combinedOutput).not.toContain("CONG TY VAT TU Y TE")
    expect(combinedOutput).not.toContain("sao-ke-nguyen-van-bi-mat")

    // Masked tokens, allowlisted GV codes, directions, and exact VND integers ARE preserved
    expect(exported.csv).toContain(gvCode)
    expect(exported.csv).toContain("09****678")
    expect(exported.csv).toContain("09****321")
    expect(exported.csv).toContain("0791****6789")
    expect(exported.csv).toContain("****0123")
    expect(exported.csv).toContain("****6543")
    expect(exported.csv).toContain("[đã ẩn email]")
    expect(lines[1]).toContain("10/12/2026,Tiền vào,3500000,13500000,")
    expect(lines[2]).toContain("11/12/2026,Tiền ra,1500000,12000000,,")
  })

  it("enforces defense-in-depth scrubbing and neutralizes Excel/LibreOffice formula injection (=, +, -, @, tab, cr)", () => {
    const base = analyzeSampleBank("mb")
    const poisonedRows: ParsedStatementRow[] = [
      {
        ...base.rows[0],
        dateText: "12/12/2026",
        direction: "in",
        amountVnd: 500_000,
        balanceVnd: -25_000,
        gvCodes: ["=CMD|'/C calc'!A0", "GV-DEMO-797"],
        primaryGvCode: "=CMD|'/C calc'!A0",
        rawDescription: "=CMD|'/C calc'!A0 0912345678",
        maskedDescription: "=CMD|'/C calc'!A0 0912345678 leak@example.com",
        counterpartyName: "TEN DOI UNG BI MAT",
        counterpartyAccountRaw: "19034567890123",
        counterpartyAccountMasked: "19034567890123",
      },
      {
        ...base.rows[1],
        dateText: "+13/12/2026",
        direction: "out",
        amountVnd: 200_000,
        balanceVnd: null,
        gvCodes: [],
        primaryGvCode: null,
        rawDescription: "\t=SUM(A1:A2)",
        maskedDescription: "\t=SUM(A1:A2) CCCD 079123456789",
        counterpartyName: "NGUYEN BI MAT",
        counterpartyAccountRaw: "NGUYEN BI MAT",
        counterpartyAccountMasked: "NGUYEN BI MAT",
      },
      {
        ...base.rows[2],
        dateText: "14/12/2026",
        direction: "in",
        amountVnd: 100_000,
        balanceVnd: 75_000,
        gvCodes: [],
        primaryGvCode: null,
        rawDescription: "@SUM(A1:A2)",
        maskedDescription: "+SUM(A1:A2) @SUM(A1:A2) -100",
        counterpartyAccountRaw: "******7890",
        counterpartyAccountMasked: "******7890",
      },
      {
        ...base.rows[0],
        dateText: "15/12/2026",
        direction: "in",
        amountVnd: 50_000,
        balanceVnd: 125_000,
        gvCodes: [],
        primaryGvCode: null,
        rawDescription: "@ALERT(1)",
        maskedDescription: "@ALERT(1)",
        counterpartyAccountRaw: null,
        counterpartyAccountMasked: null,
      },
    ]

    const customResult: StatementCheckResult = {
      ...base,
      sourceKind: "sample",
      fileName: "secret-local-file-0912345678.csv",
      rows: poisonedRows,
    }

    const exported = buildRedactedStatementCsv(customResult, {
      now: new Date("2026-12-16T20:00:00+07:00"),
    })

    expect(exported.filename).toBe("sao-ke-mau-da-che-pii-mb-bank-2026-12-16.csv")
    expect(exported.csv).not.toContain("0912345678")
    expect(exported.csv).not.toContain("079123456789")
    expect(exported.csv).not.toContain("19034567890123")
    expect(exported.csv).not.toContain("leak@example.com")
    expect(exported.csv).not.toContain("NGUYEN BI MAT")
    expect(exported.csv).not.toContain("TEN DOI UNG BI MAT")

    // Formula triggers are prefixed with apostrophe (') by @/lib/csv, dates normalize to canonical DD/MM/YYYY, and non-GV codes are dropped
    expect(exported.csv).toContain("'-25000")
    expect(exported.csv).toContain(",GV-DEMO-797,")
    expect(exported.csv).toContain("'=CMD|'/C calc'!A0 09****678 [đã ẩn email]")
    expect(exported.csv).toContain("\r\n13/12/2026,Tiền ra,")
    expect(exported.csv).not.toContain("+13/12/2026")
    expect(exported.csv).toContain("'\t=SUM(A1:A2) CCCD 0791****6789")
    expect(exported.csv).toContain("'+SUM(A1:A2) @SUM(A1:A2) -100")
    expect(exported.csv).toContain("'@ALERT(1)")
    expect(exported.csv).toContain(",****0123")
    expect(exported.csv).toContain(",******7890")

    expect(scrubDecree13ExportText("Liên hệ a@b.vn hoặc 0901234567")).toBe("Liên hệ [đã ẩn email] hoặc 09****567")
  })

  it("enforces canonical date-only emission so mis-mapped personal-name columns never leak into CSV dates, period headers, or A4 discrepancy rows (DOS/Give#807)", () => {
    expect(formatCanonicalStatementDate("5/9/2026")).toBe("05/09/2026")
    expect(formatCanonicalStatementDate("15-11-2026 08:05:09")).toBe("15/11/2026 08:05:09")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00Z")).toBe("03/12/2026 21:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T18:30:00Z")).toBe("04/12/2026 01:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T23:15:09+07:00")).toBe("03/12/2026 23:15:09")
    expect(formatCanonicalStatementDate("2026-12-03T20:15-0500")).toBe("04/12/2026 08:15")
    expect(formatCanonicalStatementDate("07.11.26 2:15 PM")).toBe("07/11/2026 14:15")
    expect(formatCanonicalStatementDate("07.11.26 2:15 PMZ")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+99:99")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+15:00")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+07:60")).toBe("—")
    expect(formatCanonicalStatementDate("15/11/20261")).toBe("—")
    expect(formatCanonicalStatementDate("15/11/1899")).toBe("—")
    expect(formatCanonicalStatementDate("10.12.25.99")).toBe("—")
    expect(formatCanonicalStatementDate("31/02/2026")).toBe("—")
    expect(formatCanonicalStatementDate("NGUYEN VAN BI MAT")).toBe("—")
    expect(formatCanonicalStatementDate("")).toBe("—")
    expect(deriveStatementPeriodLabel([], "01/11/2026-07/11/2026")).toBe("01/11/2026 – 07/11/2026")

    const base = analyzeSampleBank("mb")
    const misMappedRows: ParsedStatementRow[] = [
      {
        ...base.rows[0],
        rowNumber: 1,
        dateText: "NGUYEN VAN BI MAT",
        direction: "in",
        amountVnd: 1_000_000,
        balanceVnd: 11_000_000,
        maskedDescription: "Ung ho quy",
      },
      {
        ...base.rows[1],
        rowNumber: 2,
        dateText: "TRAN THI AN DANH 31/02/2026",
        direction: "in",
        amountVnd: 2_000_000,
        balanceVnd: 15_000_000,
        maskedDescription: "Ung ho dot 2",
      },
    ]

    expect(deriveStatementPeriodLabel(misMappedRows, "LE VAN KHAC")).toBe(STATEMENT_PERIOD_FALLBACK_LABEL)

    const misMappedResult: StatementCheckResult = {
      ...base,
      sourceKind: "local_file",
      rows: misMappedRows,
      summary: {
        ...base.summary,
        totalRows: 2,
        balanceStatus: "discrepancy",
        balanceCheckedTransitions: 1,
        balanceDiscrepancies: [
          {
            rowNumber: 2,
            expectedVnd: 13_000_000,
            actualVnd: 15_000_000,
            deltaVnd: 2_000_000,
          },
        ],
      },
    }

    const csvExport = buildRedactedStatementCsv(misMappedResult, {
      now: new Date("2026-12-16T10:00:00Z"),
    })
    expect(csvExport.csv).not.toContain("NGUYEN VAN BI MAT")
    expect(csvExport.csv).not.toContain("TRAN THI AN DANH")
    const csvLines = csvExport.csv.slice(1).split("\r\n")
    expect(csvLines[1].startsWith("—,Tiền vào,1000000,11000000,")).toBe(true)
    expect(csvLines[2].startsWith("—,Tiền vào,2000000,15000000,")).toBe(true)

    const printModel = buildReconciliationPrintModel(misMappedResult, {
      printedAt: new Date("2026-12-16T10:00:00Z"),
      samplePeriodLabel: "PHAM VAN LEAK",
    })
    expect(printModel.periodLabel).toBe(STATEMENT_PERIOD_FALLBACK_LABEL)
    expect(printModel.discrepancies).toHaveLength(1)
    expect(printModel.discrepancies[0].dateText).toBe("—")
    expect(JSON.stringify(printModel)).not.toContain("NGUYEN VAN BI MAT")
    expect(JSON.stringify(printModel)).not.toContain("TRAN THI AN DANH")
    expect(JSON.stringify(printModel)).not.toContain("PHAM VAN LEAK")
  })

  it("supports strict Zero-Memo CSV export mode replacing all free-text bank memos with canonical GV or unmatched placeholders (DOS/Give#807)", () => {
    const gvCode1 = makeReferenceCode("4K7M2P")
    const gvCode2 = makeReferenceCode("9R3T6W")
    const base = analyzeSampleBank("vcb")
    const rows: ParsedStatementRow[] = [
      {
        ...base.rows[0],
        dateText: "10/12/2026 09:15",
        direction: "in",
        amountVnd: 1_500_000,
        balanceVnd: 11_500_000,
        gvCodes: [gvCode1, gvCode2],
        primaryGvCode: gvCode1,
        rawDescription: `NGUYEN VAN A CHUYEN TIEN ${gvCode1} ${gvCode2}`,
        maskedDescription: `NGUYEN VAN A CHUYEN TIEN ${gvCode1} ${gvCode2}`,
      },
      {
        ...base.rows[1],
        dateText: "11/12/2026",
        direction: "in",
        amountVnd: 500_000,
        balanceVnd: 12_000_000,
        gvCodes: ["=FAKE_CODE"],
        primaryGvCode: "=FAKE_CODE",
        rawDescription: "TRAN THI B UNG HO KHONG GHI MA",
        maskedDescription: "TRAN THI B UNG HO KHONG GHI MA",
      },
      {
        ...base.rows[2],
        dateText: "12/12/2026",
        direction: "out",
        amountVnd: 800_000,
        balanceVnd: 11_200_000,
        gvCodes: [],
        primaryGvCode: null,
        rawDescription: "CHI MUA GAO CONG TY LUONG THUC MIEN TRUNG",
        maskedDescription: "CHI MUA GAO CONG TY LUONG THUC MIEN TRUNG",
      },
    ]

    const result: StatementCheckResult = {
      ...base,
      sourceKind: "local_file",
      rows,
    }

    const exported = buildRedactedStatementCsv(result, {
      now: new Date("2026-12-16T10:00:00Z"),
      zeroMemo: true,
    })

    expect(exported.csv).toContain(`[Đã ẩn lời nhắn — Mã đối soát: ${gvCode1} ${gvCode2}]`)
    expect(exported.csv).toContain(ZERO_MEMO_UNMATCHED_LABEL)
    expect(exported.csv).not.toContain("NGUYEN VAN A")
    expect(exported.csv).not.toContain("TRAN THI B")
    expect(exported.csv).not.toContain("CONG TY LUONG THUC MIEN TRUNG")
    expect(exported.csv).not.toContain("FAKE_CODE")
  })

  it("restricts local-file CSV GV code column (both standard & Zero-Memo) to checksum-valid GV codes and rejects PII-bearing GV-DEMO-* everywhere (DOS/Give#818)", () => {
    const validGv = makeReferenceCode("6P3W8M")
    const invalidChecksumGv = `GV4K7M2${validGv.endsWith("P") ? "Q" : "P"}`
    const base = analyzeSampleBank("mb")
    const rowsWithDemoAndInvalid: ParsedStatementRow[] = [
      {
        ...base.rows[0],
        dateText: "10/12/2026 09:00",
        direction: "in",
        amountVnd: 1_200_000,
        balanceVnd: 11_200_000,
        gvCodes: ["GV-DEMO-204", "GV-DEMO-0912345678", "GV-DEMO-TK123456", validGv, invalidChecksumGv],
        primaryGvCode: "GV-DEMO-204",
        rawDescription: `GV-DEMO-204 ${validGv} NGUYEN VAN BI MAT`,
        maskedDescription: `GV-DEMO-204 ${validGv} NGUYEN VAN BI MAT`,
      },
      {
        ...base.rows[1],
        dateText: "11/12/2026 10:00",
        direction: "in",
        amountVnd: 800_000,
        balanceVnd: 12_000_000,
        gvCodes: ["GV-DEMO-SECRET99", "GV-DEMO-0912345678", invalidChecksumGv],
        primaryGvCode: "GV-DEMO-0912345678",
        rawDescription: "GV-DEMO-SECRET99 TRAN THI AN DANH",
        maskedDescription: "GV-DEMO-SECRET99 TRAN THI AN DANH",
      },
    ]

    const localZeroMemoExport = buildRedactedStatementCsv(
      {
        ...base,
        sourceKind: "local_file",
        rows: rowsWithDemoAndInvalid,
      },
      {
        now: new Date("2026-12-16T10:00:00Z"),
        zeroMemo: true,
      }
    )

    expect(localZeroMemoExport.csv).toContain(`,${validGv},[Đã ẩn lời nhắn — Mã đối soát: ${validGv}],`)
    expect(localZeroMemoExport.csv).toContain(`,,${ZERO_MEMO_UNMATCHED_LABEL},`)
    expect(localZeroMemoExport.csv).not.toContain("GV-DEMO-204")
    expect(localZeroMemoExport.csv).not.toContain("GV-DEMO-SECRET99")
    expect(localZeroMemoExport.csv).not.toContain("0912345678")
    expect(localZeroMemoExport.csv).not.toContain("TK123456")
    expect(localZeroMemoExport.csv).not.toContain(invalidChecksumGv)

    // Standard local-file CSV (zeroMemo: false) ALSO withholds GV-DEMO-* from Column 5 (Mã đối chiếu GV)
    const localStandardExport = buildRedactedStatementCsv(
      {
        ...base,
        sourceKind: "local_file",
        rows: rowsWithDemoAndInvalid,
      },
      {
        now: new Date("2026-12-16T10:00:00Z"),
        zeroMemo: false,
      }
    )
    expect(localStandardExport.csv).toContain(`,${validGv},GV-DEMO-204 ${validGv} NGUYEN VAN BI MAT,`)
    expect(localStandardExport.csv).toContain(",,GV-DEMO-SECRET99 TRAN THI AN DANH,")
    expect(localStandardExport.csv).not.toContain("0912345678")
    expect(localStandardExport.csv).not.toContain("TK123456")

    // End-to-end local CSV with glued/PII GV-DEMO-* memos leaks ZERO PII in standard or Zero-Memo CSV
    const gluedPiiCsv = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
      '12/12/2026,VCB01,0,1.000.000,11.000.000,"GV-DEMO-0912345678 -GV-DEMO-0987654321 HÀGV-DEMO-0901234567 GV-DEMO-TK123456"',
    ].join("\n")
    const gluedPiiLocal = analyzeStatementCsv(gluedPiiCsv, {
      sourceKind: "local_file",
      sourceLabel: "Tệp cục bộ",
    })
    expect(gluedPiiLocal.rows[0].gvCodes).toEqual([])
    expect(gluedPiiLocal.rows[0].primaryGvCode).toBeNull()
    const gluedPiiStandardCsv = buildRedactedStatementCsv(gluedPiiLocal, {
      now: new Date("2026-12-16T10:00:00Z"),
      zeroMemo: false,
    })
    expect(gluedPiiStandardCsv.csv).not.toContain("0912345678")
    expect(gluedPiiStandardCsv.csv).not.toContain("0987654321")
    expect(gluedPiiStandardCsv.csv).not.toContain("0901234567")
    expect(gluedPiiStandardCsv.csv).not.toContain("TK123456")

    const sampleExport = buildRedactedStatementCsv(
      {
        ...base,
        sourceKind: "sample",
        rows: rowsWithDemoAndInvalid,
      },
      {
        now: new Date("2026-12-16T10:00:00Z"),
        zeroMemo: true,
      }
    )

    expect(sampleExport.csv).toContain(
      `,GV-DEMO-204 ${validGv},[Đã ẩn lời nhắn — Mã đối soát: GV-DEMO-204 ${validGv}],`
    )
    expect(sampleExport.csv).toContain(",GV-DEMO-SECRET99,[Đã ẩn lời nhắn — Mã đối soát: GV-DEMO-SECRET99],")
    expect(sampleExport.csv).not.toContain("0912345678")
    expect(sampleExport.csv).not.toContain("TK123456")
    expect(sampleExport.csv).not.toContain(invalidChecksumGv)
  })

  it("converts valid ISO 8601 ±HH and ±HH(:?)MM offsets to Vietnam time while failing closed to '—' on malformed or truncated offsets (DOS/Give#818)", () => {
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+07:")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-05:")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-05:0")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+7")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-5")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 +07:")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 -05:")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 +")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 -")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+14:30")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+15")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-15")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00.")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03T14:")).toBe("—")
    expect(formatCanonicalStatementDate("2026-12-03+07:")).toBe("—")

    // Valid Z, ±HH:MM, ±HHMM, and ±HH hour-only offsets convert accurately to Vietnam time (GMT+7)
    expect(formatCanonicalStatementDate("2026-04-01T10:00:00+07")).toBe("01/04/2026 10:00:00")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-05")).toBe("04/12/2026 02:30:00")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 +07")).toBe("03/12/2026 14:30:00")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 -05")).toBe("04/12/2026 02:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+00")).toBe("03/12/2026 21:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00+07:00")).toBe("03/12/2026 14:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00-05:00")).toBe("04/12/2026 02:30:00")
    expect(formatCanonicalStatementDate("2026-12-03 14:30:00 -05:00")).toBe("04/12/2026 02:30:00")
    expect(formatCanonicalStatementDate("2026-12-03T14:30:00.250Z")).toBe("03/12/2026 21:30:00")
  })
})

describe("buildReconciliationPrintModel A4 report builder (DOS/Give#797)", () => {
  it("derives date range across newest-first rows, normalizes SHA-256, formats GMT+7 timestamp, and generates canonical QR", () => {
    const gvCode = makeReferenceCode("8P3R6W")
    const newestFirstGrid = [
      ["NGÂN HÀNG TMCP ĐẦU TƯ VÀ PHÁT TRIỂN VIỆT NAM - BIDV"],
      ["Ngày GD", "Số CT", "Ghi nợ", "Ghi có", "Số dư", "Nội dung"],
      ["15/11/2026 14:20", "BIDV03", "500.000", "0", "14.500.000", "Chi mua chăn ấm"],
      ["08/11/2026 09:05", "BIDV02", "0", "3.000.000", "15.000.000", `${gvCode} TRAN THI B 0912345678`],
      ["01/11/2026 08:00", "BIDV01", "0", "2.000.000", "12.000.000", "Ủng hộ đầu kỳ"],
    ]

    const result = analyzeStatementGrid(newestFirstGrid, {
      sourceKind: "local_file",
      sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
      fileName: "bidv-private-filename-0912345678.pdf",
      truncatedByParser: true,
      pdfMeta: {
        totalPages: 180,
        processedPages: 150,
        truncatedByPages: true,
      },
    })

    const rawSha = "ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789"
    const printedAt = new Date("2026-12-16T08:05:00.000Z") // 15:05 16/12/2026 in Asia/Ho_Chi_Minh

    const model = buildReconciliationPrintModel(result, {
      sha256Hex: rawSha,
      printedAt,
      fileKind: "pdf",
    })

    expect(model.bankName).toBe("BIDV")
    expect(model.bankBin).toBe("970418")
    expect(model.bankDisplay).toBe("BIDV (BIN 970418)")
    expect(model.periodLabel).toBe("01/11/2026 – 15/11/2026")
    expect(model.totalRows).toBe(3)
    expect(model.inboundCount).toBe(2)
    expect(model.outboundCount).toBe(1)
    expect(model.totalInboundVnd).toBe(5_000_000)
    expect(model.totalOutboundVnd).toBe(500_000)
    expect(model.matchedGvCount).toBe(1)
    expect(model.matchedGvVnd).toBe(3_000_000)
    expect(model.unmatchedInboundCount).toBe(1)
    expect(model.unmatchedInboundVnd).toBe(2_000_000)
    expect(model.balanceStatus).toBe("continuous")
    expect(model.balanceVerdictLabel).toBe("Khớp số dư liên tục 100%")
    expect(model.balanceVerdictDetail).toContain("thứ tự mới đến cũ")
    expect(model.sha256Hex).toBe(rawSha.toLowerCase())
    expect(model.sha256Display).toBe(rawSha.toLowerCase())
    expect(model.printedAtText).toBe("15:05 16/12/2026")
    expect(model.printedAtIso).toBe("2026-12-16T08:05:00.000Z")
    expect(model.sourceSummaryLabel).toContain("150/180 trang")
    expect(model.sourceSummaryLabel).not.toContain("bidv-private-filename")
    expect(model.sourceSummaryLabel).not.toContain("0912345678")
    expect(model.truncationNotes).toHaveLength(2)
    expect(model.verificationUrl).toBe(STATEMENT_CHECKER_CANONICAL_URL)
    expect(model.verificationQr?.url).toBe(STATEMENT_CHECKER_CANONICAL_URL)
    expect(model.verificationQr?.path.length).toBeGreaterThan(20)
  })

  it("caps balance discrepancies at top 20 rows, omits SHA-256 on sample presets, and supports SSR null printedAt", () => {
    // Build a 27-row statement where 25 transitions have tampered balances
    const rows: string[][] = [["Ngày GD", "Số CT", "Ghi nợ", "Ghi có", "Số dư", "Nội dung"]]
    for (let i = 0; i < 26; i += 1) {
      const day = String((i % 28) + 1).padStart(2, "0")
      const tamperedBalance = 10_000_000 + i * 777_000
      rows.push([`${day}/11/2026`, `CT${i + 1}`, "0", "1.000.000", String(tamperedBalance), `Giao dịch ${i + 1}`])
    }

    const brokenResult = analyzeStatementGrid(rows, {
      sourceKind: "local_file",
      sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
      fileName: "broken.csv",
    })

    const brokenModel = buildReconciliationPrintModel(brokenResult, {
      sha256Hex: "not-a-valid-sha",
      printedAt: null,
      fileKind: "csv",
    })

    expect(brokenModel.balanceStatus).toBe("discrepancy")
    expect(brokenModel.totalDiscrepancyCount).toBe(25)
    expect(brokenModel.discrepancies).toHaveLength(MAX_PRINT_DISCREPANCY_ROWS)
    expect(brokenModel.omittedDiscrepancyCount).toBe(5)
    expect(brokenModel.sha256Hex).toBeNull()
    expect(brokenModel.sha256Display).toContain("Không khả dụng")
    expect(brokenModel.printedAtIso).toBeUndefined()
    expect(brokenModel.printedAtText).toBe("Theo thời điểm in trên trình duyệt")

    // Sample preset must always clear sha256Hex even if a caller passes one
    const sampleModel = buildReconciliationPrintModel(analyzeSampleBank("vcb"), {
      sha256Hex: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      samplePeriodLabel: "01/11/2026 – 07/11/2026",
    })
    expect(sampleModel.sourceKind).toBe("sample")
    expect(sampleModel.sha256Hex).toBeNull()
    expect(sampleModel.sha256Display).toContain("Không áp dụng")
  })

  it("extracts canonical dates in linear O(n) single pass and reads each row dateText once in buildReconciliationPrintModel + computeStatementPeriod (DOS/Give#818)", () => {
    const bulkTokens: string[] = []
    for (let i = 0; i < 4_000; i += 1) {
      const day = String((i % 28) + 1).padStart(2, "0")
      const month = String((i % 12) + 1).padStart(2, "0")
      const sep = i % 3 === 0 ? "/" : i % 3 === 1 ? "-" : "."
      bulkTokens.push(`${day}${sep}${month}${sep}2026 09:30:00`)
    }
    const bulkInput = bulkTokens.join(" · ")

    const startMs = performance.now()
    const extracted = extractCanonicalStatementDates(bulkInput)
    const elapsedMs = performance.now() - startMs

    expect(extracted).toHaveLength(4_000)
    expect(extracted[0]?.dateTimeDisplay).toBe("01/01/2026 09:30:00")
    expect(elapsedMs).toBeLessThan(350)

    const preParsed = [
      parseFirstCanonicalStatementDate("15/11/2026 14:20"),
      null,
      parseFirstCanonicalStatementDate("2026-11-02T08:00:00+07:00"),
    ]
    expect(computeStatementPeriod(preParsed, "01/01/2025 – 31/12/2025")).toBe("02/11/2026 – 15/11/2026")
    expect(computeStatementPeriod([null, undefined], "03/11/2026 – 09/11/2026")).toBe("03/11/2026 – 09/11/2026")
    expect(computeStatementPeriod([], null)).toBe(STATEMENT_PERIOD_FALLBACK_LABEL)

    // Prove buildReconciliationPrintModel reads & parses row.dateText strictly ONCE per row
    const base = analyzeSampleBank("mb")
    let dateTextReadCount = 0
    const rowCount = 400
    const instrumentedRows: ParsedStatementRow[] = Array.from({ length: rowCount }, (_, idx) => {
      const day = String((idx % 28) + 1).padStart(2, "0")
      const row = {
        ...base.rows[0],
        id: `row-${idx + 1}`,
        rowNumber: idx + 1,
      }
      Object.defineProperty(row, "dateText", {
        enumerable: true,
        get() {
          dateTextReadCount += 1
          return `${day}/11/2026 08:15`
        },
      })
      return row
    })

    const printModel = buildReconciliationPrintModel(
      {
        ...base,
        sourceKind: "local_file",
        rows: instrumentedRows,
        summary: {
          ...base.summary,
          totalRows: rowCount,
          balanceStatus: "discrepancy",
          balanceCheckedTransitions: rowCount - 1,
          balanceDiscrepancies: [
            {
              rowNumber: 12,
              expectedVnd: 10_000_000,
              actualVnd: 11_000_000,
              deltaVnd: 1_000_000,
            },
          ],
        },
      },
      {
        printedAt: new Date("2026-12-16T10:00:00Z"),
      }
    )

    expect(dateTextReadCount).toBe(rowCount)
    expect(printModel.periodLabel).toBe("01/11/2026 – 28/11/2026")
    expect(printModel.discrepancies).toHaveLength(1)
    expect(printModel.discrepancies[0]?.dateText).toBe("12/11/2026 08:15")
  })

  it("emits source-truth plain Vietnamese across content-math detection, continuous balance, SHA-256 unavailable fallback, and zero-redacted-item summary with zero jargon (DOS/Give#839)", () => {
    const jargonRe = /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    const crypticZeroRedactionCsv = [
      "AGRIBANK - SAO KE TAI KHOAN",
      "D,Ref,Dr,Cr,Bal,Txt",
      '01/11/2026,AG01,0,2.000.000,12.000.000,"UNG HO DOT 1"',
      '02/11/2026,AG02,0,3.000.000,15.000.000,"UNG HO DOT 2"',
      '03/11/2026,AG03,4.000.000,0,11.000.000,"CHI VAT TU"',
      '04/11/2026,AG04,0,1.000.000,12.000.000,"UNG HO DOT 3"',
    ].join("\n")

    const contentMathResult = analyzeStatementCsv(crypticZeroRedactionCsv, {
      sourceKind: "local_file",
      sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    })
    expect(contentMathResult.layout.detectionMethod).toBe("content-math")

    const noCryptoModel = buildReconciliationPrintModel(contentMathResult, {
      sha256Hex: null,
      printedAt: new Date("2026-12-17T03:00:00.000Z"),
      fileKind: "csv",
    })
    expect(noCryptoModel.detectionMethodLabel).toBe("Suy luận cấu trúc cột bằng toán học chính xác tuyệt đối")
    expect(noCryptoModel.balanceVerdictDetail).toContain("Đã kiểm chứng chính xác tuyệt đối qua")
    expect(noCryptoModel.sha256Display).toBe(
      "Không khả dụng trên trình duyệt hiện tại (trình duyệt chưa hỗ trợ tạo mã SHA-256 cục bộ)"
    )
    expect(noCryptoModel.piiSummaryText).toContain("(0 mục thông tin cá nhân phát hiện).")
    expect(JSON.stringify(noCryptoModel)).not.toMatch(jargonRe)

    const redactedSampleModel = buildReconciliationPrintModel(analyzeSampleBank("mb"), {
      printedAt: new Date("2026-12-17T03:00:00.000Z"),
    })
    expect(redactedSampleModel.piiSummaryText).toContain("mục SĐT/CCCD/STK")
    expect(JSON.stringify(redactedSampleModel)).not.toMatch(jargonRe)

    const genericThuChiResult = analyzeStatementCsv(
      ["Ngày,Mô tả,Thu,Chi", "02/01/2027,DEMO-THU,100000,0", "02/01/2027,DEMO-CHI,0,20000"].join("\n"),
      {
        sourceKind: "local_file",
        sourceLabel: "Dữ liệu dán trực tiếp (chỉ xử lý cục bộ)",
      }
    )
    const genericPrintModel = buildReconciliationPrintModel(genericThuChiResult, {
      inputOrigin: "paste",
      fileKind: "csv",
      printedAt: new Date("2027-01-02T08:00:00.000Z"),
    })
    expect(genericPrintModel.bankName).toBe("Chưa xác định ngân hàng")
    expect(genericPrintModel.bankBin).toBeNull()
    expect(genericPrintModel.bankDisplay).toBe("Chưa xác định ngân hàng")
    expect(JSON.stringify(genericPrintModel)).not.toMatch(/sacombank/i)
  })
})
