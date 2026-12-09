import { describe, expect, it } from "vitest"

import {
  ADMIN_EVIDENCE_CAMPAIGN_COLUMNS,
  ADMIN_EVIDENCE_CSV_HEADERS,
  ADMIN_EVIDENCE_MODERATION_COLUMNS,
  ADMIN_EVIDENCE_PUBLIC_COLUMNS,
  ADMIN_EVIDENCE_REPORT_COLUMNS,
  ADMIN_EVIDENCE_ROW_COLUMNS,
  ADMIN_EVIDENCE_SCAN_LIMIT,
  ADMIN_EVIDENCE_TRANSACTION_COLUMNS,
  adminEvidenceExportFilename,
  adminEvidenceExportHref,
  adminEvidenceHref,
  buildAdminEvidenceCsv,
  computeAdminEvidenceWorkbench,
  countActiveAdminEvidenceFilters,
  fetchAdminEvidenceWorkbench,
  filterAdminEvidenceItems,
  hasActiveAdminEvidenceFilters,
  isEvidenceModeratorStrict,
  paginateAdminEvidenceItems,
  parseAdminEvidenceFilters,
  safeEvidencePreviewUrl,
  type AdminEvidenceItem,
  type EvidenceCampaignRow,
  type EvidenceModerationRow,
  type EvidenceTransactionRow,
  type OpenEvidenceReportRow,
  type PublicEvidenceRow,
} from "./admin-evidence-workbench"
import type { Db } from "./campaigns"
import { MODERATION_ROLES } from "./evidence-moderation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_1 = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_2 = "22222222-2222-4222-8222-222222222222"
const TX_1 = "33333333-3333-4333-8333-333333333333"
const TX_2 = "44444444-4444-4444-8444-444444444444"
const TX_3 = "55555555-5555-4555-8555-555555555555"
const EV_1 = "66666666-6666-4666-8666-666666666666"
const EV_2 = "77777777-7777-4777-8777-777777777777"
const EV_3 = "88888888-8888-4888-8888-888888888888"
const OBJ_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const OBJ_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const OBJ_3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

function validStoragePath(campaignId: string, txId: string, objId: string): string {
  return `disbursements/${campaignId}/${txId}/${objId}.webp`
}

describe("parseAdminEvidenceFilters & URL helpers", () => {
  it("allowlists valid kind, status, campaign UUID, and positive page; rejects invalid values", () => {
    expect(parseAdminEvidenceFilters({})).toEqual({
      kind: "all",
      status: "all",
      campaign: null,
      page: 1,
    })

    expect(
      parseAdminEvidenceFilters({
        kind: "invoice",
        status: "reported",
        campaign: CAMPAIGN_1.toUpperCase(),
        page: "3",
      })
    ).toEqual({
      kind: "invoice",
      status: "reported",
      campaign: CAMPAIGN_1,
      page: 3,
    })

    expect(
      parseAdminEvidenceFilters({
        kind: "DROP TABLE",
        status: "deleted",
        campaign: "not-a-uuid",
        page: "0",
      })
    ).toEqual({
      kind: "all",
      status: "all",
      campaign: null,
      page: 1,
    })

    expect(parseAdminEvidenceFilters({ page: "99999" }).page).toBe(500)
    expect(parseAdminEvidenceFilters({ page: "-2" }).page).toBe(1)
  })

  it("builds clean reset href /admin/evidence, export hrefs, and safe filenames", () => {
    expect(adminEvidenceHref()).toBe("/admin/evidence")
    expect(adminEvidenceHref({ status: "all", kind: "all", campaign: null, page: 1 })).toBe("/admin/evidence")
    expect(adminEvidenceHref({ status: "hidden", kind: "photo", campaign: CAMPAIGN_1, page: 2 })).toBe(
      `/admin/evidence?status=hidden&kind=photo&campaign=${CAMPAIGN_1}&page=2`
    )
    expect(adminEvidenceExportHref()).toBe("/admin/evidence/export")
    expect(adminEvidenceExportHref({ status: "reported", kind: "receipt" })).toBe(
      "/admin/evidence/export?status=reported&kind=receipt"
    )
    expect(adminEvidenceExportFilename()).toBe("give-kiem-duyet-chung-tu.csv")
    expect(adminEvidenceExportFilename({ status: "reported", kind: "invoice", campaign: CAMPAIGN_1 })).toBe(
      "give-kiem-duyet-chung-tu-reported-invoice-11111111.csv"
    )
    expect(hasActiveAdminEvidenceFilters({ status: "all", kind: "all", campaign: null })).toBe(false)
    expect(hasActiveAdminEvidenceFilters({ status: "reported", kind: "all", campaign: null })).toBe(true)
    expect(countActiveAdminEvidenceFilters({ status: "reported", kind: "invoice", campaign: CAMPAIGN_1 })).toBe(3)
  })
})

describe("safeEvidencePreviewUrl", () => {
  it("returns /media/evidence/... or /media/public/evidence/... only for validated disbursement webp keys and rejects unsafe URLs/paths", () => {
    const valid = validStoragePath(CAMPAIGN_1, TX_1, OBJ_1)
    expect(safeEvidencePreviewUrl(valid)).toBe(`/media/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`)
    expect(safeEvidencePreviewUrl(valid, { publicRoute: true })).toBe(
      `/media/public/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`
    )

    expect(safeEvidencePreviewUrl("https://evil.supabase.co/storage/v1/object/public/x.webp")).toBeNull()
    expect(
      safeEvidencePreviewUrl("https://evil.supabase.co/storage/v1/object/public/x.webp", { publicRoute: true })
    ).toBeNull()
    expect(safeEvidencePreviewUrl(`disbursements/../${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`)).toBeNull()
    expect(safeEvidencePreviewUrl(`disbursements/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.png`)).toBeNull()
    expect(safeEvidencePreviewUrl("disbursements/not-uuid/x/y.webp")).toBeNull()
    expect(safeEvidencePreviewUrl("")).toBeNull()
    expect(safeEvidencePreviewUrl(null)).toBeNull()
  })
})

describe("computeAdminEvidenceWorkbench, filtering & pagination", () => {
  const sampleEvidence: PublicEvidenceRow[] = [
    {
      id: EV_3,
      campaign_id: CAMPAIGN_2,
      bank_transaction_id: TX_3,
      storage_path: validStoragePath(CAMPAIGN_2, TX_3, OBJ_3),
      kind: "photo",
      created_at: "2026-12-03T10:00:00.000Z",
    },
    {
      id: EV_2,
      campaign_id: CAMPAIGN_1,
      bank_transaction_id: TX_2,
      storage_path: validStoragePath(CAMPAIGN_1, TX_2, OBJ_2),
      kind: "receipt",
      created_at: "2026-12-02T10:00:00.000Z",
    },
    {
      id: EV_1,
      campaign_id: CAMPAIGN_1,
      bank_transaction_id: TX_1,
      storage_path: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
      kind: "invoice",
      created_at: "2026-12-01T10:00:00.000Z",
    },
  ]

  const sampleReports: OpenEvidenceReportRow[] = [
    {
      id: "rep-2",
      evidence_id: EV_1,
      reason: "Lộ số điện thoại cá nhân",
      created_at: "2026-12-04T09:00:00.000Z",
    },
    {
      id: "rep-1",
      evidence_id: EV_1,
      reason: "Lộ số CCCD người nhận",
      created_at: "2026-12-04T08:00:00.000Z",
    },
  ]

  const sampleModeration: EvidenceModerationRow[] = [
    {
      evidence_id: EV_2,
      hidden: true,
      reason: "Lộ hồ sơ bệnh án chưa che",
      moderated_at: "2026-12-05T11:00:00.000Z",
    },
  ]

  const txMap = new Map<string, EvidenceTransactionRow>([
    [
      TX_1,
      {
        id: TX_1,
        campaign_id: CAMPAIGN_1,
        asset: "VND",
        amount: "2500000",
        booked_at: "2026-11-30T00:00:00.000Z",
        booked_date_only: true,
      },
    ],
    [
      TX_2,
      {
        id: TX_2,
        campaign_id: CAMPAIGN_1,
        asset: "USDT",
        amount: 120,
        booked_at: "2026-12-01T12:30:00.000Z",
        booked_date_only: false,
      },
    ],
    [
      TX_3,
      {
        id: TX_3,
        campaign_id: CAMPAIGN_2,
        asset: "VND",
        amount: 500_000,
        booked_at: "2026-12-02T08:00:00.000Z",
        booked_date_only: false,
      },
    ],
  ])

  const campaignMap = new Map<string, EvidenceCampaignRow>([
    [CAMPAIGN_1, { id: CAMPAIGN_1, slug: "ho-tro-y-te", title: "Hỗ trợ y tế vùng cao", status: "live" }],
    [CAMPAIGN_2, { id: CAMPAIGN_2, slug: "bua-an-cho-em", title: "Bữa ăn cho em", status: "closed" }],
  ])

  it("classifies reported -> hidden -> active deterministically, computes KPIs, and keeps non-VND amounts null", () => {
    const data = computeAdminEvidenceWorkbench({
      evidenceRows: sampleEvidence,
      openReports: sampleReports,
      moderationRows: sampleModeration,
      transactionsById: txMap,
      campaignsById: campaignMap,
    })

    expect(data.items.map((i) => [i.evidenceId, i.status])).toEqual([
      [EV_1, "reported"],
      [EV_2, "hidden"],
      [EV_3, "active"],
    ])
    expect(data.summary).toEqual({
      totalEvidenceCount: 3,
      reportedEvidenceCount: 1,
      openReportsCount: 2,
      hiddenEvidenceCount: 1,
      activeEvidenceCount: 1,
      invoiceCount: 1,
      receiptCount: 1,
      photoCount: 1,
    })

    // Preview routes match RLS: reported/hidden -> /media/evidence, unmoderated active -> /media/public/evidence
    expect(data.items[0].previewUrl).toBe(`/media/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`)
    expect(data.items[1].previewUrl).toBe(`/media/evidence/${CAMPAIGN_1}/${TX_2}/${OBJ_2}.webp`)
    expect(data.items[2].previewUrl).toBe(`/media/public/evidence/${CAMPAIGN_2}/${TX_3}/${OBJ_3}.webp`)

    // Previously moderated (hidden: false) active evidence uses /media/evidence (evidence_under_moderation is true)
    const previouslyModerated = computeAdminEvidenceWorkbench({
      evidenceRows: [sampleEvidence[0]],
      openReports: [],
      moderationRows: [
        {
          evidence_id: EV_3,
          hidden: false,
          reason: null,
          moderated_at: "2026-12-05T12:00:00.000Z",
        },
      ],
      transactionsById: txMap,
      campaignsById: campaignMap,
    })
    expect(previouslyModerated.items[0].status).toBe("active")
    expect(previouslyModerated.items[0].previewUrl).toBe(`/media/evidence/${CAMPAIGN_2}/${TX_3}/${OBJ_3}.webp`)

    // Oldest open report comes first
    expect(data.items[0].reports.map((r) => r.id)).toEqual(["rep-1", "rep-2"])
    expect(data.items[0].transactionAmountVnd).toBe(2_500_000)
    // Non-VND transaction never fabricates VND amount
    expect(data.items[1].transactionAsset).toBe("USDT")
    expect(data.items[1].transactionAmountVnd).toBeNull()
    expect(data.items[1].isHidden).toBe(true)
    expect(data.items[1].moderationReason).toBe("Lộ hồ sơ bệnh án chưa che")

    // Campaigns sorted by reportedCount DESC, hiddenCount DESC
    expect(data.campaigns.map((c) => c.id)).toEqual([CAMPAIGN_1, CAMPAIGN_2])

    // Multi-criteria filtering
    expect(
      filterAdminEvidenceItems(data.items, { status: "reported", kind: "invoice", campaign: CAMPAIGN_1 })
    ).toHaveLength(1)
    expect(filterAdminEvidenceItems(data.items, { status: "hidden", kind: "photo", campaign: null })).toHaveLength(0)
    expect(filterAdminEvidenceItems(data.items, { status: "all", kind: "all", campaign: CAMPAIGN_2 })).toHaveLength(1)
  })

  it("computes exact totalPages and isOutOfRange guards in paginateAdminEvidenceItems", () => {
    const items = Array.from({ length: 30 }, (_, idx) => ({ evidenceId: `ev-${idx}` }) as AdminEvidenceItem)

    const p1 = paginateAdminEvidenceItems(items, 1, 25)
    expect(p1).toMatchObject({ total: 30, page: 1, pageSize: 25, totalPages: 2, isOutOfRange: false })
    expect(p1.rows).toHaveLength(25)

    const p2 = paginateAdminEvidenceItems(items, 2, 25)
    expect(p2).toMatchObject({ total: 30, page: 2, totalPages: 2, isOutOfRange: false })
    expect(p2.rows).toHaveLength(5)

    const outOfRange = paginateAdminEvidenceItems(items, 3, 25)
    expect(outOfRange).toMatchObject({ total: 30, page: 3, totalPages: 2, isOutOfRange: true })
    expect(outOfRange.rows).toHaveLength(0)

    const empty = paginateAdminEvidenceItems([], 2, 25)
    expect(empty).toMatchObject({ total: 0, page: 2, totalPages: 1, isOutOfRange: false })
  })
})

describe("isEvidenceModeratorStrict & fetchAdminEvidenceWorkbench", () => {
  it("checks MODERATION_ROLES strictly and throws on JWT/DB errors", async () => {
    const calls: Call[] = []
    const okDb = fakeDb((call) => (call.target === "rpc:is_admin" ? { data: true } : undefined), calls) as unknown as Db
    expect(await isEvidenceModeratorStrict(okDb)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])

    const deniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isEvidenceModeratorStrict(deniedDb)).toBe(false)

    const expiredDb = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isEvidenceModeratorStrict(expiredDb)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("selects strictly zero-PII columns and merges public + hidden/reported evidence", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_disbursement_evidence") {
        return {
          data: [
            {
              id: EV_1,
              campaign_id: CAMPAIGN_1,
              bank_transaction_id: TX_1,
              storage_path: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
              kind: "invoice",
              created_at: "2026-12-01T10:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "evidence_reports") {
        return {
          data: [{ id: "rep-1", evidence_id: EV_1, reason: "Lộ CCCD", created_at: "2026-12-02T09:00:00.000Z" }],
        }
      }
      if (call.target === "evidence_moderation") {
        return {
          data: [
            {
              evidence_id: EV_2,
              hidden: true,
              reason: "Lộ địa chỉ nhà",
              moderated_at: "2026-12-03T09:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "disbursement_evidence") {
        return {
          data: [
            {
              id: EV_2,
              bank_transaction_id: TX_2,
              storage_path: validStoragePath(CAMPAIGN_1, TX_2, OBJ_2),
              kind: "receipt",
              created_at: "2026-12-01T08:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: TX_1,
              campaign_id: CAMPAIGN_1,
              asset: "VND",
              amount: 1_000_000,
              booked_at: "2026-12-01T00:00:00.000Z",
              booked_date_only: true,
            },
            {
              id: TX_2,
              campaign_id: CAMPAIGN_1,
              asset: "VND",
              amount: 2_000_000,
              booked_at: "2026-12-01T00:00:00.000Z",
              booked_date_only: true,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [{ id: CAMPAIGN_1, slug: "ho-tro-y-te", title: "Hỗ trợ y tế", status: "live" }],
        }
      }
      return { data: [] }
    }, calls)

    const result = await fetchAdminEvidenceWorkbench(db as unknown as Db)
    expect(result.isTruncated).toBe(false)
    expect(result.items).toHaveLength(2)

    const selectOf = (target: string) =>
      op(
        calls.find((c) => c.target === target),
        "select"
      )?.[0]
    expect(selectOf("public_disbursement_evidence")).toBe(ADMIN_EVIDENCE_PUBLIC_COLUMNS)
    expect(selectOf("evidence_reports")).toBe(ADMIN_EVIDENCE_REPORT_COLUMNS)
    expect(selectOf("evidence_moderation")).toBe(ADMIN_EVIDENCE_MODERATION_COLUMNS)
    expect(selectOf("disbursement_evidence")).toBe(ADMIN_EVIDENCE_ROW_COLUMNS)
    expect(selectOf("public_statement")).toBe(ADMIN_EVIDENCE_TRANSACTION_COLUMNS)
    expect(selectOf("campaigns")).toBe(ADMIN_EVIDENCE_CAMPAIGN_COLUMNS)

    // Ensure zero PII column names appear anywhere in selects
    for (const call of calls) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("reporter_id")
      expect(sel).not.toContain("resolved_by")
      expect(sel).not.toContain("moderated_by")
      expect(sel).not.toContain("organizer_id")
      expect(sel).not.toContain("counterparty_name")
    }
  })

  it("scans hidden=true with partial index, looks up public moderation states by id, and does NOT resurrect non-public hidden:false rows", async () => {
    const NON_PUBLIC_EV = "99999999-9999-4999-8999-999999999999"
    const allModerationRows = [
      {
        // Unhidden non-public/refund evidence absent from public_disbursement_evidence
        evidence_id: NON_PUBLIC_EV,
        hidden: false,
        reason: null,
        moderated_at: "2026-12-04T09:00:00.000Z",
      },
      {
        // Unhidden public evidence PRESENT in public_disbursement_evidence
        evidence_id: EV_1,
        hidden: false,
        reason: null,
        moderated_at: "2026-12-03T09:00:00.000Z",
      },
      {
        // Hidden evidence absent from public_disbursement_evidence (MUST be fetched)
        evidence_id: EV_2,
        hidden: true,
        reason: "Lộ CCCD",
        moderated_at: "2026-12-02T09:00:00.000Z",
      },
    ]
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_disbursement_evidence") {
        return {
          data: [
            {
              id: EV_1,
              campaign_id: CAMPAIGN_1,
              bank_transaction_id: TX_1,
              storage_path: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
              kind: "invoice",
              created_at: "2026-12-01T10:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "evidence_moderation") {
        const eqArgs = op(call, "eq")
        if (eqArgs && eqArgs[0] === "hidden" && eqArgs[1] === true) {
          return { data: allModerationRows.filter((r) => r.hidden) }
        }
        const inIds = op(call, "in")?.[1] as string[] | undefined
        if (inIds) {
          return { data: allModerationRows.filter((r) => inIds.includes(r.evidence_id)) }
        }
        return { data: allModerationRows }
      }
      if (call.target === "disbursement_evidence") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return {
          data: ids.map((id) => ({
            id,
            bank_transaction_id: TX_2,
            storage_path: validStoragePath(CAMPAIGN_1, TX_2, OBJ_2),
            kind: "receipt",
            created_at: "2026-12-01T08:00:00.000Z",
          })),
        }
      }
      return { data: [] }
    }, calls)

    const result = await fetchAdminEvidenceWorkbench(db as unknown as Db)
    expect(result.items.map((i) => [i.evidenceId, i.status])).toEqual([
      [EV_2, "hidden"],
      [EV_1, "active"],
    ])
    // Bounded moderation scan explicitly filters hidden=true
    const modCalls = calls.filter((c) => c.target === "evidence_moderation")
    expect(modCalls.some((c) => op(c, "eq")?.[0] === "hidden" && op(c, "eq")?.[1] === true)).toBe(true)
    expect(modCalls.some((c) => JSON.stringify(op(c, "in")?.[1]) === JSON.stringify([EV_1]))).toBe(true)
    // NON_PUBLIC_EV must NOT be queried from disbursement_evidence or resurrected as active
    const deCalls = calls.filter((c) => c.target === "disbursement_evidence")
    expect(deCalls).toHaveLength(1)
    expect(op(deCalls[0], "in")?.[1]).toEqual([EV_2])
    // EV_1 was previously moderated (state !== null) -> uses /media/evidence/...
    expect(result.items.find((i) => i.evidenceId === EV_1)?.previewUrl).toBe(
      `/media/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`
    )
  })

  it("handles exact maxRows (false) vs maxRows + 1 (true) lookahead and union cap truncation", async () => {
    const makeRows = (count: number): PublicEvidenceRow[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        campaign_id: CAMPAIGN_1,
        bank_transaction_id: TX_1,
        storage_path: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
        kind: "invoice",
        created_at: "2026-12-01T00:00:00.000Z",
      }))

    const runScan = async (
      count: number,
      maxRows: number,
      lookaheadMode: "pgrst103" | "empty",
      extraHidden = false
    ) => {
      const rows = makeRows(count)
      const handler: Handler = (call) => {
        if (call.target === "public_disbursement_evidence") {
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= rows.length) {
            return lookaheadMode === "pgrst103"
              ? { error: { code: "PGRST103", message: "Range not satisfiable" } }
              : { data: [] }
          }
          return { data: rows.slice(from, to + 1) }
        }
        if (call.target === "evidence_moderation" && extraHidden) {
          return {
            data: [{ evidence_id: EV_2, hidden: true, reason: "Lộ CCCD", moderated_at: "2026-12-05T00:00:00.000Z" }],
          }
        }
        if (call.target === "disbursement_evidence" && extraHidden) {
          return {
            data: [
              {
                id: EV_2,
                bank_transaction_id: TX_2,
                storage_path: validStoragePath(CAMPAIGN_1, TX_2, OBJ_2),
                kind: "photo",
                created_at: "2026-12-01T00:00:00.000Z",
              },
            ],
          }
        }
        return { data: [] }
      }
      return fetchAdminEvidenceWorkbench(fakeDb(handler) as unknown as Db, { pageSize: 2, maxRows })
    }

    // Exact maxRows -> isTruncated: false (both PGRST103 and empty lookahead)
    const exactPgrst = await runScan(4, 4, "pgrst103")
    expect(exactPgrst.isTruncated).toBe(false)
    expect(exactPgrst.items).toHaveLength(4)

    const exactEmpty = await runScan(4, 4, "empty")
    expect(exactEmpty.isTruncated).toBe(false)
    expect(exactEmpty.items).toHaveLength(4)

    // maxRows + 1 -> isTruncated: true
    const overCap = await runScan(5, 4, "pgrst103")
    expect(overCap.isTruncated).toBe(true)
    expect(overCap.items).toHaveLength(4)

    // Union cap: 4 public + 1 hidden = 5 > maxRows(4) -> isTruncated: true, hidden item preserved first!
    const unionOver = await runScan(4, 4, "empty", true)
    expect(unionOver.isTruncated).toBe(true)
    expect(unionOver.items).toHaveLength(4)
    expect(unionOver.items[0].evidenceId).toBe(EV_2)
    expect(unionOver.items[0].status).toBe("hidden")

    expect(ADMIN_EVIDENCE_SCAN_LIMIT).toBe(5_000)
  })

  it("fails closed on any DB error instead of returning 0 counts", async () => {
    const failingTargets = [
      "public_disbursement_evidence",
      "evidence_reports",
      "evidence_moderation",
      "disbursement_evidence",
      "public_statement",
      "campaigns",
    ]

    for (const target of failingTargets) {
      const db = fakeDb((call) => {
        if (call.target === target) return { error: { code: "57014", message: "statement timeout" } }
        if (call.target === "public_disbursement_evidence") {
          return {
            data: [
              {
                id: EV_1,
                campaign_id: CAMPAIGN_1,
                bank_transaction_id: TX_1,
                storage_path: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
                kind: "invoice",
                created_at: "2026-12-01T00:00:00.000Z",
              },
            ],
          }
        }
        if (call.target === "evidence_moderation") {
          return {
            data: [{ evidence_id: EV_2, hidden: true, reason: "Lộ CCCD", moderated_at: "2026-12-02T00:00:00.000Z" }],
          }
        }
        if (call.target === "disbursement_evidence") {
          return {
            data: [
              {
                id: EV_2,
                bank_transaction_id: TX_2,
                storage_path: validStoragePath(CAMPAIGN_1, TX_2, OBJ_2),
                kind: "receipt",
                created_at: "2026-12-01T00:00:00.000Z",
              },
            ],
          }
        }
        return { data: [] }
      })

      await expect(fetchAdminEvidenceWorkbench(db as unknown as Db)).rejects.toMatchObject({ code: "57014" })
    }
  })
})

describe("buildAdminEvidenceCsv", () => {
  it("emits UTF-8 BOM, RFC-4180 CRLF, DDE-neutralized compliance metadata with ZERO reporter PII", () => {
    const items: AdminEvidenceItem[] = [
      {
        evidenceId: EV_1,
        bankTransactionId: TX_1,
        storagePath: validStoragePath(CAMPAIGN_1, TX_1, OBJ_1),
        previewUrl: `/media/evidence/${CAMPAIGN_1}/${TX_1}/${OBJ_1}.webp`,
        kind: "invoice",
        status: "hidden",
        uploadedAt: "2026-12-01T10:00:00.000Z",
        campaignId: CAMPAIGN_1,
        campaignSlug: "ho-tro-y-te",
        campaignTitle: '=HYPERLINK("http://evil","Hỗ trợ")',
        campaignStatus: "live",
        statementPath: "/campaigns/ho-tro-y-te/statement",
        transactionBookedAt: "2026-11-30T00:00:00.000Z",
        transactionBookedDateOnly: true,
        transactionAsset: "VND",
        transactionAmountVnd: 1_500_000,
        reports: [
          {
            id: "rep-secret",
            reason: "Reporter secret text 0912345678 reporter@example.com",
            created_at: "2026-12-02T08:00:00.000Z",
          },
        ],
        openReportCount: 0,
        oldestReportAt: null,
        isHidden: true,
        moderatedAt: "2026-12-03T12:00:00.000Z",
        moderationReason: "+CMD|' /C calc'!A0 Lộ CCCD",
      },
      {
        evidenceId: EV_2,
        bankTransactionId: TX_2,
        storagePath: validStoragePath(CAMPAIGN_2, TX_2, OBJ_2),
        previewUrl: `/media/evidence/${CAMPAIGN_2}/${TX_2}/${OBJ_2}.webp`,
        kind: "photo",
        status: "reported",
        uploadedAt: "2026-12-02T10:00:00.000Z",
        campaignId: CAMPAIGN_2,
        campaignSlug: "du-an-usdt",
        campaignTitle: "Dự án USDT",
        campaignStatus: "live",
        statementPath: "/campaigns/du-an-usdt/statement",
        transactionBookedAt: "2026-12-01T00:00:00.000Z",
        transactionBookedDateOnly: true,
        transactionAsset: "USDT",
        transactionAmountVnd: null,
        reports: [{ id: "rep-open", reason: "CCCD 079099001234", created_at: "2026-12-04T08:00:00.000Z" }],
        openReportCount: 1,
        oldestReportAt: "2026-12-04T08:00:00.000Z",
        isHidden: false,
        moderatedAt: "2026-12-02T12:00:00.000Z",
        moderationReason: null,
      },
    ]

    const csv = buildAdminEvidenceCsv(items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(ADMIN_EVIDENCE_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // DDE neutralization on both title and moderation_reason
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://evil"",""Hỗ trợ"")"')
    expect(lines[1]).toContain("'+CMD|' /C calc'!A0 Lộ CCCD")
    expect(lines[1]).toContain("1500000")
    expect(lines[1]).toContain("2026-12-03T12:00:00.000Z")

    // Active/reported non-hidden row has empty hidden_at and empty VND amount for USDT
    expect(lines[2]).toBe(`${EV_2},photo,du-an-usdt,Dự án USDT,2026-12-01T00:00:00.000Z,,1,reported,,`)

    // ZERO reporter PII or raw reporter comment text in CSV
    expect(csv).not.toContain("reporter@example.com")
    expect(csv).not.toContain("0912345678")
    expect(csv).not.toContain("079099001234")
    expect(csv).not.toContain("rep-secret")
  })
})
