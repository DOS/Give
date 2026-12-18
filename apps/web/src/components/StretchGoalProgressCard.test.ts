import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { formatVnd } from "@/lib/format"

import {
  computeStretchGoalState,
  STRETCH_GOAL_EXPLANATION,
  STRETCH_GOAL_INFOTIP_LABEL,
  STRETCH_GOAL_REACHED_LABEL,
  StretchGoalProgressCard,
} from "./StretchGoalProgressCard"

function parseHtml(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|teal|orange|amber|red)-/

describe("StretchGoalProgressCard (DOS/Give#895)", () => {
  it("renders nothing when stretchGoalAmount is null, invalid, or <= goalAmount", () => {
    const invalidCases: Array<[number, number | null | undefined, number]> = [
      [100_000_000, null, 50_000_000],
      [100_000_000, undefined, 120_000_000],
      [100_000_000, 100_000_000, 120_000_000],
      [100_000_000, 80_000_000, 120_000_000],
      [100_000_000, 0, 120_000_000],
      [100_000_000, -50_000_000, 120_000_000],
      [100_000_000, Number.NaN, 120_000_000],
      [100_000_000, 150_000_000.5, 120_000_000],
      [0, 150_000_000, 120_000_000],
      [-10_000_000, 150_000_000, 120_000_000],
    ]

    for (const [goalAmount, stretchGoalAmount, committedAmount] of invalidCases) {
      expect(computeStretchGoalState(goalAmount, stretchGoalAmount, committedAmount)).toBeNull()
      const html = renderToStaticMarkup(
        createElement(StretchGoalProgressCard, { goalAmount, stretchGoalAmount, committedAmount })
      )
      expect(html).toBe("")
    }
  })

  it("renders a compact motivating preview strip before 100% of base goal without a second progressbar", () => {
    const html = renderToStaticMarkup(
      createElement(StretchGoalProgressCard, {
        goalAmount: 100_000_000,
        stretchGoalAmount: 150_000_000,
        committedAmount: 65_000_000,
      })
    )
    const doc = parseHtml(html)

    const card = doc.querySelector("[data-stretch-goal-card]")
    expect(card).not.toBeNull()
    expect(card?.getAttribute("data-stretch-goal-state")).toBe("preview")
    expect(card?.className).toContain("bg-surface")
    expect(card?.className).toContain("rounded-md")
    expect(card?.className).not.toContain("border")

    const text = card?.textContent?.replace(/\u00a0/g, " ") ?? ""
    expect(text).toContain("Mục tiêu mở rộng: 150.000.000 ₫ — mở khóa sau khi đạt 100% mục tiêu gốc")

    // Must not distract from the primary progress bar before 100%
    expect(doc.querySelector('[role="progressbar"]')).toBeNull()

    // Accessible <InfoTip> toggletip
    const trigger = doc.querySelector('button[data-slot="infotip-trigger"]')
    expect(trigger?.getAttribute("aria-label")).toBe(STRETCH_GOAL_INFOTIP_LABEL)
    expect(trigger?.className).toContain("before:size-11")
    const tooltip = doc.querySelector('[data-slot="infotip-popover"][role="tooltip"]')
    expect(tooltip?.textContent).toBe(STRETCH_GOAL_EXPLANATION)

    // Semantic tokens only, tabular-nums, and zero engineering jargon
    expect(html).toContain("tabular-nums")
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(doc.body.textContent).not.toMatch(/all-or-nothing|stretch goal|zero-custody|append-only/i)
  })

  it("clamps negative or NaN committedAmount cleanly into the pre-100% preview state", () => {
    expect(computeStretchGoalState(100_000_000, 150_000_000, -500_000)).toEqual({
      phase: "preview",
      goalAmount: 100_000_000,
      stretchGoalAmount: 150_000_000,
      committedAmount: 0,
    })
    expect(computeStretchGoalState(100_000_000, 150_000_000, Number.NaN)).toEqual({
      phase: "preview",
      goalAmount: 100_000_000,
      stretchGoalAmount: 150_000_000,
      committedAmount: 0,
    })
  })

  it("elevates into an accessible momentum card between 100% of base goal and stretchGoalAmount", () => {
    const html = renderToStaticMarkup(
      createElement(StretchGoalProgressCard, {
        goalAmount: 100_000_000,
        stretchGoalAmount: 150_000_000,
        committedAmount: 125_000_000,
      })
    )
    const doc = parseHtml(html)

    const card = doc.querySelector("[data-stretch-goal-card]")
    expect(card?.getAttribute("data-stretch-goal-state")).toBe("active")
    expect(card?.className).toContain("bg-accent-soft")
    expect(card?.className).not.toContain("border")

    expect(doc.querySelector("[data-stretch-goal-percent]")?.textContent?.trim()).toBe("50%")
    const remainingText = doc.querySelector("[data-stretch-goal-remaining]")?.textContent?.replace(/\u00a0/g, " ")
    expect(remainingText).toContain("Còn 25.000.000 ₫ để mở khóa mục tiêu mở rộng")

    const bar = doc.querySelector('[role="progressbar"]')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute("aria-valuemin")).toBe("0")
    expect(bar?.getAttribute("aria-valuemax")).toBe("100")
    expect(bar?.getAttribute("aria-valuenow")).toBe("50")
    expect(bar?.getAttribute("aria-valuetext")).toBe("50%")
    expect(bar?.getAttribute("aria-label")).toBe(`Tiến độ mục tiêu mở rộng ${formatVnd(150_000_000)}`)

    const indicator = bar?.querySelector('[data-slot="progress-indicator"]')
    expect(indicator?.className).toContain("bg-accent")
    expect(indicator?.getAttribute("style")).toContain("width:50%")

    expect(html).toContain("tabular-nums")
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(doc.body.textContent).not.toMatch(/all-or-nothing|stretch goal|zero-custody|append-only/i)
  })

  it("handles exact 100% base goal (0% stretch) and 1 VND short of stretch (99%, never falsely 100%)", () => {
    const atBase = computeStretchGoalState(100_000_000, 150_000_000, 100_000_000)
    expect(atBase).toEqual({
      phase: "active",
      goalAmount: 100_000_000,
      stretchGoalAmount: 150_000_000,
      committedAmount: 100_000_000,
      percent: 0,
      remainingAmount: 50_000_000,
    })

    const justShort = computeStretchGoalState(100_000_000, 150_000_000, 149_999_999)
    expect(justShort).toEqual({
      phase: "active",
      goalAmount: 100_000_000,
      stretchGoalAmount: 150_000_000,
      committedAmount: 149_999_999,
      percent: 99,
      remainingAmount: 1,
    })
  })

  it("renders the unlocked 'Đã vượt mục tiêu mở rộng' state at and above stretchGoalAmount", () => {
    const exactHtml = renderToStaticMarkup(
      createElement(StretchGoalProgressCard, {
        goalAmount: 100_000_000,
        stretchGoalAmount: 150_000_000,
        committedAmount: 150_000_000,
      })
    )
    const exactDoc = parseHtml(exactHtml)
    expect(exactDoc.querySelector("[data-stretch-goal-card]")?.getAttribute("data-stretch-goal-state")).toBe("reached")
    expect(exactDoc.body.textContent).toContain(STRETCH_GOAL_REACHED_LABEL)
    expect(exactDoc.querySelector("[data-stretch-goal-percent]")?.textContent?.trim()).toBe("100%")
    expect(exactDoc.querySelector("[data-stretch-goal-status]")?.textContent).toContain(
      "Dự án đã đạt trọn vẹn mốc mục tiêu mở rộng."
    )
    expect(exactDoc.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("100")

    const overHtml = renderToStaticMarkup(
      createElement(StretchGoalProgressCard, {
        goalAmount: 100_000_000,
        stretchGoalAmount: 150_000_000,
        committedAmount: 175_000_000,
      })
    )
    const overDoc = parseHtml(overHtml)
    const card = overDoc.querySelector("[data-stretch-goal-card]")
    expect(card?.getAttribute("data-stretch-goal-state")).toBe("reached")
    expect(card?.className).toContain("bg-primary-soft")
    expect(card?.className).not.toContain("border")
    expect(overDoc.body.textContent).toContain(STRETCH_GOAL_REACHED_LABEL)
    const statusText = overDoc.querySelector("[data-stretch-goal-status]")?.textContent?.replace(/\u00a0/g, " ")
    expect(statusText).toContain("Đã vượt thêm 25.000.000 ₫ so với mốc mở rộng.")

    const bar = overDoc.querySelector('[role="progressbar"]')
    expect(bar?.getAttribute("aria-valuenow")).toBe("100")
    expect(bar?.getAttribute("aria-valuemax")).toBe("100")
    expect(bar?.querySelector('[data-slot="progress-indicator"]')?.className).toContain("bg-primary")
    expect(overHtml).not.toMatch(RAW_PALETTE_CLASS)
  })
})
