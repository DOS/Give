// @vitest-environment happy-dom
/** Component tests for CampaignStarterTemplates (Give v103C, DOS/Give#1413). */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  CAMPAIGN_STARTER_TEMPLATES,
  getCampaignStarterTemplate,
  getStarterTemplatesByType,
  type CampaignStarterTemplate,
  type CampaignStarterTemplateId,
  type UserDraftContentInput,
} from "@/lib/campaign-starter-templates"
import type { CampaignType } from "@/lib/campaigns"

import { CampaignStarterTemplates } from "./CampaignStarterTemplates"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function renderStrip(props: {
  activeTemplateId?: CampaignStarterTemplateId | null
  defaultGroup?: CampaignType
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

function groupTab(type: CampaignType): HTMLButtonElement {
  const tab = container.querySelector<HTMLButtonElement>(`button[role="tab"][data-starter-group-tab="${type}"]`)
  expect(tab, `missing starter group tab ${type}`).not.toBeNull()
  return tab!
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

describe("CampaignStarterTemplates (Give v103C, DOS/Give#1413; Give v139A, DOS/Give#1808)", () => {
  it("defaults to the crowdfunding tab (6 templates), supports accessible tab switching to charity (3 templates), uses semantic tokens only, and applies immediately on an empty draft", () => {
    const onApplyTemplate = vi.fn()
    renderStrip({
      currentDraft: { title: "", summary: "", story: "" },
      onApplyTemplate,
    })

    expect(container.textContent).toContain("Chọn mẫu khởi tạo nhanh")
    expect(container.textContent).not.toContain("\u2014")

    const tablist = container.querySelector('[role="tablist"]')
    expect(tablist).not.toBeNull()
    expect(tablist?.getAttribute("aria-label")).toBe("Nhóm mẫu khởi tạo chiến dịch")

    const backTab = groupTab("back")
    const giveTab = groupTab("give")
    expect(backTab.getAttribute("aria-selected")).toBe("true")
    expect(giveTab.getAttribute("aria-selected")).toBe("false")
    expect(backTab.textContent).toContain("Gọi vốn cộng đồng (6)")
    expect(giveTab.textContent).toContain("Từ thiện (3)")
    expect(backTab.className).toContain("min-h-11")
    expect(giveTab.className).toContain("min-h-11")
    expect(backTab.hasAttribute("aria-controls")).toBe(false)
    expect(giveTab.hasAttribute("aria-controls")).toBe(false)

    const backPanel = container.querySelector<HTMLElement>('[role="tabpanel"][data-starter-group-panel="back"]')!
    const givePanel = container.querySelector<HTMLElement>('[role="tabpanel"][data-starter-group-panel="give"]')!
    expect(backPanel.hidden).toBe(false)
    expect(givePanel.hidden).toBe(true)

    const group = backPanel.querySelector('[role="group"]')
    expect(group).not.toBeNull()
    expect(group?.getAttribute("aria-labelledby")).toBe(backTab.id)
    expect(group?.getAttribute("aria-describedby")).toBeTruthy()
    expect(container.querySelector('[data-slot="infotip-popover"]')).not.toBeNull()

    const visibleBackButtons = [...backPanel.querySelectorAll<HTMLButtonElement>("button[data-starter-template-id]")]
    expect(visibleBackButtons).toHaveLength(getStarterTemplatesByType("back").length)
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

    // Clicking a crowdfunding template on an empty draft applies immediately
    const boardgame = getCampaignStarterTemplate("vn_boardgame_book")!
    act(() => {
      templateButton("vn_boardgame_book").click()
    })
    expect(onApplyTemplate).toHaveBeenCalledTimes(1)
    expect(onApplyTemplate).toHaveBeenCalledWith(boardgame)
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(boardgame.label)

    // ArrowRight on tablist selects and focuses the charity tab (selection follows focus)
    act(() => {
      backTab.focus()
      backTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(giveTab.getAttribute("aria-selected")).toBe("true")
    expect(backTab.getAttribute("aria-selected")).toBe("false")
    expect(document.activeElement).toBe(giveTab)
    expect(givePanel.hidden).toBe(false)
    expect(backPanel.hidden).toBe(true)
    expect(givePanel.querySelectorAll("button[data-starter-template-id]")).toHaveLength(
      getStarterTemplatesByType("give").length
    )
  })

  it("opens the charity tab automatically when activeTemplateId is a give template and switches smoothly when untouched", () => {
    const highland = getCampaignStarterTemplate("highland_meals_scholarship")!
    const creative = getCampaignStarterTemplate("creative_community_project")!
    const onApplyTemplate = vi.fn()

    renderStrip({
      activeTemplateId: highland.id,
      currentDraft: { title: highland.title, summary: highland.summary, story: highland.story },
      onApplyTemplate,
    })

    expect(groupTab("give").getAttribute("aria-selected")).toBe("true")
    expect(groupTab("back").getAttribute("aria-selected")).toBe("false")
    expect(templateButton(highland.id).getAttribute("aria-pressed")).toBe("true")

    act(() => {
      groupTab("back").click()
    })
    expect(templateButton(creative.id).getAttribute("aria-pressed")).toBe("false")
    act(() => {
      templateButton(creative.id).click()
    })

    expect(onApplyTemplate).toHaveBeenCalledTimes(1)
    expect(onApplyTemplate).toHaveBeenCalledWith(creative)
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
  })

  it("syncs the active tab with defaultGroup when campaign type changes even after manual tab browsing", () => {
    const onApplyTemplate = vi.fn()
    renderStrip({
      defaultGroup: "back",
      currentDraft: { title: "", summary: "", story: "" },
      onApplyTemplate,
    })
    expect(groupTab("back").getAttribute("aria-selected")).toBe("true")

    act(() => {
      groupTab("give").click()
    })
    expect(groupTab("give").getAttribute("aria-selected")).toBe("true")

    renderStrip({
      defaultGroup: "give",
      currentDraft: { title: "", summary: "", story: "" },
      onApplyTemplate,
    })
    expect(groupTab("give").getAttribute("aria-selected")).toBe("true")

    act(() => {
      groupTab("back").click()
    })
    expect(groupTab("back").getAttribute("aria-selected")).toBe("true")

    renderStrip({
      defaultGroup: "back",
      currentDraft: { title: "Nội dung người dùng tự gõ", summary: "", story: "" },
      onApplyTemplate,
    })
    expect(groupTab("back").getAttribute("aria-selected")).toBe("true")
    act(() => {
      templateButton("vn_boardgame_book").click()
    })
    expect(container.querySelector('[role="group"][data-starter-overwrite-confirm="vn_boardgame_book"]')).not.toBeNull()

    // Changing defaultGroup while confirmation is open resets both tab and pending overwrite bar
    renderStrip({
      defaultGroup: "give",
      currentDraft: { title: "Nội dung người dùng tự gõ", summary: "", story: "" },
      onApplyTemplate,
    })
    expect(groupTab("give").getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
  })

  it("shows an accessible inline role=group confirmation bar (never window.confirm) when overwriting user-typed content", () => {
    const confirmMock = vi.fn(() => true)
    const originalConfirm = window.confirm
    Object.defineProperty(window, "confirm", { configurable: true, writable: true, value: confirmMock })
    try {
      const medical = getCampaignStarterTemplate("medical_hardship_support")!
      const creative = getCampaignStarterTemplate("creative_community_project")!
      const onApplyTemplate = vi.fn()

      renderStrip({
        currentDraft: { title: "Xây cầu dân sinh bản Mây", summary: "", story: "" },
        onApplyTemplate,
      })

      act(() => {
        groupTab("give").click()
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
      expect(confirmBar?.textContent).toContain(medical.label)

      // Confirmation opens, announces via polite status region, and moves focus to safe Cancel button
      const cancelBtn = container.querySelector<HTMLButtonElement>('[data-starter-confirm-cancel="true"]')!
      expect(cancelBtn.className).toContain("min-h-11")
      expect(document.activeElement).toBe(cancelBtn)
      expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(medical.label)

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

      // Re-open on user-typed goal alone, switch to crowdfunding tab, confirm applies the template and restores focus to the template button
      renderStrip({
        currentDraft: { title: "", summary: "", story: "", goalVnd: 25_000_000 },
        onApplyTemplate,
      })
      act(() => {
        groupTab("back").click()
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
      expect(onApplyTemplate).toHaveBeenCalledWith(creative)
      expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
      expect(document.activeElement).toBe(templateButton("creative_community_project"))
    } finally {
      Object.defineProperty(window, "confirm", { configurable: true, writable: true, value: originalConfirm })
    }
  })
})
