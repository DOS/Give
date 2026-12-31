// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { MilestoneExecutionTracker } from "./MilestoneExecutionTracker"

function assertWrappedBadge(el: Element | undefined | null, size: "sm" | "md") {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(expect.arrayContaining(["h-auto", "max-w-full", "whitespace-normal"]))
  expect(classes).not.toContain("whitespace-nowrap")
  if (size === "sm") {
    expect(classes).toEqual(expect.arrayContaining(["min-h-6", "py-0.5", "leading-snug"]))
  } else {
    expect(classes).toEqual(expect.arrayContaining(["min-h-7", "py-0.75"]))
  }
}

describe("MilestoneExecutionTracker mobile Badge wrap + min-w-0 (DOS/Give#1348)", () => {
  it("wraps summary and execution-state badges inside min-w-0 flex rows while keeping crisp count badge", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneExecutionTracker, {
        milestones: [
          {
            id: "ms-1",
            stepNumber: 1,
            sortOrder: 1,
            title: "San nền và đổ móng điểm trường Bản Mây",
            description: "Hoàn thành phần nền móng.",
            targetAmount: 50_000_000,
            isVnd: true,
            asset: "VND",
            reached: true,
            executionState: "disbursed",
            fundingPercent: 100,
            remainingToUnlockVnd: 0,
            unlockNote: "Khởi công ngay khi đạt mốc.",
            disbursedVnd: 45_000_000,
            disbursedTargetPercent: 90,
            disbursementCount: 2,
            evidenceCount: 4,
          },
          {
            id: "ms-2",
            stepNumber: 2,
            sortOrder: 2,
            title: "Lợp mái và bàn giao phòng học",
            description: null,
            targetAmount: 100_000_000,
            isVnd: true,
            asset: "VND",
            reached: false,
            executionState: "in_progress",
            fundingPercent: 60,
            remainingToUnlockVnd: 40_000_000,
            unlockNote: null,
            disbursedVnd: 0,
            disbursedTargetPercent: 0,
            disbursementCount: 0,
            evidenceCount: 0,
          },
        ],
        summary: {
          totalCount: 2,
          reachedCount: 1,
          disbursedMilestonesCount: 1,
          totalEvidenceCount: 4,
          nextMilestone: null,
        },
        money: {
          status: "available",
          showMoneyProgress: true,
          asset: "VND",
          isVnd: true,
          goalAmount: 100_000_000,
          raisedVnd: 60_000_000,
          goalProgressPercent: 60,
          disbursedVnd: 45_000_000,
          disbursedSharePercent: 75,
          supportersCount: 42,
          unexplainedOutCount: 0,
          evidenceCount: 4,
          lastStatementAt: "2026-12-20T09:00:00.000Z",
          lastStatementAtText: "20/12/2026",
        },
        statementPath: "/chien-dich/xay-truong/sao-ke",
      })
    )

    const host = document.createElement("div")
    host.innerHTML = html

    const countBadge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === "2 mốc")
    expect(countBadge).toBeDefined()
    expect(countBadge!.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(countBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const summaryBadges = host.querySelector("[data-milestone-summary-badges]")
    expect(summaryBadges?.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))
    const summarySpans = Array.from(summaryBadges!.querySelectorAll("span"))
    expect(summarySpans).toHaveLength(2)
    assertWrappedBadge(summarySpans[0], "md")
    assertWrappedBadge(summarySpans[1], "md")

    for (const label of ["Đã giải ngân", "Mốc kế tiếp"]) {
      const stateBadge = Array.from(host.querySelectorAll("span")).find((el) => el.textContent?.trim() === label)
      assertWrappedBadge(stateBadge, "sm")
      expect(stateBadge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("hides per-milestone ProgressBar and % mục tiêu mốc when showProgressBar is false while keeping unlock status (DOS/Give#1625)", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneExecutionTracker, {
        milestones: [
          {
            id: "ms-1",
            stepNumber: 1,
            sortOrder: 1,
            title: "Mốc 1",
            description: null,
            targetAmount: 50_000_000,
            isVnd: true,
            asset: "VND",
            reached: true,
            executionState: "reached",
            fundingPercent: 100,
            remainingToUnlockVnd: 0,
            unlockNote: null,
            disbursedVnd: 0,
            disbursedTargetPercent: 0,
            disbursementCount: 0,
            evidenceCount: 0,
          },
          {
            id: "ms-2",
            stepNumber: 2,
            sortOrder: 2,
            title: "Mốc 2",
            description: null,
            targetAmount: 100_000_000,
            isVnd: true,
            asset: "VND",
            reached: false,
            executionState: "in_progress",
            fundingPercent: 60,
            remainingToUnlockVnd: 40_000_000,
            unlockNote: null,
            disbursedVnd: 0,
            disbursedTargetPercent: 0,
            disbursementCount: 0,
            evidenceCount: 0,
          },
        ],
        summary: {
          totalCount: 2,
          reachedCount: 1,
          disbursedMilestonesCount: 0,
          totalEvidenceCount: 0,
          nextMilestone: null,
        },
        money: {
          status: "available",
          showMoneyProgress: true,
          asset: "VND",
          isVnd: true,
          goalAmount: 100_000_000,
          raisedVnd: 60_000_000,
          goalProgressPercent: 60,
          disbursedVnd: 0,
          disbursedSharePercent: 0,
          supportersCount: 42,
          unexplainedOutCount: 0,
          evidenceCount: 0,
          lastStatementAt: null,
          lastStatementAtText: null,
        },
        statementPath: "/chien-dich/xay-truong/sao-ke",
        showProgressBar: false,
      })
    )

    const host = document.createElement("div")
    host.innerHTML = html
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    expect(host.textContent).not.toContain("% mục tiêu mốc")
    expect(host.textContent).toContain("Đã đạt ngưỡng mở khóa")
    expect(host.textContent).toContain("Còn thiếu")
  })
})
