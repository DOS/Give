import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

import { NOTICE_COLUMNS, type Notice } from "@/lib/notices"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  applyNoticeTopicFilter,
  countFilteredUnreadNotices,
  hasActiveNoticeFilters,
  isNoticeStatusFilter,
  isNoticeTopicFilter,
  KNOWN_NOTICE_KINDS,
  latestUnreadNoticeAt,
  listFilteredNotices,
  NOTICE_INBOX_PAGE_SIZE,
  NOTICE_KIND_TOPICS,
  NOTICE_MAX_PAGE,
  NOTICE_TOPIC_FILTERS,
  NOTICE_TOPIC_KINDS,
  NOTICE_TOPIC_LABELS,
  noticesHref,
  noticeTopicOfKind,
  parseNoticeFilters,
} from "./notice-filters"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asDb = (db: ReturnType<typeof fakeDb>) => db as any

function makeNotice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    kind: "explain_spending",
    campaign_id: CAMPAIGN,
    payload: {},
    created_at: "2026-12-08T02:00:00.123456+00:00",
    read_at: null,
    ...overrides,
  }
}

describe("notice-filters: exhaustive kind mapping", () => {
  it("maps every single case handled by describeNotice in notices.ts to a known topic bucket", () => {
    const noticesSource = readFileSync(resolve(process.cwd(), "src/lib/notices.ts"), "utf8")
    const switchStart = noticesSource.indexOf("switch (notice.kind)")
    const switchEnd = noticesSource.indexOf("default:", switchStart)
    expect(switchStart).toBeGreaterThan(-1)
    expect(switchEnd).toBeGreaterThan(switchStart)

    const switchBlock = noticesSource.slice(switchStart, switchEnd)
    const kindsInDescribeNotice = [...switchBlock.matchAll(/case\s+"([a-z0-9_]+)"\s*:/g)].map((m) => m[1])
    expect(kindsInDescribeNotice.length).toBeGreaterThanOrEqual(20)

    for (const kind of kindsInDescribeNotice) {
      expect(KNOWN_NOTICE_KINDS).toContain(kind)
      const topic = noticeTopicOfKind(kind)
      expect(["donations", "campaigns", "following"]).toContain(topic)
      expect(NOTICE_TOPIC_LABELS[topic]).toBeTruthy()
    }

    // No orphan/stale kinds in NOTICE_KIND_TOPICS that aren't in describeNotice
    expect([...KNOWN_NOTICE_KINDS].sort()).toEqual([...new Set(kindsInDescribeNotice)].sort())
  })

  it("partitions known kinds disjointly across donations, campaigns, and following", () => {
    const combined = [...NOTICE_TOPIC_KINDS.donations, ...NOTICE_TOPIC_KINDS.campaigns, ...NOTICE_TOPIC_KINDS.following]
    expect(new Set(combined).size).toBe(combined.length)
    expect(combined.sort()).toEqual([...KNOWN_NOTICE_KINDS].sort())

    // Spot-check key representative kinds
    expect(NOTICE_KIND_TOPICS.payment_due).toBe("donations")
    expect(NOTICE_KIND_TOPICS.payment_reminder).toBe("donations")
    expect(NOTICE_KIND_TOPICS.payment_account_changed).toBe("donations")
    expect(NOTICE_KIND_TOPICS.pledge_cancelled).toBe("donations")
    expect(NOTICE_KIND_TOPICS.pledge_lapsed).toBe("donations")
    expect(NOTICE_KIND_TOPICS.refund_due).toBe("donations")
    expect(NOTICE_KIND_TOPICS.payment_requests_stopped).toBe("donations")
    expect(NOTICE_KIND_TOPICS.payment_requests_resumed).toBe("donations")
    expect(NOTICE_KIND_TOPICS.plan_reminder).toBe("donations")
    expect(NOTICE_KIND_TOPICS.plan_followup).toBe("donations")
    expect(NOTICE_KIND_TOPICS.plan_ended).toBe("donations")
    expect(NOTICE_KIND_TOPICS.survey_ready).toBe("donations")

    expect(NOTICE_KIND_TOPICS.explain_spending).toBe("campaigns")
    expect(NOTICE_KIND_TOPICS.refund_owed).toBe("campaigns")
    expect(NOTICE_KIND_TOPICS.account_verified).toBe("campaigns")
    expect(NOTICE_KIND_TOPICS.account_rejected).toBe("campaigns")
    expect(NOTICE_KIND_TOPICS.moderator_inquiry).toBe("campaigns")

    expect(NOTICE_KIND_TOPICS.campaign_launched).toBe("following")
    expect(NOTICE_KIND_TOPICS.campaign_update_posted).toBe("following")
    expect(NOTICE_KIND_TOPICS.organizer_campaign_launched).toBe("following")
    expect(NOTICE_KIND_TOPICS.campaign_closing_soon).toBe("following")
  })

  it("maps unknown/future kinds and prototype keys safely to the 'other' fallback bucket", () => {
    expect(noticeTopicOfKind("future_notice_kind_v9")).toBe("other")
    expect(noticeTopicOfKind("")).toBe("other")
    expect(noticeTopicOfKind("toString")).toBe("other")
    expect(noticeTopicOfKind("constructor")).toBe("other")
    expect(noticeTopicOfKind("__proto__")).toBe("other")
    expect(NOTICE_TOPIC_LABELS.other).toBe("Khác")
  })

  it("validates status and topic filter guards", () => {
    for (const topic of NOTICE_TOPIC_FILTERS) expect(isNoticeTopicFilter(topic)).toBe(true)
    expect(isNoticeTopicFilter("unknown")).toBe(false)
    expect(isNoticeStatusFilter("all")).toBe(true)
    expect(isNoticeStatusFilter("unread")).toBe(true)
    expect(isNoticeStatusFilter("read")).toBe(false)
  })
})

describe("parseNoticeFilters & noticesHref", () => {
  it("normalizes missing, malformed, and out-of-range query params safely", () => {
    expect(parseNoticeFilters({})).toEqual({ status: "all", topic: "all", page: 1 })
    expect(parseNoticeFilters({ status: "unread", topic: "donations", page: "3" })).toEqual({
      status: "unread",
      topic: "donations",
      page: 3,
    })
    expect(parseNoticeFilters({ status: ["unread", "all"], topic: ["following"], page: ["002"] })).toEqual({
      status: "unread",
      topic: "following",
      page: 2,
    })
    expect(parseNoticeFilters({ status: "invalid", topic: "bogus", page: "-5" })).toEqual({
      status: "all",
      topic: "all",
      page: 1,
    })
    expect(parseNoticeFilters({ page: "0" }).page).toBe(1)
    expect(parseNoticeFilters({ page: "000" }).page).toBe(1)
    expect(parseNoticeFilters({ page: "0000000002" }).page).toBe(2)
    expect(parseNoticeFilters({ page: "1.5" }).page).toBe(1)
    expect(parseNoticeFilters({ page: "2abc" }).page).toBe(1)
    expect(parseNoticeFilters({ page: "1e5" }).page).toBe(1)
    expect(parseNoticeFilters({ page: String(NOTICE_MAX_PAGE + 1) }).page).toBe(NOTICE_MAX_PAGE)
    expect(parseNoticeFilters({ page: "999999999999999999999" }).page).toBe(NOTICE_MAX_PAGE)
  })

  it("builds canonical URLs omitting defaults and preserving active filters", () => {
    expect(noticesHref()).toBe("/quan-ly/thong-bao")
    expect(noticesHref({ status: "all", topic: "all", page: 1 })).toBe("/quan-ly/thong-bao")
    expect(noticesHref({ status: "unread", topic: "all", page: 1 })).toBe("/quan-ly/thong-bao?status=unread")
    expect(noticesHref({ status: "unread", topic: "donations", page: 2 })).toBe(
      "/quan-ly/thong-bao?status=unread&topic=donations&page=2"
    )
    expect(noticesHref({ topic: "other", page: NOTICE_MAX_PAGE + 50 })).toBe(
      `/quan-ly/thong-bao?topic=other&page=${NOTICE_MAX_PAGE}`
    )
    expect(hasActiveNoticeFilters({ status: "all", topic: "all" })).toBe(false)
    expect(hasActiveNoticeFilters({ status: "unread", topic: "all" })).toBe(true)
    expect(hasActiveNoticeFilters({ status: "all", topic: "campaigns" })).toBe(true)
  })
})

describe("applyNoticeTopicFilter", () => {
  it("applies no kind filter for 'all', .in() for known topics, and .not('kind','in',...) for 'other'", async () => {
    const calls: Call[] = []
    const db = asDb(fakeDb(() => ({ data: [] }), calls))

    await applyNoticeTopicFilter(db.from("notices").select("id"), "all")
    await applyNoticeTopicFilter(db.from("notices").select("id"), "donations")
    await applyNoticeTopicFilter(db.from("notices").select("id"), "other")

    expect(op(calls[0], "in")).toBeUndefined()
    expect(op(calls[0], "not")).toBeUndefined()
    expect(op(calls[1], "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])
    expect(op(calls[2], "not")).toEqual(["kind", "in", `(${KNOWN_NOTICE_KINDS.join(",")})`])
  })
})

describe("listFilteredNotices", () => {
  it("scopes by user_id, applies status & topic filters, deterministic ordering, and bounded range", async () => {
    const calls: Call[] = []
    const rows = [makeNotice({ kind: "payment_due" })]
    const db = fakeDb(() => ({ data: rows, count: 45 }), calls)

    const result = await listFilteredNotices(asDb(db), USER, { status: "unread", topic: "donations", page: 2 })
    expect(result).toEqual({ notices: rows, total: 45, page: 2, totalPages: 3, clamped: false })

    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call.target).toBe("notices")
    expect(op(call, "select")).toEqual([NOTICE_COLUMNS, { count: "exact", head: false }])
    expect(op(call, "eq")).toEqual(["user_id", USER])
    expect(op(call, "is")).toEqual(["read_at", null])
    expect(op(call, "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])
    expect(call.ops.filter(([n]) => n === "order")).toEqual([
      ["order", "created_at", { ascending: false }],
      ["order", "id", { ascending: false }],
    ])
    expect(op(call, "range")).toEqual([NOTICE_INBOX_PAGE_SIZE, NOTICE_INBOX_PAGE_SIZE * 2 - 1])
  })

  it("recovers cleanly from PostgREST PGRST103 by counting and re-fetching the clamped last page", async () => {
    const calls: Call[] = []
    const lastPageRows = [makeNotice({ id: "44444444-4444-4444-8444-444444444444" })]
    const db = fakeDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (!range) return { count: 25 }
      if (range[0] >= 25) return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      return { data: lastPageRows, count: 25 }
    }, calls)

    const result = await listFilteredNotices(asDb(db), USER, { status: "all", topic: "campaigns", page: 5 }, 20)
    expect(result).toEqual({ notices: lastPageRows, total: 25, page: 2, totalPages: 2, clamped: true })
    expect(calls).toHaveLength(3)
    expect(op(calls[0], "range")).toEqual([80, 99])
    expect(op(calls[1], "select")).toEqual(["id", { count: "exact", head: true }])
    expect(op(calls[1], "eq")).toEqual(["user_id", USER])
    expect(op(calls[1], "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.campaigns]])
    expect(op(calls[2], "range")).toEqual([20, 39])
  })

  it("returns clean empty state when PGRST103 happens on an empty filtered inbox", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (op(call, "range")) return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      return { count: 0 }
    }, calls)

    const result = await listFilteredNotices(asDb(db), USER, { status: "unread", topic: "following", page: 3 }, 20)
    expect(result).toEqual({ notices: [], total: 0, page: 1, totalPages: 1, clamped: true })
    expect(calls).toHaveLength(2)
  })

  it("does not loop if the clamped retry also returns PGRST103", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (op(call, "range")) return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      return { count: 25 }
    }, calls)

    const result = await listFilteredNotices(asDb(db), USER, { status: "all", topic: "all", page: 5 }, 20)
    expect(result).toEqual({ notices: [], total: 0, page: 1, totalPages: 1, clamped: true })
    expect(calls).toHaveLength(3)
  })

  it("re-fetches the clamped last page when PostgREST returns empty data with positive total past the end", async () => {
    const calls: Call[] = []
    const rows = [makeNotice()]
    const db = fakeDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (range && range[0] >= 25) return { data: [], count: 25 }
      return { data: rows, count: 25 }
    }, calls)

    const result = await listFilteredNotices(asDb(db), USER, { status: "all", topic: "all", page: 4 }, 20)
    expect(result).toEqual({ notices: rows, total: 25, page: 2, totalPages: 2, clamped: true })
    expect(calls).toHaveLength(2)
    expect(op(calls[1], "range")).toEqual([20, 39])
  })

  it("propagates non-PGRST103 database errors to the error boundary", async () => {
    const db = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } }))
    await expect(listFilteredNotices(asDb(db), USER, { status: "all", topic: "all", page: 1 })).rejects.toMatchObject({
      code: "PGRST301",
    })
  })
})

describe("countFilteredUnreadNotices & latestUnreadNoticeAt", () => {
  it("counts unread notices scoped by user_id and topic, returning 0 on error", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ count: 7 }), calls)
    expect(await countFilteredUnreadNotices(asDb(db), USER, "donations")).toBe(7)
    expect(op(calls[0], "eq")).toEqual(["user_id", USER])
    expect(op(calls[0], "is")).toEqual(["read_at", null])
    expect(op(calls[0], "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])

    const failingDb = fakeDb(() => ({ error: { code: "42501", message: "denied" } }))
    expect(await countFilteredUnreadNotices(asDb(failingDb), USER, "donations")).toBe(0)
  })

  it("reads the exact newest unread created_at timestamp for a topic scope and returns null on error", async () => {
    const calls: Call[] = []
    const ts = "2026-12-08T02:15:30.654321+00:00"
    const db = fakeDb(() => ({ data: [{ created_at: ts }] }), calls)
    expect(await latestUnreadNoticeAt(asDb(db), USER, "campaigns")).toBe(ts)
    expect(op(calls[0], "select")).toEqual(["created_at"])
    expect(op(calls[0], "eq")).toEqual(["user_id", USER])
    expect(op(calls[0], "is")).toEqual(["read_at", null])
    expect(op(calls[0], "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.campaigns]])
    expect(op(calls[0], "limit")).toEqual([1])

    const failingDb = fakeDb(() => ({ error: { code: "57014", message: "timeout" } }))
    expect(await latestUnreadNoticeAt(asDb(failingDb), USER, "all")).toBeNull()
  })
})
