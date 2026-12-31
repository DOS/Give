import { describe, expect, it } from "vitest"

import {
  ADMIN_MATCHES_CSV_HEADERS,
  adminMatchesExportFilename,
  adminMatchesExportHref,
  adminMatchesHref,
  adminSponsorMatchStatusLabel,
  buildAdminMatchesCsv,
  buildAdminMatchesWorkbench,
  countActiveAdminMatchesFilters,
  fetchAdminMatchesForExport,
  fetchAdminMatchesWorkbench,
  filterAndSortAdminMatches,
  hasActiveAdminMatchesFilters,
  isExhaustedActiveAdminMatch,
  isExpiredActiveAdminMatch,
  isMatchesFinanceStaffStrict,
  isReconciledFulfilledAdminMatch,
  isUnreconciledFulfilledAdminMatch,
  MAX_SPONSOR_MATCH_CAP_VND,
  neutralizeMatchesCsvCell,
  normalizeAdminSponsorMatchRow,
  parseAdminMatchesFilters,
  parseVietnamMatchTimestamp,
  SPONSOR_LOGO_URL_MAX,
  SPONSOR_WEBSITE_URL_MAX,
  validateOptionalHttpsUrl,
  validateSponsorName,
  validateSponsorTagline,
  type AdminSponsorMatchRow,
} from "./admin-matches-workbench"
import type { Db } from "./campaigns"
import { FINANCE_ROLES } from "./receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_STAFF = "11111111-1111-4111-8111-111111111111"
const OTHER_ORGANIZER = "22222222-2222-4222-8222-222222222222"
const CAMP_1 = "33333333-3333-4333-8333-333333333333"
const CAMP_2 = "44444444-4444-4444-8444-444444444444"
const CAMP_3 = "55555555-5555-4555-8555-555555555555"
const CAMP_4 = "66666666-6666-4666-8666-666666666666"
const TX_1 = "77777777-7777-4777-8777-777777777777"
const TX_2 = "88888888-8888-4888-8888-888888888888"
const TEST_NOW = "2026-12-15T00:00:00.000Z"

function makeDb(handler: Handler): { db: Db; calls: Call[] } {
  const calls: Call[] = []
  return { db: fakeDb(handler, calls) as unknown as Db, calls }
}

function makeRow(overrides: Partial<AdminSponsorMatchRow> = {}): AdminSponsorMatchRow {
  return {
    id: "m-1",
    campaign_id: CAMP_1,
    campaign_slug: "hoc-bong-vung-cao",
    campaign_title: "Học bổng vùng cao",
    campaign_status: "live",
    campaign_organizer_id: OTHER_ORGANIZER,
    sponsor_name: "Công ty Ánh Dương",
    sponsor_tagline: "Nhân đôi yêu thương",
    sponsor_website_url: "https://anhduong.example.vn",
    sponsor_logo_url: null,
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    starts_at: "2026-12-01T00:00:00.000Z",
    ends_at: "2026-12-31T16:59:59.000Z",
    status: "active",
    eligible_community_vnd: 20_000_000,
    matched_commitment_vnd: 20_000_000,
    remaining_cap_vnd: 30_000_000,
    settlement_bank_transaction_id: null,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    reconciliation_note: null,
    fulfilled_at: null,
    settlement_booked_at: null,
    created_at: "2026-12-01T01:00:00.000Z",
    updated_at: "2026-12-05T01:00:00.000Z",
    ...overrides,
  }
}

describe("admin-matches-workbench (DOS/Give#491)", () => {
  describe("isMatchesFinanceStaffStrict", () => {
    it("checks FINANCE_ROLES strictly and rethrows JWT/DB errors", async () => {
      const ok = makeDb((call) => (call.target === "rpc:is_admin" ? { data: true } : undefined))
      await expect(isMatchesFinanceStaffStrict(ok.db)).resolves.toBe(true)
      expect(op(ok.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])

      const denied = makeDb((call) => (call.target === "rpc:is_admin" ? { data: false } : undefined))
      await expect(isMatchesFinanceStaffStrict(denied.db)).resolves.toBe(false)

      const expired = makeDb((call) =>
        call.target === "rpc:is_admin" ? { error: { code: "PGRST303", message: "JWT expired" } } : undefined
      )
      await expect(isMatchesFinanceStaffStrict(expired.db)).rejects.toMatchObject({ code: "PGRST303" })
    })
  })

  describe("filters, URLs, and safe CSV filenames", () => {
    it("normalizes searchParams and builds canonical URLs", () => {
      expect(parseAdminMatchesFilters({})).toEqual({ status: "all", q: "", sort: "priority" })
      expect(
        parseAdminMatchesFilters({
          status: "CLOSED_PENDING_TRANSFER",
          q: "  Ánh Dương  ",
          sort: "cap_desc",
        })
      ).toEqual({
        status: "closed_pending_transfer",
        q: "Ánh Dương",
        sort: "cap_desc",
      })
      expect(parseAdminMatchesFilters({ status: "bogus", sort: "bogus" })).toEqual({
        status: "all",
        q: "",
        sort: "priority",
      })

      const active = { status: "active" as const, q: "vùng cao", sort: "newest" as const }
      expect(hasActiveAdminMatchesFilters(active)).toBe(true)
      expect(countActiveAdminMatchesFilters(active)).toBe(3)
      expect(adminMatchesHref(active)).toBe("/admin/matches?status=active&q=v%C3%B9ng+cao&sort=newest")
      expect(adminMatchesExportHref(active)).toBe("/admin/matches/export?status=active&q=v%C3%B9ng+cao&sort=newest")
      expect(adminMatchesHref()).toBe("/admin/matches")
    })

    it("never interpolates raw q into export filenames", () => {
      expect(adminMatchesExportFilename()).toBe("give-tai-tro-doi-ung.csv")
      expect(
        adminMatchesExportFilename({
          status: "fulfilled",
          q: '"; rm -rf /; ../../secret',
          sort: "verified_desc",
        })
      ).toBe("give-tai-tro-doi-ung-fulfilled-tim-kiem-verified-desc.csv")
    })
  })

  describe("Vietnam timestamp and field validators", () => {
    it("parses YYYY-MM-DD in Asia/Ho_Chi_Minh with start/end boundaries and rejects impossible dates", () => {
      expect(parseVietnamMatchTimestamp("", "start")).toEqual({ ok: true, value: null })
      expect(parseVietnamMatchTimestamp("2026-12-10", "start")).toEqual({
        ok: true,
        value: "2026-12-09T17:00:00.000Z",
      })
      expect(parseVietnamMatchTimestamp("2026-12-10", "end")).toEqual({
        ok: true,
        value: "2026-12-10T16:59:59.000Z",
      })
      expect(parseVietnamMatchTimestamp("2026-12-10T09:30", "start")).toEqual({
        ok: true,
        value: "2026-12-10T02:30:00.000Z",
      })
      expect(parseVietnamMatchTimestamp("2026-12-10T09:30:00Z", "start")).toEqual({
        ok: true,
        value: "2026-12-10T09:30:00.000Z",
      })
      expect(parseVietnamMatchTimestamp("2026-02-30", "start").ok).toBe(false)
      expect(parseVietnamMatchTimestamp("2026-13-01", "end").ok).toBe(false)
      expect(parseVietnamMatchTimestamp("not-a-date", "start").ok).toBe(false)
    })

    it("validates sponsor name, tagline, cap upper bound, and hardened HTTPS-only URLs", () => {
      expect(MAX_SPONSOR_MATCH_CAP_VND).toBe(9_999_999_999_999)
      expect(SPONSOR_WEBSITE_URL_MAX).toBe(300)
      expect(SPONSOR_LOGO_URL_MAX).toBe(500)

      expect(validateSponsorName("A").ok).toBe(false)
      expect(validateSponsorName("Công ty\u0007 X").ok).toBe(false)
      expect(validateSponsorName("  Quỹ Hy Vọng  ")).toEqual({ ok: true, value: "Quỹ Hy Vọng" })

      expect(validateSponsorTagline("").ok).toBe(true)
      expect(validateSponsorTagline("x".repeat(161)).ok).toBe(false)

      expect(validateOptionalHttpsUrl("", "Website")).toEqual({ ok: true, value: null })
      expect(validateOptionalHttpsUrl("http://example.com", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("javascript:alert(1)", "Website").ok).toBe(false)
      // Userinfo / credentials
      expect(validateOptionalHttpsUrl("https://user:pass@example.vn", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://admin@example.vn", "Website").ok).toBe(false)
      // Explicit ports (including :443)
      expect(validateOptionalHttpsUrl("https://example.vn:8443/path", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://example.vn:443/path", "Website").ok).toBe(false)
      // Single-label, localhost, and internal/local domains
      expect(validateOptionalHttpsUrl("https://localhost/path", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://app.localhost/path", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://printer.local", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://metadata.google.internal/computeMetadata", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://router.home.arpa", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://host.localdomain", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://intranet", "Website").ok).toBe(false)
      // IPv4, numeric/hex/octal IP, and IPv6 literals
      expect(validateOptionalHttpsUrl("https://127.0.0.1/admin", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://169.254.169.254/latest/meta-data/", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://0x7f000001/", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://0177.0.0.1/", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://[::1]/", "Website").ok).toBe(false)
      // Whitespace, angle brackets, quotes, control chars
      expect(validateOptionalHttpsUrl("https://example.vn/a b", "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl('https://example.vn/"><script>', "Website").ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://example.vn/\u0007", "Website").ok).toBe(false)
      // Website max length 300 vs logo max length 500
      const over300 = `https://example.vn/${"a".repeat(282)}`
      expect(over300.length).toBe(301)
      expect(validateOptionalHttpsUrl(over300, "Website", { maxLength: SPONSOR_WEBSITE_URL_MAX }).ok).toBe(false)
      expect(validateOptionalHttpsUrl(over300, "Logo", { maxLength: SPONSOR_LOGO_URL_MAX, blockSvg: true }).ok).toBe(
        true
      )
      // SVG logo blocking (.svg, .svgz, /svg/, encoded %2esvg)
      expect(validateOptionalHttpsUrl("https://example.vn/logo.svg", "Logo", { blockSvg: true }).ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://example.vn/logo.svgz?v=1", "Logo", { blockSvg: true }).ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://example.vn/assets/svg/brand", "Logo", { blockSvg: true }).ok).toBe(false)
      expect(validateOptionalHttpsUrl("https://example.vn/logo%2esvg", "Logo", { blockSvg: true }).ok).toBe(false)
      // Valid public HTTPS URLs
      expect(
        validateOptionalHttpsUrl("https://example.vn/logo.png", "Logo", {
          maxLength: SPONSOR_LOGO_URL_MAX,
          blockSvg: true,
        })
      ).toEqual({
        ok: true,
        value: "https://example.vn/logo.png",
      })
    })
  })

  describe("summary, diacritic-insensitive search, priority sorting, and four-eyes guard", () => {
    const activeRow = makeRow({
      id: "m-active",
      campaign_id: CAMP_1,
      status: "active",
      match_cap_vnd: 50_000_000,
      matched_commitment_vnd: 20_000_000,
      updated_at: "2026-12-06T00:00:00.000Z",
    })
    const pendingRow = makeRow({
      id: "m-pending",
      campaign_id: CAMP_2,
      campaign_slug: "nuoc-sach-mien-tay",
      campaign_title: "Nước sạch miền Tây",
      sponsor_name: "Tập đoàn Bình Minh",
      status: "closed_pending_transfer",
      match_cap_vnd: 80_000_000,
      matched_commitment_vnd: 75_000_000,
      remaining_cap_vnd: 5_000_000,
      created_at: "2026-12-02T00:00:00.000Z",
      updated_at: "2026-12-07T00:00:00.000Z",
    })
    const fulfilledRow = makeRow({
      id: "m-fulfilled",
      campaign_id: CAMP_3,
      campaign_slug: "ao-am-ban-cao",
      campaign_title: "Áo ấm bản cao",
      sponsor_name: "Ngân hàng Xanh",
      status: "fulfilled",
      match_cap_vnd: 30_000_000,
      matched_commitment_vnd: 30_000_000,
      remaining_cap_vnd: 0,
      settlement_bank_transaction_id: TX_1,
      verified_amount_vnd: 30_000_000,
      eligible_at_fulfillment_vnd: 42_000_000,
      fulfilled_at: "2026-12-08T10:00:00.000Z",
      settlement_booked_at: "2026-12-08T09:00:00.000Z",
      reconciliation_note: "Đã đối soát UNC #123",
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-08T10:00:00.000Z",
    })
    const ownDraftRow = makeRow({
      id: "m-own-draft",
      campaign_id: CAMP_4,
      campaign_organizer_id: FINANCE_STAFF,
      status: "draft",
      match_cap_vnd: 100_000_000,
      matched_commitment_vnd: 0,
      created_at: "2026-12-09T00:00:00.000Z",
      updated_at: "2026-12-09T00:00:00.000Z",
    })

    it("computes KPI summary accurately and enforces four-eyes stripping of candidate transactions", () => {
      const wb = buildAdminMatchesWorkbench({
        rows: [activeRow, pendingRow, fulfilledRow, ownDraftRow],
        selfId: FINANCE_STAFF,
        now: TEST_NOW,
      })

      expect(wb.summary).toEqual({
        totalCount: 4,
        draftCount: 1,
        activeCount: 1,
        exhaustedActiveCount: 0,
        pausedCount: 0,
        pendingTransferCount: 1,
        fulfilledCount: 1,
        unreconciledFulfilledCount: 0,
        cancelledCount: 0,
        openCount: 3,
        openCommittedCapVnd: 130_000_000, // active (50M) + pending (80M), excluding draft
        openAccruedCommitmentVnd: 95_000_000, // active (20M) + pending (75M)
        totalVerifiedVnd: 30_000_000,
        selfOwnedOpenCount: 1,
      })

      const ownItem = wb.items.find((i) => i.match.id === "m-own-draft")!
      expect(ownItem.own).toBe(true)
      expect(ownItem.candidateTransactions).toEqual([])
    })

    it("sorts by priority, newest, cap_desc, verified_desc and searches diacritic-insensitively", () => {
      const wb = buildAdminMatchesWorkbench({
        rows: [fulfilledRow, ownDraftRow, activeRow, pendingRow],
        selfId: FINANCE_STAFF,
        now: TEST_NOW,
      })

      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "", sort: "priority" }).map((i) => i.match.id)
      ).toEqual(["m-pending", "m-active", "m-own-draft", "m-fulfilled"])
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "", sort: "newest" }).map((i) => i.match.id)
      ).toEqual(["m-own-draft", "m-fulfilled", "m-pending", "m-active"])
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "", sort: "cap_desc" }).map((i) => i.match.id)
      ).toEqual(["m-own-draft", "m-pending", "m-active", "m-fulfilled"])
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "", sort: "verified_desc" }).map((i) => i.match.id)
      ).toEqual(["m-fulfilled", "m-pending", "m-active", "m-own-draft"])

      // Diacritic-insensitive search matches "Tập đoàn Bình Minh" / "Nước sạch miền Tây"
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "tap doan binh minh", sort: "priority" }).map(
          (i) => i.match.id
        )
      ).toEqual(["m-pending"])
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "nuoc sach", sort: "priority" }).map((i) => i.match.id)
      ).toEqual(["m-pending"])
    })
  })

  describe("fetchAdminMatchesWorkbench & fetchAdminMatchesForExport", () => {
    it("loads RPC rows, give campaigns, and open VND unmatched_in transactions while excluding already-used settlements", async () => {
      const { db, calls } = makeDb((call) => {
        if (call.target === "rpc:list_admin_sponsor_matches") {
          return {
            data: [
              makeRow({ id: "m-1", campaign_id: CAMP_1, status: "closed_pending_transfer" }),
              makeRow({
                id: "m-2",
                campaign_id: CAMP_1,
                status: "fulfilled",
                settlement_bank_transaction_id: TX_1,
                verified_amount_vnd: 10_000_000,
              }),
            ],
          }
        }
        if (call.target === "campaigns") {
          return {
            data: [
              {
                id: CAMP_1,
                slug: "hoc-bong-vung-cao",
                title: "Học bổng",
                status: "live",
                organizer_id: OTHER_ORGANIZER,
              },
            ],
          }
        }
        if (call.target === "bank_transactions") {
          return {
            data: [
              {
                id: TX_1, // already used as settlement_bank_transaction_id -> excluded
                campaign_id: CAMP_1,
                provider_tx_id: "FT001",
                amount: "10000000",
                asset: "VND",
                booked_at: "2026-12-08T01:00:00Z",
                booked_date_only: false,
                description: "Old settled tx",
                counterparty_name: "Sponsor",
                counterparty_account_masked: "***123",
              },
              {
                id: TX_2,
                campaign_id: CAMP_1,
                provider_tx_id: "FT002",
                amount: "50000000",
                asset: "VND",
                booked_at: "2026-12-09T01:00:00Z",
                booked_date_only: false,
                description: "Tai tro doi ung 1:1",
                counterparty_name: "CONG TY ANH DUONG",
                counterparty_account_masked: "***999",
              },
            ],
          }
        }
        return undefined
      })

      const wb = await fetchAdminMatchesWorkbench(db, FINANCE_STAFF)
      expect(calls.map((c) => c.target)).toEqual(["rpc:list_admin_sponsor_matches", "campaigns", "bank_transactions"])
      const pending = wb.items.find((i) => i.match.id === "m-1")!
      expect(pending.candidateTransactions.map((t) => t.id)).toEqual([TX_2])
      expect(pending.candidateTransactions[0]?.amount).toBe(50_000_000)
      expect(wb.campaignOptions[0]?.hasOpenMatch).toBe(true)

      const exportDb = makeDb((call) =>
        call.target === "rpc:list_admin_sponsor_matches" ? { data: [makeRow()] } : undefined
      )
      const exportWb = await fetchAdminMatchesForExport(exportDb.db, FINANCE_STAFF)
      expect(exportDb.calls.map((c) => c.target)).toEqual(["rpc:list_admin_sponsor_matches"])
      expect(exportWb.items).toHaveLength(1)
    })
  })

  describe("CSV export & DDE formula neutralization", () => {
    it("neutralizes =, +, -, @, tab, CR, LF including after leading whitespace/Cc/Cf and never leaks organizer UUIDs", () => {
      expect(neutralizeMatchesCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)")
      expect(neutralizeMatchesCsvCell("  \u200B+cmd|' /C calc'!A0")).toBe("'  \u200B+cmd|' /C calc'!A0")
      expect(neutralizeMatchesCsvCell("\n@evil")).toBe("'\n@evil")
      expect(neutralizeMatchesCsvCell("\t-100")).toBe("'\t-100")
      expect(neutralizeMatchesCsvCell("Bình thường")).toBe("Bình thường")

      const wb = buildAdminMatchesWorkbench({
        rows: [
          makeRow({
            id: "m-csv-1",
            campaign_organizer_id: "99999999-9999-4999-8999-999999999999",
            sponsor_name: '=HYPERLINK("https://evil.test","Click")',
            reconciliation_note: "\n+Đối soát xong",
            verified_amount_vnd: 25_000_000,
          }),
        ],
        selfId: FINANCE_STAFF,
        now: TEST_NOW,
      })

      const csv = buildAdminMatchesCsv(wb.items)
      expect(csv.startsWith("\uFEFF")).toBe(true)
      expect(csv).toContain("\r\n")
      expect(csv.slice(1).split("\r\n")[0]).toBe(ADMIN_MATCHES_CSV_HEADERS.join(","))
      expect(csv).toContain('"\'=HYPERLINK(""https://evil.test"",""Click"")"')
      expect(csv).toContain('"\'\n+Đối soát xong"')
      expect(csv).not.toContain("99999999-9999-4999-8999-999999999999")
    })
  })

  describe("CSR parity: exhausted-cap active & unreconciled fulfilled anomalies (DOS/Give#956)", () => {
    it("normalizes remaining_cap_vnd and verified_amount_vnd strictly without falsely marking null/malformed rows", () => {
      const exhaustedRaw = normalizeAdminSponsorMatchRow({
        ...makeRow({ id: "m-exh", status: "active" }),
        remaining_cap_vnd: "0",
      })
      expect(exhaustedRaw.remaining_cap_vnd).toBe(0)
      expect(isExhaustedActiveAdminMatch(exhaustedRaw)).toBe(true)

      for (const badRemaining of [null, undefined, "", "   ", "bad", Number.NaN, -50, Number.POSITIVE_INFINITY]) {
        const malformed = normalizeAdminSponsorMatchRow({
          ...makeRow({ id: "m-bad-rem", status: "active" }),
          remaining_cap_vnd: badRemaining,
        })
        expect(malformed.remaining_cap_vnd).toBeNull()
        expect(isExhaustedActiveAdminMatch(malformed)).toBe(false)
      }

      const reconciledZero = normalizeAdminSponsorMatchRow({
        ...makeRow({ id: "m-zero", status: "fulfilled" }),
        verified_amount_vnd: "0",
      })
      expect(reconciledZero.verified_amount_vnd).toBe(0)
      expect(isReconciledFulfilledAdminMatch(reconciledZero)).toBe(true)
      expect(isUnreconciledFulfilledAdminMatch(reconciledZero)).toBe(false)

      for (const badVerified of [null, undefined, "", "   ", "bad", Number.NaN, -1, Number.POSITIVE_INFINITY]) {
        const unreconciled = normalizeAdminSponsorMatchRow({
          ...makeRow({ id: "m-unrec", status: "fulfilled" }),
          verified_amount_vnd: badVerified,
        })
        expect(unreconciled.verified_amount_vnd).toBeNull()
        expect(isReconciledFulfilledAdminMatch(unreconciled)).toBe(false)
        expect(isUnreconciledFulfilledAdminMatch(unreconciled)).toBe(true)
      }
    })

    it("separates bank-verified settled counts/totals from unreconciled anomalies and preserves explicit 0 ₫", () => {
      const openActive = makeRow({
        id: "m-open-active",
        campaign_id: CAMP_1,
        status: "active",
        match_cap_vnd: 50_000_000,
        matched_commitment_vnd: 20_000_000,
        remaining_cap_vnd: 30_000_000,
        updated_at: "2026-12-06T00:00:00.000Z",
      })
      const exhaustedActive = makeRow({
        id: "m-exhausted-active",
        campaign_id: CAMP_2,
        status: "active",
        match_cap_vnd: 40_000_000,
        matched_commitment_vnd: 40_000_000,
        remaining_cap_vnd: 0,
        updated_at: "2026-12-05T00:00:00.000Z",
      })
      const pendingTransfer = makeRow({
        id: "m-pending",
        campaign_id: CAMP_3,
        status: "closed_pending_transfer",
        match_cap_vnd: 10_000_000,
        matched_commitment_vnd: 8_000_000,
        remaining_cap_vnd: 2_000_000,
        updated_at: "2026-12-04T00:00:00.000Z",
      })
      const reconciledSettled = makeRow({
        id: "m-reconciled",
        campaign_id: CAMP_4,
        status: "fulfilled",
        match_cap_vnd: 30_000_000,
        matched_commitment_vnd: 30_000_000,
        remaining_cap_vnd: 0,
        settlement_bank_transaction_id: TX_1,
        verified_amount_vnd: 30_000_000,
        fulfilled_at: "2026-12-08T10:00:00.000Z",
        updated_at: "2026-12-08T10:00:00.000Z",
      })
      const reconciledZero = makeRow({
        id: "m-reconciled-zero",
        campaign_id: CAMP_4,
        status: "fulfilled",
        match_cap_vnd: 15_000_000,
        matched_commitment_vnd: 0,
        remaining_cap_vnd: 15_000_000,
        settlement_bank_transaction_id: TX_2,
        verified_amount_vnd: 0,
        fulfilled_at: "2026-12-07T10:00:00.000Z",
        updated_at: "2026-12-07T10:00:00.000Z",
      })
      const unreconciledFulfilled = makeRow({
        id: "m-unreconciled-fulfilled",
        campaign_id: CAMP_4,
        status: "fulfilled",
        match_cap_vnd: 25_000_000,
        matched_commitment_vnd: 25_000_000,
        remaining_cap_vnd: 0,
        settlement_bank_transaction_id: null,
        verified_amount_vnd: null,
        fulfilled_at: "2026-12-09T10:00:00.000Z",
        updated_at: "2026-12-09T10:00:00.000Z",
      })

      const wb = buildAdminMatchesWorkbench({
        rows: [reconciledSettled, openActive, reconciledZero, unreconciledFulfilled, exhaustedActive, pendingTransfer],
        selfId: FINANCE_STAFF,
        now: TEST_NOW,
      })

      expect(wb.summary).toEqual({
        totalCount: 6,
        draftCount: 0,
        activeCount: 2,
        exhaustedActiveCount: 1,
        pausedCount: 0,
        pendingTransferCount: 1,
        fulfilledCount: 2, // reconciledSettled (30M) + reconciledZero (0 ₫); excludes unreconciledFulfilled!
        unreconciledFulfilledCount: 1,
        cancelledCount: 0,
        openCount: 3,
        openCommittedCapVnd: 100_000_000, // 50M + 40M + 10M
        openAccruedCommitmentVnd: 68_000_000, // 20M + 40M + 8M
        totalVerifiedVnd: 30_000_000,
        selfOwnedOpenCount: 0,
      })

      const byId = new Map(wb.items.map((item) => [item.match.id, item]))
      expect(byId.get("m-exhausted-active")?.isExhaustedActive).toBe(true)
      expect(adminSponsorMatchStatusLabel(byId.get("m-exhausted-active")!)).toBe("Đã chạm trần đối ứng")
      expect(byId.get("m-open-active")?.isExhaustedActive).toBe(false)
      expect(adminSponsorMatchStatusLabel(byId.get("m-open-active")!)).toBe("Đang đối ứng")
      expect(byId.get("m-reconciled")?.isReconciledFulfilled).toBe(true)
      expect(adminSponsorMatchStatusLabel(byId.get("m-reconciled")!)).toBe("Đã đối soát sao kê")
      expect(byId.get("m-reconciled-zero")?.isReconciledFulfilled).toBe(true)
      expect(byId.get("m-reconciled-zero")?.isUnreconciledFulfilled).toBe(false)
      expect(adminSponsorMatchStatusLabel(byId.get("m-reconciled-zero")!)).toBe("Đã đối soát sao kê")
      expect(byId.get("m-unreconciled-fulfilled")?.isReconciledFulfilled).toBe(false)
      expect(byId.get("m-unreconciled-fulfilled")?.isUnreconciledFulfilled).toBe(true)
      expect(adminSponsorMatchStatusLabel(byId.get("m-unreconciled-fulfilled")!)).toBe("Chờ đối soát")

      // Priority sort surfaces pending_transfer -> unreconciled fulfilled -> exhausted active -> open active -> reconciled fulfilled
      expect(
        filterAndSortAdminMatches(wb.items, { status: "all", q: "", sort: "priority" }).map((i) => i.match.id)
      ).toEqual([
        "m-pending",
        "m-unreconciled-fulfilled",
        "m-exhausted-active",
        "m-open-active",
        "m-reconciled",
        "m-reconciled-zero",
      ])

      // verified_desc sort ranks reconciled 30M > explicit reconciled 0 ₫ > unreconciled/open (-1)
      const verifiedOrder = filterAndSortAdminMatches(wb.items, {
        status: "all",
        q: "",
        sort: "verified_desc",
      }).map((i) => i.match.id)
      expect(verifiedOrder.slice(0, 2)).toEqual(["m-reconciled", "m-reconciled-zero"])
      expect(verifiedOrder.indexOf("m-reconciled-zero")).toBeLessThan(verifiedOrder.indexOf("m-unreconciled-fulfilled"))
    })

    it("exports accurate CSV status labels and verified/remaining cells without misreporting unreconciled rows", () => {
      const wb = buildAdminMatchesWorkbench({
        rows: [
          makeRow({
            id: "m-exh-csv",
            status: "active",
            remaining_cap_vnd: 0,
            matched_commitment_vnd: 50_000_000,
            verified_amount_vnd: 99_000_000, // stray value on non-fulfilled row must NOT export as verified
          }),
          makeRow({
            id: "m-null-rem-csv",
            status: "active",
            remaining_cap_vnd: null,
          }),
          makeRow({
            id: "m-unrec-csv",
            status: "fulfilled",
            verified_amount_vnd: null,
            remaining_cap_vnd: 0,
          }),
          makeRow({
            id: "m-zero-csv",
            status: "fulfilled",
            verified_amount_vnd: 0,
            remaining_cap_vnd: 50_000_000,
          }),
        ],
        selfId: FINANCE_STAFF,
        now: TEST_NOW,
      })

      const lines = buildAdminMatchesCsv(wb.items).slice(1).trimEnd().split("\r\n")
      expect(lines).toHaveLength(5)
      const statusCol = ADMIN_MATCHES_CSV_HEADERS.indexOf("Trạng thái đợt")
      const remainingCol = ADMIN_MATCHES_CSV_HEADERS.indexOf("Hạn mức còn lại (VND)")
      const verifiedCol = ADMIN_MATCHES_CSV_HEADERS.indexOf("Thực nhận đã đối soát (VND)")

      const exhCols = lines[1]!.split(",")
      expect(exhCols[statusCol]).toBe("Đã chạm trần đối ứng")
      expect(exhCols[remainingCol]).toBe("0")
      expect(exhCols[verifiedCol]).toBe("")

      const nullRemCols = lines[2]!.split(",")
      expect(nullRemCols[statusCol]).toBe("Đang đối ứng")
      expect(nullRemCols[remainingCol]).toBe("")

      const unrecCols = lines[3]!.split(",")
      expect(unrecCols[statusCol]).toBe("Chờ đối soát")
      expect(unrecCols[verifiedCol]).toBe("")

      const zeroCols = lines[4]!.split(",")
      expect(zeroCols[statusCol]).toBe("Đã đối soát sao kê")
      expect(zeroCols[verifiedCol]).toBe("0")
    })

    it("flags expired active rounds strictly after ends_at while keeping exact ends_at and unbounded rounds unflagged (DOS/Give#1410)", () => {
      const endsAt = "2026-01-31T23:59:59.000Z"
      const endsAtMs = Date.parse(endsAt)
      const activeBounded = makeRow({
        status: "active",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: endsAt,
      })
      expect(isExpiredActiveAdminMatch(activeBounded, endsAtMs - 1)).toBe(false)
      expect(isExpiredActiveAdminMatch(activeBounded, endsAtMs)).toBe(false)
      expect(isExpiredActiveAdminMatch(activeBounded, endsAtMs + 1)).toBe(true)
      expect(isExpiredActiveAdminMatch(makeRow({ status: "active", ends_at: null }), endsAtMs + 1)).toBe(false)
      expect(
        isExpiredActiveAdminMatch(makeRow({ status: "closed_pending_transfer", ends_at: endsAt }), endsAtMs + 1)
      ).toBe(false)
    })
  })
})
