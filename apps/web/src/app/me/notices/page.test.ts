import { Writable } from "node:stream"
import type { ReactNode } from "react"
import { createElement } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { NOTICE_TOPIC_KINDS } from "@/lib/notice-filters"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const STOPPED_CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACTIVE_CAMPAIGN = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceUsed: false,
  returnPath: null as string | null,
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

const { default: MyNoticesPage, metadata } = await import("./page")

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

beforeEach(() => {
  state.calls.length = 0
  state.serviceUsed = false
  state.returnPath = null
})

describe("MyNoticesPage (DOS/Give#93)", () => {
  it("preserves privacy robots noindex metadata", () => {
    expect(metadata.robots).toEqual({ index: false })
  })

  it("renders older reminder and due notices neutrally with 'Xem cam kết' while their campaign is stopped", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (call.ops.some(([name]) => name === "is")) return { count: 2 }
        return {
          data: [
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
          ],
        }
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

    expect(items[0]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(items[0]).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án “Đèn ngủ gỗ”.")
    expect(items[0]).not.toContain("Hãy thanh toán")
    expect(items[0]).not.toContain("Thanh toán ngay")
    expect(items[0]).toContain('href="/me/pledges/GVSTP2345"')
    expect(items[0]).toContain(">Xem cam kết<")

    expect(items[1]).toContain("Đến hạn thanh toán cam kết")
    expect(items[1]).toContain("Hãy thanh toán")
    expect(items[1]).toContain('href="/me/pledges/GVACT2345"')
    expect(items[1]).toContain(">Thanh toán ngay<")
  })

  it("renders moderator_inquiry with ContactText mailto link and management action (DOS/Give#98)", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (call.ops.some(([name]) => name === "is")) return { count: 1 }
        return {
          data: [
            {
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
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderAsync(await MyNoticesPage())
    expect(state.calls.map((c) => c.target)).toEqual(["notices", "notices"])
    expect(html).toContain("Cần làm rõ thông tin chiến dịch")
    expect(html).toContain("Cần đối chiếu hóa đơn đặt linh kiện.")
    expect(html).toContain('href="mailto:hi@give.vn"')
    expect(html).toContain(`href="/me/campaigns/${ACTIVE_CAMPAIGN}"`)
    expect(html).toContain(">Quản lý chiến dịch<")
  })

  it("renders payment_account_changed neutrally when stopped and with payment CTA when active (DOS/Give#92)", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (call.ops.some(([name]) => name === "is")) return { count: 2 }
        return {
          data: [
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
          ],
        }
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
    expect(items[0]).toContain('href="/me/pledges/GVSWP234"')
    expect(items[0]).toContain(">Xem cam kết<")
    expect(items[0]).not.toContain(">Thanh toán ngay<")

    expect(items[1]).toContain("Tài khoản nhận thanh toán đã thay đổi")
    expect(items[1]).toContain("•••• 0002")
    expect(items[1]).toContain('href="/me/pledges/GVSWP567"')
    expect(items[1]).toContain(">Thanh toán ngay<")
  })

  it("renders campaign_closing_soon neutrally when stopped and with 'Xem và ủng hộ' when active (DOS/Give#337)", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (call.ops.some(([name]) => name === "is")) return { count: 2 }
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
    expect(items[0]).toContain('href="/campaigns/den-ngu-go"')
    expect(items[0]).toContain(">Xem chiến dịch<")
    expect(items[0]).not.toContain(">Xem và ủng hộ<")

    expect(items[1]).toContain("Chiến dịch sắp kết thúc")
    expect(items[1]).toContain("Bàn phím cơ")
    expect(items[1]).toContain('href="/campaigns/ban-phim-co"')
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
          return { count: op(call, "in") ? 45 : 60 }
        }
        if (op(call, "limit")) {
          return { data: [{ created_at: NEWEST_UNREAD_TS }] }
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
    expect(state.returnPath).toBe("/me/notices?status=unread&topic=donations&page=2")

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
    expect(html).toContain('href="/me/notices?status=unread&amp;topic=donations"')
    expect(html).toContain('href="/me/notices?status=unread&amp;topic=donations&amp;page=3"')
  })

  it("fails closed when stoppedNoticeCampaigns DB query errors on a filtered view", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (isHeadCount(call)) return { count: 1 }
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
    expect(html).toContain('href="/me/notices?topic=following"')
    expect(html).not.toContain("Trang sau")
  })

  it("hides bulk mark-all-read on page 2+ when latestUnreadNoticeAt fails instead of submitting an older watermark", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        if (op(call, "limit")) {
          return { error: { code: "57014", message: "timeout" } }
        }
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

    // status=unread & topic=all derives unread count directly from pageResult.total (no redundant head count)
    expect(state.calls.filter((c) => c.target === "notices" && isHeadCount(c))).toHaveLength(0)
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
    expect(html).toContain('href="/me/notices"')
    expect(html).toContain("Xem tất cả thông báo")
    expect(html).not.toContain('name="before"')
  })
})
