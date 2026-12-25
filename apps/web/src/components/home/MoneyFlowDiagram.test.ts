/**
 * Covers the 3-step visual `MoneyFlowDiagram` in `#minh-bach` (DESIGN.md v2, DOS/Give#760):
 * ordered 3-step non-custodial money flow (VietQR -> dedicated campaign account with 0%
 * intermediary wallet -> GV reconciliation & public disbursement proofs), decorative SVG
 * connectors, zero nested bordered boxes, and Give semantic tokens only.
 */
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { MoneyFlowDiagram } from "./MoneyFlowDiagram"

const parser = new new Window().DOMParser()

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

describe("MoneyFlowDiagram (DOS/Give#760)", () => {
  it("renders an ordered 3-step non-custodial flow with responsive SVG connectors and semantic tokens", () => {
    const html = renderToStaticMarkup(createElement(MoneyFlowDiagram)).replace(/\u00a0/g, " ")
    const doc = parser.parseFromString(html, "text/html")

    const list = doc.querySelector("ol[data-money-flow-diagram]")
    expect(list).toBeTruthy()
    expect(list?.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "md:grid-cols-3"]))

    const steps = Array.from(doc.querySelectorAll("li[data-money-flow-step]"))
    expect(steps).toHaveLength(3)
    expect(steps.map((step) => step.querySelector("h3")?.textContent.trim())).toEqual([
      "Người ủng hộ (VietQR)",
      "Tài khoản riêng chiến dịch",
      "Give khớp mã GV & công khai sao kê",
    ])

    expect(html).toContain("0% qua ví trung gian")
    expect(html).toContain("Give không thu hộ và không giữ tiền")
    expect(html).toContain("hóa đơn giải ngân")

    // Steps 1 -> 2 and 2 -> 3 render decorative mobile (down) and desktop (right) connectors; step 3 has none.
    expect(doc.querySelectorAll('[data-money-flow-connector="mobile"]')).toHaveLength(2)
    expect(doc.querySelectorAll('[data-money-flow-connector="desktop"]')).toHaveLength(2)
    expect(steps[2].querySelector("[data-money-flow-connector]")).toBeNull()
    for (const connector of Array.from(doc.querySelectorAll("[data-money-flow-connector]"))) {
      expect(connector.getAttribute("aria-hidden")).toBe("true")
    }

    // DESIGN.md 5: one `.card` per step, zero nested `.card` or `rounded-full` pills, zero raw Tailwind palette classes.
    for (const step of steps) {
      expect(step.querySelectorAll(".card")).toHaveLength(1)
      const stepBadge = Array.from(step.querySelectorAll("span")).find((el) =>
        /^Bước \d+$/.test(el.textContent?.trim() ?? "")
      )!
      expect(stepBadge).toBeDefined()
      expect(stepBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      expect(stepBadge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(stepBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    }
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })
})
