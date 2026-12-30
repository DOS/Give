import { beforeEach, describe, expect, it, vi } from "vitest"

import { OPEN_MESSAGES, REVIEW_MESSAGES, SEND_BACK_MESSAGES, SUSPENDED_SEND_BACK_MESSAGES } from "@/lib/errors"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ORGANIZER = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({ handler: (() => undefined) as Handler, calls: [] as Call[] }))
const revalidatePathMock = vi.hoisted(() => vi.fn())
const scheduleLaunchAlertMock = vi.hoisted(() => vi.fn())

vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: "staff", email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: () => fakeDb((call) => state.handler(call), state.calls) }))
vi.mock("@/server/email/campaign-alerts", () => ({
  scheduleCampaignLaunchedEmailAlert: (...args: unknown[]) => scheduleLaunchAlertMock(...args),
}))

const { approveCampaign, requestChanges, setVerification } = await import("./actions")

const day = 86_400_000
const transitions = () =>
  state.calls
    .filter((c) => c.target === "rpc:transition_campaign")
    .map((c) => (op(c, "args")?.[0] as { p_to_status: string }).p_to_status)

beforeEach(() => {
  revalidatePathMock.mockClear()
  scheduleLaunchAlertMock.mockClear()
  state.calls.length = 0
})

describe("approveCampaign", () => {
  const expectedApprovalRevalidations = [
    ["/admin"],
    [`/quan-ly/chien-dich/${CAMPAIGN}`],
    ["/quan-ly/chien-dich"],
    ["/quan-ly/thong-bao"],
    ["/chien-dich/a-b"],
    ["/chien-dich"],
    ["/u/[handle]", "page"],
    ["/"],
  ]

  it("approves and opens a campaign whose start time has come with atomic expected-status guards", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: new Date(Date.now() + 30 * day).toISOString() } }
        : undefined
    const result = await approveCampaign(CAMPAIGN, null, new FormData())
    expect(result).toEqual({ ok: true, message: "Đã duyệt và mở chiến dịch công khai." })
    expect(transitions()).toEqual(["approved", "live"])
    const rpcArgs = state.calls.filter((c) => c.target === "rpc:transition_campaign").map((c) => op(c, "args")?.[0])
    expect(rpcArgs).toEqual([
      { p_campaign_id: CAMPAIGN, p_to_status: "approved", p_expected_status: "in_review" },
      { p_campaign_id: CAMPAIGN, p_to_status: "live", p_expected_status: "approved" },
    ])
    expect(revalidatePathMock.mock.calls).toEqual(expectedApprovalRevalidations)
    expect(scheduleLaunchAlertMock).toHaveBeenCalledTimes(1)
    expect(scheduleLaunchAlertMock).toHaveBeenCalledWith({ campaignId: CAMPAIGN, campaignSlug: "a-b" })
  })

  it("maps GIVE_CAMPAIGN_STATUS_CHANGED when another moderator moves the campaign before approval or opening (DOS/Give#77)", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: new Date(Date.now() + 30 * day).toISOString() } }
        : call.target === "rpc:transition_campaign"
          ? {
              error: {
                code: "40001",
                message: "GIVE_CAMPAIGN_STATUS_CHANGED: expected in_review, got changes_requested",
              },
            }
          : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: false,
      message: "Chiến dịch đã đổi trạng thái từ khi trang này tải. Hãy tải lại trang rồi xem lại.",
    })
    expect(revalidatePathMock).not.toHaveBeenCalled()

    state.calls.length = 0
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: new Date(Date.now() + 30 * day).toISOString() } }
        : call.target === "rpc:transition_campaign" &&
            (op(call, "args")?.[0] as { p_to_status: string }).p_to_status === "live"
          ? { error: { code: "40001", message: "GIVE_CAMPAIGN_STATUS_CHANGED: expected approved, got suspended" } }
          : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: true,
      message:
        "Đã duyệt, nhưng chưa mở được: Chiến dịch đã đổi trạng thái từ khi trang này tải. Hãy tải lại trang rồi xem lại.",
    })
    expect(scheduleLaunchAlertMock).not.toHaveBeenCalled()
  })

  it("only approves a campaign scheduled for later and still revalidates organizer and campaign routes", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? {
            data: {
              slug: "a-b",
              starts_at: new Date(Date.now() + day).toISOString(),
              ends_at: new Date(Date.now() + 30 * day).toISOString(),
            },
          }
        : undefined
    expect((await approveCampaign(CAMPAIGN, null, new FormData()))?.ok).toBe(true)
    expect(transitions()).toEqual(["approved"])
    expect(revalidatePathMock.mock.calls).toEqual(expectedApprovalRevalidations)
    expect(scheduleLaunchAlertMock).not.toHaveBeenCalled()
  })

  it("refuses a campaign whose end date passed during review", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: new Date(Date.now() - day).toISOString() } }
        : undefined
    expect((await approveCampaign(CAMPAIGN, null, new FormData()))?.ok).toBe(false)
    expect(transitions()).toEqual([])
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("surfaces the database's self-review refusal", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: null } }
        : call.target === "rpc:transition_campaign"
          ? { error: { code: "42501", message: "GIVE_TRANSITION_NOT_ALLOWED: in_review -> approved" } }
          : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: false,
      message: "Không thể chuyển chiến dịch sang trạng thái này lúc này.",
    })
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("surfaces a failed campaign read instead of claiming the campaign was not found (DOS/Give#77)", async () => {
    state.handler = (call) => (op(call, "maybeSingle") ? { data: null } : undefined)
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: false,
      message: "Không tìm thấy chiến dịch, hoặc bạn không có quyền với chiến dịch này.",
    })
    expect(transitions()).toEqual([])

    state.calls.length = 0
    state.handler = (call) =>
      op(call, "maybeSingle") ? { error: { code: "PGRST303", message: "JWT expired" } } : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: false,
      message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    })
    expect(transitions()).toEqual([])
  })
})

describe("approveCampaign without a usable receiving account (DOS/Give#38)", () => {
  const noAccount = { code: "23514", message: "GIVE_CAMPAIGN_NO_RECEIVING_ACCOUNT" }

  it("explains the missing account when approval is refused", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: null } }
        : call.target === "rpc:transition_campaign"
          ? { error: noAccount }
          : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: false,
      message: REVIEW_MESSAGES.GIVE_CAMPAIGN_NO_RECEIVING_ACCOUNT,
    })
    expect(transitions()).toEqual(["approved"])
  })

  it("explains the missing account when the account went away before opening", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle")
        ? { data: { slug: "a-b", starts_at: null, ends_at: null } }
        : call.target === "rpc:transition_campaign" &&
            (op(call, "args")?.[0] as { p_to_status: string }).p_to_status === "live"
          ? { error: noAccount }
          : undefined
    expect(await approveCampaign(CAMPAIGN, null, new FormData())).toEqual({
      ok: true,
      message: `Đã duyệt, nhưng chưa mở được: ${OPEN_MESSAGES.GIVE_CAMPAIGN_NO_RECEIVING_ACCOUNT}`,
    })
  })
})

describe("requestChanges", () => {
  const form = (reason: string, fromStatus = "approved") => {
    const f = new FormData()
    f.set("reason", reason)
    f.set("from_status", fromStatus)
    return f
  }
  const statusIs =
    (status: string, rpc?: Handler, slug?: string | null): Handler =>
    (call) =>
      op(call, "maybeSingle") ? { data: slug === undefined ? { status } : { status, slug } } : rpc?.(call)

  it("sends a campaign back with the trimmed reason and revalidates organizer and slug routes", async () => {
    state.handler = statusIs("approved", undefined, "a-b")
    const result = await requestChanges(CAMPAIGN, null, form("  Bind another account.  "))
    expect(result).toEqual({ ok: true, message: "Đã gửi yêu cầu chỉnh sửa cho người tổ chức." })
    const readCall = state.calls.find((c) => c.target === "campaigns")
    expect(op(readCall, "select")).toEqual(["status, slug"])
    const call = state.calls.find((c) => c.target === "rpc:transition_campaign")
    expect(op(call, "args")?.[0]).toEqual({
      p_campaign_id: CAMPAIGN,
      p_to_status: "changes_requested",
      p_reason: "Bind another account.",
      p_expected_status: "approved",
    })
    expect(revalidatePathMock.mock.calls).toEqual([
      ["/admin"],
      [`/quan-ly/chien-dich/${CAMPAIGN}`],
      ["/quan-ly/chien-dich"],
      ["/quan-ly/thong-bao"],
      ["/chien-dich/a-b"],
    ])
  })

  it("falls back to page-level /chien-dich/[slug] revalidation when slug is absent", async () => {
    state.handler = statusIs("approved", undefined, null)
    const result = await requestChanges(CAMPAIGN, null, form("Bind another account."))
    expect(result?.ok).toBe(true)
    expect(revalidatePathMock.mock.calls).toEqual([
      ["/admin"],
      [`/quan-ly/chien-dich/${CAMPAIGN}`],
      ["/quan-ly/chien-dich"],
      ["/quan-ly/thong-bao"],
      ["/chien-dich/[slug]", "page"],
    ])
  })

  it("does not send back a campaign approved since the review form was shown (DOS/Give#64)", async () => {
    state.handler = statusIs("approved")
    const result = await requestChanges(CAMPAIGN, null, form("Fix the story.", "in_review"))
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("đã đổi trạng thái")
    expect(transitions()).toEqual([])
  })

  it("refuses a form that does not say which status it was shown for", async () => {
    state.handler = statusIs("approved")
    expect((await requestChanges(CAMPAIGN, null, form("Fix.", "")))?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)
  })

  it("explains that the campaign opened before it could be sent back", async () => {
    state.handler = statusIs("approved", (call) =>
      call.target === "rpc:transition_campaign"
        ? { error: { code: "42501", message: "GIVE_TRANSITION_NOT_ALLOWED: live -> changes_requested" } }
        : undefined
    )
    expect(await requestChanges(CAMPAIGN, null, form("Bind another account."))).toEqual({
      ok: false,
      message: SEND_BACK_MESSAGES.GIVE_TRANSITION_NOT_ALLOWED,
    })
  })

  it("keeps the plain refusal on the review form", async () => {
    state.handler = statusIs("in_review", (call) =>
      call.target === "rpc:transition_campaign"
        ? { error: { code: "42501", message: "GIVE_TRANSITION_NOT_ALLOWED: in_review -> changes_requested" } }
        : undefined
    )
    expect((await requestChanges(CAMPAIGN, null, form("Fix.", "in_review")))?.message).toBe(
      "Không thể chuyển chiến dịch sang trạng thái này lúc này."
    )
  })

  it("needs a reason", async () => {
    expect((await requestChanges(CAMPAIGN, null, form("   ")))?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)
  })

  it("reports not found only when the campaign row is absent (DOS/Give#77)", async () => {
    state.handler = (call) => (op(call, "maybeSingle") ? { data: null } : undefined)
    expect(await requestChanges(CAMPAIGN, null, form("Fix."))).toEqual({
      ok: false,
      message: "Không tìm thấy chiến dịch, hoặc bạn không có quyền với chiến dịch này.",
    })
    expect(transitions()).toEqual([])
  })

  it("surfaces a failed status read instead of claiming the campaign was not found (DOS/Give#77)", async () => {
    state.handler = (call) =>
      op(call, "maybeSingle") ? { error: { code: "PGRST303", message: "JWT expired" } } : undefined
    expect(await requestChanges(CAMPAIGN, null, form("Fix."))).toEqual({
      ok: false,
      message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    })
    expect(transitions()).toEqual([])

    state.calls.length = 0
    state.handler = (call) => (op(call, "maybeSingle") ? { error: { message: "TypeError: fetch failed" } } : undefined)
    expect(await requestChanges(CAMPAIGN, null, form("Fix."))).toEqual({
      ok: false,
      message: "Có lỗi xảy ra. Hãy thử lại sau.",
    })
    expect(transitions()).toEqual([])
  })

  it("maps GIVE_CAMPAIGN_STATUS_CHANGED when another moderator transitions the campaign between read and RPC (DOS/Give#77)", async () => {
    state.handler = statusIs("in_review", (call) =>
      call.target === "rpc:transition_campaign"
        ? { error: { code: "40001", message: "GIVE_CAMPAIGN_STATUS_CHANGED: expected in_review, got approved" } }
        : undefined
    )
    expect(await requestChanges(CAMPAIGN, null, form("Fix story.", "in_review"))).toEqual({
      ok: false,
      message: "Chiến dịch đã đổi trạng thái từ khi trang này tải. Hãy tải lại trang rồi xem lại.",
    })
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("sends back a suspended-before-start campaign with p_expected_status='suspended' and maps ineligible refusals (DOS/Give#77)", async () => {
    state.handler = statusIs("suspended", undefined, "a-b")
    expect(await requestChanges(CAMPAIGN, null, form("Replace disabled account.", "suspended"))).toEqual({
      ok: true,
      message: "Đã gửi yêu cầu chỉnh sửa cho người tổ chức.",
    })
    const call = state.calls.find((c) => c.target === "rpc:transition_campaign")
    expect(op(call, "args")?.[0]).toEqual({
      p_campaign_id: CAMPAIGN,
      p_to_status: "changes_requested",
      p_reason: "Replace disabled account.",
      p_expected_status: "suspended",
    })
    expect(revalidatePathMock.mock.calls).toEqual([
      ["/admin"],
      [`/quan-ly/chien-dich/${CAMPAIGN}`],
      ["/quan-ly/chien-dich"],
      ["/quan-ly/thong-bao"],
      ["/chien-dich/a-b"],
    ])

    revalidatePathMock.mockClear()
    state.calls.length = 0
    state.handler = statusIs("suspended", (c) =>
      c.target === "rpc:transition_campaign"
        ? { error: { code: "42501", message: "GIVE_TRANSITION_NOT_ALLOWED: suspended -> changes_requested" } }
        : undefined
    )
    expect(await requestChanges(CAMPAIGN, null, form("Replace disabled account.", "suspended"))).toEqual({
      ok: false,
      message: SUSPENDED_SEND_BACK_MESSAGES.GIVE_TRANSITION_NOT_ALLOWED,
    })
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })
})

describe("setVerification", () => {
  it("passes the names and kind the moderator saw and revalidates all organizer, admin, and public routes", async () => {
    state.handler = () => undefined
    const form = new FormData()
    form.set("status", "verified")
    form.set("expected_legal_name", "Nguyễn Văn A")
    form.set("expected_display_name", "Anh A")
    form.set("expected_kind", "individual")
    expect((await setVerification(ORGANIZER, null, form))?.ok).toBe(true)
    expect(op(state.calls[0], "args")?.[0]).toEqual({
      p_user_id: ORGANIZER,
      p_status: "verified",
      p_expected_legal_name: "Nguyễn Văn A",
      p_expected_display_name: "Anh A",
      p_expected_kind: "individual",
      p_reason: null,
    })
    expect(revalidatePathMock.mock.calls).toEqual([
      ["/admin"],
      ["/admin/reports"],
      ["/tao-chien-dich"],
      ["/quan-ly"],
      ["/quan-ly/chien-dich/[id]", "page"],
      ["/quan-ly/tai-khoan"],
      ["/quan-ly/thong-bao"],
      ["/chien-dich/[slug]", "page"],
      ["/u/[handle]", "page"],
      ["/chien-dich"],
      ["/"],
    ])
  })

  it("rejects statuses other than verified or rejected without revalidating", async () => {
    const form = new FormData()
    form.set("status", "unverified")
    expect((await setVerification(ORGANIZER, null, form))?.ok).toBe(false)
    expect(state.calls).toHaveLength(0)
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })
})
