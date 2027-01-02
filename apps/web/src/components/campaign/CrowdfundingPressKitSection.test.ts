// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import * as clientDownload from "@/lib/client-download"
import type { CrowdfundingPressKitInput } from "@/lib/crowdfunding-press-kit"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CrowdfundingPressKitSection } from "./CrowdfundingPressKitSection"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const NOW_ISO = "2026-12-16T10:00:00.000Z"

function sampleInput(
  overrides: Partial<Omit<CrowdfundingPressKitInput, "now">> = {}
): Omit<CrowdfundingPressKitInput, "now"> {
  return {
    title: "Kỳ Sử Đại Việt — Boardgame lịch sử thời Trần",
    slug: "ky-su-dai-viet",
    type: "back",
    status: "live",
    summary: "Bộ boardgame chiến thuật tái hiện hào khí Đông A với 120 lá bài vẽ tay.",
    categoryLabel: "Trò chơi & Văn hóa",
    goalVnd: 120_000_000,
    stretchGoalVnd: 150_000_000,
    raisedVnd: 90_000_000,
    backersCount: 112,
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2027-01-15T00:00:00.000Z",
    hasActiveTiers: true,
    earlyBirdAvailable: true,
    rewardTiers: [
      {
        title: "Gói Early Bird",
        amountVnd: 850_000,
        isEarlyBird: true,
        deliveryLabel: "Dự kiến giao 03/2027",
        remainingSlots: 20,
      },
    ],
    origin: "https://give.vn",
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let initialHref: string

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("CrowdfundingPressKitSection (Give v142F, DOS/Give#1853)", () => {
  it("renders progressive disclosure closed by default, switches 4 VN channels, copies, and downloads .md/.txt locally", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    const downloaded: Array<{ filename: string; type: string; text: string }> = []
    vi.spyOn(clientDownload, "triggerBlobDownload").mockImplementation((blob, filename) => {
      void blob.text().then((text) => {
        downloaded.push({ filename, type: blob.type, text })
      })
    })
    if (typeof URL.createObjectURL !== "function") {
      Object.defineProperty(URL, "createObjectURL", { value: vi.fn(() => "blob:test"), configurable: true })
    }

    act(() => {
      root.render(
        createElement(CrowdfundingPressKitSection, {
          input: sampleInput(),
          nowIso: NOW_ISO,
          headingLevel: "h3",
          variant: "workbench",
        })
      )
    })

    const section = container.querySelector<HTMLElement>("[data-crowdfunding-press-kit]")!
    expect(section).not.toBeNull()
    expect(section.className.split(/\s+/)).toContain("print:hidden")
    // Closed by default: zero mounted [role="tab"] until opened
    expect(section.querySelectorAll('[role="tab"]')).toHaveLength(0)

    const details = section.querySelector<HTMLDetailsElement>("details[data-crowdfunding-press-kit-disclosure]")!
    expect(details).not.toBeNull()
    await act(async () => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })

    const tabs = [...section.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(tabs[0].getAttribute("data-press-kit-channel-tab")).toBe("facebook_group")
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")

    // 1-tap Copy on default Facebook Group channel
    const fbCopyBtn = section.querySelector<HTMLButtonElement>('[data-press-kit-channel-copy="facebook_group"] button')!
    expect(fbCopyBtn.className.split(/\s+/)).toContain("min-h-11")
    await act(async () => {
      fbCopyBtn.click()
    })
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("Chào cả nhà trong group"))
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("https://give.vn/chien-dich/ky-su-dai-viet"))

    // Switch to TikTok 45s script tab
    const tiktokTab = section.querySelector<HTMLButtonElement>('[data-press-kit-channel-tab="tiktok_script_45s"]')!
    act(() => {
      tiktokTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      tiktokTab.click()
    })
    expect(tiktokTab.getAttribute("aria-selected")).toBe("true")
    const tiktokPreview = section.querySelector<HTMLElement>('[data-press-kit-channel-preview="tiktok_script_45s"]')!
    expect(tiktokPreview.textContent).toContain("[0-3 giây - Hook mở đầu]")
    expect(tiktokPreview.textContent).toContain("[35-45 giây - Cam kết sao kê công khai & CTA]")

    // 1-tap Download .md and .txt
    const mdBtn = section.querySelector<HTMLButtonElement>('[data-press-kit-download="md"]')!
    const txtBtn = section.querySelector<HTMLButtonElement>('[data-press-kit-download="txt"]')!
    await act(async () => {
      mdBtn.click()
      txtBtn.click()
      await new Promise((r) => setTimeout(r, 10))
    })

    expect(downloaded).toHaveLength(2)
    expect(downloaded[0].filename).toBe("give-press-kit-ky-su-dai-viet.md")
    expect(downloaded[0].text.startsWith("\uFEFF")).toBe(true)
    expect(downloaded[0].text).toContain("## 1. Bài chia sẻ cộng đồng Facebook Group")
    expect(downloaded[1].filename).toBe("give-press-kit-ky-su-dai-viet.txt")
    expect(downloaded[1].text).toContain("BỘ PRESS KIT & KÊNH CỘNG ĐỒNG VN")

    const liveRegion = section.querySelector<HTMLElement>("[data-press-kit-live]")!
    expect(liveRegion.textContent).toContain("give-press-kit-ky-su-dai-viet.txt")

    // DESIGN.md invariants
    expect(section.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(section.querySelectorAll(".card")).toHaveLength(0)
    expect(section.innerHTML).not.toContain("rounded-full")
    expect(section.textContent).not.toContain("\u2014")
    expect(section.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
  })

  it("hydrates cleanly without SSR mismatch and respects demo bundle isolation & Safari regex safety", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const props = {
      input: sampleInput({ isDemo: true }),
      nowIso: NOW_ISO,
      headingLevel: "h2" as const,
      variant: "demo" as const,
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CrowdfundingPressKitSection, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CrowdfundingPressKitSection, props))
    })
    expect(host.querySelector('[data-press-kit-variant="demo"]')).not.toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
    act(() => hydrated?.unmount())
    host.remove()

    const src = readFileSync(resolve(__dirname, "./CrowdfundingPressKitSection.tsx"), "utf8")
    expect(src).not.toMatch(/\(\?<[=!]/)
    expect(src).not.toContain("@/lib/demo-campaign")
    expect(src).not.toContain("\u2014")
  })
})
