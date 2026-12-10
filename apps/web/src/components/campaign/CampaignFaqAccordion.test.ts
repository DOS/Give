// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { CampaignFaqAccordion } from "@/components/campaign/CampaignFaqAccordion"
import type { CampaignFaq } from "@/lib/campaign-faqs"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN = "44444444-4444-4444-8444-444444444444"

const SAMPLE_FAQS: CampaignFaq[] = [
  {
    id: "f-2",
    campaign_id: CAMPAIGN,
    question: "Câu thứ hai?",
    answer: '<img src=x onerror="alert(1)">Dòng an toàn',
    position: 2,
    created_at: "2026-11-22T00:00:00Z",
    updated_at: "2026-11-22T00:00:00Z",
  },
  {
    id: "f-1",
    campaign_id: CAMPAIGN,
    question: "Câu đầu tiên <script>x()</script>?",
    answer: "Trả lời đầu tiên.",
    position: 0,
    created_at: "2026-11-22T00:00:00Z",
    updated_at: "2026-11-22T00:00:00Z",
  },
]

describe("CampaignFaqAccordion (DOS/Give#316, #504)", () => {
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

  it("renders nothing when faqs is empty", () => {
    expect(renderToStaticMarkup(createElement(CampaignFaqAccordion, { faqs: [] }))).toBe("")
  })

  it("renders sorted Radix accordion items with SEO-crawlable answers and escapes raw HTML safely", () => {
    const html = renderToStaticMarkup(createElement(CampaignFaqAccordion, { faqs: SAMPLE_FAQS }))
    expect(html).toContain('id="hoi-dap"')
    expect(html).toContain('aria-labelledby="faq-heading"')
    expect(html).toContain('data-slot="accordion"')
    expect(html).toContain('data-slot="accordion-trigger"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("Trả lời đầu tiên.")
    expect(html.indexOf("Câu đầu tiên")).toBeLessThan(html.indexOf("Câu thứ hai?"))
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<img ")
    expect(html).toContain("&lt;script&gt;x()&lt;/script&gt;")
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;")
  })

  it("allows visitors to expand multiple FAQs simultaneously and navigate triggers by keyboard", () => {
    act(() => {
      root.render(createElement(CampaignFaqAccordion, { faqs: SAMPLE_FAQS }))
    })

    const triggers = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="accordion-trigger"]')]
    expect(triggers).toHaveLength(2)
    expect(triggers[0].textContent).toContain("Câu đầu tiên")
    expect(triggers[1].textContent).toContain("Câu thứ hai?")

    act(() => {
      triggers[0].click()
      triggers[1].click()
    })

    expect(triggers[0].getAttribute("aria-expanded")).toBe("true")
    expect(triggers[1].getAttribute("aria-expanded")).toBe("true")

    act(() => {
      triggers[0].focus()
      triggers[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    expect(document.activeElement).toBe(triggers[1])
  })
})
