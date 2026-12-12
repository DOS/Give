import { describe, expect, it } from "vitest"

import { xlsxFile } from "@/test/xlsx-file"

import {
  analyzeLocalStatementFile,
  analyzeSampleBank,
  countStatementRowsByFilter,
  filterStatementRows,
  makeReferenceCode,
  MAX_STATEMENT_FILE_BYTES,
  STATEMENT_SAMPLE_PRESETS,
  StatementCheckerError,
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
})
