// @vitest-environment happy-dom
/** StartCampaignForm template selection, keyboard navigation, and Step 1 preview pre-fill (DOS/Give#338 & #761). */
import { act, Component, createElement, type ReactNode } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import { CAMPAIGN_TEMPLATES, getCampaignTemplate } from "@/lib/campaign-templates"
import type { ActionResult } from "@/lib/errors"
import { ALL_LINKABLE_TINGEE_BANK_BINS, buildPublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { newCampaignSchema } from "@/lib/validation"

import {
  buildLaunchLoginHref,
  buildLaunchReturnPath,
  clearLaunchDraftSession,
  LAUNCH_DRAFT_SESSION_STORAGE_KEY,
  LAUNCH_DRAFT_SESSION_TTL_MS,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  parseLaunchDraftSearchParams,
  readLaunchDraftSession,
  writeLaunchDraftSession,
} from "./launch-draft"
import { PreservedLaunchDraftNotice, PublicLaunchStepPreview } from "./PublicLaunchStepPreview"
import { StartCampaignForm, type StartCampaignInitialDraft } from "./StartCampaignForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

interface RedirectBoundaryProps {
  onError: (error: unknown) => void
  children?: ReactNode
}

interface RedirectBoundaryState {
  hasError: boolean
}

class RedirectBoundary extends Component<RedirectBoundaryProps, RedirectBoundaryState> {
  state: RedirectBoundaryState = { hasError: false }

  static getDerivedStateFromError(): RedirectBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: unknown): void {
    this.props.onError(error)
  }

  render(): ReactNode {
    if (this.state.hasError) return null
    return this.props.children ?? null
  }
}

function withMockSessionStorage<T>(descriptor: PropertyDescriptor, run: () => T): T {
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, "sessionStorage")
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    ...descriptor,
  })
  try {
    return run()
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(window, "sessionStorage", originalDescriptor)
    } else {
      Reflect.deleteProperty(window, "sessionStorage")
    }
  }
}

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
  clearToasts()
  window.sessionStorage.clear()
  window.history.replaceState(null, "", "/")
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  window.sessionStorage.clear()
  window.history.replaceState(null, "", "/")
  vi.restoreAllMocks()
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

  it("supports 10tr–200tr goal presets, live dot formatting, and VND pastes in FormData (DOS/Give#837)", () => {
    renderForm()

    const form = container.querySelector<HTMLFormElement>("form")!
    const group = container.querySelector('[role="group"][aria-label="Chọn nhanh mức mục tiêu"]')!
    expect(group).toBeTruthy()
    const presetButtons = [...group.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    expect(presetButtons.map((b) => b.textContent)).toEqual([
      "10.000.000\u00a0₫",
      "20.000.000\u00a0₫",
      "50.000.000\u00a0₫",
      "100.000.000\u00a0₫",
      "200.000.000\u00a0₫",
    ])
    for (const btn of presetButtons) {
      expect(btn.classList.contains("min-h-11")).toBe(true)
    }

    const emptyScore = Number.parseInt(container.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)
    setInputValue(titleInput(), "Xây cầu dân sinh bản Nậm Pồ")

    // Tap 50.000.000 ₫ preset chip -> formats #goal_amount, submits "50000000", and updates CampaignPreflightAssistant
    act(() => {
      presetButtons[2].click()
    })
    expect(goalInput().value).toBe("50.000.000")
    expect(presetButtons[2].getAttribute("aria-pressed")).toBe("true")
    expect(new FormData(form).getAll("goal_amount")).toEqual(["50000000"])
    const chipScore = Number.parseInt(container.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)
    expect(chipScore).toBeGreaterThan(emptyScore)

    // Backspace last zero on "50.000.000" -> "5.000.000" ("5000000")
    goalInput().focus()
    setInputValue(goalInput(), "50.000.00")
    expect(goalInput().value).toBe("5.000.000")
    expect(new FormData(form).getAll("goal_amount")).toEqual(["5000000"])

    // Paste "150.000.000 VNĐ" -> "150.000.000" ("150000000") accepted by newCampaignSchema
    goalInput().setSelectionRange(0, goalInput().value.length)
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { getData: (type: string) => (type === "text" ? "150.000.000 VNĐ" : "") },
    })
    act(() => {
      goalInput().dispatchEvent(pasteEvent)
    })
    expect(goalInput().value).toBe("150.000.000")
    const formData = new FormData(form)
    expect(formData.getAll("goal_amount")).toEqual(["150000000"])

    const parsed = newCampaignSchema.safeParse({
      type: String(formData.get("type") ?? ""),
      title: String(formData.get("title") ?? ""),
      goal_amount: String(formData.get("goal_amount") ?? ""),
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.goal_amount).toBe(150_000_000)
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
    const zeroCustodyText = container.querySelector("[data-zero-custody-preview]")?.textContent ?? ""
    expect(zeroCustodyText).toContain("0% giữ hộ tiền (Give không giữ tiền):")
    expect(zeroCustodyText).not.toMatch(/zero-custody/i)
    expect(zeroCustodyText).toContain("Nghị định 93/2021")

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
    expect(previewTitle.hasAttribute("name")).toBe(false)
    setInputValue(previewTitle, "Kỳ Sử Đại Việt mùa 2")
    setInputValue(previewGoal, "120000000")
    expect(previewGoal.value).toBe("120.000.000")
    expect(container.querySelector("[data-preview-goal-formatted]")?.textContent?.replace(/\u00a0/g, " ")).toContain(
      "120.000.000 ₫"
    )

    const updatedHref = loginCta.getAttribute("href") ?? ""
    expect(updatedHref).not.toContain("title")
    const decodedReturnPath = decodeURIComponent(updatedHref.replace("/auth/login?return_path=", ""))
    const returnUrl = new URL(decodedReturnPath, "https://give.vn")
    expect(returnUrl.pathname).toBe("/tao-chien-dich")
    expect(returnUrl.searchParams.get("kind")).toBe("creative")
    expect(returnUrl.searchParams.get("goal")).toBe("120000000")
    expect(returnUrl.searchParams.has("title")).toBe(false)

    // Clicking the DOS.Me login CTA persists the free-form title into same-tab sessionStorage (#819)
    const preventAnchorNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventAnchorNav)
    try {
      act(() => {
        loginCta.click()
      })
    } finally {
      document.removeEventListener("click", preventAnchorNav)
    }
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      title: "Kỳ Sử Đại Việt mùa 2",
      goalVnd: 120_000_000,
    })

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

describe("sessionStorage launch draft handoff & legacy ?title= compatibility (DOS/Give#819)", () => {
  it("round-trips sanitized launch drafts in sessionStorage, enforces 2-hour TTL expiry, and degrades safely in private browsing", () => {
    const baseNow = 1_700_000_000_000
    expect(
      writeLaunchDraftSession(
        {
          kind: "creative",
          title: "  \u0000Kỳ Sử   Đại Việt\u0007  ",
          goal: "80.000.000",
        },
        { nowMs: baseNow }
      )
    ).toBe(true)

    expect(JSON.parse(window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY) ?? "{}")).toEqual({
      kind: "creative",
      title: "Kỳ Sử Đại Việt",
      goalVnd: 80_000_000,
      updatedAt: baseNow,
    })

    const active = readLaunchDraftSession({ nowMs: baseNow + LAUNCH_DRAFT_SESSION_TTL_MS })
    expect(active).toMatchObject({
      kind: "creative",
      campaignType: "back",
      title: "Kỳ Sử Đại Việt",
      goalVnd: 80_000_000,
      formattedGoal: "80.000.000",
      hasUserChoices: true,
      updatedAt: baseNow,
    })

    // Expired (> 2 hours) entry is rejected and evicted from sessionStorage
    expect(readLaunchDraftSession({ nowMs: baseNow + LAUNCH_DRAFT_SESSION_TTL_MS + 1 })).toBeNull()
    expect(window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)).toBeNull()

    // Malformed JSON payload is rejected and evicted
    window.sessionStorage.setItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY, "{not-valid-json")
    expect(readLaunchDraftSession({ nowMs: baseNow })).toBeNull()
    expect(window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)).toBeNull()

    // Empty default charity choices clear any existing draft
    writeLaunchDraftSession({ kind: "charity", title: "Áo ấm vùng cao", goalVnd: null }, { nowMs: baseNow })
    expect(readLaunchDraftSession({ nowMs: baseNow })?.title).toBe("Áo ấm vùng cao")
    expect(writeLaunchDraftSession({ kind: "charity", title: "   ", goalVnd: null }, { nowMs: baseNow })).toBe(true)
    expect(window.sessionStorage.getItem(LAUNCH_DRAFT_SESSION_STORAGE_KEY)).toBeNull()

    // Private browsing / blocked Storage exceptions degrade gracefully without throwing
    const blockedStorage: Storage = {
      length: 0,
      clear: () => {
        throw new Error("SecurityError")
      },
      getItem: () => {
        throw new Error("SecurityError")
      },
      key: () => null,
      removeItem: () => {
        throw new Error("SecurityError")
      },
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    }

    withMockSessionStorage({ value: blockedStorage, writable: true }, () => {
      expect(() => writeLaunchDraftSession({ kind: "charity", title: "Thử nghiệm" })).not.toThrow()
      expect(writeLaunchDraftSession({ kind: "charity", title: "Thử nghiệm" })).toBe(false)
      expect(readLaunchDraftSession()).toBeNull()
      expect(clearLaunchDraftSession()).toBe(false)
    })

    withMockSessionStorage(
      {
        get() {
          throw new Error("SecurityError")
        },
      },
      () => {
        expect(() => writeLaunchDraftSession({ kind: "charity", title: "Thử nghiệm" })).not.toThrow()
        expect(writeLaunchDraftSession({ kind: "charity", title: "Thử nghiệm" })).toBe(false)
        expect(readLaunchDraftSession()).toBeNull()
        expect(clearLaunchDraftSession()).toBe(false)
      }
    )
  })

  it("hydrates PublicLaunchStepPreview, PreservedLaunchDraftNotice, and StartCampaignForm from sessionStorage with zero hydration warnings", () => {
    renderForm()
    const emptyScore = Number.parseInt(container.querySelector("[data-preflight-score]")?.textContent ?? "0", 10)
    act(() => root.unmount())

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      // 1. PublicLaunchStepPreview SSR + hydrateRoot with sessionStorage draft and zero ?title= in URL
      writeLaunchDraftSession({
        kind: "creative",
        title: "Kỳ Sử Đại Việt — Mùa 2",
        goalVnd: 120_000_000,
      })
      window.history.replaceState(null, "", "/tao-chien-dich?kind=creative&goal=120000000")

      const previewSsrDraft = parseLaunchDraftSearchParams({ kind: "creative", goal: "120000000" })
      const previewRealtime = buildPublicTingeeRealtimeSummary({
        configured: true,
        enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS,
      })
      const previewContainer = document.createElement("div")
      previewContainer.innerHTML = renderToString(
        createElement(PublicLaunchStepPreview, { initialDraft: previewSsrDraft, realtime: previewRealtime })
      )
      document.body.append(previewContainer)

      let previewRoot!: Root
      act(() => {
        previewRoot = hydrateRoot(
          previewContainer,
          createElement(PublicLaunchStepPreview, { initialDraft: previewSsrDraft, realtime: previewRealtime })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(previewContainer.querySelector<HTMLInputElement>("#preview_title")?.value).toBe("Kỳ Sử Đại Việt — Mùa 2")
      expect(previewContainer.querySelector<HTMLInputElement>("#preview_goal")?.value).toBe("120.000.000")
      expect(
        previewContainer.querySelector("[data-bank-readiness-preview]")?.getAttribute("data-realtime-enabled")
      ).toBe("true")
      expect(previewContainer.querySelectorAll("[data-realtime-direct-banks] li")).toHaveLength(4)
      expect(previewContainer.querySelectorAll("[data-realtime-va-banks] li")).toHaveLength(11)
      const previewLoginCta = previewContainer.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")
      const loginHref = previewLoginCta?.getAttribute("href")
      expect(loginHref).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcreative%26goal%3D120000000")
      expect(loginHref).not.toContain("title")
      act(() => previewRoot.unmount())
      previewContainer.remove()

      // 2. PreservedLaunchDraftNotice SSR (null on ?kind=charity) + hydrateRoot upgrading cleanly with sessionStorage title
      writeLaunchDraftSession({
        kind: "charity",
        title: "Áo ấm Mường Tè 2026",
        goalVnd: null,
      })
      window.history.replaceState(null, "", "/tao-chien-dich?kind=charity")

      const noticeSsrDraft = parseLaunchDraftSearchParams({ kind: "charity" })
      expect(noticeSsrDraft.hasUserChoices).toBe(false)
      const noticeContainer = document.createElement("div")
      noticeContainer.innerHTML = renderToString(
        createElement(PreservedLaunchDraftNotice, { initialDraft: noticeSsrDraft })
      )
      expect(noticeContainer.innerHTML).toBe("")
      document.body.append(noticeContainer)

      let noticeRoot!: Root
      act(() => {
        noticeRoot = hydrateRoot(
          noticeContainer,
          createElement(PreservedLaunchDraftNotice, { initialDraft: noticeSsrDraft })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(noticeContainer.querySelector("[data-preserved-draft-notice]")?.textContent).toContain(
        "Từ thiện · “Áo ấm Mường Tè 2026”"
      )
      act(() => noticeRoot.unmount())
      noticeContainer.remove()

      // 3. StartCampaignForm SSR + hydrateRoot pre-filling uncontrolled inputs and updating CampaignPreflightAssistant
      writeLaunchDraftSession({
        kind: "creative",
        title: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác",
        goalVnd: 120_000_000,
      })
      window.history.replaceState(null, "", "/tao-chien-dich")

      const formContainer = document.createElement("div")
      formContainer.innerHTML = renderToString(createElement(StartCampaignForm, { action: async () => null }))
      document.body.append(formContainer)

      let formRoot!: Root
      act(() => {
        formRoot = hydrateRoot(formContainer, createElement(StartCampaignForm, { action: async () => null }))
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(formContainer.querySelector<HTMLInputElement>('input[name="type"][value="back"]')?.checked).toBe(true)
      expect(formContainer.querySelector<HTMLInputElement>('input[name="type"][value="give"]')?.checked).toBe(false)
      expect(formContainer.querySelector<HTMLInputElement>("#title")?.value).toBe(
        "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác"
      )
      expect(formContainer.querySelector<HTMLInputElement>("#goal_amount")?.value).toBe("120.000.000")
      const hydratedScore = Number.parseInt(
        formContainer.querySelector("[data-preflight-score]")?.textContent ?? "0",
        10
      )
      expect(hydratedScore).toBeGreaterThan(emptyScore)

      act(() => formRoot.unmount())
      formContainer.remove()
    } finally {
      root = createRoot(container)
    }
  })

  it("consumes legacy ?title=... URLs for backward compatibility and immediately strips title from window.location", () => {
    const replaceStateSpy = vi.spyOn(window.history, "replaceState")
    window.history.replaceState(
      { idx: 7 },
      "",
      "/tao-chien-dich?kind=creative&title=N%C6%B0%E1%BB%9Bc+s%E1%BA%A1ch+b%E1%BA%A3n+M%C3%A2y&goal=50000000#buoc-1"
    )
    replaceStateSpy.mockClear()

    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams({
            kind: "creative",
            title: "Nước sạch bản Mây",
            goal: "50000000",
          }),
        })
      )
    })

    expect(container.querySelector<HTMLInputElement>("#preview_title")?.value).toBe("Nước sạch bản Mây")
    expect(replaceStateSpy).toHaveBeenCalledTimes(1)
    expect(window.location.pathname).toBe("/tao-chien-dich")
    expect(window.location.search).toBe("?kind=creative&goal=50000000")
    expect(window.location.search).not.toContain("title")
    expect(window.location.hash).toBe("#buoc-1")
    expect(window.history.state).toEqual({ idx: 7 })
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      title: "Nước sạch bản Mây",
      goalVnd: 50_000_000,
    })
    expect(container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")?.getAttribute("href")).not.toContain(
      "title"
    )

    // Also handles legacy ?title=... arriving directly on StartCampaignForm (including SSR initialDraft.title)
    // without re-render/setItem loops and without resurrecting the draft after form submission (#819)
    act(() => root.unmount())
    window.sessionStorage.clear()
    window.history.replaceState(null, "", "/tao-chien-dich?kind=charity&title=%C3%81o+%E1%BA%A5m+2026")
    const realStorage = window.sessionStorage
    const setItemSpy = vi.fn((key: string, value: string) => {
      realStorage.setItem(key, value)
    })
    const trackedStorage: Storage = {
      get length() {
        return realStorage.length
      },
      clear: () => realStorage.clear(),
      getItem: (key: string) => realStorage.getItem(key),
      key: (index: number) => realStorage.key(index),
      removeItem: (key: string) => realStorage.removeItem(key),
      setItem: setItemSpy,
    }
    const createOkAction = vi.fn(async (): Promise<ActionResult> => ({
      ok: true,
      message: "Đã tạo bản nháp.",
    }))

    withMockSessionStorage({ value: trackedStorage, writable: true }, () => {
      root = createRoot(container)
      act(() => {
        root.render(
          createElement(StartCampaignForm, {
            action: createOkAction,
            initialDraft: {
              campaignType: "give",
              title: "Áo ấm 2026",
              hasExplicitKind: true,
            },
          })
        )
      })

      expect(titleInput().value).toBe("Áo ấm 2026")
      expect(window.location.search).toBe("?kind=charity")
      expect(window.location.search).not.toContain("title")
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      expect(readLaunchDraftSession()?.title).toBe("Áo ấm 2026")
    })
  })

  it("preserves sessionStorage on failed submission and clears sessionStorage when a campaign draft is created or redirected", async () => {
    writeLaunchDraftSession({
      kind: "charity",
      title: "Cầu dân sinh bản Mây 2026",
      goalVnd: 95_000_000,
    })

    let shouldSucceed = false
    const action = vi.fn(async (): Promise<ActionResult> => {
      if (!shouldSucceed) {
        return { ok: false, message: "Vui lòng kiểm tra lại thông tin." }
      }
      return { ok: true, message: "Đã tạo bản nháp." }
    })

    act(() => {
      root.render(createElement(StartCampaignForm, { action }))
    })
    expect(titleInput().value).toBe("Cầu dân sinh bản Mây 2026")
    expect(goalInput().value).toBe("95.000.000")

    const form = container.querySelector<HTMLFormElement>("form")!

    // 1. Server validation/error result keeps sessionStorage intact so user never loses draft
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).toHaveBeenCalledTimes(1)
    expect(readLaunchDraftSession()?.title).toBe("Cầu dân sinh bản Mây 2026")

    // 2. Successful ActionResult clears sessionStorage (even when SSR initialDraft carried a legacy title)
    shouldSucceed = true
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).toHaveBeenCalledTimes(2)
    expect(readLaunchDraftSession()).toBeNull()

    // Verify legacy SSR initialDraft.title is never resurrected in sessionStorage after submission clears it
    act(() => root.unmount())
    writeLaunchDraftSession({
      kind: "charity",
      title: "Áo ấm bản xa 2026",
      goalVnd: 50_000_000,
    })
    root = createRoot(container)
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action,
          initialDraft: {
            campaignType: "give",
            title: "Áo ấm bản xa 2026",
            formattedGoal: "50.000.000",
            hasExplicitKind: true,
          },
        })
      )
    })
    const legacyForm = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      legacyForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(readLaunchDraftSession()).toBeNull()

    // 3. Server Action redirect (throwing NEXT_REDIRECT) also clears sessionStorage before propagating
    act(() => root.unmount())
    writeLaunchDraftSession({
      kind: "charity",
      title: "Thư viện vùng cao 2026",
      goalVnd: 60_000_000,
    })
    let boundaryError: unknown = null
    let uncaughtError: unknown = null
    const redirectContainer = document.createElement("div")
    document.body.append(redirectContainer)
    const redirectRoot = createRoot(redirectContainer, {
      onUncaughtError(err) {
        uncaughtError = err
      },
    })
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const redirectAction = vi.fn(async (): Promise<ActionResult> => {
        throw Object.assign(new Error("NEXT_REDIRECT /quan-ly/chien-dich/123"), {
          digest: "NEXT_REDIRECT;replace;/quan-ly/chien-dich/123;303;",
        })
      })
      act(() => {
        redirectRoot.render(
          createElement(
            RedirectBoundary,
            {
              onError: (err) => {
                boundaryError = err
              },
            },
            createElement(StartCampaignForm, { action: redirectAction })
          )
        )
      })
      const redirectForm = redirectContainer.querySelector<HTMLFormElement>("form")!
      let actRejectedError: unknown = null
      try {
        await act(async () => {
          redirectForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
        })
      } catch (err) {
        actRejectedError = err
        await act(async () => {})
      }
      expect(redirectAction).toHaveBeenCalledTimes(1)
      expect(readLaunchDraftSession()).toBeNull()
      const propagatedError = (actRejectedError ?? boundaryError ?? uncaughtError) as Error | null
      expect(propagatedError?.message).toContain("NEXT_REDIRECT")
    } finally {
      errorSpy.mockRestore()
      act(() => redirectRoot.unmount())
      redirectContainer.remove()
      root = createRoot(container)
    }
  })

  it("renders progressive-disclosure InfoTip guidance for private draft & one-time Give <no-reply@give.vn> 3-step email on both StartCampaignForm and PublicLaunchStepPreview (DOS/Give#969)", () => {
    renderForm()

    const formTrigger = container.querySelector<HTMLButtonElement>(
      'button[data-slot="infotip-trigger"][popovertarget="start_campaign_next_steps_info"]'
    )
    const formPopover = container.querySelector("#start_campaign_next_steps_info")
    expect(formTrigger).not.toBeNull()
    expect((formTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(formPopover?.getAttribute("data-slot")).toBe("infotip-popover")
    const formText = formPopover?.textContent ?? ""
    expect(formText).toContain("bản nháp riêng tư")
    expect(formText).toContain("chưa công khai")
    expect(formText).toContain("một lần duy nhất")
    expect(formText).toContain("3 bước")
    expect(formText).toContain("Give <no-reply@give.vn>")
    expect(formText).toContain("DOS.ID")
    expect(formText).not.toMatch(/gộp/i)

    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams(undefined),
        })
      )
    })

    const previewTrigger = container.querySelector<HTMLButtonElement>(
      'button[data-slot="infotip-trigger"][popovertarget="public_launch_next_steps_info"]'
    )
    const previewPopover = container.querySelector("#public_launch_next_steps_info")
    expect(previewTrigger).not.toBeNull()
    expect((previewTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(previewPopover?.getAttribute("data-slot")).toBe("infotip-popover")
    const previewText = previewPopover?.textContent ?? ""
    expect(previewText).toContain("bản nháp riêng tư")
    expect(previewText).toContain("chưa công khai")
    expect(previewText).toContain("một lần duy nhất")
    expect(previewText).toContain("3 bước")
    expect(previewText).toContain("Give <no-reply@give.vn>")
    expect(previewText).toContain("DOS.ID")
    expect(previewText).not.toMatch(/gộp/i)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })
})
