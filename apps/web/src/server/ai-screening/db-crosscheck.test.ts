import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"

import { runGiveDbCrossCheck } from "./db-crosscheck"

function createMockDb(responses: Record<string, { data: unknown; error: unknown }>) {
  const makeBuilder = (key: string) => {
    const resolved = responses[key] ?? { data: [], error: null }
    const builder = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      limit: () => builder,
      maybeSingle: async () => resolved,
      then: (resolve: (value: unknown) => void) => Promise.resolve(resolved).then(resolve),
    }
    return builder
  }

  return {
    from: (table: string) => makeBuilder(`from:${table}`),
    rpc: (name: string) => makeBuilder(`rpc:${name}`),
  } as unknown as Db
}

describe("db-crosscheck & server-only/RLS invariants", () => {
  it("enforces import 'server-only' and ZERO dbService() usage across all server/ai-screening modules", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    expect(files.length).toBeGreaterThanOrEqual(8)

    for (const file of files) {
      const source = readFileSync(join(dir, file), "utf8")
      const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
      expect(source, `${file} must start with import "server-only"`).toMatch(/^import "server-only"/m)
      expect(withoutComments, `${file} must NEVER call or import dbService`).not.toMatch(/\bdbService\b/)
      expect(withoutComments, `${file} must NEVER import @/lib/supabase directly`).not.toMatch(/@\/lib\/supabase/)
    }
  })

  it("collects RLS-scoped phone, bank account, organizer, report, swap, and freshness signals", async () => {
    const db = createMockDb({
      "from:organizers": {
        data: [
          { user_id: "u1", kind: "individual", verification_status: "verified", phone: "0903814275" },
          { user_id: "u2", kind: "individual", verification_status: "rejected", phone: "+84903814275" },
        ],
        error: null,
      },
      "rpc:managed_campaigns": {
        data: [
          { id: "c1", status: "suspended", payments_stopped_at: null },
          { id: "c2", status: "live", payments_stopped_at: "2026-12-01T00:00:00Z" },
        ],
        error: null,
      },
      "from:receiving_accounts": {
        data: [
          {
            id: "ra1",
            owner_user_id: "u1",
            bank_bin: "970436",
            account_number: "0011012345678",
            verification_status: "verified",
            account_kind: "transparent_charity",
            bindings: [{ id: "b1", campaign_id: "other-camp", released_at: null }],
          },
          {
            id: "ra2",
            owner_user_id: "u2",
            bank_bin: "970436",
            account_number: "0011012345678",
            verification_status: "rejected",
            account_kind: "standard",
            bindings: [],
          },
        ],
        error: null,
      },
      "from:campaigns": {
        data: { id: "camp-1", status: "live", payments_stopped_at: null },
        error: null,
      },
      "from:campaign_reports": {
        data: [
          { id: "r1", status: "open", action_taken: null },
          { id: "r2", status: "actioned", action_taken: "suspended" },
        ],
        error: null,
      },
      "from:account_swap_requests": {
        data: [
          { id: "s1", status: "pending" },
          { id: "s2", status: "rejected" },
        ],
        error: null,
      },
      "rpc:public_campaign_statement_freshness": {
        data: [{ campaign_id: "camp-1", last_statement_at: "2026-12-10T00:00:00.000Z" }],
        error: null,
      },
    })

    const res = await runGiveDbCrossCheck(
      {
        surface: "admin",
        phone: "0903814275",
        bankBin: "970436",
        accountNumber: "0011 0123 45678",
        campaignId: "camp-1",
      },
      db
    )

    expect(res.available).toBe(true)
    expect(res.phone.matchedOrganizerCount).toBe(2)
    expect(res.phone.rejectedOrganizerCount).toBe(1)
    expect(res.phone.haltedCampaignCount).toBe(2)
    expect(res.bankAccount.matchedRecordCount).toBe(2)
    expect(res.bankAccount.priorRejectedOrDisabledCount).toBe(1)
    expect(res.bankAccount.activeOtherCampaignBindingCount).toBe(1)
    expect(res.bankAccount.distinctOwnerCount).toBe(2)
    expect(res.organizer.openReportCount).toBe(1)
    expect(res.organizer.actionedReportCount).toBe(1)
    expect(res.organizer.pendingSwapCount).toBe(1)
    expect(res.organizer.rejectedSwapCount).toBe(1)
    expect(res.organizer.lastStatementAt).toBe("2026-12-10T00:00:00.000Z")
  })

  it("degrades cleanly without throwing when RLS denies queries", async () => {
    const failingDb = {
      from: () => {
        throw new Error("permission denied for table receiving_accounts")
      },
      rpc: () => {
        throw new Error("permission denied for function managed_campaigns")
      },
    } as unknown as Db

    const res = await runGiveDbCrossCheck(
      {
        surface: "public",
        phone: "0903814275",
        accountNumber: "0011012345678",
        campaignId: "camp-1",
        organizerHandle: "test-handle",
      },
      failingDb
    )

    expect(res.available).toBe(true)
    expect(res.phone.matchedOrganizerCount).toBe(0)
    expect(res.bankAccount.matchedRecordCount).toBe(0)
    expect(res.organizer.openReportCount).toBe(0)
  })

  it("retries public_campaign_statement_freshness on transient socket drops (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    try {
      let attempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      const db = {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
              limit: async () => ({ data: [], error: null }),
            }),
            in: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
        rpc: async (name: string) => {
          if (name === "public_campaign_statement_freshness") {
            attempts += 1
            if (attempts === 1) return { data: null, error: socketErr }
            return { data: [{ campaign_id: "camp-1", last_statement_at: "2026-12-10T00:00:00.000Z" }], error: null }
          }
          return { data: [], error: null }
        },
      } as unknown as Db

      const pending = runGiveDbCrossCheck({ surface: "admin", campaignId: "camp-1" }, db)
      await vi.runAllTimersAsync()
      const res = await pending

      expect(attempts).toBe(2)
      expect(res.organizer.lastStatementAt).toBe("2026-12-10T00:00:00.000Z")
    } finally {
      vi.useRealTimers()
    }
  })
})
