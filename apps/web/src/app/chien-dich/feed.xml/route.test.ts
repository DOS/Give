import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { CAMPAIGNS_RSS_LIMIT } from "@/lib/rss-feed"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => ({ data: [] })) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called by /chien-dich/feed.xml")
  },
}))

const { dynamic, GET, HEAD } = await import("./route")

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("GET & HEAD /chien-dich/feed.xml (Give v112E, DOS/Give#1517)", () => {
  it("uses anonymous dbAs() ONLY (zero dbService, zero cookies), queries live campaigns up to 30, and returns valid RSS 2.0 XML with CDN headers", async () => {
    expect(dynamic).toBe("force-dynamic")

    const routeSource = readFileSync(resolve(__dirname, "route.ts"), "utf8")
    const codeOnly = routeSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toContain("dbService")
    expect(codeOnly).not.toContain("next/headers")
    expect(codeOnly).not.toContain("cookies(")
    expect(codeOnly).not.toContain("headers(")

    state.handler = (call) => {
      if (call.target !== "campaigns") return { data: [] }
      if (op(call, "not")?.[0] === "starts_at") {
        return {
          data: [
            {
              id: "c-live-1",
              slug: "xay-truong-ban-may",
              type: "give",
              title: "Xây trường <Bản Mây> & gọi 0912345678",
              summary: "Gửi hỗ trợ qua email donor@example.com hoặc STK 19036543210012 cho 120 học sinh.",
              goal_amount: 120_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-20T00:00:00.000Z",
              approved_at: "2026-12-19T12:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              created_at: "2026-12-19T00:00:00.000Z",
              updated_at: "2026-12-29T12:00:00.000Z",
            },
            // Non-live & unsafe rows returned by a misbehaving query must be dropped by TS double-checks:
            {
              id: "c-draft",
              slug: "nhap-bi-mat",
              type: "give",
              title: "Bản nháp bí mật",
              summary: "Không được lộ",
              goal_amount: 10_000_000,
              status: "draft",
              prelaunch_public: false,
              starts_at: "2026-12-29T00:00:00.000Z",
              approved_at: null,
              ends_at: null,
              created_at: "2026-12-29T00:00:00.000Z",
              updated_at: "2026-12-29T00:00:00.000Z",
            },
            {
              id: "c-prelaunch",
              slug: "sap-ra-mat-teaser",
              type: "give",
              title: "Teaser sắp ra mắt",
              summary: "Prelaunch teaser",
              goal_amount: 20_000_000,
              status: "approved",
              prelaunch_public: true,
              starts_at: "2999-06-01T00:00:00.000Z",
              approved_at: "2026-12-29T00:00:00.000Z",
              ends_at: null,
              created_at: "2026-12-29T00:00:00.000Z",
              updated_at: "2026-12-29T00:00:00.000Z",
            },
            {
              id: "c-suspended",
              slug: "bi-tam-dung",
              type: "give",
              title: "Chiến dịch tạm dừng",
              summary: "Suspended",
              goal_amount: 30_000_000,
              status: "suspended",
              prelaunch_public: false,
              starts_at: "2026-12-29T00:00:00.000Z",
              approved_at: "2026-12-29T00:00:00.000Z",
              ends_at: null,
              created_at: "2026-12-29T00:00:00.000Z",
              updated_at: "2026-12-29T00:00:00.000Z",
            },
            {
              id: "c-expired",
              slug: "da-het-han-chua-cron",
              type: "give",
              title: "Chiến dịch đã hết hạn",
              summary: "Expired live",
              goal_amount: 40_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2025-01-01T00:00:00.000Z",
              approved_at: "2025-01-01T00:00:00.000Z",
              ends_at: "2025-02-01T00:00:00.000Z",
              created_at: "2025-01-01T00:00:00.000Z",
              updated_at: "2025-01-01T00:00:00.000Z",
            },
            {
              id: "c-bad-slug",
              slug: "../evil",
              type: "give",
              title: "Slug lỗi",
              summary: "Invalid slug",
              goal_amount: 10_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-29T00:00:00.000Z",
              approved_at: "2026-12-29T00:00:00.000Z",
              ends_at: null,
              created_at: "2026-12-29T00:00:00.000Z",
              updated_at: "2026-12-29T00:00:00.000Z",
            },
          ],
        }
      }
      return {
        data: [
          {
            id: "c-live-2",
            slug: "sach-noi-mien-phi",
            type: "back",
            title: "Thư viện sách nói cộng đồng",
            summary: null,
            goal_amount: 50_000_000,
            status: "live",
            prelaunch_public: false,
            starts_at: null,
            approved_at: "2026-12-21T08:00:00.000Z",
            ends_at: null,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-28T06:00:00.000Z",
          },
        ],
      }
    }

    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("set-cookie")).toBeNull()

    expect(state.dbAsTokens).toEqual([undefined])
    expect(state.dbServiceCalls).toBe(0)

    const datedCall = state.calls.find((c) => c.target === "campaigns" && op(c, "not")?.[0] === "starts_at")
    const approvedCall = state.calls.find((c) => c.target === "campaigns" && op(c, "not") === undefined)
    expect(datedCall).toBeDefined()
    expect(approvedCall).toBeDefined()
    for (const q of [datedCall, approvedCall]) {
      expect(op(q, "eq")).toEqual(["status", "live"])
      expect(op(q, "is")).toEqual(["payments_stopped_at", null])
      expect(op(q, "or")?.[0]).toMatch(/^ends_at\.is\.null,ends_at\.gt\.\d{4}-\d{2}-\d{2}T/)
      expect(op(q, "limit")).toEqual([CAMPAIGNS_RSS_LIMIT])
    }
    expect(op(datedCall, "lte")?.[0]).toBe("starts_at")
    expect(op(datedCall, "lte")?.[1]).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(op(approvedCall, "lte")).toBeUndefined()
    expect(approvedCall?.ops.filter((entry) => entry[0] === "or").map((entry) => entry[1])).toEqual([
      expect.stringMatching(/^ends_at\.is\.null,ends_at\.gt\.\d{4}-\d{2}-\d{2}T/),
      expect.stringMatching(/^starts_at\.is\.null,starts_at\.lte\.\d{4}-\d{2}-\d{2}T/),
    ])
    expect(op(approvedCall, "is")).toEqual(["payments_stopped_at", null])
    expect(datedCall?.ops.filter((entry) => entry[0] === "order").map((entry) => entry.slice(1))).toEqual([
      ["starts_at", { ascending: false }],
      ["id", { ascending: true }],
    ])
    expect(approvedCall?.ops.filter((entry) => entry[0] === "order").map((entry) => entry.slice(1))).toEqual([
      ["approved_at", { ascending: false, nullsFirst: false }],
      ["created_at", { ascending: false }],
      ["id", { ascending: true }],
    ])

    const xml = await res.text()
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain(
      '<atom:link href="https://give.vn/chien-dich/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).toContain("<link>https://give.vn/chien-dich/xay-truong-ban-may</link>")
    expect(xml).toContain("<link>https://give.vn/chien-dich/sach-noi-mien-phi</link>")
    expect(xml).toContain("&lt;Bản Mây&gt; &amp;")
    expect(xml).toContain("120.000.000 ₫")
    // Immediate-on-approval campaign (approved_at 2026-12-21) sorts ahead of older scheduled campaign (starts_at 2026-12-20)
    expect(xml.indexOf("sach-noi-mien-phi")).toBeLessThan(xml.indexOf("xay-truong-ban-may"))
    expect(xml).toContain("<pubDate>Mon, 21 Dec 2026 08:00:00 GMT</pubDate>")
    expect(xml).toContain("<pubDate>Sun, 20 Dec 2026 00:00:00 GMT</pubDate>")
    expect(xml).toContain("<lastBuildDate>Tue, 29 Dec 2026 12:00:00 GMT</lastBuildDate>")

    // Draft, pre-launch, suspended, expired, and invalid-slug rows are NEVER leaked
    expect(xml).not.toContain("nhap-bi-mat")
    expect(xml).not.toContain("Bản nháp bí mật")
    expect(xml).not.toContain("sap-ra-mat-teaser")
    expect(xml).not.toContain("bi-tam-dung")
    expect(xml).not.toContain("da-het-han-chua-cron")
    expect(xml).not.toContain("../evil")

    // Zero PII leaked
    expect(xml).not.toContain("0912345678")
    expect(xml).not.toContain("donor@example.com")
    expect(xml).not.toContain("19036543210012")
    expect(detectTextPiiKinds(xml)).toEqual([])

    // HEAD mirrors status and headers with empty body
    const headRes = await HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8")
    expect(headRes.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("ranks newly approved null-start and late-approved (starts_at < approved_at) campaigns ahead of 30 older dated live campaigns and caps the merged feed at 30", async () => {
    const datedRows = Array.from({ length: 30 }, (_, idx) => ({
      id: `dated-${String(idx + 1).padStart(2, "0")}`,
      slug: `dated-campaign-${idx + 1}`,
      type: "give" as const,
      title: `Chiến dịch theo lịch ${idx + 1}`,
      summary: "Mô tả ngắn",
      goal_amount: 10_000_000,
      status: "live" as const,
      prelaunch_public: false,
      starts_at: new Date(Date.UTC(2026, 11, 20, 0, 30 - idx, 0)).toISOString(),
      approved_at: new Date(Date.UTC(2026, 11, 19, 0, 0, 0)).toISOString(),
      ends_at: null,
      created_at: new Date(Date.UTC(2026, 11, 18, 0, 0, 0)).toISOString(),
      updated_at: new Date(Date.UTC(2026, 11, 20, 0, 30 - idx, 0)).toISOString(),
    }))

    const lateApprovedRow = {
      id: "late-approved-newest",
      slug: "duyet-sau-ngay-bat-dau",
      type: "give" as const,
      title: "Chiến dịch duyệt sau ngày bắt đầu dự kiến",
      summary: "starts_at cũ hơn nhưng vừa được duyệt mở hôm nay.",
      goal_amount: 90_000_000,
      status: "live" as const,
      prelaunch_public: false,
      starts_at: "2026-12-01T00:00:00.000Z",
      approved_at: "2026-12-29T18:00:00.000Z",
      ends_at: null,
      created_at: "2026-11-15T00:00:00.000Z",
      updated_at: "2026-12-29T18:00:00.000Z",
    }

    const newerNullStartRow = {
      id: "null-start-newest",
      slug: "mo-ngay-khi-duyet-moi-nhat",
      type: "give" as const,
      title: "Chiến dịch mở ngay khi duyệt",
      summary: "Vừa được duyệt hôm nay dù tạo bản nháp từ tháng trước.",
      goal_amount: 80_000_000,
      status: "live" as const,
      prelaunch_public: false,
      starts_at: null,
      approved_at: "2026-12-29T15:30:00.000Z",
      ends_at: null,
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-12-29T15:30:00.000Z",
    }

    state.handler = (call) => {
      if (call.target !== "campaigns") return { data: [] }
      if (op(call, "not")?.[0] === "starts_at") return { data: datedRows }
      return { data: [lateApprovedRow, newerNullStartRow, datedRows[0]] }
    }

    const res = await GET()
    expect(res.status).toBe(200)
    const xml = await res.text()
    expect(xml.match(/<item>/g)?.length).toBe(CAMPAIGNS_RSS_LIMIT)
    expect(xml).toContain("<link>https://give.vn/chien-dich/duyet-sau-ngay-bat-dau</link>")
    expect(xml).toContain("<pubDate>Tue, 29 Dec 2026 18:00:00 GMT</pubDate>")
    expect(xml).toContain("<link>https://give.vn/chien-dich/mo-ngay-khi-duyet-moi-nhat</link>")
    expect(xml).toContain("<pubDate>Tue, 29 Dec 2026 15:30:00 GMT</pubDate>")
    expect(xml.indexOf("duyet-sau-ngay-bat-dau")).toBeLessThan(xml.indexOf("mo-ngay-khi-duyet-moi-nhat"))
    expect(xml.indexOf("mo-ngay-khi-duyet-moi-nhat")).toBeLessThan(xml.indexOf("dated-campaign-1"))
    // Duplicate datedRows[0] is deduplicated and the 2 oldest dated rows (29th, 30th) are evicted so total stays 30
    expect(xml.match(/<link>https:\/\/give\.vn\/chien-dich\/dated-campaign-1<\/link>/g)?.length).toBe(1)
    expect(xml).not.toContain("dated-campaign-29")
    expect(xml).not.toContain("dated-campaign-30")
  })

  it("returns 200 valid empty RSS 2.0 XML when zero live campaigns exist", async () => {
    state.handler = () => ({ data: [] })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8")
    const xml = await res.text()
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(xml).not.toContain("<item>")
  })

  it("fails closed with 503 + Cache-Control: no-store + zero Set-Cookie on DB errors without leaking internal details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({
      data: null,
      error: { code: "57014", message: "SENSITIVE_DB_ERR 0912345678 secret-host" },
    })

    const getRes = await GET()
    expect(getRes.status).toBe(503)
    expect(getRes.headers.get("cache-control")).toBe("no-store")
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(getRes.headers.get("set-cookie")).toBeNull()
    const body = await getRes.text()
    expect(body).toBe("Service Unavailable")
    expect(body).not.toContain("SENSITIVE_DB_ERR")
    expect(body).not.toContain("0912345678")

    const headRes = await HEAD()
    expect(headRes.status).toBe(503)
    expect(headRes.headers.get("cache-control")).toBe("no-store")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
    expect(errorSpy).toHaveBeenCalled()
  })

  it("applies defensive starts_at <= nowIso bounds on both datedRes and approvedRes plus TS guard so future-dated live rows cannot consume slots or leak (Give v113A, DOS/Give#1524)", async () => {
    vi.useFakeTimers()
    try {
      const fixedNow = new Date("2026-12-31T01:00:00.000Z")
      vi.setSystemTime(fixedNow)
      const expectedIso = fixedNow.toISOString()

      const futureRows = Array.from({ length: CAMPAIGNS_RSS_LIMIT }, (_, idx) => ({
        id: `c-future-${idx + 1}`,
        slug: `tuong-lai-chua-mo-${idx + 1}`,
        type: "give" as const,
        title: `Chiến dịch ngày mở tương lai ${idx + 1}`,
        summary: "Không được chiếm chỗ trước starts_at",
        goal_amount: 50_000_000,
        status: "live" as const,
        prelaunch_public: false,
        starts_at: "2027-01-15T00:00:00.000Z",
        approved_at: "2026-12-30T18:00:00.000Z",
        ends_at: null,
        created_at: "2026-12-30T00:00:00.000Z",
        updated_at: "2026-12-30T00:00:00.000Z",
      }))
      const startedRow = {
        id: "c-started-live",
        slug: "da-mo-hop-le",
        type: "give" as const,
        title: "Chiến dịch đã mở hợp lệ",
        summary: "Hiển thị bình thường",
        goal_amount: 60_000_000,
        status: "live" as const,
        prelaunch_public: false,
        starts_at: "2026-12-30T12:00:00.000Z",
        approved_at: "2026-12-30T00:00:00.000Z",
        ends_at: null,
        created_at: "2026-12-30T00:00:00.000Z",
        updated_at: "2026-12-30T12:00:00.000Z",
      }
      const immediateRow = {
        id: "c-immediate-live",
        slug: "mo-ngay-hop-le",
        type: "give" as const,
        title: "Chiến dịch mở ngay hợp lệ",
        summary: "starts_at null vẫn hiển thị bình thường",
        goal_amount: 45_000_000,
        status: "live" as const,
        prelaunch_public: false,
        starts_at: null,
        approved_at: "2026-12-30T14:00:00.000Z",
        ends_at: null,
        created_at: "2026-12-30T00:00:00.000Z",
        updated_at: "2026-12-30T14:00:00.000Z",
      }

      state.handler = (call) => {
        if (call.target !== "campaigns") return { data: [] }
        if (op(call, "not")?.[0] === "starts_at") {
          const allDatedRows = [...futureRows, startedRow]
          const lteFilter = op(call, "lte")
          const lteBound = lteFilter?.[0] === "starts_at" && typeof lteFilter[1] === "string" ? lteFilter[1] : null
          const filtered = lteBound !== null ? allDatedRows.filter((row) => row.starts_at <= lteBound) : allDatedRows
          return { data: filtered.slice(0, CAMPAIGNS_RSS_LIMIT) }
        }
        const orFilters = call.ops.filter((entry) => entry[0] === "or").map((entry) => String(entry[1] ?? ""))
        const startsOr = orFilters.find((expr) => expr.startsWith("starts_at.is.null,starts_at.lte."))
        const startsBound = startsOr ? startsOr.slice("starts_at.is.null,starts_at.lte.".length) : null
        const allApprovedRows = [...futureRows, immediateRow]
        const filtered =
          startsBound !== null
            ? allApprovedRows.filter((row) => row.starts_at === null || row.starts_at <= startsBound)
            : allApprovedRows
        // Include an anomalous un-filtered future row to verify the TS `isStarted` guard as well
        return { data: [...filtered.slice(0, CAMPAIGNS_RSS_LIMIT), futureRows[0]] }
      }

      const res = await GET()
      expect(res.status).toBe(200)

      const datedCall = state.calls.find((c) => c.target === "campaigns" && op(c, "not")?.[0] === "starts_at")
      const approvedCall = state.calls.find((c) => c.target === "campaigns" && op(c, "not") === undefined)
      expect(op(datedCall, "lte")).toEqual(["starts_at", expectedIso])
      expect(op(datedCall, "or")).toEqual([`ends_at.is.null,ends_at.gt.${expectedIso}`])
      expect(approvedCall?.ops.filter((entry) => entry[0] === "or").map((entry) => entry[1])).toEqual([
        `ends_at.is.null,ends_at.gt.${expectedIso}`,
        `starts_at.is.null,starts_at.lte.${expectedIso}`,
      ])

      const xml = await res.text()
      expect(xml).toContain("<link>https://give.vn/chien-dich/da-mo-hop-le</link>")
      expect(xml).toContain("<link>https://give.vn/chien-dich/mo-ngay-hop-le</link>")
      expect(xml).not.toContain("tuong-lai-chua-mo")
    } finally {
      vi.useRealTimers()
    }
  })

  it("excludes payment-stopped live campaigns via SQL filter and defensive TS guard (DOS/Give#1578)", async () => {
    state.handler = (call) => {
      if (call.target !== "campaigns") return { data: [] }
      if (op(call, "not")?.[0] === "starts_at") {
        return {
          data: [
            {
              id: "c-stopped-1",
              slug: "tam-dung-nhan-tien",
              type: "back",
              title: "Dự án đã bị tạm dừng nhận tiền",
              summary: "Không được xuất hiện trong feed RSS",
              goal_amount: 50_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-20T00:00:00.000Z",
              approved_at: "2026-12-19T12:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              payments_stopped_at: "2026-12-25T00:00:00.000Z",
              created_at: "2026-12-19T00:00:00.000Z",
              updated_at: "2026-12-25T00:00:00.000Z",
            },
            {
              id: "c-ok-1",
              slug: "hop-le-binh-thuong",
              type: "give",
              title: "Chiến dịch hợp lệ",
              summary: "Xuất hiện bình thường",
              goal_amount: 50_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-21T00:00:00.000Z",
              approved_at: "2026-12-19T12:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              payments_stopped_at: null,
              created_at: "2026-12-19T00:00:00.000Z",
              updated_at: "2026-12-21T00:00:00.000Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET()
    expect(res.status).toBe(200)
    const xml = await res.text()
    expect(xml).toContain("<link>https://give.vn/chien-dich/hop-le-binh-thuong</link>")
    expect(xml).not.toContain("tam-dung-nhan-tien")
    for (const q of state.calls.filter((c) => c.target === "campaigns")) {
      expect(op(q, "select")?.[0]).toContain("payments_stopped_at")
      expect(op(q, "is")).toEqual(["payments_stopped_at", null])
    }
  })

  it("canonicalizes beta.give.vn and falls back to https://give.vn on preview/empty origins", async () => {
    state.handler = () => ({ data: [] })

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    expect(await (await GET()).text()).toContain('href="https://beta.give.vn/chien-dich/feed.xml"')

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-git-feat-metados.vercel.app")
    expect(await (await GET()).text()).toContain('href="https://give.vn/chien-dich/feed.xml"')

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await (await GET()).text()).toContain('href="https://give.vn/chien-dich/feed.xml"')
  })
})
