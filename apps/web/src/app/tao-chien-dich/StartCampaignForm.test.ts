// @vitest-environment happy-dom
/** StartCampaignForm template selection, keyboard navigation, and Step 1 preview pre-fill (DOS/Give#338 & #761). */
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CAMPAIGN_TEMPLATES, getCampaignTemplate } from "@/lib/campaign-templates"
import { newCampaignSchema } from "@/lib/validation"

import {
  buildLaunchLoginHref,
  buildLaunchReturnPath,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  parseLaunchDraftSearchParams,
} from "./launch-draft"
import { PublicLaunchStepPreview } from "./PublicLaunchStepPreview"
import { StartCampaignForm, type StartCampaignInitialDraft } from "./StartCampaignForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function renderForm(initialDraft?: StartCampaignInitialDraft) {
  act(() => {
    root.render(createElement(StartCampaignForm, { action: async () => null, initialDraft }))
  })
}

function templateRadio(id: string) {
  const el = container.querySelector<HTMLButtonElement>(`button[role="radio"][data-template-id="${id}"]`)
  expect(el, `missing template radio ${id}`).toBeTruthy()
  return el!
}

function typeRadio(value: "give" | "back") {
  const el = container.querySelector<HTMLInputElement>(`input[type="radio"][name="type"][value="${value}"]`)
  expect(el, `missing type radio ${value}`).toBeTruthy()
  return el!
}

function titleInput() {
  return container.querySelector<HTMLInputElement>("#title")!
}

function goalInput() {
  return container.querySelector<HTMLInputElement>("#goal_amount")!
}

function templateHiddenInput() {
  return container.querySelector<HTMLInputElement>('input[type="hidden"][name="template_id"]')!
}

function setInputValue(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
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
})

describe("StartCampaignForm (DOS/Give#338 & #761)", () => {
  it("defaults to the blank template with give checked, empty goal, and hidden template_id=blank", () => {
    renderForm()

    const radiogroup = container.querySelector('[role="radiogroup"]')
    expect(radiogroup).toBeTruthy()
    expect(radiogroup?.getAttribute("aria-labelledby")).toBe("template_picker_label")
    expect(radiogroup?.getAttribute("aria-describedby")).toBe("template_hint")
    expect(container.querySelector("#template_hint")?.getAttribute("data-slot")).toBe("infotip-popover")

    const buttons = container.querySelectorAll('button[role="radio"]')
    expect(buttons).toHaveLength(CAMPAIGN_TEMPLATES.length)
    expect(templateRadio("blank").getAttribute("aria-checked")).toBe("true")
    expect(templateRadio("blank").tabIndex).toBe(0)
    expect(templateRadio("medical_emergency").getAttribute("aria-checked")).toBe("false")
    expect(templateRadio("medical_emergency").tabIndex).toBe(-1)

    expect(templateHiddenInput().value).toBe("blank")
    expect(typeRadio("give").checked).toBe(true)
    expect(typeRadio("back").checked).toBe(false)
    expect(goalInput().value).toBe("")
    expect(goalInput().placeholder).toBe("50.000.000")
    expect(titleInput().getAttribute("placeholder")).toBeNull()
    expect(container.querySelector("#title_hint")).toBeNull()
    expect(container.querySelector("#goal_amount_hint")).toBeNull()
  })

  it("pre-fills type, parseable goal_amount, title placeholder/hint, and template_id when selecting templates while preserving user title", () => {
    renderForm()

    setInputValue(titleInput(), "Dự án thư viện cho em")

    act(() => templateRadio("creative_product").click())
    expect(templateHiddenInput().value).toBe("creative_product")
    expect(templateRadio("creative_product").getAttribute("aria-checked")).toBe("true")
    expect(templateRadio("blank").getAttribute("aria-checked")).toBe("false")
    expect(typeRadio("back").checked).toBe(true)
    expect(typeRadio("give").checked).toBe(false)
    expect(goalInput().value).toBe("80.000.000")
    expect(titleInput().value).toBe("Dự án thư viện cho em")
    expect(titleInput().placeholder).toBe(getCampaignTemplate("creative_product")!.titlePlaceholder)
    expect(titleInput().getAttribute("aria-describedby")).toBe("title_hint")
    expect(container.querySelector("#title_hint")?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(container.querySelector("#title_hint")?.textContent).toContain("Sản phẩm & Dự án sáng tạo")
    expect(goalInput().getAttribute("aria-describedby")).toBe("goal_amount_hint")
    expect(container.querySelector("#goal_amount_hint")?.getAttribute("data-slot")).toBe("infotip-popover")

    const parsed = newCampaignSchema.safeParse({
      type: typeRadio("back").checked ? "back" : "give",
      title: titleInput().value,
      goal_amount: goalInput().value,
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data).toEqual({
        type: "back",
        title: "Dự án thư viện cho em",
        goal_amount: 80_000_000,
      })
    }

    act(() => templateRadio("medical_emergency").click())
    expect(templateHiddenInput().value).toBe("medical_emergency")
    expect(typeRadio("give").checked).toBe(true)
    expect(goalInput().value).toBe("100.000.000")
    expect(titleInput().value).toBe("Dự án thư viện cho em")
    expect(titleInput().placeholder).toBe(getCampaignTemplate("medical_emergency")!.titlePlaceholder)

    // Returning to blank clears the untouched template goal while keeping the user's title.
    act(() => templateRadio("blank").click())
    expect(templateHiddenInput().value).toBe("blank")
    expect(typeRadio("give").checked).toBe(true)
    expect(goalInput().value).toBe("")
    expect(titleInput().value).toBe("Dự án thư viện cho em")
    expect(titleInput().getAttribute("placeholder")).toBeNull()
    expect(container.querySelector("#title_hint")).toBeNull()
  })

  it("preserves a custom goal amount when returning to blank and resets incompatible templates to blank when switching campaign type (DOS/Give#353)", () => {
    renderForm()

    act(() => templateRadio("medical_emergency").click())
    expect(goalInput().value).toBe("100.000.000")

    setInputValue(goalInput(), "125.000.000")
    act(() => templateRadio("blank").click())
    expect(goalInput().value).toBe("125.000.000")

    act(() => templateRadio("education_community").click())
    expect(typeRadio("give").checked).toBe(true)
    expect(goalInput().value).toBe("50.000.000")

    // User manually switches campaign type to back after choosing a give template:
    // template resets to blank so mismatched funding-model FAQs are never submitted,
    // while keeping the user's chosen type and typed values intact.
    setInputValue(goalInput(), "75.000.000")
    act(() => typeRadio("back").click())
    expect(typeRadio("back").checked).toBe(true)
    expect(templateHiddenInput().value).toBe("blank")
    expect(templateRadio("blank").getAttribute("aria-checked")).toBe("true")
    expect(goalInput().value).toBe("75.000.000")

    // Same in reverse: switching a back template with an untouched suggested goal
    // to give resets template_id to blank and clears the untouched suggested goal.
    act(() => templateRadio("creative_product").click())
    expect(typeRadio("back").checked).toBe(true)
    expect(templateHiddenInput().value).toBe("creative_product")
    expect(goalInput().value).toBe("80.000.000")
    act(() => typeRadio("give").click())
    expect(typeRadio("give").checked).toBe(true)
    expect(templateHiddenInput().value).toBe("blank")
    expect(templateRadio("blank").getAttribute("aria-checked")).toBe("true")
    expect(goalInput().value).toBe("")
  })

  it("preserves pre-hydration edits to type, title, and goal_amount across React hydration", () => {
    act(() => root.unmount())
    const ssrContainer = document.createElement("div")
    ssrContainer.innerHTML = renderToString(createElement(StartCampaignForm, { action: async () => null }))
    document.body.append(ssrContainer)

    try {
      const preBack = ssrContainer.querySelector<HTMLInputElement>('input[type="radio"][name="type"][value="back"]')!
      const preTitle = ssrContainer.querySelector<HTMLInputElement>("#title")!
      const preGoal = ssrContainer.querySelector<HTMLInputElement>("#goal_amount")!
      preBack.checked = true
      preTitle.value = "Dự án gõ trước khi hydrate"
      preGoal.value = "90.000.000"

      let hydratedRoot: Root
      act(() => {
        hydratedRoot = hydrateRoot(ssrContainer, createElement(StartCampaignForm, { action: async () => null }))
      })

      expect(
        ssrContainer.querySelector<HTMLInputElement>('input[type="radio"][name="type"][value="back"]')!.checked
      ).toBe(true)
      expect(ssrContainer.querySelector<HTMLInputElement>("#title")!.value).toBe("Dự án gõ trước khi hydrate")
      expect(ssrContainer.querySelector<HTMLInputElement>("#goal_amount")!.value).toBe("90.000.000")

      act(() => hydratedRoot.unmount())
    } finally {
      ssrContainer.remove()
      root = createRoot(container)
    }
  })

  it("supports keyboard arrow, Home, and End navigation with roving tabindex across template cards", () => {
    renderForm()

    const blankBtn = templateRadio("blank")
    act(() => {
      blankBtn.focus()
      blankBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(templateHiddenInput().value).toBe("medical_emergency")
    expect(document.activeElement).toBe(templateRadio("medical_emergency"))
    expect(templateRadio("medical_emergency").tabIndex).toBe(0)
    expect(blankBtn.tabIndex).toBe(-1)

    act(() => {
      templateRadio("medical_emergency").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    })
    expect(templateHiddenInput().value).toBe("creative_product")
    expect(document.activeElement).toBe(templateRadio("creative_product"))
    expect(typeRadio("back").checked).toBe(true)

    act(() => {
      templateRadio("creative_product").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    expect(templateHiddenInput().value).toBe("relief_environment")
    expect(document.activeElement).toBe(templateRadio("relief_environment"))
    expect(typeRadio("give").checked).toBe(true)

    act(() => {
      templateRadio("relief_environment").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    })
    expect(templateHiddenInput().value).toBe("blank")
    expect(document.activeElement).toBe(templateRadio("blank"))
  })

  it("embeds CampaignPreflightAssistant reactively on template/typing with zero network calls and non-submitting Apply/Undo (DOS/Give#632)", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          scope: "full_owner",
          local: { score: 68, tier: "needs_polish", checks: [], riskHighlightsVi: [], parsedGoalVnd: "100000000" },
          screening: {
            riskScore: 10,
            riskLevel: "low",
            dosafeStatus: "skipped",
            dosafeSummaryVi: "Chưa có thực thể đối chiếu.",
            signals: [],
          },
          coach: {
            provider: "dosclaw",
            model: "dosclaw:give-coach",
            coachSummaryVi: "Tiêu đề có thể rõ hơn.",
            improvedTitle: "Chung tay hỗ trợ viện phí phẫu thuật cho bé Minh Anh tại Bệnh viện Nhi đồng",
            improvedSummary: null,
            polishedStoryOutline: null,
            suggestedMilestones: [],
            topFixesVi: ["Bổ sung thời hạn tiếp nhận."],
          },
          disclaimerVi: "Chỉ mang tính tham khảo.",
          checkedAt: "2026-12-13T10:00:00.000Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    })

    const submitSpy = vi.fn()
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action: async () => {
            submitSpy()
            return null
          },
          fetchImpl: fetchMock,
        })
      )
    })

    const assistant = container.querySelector("[data-campaign-preflight-assistant]")
    expect(assistant).not.toBeNull()
    expect(assistant?.getAttribute("data-preflight-surface")).toBe("create")

    const initialScore = Number.parseInt(assistant?.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)

    // Selecting a template & typing title updates readiness score locally with ZERO network calls
    act(() => templateRadio("medical_emergency").click())
    setInputValue(titleInput(), "Hỗ trợ phẫu thuật cho bé Minh Anh")
    const updatedScore = Number.parseInt(assistant?.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)
    expect(updatedScore).toBeGreaterThan(initialScore)
    expect(fetchMock).not.toHaveBeenCalled()

    // Sole .btn-primary in the form remains "Tạo bản nháp"
    const primaryButtons = container.querySelectorAll(".btn-primary")
    expect(primaryButtons).toHaveLength(1)
    expect(primaryButtons[0]?.textContent).toContain("Tạo bản nháp")

    // Opt-in deep check + explicit Apply & Undo on #title without submitting the form
    await act(async () => {
      assistant?.querySelector<HTMLButtonElement>("[data-preflight-run]")!.click()
    })
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 0))
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(submitSpy).not.toHaveBeenCalled()
    expect(titleInput().value).toBe("Hỗ trợ phẫu thuật cho bé Minh Anh")

    act(() => {
      assistant?.querySelector<HTMLButtonElement>('[data-apply-suggestion="title"]')!.click()
    })
    expect(titleInput().value).toBe("Chung tay hỗ trợ viện phí phẫu thuật cho bé Minh Anh tại Bệnh viện Nhi đồng")
    expect(new FormData(container.querySelector("form")!).get("title")).toBe(
      "Chung tay hỗ trợ viện phí phẫu thuật cho bé Minh Anh tại Bệnh viện Nhi đồng"
    )

    act(() => {
      assistant?.querySelector<HTMLButtonElement>('[data-undo-suggestion="title"]')!.click()
    })
    expect(titleInput().value).toBe("Hỗ trợ phẫu thuật cho bé Minh Anh")
    expect(submitSpy).not.toHaveBeenCalled()
  })

  it("pre-fills campaign type, title, and goal_amount from sanitized Step 1 initialDraft after DOS.Me sign-in (DOS/Give#761)", () => {
    renderForm()
    const emptyScore = Number.parseInt(container.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)

    act(() => root.unmount())
    root = createRoot(container)
    renderForm({
      campaignType: "back",
      title: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác",
      formattedGoal: "80.000.000",
    })

    expect(typeRadio("back").checked).toBe(true)
    expect(typeRadio("give").checked).toBe(false)
    expect(titleInput().value).toBe("Kỳ Sử Đại Việt — Boardgame lịch sử tương tác")
    expect(goalInput().value).toBe("80.000.000")

    const prefilledScore = Number.parseInt(container.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)
    expect(prefilledScore).toBeGreaterThan(emptyScore)

    const parsed = newCampaignSchema.safeParse({
      type: typeRadio("back").checked ? "back" : "give",
      title: titleInput().value,
      goal_amount: goalInput().value,
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data).toEqual({
        type: "back",
        title: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác",
        goal_amount: 80_000_000,
      })
    }
  })
})

describe("PublicLaunchStepPreview & launch-draft sanitization (DOS/Give#761)", () => {
  it("sanitizes, bounds, and validates Step 1 return_path so open-redirect and sensitive param leakage are impossible", () => {
    expect(buildLaunchReturnPath({})).toBe("/tao-chien-dich")
    expect(buildLaunchLoginHref({})).toBe("/auth/login?return_path=%2Ftao-chien-dich")

    const longDirtyTitle = `  \u0000\u0007Nước sạch   vùng cao ${"A".repeat(160)}  `
    const sanitized = parseLaunchDraftSearchParams({
      kind: "creative",
      title: longDirtyTitle,
      goal: "150.000.000",
      access_token: "leaked",
      next: "https://evil.example",
    })
    expect(sanitized.kind).toBe("creative")
    expect(sanitized.campaignType).toBe("back")
    expect(sanitized.title.length).toBe(MAX_LAUNCH_DRAFT_TITLE_LENGTH)
    expect([...sanitized.title].every((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x7f)).toBe(true)
    expect(sanitized.goalVnd).toBe(150_000_000)
    expect(sanitized.formattedGoal).toBe("150.000.000")

    // Rejects zero, negative, or oversized goals and malicious kind values
    const invalid = parseLaunchDraftSearchParams({
      kind: "//evil.example",
      goal: "-50000",
    })
    expect(invalid.kind).toBe("charity")
    expect(invalid.campaignType).toBe("give")
    expect(invalid.goalVnd).toBeNull()

    const returnPath = buildLaunchReturnPath({
      kind: "https://evil.example",
      title: "//evil.example/phish",
      goal: "999999999999999",
    })
    expect(returnPath.startsWith("/tao-chien-dich?")).toBe(true)
    expect(returnPath).not.toContain("goal=")
  })

  it("formats VND live, toggles charity vs creative checklist, and updates the DOS.Me login href interactively", () => {
    act(() => {
      root.render(createElement(PublicLaunchStepPreview, { initialDraft: parseLaunchDraftSearchParams({}) }))
    })

    const loginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    expect(loginCta.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich")
    expect(container.querySelector("[data-zero-custody-preview]")?.textContent).toContain("Nghị định 93/2021")

    // Switch to Dự án sáng tạo (creative)
    const creativeRadio = container.querySelector<HTMLInputElement>('input[name="kind"][value="creative"]')!
    act(() => {
      creativeRadio.click()
    })
    expect(creativeRadio.checked).toBe(true)
    expect(container.querySelector("[data-zero-custody-preview]")?.textContent).toContain(
      "Đạt 100% mục tiêu mới chuyển tiền"
    )

    // Type working title & VND goal digits -> live thousand-dot formatting + updated loginHref
    const previewTitle = container.querySelector<HTMLInputElement>("#preview_title")!
    const previewGoal = container.querySelector<HTMLInputElement>("#preview_goal")!
    setInputValue(previewTitle, "Kỳ Sử Đại Việt mùa 2")
    setInputValue(previewGoal, "120000000")
    expect(previewGoal.value).toBe("120.000.000")
    expect(container.querySelector("[data-preview-goal-formatted]")?.textContent?.replace(/\u00a0/g, " ")).toContain(
      "120.000.000 ₫"
    )

    const updatedHref = loginCta.getAttribute("href") ?? ""
    const decodedReturnPath = decodeURIComponent(updatedHref.replace("/auth/login?return_path=", ""))
    const returnUrl = new URL(decodedReturnPath, "https://give.vn")
    expect(returnUrl.pathname).toBe("/tao-chien-dich")
    expect(returnUrl.searchParams.get("kind")).toBe("creative")
    expect(returnUrl.searchParams.get("goal")).toBe("120000000")
    expect(returnUrl.searchParams.get("title")).toBe("Kỳ Sử Đại Việt mùa 2")

    // Clicking a goal preset updates formatted goal and carries focus-visible:outline-solid
    const preset50m = container.querySelector<HTMLButtonElement>('[data-launch-goal-preset="50000000"]')!
    expect(preset50m.className).toContain("focus-visible:outline-solid")
    act(() => {
      preset50m.click()
    })
    expect(preset50m.getAttribute("aria-pressed")).toBe("true")
    expect(previewGoal.value).toBe("50.000.000")

    // Entering below MIN_GOAL (10.000 ₫) and blurring shows polite minimum-goal feedback
    setInputValue(previewGoal, "5000")
    act(() => {
      previewGoal.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(container.querySelector("[data-preview-goal-formatted]")?.textContent?.replace(/\u00a0/g, " ")).toContain(
      "10.000 ₫"
    )
  })
})
