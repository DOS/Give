import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { DECREE_93_DOSSIER_FILES, DECREE_93_DOSSIER_SCHEMA_VERSION } from "@/lib/decree-93-dossier-files"
import { DOSSIER_MANIFEST_FILENAME, sha256Hex, verifyDossierZip } from "@/lib/dossier-manifest"
import {
  STATEMENT_CSV_HEADERS,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  type StatementCursor,
  type StatementRow,
} from "@/lib/statement"
import { readZipArchive } from "@/lib/zip-store"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called from /chien-dich/[slug]/bao-cao/export")
  },
}))

const { GET, dynamic } = await import("./route")

function campaignFixture(status: CampaignStatus = "closed", extra: Record<string, unknown> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho học sinh vùng cao.",
    story: "Câu chuyện chiến dịch.",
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
    status,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: status === "closed" ? "2026-12-01T00:00:00.000Z" : null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...extra,
  } as PublicCampaign
}

function totalsFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 120_000_000,
    disbursable_amount: 120_000_000,
    disbursed_amount: 80_000_000,
    refunded_amount: 2_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 95,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function transparencyFixture(overrides: Record<string, unknown> = {}) {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-12-02T09:00:00.000Z",
    matched_incoming_total: 110_000_000,
    disbursable_total: 120_000_000,
    disbursed_total: 80_000_000,
    refunded_total: 2_000_000,
    evidence_count: 12,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: true,
    impact_report_published_at: "2026-12-03T10:00:00.000Z",
    milestone_rollups: [
      {
        milestone_id: MILESTONE_1,
        title: "Xây dựng phòng học",
        target_amount: 80_000_000,
        sort_order: 1,
        disbursed_total: 80_000_000,
        disbursement_count: 2,
        evidence_count: 12,
      },
    ],
    ...overrides,
  }
}

function statementRow(overrides: Partial<StatementRow> = {}): StatementRow {
  return {
    id: "tx-1",
    direction: "in",
    asset: "VND",
    amount: 500_000,
    booked_at: "2026-11-10T02:30:00.000Z",
    booked_date_only: false,
    after_close: false,
    matched: true,
    counterparty_account_masked: null,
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

function parseKeysetOr(filter: string | undefined): StatementCursor | null {
  if (!filter) return null
  const match = filter.match(
    /^booked_at\.lt\."((?:\\.|[^"\\])*)",and\(booked_at\.eq\."((?:\\.|[^"\\])*)",id\.lt\."((?:\\.|[^"\\])*)"\)$/
  )
  if (!match || match[1] !== match[2]) throw new Error(`unexpected keyset .or() filter: ${filter}`)
  const unquote = (raw: string) => raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\")
  return { booked_at: unquote(match[1]), id: unquote(match[3]) }
}

function compareStatementDesc(a: Pick<StatementRow, "booked_at" | "id">, b: Pick<StatementRow, "booked_at" | "id">) {
  const timeDiff = Date.parse(b.booked_at) - Date.parse(a.booked_at)
  if (timeDiff !== 0) return timeDiff
  if (a.id === b.id) return 0
  return a.id < b.id ? 1 : -1
}

function queryStatementDataset(dataset: readonly StatementRow[], call: Call): StatementRow[] {
  let rows = [...dataset]
  for (const [, rawOr] of call.ops.filter(([name]) => name === "or")) {
    const cursor = parseKeysetOr(String(rawOr))
    if (cursor) {
      const cursorTime = Date.parse(cursor.booked_at)
      rows = rows.filter((r) => {
        const rowTime = Date.parse(r.booked_at)
        return rowTime < cursorTime || (rowTime === cursorTime && r.id < cursor.id)
      })
    }
  }
  rows.sort(compareStatementDesc)
  const limit = op(call, "limit")?.[0] as number | undefined
  return limit != null ? rows.slice(0, limit) : rows
}

function makeSortedRows(count: number, customize?: (idx: number) => Partial<StatementRow>): StatementRow[] {
  const baseMs = Date.parse("2026-11-30T12:00:00.000Z")
  return Array.from({ length: count }, (_, idx) => {
    const rank = count - idx
    return statementRow({
      id: `tx-${String(rank).padStart(6, "0")}`,
      booked_at: new Date(baseMs - idx * 60_000).toISOString(),
      amount: 1_000 + idx,
      ...(customize ? customize(idx) : {}),
    })
  })
}

function makeRequest(slug = SLUG) {
  return new NextRequest(`https://give.vn/chien-dich/${encodeURIComponent(slug)}/bao-cao/export`)
}

function defaultStatementDataset(): StatementRow[] {
  return [
    statementRow({
      id: "tx-in-1",
      direction: "in",
      amount: 500_000,
      booked_at: "2026-11-15T04:00:00.000Z",
      donor_name: "=cmd|'/C calc'!A0",
      donor_anonymous: false,
    }),
    statementRow({
      id: "tx-in-anon",
      direction: "in",
      amount: 250_000,
      booked_at: "2026-11-14T04:00:00.000Z",
      donor_name: "Secret Anonymous Donor 0901234567",
      donor_anonymous: true,
    }),
    statementRow({
      id: "tx-out-1",
      direction: "out",
      asset: "VND",
      amount: 50_000_000,
      booked_at: "2026-11-20T05:00:00.000Z",
      matched: false,
      explained: true,
      category: "goods",
      recipient: "Nhà cung cấp vật liệu",
      purpose: "Mua gạch, xi măng đợt 1",
      counterparty_account_masked: "****4321",
      is_refund: false,
      explained_at: "2026-11-21T03:00:00.000Z",
      donor_name: null,
      donor_anonymous: null,
      milestone_id: MILESTONE_1,
    }),
    statementRow({
      id: "tx-out-2",
      direction: "out",
      asset: "VND",
      amount: 30_000_000,
      booked_at: "2026-11-22T05:00:00.000Z",
      matched: false,
      explained: true,
      category: "services",
      recipient: "Đội thi công địa phương",
      purpose: "Nhân công dựng lớp học",
      is_refund: false,
      explained_at: "2026-11-23T03:00:00.000Z",
      donor_name: null,
      donor_anonymous: null,
      milestone_id: MILESTONE_1,
    }),
  ]
}

function buildDefaultHandler(options?: {
  status?: CampaignStatus
  campaignExtra?: Record<string, unknown>
  totals?: Record<string, unknown> | null
  impactReport?: Record<string, unknown> | null
  statementDataset?: StatementRow[]
}): Handler {
  const status = options?.status ?? "closed"
  const statementDataset = options?.statementDataset ?? defaultStatementDataset()

  return (call) => {
    if (call.target === "campaigns") {
      return {
        data: campaignFixture(status, {
          // Sentinel private fields that must NEVER leak into any file in the ZIP.
          organizer_id: "org-secret-id-999",
          review_note: "INTERNAL_REVIEW_NOTE_SECRET",
          updated_by: "staff-secret-user-888",
          ...(options?.campaignExtra ?? {}),
        }),
      }
    }
    if (call.target === "public_campaigns") {
      if (options?.totals === null) return { data: null }
      return { data: totalsFixture(options?.totals) }
    }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          {
            display_name: "Quỹ Bản Mây",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-ban-may",
            email: "secret-organizer@example.com",
            phone: "0909888777",
            legal_name: "LEGAL_SECRET_NAME",
          },
        ],
      }
    }
    if (call.target === "rpc:campaign_transparency_summary") {
      return { data: [transparencyFixture()] }
    }
    if (call.target === "campaign_impact_reports") {
      if (options && "impactReport" in options) {
        return { data: options.impactReport ?? null }
      }
      return {
        data: {
          campaign_id: CAMPAIGN_ID,
          summary: "Hoàn thành 2 phòng học kiên cố và bàn giao cho nhà trường.",
          highlights: [{ label: "Phòng học hoàn thiện", value: "2 phòng" }],
          published_at: "2026-12-03T10:00:00.000Z",
          created_at: "2026-12-03T09:00:00.000Z",
          updated_at: "2026-12-03T10:00:00.000Z",
        },
      }
    }
    if (call.target === "campaign_milestones") {
      return {
        data: [
          {
            id: MILESTONE_1,
            campaign_id: CAMPAIGN_ID,
            title: "Xây dựng phòng học",
            description: null,
            target_amount: 80_000_000,
            unlock_note: null,
            sort_order: 1,
          },
        ],
      }
    }
    if (call.target === "public_account_changes") {
      return {
        data: [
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
            public_note: "Đổi sang tài khoản chuyên biệt cho chiến dịch.",
          },
        ],
      }
    }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") {
      return { data: [] }
    }
    if (call.target === "public_statement") {
      const rangeArgs = op(call, "range")
      if (rangeArgs) {
        const offset = Number(rangeArgs[0] ?? 0)
        const end = Number(rangeArgs[1] ?? 999)
        const outgoing = statementDataset.filter((row) => row.direction === "out")
        return { data: outgoing.slice(offset, end + 1) }
      }
      if (op(call, "in")) {
        return { data: [] }
      }
      return { data: queryStatementDataset(statementDataset, call) }
    }
    return undefined
  }
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.anonHandler = buildDefaultHandler()
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("GET /chien-dich/[slug]/bao-cao/export (DOS/Give#708)", () => {
  it("keeps route.ts strictly anonymous with zero dbService, cookies, or session imports", () => {
    expect(dynamic).toBe("force-dynamic")

    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "route.ts"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")

    expect(codeOnly).not.toMatch(/\bdbService\b/)
    expect(codeOnly).not.toMatch(/\bcookies\b/)
    expect(codeOnly).not.toMatch(/next\/headers/)
    expect(codeOnly).not.toMatch(/\bgetSession\b/)
    expect(codeOnly).not.toMatch(/\brequireSession\b/)
    expect(codeOnly).not.toMatch(/Set-Cookie/i)
  })

  it("returns a verified, deterministic, zero-PII Decree 93 dossier .zip with matching X-Dossier-Manifest-Sha256 and all 7 entries when published impact report exists", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-14T08:00:00.000Z"))

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })

    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((token) => token === undefined)).toBe(true)

    expect(res.headers.get("content-type")).toBe("application/zip")
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="ho-so-nd93-${SLUG}-2026-12-14.zip"`)
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(res.headers.get("set-cookie")).toBeNull()

    const manifestHeaderSha = res.headers.get("x-dossier-manifest-sha256")
    expect(manifestHeaderSha).toMatch(/^[0-9a-f]{64}$/)

    const zipBytes = new Uint8Array(await res.arrayBuffer())
    const unpacked = await readZipArchive(zipBytes)
    expect(unpacked.ok).toBe(true)
    if (!unpacked.ok) return

    const names = unpacked.entries.map((entry) => entry.name)
    expect(names).toEqual([
      DECREE_93_DOSSIER_FILES.SUMMARY_JSON,
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN,
      DECREE_93_DOSSIER_FILES.STATEMENT_CSV,
      DECREE_93_DOSSIER_FILES.ALLOCATION_CSV,
      DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN,
      DOSSIER_MANIFEST_FILENAME,
      DECREE_93_DOSSIER_FILES.README_TXT,
    ])

    const byName = new Map(unpacked.entries.map((entry) => [entry.name, entry.bytes]))
    const manifestBytes = byName.get(DOSSIER_MANIFEST_FILENAME)!
    expect(await sha256Hex(manifestBytes)).toBe(manifestHeaderSha)

    const verification = await verifyDossierZip(zipBytes)
    expect(verification.status).toBe("valid")
    expect(verification.summary).toEqual({
      totalExpected: 6,
      validCount: 6,
      tamperedCount: 0,
      missingCount: 0,
      unexpectedCount: 0,
    })
    expect(verification.metadata.schema).toBe(DECREE_93_DOSSIER_SCHEMA_VERSION)
    expect(verification.metadata.campaignSlug).toBe(SLUG)
    expect(verification.metadata.manifestSha256).toBe(manifestHeaderSha)
    expect(verification.crossCheckPaths).toEqual({
      reportPath: `/chien-dich/${SLUG}/bao-cao`,
      statementPath: `/chien-dich/${SLUG}/sao-ke`,
    })

    const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
    const summaryJson = JSON.parse(decoder.decode(byName.get(DECREE_93_DOSSIER_FILES.SUMMARY_JSON)!)) as {
      dossierSchemaVersion: string
      statementExport: { exportedRowCount: number; maxRows: number; truncated: boolean }
      accountingVnd: { paidVnd: string; disbursedVnd: string }
    }
    expect(summaryJson.dossierSchemaVersion).toBe(DECREE_93_DOSSIER_SCHEMA_VERSION)
    expect(summaryJson.statementExport).toEqual({
      exportedRowCount: 4,
      maxRows: STATEMENT_EXPORT_MAX_ROWS,
      truncated: false,
    })
    expect(summaryJson.accountingVnd.paidVnd).toBe("120000000")
    expect(summaryJson.accountingVnd.disbursedVnd).toBe("80000000")

    const statementCsvBytes = byName.get(DECREE_93_DOSSIER_FILES.STATEMENT_CSV)!
    expect([...statementCsvBytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const statementCsvText = decoder.decode(statementCsvBytes)
    expect(statementCsvText.startsWith("\uFEFF")).toBe(true)
    expect(statementCsvText.slice(1).split("\r\n")[0]).toBe(STATEMENT_CSV_HEADERS.join(","))
    expect(statementCsvText).toContain("'=cmd|'/C calc'!A0")
    expect(statementCsvText).toContain("Ẩn danh")

    const readmeText = decoder.decode(byName.get(DECREE_93_DOSSIER_FILES.README_TXT)!)
    expect(readmeText).toContain("https://give.vn/minh-bach#kiem-chung-ho-so")
    expect(readmeText).toContain("shasum -a 256 -c MANIFEST.txt")

    // Zero PII / private field leakage across every file in the ZIP
    const combinedText = unpacked.entries.map((entry) => decoder.decode(entry.bytes)).join("\n")
    expect(combinedText).not.toContain("org-secret-id-999")
    expect(combinedText).not.toContain("INTERNAL_REVIEW_NOTE_SECRET")
    expect(combinedText).not.toContain("staff-secret-user-888")
    expect(combinedText).not.toContain("Secret Anonymous Donor 0901234567")
    expect(combinedText).not.toContain("secret-organizer@example.com")
    expect(combinedText).not.toContain("0909888777")
    expect(combinedText).not.toContain("LEGAL_SECRET_NAME")

    // Deterministic byte-for-byte output for the same timestamp
    const res2 = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    const zipBytes2 = new Uint8Array(await res2.arrayBuffer())
    expect(res2.headers.get("x-dossier-manifest-sha256")).toBe(manifestHeaderSha)
    expect(Buffer.compare(Buffer.from(zipBytes), Buffer.from(zipBytes2))).toBe(0)
  })

  it("omits 05-bao-cao-tong-ket.md and never leaks unpublished draft impact report content", async () => {
    state.anonHandler = buildDefaultHandler({
      impactReport: {
        campaign_id: CAMPAIGN_ID,
        summary: "NỘI DUNG NHÁP BÍ MẬT KHÔNG ĐƯỢC XUẤT",
        highlights: [{ label: "Chỉ số nháp", value: "999" }],
        published_at: null,
        created_at: "2026-12-03T09:00:00.000Z",
        updated_at: "2026-12-03T09:00:00.000Z",
      },
    })

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)

    const zipBytes = new Uint8Array(await res.arrayBuffer())
    const unpacked = await readZipArchive(zipBytes)
    expect(unpacked.ok).toBe(true)
    if (!unpacked.ok) return

    const names = unpacked.entries.map((entry) => entry.name)
    expect(names).not.toContain(DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN)
    expect(names).toEqual([
      DECREE_93_DOSSIER_FILES.SUMMARY_JSON,
      DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN,
      DECREE_93_DOSSIER_FILES.STATEMENT_CSV,
      DECREE_93_DOSSIER_FILES.ALLOCATION_CSV,
      DOSSIER_MANIFEST_FILENAME,
      DECREE_93_DOSSIER_FILES.README_TXT,
    ])

    const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
    const combinedText = unpacked.entries.map((entry) => decoder.decode(entry.bytes)).join("\n")
    expect(combinedText).not.toContain("NỘI DUNG NHÁP BÍ MẬT KHÔNG ĐƯỢC XUẤT")
    expect(combinedText).not.toContain("Chỉ số nháp")

    const verification = await verifyDossierZip(zipBytes)
    expect(verification.status).toBe("valid")
    expect(verification.summary.totalExpected).toBe(5)
    expect(verification.summary.validCount).toBe(5)
  })

  it("preserves exact BigInt VND values above MAX_SAFE_INTEGER and enforces the 99% honesty cap inside the ZIP", async () => {
    state.anonHandler = buildDefaultHandler({
      totals: {
        paid_amount: "9007199254740995",
        disbursed_amount: "9007199254740995",
        unexplained_out_amount: "1",
        unexplained_out_count: 1,
        refunded_amount: "0",
      },
    })

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)

    const zipBytes = new Uint8Array(await res.arrayBuffer())
    const unpacked = await readZipArchive(zipBytes)
    expect(unpacked.ok).toBe(true)
    if (!unpacked.ok) return

    const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
    const summaryEntry = unpacked.entries.find((entry) => entry.name === DECREE_93_DOSSIER_FILES.SUMMARY_JSON)!
    const summary = JSON.parse(decoder.decode(summaryEntry.bytes)) as {
      accountingVnd: {
        paidVnd: string
        explainedOutVnd: string
        disbursementsExplainedPercent: number
      }
    }
    expect(summary.accountingVnd.paidVnd).toBe("9007199254740995")
    expect(summary.accountingVnd.explainedOutVnd).toBe("9007199254740994")
    expect(summary.accountingVnd.disbursementsExplainedPercent).toBe(99)
  })

  it("sets X-Statement-Truncated: true and surfaces truncation metadata when statement exceeds max rows", async () => {
    const hugeDataset = makeSortedRows(STATEMENT_EXPORT_MAX_ROWS + 25)
    let keysetCalls = 0
    const baseHandler = buildDefaultHandler({ statementDataset: hugeDataset })
    state.anonHandler = (call) => {
      if (call.target === "public_statement" && !op(call, "range") && !op(call, "in")) {
        keysetCalls += 1
      }
      return baseHandler(call)
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBe("true")
    expect(keysetCalls).toBe(STATEMENT_EXPORT_MAX_ROWS / STATEMENT_EXPORT_BATCH_SIZE)

    const zipBytes = new Uint8Array(await res.arrayBuffer())
    const verification = await verifyDossierZip(zipBytes)
    expect(verification.status).toBe("valid")

    const unpacked = await readZipArchive(zipBytes)
    expect(unpacked.ok).toBe(true)
    if (!unpacked.ok) return

    const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
    const summaryEntry = unpacked.entries.find((entry) => entry.name === DECREE_93_DOSSIER_FILES.SUMMARY_JSON)!
    const summary = JSON.parse(decoder.decode(summaryEntry.bytes)) as {
      statementExport: { exportedRowCount: number; maxRows: number; truncated: boolean }
    }
    expect(summary.statementExport).toEqual({
      exportedRowCount: STATEMENT_EXPORT_MAX_ROWS,
      maxRows: STATEMENT_EXPORT_MAX_ROWS,
      truncated: true,
    })

    const csvEntry = unpacked.entries.find((entry) => entry.name === DECREE_93_DOSSIER_FILES.STATEMENT_CSV)!
    const csvLines = decoder.decode(csvEntry.bytes).slice(1).split("\r\n")
    expect(csvLines).toHaveLength(STATEMENT_EXPORT_MAX_ROWS + 1)
  })

  it.each([
    ["empty slug", ""],
    ["uppercase slug", "INVALID_SLUG"],
    ["too long slug", "a".repeat(81)],
    ["path traversal slug", "../etc/passwd"],
  ])("returns fail-closed 404 with no-store and zero DB calls for %s", async (_label, badSlug) => {
    const res = await GET(makeRequest(badSlug), { params: Promise.resolve({ slug: badSlug }) })

    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
    expect(state.anonCalls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[])(
    "returns fail-closed 404 for non-public status '%s' (including pre-launch approved teasers)",
    async (status) => {
      state.anonHandler = buildDefaultHandler({
        status,
        campaignExtra: status === "approved" ? { prelaunch_public: true } : {},
      })

      const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })

      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(state.anonCalls.some((c) => c.target === "public_statement")).toBe(false)
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("returns fail-closed 404 when campaign is missing or public totals are unavailable", async () => {
    state.anonHandler = () => ({ data: null })
    const missingRes = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(missingRes.status).toBe(404)
    expect(missingRes.headers.get("cache-control")).toBe("no-store")

    state.anonHandler = buildDefaultHandler({ totals: null })
    const noTotalsRes = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(noTotalsRes.status).toBe(404)
    expect(noTotalsRes.headers.get("cache-control")).toBe("no-store")
  })

  it("returns fail-closed 503 with no-store and empty body when campaign query or statement snapshot query fails", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})

    state.anonHandler = () => ({ error: { code: "57014", message: "db timeout" } })
    const campaignErrRes = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(campaignErrRes.status).toBe(503)
    expect(campaignErrRes.headers.get("cache-control")).toBe("no-store")
    expect(campaignErrRes.headers.get("set-cookie")).toBeNull()
    expect(await campaignErrRes.text()).toBe("")

    const baseHandler = buildDefaultHandler()
    state.anonHandler = (call) => {
      if (call.target === "public_statement" && !op(call, "range")) {
        return { error: { code: "57014", message: "statement snapshot timeout" } }
      }
      return baseHandler(call)
    }
    const statementErrRes = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(statementErrRes.status).toBe(503)
    expect(statementErrRes.headers.get("cache-control")).toBe("no-store")
    expect(statementErrRes.headers.get("set-cookie")).toBeNull()
    expect(await statementErrRes.text()).toBe("")

    errorLog.mockRestore()
  })
})
