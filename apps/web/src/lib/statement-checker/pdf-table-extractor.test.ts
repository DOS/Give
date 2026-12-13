import { describe, expect, it } from "vitest"

import { detectBankLayout } from "./bank-detector"
import {
  extractPdfTableGrid,
  MAX_CONTINUATION_LINES,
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
})
