// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  LazyCampaignPreflightAssistant,
  LazyCampaignUpdateAssistant,
  LazyClosingImpactAssistant,
  preloadOrganizerCoaches,
} from "./LazyOrganizerCoaches"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

afterEach(() => {
  document.body.innerHTML = ""
})

describe("LazyOrganizerCoaches code-splitting & semantic loading fallbacks (DOS/Give#786)", () => {
  it("keeps /quan-ly/chien-dich/[id]/page.tsx and ImpactReportSection.tsx free of static runtime AI coach imports", () => {
    const pageSrc = readFileSync(resolve(__dirname, "./page.tsx"), "utf8")
    const impactSrc = readFileSync(resolve(__dirname, "./ImpactReportSection.tsx"), "utf8")
    const lazySrc = readFileSync(resolve(__dirname, "./LazyOrganizerCoaches.tsx"), "utf8")

    expect(pageSrc).not.toContain("@/components/campaign/CampaignPreflightAssistant")
    expect(pageSrc).not.toContain("@/components/campaign/CampaignUpdateAssistant")
    expect(impactSrc).not.toContain("@/components/campaign/ClosingImpactAssistant")

    expect(lazySrc.startsWith('"use client"')).toBe(true)
    expect(lazySrc).toContain('import dynamic from "next/dynamic"')
    expect(lazySrc.match(/ssr:\s*false/g)).toHaveLength(3)
    expect(lazySrc).toContain("import type { CampaignPreflightAssistantProps }")
    expect(lazySrc).toContain("import type { CampaignUpdateAssistantProps }")
    expect(lazySrc).toContain("import type { ClosingImpactAssistantProps }")
  })

  it("renders lightweight semantic loading placeholders initially and resolves all three AI coaches on demand", async () => {
    const preflightLoadingHtml = renderToStaticMarkup(
      createElement(LazyCampaignPreflightAssistant, {
        surface: "editor",
        campaignId: CAMPAIGN,
        campaignType: "give",
        isOwner: true,
        initialDraft: {
          campaignType: "give",
          title: "Xây phòng học",
        },
      })
    )
    const updateLoadingHtml = renderToStaticMarkup(
      createElement(LazyCampaignUpdateAssistant, {
        campaignId: CAMPAIGN,
        campaignType: "give",
        canPublish: true,
        isOwner: true,
      })
    )
    const closingLoadingHtml = renderToStaticMarkup(
      createElement(LazyClosingImpactAssistant, {
        campaignId: CAMPAIGN,
        campaignTitle: "Xây phòng học",
        campaignSlug: "xay-phong-hoc",
        campaignType: "give",
        isOwner: true,
        summary: "",
        highlights: [],
        onChangeSummary: vi.fn(),
        onChangeHighlights: vi.fn(),
      })
    )

    for (const [html, attr, anchorId] of [
      [preflightLoadingHtml, "data-preflight-coach-loading", "campaign-preflight-assistant"],
      [updateLoadingHtml, "data-update-coach-loading", "campaign-update-assistant"],
      [closingLoadingHtml, "data-closing-coach-loading", "closing-impact-assistant"],
    ] as const) {
      const doc = new Window().document
      doc.body.innerHTML = html
      const placeholder = doc.querySelector(`[${attr}]`)!
      expect(placeholder).not.toBeNull()
      expect(placeholder.getAttribute("id")).toBe(anchorId)
      expect(placeholder.getAttribute("role")).toBe("status")
      expect(placeholder.className).toContain("bg-surface")
      expect(placeholder.className).toContain("border-border")
      expect(placeholder.className).toContain("text-muted")
      expect(placeholder.className).not.toContain("card")
      expect(placeholder.className).not.toContain("btn-primary")
    }

    await preloadOrganizerCoaches()

    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(
          createElement(
            "div",
            null,
            createElement(LazyCampaignPreflightAssistant, {
              surface: "editor",
              campaignId: CAMPAIGN,
              campaignType: "give",
              isOwner: true,
              initialDraft: {
                campaignType: "give",
                title: "Xây phòng học",
              },
            }),
            createElement(LazyCampaignUpdateAssistant, {
              campaignId: CAMPAIGN,
              campaignType: "give",
              canPublish: true,
              isOwner: true,
            }),
            createElement(LazyClosingImpactAssistant, {
              campaignId: CAMPAIGN,
              campaignTitle: "Xây phòng học",
              campaignSlug: "xay-phong-hoc",
              campaignType: "give",
              isOwner: true,
              summary: "",
              highlights: [],
              onChangeSummary: vi.fn(),
              onChangeHighlights: vi.fn(),
            })
          )
        )
      })

      expect(container.querySelector("[data-campaign-preflight-assistant]")).not.toBeNull()
      expect(container.querySelector("[data-campaign-update-assistant]")).not.toBeNull()
      expect(container.querySelector("[data-closing-impact-assistant]")).not.toBeNull()
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })
})
