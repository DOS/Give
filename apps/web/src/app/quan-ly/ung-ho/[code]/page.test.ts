// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const BACKER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const PLEDGE = "55555555-5555-4555-8555-555555555555"
const SURVEY_ID = "77777777-7777-4777-8777-777777777777"
const CODE = "GVBK2345"

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  })
)
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)
const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  anonHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  calls: [] as Call[],
  anonCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => `/quan-ly/ung-ho/${CODE}`,
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: BACKER, email: "b@example.vn", name: "Backer" }, accessToken: "bjwt" })),
  requireSession: vi.fn(async () => ({
    user: { id: BACKER, email: "b@example.vn", name: "Backer" },
    accessToken: "bjwt",
  })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) =>
    token
      ? fakeDb((call) => state.handler(call), state.calls)
      : fakeDb((call) => state.anonHandler(call), state.anonCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { default: PledgePaymentPage } = await import("./page")

function makePledge(overrides: Record<string, unknown> = {}) {
  return {
    id: PLEDGE,
    campaign_id: CAMPAIGN,
    kind: "pledge",
    intended_amount: 350_000,
    received_amount: 350_000,
    reference_code: CODE,
    status: "paid",
    reward_tier_id: "33333333-3333-4333-8333-333333333333",
    shipping_address: { recipient: "Minh", phone: "0901234567", address: "12 Lê Lợi" },
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    message: null,
    payment_due_at: null,
    refund_due_at: null,
    fulfillment_status: "pending",
    fulfillment_note: null,
    fulfillment_updated_at: null,
    created_at: "2026-11-10T00:00:00Z",
    ...overrides,
  }
}

function makeCampaign(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN,
    slug: "den-go",
    title: "Đèn gỗ thủ công",
    type: "back",
    status: "succeeded",
    starts_at: "2026-10-01T00:00:00Z",
    ends_at: "2026-11-01T00:00:00Z",
    payments_stopped_at: null,
    payments_stopped_note: null,
    ...overrides,
  }
}

function makeSurvey(overrides: Record<string, unknown> = {}) {
  return {
    id: SURVEY_ID,
    campaign_id: CAMPAIGN,
    title: "Khảo sát kích cỡ áo",
    intro: "Giúp dự án chuẩn bị đúng phần quà của bạn.",
    questions: [
      { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
      { id: "note", label: "Tên khắc trên đèn", type: "text", required: false, placeholder: "Ví dụ: Minh" },
    ],
    published_at: "2026-11-12T00:00:00Z",
    closed_at: null,
    created_at: "2026-11-11T00:00:00Z",
    updated_at: "2026-11-12T00:00:00Z",
    ...overrides,
  }
}

async function renderPage(code = CODE) {
  const el = await PledgePaymentPage({ params: Promise.resolve({ code }) })
  return renderToStaticMarkup(el).replace(/\u00a0/g, " ")
}

beforeEach(() => {
  notFoundMock.mockClear()
  redirectMock.mockClear()
  state.calls.length = 0
  state.anonCalls.length = 0
  state.serviceCalls.length = 0
  state.handler = () => undefined
  state.anonHandler = () => undefined
  state.serviceHandler = (call) => {
    if (call.target === "campaigns") return { data: makeCampaign() }
    if (call.target === "rpc:pledge_balances") return { data: [] }
    return undefined
  }
})

describe("PledgePaymentPage survey section (DOS/Give#339)", () => {
  it("shows pending-survey banner and interactive form for a paid, unshipped pledge with an open survey", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: "2027-03-01" } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") return { data: null }
      return undefined
    }

    const html = await renderPage()
    expect(html).toContain("Người tạo dự án cần thông tin nhận quà từ bạn.")
    expect(html).toContain('href="#khao-sat"')
    expect(html).toContain('id="khao-sat"')
    expect(html).toContain("Khảo sát nhận quà")
    expect(html).toContain("Khảo sát kích cỡ áo")
    expect(html).toContain('name="answer_size"')
    expect(html).toContain('name="answer_note"')
    expect(html).toContain("Gửi câu trả lời khảo sát")

    // Verify explicit column select on pledge_survey_responses never selects user_id or `*`.
    const respCall = state.calls.find((c) => c.target === "pledge_survey_responses")
    const sel = String(op(respCall, "select")?.[0] ?? "")
    expect(sel).not.toContain("*")
    expect(sel).not.toContain("user_id")
    // Survey reads must never touch dbService().
    expect(
      state.serviceCalls.some((c) => c.target === "campaign_surveys" || c.target === "pledge_survey_responses")
    ).toBe(false)
  })

  it("hides pending banner and pre-fills interactive form when backer already responded and survey is still open", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") {
        return {
          data: {
            id: "resp-1",
            survey_id: SURVEY_ID,
            campaign_id: CAMPAIGN,
            contribution_id: PLEDGE,
            answers: { size: "L", note: "Minh" },
            submitted_at: "2026-11-13T00:00:00Z",
            updated_at: "2026-11-13T00:00:00Z",
          },
        }
      }
      return undefined
    }

    const html = await renderPage()
    expect(html).not.toContain("Người tạo dự án cần thông tin nhận quà từ bạn.")
    expect(html).toContain("Đã trả lời")
    expect(html).toContain("Cập nhật câu trả lời")
    expect(html).toContain('value="Minh"')
  })

  it("renders read-only summary and lock explanation when fulfillment is shipped or survey is closed", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ fulfillment_status: "shipped" }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") {
        return {
          data: {
            id: "resp-1",
            survey_id: SURVEY_ID,
            campaign_id: CAMPAIGN,
            contribution_id: PLEDGE,
            answers: { size: "M", note: "Minh" },
            submitted_at: "2026-11-13T00:00:00Z",
            updated_at: "2026-11-13T00:00:00Z",
          },
        }
      }
      return undefined
    }

    const shippedHtml = await renderPage()
    expect(shippedHtml).toContain(
      "Quà của cam kết này đã được gửi đi hoặc đã giao nên câu trả lời khảo sát đã được khóa."
    )
    expect(shippedHtml).not.toContain('name="answer_size"')
    expect(shippedHtml).toContain("Kích cỡ áo")
    expect(shippedHtml).toContain(">M<")

    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ fulfillment_status: "pending" }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey({ closed_at: "2026-11-18T00:00:00Z" }) }
      if (call.target === "pledge_survey_responses") return { data: null }
      return undefined
    }
    const closedHtml = await renderPage()
    expect(closedHtml).toContain("Người tạo dự án đã đóng khảo sát nhận phản hồi")
    expect(closedHtml).toContain("Bạn chưa gửi câu trả lời trước khi khảo sát kết thúc.")
    expect(closedHtml).not.toContain('name="answer_size"')
  })

  it("does not query campaign_surveys for unpaid pledges", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ status: "pledged" }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }

    const html = await renderPage()
    expect(state.calls.some((c) => c.target === "campaign_surveys")).toBe(false)
    expect(html).not.toContain("Khảo sát nhận quà")
  })

  it("shows a reload warning and hides the empty form when getPledgeSurveyResponse fails (avoids overwriting saved answers)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }

    const html = await renderPage()
    expect(html).not.toContain("Người tạo dự án cần thông tin nhận quà từ bạn.")
    expect(html).not.toContain('name="answer_size"')
    expect(html).toContain("Give tạm thời chưa tải được câu trả lời khảo sát trước đó của bạn.")
    expect(errorSpy).toHaveBeenCalledWith("pledge page: survey response lookup failed", "57014")
    errorSpy.mockRestore()
  })
})

describe("PledgePaymentPage printable verified receipt & thank-you card (DOS/Give#406)", () => {
  function extractReceiptArticleHtml(html: string): string {
    const match = /<article[^>]*data-verified-receipt=""[^>]*>[\s\S]*?<\/article>/.exec(html)
    return match ? match[0] : ""
  }

  it("unlocks verified receipt and thank-you card for a paid pledge, uses anon public_organizer, and keeps shipping/bank PII off the receipt and print view", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: makePledge({
            shipping_address: {
              recipient: "Trần Bảo Mật",
              phone: "0988777666",
              address: "99 Đường Riêng Tư, Quận 1, TP.HCM",
            },
            fulfillment_note: "Ghi chú riêng 0988777666",
          }),
        }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: "2027-03-01" } }
      return undefined
    }
    state.anonHandler = (call) =>
      call.target === "rpc:public_organizer"
        ? { data: [{ display_name: "Xưởng Đèn Gỗ", kind: "organization", verification_status: "verified" }] }
        : undefined
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "paid",
              received_amount: 350_000,
              refunded_amount: 0,
              amount_due: 0,
              refund_owed_amount: 0,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderPage()
    expect(html).toContain("Tải thẻ “Tôi đã đồng hành”")
    expect(html).toContain("Biên nhận đối soát minh bạch")
    expect(html).toContain("In / Lưu biên nhận PDF")
    expect(html).toContain("Xưởng Đèn Gỗ")
    expect(html).toContain("Đã xác minh")
    expect(html).toContain("/chien-dich/den-go/sao-ke")
    expect(html).toContain("không phải hóa đơn tài chính")
    expect(html).toContain("khấu trừ thuế")

    // Zero shipping PII or fulfillment notes inside the printed receipt card.
    const receiptHtml = extractReceiptArticleHtml(html)
    expect(receiptHtml).not.toBe("")
    for (const pii of ["Trần Bảo Mật", "0988777666", "99 Đường Riêng Tư", "Ghi chú riêng"]) {
      expect(receiptHtml).not.toContain(pii)
    }

    // Print chrome & shipping-containing pledge details section are hidden on print when receipt is active.
    expect(html).toContain('<header class="min-w-0 print:hidden">')
    expect(html).toContain("print:static print:hidden")
    expect(html).toContain('<section aria-labelledby="pledge-details" class="print:hidden">')

    // Public organizer lookup runs strictly through anonymous dbAs(), never user token or dbService().
    expect(state.anonCalls.some((c) => c.target === "rpc:public_organizer")).toBe(true)
    expect(state.calls.some((c) => c.target === "rpc:public_organizer")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:public_organizer" || c.target === "organizers")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:pledge_payment")).toBe(false)
  })

  it("honestly discloses pledged, verified received, refunded, refund-owed, and net contribution when overpaid", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: makePledge({ intended_amount: 350_000, received_amount: 500_000 }) }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "paid",
              received_amount: 500_000,
              refunded_amount: 100_000,
              amount_due: 0,
              refund_owed_amount: 50_000,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderPage()
    const receiptHtml = extractReceiptArticleHtml(html)
    expect(receiptHtml).toContain("350.000")
    expect(receiptHtml).toContain("500.000")
    expect(receiptHtml).toContain("Đã hoàn lại")
    expect(receiptHtml).toContain("100.000")
    expect(receiptHtml).toContain("Còn phải hoàn lại")
    expect(receiptHtml).toContain("50.000")
    expect(receiptHtml).toContain("Đóng góp ròng sau hoàn tiền")
    expect(html).toContain("Tải thẻ “Tôi đã đồng hành”")
  })

  it("shows unavailable-balance notice when overpaid and pledge_balances fails, suppresses thank-you card when net is 0, and fails closed on balance status drift", async () => {
    // 1. Overpaid with empty/unavailable balance
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: makePledge({ intended_amount: 350_000, received_amount: 500_000 }) }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return undefined
    }
    const unavailableHtml = await renderPage()
    const unavailableReceipt = extractReceiptArticleHtml(unavailableHtml)
    expect(unavailableReceipt).toContain("thông tin hoàn phần thừa hiện chưa tải được")
    expect(unavailableReceipt).not.toContain("Đã hoàn lại")
    expect(unavailableReceipt).not.toContain("Đóng góp ròng sau hoàn tiền")

    // 2. Paid pledge whose balance shows full refund (net === 0) suppresses ThankYouCardButton
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: makePledge({ intended_amount: 350_000, received_amount: 350_000 }) }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "paid",
              received_amount: 350_000,
              refunded_amount: 350_000,
              amount_due: 0,
              refund_owed_amount: 0,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }
    const zeroNetHtml = await renderPage()
    expect(zeroNetHtml).not.toContain("Tải thẻ “Tôi đã đồng hành”")

    // 3. Stale paid pledge whose newer balance snapshot transitioned to refund_due fails closed
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "refund_due",
              received_amount: 350_000,
              refunded_amount: 0,
              amount_due: 0,
              refund_owed_amount: 350_000,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }
    const driftedHtml = await renderPage()
    expect(driftedHtml).not.toContain("Biên nhận đối soát minh bạch")
    expect(driftedHtml).not.toContain("Tải thẻ “Tôi đã đồng hành”")
  })

  it("keeps survey responses and backer messages off the printed receipt and hides the survey section on print", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: makePledge({ message: "Lời nhắn riêng tư không in lên biên nhận" }) }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") {
        return {
          data: {
            id: "resp-1",
            survey_id: SURVEY_ID,
            campaign_id: CAMPAIGN,
            contribution_id: PLEDGE,
            answers: { size: "L", note: "Khắc tên bí mật 0999" },
            submitted_at: "2026-11-13T00:00:00Z",
            updated_at: "2026-11-13T00:00:00Z",
          },
        }
      }
      return undefined
    }

    const html = await renderPage()
    const receiptHtml = extractReceiptArticleHtml(html)
    expect(receiptHtml).not.toBe("")
    expect(receiptHtml).not.toContain("Lời nhắn riêng tư")
    expect(receiptHtml).not.toContain("Khắc tên bí mật 0999")
    expect(receiptHtml).not.toContain("Khảo sát kích cỡ áo")
    expect(html).toContain('<div class="print:hidden"><section id="khao-sat"')
  })

  it("fails closed on is_anonymous (true or omitted) and never leaks public_name or account name on the receipt", async () => {
    for (const overrides of [
      { is_anonymous: true, public_name: "Secret Public Name" },
      { is_anonymous: undefined, public_name: "Omitted Flag Name" },
    ]) {
      state.handler = (call) => {
        if (call.target === "contributions") return { data: makePledge(overrides) }
        if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
        return undefined
      }

      const html = await renderPage()
      const receiptHtml = extractReceiptArticleHtml(html)
      expect(receiptHtml).toContain("Ẩn danh")
      expect(receiptHtml).not.toContain("Secret Public Name")
      expect(receiptHtml).not.toContain("Omitted Flag Name")
      expect(receiptHtml).not.toContain("Backer")
    }
  })

  it("never unlocks receipt or thank-you card for non-paid statuses or zero received_amount, and keeps non-paid pages cleanly printable", async () => {
    for (const overrides of [
      { status: "pledged", received_amount: 0 },
      { status: "payment_due", received_amount: 0, payment_due_at: "2099-01-01T00:00:00Z" },
      { status: "partially_paid", received_amount: 100_000, payment_due_at: "2099-01-01T00:00:00Z" },
      { status: "refund_due", received_amount: 100_000, refund_due_at: "2099-01-01T00:00:00Z" },
      { status: "refunded", received_amount: 100_000 },
      { status: "lapsed", received_amount: 0 },
      { status: "cancelled", received_amount: 0 },
      { status: "paid", received_amount: 0 },
    ]) {
      state.anonCalls.length = 0
      state.handler = (call) => {
        if (call.target === "contributions") return { data: makePledge(overrides) }
        if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
        return undefined
      }

      const html = await renderPage()
      expect(html).not.toContain("Biên nhận đối soát minh bạch")
      expect(html).not.toContain("In / Lưu biên nhận PDF")
      expect(html).not.toContain('data-verified-receipt=""')
      expect(html).not.toContain("Tải thẻ “Tôi đã đồng hành”")
      // Non-paid pledges remain cleanly printable without hiding their header/details.
      expect(html).toContain('<header class="min-w-0">')
      expect(html).toContain('<section aria-labelledby="pledge-details">')
      expect(state.anonCalls.some((c) => c.target === "rpc:public_organizer")).toBe(false)
    }
  })

  it("withholds statement link, organizer lookup, and thank-you card when campaign is non-public or has an invalid slug", async () => {
    for (const campaignOverrides of [
      { status: "suspended", slug: "den-go" },
      { status: "cancelled", slug: "den-go" },
      { status: "succeeded", slug: "../evil" },
    ]) {
      state.anonCalls.length = 0
      state.handler = (call) => {
        if (call.target === "contributions") return { data: makePledge() }
        if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
        return undefined
      }
      state.serviceHandler = (call) => {
        if (call.target === "campaigns") return { data: makeCampaign(campaignOverrides) }
        if (call.target === "rpc:pledge_balances") return { data: [] }
        return undefined
      }

      const html = await renderPage()
      expect(html).toContain("Biên nhận đối soát minh bạch")
      expect(html).toContain("Sao kê công khai hiện không khả dụng")
      expect(html).not.toContain("/sao-ke")
      expect(html).not.toContain("Tải thẻ “Tôi đã đồng hành”")
      expect(html).not.toContain(`href="/chien-dich/${campaignOverrides.slug}"`)
      expect(state.anonCalls.some((c) => c.target === "rpc:public_organizer")).toBe(false)
    }
  })

  it("routes backer payment_due VietQR and transfer details to the active Tingee VA receiving number with InfoTip (DOS/Give#863)", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: makePledge({
            status: "payment_due",
            received_amount: 0,
            payment_due_at: "2099-12-31T00:00:00Z",
          }),
        }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_payment") {
        return {
          data: {
            reference_code: CODE,
            status: "payment_due",
            intended_amount: 350_000,
            received_amount: 0,
            amount_due: 350_000,
            payment_due_at: "2099-12-31T00:00:00Z",
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0011012345678",
            account_name: "XUONG DEN GO",
            tingee_va_account_number: "VQR963388002",
            tingee_link_mode: "va",
          },
        }
      }
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return undefined
    }

    const html = await renderPage()
    expect(html).toContain("VQR963388002")
    expect(html).not.toContain("0011012345678")
    expect(html).toContain("Giải thích số tài khoản nhận xác nhận tự động")
    expect(html).toContain("XUONG DEN GO")
    expect(html).toContain("Give không giữ tiền")
    expect(html).not.toMatch(/\bVA\b/)
  })
})

describe("PledgePaymentPage live status & realtime <60s vs statement copy (DOS/Give#894)", () => {
  const prevClientId = process.env.TINGEE_CLIENT_ID
  const prevSecret = process.env.TINGEE_SECRET_TOKEN

  function setupPaymentDueMocks(options: {
    hasActiveTingeeLink: boolean
    paymentsStoppedAt?: string | null
    amountDue?: number
    receivedAmount?: number
    paymentDueAt?: string
  }) {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: makePledge({
            status: "payment_due",
            received_amount: options.receivedAmount ?? 0,
            payment_due_at: options.paymentDueAt ?? "2099-12-31T00:00:00Z",
          }),
        }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: makeCampaign({ payments_stopped_at: options.paymentsStoppedAt ?? null }) }
      }
      if (call.target === "rpc:pledge_payment") {
        const dueAt = options.paymentDueAt ?? "2099-12-31T00:00:00Z"
        if (Date.parse(dueAt) <= Date.now()) return { data: null }
        return {
          data: {
            reference_code: CODE,
            status: "payment_due",
            intended_amount: 350_000,
            received_amount: options.receivedAmount ?? 0,
            amount_due: options.amountDue ?? 350_000,
            payment_due_at: dueAt,
            channel: "statement_import",
            bank_bin: "970416",
            account_number: "0011012345678",
            account_name: "XUONG DEN GO",
            tingee_va_account_number: null,
            tingee_link_mode: options.hasActiveTingeeLink ? "real_account" : null,
          },
        }
      }
      if (call.target === "rpc:pledge_balances") return { data: [] }
      if (call.target === "account_bindings") {
        return {
          data: options.hasActiveTingeeLink ? [{ campaign_id: CAMPAIGN, receiving_account_id: "acct-realtime-1" }] : [],
        }
      }
      if (call.target === "tingee_links") {
        return {
          data: options.hasActiveTingeeLink ? [{ receiving_account_id: "acct-realtime-1", bank_bin: "970416" }] : [],
        }
      }
      return undefined
    }
  }

  it("renders PledgeLiveStatus, RealtimeReconcileBadge, and truthful <60s copy when campaign has an active Tingee link", async () => {
    process.env.TINGEE_CLIENT_ID = "test-client-id"
    process.env.TINGEE_SECRET_TOKEN = "test-secret-token"
    try {
      setupPaymentDueMocks({ hasActiveTingeeLink: true })
      const html = await renderPage()
      expect(html).toContain('data-pledge-live-status="true"')
      expect(html).toContain('data-realtime-reconcile-badge="true"')
      expect(html).toContain("Đối soát tự động &lt;60 giây")
      expect(html).toContain("dưới 60 giây")
      expect(html).toContain("trong vòng 60 giây")
      expect(html).toContain("Quy định hạn thanh toán và hoàn tiền cam kết")
      expect(html).not.toContain("có thể sau vài ngày")
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })

  it("retains honest statement-reconciliation copy without RealtimeReconcileBadge when campaign is not Tingee-linked", async () => {
    delete process.env.TINGEE_CLIENT_ID
    delete process.env.TINGEE_SECRET_TOKEN
    try {
      setupPaymentDueMocks({ hasActiveTingeeLink: false })
      const html = await renderPage()
      expect(html).toContain('data-pledge-live-status="true"')
      expect(html).not.toContain("data-realtime-reconcile-badge")
      expect(html).toContain("đối soát qua sao kê")
      expect(html).toContain("đối soát sao kê")
      expect(html).toContain("Quy định hạn thanh toán và hoàn tiền cam kết")
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })

  it("omits PledgeLiveStatus and skips realtime lookup when payment requests are stopped by moderation", async () => {
    process.env.TINGEE_CLIENT_ID = "test-client-id"
    process.env.TINGEE_SECRET_TOKEN = "test-secret-token"
    try {
      setupPaymentDueMocks({ hasActiveTingeeLink: true, paymentsStoppedAt: "2026-12-18T00:00:00Z" })
      const html = await renderPage()
      expect(html).not.toContain("data-pledge-live-status")
      expect(html).toContain("tạm dừng yêu cầu thanh toán")
      expect(state.serviceCalls.some((c) => c.target === "tingee_links")).toBe(false)
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })

  it("does not mount PledgeLiveStatus or promise <60s updates in nothing_due state (no transfer expected)", async () => {
    process.env.TINGEE_CLIENT_ID = "test-client-id"
    process.env.TINGEE_SECRET_TOKEN = "test-secret-token"
    try {
      setupPaymentDueMocks({ hasActiveTingeeLink: true, amountDue: 0, receivedAmount: 350_000 })
      const html = await renderPage()
      expect(html).not.toContain("data-pledge-live-status")
      expect(html).not.toContain("data-realtime-reconcile-badge")
      expect(html).not.toContain("60 giây")
      expect(html).toContain("không còn thiếu tiền")
      expect(html).toContain("Đừng chuyển thêm; Give cập nhật trạng thái khi đối soát sao kê.")
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })

  it("skips hasCampaignRealtimeReconcile lookup when payment window is already closed (overdue)", async () => {
    process.env.TINGEE_CLIENT_ID = "test-client-id"
    process.env.TINGEE_SECRET_TOKEN = "test-secret-token"
    try {
      setupPaymentDueMocks({ hasActiveTingeeLink: true, paymentDueAt: "2020-01-01T00:00:00Z" })
      const html = await renderPage()
      expect(html).not.toContain("data-pledge-live-status")
      expect(html).not.toContain("data-realtime-reconcile-badge")
      expect(state.serviceCalls.some((c) => c.target === "tingee_links")).toBe(false)
    } finally {
      if (prevClientId === undefined) delete process.env.TINGEE_CLIENT_ID
      else process.env.TINGEE_CLIENT_ID = prevClientId
      if (prevSecret === undefined) delete process.env.TINGEE_SECRET_TOKEN
      else process.env.TINGEE_SECRET_TOKEN = prevSecret
    }
  })
})

describe("PledgePaymentPage UX Wave 7D action-first mobile order & InfoTip policy notes (DOS/Give#1098)", () => {
  function assertMainBeforeAside(html: string, urgentText: string) {
    const urgentIdx = html.indexOf(urgentText)
    const asideIdx = html.indexOf('<aside aria-label="Cam kết"')
    expect(urgentIdx).toBeGreaterThan(-1)
    expect(asideIdx).toBeGreaterThan(-1)
    expect(urgentIdx).toBeLessThan(asideIdx)
    expect(html).toContain('data-urgent-action-first="true"')
  }

  it("places VietQR payment action above metadata <aside> on mobile for payment_due pledges", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: makePledge({
            status: "payment_due",
            received_amount: 0,
            payment_due_at: "2099-12-31T00:00:00Z",
          }),
        }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_payment") {
        return {
          data: {
            reference_code: CODE,
            status: "payment_due",
            intended_amount: 350_000,
            received_amount: 0,
            amount_due: 350_000,
            payment_due_at: "2099-12-31T00:00:00Z",
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0011012345678",
            account_name: "XUONG DEN GO",
            tingee_va_account_number: null,
            tingee_link_mode: null,
          },
        }
      }
      if (call.target === "rpc:pledge_balances") return { data: [] }
      return undefined
    }

    const html = await renderPage()
    assertMainBeforeAside(html, "Thanh toán VietQR")
  })

  it("places pending reward survey banner above metadata <aside> on mobile", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") return { data: null }
      return undefined
    }

    const html = await renderPage()
    assertMainBeforeAside(html, "Trả lời khảo sát nhận quà")
  })

  it("places refund tracking above metadata <aside> and tucks secondary policy notes into InfoTip", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: makePledge({
            status: "refund_due",
            received_amount: 200_000,
            refund_due_at: "2099-12-31T00:00:00Z",
          }),
        }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "refund_due",
              received_amount: 200_000,
              refunded_amount: 0,
              amount_due: 0,
              refund_owed_amount: 200_000,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderPage()
    assertMainBeforeAside(html, "Theo dõi hoàn tiền")
    expect(html).toContain("Lý do hoàn tiền và cách công khai trên trang dự án")
    // InfoTip renders a <div> popover and must never be nested inside <p> (hydration safety).
    const doc = new DOMParser().parseFromString(html, "text/html")
    expect(doc.querySelectorAll('p [data-slot="infotip"]')).toHaveLength(0)
    expect(doc.querySelector('aside[aria-label="Cam kết"]')?.className).toContain("print:order-first")
  })

  it("tucks overpayment policy note into InfoTip and prioritizes overpayment tracking above <aside>", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: makePledge({ intended_amount: 350_000, received_amount: 500_000 }) }
      }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: makeCampaign() }
      if (call.target === "rpc:pledge_balances") {
        return {
          data: [
            {
              contribution_id: PLEDGE,
              status: "paid",
              received_amount: 500_000,
              refunded_amount: 0,
              amount_due: 0,
              refund_owed_amount: 150_000,
              payments_stopped: false,
            },
          ],
        }
      }
      return undefined
    }

    const html = await renderPage()
    assertMainBeforeAside(html, "Theo dõi hoàn tiền thừa")
    expect(html).toContain("Chính sách hoàn tiền chuyển thừa")
  })

  it("keeps metadata <aside> first for non-urgent states like pledged", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ status: "pledged", received_amount: 0 }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }

    const html = await renderPage()
    const asideIdx = html.indexOf('<aside aria-label="Cam kết"')
    const detailsIdx = html.indexOf('id="pledge-details"')
    expect(asideIdx).toBeGreaterThan(-1)
    expect(detailsIdx).toBeGreaterThan(asideIdx)
    expect(html).not.toContain('data-urgent-action-first="true"')
  })
})

describe("PledgePaymentPage Give v92C — A4 @page print CSS & sidebar 1-tap GV CopyButton (DOS/Give#1273)", () => {
  it("emits route-scoped A4 @page portrait CSS and print break protection in paid and non-paid states while preserving owner & QR receipt invariants", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"
    try {
      state.handler = (call) => {
        if (call.target === "contributions") return { data: makePledge() }
        if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: "2027-03-01" } }
        return undefined
      }

      const paidHtml = await renderPage()
      const paidDoc = new DOMParser().parseFromString(paidHtml, "text/html")

      expect(paidDoc.querySelector("[data-pledge-page-root]")).not.toBeNull()
      const styleEl = paidDoc.querySelector("style[data-pledge-print-style]")
      expect(styleEl).not.toBeNull()
      const css = styleEl?.textContent ?? ""
      expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(css).toContain("@media print {")
      expect(css).toContain("[data-pledge-page-root]")
      expect(css).toContain("-webkit-print-color-adjust: exact;")
      expect(css).toContain("print-color-adjust: exact;")
      expect(css).toContain("break-after: avoid;")
      expect(css).toContain("break-inside: avoid;")
      expect(css).toContain("[data-verified-receipt]")
      expect(css).toContain("[data-receipt-verification-qr]")

      // Preserves verified receipt QR and zero shipping PII inside the receipt article.
      const receiptArticle = paidDoc.querySelector("article[data-verified-receipt]")
      expect(receiptArticle).not.toBeNull()
      expect(receiptArticle?.querySelector("[data-receipt-verification-qr]")).not.toBeNull()
      expect(receiptArticle?.textContent).not.toContain("0901234567")
      expect(receiptArticle?.textContent).not.toContain("12 Lê Lợi")

      // Non-paid state also emits the route-scoped A4 print CSS cleanly.
      state.handler = (call) => {
        if (call.target === "contributions") return { data: makePledge({ status: "pledged", received_amount: 0 }) }
        if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
        return undefined
      }
      const pledgedHtml = await renderPage()
      const pledgedDoc = new DOMParser().parseFromString(pledgedHtml, "text/html")
      expect(pledgedDoc.querySelector("style[data-pledge-print-style]")?.textContent).toContain(
        "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
      )
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("renders a screen-only min-h-11 1-tap CopyButton next to the GV RefCode in the summary <aside> with disambiguated Vietnamese accessible name", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }

    const html = await renderPage()
    const doc = new DOMParser().parseFromString(html, "text/html")
    const aside = doc.querySelector('aside[aria-label="Cam kết"]')
    expect(aside).not.toBeNull()

    const copyBtn = aside?.querySelector('button[type="button"]')
    expect(copyBtn).not.toBeNull()
    expect(copyBtn?.className).toContain("min-h-11")
    expect(copyBtn?.className).toContain("print:hidden")
    expect(copyBtn?.textContent).toContain("Sao chép")
    expect(copyBtn?.textContent).toContain(`mã cam kết ${CODE}`)
    // Disambiguated from VerifiedPledgeReceiptCard's "mã đối chiếu" button.
    expect(copyBtn?.textContent).not.toContain("mã đối chiếu")
  })

  it("trims surrounding whitespace on both visible RefCode and sidebar CopyButton, and omits CopyButton when reference_code is blank (Give v93E, DOS/Give#1286)", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ reference_code: `  ${CODE}  ` }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    const paddedHtml = await renderPage()
    const paddedDoc = new DOMParser().parseFromString(paddedHtml, "text/html")
    const paddedRefCode = paddedDoc.querySelector('aside[aria-label="Cam kết"] span[translate="no"]')
    expect(paddedRefCode?.textContent).toBe(CODE)
    const paddedAsideBtn = paddedDoc.querySelector('aside[aria-label="Cam kết"] button[type="button"]')
    expect(paddedAsideBtn?.textContent).toContain(`mã cam kết ${CODE}`)
    // Preserves verified receipt & A4 print invariants without shipping PII leakage.
    expect(paddedDoc.querySelector("style[data-pledge-print-style]")?.textContent).toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    const receiptArticle = paddedDoc.querySelector("article[data-verified-receipt]")
    expect(receiptArticle).not.toBeNull()
    expect(receiptArticle?.textContent).not.toContain("0901234567")

    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ reference_code: "   " }) }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      return undefined
    }
    const blankHtml = await renderPage()
    const blankDoc = new DOMParser().parseFromString(blankHtml, "text/html")
    const blankAside = blankDoc.querySelector('aside[aria-label="Cam kết"]')
    expect(blankAside).not.toBeNull()
    expect(blankAside?.querySelector('span[translate="no"]')?.textContent).toBe("   ")
    expect(blankAside?.querySelector('button[type="button"]')).toBeNull()
  })

  it("wraps pledge survey status badge inside a min-w-0 heading row (DOS/Give#1359)", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "reward_tiers") return { data: { title: "Bản sớm", estimated_delivery: null } }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "pledge_survey_responses") return { data: null }
      return undefined
    }

    const html = await renderPage()
    const doc = new DOMParser().parseFromString(html, "text/html")
    const surveySection = doc.querySelector("section#khao-sat")!
    const surveyBadge = Array.from(surveySection.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Cần trả lời"
    )
    expect(surveyBadge).toBeDefined()
    expect(surveyBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(surveyBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(surveyBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
