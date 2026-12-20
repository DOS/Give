import { describe, expect, it } from "vitest"

import { formatVnd } from "@/lib/format"
import { NEW_CODE_EVERY_MONTH } from "@/lib/plans"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  countUnreadNotices,
  describeNotice,
  listNotices,
  NOTICE_PAGE_SIZE,
  planTemplateAccount,
  stoppedNoticeCampaigns,
  unreadBadge,
  type Notice,
} from "./notices"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asDb = (db: ReturnType<typeof fakeDb>) => db as any

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    kind: "explain_spending",
    campaign_id: CAMPAIGN,
    payload: {},
    created_at: "2026-11-02T02:00:00Z",
    read_at: null,
    ...overrides,
  }
}

describe("listNotices", () => {
  it("reads the user's notices newest first, without the dedupe key", async () => {
    const calls: Call[] = []
    const rows = [notice(), notice({ id: "44444444-4444-4444-8444-444444444444", read_at: "2026-11-02T03:00:00Z" })]
    const db = fakeDb((call) => (call.target === "notices" ? { data: rows } : undefined), calls)
    expect(await listNotices(asDb(db), USER)).toEqual(rows)
    const [call] = calls
    expect(op(call, "select")?.[0]).not.toContain("dedupe_key")
    expect(op(call, "eq")).toEqual(["user_id", USER])
    expect(op(call, "order")).toEqual(["created_at", { ascending: false }])
    expect(op(call, "limit")).toEqual([NOTICE_PAGE_SIZE])
  })

  it("throws a database error to the error page", async () => {
    const db = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } }))
    await expect(listNotices(asDb(db), USER)).rejects.toMatchObject({ code: "PGRST301" })
  })
})

describe("stoppedNoticeCampaigns (DOS/Give#93)", () => {
  const OTHER = "55555555-5555-4555-8555-555555555555"

  it("does not query campaigns when no notice asks the user to pay", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls)
    const stopped = await stoppedNoticeCampaigns(asDb(db), [
      notice({ kind: "explain_spending" }),
      notice({ kind: "payment_requests_stopped", payload: { reference_code: "GVAB12CD" } }),
      notice({ kind: "payment_requests_resumed", payload: { campaign_slug: "den-ngu" } }),
      notice({ kind: "payment_due", campaign_id: null }),
    ])
    expect(stopped.size).toBe(0)
    expect(calls).toHaveLength(0)
  })

  it("looks up unique campaigns of payment notices with public columns only and returns stopped ones", async () => {
    const calls: Call[] = []
    const db = fakeDb(
      () => ({
        data: [
          { id: CAMPAIGN, payments_stopped_at: "2026-11-05T00:00:00Z" },
          { id: OTHER, payments_stopped_at: null },
        ],
      }),
      calls
    )
    const stopped = await stoppedNoticeCampaigns(asDb(db), [
      notice({ kind: "payment_due", campaign_id: CAMPAIGN }),
      notice({ kind: "payment_reminder", campaign_id: CAMPAIGN }),
      notice({ kind: "payment_account_changed", campaign_id: CAMPAIGN }),
      notice({ kind: "payment_requests_resumed", campaign_id: OTHER, payload: { reference_code: "GVAB12CD" } }),
    ])
    expect([...stopped]).toEqual([CAMPAIGN])
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("campaigns")
    expect(op(calls[0], "select")).toEqual(["id, payments_stopped_at"])
    expect(op(calls[0], "in")).toEqual(["id", [CAMPAIGN, OTHER]])
  })

  it("includes campaign_closing_soon notices when checking stopped campaigns (DOS/Give#337)", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [{ id: CAMPAIGN, payments_stopped_at: "2026-11-05T00:00:00Z" }] }), calls)
    const stopped = await stoppedNoticeCampaigns(asDb(db), [
      notice({ kind: "campaign_closing_soon", campaign_id: CAMPAIGN, payload: { campaign_slug: "den-ngu" } }),
    ])
    expect([...stopped]).toEqual([CAMPAIGN])
    expect(calls).toHaveLength(1)
    expect(op(calls[0], "in")).toEqual(["id", [CAMPAIGN]])
  })

  it("propagates database errors so stopped campaigns never fall back to 'pay'", async () => {
    const db = fakeDb(() => ({ error: { code: "42501", message: "denied" } }))
    await expect(stoppedNoticeCampaigns(asDb(db), [notice({ kind: "payment_due" })])).rejects.toMatchObject({
      code: "42501",
    })
  })
})

describe("countUnreadNotices", () => {
  it("counts unread notices with a head request", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ count: 4 }), calls)
    expect(await countUnreadNotices(asDb(db), USER)).toBe(4)
    expect(op(calls[0], "select")).toEqual(["id", { count: "exact", head: true }])
    expect(op(calls[0], "eq")).toEqual(["user_id", USER])
    expect(op(calls[0], "is")).toEqual(["read_at", null])
  })

  it("is 0 on any error, so the header never breaks a page", async () => {
    const db = fakeDb(() => ({ error: { code: "PGRST205", message: "Could not find the table give.notices" } }))
    expect(await countUnreadNotices(asDb(db), USER)).toBe(0)
  })
})

describe("unreadBadge", () => {
  it.each([
    [0, null],
    [1, "1"],
    [9, "9"],
    [10, "9+"],
  ])("%i unread -> %s", (n, badge) => {
    expect(unreadBadge(n)).toBe(badge)
  })
})

describe("describeNotice", () => {
  it("asks the organizer to explain spending and links to the campaign's disbursements", () => {
    const view = describeNotice(
      notice({
        payload: { campaign_title: "Quỹ học bổng", unexplained_count: 2, unexplained_amount: 350000, overdue_count: 1 },
      })
    )
    expect(view.title).toBe("Cần giải trình khoản chi")
    expect(view.body).toContain("2 khoản chi của chiến dịch “Quỹ học bổng” chưa được giải trình")
    expect(view.body).toMatch(/350\.000/)
    expect(view.body).toContain("1 khoản đã quá 7 ngày.")
    expect(view.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan`)
  })

  it("does not mention overdue spending when there is none, and tolerates a sparse payload", () => {
    const view = describeNotice(notice({ payload: { unexplained_count: "2", overdue_count: 0 } }))
    expect(view.body).toContain("Có khoản chi của chiến dịch của bạn chưa được giải trình.")
    expect(view.body).not.toContain("quá 7 ngày")
  })

  it("links a payment notice to the backer's pledge page with the amount still due", () => {
    // Payload of give.pledge_notice_payload (DOS-Me 20261105150000).
    const payload = {
      campaign_title: "Đèn ngủ gỗ",
      reference_code: "GVAB12CD",
      intended_amount: 500_000,
      received_amount: 200_000,
      payment_due_at: "2026-11-09T03:00:00Z",
    }
    const due = describeNotice(notice({ kind: "payment_due", payload }))
    expect(due.title).toBe("Đến hạn thanh toán cam kết")
    expect(due.body).toContain("Dự án “Đèn ngủ gỗ” đã đạt mục tiêu")
    expect(due.body).toContain(formatVnd(300_000))
    expect(due.body).toContain("09/11/2026")
    expect(due.href).toBe("/quan-ly/ung-ho/GVAB12CD")

    const reminder = describeNotice(
      notice({ kind: "payment_reminder", payload: { ...payload, amount_due: 100_000, day: 3 } })
    )
    expect(reminder.title).toBe("Nhắc thanh toán cam kết")
    expect(reminder.body).toContain(formatVnd(100_000))
    expect(reminder.body).toContain("đừng chuyển lại")
    expect(due.body).not.toContain("đừng chuyển lại")
    expect(describeNotice(notice({ kind: "payment_reminder", payload: {} })).href).toBeNull()
    expect(describeNotice(notice({ kind: "payment_due", payload: { reference_code: "../x" } })).href).toBeNull()
  })

  it("covers the end of a pledge: cancelled, lapsed, refund due and refund owed", () => {
    const payload = {
      campaign_title: "Đèn",
      reference_code: "GVAB12CD",
      received_amount: 150_000,
      refund_due_at: "2026-11-20T00:00:00Z",
    }
    const failed = describeNotice(
      notice({ kind: "pledge_cancelled", payload: { ...payload, reason: "campaign_failed" } })
    )
    expect(failed.body).toContain("không đạt mục tiêu")
    expect(failed.body).toContain("không phải trả tiền")
    expect(
      describeNotice(notice({ kind: "pledge_cancelled", payload: { reason: "campaign_cancelled" } })).body
    ).toContain("đã bị hủy")
    expect(describeNotice(notice({ kind: "pledge_lapsed", payload })).href).toBe("/quan-ly/ung-ho/GVAB12CD")

    const refund = describeNotice(notice({ kind: "refund_due", payload }))
    expect(refund.body).toContain(formatVnd(150_000))
    expect(refund.body).toContain("20/11/2026")

    const owed = describeNotice(notice({ kind: "refund_owed", payload }))
    expect(owed.title).toBe("Cần hoàn tiền cho người ủng hộ")
    expect(owed.body).toContain("mã GVAB12CD")
    expect(owed.href).toBe(`/quan-ly/chien-dich/${notice({}).campaign_id}/giai-ngan`)
  })

  it("words refunds net of what was already refunded, and an overpayment (DOS/Give#89)", () => {
    const payload = {
      campaign_title: "Đèn",
      reference_code: "GVAB12CD",
      received_amount: 150_000,
      refunded_amount: 50_000,
      refund_amount: 100_000,
      reason: "pledge_ended",
      refund_due_at: "2026-11-20T00:00:00Z",
    }
    const refund = describeNotice(notice({ kind: "refund_due", payload }))
    expect(refund.body).toContain(formatVnd(100_000))
    expect(refund.body).not.toContain(formatVnd(150_000))
    const owed = describeNotice(notice({ kind: "refund_owed", payload }))
    expect(owed.body).toContain(formatVnd(100_000))
    expect(owed.body).toContain("không còn hiệu lực")

    const over = describeNotice(
      notice({
        kind: "refund_owed",
        payload: { ...payload, reason: "overpaid", refund_amount: 60_000, refund_due_at: null },
      })
    )
    expect(over.body).toContain("đã chuyển nhiều hơn số cam kết")
    expect(over.body).toContain(`phần thừa ${formatVnd(60_000)}`)
    expect(over.body).not.toContain("không còn hiệu lực")
    expect(over.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan`)

    const reminder = describeNotice(
      notice({
        kind: "payment_reminder",
        payload: { intended_amount: 200_000, received_amount: 100_000, refunded_amount: 50_000 },
      })
    )
    expect(reminder.body).toContain(formatVnd(150_000))
  })

  it("words a refund the bank sent back (DOS/Give#72)", () => {
    const payload = {
      campaign_title: "Đèn",
      reference_code: "GVAB12CD",
      received_amount: 150_000,
      refund_amount: 150_000,
      reason: "refund_returned",
      refund_due_at: "2026-11-29T00:00:00Z",
    }
    const refund = describeNotice(notice({ kind: "refund_due", payload }))
    expect(refund.title).toBe("Bạn sẽ được hoàn tiền")
    expect(refund.body).toContain("ngân hàng đã trả lại")
    expect(refund.body).toContain(formatVnd(150_000))
    expect(refund.body).toContain("29/11/2026")
    expect(refund.body).not.toContain("không còn hiệu lực")
    // What is owed after a bounce can differ from what the backer sent (earlier partial refunds).
    expect(refund.body).not.toContain("bạn đã chuyển")
    const owed = describeNotice(notice({ kind: "refund_owed", payload }))
    expect(owed.body).toContain("mã GVAB12CD")
    expect(owed.body).toContain("chưa nhận được khoản hoàn tiền bạn đã chuyển: ngân hàng đã trả lại")
    expect(owed.body).toContain(`hoàn lại ${formatVnd(150_000)} trước 29/11/2026`)
    expect(owed.body).not.toContain("không còn hiệu lực")
    expect(owed.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan`)
  })

  it("tells the organizer a bank kept a fee and to send the full amount again (DOS/Give#195)", () => {
    // refund_amount is the full amount owed now: the database reversed the whole refund, fee included.
    const payload = {
      campaign_title: "Đèn",
      reference_code: "GVAB12CD",
      received_amount: 300_000,
      refund_amount: 300_000,
      bank_fee: 11_000,
      reason: "refund_returned",
      refund_due_at: "2026-11-29T00:00:00Z",
    }
    const owed = describeNotice(notice({ kind: "refund_owed", payload }))
    expect(owed.title).toBe("Cần hoàn tiền cho người ủng hộ")
    expect(owed.body).toContain(`ngân hàng đã trả lại nhưng giữ ${formatVnd(11_000)} phí`)
    expect(owed.body).toContain("Cả khoản bạn đã chuyển trước đó, kể cả phần phí, không còn được tính là đã hoàn")
    expect(owed.body).toContain("phí này do bạn chịu, không trừ vào tiền hoàn")
    // The full amount, as the payload gives it: never minus the fee, never plus it again.
    expect(owed.body).toContain(`chuyển lại đủ ${formatVnd(300_000)} trước 29/11/2026`)
    expect(owed.body).not.toContain(formatVnd(289_000))
    expect(owed.body).not.toContain(formatVnd(311_000))
    expect(owed.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan`)

    const backer = describeNotice(notice({ kind: "refund_due", payload }))
    expect(backer.body).toContain(`Người tạo dự án phải hoàn lại ${formatVnd(300_000)} trước 29/11/2026.`)
    expect(backer.body).toContain(
      `Ngân hàng đã giữ ${formatVnd(11_000)} phí; người tạo dự án chịu phí này, bạn vẫn được hoàn đủ.`
    )
    expect(backer.body).not.toContain(formatVnd(289_000))
  })

  it("says nothing about a fee when the bank returned everything, or for another reason", () => {
    const base = { campaign_title: "Đèn", reference_code: "GVAB12CD", refund_amount: 300_000 }
    for (const kind of ["refund_owed", "refund_due"]) {
      expect(describeNotice(notice({ kind, payload: { ...base, reason: "refund_returned" } })).body).not.toContain(
        "phí"
      )
      expect(
        describeNotice(notice({ kind, payload: { ...base, reason: "refund_returned", bank_fee: 0 } })).body
      ).not.toContain("phí")
      // bank_fee only means something on a returned refund.
      expect(
        describeNotice(notice({ kind, payload: { ...base, reason: "overpaid", bank_fee: 5_000 } })).body
      ).not.toContain("giữ")
    }
  })

  it("words the fee on an overpaid pledge whose excess refund bounced (DOS/Give#195)", () => {
    const owed = describeNotice(
      notice({
        kind: "refund_owed",
        payload: {
          campaign_title: "Đèn",
          reference_code: "GVAB12CD",
          refund_amount: 50_000,
          bank_fee: 3_000,
          reason: "refund_returned",
        },
      })
    )
    expect(owed.body).toContain(`giữ ${formatVnd(3_000)} phí`)
    expect(owed.body).toContain(`chuyển lại đủ ${formatVnd(50_000)},`)
  })

  it("covers a stop and a resume of payment requests (DOS/Give#89)", () => {
    const base = { campaign_title: "Đèn", campaign_slug: "den-ngu", public_note: "Give đang xác minh." }
    const backer = describeNotice(
      notice({ kind: "payment_requests_stopped", payload: { ...base, reference_code: "GVAB12CD" } })
    )
    expect(backer.title).toBe("Tạm dừng yêu cầu thanh toán")
    expect(backer.body).toContain("Đừng chuyển tiền")
    expect(backer.body).toContain("Ghi chú của Give: Give đang xác minh.")
    expect(backer.href).toBe("/quan-ly/ung-ho/GVAB12CD")
    const withDue = describeNotice(
      notice({
        kind: "payment_requests_stopped",
        payload: { ...base, reference_code: "GVAB12CD", payment_due_at: "2026-11-12T05:00:00Z" },
      })
    )
    expect(withDue.body).toContain("không tính vào hạn thanh toán")
    expect(withDue.body).toContain("lùi thêm đúng số ngày đã tạm dừng")

    const creator = describeNotice(notice({ kind: "payment_requests_stopped", payload: base }))
    expect(creator.body).toContain("trang thanh toán đã ẩn")
    expect(creator.href).toBe("/chien-dich/den-ngu")
    expect(
      describeNotice(notice({ kind: "payment_requests_stopped", payload: { campaign_slug: "../x" } })).href
    ).toBeNull()

    const resumed = describeNotice(
      notice({
        kind: "payment_requests_resumed",
        payload: { ...base, reference_code: "GVAB12CD", payment_due_at: "2026-11-12T05:00:00Z" },
      })
    )
    expect(resumed.title).toBe("Mở lại yêu cầu thanh toán")
    expect(resumed.body).toContain("12/11/2026")
    expect(resumed.body).toContain("lùi thêm đúng thời gian tạm dừng")
    expect(resumed.href).toBe("/quan-ly/ung-ho/GVAB12CD")
    const creatorResumed = describeNotice(notice({ kind: "payment_requests_resumed", payload: base }))
    expect(creatorResumed.body).toContain("thấy lại thông tin chuyển khoản")
    expect(creatorResumed.href).toBe("/chien-dich/den-ngu")
    expect(creatorResumed.linkLabel).toBe("Xem dự án")
  })

  it("renders older payment notices neutrally while payment requests are stopped (DOS/Give#93)", () => {
    const payload = {
      campaign_title: "Đèn ngủ gỗ",
      reference_code: "GVAB12CD",
      intended_amount: 500_000,
      received_amount: 200_000,
      amount_due: 300_000,
      payment_due_at: "2026-11-09T03:00:00Z",
    }

    const due = describeNotice(notice({ kind: "payment_due", payload }), { paymentRequestsStopped: true })
    expect(due.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    expect(due.body).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án “Đèn ngủ gỗ”.")
    expect(due.body).toContain("đến hạn thanh toán")
    expect(due.body).not.toContain("Hãy thanh toán")
    expect(due.body).not.toContain(formatVnd(300_000))
    expect(due.body).not.toContain("09/11/2026")
    expect(due.href).toBe("/quan-ly/ung-ho/GVAB12CD")
    expect(due.linkLabel).toBe("Xem cam kết")

    const reminder = describeNotice(notice({ kind: "payment_reminder", payload }), { paymentRequestsStopped: true })
    expect(reminder.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    expect(reminder.body).toContain("Give đang tạm dừng yêu cầu thanh toán của dự án “Đèn ngủ gỗ”.")
    expect(reminder.body).toContain("nhắc thanh toán")
    expect(reminder.body).not.toContain("Hãy thanh toán")
    expect(reminder.href).toBe("/quan-ly/ung-ho/GVAB12CD")
    expect(reminder.linkLabel).toBe("Xem cam kết")

    const resumedBeforeSecondStop = describeNotice(notice({ kind: "payment_requests_resumed", payload }), {
      paymentRequestsStopped: true,
    })
    expect(resumedBeforeSecondStop.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    expect(resumedBeforeSecondStop.body).toContain("Give đang tạm dừng yêu cầu thanh toán")
    expect(resumedBeforeSecondStop.body).not.toContain("Hãy thanh toán")
    expect(resumedBeforeSecondStop.linkLabel).toBe("Xem cam kết")

    // Without a valid pledge code, no link is offered even while stopped.
    expect(
      describeNotice(notice({ kind: "payment_reminder", payload: {} }), { paymentRequestsStopped: true })
    ).toMatchObject({
      href: null,
      linkLabel: null,
    })

    // Once resumed (paymentRequestsStopped: false), the original payment wording returns.
    const active = describeNotice(notice({ kind: "payment_reminder", payload }), { paymentRequestsStopped: false })
    expect(active.body).toContain("Hãy thanh toán")
    expect(active.linkLabel).toBe("Thanh toán ngay")
  })

  it("covers account review results", () => {
    expect(describeNotice(notice({ kind: "account_verified", campaign_id: null })).href).toBe("/quan-ly/tai-khoan")
    expect(describeNotice(notice({ kind: "account_rejected", payload: { reason: "Sai tên" } })).body).toContain(
      "Lý do: Sai tên"
    )
  })

  it("covers a moderator inquiry to the campaign organizer (DOS/Give#98)", () => {
    const view = describeNotice(
      notice({
        kind: "moderator_inquiry",
        campaign_id: CAMPAIGN,
        payload: {
          campaign_slug: "quy-hoc-bong",
          campaign_title: "Quỹ học bổng",
          note: "Đề nghị bổ sung giấy xác nhận của trường.",
        },
      })
    )
    expect(view.title).toBe("Cần làm rõ thông tin chiến dịch")
    expect(view.body).toContain("chiến dịch “Quỹ học bổng”")
    expect(view.body).toContain("Nội dung: Đề nghị bổ sung giấy xác nhận của trường.")
    expect(view.body).toContain("hi@give.vn")
    expect(view.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN}`)
    expect(view.linkLabel).toBe("Quản lý chiến dịch")

    // Falls back to the public campaign slug when campaign_id is absent, and to null when slug is unsafe.
    const slugFallback = describeNotice(
      notice({
        kind: "moderator_inquiry",
        campaign_id: null,
        payload: { campaign_slug: "quy-hoc-bong" },
      })
    )
    expect(slugFallback.body).toContain("chiến dịch của bạn")
    expect(slugFallback.body).not.toContain("Nội dung:")
    expect(slugFallback.href).toBe("/chien-dich/quy-hoc-bong")
    expect(slugFallback.linkLabel).toBe("Xem chiến dịch")

    expect(
      describeNotice(notice({ kind: "moderator_inquiry", campaign_id: null, payload: { campaign_slug: "../x" } }))
    ).toMatchObject({ href: null, linkLabel: null })
  })

  it("shows a generic notice for a kind this app does not know yet", () => {
    expect(describeNotice(notice({ kind: "something_new" })).title).toBe("Thông báo")
  })
})

describe("describeNotice: monthly plans (DOS/Give#276)", () => {
  const FORBIDDEN = /quá hạn|nợ|còn thiếu/i
  // The in-app payload (give.plan_notice_payload) has no campaign title or slug.
  const reminder = {
    plan_id: "66666666-6666-4666-8666-666666666666",
    amount: 200_000,
    day_of_month: 5,
    contribution_id: "77777777-7777-4777-8777-777777777777",
    reference_code: "GVPLAN123",
    intended_amount: 200_000,
    plan_period: "2026-11-01",
    first: false,
  }

  it("gives a month's code and links the QR on /quan-ly/dong-gop", () => {
    const view = describeNotice(notice({ kind: "plan_reminder", payload: reminder }))
    expect(view.title).toBe("Mã ủng hộ tháng 11/2026")
    expect(view.body).toContain("GVPLAN123")
    expect(view.body).toContain(formatVnd(200_000))
    expect(view.body).toContain(NEW_CODE_EVERY_MONTH)
    expect(view.body).toContain("Nếu bạn đã chuyển thì bỏ qua")
    expect(view.body).not.toMatch(FORBIDDEN)
    expect(view).toMatchObject({ href: "/quan-ly/dong-gop", linkLabel: "Xem mã QR tháng này" })
  })

  it("names the campaign when the payload has it, and confirms a new plan", () => {
    const view = describeNotice(
      notice({ kind: "plan_reminder", payload: { ...reminder, first: true, campaign_title: "Nước sạch" } })
    )
    expect(view.title).toBe("Đã bắt đầu ủng hộ hằng tháng")
    expect(view.body).toContain("Bạn đã bắt đầu ủng hộ hằng tháng cho chiến dịch “Nước sạch”.")
  })

  it("reminds once more, gently", () => {
    const view = describeNotice(notice({ kind: "plan_followup", payload: { ...reminder, first: undefined } }))
    expect(view.title).toBe("Nhắc lại mã ủng hộ tháng 11/2026")
    expect(view.body).toContain("Nếu bạn đã chuyển thì bỏ qua")
    expect(view.body).not.toMatch(FORBIDDEN)
  })

  it("says why a plan ended and asks to delete a saved transfer template", () => {
    const view = describeNotice(
      notice({
        kind: "plan_ended",
        payload: {
          plan_id: reminder.plan_id,
          amount: 200_000,
          ended_reason: "organizer_disabled",
          ended_at: "2026-11-20T00:00:00Z",
          bank_bin: "970436",
          account_last4: "6789",
          campaign_slug: "nuoc-sach",
        },
      })
    )
    expect(view.title).toBe("Kế hoạch ủng hộ hằng tháng đã dừng")
    expect(view.body).toContain("Lý do: người tổ chức đã tắt ủng hộ hằng tháng.")
    expect(view.body).toContain("Give sẽ không tạo mã ủng hộ mới")
    expect(view.body).toContain("tài khoản Vietcombank •••• 6789")
    expect(view.body).toContain("hãy xóa mẫu đó")
    expect(view.body).not.toMatch(FORBIDDEN)
    expect(view).toMatchObject({ href: "/chien-dich/nuoc-sach", linkLabel: "Xem trang chiến dịch" })
  })

  it("falls back to /quan-ly/dong-gop and a generic account for an ended plan without a slug", () => {
    const view = describeNotice(notice({ kind: "plan_ended", payload: { ended_reason: "campaign_cancelled" } }))
    expect(view.body).toContain("Lý do: chiến dịch đã bị hủy.")
    expect(view.body).toContain("tài khoản nhận của chiến dịch")
    expect(view.href).toBe("/quan-ly/dong-gop")
  })
})

describe("planTemplateAccount", () => {
  it("masks the account and names a known bank", () => {
    expect(planTemplateAccount({ bank_bin: "970436", account_last4: "6789" })).toBe("Vietcombank •••• 6789")
    expect(planTemplateAccount({ bank_bin: "999999", account_last4: "6789" })).toBe("•••• 6789")
    expect(planTemplateAccount({ bank_bin: "970436", account_last4: null })).toBeNull()
    expect(planTemplateAccount({ account_last4: "12345" })).toBeNull()
  })
})

describe("payment_account_changed notice (DOS/Give#92)", () => {
  const payload = {
    campaign_slug: "den-ngu-go",
    campaign_title: "Đèn ngủ gỗ",
    reference_code: "GVAB23CD",
    intended_amount: 500_000,
    received_amount: 150_000,
    refunded_amount: 50_000,
    payment_due_at: "2026-11-29T03:00:00Z",
    changed_date: "2026-11-22",
    new_channel: "statement_import",
    new_bank_bin: "970422",
    new_account_name: "NGUYEN THI DAO",
    new_account_last4: "0002",
    new_account_masked: "****0002",
    old_bank_bin: "970436",
    old_account_last4: "0001",
    old_account_masked: "****0001",
    public_note: "Ngân hàng đóng tài khoản cũ.",
  }

  it("shows the masked new account, old-account warning, live net due, deadline, public note and payment link", () => {
    const view = describeNotice(notice({ kind: "payment_account_changed", payload }))
    expect(view.title).toBe("Tài khoản nhận thanh toán đã thay đổi")
    expect(view.body).toContain("dự án “Đèn ngủ gỗ”")
    expect(view.body).toContain("ngày 22/11/2026")
    expect(view.body).toContain("chủ tài khoản NGUYEN THI DAO")
    expect(view.body).toContain("ngân hàng MBBank")
    expect(view.body).toContain("số tài khoản •••• 0002")
    expect(view.body).toContain("tài khoản cũ Vietcombank •••• 0001")
    expect(view.body).toContain(formatVnd(400_000))
    expect(view.body).toContain("29/11/2026")
    expect(view.body).toContain("GVAB23CD")
    expect(view.body).toContain("Ngân hàng đóng tài khoản cũ.")
    expect(view).toMatchObject({ href: "/quan-ly/ung-ho/GVAB23CD", linkLabel: "Thanh toán ngay" })
  })

  it("hides payment CTA and warns neutrally while payment requests are stopped (DOS/Give#93)", () => {
    const view = describeNotice(notice({ kind: "payment_account_changed", payload }), { paymentRequestsStopped: true })
    expect(view.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    expect(view.body).toContain("đừng chuyển tiền")
    expect(view.body).not.toContain("Hãy thanh toán")
    expect(view).toMatchObject({ href: "/quan-ly/ung-ho/GVAB23CD", linkLabel: "Xem cam kết" })
  })

  it("never leaks raw multi-digit account numbers even from malformed payloads and supports crypto", () => {
    const leaked = describeNotice(
      notice({
        kind: "payment_account_changed",
        payload: {
          ...payload,
          new_account_last4: "920002220002",
          new_account_masked: "920002220002",
          old_account_last4: "920001110001",
          old_account_masked: "920001110001",
        },
      })
    )
    expect(leaked.body).not.toContain("920002220002")
    expect(leaked.body).not.toContain("920001110001")
    expect(leaked.body).toContain("tài khoản cũ của dự án")

    const crypto = describeNotice(
      notice({
        kind: "payment_account_changed",
        payload: {
          ...payload,
          new_channel: "crypto",
          new_bank_bin: null,
          new_account_name: null,
          new_chain: "polygon",
          new_account_last4: "a9F2",
        },
      })
    )
    expect(crypto.body).toContain("Ví nhận mới trên mạng polygon: •••• a9F2.")
  })
})

describe("describeNotice — follower & pre-launch notices (DOS/Give#315)", () => {
  it("renders campaign_launched for give and back campaigns with safe slug links", () => {
    const giveView = describeNotice(
      notice({
        kind: "campaign_launched",
        payload: { campaign_slug: "xay-truong", campaign_title: "Xây trường vùng cao", campaign_type: "give" },
      })
    )
    expect(giveView).toEqual({
      title: "Chiến dịch bạn theo dõi đã mở",
      body: "Chiến dịch “Xây trường vùng cao” vừa chính thức mở nhận ủng hộ.",
      href: "/chien-dich/xay-truong",
      linkLabel: "Xem chiến dịch",
    })

    const backView = describeNotice(
      notice({
        kind: "campaign_launched",
        payload: { campaign_slug: "ban-phim-go", campaign_title: "Bàn phím gỗ", campaign_type: "back" },
      })
    )
    expect(backView).toEqual({
      title: "Dự án bạn theo dõi đã mở",
      body: "Dự án “Bàn phím gỗ” vừa chính thức mở nhận cam kết.",
      href: "/chien-dich/ban-phim-go",
      linkLabel: "Xem dự án",
    })

    const badSlug = describeNotice(
      notice({ kind: "campaign_launched", payload: { campaign_slug: "../evil", campaign_title: "Test" } })
    )
    expect(badSlug.href).toBeNull()
  })

  it("renders campaign_update_posted with update title and #cap-nhat link", () => {
    const view = describeNotice(
      notice({
        kind: "campaign_update_posted",
        payload: {
          campaign_slug: "xay-truong",
          campaign_title: "Xây trường vùng cao",
          update_title: "Đã hoàn thành móng",
        },
      })
    )
    expect(view).toEqual({
      title: "Cập nhật mới từ chiến dịch",
      body: "Chiến dịch “Xây trường vùng cao” vừa đăng cập nhật mới: “Đã hoàn thành móng”.",
      href: "/chien-dich/xay-truong#cap-nhat",
      linkLabel: "Đọc cập nhật",
    })
  })

  it("deep-links campaign_update_posted to #cap-nhat-<update_id> and labels backers-only updates without leaking body (DOS/Give#377)", () => {
    const updateId = "3770a000-0000-4000-8000-000000000002"
    const backersView = describeNotice(
      notice({
        kind: "campaign_update_posted",
        payload: {
          campaign_slug: "xay-truong",
          campaign_title: "Xây trường vùng cao",
          update_id: updateId,
          update_title: "Báo cáo đợt 1",
          visibility: "backers",
          body: "SECRET_SHOULD_NEVER_RENDER",
        },
      })
    )
    expect(backersView).toEqual({
      title: "Cập nhật dành cho người ủng hộ",
      body: "Chiến dịch “Xây trường vùng cao” vừa đăng cập nhật dành riêng cho người ủng hộ: “Báo cáo đợt 1”.",
      href: `/chien-dich/xay-truong#cap-nhat-${updateId}`,
      linkLabel: "Đọc cập nhật",
    })
    expect(backersView.body).not.toContain("SECRET_SHOULD_NEVER_RENDER")

    const badIdView = describeNotice(
      notice({
        kind: "campaign_update_posted",
        payload: {
          campaign_slug: "xay-truong",
          update_id: "../evil",
          visibility: "public",
        },
      })
    )
    expect(badIdView.href).toBe("/chien-dich/xay-truong#cap-nhat")
  })

  it("renders organizer_campaign_launched with campaign link or safe organizer profile fallback", () => {
    const withSlug = describeNotice(
      notice({
        kind: "organizer_campaign_launched",
        payload: {
          campaign_slug: "ao-am-2026",
          campaign_title: "Áo ấm 2026",
          campaign_type: "give",
          organizer_display_name: "Quỹ Ánh Sáng",
          organizer_handle: "quy-anh-sang",
        },
      })
    )
    expect(withSlug).toEqual({
      title: "Người tổ chức bạn theo dõi vừa mở chiến dịch mới",
      body: "Quỹ Ánh Sáng vừa chính thức mở chiến dịch mới “Áo ấm 2026”.",
      href: "/chien-dich/ao-am-2026",
      linkLabel: "Xem chiến dịch",
    })

    const fallbackHandle = describeNotice(
      notice({
        kind: "organizer_campaign_launched",
        payload: {
          campaign_slug: "bad slug!",
          campaign_type: "back",
          organizer_display_name: "Quỹ Ánh Sáng",
          organizer_handle: "quy-anh-sang",
        },
      })
    )
    expect(fallbackHandle).toMatchObject({
      title: "Người tổ chức bạn theo dõi vừa mở dự án mới",
      href: "/u/quy-anh-sang",
      linkLabel: "Xem hồ sơ",
    })
  })
})

describe("describeNotice — campaign_closing_soon (DOS/Give#337)", () => {
  it("renders title, campaign name, formatted ends_at, and 'Xem và ủng hộ' link for valid slugs", () => {
    const view = describeNotice(
      notice({
        kind: "campaign_closing_soon",
        payload: {
          campaign_slug: "xay-truong",
          campaign_title: "Xây trường vùng cao",
          ends_at: "2026-11-25T10:30:00Z",
        },
      })
    )
    expect(view.title).toBe("Chiến dịch sắp kết thúc")
    expect(view.body).toContain("Chiến dịch “Xây trường vùng cao” sắp kết thúc vào")
    expect(view.body).toContain("25/11/2026")
    expect(view.href).toBe("/chien-dich/xay-truong")
    expect(view.linkLabel).toBe("Xem và ủng hộ")
  })

  it("handles missing title, invalid ends_at, and unsafe slug cleanly", () => {
    const view = describeNotice(
      notice({
        kind: "campaign_closing_soon",
        payload: { campaign_slug: "../evil", ends_at: "not-a-date" },
      })
    )
    expect(view.title).toBe("Chiến dịch sắp kết thúc")
    expect(view.body).toContain("Chiến dịch bạn theo dõi sắp kết thúc.")
    expect(view.href).toBeNull()
    expect(view.linkLabel).toBeNull()
  })

  it("uses neutral non-payment copy and 'Xem chiến dịch' when paymentRequestsStopped is true", () => {
    const view = describeNotice(
      notice({
        kind: "campaign_closing_soon",
        payload: {
          campaign_slug: "den-ngu-go",
          campaign_title: "Đèn ngủ gỗ",
          ends_at: "2026-11-25T10:30:00Z",
        },
      }),
      { paymentRequestsStopped: true }
    )
    expect(view.title).toBe("Yêu cầu thanh toán đang tạm dừng")
    expect(view.body).toContain("Give đang tạm dừng yêu cầu thanh toán của chiến dịch “Đèn ngủ gỗ”.")
    expect(view.body).not.toContain("ủng hộ trước khi")
    expect(view.href).toBe("/chien-dich/den-ngu-go")
    expect(view.linkLabel).toBe("Xem chiến dịch")
  })
})

describe("describeNotice — survey_ready (DOS/Give#339)", () => {
  it("renders title, campaign & survey titles, and deep link to #khao-sat on the backer's pledge page", () => {
    const view = describeNotice(
      notice({
        kind: "survey_ready",
        payload: {
          campaign_slug: "den-go-thu-cong",
          campaign_title: "Đèn gỗ thủ công",
          survey_id: "11111111-1111-4111-8111-111111111111",
          survey_title: "Chọn kích cỡ áo & màu đèn",
          contribution_id: "22222222-2222-4222-8222-222222222222",
          reference_code: "GVAB12CD",
        },
      })
    )
    expect(view).toEqual({
      title: "Khảo sát nhận quà đã sẵn sàng",
      body: "Người tạo dự án “Đèn gỗ thủ công” vừa gửi khảo sát “Chọn kích cỡ áo & màu đèn”. Hãy điền thông tin nhận quà để dự án chuẩn bị giao quà đúng yêu cầu của bạn.",
      href: "/quan-ly/ung-ho/GVAB12CD#khao-sat",
      linkLabel: "Trả lời khảo sát",
    })
  })

  it("handles missing titles and unsafe reference_code without producing broken links", () => {
    const view = describeNotice(
      notice({
        kind: "survey_ready",
        payload: { reference_code: "../evil" },
      })
    )
    expect(view.title).toBe("Khảo sát nhận quà đã sẵn sàng")
    expect(view.body).toContain("dự án của bạn")
    expect(view.href).toBeNull()
    expect(view.linkLabel).toBeNull()
  })

  it("does not trigger stopped-payment campaign queries because survey_ready is post-payment", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls)
    const stopped = await stoppedNoticeCampaigns(asDb(db), [
      notice({
        kind: "survey_ready",
        campaign_id: "33333333-3333-4333-8333-333333333333",
        payload: { reference_code: "GVAB12CD" },
      }),
    ])
    expect(stopped.size).toBe(0)
    expect(calls).toHaveLength(0)
  })
})
