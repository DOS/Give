// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { DEMO_CAMPAIGN, SAMPLE_CAMPAIGNS } from "@/lib/demo-campaign"

import { DemoCommentsPanel } from "./DemoCommentsPanel"
import { DemoRecentDonorsCard } from "./DemoRecentDonorsCard"
import { DemoUpdatesPanel } from "./DemoUpdatesPanel"

function assertBadgeWraps(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

describe("Demo panels mobile Badge wrap + min-w-0 guards (DOS/Give#1336)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("wraps supporter badgeLabel and organizer reply authorRole inside min-w-0 containers in DemoCommentsPanel", () => {
    const html = renderToStaticMarkup(
      createElement(DemoCommentsPanel, {
        isBack: false,
        comments: DEMO_CAMPAIGN.comments,
      })
    )
    const host = document.createElement("div")
    host.innerHTML = html

    const commentWithReply = DEMO_CAMPAIGN.comments.find((c) => c.badgeLabel && c.reply)!
    expect(commentWithReply).toBeDefined()

    const supporterBadge = Array.from(host.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === commentWithReply.badgeLabel
    )
    assertBadgeWraps(supporterBadge)
    expect(supporterBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const replyRoleBadge = Array.from(host.querySelectorAll("[data-demo-comment-reply] span")).find(
      (el) => el.textContent?.trim() === commentWithReply.reply!.authorRole
    )
    assertBadgeWraps(replyRoleBadge)
    expect(replyRoleBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
  })

  it("wraps supporters-only update badge in DemoUpdatesPanel both inline and inside the modal dialog", () => {
    const backDataset = SAMPLE_CAMPAIGNS.find((d) => d.updates.some((u) => u.audience === "supporters_only"))!
    expect(backDataset).toBeDefined()

    act(() => {
      root.render(
        createElement(DemoUpdatesPanel, {
          projectTitle: backDataset.overview.shortTitle,
          isBack: true,
          updates: backDataset.updates,
        })
      )
    })

    const inlineSupportersBadge = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Dành riêng người đồng hành"
    )
    assertBadgeWraps(inlineSupportersBadge)
    expect(inlineSupportersBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["max-w-full", "min-w-0", "flex-wrap"])
    )
    expect(inlineSupportersBadge!.parentElement?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const openAllBtn = container.querySelector<HTMLButtonElement>("[data-demo-updates-open-all]")!
    act(() => {
      openAllBtn.click()
    })

    const dialog = document.querySelector("[data-demo-updates-dialog]")!
    expect(dialog).not.toBeNull()
    const modalSupportersBadge = Array.from(dialog.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Dành riêng người đồng hành"
    )
    assertBadgeWraps(modalSupportersBadge)
    expect(modalSupportersBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
  })

  it("adds min-w-0 to DemoRecentDonorsCard and wraps needs_review badge inside Top Donors dialog", () => {
    const reviewRow = {
      ...DEMO_CAMPAIGN.statementRows.find((r) => r.direction === "in")!,
      id: "sim-needs-review-1336",
      reconciliationStatus: "needs_review" as const,
      amountVnd: 999_000_000,
    }

    act(() => {
      root.render(
        createElement(DemoRecentDonorsCard, {
          slug: DEMO_CAMPAIGN.overview.slug,
          projectShortTitle: DEMO_CAMPAIGN.overview.shortTitle,
          isBack: false,
          initialStatementRows: [reviewRow, ...DEMO_CAMPAIGN.statementRows],
        })
      )
    })

    const card = container.querySelector("[data-demo-donors-card]")!
    expect(card.className.split(/\s+/)).toContain("min-w-0")

    const openTopBtn = container.querySelector<HTMLButtonElement>("[data-demo-donors-open-top]")!
    act(() => {
      openTopBtn.click()
    })

    const dialog = document.querySelector("[data-demo-top-donors-dialog]")!
    expect(dialog).not.toBeNull()
    const reviewBadge = Array.from(dialog.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Chờ xác nhận"
    )
    assertBadgeWraps(reviewBadge)
    expect(reviewBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
  })
})
