import { revalidatePath } from "next/cache"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceCalled: false,
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => fakeDb((call) => state.handler(call), state.calls)),
  dbService: () => {
    state.serviceCalled = true
    throw new Error("/quan-ly/dai-su actions must NEVER call dbService()")
  },
}))

const { updateMyAmbassadorProfileAction } = await import("./actions")

function form(entries: Array<[string, string]>) {
  const data = new FormData()
  for (const [key, value] of entries) data.append(key, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.serviceCalled = false
  state.handler = () => undefined
  vi.mocked(getSession).mockResolvedValue({
    user: { id: USER, email: "amb@example.vn", name: "Minh" },
    accessToken: "amb-jwt",
  })
})

describe("updateMyAmbassadorProfileAction (/quan-ly/dai-su, DOS/Give#443)", () => {
  it("refuses signed-out callers, invalid campaign ids, and invalid display names before opening DB", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null)
    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "Tên cũ", showOnLeaderboard: true },
        form([
          ["campaign_id", CAMPAIGN],
          ["campaign_slug", "ban-may"],
          ["display_name", "Tên mới"],
          ["show_on_leaderboard", "true"],
        ])
      )
    ).toEqual({
      displayName: "Tên cũ",
      showOnLeaderboard: true,
      error: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    })
    expect(dbAs).not.toHaveBeenCalled()

    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "Tên cũ", showOnLeaderboard: true },
        form([
          ["campaign_id", "bad-id"],
          ["display_name", "Tên mới"],
        ])
      )
    ).toEqual({
      displayName: "Tên cũ",
      showOnLeaderboard: true,
      error: "Không tìm thấy liên kết đồng hành của bạn cho chiến dịch này.",
    })

    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "Tên cũ", showOnLeaderboard: true },
        form([
          ["campaign_id", CAMPAIGN],
          ["display_name", "   "],
        ])
      )
    ).toEqual({
      displayName: "Tên cũ",
      showOnLeaderboard: true,
      error: "Hãy nhập tên hiển thị của bạn.",
    })

    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "Tên cũ", showOnLeaderboard: true },
        form([
          ["campaign_id", CAMPAIGN],
          ["display_name", "Tên\ncó dòng mới"],
        ])
      )
    ).toEqual({
      displayName: "Tên cũ",
      showOnLeaderboard: true,
      error: "Tên hiển thị không được chứa ký tự xuống dòng hoặc ký tự điều khiển.",
    })

    expect(dbAs).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("refuses updates when the caller does not already own an ambassador row for that campaign", async () => {
    state.handler = (call) => (call.target === "rpc:get_my_campaign_ambassador" ? { data: [] } : undefined)

    const result = await updateMyAmbassadorProfileAction(
      { displayName: "Tên cũ", showOnLeaderboard: true },
      form([
        ["campaign_id", CAMPAIGN],
        ["campaign_slug", "ban-may"],
        ["display_name", "Tên mới"],
        ["show_on_leaderboard", "false"],
      ])
    )
    expect(result).toEqual({
      displayName: "Tên cũ",
      showOnLeaderboard: true,
      error: "Không tìm thấy liên kết đồng hành của bạn cho chiến dịch này.",
    })
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:get_my_campaign_ambassador"])
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("updates display name and leaderboard opt-in strictly via dbAs and revalidates safe paths only", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:get_my_campaign_ambassador") {
        return {
          data: [
            {
              ref_code: "ab23cd45ef",
              display_name: "CLB Cũ",
              show_on_leaderboard: true,
              matched_count: 2,
              matched_total_vnd: 500_000,
              created_at: "2026-11-20T00:00:00Z",
              updated_at: "2026-11-21T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:upsert_my_campaign_ambassador") {
        return {
          data: [
            {
              ref_code: "ab23cd45ef",
              display_name: "CLB Sinh viên Xanh",
              show_on_leaderboard: false,
              created_at: "2026-11-20T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const result = await updateMyAmbassadorProfileAction(
      { displayName: "CLB Cũ", showOnLeaderboard: true },
      form([
        ["campaign_id", CAMPAIGN],
        ["campaign_slug", "xay-truong-ban-may"],
        ["display_name", "  CLB Sinh viên Xanh  "],
        ["show_on_leaderboard", "false"],
      ])
    )

    expect(state.serviceCalled).toBe(false)
    expect(dbAs).toHaveBeenCalledWith("amb-jwt")
    expect(state.calls.map((c) => c.target)).toEqual([
      "rpc:get_my_campaign_ambassador",
      "rpc:upsert_my_campaign_ambassador",
    ])
    expect(op(state.calls[1], "args")).toEqual([
      {
        p_campaign_id: CAMPAIGN,
        p_display_name: "CLB Sinh viên Xanh",
        p_show_on_leaderboard: false,
      },
    ])
    expect(result).toEqual({
      displayName: "CLB Sinh viên Xanh",
      showOnLeaderboard: false,
      message: "Đã lưu cài đặt đại sứ.",
    })
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ["/quan-ly/dai-su"],
      ["/quan-ly/dai-su/chung-nhan"],
      ["/quan-ly"],
      ["/chien-dich/xay-truong-ban-may"],
    ])
  })

  it("never revalidates malformed campaign slugs and handles expired JWT / GIVE_* errors cleanly", async () => {
    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "CLB Cũ", showOnLeaderboard: true },
        form([
          ["campaign_id", CAMPAIGN],
          ["campaign_slug", "../admin"],
          ["display_name", "CLB Mới"],
          ["show_on_leaderboard", "true"],
        ])
      )
    ).toEqual({
      displayName: "CLB Cũ",
      showOnLeaderboard: true,
      error: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    })
    expect(revalidatePath).not.toHaveBeenCalled()

    state.handler = (call) => {
      if (call.target === "rpc:get_my_campaign_ambassador") {
        return {
          data: [
            {
              ref_code: "ab23cd45ef",
              display_name: "CLB Cũ",
              show_on_leaderboard: false,
              matched_count: 1,
              matched_total_vnd: 100_000,
              created_at: "2026-11-20T00:00:00Z",
              updated_at: "2026-11-21T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:upsert_my_campaign_ambassador") {
        return { error: { code: "42501", message: "GIVE_ACCOUNT_NOT_ACTIVE" } }
      }
      return undefined
    }

    expect(
      await updateMyAmbassadorProfileAction(
        { displayName: "CLB Cũ", showOnLeaderboard: false },
        form([
          ["campaign_id", CAMPAIGN],
          ["campaign_slug", "../admin"],
          ["display_name", "CLB Mới"],
          ["show_on_leaderboard", "on"],
        ])
      )
    ).toEqual({
      displayName: "CLB Cũ",
      showOnLeaderboard: false,
      error: "Tài khoản của bạn hiện không hoạt động nên không thể thực hiện thao tác này.",
    })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
