// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    unoptimized,
    ...rest
  }: {
    src: string
    alt: string
    fill?: boolean
    unoptimized?: boolean
    sizes?: string
    className?: string
  }) => createElement("img", { ...rest, "data-unoptimized": String(Boolean(unoptimized)) }),
}))

const { CampaignGallery, isSafeGallerySrc } = await import("./CampaignGallery")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ID_1 = "33333333-3333-4333-8333-333333333333"
const ID_2 = "44444444-4444-4444-8444-444444444444"
const ID_3 = "55555555-5555-4555-8555-555555555555"

const PUBLIC_PHOTOS = [
  { id: ID_1, src: `/media/public/campaigns/${CAMPAIGN}/${ID_1}.webp`, alt: "Điểm trường cũ" },
  { id: ID_2, src: `/media/public/campaigns/${CAMPAIGN}/${ID_2}.webp`, alt: null },
  { id: ID_3, src: `/media/public/campaigns/${CAMPAIGN}/${ID_3}.webp`, alt: "Bản vẽ phòng học mới" },
]

const PRIVATE_PHOTOS = [{ id: ID_1, src: `/media/private/campaigns/${CAMPAIGN}/${ID_1}.webp`, alt: "Ảnh bản nháp" }]

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

async function flushFocus() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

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
  document.body.style.overflow = ""
})

describe("isSafeGallerySrc (DOS/Give#356)", () => {
  it("allows only first-party paths matching visibility mode and rejects external hosts", () => {
    expect(isSafeGallerySrc(PUBLIC_PHOTOS[0]!.src, false)).toBe(true)
    expect(isSafeGallerySrc(PUBLIC_PHOTOS[0]!.src, true)).toBe(false)
    expect(isSafeGallerySrc(PRIVATE_PHOTOS[0]!.src, true)).toBe(true)
    expect(isSafeGallerySrc(PRIVATE_PHOTOS[0]!.src, false)).toBe(false)

    for (const bad of [
      "https://evil.example/tracker.png",
      "//evil.example/tracker.png",
      "data:image/svg+xml,<svg/>",
      "javascript:alert(1)",
      `/media/public/campaigns/${CAMPAIGN}/${ID_1}.svg`,
      `/media/public/campaigns/../secret/${ID_1}.webp`,
    ]) {
      expect(isSafeGallerySrc(bad, false)).toBe(false)
      expect(isSafeGallerySrc(bad, true)).toBe(false)
    }
  })
})

describe("CampaignGallery rendering and lightbox accessibility (DOS/Give#356)", () => {
  it("renders null when empty or when all items have external or mismatched-visibility URLs", () => {
    expect(renderToStaticMarkup(createElement(CampaignGallery, { photos: [], campaignTitle: "Xây trường" }))).toBe("")
    expect(
      renderToStaticMarkup(
        createElement(CampaignGallery, {
          photos: [
            { id: ID_1, src: "https://cdn.example/photo.jpg", alt: "External" },
            { id: ID_2, src: PRIVATE_PHOTOS[0]!.src, alt: "Private leak" },
          ],
          campaignTitle: "Xây trường",
          preview: false,
        })
      )
    ).toBe("")
  })

  it("renders captions, fallback alt text, and private unoptimized flag on preview pages", () => {
    const publicHtml = renderToStaticMarkup(
      createElement(CampaignGallery, { photos: PUBLIC_PHOTOS, campaignTitle: "Xây trường Bản Mây", preview: false })
    )
    expect(publicHtml).toContain("Thư viện ảnh")
    expect(publicHtml).toContain("3 ảnh")
    expect(publicHtml).toContain("Điểm trường cũ")
    expect(publicHtml).toContain("Bản vẽ phòng học mới")
    expect(publicHtml).toContain('alt="Xây trường Bản Mây — ảnh 2"')
    expect(publicHtml).toContain('data-unoptimized="false"')

    const previewHtml = renderToStaticMarkup(
      createElement(CampaignGallery, { photos: PRIVATE_PHOTOS, campaignTitle: "Bản nháp", preview: true })
    )
    expect(previewHtml).toContain(PRIVATE_PHOTOS[0]!.src)
    expect(previewHtml).toContain('data-unoptimized="true"')
    expect(previewHtml).not.toContain("/media/public/")
  })

  it("opens lightbox on click, supports ArrowLeft/ArrowRight/Home/End, traps Tab, and restores focus on Escape", async () => {
    act(() => {
      root.render(
        createElement(CampaignGallery, { photos: PUBLIC_PHOTOS, campaignTitle: "Xây trường Bản Mây", preview: false })
      )
    })

    const thumbButtons = [...container.querySelectorAll<HTMLButtonElement>("ol button")]
    expect(thumbButtons).toHaveLength(3)

    // Open first photo
    act(() => {
      thumbButtons[0]!.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')
    expect(dialog).not.toBeNull()
    expect(overlay).not.toBeNull()
    expect(dialog?.getAttribute("aria-modal")).toBe("true")
    expect(dialog?.className).toContain("overscroll-contain")
    expect(overlay?.className).toContain("overscroll-contain")
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(true)

    const closeBtn = dialog!.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!
    expect(document.activeElement).toBe(closeBtn)
    expect(dialog!.textContent).toContain("Ảnh 1 / 3")
    expect(dialog!.textContent).toContain("Điểm trường cũ")

    // ArrowRight -> photo 2
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(dialog!.textContent).toContain("Ảnh 2 / 3")
    expect(dialog!.querySelector("img")?.getAttribute("src")).toBe(PUBLIC_PHOTOS[1]!.src)

    // End -> photo 3
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    })
    expect(dialog!.textContent).toContain("Ảnh 3 / 3")
    expect(dialog!.textContent).toContain("Bản vẽ phòng học mới")

    // ArrowRight wraps -> photo 1
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(dialog!.textContent).toContain("Ảnh 1 / 3")

    // ArrowLeft wraps -> photo 3
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    expect(dialog!.textContent).toContain("Ảnh 3 / 3")

    // Home -> photo 1
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    })
    expect(dialog!.textContent).toContain("Ảnh 1 / 3")

    // Modifier-key browser shortcuts (Cmd/Ctrl/Alt + Arrow) are never hijacked
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
      const ev = new KeyboardEvent("keydown", { key: "ArrowRight", ...mod, bubbles: true, cancelable: true })
      act(() => {
        document.dispatchEvent(ev)
      })
      expect(ev.defaultPrevented).toBe(false)
      expect(dialog!.textContent).toContain("Ảnh 1 / 3")
    }

    // Desktop keyboard hint is hidden on narrow mobile viewports so Prev/Next stay side-by-side
    const hint = [...dialog!.querySelectorAll("p")].find((p) => p.textContent?.includes("phím mũi tên"))
    expect(hint?.className).toContain("hidden")
    expect(hint?.className).toContain("sm:block")

    // Tab trapping: Shift+Tab from first focusable wraps to last focusable
    const nextBtn = dialog!.querySelector<HTMLButtonElement>('button[aria-label="Ảnh tiếp theo"]')!
    act(() => {
      closeBtn.focus()
      closeBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }))
    })
    expect(document.activeElement).toBe(nextBtn)

    // Tab from last wraps to first
    act(() => {
      nextBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }))
    })
    expect(document.activeElement).toBe(closeBtn)

    // Escape closes modal, unlocks scroll, and restores focus to trigger thumbnail
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await flushFocus()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false)
    expect(document.activeElement).toBe(thumbButtons[0])
  })

  it("closes lightbox on backdrop overlay click and button navigation works", async () => {
    act(() => {
      root.render(
        createElement(CampaignGallery, { photos: PUBLIC_PHOTOS, campaignTitle: "Xây trường Bản Mây", preview: false })
      )
    })

    const thumbButtons = [...container.querySelectorAll<HTMLButtonElement>("ol button")]
    act(() => {
      thumbButtons[1]!.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain("Ảnh 2 / 3")

    const prevBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Ảnh trước"]')!
    act(() => {
      prevBtn.click()
    })
    expect(dialog.textContent).toContain("Ảnh 1 / 3")

    // Click backdrop overlay (after Radix DismissableLayer registers its outside pointer listener)
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    await flushFocus()
    act(() => {
      overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
      overlay.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }))
      overlay.click()
    })
    await flushFocus()
    await flushFocus()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(thumbButtons[1])
  })

  it("closes lightbox via close button and restores focus to the triggering thumbnail", async () => {
    act(() => {
      root.render(
        createElement(CampaignGallery, { photos: PUBLIC_PHOTOS, campaignTitle: "Xây trường Bản Mây", preview: false })
      )
    })

    const thumbButtons = [...container.querySelectorAll<HTMLButtonElement>("ol button")]
    act(() => {
      thumbButtons[2]!.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain("Ảnh 3 / 3")

    const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!
    act(() => {
      closeBtn.click()
    })
    await flushFocus()

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(thumbButtons[2])
  })

  it("assigns ViewTransition morph identity strictly to primary tile 0 and never duplicates it in secondary tiles or lightbox (DOS/Give#759)", () => {
    act(() => {
      root.render(
        createElement(CampaignGallery, {
          photos: PUBLIC_PHOTOS,
          campaignTitle: "Xây trường Bản Mây",
          campaignSlug: "xay-truong-ban-may",
          preview: false,
        })
      )
    })

    const thumbButtons = [...container.querySelectorAll<HTMLButtonElement>("ol button")]
    expect(thumbButtons).toHaveLength(3)
    expect(thumbButtons[0]?.getAttribute("data-view-transition")).toBe("campaign-cover-xay-truong-ban-may")
    expect(thumbButtons[1]?.getAttribute("data-view-transition")).toBeNull()
    expect(thumbButtons[2]?.getAttribute("data-view-transition")).toBeNull()

    // Open lightbox on photo 1: modal image must not duplicate data-view-transition while tile 0 stays mounted.
    act(() => {
      thumbButtons[0]!.click()
    })
    const allTransitionNodes = [...document.body.querySelectorAll("[data-view-transition]")]
    expect(allTransitionNodes).toHaveLength(1)
    expect(allTransitionNodes[0]).toBe(thumbButtons[0])

    // Fallback without campaignSlug uses unique photo ID prefix, and viewTransition={false} disables cleanly.
    const fallbackHtml = renderToStaticMarkup(
      createElement(CampaignGallery, { photos: PUBLIC_PHOTOS, campaignTitle: "Xây trường Bản Mây" })
    )
    expect(fallbackHtml).toContain(`data-view-transition="campaign-gallery-cover-${ID_1}"`)
    expect(fallbackHtml).not.toContain(`campaign-gallery-cover-${ID_2}`)

    const disabledHtml = renderToStaticMarkup(
      createElement(CampaignGallery, {
        photos: PUBLIC_PHOTOS,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
        viewTransition: false,
      })
    )
    expect(disabledHtml).not.toContain("data-view-transition")
  })
})
