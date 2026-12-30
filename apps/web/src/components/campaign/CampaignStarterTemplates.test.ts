// @vitest-environment happy-dom
/** Component tests for CampaignStarterTemplates (Give v103C, DOS/Give#1413). */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  CAMPAIGN_STARTER_TEMPLATES,
  type CampaignStarterTemplate,
  type CampaignStarterTemplateId,
  type UserDraftContentInput,
} from "@/lib/campaign-starter-templates"

import { CampaignStarterTemplates } from "./CampaignStarterTemplates"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function renderStrip(props: {
  activeTemplateId?: CampaignStarterTemplateId | null
  currentDraft: UserDraftContentInput
  onApplyTemplate: (template: CampaignStarterTemplate) => void
}) {
  act(() => {
    root.render(createElement(CampaignStarterTemplates, props))
  })
}

function templateButton(id: CampaignStarterTemplateId): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>(`button[data-starter-template-id="${id}"]`)
  expect(btn, `missing starter template button ${id}`).not.toBeNull()
  return btn!
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("CampaignStarterTemplates (Give v103C, DOS/Give#1413)", () => {
  it("renders 4 compact min-h-11 starter buttons using semantic tokens only and applies immediately on an empty draft", () => {
    const onApplyTemplate = vi.fn()
    renderStrip({
      currentDraft: { title: "", summary: "", story: "" },
      onApplyTemplate,
    })

    expect(container.textContent).toContain("Chọn mẫu khởi tạo nhanh")
    const group = container.querySelector('[role="group"]')
    expect(group).not.toBeNull()
    expect(group?.getAttribute("aria-labelledby")).toBeTruthy()
    expect(group?.getAttribute("aria-describedby")).toBeTruthy()
    expect(container.querySelector('[data-slot="infotip-popover"]')).not.toBeNull()

    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button[data-starter-template-id]")]
    expect(buttons).toHaveLength(CAMPAIGN_STARTER_TEMPLATES.length)
    for (const btn of buttons) {
      expect(btn.type).toBe("button")
      expect(btn.className).toContain("min-h-11")
      expect(btn.getAttribute("aria-pressed")).toBe("false")
    }

    // No raw Tailwind palette classes and no primary button inside the strip
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|blue|sky)-/
    )

    // Clicking a template on an empty draft calls onApplyTemplate immediately without confirmation
    act(() => {
      templateButton("highland_meals_scholarship").click()
    })
    expect(onApplyTemplate).toHaveBeenCalledTimes(1)
    expect(onApplyTemplate).toHaveBeenCalledWith(CAMPAIGN_STARTER_TEMPLATES[0])
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(
      CAMPAIGN_STARTER_TEMPLATES[0].label
    )
  })

  it("switches smoothly in 1 click when the current draft is an untouched starter template", () => {
    const first = CAMPAIGN_STARTER_TEMPLATES[0]
    const fourth = CAMPAIGN_STARTER_TEMPLATES[3]
    const onApplyTemplate = vi.fn()

    renderStrip({
      activeTemplateId: first.id,
      currentDraft: { title: first.title, summary: first.summary, story: first.story },
      onApplyTemplate,
    })

    expect(templateButton(first.id).getAttribute("aria-pressed")).toBe("true")
    expect(templateButton(fourth.id).getAttribute("aria-pressed")).toBe("false")

    act(() => {
      templateButton(fourth.id).click()
    })

    expect(onApplyTemplate).toHaveBeenCalledTimes(1)
    expect(onApplyTemplate).toHaveBeenCalledWith(fourth)
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
  })

  it("shows an accessible inline role=group confirmation bar (never window.confirm) when overwriting user-typed content", () => {
    const confirmMock = vi.fn(() => true)
    const originalConfirm = window.confirm
    Object.defineProperty(window, "confirm", { configurable: true, writable: true, value: confirmMock })
    try {
      const onApplyTemplate = vi.fn()

      renderStrip({
        currentDraft: { title: "Xây cầu dân sinh bản Mây", summary: "", story: "" },
        onApplyTemplate,
      })

      act(() => {
        templateButton("medical_hardship_support").click()
      })

      expect(confirmMock).not.toHaveBeenCalled()
      expect(onApplyTemplate).not.toHaveBeenCalled()

      const confirmBar = container.querySelector<HTMLElement>(
        '[role="group"][data-starter-overwrite-confirm="medical_hardship_support"]'
      )
      expect(confirmBar).not.toBeNull()
      expect(confirmBar?.getAttribute("aria-label")).toBe("Xác nhận thay nội dung bằng mẫu khởi tạo nhanh")
      expect(confirmBar?.textContent).toContain("Thay nội dung hiện tại bằng mẫu này?")
      expect(confirmBar?.textContent).toContain(CAMPAIGN_STARTER_TEMPLATES[1].label)

      // Confirmation opens, announces via polite status region, and moves focus to safe Cancel button
      const cancelBtn = container.querySelector<HTMLButtonElement>('[data-starter-confirm-cancel="true"]')!
      expect(cancelBtn.className).toContain("min-h-11")
      expect(document.activeElement).toBe(cancelBtn)
      expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(
        CAMPAIGN_STARTER_TEMPLATES[1].label
      )

      // Cancel keeps user content intact and returns focus to the template button
      act(() => {
        cancelBtn.click()
      })
      expect(onApplyTemplate).not.toHaveBeenCalled()
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      expect(document.activeElement).toBe(templateButton("medical_hardship_support"))

      // Pressing Escape on the outer container cancels cleanly and restores focus
      act(() => {
        templateButton("disaster_emergency_relief").click()
      })
      const outer = container.querySelector<HTMLElement>("[data-campaign-starter-templates]")!
      act(() => {
        outer.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      expect(onApplyTemplate).not.toHaveBeenCalled()
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      expect(document.activeElement).toBe(templateButton("disaster_emergency_relief"))

      // Clearing the draft while confirmation is open permanently resets pending state so retyping never reopens the bar or steals focus
      act(() => {
        templateButton("medical_hardship_support").click()
      })
      expect(container.querySelector("[data-starter-overwrite-confirm]")).not.toBeNull()
      const outsideInput = document.createElement("input")
      container.append(outsideInput)
      outsideInput.focus()
      renderStrip({
        currentDraft: { title: "", summary: "", story: "", goalVnd: null },
        onApplyTemplate,
      })
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      renderStrip({
        currentDraft: { title: "Nội dung mới đang gõ", summary: "", story: "", goalVnd: null },
        onApplyTemplate,
      })
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      expect(document.activeElement).toBe(outsideInput)
      outsideInput.remove()

      // Re-open on user-typed goal alone, confirm applies the template and restores focus to the template button
      renderStrip({
        currentDraft: { title: "", summary: "", story: "", goalVnd: 25_000_000 },
        onApplyTemplate,
      })
      act(() => {
        templateButton("creative_community_project").click()
      })
      const applyBtn = container.querySelector<HTMLButtonElement>('[data-starter-confirm-apply="true"]')!
      expect(applyBtn.className).toContain("min-h-11")
      expect(applyBtn.className).toContain("btn-secondary")
      expect(applyBtn.className).not.toContain("btn-primary")
      act(() => {
        applyBtn.click()
      })
      expect(onApplyTemplate).toHaveBeenCalledTimes(1)
      expect(onApplyTemplate).toHaveBeenCalledWith(CAMPAIGN_STARTER_TEMPLATES[3])
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      expect(document.activeElement).toBe(templateButton("creative_community_project"))
    } finally {
      Object.defineProperty(window, "confirm", { configurable: true, writable: true, value: originalConfirm })
    }
  })
})
