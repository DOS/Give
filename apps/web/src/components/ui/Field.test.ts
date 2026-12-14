import { Window } from "happy-dom"
import { createElement, Fragment, type ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Field } from "./Field"
import { Input } from "./Input"

describe("Field hint association (DOS/Give#228)", () => {
  it("exposes the hint id while preserving caller-provided descriptions", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        createElement("p", { id: "existing-description" }, "Existing guidance."),
        Field({
          htmlFor: "details",
          label: "Details",
          hint: "Additional guidance.",
          hintId: "details-hint",
          children: createElement("textarea", {
            id: "details",
            "aria-describedby": "existing-description details-hint",
          }),
        })
      )
    )

    expect(doc.querySelector("label")?.getAttribute("for")).toBe("details")
    const description = doc.querySelector("textarea")?.getAttribute("aria-describedby")
    expect(description).toBe("existing-description details-hint")
    const descriptions = description!.split(/\s+/).map((id) => {
      const matches = doc.querySelectorAll(`[id="${id}"]`)
      expect(matches).toHaveLength(1)
      return matches[0].textContent
    })
    expect(descriptions).toEqual(["Existing guidance.", "Additional guidance."])
    expect(doc.getElementById("details-hint")?.className).toBe("hint")
    expect(doc.querySelector('[role="alert"]')).toBeNull()
  })
})

describe("Field accessible error announcement (DOS/Give#503)", () => {
  it("renders role=alert danger message and links aria-invalid + aria-describedby when error is present", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "donor-email",
          label: "Email nhận biên nhận",
          hint: "Ví dụ: ban@example.com",
          hintId: "donor-email-hint",
          error: "Vui lòng nhập địa chỉ email hợp lệ.",
        } as ComponentProps<typeof Field>,
        createElement(Input, {
          id: "donor-email",
          type: "email",
          "aria-describedby": "donor-email-hint",
        })
      )
    )

    const label = doc.querySelector('label[data-slot="label"]')!
    expect(label.getAttribute("for")).toBe("donor-email")

    const input = doc.getElementById("donor-email")!
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(input.getAttribute("aria-describedby")).toBe("donor-email-hint donor-email-error")

    const errorEl = doc.getElementById("donor-email-error")!
    expect(errorEl).not.toBeNull()
    expect(errorEl.getAttribute("role")).toBe("alert")
    expect(errorEl.className).toContain("text-danger")
    expect(errorEl.textContent).toContain("Vui lòng nhập địa chỉ email hợp lệ.")
    expect(errorEl.querySelector("svg")).not.toBeNull()
  })

  it("supports custom errorId and leaves wrapper divs untouched when direct child id does not match htmlFor", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "amount",
          label: "Số tiền",
          error: "Số tiền tối thiểu là 10.000 ₫.",
          errorId: "custom-amount-error",
        } as ComponentProps<typeof Field>,
        createElement(
          "div",
          { className: "flex gap-2" },
          createElement(Input, { id: "amount", "aria-invalid": true, "aria-describedby": "custom-amount-error" })
        )
      )
    )

    const wrapper = doc.querySelector("div.flex")!
    expect(wrapper.hasAttribute("aria-invalid")).toBe(false)
    expect(wrapper.hasAttribute("aria-describedby")).toBe(false)

    const errorEl = doc.getElementById("custom-amount-error")!
    expect(errorEl.getAttribute("role")).toBe("alert")
    expect(errorEl.textContent).toContain("Số tiền tối thiểu là 10.000 ₫.")
  })
})

describe("Field InfoTip integration (DOS/Give#696)", () => {
  it("keeps rendered markup identical when info is omitted", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "campaign-title",
          label: "Tên chiến dịch",
        } as ComponentProps<typeof Field>,
        createElement(Input, { id: "campaign-title" })
      )
    )

    const field = doc.querySelector('[data-slot="field"]')!
    expect(field.firstElementChild?.tagName).toBe("LABEL")
    expect(field.querySelector('[data-slot="infotip"]')).toBeNull()
    expect(doc.getElementById("campaign-title")?.hasAttribute("aria-describedby")).toBe(false)
  })

  it("renders inline InfoTip beside Label and wires aria-describedby with default id and label", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "donor-note",
          label: "Lời nhắn",
          hint: "Tối đa 200 ký tự.",
          hintId: "donor-note-hint",
          info: "Lời nhắn hiển thị công khai trên trang chiến dịch.",
        } as ComponentProps<typeof Field>,
        createElement(Input, {
          id: "donor-note",
          "aria-describedby": "donor-note-hint",
        })
      )
    )

    const label = doc.querySelector('label[data-slot="label"]')!
    expect(label.getAttribute("for")).toBe("donor-note")
    expect(label.className).toContain("mb-0")

    const trigger = doc.querySelector('[data-slot="infotip-trigger"]')!
    expect(trigger.getAttribute("aria-label")).toBe("Giải thích thêm về Lời nhắn")
    expect(trigger.getAttribute("popovertarget")).toBe("donor-note-info")

    const popover = doc.getElementById("donor-note-info")!
    expect(popover).not.toBeNull()
    expect(popover.getAttribute("role")).toBe("tooltip")
    expect(popover.textContent).toBe("Lời nhắn hiển thị công khai trên trang chiến dịch.")

    const input = doc.getElementById("donor-note")!
    expect(input.getAttribute("aria-describedby")).toBe("donor-note-hint donor-note-info")
    expect(input.hasAttribute("aria-invalid")).toBe(false)
  })

  it("supports custom infoId, infoLabel, infoVariant='help', and coexists with error wiring", () => {
    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "tax-id",
          label: "Mã số thuế",
          info: "Chỉ dùng cho biên nhận doanh nghiệp.",
          infoLabel: "Vì sao cần mã số thuế",
          infoVariant: "help",
          infoId: "custom-tax-info",
          error: "Mã số thuế không hợp lệ.",
        } as ComponentProps<typeof Field>,
        createElement(Input, { id: "tax-id" })
      )
    )

    const trigger = doc.querySelector('[data-slot="infotip-trigger"]')!
    expect(trigger.getAttribute("aria-label")).toBe("Vì sao cần mã số thuế")
    expect(trigger.getAttribute("popovertarget")).toBe("custom-tax-info")
    expect(trigger.innerHTML).toContain("M9.5 9.5a2.5")

    const input = doc.getElementById("tax-id")!
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(input.getAttribute("aria-describedby")).toBe("custom-tax-info tax-id-error")
  })

  it("treats empty or whitespace-only info strings as omitted and wires hintId consistently when info is set", () => {
    for (const blankInfo of ["", "   "]) {
      const doc = new Window().document
      doc.body.innerHTML = renderToStaticMarkup(
        createElement(
          Field,
          {
            htmlFor: "blank-info-field",
            label: "Ghi chú",
            info: blankInfo,
          } as ComponentProps<typeof Field>,
          createElement(Input, { id: "blank-info-field" })
        )
      )

      const field = doc.querySelector('[data-slot="field"]')!
      expect(field.firstElementChild?.tagName).toBe("LABEL")
      expect(field.querySelector('[data-slot="infotip"]')).toBeNull()
      expect(doc.getElementById("blank-info-field")?.hasAttribute("aria-describedby")).toBe(false)
    }

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(
      createElement(
        Field,
        {
          htmlFor: "bank-note",
          label: "Nội dung chuyển khoản",
          hint: "Nhập đúng mã GV để đối chiếu tự động.",
          hintId: "bank-note-hint",
          info: "Mã giúp hệ thống khớp giao dịch với chiến dịch.",
        } as ComponentProps<typeof Field>,
        createElement(Input, { id: "bank-note" })
      )
    )

    expect(doc.getElementById("bank-note")?.getAttribute("aria-describedby")).toBe("bank-note-hint bank-note-info")
  })
})
