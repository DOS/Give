import { describe, expect, it } from "vitest"

import { NOTICE_TOPIC_KINDS, noticesHref } from "@/lib/notice-filters"
import type { Notice } from "@/lib/notices"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  buildNoticesCsv,
  foldVietnameseSearchText,
  hasActiveNoticeWorkbenchFilters,
  isNoticeWindowFilter,
  isUrgentUnreadNotice,
  listWindowedNotices,
  loadNoticesForExport,
  loadNoticeWorkbenchPage,
  matchesRenderedNoticeQuery,
  neutralizeNoticeCsvCell,
  NOTICE_MAX_QUERY_LENGTH,
  NOTICE_WINDOW_FILTERS,
  NOTICES_CSV_HEADERS,
  noticeCursorFilter,
  noticesExportFilename,
  noticesExportHref,
  noticesWorkbenchHref,
  noticeWindowCutoffIso,
  parseNoticeWorkbenchFilters,
  renderNoticeItem,
  scanFilteredNoticesBounded,
  URGENT_NOTICE_KINDS,
  urgentNoticeLabel,
} from "./notices-workbench"

const USER = "11111111-1111-4111-8111-111111111111"
const STOPPED_CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACTIVE_CAMPAIGN = "55555555-5555-4555-8555-555555555555"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asDb = (db: ReturnType<typeof fakeDb>) => db as any

function makeNotice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    kind: "payment_due",
    campaign_id: ACTIVE_CAMPAIGN,
    payload: {
      campaign_title: "Bàn phím cơ",
      reference_code: "GVACT2345",
      intended_amount: 400_000,
      received_amount: 0,
      payment_due_at: "2026-12-15T03:00:00Z",
    },
    created_at: "2026-12-08T02:00:00.123456+00:00",
    read_at: null,
    ...overrides,
  }
}

describe("notices-workbench: filter parsing & canonical URLs", () => {
  it("parses status, topic, window, q, and page safely and normalizes malformed params", () => {
    expect(parseNoticeWorkbenchFilters({})).toEqual({
      status: "all",
      topic: "all",
      window: "all",
      q: "",
      page: 1,
    })

    expect(
      parseNoticeWorkbenchFilters({
        status: "unread",
        topic: "donations",
        window: "30d",
        q: "  Đèn   ngủ\t\n gỗ  ",
        page: "3",
      })
    ).toEqual({
      status: "unread",
      topic: "donations",
      window: "30d",
      q: "Đèn ngủ gỗ",
      page: 3,
    })

    expect(
      parseNoticeWorkbenchFilters({
        status: "bogus",
        topic: "evil",
        window: "365d",
        q: "a".repeat(NOTICE_MAX_QUERY_LENGTH + 50),
        page: "-2",
      })
    ).toEqual({
      status: "all",
      topic: "all",
      window: "all",
      q: "a".repeat(NOTICE_MAX_QUERY_LENGTH),
      page: 1,
    })

    // Caps search length by Unicode code points without splitting surrogate pairs (no lone surrogates).
    const emojiQuery = parseNoticeWorkbenchFilters({ q: "a" + "😀".repeat(NOTICE_MAX_QUERY_LENGTH + 5) }).q
    expect(Array.from(emojiQuery)).toHaveLength(NOTICE_MAX_QUERY_LENGTH)
    expect(emojiQuery).toBe("a" + "😀".repeat(NOTICE_MAX_QUERY_LENGTH - 1))
    expect(emojiQuery.isWellFormed()).toBe(true)

    for (const w of NOTICE_WINDOW_FILTERS) expect(isNoticeWindowFilter(w)).toBe(true)
    expect(isNoticeWindowFilter("14d")).toBe(false)
  })

  it("produces canonical URLs identical to noticesHref when window and q are default", () => {
    expect(noticesWorkbenchHref()).toBe(noticesHref())
    expect(noticesWorkbenchHref({ status: "unread", topic: "donations", window: "all", q: "", page: 2 })).toBe(
      noticesHref({ status: "unread", topic: "donations", page: 2 })
    )
    expect(noticesWorkbenchHref({ status: "unread", topic: "campaigns", window: "7d", q: "giải trình", page: 2 })).toBe(
      "/quan-ly/thong-bao?status=unread&topic=campaigns&window=7d&q=gi%E1%BA%A3i+tr%C3%ACnh&page=2"
    )

    expect(noticesExportHref({ status: "unread", topic: "donations", window: "30d", q: "GVACT" })).toBe(
      "/quan-ly/thong-bao/export?status=unread&topic=donations&window=30d&q=GVACT"
    )
    expect(noticesExportHref()).toBe("/quan-ly/thong-bao/export")
  })

  it("detects active filters and generates safe ASCII export filenames", () => {
    expect(hasActiveNoticeWorkbenchFilters({ status: "all", topic: "all", window: "all", q: "" })).toBe(false)
    expect(
      hasActiveNoticeWorkbenchFilters({ status: "all", topic: "all", window: "all", q: "\u200b\u200c\uFEFF" })
    ).toBe(false)
    expect(parseNoticeWorkbenchFilters({ q: "\u200b\u200c\uFEFF" }).q).toBe("")
    expect(parseNoticeWorkbenchFilters({ q: "0912\u200b345678" }).q).toBe("0912345678")
    expect(matchesRenderedNoticeQuery({ title: "Thông báo mới", body: "Nội dung" }, "\u200b\u200c\uFEFF")).toBe(true)
    expect(hasActiveNoticeWorkbenchFilters({ status: "all", topic: "all", window: "7d", q: "" })).toBe(true)
    expect(hasActiveNoticeWorkbenchFilters({ status: "all", topic: "all", window: "all", q: "khảo sát" })).toBe(true)

    const fixedNow = new Date("2026-12-09T04:00:00.000Z")
    expect(noticesExportFilename({}, fixedNow)).toBe("give-thong-bao-2026-12-09.csv")
    expect(noticesExportFilename({ status: "unread", topic: "donations", window: "7d", q: "abc" }, fixedNow)).toBe(
      "give-thong-bao-donations-chua-doc-7d-tim-kiem-2026-12-09.csv"
    )
  })

  it("computes accurate window cutoff ISO timestamps", () => {
    const now = new Date("2026-12-09T12:00:00.000Z")
    expect(noticeWindowCutoffIso("all", now)).toBeNull()
    expect(noticeWindowCutoffIso("7d", now)).toBe("2026-12-02T12:00:00.000Z")
    expect(noticeWindowCutoffIso("30d", now)).toBe("2026-11-09T12:00:00.000Z")
    expect(noticeWindowCutoffIso("90d", now)).toBe("2026-09-10T12:00:00.000Z")
  })
})

describe("notices-workbench: urgent action classification & stopped-campaign exclusion", () => {
  it("flags active actionable unread notices and NEVER flags stopped-campaign payment CTAs", () => {
    const paymentDue = makeNotice({ kind: "payment_due", campaign_id: ACTIVE_CAMPAIGN })
    const stoppedPaymentDue = makeNotice({ kind: "payment_due", campaign_id: STOPPED_CAMPAIGN })
    const stoppedReminder = makeNotice({ kind: "payment_reminder", campaign_id: STOPPED_CAMPAIGN })
    const stoppedSwap = makeNotice({ kind: "payment_account_changed", campaign_id: STOPPED_CAMPAIGN })
    const stoppedResumed = makeNotice({ kind: "payment_requests_resumed", campaign_id: STOPPED_CAMPAIGN })
    const creatorResumed = makeNotice({
      kind: "payment_requests_resumed",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: { campaign_title: "Bàn phím cơ", campaign_slug: "ban-phim-co" },
    })
    const surveyReady = makeNotice({
      kind: "survey_ready",
      campaign_id: STOPPED_CAMPAIGN,
      payload: { campaign_title: "Đèn ngủ gỗ", reference_code: "GVSRV1234", survey_title: "Chọn màu" },
    })
    const explainSpending = makeNotice({ kind: "explain_spending", campaign_id: ACTIVE_CAMPAIGN, payload: {} })
    const refundOwed = makeNotice({ kind: "refund_owed", campaign_id: ACTIVE_CAMPAIGN, payload: {} })
    const inquiry = makeNotice({ kind: "moderator_inquiry", campaign_id: ACTIVE_CAMPAIGN, payload: {} })
    const accountRejected = makeNotice({ kind: "account_rejected", campaign_id: null, payload: {} })
    const planReminder = makeNotice({ kind: "plan_reminder", campaign_id: ACTIVE_CAMPAIGN, payload: {} })
    const readUrgent = makeNotice({ kind: "payment_due", read_at: "2026-12-08T03:00:00Z" })

    const stoppedSet = new Set([STOPPED_CAMPAIGN])

    // Active payment due is urgent
    expect(renderNoticeItem(paymentDue, stoppedSet)).toMatchObject({
      isUrgent: true,
      urgentLabel: "Cần thanh toán",
      paymentRequestsStopped: false,
    })

    // All payment notices on stopped campaigns are strictly NOT urgent
    for (const stopped of [stoppedPaymentDue, stoppedReminder, stoppedSwap, stoppedResumed]) {
      const rendered = renderNoticeItem(stopped, stoppedSet)
      expect(rendered.isUrgent).toBe(false)
      expect(rendered.urgentLabel).toBeNull()
      expect(rendered.paymentRequestsStopped).toBe(true)
      expect(rendered.view.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    }

    // Creator copy of payment_requests_resumed (no reference_code) is informational
    expect(isUrgentUnreadNotice(creatorResumed, { paymentRequestsStopped: false })).toBe(false)

    // Non-payment actionable notices remain urgent
    expect(urgentNoticeLabel(surveyReady, { paymentRequestsStopped: true })).toBe("Cần điền khảo sát")
    expect(urgentNoticeLabel(explainSpending)).toBe("Cần giải trình")
    expect(urgentNoticeLabel(refundOwed)).toBe("Cần hoàn tiền")
    expect(urgentNoticeLabel(inquiry)).toBe("Cần phản hồi")
    expect(urgentNoticeLabel(accountRejected)).toBe("Cần kiểm tra tài khoản")

    // Monthly plan reminder is NEVER debt/urgent (design 4.3.4)
    expect(isUrgentUnreadNotice(planReminder)).toBe(false)

    // Already-read notices are NEVER urgent
    expect(isUrgentUnreadNotice(readUrgent)).toBe(false)
  })
})

describe("notices-workbench: rendered Vietnamese keyword search", () => {
  it("matches Vietnamese diacritic-insensitive tokens across rendered title and body ONLY", () => {
    expect(foldVietnameseSearchText("Đèn Ngủ Gỗ")).toBe("den ngu go")

    const active = renderNoticeItem(
      makeNotice({
        kind: "payment_due",
        campaign_id: ACTIVE_CAMPAIGN,
        payload: {
          campaign_title: "Đèn ngủ gỗ",
          reference_code: "GVACT2345",
          secret_internal_token: "SHOULD_NEVER_MATCH",
        },
      }),
      new Set()
    )
    expect(matchesRenderedNoticeQuery(active.view, "den ngu")).toBe(true)
    expect(matchesRenderedNoticeQuery(active.view, "thanh toan den ngu")).toBe(true)
    expect(matchesRenderedNoticeQuery(active.view, "SHOULD_NEVER_MATCH")).toBe(false)
    expect(matchesRenderedNoticeQuery(active.view, "secret_internal_token")).toBe(false)

    // Stopped campaign notice renders neutrally; searching "hãy thanh toán" must NOT match it
    const stopped = renderNoticeItem(
      makeNotice({
        kind: "payment_due",
        campaign_id: STOPPED_CAMPAIGN,
        payload: { campaign_title: "Đèn ngủ gỗ", reference_code: "GVSTP2345" },
      }),
      new Set([STOPPED_CAMPAIGN])
    )
    expect(matchesRenderedNoticeQuery(stopped.view, "tam dung")).toBe(true)
    expect(matchesRenderedNoticeQuery(stopped.view, "hay thanh toan")).toBe(false)
  })
})

describe("notices-workbench: bounded scan, windowed pagination & watermark invariants", () => {
  it("quotes composite cursor values safely for PostgREST .or()", () => {
    expect(
      noticeCursorFilter({
        created_at: "2026-12-08T02:00:00.123456+00:00",
        id: "33333333-3333-4333-8333-333333333333",
      })
    ).toBe(
      'created_at.lt."2026-12-08T02:00:00.123456+00:00",and(created_at.eq."2026-12-08T02:00:00.123456+00:00",id.lt."33333333-3333-4333-8333-333333333333")'
    )
  })

  it("detects exact cap boundary vs overflow in scanFilteredNoticesBounded", async () => {
    const exactRows = Array.from({ length: 3 }, (_, i) =>
      makeNotice({ id: `00000000-0000-4000-8000-00000000000${i + 1}`, created_at: `2026-12-0${8 - i}T00:00:00Z` })
    )
    const exactDb = fakeDb(() => ({ data: exactRows }))
    const exactRes = await scanFilteredNoticesBounded(
      asDb(exactDb),
      USER,
      { status: "all", topic: "all", window: "all" },
      { maxRows: 3, batchSize: 10 }
    )
    expect(exactRes.rows).toHaveLength(3)
    expect(exactRes.isTruncated).toBe(false)

    const overflowRows = [
      ...exactRows,
      makeNotice({ id: "00000000-0000-4000-8000-000000000004", created_at: "2026-12-05T00:00:00Z" }),
    ]
    const overflowDb = fakeDb(() => ({ data: overflowRows }))
    const overflowRes = await scanFilteredNoticesBounded(
      asDb(overflowDb),
      USER,
      { status: "all", topic: "all", window: "all" },
      { maxRows: 3, batchSize: 10 }
    )
    expect(overflowRes.rows).toHaveLength(3)
    expect(overflowRes.isTruncated).toBe(true)
  })

  it("applies .gte('created_at', cutoff) and recovers PGRST103 in listWindowedNotices", async () => {
    const calls: Call[] = []
    const now = new Date("2026-12-09T12:00:00.000Z")
    const db = fakeDb((call) => {
      if (call.target === "notices") {
        const sel = op(call, "select")
        if (sel && typeof sel[1] === "object" && sel[1] !== null && (sel[1] as { head?: boolean }).head) {
          return { count: 25 }
        }
        const range = op(call, "range") as [number, number] | undefined
        if (range && range[0] >= 25) {
          return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
        }
        return { count: 25, data: [makeNotice()] }
      }
      return undefined
    }, calls)

    const res = await listWindowedNotices(
      asDb(db),
      USER,
      { status: "all", topic: "donations", window: "7d", page: 5 },
      { pageSize: 20, now }
    )

    expect(res.page).toBe(2)
    expect(res.totalPages).toBe(2)
    expect(res.clamped).toBe(true)
    expect(op(calls[0], "gte")).toEqual(["created_at", "2026-12-02T12:00:00.000Z"])
    expect(op(calls[0], "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])
  })

  it("always uses latestUnreadNoticeAt (never filtered first row) when keyword or window filter is active", async () => {
    const NEWEST_UNREAD_TS = "2026-12-09T10:00:00.654321+00:00"
    const MATCHED_OLD_TS = "2026-12-01T01:00:00.000000+00:00"
    const calls: Call[] = []

    const db = fakeDb((call) => {
      if (call.target === "notices") {
        const sel = op(call, "select")
        if (sel && typeof sel[1] === "object" && sel[1] !== null && (sel[1] as { head?: boolean }).head) {
          return { count: 3 }
        }
        if (sel?.[0] === "created_at" && op(call, "limit")?.[0] === 1) {
          return { data: [{ created_at: NEWEST_UNREAD_TS }] }
        }
        const inOp = op(call, "in")
        if (inOp && Array.isArray(inOp[1]) && inOp[1].length === URGENT_NOTICE_KINDS.length) {
          return { data: [] }
        }
        return {
          data: [
            makeNotice({
              kind: "campaign_update_posted",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_title: "Xây trường vùng cao",
                update_title: "Đổ mái xong",
                campaign_slug: "xay-truong",
              },
              created_at: MATCHED_OLD_TS,
              read_at: null,
            }),
          ],
        }
      }
      return undefined
    }, calls)

    const result = await loadNoticeWorkbenchPage(asDb(db), USER, {
      status: "all",
      topic: "following",
      window: "all",
      q: "vùng cao",
      page: 1,
    })

    expect(result.items).toHaveLength(1)
    expect(result.markReadBefore).toBe(NEWEST_UNREAD_TS)
    const watermarkCall = calls.find((c) => c.target === "notices" && op(c, "select")?.[0] === "created_at")
    expect(watermarkCall).toBeDefined()
    expect(op(watermarkCall, "gte")).toBeUndefined()
  })

  it("fails closed in loadNoticesForExport when stoppedNoticeCampaigns errors", async () => {
    const db = fakeDb((call) => {
      if (call.target === "notices") return { data: [makeNotice({ campaign_id: ACTIVE_CAMPAIGN })] }
      if (call.target === "campaigns") return { error: { code: "57014", message: "statement timeout" } }
      return undefined
    })

    await expect(
      loadNoticesForExport(asDb(db), USER, { status: "all", topic: "all", window: "all", q: "" })
    ).rejects.toMatchObject({ code: "57014" })
  })

  it("preserves urgentCountOverflow even when all scanned urgent candidates belong to a stopped campaign", async () => {
    const stoppedUrgent = Array.from({ length: 101 }, (_, i) =>
      makeNotice({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        kind: "payment_due",
        campaign_id: STOPPED_CAMPAIGN,
        created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - i * 1000).toISOString(),
        read_at: null,
      })
    )

    const db = fakeDb((call) => {
      if (call.target === "notices") {
        const sel = op(call, "select")
        if (sel && typeof sel[1] === "object" && sel[1] !== null && (sel[1] as { head?: boolean }).head) {
          return { count: 150 }
        }
        const inOp = op(call, "in")
        if (inOp && Array.isArray(inOp[1]) && inOp[1].length === URGENT_NOTICE_KINDS.length) {
          return { data: stoppedUrgent }
        }
        return { count: 150, data: stoppedUrgent.slice(0, 20) }
      }
      if (call.target === "campaigns") {
        return { data: [{ id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-12-08T00:00:00Z" }] }
      }
      return undefined
    })

    const res = await loadNoticeWorkbenchPage(asDb(db), USER, {
      status: "unread",
      topic: "donations",
      window: "all",
      q: "",
      page: 1,
    })

    expect(res.digest.topicUnread.donations).toBe(150)
    expect(res.digest.urgentUnreadCount).toBe(0)
    expect(res.digest.urgentCountOverflow).toBe(true)
  })

  it("streams keyword export batches past output cap and flags isScanCapped when hitting scan bound", async () => {
    // 5 non-matching rows followed by 2 matching rows, with maxRows=2, maxScanRows=7, batchSize=3
    const allRows = [
      ...Array.from({ length: 5 }, (_, i) =>
        makeNotice({
          id: `00000000-0000-4000-8000-00000000000${i + 1}`,
          kind: "account_verified",
          campaign_id: null,
          payload: {},
          created_at: `2026-12-09T0${5 - i}:00:00Z`,
        })
      ),
      makeNotice({
        id: "00000000-0000-4000-8000-000000000006",
        kind: "survey_ready",
        campaign_id: ACTIVE_CAMPAIGN,
        payload: { campaign_title: "Bàn phím cơ", reference_code: "GVOLD001", survey_title: "Chọn switch" },
        created_at: "2026-12-08T02:00:00Z",
      }),
      makeNotice({
        id: "00000000-0000-4000-8000-000000000007",
        kind: "survey_ready",
        campaign_id: ACTIVE_CAMPAIGN,
        payload: { campaign_title: "Bàn phím cơ", reference_code: "GVOLD002", survey_title: "Chọn màu" },
        created_at: "2026-12-08T01:00:00Z",
      }),
      makeNotice({
        id: "00000000-0000-4000-8000-000000000008",
        kind: "account_verified",
        campaign_id: null,
        payload: {},
        created_at: "2026-12-07T01:00:00Z",
      }),
    ]

    let offset = 0
    const db = fakeDb((call) => {
      if (call.target === "notices") {
        const limit = (op(call, "limit")?.[0] as number | undefined) ?? 4
        const slice = allRows.slice(offset, offset + limit)
        offset += Math.min(limit - 1, slice.length)
        return { data: slice }
      }
      return undefined
    })

    const res = await loadNoticesForExport(
      asDb(db),
      USER,
      { status: "all", topic: "all", window: "all", q: "bàn phím" },
      { maxRows: 2, maxScanRows: 7, batchSize: 3 }
    )

    expect(res.items).toHaveLength(2)
    expect(res.isScanCapped).toBe(true)
    expect(res.isTruncated).toBe(true)
  })
})

describe("notices-workbench: safe CSV serializer", () => {
  it("neutralizes all 7 spreadsheet formula triggers including leading whitespace and invisible chars", () => {
    expect(neutralizeNoticeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)")
    expect(neutralizeNoticeCsvCell("+1+1")).toBe("'+1+1")
    expect(neutralizeNoticeCsvCell("-2+3")).toBe("'-2+3")
    expect(neutralizeNoticeCsvCell("@HYPERLINK()")).toBe("'@HYPERLINK()")
    expect(neutralizeNoticeCsvCell("\t=1+1")).toBe("'\t=1+1")
    expect(neutralizeNoticeCsvCell("\r=1+1")).toBe("'\r=1+1")
    expect(neutralizeNoticeCsvCell("\nhello")).toBe("'\nhello")
    expect(neutralizeNoticeCsvCell("  =cmd|' /C calc'!A0")).toBe("'  =cmd|' /C calc'!A0")
    expect(neutralizeNoticeCsvCell("\u200B+cmd")).toBe("'\u200B+cmd")
    expect(neutralizeNoticeCsvCell("Bình thường")).toBe("Bình thường")
  })

  it("serializes UTF-8 BOM, RFC-4180 CSV with ONLY user-visible rendered fields and neutral stopped notices", () => {
    const stoppedItem = renderNoticeItem(
      makeNotice({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "payment_due",
        campaign_id: STOPPED_CAMPAIGN,
        payload: {
          campaign_title: '=IMPORTXML("https://evil.test","//a")',
          reference_code: "GVSTP999",
          secret_token: "TOP_SECRET_TOKEN_XYZ",
        },
        created_at: "2026-12-08T02:00:00Z",
        read_at: null,
      }),
      new Set([STOPPED_CAMPAIGN])
    )
    const formulaTitleItem = {
      ...renderNoticeItem(
        makeNotice({
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          kind: "moderator_inquiry",
          campaign_id: ACTIVE_CAMPAIGN,
          payload: {
            campaign_title: 'Dự án, "có dấu phẩy"',
            note: "\nCần bổ sung chứng từ",
          },
          created_at: "2026-12-07T02:00:00Z",
          read_at: "2026-12-07T05:00:00Z",
        }),
        new Set()
      ),
      view: {
        title: '=HYPERLINK("https://evil.test")',
        body: '\nDòng đầu có newline, "ngoặc kép"',
        href: `/quan-ly/chien-dich/${ACTIVE_CAMPAIGN}`,
        linkLabel: "Quản lý chiến dịch",
      },
    }

    const csv = buildNoticesCsv([stoppedItem, formulaTitleItem])
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(NOTICES_CSV_HEADERS.join(","))

    // Stopped payment notice exports neutral copy and never raw payload keys/tokens/UUIDs
    expect(csv).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(csv).not.toContain("Hãy thanh toán")
    expect(csv).not.toContain("Thanh toán ngay")
    expect(csv).not.toContain("TOP_SECRET_TOKEN_XYZ")
    expect(csv).not.toContain("secret_token")
    expect(csv).not.toContain("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
    expect(csv).not.toContain(STOPPED_CAMPAIGN)

    // Formula triggers in title and leading newline in body are neutralized & RFC-4180 quoted
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.test"")"`)
    expect(csv).toContain(`"'\nDòng đầu có newline, ""ngoặc kép"""`)
    expect(csv).toContain("Chưa đọc")
    expect(csv).toContain("Đã đọc")
  })
})
