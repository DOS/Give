import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  REALTIME_RECONCILE_EXPLANATION,
  REALTIME_RECONCILE_INFOTIP_LABEL,
  REALTIME_RECONCILE_LABEL,
  RealtimeReconcileBadge,
} from "./RealtimeReconcileBadge"

function parseHtml(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

describe("RealtimeReconcileBadge (DOS/Give#879)", () => {
  it("renders a non-interactive semantic brand badge by default (safe for clickable cards)", () => {
    const html = renderToStaticMarkup(createElement(RealtimeReconcileBadge))
    const doc = parseHtml(html)

    const badge = doc.querySelector("[data-realtime-reconcile-badge]")
    expect(badge).not.toBeNull()
    expect(badge?.tagName).toBe("SPAN")
    expect(badge?.textContent).toBe(REALTIME_RECONCILE_LABEL)
    expect(badge?.className).toContain("bg-primary-soft")
    expect(badge?.className).toContain("text-primary")
    expect(badge?.className).toContain("rounded")
    expect(badge?.className).not.toContain("rounded-full")
    expect(badge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(badge?.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Zero raw Tailwind palette classes and zero nested interactive controls
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:emerald|green|teal|slate|gray|zinc|neutral)-\d+/)
    expect(doc.querySelector("button")).toBeNull()
    expect(doc.querySelector("a")).toBeNull()
    expect(doc.querySelector('[role="tooltip"]')).toBeNull()
  })

  it("renders the full accessible <InfoTip> toggletip when showInfoTip is enabled", () => {
    const html = renderToStaticMarkup(createElement(RealtimeReconcileBadge, { showInfoTip: true }))
    const doc = parseHtml(html)

    const group = doc.querySelector("[data-realtime-reconcile-group]")
    expect(group).not.toBeNull()
    expect(group?.className.split(/\s+/)).toEqual(expect.arrayContaining(["max-w-full", "min-w-0", "flex-wrap"]))
    expect(group?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe(REALTIME_RECONCILE_LABEL)

    const trigger = doc.querySelector('button[data-slot="infotip-trigger"]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute("type")).toBe("button")
    expect(trigger?.getAttribute("aria-label")).toBe(REALTIME_RECONCILE_INFOTIP_LABEL)
    // 44x44px invisible touch hit area (DESIGN.md Section 6 InfoTip)
    expect(trigger?.className).toContain("before:size-11")

    const tooltip = doc.querySelector('[data-slot="infotip-popover"][role="tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toBe(REALTIME_RECONCILE_EXPLANATION)
    expect(tooltip?.getAttribute("popover")).toBe("auto")
    expect(trigger?.getAttribute("popovertarget")).toBe(tooltip?.getAttribute("id"))
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:emerald|green|teal|slate|gray|zinc|neutral)-\d+/)
  })
})
