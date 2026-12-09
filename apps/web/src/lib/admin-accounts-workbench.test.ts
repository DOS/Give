import { describe, expect, it } from "vitest"

import {
  ADMIN_ACCOUNTS_CSV_HEADERS,
  ADMIN_ACCOUNTS_MAX_QUERY_LENGTH,
  adminAccountsExportFilename,
  adminAccountsExportHref,
  adminAccountsHref,
  buildAdminAccountsCsv,
  buildAdminAccountsWorkbench,
  countActiveAdminAccountsFilters,
  DEFAULT_ADMIN_ACCOUNTS_FILTERS,
  fetchAdminAccountsWorkbench,
  filterAndSortAdminAccounts,
  hasActiveAdminAccountsFilters,
  isAdminAccountsStaffStrict,
  parseAdminAccountsFilters,
} from "@/lib/admin-accounts-workbench"
import type { Db } from "@/lib/campaigns"
import { FINANCE_ROLES, type AccountForReview, type CampaignRef } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call } from "@/test/fake-db"

const STAFF_ID = "11111111-1111-4111-8111-111111111111"
const ORG_1 = "22222222-2222-4222-8222-222222222222"
const ORG_2 = "33333333-3333-4333-8333-333333333333"
const ORG_3 = "44444444-4444-4444-8444-444444444444"
const CAMP_1 = "55555555-5555-4555-8555-555555555555"

const NOW = new Date("2026-12-10T12:00:00.000Z")

function makeAccount(overrides: Partial<AccountForReview> & { id: string }): AccountForReview {
  return {
    owner_user_id: ORG_1,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: "https://vcbdigibank.vietcombank.com.vn/sao-ke/001",
    verification_status: "pending",
    verification_code: "XM-SECRET-9999",
    review_note: null,
    verified_at: null,
    created_at: "2026-12-05T12:00:00.000Z",
    updated_at: "2026-12-05T12:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: ORG_1,
      kind: "individual",
      legal_name: "Nguyễn Thị Đào",
      display_name: "Quỹ Ánh Sáng",
      phone: "0909111222",
      verification_status: "verified",
    },
    ...overrides,
  }
}

describe("parseAdminAccountsFilters and URL helpers", () => {
  it("parses valid filters and falls back safely on invalid values", () => {
    expect(parseAdminAccountsFilters()).toEqual(DEFAULT_ADMIN_ACCOUNTS_FILTERS)
    expect(
      parseAdminAccountsFilters({
        status: "READY",
        kind: "transparent_charity",
        q: "  Vietcombank  ",
        sort: "newest",
      })
    ).toEqual({
      status: "ready",
      kind: "transparent_charity",
      q: "Vietcombank",
      sort: "newest",
    })

    expect(
      parseAdminAccountsFilters({
        status: ["blocked", "verified"],
        kind: "invalid_kind",
        q: "x".repeat(200),
        sort: "drop_table",
      })
    ).toEqual({
      status: "blocked",
      kind: "all",
      q: "x".repeat(ADMIN_ACCOUNTS_MAX_QUERY_LENGTH),
      sort: "oldest",
    })
  })

  it("builds clean page hrefs, export hrefs, active counts, and safe filenames", () => {
    expect(hasActiveAdminAccountsFilters(DEFAULT_ADMIN_ACCOUNTS_FILTERS)).toBe(false)
    expect(countActiveAdminAccountsFilters(DEFAULT_ADMIN_ACCOUNTS_FILTERS)).toBe(0)
    expect(adminAccountsHref()).toBe("/admin/accounts")
    expect(adminAccountsExportHref()).toBe("/admin/accounts/export")
    expect(adminAccountsExportFilename()).toBe("give-xac-minh-tai-khoan-nhan.csv")

    const active = {
      status: "blocked" as const,
      kind: "standard" as const,
      q: "Nguyễn Đào",
      sort: "status" as const,
    }
    expect(hasActiveAdminAccountsFilters(active)).toBe(true)
    expect(countActiveAdminAccountsFilters(active)).toBe(4)
    const expectedQs = new URLSearchParams({
      status: "blocked",
      kind: "standard",
      q: "Nguyễn Đào",
      sort: "status",
    }).toString()
    expect(adminAccountsHref(active)).toBe(`/admin/accounts?${expectedQs}`)
    expect(adminAccountsExportHref(active)).toBe(`/admin/accounts/export?${expectedQs}`)
    expect(adminAccountsExportFilename(active)).toBe(
      "give-xac-minh-tai-khoan-nhan-blocked-standard-tim-kiem-status.csv"
    )
  })
})

describe("buildAdminAccountsWorkbench & KPI summary", () => {
  it("computes pending, ready, blocked, four-eyes self-owned, reviewed counts, and oldest wait days", () => {
    const readyAcc = makeAccount({
      id: "acc-ready",
      created_at: "2026-12-03T12:00:00.000Z", // 7 days
      verification_code: "XM-READY-1111",
    })
    const blockedUnverifiedOrg = makeAccount({
      id: "acc-blocked-org",
      owner_user_id: ORG_2,
      created_at: "2026-12-01T12:00:00.000Z", // 9 days (oldest)
      organizer: {
        user_id: ORG_2,
        kind: "individual",
        legal_name: "Trần Văn Bình",
        display_name: "Trần Bình",
        phone: null,
        verification_status: "pending",
      },
      account_name: "TRAN VAN BINH",
    })
    const blockedMismatch = makeAccount({
      id: "acc-blocked-name",
      owner_user_id: ORG_3,
      created_at: "2026-12-09T12:00:00.000Z", // 1 day
      account_name: "NGUOI KHAC",
      organizer: {
        user_id: ORG_3,
        kind: "organization",
        legal_name: "Quỹ Trẻ Em",
        display_name: "Quỹ Trẻ Em",
        phone: null,
        verification_status: "verified",
      },
    })
    const ownPending = makeAccount({
      id: "acc-own",
      owner_user_id: STAFF_ID,
      created_at: "2026-12-08T12:00:00.000Z", // 2 days
      account_name: "NHAN VIEN TAI CHINH",
      organizer: {
        user_id: STAFF_ID,
        kind: "individual",
        legal_name: "Nhân viên Tài chính",
        display_name: "Nhân viên Tài chính",
        phone: null,
        verification_status: "verified",
      },
    })
    const verifiedAcc = makeAccount({
      id: "acc-verified",
      verification_status: "verified",
      verified_at: "2026-12-06T09:00:00.000Z",
      bindings: [{ id: "bind-1", campaign_id: CAMP_1, bound_at: "2026-12-06T10:00:00.000Z", released_at: null }],
    })
    const rejectedAcc = makeAccount({
      id: "acc-rejected",
      verification_status: "rejected",
      review_note: "Không thấy giao dịch",
    })
    const disabledAcc = makeAccount({
      id: "acc-disabled",
      verification_status: "disabled",
      owner_user_id: STAFF_ID,
      review_note: "Đóng theo yêu cầu",
    })

    const refs = new Map<string, CampaignRef>([
      [CAMP_1, { id: CAMP_1, slug: "nuoi-em", title: "Nuôi Em Vùng Cao", status: "live" }],
    ])

    const wb = buildAdminAccountsWorkbench({
      pending: [readyAcc, blockedUnverifiedOrg, blockedMismatch, ownPending],
      reviewed: [verifiedAcc, rejectedAcc, disabledAcc, readyAcc], // duplicate id should dedupe
      refs,
      selfId: STAFF_ID,
      now: NOW,
    })

    expect(wb.summary).toEqual({
      totalCount: 7,
      pendingCount: 4,
      readyToVerifyCount: 1,
      blockedPendingCount: 2,
      selfOwnedCount: 2,
      selfOwnedPendingCount: 1,
      verifiedCount: 1,
      rejectedCount: 1,
      disabledCount: 1,
      oldestPendingWaitDays: 9,
    })

    const ownItem = wb.items.find((i) => i.account.id === "acc-own")
    expect(ownItem?.own).toBe(true)
    expect(ownItem?.isReadyToVerify).toBe(false)
    expect(ownItem?.isBlockedPending).toBe(false)

    const verifiedItem = wb.items.find((i) => i.account.id === "acc-verified")
    expect(verifiedItem?.boundCampaign?.title).toBe("Nuôi Em Vùng Cao")
    expect(verifiedItem?.pendingWaitDays).toBeNull()
  })

  it("returns null oldestPendingWaitDays when there are no pending accounts", () => {
    const wb = buildAdminAccountsWorkbench({
      pending: [],
      reviewed: [makeAccount({ id: "acc-1", verification_status: "verified" })],
      refs: new Map(),
      selfId: STAFF_ID,
      now: NOW,
    })
    expect(wb.summary.pendingCount).toBe(0)
    expect(wb.summary.oldestPendingWaitDays).toBeNull()
  })
})

describe("filterAndSortAdminAccounts", () => {
  const refs = new Map<string, CampaignRef>([
    [CAMP_1, { id: CAMP_1, slug: "hoc-bong-vung-cao", title: "Học bổng Vùng Cao", status: "live" }],
  ])

  const wb = buildAdminAccountsWorkbench({
    pending: [
      makeAccount({
        id: "a-ready-old",
        bank_bin: "970436",
        account_number: "001100999888",
        account_name: "NGUYEN THI DAO",
        account_kind: "transparent_charity",
        created_at: "2026-12-01T10:00:00.000Z",
        updated_at: "2026-12-01T10:00:00.000Z",
      }),
      makeAccount({
        id: "b-blocked-new",
        bank_bin: "970418",
        account_number: "1234567890",
        account_name: "TEN LECH",
        account_kind: "standard",
        created_at: "2026-12-09T10:00:00.000Z",
        updated_at: "2026-12-09T10:00:00.000Z",
        organizer: {
          user_id: ORG_2,
          kind: "individual",
          legal_name: "Lê Minh Hoàng",
          display_name: "Quỹ Hi Vọng",
          phone: null,
          verification_status: "verified",
        },
      }),
      makeAccount({
        id: "c-own-mid",
        owner_user_id: STAFF_ID,
        bank_bin: "970407",
        account_number: "1903111222333",
        account_name: "STAFF NAME",
        account_kind: "standard",
        created_at: "2026-12-05T10:00:00.000Z",
        updated_at: "2026-12-05T10:00:00.000Z",
        organizer: {
          user_id: STAFF_ID,
          kind: "individual",
          legal_name: "Staff Name",
          display_name: "Staff Name",
          phone: null,
          verification_status: "verified",
        },
      }),
    ],
    reviewed: [
      makeAccount({
        id: "d-verified",
        bank_bin: "970422",
        account_number: "8888999900",
        account_kind: "transparent_charity",
        verification_status: "verified",
        verified_at: "2026-12-06T10:00:00.000Z",
        created_at: "2026-12-02T10:00:00.000Z",
        updated_at: "2026-12-08T10:00:00.000Z",
        bindings: [{ id: "b1", campaign_id: CAMP_1, bound_at: "2026-12-06T11:00:00.000Z", released_at: null }],
      }),
      makeAccount({
        id: "e-rejected",
        verification_status: "rejected",
        created_at: "2026-12-03T10:00:00.000Z",
        updated_at: "2026-12-07T10:00:00.000Z",
      }),
      makeAccount({
        id: "f-disabled",
        verification_status: "disabled",
        created_at: "2026-12-04T10:00:00.000Z",
        updated_at: "2026-12-09T11:00:00.000Z",
      }),
    ],
    refs,
    selfId: STAFF_ID,
    now: NOW,
  })

  it("filters by status and kind", () => {
    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, status: "ready" }).map(
        (i) => i.account.id
      )
    ).toEqual(["a-ready-old"])

    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, status: "blocked" }).map(
        (i) => i.account.id
      )
    ).toEqual(["b-blocked-new"])

    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, status: "pending" }).map(
        (i) => i.account.id
      )
    ).toEqual(["a-ready-old", "c-own-mid", "b-blocked-new"])

    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, kind: "standard" }).map(
        (i) => i.account.id
      )
    ).toEqual(["c-own-mid", "b-blocked-new"])
  })

  it("searches bank/BIN, account number, account name, organizer display/legal name, and campaign title", () => {
    const search = (q: string) =>
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, q }).map((i) => i.account.id)

    expect(search("970418")).toEqual(["b-blocked-new"])
    expect(search("BIDV")).toEqual(["b-blocked-new"])
    expect(search("1903-111 222")).toEqual(["c-own-mid"])
    expect(search("le minh hoang")).toEqual(["b-blocked-new"])
    expect(search("quy hi vong")).toEqual(["b-blocked-new"])
    expect(search("hoc bong vung cao")).toEqual(["d-verified"])
    expect(search("khong-ton-tai")).toEqual([])
  })

  it("sorts by oldest, newest, and status priority", () => {
    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, sort: "oldest" }).map(
        (i) => i.account.id
      )
    ).toEqual(["a-ready-old", "d-verified", "e-rejected", "f-disabled", "c-own-mid", "b-blocked-new"])

    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, sort: "newest" }).map(
        (i) => i.account.id
      )
    ).toEqual(["b-blocked-new", "c-own-mid", "f-disabled", "e-rejected", "d-verified", "a-ready-old"])

    expect(
      filterAndSortAdminAccounts(wb.items, { ...DEFAULT_ADMIN_ACCOUNTS_FILTERS, sort: "status" }).map(
        (i) => i.account.id
      )
    ).toEqual(["a-ready-old", "b-blocked-new", "c-own-mid", "d-verified", "e-rejected", "f-disabled"])
  })
})

describe("fetchAdminAccountsWorkbench & strict RBAC", () => {
  it("checks FINANCE_ROLES strictly and throws on RPC error", async () => {
    const calls: Call[] = []
    const dbOk = fakeDb((call) => (call.target === "rpc:is_admin" ? { data: true } : undefined), calls) as unknown as Db
    expect(await isAdminAccountsStaffStrict(dbOk)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])

    const dbErr = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isAdminAccountsStaffStrict(dbErr)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("loads pending, reviewed, and active campaign refs through caller db", async () => {
    const calls: Call[] = []
    const pendingRow = makeAccount({
      id: "acc-p1",
      verification_status: "pending",
    })
    const reviewedRow = makeAccount({
      id: "acc-v1",
      verification_status: "verified",
      bindings: [{ id: "b1", campaign_id: CAMP_1, bound_at: "2026-12-06T00:00:00.000Z", released_at: null }],
    })
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts") {
        const eqArgs = op(call, "eq")
        if (eqArgs && eqArgs[0] === "verification_status" && eqArgs[1] === "pending") {
          return { data: [pendingRow] }
        }
        return { data: [reviewedRow] }
      }
      if (call.target === "campaigns") {
        return { data: [{ id: CAMP_1, slug: "camp-1", title: "Chiến dịch 1", status: "live" }] }
      }
      return { data: [] }
    }, calls) as unknown as Db

    const wb = await fetchAdminAccountsWorkbench(db, STAFF_ID, { now: NOW })
    expect(wb.summary.pendingCount).toBe(1)
    expect(wb.summary.verifiedCount).toBe(1)
    expect(wb.items.find((i) => i.account.id === "acc-v1")?.boundCampaign?.title).toBe("Chiến dịch 1")
    expect(calls.map((c) => c.target)).toEqual(["receiving_accounts", "receiving_accounts", "campaigns"])
  })
})

describe("buildAdminAccountsCsv", () => {
  it("emits UTF-8 BOM, RFC-4180 quoting, neutralizes all formula triggers (=, +, -, @, \\t, \\r, \\n), and NEVER leaks verification_code", () => {
    const refs = new Map<string, CampaignRef>([
      [CAMP_1, { id: CAMP_1, slug: "test", title: "\nQuỹ nguy hiểm", status: "live" }],
    ])

    const wb = buildAdminAccountsWorkbench({
      pending: [
        makeAccount({
          id: "acc-sec-1",
          account_name: "=SUM(1,2)",
          verification_code: "XM-TOP-SECRET-7777",
          review_note: '@CMD("calc"), "trích dẫn"',
          bindings: [{ id: "b1", campaign_id: CAMP_1, bound_at: "2026-12-05T00:00:00.000Z", released_at: null }],
          organizer: {
            user_id: ORG_1,
            kind: "individual",
            legal_name: "+Nguyen Van A",
            display_name: "-Quỹ Thử Nghiệm",
            phone: "0909888777",
            verification_status: "verified",
          },
        }),
        makeAccount({
          id: "acc-sec-2",
          account_name: "\tTabAccount",
          verification_code: "XM-NEVER-EXPORT-8888",
          review_note: "\rReturnNote",
          organizer: {
            user_id: ORG_2,
            kind: "individual",
            legal_name: "Bình Thường",
            display_name: "Bình Thường",
            phone: null,
            verification_status: "pending",
          },
        }),
      ],
      reviewed: [],
      refs,
      selfId: STAFF_ID,
      now: NOW,
    })

    const csv = buildAdminAccountsCsv(wb.items)

    // UTF-8 BOM + CRLF
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const body = csv.slice(1)
    const lines = body.split("\r\n")
    expect(lines[0]).toBe(ADMIN_ACCOUNTS_CSV_HEADERS.join(","))

    // Formula neutralization across =, +, -, @, \t, \r, \n
    expect(body).toContain("'=SUM(1,2)")
    expect(body).toContain("'+Nguyen Van A")
    expect(body).toContain("'-Quỹ Thử Nghiệm")
    expect(body).toContain('"\'@CMD(""calc""), ""trích dẫn"""')
    expect(body).toContain("'\tTabAccount")
    expect(body).toContain('"\'\rReturnNote"')
    expect(body).toContain('"\'\nQuỹ nguy hiểm"')

    // SECURITY INVARIANT: verification_code and organizer phone must NEVER appear in CSV
    expect(body).not.toContain("XM-TOP-SECRET-7777")
    expect(body).not.toContain("XM-NEVER-EXPORT-8888")
    expect(body).not.toContain("verification_code")
    expect(body).not.toContain("0909888777")
  })
})
