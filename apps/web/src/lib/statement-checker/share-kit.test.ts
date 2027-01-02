import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import { analyzeStatementCsv, analyzeStatementPaste, makeReferenceCode } from "./core"
import {
  buildStatementAuditCaptions,
  normalizeStatementAuditSha256Short,
  scrubStatementAuditBankLabel,
  STATEMENT_AUDIT_SHARE_TABS,
} from "./share-kit"
import type { BalanceStatus, DetectionMethod, StatementCheckResult } from "./types"

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const FORBIDDEN_ACCUSATORY_WORDS =
  /lừa\s*đảo|giả\s*mạo|gian\s*lận|cắt\s*ghép|ăn\s*chặn|bị\s*chỉnh\s*sửa\s*thủ\s*công|tố\s*cáo|phạm\s*tội|chiếm\s*đoạt/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])/iu,
  /zero-PII|Web\s*Crypto|UTF-8\s*BOM|64\s*ký\s*tự\s*hex|byte\s*gốc|digital\s*PDF|zero-custody|append-only|all-or-nothing/iu,
]

const VALID_SHA256 = "a1b2c3d4e5f67890abcdef1234567890a1b2c3d4e5f67890abcdef1234567890"
const VALID_GV_1 = makeReferenceCode("7K2M9Q")
const VALID_GV_2 = makeReferenceCode("4P8N3R")

function makeLocalStatementResult(overrides?: {
  discrepancy?: boolean
  noBalance?: boolean
  insufficientRows?: boolean
  bankId?: string
  bankName?: string
  detectionMethod?: DetectionMethod
  fileName?: string
  truncated?: boolean
  skippedInvalidRows?: number
  pdfMeta?: StatementCheckResult["pdfMeta"]
}): StatementCheckResult {
  const csv = overrides?.noBalance
    ? [
        "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
        "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Nội dung giao dịch,Tài khoản đối ứng",
        `01/11/2026,VCB01,0,5.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678 CCCD 001203045678 UNG HO",19034567890123`,
        `02/11/2026,VCB02,1.500.000,0,"CHI VAT TU HOA DON 01",19039999888877`,
      ].join("\n")
    : overrides?.insufficientRows
      ? [
          "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
          "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
          `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678",19034567890123`,
        ].join("\n")
      : overrides?.discrepancy
        ? [
            "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
            "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
            `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678",19034567890123`,
            `02/11/2026,VCB02,0,2.000.000,19.000.000,"${VALID_GV_2} TRAN THI BINH CCCD 001203045678",19031111222233`,
            `03/11/2026,VCB03,1.000.000,0,18.000.000,"CHI VAT TU",19039999888877`,
          ].join("\n")
        : [
            "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
            "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
            `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV_1} NGUYEN VAN AN SDT 0912345678 email an@example.vn",19034567890123`,
            `02/11/2026,VCB02,0,2.000.000,17.000.000,"${VALID_GV_2} TRAN THI BINH CCCD 001203045678",19031111222233`,
            `03/11/2026,VCB03,3.000.000,0,14.000.000,"CHI VAT TU HOA DON 01",19039999888877`,
          ].join("\n")

  const base = analyzeStatementCsv(csv, {
    sourceKind: "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: overrides?.fileName ?? "sao-ke-nguyen-van-an-19034567890123-0912345678.pdf",
  })

  return {
    ...base,
    layout: {
      ...base.layout,
      ...(overrides?.bankId !== undefined ? { bankId: overrides.bankId } : {}),
      ...(overrides?.bankName !== undefined ? { bankName: overrides.bankName } : {}),
      ...(overrides?.detectionMethod !== undefined ? { detectionMethod: overrides.detectionMethod } : {}),
    },
    summary: {
      ...base.summary,
      ...(overrides?.truncated ? { truncated: true } : {}),
      ...(overrides?.skippedInvalidRows !== undefined ? { skippedInvalidRows: overrides.skippedInvalidRows } : {}),
    },
    ...(overrides?.pdfMeta ? { pdfMeta: overrides.pdfMeta } : {}),
  }
}

function assertCleanAuditCaption(text: string) {
  expect(detectTextPiiKinds(text)).toEqual([])
  expect(containsGvCode(text)).toBe(false)
  expect(text).not.toContain("\u2014")
  expect(text).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  expect(text).not.toMatch(FORBIDDEN_ACCUSATORY_WORDS)
  for (const pattern of BANNED_JARGON_PATTERNS) {
    expect(text).not.toMatch(pattern)
  }
}

describe("buildStatementAuditCaptions (Give v113C, DOS/Give#1526)", () => {
  it("generates 3 distinct Vietnamese variants (zalo, facebook, comment) with bank label, counts, VND totals, continuous balance status, first-12-hex SHA-256, and canonical tool URL", () => {
    const result = makeLocalStatementResult()
    const captions = buildStatementAuditCaptions(result, {
      sha256Hex: VALID_SHA256.toUpperCase(),
      origin: "https://give.vn",
    })

    expect(captions.isSample).toBe(false)
    expect(captions.toolUrl).toBe("https://give.vn/kiem-tra-sao-ke")
    expect(captions.sha256Short).toBe("a1b2c3d4e5f6")

    expect(captions.zalo).not.toBe(captions.facebook)
    expect(captions.facebook).not.toBe(captions.comment)
    expect(captions.zalo).not.toBe(captions.comment)

    for (const variant of [captions.zalo, captions.facebook, captions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("Vietcombank")
      expect(variant).toContain("3 giao dịch")
      expect(variant).toMatch(/(?:2 giao dịch khớp mã GV|Khớp mã GV: 2 giao dịch)/)
      expect(variant).toContain("7.000.000 ₫")
      expect(variant).toContain("3.000.000 ₫")
      expect(variant).toContain("a1b2c3d4e5f6")
      expect(variant).not.toContain(VALID_SHA256)
      expect(variant).toContain("https://give.vn/kiem-tra-sao-ke")

      // Strict Decree 13 zero-PII & zero-GV: never leaks donor names, phones, CCCDs, emails, accounts, filenames, or GV codes
      expect(variant).not.toContain("NGUYEN VAN AN")
      expect(variant).not.toContain("TRAN THI BINH")
      expect(variant).not.toContain("0912345678")
      expect(variant).not.toContain("001203045678")
      expect(variant).not.toContain("19034567890123")
      expect(variant).not.toContain("an@example.vn")
      expect(variant).not.toContain("sao-ke-nguyen-van-an")
      expect(variant).not.toContain(VALID_GV_1)
      expect(variant).not.toContain(VALID_GV_2)
      expect(variant).not.toContain("CHI VAT TU")
    }

    expect(captions.zalo).toContain("Khớp mã GV: 2 giao dịch (7.000.000 ₫)")
    expect(captions.facebook).toContain("#MinhBachSaoKe")
    expect(captions.comment).toContain("tham khảo")
  })

  it("uses strictly neutral, non-accusatory wording without em-dashes when balance discrepancies exist", () => {
    const result = makeLocalStatementResult({ discrepancy: true })
    expect(result.summary.balanceStatus).toBe("discrepancy")

    const captions = buildStatementAuditCaptions(result, {
      sha256Hex: VALID_SHA256,
    })

    for (const variant of [captions.zalo, captions.facebook, captions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("chênh lệch")
      expect(variant).toMatch(/cần đối chiếu thêm với bản (?:sao kê )?gốc/i)
    }

    // Handles malformed discrepancy with empty discrepancy list and unknown runtime balanceStatus gracefully
    const emptyDiscrepancy: StatementCheckResult = {
      ...result,
      summary: { ...result.summary, balanceDiscrepancies: [] },
    }
    for (const variant of Object.values(buildStatementAuditCaptions(emptyDiscrepancy)).slice(0, 3) as string[]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("chênh lệch")
    }

    const unknownBalance: StatementCheckResult = {
      ...result,
      summary: { ...result.summary, balanceStatus: "unexpected" as BalanceStatus },
    }
    const fallbackCaptions = buildStatementAuditCaptions(unknownBalance)
    for (const variant of [fallbackCaptions.zalo, fallbackCaptions.facebook, fallbackCaptions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toMatch(/chưa đủ dòng/i)
    }
  })

  it("handles generic bank layouts without duplicated 'sao kê Sao kê', discloses AI column override honestly, and surfaces skippedInvalidRows caveats", () => {
    const genericCsv = [
      "Date,Debit,Credit,Description",
      '01/11/2026,0,5000000,"UNG HO DOT 1"',
      '02/11/2026,1000000,0,"CHI VAT TU"',
    ].join("\n")
    const genericResult = analyzeStatementCsv(genericCsv, {
      sourceKind: "local_file",
      sourceLabel: "Tệp từ máy của bạn",
      fileName: "generic.csv",
    })
    expect(genericResult.layout.bankId).toBe("generic")

    const genericCaptions = buildStatementAuditCaptions(genericResult)
    for (const variant of [genericCaptions.zalo, genericCaptions.facebook, genericCaptions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).not.toMatch(/sao kê\s+sao kê/iu)
      expect(variant).toContain("sao kê ngân hàng")
    }

    // Generic Vietnamese Thu/Chi CSV & TSV pastes must NEVER mention Sacombank in any share caption (DOS/Give#1846)
    for (const sep of [",", "\t"] as const) {
      const pastedFixture = [
        ["Ngày", "Mô tả", "Thu", "Chi"].join(sep),
        ["02/01/2027", "DEMO-THU", "100000", "0"].join(sep),
        ["02/01/2027", "DEMO-CHI", "0", "20000"].join(sep),
      ].join("\n")
      const { result: pastedResult } = analyzeStatementPaste(pastedFixture)
      expect(pastedResult.layout.bankId).toBe("generic")
      expect(pastedResult.layout.bankName).toBe("Chưa xác định ngân hàng")
      expect(pastedResult.summary.totalInboundVnd).toBe(100_000)
      expect(pastedResult.summary.totalOutboundVnd).toBe(20_000)
      expect(pastedResult.summary.totalInboundVnd - pastedResult.summary.totalOutboundVnd).toBe(80_000)

      const pastedCaptions = buildStatementAuditCaptions(pastedResult)
      for (const variant of [pastedCaptions.zalo, pastedCaptions.facebook, pastedCaptions.comment]) {
        assertCleanAuditCaption(variant)
        expect(variant).not.toMatch(/sacombank/i)
        expect(variant).toContain("sao kê ngân hàng")
        expect(variant).toContain("100.000 ₫")
        expect(variant).toContain("20.000 ₫")
      }
    }

    const aiOverrideResult = makeLocalStatementResult({
      detectionMethod: "ai-override",
      skippedInvalidRows: 3,
    })
    const aiCaptions = buildStatementAuditCaptions(aiOverrideResult, { sha256Hex: VALID_SHA256 })
    expect(aiCaptions.zalo).not.toContain("(100% trên trình duyệt)")
    for (const variant of [aiCaptions.zalo, aiCaptions.facebook, aiCaptions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("AI hỗ trợ nhận diện cột từ mẫu đã ẩn danh")
      expect(variant).toContain("3 dòng không đọc được số tiền")
    }
  })

  it("handles no_balance_column, insufficient_rows, truncated PDF/row ranges, and NaN/negative summary fields honestly", () => {
    const noBal = buildStatementAuditCaptions(makeLocalStatementResult({ noBalance: true }))
    for (const variant of [noBal.zalo, noBal.facebook, noBal.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("không có cột số dư")
    }

    const insuff = buildStatementAuditCaptions(makeLocalStatementResult({ insufficientRows: true }))
    for (const variant of [insuff.zalo, insuff.facebook, insuff.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toMatch(/chưa đủ dòng/i)
    }

    const truncated = buildStatementAuditCaptions(
      makeLocalStatementResult({
        truncated: true,
        pdfMeta: { totalPages: 220, processedPages: 150, truncatedByPages: true },
      })
    )
    for (const variant of [truncated.zalo, truncated.facebook, truncated.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("150/220 trang PDF đầu tiên")
    }

    // Malformed pdfMeta (processedPages: 0) with summary.truncated: true still emits row-truncation caveat
    const malformedPdfTruncated = buildStatementAuditCaptions(
      makeLocalStatementResult({
        truncated: true,
        pdfMeta: { totalPages: 200, processedPages: 0, truncatedByPages: true },
      })
    )
    for (const variant of [malformedPdfTruncated.zalo, malformedPdfTruncated.facebook, malformedPdfTruncated.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("3 dòng giao dịch đầu tiên")
    }

    const nanResult: StatementCheckResult = {
      ...makeLocalStatementResult(),
      summary: {
        ...makeLocalStatementResult().summary,
        totalRows: Number.NaN,
        matchedGvCount: -5,
        totalInboundVnd: Number.POSITIVE_INFINITY,
        totalOutboundVnd: -1000,
      },
    }
    const nanCaptions = buildStatementAuditCaptions(nanResult)
    for (const variant of [nanCaptions.zalo, nanCaptions.facebook, nanCaptions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("0 giao dịch")
      expect(variant).toContain("0 ₫")
      expect(variant).not.toContain("NaN")
      expect(variant).not.toContain("Infinity")
    }
  })

  it("marks built-in sample statements clearly and NEVER emits a SHA-256 fingerprint for samples", () => {
    const sampleCsv = [
      "NGAN HANG TMCP QUAN DOI - MB BANK (SAO KE MINH HOA)",
      "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
      '01/11/2026,FT01,0,5.000.000,15.000.000,"GV-DEMO-204 LE THI HA SDT 0900000123",19000000112233',
      '02/11/2026,FT02,2.000.000,0,13.000.000,"CHI VAT TU",19000000999999',
    ].join("\n")
    const sampleResult = analyzeStatementCsv(sampleCsv, {
      sourceKind: "sample",
      sourceLabel: "Sao kê mẫu MB Bank (DEMO-93-GIVE-2026)",
      fileName: null,
    })

    const captions = buildStatementAuditCaptions(sampleResult, {
      sha256Hex: VALID_SHA256,
    })

    expect(captions.isSample).toBe(true)
    expect(captions.sha256Short).toBeNull()
    for (const variant of [captions.zalo, captions.facebook, captions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toMatch(/mẫu minh họa/i)
      expect(variant).not.toContain("a1b2c3d4e5f6")
      expect(variant).not.toContain("GV-DEMO-204")
      expect(variant).not.toContain("DEMO-93-GIVE-2026")
      expect(variant).not.toContain("0900000123")
    }
  })

  it("validates SHA-256 strictly as 64-char hex and rejects invalid, non-hex, or PII-shaped all-digit prefixes", () => {
    expect(normalizeStatementAuditSha256Short(VALID_SHA256, "local_file")).toBe("a1b2c3d4e5f6")
    expect(normalizeStatementAuditSha256Short(`  ${VALID_SHA256.toUpperCase()}  `, "local_file")).toBe("a1b2c3d4e5f6")
    expect(normalizeStatementAuditSha256Short(VALID_SHA256, "sample")).toBeNull()
    expect(normalizeStatementAuditSha256Short("a1b2c3d4e5f6", "local_file")).toBeNull()
    expect(normalizeStatementAuditSha256Short(`${"z".repeat(64)}`, "local_file")).toBeNull()
    expect(normalizeStatementAuditSha256Short("0912345678", "local_file")).toBeNull()
    // 64-char valid hex whose first 12 chars look like a 12-digit Vietnamese CCCD/account -> fail closed
    expect(normalizeStatementAuditSha256Short(`001203045678${"a".repeat(52)}`, "local_file")).toBeNull()
    expect(normalizeStatementAuditSha256Short(`091234567890${"f".repeat(52)}`, "local_file")).toBeNull()

    const result = makeLocalStatementResult()
    const captionsWithAllDigitHash = buildStatementAuditCaptions(result, {
      sha256Hex: `001203045678${"a".repeat(52)}`,
    })
    expect(captionsWithAllDigitHash.sha256Short).toBeNull()
    for (const variant of [
      captionsWithAllDigitHash.zalo,
      captionsWithAllDigitHash.facebook,
      captionsWithAllDigitHash.comment,
    ]) {
      assertCleanAuditCaption(variant)
      expect(variant).not.toContain("001203045678")
    }
  })

  it("scrubs adversarial PII (grouped accounts, delimited phones/CCCDs, invisible fillers, spaced emoji phones, mailto/angle emails), GV codes, URLs, and banned jargon from bankName", () => {
    expect(scrubStatementAuditBankLabel("MB Bank (BIN 970422)")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("Sao kê ngân hàng (Chuẩn chung)")).toBe("ngân hàng")
    expect(scrubStatementAuditBankLabel("Chưa xác định ngân hàng")).toBe("ngân hàng")
    expect(scrubStatementAuditBankLabel("Vietcombank NAPAS 0912345678 GVA7K3M9P https://evil.test")).toBe("Vietcombank")
    expect(scrubStatementAuditBankLabel("STK 19034567890123 CCCD 001203045678 test@bank.vn")).toBe("ngân hàng")
    expect(scrubStatementAuditBankLabel("MB Bank 1903 4567 8901 23")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("Vietcombank 1903-4567-8901-23")).toBe("Vietcombank")
    expect(scrubStatementAuditBankLabel("Techcombank 1903–4567–8901–23")).toBe("Techcombank")
    expect(scrubStatementAuditBankLabel("BIDV 1234.5678.9012")).toBe("BIDV")
    expect(scrubStatementAuditBankLabel("MB Bank 0912/345/678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912_345_678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912·345·678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912 (345) 678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0012/0304/5678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912\u115f345\u115f678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912 🌱 345 678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912–🌱–345–678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 0912 345 🌱 678")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank mailto:admin@bank.vn <ops@bank.vn>")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("MB Bank 20% 4 lớp bốn mắt 64 ký tự hex byte gốc")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("0912🌱345678")).toBe("ngân hàng")
    expect(scrubStatementAuditBankLabel("Vietcombank (0912) 345 678")).toBe("Vietcombank")
    expect(scrubStatementAuditBankLabel("0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣")).toBe("ngân hàng")
    // Pre-masked spaced tokens, 2-digit tails, and 5-6-digit tails strip cleanly with zero dangling digits (Give v114A)
    expect(scrubStatementAuditBankLabel("MB Bank 0792 ****1234")).toBe("MB Bank")
    expect(scrubStatementAuditBankLabel("Vietcombank STK 0792 **** 12")).toBe("Vietcombank")
    expect(scrubStatementAuditBankLabel("Techcombank ••••12")).toBe("Techcombank")
    expect(scrubStatementAuditBankLabel("BIDV 0912 **** 67890")).toBe("BIDV")
    expect(scrubStatementAuditBankLabel("BIDV 0912 - **** - 67890")).toBe("BIDV")
    expect(scrubStatementAuditBankLabel("Techcombank 0912.****.12")).toBe("Techcombank")
    expect(scrubStatementAuditBankLabel("ACB CCCD: 0792 •••• 123456")).toBe("ACB")
    expect(scrubStatementAuditBankLabel("ACB STK 0792–••••–123456")).toBe("ACB")
    expect(scrubStatementAuditBankLabel("")).toBe("ngân hàng")

    const adversarialResult = makeLocalStatementResult({
      bankName: `MB Bank 1903 4567 8901 23 0912/345/678 0912 🌱 345 678 mailto:a@b.vn NAPAS ${VALID_GV_1} GV-DEMO-999 20% TT 96/2015`,
    })
    const captions = buildStatementAuditCaptions(adversarialResult)
    for (const variant of [captions.zalo, captions.facebook, captions.comment]) {
      assertCleanAuditCaption(variant)
      expect(variant).toContain("MB Bank")
      expect(variant).not.toContain("1903")
      expect(variant).not.toContain("0912")
      expect(variant).not.toContain("678")
      expect(variant).not.toContain("mailto:")
      expect(variant).not.toContain(VALID_GV_1)
      expect(variant).not.toContain("GV-DEMO-999")
    }
  })

  it("sanitizes origin strictly via sanitizeGiveShareOrigin", () => {
    const result = makeLocalStatementResult()

    expect(buildStatementAuditCaptions(result, { origin: "https://beta.give.vn" }).toolUrl).toBe(
      "https://beta.give.vn/kiem-tra-sao-ke"
    )
    expect(buildStatementAuditCaptions(result, { origin: "https://www.give.vn" }).toolUrl).toBe(
      "https://give.vn/kiem-tra-sao-ke"
    )
    for (const unsafeOrigin of [
      "http://give.vn",
      "https://evil.example",
      "https://give-preview.vercel.app",
      "https://0912345678.give.vn",
      "https://gva7k3m9p.give.vn",
      "javascript:alert(1)",
    ]) {
      const captions = buildStatementAuditCaptions(result, { origin: unsafeOrigin })
      expect(captions.toolUrl).toBe("https://give.vn/kiem-tra-sao-ke")
      for (const variant of [captions.zalo, captions.facebook, captions.comment]) {
        assertCleanAuditCaption(variant)
        expect(variant).toContain("https://give.vn/kiem-tra-sao-ke")
      }
    }
  })

  it("exports 3 distinct tab metadata entries and stays strictly client-safe with zero server/AI imports", () => {
    expect(STATEMENT_AUDIT_SHARE_TABS.map((tab) => tab.channel)).toEqual(["zalo", "facebook", "comment"])
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "share-kit.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|react|ai["']|@ai-sdk\/)/)
  })
})
