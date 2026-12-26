// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { FollowingFeedUpdate, FollowingUpdatesStreamResult } from "@/lib/following-feed"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { FollowingUpdatesStream } = await import("./FollowingUpdatesStream")

const CAMPAIGN_1 = "11111111-1111-4111-8111-111111111111"
const UPDATE_PUBLIC = "22222222-2222-4222-8222-222222222222"
const UPDATE_LOCKED = "33333333-3333-4333-8333-333333333333"
const UPDATE_UNLOCKED = "44444444-4444-4444-8444-444444444444"

function renderStream(stream: FollowingUpdatesStreamResult) {
  const html = renderToStaticMarkup(createElement(FollowingUpdatesStream, { stream }))
  const doc = new Window().document
  doc.body.innerHTML = html
  return { html, doc }
}

function makeUpdate(overrides: Partial<FollowingFeedUpdate> & { id: string }): FollowingFeedUpdate {
  return {
    campaign_id: CAMPAIGN_1,
    campaign_slug: "bep-am-vung-cao",
    campaign_title: "Bếp ấm vùng cao",
    campaign_type: "give",
    title: "Cập nhật tiến độ đợt 1",
    excerpt: "Đã trao 100 phần ăn cho các em học sinh.",
    visibility: "public",
    locked: false,
    published_at: "2026-12-07T08:00:00Z",
    created_at: "2026-12-07T08:00:00Z",
    href: `/chien-dich/bep-am-vung-cao#cap-nhat-${overrides.id}`,
    ...overrides,
  }
}

describe("FollowingUpdatesStream", () => {
  it("renders nothing when there are no public followed campaigns", () => {
    const { html } = renderStream({
      updates: [],
      scannedCampaignCount: 0,
      totalPublicCampaignCount: 0,
      failedCampaignCount: 0,
    })
    expect(html).toBe("")
  })

  it("renders calm empty message when public campaigns exist but have no updates yet", () => {
    const { html, doc } = renderStream({
      updates: [],
      scannedCampaignCount: 3,
      totalPublicCampaignCount: 3,
      failedCampaignCount: 0,
    })
    expect(doc.querySelector("h2")?.textContent).toBe("Cập nhật mới nhất")
    expect(html).toContain("Các chiến dịch công khai bạn đang theo dõi chưa có cập nhật mới.")
    expect(doc.querySelector("ol")).toBeNull()
  })

  it("renders calm error message when every campaign update fetch failed", () => {
    const { html } = renderStream({
      updates: [],
      scannedCampaignCount: 2,
      totalPublicCampaignCount: 2,
      failedCampaignCount: 2,
    })
    expect(html).toContain("Tạm thời không tải được cập nhật mới nhất.")
  })

  it("renders partial failure caveat when surviving campaigns have 0 updates", () => {
    const { html, doc } = renderStream({
      updates: [],
      scannedCampaignCount: 2,
      totalPublicCampaignCount: 2,
      failedCampaignCount: 1,
    })
    expect(html).toContain("Một số chiến dịch khác tạm thời chưa tải được cập nhật.")
    expect(doc.querySelector("ol")).toBeNull()
  })

  it("renders public, unlocked backers-only, and locked backers-only updates while strictly redacting locked excerpts", () => {
    const { html, doc } = renderStream({
      updates: [
        makeUpdate({
          id: UPDATE_PUBLIC,
          title: "Hoàn thành bếp ăn",
          excerpt: '<script>alert("xss")</script> Đã hoàn thành 100% hạng mục.',
        }),
        makeUpdate({
          id: UPDATE_LOCKED,
          title: "Báo cáo chi tiết cho người ủng hộ",
          // Even if a caller passes non-null excerpt on a locked update, the component MUST suppress it.
          excerpt: "SECRET_BACKERS_TEXT_MUST_NEVER_RENDER",
          visibility: "backers",
          locked: true,
        }),
        makeUpdate({
          id: UPDATE_UNLOCKED,
          campaign_type: "back",
          campaign_slug: "den-hoc-thong-minh",
          campaign_title: "Đèn học thông minh",
          title: "Lô hàng đầu tiên đã xuất xưởng",
          excerpt: "Cảm ơn các bạn đồng hành đã ủng hộ dự án.",
          visibility: "backers",
          locked: false,
        }),
      ],
      scannedCampaignCount: 20,
      totalPublicCampaignCount: 25,
      failedCampaignCount: 1,
    })

    // Cap & partial failure notes
    expect(html).toContain("Tổng hợp từ 20 chiến dịch công khai theo dõi gần nhất.")
    expect(html).toContain("Một số chiến dịch tạm thời chưa tải được cập nhật.")

    // XSS check: script text is escaped as plain text, zero <script> elements in DOM
    expect(doc.querySelector("script")).toBeNull()

    const items = [...doc.querySelectorAll("ol > li")]
    expect(items).toHaveLength(3)

    // 1) Public update
    const titleLink = items[0].querySelector(`h3 > a[href="/chien-dich/bep-am-vung-cao#cap-nhat-${UPDATE_PUBLIC}"]`)
    expect(titleLink).not.toBeNull()
    expect(titleLink?.className).toContain("relative z-10")
    const campaignLink = items[0].querySelector('a[href="/chien-dich/bep-am-vung-cao"]')
    expect(campaignLink?.textContent).toBe("Bếp ấm vùng cao")
    expect(campaignLink?.className).toContain("hit-area")
    expect(campaignLink?.querySelector("span")?.className).toContain("truncate")
    expect(items[0].textContent).toContain("Đã hoàn thành 100% hạng mục.")
    expect(items[0].textContent).toContain("Đọc cập nhật")
    expect(items[0].textContent).not.toContain("Chỉ dành cho người ủng hộ")

    // 2) Locked backers-only update: NEVER renders secret body text, actionable copy uses text-fg
    expect(items[1].textContent).toContain("Chỉ dành cho người ủng hộ")
    expect(items[1].textContent).toContain("Xem trên trang chiến dịch")
    expect(items[1].querySelector("p.text-fg")?.textContent).toContain("Nội dung chỉ hiển thị cho người ủng hộ")
    expect(items[1].querySelector(`a[href="/chien-dich/bep-am-vung-cao#cap-nhat-${UPDATE_LOCKED}"]`)).not.toBeNull()
    expect(html).not.toContain("SECRET_BACKERS_TEXT_MUST_NEVER_RENDER")

    // 3) Unlocked backers-only update
    expect(items[2].textContent).toContain("Dành cho người ủng hộ")
    expect(items[2].textContent).not.toContain("Chỉ dành cho người ủng hộ")
    expect(items[2].textContent).toContain("Cảm ơn các bạn đồng hành đã ủng hộ dự án.")
    expect(
      items[2].querySelector(`a[href="/chien-dich/den-hoc-thong-minh#cap-nhat-${UPDATE_UNLOCKED}"]`)
    ).not.toBeNull()
  })

  it("skips updates with invalid slugs or non-UUID ids as defense-in-depth", () => {
    const { html, doc } = renderStream({
      updates: [
        makeUpdate({ id: UPDATE_PUBLIC, campaign_slug: "javascript:alert(1)" }),
        makeUpdate({ id: "not-a-uuid", campaign_slug: "bep-am-vung-cao" }),
        makeUpdate({ id: UPDATE_UNLOCKED, campaign_slug: "bep-am-vung-cao", title: "Hợp lệ" }),
      ],
      scannedCampaignCount: 1,
      totalPublicCampaignCount: 1,
      failedCampaignCount: 0,
    })

    const items = [...doc.querySelectorAll("ol > li")]
    expect(items).toHaveLength(1)
    expect(items[0].textContent).toContain("Hợp lệ")
    expect(html).not.toContain("javascript:")
    expect(html).not.toContain("not-a-uuid")
  })

  it("wraps backers-only and locked update badges inside min-w-0 rows (DOS/Give#1359)", () => {
    const html = renderToStaticMarkup(
      createElement(FollowingUpdatesStream, {
        stream: {
          updates: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              campaign_id: "22222222-2222-4222-8222-222222222222",
              campaign_slug: "xay-truong-ban-may",
              campaign_title: "Xây trường Bản Mây",
              campaign_type: "give",
              title: "Cập nhật riêng tư",
              excerpt: null,
              visibility: "backers",
              locked: true,
              published_at: "2026-12-08T02:00:00Z",
              created_at: "2026-12-08T02:00:00Z",
              href: "/chien-dich/xay-truong-ban-may#cap-nhat-11111111-1111-4111-8111-111111111111",
            },
          ],
          scannedCampaignCount: 1,
          totalPublicCampaignCount: 1,
          failedCampaignCount: 0,
        },
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    const lockedBadge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
      (el) => el.textContent?.trim() === "Chỉ dành cho người ủng hộ"
    )
    expect(lockedBadge).toBeDefined()
    expect(lockedBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(lockedBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(lockedBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
