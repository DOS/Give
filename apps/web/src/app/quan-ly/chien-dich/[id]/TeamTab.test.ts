// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ requireSession: vi.fn() }))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(), dbService: vi.fn() }))

const { TeamTab } = await import("./TeamTab")

function assertWrappedSmBadge(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

describe("TeamTab mobile Badge wrap + min-w-0 (DOS/Give#1358)", () => {
  it("wraps member role and invite status badges inside min-w-0 flex-wrap rows", () => {
    const html = renderToStaticMarkup(
      createElement(TeamTab, {
        campaignId: "22222222-2222-4222-8222-222222222222",
        campaignSlug: "xay-truong-ban-may",
        campaignStatus: "live",
        members: [
          {
            user_id: "33333333-3333-4333-8333-333333333333",
            role: "editor",
            display_name: "Nguyễn Thị Hồng Nhung — Điều phối viên thiện nguyện",
            avatar_url: null,
            invited_by: "11111111-1111-4111-8111-111111111111",
            accepted_at: "2026-12-20T09:00:00.000Z",
            created_at: "2026-12-19T09:00:00.000Z",
          },
        ],
        invites: [
          {
            invite_id: "44444444-4444-4444-8444-444444444444",
            campaign_id: "22222222-2222-4222-8222-222222222222",
            role: "editor",
            status: "pending",
            note: "Hỗ trợ đăng bài cập nhật tiến độ",
            created_at: "2026-12-21T09:00:00.000Z",
            expires_at: "2026-12-28T09:00:00.000Z",
            accepted_at: null,
            accepted_by: null,
            accepted_by_display_name: null,
            revoked_at: null,
          },
          {
            invite_id: "55555555-5555-4555-8555-555555555555",
            campaign_id: "22222222-2222-4222-8222-222222222222",
            role: "editor",
            status: "accepted",
            note: null,
            created_at: "2026-12-19T09:00:00.000Z",
            expires_at: "2026-12-26T09:00:00.000Z",
            accepted_at: "2026-12-20T09:00:00.000Z",
            accepted_by: "33333333-3333-4333-8333-333333333333",
            accepted_by_display_name: "Nguyễn Thị Hồng Nhung",
            revoked_at: null,
          },
        ],
        membersError: null,
        invitesError: null,
        origin: "https://give.vn",
      })
    )

    const host = document.createElement("div")
    host.innerHTML = html

    for (const label of ["Biên tập viên", "Đang chờ", "Đã chấp nhận"]) {
      const badge = Array.from(host.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrappedSmBadge(badge)
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})
