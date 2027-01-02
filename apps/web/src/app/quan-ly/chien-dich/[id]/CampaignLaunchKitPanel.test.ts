// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerLaunchKitCampaignInput } from "@/lib/organizer-launch-kit"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CampaignLaunchKitPanel, EmbedWidgetErrorBoundary } from "./CampaignLaunchKitPanel"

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

async function waitForEmbedPreview(scope: Element): Promise<HTMLIFrameElement> {
  const start = Date.now()
  let frame = scope.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")
  while (!frame) {
    if (Date.now() - start > 5000) {
      throw new Error("Timed out waiting for lazy EmbedWidgetPanel chunk")
    }
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })
    frame = scope.querySelector<HTMLIFrameElement>("iframe[data-embed-preview-frame]")
  }
  return frame
}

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
    window.location.href = "https://beta.give.vn/quan-ly/chien-dich/22222222-2222-4222-8222-222222222222"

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
    const csrLink = container.querySelector<HTMLAnchorElement>("[data-launch-kit-csr-link]")
    expect(csrLink).not.toBeNull()
    expect(csrLink?.textContent).toContain("Soạn đề xuất mời doanh nghiệp 1:1 (A4)")
    const csrHref = csrLink?.getAttribute("href") ?? ""
    expect(csrHref.startsWith("/de-xuat-csr?")).toBe(true)
    const csrParams = new URLSearchParams(csrHref.split("?")[1])
    expect(csrParams.get("cap")).toBe("137500000")
    expect(csrParams.get("goal")).toBe("275000000")
    expect(csrParams.get("ratio")).toBe("1:1")
    expect(csrParams.get("title")).toBe("Nước sạch điểm trường vùng cao 2026")
    expect(csrParams.get("days")).toBe("46")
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
    expect(infoTriggers).toHaveLength(5)
    for (const trigger of infoTriggers) {
      expect((trigger.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    }

    // Campaign embed widget generator & lazy live preview inside #lan-toa (DOS/Give#903)
    const embedTile = container.querySelector("[data-launch-kit-embed]")!
    expect(embedTile).not.toBeNull()
    expect(embedTile.querySelector("iframe[data-embed-preview-frame]")).toBeNull()

    const embedDetails = embedTile.querySelector<HTMLDetailsElement>("details[data-launch-kit-embed-disclosure]")!
    expect(embedDetails).not.toBeNull()
    const embedSummary = embedDetails.querySelector("summary")!
    expect(embedSummary.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "sm:min-h-9"]))

    await act(async () => {
      embedDetails.open = true
      embedDetails.dispatchEvent(new Event("toggle"))
    })

    const previewFrame = await waitForEmbedPreview(embedTile)
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/nuoc-sach-diem-truong-2026")
    expect(previewFrame.getAttribute("height")).toBe("280")
    expect(previewFrame.getAttribute("loading")).toBe("lazy")

    const embedTextarea = embedTile.querySelector<HTMLTextAreaElement>("textarea")!
    expect(embedTextarea.value).toContain('src="https://beta.give.vn/embed/nuoc-sach-diem-truong-2026"')
    expect(embedTextarea.value).not.toContain("vercel.app")

    const compactBtn = [...embedTile.querySelectorAll("button")].find((b) => b.textContent?.includes("Thu gọn"))!
    const darkBtn = [...embedTile.querySelectorAll("button")].find((b) => b.textContent === "Tối")!
    act(() => {
      compactBtn.click()
      darkBtn.click()
    })
    expect(previewFrame.getAttribute("src")).toBe("/embed/nuoc-sach-diem-truong-2026?theme=dark&compact=1")
    expect(previewFrame.getAttribute("height")).toBe("180")
    expect(embedTextarea.value).toContain(
      'src="https://beta.give.vn/embed/nuoc-sach-diem-truong-2026?theme=dark&amp;compact=1"'
    )

    const copyEmbedBtn = [...embedTile.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Sao chép mã nhúng")
    )!
    await act(async () => {
      copyEmbedBtn.click()
    })
    expect(writeText).toHaveBeenLastCalledWith(embedTextarea.value)

    // Still preserves DESIGN.md v2 invariants after expanding embed panel.
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
  })

  it("hides poster & /sao-ke links on approved pre-launch and shows #264 content_only badge for co-organizers", async () => {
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
    const stageBadge = container.querySelector("[data-launch-kit-stage]")!
    expect(stageBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(stageBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(stageBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const editorBadge = container.querySelector("[data-launch-kit-editor-badge]")!
    expect(editorBadge.textContent).toContain("Đồng tổ chức")
    expect(editorBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(editorBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(editorBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(container.querySelector("[data-launch-kit-poster-a4]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-poster-a5]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-statement-link]")).toBeNull()
    expect(container.querySelector("[data-launch-kit-copy-statement-url]")).toBeNull()
    expect(container.querySelector('[data-launch-kit-poster-note="prelaunch"]')).not.toBeNull()
    // Approved pre-launch give campaign keeps the compact CSR 1:1 proposal CTA for #264 co-organizers too.
    const prelaunchCsrLink = container.querySelector<HTMLAnchorElement>("[data-launch-kit-csr-link]")
    expect(prelaunchCsrLink?.textContent).toContain("Soạn đề xuất mời doanh nghiệp 1:1 (A4)")
    expect(prelaunchCsrLink?.getAttribute("href")?.startsWith("/de-xuat-csr?")).toBe(true)
    // Pre-launch public campaigns and #264 content_only co-organizers can safely open the embed generator.
    const embedDetails = container.querySelector<HTMLDetailsElement>("details[data-launch-kit-embed-disclosure]")!
    expect(embedDetails).not.toBeNull()
    expect(container.querySelector("iframe[data-embed-preview-frame]")).toBeNull()
    await act(async () => {
      embedDetails.open = true
      embedDetails.dispatchEvent(new Event("toggle"))
    })
    const prelaunchFrame = await waitForEmbedPreview(container)
    expect(prelaunchFrame.getAttribute("src")).toBe("/embed/nuoc-sach-diem-truong-2026")
  })

  it("renders nothing when the campaign is non-public (draft / in_review / suspended)", () => {
    for (const status of ["draft", "in_review", "suspended"] as const) {
      act(() => {
        root.render(
          createElement(CampaignLaunchKitPanel, {
            campaign: sampleCampaign({ status }),
            isOwner: true,
            nowIso: NOW_ISO,
          })
        )
      })
      expect(container.querySelector("#lan-toa")).toBeNull()
      expect(container.querySelector("[data-launch-kit-embed]")).toBeNull()
    }
  })

  it("hydrates #lan-toa with lazy embed preview without hydration mismatch (DOS/Give#903)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/quan-ly/chien-dich/22222222-2222-4222-8222-222222222222"

    const props = {
      campaign: sampleCampaign(),
      totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
      isOwner: true,
      origin: "https://give-git-dev-metados.vercel.app",
      nowIso: NOW_ISO,
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CampaignLaunchKitPanel, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CampaignLaunchKitPanel, props))
    })

    expect(host.querySelector("[data-launch-kit-embed]")).not.toBeNull()
    expect(host.querySelector("iframe[data-embed-preview-frame]")).toBeNull()
    expect(host.querySelector("[data-campaign-launch-kit]")?.getAttribute("data-launch-kit-origin")).toBe(
      "https://beta.give.vn"
    )
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()
  })

  it("renders RealtimeReconcileBadge with InfoTip and <60s template copy strictly when isRealtimeReconciled === true (DOS/Give#925)", async () => {
    // Safe Mode / statement-only (default false): omits RealtimeReconcileBadge and <60s template wording
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ isRealtimeReconciled: false }),
          totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(container.querySelector("[data-realtime-reconcile-group]")).toBeNull()
    expect(container.querySelector('[data-launch-kit-preview="launch_post"]')?.textContent).not.toContain(
      "đối soát tự động <60 giây"
    )
    expect(container.querySelector('[data-launch-kit-preview="statement_update"]')?.textContent).not.toContain(
      "đối soát tự động <60 giây"
    )

    // Active realtime reconciliation (both owner and #264 content_only co-organizer)
    for (const isOwner of [true, false]) {
      act(() => {
        root.render(
          createElement(CampaignLaunchKitPanel, {
            campaign: sampleCampaign({ isRealtimeReconciled: true }),
            totals: isOwner
              ? { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null }
              : { payments_stopped_at: null },
            isOwner,
            origin: "https://give.vn",
            nowIso: NOW_ISO,
          })
        )
      })

      const badge = container.querySelector("[data-realtime-reconcile-badge]")
      const group = container.querySelector("[data-realtime-reconcile-group]")
      expect(badge).not.toBeNull()
      expect(badge?.textContent).toContain("Đối soát tự động <60 giây")
      expect(group).not.toBeNull()
      expect(group?.querySelector('[data-slot="infotip-trigger"]')?.getAttribute("aria-label")).toContain("60 giây")
      expect(container.querySelector('[data-launch-kit-preview="launch_post"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )
      expect(container.querySelector('[data-launch-kit-preview="statement_update"]')?.textContent).toContain(
        "đối soát tự động <60 giây"
      )

      // DESIGN.md v2 invariants preserved
      expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(container.querySelectorAll(".card")).toHaveLength(0)
      expect(container.innerHTML).not.toContain("rounded-full")
      expect(container.innerHTML).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
      )
    }

    // Hydrates cleanly with RealtimeReconcileBadge + InfoTip enabled
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const props = {
      campaign: sampleCampaign({ isRealtimeReconciled: true }),
      totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
      isOwner: true,
      origin: "https://give.vn",
      nowIso: NOW_ISO,
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CampaignLaunchKitPanel, props))
    document.body.append(host)
    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CampaignLaunchKitPanel, props))
    })
    expect(host.querySelector("[data-realtime-reconcile-badge]")).not.toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
    act(() => hydrated?.unmount())
    host.remove()
  })

  it("omits the CSR 1:1 proposal button for back campaigns and ended or stopped give campaigns (DOS/Give#1053)", () => {
    for (const campaign of [
      sampleCampaign({ type: "back", status: "live" }),
      sampleCampaign({ type: "give", status: "succeeded" }),
      sampleCampaign({ type: "give", status: "closed" }),
      sampleCampaign({ type: "give", status: "live", payments_stopped_at: "2026-12-15T00:00:00.000Z" }),
      sampleCampaign({ type: "give", status: "live", ends_at: "2026-12-10T00:00:00.000Z" }),
    ]) {
      act(() => {
        root.render(
          createElement(CampaignLaunchKitPanel, {
            campaign,
            totals: { raisedVnd: 100_000_000, supportersCount: 50, payments_stopped_at: null },
            isOwner: true,
            origin: "https://give.vn",
            nowIso: NOW_ISO,
          })
        )
      })
      expect(container.querySelector("section#lan-toa")).not.toBeNull()
      expect(container.querySelector("[data-launch-kit-csr-link]")).toBeNull()
    }
  })

  it("lazy-loads EmbedWidgetPanel via next/dynamic (ssr: false) inside closed <details> (DOS/Give#1155)", () => {
    const panelSrc = readFileSync(resolve(__dirname, "./CampaignLaunchKitPanel.tsx"), "utf8")
    expect(panelSrc).toContain('import dynamic from "next/dynamic"')
    expect(panelSrc).toContain("ssr: false")
    expect(panelSrc).not.toMatch(/^import\s+\{\s*EmbedWidgetPanel\b/m)
    expect(panelSrc).toContain('import("@/components/EmbedWidgetPanel")')
    expect(panelSrc).toContain('import("@/components/EmbedWidgetPanel").catch(() => {})')
    expect(panelSrc).toContain("<EmbedWidgetErrorBoundary>")
    expect(panelSrc).toContain("data-launch-kit-embed-loading")
  })

  it("isolates EmbedWidgetPanel chunk errors in a local error boundary without wiping sibling workbench state (DOS/Give#1162)", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    function ThrowingEmbedChunk(): never {
      throw new Error("ChunkLoadError: Loading embed chunk failed")
    }

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement("input", { "data-workbench-draft": "true", defaultValue: "Bản nháp chiến dịch" }),
          createElement(EmbedWidgetErrorBoundary, null, createElement(ThrowingEmbedChunk))
        )
      )
    })

    const alert = container.querySelector("[data-launch-kit-embed-error]")
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("role")).toBe("alert")
    expect(alert?.textContent).toContain("Công cụ tạm thời chưa tải được — hãy tải lại trang.")
    expect(container.querySelector<HTMLInputElement>("[data-workbench-draft]")?.value).toBe("Bản nháp chiến dịch")
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    consoleErrorSpy.mockRestore()
  })

  it("wraps template channel badges and embed iframe badge inside min-w-0 flex-wrap headers (DOS/Give#1358)", () => {
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign(),
          totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    const templateBadges = Array.from(
      container.querySelectorAll("[data-launch-kit-templates] span.rounded.font-semibold")
    )
    expect(templateBadges.length).toBeGreaterThanOrEqual(3)

    const iframeBadge = Array.from(
      container.querySelectorAll("[data-launch-kit-embed] span.rounded.font-semibold")
    ).find((el) => el.textContent?.trim() === "Iframe công khai")
    expect(iframeBadge).toBeDefined()

    for (const badge of [...templateBadges, iframeBadge!]) {
      const classes = badge.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("renders lazy OBS livestream overlay disclosure on public campaigns and hides it on pre-launch (DOS/Give#1777)", async () => {
    const panelSrc = readFileSync(resolve(__dirname, "./CampaignLaunchKitPanel.tsx"), "utf8")
    expect(panelSrc).not.toMatch(/^import\s+\{\s*ObsLiveOverlayPanel\b/m)
    expect(panelSrc).toContain('import("@/components/ObsLiveOverlayPanel")')

    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ status: "live" }),
          totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    const obsTile = container.querySelector("[data-launch-kit-obs]")
    expect(obsTile).not.toBeNull()
    expect(obsTile?.textContent).toContain("800×200")
    expect(obsTile?.textContent).toContain("1920×1080")
    const obsDetails = obsTile!.querySelector<HTMLDetailsElement>("details[data-launch-kit-obs-disclosure]")!
    expect(obsDetails).not.toBeNull()

    // Pre-launch approved teaser has no public statement/ticker, so OBS overlay setup stays hidden.
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            status: "approved",
            prelaunch_public: true,
            starts_at: "2027-01-15T00:00:00.000Z",
          }),
          totals: null,
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-launch-kit-obs]")).toBeNull()

    // Non-VND campaigns (campaign.asset or totals.asset) hide the OBS overlay generator.
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ status: "live", asset: "USD" }),
          totals: { asset: "VND", raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-launch-kit-obs]")).toBeNull()

    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ status: "live", asset: "VND" }),
          totals: { asset: "USD", raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-launch-kit-obs]")).toBeNull()
  })

  it("renders the 5-milestone Crowdfunding Social Launch Kit strictly for back campaigns with auto-selected default tab, 1-tap copy, and DESIGN.md invariants (Give v141D, DOS/Give#1837)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    // 1. give charity campaign MUST NOT render the crowdfunding 5-milestone kit
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ type: "give", status: "live" }),
          totals: { raisedVnd: 110_000_000, supportersCount: 64, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-crowdfunding-launch-kit]")).toBeNull()

    // 2. approved pre-launch back campaign auto-selects Pre-Launch VIP Waitlist tab
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "approved",
            prelaunch_public: true,
            title: "Boardgame Việt — liên hệ 0912345678 GVA7K3M9P",
            slug: "boardgame-viet-2027",
            starts_at: "2027-01-15T00:00:00.000Z",
            ends_at: "2027-02-15T00:00:00.000Z",
          }),
          totals: null,
          isOwner: true,
          origin: "https://beta.give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    const prelaunchSection = container.querySelector<HTMLElement>("[data-crowdfunding-launch-kit]")!
    expect(prelaunchSection).not.toBeNull()
    expect(prelaunchSection.className.split(/\s+/)).toContain("print:hidden")
    expect(prelaunchSection.getAttribute("data-crowdfunding-default-milestone")).toBe("prelaunch_waitlist")
    expect(prelaunchSection.getAttribute("data-crowdfunding-active-milestone")).toBe("prelaunch_waitlist")

    const prelaunchTabs = [...prelaunchSection.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(prelaunchTabs).toHaveLength(5)
    expect(prelaunchTabs[0].getAttribute("aria-selected")).toBe("true")
    expect(prelaunchTabs[0].getAttribute("data-crowdfunding-milestone-tab")).toBe("prelaunch_waitlist")

    const prelaunchPreview = prelaunchSection.querySelector<HTMLElement>(
      '[data-crowdfunding-milestone-preview="prelaunch_waitlist"]'
    )!
    expect(prelaunchPreview.textContent).toContain("VIP Waitlist")
    expect(prelaunchPreview.textContent).toContain("https://beta.give.vn/chien-dich/boardgame-viet-2027")
    expect(prelaunchPreview.textContent).not.toContain("0912345678")
    expect(prelaunchPreview.textContent).not.toContain("GVA7K3M9P")
    expect(prelaunchPreview.textContent).not.toContain("\u2014")
    expect(prelaunchSection.textContent).not.toContain("\u2014")

    // 3. live back campaign auto-selects Launch Day (Early Bird) when <50% funded and switches cleanly across tabs
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "live",
            title: "Bàn phím cơ thuần Việt 2027",
            slug: "ban-phim-co-2027",
            goal_amount: 200_000_000,
            hasActiveTiers: true,
            earlyBirdAvailable: true,
            starts_at: "2026-12-10T00:00:00.000Z",
            ends_at: "2027-01-31T00:00:00.000Z",
          }),
          totals: { raisedVnd: 40_000_000, supportersCount: 35, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    const liveSection = container.querySelector<HTMLElement>("[data-crowdfunding-launch-kit]")!
    expect(liveSection.getAttribute("data-crowdfunding-default-milestone")).toBe("launch_day")
    expect(liveSection.getAttribute("data-crowdfunding-active-milestone")).toBe("launch_day")

    const launchCopyBtn = liveSection.querySelector<HTMLButtonElement>(
      '[data-crowdfunding-milestone-copy="launch_day"] button'
    )!
    expect(launchCopyBtn.className.split(/\s+/)).toContain("min-h-11")
    await act(async () => {
      launchCopyBtn.click()
    })
    expect(launchCopyBtn.textContent).toContain("Đã chép")
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("Early Bird"))
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("https://give.vn/chien-dich/ban-phim-co-2027"))

    // Switch to Milestone 5 (48h Last Call) via pointer activation (Radix Tabs activates on mouseDown)
    const lastCallTab = liveSection.querySelector<HTMLButtonElement>(
      '[data-crowdfunding-milestone-tab="last_call_48h"]'
    )!
    act(() => {
      lastCallTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      lastCallTab.click()
    })
    expect(lastCallTab.getAttribute("aria-selected")).toBe("true")
    expect(liveSection.getAttribute("data-crowdfunding-active-milestone")).toBe("last_call_48h")
    const lastCallPreview = liveSection.querySelector<HTMLElement>(
      '[data-crowdfunding-milestone-preview="last_call_48h"]'
    )!
    expect(lastCallPreview.textContent).toContain("48 giờ cuối")

    // Keyboard ArrowLeft from tab 5 moves focus and selects tab 4 (Milestone 50% / 100%)
    await act(async () => {
      lastCallTab.focus()
      lastCallTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
      await new Promise((resolveFn) => setTimeout(resolveFn, 0))
    })
    const milestoneTab = liveSection.querySelector<HTMLButtonElement>(
      '[data-crowdfunding-milestone-tab="milestone_stretch"]'
    )!
    expect(milestoneTab.getAttribute("aria-selected")).toBe("true")

    // Switching to another back campaign with a different slug resets active tab back to its defaultMilestone
    // and omits Early Bird / reward-tier claims when hasActiveTiers / earlyBirdAvailable are false
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "live",
            title: "Sách ảnh Hà Nội 2027",
            slug: "sach-anh-ha-noi-2027",
            goal_amount: 200_000_000,
            stretch_goal_amount: null,
            hasActiveTiers: false,
            earlyBirdAvailable: false,
            starts_at: "2026-12-10T00:00:00.000Z",
            ends_at: "2027-01-31T00:00:00.000Z",
          }),
          totals: { raisedVnd: 40_000_000, supportersCount: 35, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(
      container.querySelector("[data-crowdfunding-launch-kit]")?.getAttribute("data-crowdfunding-active-milestone")
    ).toBe("launch_day")
    const neutralLaunchPreview = container.querySelector<HTMLElement>(
      '[data-crowdfunding-milestone-preview="launch_day"]'
    )!
    expect(neutralLaunchPreview.textContent).not.toContain("Early Bird")
    expect(neutralLaunchPreview.textContent).not.toContain("quà tri ân")

    // 100%-funded back campaign with null stretch_goal_amount omits Stretch Goal promises; with valid stretch_goal_amount includes them
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "live",
            title: "Sách ảnh Hà Nội 2027",
            slug: "sach-anh-ha-noi-2027",
            goal_amount: 200_000_000,
            stretch_goal_amount: null,
            starts_at: "2026-12-10T00:00:00.000Z",
            ends_at: "2027-01-31T00:00:00.000Z",
          }),
          totals: { raisedVnd: 200_000_000, supportersCount: 140, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    const noStretchPreview = container.querySelector<HTMLElement>(
      '[data-crowdfunding-milestone-preview="milestone_stretch"]'
    )!
    expect(noStretchPreview.textContent).toContain("[Đạt 100% mục tiêu]")
    expect(noStretchPreview.textContent).not.toContain("Stretch Goal")

    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "live",
            title: "Sách ảnh Hà Nội 2027",
            slug: "sach-anh-ha-noi-2027",
            goal_amount: 200_000_000,
            stretch_goal_amount: 300_000_000,
            starts_at: "2026-12-10T00:00:00.000Z",
            ends_at: "2027-01-31T00:00:00.000Z",
          }),
          totals: { raisedVnd: 200_000_000, supportersCount: 140, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    const withStretchPreview = container.querySelector<HTMLElement>(
      '[data-crowdfunding-milestone-preview="milestone_stretch"]'
    )!
    expect(withStretchPreview.textContent).toContain("Stretch Goal")
    expect(withStretchPreview.textContent).toContain("300.000.000 ₫")

    // Existing launch kit tools (QR poster, templates, embed, OBS) stay intact on back campaigns
    expect(container.querySelectorAll("[data-launch-kit-template]")).toHaveLength(3)
    expect(container.querySelector("[data-launch-kit-embed]")).not.toBeNull()
    expect(container.querySelector("[data-launch-kit-obs]")).not.toBeNull()

    // DESIGN.md v2 invariants & Safari < 16.4 lookbehind-free check
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    const panelSrc = readFileSync(resolve(__dirname, "./CampaignLaunchKitPanel.tsx"), "utf8")
    expect(panelSrc).not.toMatch(/\(\?<[=!]/)

    // 4. Ended, halted, or past-deadline back campaigns hide the active promotional crowdfunding launch kit
    for (const endedCampaign of [
      sampleCampaign({ type: "back", status: "live", payments_stopped_at: "2026-12-15T00:00:00.000Z" }),
      sampleCampaign({ type: "back", status: "live", ends_at: "2026-12-10T00:00:00.000Z" }),
      sampleCampaign({ type: "back", status: "settling" }),
      sampleCampaign({ type: "back", status: "succeeded" }),
      sampleCampaign({ type: "back", status: "failed" }),
      sampleCampaign({ type: "back", status: "closed" }),
    ]) {
      act(() => {
        root.render(
          createElement(CampaignLaunchKitPanel, {
            campaign: endedCampaign,
            totals: { raisedVnd: 120_000_000, supportersCount: 80, payments_stopped_at: null },
            isOwner: true,
            origin: "https://give.vn",
            nowIso: NOW_ISO,
          })
        )
      })
      expect(container.querySelector("section#lan-toa")).not.toBeNull()
      expect(container.querySelector("[data-crowdfunding-launch-kit]")).toBeNull()
    }

    // 5. SSR + hydrateRoot on a back campaign produces zero hydration mismatches
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const backProps = {
      campaign: sampleCampaign({
        type: "back",
        status: "live",
        title: "Bàn phím cơ thuần Việt 2027",
        slug: "ban-phim-co-2027",
        goal_amount: 200_000_000,
        starts_at: "2026-12-10T00:00:00.000Z",
        ends_at: "2027-01-31T00:00:00.000Z",
      }),
      totals: { raisedVnd: 120_000_000, supportersCount: 80, payments_stopped_at: null },
      isOwner: true,
      origin: "https://give.vn",
      nowIso: NOW_ISO,
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CampaignLaunchKitPanel, backProps))
    document.body.append(host)
    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CampaignLaunchKitPanel, backProps))
    })
    expect(
      host.querySelector("[data-crowdfunding-launch-kit]")?.getAttribute("data-crowdfunding-active-milestone")
    ).toBe("milestone_stretch")
    expect(host.querySelector("[data-crowdfunding-press-kit]")).not.toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
    act(() => hydrated?.unmount())
    host.remove()
  })

  it("renders the progressive-disclosure Creator Press Kit on active back campaigns and hides it on give/ended campaigns (Give v142F, DOS/Give#1853)", async () => {
    // 1. give campaign does NOT render Press Kit
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ type: "give", status: "live" }),
          totals: { raisedVnd: 100_000_000, supportersCount: 50, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-crowdfunding-press-kit]")).toBeNull()

    // 2. Active live back campaign renders collapsed Press Kit disclosure with all 4 VN channels when expanded
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({
            type: "back",
            status: "live",
            title: "Kỳ Sử Đại Việt — LH 0912345678",
            slug: "ky-su-dai-viet-2027",
            summary: "Boardgame lịch sử thời Trần kèm artbook 96 trang.",
            categoryLabel: "Trò chơi & Văn hóa",
            goal_amount: 120_000_000,
            hasActiveTiers: true,
            earlyBirdAvailable: true,
            pressKitTiers: [
              {
                title: "Gói Early Bird",
                amountVnd: 850_000,
                isEarlyBird: true,
                deliveryLabel: "Dự kiến giao 03/2027",
                remainingSlots: 15,
              },
            ],
            starts_at: "2026-12-01T00:00:00.000Z",
            ends_at: "2027-01-31T00:00:00.000Z",
          }),
          totals: { raisedVnd: 60_000_000, supportersCount: 70, payments_stopped_at: null },
          isOwner: false,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })

    const pressKit = container.querySelector<HTMLElement>("[data-crowdfunding-press-kit]")!
    expect(pressKit).not.toBeNull()
    expect(pressKit.textContent).not.toContain("\u2014")
    const details = pressKit.querySelector<HTMLDetailsElement>("details[data-crowdfunding-press-kit-disclosure]")!
    expect(details).not.toBeNull()
    await act(async () => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })
    expect(pressKit.querySelectorAll('[role="tab"]')).toHaveLength(4)
    expect(pressKit.textContent).toContain("Chào cả nhà trong group")
    expect(pressKit.textContent).not.toContain("0912345678")
    expect(pressKit.textContent).not.toContain("\u2014")
    expect(pressKit.querySelector('[data-press-kit-download="md"]')).not.toBeNull()
    expect(pressKit.querySelector('[data-press-kit-download="txt"]')).not.toBeNull()

    // 3. Ended back campaign hides Press Kit
    act(() => {
      root.render(
        createElement(CampaignLaunchKitPanel, {
          campaign: sampleCampaign({ type: "back", status: "succeeded" }),
          totals: { raisedVnd: 120_000_000, supportersCount: 80, payments_stopped_at: null },
          isOwner: true,
          origin: "https://give.vn",
          nowIso: NOW_ISO,
        })
      )
    })
    expect(container.querySelector("[data-crowdfunding-press-kit]")).toBeNull()
  })
})
