import { describe, expect, it } from "vitest"

import { buildOrganizerDossier } from "@/lib/organizer-dossier"
import {
  buildCampaignStatementLedgerJson,
  buildOrganizerDossierJson,
  campaignStatementLedgerJsonHref,
  organizerDossierJsonHref,
  PUBLIC_JSON_SCHEMA_VERSION,
} from "@/lib/public-json-exports"
import type { MoneyTotals, StatementPair, StatementRow } from "@/lib/statement"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const SLUG = "xay-truong-ban-may"

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 2_500_000,
    disbursable_amount: 2_500_000,
    disbursed_amount: 700_000,
    refunded_amount: 100_000,
    unexplained_out_amount: 200_000,
    unexplained_out_count: 1,
    supporters_count: 5,
    other_in_amount: 500_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function makeRow(overrides: Partial<StatementRow> = {}): StatementRow {
  return {
    id: "tx-1",
    direction: "in",
    asset: "VND",
    amount: 500_000,
    booked_at: "2026-12-01T02:30:00.000Z",
    booked_date_only: false,
    after_close: false,
    matched: true,
    counterparty_account_masked: "****1234",
    explained: null,
    purpose: null,
    category: null,
    recipient: null,
    is_refund: null,
    explained_at: null,
    donor_name: "Cô Ba",
    donor_anonymous: false,
    in_explanation: null,
    in_explained_at: null,
    own_transfer_id: null,
    own_transfer_at: null,
    own_transfer_label: null,
    return_of: null,
    returned_by: null,
    returned_at: null,
    return_bank_fee: null,
    milestone_id: null,
    ...overrides,
  }
}

function makeDossier(overrides: Partial<Parameters<typeof buildOrganizerDossier>[0]> = {}) {
  return buildOrganizerDossier({
    profile: {
      handle: "quy-ban-may",
      display_name: "Quỹ Bản Mây",
      avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
      kind: "organization",
      verification_status: "verified",
      bio: "Xây trường vùng cao.",
      created_at: "2026-10-01T00:00:00.000Z",
    },
    campaigns: [
      {
        id: "c-live",
        slug: "xay-truong-ban-may",
        type: "give",
        title: "Xây trường Bản Mây",
        goal_amount: 100_000_000,
        ends_at: "2026-12-31T00:00:00.000Z",
        status: "live",
        created_at: "2026-11-01T00:00:00.000Z",
      },
      {
        id: "c-usd",
        slug: "quy-usd",
        type: "give",
        title: "Quỹ USD",
        goal_amount: 10_000,
        ends_at: null,
        status: "closed",
        created_at: "2026-10-15T00:00:00.000Z",
      },
      {
        id: "c-prelaunch",
        slug: "sap-ra-mat",
        type: "give",
        title: "Prelaunch hidden",
        goal_amount: 50_000_000,
        ends_at: null,
        status: "approved",
        created_at: "2026-12-01T00:00:00.000Z",
      },
    ],
    totalsByCampaignId: new Map<string, MoneyTotals>([
      [
        "c-live",
        makeTotals({
          campaign_id: "c-live",
          paid_amount: 55_000_000,
          other_in_amount: 5_000_000,
          disbursed_amount: 20_000_000,
          unexplained_out_amount: 1,
          unexplained_out_count: 1,
          refunded_amount: 0,
          supporters_count: 30,
        }),
      ],
      [
        "c-usd",
        makeTotals({
          campaign_id: "c-usd",
          asset: "USD",
          goal_amount: 10_000,
          paid_amount: 2_000,
          other_in_amount: 0,
          disbursed_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          refunded_amount: 0,
          supporters_count: 4,
        }),
      ],
    ]),
    publishedImpactReportIds: new Set(["c-usd"]),
    statementFreshnessByCampaignId: new Map([["c-live", "2026-12-08T09:00:00.000Z"]]),
    followerCount: 42,
    now: new Date("2026-12-31T08:00:00.000Z"),
    ...overrides,
  })
}

describe("public-json-exports", () => {
  it("builds stable hrefs matching campaign statement and organizer dossier JSON endpoints", () => {
    expect(campaignStatementLedgerJsonHref(SLUG)).toBe(`/chien-dich/${SLUG}/sao-ke/ledger.json`)
    expect(
      campaignStatementLedgerJsonHref(SLUG, "out", {
        category: "goods",
        from: "2026-12-01",
        to: "2026-12-31",
        milestone: null,
        q: "sach",
      })
    ).toBe(`/chien-dich/${SLUG}/sao-ke/ledger.json?filter=out&category=goods&from=2026-12-01&to=2026-12-31&q=sach`)
    expect(organizerDossierJsonHref("quy-ban-may")).toBe("/u/quy-ban-may/dossier.json")
  })

  it("serializes campaign statement ledger JSON with schema 1.0, BigInt VND totals, <=99% cap, zero PII, zero bank numbers, zero memos, and zero evidence URLs", () => {
    const returnPair = new Map<string, StatementPair>([
      [
        "tx-returned-in",
        {
          id: "tx-returned-out",
          direction: "out",
          is_refund: false,
          amount: 100_000,
          booked_at: "2026-12-02T01:00:00.000Z",
        },
      ],
    ])

    const rows: StatementRow[] = [
      makeRow({
        id: "tx-in",
        donor_name: "Cô Ba",
        donor_anonymous: false,
        counterparty_account_masked: "****9999",
      }),
      makeRow({
        id: "tx-anon",
        donor_name: "SECRET_ANON_NAME",
        donor_anonymous: true,
        counterparty_account_masked: "****8888",
      }),
      makeRow({
        id: "tx-out-explained",
        direction: "out",
        amount: 500_000,
        matched: false,
        explained: true,
        category: "goods",
        recipient: "Nhà sách A",
        purpose: "Mua vở cho học sinh",
        counterparty_account_masked: "****1234",
        explained_at: "2026-12-03T04:00:00.000Z",
        milestone_id: "11111111-1111-4111-8111-111111111111",
        donor_name: null,
        donor_anonymous: null,
      }),
      makeRow({
        id: "tx-out-unexplained",
        direction: "out",
        amount: 200_000,
        matched: false,
        explained: false,
        counterparty_account_masked: "****5678",
        donor_name: null,
        donor_anonymous: null,
      }),
      makeRow({
        id: "tx-returned-in",
        direction: "in",
        amount: 95_000,
        matched: false,
        return_of: "tx-returned-out",
        returned_at: "2026-12-04T04:00:00.000Z",
        return_bank_fee: 5_000,
        donor_name: null,
        donor_anonymous: null,
      }),
      makeRow({
        id: "tx-usd",
        direction: "in",
        asset: "usd",
        amount: 100,
        matched: false,
        return_of: "tx-usd-out",
        donor_name: "Overseas Donor",
        donor_anonymous: false,
      }),
      makeRow({
        id: "tx-out-returned",
        direction: "out",
        amount: 100_000,
        matched: false,
        explained: true,
        category: "goods",
        recipient: "Nhà sách B",
        purpose: "Mua bàn ghế",
        returned_by: "tx-returned-in",
        returned_at: "2026-12-04T04:00:00.000Z",
        donor_name: null,
        donor_anonymous: null,
      }),
      // Duplicate row ID must be deduplicated defensively.
      makeRow({
        id: "tx-in",
        donor_name: "DUPLICATE_ROW",
      }),
    ]

    const extraPoison = {
      ...rows[0],
      description: "RAW_TRANSFER_MEMO_123456789",
      reference_code: "GV999999",
      counterparty_name: "NGUYEN VAN SECRET",
      storage_path: "/media/public/evidence/secret.webp",
      evidence_url: "https://cdn.example/evidence.webp",
    } as unknown as StatementRow

    const payload = buildCampaignStatementLedgerJson({
      campaign: {
        slug: SLUG,
        title: "Xây trường Bản Mây",
        type: "give",
        status: "live",
      },
      totals: makeTotals({
        paid_amount: 2_500_000,
        other_in_amount: 500_000,
        disbursed_amount: 20_000_000,
        unexplained_out_amount: 1,
        unexplained_out_count: 1,
        refunded_amount: 100_000,
      }),
      rows: [extraPoison, ...rows.slice(1)],
      pairs: returnPair,
      filter: "all",
      filters: { q: "GV999999", category: null, milestone: null, from: null, to: null },
      limit: 5_000,
      truncated: true,
      generatedAt: "2026-12-31T08:00:00.000Z",
    })

    expect(payload.schema_version).toBe(PUBLIC_JSON_SCHEMA_VERSION)
    expect(payload.currency).toBe("VND")
    expect(payload.source).toBe("give.public_statement")
    expect(payload.methodology.zero_custody).toBe(true)
    expect(payload.methodology.pii_included).toBe(false)
    expect(payload.truncated).toBe(true)
    expect(payload.limit).toBe(5_000)
    expect(payload.row_count).toBe(7)
    expect(payload.filters.q_applied).toBe(true)

    // BigInt exact totals & <= 99% cap when unexplained_out_count > 0.
    expect(payload.totals).toMatchObject({
      asset: "VND",
      paid_vnd: "2500000",
      other_in_vnd: "500000",
      verified_inflow_vnd: "2000000",
      disbursed_vnd: "20000000",
      explained_out_vnd: "19999999",
      unexplained_out_vnd: "1",
      unexplained_out_count: 1,
      disbursements_explained_percent: 99,
      refunded_vnd: "100000",
      remaining_vnd: "0",
      is_reconciled: false,
    })

    // Strict zero-PII / zero bank numbers / zero raw transfer memo / zero evidence URL checks.
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toContain("SECRET_ANON_NAME")
    expect(serialized).not.toContain("RAW_TRANSFER_MEMO_123456789")
    expect(serialized).not.toContain("GV999999")
    expect(serialized).not.toContain("NGUYEN VAN SECRET")
    expect(serialized).not.toContain("evidence.webp")
    expect(serialized).not.toContain("****1234")
    expect(serialized).not.toContain("****5678")
    expect(serialized).not.toContain("****8888")
    expect(serialized).not.toContain("****9999")
    expect(serialized).not.toContain("counterparty_account_masked")
    expect(serialized).not.toContain("DUPLICATE_ROW")

    // Anonymous row displays "Ẩn danh"; returned row carries fee; non-VND row emits amount_vnd: null and no ₫;
    // returned explained payout uses ASCII hyphen instead of em dash.
    expect(payload.rows[1].counterparty).toBe("Ẩn danh")
    expect(payload.rows[4]).toMatchObject({
      id: "tx-returned-in",
      is_returned: true,
      return_bank_fee_vnd: "5000",
      counterparty: "Ngân hàng trả lại khoản chi",
    })
    expect(payload.rows[5]).toMatchObject({
      id: "tx-usd",
      asset: "USD",
      amount_vnd: null,
    })
    expect(payload.rows[5].details).not.toContain("₫")
    expect(payload.rows[6].details).toContain("Mua bàn ghế - ")
    expect(payload.rows[6].details).not.toContain("—")
  })

  it("preserves BigInt precision above Number.MAX_SAFE_INTEGER and emits null VND totals for non-VND campaigns", () => {
    const bigPayload = buildCampaignStatementLedgerJson({
      campaign: { slug: SLUG, title: "Big", type: "give", status: "live" },
      totals: {
        ...makeTotals({}),
        paid_amount: "9007199254740993" as unknown as number,
        other_in_amount: "1" as unknown as number,
        disbursed_amount: "1000000000000000" as unknown as number,
        unexplained_out_amount: "0" as unknown as number,
        unexplained_out_count: 0,
        refunded_amount: "0" as unknown as number,
      },
      rows: [
        makeRow({
          id: "tx-big",
          amount: "9007199254740993" as unknown as number,
        }),
      ],
    })
    expect(bigPayload.totals.paid_vnd).toBe("9007199254740993")
    expect(bigPayload.totals.verified_inflow_vnd).toBe("9007199254740992")
    expect(bigPayload.totals.remaining_vnd).toBe("8007199254740993")
    expect(bigPayload.totals.disbursements_explained_percent).toBe(100)
    expect(bigPayload.rows[0].amount_vnd).toBe("9007199254740993")

    const usdPayload = buildCampaignStatementLedgerJson({
      campaign: { slug: SLUG, title: "USD", type: "give", status: "live" },
      totals: makeTotals({ asset: "USD" }),
      rows: [],
    })
    expect(usdPayload.campaign.is_non_vnd_campaign).toBe(true)
    expect(usdPayload.totals.paid_vnd).toBeNull()
    expect(usdPayload.totals.verified_inflow_vnd).toBeNull()
    expect(usdPayload.totals.disbursements_explained_percent).toBeNull()
  })

  it("masks phone, ID, bank account, email, pre-masked tokens, and obfuscated PII in outgoing recipient/purpose while preserving safe text and VND amounts", () => {
    const payload = buildCampaignStatementLedgerJson({
      campaign: { slug: SLUG, title: "Safe outgoing", type: "give", status: "live" },
      totals: makeTotals(),
      rows: [
        makeRow({
          id: "tx-out-pii",
          direction: "out",
          amount: 500_000,
          matched: false,
          explained: true,
          category: "goods",
          recipient: "Nhà sách A 0912345678 a@b.vn c@d.vn",
          purpose: "Chuyển 150.000.000 đ STK 19034567890123 CCCD 001203045678 TK ****9999",
          donor_name: null,
          donor_anonymous: null,
        }),
        makeRow({
          id: "tx-out-obfuscated",
          direction: "out",
          amount: 200_000,
          matched: false,
          explained: true,
          category: "goods",
          recipient: "Cửa hàng 0912🌱345678",
          purpose: "Liên hệ 0012 0304 5678",
          returned_by: "tx-ret-in",
          returned_at: "2026-12-04T04:00:00.000Z",
          donor_name: null,
          donor_anonymous: null,
        }),
        makeRow({
          id: "tx-out-clean-vnd",
          direction: "out",
          amount: 150_000_000,
          matched: false,
          explained: true,
          category: "goods",
          recipient: "Công ty xây dựng ABC",
          purpose: "Thanh toán 150000000 đ đợt 1",
          donor_name: null,
          donor_anonymous: null,
        }),
      ],
    })

    expect(payload.methodology.public_display_note).toContain("organizer-entered")
    expect(payload.methodology.public_display_note).toContain("pattern-masked")
    expect(payload.methodology.public_display_note).toContain("may still contain recipient names")

    const row1 = payload.rows[0]
    expect(row1.counterparty).toBe("Nhà sách A [đã ẩn] [đã ẩn] [đã ẩn]")
    expect(row1.details).toBe("Chuyển 150.000.000 đ STK [đã ẩn] CCCD [đã ẩn] TK [đã ẩn]")

    const row2 = payload.rows[1]
    expect(row2.counterparty).toBe("[đã ẩn]")
    expect(row2.details.startsWith("[đã ẩn] - ")).toBe(true)

    const row3 = payload.rows[2]
    expect(row3.counterparty).toBe("Công ty xây dựng ABC")
    expect(row3.details).toBe("Thanh toán 150000000 đ đợt 1")

    const serialized = JSON.stringify(payload)
    for (const leaked of [
      "0912345678",
      "a@b.vn",
      "c@d.vn",
      "19034567890123",
      "001203045678",
      "****9999",
      "0123",
      "5678",
    ]) {
      expect(serialized).not.toContain(leaked)
    }
  })

  it("rejects non-public campaign status and non-navigable organizer handle defensively", () => {
    expect(() =>
      buildCampaignStatementLedgerJson({
        campaign: { slug: SLUG, title: "Draft", type: "give", status: "draft" },
        totals: makeTotals(),
        rows: [],
      })
    ).toThrow(/non-public campaign status/i)

    const badDossier = makeDossier()
    badDossier.organizer.handle = "admin"
    expect(() => buildOrganizerDossierJson(badDossier)).toThrow(/non-navigable organizer handle/i)
  })

  it("serializes organizer dossier JSON with zero PII, excluded non-VND count, missing-totals flag, and <=99% cap", () => {
    const dossier = makeDossier()
    const payload = buildOrganizerDossierJson(dossier)

    expect(payload.schema_version).toBe(PUBLIC_JSON_SCHEMA_VERSION)
    expect(payload.currency).toBe("VND")
    expect(payload.source).toBe("give.public_campaigns")
    expect(payload.methodology.zero_custody).toBe(true)
    expect(payload.methodology.pii_included).toBe(false)
    expect(payload.truncated).toBe(false)
    expect(payload.excluded_non_vnd_campaign_count).toBe(1)
    expect(payload.missing_totals_campaign_count).toBe(0)
    expect(payload.latest_statement_at).toBe("2026-12-08T09:00:00.000Z")

    expect(payload.organizer).toMatchObject({
      handle: "quy-ban-may",
      display_name: "Quỹ Bản Mây",
      kind: "organization",
      verification_status: "verified",
      is_verified: true,
      follower_count: 42,
      profile_path: "/u/quy-ban-may",
      report_path: "/u/quy-ban-may/report",
      ledger_csv_path: "/u/quy-ban-may/ledger.csv",
      dossier_json_path: "/u/quy-ban-may/dossier.json",
    })
    expect("avatar_url" in payload.organizer).toBe(false)

    // Exact BigInt totals + <=99% cap (1 VND unexplained out of 20M VND).
    expect(payload.summary).toMatchObject({
      public_campaign_count: 2,
      live_campaign_count: 1,
      completed_campaign_count: 1,
      give_campaign_count: 2,
      back_campaign_count: 0,
      published_impact_report_count: 1,
      total_paid_vnd: "55000000",
      total_other_in_vnd: "5000000",
      total_verified_inflow_vnd: "50000000",
      total_disbursed_vnd: "20000000",
      total_explained_out_vnd: "19999999",
      total_unexplained_out_vnd: "1",
      total_unexplained_out_count: 1,
      campaigns_with_unexplained_out_count: 1,
      disbursements_explained_percent: 99,
      total_refunded_vnd: "0",
      total_remaining_vnd: "35000000",
      total_contributors_count: 34,
      excluded_non_vnd_campaign_count: 1,
      missing_totals_campaign_count: 0,
    })

    // Non-VND row emits null *_vnd fields; prelaunch campaign excluded.
    expect(payload.campaigns).toHaveLength(2)
    expect(payload.campaigns[0]).toMatchObject({
      slug: "xay-truong-ban-may",
      is_vnd: true,
      disbursements_explained_percent: 99,
      statement_ledger_json_path: "/chien-dich/xay-truong-ban-may/sao-ke/ledger.json",
    })
    expect(payload.campaigns[1]).toMatchObject({
      slug: "quy-usd",
      asset: "USD",
      is_vnd: false,
      paid_vnd: null,
      verified_inflow_vnd: null,
      disbursed_vnd: null,
      remaining_vnd: null,
    })
    expect(JSON.stringify(payload)).not.toContain("Prelaunch hidden")
    expect(JSON.stringify(payload)).not.toContain("sap-ra-mat")
  })

  it("fails closed to null (never silent '0') on unsafe JS numbers > Number.MAX_SAFE_INTEGER and clamps non-VND explained percent (DOS/Give#1625)", () => {
    const unsafeNum = Number.MAX_SAFE_INTEGER + 10
    const unsafePayload = buildCampaignStatementLedgerJson({
      campaign: { slug: SLUG, title: "Unsafe", type: "give", status: "live" },
      totals: makeTotals({
        goal_amount: unsafeNum,
        paid_amount: unsafeNum,
        other_in_amount: 0,
        disbursed_amount: 100_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
        refunded_amount: 0,
        refund_owed_amount: unsafeNum,
        own_transfer_amount: unsafeNum,
      }),
      rows: [
        makeRow({
          id: "tx-unsafe",
          amount: unsafeNum,
        }),
      ],
    })
    expect(unsafePayload.totals.goal_vnd).toBeNull()
    expect(unsafePayload.totals.paid_vnd).toBeNull()
    expect(unsafePayload.totals.verified_inflow_vnd).toBeNull()
    expect(unsafePayload.totals.disbursed_vnd).toBeNull()
    expect(unsafePayload.totals.explained_out_vnd).toBeNull()
    expect(unsafePayload.totals.refund_owed_vnd).toBeNull()
    expect(unsafePayload.totals.own_transfer_vnd).toBeNull()
    expect(unsafePayload.totals.disbursements_explained_percent).toBeNull()
    expect(unsafePayload.totals.is_reconciled).toBe(false)
    expect(unsafePayload.rows[0].amount_vnd).toBeNull()

    const dossier = makeDossier()
    const usdEntry = dossier.campaigns.find((c) => c.asset === "USD")!
    usdEntry.unexplainedOutCount = 2
    usdEntry.disbursementsExplainedPercent = 100
    const clampedDossierPayload = buildOrganizerDossierJson(dossier)
    const clampedUsd = clampedDossierPayload.campaigns.find((c) => c.asset === "USD")!
    expect(clampedUsd.disbursements_explained_percent).toBe(99)

    usdEntry.disbursementsExplainedPercent = 140
    usdEntry.unexplainedOutCount = 0
    expect(
      buildOrganizerDossierJson(dossier).campaigns.find((c) => c.asset === "USD")!.disbursements_explained_percent
    ).toBe(100)
  })

  it("fails closed to null (never silent '0') in buildOrganizerDossierJson on unsafe JS numbers > Number.MAX_SAFE_INTEGER (DOS/Give#1635)", () => {
    const unsafeNum = Number.MAX_SAFE_INTEGER + 10
    const dossier = makeDossier()
    const liveEntry = dossier.campaigns.find((c) => c.id === "c-live")!
    liveEntry.goalVnd = unsafeNum
    liveEntry.pledgedVnd = unsafeNum
    liveEntry.paidVnd = unsafeNum
    liveEntry.refundOwedVnd = unsafeNum

    const payload = buildOrganizerDossierJson(dossier)
    const liveCampaign = payload.campaigns.find((c) => c.id === "c-live")!
    expect(liveCampaign).toMatchObject({
      goal_vnd: null,
      pledged_vnd: null,
      paid_vnd: null,
      other_in_vnd: null,
      verified_inflow_vnd: null,
      disbursed_vnd: null,
      explained_out_vnd: null,
      unexplained_out_vnd: null,
      disbursements_explained_percent: null,
      refunded_vnd: null,
      refund_owed_vnd: null,
      remaining_vnd: null,
    })
    expect(payload.summary).toMatchObject({
      total_paid_vnd: null,
      total_other_in_vnd: null,
      total_verified_inflow_vnd: null,
      total_disbursed_vnd: null,
      total_explained_out_vnd: null,
      total_unexplained_out_vnd: null,
      disbursements_explained_percent: null,
      total_refunded_vnd: null,
      total_refund_owed_vnd: null,
      total_remaining_vnd: null,
      total_unexplained_out_count: 1,
      campaigns_with_unexplained_out_count: 1,
    })
    expect(payload.caveats.has_unexplained_out).toBe(true)

    // Unsafe refundOwedVnd alone only nulls refund_owed fields, preserving safe core ledger totals, and fails caveat closed
    const refundOnlyDossier = makeDossier()
    const refundLive = refundOnlyDossier.campaigns.find((c) => c.id === "c-live")!
    refundLive.refundOwedVnd = unsafeNum
    const refundPayload = buildOrganizerDossierJson(refundOnlyDossier)
    expect(refundPayload.campaigns.find((c) => c.id === "c-live")!.refund_owed_vnd).toBeNull()
    expect(refundPayload.summary.total_refund_owed_vnd).toBeNull()
    expect(refundPayload.summary.total_paid_vnd).toBe("55000000")
    expect(refundPayload.summary.disbursements_explained_percent).toBe(99)
    expect(refundPayload.caveats.has_refund_owed).toBe(true)

    // Unsafe unexplainedOutVnd with unexplainedOutCount=0 still fails caveats.has_unexplained_out closed
    const unexplainedOnlyDossier = makeDossier()
    const unexplainedLive = unexplainedOnlyDossier.campaigns.find((c) => c.id === "c-live")!
    unexplainedLive.unexplainedOutCount = 0
    unexplainedLive.unexplainedOutVnd = unsafeNum
    const unexplainedPayload = buildOrganizerDossierJson(unexplainedOnlyDossier)
    expect(unexplainedPayload.summary.total_unexplained_out_vnd).toBeNull()
    expect(unexplainedPayload.summary.campaigns_with_unexplained_out_count).toBe(1)
    expect(unexplainedPayload.caveats.has_unexplained_out).toBe(true)

    // Unsafe paidVnd with valid positive unexplainedOutVnd and unexplainedOutCount=0 still preserves caveat & count
    const mixedUnsafeDossier = makeDossier()
    const mixedLive = mixedUnsafeDossier.campaigns.find((c) => c.id === "c-live")!
    mixedLive.paidVnd = unsafeNum
    mixedLive.unexplainedOutCount = 0
    mixedLive.unexplainedOutVnd = 500_000
    const mixedPayload = buildOrganizerDossierJson(mixedUnsafeDossier)
    expect(mixedPayload.summary.total_paid_vnd).toBeNull()
    expect(mixedPayload.summary.total_unexplained_out_vnd).toBeNull()
    expect(mixedPayload.summary.campaigns_with_unexplained_out_count).toBe(1)
    expect(mixedPayload.caveats.has_unexplained_out).toBe(true)
  })
})
