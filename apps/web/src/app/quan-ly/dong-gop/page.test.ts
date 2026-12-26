// @vitest-environment happy-dom
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import type { ReactNode } from "react"
import { createElement } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"
import { NEW_CODE_EVERY_MONTH, PLAN_ENDED_REASON_LABELS } from "@/lib/plans"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const OTHER_CAMPAIGN = "55555555-5555-4555-8555-555555555555"
const PLAN = "44444444-4444-4444-8444-444444444444"
const OLD_PLAN = "66666666-6666-4666-8666-666666666666"
// 10:00 on 20/11/2026 in Vietnam.
const NOW = new Date("2026-11-20T03:00:00.000Z")

const ACCOUNT = { channel: "statement_import", bank_bin: "970436", account_number: "0123456789", account_name: "A" }

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  // The service role's give.payment_account: the campaign's usable account.
  service: (() => undefined) as Handler,
  serviceCalls: [] as Call[],
}))

vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: USER, email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
  dbService: () => fakeDb((call) => state.service(call), state.serviceCalls),
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}))
vi.mock("./actions", () => ({ updatePlan: vi.fn(async () => null), cancelPlan: vi.fn(async () => null) }))

const { default: MyContributionsPage } = await import("./page")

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

async function render(params?: Record<string, string | string[] | undefined>) {
  const html = await renderAsync(
    await (params ? MyContributionsPage({ searchParams: Promise.resolve(params) }) : MyContributionsPage())
  )
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
}

const campaign = { slug: "bua-trua", title: "Bữa trưa cho em", status: "live", ends_at: "2027-06-30T17:00:00.000Z" }

function plan(overrides: Record<string, unknown> = {}) {
  return {
    id: PLAN,
    campaign_id: CAMPAIGN,
    amount: 200000,
    day_of_month: 5,
    status: "active",
    ended_reason: null,
    next_period: "2026-12-01",
    created_at: "2026-11-05T01:00:00.000Z",
    ended_at: null,
    campaign,
    ...overrides,
  }
}

function donation(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    kind: "donation",
    campaign_id: CAMPAIGN,
    reference_code: "GVPLAN234",
    intended_amount: 200000,
    received_amount: 0,
    status: "awaiting_transfer",
    is_anonymous: false,
    payment_due_at: null,
    fulfillment_status: null,
    reward_tier_id: null,
    created_at: "2026-11-05T01:00:00.000Z",
    plan_id: PLAN,
    plan_period: "2026-11-01",
    campaign: { slug: campaign.slug, title: campaign.title, status: campaign.status },
    ...overrides,
  }
}

function serve(plans: unknown[], contributions: unknown[]) {
  state.handler = (call) => {
    if (call.target === "donation_plans") return { data: plans }
    if (call.target === "contributions") return { data: contributions }
    return undefined
  }
}

const planSection = (doc: Window["document"]) =>
  doc.querySelector('section[aria-labelledby="monthly-plans-title"]') as unknown as Element | null

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(NOW)
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.service = (call) => (call.target === "rpc:payment_account" ? { data: ACCOUNT } : undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("MyContributionsPage monthly plans (DOS/Give#276)", () => {
  it("shows an active plan with this month's payable donation, the edit and stop forms, and marks the list", async () => {
    serve([plan()], [donation()])
    const { html, doc } = await render()

    const section = planSection(doc)!
    expect(section).not.toBeNull()
    expect(section.querySelector("h2")?.textContent).toBe("Ủng hộ hằng tháng")
    expect(html.split(NEW_CODE_EVERY_MONTH)).toHaveLength(2)
    expect(section.textContent).toContain("Bữa trưa cho em")
    expect(section.textContent).toContain(`${formatVnd(200000)} mỗi tháng · Ngày 5 hằng tháng`)
    expect(section.textContent).toContain("Đang nhắc hằng tháng")

    const pay = section.querySelector('a[href="/donations/GVPLAN234"]')
    expect(pay?.textContent).toBe("Chuyển khoản tháng này")
    expect(pay?.className).toContain("btn-primary")

    const edit = section.querySelector("details form")!
    expect(edit.querySelector('input[name="amount"]')?.getAttribute("value")).toBe("200.000")
    expect(edit.querySelector('select[name="day_of_month"] option[selected]')?.getAttribute("value")).toBe("5")
    expect(edit.textContent).toContain("Áp dụng từ tháng sau")

    const stop = [...section.querySelectorAll("button")].find((b) => b.textContent === "Dừng ủng hộ hằng tháng")
    expect(stop).toBeDefined()
    expect(stop!.closest("form")?.textContent).toContain("Mã ủng hộ đã có của tháng này vẫn dùng được.")

    expect(doc.body.textContent).toContain("Tất cả lượt ủng hộ")
    expect(doc.body.textContent).toContain("Hằng tháng · tháng 11/2026")
    for (const word of ["quá hạn", "nợ", "còn thiếu", "tự trừ"]) expect(html).not.toContain(word)

    const plansCall = state.calls.find((c) => c.target === "donation_plans")!
    expect(plansCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    const contributionsSelect = String(state.calls.find((c) => c.target === "contributions")?.ops[0][1])
    expect(contributionsSelect).toContain("plan_period")
  })

  it("offers no transfer while the campaign has no usable account (give.plan_donation_payable)", async () => {
    serve([plan()], [donation()])
    state.service = () => ({ data: null })
    const { doc } = await render()
    expect(planSection(doc)!.querySelector('a[href="/donations/GVPLAN234"]')?.textContent).not.toBe(
      "Chuyển khoản tháng này"
    )
  })

  it("shows this month's status and receipt link instead of the pay button once received, or status link when the campaign stopped", async () => {
    serve([plan()], [donation({ status: "received", received_amount: 200000 })])
    let section = planSection((await render()).doc)!
    expect(section.textContent).toContain("Tháng 11/2026:")
    expect(section.textContent).toContain(`Đã nhận ${formatVnd(200000)}. Cảm ơn bạn!`)
    const receiptLink = section.querySelector('a[href="/donations/GVPLAN234"]')
    expect(receiptLink?.textContent).toBe("Xem biên nhận")
    expect(receiptLink?.className).not.toContain("btn-primary")
    expect(receiptLink?.className).toContain("min-h-11")
    expect(receiptLink?.className).toContain("print:hidden")

    serve([plan({ campaign: { ...campaign, status: "suspended" } })], [donation()])
    section = planSection((await render()).doc)!
    expect(section.textContent).toContain("Chiến dịch hiện không nhận chuyển khoản")
    expect(section.querySelector('a[href="/donations/GVPLAN234"]')?.textContent).toBe("Xem trạng thái")
  })

  it("says when this month's code comes while it is not issued yet", async () => {
    serve([plan({ day_of_month: 25, next_period: "2026-11-01" })], [])
    const { doc } = await render()
    const section = planSection(doc)!
    expect(section.textContent).toContain("Mã ủng hộ tháng 11/2026 sẽ có vào ngày 25/11/2026.")
    expect(section.textContent).toContain("Áp dụng từ mã ủng hộ tháng này.")
    // A plan without donations still shows; the list has nothing yet.
    expect(doc.body.textContent).not.toContain("Tất cả lượt ủng hộ")
  })

  it("never promises a past month: a next_period left behind (campaign suspended) shows this month", async () => {
    serve([plan({ day_of_month: 25, next_period: "2026-09-01" })], [])
    const { doc } = await render()
    const section = planSection(doc)!
    expect(section.textContent).toContain("Mã ủng hộ tháng 11/2026 sẽ có vào ngày 25/11/2026.")
    expect(section.textContent).not.toContain("09/2026")
    expect(section.textContent).toContain("Áp dụng từ mã ủng hộ tháng này.")
  })

  it("finds this month's donation kept from a plan cancelled and signed up again this month", async () => {
    serve(
      [plan(), plan({ id: OLD_PLAN, status: "ended", ended_reason: "donor_cancelled", ended_at: NOW.toISOString() })],
      [donation({ plan_id: OLD_PLAN })]
    )
    const section = planSection((await render()).doc)!
    const items = [...section.querySelectorAll("li")]
    expect(items).toHaveLength(2)
    expect(items[0].querySelector('a[href="/donations/GVPLAN234"]')?.textContent).toBe("Chuyển khoản tháng này")
    expect(items[1].textContent).toContain("Đã dừng")
    expect(items[1].textContent).toContain(PLAN_ENDED_REASON_LABELS.donor_cancelled)
    expect(items[1].querySelector("form")).toBeNull()
    expect(items[1].querySelector('a[href^="/donations/"]')).toBeNull()
  })

  it("lists ended plans after active ones, with why they ended", async () => {
    serve(
      [
        plan({ status: "ended", ended_reason: "organizer_disabled", ended_at: "2026-11-10T00:00:00.000Z" }),
        plan({ id: OLD_PLAN, campaign_id: OTHER_CAMPAIGN, amount: 50000 }),
      ],
      []
    )
    const items = [...planSection((await render()).doc)!.querySelectorAll("li")]
    expect(items[0].textContent).toContain(`${formatVnd(50000)} mỗi tháng`)
    expect(items[1].textContent).toContain(PLAN_ENDED_REASON_LABELS.organizer_disabled)
  })

  it("shows no plan section without plans, and the empty state when there is nothing at all", async () => {
    serve([], [donation({ plan_id: null, plan_period: null })])
    let { doc } = await render()
    expect(planSection(doc)).toBeNull()
    expect(doc.body.textContent).not.toContain("Hằng tháng · tháng")
    expect(doc.body.textContent).not.toContain("Tất cả lượt ủng hộ")

    serve([], [])
    ;({ doc } = await render())
    expect(doc.body.textContent).toContain("Bạn chưa ủng hộ chiến dịch hay dự án nào.")
  })

  it("skips payment_account lookups when no active plan has a payable current-month donation", async () => {
    serve(
      [
        plan({ id: "a1", campaign_id: CAMPAIGN }),
        plan({ id: "a2", campaign_id: OTHER_CAMPAIGN, day_of_month: 25, next_period: "2026-11-01" }),
        plan({ id: "a3", campaign_id: "77777777-7777-4777-8777-777777777777", status: "ended" }),
      ],
      [donation({ campaign_id: CAMPAIGN, status: "received", received_amount: 200000 })]
    )
    await render()
    expect(state.serviceCalls.filter((c) => c.target === "rpc:payment_account")).toHaveLength(0)
  })

  it("deduplicates payment_account lookups across plans and isolates a failing lookup without logging PII", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const THIRD_CAMPAIGN = "77777777-7777-4777-8777-777777777777"
    serve(
      [
        plan({ id: PLAN, campaign_id: CAMPAIGN }),
        plan({ id: "88888888-8888-4888-8888-888888888888", campaign_id: CAMPAIGN }),
        plan({ id: OLD_PLAN, campaign_id: OTHER_CAMPAIGN }),
        plan({ id: "99999999-9999-4999-8999-999999999999", campaign_id: THIRD_CAMPAIGN }),
      ],
      [
        donation({ id: "d1", campaign_id: CAMPAIGN, reference_code: "GVCAMP001" }),
        donation({ id: "d2", campaign_id: OTHER_CAMPAIGN, plan_id: OLD_PLAN, reference_code: "GVCAMP002" }),
        donation({
          id: "d3",
          campaign_id: THIRD_CAMPAIGN,
          plan_id: "99999999-9999-4999-8999-999999999999",
          reference_code: "GVCAMP003",
        }),
      ]
    )
    state.service = (call) => {
      if (call.target !== "rpc:payment_account") return undefined
      const id = (call.ops.find(([n]) => n === "args")?.[1] as { p_campaign_id: string }).p_campaign_id
      if (id === CAMPAIGN) return { data: ACCOUNT }
      if (id === OTHER_CAMPAIGN) return { data: null }
      return { error: { code: "57014", message: "donor@example.com secret" } }
    }

    const { doc } = await render()
    const accountCalls = state.serviceCalls.filter((c) => c.target === "rpc:payment_account")
    expect(accountCalls).toHaveLength(3)
    const section = planSection(doc)!
    // CAMPAIGN has usable account -> shows transfer button
    expect(section.querySelector('a[href="/donations/GVCAMP001"]')?.textContent).toBe("Chuyển khoản tháng này")
    // OTHER_CAMPAIGN has no usable account -> hides transfer button
    expect(section.querySelector('a[href="/donations/GVCAMP002"]')?.textContent).not.toBe("Chuyển khoản tháng này")
    // THIRD_CAMPAIGN failed lookup -> stays unknown (shows button; payment page re-checks)
    expect(section.querySelector('a[href="/donations/GVCAMP003"]')?.textContent).toBe("Chuyển khoản tháng này")

    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = JSON.parse(String(errorSpy.mock.calls[0][0])) as Record<string, unknown>
    expect(logged).toEqual({
      event: "contributions.payment_account_lookup_failed",
      campaign_id: THIRD_CAMPAIGN,
      code: "57014",
    })
    expect(JSON.stringify(logged)).not.toContain("donor@example.com")
    expect(JSON.stringify(logged)).not.toContain(USER)
  })
})

describe("MyContributionsPage 'Tôi đã chung tay' thank-you card (DOS/Give#313)", () => {
  it("shows the thank-you card action only for received donations and paid pledges on public campaigns, including string bigint amounts", async () => {
    serve(
      [],
      [
        donation({
          id: "d-received",
          reference_code: "GVRECV01",
          status: "received",
          // PostgREST may serialize bigint columns as strings.
          received_amount: "250000" as unknown as number,
          public_name: "Nguyễn Minh",
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-awaiting",
          reference_code: "GVAWAIT1",
          status: "awaiting_transfer",
          received_amount: 0,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "p-paid",
          kind: "pledge",
          reference_code: "GVPAID01",
          status: "paid",
          intended_amount: 500000,
          received_amount: 500000,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-private",
          reference_code: "GVPRIV01",
          status: "received",
          received_amount: 100000,
          campaign: null,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-suspended",
          reference_code: "GVSUSP01",
          status: "received",
          received_amount: 150000,
          // Staff/organizer RLS still returns the embedded row for a suspended campaign.
          campaign: { slug: campaign.slug, title: campaign.title, status: "suspended" },
          plan_id: null,
          plan_period: null,
        }),
      ]
    )
    const baseService = state.service
    state.service = (call) => {
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: "p-paid",
              intended_amount: 500000,
              received_amount: 500000,
              refunded_amount: 0,
              payments_stopped_at: null,
            },
          ],
        }
      }
      return baseService(call)
    }

    const { doc } = await render()
    const items = [...doc.querySelectorAll("ul.card > li")]
    expect(items).toHaveLength(5)

    // Received donation on public campaign (string bigint amount) -> shows thank-you card button
    expect(items[0].textContent).toContain("Thẻ “Tôi đã chung tay”")
    // Awaiting donation -> no thank-you card button
    expect(items[1].textContent).not.toContain("Thẻ “Tôi đã chung tay”")
    // Paid pledge on public campaign -> shows thank-you card button alongside "Xem cam kết"
    expect(items[2].textContent).toContain("Thẻ “Tôi đã chung tay”")
    expect(items[2].textContent).toContain("Xem cam kết")
    // Received donation on null campaign -> no thank-you card button
    expect(items[3].textContent).not.toContain("Thẻ “Tôi đã chung tay”")
    // Received donation on suspended campaign (staff/organizer RLS visibility) -> no thank-you card button
    expect(items[4].textContent).not.toContain("Thẻ “Tôi đã chung tay”")
  })

  it("renders 'Dấu ấn đóng góp của tôi' summary card and followed organizers at top of /quan-ly/dong-gop (DOS/Give#315)", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [] }
      if (call.target === "contributions") return { data: [] }
      if (call.target === "rpc:my_donor_impact_summary") {
        return {
          data: [
            {
              total_matched_vnd: 900000,
              campaigns_supported_count: 2,
              active_monthly_plans_count: 1,
              followed_campaigns_count: 3,
              followed_organizers_count: 1,
              category_breakdown: [
                {
                  category_id: "cat-1",
                  category_slug: "healthcare",
                  category_name: "Y tế",
                  total_vnd: 900000,
                  campaigns_count: 2,
                },
              ],
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-20T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const { doc } = await render()
    expect(doc.body.textContent).toContain("Dấu ấn đóng góp của tôi")
    expect(doc.body.textContent).toContain(formatVnd(900000))
    expect(doc.body.textContent).toContain("3 chiến dịch · 1 người tổ chức")
    expect(doc.querySelector('a[href="/u/quy-ban-may"]')?.textContent).toContain("Quỹ Bản Mây")
  })
})

describe("MyContributionsPage pending backer survey banner (DOS/Give#339)", () => {
  it("shows top pending-survey banner and row CTA for eligible paid pledges, hides when answered or shipped", async () => {
    const PLEDGE_PENDING = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const PLEDGE_ANSWERED = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const PLEDGE_SHIPPED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const CAMP_OPEN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
    const CAMP_OPEN_2 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"

    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [] }
      if (call.target === "contributions") {
        return {
          data: [
            donation({
              id: PLEDGE_PENDING,
              kind: "pledge",
              campaign_id: CAMP_OPEN,
              reference_code: "GVSURV01",
              status: "paid",
              intended_amount: 400000,
              received_amount: 400000,
              fulfillment_status: "pending",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
            }),
            donation({
              id: PLEDGE_ANSWERED,
              kind: "pledge",
              campaign_id: CAMP_OPEN_2,
              reference_code: "GVSURV02",
              status: "paid",
              intended_amount: 300000,
              received_amount: 300000,
              fulfillment_status: "in_progress",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "sach-anh", title: "Sách ảnh Việt Nam", status: "succeeded" },
            }),
            donation({
              id: PLEDGE_SHIPPED,
              kind: "pledge",
              campaign_id: CAMP_OPEN,
              reference_code: "GVSURV03",
              status: "paid",
              intended_amount: 400000,
              received_amount: 400000,
              fulfillment_status: "shipped",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
            }),
          ],
        }
      }
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: "survey-1",
              campaign_id: CAMP_OPEN,
              title: "Khảo sát chọn màu đèn",
              intro: null,
              questions: [{ id: "color", label: "Màu", type: "text", required: true }],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
            {
              id: "survey-2",
              campaign_id: CAMP_OPEN_2,
              title: "Khảo sát tên đề tặng",
              intro: null,
              questions: [{ id: "name", label: "Tên", type: "text", required: true }],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "pledge_survey_responses") {
        return { data: [{ contribution_id: PLEDGE_ANSWERED }] }
      }
      return undefined
    }
    state.service = (call) => {
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return undefined
    }

    const { doc } = await render()
    expect(doc.body.textContent).toContain("Bạn có 1 khảo sát nhận quà đang chờ trả lời.")
    expect(doc.body.textContent).toContain("Khảo sát chọn màu đèn")
    expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVSURV01#khao-sat"]')?.textContent).toBe("Trả lời khảo sát")
    expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVSURV02#khao-sat"]')).toBeNull()
    expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVSURV03#khao-sat"]')).toBeNull()

    const items = [...doc.querySelectorAll("ul.card > li")]
    expect(items[0].textContent).toContain("Cần trả lời khảo sát")
    expect(items[1].textContent).toContain("Đã trả lời khảo sát")
    expect(items[2].textContent).not.toContain("Cần trả lời khảo sát")
  })
})

describe("MyContributionsPage filters, personal CSV export, and printable summary (DOS/Give#379)", () => {
  it("renders GET filter form, plain <a download> CSV link, print button, and forwards VN-year filters to DB", async () => {
    serve(
      [],
      [
        donation({
          id: "d-ok",
          reference_code: "GV2026OK",
          status: "received",
          intended_amount: 300_000,
          received_amount: 300_000,
          plan_id: null,
          plan_period: null,
        }),
      ]
    )

    const { doc } = await render({ type: "give", status: "matched", year: "2026" })

    const form = doc.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')
    expect(form).not.toBeNull()
    expect(form?.className).toContain("print:hidden")
    expect(form?.querySelector('select[name="type"] option[selected]')?.getAttribute("value")).toBe("give")
    expect(form?.querySelector('select[name="status"] option[selected]')?.getAttribute("value")).toBe("matched")
    expect(form?.querySelector('select[name="year"] option[selected]')?.getAttribute("value")).toBe("2026")
    expect(form?.querySelector('a[href="/quan-ly/dong-gop"]')?.textContent).toContain("Xóa bộ lọc")

    const csvLink = doc.querySelector('a[href="/quan-ly/dong-gop/export?type=give&status=matched&year=2026"]')
    expect(csvLink).not.toBeNull()
    expect(csvLink?.getAttribute("download")).toBe("give-lich-su-ung-ho-2026-give-matched.csv")
    expect(csvLink?.textContent).toContain("Tải CSV")

    expect(doc.body.textContent).toContain("In / Lưu PDF")

    const contribCall = state.calls.find((c) => c.target === "contributions")
    expect(contribCall?.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(contribCall?.ops).toContainEqual(["eq", "kind", "donation"])
    expect(contribCall?.ops).toContainEqual(["in", "status", ["received", "paid"]])
    expect(contribCall?.ops).toContainEqual(["gte", "created_at", "2025-12-31T17:00:00.000Z"])
    expect(contribCall?.ops).toContainEqual(["lt", "created_at", "2026-12-31T17:00:00.000Z"])

    // Filtered views skip monthly plans and donor-impact queries since those sections are hidden
    expect(state.calls.some((c) => c.target === "donation_plans")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:my_donor_impact_summary")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:list_my_followed_organizers")).toBe(false)
  })

  it("renders .print-only personal summary counting ONLY verified received/paid rows (net of refunds) and shows non-tax-invoice disclaimer", async () => {
    serve(
      [],
      [
        donation({
          id: "d-received",
          reference_code: "GVRECV01",
          status: "received",
          intended_amount: 200_000,
          received_amount: 200_000,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-awaiting",
          reference_code: "GVAWAIT1",
          status: "awaiting_transfer",
          intended_amount: 999_000,
          received_amount: 999_000,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "p-paid",
          kind: "pledge",
          reference_code: "GVPAID01",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
          plan_id: null,
          plan_period: null,
          campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
        }),
        donation({
          id: "p-cancelled",
          kind: "pledge",
          campaign_id: OTHER_CAMPAIGN,
          reference_code: "GVCANC01",
          status: "cancelled",
          intended_amount: 800_000,
          received_amount: 800_000,
          plan_id: null,
          plan_period: null,
          campaign: { slug: "du-an-huy", title: "Dự án đã hủy", status: "suspended" },
        }),
        donation({
          id: "p-refunded",
          kind: "pledge",
          campaign_id: "77777777-7777-4777-8777-777777777777",
          reference_code: "GVREFU01",
          status: "refunded",
          intended_amount: 400_000,
          received_amount: 400_000,
          plan_id: null,
          plan_period: null,
        }),
      ]
    )
    const baseService = state.service
    state.service = (call) => {
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: "p-paid",
              intended_amount: 500_000,
              received_amount: 500_000,
              refunded_amount: 100_000,
              payments_stopped_at: null,
            },
          ],
        }
      }
      return baseService(call)
    }

    const { doc } = await render({ year: "2026" })

    const printHeader = doc.querySelector(".print-only")
    expect(printHeader).not.toBeNull()
    expect(printHeader?.textContent).toContain("Phạm vi lọc: Năm 2026")
    // 200,000 (received donation) + (500,000 - 100,000) (paid pledge net of refund) = 600,000 ₫
    // awaiting_transfer (999k), cancelled (800k), and refunded (400k) MUST NOT be counted!
    expect(printHeader?.textContent).toContain(formatVnd(600_000))
    expect(printHeader?.textContent).toContain("2/5 lượt")
    expect(printHeader?.textContent).toContain(
      "Lưu ý: Bảng tổng hợp này là bản ghi minh bạch từ sổ cái Give, không phải hóa đơn thuế."
    )

    // Public campaigns deep-link to their public statement with ?q=<reference_code>; suspended campaign does NOT
    expect(doc.querySelector('a[href="/chien-dich/bua-trua/sao-ke?q=GVRECV01"]')?.textContent).toContain(
      "Sao kê công khai"
    )
    expect(doc.querySelector('a[href="/chien-dich/den-go/sao-ke?q=GVPAID01"]')?.textContent).toContain(
      "Sao kê công khai"
    )
    expect(doc.querySelector('a[href^="/chien-dich/du-an-huy/sao-ke"]')).toBeNull()
  })

  it("shows filtered empty state with clear-filter link (print:hidden) and .print-only header in both empty states", async () => {
    serve([], [])

    const { doc } = await render({ type: "back", year: "2024" })

    expect(doc.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')).not.toBeNull()
    expect(doc.body.textContent).toContain("Không có lượt ủng hộ nào khớp bộ lọc hiện tại.")
    expect(doc.body.textContent).not.toContain("Bạn chưa ủng hộ chiến dịch hay dự án nào.")
    const clearLinks = [...doc.querySelectorAll('a[href="/quan-ly/dong-gop"]')]
    expect(clearLinks.some((a) => a.textContent?.includes("Xóa bộ lọc") && a.className.includes("print:hidden"))).toBe(
      true
    )
    expect(doc.querySelector(".print-only")?.textContent).toContain(
      "Lưu ý: Bảng tổng hợp này là bản ghi minh bạch từ sổ cái Give, không phải hóa đơn thuế."
    )

    // Completely empty state (no filters, no rows) also renders .print-only header and hides explore button on print
    const { doc: emptyDoc } = await render()
    expect(emptyDoc.querySelector(".print-only")?.textContent).toContain(
      "Lưu ý: Bảng tổng hợp này là bản ghi minh bạch từ sổ cái Give, không phải hóa đơn thuế."
    )
    expect(emptyDoc.querySelector('a[href="/chien-dich"]')?.className).toContain("print:hidden")
  })
})

describe("MyContributionsPage UX Wave 3D collapsible filter bar (DOS/Give#1052)", () => {
  it("collapses the 3-column filter bar into a closed <details> disclosure when supporter has <= 3 contributions and no URL filters", async () => {
    serve(
      [],
      [
        donation({ id: "d-1", reference_code: "GVSMALL1", plan_id: null, plan_period: null }),
        donation({ id: "d-2", reference_code: "GVSMALL2", plan_id: null, plan_period: null }),
        donation({ id: "d-3", reference_code: "GVSMALL3", plan_id: null, plan_period: null }),
      ]
    )

    const { doc } = await render()
    const disclosure = doc.querySelector("details[data-contributions-filter-disclosure]")
    expect(disclosure).not.toBeNull()
    expect(disclosure?.hasAttribute("open")).toBe(false)
    expect(disclosure?.className).toContain("print:hidden")
    expect(disclosure?.querySelector("summary")?.textContent).toContain("Lọc lịch sử ủng hộ (3 lượt)")
    expect(disclosure?.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')).not.toBeNull()
  })

  it("keeps the 3-column filter bar expanded directly when supporter has > 3 contributions or active URL filters", async () => {
    // 1. 4 contributions, no URL filters -> expanded directly without <details>
    serve(
      [],
      [
        donation({ id: "d-1", reference_code: "GVMANY01", plan_id: null, plan_period: null }),
        donation({ id: "d-2", reference_code: "GVMANY02", plan_id: null, plan_period: null }),
        donation({ id: "d-3", reference_code: "GVMANY03", plan_id: null, plan_period: null }),
        donation({ id: "d-4", reference_code: "GVMANY04", plan_id: null, plan_period: null }),
      ]
    )
    const { doc: manyDoc } = await render()
    expect(manyDoc.querySelector("details[data-contributions-filter-disclosure]")).toBeNull()
    expect(manyDoc.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')).not.toBeNull()

    // 2. 1 contribution WITH active URL filter -> expanded directly without <details>
    serve([], [donation({ id: "d-1", reference_code: "GVFILT01", plan_id: null, plan_period: null })])
    const { doc: filteredDoc } = await render({ year: "2026" })
    expect(filteredDoc.querySelector("details[data-contributions-filter-disclosure]")).toBeNull()
    expect(filteredDoc.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')).not.toBeNull()

    // 3. hasMoreRows (> MY_CONTRIBUTION_PAGE_LIMIT) even if visible list shrinks to <= 3 after filtering replaced pledges -> stays expanded
    serve(
      [],
      [
        donation({ id: "d-1", reference_code: "GVPAGE01", plan_id: null, plan_period: null }),
        ...Array.from({ length: 100 }, (_, i) =>
          donation({
            id: `p-rep-${i}`,
            kind: "pledge",
            reference_code: `GVREP${String(i).padStart(3, "0")}`,
            status: "replaced",
            plan_id: null,
            plan_period: null,
          })
        ),
      ]
    )
    const { doc: pagedDoc } = await render()
    expect(pagedDoc.querySelector("details[data-contributions-filter-disclosure]")).toBeNull()
    expect(pagedDoc.querySelector('form[action="/quan-ly/dong-gop"][method="get"]')).not.toBeNull()
  })
})

describe("MyContributionsPage v87B — verified receipt link, ?q= statement deep-link & quick-filter chips (DOS/Give#1214)", () => {
  it("renders secondary 'Xem biên nhận' link for every received donation (both with and without thank-you card) and preserves non-received labels", async () => {
    serve(
      [],
      [
        donation({
          id: "d-recv-public",
          reference_code: "GVRECV01",
          status: "received",
          received_amount: 250_000,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-recv-null-campaign",
          reference_code: "GVNULL01",
          status: "received",
          received_amount: 100_000,
          campaign: null,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-recv-suspended",
          reference_code: "GVSUSP01",
          status: "received",
          received_amount: 150_000,
          campaign: { slug: campaign.slug, title: campaign.title, status: "suspended" },
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-awaiting",
          reference_code: "GVAWAIT1",
          status: "awaiting_transfer",
          received_amount: 0,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "d-expired",
          reference_code: "GVEXPIR1",
          status: "expired",
          received_amount: 0,
          plan_id: null,
          plan_period: null,
        }),
      ]
    )

    const { doc } = await render()
    const items = [...doc.querySelectorAll("ul.card > li")]
    expect(items).toHaveLength(5)

    // 1. Confirmed donation on public campaign: BOTH thank-you card AND secondary "Xem biên nhận"
    expect(items[0].textContent).toContain("Thẻ “Tôi đã chung tay”")
    const publicReceipt = items[0].querySelector('a[href="/donations/GVRECV01"]')
    expect(publicReceipt?.textContent).toBe("Xem biên nhận")
    expect(publicReceipt?.className).toContain("btn-secondary")

    // 2. Confirmed donation with null campaign (thankYouCard is null): STILL renders "Xem biên nhận"
    expect(items[1].textContent).not.toContain("Thẻ “Tôi đã chung tay”")
    const nullReceipt = items[1].querySelector('a[href="/donations/GVNULL01"]')
    expect(nullReceipt?.textContent).toBe("Xem biên nhận")
    expect(nullReceipt?.className).toContain("btn-secondary")

    // 3. Confirmed donation on suspended campaign (thankYouCard is null): STILL renders "Xem biên nhận"
    expect(items[2].textContent).not.toContain("Thẻ “Tôi đã chung tay”")
    const suspendedReceipt = items[2].querySelector('a[href="/donations/GVSUSP01"]')
    expect(suspendedReceipt?.textContent).toBe("Xem biên nhận")
    expect(suspendedReceipt?.className).toContain("btn-secondary")

    // 4. Awaiting transfer: keeps "Xem cách chuyển khoản"
    expect(items[3].querySelector('a[href="/donations/GVAWAIT1"]')?.textContent).toBe("Xem cách chuyển khoản")

    // 5. Expired: keeps "Xem trạng thái"
    expect(items[4].querySelector('a[href="/donations/GVEXPIR1"]')?.textContent).toBe("Xem trạng thái")
  })

  it("renders quick-filter chip bar with aria-current, min-h-11, semantic tokens only, and complementary filter preservation", async () => {
    serve(
      [],
      [
        donation({
          id: "d-1",
          reference_code: "GVCHIP01",
          status: "received",
          received_amount: 200_000,
          plan_id: null,
          plan_period: null,
        }),
      ]
    )

    // Default (no active filters): "Tất cả" is active
    const { doc: defaultDoc } = await render()
    const nav = defaultDoc.querySelector('nav[aria-label="Lọc nhanh lịch sử ủng hộ"]')
    expect(nav).not.toBeNull()
    expect(nav?.className).toContain("print:hidden")

    const chips = [...nav!.querySelectorAll("a")]
    expect(chips.map((a) => a.textContent)).toEqual(["Tất cả", "Đã xác nhận", "Đang chờ xử lý", "Năm 2026"])
    expect(chips.map((a) => a.getAttribute("href"))).toEqual([
      "/quan-ly/dong-gop",
      "/quan-ly/dong-gop?status=matched",
      "/quan-ly/dong-gop?status=pending",
      "/quan-ly/dong-gop?year=2026",
    ])
    expect(chips[0].getAttribute("aria-current")).toBe("page")
    expect(chips[1].getAttribute("aria-current")).toBeNull()
    expect(chips[2].getAttribute("aria-current")).toBeNull()
    expect(chips[3].getAttribute("aria-current")).toBeNull()

    for (const chip of chips) {
      expect(chip.className).toContain("min-h-11")
      expect(chip.className).not.toContain("rounded-full")
      expect(chip.className).not.toMatch(/\b(bg|text|border)-(gray|slate|zinc|neutral|green|emerald|red|blue|amber)-/)
    }

    // Active complementary filters (type=give&status=matched&year=2026):
    // - "Đã xác nhận" and "Năm 2026" both show aria-current="page" and toggle off cleanly while preserving other params
    // - "Đang chờ xử lý" switches status=pending while preserving type=give&year=2026
    // - "Tất cả" resets to /quan-ly/dong-gop
    const { doc: filteredDoc } = await render({ type: "give", status: "matched", year: "2026" })
    const filteredNav = filteredDoc.querySelector('nav[aria-label="Lọc nhanh lịch sử ủng hộ"]')!
    const filteredChips = [...filteredNav.querySelectorAll("a")]
    expect(filteredChips.map((a) => a.getAttribute("href"))).toEqual([
      "/quan-ly/dong-gop",
      "/quan-ly/dong-gop?type=give&year=2026",
      "/quan-ly/dong-gop?type=give&status=pending&year=2026",
      "/quan-ly/dong-gop?type=give&status=matched",
    ])
    expect(filteredChips[0].getAttribute("aria-current")).toBeNull()
    expect(filteredChips[1].getAttribute("aria-current")).toBe("page")
    expect(filteredChips[2].getAttribute("aria-current")).toBeNull()
    expect(filteredChips[3].getAttribute("aria-current")).toBe("page")
  })
})

describe("MyContributionsPage v91D — 1-tap CopyButton, CurrentMonth receipt link & A4 print styling (DOS/Give#1263)", () => {
  it("renders a screen-only 1-tap CopyButton next to every GV code in MyContributionItems for donations and pledges, skipping blank codes", async () => {
    serve(
      [],
      [
        donation({
          id: "d-recv",
          reference_code: "GVRECV91",
          status: "received",
          received_amount: 250_000,
          plan_id: null,
          plan_period: null,
        }),
        donation({
          id: "p-paid",
          kind: "pledge",
          reference_code: "GVPLED91",
          status: "paid",
          intended_amount: 500_000,
          received_amount: 500_000,
          plan_id: null,
          plan_period: null,
          campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
        }),
        donation({
          id: "d-blank",
          reference_code: "   ",
          status: "awaiting_transfer",
          intended_amount: 100_000,
          received_amount: 0,
          plan_id: null,
          plan_period: null,
        }),
      ]
    )
    const baseService = state.service
    state.service = (call) => {
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return baseService(call)
    }

    const { doc } = await render()
    const items = [...doc.querySelectorAll("ul.card > li[data-contribution-item]")]
    expect(items).toHaveLength(3)

    // Donation row CopyButton: screen-only, min-h-11, distinct Vietnamese accessible name
    const donationCopy = items[0].querySelector('button[type="button"]')
    expect(donationCopy).not.toBeNull()
    expect(donationCopy?.className).toContain("print:hidden")
    expect(donationCopy?.className).toContain("min-h-11")
    expect(donationCopy?.textContent).toContain("Sao chép")
    expect(donationCopy?.textContent).toContain("mã ủng hộ GVRECV91")

    // Pledge row CopyButton: screen-only, min-h-11, distinct pledge accessible name
    const pledgeCopy = items[1].querySelector('button[type="button"]')
    expect(pledgeCopy).not.toBeNull()
    expect(pledgeCopy?.className).toContain("print:hidden")
    expect(pledgeCopy?.className).toContain("min-h-11")
    expect(pledgeCopy?.textContent).toContain("mã cam kết GVPLED91")

    // Blank/whitespace code renders no CopyButton
    expect(items[2].querySelector('button[type="button"]')).toBeNull()

    // Print utility classes on list & rows use semantic DESIGN.md tokens only (no raw Tailwind palette classes)
    const listEl = doc.querySelector("ul.card")
    expect(listEl?.className).toContain("print:bg-bg")
    expect(listEl?.className).toContain("print:text-fg")
    expect(listEl?.className).not.toMatch(
      /\b(bg|text|border)-(white|black|gray|slate|zinc|neutral|green|emerald|red|blue|amber)-?/
    )
    for (const item of items) {
      expect(item.className).toContain("print:break-inside-avoid")
      expect(item.className).toContain("print:bg-bg")
      expect(item.className).toContain("print:text-fg")
      expect(item.className).not.toMatch(
        /\b(bg|text|border)-(white|black|gray|slate|zinc|neutral|green|emerald|red|blue|amber)-?/
      )
    }
  })

  it("renders a screen-only CopyButton in CurrentMonth when awaiting transfer and omits it when received or non-payable", async () => {
    serve([plan()], [donation({ reference_code: "GVPLAN91", status: "awaiting_transfer" })])
    const { doc: payableDoc } = await render()
    const payableSection = planSection(payableDoc)!
    const copyBtn = [...payableSection.querySelectorAll('button[type="button"]')].find((b) =>
      b.textContent?.includes("mã ủng hộ GVPLAN91")
    )
    expect(copyBtn).toBeDefined()
    expect(copyBtn?.className).toContain("print:hidden")
    expect(copyBtn?.className).toContain("min-h-11")

    // Received state: shows "Xem biên nhận", no CopyButton in CurrentMonth
    serve([plan()], [donation({ reference_code: "GVPLAN92", status: "received", received_amount: 200_000 })])
    const { doc: receivedDoc } = await render()
    const receivedSection = planSection(receivedDoc)!
    expect(
      [...receivedSection.querySelectorAll('button[type="button"]')].some((b) =>
        b.textContent?.includes("mã ủng hộ GVPLAN92")
      )
    ).toBe(false)
    const receiptLink = receivedSection.querySelector('a[href="/donations/GVPLAN92"]')
    expect(receiptLink?.textContent).toBe("Xem biên nhận")
    expect(receiptLink?.getAttribute("aria-label")).toBe("Xem biên nhận mã ủng hộ GVPLAN92")

    // Suspended / non-payable state: no CopyButton in CurrentMonth
    serve([plan({ campaign: { ...campaign, status: "suspended" } })], [donation({ reference_code: "GVPLAN93" })])
    const { doc: suspendedDoc } = await render()
    const suspendedSection = planSection(suspendedDoc)!
    expect(
      [...suspendedSection.querySelectorAll('button[type="button"]')].some((b) =>
        b.textContent?.includes("mã ủng hộ GVPLAN93")
      )
    ).toBe(false)
  })

  it("renders route-scoped A4 @page print CSS, break protection, and print-only footer pointing to /quan-ly/dong-gop/bao-cao across populated and empty states", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"
    try {
      serve(
        [],
        [
          donation({
            id: "d-print",
            reference_code: "GVPRNT91",
            status: "received",
            received_amount: 300_000,
            plan_id: null,
            plan_period: null,
          }),
        ]
      )

      const { doc } = await render({ year: "2025" })

      const root = doc.querySelector("[data-my-contributions-root]")
      expect(root).not.toBeNull()
      expect(root?.className).toContain("print:bg-bg")
      expect(root?.className).toContain("print:text-fg")

      const styleEl = doc.querySelector("style[data-my-contributions-print-style]")
      expect(styleEl).not.toBeNull()
      const css = styleEl?.textContent ?? ""
      expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(css).toContain("[data-my-contributions-root]")
      expect(css).toContain(
        ".container-page:has([data-my-contributions-root]) > div:not(:has([data-my-contributions-root]))"
      )
      expect(css).toContain("break-inside: avoid;")
      expect(css).toContain("break-after: avoid;")
      expect(css).toContain("[data-contributions-print-header]")
      expect(css).toContain("[data-contributions-print-footer]")
      expect(css).toContain("[data-contribution-item]")

      const printHeader = doc.querySelector("[data-contributions-print-header]")
      expect(printHeader).not.toBeNull()
      expect(printHeader?.className).toContain("print-only")
      expect(printHeader?.className).toContain("print:break-inside-avoid")
      expect(printHeader?.className).toContain("print:bg-bg")
      expect(printHeader?.className).toContain("print:text-fg")

      const printFooter = doc.querySelector("[data-contributions-print-footer]")
      expect(printFooter).not.toBeNull()
      expect(printFooter?.className).toContain("print-only")
      expect(printFooter?.className).toContain("hidden")
      expect(printFooter?.className).toContain("print:block")
      expect(printFooter?.className).toContain("print:break-inside-avoid")
      expect(printFooter?.textContent).toContain("QR")
      expect(printFooter?.textContent).toContain("Hồ sơ năm 2025")
      expect(printFooter?.textContent).toContain("https://give.vn/quan-ly/dong-gop/bao-cao?year=2025")
      expect(printFooter?.textContent).toContain("không phải hóa đơn thuế")

      // Empty state also preserves the route-scoped A4 print CSS and print-only footer
      serve([], [])
      const { doc: emptyDoc } = await render()
      expect(emptyDoc.querySelector("style[data-my-contributions-print-style]")?.textContent).toContain(
        "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
      )
      const emptyFooter = emptyDoc.querySelector("[data-contributions-print-footer]")
      expect(emptyFooter).not.toBeNull()
      expect(emptyFooter?.textContent).toContain("https://give.vn/quan-ly/dong-gop/bao-cao?year=2026")
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("trims and URL-encodes reference codes on receipt and /quan-ly/ung-ho links while skipping blank codes (DOS/Give#1271)", async () => {
    const PLEDGE_SPECIAL = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const PLEDGE_BLANK = "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const CAMP_SURVEY = "33333333-cccc-4ccc-8ccc-cccccccccccc"

    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [] }
      if (call.target === "contributions") {
        return {
          data: [
            donation({
              id: "d-special",
              reference_code: "  GV/92 #1  ",
              status: "received",
              received_amount: 150_000,
              plan_id: null,
              plan_period: null,
            }),
            donation({
              id: "d-blank-link",
              reference_code: "   ",
              status: "received",
              received_amount: 100_000,
              plan_id: null,
              plan_period: null,
            }),
            donation({
              id: PLEDGE_SPECIAL,
              kind: "pledge",
              campaign_id: CAMP_SURVEY,
              reference_code: "  GV/PL #2  ",
              status: "paid",
              intended_amount: 400_000,
              received_amount: 400_000,
              fulfillment_status: "pending",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
            }),
            donation({
              id: PLEDGE_BLANK,
              kind: "pledge",
              campaign_id: CAMP_SURVEY,
              reference_code: "   ",
              status: "paid",
              intended_amount: 300_000,
              received_amount: 300_000,
              fulfillment_status: "pending",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
            }),
          ],
        }
      }
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: "survey-v92a",
              campaign_id: CAMP_SURVEY,
              title: "Khảo sát giao quà",
              intro: null,
              questions: [{ id: "color", label: "Màu", type: "text", required: true }],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "pledge_survey_responses") return { data: [] }
      return undefined
    }
    state.service = (call) => {
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return undefined
    }

    const { doc } = await render()
    const items = [...doc.querySelectorAll("ul.card > li[data-contribution-item]")]
    expect(items).toHaveLength(4)

    // 1. Trimmed + encoded donation receipt link
    expect(items[0].querySelector('a[href="/donations/GV%2F92%20%231"]')?.textContent).toBe("Xem biên nhận")

    // 2. Blank donation code omits receipt link completely
    expect(items[1].querySelector('a[href^="/donations/"]')).toBeNull()

    // 3. Trimmed + encoded pledge survey & pledge detail links (both banner and row)
    const surveyLinks = [...doc.querySelectorAll('a[href="/quan-ly/ung-ho/GV%2FPL%20%232#khao-sat"]')]
    expect(surveyLinks).toHaveLength(2)
    expect(items[2].querySelector('a[href="/quan-ly/ung-ho/GV%2FPL%20%232"]')?.textContent).toBe("Xem cam kết")

    // 4. Blank pledge code omits both survey & pledge detail links in row and banner
    expect(items[3].querySelector('a[href^="/quan-ly/ung-ho/"]')).toBeNull()
    expect(doc.querySelector('a[href^="/quan-ly/ung-ho/%20"]')).toBeNull()
    expect(doc.querySelector('a[href="/quan-ly/ung-ho/#khao-sat"]')).toBeNull()
  })

  it("wraps donation status and survey badges inside min-w-0 flex rows (DOS/Give#1359)", async () => {
    const CAMP_SURVEY = "33333333-cccc-4ccc-8ccc-cccccccccccc"
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [] }
      if (call.target === "contributions") {
        return {
          data: [
            donation({
              id: "d-wrap-1",
              reference_code: "GVWRAP01",
              status: "received",
              received_amount: 150_000,
              plan_id: null,
              plan_period: null,
            }),
            donation({
              id: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              kind: "pledge",
              campaign_id: CAMP_SURVEY,
              reference_code: "GVWRAP02",
              status: "paid",
              intended_amount: 400_000,
              received_amount: 400_000,
              fulfillment_status: "pending",
              plan_id: null,
              plan_period: null,
              campaign: { slug: "den-go", title: "Đèn gỗ thủ công", status: "succeeded" },
            }),
          ],
        }
      }
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: "survey-wrap",
              campaign_id: CAMP_SURVEY,
              title: "Khảo sát giao quà",
              intro: null,
              questions: [{ id: "color", label: "Màu", type: "text", required: true }],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "pledge_survey_responses") return { data: [] }
      return undefined
    }
    state.service = (call) => (call.target === "rpc:pledge_balances" ? { data: [] } : undefined)

    const { doc } = await render()
    for (const label of ["Đã nhận", "Cần trả lời khảo sát"]) {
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
  })
})
