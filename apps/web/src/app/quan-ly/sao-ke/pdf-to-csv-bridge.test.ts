import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"
import { analyzeStatementGrid } from "@/lib/statement-checker"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { universalVnParser } from "@/server/statement-parsers/universal-vn"

import {
  buildBridgeCsvFileName,
  buildPdfToCsvBridgeResult,
  createBridgeCsvFile,
  evaluateBankMismatch,
  extractPdfStatementMetadata,
  formatBridgeNumericCell,
  formatBridgeTextCell,
  normalizeStatementDateForCsv,
  PDF_BRIDGE_CSV_HEADERS,
  toExactBigIntVnd,
  verifyBigIntRunningBalance,
  type PdfBridgeRowInput,
} from "./pdf-to-csv-bridge"

const BASE_LAYOUT = {
  bankId: "tcb",
  bankName: "Techcombank",
  bankBin: "970407",
  detectionMethod: "dedicated" as const,
  confidence: "high" as const,
  headerRowIndex: 0,
  columns: {
    date: 0,
    ref: 1,
    description: 2,
    debit: 3,
    credit: 4,
    amount: null,
    balance: 5,
    counterpartyAccount: 6,
    counterpartyName: 7,
  },
  headers: [...PDF_BRIDGE_CSV_HEADERS],
}

const BASE_SUMMARY = {
  totalRows: 0,
  matchedGvCount: 0,
  unmatchedInboundCount: 0,
  outboundCount: 0,
  totalInboundVnd: 0,
  matchedGvVnd: 0,
  unmatchedInboundVnd: 0,
  totalOutboundVnd: 0,
  balanceStatus: "continuous" as const,
  balanceOrder: "oldest_first" as const,
  balanceCheckedTransitions: 0,
  balanceDiscrepancies: [],
  piiRedactedRowsCount: 0,
  piiRedactedItemsCount: 0,
  skippedInvalidRows: 0,
  truncated: false,
}

describe("normalizeStatementDateForCsv", () => {
  it("normalizes Vietnamese day-first, ISO, multiline, and time-first dates cleanly", () => {
    expect(normalizeStatementDateForCsv("15/11/2026")).toBe("2026-11-15")
    expect(normalizeStatementDateForCsv("15/11/2026 08:30:15")).toBe("2026-11-15 08:30:15")
    expect(normalizeStatementDateForCsv("15/11/2026\n08:30")).toBe("2026-11-15 08:30:00")
    expect(normalizeStatementDateForCsv("08:30:15 15/11/2026")).toBe("2026-11-15 08:30:15")
    expect(normalizeStatementDateForCsv("15-11-26, 9:05")).toBe("2026-11-15 09:05:00")
    expect(normalizeStatementDateForCsv("15.11.2026")).toBe("2026-11-15")
    expect(normalizeStatementDateForCsv("2026-11-15T14:22:09+07:00")).toBe("2026-11-15 14:22:09")
  })

  it("rejects empty placeholders and invalid calendar dates", () => {
    expect(normalizeStatementDateForCsv("")).toBeNull()
    expect(normalizeStatementDateForCsv("—")).toBeNull()
    expect(normalizeStatementDateForCsv("31/02/2026")).toBeNull()
    expect(normalizeStatementDateForCsv("15/13/2026")).toBeNull()
    expect(normalizeStatementDateForCsv("15/11/2026 25:00:00")).toBeNull()
  })
})

describe("toExactBigIntVnd & numeric/text cell formatting", () => {
  it("accepts exact BigInt and safe integers, rejecting floats and unsafe numbers", () => {
    expect(toExactBigIntVnd(500_000)).toBe(500_000n)
    expect(toExactBigIntVnd(9_007_199_254_740_993n)).toBe(9_007_199_254_740_993n)
    expect(toExactBigIntVnd(12.34)).toBeNull()
    expect(toExactBigIntVnd(Number.MAX_SAFE_INTEGER + 1)).toBeNull()
    expect(toExactBigIntVnd(Number.NaN)).toBeNull()
    expect(toExactBigIntVnd(null)).toBeNull()
  })

  it("neutralizes spreadsheet formula injection (=, +, -, @, \\t, \\r) and applies RFC-4180 quoting", () => {
    expect(formatBridgeTextCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)")
    expect(formatBridgeTextCell("+CMD|' /C calc'!A0")).toBe("'+CMD|' /C calc'!A0")
    expect(formatBridgeTextCell("-100+200")).toBe("'-100+200")
    expect(formatBridgeTextCell("@IMPORTXML(A1)")).toBe("'@IMPORTXML(A1)")
    expect(formatBridgeTextCell('\t=HYPERLINK("https://evil")')).toBe('"\' =HYPERLINK(""https://evil"")"')
    expect(formatBridgeTextCell("\r=1+1")).toBe("' =1+1")
    expect(formatBridgeTextCell("   =2+2")).toBe("'   =2+2")
    expect(formatBridgeTextCell('Ung ho, "chien dich" mua lu\nGV2345678')).toBe(
      '"Ung ho, ""chien dich"" mua lu GV2345678"'
    )
  })

  it("formats BigInt amounts and negative overdraft balances without formula-quote corruption", () => {
    expect(formatBridgeNumericCell(1_500_000n)).toBe("1500000")
    expect(formatBridgeNumericCell(-250_000n)).toBe("-250000")
    expect(formatBridgeNumericCell(9_007_199_254_740_993n)).toBe("9007199254740993")
    expect(formatBridgeNumericCell(null)).toBe("")
  })
})

describe("evaluateBankMismatch & verifyBigIntRunningBalance", () => {
  it("warns in plain Vietnamese when detected PDF bank mismatches selected receiving account", () => {
    const mismatch = evaluateBankMismatch({
      detectedBankBin: "970407",
      detectedBankName: "Techcombank",
      selectedAccountBankBin: "970436",
    })
    expect(mismatch).not.toBeNull()
    expect(mismatch?.detectedBankName).toBe("Techcombank")
    expect(mismatch?.expectedBankName).toBe("Vietcombank")
    expect(mismatch?.message).toContain("Techcombank")
    expect(mismatch?.message).toContain("Vietcombank")
    expect(mismatch?.message).not.toMatch(/\b(NAPAS|Tingee|DOSafe)\b/i)

    expect(
      evaluateBankMismatch({
        detectedBankBin: "970407",
        detectedBankName: "Techcombank",
        selectedAccountBankBin: "970407",
      })
    ).toBeNull()

    expect(
      evaluateBankMismatch({
        detectedBankBin: null,
        detectedBankName: "Chuẩn chung",
        selectedAccountBankBin: "970436",
      })
    ).toBeNull()
  })

  it("verifies exact BigInt running-balance continuity beyond MAX_SAFE_INTEGER and detects breaks", () => {
    const hugeBase = 9_007_199_254_740_993n // > Number.MAX_SAFE_INTEGER
    const continuous = verifyBigIntRunningBalance(
      [
        { rowNumber: 1, direction: "in", amount: 500_000n, balance: hugeBase },
        { rowNumber: 2, direction: "in", amount: 1_000_000n, balance: hugeBase + 1_000_000n },
        { rowNumber: 3, direction: "out", amount: 250_000n, balance: hugeBase + 750_000n },
      ],
      true
    )
    expect(continuous.status).toBe("continuous")
    expect(continuous.order).toBe("oldest_first")
    expect(continuous.checkedTransitions).toBe(2)
    expect(continuous.discrepancies).toHaveLength(0)

    const broken = verifyBigIntRunningBalance(
      [
        { rowNumber: 1, direction: "in", amount: 500_000n, balance: 1_500_000n },
        { rowNumber: 2, direction: "in", amount: 200_000n, balance: 1_700_000n },
        { rowNumber: 3, direction: "out", amount: 100_000n, balance: 1_999_999n },
      ],
      true
    )
    expect(broken.status).toBe("discrepancy")
    expect(broken.discrepancies).toHaveLength(1)
    expect(broken.discrepancies[0]).toEqual({
      rowNumber: 3,
      expectedVnd: 1_600_000n,
      actualVnd: 1_999_999n,
      deltaVnd: 399_999n,
    })
  })
})

describe("buildPdfToCsvBridgeResult, universal-vn & normalizeStatement round-trip", () => {
  it("generates strict RFC-4180 CSV with preamble that passes universalVnParser and normalizeStatement end-to-end", async () => {
    const rawGrid = [
      ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM"],
      ["Từ ngày: 15/11/2026 đến ngày: 16/11/2026"],
      ["Ngày xuất: 17/11/2026 09:00:00"],
      ["Số dư đầu kỳ:", "1,000,000"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026 08:15:00", "FT263190001", "=Ung ho mua lu, GV234567Q", "", "500,000", "1,500,000", "", ""],
      ["15/11/2026\n09:30:00", "FT263190002", '+Chuyen tien tu thien "dot 1"', "", "250,000", "1,750,000", "", ""],
      ["16/11/2026 14:00:00", "FT263200003", "Giai ngan mua nhu yeu pham", "2,000,000", "", "-250,000", "", ""],
      ["Số dư cuối kỳ:", "-250,000"],
    ]

    const rows: PdfBridgeRowInput[] = [
      {
        rowNumber: 1,
        dateText: "15/11/2026 08:15:00",
        direction: "in",
        amountVnd: 500_000n,
        balanceVnd: 1_500_000n,
        refNo: "FT263190001",
        rawDescription: "=Ung ho mua lu, GV234567Q",
        counterpartyName: "NGUYEN VAN A",
        counterpartyAccountRaw: "19001234567890",
        primaryGvCode: "GV234567Q",
        matchStatus: "matched_gv",
      },
      {
        rowNumber: 2,
        dateText: "15/11/2026\n09:30:00",
        direction: "in",
        amountVnd: 250_000n,
        balanceVnd: 1_750_000n,
        refNo: "FT263190002",
        rawDescription: '+Chuyen tien tu thien "dot 1"',
        counterpartyName: "TRAN THI B",
        counterpartyAccountRaw: "0123456789",
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
      {
        rowNumber: 3,
        dateText: "16/11/2026 14:00:00",
        direction: "out",
        amountVnd: 2_000_000n,
        balanceVnd: -250_000n,
        refNo: "FT263200003",
        rawDescription: "Giai ngan mua nhu yeu pham",
        counterpartyName: "CUA HANG GAO",
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "outbound",
      },
    ]

    const bridge = buildPdfToCsvBridgeResult(
      {
        layout: { ...BASE_LAYOUT, headerRowIndex: 4 },
        summary: { ...BASE_SUMMARY, totalRows: 3, matchedGvCount: 1 },
        rows,
        pdfMeta: { totalPages: 2, processedPages: 2, truncatedByPages: false },
      },
      {
        selectedAccountBankBin: "970407",
        originalFileName: "Sao kê Techcombank T11.pdf",
        rawGrid,
      }
    )

    expect(bridge.csv.startsWith("\uFEFF")).toBe(true)
    expect(bridge.csvFileName).toBe("sao-ke-techcombank-t11-chuyen-doi.csv")
    expect(bridge.summary.detectedBankName).toBe("Techcombank")
    expect(bridge.summary.confirmedBankBin).toBe("970407")
    expect(bridge.summary.bankMismatch).toBeNull()
    expect(bridge.summary.statedPeriod).toEqual({ from: "2026-11-15", to: "2026-11-16" })
    expect(bridge.summary.exportedAt).toBe("2026-11-17 09:00:00")
    expect(bridge.summary.openingBalance).toBe(1_000_000n)
    expect(bridge.summary.closingBalance).toBe(-250_000n)
    expect(bridge.summary.rowCount).toBe(3)
    expect(bridge.summary.matchedGvCount).toBe(1)
    expect(bridge.summary.totalInboundVnd).toBe(750_000n)
    expect(bridge.summary.totalOutboundVnd).toBe(2_000_000n)
    expect(bridge.summary.balanceCheck.status).toBe("continuous")
    expect(bridge.summary.hasCompleteBalances).toBe(true)
    expect(bridge.summary.canSubmit).toBe(true)

    // Verify formula neutralization in raw CSV output
    expect(bridge.csv).toContain('"\'=Ung ho mua lu, GV234567Q"')
    expect(bridge.csv).toContain('"\'+Chuyen tien tu thien ""dot 1"""')

    // Round-trip directly through Give's production universal-vn parser AND normalizeStatement!
    const csvBytes = new TextEncoder().encode(bridge.csv)
    const parsed = await universalVnParser.parse(csvBytes, { bankBin: "970407" })
    expect(parsed.coverage).toBe("full")
    expect(parsed.periodFrom).toBe("2026-11-15")
    expect(parsed.periodTo).toBe("2026-11-16")
    expect(parsed.openingBalance).toBe(1_000_000n)
    expect(parsed.closingBalance).toBe(-250_000n)

    const staged = normalizeStatement(universalVnParser, parsed, new Date("2026-11-20T08:00:00+07:00"))
    expect(staged.rows).toHaveLength(3)
    expect(staged.period_from).toBe("2026-11-15")
    expect(staged.period_to).toBe("2026-11-16")
    expect(staged.opening_balance).toBe("1000000")
    expect(staged.closing_balance).toBe("-250000")
    expect(staged.rows[0]?.direction).toBe("in")
    expect(staged.rows[0]?.amount).toBe("500000")
    expect(staged.rows[0]?.balance_after).toBe("1500000")
    expect(staged.rows[2]?.direction).toBe("out")
    expect(staged.rows[2]?.amount).toBe("2000000")
    expect(staged.rows[2]?.balance_after).toBe("-250000")

    // Wrong-bank server guard still rejects the bridge CSV when submitted against another bank BIN!
    await expect(universalVnParser.parse(csvBytes, { bankBin: "970436" })).rejects.toThrow()

    const file = createBridgeCsvFile(bridge)
    expect(file).toBeInstanceOf(File)
    expect(file.name).toBe("sao-ke-techcombank-t11-chuyen-doi.csv")
    expect(file.type).toBe("text/csv;charset=utf-8")
    expect(file.size).toBe(bridge.csvByteLength)
  })

  it("round-trips newest-first mobile PDF statements cleanly through analyzeStatementGrid -> bridge -> universalVnParser -> normalizeStatement", async () => {
    const grid = [
      ["NGÂN HÀNG TMCP CÔNG THƯƠNG VIỆT NAM - VIETINBANK"],
      ["Từ ngày 15/11/2026 đến ngày 17/11/2026"],
      ["Số dư đầu kỳ: 0", "Số dư cuối kỳ: 1,400,000"],
      ["Ngày giao dịch", "Số tham chiếu", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư"],
      ["17/11/2026 10:00:00", "REF3", "Giai ngan", "100,000", "", "1,400,000"],
      ["16/11/2026 09:00:00", "REF2", "Ung ho dot 2", "", "500,000", "1,500,000"],
      ["15/11/2026 08:00:00", "REF1", "Ung ho dot 1", "", "1,000,000", "1,000,000"],
    ]

    const checked = analyzeStatementGrid(grid, {
      sourceKind: "local_file",
      sourceLabel: "vietinbank-mobile.pdf",
      fileName: "vietinbank-mobile.pdf",
    })

    const bridge = buildPdfToCsvBridgeResult(checked, {
      selectedAccountBankBin: "970415",
      originalFileName: "vietinbank-mobile.pdf",
      rawGrid: grid,
    })

    expect(bridge.summary.detectedBankBin).toBe("970415")
    expect(bridge.summary.bankMismatch).toBeNull()
    expect(bridge.summary.statedPeriod).toEqual({ from: "2026-11-15", to: "2026-11-17" })
    expect(bridge.summary.balanceCheck.status).toBe("continuous")
    expect(bridge.summary.balanceCheck.order).toBe("newest_first")
    expect(bridge.summary.canSubmit).toBe(true)

    const parsed = await universalVnParser.parse(new TextEncoder().encode(bridge.csv), { bankBin: "970415" })
    const staged = normalizeStatement(universalVnParser, parsed, new Date("2026-11-20T08:00:00+07:00"))
    // universal-vn normalizes rows to oldest-first chronological order
    expect(staged.rows).toHaveLength(3)
    expect(parsed.rows[0]?.amount).toBe(1_000_000n)
    expect(parsed.rows[0]?.balanceAfter).toBe(1_000_000n)
    expect(parsed.rows[1]?.amount).toBe(500_000n)
    expect(parsed.rows[1]?.balanceAfter).toBe(1_500_000n)
    expect(parsed.rows[2]?.amount).toBe(100_000n)
    expect(parsed.rows[2]?.balanceAfter).toBe(1_400_000n)
  })

  it("blocks direct submission on missing period, truncation, skipped rows, bank mismatch, or broken opening balance", () => {
    const validGrid = [
      ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM"],
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "500,000", "500,000", "", ""],
      ["15/11/2026", "R2", "Ung ho 2", "", "200,000", "700,000", "", ""],
    ]
    const twoRows: PdfBridgeRowInput[] = [
      {
        rowNumber: 1,
        dateText: "15/11/2026",
        direction: "in",
        amountVnd: 500_000n,
        balanceVnd: 500_000n,
        refNo: "R1",
        rawDescription: "Ung ho",
        counterpartyName: null,
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
      {
        rowNumber: 2,
        dateText: "15/11/2026",
        direction: "in",
        amountVnd: 200_000n,
        balanceVnd: 700_000n,
        refNo: "R2",
        rawDescription: "Ung ho 2",
        counterpartyName: null,
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
    ]

    // Missing stated period -> canSubmit: false (never derives period from row dates)
    const noPeriod = buildPdfToCsvBridgeResult(
      { layout: BASE_LAYOUT, summary: BASE_SUMMARY, rows: twoRows },
      { selectedAccountBankBin: "970407" }
    )
    expect(noPeriod.summary.statedPeriod).toBeNull()
    expect(noPeriod.summary.canSubmit).toBe(false)

    // Truncated -> canSubmit: false
    const truncated = buildPdfToCsvBridgeResult(
      {
        layout: { ...BASE_LAYOUT, headerRowIndex: 2 },
        summary: { ...BASE_SUMMARY, truncated: true },
        rows: twoRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: validGrid }
    )
    expect(truncated.summary.truncated).toBe(true)
    expect(truncated.summary.canSubmit).toBe(false)

    // Skipped invalid rows from matcher -> canSubmit: false
    const skipped = buildPdfToCsvBridgeResult(
      {
        layout: { ...BASE_LAYOUT, headerRowIndex: 2 },
        summary: { ...BASE_SUMMARY, skippedInvalidRows: 1 },
        rows: twoRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: validGrid }
    )
    expect(skipped.summary.totalSkippedRows).toBe(1)
    expect(skipped.summary.canSubmit).toBe(false)

    // Bank mismatch -> canSubmit: false
    const mismatch = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: twoRows },
      { selectedAccountBankBin: "970436", rawGrid: validGrid }
    )
    expect(mismatch.summary.bankMismatch).not.toBeNull()
    expect(mismatch.summary.canSubmit).toBe(false)

    // Extract metadata helper returns null on empty grid
    expect(extractPdfStatementMetadata([], 0)).toEqual({
      period: null,
      openingBalance: null,
      closingBalance: null,
      hasUnreadableBalanceLabel: false,
      exportedAt: null,
      hasUnreadableExportTime: false,
      hasUnplacedTimeMarker: false,
      hasForeignCurrency: false,
      hasAmbiguousDirection: false,
      hasConflictingBankBanners: false,
      confirmedBankBin: null,
      confirmedBankName: null,
    })
  })

  it("blocks on foreign currency, unplaced time markers, unreadable balances, invalid debit/credit, unaccounted dated rows, and never hard-blocks header-only bank guesses", () => {
    const baseRows: PdfBridgeRowInput[] = [
      {
        rowNumber: 1,
        dateText: "15/11/2026",
        direction: "in",
        amountVnd: 100_000n,
        balanceVnd: 100_000n,
        refNo: "R1",
        rawDescription: "Ung ho",
        counterpartyName: null,
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
    ]

    // 1. Foreign currency in preamble -> blocked
    const usdGrid = [
      ["Tài khoản thanh toán USD"],
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const usdBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: usdGrid }
    )
    expect(usdBridge.summary.hasForeignCurrency).toBe(true)
    expect(usdBridge.summary.canSubmit).toBe(false)

    // 2. Unplaced partial-day time marker ("Từ giờ 08:00 đến giờ 15:00") -> blocked
    const timeGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Từ giờ 08:00 đến giờ 15:00"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const timeBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: timeGrid }
    )
    expect(timeBridge.summary.hasUnplacedTimeMarker).toBe(true)
    expect(timeBridge.summary.canSubmit).toBe(false)

    // 3. Single-cell PDF line with both opening & closing balance (no colon) -> parsed cleanly
    const inlineBalGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Số dư đầu kỳ 0 Số dư cuối kỳ 100,000"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const inlineBalMeta = extractPdfStatementMetadata(inlineBalGrid, 2)
    expect(inlineBalMeta.openingBalance).toBe(0n)
    expect(inlineBalMeta.closingBalance).toBe(100_000n)
    expect(inlineBalMeta.hasUnreadableBalanceLabel).toBe(false)

    // 4. Unreadable opening balance label -> blocked
    const unreadableBalGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Số dư đầu kỳ: không xác định"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const unreadableBalBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: unreadableBalGrid }
    )
    expect(unreadableBalBridge.summary.hasUnreadableBalanceLabel).toBe(true)
    expect(unreadableBalBridge.summary.canSubmit).toBe(false)

    // 5. Row with both debit & credit or unaccounted dated row -> blocked
    const badMoneyGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "200,000", "500,000", "100,000", "", ""],
      ["15/11/2026", "R2", "TOTAL ENERGIES thanh toan", "", "50,000", "150,000", "", ""],
    ]
    const badMoneyBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 1 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: badMoneyGrid }
    )
    expect(badMoneyBridge.summary.invalidMoneyRowCount).toBe(1)
    expect(badMoneyBridge.summary.unaccountedDatedRowCount).toBe(1)
    expect(badMoneyBridge.summary.canSubmit).toBe(false)

    // 6. Header-only bank guess (no bank name in preamble) does NOT fabricate banner or hard-block Agribank
    const noBannerGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const guessBridge = buildPdfToCsvBridgeResult(
      {
        layout: { ...BASE_LAYOUT, bankId: "mb", bankName: "MB Bank", bankBin: "970422", headerRowIndex: 1 },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970405", rawGrid: noBannerGrid }
    )
    expect(guessBridge.summary.confirmedBankBin).toBeNull()
    expect(guessBridge.summary.bankMismatch).toBeNull()
    expect(guessBridge.csv).not.toContain("Ngân hàng,")
    expect(guessBridge.summary.canSubmit).toBe(true)

    // 7. Per-row currency column ("USD") inside the table -> blocked
    const rowCcyGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư", "Loại tiền"],
      ["15/11/2026", "Ung ho", "", "1,500.00", "1,500.00", "USD"],
    ]
    const rowCcyBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: 2,
            credit: 3,
            balance: 4,
            amount: null,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: rowCcyGrid }
    )
    expect(rowCcyBridge.summary.hasForeignCurrency).toBe(true)
    expect(rowCcyBridge.summary.canSubmit).toBe(false)

    // 8. Second preamble line with date+time range ("Thời gian: 15/11/2026 08:00 - 15/11/2026 15:00") -> blocked
    const secondLineTimeGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Thời gian: 15/11/2026 08:00 - 15/11/2026 15:00"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const secondLineTimeBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: secondLineTimeGrid }
    )
    expect(secondLineTimeBridge.summary.hasUnplacedTimeMarker).toBe(true)
    expect(secondLineTimeBridge.summary.canSubmit).toBe(false)

    // 9. Unsigned single-amount + D/C column (or 1-row unsigned amount without opening balance) -> blocked (P0)
    const unsignedAmountGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Loại", "Số tiền", "Số dư"],
      ["15/11/2026", "Chi tien", "DR", "100,000", "900,000"],
    ]
    const unsignedBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: null,
            credit: null,
            amount: 3,
            balance: 4,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: unsignedAmountGrid }
    )
    expect(unsignedBridge.summary.hasAmbiguousDirection).toBe(true)
    expect(unsignedBridge.summary.canSubmit).toBe(false)

    // 10. Transfer memo containing "so du cuoi" on a dated transaction row does NOT trigger false closing-balance error
    const memoGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "chuyen so du cuoi thang", "", "100,000", "100,000", "", ""],
    ]
    const memoMeta = extractPdfStatementMetadata(memoGrid, 1, BASE_LAYOUT.columns)
    expect(memoMeta.closingBalance).toBeNull()
    expect(memoMeta.hasUnreadableBalanceLabel).toBe(false)

    // 11. Footer-only bank name is detected; conflicting preamble/footer banks are blocked
    const footerBankGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
      ["Ngân hàng TMCP Kỹ thương Việt Nam"],
    ]
    const footerMeta = extractPdfStatementMetadata(footerBankGrid, 1, BASE_LAYOUT.columns)
    expect(footerMeta.confirmedBankBin).toBe("970407")
    expect(footerMeta.hasConflictingBankBanners).toBe(false)

    const conflictGrid = [
      ["Vietcombank"],
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
      ["Techcombank"],
    ]
    const conflictBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 2 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: conflictGrid }
    )
    expect(conflictBridge.summary.hasConflictingBankBanners).toBe(true)
    expect(conflictBridge.summary.canSubmit).toBe(false)

    // 12. AM/PM/SA/CH export times are marked unreadable (never silently shifted by 12h)
    const ampmGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày in: 18/11/2026 12:30 AM"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const ampmMeta = extractPdfStatementMetadata(ampmGrid, 2, BASE_LAYOUT.columns)
    expect(ampmMeta.hasUnreadableExportTime).toBe(true)

    // 13. Bilingual balance labels and 2-line full-day period parse cleanly without false errors
    const bilingualGrid = [
      ["CHI NHÁNH ĐẮK LẮK - DAK LAK"],
      ["Từ ngày 15/11/2026 00:00:00"],
      ["Đến ngày 16/11/2026 23:59:59"],
      ["Số dư đầu kỳ/Opening balance: 0"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const bilingualMeta = extractPdfStatementMetadata(bilingualGrid, 4, BASE_LAYOUT.columns)
    expect(bilingualMeta.period).toEqual({ from: "2026-11-15", to: "2026-11-16" })
    expect(bilingualMeta.hasUnplacedTimeMarker).toBe(false)
    expect(bilingualMeta.hasForeignCurrency).toBe(false)
    expect(bilingualMeta.openingBalance).toBe(0n)
    expect(bilingualMeta.hasUnreadableBalanceLabel).toBe(false)

    // 14. Dotted partial-day times ("08.00 - 15.00") and non-zero fee/VAT columns -> blocked
    const dottedTimeGrid = [
      ["Từ ngày 15/11/2026 08.00 đến ngày 15/11/2026 15.00"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const dottedTimeMeta = extractPdfStatementMetadata(dottedTimeGrid, 1, BASE_LAYOUT.columns)
    expect(dottedTimeMeta.hasUnplacedTimeMarker).toBe(true)

    const feeGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Phí", "Số dư"],
      ["15/11/2026", "Giai ngan", "1,000,000", "", "1,100", "998,900"],
    ]
    const feeBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: 2,
            credit: 3,
            balance: 5,
            amount: null,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: feeGrid }
    )
    expect(feeBridge.summary.invalidMoneyRowCount).toBe(1)
    expect(feeBridge.summary.canSubmit).toBe(false)

    // 15. Bilingual currency/fee headers ("Loại tiền/Currency", "Loại tiền / Currency", "Phí/Fee") & "Tổng cộng | 0.00" footer
    const bilingualCcyGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư", "Loại tiền/Currency"],
      ["15/11/2026", "Ung ho", "", "1,500.00", "1,500.00", "USD"],
    ]
    const bilingualCcyBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: 2,
            credit: 3,
            balance: 4,
            amount: null,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: bilingualCcyGrid }
    )
    expect(bilingualCcyBridge.summary.hasForeignCurrency).toBe(true)
    expect(bilingualCcyBridge.summary.canSubmit).toBe(false)

    const bilingualFeeGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Phí / Fee", "Số dư"],
      ["15/11/2026", "Giai ngan", "1,000,000", "", "1,100", "998,900"],
    ]
    const bilingualFeeBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: 2,
            credit: 3,
            balance: 5,
            amount: null,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: bilingualFeeGrid }
    )
    expect(bilingualFeeBridge.summary.invalidMoneyRowCount).toBe(1)
    expect(bilingualFeeBridge.summary.canSubmit).toBe(false)

    const zeroSummaryGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
      ["Tổng cộng", "0.00", "100,000.00"],
    ]
    const zeroSummaryMeta = extractPdfStatementMetadata(zeroSummaryGrid, 1, BASE_LAYOUT.columns)
    expect(zeroSummaryMeta.hasUnplacedTimeMarker).toBe(false)

    // 16. Opening/closing balance line sharing a row with a partial-day time range still flags hasUnplacedTimeMarker
    const balanceWithTimeGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Số dư đầu kỳ: 1,000,000 Thời gian: 08:00 - 15:00"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "1,100,000", "", ""],
    ]
    const balanceWithTimeMeta = extractPdfStatementMetadata(balanceWithTimeGrid, 2, BASE_LAYOUT.columns)
    expect(balanceWithTimeMeta.hasUnplacedTimeMarker).toBe(true)

    // 17. Combined "Nợ/Có" or "Debit/Credit" direction header through real analyzeStatementGrid -> blocked (P0)
    const noCoGrid = [
      ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM"],
      ["Từ ngày 15/11/2026 đến ngày 16/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Nợ/Có", "Số tiền", "Số dư"],
      ["15/11/2026", "Chi tien", "D", "100,000", "900,000"],
      ["16/11/2026", "Ung ho", "C", "50,000", "950,000"],
    ]
    const noCoChecked = analyzeStatementGrid(noCoGrid, {
      sourceKind: "local_file",
      sourceLabel: "noco.pdf",
      fileName: "noco.pdf",
    })
    const noCoBridge = buildPdfToCsvBridgeResult(noCoChecked, {
      selectedAccountBankBin: "970407",
      rawGrid: noCoGrid,
    })
    expect(noCoBridge.summary.hasAmbiguousDirection).toBe(true)
    expect(noCoBridge.summary.canSubmit).toBe(false)

    // 18. Date after balance label ("Số dư đầu ngày 15/11/2026: 1,000,000") parses 1,000,000 (not 15)
    const datedBalanceGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Số dư đầu ngày 15/11/2026: 1,000,000"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "1,100,000", "", ""],
    ]
    const datedBalanceMeta = extractPdfStatementMetadata(datedBalanceGrid, 2, BASE_LAYOUT.columns)
    expect(datedBalanceMeta.openingBalance).toBe(1_000_000n)

    // 19. Missing description column -> blocked so GV codes cannot be silently lost
    const noDescBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: { ...BASE_LAYOUT.columns, description: null },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: noBannerGrid }
    )
    expect(noDescBridge.summary.hasDescriptionColumn).toBe(false)
    expect(noDescBridge.summary.canSubmit).toBe(false)

    // 20. Value-date column selected when a separate transaction-date column exists -> blocked
    const valueDateFirstGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày hiệu lực", "Ngày giao dịch", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư"],
      ["16/11/2026", "15/11/2026", "Ung ho", "", "100,000", "100,000"],
    ]
    const valueDateBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 2,
            debit: 3,
            credit: 4,
            balance: 5,
            amount: null,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: valueDateFirstGrid }
    )
    expect(valueDateBridge.summary.hasAmbiguousDateColumn).toBe(true)
    expect(valueDateBridge.summary.canSubmit).toBe(false)

    // 21. Unreadable text in debit cell of a dated row -> blocked (never silently dropped)
    const unreadableDebitGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "GV234567Q", "100,000", "100,000", "", ""],
    ]
    const unreadableDebitBridge = buildPdfToCsvBridgeResult(
      { layout: { ...BASE_LAYOUT, headerRowIndex: 1 }, summary: BASE_SUMMARY, rows: baseRows },
      { selectedAccountBankBin: "970407", rawGrid: unreadableDebitGrid }
    )
    expect(unreadableDebitBridge.summary.invalidMoneyRowCount).toBe(1)
    expect(unreadableDebitBridge.summary.canSubmit).toBe(false)

    // 22. One-row statement with combined "Phát sinh nợ/có" mapped to debit -> blocked
    const combinedDebitHeaderGrid = [
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      ["Ngày giao dịch", "Diễn giải", "Phát sinh nợ/có", "Số dư"],
      ["15/11/2026", "Ung ho", "+500,000", "1,500,000"],
    ]
    const combinedDebitBridge = buildPdfToCsvBridgeResult(
      {
        layout: {
          ...BASE_LAYOUT,
          headerRowIndex: 1,
          columns: {
            date: 0,
            description: 1,
            debit: 2,
            credit: null,
            amount: null,
            balance: 3,
            ref: null,
            counterpartyAccount: null,
            counterpartyName: null,
          },
        },
        summary: BASE_SUMMARY,
        rows: baseRows,
      },
      { selectedAccountBankBin: "970407", rawGrid: combinedDebitHeaderGrid }
    )
    expect(combinedDebitBridge.summary.hasAmbiguousDirection).toBe(true)
    expect(combinedDebitBridge.summary.canSubmit).toBe(false)
  })

  it("omits stated period from downloadable CSV backup when PDF fails integrity checks so manual re-upload is refused by normalizeStatement", async () => {
    const truncatedGrid = [
      ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM"],
      ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
      [...PDF_BRIDGE_CSV_HEADERS],
      ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
    ]
    const rows: PdfBridgeRowInput[] = [
      {
        rowNumber: 1,
        dateText: "15/11/2026",
        direction: "in",
        amountVnd: 100_000n,
        balanceVnd: 100_000n,
        refNo: "R1",
        rawDescription: "Ung ho",
        counterpartyName: null,
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
    ]

    const blockedBridge = buildPdfToCsvBridgeResult(
      {
        layout: { ...BASE_LAYOUT, headerRowIndex: 2 },
        summary: { ...BASE_SUMMARY, truncated: true },
        rows,
      },
      { selectedAccountBankBin: "970407", rawGrid: truncatedGrid }
    )
    expect(blockedBridge.summary.canSubmit).toBe(false)
    expect(blockedBridge.csv).not.toContain("Từ ngày,")

    const parsed = await universalVnParser.parse(new TextEncoder().encode(blockedBridge.csv), { bankBin: "970407" })
    expect(() => normalizeStatement(universalVnParser, parsed, new Date("2026-11-20T08:00:00+07:00"))).toThrow()
  })

  it("emits unambiguous bank banners accepted by universalVnParser for all 47 Vietnamese banks", async () => {
    const rows: PdfBridgeRowInput[] = [
      {
        rowNumber: 1,
        dateText: "15/11/2026",
        direction: "in",
        amountVnd: 100_000n,
        balanceVnd: 100_000n,
        refNo: "R1",
        rawDescription: "Ung ho",
        counterpartyName: null,
        counterpartyAccountRaw: null,
        primaryGvCode: null,
        matchStatus: "unmatched_in",
      },
    ]

    for (const bank of BANKS) {
      const grid = [
        [bank.name],
        ["Từ ngày 15/11/2026 đến ngày 15/11/2026"],
        [...PDF_BRIDGE_CSV_HEADERS],
        ["15/11/2026", "R1", "Ung ho", "", "100,000", "100,000", "", ""],
      ]
      const bridge = buildPdfToCsvBridgeResult(
        {
          layout: {
            ...BASE_LAYOUT,
            bankId: bank.shortName.toLowerCase(),
            bankName: bank.shortName,
            bankBin: bank.bin,
            headerRowIndex: 2,
          },
          summary: BASE_SUMMARY,
          rows,
        },
        { selectedAccountBankBin: bank.bin, rawGrid: grid }
      )
      expect(bridge.summary.confirmedBankBin).toBe(bank.bin)
      const parsed = await universalVnParser.parse(new TextEncoder().encode(bridge.csv), { bankBin: bank.bin })
      expect(parsed.rows).toHaveLength(1)
    }
  })

  it("produces fallback filename when original filename is empty", () => {
    expect(buildBridgeCsvFileName("")).toBe("sao-ke-pdf-chuyen-doi.csv")
    expect(buildBridgeCsvFileName(null)).toBe("sao-ke-pdf-chuyen-doi.csv")
  })
})
