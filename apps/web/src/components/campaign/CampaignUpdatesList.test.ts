// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ViewerCampaignUpdate } from "@/lib/campaigns"

import { CampaignUpdatePermalinkButton } from "./CampaignUpdatePermalinkButton"
import { CampaignUpdatesList } from "./CampaignUpdatesList"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN = "3770c000-0000-4000-8000-000000000001"
const PUBLIC_ID = "3770a000-0000-4000-8000-000000000001"
const BACKERS_ID = "3770a000-0000-4000-8000-000000000002"

const PUBLIC_UPDATE: ViewerCampaignUpdate = {
  id: PUBLIC_ID,
  campaign_id: CAMPAIGN,
  title: "Đã mua xong 50 bộ sách",
  body: "Nội dung **công khai** cho mọi người.",
  visibility: "public",
  published_at: "2026-12-07T08:00:00.000Z",
  created_at: "2026-12-07T07:00:00.000Z",
  locked: false,
}

const LOCKED_BACKERS_UPDATE: ViewerCampaignUpdate = {
  id: BACKERS_ID,
  campaign_id: CAMPAIGN,
  title: "Báo cáo chi tiết riêng cho người ủng hộ",
  body: null,
  visibility: "backers",
  published_at: "2026-12-07T09:00:00.000Z",
  created_at: "2026-12-07T08:30:00.000Z",
  locked: true,
}

const UNLOCKED_BACKERS_UPDATE: ViewerCampaignUpdate = {
  ...LOCKED_BACKERS_UPDATE,
  body: "Biên lai và danh sách chi tiết đã xác minh.",
  locked: false,
}

describe("CampaignUpdatesList (DOS/Give#377)", () => {
  it("renders empty state when there are no updates", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [],
        slug: "xay-truong",
        campaignType: "give",
        signedIn: false,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        supportHref: "#ung-ho",
      })
    )
    expect(html).toContain("Chưa có cập nhật nào.")
  })

  it("renders #cap-nhat-<id> permalink anchors, scroll-mt-24, :target highlight, and copy buttons", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [UNLOCKED_BACKERS_UPDATE, PUBLIC_UPDATE],
        slug: "xay-truong",
        campaignType: "give",
        origin: "https://give.vn",
        signedIn: true,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        supportHref: "#ung-ho",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    const backersLi = doc.getElementById(`cap-nhat-${BACKERS_ID}`)!
    expect(backersLi).not.toBeNull()
    expect(backersLi.className).toContain("scroll-mt-24")
    expect(backersLi.className).toContain("target:border-primary")
    expect(backersLi.textContent).toContain("Dành cho người ủng hộ")
    expect(backersLi.textContent).toContain("Biên lai và danh sách chi tiết đã xác minh.")
    expect(backersLi.querySelector(`a[href="#cap-nhat-${BACKERS_ID}"]`)).not.toBeNull()
    expect(backersLi.querySelector("button")?.textContent).toContain("Sao chép liên kết")

    const publicLi = doc.getElementById(`cap-nhat-${PUBLIC_ID}`)!
    expect(publicLi).not.toBeNull()
    expect(publicLi.textContent).not.toContain("Dành cho người ủng hộ")
    expect(publicLi.textContent).toContain("công khai")
  })

  it("renders a locked teaser with sign-in + support CTAs for anonymous viewers and never renders private body", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [LOCKED_BACKERS_UPDATE],
        slug: "xay-truong",
        campaignType: "give",
        origin: "https://give.vn",
        signedIn: false,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        supportHref: "#ung-ho",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    const li = doc.getElementById(`cap-nhat-${BACKERS_ID}`)!
    expect(li.textContent).toContain("Chỉ dành cho người ủng hộ")
    expect(li.textContent).toContain("Nội dung dành riêng cho người ủng hộ")
    expect(li.querySelector('a[href="/auth/login?return_path=%2Fchien-dich%2Fxay-truong"]')?.textContent).toBe(
      "Đăng nhập để xem"
    )
    expect(li.querySelector('a[href="#ung-ho"]')?.textContent).toBe("Ủng hộ chiến dịch")
    expect(html).not.toContain("Biên lai và danh sách chi tiết")
  })

  it("renders support-to-unlock CTA for signed-in non-supporters on open back campaigns and omits CTA when closed", () => {
    const openBackHtml = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [LOCKED_BACKERS_UPDATE],
        slug: "du-an-sach",
        campaignType: "back",
        signedIn: true,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fdu-an-sach",
        supportHref: "/chien-dich/du-an-sach/dong-hanh",
      })
    )
    const openDoc = new DOMParser().parseFromString(openBackHtml, "text/html")
    expect(openDoc.querySelector('a[href="/chien-dich/du-an-sach/dong-hanh"]')?.textContent).toBe(
      "Đồng hành để mở khóa"
    )
    expect(openBackHtml).not.toContain("Đăng nhập để xem")

    const closedHtml = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [LOCKED_BACKERS_UPDATE],
        slug: "du-an-sach",
        campaignType: "back",
        signedIn: true,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fdu-an-sach",
        supportHref: null,
      })
    )
    const closedDoc = new DOMParser().parseFromString(closedHtml, "text/html")
    expect(closedDoc.body.textContent).toContain("người đã đồng hành cùng dự án, người tổ chức và nhóm vận hành")
    expect(closedDoc.querySelector('a[href="/chien-dich/du-an-sach/dong-hanh"]')).toBeNull()
    expect(closedDoc.querySelector(`#cap-nhat-${BACKERS_ID} .bg-surface`)?.className).not.toContain("border-border")
    expect(closedDoc.querySelector(`#cap-nhat-${BACKERS_ID} .bg-surface .flex.flex-wrap`)).toBeNull()
  })

  it("hides copy-permalink buttons during unpublished campaign previews", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [UNLOCKED_BACKERS_UPDATE],
        slug: "xay-truong",
        campaignType: "give",
        signedIn: true,
        loginHref: "/auth/login",
        supportHref: null,
        preview: true,
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    expect(doc.querySelector("button")).toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/xay-truong/cap-nhat"]')).toBeNull()
  })

  it("shows 'Mới nhất' badge on the latest update and renders quick-view modal trigger + hub link (DOS/Give#986)", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignUpdatesList, {
        updates: [UNLOCKED_BACKERS_UPDATE, PUBLIC_UPDATE],
        slug: "xay-truong",
        campaignType: "give",
        signedIn: true,
        loginHref: "/auth/login",
        supportHref: "#ung-ho",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    expect(doc.getElementById(`cap-nhat-${BACKERS_ID}`)?.textContent).toContain("Mới nhất")
    expect(doc.getElementById(`cap-nhat-${PUBLIC_ID}`)?.textContent).not.toContain("Mới nhất")
    expect(doc.querySelector('[data-slot="campaign-updates-toolbar"] button')?.textContent).toBe(
      "Xem tất cả cập nhật (2)"
    )
    expect(doc.querySelector('a[href="/chien-dich/xay-truong/cap-nhat"]')?.textContent).toContain(
      "Trang hành trình & cập nhật"
    )
  })
})

describe("CampaignUpdatesModal quick-view dialog (DOS/Give#986)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("opens Radix Dialog with 'Mới nhất' badge, expandable long updates ('Đọc thêm'/'Thu gọn'), intact locked teasers, and Escape dismiss", () => {
    const longBody = "Đoạn báo cáo tiến độ thi công chi tiết tại điểm trường Bản Mây. ".repeat(8).trim()
    const longUpdate: ViewerCampaignUpdate = {
      ...PUBLIC_UPDATE,
      id: "3770a000-0000-4000-8000-000000000009",
      title: "Báo cáo dài tuần 4",
      body: longBody,
      published_at: "2026-12-10T08:00:00.000Z",
    }

    act(() => {
      root.render(
        createElement(CampaignUpdatesList, {
          updates: [longUpdate, LOCKED_BACKERS_UPDATE],
          slug: "xay-truong",
          campaignType: "give",
          signedIn: false,
          loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
          supportHref: "#ung-ho",
        })
      )
    })

    const openBtn = container.querySelector<HTMLButtonElement>('[data-slot="campaign-updates-toolbar"] button')!
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      openBtn.click()
    })

    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain("Cập nhật chiến dịch (2)")
    expect(dialog.textContent).toContain("Mới nhất")
    expect(dialog.textContent).toContain("Nội dung dành riêng cho người ủng hộ")
    const modalLockedBadge = Array.from(dialog.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Chỉ dành cho người ủng hộ"
    )!
    expect(modalLockedBadge).toBeDefined()
    expect(modalLockedBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(modalLockedBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    const inlineLockedBadge = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Chỉ dành cho người ủng hộ"
    )!
    expect(inlineLockedBadge).toBeDefined()
    expect(inlineLockedBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(inlineLockedBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(dialog.textContent).not.toContain("Biên lai và danh sách chi tiết")
    expect(dialog.querySelector('a[href="/chien-dich/xay-truong/cap-nhat"]')).not.toBeNull()

    const bodyWrapper = dialog.querySelector("[data-update-modal-body]")!
    expect(bodyWrapper.getAttribute("data-collapsed")).toBe("true")

    const expandBtn = [...dialog.querySelectorAll("button")].find((btn) => btn.textContent === "Đọc thêm")!
    expect(expandBtn.getAttribute("aria-expanded")).toBe("false")

    act(() => {
      expandBtn.click()
    })
    expect(bodyWrapper.getAttribute("data-collapsed")).toBe("false")
    expect(expandBtn.textContent).toBe("Thu gọn")
    expect(expandBtn.getAttribute("aria-expanded")).toBe("true")

    // Pressing Escape dismisses the modal dialog cleanly.
    act(() => {
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    // Re-open and click an in-page `#ung-ho` link inside the locked teaser -> closes modal cleanly.
    act(() => {
      openBtn.click()
    })
    const reopenedDialog = document.querySelector('[role="dialog"]')!
    expect(reopenedDialog).not.toBeNull()
    const inPageSupportLink = reopenedDialog.querySelector<HTMLAnchorElement>('a[href="#ung-ho"]')!
    expect(inPageSupportLink).not.toBeNull()

    act(() => {
      inPageSupportLink.click()
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})

describe("CampaignUpdatePermalinkButton (DOS/Give#377)", () => {
  let container: HTMLDivElement
  let root: Root
  let initialHref: string
  let originalClipboardDescriptor: PropertyDescriptor | undefined

  function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
      writable: true,
    })
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    initialHref = window.location.href
    originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
    } else {
      Reflect.deleteProperty(navigator, "clipboard")
    }
    window.location.href = initialHref
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("copies the full canonical permalink, announces success in aria-live, and resets after 2s", async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)

    act(() => {
      root.render(
        createElement(CampaignUpdatePermalinkButton, {
          path: `/chien-dich/xay-truong#cap-nhat-${BACKERS_ID}`,
          origin: "https://give.vn",
          title: "Báo cáo đợt 1",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>("button")!
    const liveRegion = container.querySelector<HTMLElement>('[aria-live="polite"]')!
    expect(btn.className).toContain("min-h-11")
    expect(btn.textContent).toBe("Sao chép liên kết cho cập nhật Báo cáo đợt 1")
    expect(liveRegion.textContent).toBe("")

    await act(async () => {
      btn.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(`https://give.vn/chien-dich/xay-truong#cap-nhat-${BACKERS_ID}`)
    expect(btn.textContent).toBe("Đã chép liên kết cho cập nhật Báo cáo đợt 1")
    expect(liveRegion.textContent).toBe("Đã chép liên kết cho cập nhật Báo cáo đợt 1")

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(btn.textContent).toBe("Sao chép liên kết cho cập nhật Báo cáo đợt 1")
    expect(liveRegion.textContent).toBe("")
  })

  it("announces clipboard failure gracefully without throwing", async () => {
    setClipboardWriteText(vi.fn().mockRejectedValue(new Error("denied")))

    act(() => {
      root.render(
        createElement(CampaignUpdatePermalinkButton, {
          path: `/chien-dich/xay-truong#cap-nhat-${PUBLIC_ID}`,
          origin: "https://give.vn",
          title: "Cập nhật 1",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>("button")!
    const liveRegion = container.querySelector<HTMLElement>('[aria-live="polite"]')!
    await act(async () => {
      btn.click()
      await Promise.resolve()
    })
    expect(btn.textContent).toBe("Không chép được cho cập nhật Cập nhật 1")
    expect(liveRegion.textContent).toBe("Không chép được liên kết cho cập nhật Cập nhật 1")
  })

  it("prefers active custom host over vercel.app preview alias when copying permalink (DOS/Give#799)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    window.location.href = "https://beta.give.vn/chien-dich/xay-truong"

    act(() => {
      root.render(
        createElement(CampaignUpdatePermalinkButton, {
          path: `/chien-dich/xay-truong#cap-nhat-${PUBLIC_ID}`,
          origin: "https://give-git-dev-metados.vercel.app",
          title: "Cập nhật 1",
        })
      )
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button")!.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(`https://beta.give.vn/chien-dich/xay-truong#cap-nhat-${PUBLIC_ID}`)
  })
})
