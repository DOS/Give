import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { buildCampaignDossier, type BuildCampaignDossierInput } from "./campaign-dossier"
import type { PublicCampaign, PublicOrganizer } from "./campaigns"
import {
  buildDecree93SummaryExportJson,
  buildDecree93VerificationQrs,
  buildVerificationQrSvgData,
  computeDecree93LedgerBigInt,
  DECREE_93_A4_PRINT_CSS,
  DECREE_93_DEFAULT_ORIGIN,
  DECREE_93_PRIVACY_NOTICE,
  DECREE_93_SCHEMA_VERSION,
  decree93ReportFilename,
  formatVndBigInt,
  parseNonNegativeBigInt,
  sanitizeDecree93Origin,
} from "./decree-93-report"
import type { MoneyTotals } from "./statement"
import type { CampaignTransparencySummary } from "./transparency"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: "xay-truong-ban-may",
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Cùng dựng hai phòng học kiên cố cho học sinh vùng cao.",
    story: "Nội dung chi tiết.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2026-11-30T00:00:00.000Z",
    payment_window_days: 7,
    status: "closed",
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function totalsFixture(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 120_500_000,
    disbursable_amount: 120_500_000,
    disbursed_amount: 95_000_000,
    refunded_amount: 1_500_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 142,
    other_in_amount: 500_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 20_000_000,
    ...overrides,
  }
}

function organizerFixture(overrides: Partial<PublicOrganizer> = {}): PublicOrganizer {
  return {
    display_name: "Quỹ Bản Mây",
    kind: "organization",
    verification_status: "verified",
    handle: "quy-ban-may",
    ...overrides,
  }
}

function transparencyFixture(overrides: Partial<CampaignTransparencySummary> = {}): CampaignTransparencySummary {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-12-02T09:30:00.000Z",
    matched_incoming_total: 105_000_000,
    disbursable_total: 120_500_000,
    disbursed_total: 95_000_000,
    refunded_total: 1_500_000,
    evidence_count: 18,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: true,
    impact_report_published_at: "2026-12-03T10:00:00.000Z",
    milestone_rollups: [],
    ...overrides,
  }
}

function buildDossierFixture(overrides: Partial<BuildCampaignDossierInput> = {}) {
  return buildCampaignDossier({
    campaign: campaignFixture(),
    totals: totalsFixture(),
    organizer: organizerFixture(),
    transparency: transparencyFixture(),
    impactReport: null,
    milestones: [],
    accountChanges: [],
    breakdown: null,
    origin: "https://give.vn",
    now: new Date("2026-12-13T10:00:00.000Z"),
    ...overrides,
  })!
}

describe("parseNonNegativeBigInt & formatVndBigInt (DOS/Give#647)", () => {
  it("parses valid non-negative bigints, safe integer numbers, and ASCII base-10 strings", () => {
    expect(parseNonNegativeBigInt(0n)).toBe(0n)
    expect(parseNonNegativeBigInt(42n)).toBe(42n)
    expect(parseNonNegativeBigInt(9_007_199_254_740_993_123n)).toBe(9_007_199_254_740_993_123n)

    expect(parseNonNegativeBigInt(0)).toBe(0n)
    expect(parseNonNegativeBigInt(-0)).toBe(0n)
    expect(parseNonNegativeBigInt(125_000_000)).toBe(125_000_000n)
    expect(parseNonNegativeBigInt(Number.MAX_SAFE_INTEGER)).toBe(BigInt(Number.MAX_SAFE_INTEGER))

    expect(parseNonNegativeBigInt("0")).toBe(0n)
    expect(parseNonNegativeBigInt("000123")).toBe(123n)
    expect(parseNonNegativeBigInt("  9007199254740993999  ")).toBe(9007199254740993999n)
  })

  it("rejects negatives, decimals, NaN, Infinity, scientific notation, unsafe ints, and non-numeric inputs -> 0n", () => {
    const invalidInputs: unknown[] = [
      -1n,
      -100,
      12.5,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 2,
      "",
      "   ",
      "-500",
      "+500",
      "12.5",
      "0.500",
      "100.0",
      "1e6",
      "1E10",
      "0x10",
      "1,000",
      "1.000",
      "100 000",
      "100 VND",
      "abc",
      null,
      undefined,
      true,
      false,
      {},
      ["100"],
    ]
    for (const bad of invalidInputs) {
      expect(parseNonNegativeBigInt(bad), `input=${String(bad)}`).toBe(0n)
    }
  })

  it("re-exports formatVndBigInt with exact BigInt formatting above Number.MAX_SAFE_INTEGER", () => {
    expect(formatVndBigInt(125_000_000n)).toBe("125.000.000\u00a0₫")
    expect(formatVndBigInt(9_007_199_254_740_993_123n)).toBe("9.007.199.254.740.993.123\u00a0₫")
    expect(formatVndBigInt(0n, { withSymbol: false })).toBe("0")
  })
})

describe("computeDecree93LedgerBigInt (DOS/Give#647)", () => {
  it("preserves exact BigInt identities above Number.MAX_SAFE_INTEGER with zero floating-point drift", () => {
    const paidStr = "9007199254740993501" // > Number.MAX_SAFE_INTEGER (9007199254740991)
    const otherInStr = "501"
    const matchedStr = "9007199254740991234"
    const disbursedStr = "4503599627370496750"
    const unexplainedStr = "750"
    const refundedStr = "1000000000000"

    const ledger = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: paidStr,
        other_in_amount: otherInStr,
        disbursed_amount: disbursedStr,
        unexplained_out_amount: unexplainedStr,
        unexplained_out_count: 1,
        refunded_amount: refundedStr,
      },
      transparency: {
        matched_incoming_total: matchedStr,
      },
    })

    expect(ledger.paidVnd).toBe(9007199254740993501n)
    expect(ledger.otherInVnd).toBe(501n)
    expect(ledger.donationsInVnd).toBe(9007199254740993000n)
    expect(ledger.donationsInVnd + ledger.otherInVnd).toBe(ledger.paidVnd)

    expect(ledger.matchedIncomingVnd).toBe(9007199254740991234n)
    expect(ledger.unmatchedIncomingVnd).toBe(1766n)
    expect(ledger.matchedIncomingVnd! + ledger.unmatchedIncomingVnd! + ledger.otherInVnd).toBe(ledger.paidVnd)

    expect(ledger.disbursedVnd).toBe(4503599627370496750n)
    expect(ledger.unexplainedOutVnd).toBe(750n)
    expect(ledger.explainedOutVnd).toBe(4503599627370496000n)
    expect(ledger.explainedOutVnd + ledger.unexplainedOutVnd).toBe(ledger.disbursedVnd)

    expect(ledger.refundedVnd).toBe(1000000000000n)
    expect(ledger.remainingVnd).toBe(9007199254740993501n - 4503599627370496750n - 1000000000000n)
    expect(ledger.isReconciled).toBe(true)
    expect(ledger.disbursedSharePercent).toBe(49)
    expect(ledger.disbursementsExplainedPercent).toBe(99)
    expect(ledger.asset).toBe("VND")
    expect(ledger.isNonVndCampaign).toBe(false)
    expect(ledger.excludedNonVndCount).toBe(0)
  })

  it("does not double-count refunds or bank-returned transfers and clamps negative remaining to 0n", () => {
    // Disbursed is net of returned transfer principals (excluding refunds & own-account transfers).
    // Refunded is deducted once alongside disbursed.
    const exact = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 100_000_000,
        other_in_amount: 0,
        disbursed_amount: 70_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
        refunded_amount: 30_000_000,
      },
    })
    expect(exact.remainingVnd).toBe(0n)
    expect(exact.disbursedSharePercent).toBe(70)
    expect(exact.disbursementsExplainedPercent).toBe(100)
    expect(exact.isReconciled).toBe(true)

    // When disbursed + refunded exceeds paid (e.g. organizer topped up externally or timing lag), remaining clamps to 0n
    // and isReconciled flags the outflow > inflow discrepancy as false.
    const overspent = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 50_000_000,
        other_in_amount: 0,
        disbursed_amount: 45_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
        refunded_amount: 10_000_000,
      },
    })
    expect(overspent.remainingVnd).toBe(0n)
    expect(overspent.isReconciled).toBe(false)
  })

  it("enforces the strict 99% honesty cap whenever 1 VND or 1 outgoing tx is unexplained", () => {
    // 1 trillion VND disbursed with only 1 VND unexplained -> MUST cap at 99, NEVER 100.
    const oneVndUnexplained = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: "1000000000000",
        disbursed_amount: "1000000000000",
        unexplained_out_amount: "1",
        unexplained_out_count: 1,
      },
    })
    expect(oneVndUnexplained.explainedOutVnd).toBe(999_999_999_999n)
    expect(oneVndUnexplained.unexplainedOutVnd).toBe(1n)
    expect(oneVndUnexplained.disbursementsExplainedPercent).toBe(99)

    // Unexplained count > 0 with 0 unexplained VND -> still strictly capped at 99.
    const countOnlyUnexplained = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 1,
      },
    })
    expect(countOnlyUnexplained.disbursementsExplainedPercent).toBe(99)

    // Unexplained VND > 0 with count === 0 -> still strictly capped at 99.
    const amountOnlyUnexplained = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 1,
        unexplained_out_count: 0,
      },
    })
    expect(amountOnlyUnexplained.disbursementsExplainedPercent).toBe(99)

    // Truly 0 unexplained count and 0 unexplained VND -> reaches 100.
    const fullyExplained = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: 10_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
      },
    })
    expect(fullyExplained.disbursementsExplainedPercent).toBe(100)
  })

  it("returns null percentages when denominators are 0n and clamps malformed overflow components", () => {
    const empty = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 0,
        disbursed_amount: 0,
      },
      transparency: null,
    })
    expect(empty.disbursedSharePercent).toBeNull()
    expect(empty.disbursementsExplainedPercent).toBeNull()
    expect(empty.matchedIncomingVnd).toBeNull()
    expect(empty.unmatchedIncomingVnd).toBeNull()
    expect(empty.isReconciled).toBe(true)

    // Over-reported sub-buckets clamp safely while flagging isReconciled === false.
    const clamped = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        other_in_amount: 25_000_000,
        disbursed_amount: 5_000_000,
        unexplained_out_amount: 9_000_000,
        unexplained_out_count: 2,
      },
      transparency: {
        matched_incoming_total: 15_000_000,
      },
    })
    expect(clamped.otherInVnd).toBe(10_000_000n)
    expect(clamped.donationsInVnd).toBe(0n)
    expect(clamped.matchedIncomingVnd).toBe(0n)
    expect(clamped.unmatchedIncomingVnd).toBe(0n)
    expect(clamped.unexplainedOutVnd).toBe(5_000_000n)
    expect(clamped.explainedOutVnd).toBe(0n)
    expect(clamped.disbursementsExplainedPercent).toBe(0)
    expect(clamped.isReconciled).toBe(false)
  })

  it("flags isReconciled === false on each individual unclamped overflow or malformed input condition", () => {
    const otherInOverflow = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        other_in_amount: 10_000_001,
        disbursed_amount: 0,
      },
    })
    expect(otherInOverflow.otherInVnd).toBe(10_000_000n)
    expect(otherInOverflow.donationsInVnd).toBe(0n)
    expect(otherInOverflow.isReconciled).toBe(false)

    const unexplainedOverflow = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: 5_000_000,
        unexplained_out_amount: 5_000_001,
        unexplained_out_count: 1,
      },
    })
    expect(unexplainedOverflow.unexplainedOutVnd).toBe(5_000_000n)
    expect(unexplainedOverflow.explainedOutVnd).toBe(0n)
    expect(unexplainedOverflow.isReconciled).toBe(false)

    const matchedOverflow = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        other_in_amount: 2_000_000,
        disbursed_amount: 0,
      },
      transparency: {
        matched_incoming_total: 8_000_001,
      },
    })
    expect(matchedOverflow.donationsInVnd).toBe(8_000_000n)
    expect(matchedOverflow.matchedIncomingVnd).toBe(8_000_000n)
    expect(matchedOverflow.isReconciled).toBe(false)

    const outflowOverflow = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: 6_000_000,
        refunded_amount: 4_000_001,
      },
    })
    expect(outflowOverflow.remainingVnd).toBe(0n)
    expect(outflowOverflow.isReconciled).toBe(false)

    const malformedNegative = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 10_000_000,
        disbursed_amount: -500,
      },
    })
    expect(malformedNegative.disbursedVnd).toBe(0n)
    expect(malformedNegative.isReconciled).toBe(false)

    const malformedDecimal = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: "10000000",
        disbursed_amount: "5000000",
        refunded_amount: "12.5",
      },
    })
    expect(malformedDecimal.refundedVnd).toBe(0n)
    expect(malformedDecimal.isReconciled).toBe(false)
  })

  it("returns null matched/unmatched incoming totals when transparency.matched_incoming_total is null or omitted", () => {
    const withNullMatched = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 25_000_000,
        other_in_amount: 5_000_000,
        disbursed_amount: 10_000_000,
      },
      transparency: {
        matched_incoming_total: null,
      },
    })
    expect(withNullMatched.donationsInVnd).toBe(20_000_000n)
    expect(withNullMatched.matchedIncomingVnd).toBeNull()
    expect(withNullMatched.unmatchedIncomingVnd).toBeNull()
    expect(withNullMatched.isReconciled).toBe(true)

    const withEmptyTransparency = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: 25_000_000,
        disbursed_amount: 10_000_000,
      },
      transparency: {},
    })
    expect(withEmptyTransparency.matchedIncomingVnd).toBeNull()
    expect(withEmptyTransparency.unmatchedIncomingVnd).toBeNull()
    expect(withEmptyTransparency.isReconciled).toBe(true)
  })

  it("surfaces multi-asset / non-VND guard flags explicitly", () => {
    const nonVnd = computeDecree93LedgerBigInt({
      totals: {
        asset: " usdt ",
        paid_amount: 5_000,
        disbursed_amount: 2_000,
      },
      statementBreakdown: {
        excludedNonVndCount: 4,
      },
    })

    expect(nonVnd.asset).toBe("USDT")
    expect(nonVnd.isNonVndCampaign).toBe(true)
    expect(nonVnd.excludedNonVndCount).toBe(4)

    const vndWithSkippedRows = computeDecree93LedgerBigInt({
      totals: {
        asset: "",
        paid_amount: 1_000_000,
        disbursed_amount: 500_000,
      },
      statementBreakdown: {
        excludedNonVndCount: 2,
      },
    })
    expect(vndWithSkippedRows.asset).toBe("VND")
    expect(vndWithSkippedRows.isNonVndCampaign).toBe(false)
    expect(vndWithSkippedRows.excludedNonVndCount).toBe(2)
  })
})

describe("vector verification QR builders (DOS/Give#647)", () => {
  const oversizedHostname = `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.com`

  it("sanitizes origin strictly, strips path/query/hash, and rejects embedded credentials, control chars, unsafe schemes, and oversized hostnames", () => {
    expect(sanitizeDecree93Origin("https://give.vn/")).toBe("https://give.vn")
    expect(sanitizeDecree93Origin("https://beta.give.vn/foo?bar=1#baz")).toBe("https://beta.give.vn")
    expect(sanitizeDecree93Origin("http://localhost:3000/chien-dich")).toBe("http://localhost:3000")

    // Embedded credentials MUST fall back to default origin (never redirect to evil.com).
    expect(sanitizeDecree93Origin("https://user:pass@evil.com")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("https://give.vn@evil.com")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("https://user:pass@beta.give.vn/foo?bar=1#baz")).toBe(DECREE_93_DEFAULT_ORIGIN)

    // Unsafe schemes & scheme-relative URLs.
    expect(sanitizeDecree93Origin("javascript:alert(1)")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("data:text/html,<script>alert(1)</script>")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("ftp://give.vn")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("file:///etc/passwd")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("vbscript:msgbox(1)")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("//evil.com")).toBe(DECREE_93_DEFAULT_ORIGIN)

    // Pre-trim and interior control characters.
    expect(sanitizeDecree93Origin("\nhttps://beta.give.vn")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("https://beta.give.vn\r")).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("https://give.vn\nEvil: header")).toBe(DECREE_93_DEFAULT_ORIGIN)

    // Oversized hostname (> 253 chars) & empty/undefined.
    expect(oversizedHostname.length).toBeGreaterThan(253)
    expect(sanitizeDecree93Origin(`https://${oversizedHostname}`)).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin(undefined)).toBe(DECREE_93_DEFAULT_ORIGIN)
    expect(sanitizeDecree93Origin("")).toBe(DECREE_93_DEFAULT_ORIGIN)
  })

  it("builds deterministic SVG QR descriptors for valid http(s) URLs and rejects unsafe schemes, credentials, and oversized inputs without throwing", () => {
    const demoUrl = "https://give.vn/trai-nghiem?du-an=hoc-bong-ban-may"
    const qr1 = buildVerificationQrSvgData(demoUrl)
    const qr2 = buildVerificationQrSvgData(demoUrl)

    expect(qr1).not.toBeNull()
    expect(qr1).toEqual(qr2)
    expect(qr1!.url).toBe(demoUrl)
    expect(qr1!.size).toBeGreaterThanOrEqual(29)
    expect(qr1!.path.length).toBeGreaterThan(40)
    // Quiet zone (4 modules) means rows 0..3 never start a dark run.
    expect(qr1!.path).not.toMatch(/M\d+ [0-3]h/)

    expect(buildVerificationQrSvgData("javascript:alert(1)")).toBeNull()
    expect(buildVerificationQrSvgData("data:image/svg+xml,<svg/>")).toBeNull()
    expect(buildVerificationQrSvgData("ftp://give.vn/file")).toBeNull()
    expect(buildVerificationQrSvgData("file:///etc/passwd")).toBeNull()
    expect(buildVerificationQrSvgData("vbscript:msgbox(1)")).toBeNull()
    expect(buildVerificationQrSvgData("//evil.com")).toBeNull()
    expect(buildVerificationQrSvgData("https://user:pass@evil.com")).toBeNull()
    expect(buildVerificationQrSvgData("https://give.vn@evil.com")).toBeNull()
    expect(buildVerificationQrSvgData("https://user:pass@give.vn/secret")).toBeNull()
    expect(buildVerificationQrSvgData("https://give.vn/\u0000bad")).toBeNull()
    expect(buildVerificationQrSvgData(`https://${oversizedHostname}/bao-cao`)).toBeNull()
    expect(buildVerificationQrSvgData(`https://give.vn/trai-nghiem?q=${"a".repeat(2040)}`)).toBeNull()
    expect(buildVerificationQrSvgData("not a url")).toBeNull()
    expect(buildVerificationQrSvgData("")).toBeNull()
  })

  it("builds canonical report & statement QRs, falls back on credentialed/unsafe origins, and rejects invalid or overly long slugs", () => {
    const qrs = buildDecree93VerificationQrs("https://beta.give.vn/ignored?x=1", "xay-truong-ban-may")
    expect(qrs).not.toBeNull()
    expect(qrs!.origin).toBe("https://beta.give.vn")
    expect(qrs!.report.url).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(qrs!.statement.url).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(qrs!.report.size).toBeGreaterThanOrEqual(29)
    expect(qrs!.statement.size).toBeGreaterThanOrEqual(29)
    expect(qrs!.report.path).not.toBe(qrs!.statement.path)

    // Credentialed / unsafe origins fall back to DECREE_93_DEFAULT_ORIGIN.
    for (const unsafeOrigin of [
      "https://user:pass@evil.com",
      "https://give.vn@evil.com",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
      "//evil.com",
      `https://${oversizedHostname}`,
    ]) {
      const fallback = buildDecree93VerificationQrs(unsafeOrigin, "xay-truong-ban-may")
      expect(fallback, unsafeOrigin).not.toBeNull()
      expect(fallback!.origin, unsafeOrigin).toBe(DECREE_93_DEFAULT_ORIGIN)
      expect(fallback!.report.url, unsafeOrigin).toBe("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    }

    // Invalid slugs fail closed with null.
    for (const badSlug of ["", "INVALID", "../etc/passwd", "a/b", "a?b=1", "-leading", "trailing-", "a".repeat(81)]) {
      expect(buildDecree93VerificationQrs("https://give.vn", badSlug), badSlug).toBeNull()
    }
  })
})

describe("zero-PII JSON summary export, filename safety, A4 print CSS & client boundary (DOS/Give#647)", () => {
  it("exports deterministic zero-PII Decree 13 JSON with stringified BigInt values and strips any extra private fields", () => {
    const dossier = buildDossierFixture()
    // Simulate a poisoned runtime object carrying private fields that MUST NEVER leak.
    const poisonedDossier = {
      ...dossier,
      organizer_id: "org-secret-uuid",
      review_note: "Nội bộ: nghi vấn chứng từ",
      user_id: "user-secret-uuid",
      organizer: {
        ...dossier.organizer!,
        legal_name: "CONG TY TNHH BI MAT",
        phone: "0909123456",
        email: "secret@example.com",
        account_number: "001100999888777",
      },
    }

    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: {
        asset: "VND",
        paid_amount: "9007199254740995000",
        other_in_amount: "5000",
        disbursed_amount: "4000000000000000000",
        unexplained_out_amount: "1",
        unexplained_out_count: 1,
        refunded_amount: "2000000",
      },
      transparency: {
        matched_incoming_total: "9007199254740900000",
      },
      statementBreakdown: {
        excludedNonVndCount: 1,
      },
    })

    const json = buildDecree93SummaryExportJson(poisonedDossier, bigIntLedger)
    const parsed = JSON.parse(json)

    expect(parsed.schemaVersion).toBe(DECREE_93_SCHEMA_VERSION)
    expect(parsed.generatedAt).toBe("2026-12-13T10:00:00.000Z")
    expect(parsed.campaign).toEqual({
      slug: "xay-truong-ban-may",
      title: "Xây trường Bản Mây",
      kind: "give",
      status: "closed",
      startsAt: dossier.startsAtText,
      endsAt: dossier.endsAtText,
      approvedAt: dossier.approvedAtText,
      outcomeAt: dossier.outcomeAtText,
      beneficiaryName: "Điểm trường Bản Mây",
      beneficiaryRelation: "Trường học thụ hưởng",
    })
    expect(parsed.organizer).toEqual({
      displayName: "Quỹ Bản Mây",
      kind: "organization",
      verificationStatus: "verified",
      handle: "quy-ban-may",
    })
    expect(parsed.accountingVnd).toEqual({
      paidVnd: "9007199254740995000",
      donationsInVnd: "9007199254740990000",
      otherInVnd: "5000",
      matchedIncomingVnd: "9007199254740900000",
      unmatchedIncomingVnd: "90000",
      disbursedVnd: "4000000000000000000",
      explainedOutVnd: "3999999999999999999",
      unexplainedOutVnd: "1",
      refundedVnd: "2000000",
      remainingVnd: "5007199254738995000",
      disbursedSharePercent: 44,
      disbursementsExplainedPercent: 99,
      unexplainedOutCount: 1,
      isReconciled: true,
      asset: "VND",
      isNonVndCampaign: false,
      excludedNonVndCount: 1,
    })
    expect(parsed.verificationUrls).toEqual({
      reportUrl: "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao",
      statementUrl: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
    })
    expect(parsed.privacyNotice).toBe(DECREE_93_PRIVACY_NOTICE)
    expect(parsed.privacyNotice).toContain("Nghị định 13/2023")

    // Zero private fields or PII anywhere in serialized JSON.
    for (const forbidden of [
      "organizer_id",
      "org-secret-uuid",
      "review_note",
      "nghi vấn",
      "user_id",
      "user-secret-uuid",
      "legal_name",
      "BI MAT",
      "0909123456",
      "secret@example.com",
      "001100999888777",
      CAMPAIGN_ID,
    ]) {
      expect(json).not.toContain(forbidden)
    }
  })

  it("handles null organizer and custom verificationUrls in JSON summary export", () => {
    const dossier = buildDossierFixture({ organizer: null })
    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: { asset: "VND", paid_amount: 0, disbursed_amount: 0 },
    })
    const parsed = JSON.parse(
      buildDecree93SummaryExportJson(dossier, bigIntLedger, {
        reportUrl: "https://beta.give.vn/chien-dich/xay-truong-ban-may/bao-cao",
        statementUrl: "https://beta.give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      })
    )

    expect(parsed.organizer).toBeNull()
    expect(parsed.verificationUrls.reportUrl).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(parsed.verificationUrls.statementUrl).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may/sao-ke")
  })

  it("formats Vietnam (+07:00) ASCII filenames safely across UTC midnight and sanitizes hostile slugs", () => {
    // 16:59:59 UTC = 23:59:59 +07:00 (still Dec 13)
    expect(decree93ReportFilename("xay-truong-ban-may", "2026-12-13T16:59:59.000Z")).toBe(
      "bao-cao-nd93-xay-truong-ban-may-2026-12-13.json"
    )
    // 17:00:00 UTC = 00:00:00 +07:00 (rolls over to Dec 14)
    expect(decree93ReportFilename("xay-truong-ban-may", "2026-12-13T17:00:00.000Z")).toBe(
      "bao-cao-nd93-xay-truong-ban-may-2026-12-14.json"
    )
    // Hostile path traversal / diacritics / invalid date
    const hostile = decree93ReportFilename("../../Xây Trường?x=1\r\n", "not-a-date")
    expect(hostile).toBe("bao-cao-nd93-xay-truong-x-1-unknown-date.json")
    expect(hostile).toMatch(/^[a-z0-9-]+\.json$/)

    // Extreme ISO timestamps (overflowing JS Date after +07:00 shift, or 6-digit expanded year with leading '+').
    expect(decree93ReportFilename("xay-truong-ban-may", "+275760-09-13T00:00:00.000Z")).toBe(
      "bao-cao-nd93-xay-truong-ban-may-unknown-date.json"
    )
    const expandedYear = decree93ReportFilename("xay-truong-ban-may", "+010000-01-01T00:00:00.000Z")
    expect(expandedYear).toBe("bao-cao-nd93-xay-truong-ban-may-unknown-date.json")
    expect(expandedYear).toMatch(/^[a-z0-9-]+\.json$/)
  })

  it("exports route-scoped A4 print CSS with repeating table headers, unclipped sections & table wrappers, and forced light ink", () => {
    expect(DECREE_93_A4_PRINT_CSS).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(DECREE_93_A4_PRINT_CSS).toContain("@media print")
    expect(DECREE_93_A4_PRINT_CSS).toContain(".decree93-report-root")
    expect(DECREE_93_A4_PRINT_CSS).toContain("#ffffff")
    expect(DECREE_93_A4_PRINT_CSS).toContain("#111318")
    expect(DECREE_93_A4_PRINT_CSS).toContain("display: table-header-group;")
    expect(DECREE_93_A4_PRINT_CSS).toContain("display: table-footer-group;")
    expect(DECREE_93_A4_PRINT_CSS).toContain("break-inside: avoid;")
    expect(DECREE_93_A4_PRINT_CSS).toContain("break-after: avoid;")
    expect(DECREE_93_A4_PRINT_CSS).toContain(".decree93-keep-together")
    expect(DECREE_93_A4_PRINT_CSS).toContain(".decree93-section")
    expect(DECREE_93_A4_PRINT_CSS).toContain(".decree93-report-root .overflow-x-auto")
    expect(DECREE_93_A4_PRINT_CSS).toContain(".decree93-report-root .decree93-table-wrap")
    expect(DECREE_93_A4_PRINT_CSS).toContain("overflow: visible !important;")
    expect(DECREE_93_A4_PRINT_CSS).not.toContain(".card")
  })

  it("remains 100% client-safe with zero server-only, supabase, or src/server runtime imports", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "decree-93-report.ts"), "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["'][^"']*supabase[^"']*["']/)
    expect(source).not.toMatch(/from\s+["'][^"']*\/server\//)
  })
})
