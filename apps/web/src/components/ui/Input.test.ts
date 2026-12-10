import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Input } from "./Input"
import { Label } from "./Label"
import { Separator } from "./Separator"
import { Textarea } from "./Textarea"

function renderMarkup(element: ReturnType<typeof createElement>) {
  const doc = new Window().document
  doc.body.innerHTML = renderToStaticMarkup(element)
  return doc
}

describe("Input, Textarea, Label, Separator (DESIGN.md tokens)", () => {
  it("renders Input with 44px height, semantic tokens, post-interaction error selectors, and className merge", () => {
    const doc = renderMarkup(
      createElement(Input, {
        id: "donor-email",
        type: "email",
        placeholder: "ban@example.com",
        required: true,
        "aria-invalid": true,
        className: "px-4 font-mono",
      })
    )

    const input = doc.querySelector('input[data-slot="input"]')!
    expect(input).not.toBeNull()
    expect(input.getAttribute("id")).toBe("donor-email")
    expect(input.getAttribute("type")).toBe("email")
    expect(input.getAttribute("placeholder")).toBe("ban@example.com")
    expect(input.hasAttribute("required")).toBe(true)
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(input.className).toContain("min-h-11")
    expect(input.className).toContain("rounded")
    expect(input.className).toContain("border-border")
    expect(input.className).toContain("bg-surface")
    expect(input.className).toContain("text-fg")
    expect(input.className).toContain("focus:border-primary")
    expect(input.className).toContain("focus:ring-2")
    expect(input.className).toContain("focus:ring-primary")
    expect(input.className).toContain("aria-invalid:border-danger")
    expect(input.className).toContain("user-invalid:border-danger")
    expect(input.className).toContain("motion-reduce:transition-none")
    // cn() merges px-4 over px-3 cleanly.
    expect(input.className).toContain("px-4")
    expect(input.className).not.toContain("px-3")
    expect(input.className).toContain("font-mono")
  })

  it("renders Textarea with min-h-24, vertical resize, semantic tokens, and className merge", () => {
    const doc = renderMarkup(
      createElement(Textarea, {
        id: "campaign-story",
        rows: 5,
        placeholder: "Kể câu chuyện của bạn...",
        className: "min-h-32",
      })
    )

    const textarea = doc.querySelector('textarea[data-slot="textarea"]')!
    expect(textarea).not.toBeNull()
    expect(textarea.getAttribute("id")).toBe("campaign-story")
    expect(textarea.getAttribute("rows")).toBe("5")
    expect(textarea.className).toContain("resize-y")
    expect(textarea.className).toContain("border-border")
    expect(textarea.className).toContain("bg-surface")
    expect(textarea.className).toContain("text-fg")
    expect(textarea.className).toContain("aria-invalid:border-danger")
    expect(textarea.className).toContain("user-invalid:border-danger")
    // cn() resolves min-h-32 over min-h-24 and min-h-11.
    expect(textarea.className).toContain("min-h-32")
    expect(textarea.className).not.toContain("min-h-24")
    expect(textarea.className).not.toContain("min-h-11")
  })

  it("renders Radix Label with htmlFor association and DESIGN.md typography tokens", () => {
    const doc = renderMarkup(createElement(Label, { htmlFor: "campaign-title", className: "mb-1" }, "Tên chiến dịch"))

    const label = doc.querySelector('label[data-slot="label"]')!
    expect(label).not.toBeNull()
    expect(label.getAttribute("for")).toBe("campaign-title")
    expect(label.textContent).toBe("Tên chiến dịch")
    expect(label.className).toContain("block")
    expect(label.className).toContain("text-sm")
    expect(label.className).toContain("font-medium")
    expect(label.className).toContain("text-fg")
    expect(label.className).toContain("mb-1")
    expect(label.className).not.toContain("mb-2")
  })

  it("renders Radix Separator in horizontal decorative and vertical semantic modes", () => {
    const horizontalDoc = renderMarkup(createElement(Separator))
    const horizontal = horizontalDoc.querySelector('[data-slot="separator"]')!
    expect(horizontal).not.toBeNull()
    expect(horizontal.getAttribute("role")).toBe("none")
    expect(horizontal.getAttribute("data-orientation")).toBe("horizontal")
    expect(horizontal.className).toContain("bg-border")
    expect(horizontal.className).toContain("data-[orientation=horizontal]:h-px")

    const verticalDoc = renderMarkup(
      createElement(Separator, { orientation: "vertical", decorative: false, className: "mx-2" })
    )
    const vertical = verticalDoc.querySelector('[data-slot="separator"]')!
    expect(vertical.getAttribute("role")).toBe("separator")
    expect(vertical.getAttribute("aria-orientation")).toBe("vertical")
    expect(vertical.getAttribute("data-orientation")).toBe("vertical")
    expect(vertical.className).toContain("data-[orientation=vertical]:w-px")
    expect(vertical.className).toContain("mx-2")
  })
})
