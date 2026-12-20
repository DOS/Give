import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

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

const { saveSurvey, toggleSurveyClosed } = await import("./actions")

function makeCampaign({
  organizer_id = OWNER,
  type = "back" as CampaignType,
  status = "succeeded" as CampaignStatus,
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug: "den-go",
    title: "Đèn gỗ",
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    status,
  }
}

const VALID_QUESTIONS = JSON.stringify([
  { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
  { id: "note", label: "Ghi chú thêm", type: "text", required: false },
])

function makeForm(entries: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) fd.set(k, v)
  return fd
}

beforeEach(() => {
  revalidatePathMock.mockClear()
  state.session = {
    user: { id: OWNER, email: "owner@example.vn", name: "Owner" },
    accessToken: "owner-jwt",
  }
  state.handler = () => undefined
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("saveSurvey & toggleSurveyClosed (DOS/Give#339)", () => {
  it("rejects signed-out caller without touching DB", async () => {
    state.session = null
    const res = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: VALID_QUESTIONS, intent: "draft" })
    )
    expect(res).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
    expect(state.calls).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("enforces DOS/Give#264 owner-only boundary (rejects co-organizer editor and give campaigns)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ organizer_id: EDITOR }) }
      return undefined
    }
    const editorRes = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: VALID_QUESTIONS, intent: "draft" })
    )
    expect(editorRes?.ok).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:save_campaign_survey")).toBe(false)
    expect(state.serviceUsed).toBe(false)

    state.calls.length = 0
    const editorClose = await toggleSurveyClosed(CAMPAIGN, null, makeForm({ closed: "true" }))
    expect(editorClose?.ok).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:close_campaign_survey")).toBe(false)

    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
      return undefined
    }
    const giveRes = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: VALID_QUESTIONS, intent: "draft" })
    )
    expect(giveRes?.ok).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:save_campaign_survey")).toBe(false)
  })

  it("allows saving a draft on a live back campaign but rejects publishing before succeeded", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
      if (call.target === "rpc:save_campaign_survey") return { data: { published_at: null, notified_count: 0 } }
      return undefined
    }

    const publishRes = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: VALID_QUESTIONS, intent: "publish" })
    )
    expect(publishRes).toEqual({
      ok: false,
      message: "Chỉ gửi khảo sát, cập nhật khảo sát đã gửi hoặc trả lời khảo sát khi dự án đã gây quỹ thành công.",
    })
    expect(state.calls.some((c) => c.target === "rpc:save_campaign_survey")).toBe(false)

    const draftRes = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát kích cỡ", intro: "Chọn cỡ áo", questions: VALID_QUESTIONS, intent: "draft" })
    )
    expect(draftRes).toEqual({ ok: true, message: "Đã lưu bản nháp khảo sát người ủng hộ." })
    expect(state.serviceUsed).toBe(false)
    const rpcCall = state.calls.find((c) => c.target === "rpc:save_campaign_survey")
    expect(op(rpcCall, "args")).toEqual([
      {
        p_campaign_id: CAMPAIGN,
        p_title: "Khảo sát kích cỡ",
        p_questions: [
          { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
          { id: "note", label: "Ghi chú thêm", type: "text", required: false },
        ],
        p_intro: "Chọn cỡ áo",
        p_publish: false,
      },
    ])
    expect(revalidatePathMock).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat`)
  })

  it("publishes on succeeded campaign via dbAs() RPC and reports notified_count", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "rpc:save_campaign_survey") {
        return { data: { published_at: "2026-11-12T00:00:00Z", notified_count: 14 } }
      }
      return undefined
    }

    const res = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát giao quà", questions: VALID_QUESTIONS, intent: "publish" })
    )
    expect(res).toEqual({
      ok: true,
      message: "Đã gửi khảo sát và thông báo tới 14 lượt ủng hộ đã thanh toán.",
    })
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["owner-jwt"])
    expect(revalidatePathMock).toHaveBeenCalledWith("/quan-ly/thong-bao")
    expect(revalidatePathMock).toHaveBeenCalledWith("/quan-ly/dong-gop")
  })

  it("reports live survey update (not draft) when a stale tab submits intent=draft on an already-published survey", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "rpc:save_campaign_survey") {
        return { data: { published_at: "2026-11-12T00:00:00Z", notified_count: 0 } }
      }
      return undefined
    }

    const res = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát đã phát hành", questions: VALID_QUESTIONS, intent: "draft" })
    )
    expect(res).toEqual({
      ok: true,
      message: "Đã lưu thay đổi vào khảo sát đã phát hành.",
    })
  })

  it("maps DB survey error codes cleanly on RPC failure", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "rpc:save_campaign_survey") {
        return { error: { message: "GIVE_SURVEY_ANSWERED_QUESTION_LOCKED" } }
      }
      return undefined
    }

    const res = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: VALID_QUESTIONS, intent: "publish" })
    )
    expect(res).toEqual({
      ok: false,
      message: "Không thể xóa câu hỏi đã có người ủng hộ trả lời.",
    })
  })

  it("rejects malformed questions JSON or invalid survey input before calling DB", async () => {
    const badJson = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: "{broken", intent: "draft" })
    )
    expect(badJson?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)

    const emptyQuestions = await saveSurvey(
      CAMPAIGN,
      null,
      makeForm({ title: "Khảo sát", questions: "[]", intent: "draft" })
    )
    expect(emptyQuestions?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)

    const fileForm = new FormData()
    fileForm.set("title", new File(["evil"], "title.txt", { type: "text/plain" }))
    fileForm.set("questions", VALID_QUESTIONS)
    fileForm.set("intent", "draft")
    const fileTitle = await saveSurvey(CAMPAIGN, null, fileForm)
    expect(fileTitle?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)
  })

  it("closes and reopens a published survey via dbAs() RPC", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "rpc:close_campaign_survey") {
        return { data: { id: "s1", closed_at: "2026-11-20T00:00:00Z" } }
      }
      return undefined
    }

    const closeRes = await toggleSurveyClosed(CAMPAIGN, null, makeForm({ closed: "true" }))
    expect(closeRes?.ok).toBe(true)
    expect(
      op(
        state.calls.find((c) => c.target === "rpc:close_campaign_survey"),
        "args"
      )
    ).toEqual([{ p_campaign_id: CAMPAIGN, p_closed: true }])

    state.calls.length = 0
    const openRes = await toggleSurveyClosed(CAMPAIGN, null, makeForm({ closed: "false" }))
    expect(openRes).toEqual({ ok: true, message: "Đã mở lại khảo sát." })
    expect(
      op(
        state.calls.find((c) => c.target === "rpc:close_campaign_survey"),
        "args"
      )
    ).toEqual([{ p_campaign_id: CAMPAIGN, p_closed: false }])
    expect(state.serviceUsed).toBe(false)
  })
})
