import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  MY_CONTRIBUTION_EXPORT_BATCH_SIZE,
  MY_CONTRIBUTION_EXPORT_MAX_ROWS,
  type MyContributionExportRow,
} from "@/lib/my-contributions"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))

const { GET } = await import("./route")

function makeRow(
  overrides: Partial<MyContributionExportRow> & { id: string; reference_code: string }
): MyContributionExportRow {
  return {
    kind: "donation",
    campaign_id: CAMPAIGN,
    intended_amount: 200_000,
    received_amount: 200_000,
    status: "received",
    created_at: "2026-11-10T04:00:00.000Z",
    campaign: { slug: "bua-trua", title: "Bữa trưa cho em", status: "live" },
    ...overrides,
  }
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

beforeEach(() => {
  state.session = {
    user: { id: USER, email: "donor@example.vn", name: "Nguyễn Minh" },
    accessToken: "donor-jwt",
  }
  state.handler = () => undefined
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("GET /me/contributions/export (DOS/Give#379)", () => {
  it("returns 401 with strict private no-store headers when signed out without touching DB", async () => {
    state.session = null
    const req = new NextRequest("https://give.vn/me/contributions/export")
    const res = await GET(req)

    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("exports only caller's filtered contributions with UTF-8 BOM, DDE neutralization, explicit selects, and private headers", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: [
            makeRow({
              id: "row-1",
              reference_code: "GV202601",
              campaign: { slug: "bua-trua", title: "=SUM(A1:A2)", status: "live" },
              intended_amount: 300_000,
              received_amount: 300_000,
              status: "received",
            }),
            makeRow({
              id: "row-2",
              kind: "pledge",
              reference_code: "GVBK0002",
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
              intended_amount: 500_000,
              received_amount: 500_000,
              status: "paid",
              created_at: "2026-11-09T04:00:00.000Z",
            }),
            // Replaced older cancelled pledge on same campaign should be omitted
            makeRow({
              id: "row-3",
              kind: "pledge",
              reference_code: "GVBKOLD1",
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
              intended_amount: 400_000,
              received_amount: 0,
              status: "cancelled",
              created_at: "2026-11-08T04:00:00.000Z",
            }),
            // Suspended campaign should NOT leak statement URL
            makeRow({
              id: "row-4",
              reference_code: "GV202604",
              campaign: { slug: "bi-tam-dung", title: "@Chiến dịch tạm dừng", status: "suspended" },
              intended_amount: 100_000,
              received_amount: 0,
              status: "awaiting_transfer",
              created_at: "2026-11-07T04:00:00.000Z",
            }),
          ],
        }
      }
      return undefined
    }

    const req = new NextRequest("https://give.vn/me/contributions/export?type=give&status=matched&year=2026")
    const res = await GET(req)

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="give-lich-su-ung-ho-2026-give-matched.csv"'
    )
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["donor-jwt"])

    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(contribCall?.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(contribCall?.ops).toContainEqual(["eq", "kind", "donation"])
    expect(contribCall?.ops).toContainEqual(["in", "status", ["received", "paid"]])
    expect(contribCall?.ops).toContainEqual(["gte", "created_at", "2025-12-31T17:00:00.000Z"])
    expect(contribCall?.ops).toContainEqual(["lt", "created_at", "2026-12-31T17:00:00.000Z"])

    const selectArg = String(op(contribCall, "select")?.[0] ?? "")
    expect(selectArg).not.toContain("*")
    expect(selectArg).not.toContain("shipping_address")
    expect(selectArg).not.toContain("guest_email")

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    expect(body).toContain("'=SUM(A1:A2)")
    expect(body).toContain("'@Chiến dịch tạm dừng")
    expect(body).toContain("/campaigns/bua-trua/statement")
    expect(body).toContain("/campaigns/den-go/statement")
    expect(body).not.toContain("/campaigns/bi-tam-dung/statement")
    expect(body).not.toContain("GVBKOLD1")
  })

  it("paginates via deterministic (created_at DESC, id DESC) keyset cursor and sets X-Export-Truncated above 5,000 rows", async () => {
    const batchSize = MY_CONTRIBUTION_EXPORT_BATCH_SIZE
    let batchNum = 0
    state.handler = (call) => {
      if (call.target === "contributions") {
        batchNum += 1
        const rows = Array.from({ length: batchSize + 1 }, (_, i) => {
          const seq = (batchNum - 1) * batchSize + i + 1
          const ts = new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - seq * 1000).toISOString()
          return makeRow({
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            reference_code: `GV${String(seq).padStart(6, "0")}`,
            created_at: ts,
          })
        })
        return { data: rows }
      }
      return undefined
    }

    const req = new NextRequest("https://give.vn/me/contributions/export")
    const res = await GET(req)

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-truncated")).toBe("true")

    const contribCalls = state.calls.filter((c) => c.target === "contributions")
    expect(contribCalls).toHaveLength(MY_CONTRIBUTION_EXPORT_MAX_ROWS / batchSize)
    expect(op(contribCalls[0], "or")).toBeUndefined()
    expect(String(op(contribCalls[1], "or")?.[0] ?? "")).toContain("created_at.lt.")
    expect(op(contribCalls[0], "range")).toBeUndefined()
  })

  it("streams replaced-pledge filtering across batches without stalling or false truncation, and detects mid-batch overflow", async () => {
    const batchSize = MY_CONTRIBUTION_EXPORT_BATCH_SIZE
    let batchNum = 0
    state.handler = (call) => {
      if (call.target !== "contributions") return undefined
      batchNum += 1
      // Batch 1: 1 newer pledge + (batchSize - 1) replaced cancelled pledges on the same campaign, plus 1 lookahead row
      if (batchNum === 1) {
        const rows = [
          makeRow({
            id: "00000000-0000-4000-8000-000000000001",
            kind: "pledge",
            campaign_id: CAMPAIGN,
            reference_code: "GVNEW001",
            status: "paid",
            created_at: "2026-11-20T00:00:00.000Z",
          }),
          ...Array.from({ length: batchSize }, (_, i) => {
            const seq = i + 2
            return makeRow({
              id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
              kind: "pledge",
              campaign_id: CAMPAIGN,
              reference_code: `GVOLD${String(seq).padStart(4, "0")}`,
              status: "cancelled",
              received_amount: 0,
              created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - seq * 1000).toISOString(),
            })
          }),
        ]
        return { data: rows }
      }
      // Batch 2: 2 visible donations, no more rows
      return {
        data: [
          makeRow({
            id: "00000000-0000-4000-8000-999999999991",
            reference_code: "GVDON001",
            created_at: "2026-11-19T00:00:00.000Z",
          }),
          makeRow({
            id: "00000000-0000-4000-8000-999999999992",
            reference_code: "GVDON002",
            created_at: "2026-11-18T00:00:00.000Z",
          }),
        ],
      }
    }

    const res = await GET(new NextRequest("https://give.vn/me/contributions/export"))
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-truncated")).toBeNull()
    const body = await res.text()
    const lines = body.replace(/^\uFEFF/, "").split("\r\n")
    // Header + 1 newer pledge + 2 donations = 4 lines; replaced pledges omitted
    expect(lines).toHaveLength(4)
    expect(body).toContain("GVNEW001")
    expect(body).toContain("GVDON001")
    expect(body).toContain("GVDON002")
    expect(body).not.toContain("GVOLD")

    // Now test mid-batch overflow: 10 batches with 1 replaced pledge in batch 1, then batch 11 returns
    // 2 visible rows (reaching 5,000 + 1 overflow) and hasMore=false -> X-Export-Truncated MUST be "true"
    state.calls.length = 0
    batchNum = 0
    const totalBatchesBeforeLast = MY_CONTRIBUTION_EXPORT_MAX_ROWS / batchSize
    state.handler = (call) => {
      if (call.target !== "contributions") return undefined
      batchNum += 1
      if (batchNum === 1) {
        // 1 newer pledge + 1 replaced cancelled pledge + (batchSize - 2) donations + 1 lookahead -> 499 visible rows
        const rows = [
          makeRow({
            id: "00000000-0000-4000-8000-000000000001",
            kind: "pledge",
            campaign_id: CAMPAIGN,
            reference_code: "GVPLDG01",
            status: "paid",
            created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - 1000).toISOString(),
          }),
          makeRow({
            id: "00000000-0000-4000-8000-000000000002",
            kind: "pledge",
            campaign_id: CAMPAIGN,
            reference_code: "GVREPL01",
            status: "cancelled",
            received_amount: 0,
            created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - 2000).toISOString(),
          }),
          ...Array.from({ length: batchSize - 1 }, (_, i) => {
            const seq = i + 3
            return makeRow({
              id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
              reference_code: `GV${String(seq).padStart(6, "0")}`,
              created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - seq * 1000).toISOString(),
            })
          }),
        ]
        return { data: rows }
      }
      if (batchNum <= totalBatchesBeforeLast) {
        const rows = Array.from({ length: batchSize + 1 }, (_, i) => {
          const seq = (batchNum - 1) * batchSize + i + 10
          return makeRow({
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            reference_code: `GV${String(seq).padStart(6, "0")}`,
            created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - seq * 1000).toISOString(),
          })
        })
        return { data: rows }
      }
      // Final batch: 2 visible rows (4999 + 2 = 5001 -> overflowed!) with hasMore = false
      return {
        data: [
          makeRow({
            id: "00000000-0000-4000-8000-900000000001",
            reference_code: "GVLAST01",
            created_at: "2026-10-01T00:00:02.000Z",
          }),
          makeRow({
            id: "00000000-0000-4000-8000-900000000002",
            reference_code: "GVLAST02",
            created_at: "2026-10-01T00:00:01.000Z",
          }),
        ],
      }
    }

    const res2 = await GET(new NextRequest("https://give.vn/me/contributions/export"))
    expect(res2.status).toBe(200)
    expectPrivateHeaders(res2)
    expect(res2.headers.get("x-export-truncated")).toBe("true")
    const body2 = await res2.text()
    const lines2 = body2.replace(/^\uFEFF/, "").split("\r\n")
    expect(lines2).toHaveLength(MY_CONTRIBUTION_EXPORT_MAX_ROWS + 1)
    expect(body2).toContain("GVLAST01")
    expect(body2).not.toContain("GVLAST02")
    expect(body2).not.toContain("GVREPL01")
  })

  it("maps expired JWT (PGRST301) to 401 and DB errors to 503 with strict headers and zero PII logged", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })

    const res1 = await GET(new NextRequest("https://give.vn/me/contributions/export"))
    expect(res1.status).toBe(401)
    expectPrivateHeaders(res1)

    state.handler = () => ({ error: { code: "57014", message: "donor@example.vn timeout" } })
    const res2 = await GET(new NextRequest("https://give.vn/me/contributions/export"))
    expect(res2.status).toBe(503)
    expectPrivateHeaders(res2)
    expect(errorSpy).toHaveBeenCalledWith("my contributions export failed", "57014")
    errorSpy.mockRestore()
  })
})
