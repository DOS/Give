import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import type { PublicAccountChange } from "./account-swaps"
import {
  buildCampaignDossier,
  CAMPAIGN_DOSSIER_DISCLAIMER,
  DOSSIER_DECREE_REFERENCE,
  type BuildCampaignDossierInput,
} from "./campaign-dossier"
import type { Milestone, PublicCampaign, PublicOrganizer } from "./campaigns"
import {
  buildDecree93DossierFiles,
  DECREE_93_ALLOCATION_CSV_HEADERS,
  DECREE_93_DOSSIER_FILES,
  DECREE_93_DOSSIER_SCHEMA_VERSION,
  decree93DossierZipFilename,
} from "./decree-93-dossier-files"
import {
  computeDecree93LedgerBigInt,
  DECREE_93_PRIVACY_NOTICE,
  DECREE_93_SCHEMA_VERSION,
  type Decree93LedgerBigInt,
} from "./decree-93-report"
import type { PublicCampaignSponsorMatch } from "./sponsor-matching"
import type { MoneyTotals } from "./statement"
import { computeStatementBreakdown } from "./statement-breakdown"
import type { CampaignImpactReport, CampaignTransparencySummary } from "./transparency"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441"
const MILESTONE_2 = "44444444-4444-4444-8444-444444444442"
const SLUG = "xay-truong-ban-may"
const REPORT_URL = `https://give.vn/chien-dich/${SLUG}/bao-cao`
const STATEMENT_URL = `https://give.vn/chien-dich/${SLUG}/sao-ke`

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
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
    milestone_rollups: [
      {
        milestone_id: MILESTONE_1,
        title: "Dựng khung & lợp mái",
        target_amount: 60_000_000,
        sort_order: 1,
        disbursed_total: 60_000_000,
        disbursement_count: 2,
        evidence_count: 10,
      },
      {
        milestone_id: MILESTONE_2,
        title: "Bàn ghế & thiết bị học tập",
        target_amount: 40_000_000,
        sort_order: 2,
        disbursed_total: 35_000_000,
        disbursement_count: 1,
        evidence_count: 8,
      },
    ],
    ...overrides,
  }
}

function milestonesFixture(): Milestone[] {
  return [
    {
      id: MILESTONE_1,
      campaign_id: CAMPAIGN_ID,
      title: "Dựng khung & lợp mái",
      description: null,
      target_amount: 60_000_000,
      unlock_note: null,
      sort_order: 1,
    },
    {
      id: MILESTONE_2,
      campaign_id: CAMPAIGN_ID,
      title: "Bàn ghế & thiết bị học tập",
      description: null,
      target_amount: 40_000_000,
      unlock_note: null,
      sort_order: 2,
    },
  ]
}

function sponsorMatchesFixture(): PublicCampaignSponsorMatch[] {
  return [
    {
      id: "sm-fulfilled",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Ánh Dương",
      sponsor_tagline: "Đối tác giáo dục",
      sponsor_logo_url: null,
      sponsor_website_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 30_000_000,
      starts_at: "2026-10-01T00:00:00.000Z",
      ends_at: "2026-10-31T00:00:00.000Z",
      status: "fulfilled",
      eligible_community_vnd: 30_000_000,
      matched_commitment_vnd: 30_000_000,
      remaining_cap_vnd: 0,
      verified_amount_vnd: 30_000_000,
      eligible_at_fulfillment_vnd: 30_000_000,
      fulfilled_at: "2026-11-05T03:00:00.000Z",
      settlement_booked_at: "2026-11-05T03:00:00.000Z",
    },
    {
      id: "sm-open",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Tập đoàn Sao Mai",
      sponsor_tagline: null,
      sponsor_logo_url: null,
      sponsor_website_url: null,
      ratio_num: 1,
      ratio_den: 2,
      match_cap_vnd: 20_000_000,
      starts_at: "2026-11-01T00:00:00.000Z",
      ends_at: "2026-11-30T00:00:00.000Z",
      status: "active",
      eligible_community_vnd: 16_000_000,
      matched_commitment_vnd: 8_000_000,
      remaining_cap_vnd: 12_000_000,
      verified_amount_vnd: null,
      eligible_at_fulfillment_vnd: null,
      fulfilled_at: null,
      settlement_booked_at: null,
    },
  ]
}

function accountChangesFixture(): PublicAccountChange[] {
  return [
    {
      id: "swap-1",
      campaign_id: CAMPAIGN_ID,
      changed_at: "2026-10-15T04:00:00.000Z",
      old_channel: "bank_api",
      old_bank_bin: "970436",
      old_chain: null,
      old_account_masked: "****1234",
      new_channel: "bank_api",
      new_bank_bin: "970422",
      new_chain: null,
      new_account_masked: "****5678",
      public_note: "Chuyển sang tài khoản chuyên biệt của đợt vận động.",
    },
  ]
}

function impactReportFixture(overrides: Partial<CampaignImpactReport> = {}): CampaignImpactReport {
  return {
    campaign_id: CAMPAIGN_ID,
    summary: "Đã bàn giao 2 phòng học kiên cố và đầy đủ bàn ghế cho 64 học sinh Bản Mây.",
    highlights: [
      { label: "Phòng học hoàn thiện", value: "2 phòng" },
      { label: "Học sinh thụ hưởng", value: "64 em" },
    ],
    published_at: "2026-12-03T10:00:00.000Z",
    created_at: "2026-12-03T09:00:00.000Z",
    updated_at: "2026-12-04T10:00:00.000Z",
    ...overrides,
  }
}

function buildDossierFixture(overrides: Partial<BuildCampaignDossierInput> = {}) {
  const milestones = overrides.milestones ?? milestonesFixture()
  const breakdown =
    overrides.breakdown !== undefined
      ? overrides.breakdown
      : computeStatementBreakdown(
          [
            {
              id: "tx-1",
              direction: "out",
              asset: "VND",
              amount: 60_000_000,
              explained: true,
              category: "goods",
              is_refund: false,
              milestone_id: MILESTONE_1,
            },
            {
              id: "tx-2",
              direction: "out",
              asset: "VND",
              amount: 35_000_000,
              explained: true,
              category: "beneficiary",
              is_refund: false,
              milestone_id: MILESTONE_2,
            },
          ],
          milestones
        )

  return buildCampaignDossier({
    campaign: campaignFixture(),
    totals: totalsFixture(),
    organizer: organizerFixture(),
    transparency: transparencyFixture(),
    impactReport: impactReportFixture(),
    milestones,
    accountChanges: accountChangesFixture(),
    breakdown,
    sponsorMatches: sponsorMatchesFixture(),
    origin: "https://give.vn",
    now: new Date("2026-12-13T10:00:00.000Z"),
    ...overrides,
  })!
}

function findFile(files: readonly { name: string; content: string }[], name: string): string {
  const found = files.find((f) => f.name === name)
  expect(found, `expected file ${name}`).toBeDefined()
  return found!.content
}

describe("decree93DossierZipFilename (DOS/Give#707)", () => {
  it("formats Vietnam (+07:00) ASCII .zip filenames across UTC midnight and sanitizes hostile slugs", () => {
    // 16:59:59 UTC = 23:59:59 +07:00 (still Dec 13)
    expect(decree93DossierZipFilename(SLUG, "2026-12-13T16:59:59.000Z")).toBe(
      "ho-so-nd93-xay-truong-ban-may-2026-12-13.zip"
    )
    // 17:00:00 UTC = 00:00:00 +07:00 (rolls over to Dec 14)
    expect(decree93DossierZipFilename(SLUG, "2026-12-13T17:00:00.000Z")).toBe(
      "ho-so-nd93-xay-truong-ban-may-2026-12-14.zip"
    )

    // Hostile path traversal / diacritics / invalid date
    const hostile = decree93DossierZipFilename("../../Xây Trường?x=1\r\n", "not-a-date")
    expect(hostile).toBe("ho-so-nd93-xay-truong-x-1-unknown-date.zip")
    expect(hostile).toMatch(/^[a-z0-9-]+\.zip$/)

    // Expanded ISO year & overflow timestamps fall back safely to unknown-date
    expect(decree93DossierZipFilename(SLUG, "+275760-09-13T00:00:00.000Z")).toBe(
      "ho-so-nd93-xay-truong-ban-may-unknown-date.zip"
    )
    expect(decree93DossierZipFilename(SLUG, "+010000-01-01T00:00:00.000Z")).toBe(
      "ho-so-nd93-xay-truong-ban-may-unknown-date.zip"
    )
  })
})

describe("buildDecree93DossierFiles — BigInt precision, honesty cap, caveats & zero PII (DOS/Give#707)", () => {
  it("preserves > Number.MAX_SAFE_INTEGER BigInt VND amounts without drift and enforces strict 99% honesty cap", () => {
    const dossier = buildDossierFixture()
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
        excludedNonVndCount: 2,
      },
    })

    const files = buildDecree93DossierFiles({
      dossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 5000, maxRows: 5000, truncated: true },
    })

    expect(files.map((f) => f.name)).toEqual([
      DECREE_93_DOSSIER_FILES.SUMMARY_JSON,
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN,
      DECREE_93_DOSSIER_FILES.ALLOCATION_CSV,
      DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN,
      DECREE_93_DOSSIER_FILES.README_TXT,
    ])

    // 1. JSON summary: exact BigInt strings, dossierSchemaVersion, statementExport, trailing newline
    const summaryJson = findFile(files, DECREE_93_DOSSIER_FILES.SUMMARY_JSON)
    expect(summaryJson.endsWith("\n")).toBe(true)
    const parsed = JSON.parse(summaryJson)
    expect(parsed.schemaVersion).toBe(DECREE_93_SCHEMA_VERSION)
    expect(parsed.dossierSchemaVersion).toBe(DECREE_93_DOSSIER_SCHEMA_VERSION)
    expect(parsed.accountingVnd.paidVnd).toBe("9007199254740995000")
    expect(parsed.accountingVnd.explainedOutVnd).toBe("3999999999999999999")
    expect(parsed.accountingVnd.unexplainedOutVnd).toBe("1")
    expect(parsed.accountingVnd.remainingVnd).toBe("5007199254738995000")
    expect(parsed.accountingVnd.disbursementsExplainedPercent).toBe(99)
    expect(parsed.accountingVnd.isReconciled).toBe(true)
    expect(parsed.accountingVnd.excludedNonVndCount).toBe(2)
    expect(parsed.statementExport).toEqual({ exportedRowCount: 5000, maxRows: 5000, truncated: true })
    expect(parsed.privacyNotice).toBe(DECREE_93_PRIVACY_NOTICE)

    // 2. Markdown report: exact BigInt formatting, honesty cap, truncation disclosure, sponsor splits, swaps, legal copy
    const reportMd = findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
    expect(reportMd).toContain("9.007.199.254.740.995.000\u00a0₫")
    expect(reportMd).toContain("3.999.999.999.999.999.999\u00a0₫")
    expect(reportMd).toContain("5.007.199.254.738.995.000\u00a0₫")
    expect(reportMd).toContain("99% tổng đã chi")
    expect(reportMd).not.toContain("100% tổng đã chi")
    expect(reportMd).toContain("Cắt giới hạn sao kê CSV")
    expect(reportMd).toContain("2026-12-13T17:00:00+07:00")
    expect(reportMd).toContain("Công ty Ánh Dương")
    expect(reportMd).toContain("Tập đoàn Sao Mai")
    expect(reportMd).toContain("••••1234")
    expect(reportMd).toContain("••••5678")
    expect(reportMd).toContain("2 dòng giao dịch ra không phải VND")
    expect(reportMd).toContain(DOSSIER_DECREE_REFERENCE)
    expect(reportMd).toContain(CAMPAIGN_DOSSIER_DISCLAIMER)
    expect(reportMd).toContain(DECREE_93_PRIVACY_NOTICE)

    // 3. Published impact report included cleanly
    const impactMd = findFile(files, DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN)
    expect(impactMd).toContain("Đã bàn giao 2 phòng học kiên cố")
    expect(impactMd).toContain("Phòng học hoàn thiện")
    expect(impactMd).toContain("64 em")

    // 4. README.txt: verify URL, CLI commands, honest SHA-256 scope note, truncation notice
    const readme = findFile(files, DECREE_93_DOSSIER_FILES.README_TXT)
    expect(readme).toContain("https://give.vn/minh-bach#kiem-chung-ho-so")
    expect(readme).toContain("shasum -a 256 -c MANIFEST.txt")
    expect(readme).toContain("sha256sum -c MANIFEST.txt")
    expect(readme).toContain("SHA-256 KHÔNG chứng minh số dư tài khoản")
    expect(readme).toContain(REPORT_URL)
    expect(readme).toContain(STATEMENT_URL)
    expect(readme).toContain("cắt giới hạn 5.000/5.000 dòng mới nhất")
    expect(readme).toContain(DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN)
  })

  it("clamps disbursementsExplainedPercent to <= 99 defensively and guards non-finite values as null", () => {
    const dossier = buildDossierFixture()
    const forgedLedger: Decree93LedgerBigInt = {
      ...computeDecree93LedgerBigInt({
        totals: {
          asset: "VND",
          paid_amount: 10_000_000,
          disbursed_amount: 10_000_000,
          unexplained_out_amount: 1,
          unexplained_out_count: 1,
        },
      }),
      disbursementsExplainedPercent: 100,
    }

    const files = buildDecree93DossierFiles({
      dossier,
      bigIntLedger: forgedLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
    })

    const parsed = JSON.parse(findFile(files, DECREE_93_DOSSIER_FILES.SUMMARY_JSON))
    expect(parsed.accountingVnd.disbursementsExplainedPercent).toBe(99)
    expect(findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)).toContain("99% tổng đã chi")

    for (const badPercent of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const nonFiniteLedger: Decree93LedgerBigInt = {
        ...forgedLedger,
        disbursementsExplainedPercent: badPercent,
      }
      const nonFiniteFiles = buildDecree93DossierFiles({
        dossier,
        bigIntLedger: nonFiniteLedger,
        reportUrl: REPORT_URL,
        statementUrl: STATEMENT_URL,
        statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
      })
      const nonFiniteJson = JSON.parse(findFile(nonFiniteFiles, DECREE_93_DOSSIER_FILES.SUMMARY_JSON))
      expect(nonFiniteJson.accountingVnd.disbursementsExplainedPercent).toBeNull()
      const nonFiniteMd = findFile(nonFiniteFiles, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
      expect(nonFiniteMd).not.toContain("NaN%")
      expect(nonFiniteMd).not.toContain("Infinity%")
    }
  })

  it("omits 05-bao-cao-tong-ket.md and impact section when dossier.impactReport is null (never leaks unpublished drafts)", () => {
    const dossier = buildDossierFixture({
      impactReport: impactReportFixture({
        summary: "BẢN NHÁP TUYỆT MẬT CHƯA CÔNG BỐ",
        published_at: null,
      }),
    })
    expect(dossier.impactReport).toBeNull()

    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: totalsFixture(),
      transparency: transparencyFixture(),
    })

    const files = buildDecree93DossierFiles({
      dossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 42, maxRows: 5000, truncated: false },
    })

    expect(files.map((f) => f.name)).toEqual([
      DECREE_93_DOSSIER_FILES.SUMMARY_JSON,
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN,
      DECREE_93_DOSSIER_FILES.ALLOCATION_CSV,
      DECREE_93_DOSSIER_FILES.README_TXT,
    ])
    for (const file of files) {
      expect(file.content).not.toContain("BẢN NHÁP TUYỆT MẬT")
      expect(file.content).not.toContain(DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN)
    }
  })

  it("surfaces non-VND caveats without mislabeling non-VND milestones or empty VND categories", () => {
    const nonVndMilestones: Milestone[] = [
      {
        id: MILESTONE_1,
        campaign_id: CAMPAIGN_ID,
        title: "Mốc USDT 1",
        description: null,
        target_amount: 3_000,
        unlock_note: null,
        sort_order: 1,
      },
    ]
    // Breakdown is null so dossier uses SQL rollup (`milestoneSource === "rollup"`)
    const rollupDossier = buildDossierFixture({
      totals: totalsFixture({ asset: "USDT", paid_amount: 5_000, disbursed_amount: 2_500, other_in_amount: 0 }),
      milestones: nonVndMilestones,
      transparency: transparencyFixture({
        milestone_rollups: [
          {
            milestone_id: MILESTONE_1,
            title: "Mốc USDT 1",
            target_amount: 3_000,
            sort_order: 1,
            disbursed_total: 2_000,
            disbursement_count: 2,
            evidence_count: 3,
          },
        ],
      }),
      breakdown: null,
    })
    expect(rollupDossier.milestoneSource).toBe("rollup")

    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: { asset: "USDT", paid_amount: 5_000, disbursed_amount: 2_500 },
      statementBreakdown: { excludedNonVndCount: 3 },
    })

    const files = buildDecree93DossierFiles({
      dossier: rollupDossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 5, maxRows: 5000, truncated: false },
    })

    const parsed = JSON.parse(findFile(files, DECREE_93_DOSSIER_FILES.SUMMARY_JSON))
    expect(parsed.accountingVnd.asset).toBe("USDT")
    expect(parsed.accountingVnd.isNonVndCampaign).toBe(true)
    expect(parsed.accountingVnd.excludedNonVndCount).toBe(3)

    const reportMd = findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
    expect(reportMd).toContain("5.000 USDT")
    expect(reportMd).toContain("2.500 USDT")
    expect(reportMd).toContain("không phải VND")
    const milestoneSection = reportMd.split("## 6. Phân bổ giải ngân theo mốc mục tiêu")[1].split("## 7.")[0]
    expect(milestoneSection).toContain("Mục tiêu (USDT)")
    expect(milestoneSection).toContain("Đã giải ngân (USDT)")
    expect(milestoneSection).toContain("3.000 USDT")
    expect(milestoneSection).toContain("2.000 USDT")
    expect(milestoneSection).toContain("500 USDT")
    expect(milestoneSection).not.toContain("₫")

    const allocationCsv = findFile(files, DECREE_93_DOSSIER_FILES.ALLOCATION_CSV)
    expect(allocationCsv).toContain("Tài sản phi VND (USDT)")
    const csvLines = allocationCsv.slice(1).split("\r\n")
    const milestoneCsvLines = csvLines.filter((line) => line.startsWith("Mốc mục tiêu,"))
    expect(milestoneCsvLines).toHaveLength(2)
    expect(milestoneCsvLines[0]).toContain("Mục tiêu: 3.000 USDT · Đơn vị: USDT")
    expect(milestoneCsvLines[1]).toContain("Đơn vị: USDT · Bao gồm khoản chi chưa gắn mốc")
    for (const line of milestoneCsvLines) {
      expect(line).not.toContain("₫")
    }

    // Non-VND campaign with empty VND breakdown (0 VND rows, non-VND rows skipped) uses VND-specific empty copy
    const emptyVndBreakdownDossier = buildDossierFixture({
      totals: totalsFixture({ asset: "USDT", paid_amount: 5_000, disbursed_amount: 2_500, other_in_amount: 0 }),
      milestones: nonVndMilestones,
      transparency: null,
      breakdown: computeStatementBreakdown(
        [{ id: "usdt-1", direction: "out", asset: "USDT", amount: 2_500, explained: true }],
        nonVndMilestones
      ),
    })
    const emptyVndFiles = buildDecree93DossierFiles({
      dossier: emptyVndBreakdownDossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 1, maxRows: 5000, truncated: false },
    })
    const emptyVndCsv = findFile(emptyVndFiles, DECREE_93_DOSSIER_FILES.ALLOCATION_CSV)
    expect(emptyVndCsv).toContain("Chưa phát sinh khoản chi VND hợp lệ nào trên sao kê công khai.")
  })

  it("escapes backslashes before pipes and collapses CRLF in Markdown table cells across 02 and 05", () => {
    const hostileDossier = buildDossierFixture({
      milestones: [
        {
          id: MILESTONE_1,
          campaign_id: CAMPAIGN_ID,
          title: "Mốc A | B \\| C\r\nDòng 2",
          description: null,
          target_amount: 50_000_000,
          unlock_note: null,
          sort_order: 1,
        },
      ],
      impactReport: impactReportFixture({
        highlights: [
          {
            label: "Chỉ số | 1 \\| A\r\nTiếp",
            value: "100 | 200 \\| X\r\nY",
          },
        ],
      }),
    })
    const weirdAssetLedger: Decree93LedgerBigInt = {
      ...computeDecree93LedgerBigInt({
        totals: { asset: "US|D\\T", paid_amount: 1_000, disbursed_amount: 500 },
      }),
      isNonVndCampaign: true,
    }

    const files = buildDecree93DossierFiles({
      dossier: hostileDossier,
      bigIntLedger: weirdAssetLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 1, maxRows: 5000, truncated: false },
    })

    const countUnescapedPipes = (line: string): number => {
      let count = 0
      let escaped = false
      for (const ch of line) {
        if (escaped) {
          escaped = false
          continue
        }
        if (ch === "\\") {
          escaped = true
          continue
        }
        if (ch === "|") count += 1
      }
      return count
    }

    const reportMd = findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
    const milestoneRow = reportMd.split("\n").find((line) => line.startsWith("| Mốc A"))
    expect(milestoneRow).toBeDefined()
    expect(milestoneRow).toContain("Mốc A \\| B \\\\\\| C Dòng 2")
    // 7 columns -> exactly 8 unescaped pipe delimiters on a single line
    expect(countUnescapedPipes(milestoneRow!)).toBe(8)

    const ledgerPaidRow = reportMd.split("\n").find((line) => line.startsWith("| Tổng tiền đã nhận vào tài khoản |"))
    expect(ledgerPaidRow).toBeDefined()
    expect(ledgerPaidRow).toContain("1.000 US\\|D\\\\T")
    // 3 columns -> exactly 4 unescaped pipe delimiters
    expect(countUnescapedPipes(ledgerPaidRow!)).toBe(4)

    const impactMd = findFile(files, DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN)
    const highlightRow = impactMd.split("\n").find((line) => line.startsWith("| Chỉ số \\|"))
    expect(highlightRow).toBeDefined()
    expect(highlightRow).toContain("Chỉ số \\| 1 \\\\\\| A Tiếp")
    expect(highlightRow).toContain("100 \\| 200 \\\\\\| X Y")
    // 2 columns -> exactly 3 unescaped pipe delimiters on a single line
    expect(countUnescapedPipes(highlightRow!)).toBe(3)
  })

  it("neutralizes spreadsheet formula injection in 04-phan-bo-giai-ngan.csv and handles milestoneSource === 'none' honestly", () => {
    const hostileMilestones: Milestone[] = [
      {
        id: MILESTONE_1,
        campaign_id: CAMPAIGN_ID,
        title: "=SUM(A1:A9)",
        description: null,
        target_amount: 50_000_000,
        unlock_note: null,
        sort_order: 1,
      },
      {
        id: MILESTONE_2,
        campaign_id: CAMPAIGN_ID,
        title: "  @cmd|'/C calc'!A0",
        description: null,
        target_amount: 50_000_000,
        unlock_note: null,
        sort_order: 2,
      },
    ]

    // Case 1: breakdown present with hostile category/milestone labels
    const withBreakdown = buildDossierFixture({
      milestones: hostileMilestones,
      breakdown: {
        ...computeStatementBreakdown([], hostileMilestones),
        totalDisbursedVnd: 10_000_000,
        categories: [
          {
            key: "other",
            category: "other",
            label: '+HYPERLINK("https://evil.example")',
            amountVnd: 10_000_000,
            transactionCount: 1,
            sharePercent: 100,
            tone: "primary",
          },
        ],
      },
    })
    const bigIntLedger = computeDecree93LedgerBigInt({ totals: totalsFixture() })

    const files = buildDecree93DossierFiles({
      dossier: withBreakdown,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 1, maxRows: 5000, truncated: false },
    })

    const csv = findFile(files, DECREE_93_DOSSIER_FILES.ALLOCATION_CSV)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(DECREE_93_ALLOCATION_CSV_HEADERS.join(","))
    expect(csv).toContain("'=SUM(A1:A9)")
    expect(csv).toContain("'@cmd|'/C calc'!A0")
    expect(csv).toContain('"\'+HYPERLINK(""https://evil.example"")"')

    // Case 2: breakdown === null && transparency === null -> milestoneSource === "none"
    const unavailableDossier = buildDossierFixture({
      milestones: hostileMilestones,
      transparency: null,
      breakdown: null,
    })
    expect(unavailableDossier.milestoneSource).toBe("none")

    const unavailableFiles = buildDecree93DossierFiles({
      dossier: unavailableDossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 0, maxRows: 5000, truncated: false },
    })

    const unavailableCsv = findFile(unavailableFiles, DECREE_93_DOSSIER_FILES.ALLOCATION_CSV)
    expect(unavailableCsv).toContain("Danh mục chi,Không khả dụng,,,,Không tải được dữ liệu phân bổ chi")
    expect(unavailableCsv).toContain("Mốc mục tiêu,'=SUM(A1:A9),,,,Mục tiêu:")
    expect(unavailableCsv).toContain("Chưa có dữ liệu phân bổ giải ngân tại thời điểm xuất.")
  })

  it("enforces strict Decree 13 zero-PII boundary across every serialized file and sanitizes unsafe URLs", () => {
    const dossier = buildDossierFixture()
    const poisonedDossier = {
      ...dossier,
      organizer_id: "org-secret-uuid",
      review_note: "Nội bộ: cần rà soát",
      updated_by: "staff-secret-uuid",
      guest_email: "donor-secret@example.com",
      organizer: {
        ...dossier.organizer!,
        legal_name: "CONG TY BI MAT TNHH",
        phone: "0909888777",
        cccd: "001200012345",
        account_number: "001100999888777",
      },
      impactReport: {
        ...dossier.impactReport!,
        updated_by: "editor-secret-uuid",
        private_evidence_url: "https://private.storage/secret.pdf",
      },
    }

    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: totalsFixture(),
      transparency: transparencyFixture(),
    })

    const files = buildDecree93DossierFiles({
      dossier: poisonedDossier,
      bigIntLedger,
      reportUrl: "javascript:alert(1)",
      statementUrl: "https://user:pass@evil.example/sao-ke",
      verifyUrl: "data:text/html,<script>alert(1)</script>",
      statementExport: { exportedRowCount: 12, maxRows: 5000, truncated: false },
    })

    // Unsafe URLs fall back cleanly to sanitized give.vn URLs
    const readme = findFile(files, DECREE_93_DOSSIER_FILES.README_TXT)
    expect(readme).toContain("https://give.vn/minh-bach#kiem-chung-ho-so")
    expect(readme).toContain(REPORT_URL)
    expect(readme).toContain(STATEMENT_URL)
    expect(readme).toContain("số tiền VND ghi chính xác từng đồng dạng chuỗi số nguyên, không chứa dữ liệu cá nhân")
    expect(readme).toContain(
      "Sao kê giao dịch công khai chuẩn tiếng Việt cho Excel, đã vô hiệu hóa công thức bảng tính"
    )

    const combined = files.map((f) => f.content).join("\n")
    expect(combined).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )
    for (const forbidden of [
      CAMPAIGN_ID,
      MILESTONE_1,
      MILESTONE_2,
      "organizer_id",
      "org-secret-uuid",
      "review_note",
      "cần rà soát",
      "updated_by",
      "staff-secret-uuid",
      "editor-secret-uuid",
      "guest_email",
      "donor-secret@example.com",
      "legal_name",
      "CONG TY BI MAT",
      "0909888777",
      "001200012345",
      "001100999888777",
      "private.storage/secret.pdf",
      "javascript:alert",
      "evil.example",
      "data:text/html",
    ]) {
      expect(combined, `must not contain ${forbidden}`).not.toContain(forbidden)
    }
  })

  it("places unreconciled fulfilled and exhausted active sponsor matches in the awaiting section of 02-bao-cao-minh-bach.md (DOS/Give#950)", () => {
    const dossier = buildDossierFixture({
      sponsorMatches: [
        {
          id: "sm-unreconciled",
          campaign_id: CAMPAIGN_ID,
          sponsor_name: "Công ty Chờ Đối Soát",
          sponsor_tagline: null,
          sponsor_logo_url: null,
          sponsor_website_url: null,
          ratio_num: 1,
          ratio_den: 1,
          match_cap_vnd: 40_000_000,
          starts_at: "2026-10-01T00:00:00.000Z",
          ends_at: "2026-10-31T00:00:00.000Z",
          status: "fulfilled",
          eligible_community_vnd: 28_000_000,
          matched_commitment_vnd: 28_000_000,
          remaining_cap_vnd: 12_000_000,
          verified_amount_vnd: null,
          eligible_at_fulfillment_vnd: null,
          fulfilled_at: "2026-11-02T03:00:00.000Z",
          settlement_booked_at: "2026-11-01T03:00:00.000Z",
        },
        {
          id: "sm-exhausted",
          campaign_id: CAMPAIGN_ID,
          sponsor_name: "Tập đoàn Chạm Trần",
          sponsor_tagline: null,
          sponsor_logo_url: null,
          sponsor_website_url: null,
          ratio_num: 1,
          ratio_den: 1,
          match_cap_vnd: 25_000_000,
          starts_at: "2026-11-01T00:00:00.000Z",
          ends_at: null,
          status: "active",
          eligible_community_vnd: 30_000_000,
          matched_commitment_vnd: 25_000_000,
          remaining_cap_vnd: 0,
          verified_amount_vnd: null,
          eligible_at_fulfillment_vnd: null,
          fulfilled_at: null,
          settlement_booked_at: null,
        },
      ],
    })
    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: totalsFixture(),
      transparency: transparencyFixture(),
    })

    const files = buildDecree93DossierFiles({
      dossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
    })

    const reportMd = findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
    const sponsorSection = reportMd.split("## 3. Tài trợ đối ứng từ doanh nghiệp")[1].split("## 4.")[0]

    expect(sponsorSection).toContain("Chưa có khoản tài trợ đối ứng nào hoàn tất đối soát sao kê.")
    expect(sponsorSection).toContain("### Chờ chuyển khoản / Chờ đối soát sao kê")
    expect(sponsorSection).not.toContain("### Đang mở")
    expect(sponsorSection).toContain(
      "| Công ty Chờ Đối Soát | 1:1 | 40.000.000\u00a0₫ | 28.000.000\u00a0₫ | 28.000.000\u00a0₫ | 12.000.000\u00a0₫ | 01/10/2026 – 31/10/2026 | Chờ đối soát |"
    )
    expect(sponsorSection).toContain(
      "| Tập đoàn Chạm Trần | 1:1 | 25.000.000\u00a0₫ | 30.000.000\u00a0₫ | 25.000.000\u00a0₫ | 0\u00a0₫ | Từ 01/11/2026 | Đã chạm trần đối ứng |"
    )
    expect(sponsorSection).not.toContain("Đã đối soát sao kê |")
    expect(sponsorSection).not.toContain("Đang tài trợ đối ứng 1:1")
    expect(sponsorSection).toContain(
      "> Lưu ý: Cam kết dự kiến hoặc đã ghi nhận chuyển khoản nhưng chưa khớp bút toán sao kê ngân hàng; chưa tính vào phần tài trợ đối ứng đã đối soát."
    )
    expect(sponsorSection).not.toContain("chưa về tài khoản nhận")

    // Defense-in-depth: even a hand-constructed malformed DossierSponsorMatch with
    // isFulfilled: true and verifiedAmountVnd: null never renders as bank-verified settled.
    const malformedDossier = {
      ...dossier,
      sponsorMatches: [
        {
          ...dossier.sponsorMatches[0],
          isFulfilled: true,
          isUnreconciledFulfilled: false,
          statusLabel: "Đã đối soát sao kê",
          verifiedAmountVnd: null,
        },
      ],
    }
    const malformedFiles = buildDecree93DossierFiles({
      dossier: malformedDossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
    })
    const malformedSection = findFile(malformedFiles, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
      .split("## 3. Tài trợ đối ứng từ doanh nghiệp")[1]
      .split("## 4.")[0]
    expect(malformedSection).toContain("Chưa có khoản tài trợ đối ứng nào hoàn tất đối soát sao kê.")
    expect(malformedSection).toContain("| Chờ đối soát |")
    expect(malformedSection).not.toContain("Đã đối soát sao kê |")
    expect(malformedSection).toContain(
      "> Lưu ý: Cam kết dự kiến hoặc đã ghi nhận chuyển khoản nhưng chưa khớp bút toán sao kê ngân hàng; chưa tính vào phần tài trợ đối ứng đã đối soát."
    )
  })

  it("guards null/malformed remaining_cap_vnd against false exhaustion and keeps pending open-table footnote when no unreconciled fulfilled rows exist (DOS/Give#955)", () => {
    const dossier = buildDossierFixture({
      sponsorMatches: [
        {
          id: "sm-null-rem",
          campaign_id: CAMPAIGN_ID,
          sponsor_name: "Công ty Null Cap",
          sponsor_tagline: null,
          sponsor_logo_url: null,
          sponsor_website_url: null,
          ratio_num: 1,
          ratio_den: 1,
          match_cap_vnd: 25_000_000,
          starts_at: "2026-11-01T00:00:00.000Z",
          ends_at: null,
          status: "active",
          eligible_community_vnd: 10_000_000,
          matched_commitment_vnd: 10_000_000,
          remaining_cap_vnd: null as unknown as number,
          verified_amount_vnd: null,
          eligible_at_fulfillment_vnd: null,
          fulfilled_at: null,
          settlement_booked_at: null,
        },
      ],
    })
    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: totalsFixture(),
      transparency: transparencyFixture(),
    })

    const files = buildDecree93DossierFiles({
      dossier,
      bigIntLedger,
      reportUrl: REPORT_URL,
      statementUrl: STATEMENT_URL,
      statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
    })

    const sponsorSection = findFile(files, DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN)
      .split("## 3. Tài trợ đối ứng từ doanh nghiệp")[1]
      .split("## 4.")[0]
    expect(sponsorSection).toContain("### Đang mở / Chờ chuyển khoản & đối soát")
    expect(sponsorSection).toContain("| Công ty Null Cap |")
    expect(sponsorSection).toContain("| Đang tài trợ đối ứng 1:1 |")
    expect(sponsorSection).not.toContain("Đã chạm trần đối ứng")
    expect(sponsorSection).toContain(
      "> Lưu ý: Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận."
    )

    // Defense-in-depth on hand-constructed DossierSponsorMatch:
    // - null/NaN remainingCapVnd with isExhaustedActive: false never renders "Đã chạm trần đối ứng"
    // - status: "active" with isExhaustedActive: true overrides stale label to "Đã chạm trần đối ứng"
    // - non-active status with stray isExhaustedActive: true is never mislabeled "Đã chạm trần đối ứng"
    const forgedDossier = {
      ...dossier,
      sponsorMatches: [
        {
          ...dossier.sponsorMatches[0],
          id: "forged-null-rem",
          sponsorName: "Forcibly Null Remaining",
          isExhaustedActive: false,
          remainingCapVnd: null as unknown as number,
          statusLabel: "Đang tài trợ đối ứng 1:1",
        },
        {
          ...dossier.sponsorMatches[0],
          id: "forged-exhausted",
          sponsorName: "Forcibly Exhausted",
          status: "active" as const,
          isExhaustedActive: true,
          remainingCapVnd: 0,
          statusLabel: "Đang tài trợ đối ứng 1:1",
        },
        {
          ...dossier.sponsorMatches[0],
          id: "forged-paused",
          sponsorName: "Forcibly Paused",
          status: "paused" as const,
          isExhaustedActive: true,
          remainingCapVnd: 0,
          statusLabel: "Tạm dừng nhận đối ứng",
        },
      ],
    }

    const forgedSection = findFile(
      buildDecree93DossierFiles({
        dossier: forgedDossier,
        bigIntLedger,
        reportUrl: REPORT_URL,
        statementUrl: STATEMENT_URL,
        statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
      }),
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN
    )
      .split("## 3. Tài trợ đối ứng từ doanh nghiệp")[1]
      .split("## 4.")[0]

    expect(forgedSection).toContain("| Forcibly Null Remaining |")
    expect(forgedSection).toMatch(/\| Forcibly Null Remaining \|.*\| Đang tài trợ đối ứng 1:1 \|/)
    expect(forgedSection).toMatch(/\| Forcibly Exhausted \|.*\| Đã chạm trần đối ứng \|/)
    expect(forgedSection).toMatch(/\| Forcibly Paused \|.*\| Tạm dừng nhận đối ứng \|/)
    expect(forgedSection).toContain(
      "> Lưu ý: Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận."
    )
  })

  it("excludes expired and not-yet-started active rounds from open-accruing heading in Decree 93 markdown export (DOS/Give#1410)", () => {
    const expiredDossier = buildDossierFixture({
      now: new Date("2026-02-05T00:00:00.000Z"),
      sponsorMatches: [
        {
          id: "sm-expired-export",
          campaign_id: CAMPAIGN_ID,
          sponsor_name: "Công ty Hết Thời Gian",
          sponsor_tagline: null,
          sponsor_logo_url: null,
          sponsor_website_url: null,
          ratio_num: 1,
          ratio_den: 1,
          match_cap_vnd: 50_000_000,
          starts_at: "2026-01-01T00:00:00.000Z",
          ends_at: "2026-01-31T23:59:59.000Z",
          status: "active",
          eligible_community_vnd: 10_000_000,
          matched_commitment_vnd: 10_000_000,
          remaining_cap_vnd: 40_000_000,
          verified_amount_vnd: null,
          eligible_at_fulfillment_vnd: null,
          fulfilled_at: null,
          settlement_booked_at: null,
        },
        {
          id: "sm-future-export",
          campaign_id: CAMPAIGN_ID,
          sponsor_name: "Công ty Sắp Mở",
          sponsor_tagline: null,
          sponsor_logo_url: null,
          sponsor_website_url: null,
          ratio_num: 1,
          ratio_den: 1,
          match_cap_vnd: 30_000_000,
          starts_at: "2026-03-01T00:00:00.000Z",
          ends_at: null,
          status: "active",
          eligible_community_vnd: 0,
          matched_commitment_vnd: 0,
          remaining_cap_vnd: 30_000_000,
          verified_amount_vnd: null,
          eligible_at_fulfillment_vnd: null,
          fulfilled_at: null,
          settlement_booked_at: null,
        },
      ],
    })
    const bigIntLedger = computeDecree93LedgerBigInt({
      totals: totalsFixture(),
      transparency: transparencyFixture(),
    })
    const section = findFile(
      buildDecree93DossierFiles({
        dossier: expiredDossier,
        bigIntLedger,
        reportUrl: REPORT_URL,
        statementUrl: STATEMENT_URL,
        statementExport: { exportedRowCount: 10, maxRows: 5000, truncated: false },
      }),
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN
    )
      .split("## 3. Tài trợ đối ứng từ doanh nghiệp")[1]
      .split("## 4.")[0]

    expect(section).toContain("### Chờ chuyển khoản / Chờ đối soát sao kê")
    expect(section).not.toContain("### Đang mở / Chờ chuyển khoản & đối soát")
    expect(section).toMatch(/\| Công ty Hết Thời Gian \|.*\| Đã hết thời gian đối ứng \|/)
    expect(section).toMatch(/\| Công ty Sắp Mở \|.*\| Sắp mở đối ứng \|/)
    expect(section).not.toContain("Đang tài trợ đối ứng 1:1")
  })

  it("remains 100% client-safe with zero server-only, supabase, or src/server runtime imports", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "decree-93-dossier-files.ts"), "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["'][^"']*supabase[^"']*["']/)
    expect(source).not.toMatch(/from\s+["'][^"']*\/server\//)
  })
})
