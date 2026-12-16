// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./Accordion"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
})

function renderAccordion(type: "single" | "multiple" = "multiple") {
  const rootProps = type === "single" ? { type: "single" as const, collapsible: true } : { type: "multiple" as const }
  act(() => {
    root.render(
      createElement(
        Accordion,
        rootProps,
        createElement(
          AccordionItem,
          { value: "q1" },
          createElement(AccordionTrigger, null, "Câu hỏi 1"),
          createElement(AccordionContent, null, "Câu trả lời 1")
        ),
        createElement(
          AccordionItem,
          { value: "q2" },
          createElement(AccordionTrigger, null, "Câu hỏi 2"),
          createElement(AccordionContent, null, "Câu trả lời 2")
        ),
        createElement(
          AccordionItem,
          { value: "q3" },
          createElement(AccordionTrigger, null, "Câu hỏi 3"),
          createElement(AccordionContent, null, "Câu trả lời 3")
        )
      )
    )
  })
}

describe("Accordion (Radix Accordion + DESIGN.md 6 & 10)", () => {
  it("renders 44px heading-wrapped button triggers, inset focus rings, and opacity-only 150ms motion", () => {
    renderAccordion("multiple")

    const headings = [...container.querySelectorAll("h3")]
    expect(headings).toHaveLength(3)

    const triggers = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="accordion-trigger"]')]
    expect(triggers).toHaveLength(3)
    for (const trigger of triggers) {
      expect(trigger.tagName).toBe("BUTTON")
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      expect(trigger.className).toContain("min-h-11")
      expect(trigger.className).toContain("focus-visible:-outline-offset-2")
      expect(trigger.className).toContain("motion-reduce:transition-none")
      expect(trigger.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
    }
  })

  it("supports multiple open items simultaneously and full ArrowDown/ArrowUp/Home/End keyboard navigation", () => {
    renderAccordion("multiple")

    const triggers = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="accordion-trigger"]')]

    act(() => {
      triggers[0].click()
    })
    expect(triggers[0].getAttribute("aria-expanded")).toBe("true")
    expect(container.textContent).toContain("Câu trả lời 1")

    act(() => {
      triggers[1].click()
    })
    expect(triggers[0].getAttribute("aria-expanded")).toBe("true")
    expect(triggers[1].getAttribute("aria-expanded")).toBe("true")
    expect(container.textContent).toContain("Câu trả lời 1")
    expect(container.textContent).toContain("Câu trả lời 2")

    // Keyboard navigation between triggers.
    act(() => {
      triggers[0].focus()
      triggers[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    expect(document.activeElement).toBe(triggers[1])

    act(() => {
      triggers[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    })
    expect(document.activeElement).toBe(triggers[2])

    act(() => {
      triggers[2].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    })
    expect(document.activeElement).toBe(triggers[0])
  })

  it("preserves closed panel text in SSR HTML with forceMount disclosure classes", () => {
    const html = renderToStaticMarkup(
      createElement(
        Accordion,
        { type: "multiple" },
        createElement(
          AccordionItem,
          { value: "seo" },
          createElement(AccordionTrigger, { headingLevel: "h4" }, "Minh bạch sao kê?"),
          createElement(AccordionContent, { forceMount: true }, "Sao kê được công khai theo thời gian thực.")
        )
      )
    )

    expect(html).toContain("<h4")
    expect(html).toContain("Sao kê được công khai theo thời gian thực.")
    expect(html).not.toContain("data-[state=closed]:hidden")
    expect(html).toContain("accordion-content")
    expect(html).toContain('data-slot="accordion-content-grid"')
    expect(html).toContain("data-force-mount")
    expect(html).toContain("data-[state=open]:animate-accordion-down")
    expect(html).toContain("data-[state=closed]:animate-accordion-up")
    expect(html).toContain("motion-reduce:animate-none")
    expect(html).toContain("motion-reduce:transition-none")
    expect(html).toContain("print:block")
  })

  it("wires --radix-accordion-content-height keyframes and forceMount transitions in globals.css", () => {
    const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css")
    const css = readFileSync(cssPath, "utf8")

    expect(css).toContain("--animate-accordion-down: give-accordion-down var(--duration-base) var(--ease-out-quart);")
    expect(css).toContain("--animate-accordion-up: give-accordion-up var(--duration-fast) var(--ease-out-quart);")
    expect(css).toMatch(/@keyframes give-accordion-down\s*\{[\s\S]*?height:\s*var\(--radix-accordion-content-height\);/)
    expect(css).toMatch(/@keyframes give-accordion-up\s*\{[\s\S]*?height:\s*var\(--radix-accordion-content-height\);/)
    expect(css).toContain(".accordion-content[data-force-mount] > .accordion-content-grid")
    expect(css).toContain("grid-template-rows: 0fr;")
    expect(css).toContain("visibility: hidden;")
  })
})
