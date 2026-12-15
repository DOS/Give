// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { evaluateCampaignReadiness, MIN_STORY_LENGTH } from "@/lib/campaign-readiness"

import { CampaignReadinessCard } from "./CampaignReadinessCard"

const NOW = new Date("2026-12-01T00:00:00.000Z")

describe("CampaignReadinessCard 4-stage stepper & checklist (DOS/Give#732)", () => {
  it("renders the 4-stage macro stepper with jump links, InfoTip, and item checklist for an owner", () => {
    const readiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: null,
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: null,
        cover: null,
      },
      isOwner: true,
      accounts: {
        bound: null,
        boundUnusable: null,
        submitBlocked: "Chưa gắn tài khoản.",
      },
      now: NOW,
    })

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(createElement(CampaignReadinessCard, { readiness, isOwner: true }))

    const card = doc.querySelector("#readiness")!
    expect(card).not.toBeNull()
    expect(card.querySelector("#readiness_overview_tip")?.getAttribute("data-slot")).toBe("infotip-popover")

    const stages = [...card.querySelectorAll("[data-readiness-stages] > li")]
    expect(stages).toHaveLength(4)
    expect(
      stages.map((li) => ({
        id: li.getAttribute("data-readiness-stage"),
        status: li.getAttribute("data-stage-status"),
        current: li.getAttribute("aria-current"),
        href: li.querySelector("a")?.getAttribute("href"),
      }))
    ).toEqual([
      { id: "profile_verification", status: "complete", current: null, href: "#receiving-account" },
      { id: "vietqr_account", status: "current", current: "step", href: "#receiving-account" },
      { id: "content_milestones", status: "upcoming", current: null, href: "#category_id" },
      { id: "submit_review", status: "upcoming", current: null, href: "#status" },
    ])

    // No nested .card inside .card
    expect(card.querySelectorAll(".card")).toHaveLength(0)

    const itemLinks = [...card.querySelectorAll("[data-readiness-items] a[href^='#']")].map((a) =>
      a.getAttribute("href")
    )
    expect(itemLinks).toEqual(["#category_id", "#receiving-account", "#cover-image"])
  })

  it("renders non-link owner stages for a co-organizer editor so owner-only anchors are never linked", () => {
    const readiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: "cat-1",
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: "media-1",
        cover: { storage_path: "campaigns/c1/cover.webp" },
      },
      isOwner: false,
      accounts: null,
      now: NOW,
    })

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(createElement(CampaignReadinessCard, { readiness, isOwner: false }))

    const card = doc.querySelector("#readiness")!
    expect(card.querySelector('a[href="#receiving-account"]')).toBeNull()
    expect(card.querySelector('a[href="#status"]')).toBeNull()
    const stageLinks = [...card.querySelectorAll("[data-readiness-stages] a")].map((a) => a.getAttribute("href"))
    expect(stageLinks).toEqual(["#content"])
  })
})
