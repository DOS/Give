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
  serviceHandler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => `/me/pledges/${CODE}`,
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
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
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
  state.serviceCalls.length = 0
  state.handler = () => undefined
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
