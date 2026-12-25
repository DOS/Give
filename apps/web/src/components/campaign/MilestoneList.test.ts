// @vitest-environment happy-dom
/**
 * Covers `MilestoneList` (DOS/Give#268, #314, #1175):
 * - Reached badge (`Đã đạt mốc`) and `unlock_note` (`whitespace-pre-line`) when `raisedAmount >= target_amount`
 * - Hidden `unlock_note` on unreached public milestones and preview verification (`Khi đạt mốc:`) when `raisedAmount === null`
 * - Pure `BigInt` progress stepper computation (`computeMilestoneSteps`, `computeSuggestedMilestoneAmount`)
 * - Visual stepper states (`reached`, `active`, `upcoming`), progress bar, remaining VND, and public evidence badges
 * - `MilestonePushButton` client island (`PREFILL_DONATE_AMOUNT_EVENT` dispatch and omission when `canDonate=false`)
 */
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PREFILL_DONATE_AMOUNT_EVENT } from "@/components/VndAmountField"
import type { Milestone } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"

import { computeMilestoneSteps, computeSuggestedMilestoneAmount, MilestoneList } from "./MilestoneList"
import { MilestonePushButton } from "./MilestonePushButton"

const CAMPAIGN = "33333333-3333-4333-8333-333333333333"

const MILESTONES: readonly Milestone[] = [
  {
    id: "ms-1",
    campaign_id: CAMPAIGN,
    title: "Đổ móng phòng học",
    description: "Hoàn thành nền móng bê tông.",
    target_amount: 30_000_000,
    unlock_note: "Công bố biên bản nghiệm thu móng\nKèm ảnh công trường tuần 1.",
    sort_order: 1,
  },
  {
    id: "ms-2",
    campaign_id: CAMPAIGN,
    title: "Lợp mái tôn chống nóng",
    description: "Lắp khung kèo thép và mái tôn.",
    target_amount: 60_000_000,
    unlock_note: "Mở đăng ký tình nguyện viên sơn tường.",
    sort_order: 2,
  },
  {
    id: "ms-3",
    campaign_id: CAMPAIGN,
    title: "Trang bị bàn ghế",
    description: "   ",
    target_amount: 20_000_000,
    unlock_note: "   ",
    sort_order: 3,
  },
]

const ASCENDING_MILESTONES: readonly Milestone[] = [
  {
    id: "step-1",
    campaign_id: CAMPAIGN,
    title: "Khởi công nền móng",
    description: "Đổ bê tông móng.",
    target_amount: 30_000_000,
    unlock_note: "Công bố ảnh nghiệm thu.",
    sort_order: 1,
  },
  {
    id: "step-2",
    campaign_id: CAMPAIGN,
    title: "Dựng khung và lợp mái",
    description: "Hoàn thiện phần thô.",
    target_amount: 60_000_000,
    unlock_note: "Mở đăng ký tình nguyện viên.",
    sort_order: 2,
  },
  {
    id: "step-3",
    campaign_id: CAMPAIGN,
    title: "Trang bị bàn ghế học sinh",
    description: "Mua 20 bộ bàn ghế gỗ.",
    target_amount: 100_000_000,
    unlock_note: "Bàn giao điểm trường.",
    sort_order: 3,
  },
]

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

afterEach(() => {
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

describe("MilestoneList (DOS/Give#268)", () => {
  it("renders nothing when milestones is empty", () => {
    const html = renderToStaticMarkup(createElement(MilestoneList, { milestones: [], raisedAmount: 50_000_000 }))
    expect(html).toBe("")
  })

  it("marks reached milestones (including exact boundary) with 'Đã đạt mốc' and renders non-empty unlock_note with whitespace-pre-line", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneList, { milestones: MILESTONES, raisedAmount: 30_000_000 })
    )
    const doc = parseDoc(html)
    const items = [...doc.querySelectorAll("ol > li")]
    expect(items).toHaveLength(3)

    // Milestone 1: exact boundary (30M === 30M) -> reached badge + unlock_note, no preview prefix.
    expect(items[0].textContent).toContain("Đổ móng phòng học")
    expect(items[0].textContent).toContain(formatVnd(30_000_000))
    expect(items[0].textContent).toContain("Đã đạt mốc")
    expect(items[0].innerHTML).toContain("bg-primary-soft text-primary")
    const unlockP = [...items[0].querySelectorAll("p")].find((p) =>
      p.textContent?.includes("Công bố biên bản nghiệm thu móng")
    )
    expect(unlockP).toBeDefined()
    expect(unlockP?.className).toContain("whitespace-pre-line")
    expect(unlockP?.textContent).toBe("Công bố biên bản nghiệm thu móng\nKèm ảnh công trường tuần 1.")
    expect(items[0].textContent).not.toContain("Khi đạt mốc:")

    // Milestone 2: unreached (30M < 60M) -> no badge and unlock_note stays locked/hidden.
    expect(items[1].textContent).toContain("Lợp mái tôn chống nóng")
    expect(items[1].textContent).toContain(formatVnd(60_000_000))
    expect(items[1].textContent).not.toContain("Đã đạt mốc")
    expect(items[1].textContent).not.toContain("Mở đăng ký tình nguyện viên sơn tường.")
    expect(items[1].textContent).not.toContain("Khi đạt mốc:")

    // Milestone 3: reached (30M >= 20M) with blank description & unlock_note -> badge only, no empty <p>.
    expect(items[2].textContent).toContain("Đã đạt mốc")
    expect(items[2].querySelectorAll("p")).toHaveLength(0)
  })

  it("never marks milestones reached on previews (raisedAmount === null) and prefixes non-empty unlock_note with 'Khi đạt mốc:'", () => {
    const html = renderToStaticMarkup(createElement(MilestoneList, { milestones: MILESTONES, raisedAmount: null }))
    const doc = parseDoc(html)
    const items = [...doc.querySelectorAll("ol > li")]

    expect(html).not.toContain("Đã đạt mốc")

    const previewNote1 = [...items[0].querySelectorAll("p")].find((p) => p.textContent?.includes("Khi đạt mốc:"))
    expect(previewNote1).toBeDefined()
    expect(previewNote1?.className).toContain("whitespace-pre-line")
    expect(previewNote1?.textContent).toContain("Khi đạt mốc: Công bố biên bản nghiệm thu móng")

    const previewNote2 = [...items[1].querySelectorAll("p")].find((p) => p.textContent?.includes("Khi đạt mốc:"))
    expect(previewNote2?.textContent).toBe("Khi đạt mốc: Mở đăng ký tình nguyện viên sơn tường.")

    // Whitespace-only unlock_note produces no preview note.
    expect(items[2].querySelectorAll("p")).toHaveLength(0)
  })

  it("hides both reached badges and preview unlock notes on public pages when totals are unavailable (preview=false, raisedAmount=null)", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneList, { milestones: MILESTONES, raisedAmount: null, preview: false })
    )
    expect(html).not.toContain("Đã đạt mốc")
    expect(html).not.toContain("Khi đạt mốc:")
    expect(html).not.toContain("Công bố biên bản nghiệm thu móng")
    expect(html).toContain("Hoàn thành nền móng bê tông.")
  })

  it("renders per-milestone disbursement & evidence rollups on public pages and hides them on preview (DOS/Give#314)", () => {
    const rollups = [
      {
        milestone_id: MILESTONES[0].id,
        title: MILESTONES[0].title,
        target_amount: MILESTONES[0].target_amount,
        sort_order: 0,
        disbursed_total: 12_500_000,
        disbursement_count: 2,
        evidence_count: 5,
      },
      {
        milestone_id: MILESTONES[1].id,
        title: MILESTONES[1].title,
        target_amount: MILESTONES[1].target_amount,
        sort_order: 1,
        disbursed_total: 0,
        disbursement_count: 0,
        evidence_count: 0,
      },
    ]
    const publicHtml = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: MILESTONES,
        raisedAmount: 25_000_000,
        preview: false,
        rollups,
        statementUrl: "/chien-dich/ban-may/sao-ke?filter=out",
      })
    )
    expect(publicHtml).toContain("Đã giải ngân")
    expect(publicHtml).toContain("2 khoản chi")
    expect(publicHtml).toContain("5 chứng từ công khai")
    expect(publicHtml).toContain("/chien-dich/ban-may/sao-ke?filter=out")
    expect(publicHtml).toContain("Chưa có khoản chi gắn mốc này")

    const previewHtml = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: MILESTONES,
        raisedAmount: null,
        preview: true,
        rollups,
      })
    )
    expect(previewHtml).not.toContain("Đã giải ngân")
    expect(previewHtml).not.toContain("Chưa có khoản chi gắn mốc này")
  })
})

describe("computeMilestoneSteps & computeSuggestedMilestoneAmount (DOS/Give#1175)", () => {
  it("computes reached, active, and upcoming states with exact BigInt arithmetic", () => {
    const steps = computeMilestoneSteps(ASCENDING_MILESTONES, 45_000_000n)
    expect(steps.map((s) => s.status)).toEqual(["reached", "active", "upcoming"])

    expect(steps[0].remainingVnd).toBe(0n)
    expect(steps[0].percent).toBe(100)

    expect(steps[1].remainingVnd).toBe(15_000_000n)
    expect(steps[1].percent).toBe(75)

    expect(steps[2].remainingVnd).toBe(55_000_000n)
    expect(steps[2].percent).toBe(45)
  })

  it("caps active progress at 99% when 1 VND short of target and supports large BigInt totals", () => {
    const largeMilestones: readonly Milestone[] = [
      {
        id: "big-1",
        campaign_id: CAMPAIGN,
        title: "Mốc lớn",
        description: null,
        target_amount: 5_000_000_000_000,
        unlock_note: null,
        sort_order: 1,
      },
    ]
    const steps = computeMilestoneSteps(largeMilestones, 4_999_999_999_999n)
    expect(steps[0].status).toBe("active")
    expect(steps[0].remainingVnd).toBe(1n)
    expect(steps[0].percent).toBe(99)
  })

  it("marks all milestones upcoming when raisedAmount is null and all reached when fully funded", () => {
    const nullSteps = computeMilestoneSteps(ASCENDING_MILESTONES, null)
    expect(nullSteps.every((s) => s.status === "upcoming" && s.remainingVnd === null && s.percent === 0)).toBe(true)

    const doneSteps = computeMilestoneSteps(ASCENDING_MILESTONES, 150_000_000)
    expect(doneSteps.every((s) => s.status === "reached" && s.remainingVnd === 0n && s.percent === 100)).toBe(true)
  })

  it("clamps suggested push amount cleanly to remainingVnd, 200.000 ₫ cap, and minContribution", () => {
    expect(computeSuggestedMilestoneAmount(0n)).toBe(0)
    expect(computeSuggestedMilestoneAmount(-10_000n)).toBe(0)
    expect(computeSuggestedMilestoneAmount(30_000_000n)).toBe(200_000)
    expect(computeSuggestedMilestoneAmount(120_000n)).toBe(120_000)
    expect(computeSuggestedMilestoneAmount(35_000n, 10_000)).toBe(35_000)
    expect(computeSuggestedMilestoneAmount(15_000n, 50_000)).toBe(50_000)
    expect(computeSuggestedMilestoneAmount(30_000_000n, 500_000)).toBe(500_000)
  })
})

describe("MilestoneList visual stepper & proof badges (DOS/Give#1175)", () => {
  it("renders reached, active (with progress bar, remaining VND, and push CTA), and upcoming steps when canDonate=true", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: ASCENDING_MILESTONES,
        raisedAmount: 45_000_000,
        preview: false,
        canDonate: true,
        minContribution: 10_000,
        rollups: [
          {
            milestone_id: "step-1",
            title: ASCENDING_MILESTONES[0].title,
            target_amount: ASCENDING_MILESTONES[0].target_amount,
            sort_order: 1,
            disbursed_total: 25_000_000,
            disbursement_count: 2,
            evidence_count: 4,
          },
        ],
        statementUrl: "/chien-dich/ban-may/sao-ke?filter=out",
      })
    )
    const doc = parseDoc(html)
    const items = [...doc.querySelectorAll("ol > li")]
    expect(items).toHaveLength(3)

    // Step 1: reached + public evidence badge, no push CTA.
    expect(items[0].getAttribute("data-milestone-status")).toBe("reached")
    expect(items[0].getAttribute("aria-current")).toBeNull()
    expect(items[0].querySelector('[data-milestone-proof-badge="step-1"]')?.textContent).toContain(
      "4 chứng từ công khai"
    )
    expect(items[0].textContent).not.toContain("đã xác minh")
    expect(items[0].querySelector("[data-milestone-push-button]")).toBeNull()

    // Step 2: active next milestone with progress bar, exact remaining VND, and 1-tap push CTA.
    expect(items[1].getAttribute("data-milestone-status")).toBe("active")
    expect(items[1].getAttribute("aria-current")).toBe("step")
    expect(items[1].textContent).toContain("Mốc tiếp theo")
    expect(items[1].textContent).toContain(`Còn thiếu ${formatVnd(15_000_000)} để chạm mốc này`)
    expect(items[1].textContent).toContain("75%")
    expect(items[1].querySelector('[role="progressbar"]')).not.toBeNull()

    const pushBtn = items[1].querySelector("[data-milestone-push-button]")
    expect(pushBtn).not.toBeNull()
    expect(pushBtn?.textContent).toBe("Góp phần chạm mốc này")
    expect(pushBtn?.getAttribute("data-suggested-amount")).toBe("200000")

    // Step 3: upcoming neutral dot, no progress bar or push CTA.
    expect(items[2].getAttribute("data-milestone-status")).toBe("upcoming")
    expect(items[2].getAttribute("aria-current")).toBeNull()
    expect(items[2].querySelector('[data-milestone-progress="step-3"]')).toBeNull()
    expect(items[2].querySelector("[data-milestone-push-button]")).toBeNull()
  })

  it("omits MilestonePushButton when canDonate is false or on preview mode", () => {
    const closedHtml = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: ASCENDING_MILESTONES,
        raisedAmount: 45_000_000,
        preview: false,
        canDonate: false,
      })
    )
    expect(closedHtml).not.toContain("data-milestone-push-button")
    expect(closedHtml).not.toContain("Góp phần chạm mốc này")
    expect(parseDoc(closedHtml).body.textContent).toContain(`Còn thiếu ${formatVnd(15_000_000)} để chạm mốc này`)

    const previewHtml = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: ASCENDING_MILESTONES,
        raisedAmount: null,
        preview: true,
        canDonate: true,
      })
    )
    expect(previewHtml).not.toContain("data-milestone-push-button")
    expect(previewHtml).not.toContain("Còn thiếu")
  })

  it("wraps reached, active, and proof-count badges inside min-w-0 milestone headers (DOS/Give#1336)", () => {
    const html = renderToStaticMarkup(
      createElement(MilestoneList, {
        milestones: ASCENDING_MILESTONES,
        raisedAmount: 45_000_000,
        preview: false,
        rollups: [
          {
            milestone_id: "step-1",
            title: ASCENDING_MILESTONES[0].title,
            target_amount: ASCENDING_MILESTONES[0].target_amount,
            sort_order: ASCENDING_MILESTONES[0].sort_order,
            disbursed_total: 25_000_000,
            disbursement_count: 2,
            evidence_count: 5,
          },
        ],
      })
    )
    const doc = parseDoc(html)
    const proofBadge = doc.querySelector('[data-milestone-proof-badge="step-1"]')!
    expect(proofBadge).not.toBeNull()
    expect(proofBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(proofBadge.parentElement?.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(proofBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(proofBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const activeBadge = Array.from(doc.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Mốc tiếp theo"
    )!
    expect(activeBadge).toBeDefined()
    expect(activeBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
  })
})

describe("MilestonePushButton (DOS/Give#1175)", () => {
  it("dispatches PREFILL_DONATE_AMOUNT_EVENT with suggested amount when clicked", async () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    const received: number[] = []
    const onPrefill = (event: Event) => {
      const detail = (event as CustomEvent<{ amount?: number }>).detail
      if (typeof detail?.amount === "number") received.push(detail.amount)
    }
    window.addEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefill)

    try {
      await act(async () => {
        root.render(createElement(MilestonePushButton, { amountVnd: 150_000, milestoneTitle: "Dựng khung và lợp mái" }))
      })

      const button = container.querySelector<HTMLButtonElement>("[data-milestone-push-button]")
      expect(button).not.toBeNull()
      expect(button?.textContent).toBe("Góp phần chạm mốc này")
      expect(button?.getAttribute("aria-label")).toBe("Góp phần chạm mốc này — Dựng khung và lợp mái")

      await act(async () => {
        button?.click()
      })

      expect(received).toEqual([150_000])
    } finally {
      window.removeEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefill)
      await act(async () => {
        root.unmount()
      })
    }
  })

  it("reveals inline #ung-ho details and focuses #donate-amount when DonateSheet trigger is absent", async () => {
    const container = document.createElement("div")
    const donateSection = document.createElement("section")
    donateSection.id = "ung-ho"
    donateSection.scrollIntoView = vi.fn()
    const details = document.createElement("details")
    const input = document.createElement("input")
    input.id = "donate-amount"
    details.appendChild(input)
    donateSection.appendChild(details)
    document.body.appendChild(donateSection)
    document.body.appendChild(container)

    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(createElement(MilestonePushButton, { amountVnd: 200_000, milestoneTitle: "Mốc 2" }))
      })

      const button = container.querySelector<HTMLButtonElement>("[data-milestone-push-button]")
      await act(async () => {
        button?.click()
      })

      expect(details.open).toBe(true)
      expect(donateSection.scrollIntoView).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(input)
    } finally {
      await act(async () => {
        root.unmount()
      })
    }
  })
})
