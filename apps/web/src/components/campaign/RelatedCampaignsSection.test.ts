// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { RelatedCampaignsSection } from "@/components/campaign/RelatedCampaignsSection"
import type { CampaignStatus } from "@/lib/campaigns"
import type { RelatedCampaignItem } from "@/lib/related-campaigns"

function itemFixture(
  id: string,
  overrides: Partial<RelatedCampaignItem["campaign"]> = {},
  raised = 25_000_000,
  people = 12
): RelatedCampaignItem {
  return {
    campaign: {
      id,
      slug: `slug-${id}`,
      type: "give",
      title: `Chiến dịch ${id}`,
      goal_amount: 100_000_000,
      starts_at: null,
      ends_at: "2099-12-31T00:00:00.000Z",
      status: "live",
      prelaunch_public: false,
      display_options: { progress_bar: true, backers_count: true, time_remaining: true },
      cover: null,
      organizer: {
        display_name: "Quỹ Ánh Sáng",
        kind: "organization",
        verification_status: "verified",
        handle: "quy-anh-sang",
      },
      ...overrides,
    },
    raised,
    people,
  }
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

describe("RelatedCampaignsSection (DOS/Give#394)", () => {
  it("renders nothing when items is empty, contains only non-live campaigns, or currentStatus is halted/non-public", () => {
    expect(
      renderToStaticMarkup(
        createElement(RelatedCampaignsSection, {
          items: [],
          currentStatus: "live",
          currentType: "give",
          categoryName: "Giáo dục",
        })
      )
    ).toBe("")

    const nonLiveStatuses: CampaignStatus[] = ["approved", "draft", "succeeded", "suspended", "cancelled"]
    expect(
      renderToStaticMarkup(
        createElement(RelatedCampaignsSection, {
          items: nonLiveStatuses.map((status, i) => itemFixture(`nl-${i}`, { status })),
          currentStatus: "live",
          currentType: "give",
        })
      )
    ).toBe("")

    for (const blockedStatus of ["draft", "in_review", "changes_requested", "suspended", "cancelled"] as const) {
      expect(
        renderToStaticMarkup(
          createElement(RelatedCampaignsSection, {
            items: [itemFixture("live-1")],
            currentStatus: blockedStatus,
            currentType: "give",
          })
        )
      ).toBe("")
    }
  })

  it("renders a 3-column CampaignCard grid, live context heading, print:hidden, and min-h-11 CTA", () => {
    const html = renderToStaticMarkup(
      createElement(RelatedCampaignsSection, {
        items: [itemFixture("1"), itemFixture("2"), itemFixture("3")],
        currentStatus: "live",
        currentType: "give",
        categoryName: "Giáo dục",
      })
    )
    const doc = parseDoc(html)

    const section = doc.querySelector("section#chien-dich-lien-quan")
    expect(section).not.toBeNull()
    expect(section?.getAttribute("aria-labelledby")).toBe("chien-dich-lien-quan-heading")
    expect(section?.className).toContain("border-t")
    expect(section?.className).toContain("border-border")
    expect(section?.className).toContain("print:hidden")

    expect(doc.querySelector("h2#chien-dich-lien-quan-heading")?.textContent).toBe("Chiến dịch liên quan đang gây quỹ")
    expect(section?.textContent).toContain("Ưu tiên các chiến dịch cùng danh mục Giáo dục đang mở trên Give.")

    const cta = section?.querySelector('a[href="/chien-dich"]')
    expect(cta?.textContent).toBe("Khám phá thêm chiến dịch →")
    expect(cta?.className).toContain("min-h-11")
    expect(cta?.className).toContain("sm:whitespace-nowrap")
    expect(cta?.className).not.toMatch(/(?:^|\s)whitespace-nowrap(?:\s|$)/)

    const grid = section?.querySelector(".grid")
    expect(grid?.className).toContain("sm:grid-cols-2")
    expect(grid?.className).toContain("lg:grid-cols-3")

    const cards = section?.querySelectorAll("article") ?? []
    expect(cards).toHaveLength(3)
    expect(grid?.children).toHaveLength(3)
    for (const card of cards) {
      expect(card.parentElement).toBe(grid)
      const cardClasses = card.className.split(/\s+/)
      expect(cardClasses).toContain("row-span-5")
      expect(cardClasses).toContain("grid-rows-subgrid")
      expect(cardClasses).toContain("gap-y-0")
    }
    expect(cards[0]?.querySelector("h3 a")?.getAttribute("href")).toBe("/chien-dich/slug-1")
    expect(cards[1]?.querySelector("h3 a")?.getAttribute("href")).toBe("/chien-dich/slug-2")
    expect(cards[2]?.querySelector("h3 a")?.getAttribute("href")).toBe("/chien-dich/slug-3")
  })

  it.each(["succeeded", "closed", "failed", "settling"] as const)(
    "renders ended-campaign retention copy on %s campaigns (give and back)",
    (status) => {
      const giveDoc = parseDoc(
        renderToStaticMarkup(
          createElement(RelatedCampaignsSection, {
            items: [itemFixture("1")],
            currentStatus: status,
            currentType: "give",
            categoryName: "Y tế",
          })
        )
      )
      expect(giveDoc.querySelector("h2")?.textContent).toBe("Các chiến dịch đang gây quỹ khác")
      expect(giveDoc.body.textContent).toContain("Chiến dịch này không còn nhận ủng hộ.")

      const backDoc = parseDoc(
        renderToStaticMarkup(
          createElement(RelatedCampaignsSection, {
            items: [itemFixture("1", { type: "back" })],
            currentStatus: status,
            currentType: "back",
          })
        )
      )
      expect(backDoc.querySelector("h2")?.textContent).toBe("Các chiến dịch đang gây quỹ khác")
      expect(backDoc.body.textContent).toContain("Dự án này không còn nhận cam kết.")
    }
  )

  it("renders type-accurate pre-launch copy for give and back, and strips non-live cards defensively", () => {
    const giveHtml = renderToStaticMarkup(
      createElement(RelatedCampaignsSection, {
        items: [
          itemFixture("live-1", { status: "live", title: "Chiến dịch đang mở" }),
          itemFixture("draft-leak", { status: "draft", title: "Bản nháp bí mật" }),
        ],
        currentStatus: "approved",
        currentType: "give",
        categoryName: "<script>alert(1)</script>",
      })
    )
    const giveDoc = parseDoc(giveHtml)

    expect(giveDoc.querySelector("h2")?.textContent).toBe("Chiến dịch liên quan đang gây quỹ")
    expect(giveDoc.body.textContent).toContain("Trong lúc chờ mở nhận ủng hộ")
    expect(giveDoc.querySelectorAll("article")).toHaveLength(1)
    expect(giveDoc.body.textContent).toContain("Chiến dịch đang mở")
    expect(giveDoc.body.textContent).not.toContain("Bản nháp bí mật")
    expect(giveDoc.querySelector("script")).toBeNull()

    const backDoc = parseDoc(
      renderToStaticMarkup(
        createElement(RelatedCampaignsSection, {
          items: [itemFixture("live-1", { status: "live" })],
          currentStatus: "approved",
          currentType: "back",
        })
      )
    )
    expect(backDoc.body.textContent).toContain("Trong lúc chờ mở nhận cam kết")

    const noCatLiveDoc = parseDoc(
      renderToStaticMarkup(
        createElement(RelatedCampaignsSection, {
          items: [itemFixture("live-1", { status: "live" })],
          currentStatus: "live",
          currentType: "back",
          categoryName: null,
        })
      )
    )
    expect(noCatLiveDoc.body.textContent).toContain("Các chiến dịch công khai khác đang gây quỹ trên Give.")
  })
})
