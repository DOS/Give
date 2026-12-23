import { describe, expect, it } from "vitest"

import { detectBankLayout } from "./bank-detector"
import {
  extractPdfTableGrid,
  MAX_CONTINUATION_LINES,
  MAX_PDF_COLUMNS,
  type PdfPageText,
  type PdfTextFragment,
} from "./pdf-table-extractor"
import { reconcileStatementGrid } from "./reconciliation-matcher"

function frag(str: string, x: number, y: number, width?: number, height = 10): PdfTextFragment {
  return {
    str,
    x,
    y,
    width: width ?? str.length * 5.2,
    height,
  }
}

describe("statement-checker pdf-table-extractor (pure geometry)", () => {
  it("clusters Y-jittered fragments, preserves tight Vietnamese kerning, and inserts spaces on word gaps", () => {
    const page: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        // Preamble banner split with tight kerning + word gaps
        frag("NGÂN", 40, 560, 24),
        frag("HÀNG", 67, 560.4, 24), // gap = 3 (> 0.28 * charWidth, <= 1.35 * charWidth) -> single space
        frag("TMCP", 94, 559.7, 24),
        frag("QUÂN", 121, 560, 24),
        frag("ĐỘ", 148, 560, 12),
        frag("I", 160.2, 560, 4), // gap = 0.2 (tight kerning) -> no space => "ĐỘI"
        frag("MB", 167, 560, 12),
        frag("BANK", 182, 560, 24),

        // Table header with tight diacritic splits
        frag("Ng", 40, 520, 11),
        frag("ày", 51.3, 520.2, 10), // gap 0.3 -> "Ngày"
        frag("giao", 64, 520, 20),
        frag("dịch", 87, 519.8, 18),
        frag("Phát sinh nợ", 170, 520, 62),
        frag("Phát sinh có", 270, 520, 62),
        frag("Số dư", 370, 520, 32),
        frag("Nội dung giao dịch", 450, 520, 95),

        // Data row 1
        frag("01/11/2026", 40, 495, 52),
        frag("0", 220, 495, 6),
        frag("2.000.000", 285, 495, 47),
        frag("12.000.000", 365, 495, 52),
        frag("Ủng hộ", 450, 495, 34),
        frag("nước sạch", 487, 495.5, 48),

        // Data row 2
        frag("02/11/2026", 40, 475, 52),
        frag("500.000", 195, 475, 36),
        frag("0", 325, 475, 6),
        frag("11.500.000", 365, 475, 52),
        frag("Chi vật tư", 450, 475, 50),
      ],
    }

    const result = extractPdfTableGrid([page])
    expect(result.isLikelyScanned).toBe(false)
    expect(result.grid[0]).toEqual(["NGÂN HÀNG TMCP QUÂN ĐỘI MB BANK"])
    expect(result.grid[1]).toEqual(["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung giao dịch"])
    expect(result.grid[2]).toEqual(["01/11/2026", "0", "2.000.000", "12.000.000", "Ủng hộ nước sạch"])
    expect(result.grid[3]).toEqual(["02/11/2026", "500.000", "0", "11.500.000", "Chi vật tư"])

    const layout = detectBankLayout(result.grid)
    expect(layout.bankId).toBe("mb")
    const reconciled = reconcileStatementGrid(result.grid, layout)
    expect(reconciled.summary.balanceStatus).toBe("continuous")
  })

  it("merges 2-line wrapped bilingual headers, refines right-aligned valleys, and deduplicates pages 2..N", () => {
    const page1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK", 40, 560),
        // 2-line wrapped bilingual header
        frag("Ngày GD", 40, 525, 42),
        frag("Số CT", 130, 525, 30),
        frag("Số tiền", 215, 525, 36),
        frag("Số tiền", 315, 525, 36),
        frag("Số dư", 420, 525, 32),
        frag("Nội dung chi tiết", 500, 525, 85),

        frag("(Date)", 40, 513, 30),
        frag("(Doc No)", 130, 513, 42),
        frag("ghi nợ", 215, 513, 32),
        frag("ghi có", 315, 513, 32),
        frag("(VND)", 420, 513, 30),
        frag("(Transactions in detail)", 500, 513, 110),

        // Row 1 (right-aligned numbers extending slightly past header edges)
        frag("01/11/2026", 40, 488, 52),
        frag("5241.10001", 130, 488, 52),
        frag("0", 256, 488, 6),
        frag("5.000.000", 310, 488, 48),
        frag("15.000.000", 405, 488, 52),
        frag("GV-DEMO-001 NGUYEN VAN MAU", 500, 488, 145),

        // Bottom boilerplate footer + pagination
        frag("Chứng từ điện tử in tự động - Hotline 1900545413", 40, 26),
        frag("Trang 1/2", 760, 14),
      ],
    }

    const page2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [
        // Repeated bank title banner
        frag("NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK", 40, 560),
        // Repeated 2-line header
        frag("Ngày GD", 40, 525, 42),
        frag("Số CT", 130, 525, 30),
        frag("Số tiền", 215, 525, 36),
        frag("Số tiền", 315, 525, 36),
        frag("Số dư", 420, 525, 32),
        frag("Nội dung chi tiết", 500, 525, 85),

        frag("(Date)", 40, 513, 30),
        frag("(Doc No)", 130, 513, 42),
        frag("ghi nợ", 215, 513, 32),
        frag("ghi có", 315, 513, 32),
        frag("(VND)", 420, 513, 30),
        frag("(Transactions in detail)", 500, 513, 110),

        // Row 2
        frag("02/11/2026", 40, 488, 52),
        frag("5241.10002", 130, 488, 52),
        frag("2.000.000", 214, 488, 48),
        frag("0", 352, 488, 6),
        frag("13.000.000", 405, 488, 52),
        frag("CHI GIAI NGAN DOT 1", 500, 488, 110),

        // Summary row must not be dropped or merged
        frag("Tổng cộng", 40, 455, 50),
        frag("2.000.000", 214, 455, 48),
        frag("5.000.000", 310, 455, 48),
        frag("13.000.000", 405, 455, 52),

        frag("Page 2 of 2", 750, 14),
      ],
    }

    const result = extractPdfTableGrid([page1, page2])
    expect(result.totalPages).toBe(2)
    expect(result.processedPages).toBe(2)
    expect(result.grid).toHaveLength(5) // preamble + merged header + row1 + row2 + summary
    expect(result.grid[1][2]).toBe("Số tiền ghi nợ")
    expect(result.grid[1][3]).toBe("Số tiền ghi có")
    expect(result.grid[2][5]).toBe("GV-DEMO-001 NGUYEN VAN MAU")
    expect(result.grid[3][5]).toBe("CHI GIAI NGAN DOT 1")
    expect(result.grid[4][0]).toBe("Tổng cộng")

    const layout = detectBankLayout(result.grid)
    expect(layout.bankId).toBe("vcb")
    const reconciled = reconcileStatementGrid(result.grid, layout)
    expect(reconciled.summary.totalRows).toBe(2)
    expect(reconciled.summary.balanceStatus).toBe("continuous")
  })

  it("merges multi-line wrapped descriptions, standalone times, and VCB doc codes while capping at MAX_CONTINUATION_LINES", () => {
    const items: PdfTextFragment[] = [
      frag("SAO KÊ TÀI KHOẢN - VIETCOMBANK", 40, 780),
      frag("Ngày giao dịch", 40, 750, 75),
      frag("Số CT", 140, 750, 35),
      frag("Ghi nợ", 220, 750, 40),
      frag("Ghi có", 300, 750, 40),
      frag("Số dư", 380, 750, 40),
      frag("Nội dung chi tiết", 460, 750, 95),

      // Transaction 1: date on line 1, standalone time on line 2, VCB doc code on line 3, wrapped desc
      frag("03/11/2026", 40, 725, 55),
      frag("0", 240, 725, 8),
      frag("1.500.000", 295, 725, 50),
      frag("11.500.000", 375, 725, 55),
      frag("NGUYEN VAN MAU UNG HO", 460, 725, 130),

      frag("09:15:42", 40, 712, 45),
      frag("GV-DEMO-777 NUOC SACH", 460, 712, 125),

      frag("5241.88123", 40, 699, 55),
      frag("VUNG CAO HA GIANG", 460, 699, 105),
    ]

    // Transaction 2 with 15 continuation lines (should cap merges at MAX_CONTINUATION_LINES = 12)
    items.push(
      frag("04/11/2026", 40, 665, 55),
      frag("FT002", 140, 665, 32),
      frag("500.000", 220, 665, 42),
      frag("0", 335, 665, 8),
      frag("11.000.000", 375, 665, 55),
      frag("LINE0", 460, 665, 35)
    )
    for (let k = 1; k <= MAX_CONTINUATION_LINES + 3; k += 1) {
      items.push(frag(`CONT${k}`, 460, 665 - k * 13, 40))
    }

    const result = extractPdfTableGrid([{ pageNumber: 1, width: 842, height: 842, items }])
    const row1 = result.grid[2]
    expect(row1[0]).toBe("03/11/2026 09:15:42")
    expect(row1[1]).toBe("5241.88123")
    expect(row1[5]).toBe("NGUYEN VAN MAU UNG HO GV-DEMO-777 NUOC SACH VUNG CAO HA GIANG")

    const row2 = result.grid[3]
    expect(row2[5]).toContain(`CONT${MAX_CONTINUATION_LINES}`)
    expect(row2[5]).not.toContain(`CONT${MAX_CONTINUATION_LINES + 1}`)
  })

  it("falls back to headerless X-gap valley clustering so inferColumnsFromContent() can still map columns", () => {
    const page: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("AGRIBANK - SAO KÊ GIAO DỊCH", 40, 560),
        // Cryptic headerless rows (no recognizable Vietnamese/English financial header)
        frag("01/11/2026", 40, 520, 52),
        frag("AG01", 130, 520, 26),
        frag("0", 220, 520, 8),
        frag("2.000.000", 290, 520, 48),
        frag("12.000.000", 390, 520, 52),
        frag("GV-DEMO-101 UNG HO", 490, 520, 110),

        frag("02/11/2026", 40, 500, 52),
        frag("AG02", 130, 500, 26),
        frag("0", 220, 500, 8),
        frag("3.000.000", 290, 500, 48),
        frag("15.000.000", 390, 500, 52),
        frag("GV-DEMO-102 UNG HO", 490, 500, 110),

        frag("03/11/2026", 40, 480, 52),
        frag("AG03", 130, 480, 26),
        frag("4.000.000", 200, 480, 48),
        frag("0", 330, 480, 8),
        frag("11.000.000", 390, 480, 52),
        frag("CHI VAT TU XAY DUNG", 490, 480, 110),

        frag("04/11/2026", 40, 460, 52),
        frag("AG04", 130, 460, 26),
        frag("0", 220, 460, 8),
        frag("1.000.000", 290, 460, 48),
        frag("12.000.000", 390, 460, 52),
        frag("UNG HO THEM", 490, 460, 70),
      ],
    }

    const result = extractPdfTableGrid([page])
    expect(result.isLikelyScanned).toBe(false)
    expect(result.grid).toHaveLength(5) // 1 preamble + 4 data rows

    const layout = detectBankLayout(result.grid)
    expect(layout.bankId).toBe("agribank")
    expect(layout.bankBin).toBe("970405")
    expect(layout.detectionMethod).toBe("content-math")

    const reconciled = reconcileStatementGrid(result.grid, layout)
    expect(reconciled.summary.balanceStatus).toBe("continuous")
    expect(reconciled.summary.totalRows).toBe(4)
  })

  it("flags scanned/image-only PDFs and respects maxRows truncation cap", () => {
    const scannedEmpty = extractPdfTableGrid([
      { pageNumber: 1, width: 595, height: 842, items: [], hasImageOperators: true },
    ])
    expect(scannedEmpty.isLikelyScanned).toBe(true)
    expect(scannedEmpty.grid).toEqual([])

    const scannedLowCharsWithImages = extractPdfTableGrid([
      { pageNumber: 1, width: 595, height: 842, items: [frag("Trang 1/4", 500, 20)], hasImageOperators: true },
      { pageNumber: 2, width: 595, height: 842, items: [frag("Trang 2/4", 500, 20)], hasImageOperators: true },
      { pageNumber: 3, width: 595, height: 842, items: [frag("Trang 3/4", 500, 20)], hasImageOperators: true },
      { pageNumber: 4, width: 595, height: 842, items: [frag("Trang 4/4", 500, 20)], hasImageOperators: true },
      { pageNumber: 5, width: 595, height: 842, items: [frag("Trang 5/5", 500, 20)], hasImageOperators: true },
    ])
    expect(scannedLowCharsWithImages.totalExtractedChars).toBe(40)
    expect(scannedLowCharsWithImages.isLikelyScanned).toBe(true)

    // Row cap truncation
    const manyItems: PdfTextFragment[] = [
      frag("BIDV - SAO KE", 40, 800),
      frag("Ngày giao dịch", 40, 770, 75),
      frag("Số tiền ghi nợ", 170, 770, 70),
      frag("Số tiền ghi có", 270, 770, 70),
      frag("Số dư", 370, 770, 40),
      frag("Nội dung", 450, 770, 50),
    ]
    for (let r = 0; r < 10; r += 1) {
      const y = 740 - r * 18
      manyItems.push(
        frag(`0${(r % 9) + 1}/11/2026`, 40, y, 52),
        frag("0", 220, y, 6),
        frag("100.000", 280, y, 40),
        frag(`${100000 * (r + 1)}`, 370, y, 45),
        frag(`Giao dịch số ${r + 1}`, 450, y, 75)
      )
    }

    const capped = extractPdfTableGrid([{ pageNumber: 1, width: 842, height: 842, items: manyItems }], { maxRows: 5 })
    expect(capped.truncatedByRows).toBe(true)
    expect(capped.grid).toHaveLength(5)
  })

  it("clamps adversarial x=1e9 coordinates without OOM and caps headerless columns at MAX_PDF_COLUMNS", () => {
    const adversarialHeadered: PdfPageText = {
      pageNumber: 1,
      width: 0,
      height: 595,
      items: [
        frag("MB BANK - SAO KÊ", 40, 560),
        frag("Ngày giao dịch", 40, 520, 70),
        frag("Phát sinh nợ", 170, 520, 62),
        frag("Phát sinh có", 270, 520, 62),
        frag("Số dư", 370, 520, 32),
        frag("Nội dung", 450, 520, 50),

        frag("01/11/2026", 40, 495, 52),
        frag("0", 220, 495, 6),
        frag("2.000.000", 285, 495, 47),
        frag("12.000.000", 365, 495, 52),
        frag("Ủng hộ hợp lệ", 450, 495, 65),
        frag("OUTLIER", 1e9, 495, 40),

        frag("02/11/2026", 40, 475, 52),
        frag("500.000", 195, 475, 36),
        frag("0", 325, 475, 6),
        frag("11.500.000", 365, 475, 52),
        frag("Chi vật tư", 450, 475, 50),
      ],
    }

    const res = extractPdfTableGrid([adversarialHeadered])
    expect(res.isLikelyScanned).toBe(false)
    expect(res.grid.length).toBeGreaterThanOrEqual(4)
    expect(res.grid[2][2]).toBe("2.000.000")

    // Adversarial headerless PDF with 40 wide columns + x = 1e9 outlier
    const wideItems: PdfTextFragment[] = [frag("NO HEADER TABLE WITH MANY COLUMNS", 10, 800)]
    for (let r = 0; r < 4; r += 1) {
      const y = 760 - r * 18
      for (let c = 0; c < 40; c += 1) {
        wideItems.push(frag(`C${c}`, 10 + c * 60, y, 16))
      }
      wideItems.push(frag("FAR", 1e9, y, 20))
    }
    const wideRes = extractPdfTableGrid([{ pageNumber: 1, width: 2500, height: 842, items: wideItems }])
    expect(wideRes.grid.length).toBeGreaterThanOrEqual(4)
    for (const row of wideRes.grid) {
      expect(row.length).toBeLessThanOrEqual(MAX_PDF_COLUMNS)
    }
  })

  it("preserves page-2 first transaction row when page 2 repeats only line 1 of a 2-line header directly above it", () => {
    const page1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("VIETCOMBANK - SAO KÊ TÀI KHOẢN", 40, 560),
        // 2-line header on page 1
        frag("Ngày GD", 40, 525, 42),
        frag("Số tiền", 215, 525, 36),
        frag("Số tiền", 315, 525, 36),
        frag("Số dư", 420, 525, 32),
        frag("Nội dung chi tiết", 500, 525, 85),

        frag("(Date)", 40, 513, 30),
        frag("ghi nợ", 215, 513, 32),
        frag("ghi có", 315, 513, 32),
        frag("(VND)", 420, 513, 30),
        frag("(Details)", 500, 513, 45),

        // Page 1 tx
        frag("01/11/2026", 40, 488, 52),
        frag("0", 240, 488, 6),
        frag("3.000.000", 310, 488, 48),
        frag("13.000.000", 405, 488, 52),
        frag("Ủng hộ đợt 1", 500, 488, 70),
      ],
    }

    const page2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [
        // Page 2 repeats ONLY line 1 of the 2-line header
        frag("Ngày GD", 40, 525, 42),
        frag("Số tiền", 215, 525, 36),
        frag("Số tiền", 315, 525, 36),
        frag("Số dư", 420, 525, 32),
        frag("Nội dung chi tiết", 500, 525, 85),

        // Real transaction row immediately underneath (dy = 12 <= 20!)
        frag("02/11/2026", 40, 513, 52),
        frag("1.000.000", 214, 513, 48),
        frag("0", 345, 513, 6),
        frag("12.000.000", 405, 513, 52),
        frag("CHI GIAI NGAN TRANG 2", 500, 513, 115),
      ],
    }

    const result = extractPdfTableGrid([page1, page2])
    const layout = detectBankLayout(result.grid)
    const reconciled = reconcileStatementGrid(result.grid, layout)

    expect(reconciled.summary.totalRows).toBe(2)
    expect(reconciled.rows[1].dateText).toBe("02/11/2026")
    expect(reconciled.rows[1].amountVnd).toBe(1_000_000)
    expect(reconciled.rows[1].rawDescription).toBe("CHI GIAI NGAN TRANG 2")
    expect(reconciled.summary.balanceStatus).toBe("continuous")
  })

  it("does not split continuation lines on dates inside description when header has no date column", () => {
    const page: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("MB BANK - SAO KÊ RÚT GỌN", 40, 560),
        frag("Phát sinh nợ", 100, 520, 62),
        frag("Phát sinh có", 210, 520, 62),
        frag("Số dư", 320, 520, 32),
        frag("Nội dung giao dịch", 420, 520, 95),

        frag("0", 145, 495, 6),
        frag("2.000.000", 210, 495, 47),
        frag("12.000.000", 315, 495, 52),
        frag("Ủng hộ chiến dịch ngày", 420, 495, 115),
        // Continuation line whose description cell happens to be a bare date string
        frag("05/11/2026", 420, 482, 52),
      ],
    }

    const result = extractPdfTableGrid([page])
    expect(result.grid).toHaveLength(3) // preamble + header + 1 merged row
    expect(result.grid[2][3]).toBe("Ủng hộ chiến dịch ngày 05/11/2026")
  })

  it("merges unparenthesized 2-line bilingual Techcombank/BIDV headers and deduplicates page-2 English header line cleanly", () => {
    const page1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM - TECHCOMBANK", 40, 565, 250),
        // Line 1: Vietnamese column headers
        frag("Ngày giao dịch", 40, 530, 68),
        frag("Nợ", 220, 530, 18),
        frag("Có", 320, 530, 18),
        frag("Số dư", 420, 530, 32),
        frag("Nội dung", 500, 530, 48),
        // Line 2: Unparenthesized English translations directly underneath (no "/" or "()")
        frag("Transaction Date", 40, 517, 74),
        frag("Debit", 220, 517, 26),
        frag("Credit", 320, 517, 28),
        frag("Balance", 420, 517, 36),
        frag("Description", 500, 517, 52),
        // Page 1 transactions
        frag("01/11/2026", 40, 490, 52),
        frag("0", 232, 490, 6),
        frag("5.000.000", 300, 490, 48),
        frag("15.000.000", 405, 490, 52),
        frag("Ủng hộ trang 1 đợt A", 500, 490, 105),

        frag("02/11/2026", 40, 470, 52),
        frag("1.000.000", 200, 470, 48),
        frag("0", 342, 470, 6),
        frag("14.000.000", 405, 470, 52),
        frag("Chi vật tư cuối trang 1", 500, 470, 115),
      ],
    }

    const page2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [
        frag("NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM - TECHCOMBANK", 40, 565, 250),
        // Repeated unparenthesized 2-line bilingual header on page 2
        frag("Ngày giao dịch", 40, 530, 68),
        frag("Nợ", 220, 530, 18),
        frag("Có", 320, 530, 18),
        frag("Số dư", 420, 530, 32),
        frag("Nội dung", 500, 530, 48),

        frag("Transaction Date", 40, 517, 74),
        frag("Debit", 220, 517, 26),
        frag("Credit", 320, 517, 28),
        frag("Balance", 420, 517, 36),
        frag("Description", 500, 517, 52),
        // Page 2 transaction
        frag("03/11/2026", 40, 490, 52),
        frag("0", 232, 490, 6),
        frag("2.000.000", 300, 490, 48),
        frag("16.000.000", 405, 490, 52),
        frag("Ủng hộ trang 2 đợt B", 500, 490, 105),
      ],
    }

    const result = extractPdfTableGrid([page1, page2])
    // Preamble (1) + merged bilingual header (1) + 3 transactions (no leaked English header line!)
    expect(result.grid).toHaveLength(5)
    expect(result.grid[1]).toEqual([
      "Ngày giao dịch / Transaction Date",
      "Nợ / Debit",
      "Có / Credit",
      "Số dư / Balance",
      "Nội dung / Description",
    ])

    const layout = detectBankLayout(result.grid)
    expect(layout.bankId).toBe("tcb")
    const reconciled = reconcileStatementGrid(result.grid, layout)

    expect(reconciled.summary.totalRows).toBe(3)
    expect(reconciled.summary.balanceStatus).toBe("continuous")
    // Confirm page 1's last transaction was NOT corrupted by page 2's repeated English header line
    expect(reconciled.rows[1].rawDescription).toBe("Chi vật tư cuối trang 1")
    expect(reconciled.rows[1].rawDescription).not.toContain("Description")
    expect(reconciled.rows[1].rawDescription).not.toContain("Transaction Date")
    expect(reconciled.rows[2].rawDescription).toBe("Ủng hộ trang 2 đợt B")
  })

  it("skips repeated page-2+ exotic headers without corrupting page 1's last row, while never dropping identical monetary rows with non-standard or absent dates", () => {
    // (a) Multi-page exotic-header PDF: ColA/ColB/ColC/ColD repeated on page 2 is skipped cleanly
    const exoticPage1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("HDBANK CUSTOM EXPORT", 40, 565, 160),
        frag("ColA", 40, 530, 32),
        frag("ColB", 200, 530, 32),
        frag("ColC", 320, 530, 32),
        frag("ColD", 440, 530, 32),
        frag("01/11/2026", 40, 500, 54),
        frag("+1.000.000", 190, 500, 54),
        frag("HDREF1", 320, 500, 42),
        frag("Giao dich cuoi trang 1", 440, 500, 120),
      ],
    }

    const exoticPage2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [
        frag("ColA", 40, 530, 32),
        frag("ColB", 200, 530, 32),
        frag("ColC", 320, 530, 32),
        frag("ColD", 440, 530, 32),
        frag("02/11/2026", 40, 500, 54),
        frag("+2.000.000", 190, 500, 54),
        frag("HDREF2", 320, 500, 42),
        frag("Giao dich dau trang 2", 440, 500, 120),
      ],
    }

    const exoticResult = extractPdfTableGrid([exoticPage1, exoticPage2])
    // Preamble (1) + header (1) + 2 transactions = 4 rows; page 1's amount must NOT be merged with "ColB"
    expect(exoticResult.grid).toHaveLength(4)
    expect(exoticResult.grid[1]).toEqual(["ColA", "ColB", "ColC", "ColD"])
    expect(exoticResult.grid[2]).toEqual(["01/11/2026", "+1.000.000", "HDREF1", "Giao dich cuoi trang 1"])
    expect(exoticResult.grid[3]).toEqual(["02/11/2026", "+2.000.000", "HDREF2", "Giao dich dau trang 2"])

    // (b1) Identical headerless monetary rows on page 1 & page 2 with non-standard date ("01 Nov 2026")
    const nonStdDatePage1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [frag("01 Nov 2026", 40, 510, 62), frag("500.000", 220, 510, 42), frag("UNG HO DINH KY", 380, 510, 96)],
    }
    const nonStdDatePage2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [frag("01 Nov 2026", 40, 510, 62), frag("500.000", 220, 510, 42), frag("UNG HO DINH KY", 380, 510, 96)],
    }

    const nonStdResult = extractPdfTableGrid([nonStdDatePage1, nonStdDatePage2])
    expect(nonStdResult.grid).toHaveLength(2)
    expect(nonStdResult.grid[0]).toEqual(["01 Nov 2026", "500.000", "UNG HO DINH KY"])
    expect(nonStdResult.grid[1]).toEqual(["01 Nov 2026", "500.000", "UNG HO DINH KY"])

    // (b2) Identical headerless monetary rows on page 1 & page 2 with NO date column at all
    const noDatePage1: PdfPageText = {
      pageNumber: 1,
      width: 842,
      height: 595,
      items: [
        frag("TX-REPEAT", 40, 510, 58),
        frag("1.000.000", 220, 510, 50),
        frag("CHUYEN KHOAN UNG HO", 380, 510, 125),
      ],
    }
    const noDatePage2: PdfPageText = {
      pageNumber: 2,
      width: 842,
      height: 595,
      items: [
        frag("TX-REPEAT", 40, 510, 58),
        frag("1.000.000", 220, 510, 50),
        frag("CHUYEN KHOAN UNG HO", 380, 510, 125),
      ],
    }

    const noDateResult = extractPdfTableGrid([noDatePage1, noDatePage2])
    expect(noDateResult.grid).toHaveLength(2)
    expect(noDateResult.grid[0]).toEqual(["TX-REPEAT", "1.000.000", "CHUYEN KHOAN UNG HO"])
    expect(noDateResult.grid[1]).toEqual(["TX-REPEAT", "1.000.000", "CHUYEN KHOAN UNG HO"])
  })

  it("flags vertically centred wrapped description lines closer to the next dated row (DOS/Give#1173)", () => {
    // Row 1 is a single-line row at y=500.
    // Row 2 has vertically centred date/amount at y=458, with its leading wrapped description
    // ("UNG HO GV234567Q") sitting above at y=470 (gap 30 from row 1, gap 12 to row 2).
    const centeredPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        // Row 1 (single-line)
        frag("15/11/2026", 40, 500, 55),
        frag("Chuyen khoan dot 1", 140, 500, 110),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        // Row 2 leading wrapped line above its vertically centred date/amount
        frag("UNG HO GV234567Q", 140, 470, 110),
        frag("16/11/2026", 40, 458, 55),
        frag("mua lu mien Trung", 140, 458, 110),
        frag("200,000", 340, 458, 45),
        frag("1,700,000", 460, 458, 55),
      ],
    }

    const centeredResult = extractPdfTableGrid([centeredPage])
    expect(centeredResult.hasAmbiguousContinuation).toBe(true)

    // Contrast: normal top-aligned wrapped line sits closely below row 1 (gap 12) and far from row 2 (gap 30).
    const topAlignedPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        // Row 1 with wrapped continuation line tightly below (y=500 -> y=488, gap 12)
        frag("15/11/2026", 40, 500, 55),
        frag("Chuyen khoan dot 1", 140, 500, 110),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        frag("chi tiet them cua dong 1", 140, 488, 120),
        // Row 2 well below (y=450, gap 38)
        frag("16/11/2026", 40, 450, 55),
        frag("Chuyen khoan dot 2", 140, 450, 110),
        frag("200,000", 340, 450, 45),
        frag("1,700,000", 460, 450, 55),
      ],
    }

    const topAlignedResult = extractPdfTableGrid([topAlignedPage])
    expect(topAlignedResult.hasAmbiguousContinuation).toBeUndefined()
  })

  it("emits footer bank name, currency, and time-range lines as separate rows instead of merging into the last transaction (DOS/Give#1173)", () => {
    const pageWithFooters: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Ung ho mua lu", 140, 500, 90),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        // Footer lines below the last transaction (above the bottom 8% margin)
        frag("Loại tiền: USD", 40, 440, 80),
        frag("Ngân hàng TMCP Kỹ thương Việt Nam", 40, 420, 180),
        frag("Từ giờ 08:00 đến giờ 15:00", 40, 400, 140),
      ],
    }

    const result = extractPdfTableGrid([pageWithFooters])
    // Header + 1 tx row + 3 separate footer rows = 5 rows
    expect(result.grid).toHaveLength(5)
    expect(result.grid[1][1]).toBe("Ung ho mua lu")
    expect(result.grid[2]).toEqual(["Loại tiền: USD"])
    expect(result.grid[3]).toEqual(["Ngân hàng TMCP Kỹ thương Việt Nam"])
    expect(result.grid[4]).toEqual(["Từ giờ 08:00 đến giờ 15:00"])
  })

  it("keeps mid-table wrapped memos mentioning a bank name merged, flags cross-page ambiguous wraps, and preserves bottom-8% metadata lines (DOS/Give#1173)", () => {
    // 1. Mid-table wrapped memo mentioning VIETCOMBANK stays merged with row 1.
    const midTableBankMemoPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Ung ho mua lu", 140, 500, 90),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        frag("GV234567Q tai VIETCOMBANK", 140, 488, 140),
        frag("16/11/2026", 40, 440, 55),
        frag("Ung ho dot 2", 140, 440, 80),
        frag("200,000", 340, 440, 45),
        frag("1,700,000", 460, 440, 55),
        // Bottom 8% (y <= 67.36 on 842pt page) metadata lines must NOT be discarded!
        frag("Từ giờ 08:00 đến giờ 15:00", 40, 45, 140),
        frag("Loại tiền: USD", 40, 30, 80),
      ],
    }

    const midRes = extractPdfTableGrid([midTableBankMemoPage])
    expect(midRes.hasAmbiguousContinuation).toBeUndefined()
    expect(midRes.grid[1][1]).toContain("GV234567Q tai VIETCOMBANK")
    expect(midRes.grid).toContainEqual(["Từ giờ 08:00 đến giờ 15:00"])
    expect(midRes.grid).toContainEqual(["Loại tiền: USD"])

    // 2. Cross-page leading wrapped line at top of page 2 before page 2's first dated row -> ambiguous.
    const crossPage1: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Chuyen khoan dot 1", 140, 500, 110),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
      ],
    }
    const crossPage2: PdfPageText = {
      pageNumber: 2,
      width: 595,
      height: 842,
      items: [
        frag("UNG HO GV234567Q", 140, 760, 110),
        frag("16/11/2026", 40, 745, 55),
        frag("Chuyen khoan dot 2", 140, 745, 110),
        frag("200,000", 340, 745, 45),
        frag("1,700,000", 460, 745, 55),
      ],
    }

    const crossRes = extractPdfTableGrid([crossPage1, crossPage2])
    expect(crossRes.hasAmbiguousContinuation).toBe(true)
  })

  it("flags headerless continuations as ambiguous, flags truncated >18-line preambles, preserves bottom-8% GV codes, and keeps wrapped ref continuations (DOS/Give#1173)", () => {
    // 1. Headerless PDF with continuation line -> hasAmbiguousContinuation = true, trailing footer separated
    const headerlessWrapPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("15/11/2026", 40, 500, 55),
        frag("500,000", 220, 500, 45),
        frag("1,500,000", 360, 500, 55),
        frag("UNG HO GV234567Q", 140, 470, 110),
        frag("16/11/2026", 40, 458, 55),
        frag("200,000", 220, 458, 45),
        frag("1,700,000", 360, 458, 55),
        frag("Loại tiền: USD", 40, 400, 80),
      ],
    }
    const headerlessRes = extractPdfTableGrid([headerlessWrapPage])
    expect(headerlessRes.hasAmbiguousContinuation).toBe(true)
    expect(headerlessRes.grid).toContainEqual(["Loại tiền: USD"])

    // 2. Preamble with 20 lines (> MAX_PREAMBLE_ROWS=18) -> sets truncatedByRows = true
    const longPreambleItems: PdfTextFragment[] = []
    for (let i = 0; i < 20; i += 1) {
      longPreambleItems.push(frag(`Thong tin tieu de dong ${i + 1}`, 40, 800 - i * 14, 150))
    }
    longPreambleItems.push(
      frag("Ngày giao dịch", 40, 500, 75),
      frag("Số tham chiếu", 130, 500, 65),
      frag("Diễn giải", 220, 500, 50),
      frag("Phát sinh có", 360, 500, 65),
      frag("Số dư", 460, 500, 40),
      frag("15/11/2026", 40, 470, 55),
      frag("FT26319", 130, 470, 45),
      frag("Ung ho", 220, 470, 50),
      frag("500,000", 360, 470, 45),
      frag("1,500,000", 460, 470, 55),
      frag("001234567", 130, 458, 50)
    )
    const longPreambleRes = extractPdfTableGrid([{ pageNumber: 1, width: 595, height: 842, items: longPreambleItems }])
    expect(longPreambleRes.truncatedByRows).toBe(true)
    const txRow = longPreambleRes.grid.find((r) => r[0] === "15/11/2026")
    expect(txRow?.[1]).toBe("FT26319 001234567")

    // 3. One-line bilingual header must NOT swallow a vertically-centred first row's leading memo line
    const bilingualFirstRowPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch/Date", 40, 540, 85),
        frag("Diễn giải/Description", 140, 540, 100),
        frag("Phát sinh có/Credit", 340, 540, 85),
        frag("Số dư/Balance", 460, 540, 65),
        frag("UNG HO GV234567Q", 140, 520, 110),
        frag("15/11/2026", 40, 508, 55),
        frag("mua lu mien Trung", 140, 508, 110),
        frag("500,000", 340, 508, 45),
        frag("1,500,000", 460, 508, 55),
      ],
    }
    const bilingualFirstRowRes = extractPdfTableGrid([bilingualFirstRowPage])
    expect(bilingualFirstRowRes.grid[0]?.[1]).toBe("Diễn giải/Description")
    expect(bilingualFirstRowRes.grid[1]?.[1]).toBe("UNG HO GV234567Q")

    // 4. Wrapped memo mentioning a bank name 12pt below the final transaction fails closed via hasAmbiguousContinuation
    const finalRowBankWrapPage: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Ung ho mua lu", 140, 500, 90),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        frag("GV234567Q tai VIETCOMBANK", 140, 488, 140),
      ],
    }
    const finalRowBankWrapRes = extractPdfTableGrid([finalRowBankWrapPage])
    expect(finalRowBankWrapRes.hasAmbiguousContinuation).toBe(true)

    // 5. Last transaction's wrapped memo spilling onto page 2 with no subsequent transaction -> ambiguous
    const lastRowCrossPage1: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 100, 55),
        frag("UNG HO", 140, 100, 55),
        frag("500,000", 340, 100, 45),
        frag("1,500,000", 460, 100, 55),
      ],
    }
    const lastRowCrossPage2: PdfPageText = {
      pageNumber: 2,
      width: 595,
      height: 842,
      items: [frag("GV234567Q", 140, 760, 70)],
    }
    const lastRowCrossRes = extractPdfTableGrid([lastRowCrossPage1, lastRowCrossPage2])
    expect(lastRowCrossRes.hasAmbiguousContinuation).toBe(true)

    // 6. Last transaction with > MAX_CONTINUATION_LINES (13 wrapped lines) -> ambiguous
    const overflowItems: PdfTextFragment[] = [
      frag("Ngày giao dịch", 40, 780, 75),
      frag("Diễn giải", 140, 780, 50),
      frag("Phát sinh có", 340, 780, 65),
      frag("Số dư", 460, 780, 40),
      frag("15/11/2026", 40, 750, 55),
      frag("Dong mo dau", 140, 750, 80),
      frag("500,000", 340, 750, 45),
      frag("1,500,000", 460, 750, 55),
    ]
    for (let k = 1; k <= 13; k += 1) {
      overflowItems.push(frag(`Dong tiep theo ${k}`, 140, 750 - k * 12, 95))
    }
    const overflowRes = extractPdfTableGrid([{ pageNumber: 1, width: 595, height: 842, items: overflowItems }])
    expect(overflowRes.hasAmbiguousContinuation).toBe(true)

    // 7. Two-line page-1 footer on a 2-page PDF is deferred cleanly after page 2's transaction (no mid-table orphan)
    const twoLineFooterPage1: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Ung ho dot 1", 140, 500, 90),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        // Two-line footer well below the transaction
        frag("Ngân hàng TMCP Kỹ thương Việt Nam", 40, 420, 180),
        frag("191 Bà Triệu, Hà Nội", 40, 406, 120),
      ],
    }
    const twoLineFooterPage2: PdfPageText = {
      pageNumber: 2,
      width: 595,
      height: 842,
      items: [
        frag("16/11/2026", 40, 740, 55),
        frag("Ung ho dot 2", 140, 740, 90),
        frag("200,000", 340, 740, 45),
        frag("1,700,000", 460, 740, 55),
      ],
    }
    const twoLineFooterRes = extractPdfTableGrid([twoLineFooterPage1, twoLineFooterPage2])
    expect(twoLineFooterRes.hasAmbiguousContinuation).toBeUndefined()
    // Header + tx1 + tx2 + 2 deferred footer rows = 5 rows; tx2 is directly after tx1
    expect(twoLineFooterRes.grid[1]?.[0]).toBe("15/11/2026")
    expect(twoLineFooterRes.grid[2]?.[0]).toBe("16/11/2026")
    expect(twoLineFooterRes.grid[3]).toEqual(["Ngân hàng TMCP Kỹ thương Việt Nam"])
    expect(twoLineFooterRes.grid[4]).toEqual(["191 Bà Triệu, Hà Nội"])

    // 8. Orphan memo line at bottom of page 1 (30pt gap or 18pt gap) before page 2 tx -> ambiguous
    const bottomMemoSplitPage1: PdfPageText = {
      pageNumber: 1,
      width: 595,
      height: 842,
      items: [
        frag("Ngày giao dịch", 40, 540, 75),
        frag("Diễn giải", 140, 540, 50),
        frag("Phát sinh có", 340, 540, 65),
        frag("Số dư", 460, 540, 40),
        frag("15/11/2026", 40, 500, 55),
        frag("Ung ho dot 1", 140, 500, 90),
        frag("500,000", 340, 500, 45),
        frag("1,500,000", 460, 500, 55),
        frag("UNG HO GV234567Q", 140, 470, 110),
      ],
    }
    const bottomMemoSplitRes = extractPdfTableGrid([bottomMemoSplitPage1, twoLineFooterPage2])
    expect(bottomMemoSplitRes.hasAmbiguousContinuation).toBe(true)
  })
})
