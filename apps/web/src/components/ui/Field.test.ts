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
