import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  accountProblemLabel,
  campaignUpdateAnchor,
  campaignUpdatePath,
  canPostUpdate,
  categoriesFor,
  DEFAULT_DISCOVERY,
  DISCOVERY_HIGHLIGHT_PILLS,
  DISCOVERY_MAX_PAGE,
  discoveryHref,
  fundingModelFor,
  getPublicOrganizer,
  isDiscoveryHighlightSort,
  isEditableStatus,
  isPublicStatus,
  listCampaignOrganizers,
  listCampaignStatementFreshness,
  listCampaignsNeedingRecovery,
  listOrganizersToVerify,
  listPublicCampaigns,
  listViewerCampaignUpdates,
  listWaitingForAccount,
  recoveryAdvice,
  waitingAdvice,
  normalizeSearch,
  organizerCanCancel,
  parseDiscoveryFilters,
  STATUS_LABELS,
  type CampaignStatus,
  type Category,
  type Organizer,
} from "./campaigns"

const ALL_STATUSES = Object.keys(STATUS_LABELS) as CampaignStatus[]

describe("status rules", () => {
  it("matches give.is_public_status", () => {
    expect(ALL_STATUSES.filter(isPublicStatus)).toEqual(["live", "settling", "succeeded", "failed", "closed"])
  })

  it("matches give.is_editable_status", () => {
    expect(ALL_STATUSES.filter(isEditableStatus)).toEqual(["draft", "changes_requested"])
  })

  it("lets organizers cancel only before going live (transition_campaign)", () => {
    expect(ALL_STATUSES.filter(organizerCanCancel)).toEqual(["draft", "in_review", "changes_requested", "approved"])
  })

  it("blocks updates on cancelled and suspended campaigns", () => {
    expect(ALL_STATUSES.filter((s) => !canPostUpdate(s))).toEqual(["suspended", "cancelled"])
  })

  it("pairs each type with its funding model", () => {
    expect(fundingModelFor("give")).toBe("flexible")
    expect(fundingModelFor("back")).toBe("all_or_nothing")
  })
})

describe("categoriesFor", () => {
  const category = (slug: string, applies_to: Category["applies_to"]): Category => ({
    id: slug,
    slug,
    name: slug,
    description: null,
    icon: null,
    color: null,
    applies_to,
    sort_order: 0,
  })
  const categories = [category("health", "give"), category("tech", "back"), category("local", "both")]

  it("keeps the type's own categories and shared ones", () => {
    expect(categoriesFor(categories, "give").map((c) => c.slug)).toEqual(["health", "local"])
    expect(categoriesFor(categories, "back").map((c) => c.slug)).toEqual(["tech", "local"])
  })
})

describe("normalizeSearch", () => {
  it("keeps Vietnamese letters and digits", () => {
    expect(normalizeSearch("  Xây trường  2026 ")).toBe("Xây trường 2026")
  })

  it("strips PostgREST and LIKE syntax", () => {
    expect(normalizeSearch('a%b_c,d(e)f."g\\h*')).toBe("a b c d e f g h")
    expect(normalizeSearch("x),id.eq.1")).toBe("x id eq 1")
  })

  it("normalizes decomposed input to NFC", () => {
    expect(normalizeSearch("Lũ")).toBe("Lũ")
  })

  it("rejects searches with fewer than 2 characters left", () => {
    expect(normalizeSearch("")).toBeNull()
    expect(normalizeSearch("%")).toBeNull()
    expect(normalizeSearch("a")).toBeNull()
  })

  it("caps the length at 80", () => {
    expect(normalizeSearch("a".repeat(200))).toHaveLength(80)
  })
})

describe("parseDiscoveryFilters", () => {
  it("defaults to live campaigns, featured first, page 1", () => {
    expect(parseDiscoveryFilters({})).toEqual(DEFAULT_DISCOVERY)
    expect(DEFAULT_DISCOVERY).toEqual({
      type: null,
      category: null,
      q: null,
      status: "live",
      sort: "featured",
      page: 1,
    })
  })

  it("reads valid filters", () => {
    expect(
      parseDiscoveryFilters({
        type: "back",
        category: "film-video",
        q: "phim",
        status: "ended",
        sort: "near_goal",
        page: "3",
      })
    ).toEqual({ type: "back", category: "film-video", q: "phim", status: "ended", sort: "near_goal", page: 3 })
  })

  it("reads every status and sort (including Discovery 2.0 modes)", () => {
    for (const status of ["live", "prelaunch", "ended", "all"] as const)
      expect(parseDiscoveryFilters({ status }).status).toBe(status)
    for (const sort of [
      "featured",
      "newest",
      "ending",
      "near_goal",
      "ending_soon",
      "almost_funded",
      "recently_audited",
    ] as const)
      expect(parseDiscoveryFilters({ sort }).sort).toBe(sort)
    expect(DISCOVERY_HIGHLIGHT_PILLS.map((p) => p.value)).toEqual(["ending_soon", "almost_funded", "recently_audited"])
    expect(isDiscoveryHighlightSort("ending_soon")).toBe(true)
    expect(isDiscoveryHighlightSort("almost_funded")).toBe(true)
    expect(isDiscoveryHighlightSort("recently_audited")).toBe(true)
    expect(isDiscoveryHighlightSort("featured")).toBe(false)
    expect(isDiscoveryHighlightSort("newest")).toBe(false)
    expect(isDiscoveryHighlightSort("ending")).toBe(false)
    expect(isDiscoveryHighlightSort("near_goal")).toBe(false)
  })

  it("drops invalid values to their defaults", () => {
    expect(
      parseDiscoveryFilters({
        type: "equity",
        category: "Bad Slug!",
        q: "*",
        status: "soon",
        sort: "random",
        page: "abc",
      })
    ).toEqual(DEFAULT_DISCOVERY)
  })

  it("is strict about case and spelling", () => {
    expect(parseDiscoveryFilters({ status: "LIVE", sort: "Newest" })).toMatchObject({
      status: "live",
      sort: "featured",
    })
    expect(parseDiscoveryFilters({ sort: "near-goal" }).sort).toBe("featured")
    expect(parseDiscoveryFilters({ status: "", sort: "" })).toMatchObject({ status: "live", sort: "featured" })
  })

  it("reads only positive whole page numbers and caps them", () => {
    const page = (value: string) => parseDiscoveryFilters({ page: value }).page
    expect(page("2")).toBe(2)
    expect(page(String(DISCOVERY_MAX_PAGE))).toBe(DISCOVERY_MAX_PAGE)
    expect(page(String(DISCOVERY_MAX_PAGE + 1))).toBe(DISCOVERY_MAX_PAGE)
    expect(page("99999999999999999999999")).toBe(DISCOVERY_MAX_PAGE)
    for (const bad of ["0", "-1", "1.5", "1e3", "02", " 2", "2 ", "", "Infinity", "0x10"]) expect(page(bad)).toBe(1)
  })

  it("takes the first of repeated params", () => {
    expect(
      parseDiscoveryFilters({
        type: ["give", "back"],
        status: ["all", "ended"],
        sort: ["ending", "newest"],
        page: ["2", "5"],
      })
    ).toMatchObject({ type: "give", status: "all", sort: "ending", page: 2 })
  })
})

describe("discoveryHref", () => {
  it("omits empty and default filters", () => {
    expect(discoveryHref({})).toBe("/chien-dich")
    expect(discoveryHref({ type: null, category: null, q: null })).toBe("/chien-dich")
    expect(discoveryHref(DEFAULT_DISCOVERY)).toBe("/chien-dich")
  })

  it("encodes the query", () => {
    expect(discoveryHref({ type: "give", category: "healthcare", q: "lũ lụt" })).toBe(
      "/chien-dich?type=give&category=healthcare&q=l%C5%A9+l%E1%BB%A5t"
    )
  })

  it("keeps status, sort and page when they are not the defaults, and appends a hash", () => {
    expect(discoveryHref({ ...DEFAULT_DISCOVERY, status: "ended", sort: "ending", page: 2 }, "chien-dich-25")).toBe(
      "/chien-dich?status=ended&sort=ending&page=2#chien-dich-25"
    )
  })

  it("round-trips through parseDiscoveryFilters", () => {
    const filters = {
      type: "back",
      category: "film-video",
      q: "phim ngắn",
      status: "all",
      sort: "near_goal",
      page: 4,
    } as const
    const query = new URL(discoveryHref(filters), "https://give.test").searchParams
    expect(parseDiscoveryFilters(Object.fromEntries(query))).toEqual(filters)
  })
})

describe("listPublicCampaigns", () => {
  const A = "1060c000-0000-4000-8000-000000000001"
  const B = "1060c000-0000-4000-8000-000000000002"
  // The database returns B before A: the page must keep that order.
  const found = (call: Call) =>
    call.target === "rpc:discover_campaigns"
      ? {
          data: [
            { campaign_id: B, total_count: "7" },
            { campaign_id: A, total_count: "7" },
          ],
        }
      : call.target === "campaigns"
        ? {
            data: [
              { id: A, title: "A" },
              { id: B, title: "B" },
            ],
          }
        : undefined

  it("passes the filters, sort and limit to give.discover_campaigns", async () => {
    const log: Call[] = []
    const category = { id: "cat-1", slug: "healthcare" } as Category
    await listPublicCampaigns(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      fakeDb(found, log) as any,
      { type: "give", category: "healthcare", q: "tim", status: "ended", sort: "near_goal" },
      [category],
      48
    )
    expect(log[0].target).toBe("rpc:discover_campaigns")
    expect(op(log[0], "args")).toEqual([
      {
        p_status: "ended",
        p_type: "give",
        p_category_id: "cat-1",
        p_search: "tim",
        p_sort: "near_goal",
        p_limit: 48,
      },
    ])
  })

  it("reads 24 by default, with nulls for the filters not set", async () => {
    const log: Call[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await listPublicCampaigns(fakeDb(found, log) as any, DEFAULT_DISCOVERY, [])
    expect(op(log[0], "args")).toEqual([
      { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "featured", p_limit: 24 },
    ])
  })

  it("returns nothing for an unknown category without asking the database", async () => {
    const log: Call[] = []
    expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await listPublicCampaigns(fakeDb(found, log) as any, { ...DEFAULT_DISCOVERY, category: "no-such" }, [])
    ).toEqual({ campaigns: [], total: 0 })
    expect(log).toHaveLength(0)
  })

  it("reads only the card columns of the returned ids and keeps the database's order and count", async () => {
    const log: Call[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await listPublicCampaigns(fakeDb(found, log) as any, DEFAULT_DISCOVERY, [])
    const read = log.find((c) => c.target === "campaigns")
    const columns = String(op(read, "select")?.[0])
    expect(columns).not.toMatch(/\*|organizer_id|review_note|organizers|story|summary/)
    expect(op(read, "in")).toEqual(["id", [B, A]])
    expect(page.total).toBe(7)
    expect(page.campaigns.map((c) => c.id)).toEqual([B, A])
  })

  it("drops an id whose row is no longer readable and omits its organizer", async () => {
    const db = fakeDb((call) => {
      if (call.target === "campaigns") return { data: [{ id: A, title: "A" }] }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: B,
              display_name: "Dropped Organizer",
              kind: "organization",
              verification_status: "verified",
              handle: "dropped-org",
            },
          ],
        }
      }
      return found(call)
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await listPublicCampaigns(db as any, DEFAULT_DISCOVERY, [])
    expect(page.campaigns).toEqual([{ id: A, title: "A", organizer: null }])
    expect(page.total).toBe(7)
  })

  it("adds each campaign's organizer from one public_campaign_organizers call, with the public card fields only", async () => {
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:public_campaign_organizers")
        return {
          data: [
            {
              campaign_id: A,
              display_name: "Quỹ Ánh Sáng",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-anh-sang",
              // Anything else the RPC might return must not reach the page.
              legal_name: "Pháp nhân",
              phone: "0900000001",
              user_id: "u-1",
            },
          ],
        }
      return found(call)
    }, log)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await listPublicCampaigns(db as any, DEFAULT_DISCOVERY, [])
    expect(log.map((c) => c.target)).toEqual(["rpc:discover_campaigns", "campaigns", "rpc:public_campaign_organizers"])
    expect(op(log[2], "args")).toEqual([{ p_campaign_ids: [B, A] }])
    expect(page.campaigns).toEqual([
      { id: B, title: "B", organizer: null },
      {
        id: A,
        title: "A",
        organizer: {
          display_name: "Quỹ Ánh Sáng",
          kind: "organization",
          verification_status: "verified",
          handle: "quy-anh-sang",
        },
      },
    ])
  })

  it("reads rows and organizers 100 ids at a time", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `1060d000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:discover_campaigns")
        return { data: ids.map((id) => ({ campaign_id: id, total_count: 101 })) }
      if (call.target === "campaigns") return { data: (op(call, "in")?.[1] as string[]).map((id) => ({ id })) }
      const asked = (op(call, "args")?.[0] as { p_campaign_ids: string[] }).p_campaign_ids
      return {
        data: asked.map((id) => ({
          campaign_id: id,
          display_name: "X",
          kind: "individual",
          verification_status: "verified",
        })),
      }
    }, log)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await listPublicCampaigns(db as any, DEFAULT_DISCOVERY, [], 101)
    expect(log.filter((c) => c.target === "campaigns").map((c) => op(c, "in")?.[1])).toEqual([
      ids.slice(0, 100),
      ids.slice(100),
    ])
    const calls = log.filter((c) => c.target === "rpc:public_campaign_organizers")
    expect(calls.map((c) => (op(c, "args")?.[0] as { p_campaign_ids: string[] }).p_campaign_ids)).toEqual([
      ids.slice(0, 100),
      ids.slice(100),
    ])
    expect(page.campaigns.map((c) => c.id)).toEqual(ids)
    expect(page.campaigns.every((c) => c.organizer?.display_name === "X")).toBe(true)
  })

  it("skips the other reads when nothing matches", async () => {
    const log: Call[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await listPublicCampaigns(fakeDb(() => ({ data: [] }), log) as any, DEFAULT_DISCOVERY, [])).toEqual({
      campaigns: [],
      total: 0,
    })
    expect(log).toHaveLength(1)
  })

  it("runs campaigns CARD_COLUMNS and public_campaign_organizers concurrently after discover_campaigns resolves (DOS/Give#777)", async () => {
    const started: string[] = []
    let releaseCards!: () => void
    let releaseOrganizers!: () => void
    const cardsGate = new Promise<void>((resolve) => {
      releaseCards = resolve
    })
    const organizersGate = new Promise<void>((resolve) => {
      releaseOrganizers = resolve
    })

    const asyncDb = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (fn === "discover_campaigns") {
          started.push("rpc:discover_campaigns")
          return Promise.resolve({
            data: [
              { campaign_id: B, total_count: 2 },
              { campaign_id: A, total_count: 2 },
            ],
            error: null,
          })
        }
        if (fn === "public_campaign_organizers") {
          started.push("rpc:public_campaign_organizers")
          expect(args).toEqual({ p_campaign_ids: [B, A] })
          return organizersGate.then(() => ({
            data: [
              {
                campaign_id: B,
                display_name: "Quỹ Bản Mây",
                kind: "organization",
                verification_status: "verified",
                handle: "quy-ban-may",
              },
            ],
            error: null,
          }))
        }
        throw new Error(`unexpected rpc ${fn}`)
      },
      from: (table: string) => ({
        select: () => ({
          in: (column: string, values: readonly string[]) => {
            expect(table).toBe("campaigns")
            expect(column).toBe("id")
            expect(values).toEqual([B, A])
            started.push("campaigns")
            return cardsGate.then(() => ({
              data: [
                { id: A, title: "A" },
                { id: B, title: "B" },
              ],
              error: null,
            }))
          },
        }),
      }),
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pending = listPublicCampaigns(asyncDb as any, DEFAULT_DISCOVERY, [])
    await Promise.resolve()
    await Promise.resolve()

    const inFlight = [...started]
    releaseOrganizers()
    releaseCards()
    const page = await pending

    expect(inFlight).toEqual(["rpc:discover_campaigns", "campaigns", "rpc:public_campaign_organizers"])
    expect(page.total).toBe(2)
    expect(page.campaigns).toEqual([
      {
        id: B,
        title: "B",
        organizer: {
          display_name: "Quỹ Bản Mây",
          kind: "organization",
          verification_status: "verified",
          handle: "quy-ban-may",
        },
      },
      { id: A, title: "A", organizer: null },
    ])
  })

  it("keeps the cards without organizers when the organizer lookup fails, and throws when a list read fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const db = fakeDb((call) =>
      call.target === "rpc:public_campaign_organizers"
        ? { error: { code: "PGRST202", message: "function not found" } }
        : found(call)
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await listPublicCampaigns(db as any, DEFAULT_DISCOVERY, [])
    expect(page.campaigns.map((c) => [c.id, c.organizer])).toEqual([
      [B, null],
      [A, null],
    ])
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()

    const refused = fakeDb(() => ({ error: { code: "42501", message: "permission denied" } }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listPublicCampaigns(refused as any, DEFAULT_DISCOVERY, [])).rejects.toMatchObject({ code: "42501" })
    const rowsRefused = fakeDb((call) =>
      call.target === "campaigns" ? { error: { code: "42501", message: "permission denied" } } : found(call)
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listPublicCampaigns(rowsRefused as any, DEFAULT_DISCOVERY, [])).rejects.toMatchObject({
      code: "42501",
    })
  })
})

describe("listCampaignStatementFreshness", () => {
  it("skips the RPC when campaignIds is empty", async () => {
    const log: Call[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await listCampaignStatementFreshness(fakeDb(() => ({ data: [] }), log) as any, [])
    expect(result.size).toBe(0)
    expect(log).toHaveLength(0)
  })

  it("deduplicates IDs, chunks by 100, and keeps only valid timestamp rows", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `3180d000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    const log: Call[] = []
    const db = fakeDb((call) => {
      const asked = (op(call, "args")?.[0] as { p_campaign_ids: string[] }).p_campaign_ids
      return {
        data: [
          { campaign_id: asked[0], last_statement_at: "2026-11-20T10:30:00Z" },
          { campaign_id: asked[1], last_statement_at: "not-a-date" },
          { campaign_id: null, last_statement_at: "2026-11-20T10:30:00Z" },
        ],
      }
    }, log)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await listCampaignStatementFreshness(db as any, [ids[0], ...ids])
    expect(log.map((c) => c.target)).toEqual([
      "rpc:public_campaign_statement_freshness",
      "rpc:public_campaign_statement_freshness",
    ])
    expect(log.map((c) => (op(c, "args")?.[0] as { p_campaign_ids: string[] }).p_campaign_ids)).toEqual([
      ids.slice(0, 100),
      ids.slice(100),
    ])
    expect(result.get(ids[0])).toBe("2026-11-20T10:30:00Z")
    expect(result.get(ids[100])).toBe("2026-11-20T10:30:00Z")
    expect(result.has(ids[1])).toBe(false)
    expect(result.size).toBe(2)
  })

  it("fails closed with an empty map and logs when any chunk fails (including chunk 2 after chunk 1 succeeds)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const ids = Array.from({ length: 101 }, (_, i) => `3180e000-0000-4000-8000-${String(i).padStart(12, "0")}`)
      let callCount = 0
      const db = fakeDb((call) => {
        callCount += 1
        if (callCount === 1) {
          const asked = (op(call, "args")?.[0] as { p_campaign_ids: string[] }).p_campaign_ids
          return { data: [{ campaign_id: asked[0], last_statement_at: "2026-11-20T10:30:00Z" }] }
        }
        return { error: new Error("chunk 2 unavailable") }
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await listCampaignStatementFreshness(db as any, ids)
      expect(result.size).toBe(0)
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe("listWaitingForAccount", () => {
  const A = "6a7e64c0-0000-4000-8000-000000000001"
  const B = "6a7e64c0-0000-4000-8000-000000000002"

  it("keeps the database's order and reasons, with the campaign rows from managed_campaigns", async () => {
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:campaigns_waiting_for_account")
        return {
          data: [
            { campaign_id: B, account_problem: "no_account", account_has_transactions: false },
            { campaign_id: A, account_problem: "account_not_verified", account_has_transactions: true },
          ],
        }
      if (call.target === "rpc:managed_campaigns")
        return {
          data: [
            { id: A, title: "A" },
            { id: B, title: "B" },
          ],
        }
    }, log)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list = await listWaitingForAccount(db as any)
    expect(list.map((c) => [c.title, c.account_problem, c.account_has_transactions])).toEqual([
      ["B", "no_account", false],
      ["A", "account_not_verified", true],
    ])
    expect(op(log[1], "in")).toEqual(["id", [B, A]])
  })

  it("skips the campaign read when nothing waits, and throws when the database refuses", async () => {
    const log: Call[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await listWaitingForAccount(fakeDb(() => ({ data: [] }), log) as any)).toEqual([])
    expect(log).toHaveLength(1)
    const refused = fakeDb(() => ({ error: { code: "42883", message: "function not found" } }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listWaitingForAccount(refused as any)).rejects.toMatchObject({ code: "42883" })
  })

  it("chunks managed_campaigns id lookups 100 ids at a time, preserves order, and throws on chunk errors", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `6a7e65c0-0000-4000-8000-${String(i).padStart(12, "0")}`)
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:campaigns_waiting_for_account") {
        return {
          data: ids.map((campaign_id, i) => ({
            campaign_id,
            account_problem: i % 2 === 0 ? "no_account" : "name_mismatch",
            account_has_transactions: i === 100,
          })),
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        const chunkIds = (op(call, "in")?.[1] as string[]) ?? []
        return { data: chunkIds.map((id) => ({ id, title: `Campaign ${id.slice(-3)}` })) }
      }
    }, log)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list = await listWaitingForAccount(db as any)
    const managedCalls = log.filter((c) => c.target === "rpc:managed_campaigns")
    expect(managedCalls.map((c) => op(c, "in")?.[1])).toEqual([ids.slice(0, 100), ids.slice(100)])
    expect(list.map((c) => c.id)).toEqual(ids)
    expect(list[100]).toMatchObject({
      id: ids[100],
      account_problem: "no_account",
      account_has_transactions: true,
    })

    const chunkErrorDb = fakeDb((call) => {
      if (call.target === "rpc:campaigns_waiting_for_account") {
        return {
          data: ids.map((campaign_id) => ({
            campaign_id,
            account_problem: "no_account",
            account_has_transactions: false,
          })),
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        const chunkIds = (op(call, "in")?.[1] as string[]) ?? []
        return chunkIds.length === 1
          ? { error: { code: "42501", message: "permission denied" } }
          : { data: chunkIds.map((id) => ({ id, title: id })) }
      }
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listWaitingForAccount(chunkErrorDb as any)).rejects.toMatchObject({ code: "42501" })
  })

  it("labels every reason in Vietnamese, with a fallback for an unknown one", () => {
    expect(accountProblemLabel("organizer_not_verified")).toContain("đặt lại trạng thái xác minh")
    expect(accountProblemLabel("account_not_verified")).toContain("bị bộ phận tài chính khóa")
    expect(accountProblemLabel("name_mismatch")).toContain("không còn trùng tên pháp lý")
    expect(accountProblemLabel("something_new")).toBe("Tài khoản nhận tiền không dùng được.")
  })
})

describe("listOrganizersToVerify", () => {
  const makeOrganizer = (
    user_id: string,
    verification_status: Organizer["verification_status"],
    created_at: string
  ): Organizer => ({
    user_id,
    kind: "individual",
    legal_name: `Pháp lý ${user_id}`,
    display_name: `Hiển thị ${user_id}`,
    phone: null,
    verification_status,
    verified_at: null,
    created_at,
  })

  it("queries pending and unverified oldest-first ahead of rejected so 50 rejected rows never starve fresh profiles", async () => {
    const rejectedPool = Array.from({ length: 50 }, (_, i) =>
      makeOrganizer(
        `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        "rejected",
        `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:${String(i).padStart(2, "0")}Z`
      )
    )
    const pendingNew = makeOrganizer("90000000-0000-4000-8000-000000000001", "pending", "2026-11-18T01:00:00Z")
    const unverifiedNew = makeOrganizer("90000000-0000-4000-8000-000000000002", "unverified", "2026-11-18T02:00:00Z")
    const allRows = [...rejectedPool, pendingNew, unverifiedNew]
    const log: Call[] = []

    const db = fakeDb((call) => {
      if (call.target !== "organizers") return undefined
      const inOp = op(call, "in")
      const eqOp = op(call, "eq")
      const lim = (op(call, "limit")?.[0] as number | undefined) ?? allRows.length
      const statuses = inOp
        ? (inOp[1] as Organizer["verification_status"][])
        : eqOp
          ? [eqOp[1] as Organizer["verification_status"]]
          : []
      const filtered = allRows
        .filter((r) => statuses.includes(r.verification_status))
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.user_id.localeCompare(b.user_id))
        .slice(0, lim)
      return { data: filtered }
    }, log)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await listOrganizersToVerify(db as any, 50)

    expect(log).toHaveLength(2)
    expect(op(log[0], "in")).toEqual(["verification_status", ["pending", "unverified"]])
    expect(log[0].ops.filter(([n]) => n === "order")).toEqual([
      ["order", "created_at", { ascending: true }],
      ["order", "user_id", { ascending: true }],
    ])
    expect(op(log[0], "limit")).toEqual([50])

    expect(op(log[1], "eq")).toEqual(["verification_status", "rejected"])
    expect(log[1].ops.filter(([n]) => n === "order")).toEqual([
      ["order", "created_at", { ascending: true }],
      ["order", "user_id", { ascending: true }],
    ])
    expect(op(log[1], "limit")).toEqual([48])

    expect(result).toHaveLength(50)
    expect(result.slice(0, 2).map((o) => o.user_id)).toEqual([pendingNew.user_id, unverifiedNew.user_id])
    expect(result.slice(2).every((o) => o.verification_status === "rejected")).toBe(true)
  })

  it("skips querying rejected profiles when actionable profiles already fill limit, or when limit <= 0", async () => {
    const actionable = [
      makeOrganizer("90000000-0000-4000-8000-000000000001", "pending", "2026-11-18T01:00:00Z"),
      makeOrganizer("90000000-0000-4000-8000-000000000002", "unverified", "2026-11-18T02:00:00Z"),
    ]
    const log: Call[] = []
    const db = fakeDb(() => ({ data: actionable }), log)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await listOrganizersToVerify(db as any, 0)).toEqual([])
    expect(log).toHaveLength(0)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const full = await listOrganizersToVerify(db as any, 2)
    expect(full).toEqual(actionable)
    expect(log).toHaveLength(1)
    expect(op(log[0], "in")).toEqual(["verification_status", ["pending", "unverified"]])
  })

  it("deduplicates user_id across reads and throws when either read fails", async () => {
    const raced = makeOrganizer("90000000-0000-4000-8000-000000000001", "pending", "2026-11-18T01:00:00Z")
    const otherRejected = makeOrganizer("90000000-0000-4000-8000-000000000002", "rejected", "2026-11-10T00:00:00Z")
    const db = fakeDb((call) => {
      if (op(call, "in")) return { data: [raced] }
      return { data: [{ ...raced, verification_status: "rejected" }, otherRejected] }
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const deduped = await listOrganizersToVerify(db as any, 5)
    expect(deduped.map((o) => o.user_id)).toEqual([raced.user_id, otherRejected.user_id])

    const errFirst = fakeDb(() => ({ error: { code: "42501", message: "denied" } }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listOrganizersToVerify(errFirst as any)).rejects.toMatchObject({ code: "42501" })

    const errSecond = fakeDb((call) =>
      op(call, "in") ? { data: [raced] } : { error: { code: "57014", message: "statement timeout" } }
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listOrganizersToVerify(errSecond as any)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("waitingAdvice", () => {
  const now = new Date("2026-11-10T00:00:00Z")
  const PAST = "2026-11-01T00:00:00Z"
  const row = (
    account_problem: string,
    overrides: Partial<{ money: boolean; ends_at: string | null; verified: boolean }> = {}
  ) => ({
    account_problem,
    account_has_transactions: overrides.money ?? false,
    ends_at: overrides.ends_at === undefined ? "2026-12-01T00:00:00Z" : overrides.ends_at,
    organizer: { verification_status: overrides.verified === false ? ("pending" as const) : ("verified" as const) },
  })
  const advise = (...args: Parameters<typeof row>) => waitingAdvice(row(...args), now)

  it("sends back to replace an unusable account", () => {
    const disabled = advise("account_not_verified")
    expect(disabled.note).toBeNull()
    expect(disabled.sendBackReason).toBe(
      "Tài khoản nhận tiền đang gắn không còn dùng được. Hãy nhả tài khoản đang gắn, gắn một tài khoản đã xác minh đứng tên pháp lý hiện tại của bạn rồi gửi duyệt lại. Nếu không nhả được tài khoản, hãy liên hệ đội ngũ Give qua email hi@give.vn."
    )
    expect(advise("name_mismatch").sendBackReason).toMatch(/^Tên chủ tài khoản nhận tiền đang gắn không còn trùng/)
    expect(advise("something_new").sendBackReason).toContain("Hãy nhả tài khoản đang gắn")
  })

  it("does not send back what heals without the organizer editing", () => {
    const unbound = advise("no_account")
    expect(unbound.sendBackReason).toBeNull()
    expect(unbound.note).toContain("trang sửa chiến dịch")
    for (const problem of ["organizer_not_verified", "account_not_verified", "no_account"]) {
      const unverified = advise(problem, { verified: false })
      expect(unverified.sendBackReason).toBeNull()
      expect(unverified.note).toContain("xác minh lại hồ sơ")
    }
    const money = advise("account_not_verified", { money: true })
    expect(money.sendBackReason).toBeNull()
    expect(money.note).toContain("bộ phận tài chính để mở lại tài khoản")
  })

  it("leaves no way forward for an account with money history and another problem", () => {
    for (const problem of ["name_mismatch", "account_not_owned", "something_new"]) {
      const advice = advise(problem, { money: true })
      expect(advice.sendBackReason).toBeNull()
      expect(advice.note).toContain("quản trị viên hệ thống")
    }
    expect(advise("name_mismatch", { money: true, ends_at: PAST }).note).toContain("sẽ không bao giờ tự mở")
    expect(advise("organizer_not_verified", { money: true, verified: false }).note).toContain("xác minh lại hồ sơ")
  })

  it("sends back a foreign account for staff to release", () => {
    const advice = advise("account_not_owned")
    expect(advice.sendBackReason).toMatch(/^Tài khoản nhận tiền đang gắn không đứng tên bạn\. Hãy chờ đội ngũ Give nhả/)
    expect(advice.note).toContain("nhờ bộ phận tài chính hoặc quản trị viên nhả tài khoản đó")
    expect(advice.sendBackReason).not.toMatch(/rồi .* rồi /)
    const unverified = advise("account_not_owned", { verified: false })
    expect(unverified.sendBackReason).toContain("cần được xác minh lại")
    expect(unverified.note).not.toContain("tự mở")
    expect(advise("account_not_owned", { ends_at: PAST }).sendBackReason).toContain(
      "Hãy sửa ngày kết thúc, chờ đội ngũ Give nhả tài khoản không đứng tên bạn"
    )
  })

  it("does not promise a replaceable account heals by re-verifying the organizer", () => {
    for (const problem of ["account_not_verified", "name_mismatch"]) {
      const advice = advise(problem, { verified: false })
      expect(advice.sendBackReason).toBeNull()
      expect(advice.note).toContain("nếu tài khoản vẫn không dùng được, hãy yêu cầu chỉnh sửa")
      expect(advice.note).not.toContain("tự mở")
    }
    const ended = advise("name_mismatch", { verified: false, ends_at: PAST })
    expect(ended.sendBackReason).toContain("sửa ngày kết thúc")
    expect(ended.note).not.toContain("nếu tài khoản vẫn không dùng được")
    expect(advise("no_account", { verified: false }).note).toContain("chiến dịch tự mở")
  })

  it("trusts the queue when the organizer row already reads verified", () => {
    const advice = advise("organizer_not_verified")
    expect(advice.sendBackReason).toBeNull()
    expect(advice.note).toContain("tài khoản đang gắn dùng được trở lại")
    expect(advise("no_account", { verified: false }).note).toContain("gắn tài khoản trong trang sửa chiến dịch")
    expect(advise("account_not_verified", { verified: false }).note).not.toContain("dùng được trở lại")
  })

  it("always sends back an ended campaign to fix its dates, saying what else it needs", () => {
    const ended = advise("account_not_verified", { ends_at: PAST })
    expect(ended.sendBackReason).toContain("Hãy sửa ngày kết thúc, nhả tài khoản đang gắn")
    expect(ended.sendBackReason).toContain("hủy chiến dịch")
    expect(ended.note).toContain("không tự mở")

    const unverified = advise("organizer_not_verified", { ends_at: PAST, verified: false })
    expect(unverified.sendBackReason).toContain("Hãy sửa ngày kết thúc rồi gửi duyệt lại.")
    expect(unverified.sendBackReason).toContain("cần được xác minh lại")
    expect(unverified.note).toContain("xác minh lại hồ sơ")

    const money = advise("account_not_verified", { ends_at: PAST, money: true })
    expect(money.sendBackReason).toContain("bộ phận tài chính mở lại tài khoản")
    expect(money.sendBackReason).not.toContain("nhả tài khoản đang gắn")
    expect(money.note).toContain("bộ phận tài chính")

    expect(advise("no_account", { ends_at: PAST }).sendBackReason).toContain(
      "Hãy sửa ngày kết thúc, gắn một tài khoản đã xác minh đứng tên bạn rồi gửi duyệt lại."
    )
  })
})

describe("listCampaignsNeedingRecovery (DOS/Give#77)", () => {
  const A = "7700c000-0000-4000-8000-000000000001"
  const B = "7700c000-0000-4000-8000-000000000002"
  const GONE = "7700c000-0000-4000-8000-000000000003"

  it("preserves database order, drops disappeared rows, and skips managed_campaigns when empty", async () => {
    const emptyLog: Call[] = []
    const emptyDb = fakeDb(() => ({ data: [] }), emptyLog)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await listCampaignsNeedingRecovery(emptyDb as any)).toEqual([])
    expect(emptyLog.map((c) => c.target)).toEqual(["rpc:campaigns_needing_recovery"])

    const db = fakeDb((call) => {
      if (call.target === "rpc:campaigns_needing_recovery") {
        return {
          data: [
            {
              campaign_id: B,
              recovery_kind: "approved_past_end",
              account_problem: null,
              account_has_transactions: false,
            },
            {
              campaign_id: GONE,
              recovery_kind: "suspended_before_start",
              account_problem: "no_account",
              account_has_transactions: false,
            },
            {
              campaign_id: A,
              recovery_kind: "suspended_before_start",
              account_problem: "account_not_verified",
              account_has_transactions: true,
            },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            { id: A, title: "A" },
            { id: B, title: "B" },
          ],
        }
      }
      return undefined
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = await listCampaignsNeedingRecovery(db as any)
    expect(items.map((r) => [r.id, r.recovery_kind, r.account_problem, r.account_has_transactions])).toEqual([
      [B, "approved_past_end", null, false],
      [A, "suspended_before_start", "account_not_verified", true],
    ])
  })

  it("throws when the RPC or managed_campaigns lookup fails", async () => {
    const rpcErr = fakeDb(() => ({ error: { code: "42501", message: "denied" } }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listCampaignsNeedingRecovery(rpcErr as any)).rejects.toMatchObject({ code: "42501" })

    const readErr = fakeDb((call) =>
      call.target === "rpc:campaigns_needing_recovery"
        ? {
            data: [
              {
                campaign_id: A,
                recovery_kind: "approved_past_end",
                account_problem: null,
                account_has_transactions: false,
              },
            ],
          }
        : { error: { code: "57014", message: "timeout" } }
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listCampaignsNeedingRecovery(readErr as any)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("recoveryAdvice (DOS/Give#77)", () => {
  const advise = (
    recovery_kind: "approved_past_end" | "suspended_before_start",
    overrides: Partial<{
      type: "give" | "back"
      account_problem: string | null
      account_has_transactions: boolean
      verified: boolean
    }> = {}
  ) =>
    recoveryAdvice({
      recovery_kind,
      type: overrides.type ?? "give",
      account_problem: overrides.account_problem === undefined ? null : overrides.account_problem,
      account_has_transactions: overrides.account_has_transactions ?? false,
      organizer: { verification_status: overrides.verified === false ? "pending" : "verified" },
    })

  it("sends back approved_past_end campaigns to update dates", () => {
    const res = advise("approved_past_end")
    expect(res.note).toContain("quá ngày kết thúc")
    expect(res.sendBackReason).toContain("sửa ngày kết thúc rồi gửi duyệt lại")
  })

  it("offers a free-text send-back form for suspended_before_start with a usable account", () => {
    const res = advise("suspended_before_start", { account_problem: null })
    expect(res.sendBackReason).toBe("")
    expect(res.note).toContain("tài khoản nhận tiền vẫn dùng được")
  })

  it("guides account release/binding when suspended_before_start has no transactions", () => {
    const disabled = advise("suspended_before_start", { account_problem: "account_not_verified" })
    expect(disabled.note).toBeNull()
    expect(disabled.sendBackReason).toContain("nhả tài khoản đang gắn")
    expect(disabled.sendBackReason).toContain("hi@give.vn")

    const noAccount = advise("suspended_before_start", { account_problem: "no_account" })
    expect(noAccount.sendBackReason).toContain("gắn một tài khoản đã xác minh đứng tên bạn")

    const foreign = advise("suspended_before_start", { account_problem: "account_not_owned" })
    expect(foreign.note).toContain("bộ phận tài chính hoặc quản trị viên nhả tài khoản đó")
    expect(foreign.sendBackReason).toContain("chờ đội ngũ Give nhả tài khoản không đứng tên bạn")

    const unverified = advise("suspended_before_start", { account_problem: "name_mismatch", verified: false })
    expect(unverified.note).toContain("Xác minh người tổ chức")
    expect(unverified.sendBackReason).toContain("Tên chủ tài khoản nhận tiền đang gắn không còn trùng")
    expect(unverified.sendBackReason).toContain("cần được xác minh lại")

    const orgReset = advise("suspended_before_start", { account_problem: "organizer_not_verified", verified: false })
    expect(orgReset.note).toContain("xác minh lại hồ sơ")
    expect(orgReset.sendBackReason).toContain("cần được xác minh lại")
  })

  it("guides #55/#92 swap for both give and back campaigns with transactions", () => {
    for (const type of ["give", "back"] as const) {
      const withTx = advise("suspended_before_start", {
        type,
        account_problem: "account_not_verified",
        account_has_transactions: true,
      })
      expect(withTx.note).toContain("yêu cầu đổi tài khoản")
      expect(withTx.sendBackReason).toContain("để bộ phận tài chính duyệt")
    }

    // Foreign account with transactions cannot be swapped in editor or released early (give or back).
    for (const type of ["give", "back"] as const) {
      const foreignTx = advise("suspended_before_start", {
        type,
        account_problem: "account_not_owned",
        account_has_transactions: true,
      })
      expect(foreignTx.sendBackReason).toBeNull()
      expect(foreignTx.note).toContain("quản trị viên hệ thống")
    }

    // Campaign with transactions + unverified organizer must ask to re-verify organizer first.
    for (const type of ["give", "back"] as const) {
      const txUnverified = advise("suspended_before_start", {
        type,
        account_problem: "account_not_verified",
        account_has_transactions: true,
        verified: false,
      })
      expect(txUnverified.note).toContain("Xác minh người tổ chức")
      expect(txUnverified.sendBackReason).toContain("cần được xác minh lại trước khi gửi yêu cầu đổi tài khoản")

      // organizer_not_verified with transactions never suggests direct rebinding.
      const orgResetTx = advise("suspended_before_start", {
        type,
        account_problem: "organizer_not_verified",
        account_has_transactions: true,
        verified: false,
      })
      expect(orgResetTx.note).not.toContain("gắn tài khoản mới")
      expect(orgResetTx.note).toContain("yêu cầu đổi tài khoản")
      expect(orgResetTx.sendBackReason).toContain("yêu cầu đổi tài khoản")
    }
  })
})

describe("listViewerCampaignUpdates & update permalinks (DOS/Give#377)", () => {
  const CAMPAIGN = "3770c000-0000-4000-8000-000000000001"
  const UPDATE_1 = "3770a000-0000-4000-8000-000000000001"
  const UPDATE_2 = "3770a000-0000-4000-8000-000000000002"

  it("builds stable #cap-nhat-<id> anchors and encoded campaign update paths", () => {
    expect(campaignUpdateAnchor(UPDATE_1)).toBe(`cap-nhat-${UPDATE_1}`)
    expect(campaignUpdatePath("xay-truong", UPDATE_1)).toBe(`/chien-dich/xay-truong#cap-nhat-${UPDATE_1}`)
  })

  it("calls rpc:list_campaign_updates_for_viewer, preserves unlocked bodies, and forces locked rows to body=null", async () => {
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: UPDATE_2,
              campaign_id: CAMPAIGN,
              title: "Riêng người ủng hộ",
              body: "SHOULD_NEVER_SURVIVE_IF_LOCKED",
              visibility: "backers",
              published_at: "2026-12-07T09:00:00.000Z",
              created_at: "2026-12-07T08:00:00.000Z",
              locked: true,
            },
            {
              id: UPDATE_1,
              campaign_id: CAMPAIGN,
              title: "Công khai",
              body: "Nội dung công khai",
              visibility: "public",
              published_at: "2026-12-07T08:00:00.000Z",
              created_at: "2026-12-07T07:00:00.000Z",
              locked: false,
            },
          ],
        }
      }
      return undefined
    }, log)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await listViewerCampaignUpdates(db as any, CAMPAIGN)
    expect(log).toHaveLength(1)
    expect(log[0].target).toBe("rpc:list_campaign_updates_for_viewer")
    expect(log[0].ops).toEqual([["args", { p_campaign_id: CAMPAIGN }]])
    expect(rows).toEqual([
      {
        id: UPDATE_2,
        campaign_id: CAMPAIGN,
        title: "Riêng người ủng hộ",
        body: null,
        visibility: "backers",
        published_at: "2026-12-07T09:00:00.000Z",
        created_at: "2026-12-07T08:00:00.000Z",
        locked: true,
      },
      {
        id: UPDATE_1,
        campaign_id: CAMPAIGN,
        title: "Công khai",
        body: "Nội dung công khai",
        visibility: "public",
        published_at: "2026-12-07T08:00:00.000Z",
        created_at: "2026-12-07T07:00:00.000Z",
        locked: false,
      },
    ])
  })

  it("propagates RPC errors to the caller", async () => {
    const db = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listViewerCampaignUpdates(db as any, CAMPAIGN)).rejects.toMatchObject({ code: "PGRST301" })
  })
})

describe("read-only public RPC socket retry (DOS/Give#1562)", () => {
  const A = "1562c000-0000-4000-8000-000000000001"

  function socketDrop(): TypeError {
    const err = new TypeError("fetch failed")
    ;(err as { cause?: unknown }).cause = Object.assign(new Error("other side closed"), {
      name: "SocketError",
      code: "UND_ERR_SOCKET",
    })
    return err
  }

  it("retries listPublicCampaigns on a thrown socket error, keeps null filters, and returns data", async () => {
    vi.useFakeTimers()
    try {
      const rpcCalls: [string, Record<string, unknown>][] = []
      let discoverAttempts = 0
      const db = {
        rpc: (fn: string, args: Record<string, unknown>) => {
          rpcCalls.push([fn, args])
          if (fn === "discover_campaigns") {
            discoverAttempts += 1
            if (discoverAttempts === 1) return Promise.reject(socketDrop())
            return Promise.resolve({ data: [{ campaign_id: A, total_count: 1 }], error: null })
          }
          if (fn === "public_campaign_organizers") {
            return Promise.resolve({
              data: [
                {
                  campaign_id: A,
                  display_name: "Quỹ Bản Mây",
                  kind: "organization",
                  verification_status: "verified",
                  handle: "quy-ban-may",
                },
              ],
              error: null,
            })
          }
          return Promise.resolve({ data: [], error: null })
        },
        from: () => ({
          select: () => ({
            in: () => Promise.resolve({ data: [{ id: A, title: "A" }], error: null }),
          }),
        }),
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pending = listPublicCampaigns(db as any, DEFAULT_DISCOVERY, [])
      await vi.runAllTimersAsync()
      const page = await pending

      expect(page.total).toBe(1)
      expect(page.campaigns).toEqual([
        {
          id: A,
          title: "A",
          organizer: {
            display_name: "Quỹ Bản Mây",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-ban-may",
          },
        },
      ])
      expect(rpcCalls.filter(([fn]) => fn === "discover_campaigns")).toEqual([
        [
          "discover_campaigns",
          { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "featured", p_limit: 24 },
        ],
        [
          "discover_campaigns",
          { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "featured", p_limit: 24 },
        ],
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("retries listCampaignOrganizers, listCampaignStatementFreshness, listViewerCampaignUpdates, and getPublicOrganizer on socket drops", async () => {
    vi.useFakeTimers()
    try {
      const wrappedDrop = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      const attempts = new Map<string, number>()
      const db = {
        rpc: (fn: string) => {
          const count = (attempts.get(fn) ?? 0) + 1
          attempts.set(fn, count)
          if (count === 1) return Promise.resolve({ data: null, error: wrappedDrop })
          if (fn === "public_campaign_organizers") {
            return Promise.resolve({
              data: [
                {
                  campaign_id: A,
                  display_name: "Org",
                  kind: "organization",
                  verification_status: "verified",
                  handle: "org",
                },
              ],
              error: null,
            })
          }
          if (fn === "public_campaign_statement_freshness") {
            return Promise.resolve({
              data: [{ campaign_id: A, last_statement_at: "2026-12-30T00:00:00Z" }],
              error: null,
            })
          }
          if (fn === "list_campaign_updates_for_viewer") {
            return Promise.resolve({
              data: [
                {
                  id: "u1",
                  campaign_id: A,
                  title: "Tin mới",
                  body: "Nội dung",
                  visibility: "public",
                  published_at: "2026-12-30T00:00:00Z",
                  created_at: "2026-12-30T00:00:00Z",
                  locked: false,
                },
              ],
              error: null,
            })
          }
          if (fn === "public_organizer") {
            return Promise.resolve({
              data: [
                {
                  display_name: "Org",
                  kind: "organization",
                  verification_status: "verified",
                  handle: "org",
                },
              ],
              error: null,
            })
          }
          return Promise.resolve({ data: [], error: null })
        },
      }

      const pending = Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        listCampaignOrganizers(db as any, [A]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        listCampaignStatementFreshness(db as any, [A]),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        listViewerCampaignUpdates(db as any, A),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        getPublicOrganizer(db as any, A),
      ])
      await vi.runAllTimersAsync()
      const [orgs, freshness, updates, org] = await pending

      expect(orgs.get(A)?.display_name).toBe("Org")
      expect(freshness.get(A)).toBe("2026-12-30T00:00:00Z")
      expect(updates).toHaveLength(1)
      expect(org?.display_name).toBe("Org")
      expect(attempts.get("public_campaign_organizers")).toBe(2)
      expect(attempts.get("public_campaign_statement_freshness")).toBe(2)
      expect(attempts.get("list_campaign_updates_for_viewer")).toBe(2)
      expect(attempts.get("public_organizer")).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("never retries Postgres errors on discover_campaigns", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listPublicCampaigns({ rpc } as any, DEFAULT_DISCOVERY, [])).rejects.toMatchObject({ code: "42501" })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
