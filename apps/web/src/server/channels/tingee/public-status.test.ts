import { afterEach, describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  hasCampaignRealtimeReconcile,
  listRealtimeCampaignIds,
  PUBLIC_REALTIME_LOOKUP_CHUNK_SIZE,
} from "./public-status"

const CAMP_1 = "11111111-1111-4111-8111-111111111111"
const CAMP_2 = "22222222-2222-4222-8222-222222222222"
const CAMP_3 = "33333333-3333-4333-8333-333333333333"
const CAMP_PRIVATE = "99999999-9999-4999-8999-999999999999"

const ACC_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ACC_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const ACC_3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

function stubTingeeConfigured() {
  vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("tingee public-status (DOS/Give#879)", () => {
  it("returns campaign IDs with active account_bindings (released_at IS NULL) and active tingee_links using minimal explicit columns", async () => {
    stubTingeeConfigured()
    const calls: Call[] = []
    const service = fakeDb((call) => {
      if (call.target === "account_bindings") {
        return {
          data: [
            { campaign_id: CAMP_1, receiving_account_id: ACC_1 },
            { campaign_id: CAMP_2, receiving_account_id: ACC_2 },
            // Defensive check: released row or unauthorized campaign ID must be ignored even if returned
            { campaign_id: CAMP_3, receiving_account_id: ACC_3, released_at: "2026-12-01T00:00:00Z" },
            { campaign_id: CAMP_PRIVATE, receiving_account_id: ACC_1 },
          ],
        }
      }
      if (call.target === "tingee_links") {
        return {
          data: [
            { receiving_account_id: ACC_1, bank_bin: "970416" },
            // Defensive check: non-active status rows must be ignored even if returned by a mock
            { receiving_account_id: ACC_2, bank_bin: "970416", status: "pending" },
          ],
        }
      }
      return undefined
    }, calls) as unknown as Db

    const result = await listRealtimeCampaignIds(service, [CAMP_1, CAMP_2, CAMP_3, CAMP_1, "  "])
    expect([...result]).toEqual([CAMP_1])
    expect(result.has(CAMP_2)).toBe(false)
    expect(result.has(CAMP_3)).toBe(false)
    expect(result.has(CAMP_PRIVATE)).toBe(false)

    // Verify exact minimal column projections & query filters (never *, never session_nonce or account_number)
    const bindingCall = calls.find((c) => c.target === "account_bindings")
    expect(bindingCall).toBeDefined()
    expect(op(bindingCall, "select")).toEqual(["campaign_id, receiving_account_id"])
    expect(op(bindingCall, "in")).toEqual(["campaign_id", [CAMP_1, CAMP_2, CAMP_3]])
    expect(op(bindingCall, "is")).toEqual(["released_at", null])

    const linkCall = calls.find((c) => c.target === "tingee_links")
    expect(linkCall).toBeDefined()
    expect(op(linkCall, "select")).toEqual(["receiving_account_id, bank_bin"])
    expect(op(linkCall, "in")).toEqual(["receiving_account_id", [ACC_1, ACC_2]])
    expect(op(linkCall, "eq")).toEqual(["status", "active"])
  })

  it("fails closed when an active Tingee link has a bank_bin excluded from TINGEE_ENABLED_BANKS, missing, or unsupported (DOS/Give#934)", async () => {
    stubTingeeConfigured()
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")

    const dbExcluded = fakeDb((call) => {
      if (call.target === "account_bindings") {
        return {
          data: [
            { campaign_id: CAMP_1, receiving_account_id: ACC_1 },
            { campaign_id: CAMP_2, receiving_account_id: ACC_2 },
            { campaign_id: CAMP_3, receiving_account_id: ACC_3 },
          ],
        }
      }
      if (call.target === "tingee_links") {
        return {
          data: [
            // Enabled BIN (ACB 970416) -> included
            { receiving_account_id: ACC_1, bank_bin: " 970416 ", status: "active" },
            // Historical active link whose bank BIN (MB 970422) was later removed from TINGEE_ENABLED_BANKS -> excluded
            { receiving_account_id: ACC_2, bank_bin: "970422", status: "active" },
            // Missing bank_bin -> fail closed
            { receiving_account_id: ACC_3, status: "active" },
          ],
        }
      }
      return undefined
    }) as unknown as Db

    const result = await listRealtimeCampaignIds(dbExcluded, [CAMP_1, CAMP_2, CAMP_3])
    expect([...result]).toEqual([CAMP_1])
    expect(await hasCampaignRealtimeReconcile(dbExcluded, CAMP_1)).toBe(true)
    expect(await hasCampaignRealtimeReconcile(dbExcluded, CAMP_2)).toBe(false)
    expect(await hasCampaignRealtimeReconcile(dbExcluded, CAMP_3)).toBe(false)

    // Statement-only / unsupported BINs (e.g. Techcombank 970407, VietinBank 970415) always fail closed with zero DB queries when passed via override
    const callsUnsupported: Call[] = []
    const dbUnsupported = fakeDb(() => ({ data: [] }), callsUnsupported) as unknown as Db
    expect([
      ...(await listRealtimeCampaignIds(dbUnsupported, [CAMP_1], {
        enabledBankBins: new Set(["970407", "970415", ""]),
      })),
    ]).toEqual([])
    expect(callsUnsupported).toHaveLength(0)

    // Widening TINGEE_ENABLED_BANKS enables MB Bank (970422) dynamically at runtime
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970422")
    const expanded = await listRealtimeCampaignIds(dbExcluded, [CAMP_1, CAMP_2, CAMP_3])
    expect([...expanded].sort()).toEqual([CAMP_1, CAMP_2])
  })

  it("ignores pending, unlinked, and failed links cleanly and skips tingee_links when no active bindings exist", async () => {
    stubTingeeConfigured()

    // Case 1: no active bindings -> skip tingee_links query completely
    const callsNoBindings: Call[] = []
    const dbNoBindings = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [] }
      return undefined
    }, callsNoBindings) as unknown as Db

    expect(await hasCampaignRealtimeReconcile(dbNoBindings, CAMP_1)).toBe(false)
    expect(callsNoBindings.filter((c) => c.target === "account_bindings")).toHaveLength(1)
    expect(callsNoBindings.filter((c) => c.target === "tingee_links")).toHaveLength(0)

    // Case 2: active binding exists, but tingee_links has only pending/unlinked/failed rows
    for (const nonActiveStatus of ["pending", "unlinked", "failed"] as const) {
      const db = fakeDb((call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMP_1, receiving_account_id: ACC_1 }] }
        }
        if (call.target === "tingee_links") {
          return { data: [{ receiving_account_id: ACC_1, bank_bin: "970416", status: nonActiveStatus }] }
        }
        return undefined
      }) as unknown as Db
      expect(await hasCampaignRealtimeReconcile(db, CAMP_1), nonActiveStatus).toBe(false)
    }
  })

  it("fails closed with zero DB queries in Safe Mode (!isTingeeConfigured()) and on empty input", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    const calls: Call[] = []
    const service = fakeDb(() => ({ data: [] }), calls) as unknown as Db

    expect([...(await listRealtimeCampaignIds(service, [CAMP_1, CAMP_2]))]).toEqual([])
    expect(await hasCampaignRealtimeReconcile(service, CAMP_1)).toBe(false)
    expect(calls).toHaveLength(0)

    // Empty input with Tingee configured also makes zero DB calls
    stubTingeeConfigured()
    expect([...(await listRealtimeCampaignIds(service, ["", "   "]))]).toEqual([])
    expect(await hasCampaignRealtimeReconcile(service, "   ")).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it("logs and fails closed on pre-migration 42P01 / PGRST205 and arbitrary DB errors or thrown exceptions", async () => {
    stubTingeeConfigured()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    // Pre-migration missing table on tingee_links
    for (const code of ["42P01", "PGRST205"] as const) {
      const db = fakeDb((call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMP_1, receiving_account_id: ACC_1 }] }
        }
        if (call.target === "tingee_links") {
          return { error: { code, message: "missing table" } }
        }
        return undefined
      }) as unknown as Db

      expect([...(await listRealtimeCampaignIds(db, [CAMP_1]))]).toEqual([])
      expect(await hasCampaignRealtimeReconcile(db, CAMP_1)).toBe(false)
    }
    expect(warnSpy).toHaveBeenCalled()

    // DB timeout on account_bindings
    const dbBindErr = fakeDb((call) => {
      if (call.target === "account_bindings") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }) as unknown as Db
    expect([...(await listRealtimeCampaignIds(dbBindErr, [CAMP_1]))]).toEqual([])

    // Synchronous / rejected exception thrown from client
    const throwingDb = {
      from: () => {
        throw new Error("connection refused")
      },
    } as unknown as Db
    expect([...(await listRealtimeCampaignIds(throwingDb, [CAMP_1]))]).toEqual([])
    expect(errorSpy).toHaveBeenCalled()
  })

  it("deduplicates inputs and chunks large campaign and account lists cleanly", async () => {
    stubTingeeConfigured()
    expect(PUBLIC_REALTIME_LOOKUP_CHUNK_SIZE).toBe(100)

    const campaignIds = Array.from({ length: 5 }, (_, i) => `camp-${i + 1}`)
    const calls: Call[] = []
    const service = fakeDb((call) => {
      if (call.target === "account_bindings") {
        const chunk = (op(call, "in")?.[1] ?? []) as string[]
        return {
          data: chunk.map((cid) => ({ campaign_id: cid, receiving_account_id: `acc-${cid}` })),
        }
      }
      if (call.target === "tingee_links") {
        const chunk = (op(call, "in")?.[1] ?? []) as string[]
        return {
          data: chunk
            .filter((aid) => aid.endsWith("1") || aid.endsWith("5"))
            .map((aid) => ({ receiving_account_id: aid, bank_bin: "970416" })),
        }
      }
      return undefined
    }, calls) as unknown as Db

    const result = await listRealtimeCampaignIds(service, [...campaignIds, "camp-1", "camp-5"], { chunkSize: 2 })
    expect([...result].sort()).toEqual(["camp-1", "camp-5"])
    // 5 unique IDs with chunkSize=2 -> 3 chunks for account_bindings and 3 chunks for tingee_links
    expect(calls.filter((c) => c.target === "account_bindings")).toHaveLength(3)
    expect(calls.filter((c) => c.target === "tingee_links")).toHaveLength(3)
  })
})
