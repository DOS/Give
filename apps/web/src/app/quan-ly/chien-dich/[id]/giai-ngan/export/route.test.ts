import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DISBURSEMENT_AUDIT_CSV_HEADERS, DISBURSEMENT_WORKBENCH_MAX_ROWS } from "@/lib/disbursement-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const MILESTONE = "66666666-6666-4666-8666-666666666666"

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
    throw new Error("dbService must not be called in disbursement audit CSV export")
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
  return new NextRequest(`https://give.vn/quan-ly/chien-dich/${encodeURIComponent(id)}/giai-ngan/export${suffix}`)
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeOutgoingRow(id: string, amount: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    campaign_id: CAMPAIGN,
    amount,
    asset: "VND",
    booked_at: "2026-11-10T02:30:00.000Z",
    booked_date_only: false,
    counterparty_account_masked: "****1234",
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

describe("GET /quan-ly/chien-dich/[id]/giai-ngan/export (DOS/Give#407)", () => {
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

  it("enforces strict #264 owner-only isolation: co-organizer editor gets 404 without querying bank_transactions", async () => {
    state.session = {
      user: { id: EDITOR, email: "editor@example.vn", name: "Đồng tổ chức" },
      accessToken: "editor-jwt",
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["editor-jwt"])
    expect(state.calls.some((c) => c.target === "bank_transactions")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe audit CSV with private headers, #194/#195 semantics, and zero donor PII", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            { id: MILESTONE, campaign_id: CAMPAIGN, title: "Mốc xây phòng", target_amount: 2_000_000, sort_order: 1 },
          ],
        }
      }
      if (call.target === "evidence_moderation") {
        return {
          data: [{ evidence_id: "ev-hidden", hidden: true, reason: "Lộ CCCD", moderated_at: "2026-11-12T00:00:00Z" }],
        }
      }
      if (call.target === "contributions") {
        return { data: [{ id: "contrib-1", reference_code: "GVA7K3M9P" }] }
      }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("disbursements!inner")) {
          return {
            data: [
              {
                ...makeOutgoingRow("tx-exp", 500_000, { counterparty_account_masked: "****5678" }),
                disbursement: {
                  purpose: "=cmd|'/C calc'!A0",
                  category: "goods",
                  recipient: "  +SUM(1,2)",
                  is_refund: false,
                  refund_contribution_id: null,
                  milestone_id: MILESTONE,
                  explained_at: "2026-11-11T03:00:00.000Z",
                  evidence: [
                    {
                      id: "ev-hidden",
                      storage_path: "disbursements/a/b/c.webp",
                      kind: "receipt",
                      created_at: "2026-11-11T03:00:00.000Z",
                    },
                  ],
                },
                returned: null,
              },
              {
                ...makeOutgoingRow("tx-ret-ref", 300_000, { counterparty_account_masked: "****9999" }),
                disbursement: {
                  purpose: "@Hoàn tiền nhầm",
                  category: "refund",
                  recipient: "Leaked Donor Name",
                  is_refund: true,
                  refund_contribution_id: "contrib-1",
                  milestone_id: null,
                  explained_at: "2026-11-11T04:00:00.000Z",
                  evidence: [],
                },
                returned: {
                  linked_at: "2026-11-12T03:00:00.000Z",
                  back: { amount: 289_000, booked_at: "2026-11-12T01:00:00.000Z" },
                },
              },
            ],
          }
        }
        return {
          data: [
            {
              ...makeOutgoingRow("tx-pending", 150_000, { booked_at: "2026-11-01T02:00:00.000Z" }),
              disbursements: null,
              own_out: null,
              returned: null,
            },
            {
              ...makeOutgoingRow("tx-ret-unexp", 250_000, { booked_at: "2026-11-02T02:00:00.000Z" }),
              disbursements: null,
              own_out: null,
              returned: {
                linked_at: "2026-11-05T03:00:00.000Z",
                back: { amount: 250_000, booked_at: "2026-11-04T01:00:00.000Z" },
              },
            },
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="giai-trinh-xay-truong-ban-may.csv"')
    expect(res.headers.get("x-export-truncated")).toBeNull()
    expect(state.tokens).toEqual(["owner-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    // Data-layer minimization: bank_transactions selects NEVER read counterparty_name or description
    for (const call of state.calls.filter((c) => c.target === "bank_transactions")) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("account_number")
    }
    // contributions query reads ONLY id, reference_code
    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(String(op(contribCall, "select")?.[0])).toBe("id, reference_code")

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(DISBURSEMENT_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(5)

    // DDE neutralized
    expect(body).toContain("'=cmd|'/C calc'!A0")
    expect(body).toContain("'  +SUM(1,2)")
    expect(body).toContain("'@Hoàn tiền nhầm")

    // Zero donor PII on refund row; opaque GV... code preserved; #195 fee=11000 in disbursed, 0 in refunded
    expect(body).not.toContain("Leaked Donor Name")
    expect(body).not.toContain("****9999")
    const retRefLine = lines.find((l) => l.startsWith("tx-ret-ref,"))!
    expect(retRefLine).toContain(",300000,289000,11000,11000,0,")
    expect(retRefLine).toContain(",GVA7K3M9P,")

    // #194 returned unexplained has 0 disbursed when full return
    const retUnexpLine = lines.find((l) => l.startsWith("tx-ret-unexp,"))!
    expect(retUnexpLine).toContain(",250000,250000,0,0,0,")
  })

  it("exports only matching explained rows when Smart Gap Filters are active", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (select.includes("disbursements!inner")) {
          return {
            data: [
              {
                ...makeOutgoingRow("tx-match", 200_000),
                disbursement: {
                  purpose: "Khoản thiếu chứng từ",
                  category: "goods",
                  recipient: "NCC",
                  is_refund: false,
                  refund_contribution_id: null,
                  milestone_id: null,
                  explained_at: "2026-11-11T03:00:00.000Z",
                  evidence: [],
                },
                returned: null,
              },
              {
                ...makeOutgoingRow("tx-skip", 300_000),
                disbursement: {
                  purpose: "Khoản hoàn tiền",
                  category: "refund",
                  recipient: null,
                  is_refund: true,
                  refund_contribution_id: "c-1",
                  milestone_id: null,
                  explained_at: "2026-11-11T03:00:00.000Z",
                  evidence: [],
                },
                returned: null,
              },
            ],
          }
        }
        return { data: [] }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(CAMPAIGN, "kind=expense&missing=evidence"), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="giai-trinh-xay-truong-ban-may-expense-thieu-evidence.csv"'
    )

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("tx-match")
    expect(body).not.toContain("tx-skip")
  })

  it("caps export at 5,000 rows, sets X-Export-Truncated only when truncated, and handles PGRST103 cleanly", async () => {
    const runWithTotal = async (total: number) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: campaign }
        if (call.target === "bank_transactions") {
          const select = String(op(call, "select")?.[0] ?? "")
          if (!select.includes("disbursements!inner")) return { data: [] }
          const [from, to] = op(call, "range") as [number, number]
          if (from >= total) {
            return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
          }
          const count = Math.min(to - from + 1, total - from)
          return {
            data: Array.from({ length: count }, (_, idx) => ({
              ...makeOutgoingRow(`tx-${from + idx}`, 10_000),
              disbursement: {
                purpose: `Chi #${from + idx}`,
                category: "goods",
                recipient: "NCC",
                is_refund: false,
                refund_contribution_id: null,
                milestone_id: null,
                explained_at: "2026-11-11T03:00:00.000Z",
                evidence: [],
              },
              returned: null,
            })),
          }
        }
        return { data: [] }
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithTotal(DISBURSEMENT_WORKBENCH_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expect(exact.res.headers.get("x-export-truncated")).toBeNull()
    expect(exact.lines).toHaveLength(DISBURSEMENT_WORKBENCH_MAX_ROWS + 1)

    const over = await runWithTotal(DISBURSEMENT_WORKBENCH_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expect(over.res.headers.get("x-export-truncated")).toBe("true")
    expect(over.res.headers.get("x-export-filtered")).toBeNull()
    expect(over.lines).toHaveLength(DISBURSEMENT_WORKBENCH_MAX_ROWS + 1)
  })

  it("sets X-Export-Truncated when combined pending + explained exceeds 5,000 rows or filtered explained is truncated", async () => {
    // 1) Combined pending (3,000) + explained (2,500) = 5,500 > 5,000 even though each loader alone <= 5,000
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        const [from, to] = op(call, "range") as [number, number]
        if (select.includes("disbursements!inner")) {
          const total = 2_500
          if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
          const count = Math.min(to - from + 1, total - from)
          return {
            data: Array.from({ length: count }, (_, idx) => ({
              ...makeOutgoingRow(`exp-${from + idx}`, 10_000),
              disbursement: {
                purpose: `Chi #${from + idx}`,
                category: "goods",
                recipient: "NCC",
                is_refund: false,
                refund_contribution_id: null,
                milestone_id: null,
                explained_at: "2026-11-11T03:00:00.000Z",
                evidence: [],
              },
              returned: null,
            })),
          }
        }
        // Unexplained export query must not select counterparty_account_masked
        expect(select).not.toContain("counterparty_account_masked")
        const total = 3_000
        if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        const count = Math.min(to - from + 1, total - from)
        return {
          data: Array.from({ length: count }, (_, idx) => ({
            ...makeOutgoingRow(`pend-${from + idx}`, 10_000),
            disbursements: null,
            own_out: null,
            returned: null,
          })),
        }
      }
      return { data: [] }
    }

    const combined = await GET(makeRequest(), { params: Promise.resolve({ id: CAMPAIGN }) })
    expect(combined.status).toBe(200)
    expect(combined.headers.get("x-export-truncated")).toBe("true")
    const combinedBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      new Uint8Array(await combined.arrayBuffer())
    )
    expect(combinedBody.slice(1).split("\r\n")).toHaveLength(DISBURSEMENT_WORKBENCH_MAX_ROWS + 1)

    // 2) Filtered export still reports X-Export-Truncated when explained scan hits >5,000 rows
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaign }
      if (call.target === "bank_transactions") {
        const select = String(op(call, "select")?.[0] ?? "")
        if (!select.includes("disbursements!inner")) return { data: [] }
        const [from, to] = op(call, "range") as [number, number]
        const total = DISBURSEMENT_WORKBENCH_MAX_ROWS + 1
        if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        const count = Math.min(to - from + 1, total - from)
        return {
          data: Array.from({ length: count }, (_, idx) => ({
            ...makeOutgoingRow(`fexp-${from + idx}`, 10_000),
            disbursement: {
              purpose: `Chi #${from + idx}`,
              category: from + idx === 0 ? "goods" : "shipping",
              recipient: "NCC",
              is_refund: false,
              refund_contribution_id: null,
              milestone_id: null,
              explained_at: "2026-11-11T03:00:00.000Z",
              evidence: [],
            },
            returned: null,
          })),
        }
      }
      return { data: [] }
    }

    const filteredTrunc = await GET(makeRequest(CAMPAIGN, "category=goods"), {
      params: Promise.resolve({ id: CAMPAIGN }),
    })
    expect(filteredTrunc.status).toBe(200)
    expect(filteredTrunc.headers.get("x-export-filtered")).toBe("true")
    expect(filteredTrunc.headers.get("x-export-truncated")).toBe("true")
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
})
