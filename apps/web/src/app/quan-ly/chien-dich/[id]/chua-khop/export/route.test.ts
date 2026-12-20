import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { makeReferenceCode } from "@/lib/statement-checker/reconciliation-matcher"
import { UNMATCHED_AUDIT_CSV_HEADERS, UNMATCHED_WORKBENCH_MAX_ROWS } from "@/lib/unmatched-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACCOUNT = "33333333-3333-4333-8333-333333333333"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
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
    state.dbServiceCalls += 1
    throw new Error("dbService must not be called in unmatched audit CSV export")
  },
}))

const { GET, dynamic } = await import("./route")

const campaign = {
  id: CAMPAIGN,
  organizer_id: OWNER,
  slug: "xay-truong-ban-may",
  title: "Xây trường Bản Mây",
  status: "live",
}

function makeRequest(id = CAMPAIGN, query = "") {
  const suffix = query ? `?${query}` : ""
  return new NextRequest(`https://give.vn/quan-ly/chien-dich/${encodeURIComponent(id)}/chua-khop/export${suffix}`)
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeUnmatchedRow(id: string, amount: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    campaign_id: CAMPAIGN,
    receiving_account_id: ACCOUNT,
    provider_tx_id: `FT-${id}`,
    asset: "VND",
    amount,
    booked_at: "2026-11-10T04:00:00.000Z",
    booked_date_only: false,
    source: "statement_import",
    after_close: false,
    account: { owner_user_id: OWNER },
    binding: { receiving_account_id: ACCOUNT },
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: OWNER, email: "owner@example.vn", name: "Chủ chiến dịch" },
    accessToken: "owner-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: campaign }
    return { data: [] }
  }
})

describe("GET /quan-ly/chien-dich/[id]/chua-khop/export (DOS/Give#419)", () => {
  it("marks route force-dynamic and returns 401 with private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with private headers for non-UUID campaign id without touching DB", async () => {
    const res = await GET(makeRequest("not-a-uuid"), { params: Promise.resolve({ id: "not-a-uuid" }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("enforces strict #264 owner-only isolation: co-organizer editor gets 404 without querying bank_transactions or contributions", async () => {
    state.session = {
      user: { id: EDITOR, email: "editor@example.vn", name: "Đồng tổ chức" },
      accessToken: "editor-jwt",
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["editor-jwt"])
    expect(state.calls.some((c) => c.target === "bank_transactions")).toBe(false)
    expect(state.calls.some((c) => c.target === "contributions")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe zero-PII audit CSV with private headers, #199 own-exclusion, #119/#148 block, and #196 return kind only", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "contributions") {
        return {
          data: [
            {
              id: "c-own",
              kind: "donation",
              reference_code: "GVOWN0001",
              intended_amount: 200_000,
              received_amount: 0,
              status: "awaiting_transfer",
              public_name: "LEAKED_OWNER_NAME",
              guest_name: null,
              is_anonymous: false,
              created_at: "2026-11-10T03:00:00.000Z",
              contributor_user_id: OWNER,
              guest_email: "owner@example.vn",
              refunds: [],
            },
            {
              id: "c-donor",
              kind: "donation",
              reference_code: "GVA7K3M9P",
              intended_amount: 200_000,
              received_amount: 0,
              status: "awaiting_transfer",
              public_name: "LEAKED_DONOR_PUBLIC_NAME",
              guest_name: "LEAKED_DONOR_GUEST_NAME",
              is_anonymous: false,
              created_at: "2026-11-10T03:30:00.000Z",
              contributor_user_id: null,
              guest_email: "donor-secret@example.vn",
              refunds: [],
            },
          ],
        }
      }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("inbound_explanation_returns!inner")) {
          return {
            data: [
              {
                ...makeUnmatchedRow("tx-ret", 300_000, {
                  booked_at: "2026-11-11T04:00:00.000Z",
                  counterparty_name: "LEAKED_COUNTERPARTY_RET",
                  counterparty_account_masked: "****7777",
                  description: "LEAKED_MEMO_STK_9988776655",
                }),
                explanation: {
                  kind: "bank_adjustment",
                  returned: { returned_at: "2026-11-12T02:00:00.000Z", reason: "LEAKED_PRIVATE_ADMIN_REASON" },
                },
              },
            ],
          }
        }
        return {
          data: [
            makeUnmatchedRow("tx-open", 200_000, {
              provider_tx_id: "=cmd|'/C calc'!A0",
              counterparty_name: "LEAKED_COUNTERPARTY_OPEN",
              counterparty_account_masked: "****1234",
              description: "LEAKED_MEMO_OPEN_0912345678",
              after_close: true,
            }),
            makeUnmatchedRow("tx-blocked", 200_000, {
              booked_at: "2026-11-09T04:00:00.000Z",
              provider_tx_id: "+SUM(1,2)",
              account: { owner_user_id: EDITOR },
            }),
          ],
        }
      }
      return { data: [] }
    }

    // Even if caller passes `q=` with PII, it is ignored on the export route
    const res = await GET(makeRequest(CAMPAIGN, "q=LEAKED_QUERY_NAME"), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="giao-dich-chua-khop-xay-truong-ban-may.csv"'
    )
    expect(res.headers.get("x-export-filtered")).toBeNull()
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.tokens).toEqual(["owner-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    // Strict SQL-layer minimization: bank_transactions selects NEVER request PII columns or private return reasons
    for (const call of state.calls.filter((c) => c.target === "bank_transactions")) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("counterparty_account_masked")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("account_number")
      expect(sel).not.toContain("reason")
    }

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(UNMATCHED_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(4)

    // DDE neutralized
    expect(body).toContain("'=cmd|'/C calc'!A0")
    expect(body).toContain("'+SUM(1,2)")

    // Strict zero-PII assertions on emitted CSV
    expect(body).not.toContain("LEAKED_OWNER_NAME")
    expect(body).not.toContain("LEAKED_DONOR_PUBLIC_NAME")
    expect(body).not.toContain("LEAKED_DONOR_GUEST_NAME")
    expect(body).not.toContain("donor-secret@example.vn")
    expect(body).not.toContain("owner@example.vn")
    expect(body).not.toContain("LEAKED_COUNTERPARTY_OPEN")
    expect(body).not.toContain("LEAKED_COUNTERPARTY_RET")
    expect(body).not.toContain("****1234")
    expect(body).not.toContain("****7777")
    expect(body).not.toContain("LEAKED_MEMO_OPEN")
    expect(body).not.toContain("LEAKED_MEMO_STK")
    expect(body).not.toContain("LEAKED_PRIVATE_ADMIN_REASON")
    expect(body).not.toContain("LEAKED_QUERY_NAME")
    expect(body).not.toContain("GVOWN0001") // #199 own contribution excluded

    // Opaque GV code suggested for tx-open; blocked row has 0 suggestions
    const openLine = lines.find((l) => l.startsWith("tx-open,"))!
    expect(openLine).toContain(",Có,,,Không,1,GVA7K3M9P,Gợi ý khớp cao")
    const blockedLine = lines.find((l) => l.startsWith("tx-blocked,"))!
    expect(blockedLine).toContain(",Chặn khớp (lệch chủ tài khoản),Không,,,Có,0,,")
    const retLine = lines.find((l) => l.startsWith("tx-ret,"))!
    expect(retLine).toContain(
      ",Đưa về từ giải trình nhầm,Không,Ngân hàng hoàn phí hoặc điều chỉnh,2026-11-12T02:00:00.000Z,"
    )
  })

  it("applies structured filter & sort params and sets X-Export-Filtered and filter-suffixed filename", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("inbound_explanation_returns!inner")) return { data: [] }
        return {
          data: [
            makeUnmatchedRow("tx-normal", 100_000, { after_close: false }),
            makeUnmatchedRow("tx-late-small", 150_000, { after_close: true, booked_at: "2026-11-11T04:00:00.000Z" }),
            makeUnmatchedRow("tx-late-big", 500_000, { after_close: true, booked_at: "2026-11-10T04:00:00.000Z" }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(CAMPAIGN, "filter=after_close&sort=amount_desc"), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="giao-dich-chua-khop-xay-truong-ban-may-after-close.csv"'
    )

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[1].startsWith("tx-late-big,")).toBe(true)
    expect(lines[2].startsWith("tx-late-small,")).toBe(true)
    expect(body).not.toContain("tx-normal")
  })

  it("caps export at 5,000 rows, sets X-Export-Truncated only when truncated, and handles PGRST103 cleanly", async () => {
    const runWithTotal = async (total: number) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: campaign }
        if (call.target === "bank_transactions") {
          const select = String(op(call, "select")?.[0] ?? "")
          if (select.includes("inbound_explanation_returns!inner")) return { data: [] }
          const [from, to] = op(call, "range") as [number, number]
          if (from >= total) {
            return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
          }
          const count = Math.min(to - from + 1, total - from)
          return {
            data: Array.from({ length: count }, (_, idx) => makeUnmatchedRow(`tx-${from + idx}`, 10_000)),
          }
        }
        return { data: [] }
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithTotal(UNMATCHED_WORKBENCH_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expect(exact.res.headers.get("x-export-truncated")).toBeNull()
    expect(exact.lines).toHaveLength(UNMATCHED_WORKBENCH_MAX_ROWS + 1)

    const over = await runWithTotal(UNMATCHED_WORKBENCH_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expect(over.res.headers.get("x-export-truncated")).toBe("true")
    expect(over.res.headers.get("x-export-filtered")).toBeNull()
    expect(over.lines).toHaveLength(UNMATCHED_WORKBENCH_MAX_ROWS + 1)
  })

  it("returns 401 on expired JWT and 503 on unexpected DB error, both with strict private headers", async () => {
    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    const unauth = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(unauth.status).toBe(401)
    expectPrivateHeaders(unauth)

    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    const failed = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(await failed.text()).toBe("")
    log.mockRestore()
  })

  it("enforces exportMinimal zero-PII stripping and ranks non-PII exact/near amount and blocked rows", async () => {
    const validCodeExact = makeReferenceCode("7K2M9Q")
    const validCodeNear = makeReferenceCode("4P8N3R")
    const validCodeMemoOnly = makeReferenceCode("9D3W7T")

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "contributions") {
        return {
          data: [
            {
              id: "c-exact",
              kind: "donation",
              reference_code: validCodeExact,
              intended_amount: 500_000,
              received_amount: 0,
              status: "awaiting_transfer",
              public_name: "LEAKED_EXACT_DONOR",
              guest_name: "LEAKED_EXACT_GUEST",
              is_anonymous: false,
              created_at: "2026-11-10T03:00:00.000Z",
              contributor_user_id: null,
              guest_email: "exact-secret@example.vn",
              refunds: [],
            },
            {
              id: "c-near",
              kind: "donation",
              reference_code: validCodeNear,
              intended_amount: 400_000,
              received_amount: 0,
              status: "awaiting_transfer",
              public_name: "LEAKED_NEAR_DONOR",
              guest_name: null,
              is_anonymous: false,
              created_at: "2026-11-10T03:30:00.000Z",
              contributor_user_id: null,
              guest_email: "near-secret@example.vn",
              refunds: [],
            },
            {
              id: "c-memo-only",
              kind: "donation",
              reference_code: validCodeMemoOnly,
              intended_amount: 950_000,
              received_amount: 0,
              status: "awaiting_transfer",
              public_name: "LEAKED_MEMO_DONOR",
              guest_name: null,
              is_anonymous: false,
              created_at: "2026-11-10T03:00:00.000Z",
              contributor_user_id: null,
              guest_email: "memo-secret@example.vn",
              refunds: [],
            },
          ],
        }
      }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("inbound_explanation_returns!inner")) return { data: [] }
        return {
          data: [
            // Even if a non-projecting mock/payload injects raw PII fields, exportMinimal must strip them before ranking.
            makeUnmatchedRow("tx-exact", 500_000, {
              description: `UNG HO ${validCodeMemoOnly} SDT 0901234567 CCCD 001203045678`,
              counterparty_name: "LEAKED_MEMO_DONOR",
              counterparty_account_masked: "****4321",
            }),
            makeUnmatchedRow("tx-near", 390_000, {
              description: "CK LEAKED_RAW_MEMO SDT 0987654321 CCCD 079200012345",
              counterparty_name: "LEAKED_CP_NEAR",
              counterparty_account_masked: "****8765",
            }),
            makeUnmatchedRow("tx-memo-stripped", 150_000, {
              description: `UNG HO ${validCodeMemoOnly}`,
              counterparty_name: "LEAKED_MEMO_DONOR",
              counterparty_account_masked: "****1111",
            }),
            makeUnmatchedRow("tx-blocked", 500_000, {
              description: `UNG HO ${validCodeExact}`,
              counterparty_name: "LEAKED_CP_BLOCKED",
              account: { owner_user_id: EDITOR },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(state.dbServiceCalls).toBe(0)

    // SQL-layer minimization must remain intact
    for (const call of state.calls.filter((c) => c.target === "bank_transactions")) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("counterparty_account_masked")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("account_number")
      expect(sel).not.toContain("reason")
    }

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(5)

    // exact_amount (50) + date_close (15) = 65 -> high (memo/name pointing to c-memo-only was stripped!)
    const exactLine = lines.find((l) => l.startsWith("tx-exact,"))!
    expect(exactLine).toContain(`,Không,1,${validCodeExact},Gợi ý khớp cao`)
    // near_amount (28, -10k <= 20k & 2.5% <= 5%) + date_close (15) = 43 -> medium
    const nearLine = lines.find((l) => l.startsWith("tx-near,"))!
    expect(nearLine).toContain(`,Không,1,${validCodeNear},Khả năng trung bình`)
    // Raw memo/name stripped by exportMinimal -> no amount match -> 0 suggestions
    const strippedLine = lines.find((l) => l.startsWith("tx-memo-stripped,"))!
    expect(strippedLine).toContain(",Không,0,,")
    // #119/#148 owner mismatch -> blocked with 0 suggestions
    const blockedLine = lines.find((l) => l.startsWith("tx-blocked,"))!
    expect(blockedLine).toContain(",Có,0,,")

    // Strict zero-PII assertions: no donor names, emails, phones, CCCD, masked accounts, or raw memos
    expect(body).not.toContain("LEAKED_EXACT_DONOR")
    expect(body).not.toContain("LEAKED_EXACT_GUEST")
    expect(body).not.toContain("exact-secret@example.vn")
    expect(body).not.toContain("LEAKED_NEAR_DONOR")
    expect(body).not.toContain("near-secret@example.vn")
    expect(body).not.toContain("LEAKED_MEMO_DONOR")
    expect(body).not.toContain("memo-secret@example.vn")
    expect(body).not.toContain("LEAKED_CP_NEAR")
    expect(body).not.toContain("LEAKED_CP_BLOCKED")
    expect(body).not.toContain("LEAKED_RAW_MEMO")
    expect(body).not.toContain("****4321")
    expect(body).not.toContain("****8765")
    expect(body).not.toContain("****1111")
    expect(body).not.toContain("0901234567")
    expect(body).not.toContain("001203045678")
    expect(body).not.toContain("0987654321")
    expect(body).not.toContain("079200012345")
    expect(body).not.toContain(validCodeMemoOnly)
    expect(body).not.toContain("UNG HO")
  })
})
