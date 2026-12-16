// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerLaunchKitCampaignInput } from "@/lib/organizer-launch-kit"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CampaignLaunchKitPanel } from "./CampaignLaunchKitPanel"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const NOW_ISO = "2026-12-16T10:00:00.000Z"

function sampleCampaign(overrides: Partial<OrganizerLaunchKitCampaignInput> = {}): OrganizerLaunchKitCampaignInput {
  return {
    slug: "nuoc-sach-diem-truong-2026",
    title: "Nước sạch điểm trường vùng cao 2026",
    type: "give",
    status: "live",
    goal_amount: 275_000_000,
    starts_at: "2026-12-01T00:00:00.000Z",
    ends_at: "2027-01-31T00:00:00.000Z",
    prelaunch_public: false,
    payments_stopped_at: null,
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

describe("CampaignLaunchKitPanel (#lan-toa, DOS/Give#798)", () => {
  it("renders #lan-toa with beta.give.vn origin, poster/CSR links, and 1-tap copy for 3 templates", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    window.location.href = "https://beta.give.vn/me/campaigns/22222222-2222-4222-8222-222222222222"

    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign(),
          totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give-git-dev-metados.vercel.app",
          nowIso: NOW_ISO,
        })
      )
    })

    const section = container.querySelector("section#lan-toa")
    expect(section).not.toBeNull()
    expect(container.querySelector("[data-campaign-launch-kit]")?.getAttribute("data-launch-kit-origin")).toBe(
      "https://beta.give.vn"
    )

    // Distribution links all present for eligible live campaign
    expect(container.querySelector("[data-launch-kit-poster-a4]")?.getAttribute("href")).toBe(
      "/chien-dich/nuoc-sach-diem-truong-2026/ap-phich"
    )
    expect(container.querySelector("[data-launch-kit-poster-a5]")?.getAttribute("href")).toBe(
      "/chien-dich/nuoc-sach-diem-truong-2026/ap-phich?size=a5"
    )
    expect(container.querySelector("[data-launch-kit-statement-link]")?.getAttribute("href")).toBe(
      "/chien-dich/nuoc-sach-diem-truong-2026/sao-ke"
    )
    expect(container.querySelector("[data-launch-kit-csr-link]")?.getAttribute("href")).toBe("/de-xuat-csr")
    expect(container.querySelector("[data-launch-kit-public-link]")?.getAttribute("href")).toBe(
      "/chien-dich/nuoc-sach-diem-truong-2026"
    )
    expect(container.querySelector("[data-launch-kit-poster-note]")).toBeNull()

    // Copy campaign URL & all 3 templates with accessible live feedback
    const copyCampaignBtn = container.querySelector<HTMLButtonElement>("[data-launch-kit-copy-campaign-url] button")!
    await act(async () => {
      copyCampaignBtn.click()
    })
    expect(writeText).toHaveBeenLastCalledWith("https://beta.give.vn/chien-dich/nuoc-sach-diem-truong-2026")
    expect(copyCampaignBtn.textContent).toContain("Đã chép")

    for (const id of ["launch_post", "statement_update", "ambassador_invite"] as const) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-launch-kit-copy="${id}"] button`)!
      expect(btn).not.toBeNull()
      await act(async () => {
        btn.click()
      })
      expect(btn.textContent).toContain("Đã chép")
      expect(writeText.mock.calls.at(-1)?.[0]).toContain("https://beta.give.vn/chien-dich/nuoc-sach-diem-truong-2026")
    }

    // DESIGN.md v2 invariants: zero .btn-primary, zero .card .card, zero raw palette classes, zero rounded-full
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    const infoTriggers = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]')]
    expect(infoTriggers).toHaveLength(4)
    for (const trigger of infoTriggers) {
      expect((trigger.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    }
  })

  it("hides poster & /sao-ke links on approved pre-launch and shows #264 content_only badge for co-organizers", () => {
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            status: "approved",
            prelaunch_public: true,
            starts_at: "2027-01-15T00:00:00.000Z",
          }),
          totals: null,
          isOwner: false,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    expect(container.querySelector("[data-campaign-launch-kit]")?.getAttribute("data-launch-kit-scope")).toBe(
      "content_only"
    )
    expect(container.querySelector("[data-launch-kit-editor-badge]")?.textContent).toContain("Đồng tổ chức")
    expect(container.querySelector("[data-launch-kit-poster-a4]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-poster-a5]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-statement-link]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-copy-statement-url]")).toBeNull()
    expect(container.querySelector('[data-launch-kit-poster-note="prelaunch"]')).not.toBeNull()
  })

  it("renders nothing when the campaign is non-public (draft / in_review / suspended)", () => {
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ status: "draft" }),
          isOwner: true,
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("#lan-toa")).toBeNull()
  })
})
