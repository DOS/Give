// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { CampaignUpdatesTimeline } from "./CampaignUpdatesTimeline"

function assertWrappedSmBadge(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

describe("CampaignUpdatesTimeline mobile Badge wrap + min-w-0 (DOS/Give#1348)", () => {
  it("wraps supporter-only and public visibility badges inside min-w-0 flex rows while keeping count badge crisp", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesTimeline, {
        slug: "xay-truong-ban-may",
        campaignType: "give",
        origin: "https://give.vn",
        filters: { visibility: "all", page: 1 },
        counts: {
          totalAll: 3,
          totalPublic: 1,
          totalSupporters: 2,
          lockedCount: 1,
          latestPublishedAt: "2026-12-15T09:00:00.000Z",
          latestPublishedAtText: "15/12/2026",
        },
        updatesPage: {
          rows: [
            {
              id: "upd-public",
              campaign_id: "camp-1",
              title: "Khởi công nền móng",
              body: "Đã tập kết vật liệu.",
              visibility: "public",
              locked: false,
              published_at: "2026-12-10T09:00:00.000Z",
              created_at: "2026-12-10T09:00:00.000Z",
            },
            {
              id: "upd-locked",
              campaign_id: "camp-1",
              title: "Báo cáo chi tiết nhà tài trợ",
              body: null,
              visibility: "backers",
              locked: true,
              published_at: "2026-12-12T09:00:00.000Z",
              created_at: "2026-12-12T09:00:00.000Z",
            },
            {
              id: "upd-unlocked",
              campaign_id: "camp-1",
              title: "Bản cập nhật đã mở khóa",
              body: "Cảm ơn bạn đã ủng hộ.",
              visibility: "backers",
              locked: false,
              published_at: "2026-12-15T09:00:00.000Z",
              created_at: "2026-12-15T09:00:00.000Z",
            },
          ],
          total: 3,
          page: 1,
          pageSize: 10,
          totalPages: 1,
          rangeStart: 1,
          rangeEnd: 3,
          isOutOfRange: false,
          showPaginationNav: false,
          hasPrev: false,
          hasNext: false,
        },
        signedIn: false,
        loginPath: "/auth/login",
        supportPath: "/chien-dich/xay-truong-ban-may",
        campaignPath: "/chien-dich/xay-truong-ban-may",
      })
    )

    const host = document.createElement("div")
    host.innerHTML = html

    const countBadge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === "3 bài viết")
    expect(countBadge).toBeDefined()
    expect(countBadge!.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(countBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    for (const label of ["Công khai", "Chỉ dành cho người ủng hộ", "Dành cho người ủng hộ"]) {
      const badge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === label)
      assertWrappedSmBadge(badge)
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})
