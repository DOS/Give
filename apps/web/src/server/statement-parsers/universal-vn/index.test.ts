import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"
import { StatementImportError } from "@/server/channels/statement-import/errors"
import { normalizeStatement } from "@/server/channels/statement-import/normalize"
import { findReferenceCodes } from "@/test/reference-codes"
import { xlsxFile, type XlsxCell } from "@/test/xlsx-file"

import { PARSER_NAME } from "../registry"
import { label } from "../sheet/text"

import {
  ALL_VN_BANK_BINS,
  detectBannerBankBins,
  UNIVERSAL_VN_PARSER_NAME,
  universalVnParser,
  VN_BANK_IDENTITY_PATTERNS,
} from "."
import {
  abbreviatedHeadersCsv,
  BANK_PROFILES,
  bankSyntheticCsv,
  bankSyntheticXlsx,
  CLOSING,
  CODES,
  headerlessCsv,
  headerlessXlsxReversed,
  OPENING,
  PERIOD,
  ROWS,
} from "./fixtures/synthetic"

const NOW = new Date("2026-11-18T03:00:00Z")

async function failure(file: Uint8Array, context?: { bankBin?: string }): Promise<StatementImportError> {
  try {
    await universalVnParser.parse(file, context)
  } catch (err) {
    if (err instanceof StatementImportError) return err
    throw err
  }
  throw new Error("expected universalVnParser to refuse the file")
}

function buildStatement({
  top = [
    ["NGÂN HÀNG NÔNG NGHIỆP VÀ PHÁT TRIỂN NÔNG THÔN VIỆT NAM (AGRIBANK)"],
    ["Từ ngày / From date", "01/11/2026", "Đến ngày / To date", "15/11/2026"],
    ["Loại tiền / Currency", "VND"],
    ["Số dư đầu kỳ / Opening balance", "10,000,000"],
    ["Số dư cuối kỳ / Closing balance", "10,500,000"],
  ] as XlsxCell[][],
  header = [
    "STT / No",
    "Ngày giao dịch",
    "Số bút toán",
    "Phát sinh nợ",
    "Phát sinh có",
    "Số dư",
    "Nội dung",
    "Tài khoản đối ứng",
  ] as XlsxCell[],
  rows = [
    ["1", "02/11/2026 08:30:15", "TXN001", null, "500,000", "10,500,000", "UNG HO", "0901234567891"],
  ] as XlsxCell[][],
  bottom = [] as XlsxCell[][],
} = {}): Uint8Array {
  return xlsxFile([...top, [], header, ...rows, ...bottom])
}

describe("universalVnParser", () => {
  it("declares valid parser metadata covering all 47 NAPAS banks", () => {
    expect(PARSER_NAME.test(universalVnParser.name)).toBe(true)
    expect(universalVnParser).toMatchObject({
      name: UNIVERSAL_VN_PARSER_NAME,
      hasStableRowId: false,
      hasRunningBalance: true,
    })
    expect(ALL_VN_BANK_BINS).toHaveLength(47)
    expect(universalVnParser.bankBins).toEqual(BANKS.map((b) => b.bin))
    expect(new Set(universalVnParser.bankBins).size).toBe(47)
    expect(VN_BANK_IDENTITY_PATTERNS).toHaveLength(47)
  })

  it("matches every one of the 47 NAPAS banks uniquely without cross-bank collisions", () => {
    for (const bank of BANKS) {
      const banner = label(`${bank.name} (${bank.shortName})`)
      const detected = detectBannerBankBins([banner])
      expect(detected, `Bank ${bank.shortName} (${bank.bin}) banner: "${banner}"`).toEqual([bank.bin])
    }
  })

  describe("Pass 1: newly unlocked Vietnamese NAPAS banks (CSV & XLSX)", () => {
    for (const profile of BANK_PROFILES) {
      it.each([
        ["CSV", () => bankSyntheticCsv(profile)],
        ["XLSX", () => bankSyntheticXlsx(profile)],
      ])(`parses ${profile.shortName} (${profile.bin}) %s accurately and passes normalization`, async (_, build) => {
        const parsed = await universalVnParser.parse(build(), { bankBin: profile.bin })
        expect(parsed).toMatchObject({
          coverage: "full",
          periodFrom: PERIOD.from,
          periodTo: PERIOD.to,
          openingBalance: BigInt(OPENING),
          closingBalance: BigInt(CLOSING),
          exportedAt: new Date("2026-11-16T08:30:00+07:00"),
        })
        expect(parsed.rows).toHaveLength(ROWS.length)
        expect(parsed.rows.map((r) => [r.direction, r.amount, r.balanceAfter])).toEqual(
          ROWS.map((row) => [
            row.credit === undefined ? "out" : "in",
            BigInt(row.credit ?? row.debit ?? 0),
            BigInt(row.balance),
          ])
        )
        expect(parsed.rows[0]).toMatchObject({
          providerTxId: null,
          asset: "VND",
          bookedAt: new Date("2026-11-02T08:30:15+07:00"),
          bookedDateOnly: false,
          counterpartyAccount: "****7891",
          raw: expect.objectContaining({ ref: "TXN2611020001" }),
        })
        expect(parsed.rows[4]).toMatchObject({
          bookedDateOnly: true,
          bookedAt: new Date("2026-11-10T00:00:00+07:00"),
          counterpartyAccount: null,
        })

        // Donation reference codes remain intact after Decree 13 PII scrubbing.
        expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
          [CODES.alpha],
          [CODES.beta],
          [],
          [CODES.gamma],
          [CODES.delta],
        ])

        // Full staging pipeline validation.
        const staged = normalizeStatement(universalVnParser, parsed, NOW)
        expect(staged).toMatchObject({
          parser: "universal-vn",
          has_stable_row_id: false,
          has_running_balance: true,
          period_from: PERIOD.from,
          period_to: PERIOD.to,
          opening_balance: String(OPENING),
          closing_balance: String(CLOSING),
        })
      })
    }
  })

  describe("Pass 2: deterministic mathematical column inference", () => {
    it("infers abbreviated non-standard headers chronologically and passes normalization", async () => {
      const parsed = await universalVnParser.parse(abbreviatedHeadersCsv())
      expect(parsed).toMatchObject({
        coverage: "full",
        periodFrom: PERIOD.from,
        periodTo: PERIOD.to,
        openingBalance: BigInt(OPENING),
        closingBalance: BigInt(CLOSING),
      })
      expect(parsed.rows).toHaveLength(ROWS.length)
      expect(parsed.rows.map((r) => [r.direction, r.amount, r.balanceAfter])).toEqual(
        ROWS.map((row) => [
          row.credit === undefined ? "out" : "in",
          BigInt(row.credit ?? row.debit ?? 0),
          BigInt(row.balance),
        ])
      )
      expect(parsed.rows[0].counterpartyAccount).toBe("****7891")
      expect(JSON.stringify(parsed.rows.map((r) => r.raw))).not.toContain("0901234567891")
      expect(normalizeStatement(universalVnParser, parsed, NOW).rows).toHaveLength(ROWS.length)
    })

    it.each([
      ["headerless chronological split CSV", () => headerlessCsv({ reversed: false })],
      ["headerless newest-first split CSV", () => headerlessCsv({ reversed: true })],
      ["headerless signed amount CSV", () => headerlessCsv({ signed: true })],
      ["headerless reversed signed amount CSV", () => headerlessCsv({ signed: true, reversed: true })],
      ["headerless unsigned amount + CR/DR CSV", () => headerlessCsv({ unsignedDir: true })],
      ["headerless newest-first XLSX", () => headerlessXlsxReversed()],
    ])(
      "solves %s via exact BigInt running-balance recurrence and reports honest partial coverage",
      async (_, build) => {
        const parsed = await universalVnParser.parse(build())
        // Headerless files state no period -> coverage MUST stay honest "partial".
        expect(parsed.coverage).toBe("partial")
        expect(parsed.periodFrom).toBeNull()
        expect(parsed.periodTo).toBeNull()
        expect(parsed.rows).toHaveLength(ROWS.length)
        expect(parsed.rows.map((r) => [r.direction, r.amount, r.balanceAfter])).toEqual(
          ROWS.map((row) => [
            row.credit === undefined ? "out" : "in",
            BigInt(row.credit ?? row.debit ?? 0),
            BigInt(row.balance),
          ])
        )
        expect(parsed.rows.map((r) => findReferenceCodes(r.description))).toEqual([
          [CODES.alpha],
          [CODES.beta],
          [],
          [CODES.gamma],
          [CODES.delta],
        ])
      }
    )

    it("refuses headerless files with fewer than 3 consecutive transitions (< 4 rows)", async () => {
      const tiny = new TextEncoder().encode(
        [
          "02/11/2026 08:30:00,,500000,10500000,UNG HO 1",
          "03/11/2026 09:00:00,,250000,10750000,UNG HO 2",
          "04/11/2026 10:00:00,100000,,10650000,CHI 1",
        ].join("\r\n")
      )
      expect((await failure(tiny)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it("refuses headerless files with a tampered running balance", async () => {
      const tampered = new TextEncoder().encode(
        [
          "02/11/2026 08:30:00,,500000,10500000,UNG HO 1",
          "03/11/2026 09:00:00,,250000,10750000,UNG HO 2",
          "04/11/2026 10:00:00,100000,,10650001,TAMPERED BALANCE",
          "05/11/2026 11:00:00,,300000,10950001,UNG HO 3",
        ].join("\r\n")
      )
      expect((await failure(tampered)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it("fails fast in Pass 2 when a headerless sheet exceeds 5,000 rows", async () => {
      const lines: string[] = []
      let bal = 10_000_000
      for (let i = 0; i < 5001; i++) {
        bal += 1_000
        lines.push(`02/11/2026,,1000,${bal},UNG HO ${i}`)
      }
      const huge = new TextEncoder().encode(lines.join("\r\n"))
      expect((await failure(huge)).code).toBe("STATEMENT_PARSE_FAILED")
    })
  })

  describe("Decree 13 PII scrubbing", () => {
    it("masks counterparty accounts, phones, CCCDs, and embedded account numbers while preserving billion-VND balances", async () => {
      const file = buildStatement({
        top: [
          ["NGÂN HÀNG NÔNG NGHIỆP VÀ PHÁT TRIỂN NÔNG THÔN VIỆT NAM (AGRIBANK)"],
          ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", "1,000,000,000"],
          ["Số dư cuối kỳ", "1,000,500,000"],
        ],
        rows: [
          [
            "1",
            "02/11/2026 08:30:15",
            "FT263060000001",
            null,
            "500,000",
            "1,000,500,000",
            `CT TU 0070000001122 ${CODES.alpha} SDT 0912345678 CCCD 079091001234`,
            "0070000001122",
          ],
        ],
      })
      const parsed = await universalVnParser.parse(file, { bankBin: "970405" })
      const tx = parsed.rows[0]
      expect(tx.counterpartyAccount).toBe("****1122")
      expect(tx.balanceAfter).toBe(BigInt(1_000_500_000))
      expect(tx.description).toContain(CODES.alpha)
      expect(tx.description).toContain("****1122")
      expect(tx.description).toContain("****5678")
      expect(tx.description).toContain("****1234")
      const serialized = JSON.stringify(tx, (_, value) => (typeof value === "bigint" ? value.toString() : value))
      expect(serialized).not.toContain("0070000001122")
      expect(serialized).not.toContain("0912345678")
      expect(serialized).not.toContain("079091001234")
      // 10-digit billion-VND balance cell stays intact in raw.cells.
      expect(serialized).toContain("1,000,500,000")
    })

    it("masks phone numbers and account numbers inside counterpartyName (Decree 13)", async () => {
      const file = buildStatement({
        header: [
          "STT / No",
          "Ngày giao dịch",
          "Số bút toán",
          "Phát sinh nợ",
          "Phát sinh có",
          "Số dư",
          "Nội dung",
          "Tài khoản đối ứng",
          "Tên tài khoản đối ứng",
        ],
        rows: [
          [
            "1",
            "02/11/2026 08:30:15",
            "FT263060000002",
            null,
            "500,000",
            "10,500,000",
            `UNG HO ${CODES.alpha}`,
            "0070000001122",
            "NGUYEN VAN B - 0912345678 - 19034567890123",
          ],
        ],
      })
      const parsed = await universalVnParser.parse(file, { bankBin: "970405" })
      const tx = parsed.rows[0]
      expect(tx.counterpartyName).toBe("NGUYEN VAN B - ****5678 - ****0123")
      const serialized = JSON.stringify(tx, (_, value) => (typeof value === "bigint" ? value.toString() : value))
      expect(serialized).not.toContain("0912345678")
      expect(serialized).not.toContain("19034567890123")
      expect(serialized).not.toContain("0070000001122")
    })
  })

  describe("cross-bank banner refusal", () => {
    it("refuses uploading an Agribank statement for an HDBank account", async () => {
      const agribank = BANK_PROFILES.find((p) => p.bin === "970405")!
      expect((await failure(bankSyntheticCsv(agribank), { bankBin: "970437" })).code).toBe("STATEMENT_PARSE_FAILED")
      expect((await failure(bankSyntheticXlsx(agribank), { bankBin: "970437" })).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it("refuses uploading a Vietcombank banner file for an MB Bank account", async () => {
      const vcbFile = buildStatement({
        top: [
          ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)"],
          ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", "10,000,000"],
          ["Số dư cuối kỳ", "10,500,000"],
        ],
      })
      expect((await failure(vcbFile, { bankBin: "970422" })).code).toBe("STATEMENT_PARSE_FAILED")
      const ok = await universalVnParser.parse(vcbFile, { bankBin: "970436" })
      expect(ok.rows).toHaveLength(1)
    })

    it("distinguishes CBBank (Vietcombank Neo, 970444) from Vietcombank (970436)", async () => {
      const cbNeoFile = buildStatement({
        top: [
          ["NGÂN HÀNG TNHH MTV NGOẠI THƯƠNG CÔNG NGHỆ SỐ (VIETCOMBANK NEO)"],
          ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", "10,000,000"],
          ["Số dư cuối kỳ", "10,500,000"],
        ],
      })
      expect((await failure(cbNeoFile, { bankBin: "970436" })).code).toBe("STATEMENT_PARSE_FAILED")
      const ok = await universalVnParser.parse(cbNeoFile, { bankBin: "970444" })
      expect(ok.rows).toHaveLength(1)
    })

    it("refuses conflicting bank banners in the same file even without bankBin context", async () => {
      const mixed = buildStatement({
        top: [
          ["NGÂN HÀNG NÔNG NGHIỆP VÀ PHÁT TRIỂN NÔNG THÔN VIỆT NAM (AGRIBANK)"],
          ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
          ["Loại tiền", "VND"],
          ["Số dư đầu kỳ", "10,000,000"],
          ["Số dư cuối kỳ", "10,500,000"],
        ],
        bottom: [["Phát hành bởi HDBank"]],
      })
      expect((await failure(mixed)).code).toBe("STATEMENT_PARSE_FAILED")
    })
  })

  describe("foreign currency, tampered balance & safety bounds", () => {
    it.each([
      [
        "USD currency metadata",
        buildStatement({
          top: [
            ["AGRIBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "USD"],
            ["Số dư đầu kỳ", "10,000,000"],
            ["Số dư cuối kỳ", "10,500,000"],
          ],
        }),
      ],
      [
        "EUR currency header",
        buildStatement({
          header: ["STT", "Ngày giao dịch", "Số bút toán", "Debit (EUR)", "Credit (EUR)", "Balance (EUR)", "Nội dung"],
        }),
      ],
      [
        "dollar sign in amount",
        buildStatement({
          rows: [["1", "02/11/2026 08:30:15", "TXN001", null, "$500", "$10,500", "UNG HO", null]],
        }),
      ],
      [
        "closing balance mismatch",
        buildStatement({
          top: [
            ["AGRIBANK"],
            ["Từ ngày", "01/11/2026", "Đến ngày", "15/11/2026"],
            ["Loại tiền", "VND"],
            ["Số dư đầu kỳ", "10,000,000"],
            ["Số dư cuối kỳ", "10,500,001"],
          ],
        }),
      ],
      ["empty file", new Uint8Array()],
      ["oversized file (> 4 MiB)", new Uint8Array(4 * 1024 * 1024 + 1)],
    ])("refuses %s with STATEMENT_PARSE_FAILED", async (_, file) => {
      expect((await failure(file)).code).toBe("STATEMENT_PARSE_FAILED")
    })

    it.each<[string, XlsxCell[]]>([
      ["tampered running balance", ["1", "02/11/2026", "T1", null, "500,000", "10,500,001", "UNG HO", null]],
      ["non-zero fractional VND", ["1", "02/11/2026", "T1", null, "500,000.50", "10,500,000", "UNG HO", null]],
      ["missing running balance", ["1", "02/11/2026", "T1", null, "500,000", null, "UNG HO", null]],
      ["both debit and credit > 0", ["1", "02/11/2026", "T1", "100,000", "500,000", "10,400,000", "UNG HO", null]],
      ["negative credit in split column", ["1", "02/11/2026", "T1", null, "-500,000", "9,500,000", "UNG HO", null]],
    ])("refuses %s with STATEMENT_ROW_INVALID at row 1", async (_, row) => {
      const err = await failure(buildStatement({ rows: [row] }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROW_INVALID", 1])
    })

    it("never leaks sensitive file content in error messages", async () => {
      const err = await failure(
        buildStatement({
          rows: [["1", "02/11/2026", "T1", null, "NaN", "10,500,000", "SECRET DONOR 0987654321", "0987654321"]],
        })
      )
      expect(`${err.message} ${err.code}`).not.toMatch(/SECRET|0987654321/)
    })
  })
})
