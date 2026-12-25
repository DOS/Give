// @vitest-environment happy-dom
/** PledgeForm tier selection, money input and shipping fields (DOS/Give#216). */
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"
import { NO_REWARD, pledgeSchema, type PublicRewardTier } from "@/lib/pledges"

import { PledgeForm, type PledgeDefaults } from "./PledgeForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const LOW = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const HIGH = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const SOLD_OUT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const SHIPPING = { recipient: "Nguyễn Lan", phone: "0901234567", address: "12 Lý Thường Kiệt, Hà Nội" }
const plain = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 })

function tierRow(id: string, overrides: Partial<PublicRewardTier> = {}): PublicRewardTier {
  return {
    id,
    campaign_id: "campaign",
    title: id === LOW ? "Thiệp cảm ơn" : "Đèn bàn",
    description: null,
    min_amount: 100_000,
    quantity_limit: null,
    quantity_claimed: 0,
    quantity_remaining: null,
    estimated_delivery: null,
    requires_shipping: false,
    shipping_note: null,
    sort_order: 0,
    is_early_bird: false,
    available_until: null,
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root

function renderForm({
  defaults = {},
  ...props
}: Omit<Partial<ComponentProps<typeof PledgeForm>>, "defaults"> & { defaults?: Partial<PledgeDefaults> } = {}) {
  act(() => {
    root.render(
      createElement(PledgeForm, {
        action: async () => null,
        changing: false,
        tiers: [tierRow(LOW), tierRow(HIGH, { min_amount: 300_000, requires_shipping: true })],
        minContribution: 20_000,
        ...props,
        defaults: {
          tier: LOW,
          amount: null,
          public_name: "Lan",
          anonymous: false,
          message: "",
          shipping: null,
          ...defaults,
        },
      })
    )
  })
}

function radio(id: string) {
  const input = container.querySelector<HTMLInputElement>(`input[name="tier"][value="${id}"]`)
  expect(input, `missing tier ${id}`).toBeTruthy()
  return input!
}

function choose(id: string) {
  act(() => radio(id).click())
  expect(radio(id).checked).toBe(true)
}

function amountInput() {
  return container.querySelector<HTMLInputElement>("#pledge-amount")!
}

function typeAmount(value: string, caret: number = value.length) {
  // Use the native setter so React observes a user edit rather than updating its value tracker.
  act(() => {
    const input = amountInput()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.setSelectionRange(caret, caret)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function pasteAmount(text: string) {
  const input = amountInput()
  input.focus()
  input.setSelectionRange(0, input.value.length)
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text" ? text : "") },
  })
  act(() => {
    input.dispatchEvent(event)
  })
}

function expectAmount(amount: number) {
  expect(amountInput().value).toBe(plain.format(amount))
}

function expectHint(minimum: number) {
  expect(amountInput().getAttribute("aria-describedby")).toBe("pledge-amount-hint")
  expect(container.querySelector("#pledge-amount-hint")?.textContent).toBe(
    `Tối thiểu ${formatVnd(minimum)} cho lựa chọn này.`
  )
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    if (setter) {
      setter.call(textarea, value)
    } else {
      textarea.value = value
    }
    textarea.dispatchEvent(new Event("input", { bubbles: true }))
    textarea.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

function setInputValue(input: HTMLInputElement, value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    if (setter) {
      setter.call(input, value)
    } else {
      input.value = value
    }
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

function shippingFieldset() {
  return Array.from(container.querySelectorAll("fieldset")).find(
    (f) => f.querySelector("legend")?.textContent === "Địa chỉ nhận quà"
  )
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

describe("PledgeForm (DOS/Give#216)", () => {
  it("renders every reward radio and NO_REWARD, disabling sold-out tiers with their badge", () => {
    renderForm({
      tiers: [tierRow(LOW), tierRow(HIGH, { quantity_remaining: 2 }), tierRow(SOLD_OUT, { quantity_remaining: 0 })],
    })
    expect(container.querySelectorAll('input[type="radio"][name="tier"]')).toHaveLength(4)
    for (const id of [LOW, HIGH, SOLD_OUT, NO_REWARD]) expect(radio(id).required).toBe(true)
    expect(radio(LOW).checked).toBe(true)
    expect(radio(LOW).disabled).toBe(false)
    expect(radio(HIGH).disabled).toBe(false)
    expect(radio(NO_REWARD).disabled).toBe(false)
    expect(radio(NO_REWARD).closest("label")?.textContent).toContain("Ủng hộ không nhận quà")
    const soldOut = radio(SOLD_OUT)
    expect(soldOut.disabled).toBe(true)
    expect(soldOut.closest("label")?.querySelector("span.bg-danger-soft")?.textContent).toBe("Đã hết suất")
    act(() => soldOut.click())
    expect(soldOut.checked).toBe(false)
    expect(radio(LOW).checked).toBe(true)
  })

  it("keeps the open pledge's sold-out default tier enabled, even after switching away and back", () => {
    renderForm({
      tiers: [tierRow(LOW), tierRow(SOLD_OUT, { quantity_remaining: 0 })],
      changing: true,
      defaults: { tier: SOLD_OUT, amount: 250_000 },
    })
    expect(radio(SOLD_OUT).disabled).toBe(false)
    expect(radio(SOLD_OUT).checked).toBe(true)
    expect(radio(SOLD_OUT).closest("label")?.textContent).not.toContain("Đã hết suất")
    expectAmount(250_000)
    choose(LOW)
    choose(SOLD_OUT)
    expectAmount(250_000)
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("Lưu thay đổi")
  })

  describe("amount and minimum hint on tier changes", () => {
    it("raises a custom amount below the new tier minimum and updates the associated hint", () => {
      renderForm()
      expectAmount(100_000)
      expectHint(100_000)
      typeAmount("200.000")
      choose(HIGH)
      expectAmount(300_000)
      expectHint(300_000)
      expect(radio(LOW).checked).toBe(false)
    })

    it("resets an amount equal to the previous minimum when switching down, including NO_REWARD", () => {
      renderForm({ defaults: { tier: HIGH } })
      expectAmount(300_000)
      choose(LOW)
      expectAmount(100_000)
      expectHint(100_000)
      choose(NO_REWARD)
      expectAmount(20_000)
      expectHint(20_000)
    })

    it.each(["", "not money", "1,5", "0"])("resets an unparseable amount %j to the selected minimum", (typed) => {
      renderForm()
      typeAmount(typed)
      choose(HIGH)
      expectAmount(300_000)
      expectHint(300_000)
    })

    it("preserves a typed custom amount above both minimums with live Vietnamese dot formatting", () => {
      renderForm()
      typeAmount("500,000")
      expect(amountInput().value).toBe("500.000")
      choose(HIGH)
      expect(amountInput().value).toBe("500.000")
      expectHint(300_000)
      choose(LOW)
      expect(amountInput().value).toBe("500.000")
      expectHint(100_000)
      choose(NO_REWARD)
      expect(amountInput().value).toBe("500.000")
      expectHint(20_000)
      expect(new FormData(container.querySelector("form")!).getAll("amount")).toEqual(["500000"])
    })

    it("uses the campaign minimum when it exceeds a reward tier's minimum", () => {
      renderForm({ minContribution: 200_000 })
      expectAmount(200_000)
      expectHint(200_000)
      choose(HIGH)
      expectAmount(300_000)
      expectHint(300_000)
      choose(LOW)
      expectAmount(200_000)
      expectHint(200_000)
      choose(NO_REWARD)
      expectAmount(200_000)
      expectHint(200_000)
    })
  })

  describe("shipping address", () => {
    it.each([LOW, NO_REWARD, ""])("omits shipping fields for the initial non-shipping choice %j", (tier) => {
      renderForm({ defaults: { tier, shipping: SHIPPING } })
      expect(shippingFieldset()).toBeUndefined()
      expect(
        container.querySelector(
          '[name="ship_recipient"], [name="ship_phone"], [name="ship_address"], #ship-address-info'
        )
      ).toBeNull()
    })

    it.each([null, "Giao quà trong giờ hành chính."])(
      "mounts required, labelled shipping fields with optional note %j",
      (shippingNote) => {
        renderForm({
          tiers: [tierRow(LOW), tierRow(HIGH, { requires_shipping: true, shipping_note: shippingNote })],
          defaults: { shipping: SHIPPING },
        })
        expect(shippingFieldset()).toBeUndefined()
        choose(HIGH)
        const fieldset = shippingFieldset()!
        expect(fieldset).toBeTruthy()
        for (const [name, id, label, value] of [
          ["ship_recipient", "ship-recipient", "Người nhận", SHIPPING.recipient],
          ["ship_phone", "ship-phone", "Số điện thoại", SHIPPING.phone],
          ["ship_address", "ship-address", "Địa chỉ", SHIPPING.address],
        ]) {
          const field = fieldset.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!
          expect(field.id).toBe(id)
          expect(field.required).toBe(true)
          expect(field.value).toBe(value)
          expect(fieldset.querySelector(`label[for="${id}"]`)?.textContent).toBe(label)
        }
        expect(fieldset.querySelector('[name="ship_address"]')?.getAttribute("aria-describedby")).toBe(
          "ship-address-info"
        )
        const shipAddressInfo = fieldset.querySelector("#ship-address-info")
        expect(shipAddressInfo?.getAttribute("data-slot")).toBe("infotip-popover")
        expect(shipAddressInfo?.textContent).toContain("Chỉ người tạo dự án thấy địa chỉ này")
        const note = Array.from(fieldset.querySelectorAll("p")).find((p) => p.textContent === shippingNote)
        expect(!!note).toBe(shippingNote !== null)
      }
    )

    it.each([LOW, NO_REWARD])("unmounts shipping fields when switching from a shipping tier to %s", (tier) => {
      renderForm({ defaults: { tier: HIGH } })
      expect(shippingFieldset()).toBeTruthy()
      expect(container.querySelector<HTMLInputElement>('[name="ship_recipient"]')?.value).toBe("")
      choose(tier)
      expect(shippingFieldset()).toBeUndefined()
      expect(
        container.querySelector(
          '[name="ship_recipient"], [name="ship_phone"], [name="ship_address"], #ship-address-info'
        )
      ).toBeNull()
    })
  })

  describe("VndAmountField live editing, paste safety, and InfoTip progressive disclosure (DOS/Give#837)", () => {
    it("re-formats edits, chips, and VND pastes cleanly and submits digits for pledgeSchema", () => {
      renderForm({ defaults: { tier: LOW, amount: 200_000 } })
      const form = container.querySelector("form")!
      expectAmount(200_000)

      // Backspace last zero on "200.000" -> "20.000" (clean integer "20000")
      amountInput().focus()
      typeAmount("200.00", 6)
      expect(amountInput().value).toBe("20.000")
      expect(new FormData(form).getAll("amount")).toEqual(["20000"])

      // Restore 200.000 via quick-pick chip, then append digit -> "2.000.000" ("2000000")
      const chips = [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
      const chip200k = chips.find((btn) => btn.textContent === "200.000\u00a0₫")!
      expect(chip200k.classList.contains("min-h-11")).toBe(true)
      act(() => chip200k.click())
      expect(amountInput().value).toBe("200.000")

      typeAmount("200.0000", 8)
      expect(amountInput().value).toBe("2.000.000")
      expect(new FormData(form).getAll("amount")).toEqual(["2000000"])

      // Reset to 200.000 then prepend "1" -> "1.200.000" ("1200000")
      act(() => chip200k.click())
      typeAmount("1200.000", 1)
      expect(amountInput().value).toBe("1.200.000")
      expect(new FormData(form).getAll("amount")).toEqual(["1200000"])

      // Pasting "500.000 VND" / "500.000 VNĐ" / "500.000 ₫" produces valid pledgeSchema payload
      for (const pasted of ["500.000 VND", "500.000 VNĐ", "500.000 ₫"]) {
        pasteAmount(pasted)
        expect(amountInput().value).toBe("500.000")
        const data = new FormData(form)
        const parsed = pledgeSchema.safeParse({
          tier: String(data.get("tier") ?? ""),
          amount: String(data.get("amount") ?? ""),
          anonymous: String(data.get("anonymous") ?? ""),
          public_name: String(data.get("public_name") ?? ""),
          message: String(data.get("message") ?? ""),
        })
        expect(parsed.success).toBe(true)
        if (parsed.success) {
          expect(parsed.data.amount).toBe(500_000)
        }
      }
    })

    it("moves multi-sentence helper copy into InfoTip disclosures without toggling checkbox", () => {
      renderForm({ defaults: { tier: HIGH, shipping: SHIPPING } })
      const form = container.querySelector("form")!

      // Only the 1-line dynamic tier minimum hint uses .hint; zero multi-sentence inline text walls
      const hints = [...form.querySelectorAll(".hint")]
      expect(hints.map((el) => el.id)).toEqual(["pledge-amount-hint"])
      expect(form.querySelector("#ship-address-hint")).toBeNull()
      expect(form.querySelector("#pledge-anonymous-hint")).toBeNull()
      expect(form.querySelector("#pledge-message-hint")).toBeNull()

      // Anonymous checkbox has sibling InfoTip outside <label for="pledge-anonymous">
      const anonInput = form.querySelector<HTMLInputElement>("#pledge-anonymous")!
      expect(anonInput.getAttribute("aria-describedby")).toBe("pledge-anonymous-info")
      const anonPopover = form.querySelector("#pledge-anonymous-info")!
      expect(anonPopover.getAttribute("data-slot")).toBe("infotip-popover")
      expect(anonPopover.getAttribute("role")).toBe("tooltip")
      expect(anonPopover.textContent).toContain("Trang sao kê công khai của ngân hàng")

      const anonTrigger = anonPopover.parentElement!.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
      expect(anonTrigger.closest("label")).toBeNull()
      expect(anonInput.checked).toBe(false)
      act(() => anonTrigger.click())
      expect(anonInput.checked).toBe(false)

      // Message textarea carries Field InfoTip disclosure
      const messageField = form.querySelector<HTMLTextAreaElement>("#pledge-message")!
      expect(messageField.getAttribute("aria-describedby")).toBe("pledge-message-info")
      expect(form.querySelector("#pledge-message-info")?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(form.querySelector("#pledge-message-info")?.textContent).toContain("Tường lời chúc")
    })
  })

  describe("Early Bird reward tiers (DOS/Give#317)", () => {
    const EB_OPEN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
    const EB_EXPIRED = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
    const NOW = "2027-01-10T10:00:00.000Z"

    it("enables active Early Bird tiers with badge/deadline and disables expired Early Bird tiers", () => {
      renderForm({
        nowIso: NOW,
        tiers: [
          tierRow(EB_OPEN, {
            title: "Early Bird Mở",
            is_early_bird: true,
            available_until: "2027-01-12T10:00:00.000Z",
            quantity_remaining: 4,
          }),
          tierRow(EB_EXPIRED, {
            title: "Early Bird Hết Hạn",
            is_early_bird: true,
            available_until: "2027-01-10T09:59:00.000Z",
            quantity_remaining: 4,
          }),
        ],
        defaults: { tier: EB_OPEN },
      })

      expect(radio(EB_OPEN).disabled).toBe(false)
      expect(radio(EB_OPEN).closest("label")?.textContent).toContain("Ưu đãi Early Bird")
      expect(radio(EB_OPEN).closest("label")?.textContent).toContain("Ưu đãi đến")
      expect(radio(EB_OPEN).closest("label")?.textContent).toContain("Còn 4 suất")

      expect(radio(EB_EXPIRED).disabled).toBe(true)
      expect(radio(EB_EXPIRED).closest("label")?.textContent).toContain("Ưu đãi Early Bird")
      expect(radio(EB_EXPIRED).closest("label")?.textContent).toContain("Đã hết hạn ưu đãi")
    })

    it("marks an existing open pledge on an expired Early Bird tier while allowing switch to another tier or NO_REWARD", () => {
      renderForm({
        nowIso: NOW,
        changing: true,
        currentTierId: EB_EXPIRED,
        tiers: [
          tierRow(EB_EXPIRED, {
            title: "Early Bird Hết Hạn",
            is_early_bird: true,
            available_until: "2027-01-10T09:59:00.000Z",
            quantity_remaining: 4,
          }),
          tierRow(LOW),
        ],
        defaults: { tier: "" },
      })

      expect(radio(EB_EXPIRED).disabled).toBe(true)
      expect(radio(EB_EXPIRED).checked).toBe(false)
      const expiredCard = radio(EB_EXPIRED).closest("label")!
      expect(expiredCard.textContent).toContain("Mức hiện tại của bạn")
      expect(expiredCard.querySelector("span.bg-primary-soft.text-primary")?.textContent).toBe("Mức hiện tại của bạn")
      expect(expiredCard.textContent).toContain("Đã hết hạn ưu đãi")

      // DOS/Give#1348: multi-word tier status badges wrap inside min-w-0 flex containers
      for (const label of ["Ưu đãi Early Bird", "Mức hiện tại của bạn", "Đã hết hạn ưu đãi"]) {
        const badge = Array.from(expiredCard.querySelectorAll("span.rounded.font-semibold")).find(
          (el) => el.textContent?.trim() === label
        )
        expect(badge).toBeDefined()
        const classes = badge!.className.split(/\s+/)
        expect(classes).toEqual(
          expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
        )
        expect(classes).not.toContain("whitespace-nowrap")
        expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
        )
      }

      choose(LOW)
      expect(radio(LOW).checked).toBe(true)
      choose(NO_REWARD)
      expect(radio(NO_REWARD).checked).toBe(true)
    })
  })

  describe("Decree 13 public wish PII guard (Give v91C, DOS/Give#1262)", () => {
    it("preserves pledge-message attributes and shows zero warnings on normal wishes including VND amounts", () => {
      renderForm({ defaults: { tier: HIGH, shipping: SHIPPING } })
      const message = container.querySelector<HTMLTextAreaElement>("#pledge-message")!
      expect(message).not.toBeNull()
      expect(message.name).toBe("message")
      expect(message.getAttribute("rows")).toBe("3")
      expect(message.getAttribute("maxlength")).toBe("500")
      expect(message.placeholder).toBe("Ví dụ: Mong dự án sớm thành hiện thực!")
      expect(message.getAttribute("aria-describedby")).toBe("pledge-message-info")
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()

      for (const cleanWish of [
        "Mong dự án sớm đạt 150.000.000 ₫!",
        "Ủng hộ 500000 đ đồng hành cùng nhóm.",
        "Chúc dự án ra mắt thành công ngày 24/12/2026.",
      ]) {
        setTextareaValue(message, cleanWish)
        expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
        expect(message.getAttribute("aria-describedby")).toBe("pledge-message-info")
      }
    })

    it("shows plain-VN Decree 13 advisory warnings for phone, CCCD, email, and bank account and adapts shipping copy", () => {
      renderForm({ defaults: { tier: HIGH, shipping: SHIPPING } })
      const message = container.querySelector<HTMLTextAreaElement>("#pledge-message")!

      const cases: Array<{ sample: string; expectedLabel: string }> = [
        { sample: "Giao giờ hành chính gọi 0912345678 giúp mình", expectedLabel: "Số điện thoại" },
        { sample: "CCCD 001203045678 để xác nhận nhận quà", expectedLabel: "Số CCCD / CMND" },
        { sample: "Gửi tiến độ về lan.nguyen@example.com nhé", expectedLabel: "Địa chỉ email" },
        { sample: "Nếu hoàn tiền chuyển STK 19034567890123 nha", expectedLabel: "Số tài khoản ngân hàng" },
      ]

      for (const { sample, expectedLabel } of cases) {
        setTextareaValue(message, sample)
        const warning = container.querySelector<HTMLElement>("#pledge-message-pii-warning")!
        expect(warning).not.toBeNull()
        expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
        expect(warning.parentElement?.getAttribute("role")).toBe("status")
        expect(warning.parentElement?.getAttribute("aria-live")).toBe("polite")
        expect(warning.textContent).toContain(expectedLabel)
        expect(warning.textContent).toContain("Tường lời chúc công khai")
        expect(warning.textContent).toContain("Địa chỉ nhận quà riêng tư phía trên")
        expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
        expect(message.getAttribute("aria-describedby")).toBe("pledge-message-info pledge-message-pii-warning")
      }

      // Switching to a non-shipping tier adapts the advisory label so it does not point to an absent box above
      choose(LOW)
      const nonShippingWarning = container.querySelector<HTMLElement>("#pledge-message-pii-warning")!
      expect(nonShippingWarning).not.toBeNull()
      expect(nonShippingWarning.textContent).toContain("Địa chỉ nhận quà riêng tư khi chọn quà có giao hàng")
      expect(nonShippingWarning.textContent).not.toContain("phía trên")

      // Clearing PII removes the warning and restores aria-describedby cleanly
      setTextareaValue(message, "Chúc dự án sớm hoàn thành!")
      expect(container.querySelector("#pledge-message-pii-warning")).toBeNull()
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(message.getAttribute("aria-describedby")).toBe("pledge-message-info")
    })

    it("keeps private shipping fields completely unguarded and unchanged when editing phone or address", () => {
      renderForm({ defaults: { tier: HIGH, shipping: SHIPPING } })
      const fieldset = shippingFieldset()!
      const recipient = fieldset.querySelector<HTMLInputElement>("#ship-recipient")!
      const phone = fieldset.querySelector<HTMLInputElement>("#ship-phone")!
      const address = fieldset.querySelector<HTMLTextAreaElement>("#ship-address")!

      // Initial prefilled shipping phone/address trigger zero PII warnings
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(address.getAttribute("aria-describedby")).toBe("ship-address-info")

      // Editing phone, recipient, and shipping address with PII triggers zero PII warnings
      setInputValue(recipient, "Trần Minh")
      setInputValue(phone, "0987654321")
      setTextareaValue(address, "12 Lý Thường Kiệt, gọi 0987654321 hoặc email minh@example.com, CCCD 001203045678")

      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(fieldset.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(address.getAttribute("aria-describedby")).toBe("ship-address-info")
      expect(phone.getAttribute("aria-describedby")).toBeNull()
      expect(recipient.getAttribute("aria-describedby")).toBeNull()
    })

    it("flags prefilled PII in defaults.message without blocking form submission or payload parsing", async () => {
      const action = vi.fn(async () => null)
      const prefilledMessage = "Gọi 0912345678 khi gửi quà giúp mình nhé"
      renderForm({
        action,
        changing: true,
        defaults: { tier: HIGH, amount: 350_000, shipping: SHIPPING, message: prefilledMessage },
      })

      const form = container.querySelector("form")!
      const message = form.querySelector<HTMLTextAreaElement>("#pledge-message")!
      const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!

      expect(container.querySelector("#pledge-message-pii-warning")).not.toBeNull()
      expect(message.getAttribute("aria-describedby")).toBe("pledge-message-info pledge-message-pii-warning")
      expect(submitBtn.disabled).toBe(false)

      // FormData preserves the exact message and validates cleanly through pledgeSchema
      const data = new FormData(form)
      expect(data.get("message")).toBe(prefilledMessage)
      expect(data.get("ship_phone")).toBe(SHIPPING.phone)
      expect(data.get("ship_address")).toBe(SHIPPING.address)
      const parsed = pledgeSchema.safeParse({
        tier: String(data.get("tier") ?? ""),
        amount: String(data.get("amount") ?? ""),
        anonymous: String(data.get("anonymous") ?? ""),
        public_name: String(data.get("public_name") ?? ""),
        message: String(data.get("message") ?? ""),
      })
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect(parsed.data.message).toBe(prefilledMessage)
      }

      // Clicking submit still invokes the form action (strictly non-blocking)
      await act(async () => {
        submitBtn.click()
      })
      expect(action).toHaveBeenCalledTimes(1)
    })
  })
})
