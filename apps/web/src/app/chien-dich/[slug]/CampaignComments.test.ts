// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { CommentThread } from "@/lib/campaign-comments"

vi.mock("./comment-actions", () => ({
  createComment: vi.fn(async () => null),
  editComment: vi.fn(async () => null),
  deleteComment: vi.fn(async () => null),
  hideCommentAsOrganizer: vi.fn(async () => null),
  moderateCommentFromCampaign: vi.fn(async () => null),
  reportComment: vi.fn(async () => null),
}))

const { CampaignComments } = await import("./CampaignComments")

function assertWrappedSmBadge(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

describe("CampaignComments mobile Badge wrap + min-w-0 (DOS/Give#1348)", () => {
  it("wraps organizer and hidden status badges inside min-w-0 rows while keeping numeric count badge crisp", () => {
    const threads: CommentThread[] = [
      {
        root: {
          id: "c-org-1",
          campaign_id: "camp-1",
          parent_id: null,
          body: "Cảm ơn cả nhà đã ủng hộ chiến dịch.",
          status: "visible",
          created_at: "2026-12-20T09:00:00.000Z",
          edited_at: null,
          author_display_name: "Ban Tổ Chức Quỹ Thiện Nguyện Vùng Cao",
          author_avatar_url: null,
          is_organizer: true,
          is_author: false,
          hidden_at: null,
          hidden_role: null,
          hidden_reason: null,
          hidden_by_display_name: null,
          total_top_level_count: 12,
        },
        replies: [
          {
            id: "c-hidden-1",
            campaign_id: "camp-1",
            parent_id: "c-org-1",
            body: "Bình luận đã được ẩn bởi kiểm duyệt.",
            status: "hidden",
            created_at: "2026-12-20T10:00:00.000Z",
            edited_at: null,
            author_display_name: "Người dùng thử nghiệm",
            author_avatar_url: null,
            is_organizer: false,
            is_author: false,
            hidden_at: "2026-12-20T11:00:00.000Z",
            hidden_role: "moderator",
            hidden_reason: "Quảng cáo rác",
            hidden_by_display_name: "Kiểm duyệt viên",
            total_top_level_count: 12,
          },
        ],
      },
    ]

    const html = renderToStaticMarkup(
      createElement(CampaignComments, {
        campaignId: "camp-1",
        slug: "xay-truong-ban-may",
        threads,
        totalTopLevel: 12,
        page: 1,
        signedIn: false,
        ownCampaign: false,
        isModerator: true,
        showHidden: true,
      })
    )
    const host = document.createElement("div")
    host.innerHTML = html

    const countBadge = host.querySelector("#comments-heading span")
    expect(countBadge?.textContent?.trim()).toBe("12")
    expect(countBadge?.className.split(/\s+/)).toContain("whitespace-nowrap")

    const organizerBadge = Array.from(host.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Người tổ chức"
    )
    assertWrappedSmBadge(organizerBadge)
    expect(organizerBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    const hiddenBadge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === "Đã ẩn")
    assertWrappedSmBadge(hiddenBadge)
    expect(hiddenBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
