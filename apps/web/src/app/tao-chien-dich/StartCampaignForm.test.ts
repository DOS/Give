// @vitest-environment happy-dom
/** StartCampaignForm template selection, keyboard navigation, and Step 1 preview pre-fill (DOS/Give#338 & #761). */
import { act, Component, createElement, StrictMode, type ReactNode } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import { getCampaignStarterTemplate } from "@/lib/campaign-starter-templates"
import { CAMPAIGN_TEMPLATES, getCampaignTemplate } from "@/lib/campaign-templates"
import type { ActionResult } from "@/lib/errors"
import { newCampaignSchema } from "@/lib/validation"

import {
  buildLaunchLoginHref,
  buildLaunchReturnPath,
  clearLaunchDraftSession,
  LAUNCH_DRAFT_SESSION_STORAGE_KEY,
  LAUNCH_DRAFT_SESSION_TTL_MS,
  MAX_LAUNCH_DRAFT_STORY_LENGTH,
  MAX_LAUNCH_DRAFT_SUMMARY_LENGTH,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  parseLaunchDraftSearchParams,
  readLaunchDraftSession,
  sanitizeLaunchDraftStory,
  sanitizeLaunchDraftSummary,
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
    expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint title_hint")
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

  it("omits CampaignPreflightAssistant from Step 1 and consistently labels creative projects as Dự án sáng tạo (DOS/Give#1028)", () => {
    renderForm()

    expect(container.querySelector("[data-campaign-preflight-assistant]")).toBeNull()
    expect(container.textContent).toContain("Dự án sáng tạo")
    expect(container.textContent).not.toContain("Dự án có quà tặng")

    // Sole .btn-primary in the form remains "Tạo bản nháp"
    const primaryButtons = container.querySelectorAll(".btn-primary")
    expect(primaryButtons).toHaveLength(1)
    expect(primaryButtons[0]?.textContent).toContain("Tạo bản nháp")
  })

  it("pre-fills campaign type, title, and goal_amount from sanitized Step 1 initialDraft after sign-in (DOS/Give#761)", () => {
    renderForm({
      campaignType: "back",
      title: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác",
      formattedGoal: "80.000.000",
    })

    expect(typeRadio("back").checked).toBe(true)
    expect(typeRadio("give").checked).toBe(false)
    expect(titleInput().value).toBe("Kỳ Sử Đại Việt — Boardgame lịch sử tương tác")
    expect(goalInput().value).toBe("80.000.000")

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

    setInputValue(titleInput(), "Xây cầu dân sinh bản Nậm Pồ")

    // Tap 50.000.000 ₫ preset chip -> formats #goal_amount and submits "50000000"
    act(() => {
      presetButtons[2].click()
    })
    expect(goalInput().value).toBe("50.000.000")
    expect(presetButtons[2].getAttribute("aria-pressed")).toBe("true")
    expect(new FormData(form).getAll("goal_amount")).toEqual(["50000000"])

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

  it("formats VND live, switches charity vs creative draft messaging, and updates the login href without VA/NAPAS walls", () => {
    act(() => {
      root.render(createElement(PublicLaunchStepPreview, { initialDraft: parseLaunchDraftSearchParams({}) }))
    })

    const loginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    expect(loginCta.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcreative")
    const trustText = container.querySelector("[data-launch-trust-note]")?.textContent ?? ""
    expect(trustText).toContain("0% phí nền tảng")
    expect(trustText).toContain("Give không giữ tiền")
    expect(container.querySelector("[data-zero-custody-preview]")).toBeNull()
    expect(container.querySelector("[data-bank-readiness-preview]")).toBeNull()
    expect(container.textContent).not.toMatch(/zero-custody|0% giữ hộ tiền|Tài khoản định danh VA|47 ngân hàng NAPAS/i)

    // Clicking login on untouched default Step 1 keeps ?kind=creative in URL without polluting sessionStorage
    const preventDefaultNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventDefaultNav)
    try {
      act(() => {
        loginCta.click()
      })
    } finally {
      document.removeEventListener("click", preventDefaultNav)
    }
    expect(readLaunchDraftSession()).toBeNull()

    // Clearing all fields from a previously saved charity draft removes the stale session draft without flipping to creative
    writeLaunchDraftSession({
      kind: "charity",
      title: "Tiêu đề từ thiện cũ",
      goalVnd: 90_000_000,
      summary: "Tóm tắt cũ",
      story: "## Nội dung cũ",
    })
    act(() => root.unmount())
    root = createRoot(container)
    act(() => {
      root.render(createElement(PublicLaunchStepPreview, { initialDraft: parseLaunchDraftSearchParams({}) }))
    })
    const clearTitle = container.querySelector<HTMLInputElement>("#preview_title")!
    const clearGoal = container.querySelector<HTMLInputElement>("#preview_goal")!
    const clearSummary = container.querySelector<HTMLTextAreaElement>("#preview_summary")!
    const clearStory = container.querySelector<HTMLTextAreaElement>("#preview_story")!
    setInputValue(clearTitle, "")
    setInputValue(clearGoal, "")
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(clearSummary, "")
      clearSummary.dispatchEvent(new Event("input", { bubbles: true }))
      clearSummary.dispatchEvent(new Event("change", { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(clearStory, "")
      clearStory.dispatchEvent(new Event("input", { bubbles: true }))
      clearStory.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const clearLoginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    document.addEventListener("click", preventDefaultNav)
    try {
      act(() => {
        clearLoginCta.click()
      })
    } finally {
      document.removeEventListener("click", preventDefaultNav)
    }
    expect(readLaunchDraftSession()).toBeNull()
    expect(clearLoginCta.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcharity")

    // Switch to Từ thiện radio -> starter template tab follows campaign type to charity and emits ?kind=charity
    const charityRadio = container.querySelector<HTMLInputElement>('input[name="kind"][value="charity"]')!
    act(() => {
      charityRadio.click()
    })
    expect(
      container
        .querySelector<HTMLButtonElement>('button[role="tab"][data-starter-group-tab="give"]')
        ?.getAttribute("aria-selected")
    ).toBe("true")
    const charityLoginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    expect(charityLoginCta.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcharity")
    document.addEventListener("click", preventDefaultNav)
    try {
      act(() => {
        charityLoginCta.click()
      })
    } finally {
      document.removeEventListener("click", preventDefaultNav)
    }
    expect(readLaunchDraftSession()).toBeNull()

    // Switch to Dự án sáng tạo (creative)
    const creativeRadio = container.querySelector<HTMLInputElement>('input[name="kind"][value="creative"]')!
    act(() => {
      creativeRadio.click()
    })
    expect(creativeRadio.checked).toBe(true)
    expect(
      container
        .querySelector<HTMLButtonElement>('button[role="tab"][data-starter-group-tab="back"]')
        ?.getAttribute("aria-selected")
    ).toBe("true")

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

    const updatedHref = charityLoginCta.getAttribute("href") ?? ""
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
        charityLoginCta.click()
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
      const previewContainer = document.createElement("div")
      previewContainer.innerHTML = renderToString(
        createElement(PublicLaunchStepPreview, { initialDraft: previewSsrDraft })
      )
      document.body.append(previewContainer)

      let previewRoot!: Root
      act(() => {
        previewRoot = hydrateRoot(
          previewContainer,
          createElement(PublicLaunchStepPreview, { initialDraft: previewSsrDraft })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(previewContainer.querySelector<HTMLInputElement>("#preview_title")?.value).toBe("Kỳ Sử Đại Việt — Mùa 2")
      expect(previewContainer.querySelector<HTMLInputElement>("#preview_goal")?.value).toBe("120.000.000")
      expect(previewContainer.querySelector("[data-bank-readiness-preview]")).toBeNull()
      expect(previewContainer.querySelector("[data-launch-trust-note]")?.textContent).toContain("0% phí nền tảng")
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

      // 3. StartCampaignForm SSR + hydrateRoot pre-filling uncontrolled inputs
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

  it("renders concise 1-sentence private-draft InfoTips without email/DOS.ID plumbing trivia on Step 1 (DOS/Give#1028)", () => {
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
    expect(formText).not.toContain("no-reply@give.vn")
    expect(formText).not.toContain("DOS.ID")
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
    expect(previewText).not.toContain("no-reply@give.vn")
    expect(previewText).not.toContain("DOS.ID")
    expect(previewText).not.toMatch(/gộp/i)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })

  it("live-updates DraftCampaignCardPreview on Step 1 PublicLaunchStepPreview as title, kind, and goal change (DOS/Give#1191)", () => {
    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams(undefined),
        })
      )
    })

    const desktopCard = () => container.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")!
    const mobileDetails = () => container.querySelector<HTMLDetailsElement>("[data-draft-preview-mobile]")!

    expect(mobileDetails().hasAttribute("open")).toBe(false)
    // Give v139A (#1808): Step 1 defaults to crowdfunding (`back` / Dự án sáng tạo) when no ?type= or charity ?template= is set.
    expect(desktopCard().textContent).toContain("Dự án sáng tạo")
    expect(
      desktopCard()
        .querySelector("[data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu chưa đặt")

    const charityRadio = container.querySelector<HTMLInputElement>('input[type="radio"][name="kind"][value="charity"]')!
    act(() => charityRadio.click())
    expect(desktopCard().textContent).toContain("Từ thiện")

    const creativeRadio = container.querySelector<HTMLInputElement>(
      'input[type="radio"][name="kind"][value="creative"]'
    )!
    act(() => creativeRadio.click())
    expect(desktopCard().textContent).toContain("Dự án sáng tạo")

    const titleEl = container.querySelector<HTMLInputElement>("#preview_title")!
    setInputValue(titleEl, "Kỳ Sử Đại Việt mùa 3")
    expect(desktopCard().querySelector("[data-draft-preview-title]")?.textContent).toBe("Kỳ Sử Đại Việt mùa 3")

    const presetBtn = container.querySelector<HTMLButtonElement>('[data-launch-goal-preset="50000000"]')!
    act(() => presetBtn.click())
    expect(
      desktopCard()
        .querySelector("[data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 50.000.000 ₫")
    expect(desktopCard().querySelector("[data-draft-preview-trust]")?.textContent).toContain(
      "0% phí · VietQR trực tiếp"
    )
  })

  it("applies 1-click starter templates on Step 1 PublicLaunchStepPreview, updates DraftCampaignCardPreview live, confirms before overwriting user text, and hands off template across login (Give v103C, DOS/Give#1413)", () => {
    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams(undefined),
        })
      )
    })

    const desktopCard = () => container.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")!
    const titleEl = () => container.querySelector<HTMLInputElement>("#preview_title")!
    const goalEl = () => container.querySelector<HTMLInputElement>("#preview_goal")!
    const summaryEl = () => container.querySelector<HTMLTextAreaElement>("#preview_summary")!
    const storyEl = () => container.querySelector<HTMLTextAreaElement>("#preview_story")!
    const outlineDetails = () => container.querySelector<HTMLDetailsElement>("[data-starter-outline-details]")!

    expect(container.querySelector("[data-campaign-starter-templates]")).not.toBeNull()
    expect(outlineDetails().open).toBe(false)
    expect(summaryEl().hasAttribute("name")).toBe(false)
    expect(storyEl().hasAttribute("name")).toBe(false)

    // 1. Empty form -> untouched default Step 1 keeps ?kind=creative in URL without polluting sessionStorage
    const initialLoginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    expect(initialLoginCta.getAttribute("href")).toBe("/auth/login?return_path=%2Ftao-chien-dich%3Fkind%3Dcreative")
    const preventInitNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventInitNav)
    try {
      act(() => initialLoginCta.click())
    } finally {
      document.removeEventListener("click", preventInitNav)
    }
    expect(readLaunchDraftSession()).toBeNull()

    // Switch to charity tab & clicking a starter template fills all fields and live-updates DraftCampaignCardPreview immediately
    act(() => {
      container.querySelector<HTMLButtonElement>('button[role="tab"][data-starter-group-tab="give"]')!.click()
    })
    const highlandBtn = container.querySelector<HTMLButtonElement>(
      'button[data-starter-template-id="highland_meals_scholarship"]'
    )!
    act(() => highlandBtn.click())

    const highland = getCampaignStarterTemplate("highland_meals_scholarship")!
    expect(titleEl().value).toBe(highland.title)
    expect(goalEl().value).toBe("50.000.000")
    expect(summaryEl().value).toBe(highland.summary)
    expect(storyEl().value).toBe(highland.story)
    expect(outlineDetails().open).toBe(true)
    expect(desktopCard().textContent).toContain("Từ thiện")
    expect(desktopCard().querySelector("[data-draft-preview-category]")?.textContent).toBe("Giáo dục")
    expect(desktopCard().querySelector("[data-draft-preview-title]")?.textContent).toBe(highland.title)
    expect(
      desktopCard()
        .querySelector("[data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 50.000.000 ₫")

    // 2. Typing custom content in title or summary and clicking another template triggers inline confirmation without wiping text
    setInputValue(titleEl(), "Bữa cơm cho 80 em nhỏ xã Mường Tè")
    act(() => {
      container.querySelector<HTMLButtonElement>('button[role="tab"][data-starter-group-tab="back"]')!.click()
    })
    const creativeBtn = container.querySelector<HTMLButtonElement>(
      'button[data-starter-template-id="creative_community_project"]'
    )!
    act(() => creativeBtn.click())

    expect(
      container.querySelector('[role="group"][data-starter-overwrite-confirm="creative_community_project"]')
    ).not.toBeNull()
    expect(titleEl().value).toBe("Bữa cơm cho 80 em nhỏ xã Mường Tè")

    // Cancel preserves custom content
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-starter-confirm-cancel="true"]')!.click()
    })
    expect(titleEl().value).toBe("Bữa cơm cho 80 em nhỏ xã Mường Tè")
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()

    // Confirm replaces content with creative template and updates DraftCampaignCardPreview live
    act(() => creativeBtn.click())
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-starter-confirm-apply="true"]')!.click()
    })
    const creative = getCampaignStarterTemplate("creative_community_project")!
    expect(titleEl().value).toBe(creative.title)
    expect(goalEl().value).toBe("80.000.000")
    expect(summaryEl().value).toBe(creative.summary)
    expect(storyEl().value).toBe(creative.story)
    expect(desktopCard().textContent).toContain("Dự án sáng tạo")
    expect(desktopCard().querySelector("[data-draft-preview-category]")?.textContent).toBe("Công nghệ")
    expect(desktopCard().querySelector("[data-draft-preview-title]")?.textContent).toBe(creative.title)

    // Editing summary/story in Step 1 is also protected against overwrite and survives login handoff into Step 2 FormData
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        summaryEl(),
        "Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt"
      )
      summaryEl().dispatchEvent(new Event("input", { bubbles: true }))
      summaryEl().dispatchEvent(new Event("change", { bubbles: true }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[role="tab"][data-starter-group-tab="give"]')!.click()
    })
    act(() => highlandBtn.click())
    expect(
      container.querySelector('[role="group"][data-starter-overwrite-confirm="highland_meals_scholarship"]')
    ).not.toBeNull()
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-starter-confirm-cancel="true"]')!.click()
    })

    // 3. Clicking login CTA persists starterTemplateId/summary/story in sessionStorage (never URL) and hydrates StartCampaignForm
    const loginCta = container.querySelector<HTMLAnchorElement>("[data-launch-login-cta]")!
    expect(loginCta.getAttribute("href")).not.toContain("title")
    expect(loginCta.getAttribute("href")).not.toContain("summary")
    const preventNav = (event: MouseEvent) => event.preventDefault()
    document.addEventListener("click", preventNav)
    try {
      act(() => loginCta.click())
    } finally {
      document.removeEventListener("click", preventNav)
    }

    expect(readLaunchDraftSession()).toMatchObject({
      kind: "creative",
      title: creative.title,
      goalVnd: 80_000_000,
      starterTemplateId: "creative_community_project",
      summary: "Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt",
      story: creative.story,
    })

    // Step 2 StartCampaignForm hydrates matching server template_id AND submits edited Step 1 summary & story in FormData
    renderForm()
    expect(typeRadio("back").checked).toBe(true)
    expect(titleInput().value).toBe(creative.title)
    expect(goalInput().value).toBe("80.000.000")
    expect(templateHiddenInput().value).toBe("creative_product")

    const step2Form = container.querySelector<HTMLFormElement>("form")!
    const step2FormData = new FormData(step2Form)
    expect(step2FormData.get("summary")).toBe("Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt")
    expect(step2FormData.get("story")).toBe(creative.story)

    // User-edited Step 1 summary/story is NEVER silently discarded on template click, arrow keys, or type switch
    act(() => templateRadio("medical_emergency").click())
    expect(new FormData(step2Form).get("summary")).toBe("Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt")
    expect(new FormData(step2Form).get("story")).toBe(creative.story)

    act(() => {
      templateRadio("medical_emergency").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      )
    })
    expect(new FormData(step2Form).get("summary")).toBe("Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt")

    act(() => typeRadio("give").click())
    expect(new FormData(step2Form).get("summary")).toBe("Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt")
    act(() => typeRadio("back").click())
    expect(new FormData(step2Form).get("summary")).toBe("Tóm tắt tùy chỉnh của dự án sáng tạo tại Đà Lạt")

    // By contrast, an UNTOUCHED verbatim starter outline drops when switching templates in Step 2 and restores if switched back
    writeLaunchDraftSession({
      kind: "creative",
      title: creative.title,
      goalVnd: creative.goalAmount,
      starterTemplateId: "creative_community_project",
      summary: creative.summary,
      story: creative.story,
    })
    act(() => root.unmount())
    root = createRoot(container)
    renderForm()
    const untouchedForm = container.querySelector<HTMLFormElement>("form")!
    expect(new FormData(untouchedForm).get("summary")).toBe(creative.summary)
    act(() => templateRadio("medical_emergency").click())
    expect(new FormData(untouchedForm).get("summary")).toBeNull()
    expect(new FormData(untouchedForm).get("story")).toBeNull()
    act(() => templateRadio("creative_product").click())
    expect(new FormData(untouchedForm).get("summary")).toBe(creative.summary)
    expect(new FormData(untouchedForm).get("story")).toBe(creative.story)

    // Sanitizer unit checks for summary/story (CR normalization, control-char stripping, max bounds, invalid template rejection)
    expect(sanitizeLaunchDraftSummary(`  Tóm tắt\u0007\tngắn  ${"x".repeat(250)}`)).toHaveLength(
      MAX_LAUNCH_DRAFT_SUMMARY_LENGTH
    )
    expect(sanitizeLaunchDraftStory("Dòng 1\rDòng 2\r\nDòng 3\u0000")).toBe("Dòng 1\nDòng 2\nDòng 3")
    expect(sanitizeLaunchDraftStory("a".repeat(MAX_LAUNCH_DRAFT_STORY_LENGTH + 50))).toHaveLength(
      MAX_LAUNCH_DRAFT_STORY_LENGTH
    )

    // Legacy ?title= URL preserves existing sessionStorage summary/story instead of wiping it
    writeLaunchDraftSession({
      kind: "charity",
      title: "Tiêu đề cũ",
      goalVnd: 50_000_000,
      starterTemplateId: "highland_meals_scholarship",
      summary: "Tóm tắt đã lưu trước đó",
      story: "## Dàn ý đã lưu",
    })
    window.history.replaceState(null, "", "/tao-chien-dich?kind=charity&title=Ti%C3%AAu+%C4%91%E1%BB%81+m%E1%BB%9Bi")
    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams({ kind: "charity", title: "Tiêu đề mới" }),
        })
      )
    })
    expect(readLaunchDraftSession()).toMatchObject({
      kind: "charity",
      title: "Tiêu đề mới",
      starterTemplateId: "highland_meals_scholarship",
      summary: "Tóm tắt đã lưu trước đó",
      story: "## Dàn ý đã lưu",
    })

    // SSR + hydrateRoot with starterTemplateId/summary/story in sessionStorage produces zero hydration warnings
    act(() => root.unmount())
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const ssrDiv = document.createElement("div")
    const ssrDraft = parseLaunchDraftSearchParams({ kind: "charity", goal: "50000000" })
    ssrDiv.innerHTML = renderToString(createElement(PublicLaunchStepPreview, { initialDraft: ssrDraft }))
    document.body.append(ssrDiv)
    let hydratedStarterRoot!: Root
    try {
      act(() => {
        hydratedStarterRoot = hydrateRoot(ssrDiv, createElement(PublicLaunchStepPreview, { initialDraft: ssrDraft }))
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(ssrDiv.querySelector<HTMLTextAreaElement>("#preview_summary")?.value).toBe("Tóm tắt đã lưu trước đó")
      expect(ssrDiv.querySelector<HTMLTextAreaElement>("#preview_story")?.value).toBe("## Dàn ý đã lưu")
    } finally {
      errorSpy.mockRestore()
      act(() => hydratedStarterRoot.unmount())
      ssrDiv.remove()
      root = createRoot(container)
    }
  })

  it("live-updates DraftCampaignCardPreview on Step 2 StartCampaignForm when typing title, selecting templates, or switching type (DOS/Give#1191)", () => {
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action: async () => null,
          organizerName: "Quỹ vùng cao",
          organizerVerified: true,
        })
      )
    })

    const desktopCard = () => container.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")!
    expect(desktopCard().textContent).toContain("Từ thiện")
    expect(desktopCard().querySelector("[data-draft-preview-category]")).toBeNull()
    expect(desktopCard().querySelector("[data-draft-preview-organizer]")?.textContent).toContain("Quỹ vùng cao")

    setInputValue(titleInput(), "Nước sạch cho 40 hộ dân vùng cao")
    expect(desktopCard().querySelector("[data-draft-preview-title]")?.textContent).toBe(
      "Nước sạch cho 40 hộ dân vùng cao"
    )

    act(() => templateRadio("medical_emergency").click())
    expect(desktopCard().querySelector("[data-draft-preview-category]")?.textContent).toBe("Y tế")
    expect(
      desktopCard()
        .querySelector("[data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 100.000.000 ₫")

    act(() => templateRadio("creative_product").click())
    expect(desktopCard().textContent).toContain("Dự án sáng tạo")
    expect(desktopCard().querySelector("[data-draft-preview-category]")?.textContent).toBe("Công nghệ")
    expect(
      desktopCard()
        .querySelector("[data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 80.000.000 ₫")

    act(() => typeRadio("give").click())
    expect(desktopCard().textContent).toContain("Từ thiện")
    expect(desktopCard().querySelector("[data-draft-preview-category]")).toBeNull()
  })

  it("hydrates ?template= on Step 1 & Step 2 when sessionStorage is empty, and NEVER overwrites an existing user sessionStorage draft (Give v104D, DOS/Give#1427)", () => {
    const disaster = getCampaignStarterTemplate("disaster_emergency_relief")!
    const creative = getCampaignStarterTemplate("creative_community_project")!

    // 1. Step 1 PublicLaunchStepPreview with empty sessionStorage -> pre-filled with disaster_emergency_relief
    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams(undefined),
          initialTemplateId: "disaster_emergency_relief",
        })
      )
    })

    expect(
      container
        .querySelector<HTMLButtonElement>('button[data-starter-template-id="disaster_emergency_relief"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(container.querySelector<HTMLInputElement>("#preview_title")?.value).toBe(disaster.title)
    expect(container.querySelector<HTMLInputElement>("#preview_goal")?.value).toBe("150.000.000")
    expect(container.querySelector<HTMLTextAreaElement>("#preview_summary")?.value).toBe(disaster.summary)
    expect(container.querySelector<HTMLTextAreaElement>("#preview_story")?.value).toBe(disaster.story)
    expect(container.querySelector("[data-draft-preview-desktop] [data-draft-preview-title]")?.textContent).toBe(
      disaster.title
    )
    expect(
      container
        .querySelector("[data-draft-preview-desktop] [data-draft-preview-goal]")
        ?.textContent?.replace(/\u00a0/g, " ")
    ).toBe("0 ₫ / Mục tiêu 150.000.000 ₫")

    // Switching to another template from untouched ?template= prefill works in 1 click without false overwrite warning
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[data-starter-template-id="creative_community_project"]')!
        .click()
    })
    expect(container.querySelector("[data-starter-overwrite-confirm]")).toBeNull()
    expect(container.querySelector<HTMLInputElement>("#preview_title")?.value).toBe(creative.title)

    // 2. Step 1 PublicLaunchStepPreview SSR + hydrateRoot when user ALREADY has a sessionStorage draft -> NEVER overwrites
    act(() => root.unmount())
    writeLaunchDraftSession({
      kind: "charity",
      title: "Thư viện vùng cao do tôi tự viết",
      goalVnd: 45_000_000,
    })
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const step1Div = document.createElement("div")
    const emptyDraft = parseLaunchDraftSearchParams(undefined)
    step1Div.innerHTML = renderToString(
      createElement(PublicLaunchStepPreview, {
        initialDraft: emptyDraft,
        initialTemplateId: "creative_community_project",
      })
    )
    document.body.append(step1Div)
    let step1Root!: Root
    try {
      act(() => {
        step1Root = hydrateRoot(
          step1Div,
          createElement(PublicLaunchStepPreview, {
            initialDraft: emptyDraft,
            initialTemplateId: "creative_community_project",
          })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(step1Div.querySelector<HTMLInputElement>("#preview_title")?.value).toBe("Thư viện vùng cao do tôi tự viết")
      expect(step1Div.querySelector<HTMLInputElement>("#preview_goal")?.value).toBe("45.000.000")
      expect(step1Div.querySelector<HTMLInputElement>('input[name="kind"][value="charity"]')?.checked).toBe(true)
      expect(step1Div.querySelector("[data-draft-preview-desktop] [data-draft-preview-title]")?.textContent).toBe(
        "Thư viện vùng cao do tôi tự viết"
      )
    } finally {
      act(() => step1Root.unmount())
      step1Div.remove()
    }

    // 3. Step 2 StartCampaignForm SSR + hydrateRoot when user ALREADY has a sessionStorage draft (even with empty title) -> NEVER overwrites
    writeLaunchDraftSession({
      kind: "charity",
      title: "",
      goalVnd: 30_000_000,
    })
    const step2Div = document.createElement("div")
    step2Div.innerHTML = renderToString(
      createElement(StartCampaignForm, {
        action: async () => null,
        initialTemplateId: "creative_community_project",
      })
    )
    document.body.append(step2Div)
    let step2Root!: Root
    try {
      act(() => {
        step2Root = hydrateRoot(
          step2Div,
          createElement(StartCampaignForm, {
            action: async () => null,
            initialTemplateId: "creative_community_project",
          })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(step2Div.querySelector<HTMLInputElement>('input[name="type"][value="give"]')?.checked).toBe(true)
      expect(step2Div.querySelector<HTMLInputElement>('input[name="type"][value="back"]')?.checked).toBe(false)
      expect(step2Div.querySelector<HTMLInputElement>("#title")?.value).toBe("")
      expect(step2Div.querySelector<HTMLInputElement>("#goal_amount")?.value).toBe("30.000.000")
      expect(step2Div.querySelector<HTMLInputElement>('input[name="template_id"]')?.value).toBe("blank")
    } finally {
      errorSpy.mockRestore()
      act(() => step2Root.unmount())
      step2Div.remove()
      root = createRoot(container)
    }

    // 4. Step 2 StartCampaignForm with empty sessionStorage & valid initialTemplateId -> pre-fills matching template & FormData
    window.sessionStorage.clear()
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action: async () => null,
          initialTemplateId: "creative_community_project",
        })
      )
    })
    expect(typeRadio("back").checked).toBe(true)
    expect(titleInput().value).toBe(creative.title)
    expect(goalInput().value).toBe("80.000.000")
    expect(templateHiddenInput().value).toBe("creative_product")
    const formData = new FormData(container.querySelector<HTMLFormElement>("form")!)
    expect(formData.get("summary")).toBe(creative.summary)
    expect(formData.get("story")).toBe(creative.story)
    expect(formData.get("starter_template_id")).toBe("creative_community_project")

    // 5. Non-tech crowdfunding starter (`vn_ocop_sustainable`) omits "Công nghệ" badge in Step 2 preview and submits starter_template_id
    act(() => root.unmount())
    root = createRoot(container)
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action: async () => null,
          initialTemplateId: "vn_ocop_sustainable",
        })
      )
    })
    const ocopCard = container.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")!
    expect(ocopCard.querySelector("[data-draft-preview-category]")).toBeNull()
    const ocopFormData = new FormData(container.querySelector<HTMLFormElement>("form")!)
    expect(ocopFormData.get("template_id")).toBe("creative_product")
    expect(ocopFormData.get("starter_template_id")).toBe("vn_ocop_sustainable")
  })
})

describe("StartCampaignForm Decree 13 PII guard (Give v92D, DOS/Give#1274)", () => {
  it("shows zero warnings on clean campaign titles including VND amounts and preserves aria-describedby", () => {
    renderForm()

    const liveRegion = container.querySelector<HTMLElement>('[role="status"][aria-live="polite"].empty\\:mt-0')
    expect(liveRegion).not.toBeNull()
    expect(liveRegion?.textContent).toBe("")
    expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
    expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint")

    for (const cleanTitle of [
      "Quỹ học bổng 50.000.000 ₫ cho 100 em nhỏ vùng cao",
      "Hỗ trợ 150000000 đ xây cầu dân sinh bản Mây",
      "Kỳ Sử Đại Việt — Boardgame lịch sử 2026",
    ]) {
      setInputValue(titleInput(), cleanTitle)
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint")
      expect(titleInput().getAttribute("aria-invalid")).toBeNull()
    }
  })

  it("warns on phone, CCCD, bank account, and email in #title, merges aria-describedby with #title_hint, and clears on edit or form.reset()", () => {
    vi.useFakeTimers()
    try {
      renderForm()

      const cases: Array<{ sample: string; expectedLabel: string }> = [
        { sample: "Ủng hộ bé An liên hệ 0912345678", expectedLabel: "Số điện thoại" },
        { sample: "Hỗ trợ CCCD 001203045678 vùng lũ", expectedLabel: "Số CCCD / CMND" },
        { sample: "Quyên góp qua STK 19034567890123", expectedLabel: "Số tài khoản ngân hàng" },
        { sample: "Chiến dịch liên hệ lan.nguyen@example.vn", expectedLabel: "Địa chỉ email" },
      ]

      for (const { sample, expectedLabel } of cases) {
        setInputValue(titleInput(), sample)

        const warning = container.querySelector<HTMLElement>("#title_pii_warning")
        expect(warning).not.toBeNull()
        expect(warning?.getAttribute("data-public-pii-warning")).toBe("true")
        expect(warning?.parentElement?.getAttribute("role")).toBe("status")
        expect(warning?.parentElement?.getAttribute("aria-live")).toBe("polite")
        expect(warning?.parentElement?.classList.contains("empty:mt-0")).toBe(true)
        expect(warning?.textContent).toContain(expectedLabel)
        expect(warning?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
        expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint title_pii_warning")
        expect(titleInput().getAttribute("aria-invalid")).toBeNull()
      }

      // Selecting a template merges #title_hint into aria-describedby alongside #title_length_hint and #title_pii_warning without clobbering
      act(() => templateRadio("medical_emergency").click())
      const describedByTokens = (titleInput().getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)
      expect(describedByTokens).toContain("title_length_hint")
      expect(describedByTokens).toContain("title_pii_warning")
      expect(describedByTokens).toContain("title_hint")

      // Clearing PII removes the warning while keeping #title_length_hint and #title_hint intact
      setInputValue(titleInput(), "Hỗ trợ viện phí cho bệnh nhi vùng cao")
      expect(container.querySelector("#title_pii_warning")).toBeNull()
      expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint title_hint")

      // Native form.reset() clears a typed PII warning cleanly
      setInputValue(titleInput(), "Liên hệ nhanh 0987654321")
      expect(container.querySelector("#title_pii_warning")).not.toBeNull()
      const form = container.querySelector<HTMLFormElement>("form")!
      act(() => {
        form.reset()
        vi.runAllTimers()
      })
      expect(titleInput().value).toBe("")
      expect(container.querySelector("#title_pii_warning")).toBeNull()
      expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint title_hint")
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps campaign draft submission unblocked when a title PII warning is active and avoids hydration warnings on prefilled PII", async () => {
    const action = vi.fn(async (_prev: ActionResult, formData: FormData): Promise<ActionResult> => {
      expect(formData.get("title")).toBe("Hỗ trợ bé Bình liên hệ 0912345678")
      return { ok: true, message: "Đã tạo bản nháp." }
    })

    act(() => {
      root.render(createElement(StartCampaignForm, { action }))
    })

    setInputValue(titleInput(), "Hỗ trợ bé Bình liên hệ 0912345678")
    setInputValue(goalInput(), "50.000.000")
    expect(container.querySelector("#title_pii_warning")).not.toBeNull()

    const form = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).toHaveBeenCalledTimes(1)

    // Prefilled PII in initialDraft hydrates cleanly with zero console.error warnings
    act(() => root.unmount())
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const ssrContainer = document.createElement("div")
    const prefilled: StartCampaignInitialDraft = {
      campaignType: "give",
      title: "Hỗ trợ khẩn cấp 0912345678",
      formattedGoal: "50.000.000",
    }
    ssrContainer.innerHTML = renderToString(
      createElement(StartCampaignForm, { action: async () => null, initialDraft: prefilled })
    )
    document.body.append(ssrContainer)
    let hydratedRoot!: Root
    try {
      act(() => {
        hydratedRoot = hydrateRoot(
          ssrContainer,
          createElement(StartCampaignForm, { action: async () => null, initialDraft: prefilled })
        )
      })
      expect(errorSpy).not.toHaveBeenCalled()
      expect(ssrContainer.querySelector("#title_pii_warning")).not.toBeNull()
      expect(ssrContainer.querySelector<HTMLInputElement>("#title")?.getAttribute("aria-describedby")).toBe(
        "title_length_hint title_pii_warning"
      )
      expect(ssrContainer.innerHTML).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|amber|yellow|orange|red|emerald|green)-/
      )
    } finally {
      act(() => hydratedRoot.unmount())
      ssrContainer.remove()
      root = createRoot(container)
    }
  })
})

describe("StartCampaignForm unsaved-draft beforeunload guard & live title counter (Give v126E, DOS/Give#1670)", () => {
  function countBeforeUnloadCalls(spy: ReturnType<typeof vi.spyOn>) {
    return spy.mock.calls.filter((call: unknown[]) => call[0] === "beforeunload").length
  }

  function dispatchBeforeUnload() {
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent
    Object.defineProperty(event, "returnValue", {
      writable: true,
      value: undefined,
    })
    window.dispatchEvent(event)
    return event
  }

  it("attaches beforeunload only when dirty, deduplicates registration, and detaches on revert, reset, or unmount", () => {
    vi.useFakeTimers()
    const addSpy = vi.spyOn(window, "addEventListener")
    const removeSpy = vi.spyOn(window, "removeEventListener")
    const localSetSpy = vi.spyOn(window.localStorage, "setItem")
    const sessionSetSpy = vi.spyOn(window.sessionStorage, "setItem")
    try {
      // 1. Pristine empty form -> no beforeunload listener attached
      renderForm()
      expect(countBeforeUnloadCalls(addSpy)).toBe(0)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      // 2. Typing title makes form dirty -> attaches once across repeated keystrokes
      setInputValue(titleInput(), "A")
      expect(countBeforeUnloadCalls(addSpy)).toBe(1)
      const dirtyEvent = dispatchBeforeUnload()
      expect(dirtyEvent.defaultPrevented).toBe(true)
      expect(dirtyEvent.returnValue).toBe("")

      setInputValue(titleInput(), "Áo ấm cho em nhỏ vùng cao")
      expect(countBeforeUnloadCalls(addSpy)).toBe(1)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)

      // 3. Clearing title back to pristine detaches listener cleanly
      setInputValue(titleInput(), "")
      expect(countBeforeUnloadCalls(removeSpy)).toBe(1)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      // 4. Dirtying via type, goal, or template attaches; reverting detaches
      act(() => typeRadio("back").click())
      expect(countBeforeUnloadCalls(addSpy)).toBe(2)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      act(() => typeRadio("give").click())
      expect(countBeforeUnloadCalls(removeSpy)).toBe(2)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      setInputValue(goalInput(), "50.000.000")
      expect(countBeforeUnloadCalls(addSpy)).toBe(3)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      setInputValue(goalInput(), "")
      expect(countBeforeUnloadCalls(removeSpy)).toBe(3)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      act(() => templateRadio("medical_emergency").click())
      expect(countBeforeUnloadCalls(addSpy)).toBe(4)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      act(() => templateRadio("blank").click())
      expect(countBeforeUnloadCalls(removeSpy)).toBe(4)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      // 5. form.reset() clears dirty state and detaches listener
      setInputValue(titleInput(), "Bản nháp tạm thời")
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      const form = container.querySelector<HTMLFormElement>("form")!
      act(() => {
        form.reset()
        vi.runAllTimers()
      })
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      // 6. Unmounting while dirty removes listener cleanly
      setInputValue(titleInput(), "Còn dở dang")
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      const removesBeforeUnmount = countBeforeUnloadCalls(removeSpy)
      act(() => root.unmount())
      expect(countBeforeUnloadCalls(removeSpy)).toBe(removesBeforeUnmount + 1)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      // Zero new localStorage/sessionStorage persistence during form edits
      expect(localSetSpy).not.toHaveBeenCalled()
      expect(sessionSetSpy).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      root = createRoot(container)
    }
  })

  it("treats pre-filled initialDraft, initialTemplateId, and sessionStorage drafts as pristine until edited", () => {
    const addSpy = vi.spyOn(window, "addEventListener")

    // 1. Pre-filled initialDraft
    renderForm({
      campaignType: "back",
      title: "Kỳ Sử Đại Việt mùa 2",
      formattedGoal: "80.000.000",
    })
    expect(countBeforeUnloadCalls(addSpy)).toBe(0)
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

    setInputValue(titleInput(), "Kỳ Sử Đại Việt mùa 3")
    expect(countBeforeUnloadCalls(addSpy)).toBe(1)
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true)

    setInputValue(titleInput(), "Kỳ Sử Đại Việt mùa 2")
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

    // 2. Pre-filled initialTemplateId
    act(() => root.unmount())
    addSpy.mockClear()
    root = createRoot(container)
    act(() => {
      root.render(
        createElement(StartCampaignForm, {
          action: async () => null,
          initialTemplateId: "creative_community_project",
        })
      )
    })
    expect(countBeforeUnloadCalls(addSpy)).toBe(0)
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

    // 3. Hydrated sessionStorage draft (under React StrictMode double-effect SSR + hydrateRoot)
    act(() => root.unmount())
    addSpy.mockClear()
    writeLaunchDraftSession({
      kind: "creative",
      title: "Thư viện cộng đồng bản Mây",
      goalVnd: 120_000_000,
    })
    const ssrDiv = document.createElement("div")
    ssrDiv.innerHTML = renderToString(createElement(StartCampaignForm, { action: async () => null }))
    document.body.append(ssrDiv)
    let hydratedRoot!: Root
    try {
      act(() => {
        hydratedRoot = hydrateRoot(
          ssrDiv,
          createElement(StrictMode, null, createElement(StartCampaignForm, { action: async () => null }))
        )
      })
      expect(countBeforeUnloadCalls(addSpy)).toBe(0)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

      const hydratedTitle = ssrDiv.querySelector<HTMLInputElement>("#title")!
      expect(hydratedTitle.value).toBe("Thư viện cộng đồng bản Mây")
      setInputValue(hydratedTitle, "Thư viện cộng đồng bản Mây 2027")
      expect(countBeforeUnloadCalls(addSpy)).toBe(1)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
    } finally {
      act(() => hydratedRoot.unmount())
      ssrDiv.remove()
      root = createRoot(container)
    }

    // 4. Pre-hydration edit on #goal_amount while sessionStorage restores #title still attaches beforeunload
    act(() => root.unmount())
    addSpy.mockClear()
    writeLaunchDraftSession({
      kind: "charity",
      title: "Nước sạch bản Mây",
      goalVnd: null,
    })
    const preHydrationDiv = document.createElement("div")
    preHydrationDiv.innerHTML = renderToString(createElement(StartCampaignForm, { action: async () => null }))
    document.body.append(preHydrationDiv)
    const preGoal = preHydrationDiv.querySelector<HTMLInputElement>("#goal_amount")!
    preGoal.value = "90.000.000"
    let preHydrationRoot!: Root
    try {
      act(() => {
        preHydrationRoot = hydrateRoot(preHydrationDiv, createElement(StartCampaignForm, { action: async () => null }))
      })
      expect(preHydrationDiv.querySelector<HTMLInputElement>("#title")?.value).toBe("Nước sạch bản Mây")
      expect(preHydrationDiv.querySelector<HTMLInputElement>("#goal_amount")?.value).toBe("90.000.000")
      expect(countBeforeUnloadCalls(addSpy)).toBe(1)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
    } finally {
      act(() => preHydrationRoot.unmount())
      preHydrationDiv.remove()
      root = createRoot(container)
    }
  })

  it("clears beforeunload before valid submit or NEXT_REDIRECT and restores it on failed submit", async () => {
    let beforeUnloadPreventedDuringAction: boolean | null = null
    let mode: "fail" | "throw" | "ok" | "redirect" = "fail"

    const action = vi.fn(async (): Promise<ActionResult> => {
      beforeUnloadPreventedDuringAction = dispatchBeforeUnload().defaultPrevented
      if (mode === "fail") {
        return { ok: false, message: "Vui lòng kiểm tra lại tiêu đề." }
      }
      if (mode === "throw") {
        throw new Error("Network error")
      }
      if (mode === "redirect") {
        throw Object.assign(new Error("NEXT_REDIRECT /quan-ly/chien-dich/456"), {
          digest: "NEXT_REDIRECT;replace;/quan-ly/chien-dich/456;303;",
        })
      }
      return { ok: true, message: "Đã tạo bản nháp." }
    })

    // Seed sessionStorage draft so clearing it on submit also tests re-render behavior
    writeLaunchDraftSession({
      kind: "charity",
      title: "Hỗ trợ học bổng vùng cao 2027",
      goalVnd: 50_000_000,
    })

    act(() => {
      root.render(createElement(StartCampaignForm, { action }))
    })
    setInputValue(titleInput(), "Hỗ trợ học bổng vùng cao 2027 mới")
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true)

    const form = container.querySelector<HTMLFormElement>("form")!

    // 1. Failed ActionResult clears guard during submit and restores it after failure
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(beforeUnloadPreventedDuringAction).toBe(false)
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true)

    // 2. Non-redirect unexpected error caught by an error boundary unmounts cleanly without leaking beforeunload
    mode = "throw"
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    let caughtErr: unknown = null
    act(() => root.unmount())
    const errDiv = document.createElement("div")
    document.body.append(errDiv)
    const errRoot = createRoot(errDiv, {
      onUncaughtError(err) {
        caughtErr = err
      },
    })
    try {
      act(() => {
        errRoot.render(
          createElement(
            RedirectBoundary,
            {
              onError: (err) => {
                caughtErr = err
              },
            },
            createElement(StartCampaignForm, { action })
          )
        )
      })
      const errTitle = errDiv.querySelector<HTMLInputElement>("#title")!
      setInputValue(errTitle, "Bản nháp khi lỗi mạng")
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      const errForm = errDiv.querySelector<HTMLFormElement>("form")!
      await act(async () => {
        errForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
      expect(beforeUnloadPreventedDuringAction).toBe(false)
      expect((caughtErr as Error | null)?.message).toContain("Network error")
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)
    } finally {
      errorSpy.mockRestore()
      act(() => errRoot.unmount())
      errDiv.remove()
      root = createRoot(container)
    }

    // 3. Successful ActionResult clears beforeunload before action resolves and stays detached even after sessionStorage clears
    writeLaunchDraftSession({
      kind: "charity",
      title: "Hỗ trợ nước sạch bản Mây",
      goalVnd: 50_000_000,
    })
    mode = "ok"
    act(() => {
      root.render(createElement(StartCampaignForm, { action }))
    })
    setInputValue(titleInput(), "Hỗ trợ nước sạch bản Mây 2027")
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
    const okForm = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      okForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(beforeUnloadPreventedDuringAction).toBe(false)
    expect(readLaunchDraftSession()).toBeNull()
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false)

    // Editing again after a non-redirecting ok response re-enables the guard
    setInputValue(titleInput(), "Bản nháp mới sau khi lưu")
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true)

    // 4. NEXT_REDIRECT clears beforeunload before redirect propagates and stays detached
    mode = "redirect"
    act(() => root.unmount())
    const redirectSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const redirectDiv = document.createElement("div")
    document.body.append(redirectDiv)
    const redirectRoot = createRoot(redirectDiv, {
      onUncaughtError() {},
    })
    try {
      act(() => {
        redirectRoot.render(
          createElement(RedirectBoundary, { onError: () => {} }, createElement(StartCampaignForm, { action }))
        )
      })
      const redirectTitle = redirectDiv.querySelector<HTMLInputElement>("#title")!
      setInputValue(redirectTitle, "Chiến dịch sắp chuyển hướng")
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true)
      const redirectForm = redirectDiv.querySelector<HTMLFormElement>("form")!
      await act(async () => {
        redirectForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
      expect(beforeUnloadPreventedDuringAction).toBe(false)
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false)
    } finally {
      redirectSpy.mockRestore()
      act(() => redirectRoot.unmount())
      redirectDiv.remove()
      root = createRoot(container)
    }
  })

  it("renders a tabular-nums title counter (0..120) and inline min-length hint with aria-describedby and no aria-live chatter", () => {
    renderForm()

    const hintContainer = container.querySelector<HTMLElement>("#title_length_hint")!
    const minHint = container.querySelector<HTMLElement>("[data-title-min-hint]")!
    const counter = container.querySelector<HTMLElement>("[data-title-counter]")!

    expect(hintContainer).not.toBeNull()
    expect(hintContainer.hasAttribute("aria-live")).toBe(false)
    expect(hintContainer.hasAttribute("role")).toBe(false)
    expect(minHint.hasAttribute("aria-live")).toBe(false)
    expect(counter.hasAttribute("aria-live")).toBe(false)
    expect(counter.className).toContain("tabular-nums")
    expect(titleInput().getAttribute("aria-describedby")).toBe("title_length_hint")
    expect(titleInput().minLength).toBe(5)
    expect(titleInput().maxLength).toBe(120)

    // 0 chars
    expect(counter.textContent).toBe("0 / 120")
    expect(minHint.textContent).toBe("Tối thiểu 5 ký tự")
    expect(minHint.className).not.toContain("text-warning")

    // Whitespace-only (matches newCampaignSchema trim().min(5))
    setInputValue(titleInput(), "     ")
    expect(counter.textContent).toBe("5 / 120")
    expect(minHint.textContent).toBe("Tối thiểu 5 ký tự")

    // 2 trimmed chars with padding spaces
    setInputValue(titleInput(), "  ab ")
    expect(counter.textContent).toBe("5 / 120")
    expect(minHint.textContent).toBe("Cần thêm 3 ký tự (tối thiểu 5 ký tự)")
    expect(minHint.className).toContain("text-warning")

    // 1..4 chars
    setInputValue(titleInput(), "ABCD")
    expect(counter.textContent).toBe("4 / 120")
    expect(minHint.textContent).toBe("Cần thêm 1 ký tự (tối thiểu 5 ký tự)")
    expect(minHint.className).toContain("text-warning")

    // Exact lower valid bound (5 chars)
    setInputValue(titleInput(), "ABCDE")
    expect(counter.textContent).toBe("5 / 120")
    expect(minHint.textContent).toBe("Đạt tối thiểu 5 ký tự")
    expect(minHint.className).not.toContain("text-warning")

    // Exact upper valid bound (120 chars)
    const maxTitle = "A".repeat(120)
    setInputValue(titleInput(), maxTitle)
    expect(counter.textContent).toBe("120 / 120")
    expect(minHint.textContent).toBe("Đạt tối thiểu 5 ký tự")
    expect(counter.className).toContain("text-fg")

    // Over max bound (programmatic input bypass) highlights honestly
    setInputValue(titleInput(), "A".repeat(125))
    expect(counter.textContent).toBe("125 / 120")
    expect(counter.className).toContain("text-danger")

    // Zero U+2014 em-dashes and zero raw Tailwind palette classes in hint/counter markup
    expect(hintContainer.textContent).not.toContain("\u2014")
    expect(hintContainer.outerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|amber|yellow|orange|red|emerald|green)-/
    )
  })

  it("hydrates creative Reward Tier Ladder & Stretch Goal sessionStorage handoff cleanly on both PublicLaunchStepPreview and StartCampaignForm (Give v142C, DOS/Give#1850)", () => {
    writeLaunchDraftSession({
      kind: "creative",
      title: "",
      goalVnd: 125_631_000,
      summary: "Dự án Indie Game & Board Game: 4 bậc quà từ 390.000 ₫ đến 1.190.000 ₫ và 3 mốc mở rộng (120%-200%).",
      story:
        "## Cơ cấu bậc quà ủng hộ dự kiến\n- **Early Bird**: 390.000 ₫\n\n## Các mốc mở rộng (Stretch Goals)\n- **Mốc 120%**: Nâng cấp hộp cứng",
    })

    // 1. PublicLaunchStepPreview shows the staged goal, summary, and story without any URL query leak
    act(() => {
      root.render(
        createElement(PublicLaunchStepPreview, {
          initialDraft: parseLaunchDraftSearchParams({ kind: "creative" }),
        })
      )
    })
    expect(container.querySelector<HTMLInputElement>("#preview_goal")?.value).toBe("125.631.000")
    expect(container.querySelector<HTMLTextAreaElement>("#preview_summary")?.value).toContain("Indie Game & Board Game")
    expect(container.querySelector<HTMLTextAreaElement>("#preview_story")?.value).toContain(
      "Cơ cấu bậc quà ủng hộ dự kiến"
    )
    expect(container.querySelector("[data-starter-outline-details]")?.textContent).toContain("đã có nội dung phác thảo")

    // 2. StartCampaignForm hydrates creative goal, submits hidden summary & story, and shows the progressive-disclosure notice
    act(() => root.unmount())
    root = createRoot(container)
    renderForm({ campaignType: "back", hasExplicitKind: true })
    expect(typeRadio("back").checked).toBe(true)
    expect(goalInput().value).toBe("125.631.000")
    const form = container.querySelector<HTMLFormElement>("form")!
    const data = new FormData(form)
    expect(data.get("summary")).toContain("Indie Game & Board Game")
    expect(data.get("story")).toContain("Các mốc mở rộng (Stretch Goals)")
    const notice = container.querySelector("[data-hydrated-outline-notice]")
    expect(notice).not.toBeNull()
    expect(notice?.textContent).toContain("Đã đính kèm tóm tắt & khung mô tả đã phác thảo")
    expect(notice?.textContent).not.toContain("\u2014")
  })
})
