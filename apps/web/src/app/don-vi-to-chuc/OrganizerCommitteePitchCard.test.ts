// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import * as canvasCards from "@/lib/canvas-cards"
import { buildOrganizerCommitteePitch, ORGANIZER_COMMITTEE_PITCH_COPY_LABEL } from "@/lib/organizer-committee-pitch"
import * as pitchCard from "@/lib/organizer-pitch-card-canvas"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { OrganizerCommitteePitchCard } from "./OrganizerCommitteePitchCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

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
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("OrganizerCommitteePitchCard (Give v108D, DOS/Give#1471)", () => {
  it("renders a compact print:hidden panel with secondary min-h-11 CopyButton, collapsed <details> with zero headings in <summary>, zero nested cards, zero .btn-primary, and semantic tokens only", () => {
    act(() => {
      root.render(createElement(OrganizerCommitteePitchCard, { origin: "https://give.vn" }))
    })

    const panel = container.querySelector<HTMLDivElement>("[data-organizer-committee-pitch]")
    expect(panel).not.toBeNull()
    expect(panel?.className).toContain("print:hidden")
    expect(panel?.className).toContain("bg-surface")
    expect(panel?.className).toContain("rounded-md")

    // Secondary CopyButton with exact label & 44px touch target; zero .btn-primary.
    const copyButton = container.querySelector<HTMLButtonElement>("[data-organizer-committee-pitch-copy-wrap] button")
    expect(copyButton).not.toBeNull()
    expect(copyButton?.textContent?.trim()).toBe(ORGANIZER_COMMITTEE_PITCH_COPY_LABEL)
    expect(copyButton?.className).toContain("btn-secondary")
    expect(copyButton?.className).toContain("min-h-11")
    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()

    // Collapsed-by-default native <details> preview with zero headings/buttons in <summary>.
    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-committee-pitch-details]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)

    const summary = details?.querySelector("summary")
    expect(summary).not.toBeNull()
    expect(summary?.className).toContain("min-h-11")
    expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(summary?.querySelector("a, button")).toBeNull()
    expect(summary?.querySelector("svg")?.hasAttribute("aria-hidden")).toBe(true)

    const preview = details?.querySelector<HTMLPreElement>("[data-organizer-committee-pitch-preview]")
    expect(preview).not.toBeNull()
    const expectedPitch = buildOrganizerCommitteePitch({ origin: "https://give.vn" })
    expect(preview?.textContent).toBe(expectedPitch)
    expect(preview?.textContent?.split("\n")).toHaveLength(6)
    expect(detectTextPiiKinds(preview?.textContent ?? "")).toEqual([])

    // InfoTip trigger carries a descriptive accessible name > 10 chars.
    const infoTrigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
    expect(infoTrigger).not.toBeNull()
    expect((infoTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)

    // Semantic tokens only (zero raw Tailwind palette classes).
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("copies the exact 6-line Vietnamese committee pitch to the clipboard on 1 click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(createElement(OrganizerCommitteePitchCard, { origin: "https://beta.give.vn" }))
    })

    const copyButton = container.querySelector<HTMLButtonElement>("[data-organizer-committee-pitch-copy-wrap] button")
    expect(copyButton).not.toBeNull()

    await act(async () => {
      copyButton?.click()
    })

    const expectedPitch = buildOrganizerCommitteePitch({ origin: "https://beta.give.vn" })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(expectedPitch)
    expect(copyButton?.textContent).toContain("Đã chép")
  })

  it("sanitizes unsafe origins to https://give.vn and respects Safe Mode realtimeEnabled=false", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(OrganizerCommitteePitchCard, {
          origin: "https://0901234567.give.vn",
          realtimeEnabled: false,
          defaultOpen: true,
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-committee-pitch-details]")
    expect(details?.open).toBe(true)

    const previewText = container.querySelector("[data-organizer-committee-pitch-preview]")?.textContent ?? ""
    expect(previewText).not.toContain("0901234567")
    expect(previewText).not.toContain("< 60 giây")
    expect(previewText).toContain("https://give.vn/nghi-dinh-93")
    expect(previewText).toContain("47 ngân hàng Việt Nam")

    const copyButton = container.querySelector<HTMLButtonElement>("[data-organizer-committee-pitch-copy-wrap] button")
    await act(async () => {
      copyButton?.click()
    })

    expect(writeText).toHaveBeenCalledWith(previewText)
    expect(detectTextPiiKinds(previewText)).toEqual([])
  })

  it.each([true, false])(
    "mounts the PNG card export and passes realtimeEnabled=%s through (Give v115D, #1549)",
    async (flag) => {
      vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
      vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")
      const render = vi.spyOn(pitchCard, "renderOrganizerPitchCardCanvas").mockReturnValue(true)

      act(() => {
        root.render(createElement(OrganizerCommitteePitchCard, { origin: "https://give.vn", realtimeEnabled: flag }))
      })
      const exportButton = container.querySelector<HTMLButtonElement>("[data-export-organizer-pitch-card]")
      expect(exportButton?.closest("details")).toBeNull()

      await act(async () => {
        exportButton?.click()
      })
      expect(render.mock.calls[0]?.[1]).toEqual(pitchCard.buildOrganizerPitchCardModel({ realtimeEnabled: flag }))
    }
  )
})
