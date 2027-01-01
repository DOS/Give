import { Window } from "happy-dom"
import { Writable } from "node:stream"
import type { ReactNode } from "react"
import { createElement } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { NOTICE_TOPIC_KINDS } from "@/lib/notice-filters"
import { NOTICE_MAX_QUERY_LENGTH, NOTICE_SEARCH_SCAN_CAP, URGENT_NOTICE_KINDS } from "@/lib/notices-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const STOPPED_CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACTIVE_CAMPAIGN = "55555555-5555-4555-8555-555555555555"

class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`NEXT_REDIRECT:${url}`)
  }
}

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceUsed: false,
  returnPath: null as string | null,
}))

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new RedirectSignal(url)
  }),
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async (returnPath?: string) => {
    state.returnPath = returnPath ?? null
    return { user: { id: USER, email: null, name: null }, accessToken: "token" }
  }),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}))

const { default: MyNoticesPage, dynamic, metadata } = await import("./page")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe } = renderToPipeableStream(node, {
      onAllReady() {
        pipe(sink)
      },
      onError(error) {
        reject(error)
      },
    })
    sink.on("finish", () => resolve(html))
    sink.on("error", reject)
  })
}

function noticeListItems(html: string): string[] {
  const listMatch = /<ul aria-label="Danh sách thông báo"[^>]*>([\s\S]*?)<\/ul>/.exec(html)
  if (!listMatch) return []
  return [...listMatch[1].matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
}

function isHeadCount(call: Call): boolean {
  const sel = op(call, "select")
  return Boolean(sel && typeof sel[1] === "object" && sel[1] !== null && (sel[1] as { head?: boolean }).head === true)
}

function inKindsLength(call: Call): number | null {
  const values = op(call, "in")?.[1]
  return Array.isArray(values) ? values.length : null
}

function isUrgentCandidatesCall(call: Call): boolean {
  return call.target === "notices" && !isHeadCount(call) && inKindsLength(call) === URGENT_NOTICE_KINDS.length
}

function isWatermarkCall(call: Call): boolean {
  return call.target === "notices" && op(call, "select")?.[0] === "created_at" && op(call, "limit")?.[0] === 1
}

beforeEach(() => {
  state.calls.length = 0
  state.serviceUsed = false
  state.returnPath = null
})

describe("MyNoticesPage (DOS/Give#93)", () => {
  it("preserves force-dynamic and privacy robots noindex/nofollow metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("renders older reminder and due notices neutrally with 'Xem cam kết' while their campaign is stopped and never flags stopped items as urgent", async () => {
    const sampleNotices = [
      {
        id: "33333333-3333-4333-8333-333333333333",
        kind: "payment_reminder",
        campaign_id: STOPPED_CAMPAIGN,
        payload: {
          campaign_title: "Đèn ngủ gỗ",
          reference_code: "GVSTP2345",
          intended_amount: 500_000,
          received_amount: 0,
          amount_due: 500_000,
          payment_due_at: "2026-11-18T03:00:00Z",
        },
        created_at: "2026-11-12T02:00:00Z",
        read_at: null,
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        kind: "payment_due",
        campaign_id: ACTIVE_CAMPAIGN,
        payload: {
          campaign_title: "Bàn phím cơ",
          reference_code: "GVACT2345",
          intended_amount: 400_000,
          received_amount: 0,
          payment_due_at: "2026-11-19T03:00:00Z",
        },
        created_at: "2026-11-11T02:00:00Z",
        read_at: null,
      },
    ]

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          return { count: inKindsLength(call) === NOTICE_TOPIC_KINDS.donations.length ? 2 : 0 }
        }
        if (isUrgentCandidatesCall(call)) return { data: sampleNotices }
        return { data: sampleNotices, count: 2 }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            { id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-11-13T00:00:00Z" },
            { id: ACTIVE_CAMPAIGN, payments_stopped_at: null },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    expect(state.serviceUsed).toBe(false)
    expect(state.calls.map((c) => c.target)).toContain("campaigns")

    const items = noticeListItems(html)
    expect(items).toHaveLength(2)

    // Stopped notice renders neutrally and has NO urgent badge
    expect(items[0]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(items[0]).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án “Đèn ngủ gỗ”.")
    expect(items[0]).not.toContain("Hãy thanh toán")
    expect(items[0]).not.toContain("Thanh toán ngay")
    expect(items[0]).not.toContain("Cần thanh toán")
    expect(items[0]).toContain('href="/quan-ly/ung-ho/GVSTP2345"')
    expect(items[0]).toContain(">Xem cam kết<")

    // Active notice renders with payment CTA and urgent badge
    expect(items[1]).toContain("Đến hạn thanh toán cam kết")
    expect(items[1]).toContain("Hãy thanh toán")
    expect(items[1]).toContain("Cần thanh toán")
    expect(items[1]).toContain('href="/quan-ly/ung-ho/GVACT2345"')
    expect(items[1]).toContain(">Thanh toán ngay<")

    // Digest urgent highlights count only the 1 active payment_due (NOT the stopped campaign)
    expect(html).toContain("Ưu tiên cần bạn xử lý (1)")
  })

  it("renders moderator_inquiry with ContactText mailto link and management action without querying campaigns (DOS/Give#98)", async () => {
    const inquiryNotice = {
      id: "66666666-6666-4666-8666-666666666666",
      kind: "moderator_inquiry",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_slug: "ban-phim-co",
        campaign_title: "Bàn phím cơ",
        note: "Cần đối chiếu hóa đơn đặt linh kiện.",
      },
      created_at: "2026-11-16T04:00:00Z",
      read_at: null,
    }

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          return { count: inKindsLength(call) === NOTICE_TOPIC_KINDS.campaigns.length ? 1 : 0 }
        }
        if (isUrgentCandidatesCall(call)) return { data: [inquiryNotice] }
        return { data: [inquiryNotice], count: 1 }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    expect(state.calls.every((c) => c.target === "notices")).toBe(true)
    expect(html).toContain("Cần làm rõ thông tin chiến dịch")
    expect(html).toContain("Cần phản hồi")
    expect(html).toContain("Cần đối chiếu hóa đơn đặt linh kiện.")
    expect(html).toContain('href="mailto:hi@give.vn"')
    expect(html).toContain(`href="/quan-ly/chien-dich/${ACTIVE_CAMPAIGN}"`)
    expect(html).toContain(">Quản lý chiến dịch<")
  })

  it("renders payment_account_changed neutrally when stopped and with payment CTA when active (DOS/Give#92)", async () => {
    const swapNotices = [
      {
        id: "77777777-7777-4777-8777-777777777777",
        kind: "payment_account_changed",
        campaign_id: STOPPED_CAMPAIGN,
        payload: {
          campaign_title: "Đèn ngủ gỗ",
          reference_code: "GVSWP234",
          intended_amount: 500_000,
          received_amount: 0,
          changed_date: "2026-11-22",
          new_bank_bin: "970422",
          new_account_last4: "0002",
        },
        created_at: "2026-11-22T02:00:00Z",
        read_at: null,
      },
      {
        id: "88888888-8888-4888-8888-888888888888",
        kind: "payment_account_changed",
        campaign_id: ACTIVE_CAMPAIGN,
        payload: {
          campaign_title: "Bàn phím cơ",
          reference_code: "GVSWP567",
          intended_amount: 400_000,
          received_amount: 0,
          changed_date: "2026-11-22",
          new_bank_bin: "970422",
          new_account_name: "NGUYEN THI DAO",
          new_account_last4: "0002",
          old_bank_bin: "970436",
          old_account_last4: "0001",
        },
        created_at: "2026-11-22T01:00:00Z",
        read_at: null,
      },
    ]

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 2 }
        if (isUrgentCandidatesCall(call)) return { data: swapNotices }
        return { data: swapNotices, count: 2 }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            { id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-11-22T03:00:00Z" },
            { id: ACTIVE_CAMPAIGN, payments_stopped_at: null },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    const items = noticeListItems(html)
    expect(items).toHaveLength(2)

    expect(items[0]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(items[0]).toContain('href="/quan-ly/ung-ho/GVSWP234"')
    expect(items[0]).toContain(">Xem cam kết<")
    expect(items[0]).not.toContain(">Thanh toán ngay<")

    expect(items[1]).toContain("Tài khoản nhận thanh toán đã thay đổi")
    expect(items[1]).toContain("•••• 0002")
    expect(items[1]).toContain('href="/quan-ly/ung-ho/GVSWP567"')
    expect(items[1]).toContain(">Thanh toán ngay<")
  })

  it("renders campaign_closing_soon neutrally when stopped and with 'Xem và ủng hộ' when active (DOS/Give#337)", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 2 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return {
          data: [
            {
              id: "99999999-9999-4999-8999-999999999999",
              kind: "campaign_closing_soon",
              campaign_id: STOPPED_CAMPAIGN,
              payload: {
                campaign_slug: "den-ngu-go",
                campaign_title: "Đèn ngủ gỗ",
                ends_at: "2026-11-25T10:00:00Z",
              },
              created_at: "2026-11-23T02:00:00Z",
              read_at: null,
            },
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              kind: "campaign_closing_soon",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_slug: "ban-phim-co",
                campaign_title: "Bàn phím cơ",
                ends_at: "2026-11-25T10:00:00Z",
              },
              created_at: "2026-11-23T01:00:00Z",
              read_at: null,
            },
          ],
          count: 2,
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            { id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-11-23T00:00:00Z" },
            { id: ACTIVE_CAMPAIGN, payments_stopped_at: null },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    expect(state.calls.map((c) => c.target)).toContain("campaigns")
    const items = noticeListItems(html)
    expect(items).toHaveLength(2)

    expect(items[0]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(items[0]).toContain('href="/chien-dich/den-ngu-go"')
    expect(items[0]).toContain(">Xem chiến dịch<")
    expect(items[0]).not.toContain(">Xem và ủng hộ<")

    expect(items[1]).toContain("Chiến dịch sắp kết thúc")
    expect(items[1]).toContain("Bàn phím cơ")
    expect(items[1]).toContain('href="/chien-dich/ban-phim-co"')
    expect(items[1]).toContain(">Xem và ủng hộ<")
  })
})

describe("MyNoticesPage — smart inbox filters, pagination & invariants (DOS/Give#397)", () => {
  it("applies unread + topic filters, preserves params across pagination, and passes exact watermark on page 2+", async () => {
    const NEWEST_UNREAD_TS = "2026-12-08T05:00:00.987654+00:00"
    const PAGE2_TS = "2026-12-07T02:00:00.111111+00:00"

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          if (inKindsLength(call) === NOTICE_TOPIC_KINDS.campaigns.length) return { count: 10 }
          if (inKindsLength(call) === NOTICE_TOPIC_KINDS.following.length) return { count: 5 }
          if (op(call, "not")) return { count: 0 }
          return { count: 60 }
        }
        if (isWatermarkCall(call)) {
          return { data: [{ created_at: NEWEST_UNREAD_TS }] }
        }
        if (isUrgentCandidatesCall(call)) {
          return { data: [] }
        }
        return {
          count: 45,
          data: [
            {
              id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
              kind: "payment_due",
              campaign_id: STOPPED_CAMPAIGN,
              payload: {
                campaign_title: "Đèn ngủ gỗ",
                reference_code: "GVP2STPD",
                intended_amount: 500_000,
                received_amount: 0,
                payment_due_at: "2026-12-15T03:00:00Z",
              },
              created_at: PAGE2_TS,
              read_at: null,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return { data: [{ id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-12-08T01:00:00Z" }] }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ status: "unread", topic: "donations", page: "2" }),
      })
    )

    expect(state.serviceUsed).toBe(false)
    expect(state.returnPath).toBe("/quan-ly/thong-bao?status=unread&topic=donations&page=2")

    // List query must filter by user_id, read_at IS NULL, topic kinds, and page 2 range
    const listCall = state.calls.find((c) => c.target === "notices" && op(c, "range"))
    expect(op(listCall, "eq")).toEqual(["user_id", USER])
    expect(op(listCall, "is")).toEqual(["read_at", null])
    expect(op(listCall, "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])
    expect(op(listCall, "range")).toEqual([20, 39])

    // stoppedNoticeCampaigns still suppresses payment CTA on filtered page 2
    const items = noticeListItems(html)
    expect(items).toHaveLength(1)
    expect(items[0]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(items[0]).not.toContain("Thanh toán ngay")
    expect(items[0]).toContain("Ủng hộ &amp; thanh toán")

    // Scoped mark-all-read uses the exact newest unread timestamp from DB (not page 2's older row)
    expect(html).toContain(`name="before" value="${NEWEST_UNREAD_TS}"`)
    expect(html).toContain('name="topic" value="donations"')
    expect(html).toContain("Đánh dấu mục này đã đọc")

    // Pagination links preserve status & topic
    expect(html).toContain("Trang 2 / 3 (45 thông báo)")
    expect(html).toContain('href="/quan-ly/thong-bao?status=unread&amp;topic=donations"')
    expect(html).toContain('href="/quan-ly/thong-bao?status=unread&amp;topic=donations&amp;page=3"')
  })

  it("fails closed when stoppedNoticeCampaigns DB query errors on a filtered view", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 1 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return {
          count: 1,
          data: [
            {
              id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
              kind: "payment_due",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_title: "Bàn phím cơ",
                reference_code: "GVFAIL99",
                intended_amount: 400_000,
                received_amount: 0,
              },
              created_at: "2026-12-08T02:00:00Z",
              read_at: null,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }

    await expect(
      renderAsync(
        await MyNoticesPage({
          searchParams: Promise.resolve({ topic: "donations", status: "unread" }),
        })
      )
    ).rejects.toMatchObject({ code: "57014" })
  })

  it("handles PGRST103 out-of-range page gracefully by clamping to the last valid page", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 25 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        const range = op(call, "range") as [number, number] | undefined
        if (range && range[0] >= 25) {
          return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
        }
        return {
          count: 25,
          data: [
            {
              id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
              kind: "campaign_update_posted",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_slug: "xay-truong",
                campaign_title: "Xây trường",
                update_title: "Hoàn thành mái",
              },
              created_at: "2026-12-06T02:00:00Z",
              read_at: "2026-12-06T03:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ topic: "following", page: "9" }),
      })
    )

    expect(html).toContain("Trang 2 / 2 (25 thông báo)")
    expect(html).toContain("Hoàn thành mái")
    expect(html).toContain('href="/quan-ly/thong-bao?topic=following"')
    expect(html).not.toContain("Trang sau")
  })

  it("hides bulk mark-all-read on page 2+ when latestUnreadNoticeAt fails instead of submitting an older watermark", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        if (isWatermarkCall(call)) return { error: { code: "57014", message: "timeout" } }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return {
          count: 45,
          data: [
            {
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
              kind: "campaign_update_posted",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: { campaign_slug: "xay-truong", campaign_title: "Xây trường" },
              created_at: "2026-12-07T02:00:00Z",
              read_at: null,
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ status: "unread", page: "2" }),
      })
    )

    expect(html).toContain("Bạn có 45 thông báo chưa đọc.")
    expect(html).toContain("Trang 2 / 3 (45 thông báo)")
    // Bulk action hidden when exact scope watermark cannot be fetched; per-row "Đã đọc" remains
    expect(html).not.toContain('name="before"')
    expect(html).toContain("Đã đọc")
  })

  it("renders a helpful filtered empty state with a reset link when no notices match", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return { data: [], count: 0 }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ status: "unread", topic: "following" }),
      })
    )

    expect(html).toContain("Không có thông báo chưa đọc trong mục Đang theo dõi.")
    expect(html).toContain('href="/quan-ly/thong-bao"')
    expect(html).toContain("Xem tất cả thông báo")
    expect(html).not.toContain('name="before"')
  })
})

describe("MyNoticesPage — Command Center & Action Digest 2.0 (DOS/Give#469)", () => {
  it("renders digest KPI strip, per-topic unread pills, search/window controls, and filter-aware CSV export link", async () => {
    const NEWEST_UNREAD_TS = "2026-12-09T09:00:00.123456+00:00"
    const surveyNotice = {
      id: "12121212-1212-4121-8121-121212121212",
      kind: "survey_ready",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_title: "Bàn phím cơ",
        reference_code: "GVSRV100",
        survey_title: "Chọn layout phím",
      },
      created_at: "2026-12-08T02:00:00Z",
      read_at: null,
    }
    const updateNotice = {
      id: "34343434-3434-4343-8343-343434343434",
      kind: "campaign_update_posted",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_slug: "den-ngu-go",
        campaign_title: "Đèn ngủ gỗ",
        update_title: "Hoàn thiện lô đầu",
      },
      created_at: "2026-12-07T02:00:00Z",
      read_at: "2026-12-07T04:00:00Z",
    }

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          const inKinds = op(call, "in")?.[1] as string[] | undefined
          if (inKinds?.length === NOTICE_TOPIC_KINDS.donations.length) return { count: 4 }
          if (inKinds?.length === NOTICE_TOPIC_KINDS.campaigns.length) return { count: 2 }
          if (inKinds?.length === NOTICE_TOPIC_KINDS.following.length) return { count: 1 }
          if (op(call, "not")) return { count: 0 }
          return { count: 7 }
        }
        if (isWatermarkCall(call)) return { data: [{ created_at: NEWEST_UNREAD_TS }] }
        if (isUrgentCandidatesCall(call)) return { data: [surveyNotice] }
        return { data: [surveyNotice, updateNotice] }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ window: "30d", q: "ban phim" }),
      })
    )

    expect(state.returnPath).toBe("/quan-ly/thong-bao?window=30d&q=ban+phim")

    // Digest KPI strip shows total unread, urgent count, and topic unread pills
    expect(html).toContain("Tổng quan thông báo &amp; việc cần xử lý")
    expect(html).toContain("7 thông báo chưa đọc")
    expect(html).toContain("Cần xử lý ngay")
    expect(html).toContain("Cần điền khảo sát")
    expect(html).toContain("Ưu tiên cần bạn xử lý (1)")

    // Only the matching rendered notice ("Bàn phím cơ") appears in the list
    const items = noticeListItems(html)
    expect(items).toHaveLength(1)
    expect(items[0]).toContain("Bàn phím cơ")
    expect(items[0]).toContain("Cần điền khảo sát")
    expect(items[0]).not.toContain("Đèn ngủ gỗ")

    // CSV export button carries active filters and clear-filters link resets cleanly
    expect(html).toContain('href="/quan-ly/thong-bao/export?window=30d&amp;q=ban+phim"')
    expect(html).toContain("Tải CSV đang lọc")
    expect(html).toContain("Xóa bộ lọc")

    // Watermark is fetched from latestUnreadNoticeAt (NOT corrupted by keyword/window filtering!)
    expect(html).toContain(`name="before" value="${NEWEST_UNREAD_TS}"`)
  })

  it("shows search scan truncation warning when keyword scan hits NOTICE_SEARCH_SCAN_CAP", async () => {
    let returned = 0
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        const limitArg = (op(call, "limit")?.[0] as number | undefined) ?? 201
        const rows = Array.from({ length: limitArg }, (_, i) => {
          const seq = returned + i + 1
          return {
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            kind: "account_verified",
            campaign_id: null,
            payload: {},
            created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - seq * 1000).toISOString(),
            read_at: "2026-12-09T01:00:00Z",
          }
        })
        returned += Math.max(0, limitArg - 1)
        return { data: rows }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ q: "xác minh" }),
      })
    )

    expect(html).toContain("Phạm vi tìm kiếm đang được giới hạn")
    expect(html).toContain(String(NOTICE_SEARCH_SCAN_CAP))
  })

  it("redirects cleanly to /auth/login on expired/rejected JWT (PGRST301)", async () => {
    state.handler = (call) => {
      if (call.target === "notices" && !isHeadCount(call)) {
        return { error: { code: "PGRST301", message: "JWT expired" } }
      }
      return { count: 0 }
    }

    await expect(
      renderAsync(
        await MyNoticesPage({
          searchParams: Promise.resolve({ topic: "donations", window: "7d" }),
        })
      )
    ).rejects.toMatchObject({
      url: "/auth/login?return_path=%2Fquan-ly%2Fthong-bao%3Ftopic%3Ddonations%26window%3D7d",
    })
  })
})

describe("MyNoticesPage — UX Wave 5D mobile-first inbox declutter (DOS/Give#1076)", () => {
  it("hides NoticeDigestStrip completely when totalUnread === 0 and collapses secondary filters into closed <details>", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return {
          count: 1,
          data: [
            {
              id: "13131313-1313-4131-8131-131313131313",
              kind: "campaign_update_posted",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_slug: "xay-truong",
                campaign_title: "Xây trường",
                update_title: "Cập nhật mới",
              },
              created_at: "2026-12-09T02:00:00Z",
              read_at: "2026-12-09T03:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())

    // Zero-count digest strip is omitted completely
    expect(html).not.toContain("data-notice-digest-strip")
    expect(html).not.toContain("Tổng quan thông báo &amp; việc cần xử lý")

    // Primary TabNav stays visible
    expect(html).toContain('aria-label="Trạng thái thông báo"')
    expect(html).toContain("Tất cả")
    expect(html).toContain("Chưa đọc")

    // Secondary filters collapsed inside closed <details> with no active badge
    const detailsTag = html.match(/<details[^>]*data-notice-filters-disclosure[^>]*>/)?.[0] ?? ""
    expect(detailsTag).not.toBe("")
    expect(detailsTag).not.toMatch(/\bopen\b/)
    expect(html).not.toContain("data-active-filter-count")
    expect(html).toContain("Bộ lọc &amp; tìm kiếm")
  })

  it("prioritizes urgent items first in NoticeDigestStrip, hides zero-count topic pills, and keeps <details> closed on status=unread alone", async () => {
    const surveyNotice = {
      id: "14141414-1414-4141-8141-141414141414",
      kind: "survey_ready",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_title: "Bàn phím cơ",
        reference_code: "GVSRV200",
        survey_title: "Chọn switch",
      },
      created_at: "2026-12-09T02:00:00Z",
      read_at: null,
    }

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          const inKinds = op(call, "in")?.[1] as string[] | undefined
          if (inKinds?.length === NOTICE_TOPIC_KINDS.donations.length) return { count: 3 }
          if (inKinds?.length === NOTICE_TOPIC_KINDS.campaigns.length) return { count: 0 }
          if (inKinds?.length === NOTICE_TOPIC_KINDS.following.length) return { count: 0 }
          if (op(call, "not")) return { count: 0 }
          return { count: 3 }
        }
        if (isUrgentCandidatesCall(call)) return { data: [surveyNotice] }
        return { data: [surveyNotice], count: 3 }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ status: "unread" }),
      })
    )

    // Urgent items render BEFORE the unread/topic quick-filter bar inside NoticeDigestStrip
    const digestMatch = /<section[^>]*data-notice-digest-strip[^>]*>([\s\S]*?)<\/section>/.exec(html)
    expect(digestMatch).not.toBeNull()
    const digestHtml = digestMatch![1]
    const urgentPos = digestHtml.indexOf("Ưu tiên cần bạn xử lý (1)")
    const unreadSummaryPos = digestHtml.indexOf("3 thông báo chưa đọc")
    expect(urgentPos).toBeGreaterThan(-1)
    expect(unreadSummaryPos).toBeGreaterThan(urgentPos)

    // Non-zero topic pill renders; zero-count topics are hidden from digest
    expect(digestHtml).toContain("Ủng hộ &amp; thanh toán")
    expect(digestHtml).toContain("(3)")
    expect(digestHtml).not.toContain("(0)")
    expect(digestHtml).not.toContain("Đang theo dõi")
    expect(digestHtml).not.toContain("Khác")

    // Only primary status=unread is active -> secondary <details> remains closed
    const detailsTag = html.match(/<details[^>]*data-notice-filters-disclosure[^>]*>/)?.[0] ?? ""
    expect(detailsTag).not.toBe("")
    expect(detailsTag).not.toMatch(/\bopen\b/)
    expect(html).not.toContain("data-active-filter-count")
  })

  it("auto-opens secondary <details> with active-filter count badge and preserves zero-JS GET hidden inputs", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return { data: [], count: 0 }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ status: "unread", topic: "donations", window: "7d", q: "GV123" }),
      })
    )

    const detailsTag = html.match(/<details[^>]*data-notice-filters-disclosure[^>]*>/)?.[0] ?? ""
    expect(detailsTag).toMatch(/\bopen\b/)
    expect(html).toContain('data-active-filter-count="3"')
    expect(html).toContain("Đang lọc (3)")

    // Zero-JS GET search form preserves status, topic, window hidden inputs and q value
    const doc = new Window().document
    doc.body.innerHTML = html
    const form = doc.querySelector('form[action="/quan-ly/thong-bao"][method="GET"]')
    expect(form).not.toBeNull()
    expect(form!.querySelector('input[name="status"]')?.getAttribute("value")).toBe("unread")
    expect(form!.querySelector('input[name="topic"]')?.getAttribute("value")).toBe("donations")
    expect(form!.querySelector('input[name="window"]')?.getAttribute("value")).toBe("7d")
    const searchInput = form!.querySelector('input#notices-search-q[name="q"][type="search"]')
    expect(searchInput?.getAttribute("value")).toBe("GV123")
    expect(searchInput?.getAttribute("maxlength")).toBe(String(NOTICE_MAX_QUERY_LENGTH))
    expect(form!.querySelector('label[for="notices-search-q"]')).not.toBeNull()
    expect(form!.querySelector("kbd[data-notices-search-shortcut-hint]")?.textContent).toBe("/")
    const clearQueryLink = form!.querySelector("a[data-notices-search-clear]")
    expect(clearQueryLink?.getAttribute("href")).toBe("/quan-ly/thong-bao?status=unread&topic=donations&window=7d")
    expect(clearQueryLink?.getAttribute("aria-label")).toBe("Xóa từ khóa tìm kiếm")
    expect(form!.querySelector('button[type="submit"]')).not.toBeNull()
    expect(html).toContain("Xóa bộ lọc")
  })

  it("always exposes the 'Xem thêm' shortcut when urgentCountOverflow is true even if urgentUnreadCount equals urgentHighlights.length (DOS/Give#1083)", async () => {
    // 101 urgent-kind candidates: 1 active (so urgentUnreadCount = 1, urgentHighlights.length = 1)
    // plus 100 stopped-campaign rows so urgentCandidatesResult.overflow = true.
    const activeSurvey = {
      id: "15151515-1515-4151-8151-151515151515",
      kind: "survey_ready",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_title: "Bàn phím cơ",
        reference_code: "GVOVF001",
        survey_title: "Chọn keycap",
      },
      created_at: "2026-12-09T09:00:00Z",
      read_at: null,
    }
    const stoppedReminders = Array.from({ length: 100 }, (_, i) => ({
      id: `16161616-1616-4161-8161-${String(i + 1).padStart(12, "0")}`,
      kind: "payment_reminder",
      campaign_id: STOPPED_CAMPAIGN,
      payload: {
        campaign_title: "Đèn ngủ gỗ",
        reference_code: `GVSTP${String(i + 1).padStart(3, "0")}`,
        intended_amount: 500_000,
        received_amount: 0,
        amount_due: 500_000,
        payment_due_at: "2026-12-15T03:00:00Z",
      },
      created_at: new Date(Date.UTC(2026, 11, 9, 8, 0, 0) - i * 1000).toISOString(),
      read_at: null,
    }))

    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 101 }
        if (isUrgentCandidatesCall(call)) return { data: [activeSurvey, ...stoppedReminders] }
        return { data: [activeSurvey], count: 101 }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            { id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-12-01T00:00:00Z" },
            { id: ACTIVE_CAMPAIGN, payments_stopped_at: null },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    const digestMatch = /<section[^>]*data-notice-digest-strip[^>]*>([\s\S]*?)<\/section>/.exec(html)
    expect(digestMatch).not.toBeNull()
    const digestHtml = digestMatch![1]
    expect(digestHtml).toContain("Ưu tiên cần bạn xử lý (1+)")
    expect(digestHtml).toContain('href="/quan-ly/thong-bao?status=unread"')
    expect(digestHtml).toContain(">Xem thêm<")
  })

  it("wraps urgent digest, active filter, and notice urgent badges inside min-w-0 rows while keeping single-word 'Mới' crisp (DOS/Give#1359)", async () => {
    const surveyNotice = {
      id: "17171717-1717-4171-8171-171717171717",
      kind: "survey_ready",
      campaign_id: ACTIVE_CAMPAIGN,
      payload: {
        campaign_title: "Bàn phím cơ",
        reference_code: "GVWRP001",
        survey_title: "Chọn layout",
      },
      created_at: "2026-12-09T09:00:00Z",
      read_at: null,
    }
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 1 }
        if (isUrgentCandidatesCall(call)) return { data: [surveyNotice] }
        return { data: [surveyNotice], count: 1 }
      }
      return undefined
    }

    const html = await renderAsync(
      await MyNoticesPage({
        searchParams: Promise.resolve({ topic: "donations", window: "7d" }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const newBadge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
      (el) => el.textContent?.trim() === "Mới"
    )
    expect(newBadge).toBeDefined()
    expect(newBadge!.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(newBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    for (const label of ["Cần xử lý ngay", "Đang lọc (2)"]) {
      const badge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    const urgentBadges = [...doc.querySelectorAll("span.rounded.font-semibold")].filter(
      (el) => el.textContent?.trim() === "Cần điền khảo sát"
    )
    expect(urgentBadges.length).toBe(2)
    for (const badge of urgentBadges) {
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("masks phone, email, CCCD, and STK in empty-state heading while keeping search input value and Vietnamese keywords intact (DOS/Give#1765)", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 0 }
        return { data: [], count: 0 }
      }
      return undefined
    }

    const piiCases = [
      {
        query: "0912345678",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "678"],
      },
      {
        query: "donor@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["donor@example.vn", "example.vn"],
      },
      {
        query: "0912345678@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "example.vn"],
      },
      {
        query: "CCCD 079095001234",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["079095001234", "0790", "1234"],
      },
      {
        query: "STK 19034567890123",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["19034567890123", "0123"],
      },
    ]

    for (const c of piiCases) {
      const html = await renderAsync(await MyNoticesPage({ searchParams: Promise.resolve({ q: c.query }) }))
      const doc = new Window().document
      doc.body.innerHTML = html

      const heading = doc.querySelector("h2")
      const headingText = heading?.textContent?.trim() ?? ""
      expect(headingText, c.query).toBe(`Không tìm thấy thông báo khớp “${c.expected}”.`)
      expect(headingText, c.query).not.toContain("\u2014")
      for (const secret of c.forbidden) {
        expect(headingText, c.query).not.toContain(secret)
      }

      const input = doc.querySelector('input[name="q"][type="search"]')
      expect(input?.getAttribute("value"), c.query).toBe(c.query)
    }

    const viHtml = await renderAsync(
      await MyNoticesPage({ searchParams: Promise.resolve({ q: "cứu trợ miền Trung" }) })
    )
    const viDoc = new Window().document
    viDoc.body.innerHTML = viHtml
    expect(viDoc.querySelector("h2")?.textContent?.trim()).toBe("Không tìm thấy thông báo khớp “cứu trợ miền Trung”.")
    expect(viDoc.querySelector('input[name="q"][type="search"]')?.getAttribute("value")).toBe("cứu trợ miền Trung")

    // Invisible-only query must not render empty “” heading.
    const invisibleHtml = await renderAsync(
      await MyNoticesPage({ searchParams: Promise.resolve({ q: "\u200b\u200c\uFEFF" }) })
    )
    const invisibleDoc = new Window().document
    invisibleDoc.body.innerHTML = invisibleHtml
    expect(invisibleDoc.querySelector("h2")?.textContent?.trim() ?? "").not.toContain("“”")
    expect(invisibleHtml).not.toContain("Không có thông báo chưa đọc.")

    // Invisible-only query with unread notices still shows those unread notices (never empty state).
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) {
          return {
            count:
              inKindsLength(call) === undefined || inKindsLength(call) === NOTICE_TOPIC_KINDS.following.length ? 1 : 0,
          }
        }
        if (isUrgentCandidatesCall(call)) return { data: [] }
        return {
          count: 1,
          data: [
            {
              id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
              kind: "campaign_update_posted",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: { campaign_slug: "xay-truong", campaign_title: "Xây trường Bản Mây" },
              created_at: "2026-12-07T02:00:00Z",
              read_at: null,
            },
          ],
        }
      }
      return undefined
    }
    const unreadInvisibleHtml = await renderAsync(
      await MyNoticesPage({ searchParams: Promise.resolve({ q: "\u200b\u200c\uFEFF" }) })
    )
    expect(unreadInvisibleHtml).toContain("Xây trường Bản Mây")
    expect(unreadInvisibleHtml).toContain("Bạn có 1 thông báo chưa đọc.")
    expect(unreadInvisibleHtml).not.toContain("Không tìm thấy thông báo")
    expect(state.serviceUsed).toBe(false)
  })
})
