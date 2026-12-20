import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const BACKER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const PLEDGE = "55555555-5555-4555-8555-555555555555"
const SURVEY_ID = "77777777-7777-4777-8777-777777777777"
const CODE = "GVBK2345"

const revalidatePathMock = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }))
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn(async () => state.session) }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))

const { submitPledgeSurveyResponse } = await import("./actions")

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
    shipping_address: null,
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

function makeSurvey(overrides: Record<string, unknown> = {}) {
  return {
    id: SURVEY_ID,
    campaign_id: CAMPAIGN,
    title: "Khảo sát kích cỡ",
    intro: "Vui lòng chọn kích cỡ",
    questions: [
      { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
      { id: "note", label: "Ghi chú thêm", type: "text", required: false },
    ],
    published_at: "2026-11-12T00:00:00Z",
    closed_at: null,
    created_at: "2026-11-11T00:00:00Z",
    updated_at: "2026-11-12T00:00:00Z",
    ...overrides,
  }
}

function makeForm(entries: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) fd.set(k, v)
  return fd
}

beforeEach(() => {
  revalidatePathMock.mockClear()
  state.session = {
    user: { id: BACKER, email: "backer@example.vn", name: "Backer" },
    accessToken: "backer-jwt",
  }
  state.handler = () => undefined
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("submitPledgeSurveyResponse (DOS/Give#339)", () => {
  it("rejects signed-out caller or invalid IDs without querying DB", async () => {
    state.session = null
    const unauth = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(unauth).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
    expect(state.calls).toHaveLength(0)

    state.session = { user: { id: BACKER, email: "backer@example.vn", name: "Backer" }, accessToken: "backer-jwt" }
    const badId = await submitPledgeSurveyResponse("not-a-uuid", CODE, null, makeForm({ answer_size: "M" }))
    expect(badId).toEqual({
      ok: false,
      message: "Không tìm thấy cam kết ủng hộ này, hoặc bạn không có quyền với cam kết này.",
    })
    expect(state.calls).toHaveLength(0)
  })

  it("rejects foreign pledge, unpaid pledge, and shipped/delivered pledge before calling RPC", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: null }
      return undefined
    }
    const missing = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(missing).toEqual({
      ok: false,
      message: "Không tìm thấy cam kết ủng hộ này, hoặc bạn không có quyền với cam kết này.",
    })
    expect(state.calls.some((c) => c.target === "rpc:submit_pledge_survey_response")).toBe(false)

    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ status: "payment_due" }) }
      return undefined
    }
    const unpaid = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(unpaid).toEqual({ ok: false, message: "Chỉ cam kết đã thanh toán đủ mới có thể trả lời khảo sát." })

    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge({ fulfillment_status: "shipped" }) }
      return undefined
    }
    const shipped = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(shipped).toEqual({
      ok: false,
      message: "Quà của cam kết này đã được gửi đi hoặc đã giao nên không thể chỉnh sửa câu trả lời khảo sát.",
    })
    expect(state.serviceUsed).toBe(false)
  })

  it("rejects closed survey, missing required answer, and unknown question keys", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "campaign_surveys") return { data: makeSurvey({ closed_at: "2026-11-15T00:00:00Z" }) }
      return undefined
    }
    const closed = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(closed).toEqual({
      ok: false,
      message: "Khảo sát đã đóng nhận phản hồi nên không thể gửi hoặc chỉnh sửa câu trả lời.",
    })

    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      return undefined
    }
    const missingReq = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "" }))
    expect(missingReq?.ok).toBe(false)
    expect(missingReq?.message).toContain("Kích cỡ áo")

    const unknownKey = await submitPledgeSurveyResponse(
      PLEDGE,
      CODE,
      null,
      makeForm({ answer_size: "M", answer_bogus: "hi" })
    )
    expect(unknownKey?.ok).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:submit_pledge_survey_response")).toBe(false)
  })

  it("submits trimmed answers via dbAs() RPC and revalidates backer + organizer paths", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "rpc:submit_pledge_survey_response") return { data: { id: "resp-1" } }
      return undefined
    }

    const res = await submitPledgeSurveyResponse(
      PLEDGE,
      CODE,
      null,
      makeForm({ answer_size: " L ", answer_note: "  Khắc tên Minh  " })
    )
    expect(res).toEqual({ ok: true, message: "Đã lưu câu trả lời khảo sát nhận quà. Cảm ơn bạn!" })
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["backer-jwt"])
    const rpcCall = state.calls.find((c) => c.target === "rpc:submit_pledge_survey_response")
    expect(op(rpcCall, "args")).toEqual([
      {
        p_contribution_id: PLEDGE,
        p_answers: { size: "L", note: "Khắc tên Minh" },
      },
    ])
    expect(revalidatePathMock).toHaveBeenCalledWith(`/quan-ly/ung-ho/${CODE}`)
    expect(revalidatePathMock).toHaveBeenCalledWith("/quan-ly/dong-gop")
    expect(revalidatePathMock).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua`)
  })

  it("maps DB errors from give.submit_pledge_survey_response cleanly", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") return { data: makePledge() }
      if (call.target === "campaign_surveys") return { data: makeSurvey() }
      if (call.target === "rpc:submit_pledge_survey_response") {
        return { error: { message: "GIVE_RATE_LIMITED: 30" } }
      }
      return undefined
    }

    const res = await submitPledgeSurveyResponse(PLEDGE, CODE, null, makeForm({ answer_size: "M" }))
    expect(res?.ok).toBe(false)
    expect(res?.message).toContain("30 giây")
  })
})
