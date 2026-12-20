// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { CampaignDisclosure } from "./CampaignDisclosure"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.location.hash = ""
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.hash = ""
})

describe("CampaignDisclosure (DOS/Give#1032)", () => {
  it("expands temporarily during beforeprint and restores closed state on afterprint", () => {
    act(() => {
      root.render(
        createElement(
          CampaignDisclosure,
          { slot: "faq", title: "Câu hỏi thường gặp", count: 2 },
          createElement("section", { id: "hoi-dap" }, "Nội dung hỏi đáp")
        )
      )
    })

    const details = container.querySelector<HTMLDetailsElement>('details[data-campaign-disclosure="faq"]')!
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:[&::details-content]:block")

    act(() => {
      window.dispatchEvent(new Event("beforeprint"))
    })
    expect(details.open).toBe(true)

    act(() => {
      window.dispatchEvent(new Event("afterprint"))
    })
    expect(details.open).toBe(false)
  })

  it("auto-opens when URL hash targets an inner anchor and supports repeated openSignal triggers", () => {
    window.location.hash = "#hoi-dap"
    act(() => {
      root.render(
        createElement(
          CampaignDisclosure,
          { slot: "faq", title: "Câu hỏi thường gặp", openSignal: 0 },
          createElement("section", { id: "hoi-dap" }, "Nội dung hỏi đáp")
        )
      )
    })

    const details = container.querySelector<HTMLDetailsElement>('details[data-campaign-disclosure="faq"]')!
    expect(details.open).toBe(true)

    // User manually collapses, then openSignal increments -> re-opens cleanly
    details.open = false
    act(() => {
      root.render(
        createElement(
          CampaignDisclosure,
          { slot: "faq", title: "Câu hỏi thường gặp", openSignal: 1 },
          createElement("section", { id: "hoi-dap" }, "Nội dung hỏi đáp")
        )
      )
    })
    expect(details.open).toBe(true)
  })
})
