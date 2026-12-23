// @vitest-environment happy-dom
/**
 * Integration tests for `DonateForm` quick-pick VND chips, live formatting,
 * exact integer server-action submission, and zero-JS SSR fallback (DOS/Give#357).
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SPONSOR_ZERO_CUSTODY_DISCLOSURE, SponsorMatchCard } from "@/components/campaign/SponsorMatchCard"
import type { ActionResult } from "@/lib/errors"
import type { PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"

const donateMock = vi.hoisted(() =>
  vi.fn<(campaignId: string, state: ActionResult, form: FormData) => Promise<ActionResult>>(async () => ({
    ok: true,
    message: "ok",
  }))
)

vi.mock("@/app/(public)/donations/actions", () => ({ donate: donateMock }))

const { DonateForm, parseDonateAmountParam } = await import("./DonateForm")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

let container: HTMLDivElement
let root: Root

function dispatchPaste(input: HTMLInputElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text" ? text : "") },
  })
  input.dispatchEvent(event)
  return event
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  donateMock.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("DonateForm quick-pick VND amounts & formatting (DOS/Give#357)", () => {
  it("submits exact integer VND amount to donate action when selecting a quick-pick chip", async () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: true,
          ambassadorRef: "ab23cd45ef",
          ambassadorDisplayName: "CLB Sinh viên Xanh",
        })
      )
    })

    const form = container.querySelector("form")!
    const presetButtons = [...form.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
    expect(presetButtons.map((b) => b.textContent)).toEqual([
      "50.000\u00a0₫",
      "100.000\u00a0₫",
      "200.000\u00a0₫",
      "500.000\u00a0₫",
      "1.000.000\u00a0₫",
    ])

    // Tap 500.000 ₫ chip
    act(() => {
      presetButtons[3].click()
    })

    const visibleInput = form.querySelector<HTMLInputElement>("input#donate-amount")!
    expect(visibleInput.value).toBe("500.000")
    expect(presetButtons[3].getAttribute("aria-pressed")).toBe("true")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(donateMock).toHaveBeenCalledTimes(1)
    const [boundId, , submitted] = donateMock.mock.calls[0]
    expect(boundId).toBe(CAMPAIGN_ID)
    expect(submitted.getAll("amount")).toEqual(["500000"])
    expect(submitted.get("public_name")).toBe("Lan")
    expect(submitted.get("ambassador_ref")).toBe("ab23cd45ef")
  })

  it("submits exact integer VND amount when user pastes formatted text with symbols", async () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Minh",
          signedIn: false,
        })
      )
    })

    const form = container.querySelector("form")!
    const visibleInput = form.querySelector<HTMLInputElement>("input#donate-amount")!

    act(() => {
      dispatchPaste(visibleInput, "001.250.000 ₫")
    })
    expect(visibleInput.value).toBe("1.250.000")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(donateMock).toHaveBeenCalledTimes(1)
    const [, , submitted] = donateMock.mock.calls[0]
    expect(submitted.getAll("amount")).toEqual(["1250000"])
  })

  it("renders a single named amount input in SSR HTML for zero-JS submission", () => {
    const html = renderToStaticMarkup(
      createElement(DonateForm, {
        campaignId: CAMPAIGN_ID,
        defaultName: "Lan",
        signedIn: false,
      })
    )
    const div = document.createElement("div")
    div.innerHTML = html

    const amountInputs = div.querySelectorAll('input[name="amount"]')
    expect(amountInputs).toHaveLength(1)
    expect(amountInputs[0].id).toBe("donate-amount")
    expect(div.querySelector('label[for="donate-amount"]')?.textContent).toBe("Số tiền ủng hộ (đồng)")
  })

  it("filters quick-pick presets below an explicit minAmount", () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: true,
          minAmount: 200_000,
        })
      )
    })

    const buttons = [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
    expect(buttons.map((b) => b.textContent)).toEqual(["200.000\u00a0₫", "500.000\u00a0₫", "1.000.000\u00a0₫"])
  })

  it("sanitizes ?amount= query values strictly within campaign bounds (DOS/Give#796)", () => {
    const bounds = { minAmount: 20_000, maxAmount: 500_000_000 }
    expect(parseDonateAmountParam("200000", bounds)).toBe(200_000)
    expect(parseDonateAmountParam(" 50000 ", bounds)).toBe(50_000)
    expect(parseDonateAmountParam("500000000", bounds)).toBe(500_000_000)

    for (const invalid of [
      undefined,
      ["200000", "500000"],
      "",
      "0",
      "0200000",
      "-200000",
      "19999",
      "500000001",
      "200.000",
      "200000.5",
      "2e5",
      "200000abc",
    ]) {
      expect(parseDonateAmountParam(invalid, bounds)).toBeUndefined()
    }

    // 13-digit VND bounds alignment (DOS/Give#810)
    expect(parseDonateAmountParam("1000000000000")).toBe(1_000_000_000_000)
    expect(parseDonateAmountParam("9999999999999")).toBe(9_999_999_999_999)
    expect(parseDonateAmountParam("10000000000000")).toBeUndefined()
    expect(parseDonateAmountParam("1000000000000", { maxAmount: 1_000_000_000_000 })).toBe(1_000_000_000_000)
    expect(parseDonateAmountParam("1000000000001", { maxAmount: 1_000_000_000_000 })).toBeUndefined()
  })

  it("replaces multi-sentence helper walls with accessible InfoTips outside checkbox label (DOS/Give#796)", () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: false,
        })
      )
    })

    const form = container.querySelector("form")!
    expect(form.querySelectorAll(".hint")).toHaveLength(0)

    const anonCheckbox = form.querySelector<HTMLInputElement>("input#donate-anonymous")!
    expect(anonCheckbox.getAttribute("aria-describedby")).toBe("donate-anonymous-info")
    const anonTooltip = form.querySelector("#donate-anonymous-info")!
    expect(anonTooltip.getAttribute("role")).toBe("tooltip")
    expect(anonTooltip.textContent).toContain("Give sẽ không hiện tên bạn trên Give")

    // InfoTip trigger is outside <label for="donate-anonymous">, so tapping (i) never toggles the checkbox
    const anonInfoTrigger = form.querySelector<HTMLButtonElement>(
      'button[aria-label="Lưu ý về quyền riêng tư khi ủng hộ ẩn danh"]'
    )!
    expect(anonInfoTrigger.closest("label")).toBeNull()
    expect(anonCheckbox.checked).toBe(false)
    act(() => {
      anonInfoTrigger.click()
    })
    expect(anonCheckbox.checked).toBe(false)

    const messageField = form.querySelector<HTMLTextAreaElement>("textarea#donate-message")!
    expect(messageField.getAttribute("aria-describedby")).toBe("donate-message-info")
    const messageTooltip = form.querySelector("#donate-message-info")!
    expect(messageTooltip.getAttribute("role")).toBe("tooltip")
    expect(messageTooltip.textContent).toContain("Tường lời chúc")
  })

  it("bridges SponsorMatchCard calculator CTA directly into DonateForm with live 1:1 match & milestone preview (DOS/Give#796)", async () => {
    const matchRow: PublicCampaignSponsorMatch = {
      id: "11111111-1111-4111-8111-111111111111",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Cổ phần Ánh Dương",
      sponsor_tagline: null,
      sponsor_website_url: null,
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 50_000_000,
      starts_at: "2026-11-01T00:00:00.000Z",
      ends_at: null,
      status: "active",
      eligible_community_vnd: 10_000_000,
      matched_commitment_vnd: 10_000_000,
      remaining_cap_vnd: 40_000_000,
      verified_amount_vnd: null,
      eligible_at_fulfillment_vnd: null,
      fulfilled_at: null,
      settlement_booked_at: null,
    }

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(SponsorMatchCard, {
            matches: [matchRow],
            campaignSlug: "xay-truong-ban-may",
            canDonate: true,
          }),
          createElement(
            "section",
            { id: "ung-ho" },
            createElement(DonateForm, {
              campaignId: CAMPAIGN_ID,
              defaultName: "Lan",
              signedIn: true,
              minAmount: 20_000,
              activeSponsorMatch: {
                sponsorName: matchRow.sponsor_name,
                ratioNum: 1,
                ratioDen: 1,
                matchCapVnd: matchRow.match_cap_vnd,
                remainingCapVnd: matchRow.remaining_cap_vnd,
              },
              milestones: [{ id: "m1", title: "Xây phòng học số 1", target_amount: 10_500_000, sort_order: 1 }],
              raised: 10_000_000,
            })
          )
        )
      )
    })

    const donateSection = container.querySelector<HTMLElement>("#ung-ho")!
    donateSection.scrollIntoView = vi.fn()

    // Select 500.000 ₫ in SponsorMatchCard calculator and click its CTA
    const calcFiveHundred = [
      ...container.querySelectorAll<HTMLButtonElement>("[data-sponsor-match-calculator] button"),
    ].find((btn) => btn.textContent?.includes("500.000"))!
    act(() => {
      calcFiveHundred.click()
    })

    const calcCta = container.querySelector<HTMLAnchorElement>("[data-sponsor-match-calculator] a")!
    expect(calcCta.getAttribute("href")).toBe("?amount=500000#ung-ho")
    act(() => {
      calcCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
    })

    const donateInput = container.querySelector<HTMLInputElement>("input#donate-amount")!
    expect(donateInput.value).toBe("500.000")

    const previewStrip = container.querySelector("[data-donate-impact-preview]")!
    expect(previewStrip.getAttribute("data-active")).toBe("true")
    const liveRegion = previewStrip.querySelector('p[aria-live="polite"]')!
    expect(liveRegion.textContent).toContain("+500.000")
    expect(liveRegion.textContent).toContain("1.000.000")
    expect(liveRegion.textContent).toContain("Đủ đạt mốc “Xây phòng học số 1”")
    expect(previewStrip.querySelector('[role="tooltip"]')?.textContent).toBe(SPONSOR_ZERO_CUSTODY_DISCLOSURE)

    const form = donateSection.querySelector("form")!
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })
    expect(donateMock).toHaveBeenCalledTimes(1)
    expect(donateMock.mock.calls[0][2].getAll("amount")).toEqual(["500000"])
  })

  it("collapses optional message behind 1-tap <details> and clarifies VietQR submit CTA + reassurance (DOS/Give#1190)", () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: false,
        })
      )
    })

    const form = container.querySelector("form")!
    const details = form.querySelector<HTMLDetailsElement>("[data-donate-message-disclosure]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("+ Thêm lời chúc gửi chiến dịch")
    expect(summary.className).toContain("min-h-11")

    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    expect(submit.textContent?.trim()).toBe("Lấy mã VietQR chuyển khoản")

    const reassurance = form.querySelector("[data-donate-reassurance]")!
    expect(reassurance.textContent?.trim()).toBe("0% phí · Không cần đăng nhập · Chuyển thẳng tài khoản chiến dịch")

    // Signed-in donors get the concise reassurance without redundant login copy
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: true,
        })
      )
    })
    expect(form.querySelector("[data-donate-reassurance]")?.textContent?.trim()).toBe(
      "0% phí · Chuyển thẳng tài khoản chiến dịch"
    )
  })

  it("auto-opens message <details> when defaultMessage is prefilled or donate returns a note error (DOS/Give#1190)", async () => {
    // 1. Prefilled defaultMessage renders open in SSR HTML
    const ssrHtml = renderToStaticMarkup(
      createElement(DonateForm, {
        campaignId: CAMPAIGN_ID,
        defaultName: "Lan",
        signedIn: false,
        defaultMessage: "Chúc chiến dịch thành công!",
      })
    )
    const ssrDiv = document.createElement("div")
    ssrDiv.innerHTML = ssrHtml
    const ssrDetails = ssrDiv.querySelector<HTMLDetailsElement>("[data-donate-message-disclosure]")!
    expect(ssrDetails.hasAttribute("open")).toBe(true)

    // 2. Server validation error referencing message auto-opens closed <details>
    donateMock.mockResolvedValueOnce({ ok: false, message: "Lời nhắn tối đa 500 ký tự" })
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: false,
        })
      )
    })
    const form = container.querySelector("form")!
    const details = form.querySelector<HTMLDetailsElement>("[data-donate-message-disclosure]")!
    expect(details.open).toBe(false)

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    expect(details.open).toBe(true)

    // 3. Native invalid event on textarea also opens <details>
    details.open = false
    const textarea = form.querySelector<HTMLTextAreaElement>("textarea#donate-message")!
    act(() => {
      textarea.dispatchEvent(new Event("invalid", { bubbles: false, cancelable: true }))
    })
    expect(details.open).toBe(true)
  })
})
