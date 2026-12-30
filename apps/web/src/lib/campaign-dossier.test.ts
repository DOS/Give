import { describe, expect, it } from "vitest"

import type { PublicAccountChange } from "./account-swaps"
import type { CampaignStatus, Milestone, PublicCampaign, PublicOrganizer } from "./campaigns"
import {
  buildCampaignDossier,
  CAMPAIGN_DOSSIER_DISCLAIMER,
  campaignReportHref,
  DOSSIER_DECREE_REFERENCE,
  isAccruingOpenSponsorMatch,
  isClosingDossierStatus,
  isDossierEligibleStatus,
  type BuildCampaignDossierInput,
} from "./campaign-dossier"
import type { MoneyTotals } from "./statement"
import type { DisbursementBreakdown } from "./statement-breakdown"
import type { CampaignImpactReport, CampaignTransparencySummary } from "./transparency"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441"
const MILESTONE_2 = "44444444-4444-4444-8444-444444444442"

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
    milestone_rollups: [
      {
        milestone_id: MILESTONE_1,
        title: "Móng và khung lớp học",
        target_amount: 60_000_000,
        sort_order: 1,
        disbursed_total: 60_000_000,
        disbursement_count: 6,
        evidence_count: 10,
      },
      {
        milestone_id: MILESTONE_2,
        title: "Bàn ghế và thiết bị học tập",
        target_amount: 40_000_000,
        sort_order: 2,
        disbursed_total: 35_000_000,
        disbursement_count: 4,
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
      title: "Móng và khung lớp học",
      description: null,
      target_amount: 60_000_000,
      unlock_note: null,
      sort_order: 1,
    },
    {
      id: MILESTONE_2,
      campaign_id: CAMPAIGN_ID,
      title: "Bàn ghế và thiết bị học tập",
      description: null,
      target_amount: 40_000_000,
      unlock_note: null,
      sort_order: 2,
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
      public_note: "Tài khoản cũ đạt hạn mức nhận giao dịch trong ngày.",
    },
  ]
}

function breakdownFixture(overrides: Partial<DisbursementBreakdown> = {}): DisbursementBreakdown {
  return {
    totalDisbursedVnd: 95_000_000,
    explainedVnd: 95_000_000,
    unexplainedVnd: 0,
    unexplainedCount: 0,
    returnedBankFeeVnd: 0,
    returnedBankFeeCount: 0,
    totalTransactionCount: 10,
    categories: [
      {
        key: "goods",
        category: "goods",
        label: "Mua hàng hóa, vật tư",
        amountVnd: 65_000_000,
        transactionCount: 6,
        sharePercent: 68,
        tone: "primary",
      },
      {
        key: "services",
        category: "services",
        label: "Thuê dịch vụ",
        amountVnd: 30_000_000,
        transactionCount: 4,
        sharePercent: 32,
        tone: "primary",
      },
    ],
    milestones: [
      {
        milestoneId: MILESTONE_1,
        title: "Móng và khung lớp học",
        targetAmountVnd: 60_000_000,
        sortOrder: 1,
        amountVnd: 60_000_000,
        transactionCount: 6,
        sharePercent: 63,
        targetPercent: 100,
      },
      {
        milestoneId: MILESTONE_2,
        title: "Bàn ghế và thiết bị học tập",
        targetAmountVnd: 40_000_000,
        sortOrder: 2,
        amountVnd: 35_000_000,
        transactionCount: 4,
        sharePercent: 37,
        targetPercent: 87,
      },
    ],
    unassignedMilestoneVnd: 0,
    unassignedMilestoneCount: 0,
    unassignedMilestoneSharePercent: 0,
    excludedNonVndCount: 0,
    scannedRowCount: 10,
    maxRows: 5000,
    isTruncated: false,
    ...overrides,
  }
}

function impactReportFixture(overrides: Partial<CampaignImpactReport> = {}): CampaignImpactReport {
  return {
    campaign_id: CAMPAIGN_ID,
    summary: "## Kết quả\n\nĐã bàn giao 2 phòng học mới cho 68 học sinh.",
    highlights: [
      { label: "Phòng học hoàn thiện", value: "2 phòng" },
      { label: "Học sinh thụ hưởng", value: "68 em" },
    ],
    published_at: "2026-12-03T10:00:00.000Z",
    created_at: "2026-12-03T09:00:00.000Z",
    updated_at: "2026-12-03T10:00:00.000Z",
    ...overrides,
  }
}

function baseInput(overrides: Partial<BuildCampaignDossierInput> = {}): BuildCampaignDossierInput {
  return {
    campaign: campaignFixture(),
    totals: totalsFixture(),
    organizer: organizerFixture(),
    transparency: transparencyFixture(),
    impactReport: impactReportFixture(),
    milestones: milestonesFixture(),
    accountChanges: accountChangesFixture(),
    breakdown: breakdownFixture(),
    origin: "https://give.vn/",
    now: new Date("2026-12-08T10:00:00.000Z"),
    ...overrides,
  }
}

describe("campaign-dossier status gating (DOS/Give#417)", () => {
  const nonPublicStatuses: CampaignStatus[] = [
    "draft",
    "in_review",
    "changes_requested",
    "approved",
    "suspended",
    "cancelled",
  ]

  it.each(nonPublicStatuses)("rejects non-public status '%s' and returns null", (status) => {
    expect(isDossierEligibleStatus(status)).toBe(false)
    expect(buildCampaignDossier(baseInput({ campaign: campaignFixture({ status }) }))).toBeNull()
  })

  it.each(["live", "settling"] as CampaignStatus[])("builds an interim dossier for active status '%s'", (status) => {
    expect(isDossierEligibleStatus(status)).toBe(true)
    expect(isClosingDossierStatus(status)).toBe(false)
    const dossier = buildCampaignDossier(baseInput({ campaign: campaignFixture({ status }) }))
    expect(dossier).not.toBeNull()
    expect(dossier!.caveats.isInterim).toBe(true)
    expect(dossier!.documentTitle).toContain("đang cập nhật")
  })

  it.each(["closed", "succeeded", "failed"] as CampaignStatus[])(
    "builds a closing dossier for terminal status '%s'",
    (status) => {
      expect(isDossierEligibleStatus(status)).toBe(true)
      expect(isClosingDossierStatus(status)).toBe(true)
      const dossier = buildCampaignDossier(baseInput({ campaign: campaignFixture({ status }) }))
      expect(dossier).not.toBeNull()
      expect(dossier!.caveats.isInterim).toBe(false)
      expect(dossier!.documentTitle).toContain("quyết toán")
    }
  )
})

describe("campaign-dossier VND math, caveats, and invariants", () => {
  it("preserves exact VND accounting identities with zero fabricated numbers", () => {
    const dossier = buildCampaignDossier(baseInput())!
    const { ledger } = dossier

    expect(ledger.asset).toBe("VND")
    expect(ledger.paidVnd).toBe(120_500_000)
    expect(ledger.otherInVnd).toBe(500_000)
    expect(ledger.donationsInVnd).toBe(120_000_000)
    expect(ledger.matchedIncomingVnd).toBe(105_000_000)
    expect(ledger.unmatchedIncomingVnd).toBe(15_000_000)
    expect(ledger.matchedIncomingVnd! + ledger.unmatchedIncomingVnd! + ledger.otherInVnd).toBe(ledger.paidVnd)

    expect(ledger.disbursedVnd).toBe(95_000_000)
    expect(ledger.explainedOutVnd + ledger.unexplainedOutVnd).toBe(ledger.disbursedVnd)
    expect(ledger.refundedVnd).toBe(1_500_000)
    expect(ledger.remainingVnd).toBe(24_000_000)
    expect(ledger.disbursedSharePercent).toBe(78)
    expect(ledger.ownTransferVnd).toBe(20_000_000)
    expect(ledger.evidenceCount).toBe(18)

    expect(dossier.links.reportPath).toBe("/chien-dich/xay-truong-ban-may/bao-cao")
    expect(dossier.links.reportUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(dossier.links.statementUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(dossier.links.csvExportPath).toBe("/chien-dich/xay-truong-ban-may/sao-ke/export")
    expect(dossier.disclaimer).toBe(CAMPAIGN_DOSSIER_DISCLAIMER)
    expect(dossier.disclaimer).toContain(DOSSIER_DECREE_REFERENCE)
    expect(dossier.disclaimer).toContain("không giữ tiền")
    expect(dossier.disclaimer).toContain("không phải đơn vị kiểm toán độc lập")
  })

  it("leaves matched/unmatched/evidence counts null when transparency summary is unavailable", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        transparency: null,
        totals: totalsFixture({ paid_amount: 0, other_in_amount: 0, disbursed_amount: 0, refunded_amount: 0 }),
        breakdown: null,
      })
    )!

    expect(dossier.ledger.matchedIncomingVnd).toBeNull()
    expect(dossier.ledger.unmatchedIncomingVnd).toBeNull()
    expect(dossier.ledger.unexplainedInboundCount).toBeNull()
    expect(dossier.ledger.evidenceCount).toBeNull()
    expect(dossier.ledger.disbursedSharePercent).toBeNull()
    expect(dossier.caveats.isBreakdownUnavailable).toBe(true)
    expect(dossier.milestoneSource).toBe("none")
    expect(dossier.unassignedMilestoneVnd).toBeNull()
  })

  it("emits null milestone disbursed/count/share (never fabricated 0 VND / 0%) when transparency and breakdown are both null despite disbursed_amount > 0", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        totals: totalsFixture({ disbursed_amount: 50_000_000 }),
        transparency: null,
        breakdown: null,
      })
    )!

    expect(dossier.milestoneSource).toBe("none")
    expect(dossier.milestones).toHaveLength(2)
    for (const row of dossier.milestones) {
      expect(row.disbursedVnd).toBeNull()
      expect(row.disbursementCount).toBeNull()
      expect(row.evidenceCount).toBeNull()
      expect(row.sharePercent).toBeNull()
      expect(row.targetPercent).toBeNull()
    }
    expect(dossier.unassignedMilestoneVnd).toBeNull()
  })

  it("defensively handles stringified bigints and nullable runtime fields without throwing", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        totals: totalsFixture({
          paid_amount: "25000000" as unknown as number,
          disbursed_amount: "10000000" as unknown as number,
          pledged_amount: "30000000" as unknown as number,
        }),
        organizer: organizerFixture({ display_name: null as unknown as string }),
        milestones: [
          {
            id: MILESTONE_1,
            campaign_id: CAMPAIGN_ID,
            title: null as unknown as string,
            description: null,
            target_amount: "15000000" as unknown as number,
            unlock_note: null,
            sort_order: null as unknown as number,
          },
        ],
        impactReport: impactReportFixture({
          summary: null as unknown as string,
          highlights: null as unknown as CampaignImpactReport["highlights"],
        }),
      })
    )!

    expect(dossier.organizer).toBeNull()
    expect(dossier.ledger.paidVnd).toBe(25_000_000)
    expect(dossier.ledger.disbursedVnd).toBe(10_000_000)
    expect(dossier.ledger.pledgedVnd).toBe(30_000_000)
    expect(dossier.milestones[0]?.title).toBe("Mốc mục tiêu")
    expect(dossier.milestones[0]?.targetAmountVnd).toBe(15_000_000)
    expect(dossier.milestones[0]?.sortOrder).toBe(0)
    expect(dossier.impactReport).toBeNull()
  })

  it("clamps malformed unexplained_out_amount so explained + unexplained === disbursed", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        totals: totalsFixture({
          disbursed_amount: 10_000_000,
          unexplained_out_amount: 15_000_000,
          unexplained_out_count: 2,
        }),
      })
    )!

    expect(dossier.ledger.unexplainedOutVnd).toBe(10_000_000)
    expect(dossier.ledger.explainedOutVnd).toBe(0)
    expect(dossier.ledger.explainedOutVnd + dossier.ledger.unexplainedOutVnd).toBe(dossier.ledger.disbursedVnd)
    expect(dossier.caveats.hasUnexplainedOut).toBe(true)
  })

  it("surfaces unexplained outbound & inbound caveats accurately", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        totals: totalsFixture({ unexplained_out_count: 3, unexplained_out_amount: 7_500_000 }),
        transparency: transparencyFixture({ unexplained_inbound_count: 2, unexplained_out_count: 3 }),
      })
    )!

    expect(dossier.caveats.hasUnexplainedOut).toBe(true)
    expect(dossier.caveats.hasUnexplainedInbound).toBe(true)
    expect(dossier.ledger.unexplainedOutCount).toBe(3)
    expect(dossier.ledger.unexplainedInboundCount).toBe(2)
    expect(dossier.ledger.unexplainedTotalCount).toBe(5)
  })

  it("switches milestones to full SQL rollups when breakdown is truncated and never fabricates unassigned count", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        totals: totalsFixture({ disbursed_amount: 100_000_000 }),
        transparency: transparencyFixture({
          milestone_rollups: [
            {
              milestone_id: MILESTONE_1,
              title: "Móng và khung lớp học",
              target_amount: 60_000_000,
              sort_order: 1,
              disbursed_total: 60_000_000,
              disbursement_count: 6,
              evidence_count: 10,
            },
            {
              milestone_id: MILESTONE_2,
              title: "Bàn ghế và thiết bị học tập",
              target_amount: 40_000_000,
              sort_order: 2,
              disbursed_total: 30_000_000,
              disbursement_count: 4,
              evidence_count: 8,
            },
          ],
        }),
        breakdown: breakdownFixture({
          totalDisbursedVnd: 50_000_000,
          isTruncated: true,
          scannedRowCount: 5000,
          maxRows: 5000,
          excludedNonVndCount: 2,
          milestones: [
            {
              milestoneId: MILESTONE_1,
              title: "Móng và khung lớp học",
              targetAmountVnd: 60_000_000,
              sortOrder: 1,
              amountVnd: 20_000_000,
              transactionCount: 2,
              sharePercent: 40,
              targetPercent: 33,
            },
          ],
        }),
      })
    )!

    expect(dossier.caveats.isBreakdownTruncated).toBe(true)
    expect(dossier.caveats.hasExcludedNonVnd).toBe(true)
    expect(dossier.caveats.excludedNonVndCount).toBe(2)
    expect(dossier.milestoneSource).toBe("rollup")
    expect(dossier.milestones[0]?.disbursedVnd).toBe(60_000_000)
    expect(dossier.milestones[1]?.disbursedVnd).toBe(30_000_000)
    expect(dossier.unassignedMilestoneVnd).toBe(10_000_000)
    expect(dossier.unassignedMilestoneCount).toBeNull()
    expect(dossier.unassignedMilestoneSharePercent).toBe(10)
  })

  it("withholds unpublished draft or blank impact reports and tracks updates after publish", () => {
    const draftDossier = buildCampaignDossier(
      baseInput({
        impactReport: impactReportFixture({
          published_at: null,
          summary: "Bản nháp nội bộ tuyệt mật chưa công bố.",
        }),
      })
    )!
    expect(draftDossier.impactReport).toBeNull()

    const blankDossier = buildCampaignDossier(
      baseInput({
        impactReport: impactReportFixture({
          published_at: "2026-12-03T10:00:00.000Z",
          summary: "   \n  ",
        }),
      })
    )!
    expect(blankDossier.impactReport).toBeNull()

    const updatedDossier = buildCampaignDossier(
      baseInput({
        impactReport: impactReportFixture({
          published_at: "2026-12-03T10:00:00.000Z",
          updated_at: "2026-12-05T10:00:00.000Z",
        }),
      })
    )!
    expect(updatedDossier.impactReport).not.toBeNull()
    expect(updatedDossier.impactReport!.updatedAfterPublish).toBe(true)
    expect(updatedDossier.impactReport!.updatedAtText).not.toBeNull()
  })

  it("handles back campaigns with refund owed and stopped payment requests", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        campaign: campaignFixture({ type: "back", status: "failed" }),
        totals: totalsFixture({
          type: "back",
          pledged_amount: 80_000_000,
          backers_count: 54,
          refund_owed_amount: 12_000_000,
          payments_stopped_at: "2026-12-02T00:00:00.000Z",
          payments_stopped_note: "Dự án không đạt mục tiêu.",
        }),
      })
    )!

    expect(dossier.ledger.raisedAmountVnd).toBe(80_000_000)
    expect(dossier.ledger.backersCount).toBe(54)
    expect(dossier.caveats.hasRefundOwed).toBe(true)
    expect(dossier.ledger.paymentsStoppedAtText).not.toBeNull()
    expect(dossier.ledger.paymentsStoppedNote).toBe("Dự án không đạt mục tiêu.")
  })

  it("URL-encodes slugs in campaignReportHref", () => {
    expect(campaignReportHref("xay-truong-ban-may")).toBe("/chien-dich/xay-truong-ban-may/bao-cao")
    expect(campaignReportHref("a/b?c=1")).toBe("/chien-dich/a%2Fb%3Fc%3D1/bao-cao")
  })

  it("maps corporate sponsor matching rounds cleanly while keeping all DossierLedger VND totals 100% untouched (DOS/Give#490)", () => {
    const baseline = buildCampaignDossier(baseInput())!
    const withMatches = buildCampaignDossier(
      baseInput({
        sponsorMatches: [
          {
            id: "sm-fulfilled",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Tập đoàn Mùa Xuân",
            sponsor_tagline: "Đợt 1",
            sponsor_website_url: "https://muaxuan.vn",
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 20_000_000,
            starts_at: "2026-10-05T00:00:00.000Z",
            ends_at: "2026-10-20T00:00:00.000Z",
            status: "fulfilled",
            eligible_community_vnd: 20_000_000,
            matched_commitment_vnd: 20_000_000,
            remaining_cap_vnd: 0,
            verified_amount_vnd: 18_000_000,
            eligible_at_fulfillment_vnd: 18_000_000,
            fulfilled_at: "2026-10-22T09:00:00.000Z",
            settlement_booked_at: "2026-10-21T08:00:00.000Z",
          },
          {
            id: "sm-open",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Ánh Dương",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 30_000_000,
            starts_at: "2026-11-01T00:00:00.000Z",
            ends_at: null,
            status: "closed_pending_transfer",
            eligible_community_vnd: 15_000_000,
            matched_commitment_vnd: 15_000_000,
            remaining_cap_vnd: 15_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
        ],
      })
    )!

    // Every single VND ledger figure must remain strictly identical.
    expect(withMatches.ledger).toEqual(baseline.ledger)
    expect(baseline.sponsorMatches).toEqual([])
    expect(withMatches.sponsorMatches).toHaveLength(2)
    expect(withMatches.sponsorMatches[0]).toMatchObject({
      id: "sm-fulfilled",
      sponsorName: "Tập đoàn Mùa Xuân",
      statusLabel: "Đã đối soát sao kê",
      statusTone: "brand",
      isFulfilled: true,
      isExhaustedActive: false,
      isUnreconciledFulfilled: false,
      matchCapVnd: 20_000_000,
      verifiedAmountVnd: 18_000_000,
      transferDateText: "21/10/2026",
    })
    expect(withMatches.sponsorMatches[1]).toMatchObject({
      id: "sm-open",
      sponsorName: "Công ty Ánh Dương",
      statusLabel: "Đã chốt đợt · chờ doanh nghiệp chuyển khoản",
      statusTone: "info",
      isFulfilled: false,
      isExhaustedActive: false,
      isUnreconciledFulfilled: false,
      matchCapVnd: 30_000_000,
      matchedCommitmentVnd: 15_000_000,
      transferDateText: null,
    })
  })

  it("classifies unreconciled fulfilled, exhausted active, open active, and reconciled fulfilled sponsor matches truthfully (DOS/Give#950)", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        sponsorMatches: [
          {
            id: "sm-unreconciled-fulfilled",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Chờ Đối Soát",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 40_000_000,
            starts_at: "2026-10-01T00:00:00.000Z",
            ends_at: "2026-10-20T00:00:00.000Z",
            status: "fulfilled",
            eligible_community_vnd: 35_000_000,
            matched_commitment_vnd: 35_000_000,
            remaining_cap_vnd: 5_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: "2026-10-22T09:00:00.000Z",
            settlement_booked_at: "2026-10-21T08:00:00.000Z",
          },
          {
            id: "sm-exhausted-active",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Tập đoàn Chạm Trần",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 50_000_000,
            starts_at: "2026-10-10T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 60_000_000,
            matched_commitment_vnd: 50_000_000,
            remaining_cap_vnd: 0,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-open-active",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Đang Mở",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 25_000_000,
            starts_at: "2026-11-01T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: 15_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-reconciled-zero",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Đối Soát 0 Đồng",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 10_000_000,
            starts_at: "2026-09-01T00:00:00.000Z",
            ends_at: "2026-09-15T00:00:00.000Z",
            status: "fulfilled",
            eligible_community_vnd: 0,
            matched_commitment_vnd: 0,
            remaining_cap_vnd: 10_000_000,
            verified_amount_vnd: 0,
            eligible_at_fulfillment_vnd: 0,
            fulfilled_at: "2026-09-16T08:00:00.000Z",
            settlement_booked_at: "2026-09-16T08:00:00.000Z",
          },
          {
            id: "sm-paused-stray-verified",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Tạm Dừng",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 20_000_000,
            starts_at: "2026-11-05T00:00:00.000Z",
            ends_at: null,
            status: "paused",
            eligible_community_vnd: 5_000_000,
            matched_commitment_vnd: 5_000_000,
            remaining_cap_vnd: 15_000_000,
            verified_amount_vnd: 5_000_000,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: "2026-11-06T08:00:00.000Z",
            settlement_booked_at: null,
          },
        ],
      })
    )!

    expect(dossier.sponsorMatches).toHaveLength(5)

    // Unreconciled fulfilled: NEVER treated as reconciled settled, transferDateText must be null
    expect(dossier.sponsorMatches[0]).toMatchObject({
      id: "sm-unreconciled-fulfilled",
      status: "fulfilled",
      statusLabel: "Chờ đối soát",
      statusTone: "warning",
      isFulfilled: false,
      isUnreconciledFulfilled: true,
      isExhaustedActive: false,
      matchedCommitmentVnd: 35_000_000,
      verifiedAmountVnd: null,
      transferDateText: null,
    })

    // Exhausted active: neutral badge, truthful exhausted-cap label
    expect(dossier.sponsorMatches[1]).toMatchObject({
      id: "sm-exhausted-active",
      status: "active",
      statusLabel: "Đã chạm trần đối ứng",
      statusTone: "neutral",
      isFulfilled: false,
      isUnreconciledFulfilled: false,
      isExhaustedActive: true,
      matchedCommitmentVnd: 50_000_000,
      remainingCapVnd: 0,
      verifiedAmountVnd: null,
      transferDateText: null,
    })

    // Open active: brand badge, active matching label preserved
    expect(dossier.sponsorMatches[2]).toMatchObject({
      id: "sm-open-active",
      status: "active",
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      isFulfilled: false,
      isUnreconciledFulfilled: false,
      isExhaustedActive: false,
      matchedCommitmentVnd: 10_000_000,
      remainingCapVnd: 15_000_000,
      verifiedAmountVnd: null,
      transferDateText: null,
    })

    // Explicitly reconciled 0 VND fulfilled remains reconciled settled
    expect(dossier.sponsorMatches[3]).toMatchObject({
      id: "sm-reconciled-zero",
      status: "fulfilled",
      statusLabel: "Đã đối soát sao kê",
      statusTone: "brand",
      isFulfilled: true,
      isUnreconciledFulfilled: false,
      isExhaustedActive: false,
      verifiedAmountVnd: 0,
      transferDateText: "16/09/2026",
    })

    // Non-fulfilled round with stray verified_amount_vnd is never treated as settled
    expect(dossier.sponsorMatches[4]).toMatchObject({
      id: "sm-paused-stray-verified",
      status: "paused",
      statusLabel: "Tạm dừng nhận đối ứng",
      statusTone: "warning",
      isFulfilled: false,
      isUnreconciledFulfilled: false,
      isExhaustedActive: false,
      verifiedAmountVnd: null,
      transferDateText: null,
    })
  })

  it("never marks active rounds with null/malformed remaining_cap_vnd as exhausted while preserving explicit 0 exhaustion (DOS/Give#955)", () => {
    const dossier = buildCampaignDossier(
      baseInput({
        sponsorMatches: [
          {
            id: "sm-active-null-rem",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Null Remaining",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 50_000_000,
            starts_at: "2026-11-01T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 15_000_000,
            matched_commitment_vnd: 15_000_000,
            remaining_cap_vnd: null as unknown as number,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-nan-at-cap",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty NaN At Cap",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 20_000_000,
            starts_at: "2026-11-02T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 20_000_000,
            matched_commitment_vnd: 20_000_000,
            remaining_cap_vnd: Number.NaN,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-malformed-str",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Chuỗi Lỗi",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 30_000_000,
            starts_at: "2026-11-03T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 5_000_000,
            matched_commitment_vnd: 5_000_000,
            remaining_cap_vnd: "not-a-number" as unknown as number,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-negative-rem",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Âm",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 25_000_000,
            starts_at: "2026-11-04T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: -500_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-string-zero",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Chạm Trần Chuỗi 0",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 40_000_000,
            starts_at: "2026-11-05T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 45_000_000,
            matched_commitment_vnd: 40_000_000,
            remaining_cap_vnd: "0" as unknown as number,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-over-cap-rem",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Clamp Remaining",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 15_000_000,
            starts_at: "2026-11-06T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 0,
            matched_commitment_vnd: 0,
            remaining_cap_vnd: 99_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
          {
            id: "sm-active-unknown-flag",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Parsed Unknown Cap",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 35_000_000,
            starts_at: "2026-11-07T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: 0,
            remaining_cap_known: false,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
        ],
      })
    )!

    // Null remaining_cap_vnd -> falls back to matchCapVnd - matchedCommitmentVnd, NOT exhausted
    expect(dossier.sponsorMatches[0]).toMatchObject({
      id: "sm-active-null-rem",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 35_000_000,
    })

    // NaN remaining_cap_vnd -> even when fallback remainingCapVnd === 0, NEVER falsely exhausted
    expect(dossier.sponsorMatches[1]).toMatchObject({
      id: "sm-active-nan-at-cap",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 0,
    })

    // Malformed string remaining_cap_vnd -> falls back to matchCapVnd - matchedCommitmentVnd, NOT exhausted
    expect(dossier.sponsorMatches[2]).toMatchObject({
      id: "sm-active-malformed-str",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 25_000_000,
    })

    // Negative remaining_cap_vnd -> rejected as malformed by safeNullableNonNegativeInt, NOT exhausted
    expect(dossier.sponsorMatches[3]).toMatchObject({
      id: "sm-active-negative-rem",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 15_000_000,
    })

    // Explicit stringified "0" remaining_cap_vnd -> legitimately exhausted active round
    expect(dossier.sponsorMatches[4]).toMatchObject({
      id: "sm-active-string-zero",
      isExhaustedActive: true,
      statusLabel: "Đã chạm trần đối ứng",
      statusTone: "neutral",
      remainingCapVnd: 0,
    })

    // Valid remaining_cap_vnd above match_cap_vnd -> clamped to matchCapVnd, NOT exhausted
    expect(dossier.sponsorMatches[5]).toMatchObject({
      id: "sm-active-over-cap-rem",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 15_000_000,
    })

    // Fail-closed parsed row (`remaining_cap_vnd: 0, remaining_cap_known: false`) -> NOT exhausted, fallback remainingCapVnd computed
    expect(dossier.sponsorMatches[6]).toMatchObject({
      id: "sm-active-unknown-flag",
      isExhaustedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
      remainingCapVnd: 25_000_000,
    })
  })

  it("enforces sponsor match starts_at/ends_at windows in Decree 93 dossier using fixed clock (DOS/Give#1410)", () => {
    const endsAt = "2026-01-31T23:59:59.000Z"
    const endsAtMs = Date.parse(endsAt)
    const dossier = buildCampaignDossier(
      baseInput({
        now: new Date(endsAtMs + 1),
        sponsorMatches: [
          {
            id: "sm-ended",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Hết Hạn",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 50_000_000,
            starts_at: "2026-01-01T00:00:00.000Z",
            ends_at: endsAt,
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
            id: "sm-not-started",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Sắp Mở",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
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
          {
            id: "sm-bad-date",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Lỗi Ngày",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 20_000_000,
            starts_at: "not-a-date",
            ends_at: "bad-date",
            status: "active",
            eligible_community_vnd: 0,
            matched_commitment_vnd: 0,
            remaining_cap_vnd: 20_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
        ],
      })
    )!

    expect(dossier.sponsorMatches[0]).toMatchObject({
      id: "sm-ended",
      isEndedActive: true,
      isNotStartedActive: false,
      statusLabel: "Đã hết thời gian đối ứng",
      statusTone: "neutral",
    })
    expect(isAccruingOpenSponsorMatch(dossier.sponsorMatches[0])).toBe(false)

    expect(dossier.sponsorMatches[1]).toMatchObject({
      id: "sm-not-started",
      isEndedActive: false,
      isNotStartedActive: true,
      statusLabel: "Sắp mở đối ứng",
      statusTone: "info",
    })
    expect(isAccruingOpenSponsorMatch(dossier.sponsorMatches[1])).toBe(false)

    expect(dossier.sponsorMatches[2]).toMatchObject({
      id: "sm-bad-date",
      isEndedActive: true,
      statusLabel: "Đã hết thời gian đối ứng",
      statusTone: "neutral",
      startsAtText: "—",
      endsAtText: null,
    })
    expect(isAccruingOpenSponsorMatch(dossier.sponsorMatches[2])).toBe(false)

    // Exact ends_at stays open (matching SQL <= p_ends_at)
    const exactEndDossier = buildCampaignDossier(
      baseInput({
        now: new Date(endsAtMs),
        sponsorMatches: [
          {
            id: "sm-exact-end",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Công ty Đúng Mốc",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 50_000_000,
            starts_at: "2026-01-01T00:00:00.000Z",
            ends_at: endsAt,
            status: "active",
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: 40_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
        ],
      })
    )!
    expect(exactEndDossier.sponsorMatches[0]).toMatchObject({
      id: "sm-exact-end",
      isEndedActive: false,
      statusLabel: "Đang tài trợ đối ứng 1:1",
      statusTone: "brand",
    })
    expect(isAccruingOpenSponsorMatch(exactEndDossier.sponsorMatches[0])).toBe(true)
  })
})
