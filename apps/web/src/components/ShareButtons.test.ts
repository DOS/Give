// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup, renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"

import {
  buildFacebookShareUrl,
  buildLinkedInShareUrl,
  buildShareUrl,
  buildTelegramShareUrl,
  buildThreadsShareUrl,
  buildZaloShareText,
  inferShareSurface,
  sanitizeShareTargetUrl,
  ShareButtons,
} from "./ShareButtons"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let originalShareDescriptor: PropertyDescriptor | undefined
let originalClipboardDescriptor: PropertyDescriptor | undefined

function setNavigatorShare(share: Navigator["share"] | undefined) {
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
    writable: true,
  })
}

function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  })
}

function renderShareButtons(props: ComponentProps<typeof ShareButtons>) {
  act(() => {
    root.render(createElement(ShareButtons, props))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  setNavigatorShare(undefined)
  setClipboardWriteText(vi.fn().mockResolvedValue(undefined))
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalShareDescriptor) {
    Object.defineProperty(navigator, "share", originalShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "share")
  }
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "clipboard")
  }
  window.location.href = "https://give.vn/"
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  vi.useRealTimers()
  vi.restoreAllMocks()
  clearToasts()
})

describe("ShareButtons (DOS/Give#270)", () => {
  it("uses navigator.share when available without falling back to clipboard", async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined)
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })

    const shareButton = container.querySelector<HTMLButtonElement>("button")!
    await act(async () => {
      shareButton.click()
    })

    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(shareMock).toHaveBeenCalledWith({
      title: "Xây cầu nông thôn",
      url: "https://give.vn/chien-dich/xay-cau",
    })
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe("")
  })

  it("silently returns on AbortError without copying to clipboard or showing status", async () => {
    const shareMock = vi.fn().mockRejectedValue(new DOMException("Share cancelled", "AbortError"))
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })

    const shareButton = container.querySelector<HTMLButtonElement>("button")!
    await act(async () => {
      shareButton.click()
    })

    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe("")
  })

  it("falls back to navigator.clipboard.writeText when navigator.share fails with a non-abort error", async () => {
    vi.useFakeTimers()
    const shareMock = vi.fn().mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"))
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })

    const shareButton = container.querySelector<HTMLButtonElement>("button")!
    await act(async () => {
      shareButton.click()
    })

    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock).toHaveBeenCalledWith("https://give.vn/chien-dich/xay-cau")
    expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe("Đã chép đường dẫn")
  })

  it("resets the 3000ms status timer on rapid clicks without premature wipe, handles clipboard errors, and cleans up on unmount", async () => {
    vi.useFakeTimers()
    window.location.href = "https://give.vn/chien-dich/xay-cau"
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })

    const shareButton = container.querySelector<HTMLButtonElement>("button")!
    const liveRegion = container.querySelector('[aria-live="polite"]')!

    await act(async () => {
      shareButton.click()
    })
    expect(liveRegion.textContent).toBe("Đã chép đường dẫn")

    // Advance 2000ms, then click again; the new 3000ms window must last until t = 5000ms.
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    await act(async () => {
      shareButton.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(2)

    // At t = 3500ms (past the first click's 3000ms mark), status must still be present.
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(liveRegion.textContent).toBe("Đã chép đường dẫn")

    // At t = 5000ms (full 3000ms after the second click), status clears.
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(liveRegion.textContent).toBe("")

    // Clipboard write failure displays fallback instructions and clears on unmount without leaking a timer.
    writeTextMock.mockRejectedValueOnce(new Error("Clipboard blocked"))
    await act(async () => {
      shareButton.click()
    })
    expect(liveRegion.textContent).toBe("Không chép được, hãy chép đường dẫn trên thanh địa chỉ")
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      root.unmount()
    })
    expect(vi.getTimerCount()).toBe(0)

    // Unmounting while clipboard.writeText is still in flight does not schedule a post-unmount timer.
    root = createRoot(container)
    let resolvePendingCopy!: () => void
    writeTextMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePendingCopy = resolve
        })
    )
    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })
    act(() => {
      root.unmount()
    })
    await act(async () => {
      resolvePendingCopy()
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("renders compact mode with aria-label, sr-only live region, and transient visual status pill", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
      compact: true,
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    expect(button.getAttribute("aria-label")).toBe("Chia sẻ")
    expect(container.querySelector("a")).toBeNull()

    const srLive = container.querySelector<HTMLParagraphElement>('p.sr-only[aria-live="polite"]')!
    expect(srLive.textContent).toBe("")
    expect(container.querySelector('p[aria-hidden="true"]')).toBeNull()

    await act(async () => {
      button.click()
    })

    expect(writeTextMock).toHaveBeenCalledWith("https://give.vn/chien-dich/xay-cau")
    expect(srLive.textContent).toBe("Đã chép đường dẫn")
    const pill = container.querySelector<HTMLParagraphElement>('p[aria-hidden="true"]')!
    expect(pill).not.toBeNull()
    expect(pill.textContent).toBe("Đã chép đường dẫn")

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(srLive.textContent).toBe("")
    expect(container.querySelector('p[aria-hidden="true"]')).toBeNull()
  })

  it("encodes the Facebook sharer URL using server origin when provided and window.location.origin otherwise", () => {
    const path = "/chien-dich/xay-cau?utm_source=give&tag=a b"

    // Server render with canonical origin works before hydration.
    const ssrWithOrigin = renderToStaticMarkup(
      createElement(ShareButtons, {
        path,
        title: "Xây cầu",
        origin: "https://give.vn",
      })
    )
    expect(ssrWithOrigin).toContain(
      `href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`https://give.vn${path}`)}"`
    )

    // Hydrated render with explicit server origin ignores window.location.origin.
    window.location.href = "https://preview.give.vn/chien-dich/xay-cau"
    renderShareButtons({
      path,
      title: "Xây cầu",
      origin: "https://give.vn",
    })
    const linkWithOrigin = container.querySelector<HTMLAnchorElement>("a")!
    expect(linkWithOrigin.getAttribute("href")).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`https://give.vn${path}`)}`
    )
    expect(linkWithOrigin.getAttribute("target")).toBe("_blank")
    expect(linkWithOrigin.getAttribute("rel")).toBe("noopener noreferrer")
    expect(linkWithOrigin.querySelector(".sr-only")?.textContent).toBe(" (mở thẻ mới)")

    // Without server origin (preview), client falls back to window.location.origin.
    renderShareButtons({
      path,
      title: "Xây cầu",
    })
    const linkFromWindow = container.querySelector<HTMLAnchorElement>("a")!
    expect(linkFromWindow.getAttribute("href")).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`https://preview.give.vn${path}`)}`
    )
  })

  it("sends share_click analytics beacon on Share and Facebook clicks only when campaignId is passed (DOS/Give#252)", async () => {
    const campaignId = "22222222-2222-4222-8222-222222222222"
    const sentBodies: string[] = []
    const sendBeacon = vi.fn((_url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) {
        void data.text().then((text) => sentBodies.push(text))
      }
      return true
    })
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    try {
      // Without campaignId: no beacon fired.
      renderShareButtons({
        path: "/chien-dich/xay-cau",
        title: "Xây cầu nông thôn",
        origin: "https://give.vn",
      })
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")!.click()
      })
      expect(sendBeacon).not.toHaveBeenCalled()

      // With campaignId: both Share button and Facebook link fire share_click.
      renderShareButtons({
        path: "/chien-dich/xay-cau",
        title: "Xây cầu nông thôn",
        origin: "https://give.vn",
        campaignId,
      })
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")!.click()
      })
      const fbLink = container.querySelector<HTMLAnchorElement>("a")!
      await act(async () => {
        fbLink.addEventListener("click", (event) => event.preventDefault(), { once: true })
        fbLink.click()
      })
      await Promise.resolve()

      expect(sendBeacon).toHaveBeenCalledTimes(2)
      expect(sentBodies.map((body) => JSON.parse(body))).toEqual([
        { campaignId, event: "share_click" },
        { campaignId, event: "share_click" },
      ])
    } finally {
      if (originalBeacon) {
        Object.defineProperty(navigator, "sendBeacon", originalBeacon)
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon")
      }
    }
  })

  it("publishes success and danger toasts on clipboard fallback without toasting on AbortError (DOS/Give#503)", async () => {
    const shareMock = vi.fn().mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"))
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau",
      title: "Xây cầu nông thôn",
      origin: "https://give.vn",
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot()).toHaveLength(0)

    setNavigatorShare(undefined)
    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0]).toMatchObject({
      title: "Đã sao chép đường dẫn",
      tone: "success",
    })

    clearToasts()
    writeTextMock.mockRejectedValueOnce(new Error("Clipboard blocked"))
    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0]).toMatchObject({
      title: "Không sao chép được đường dẫn",
      tone: "danger",
    })
  })

  it("exports pure URL and Zalo share text builders without duplicating URLs (DOS/Give#731)", () => {
    expect(buildShareUrl("/kiem-tra-sao-ke", "https://give.vn/")).toBe("https://give.vn/kiem-tra-sao-ke")
    expect(buildFacebookShareUrl("https://give.vn/kiem-tra-sao-ke?bank=mb")).toBe(
      "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fgive.vn%2Fkiem-tra-sao-ke%3Fbank%3Dmb"
    )
    expect(buildZaloShareText("Xây cầu nông thôn", "https://give.vn/chien-dich/xay-cau")).toBe(
      "Xây cầu nông thôn\nhttps://give.vn/chien-dich/xay-cau"
    )
    expect(
      buildZaloShareText(
        "Kết quả kiểm tra sao kê",
        "https://give.vn/kiem-tra-sao-ke",
        "MB Bank · 6 giao dịch · Khớp số dư liên tục"
      )
    ).toBe("Kết quả kiểm tra sao kê\nMB Bank · 6 giao dịch · Khớp số dư liên tục\nhttps://give.vn/kiem-tra-sao-ke")
    expect(
      buildZaloShareText(
        "Kết quả kiểm tra sao kê",
        "https://give.vn/kiem-tra-sao-ke",
        "MB Bank · 6 giao dịch — Kiểm tra tại https://give.vn/kiem-tra-sao-ke"
      )
    ).toBe("Kết quả kiểm tra sao kê\nMB Bank · 6 giao dịch — Kiểm tra tại https://give.vn/kiem-tra-sao-ke")
  })

  it("renders dedicated 1-click Zalo and Copy Link buttons alongside native Share and Facebook (DOS/Give#731)", async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined)
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/kiem-tra-sao-ke",
      title: "Kết quả đối soát sao kê MB Bank trên Give",
      origin: "https://give.vn",
      shareText: "Đã đối soát cục bộ sao kê MB Bank: 6 giao dịch · 4 mã GV · Khớp số dư liên tục",
    })

    const nativeBtn = container.querySelector<HTMLButtonElement>('[data-share-action="share"]')!
    const zaloBtn = container.querySelector<HTMLButtonElement>('[data-share-action="zalo"]')!
    const fbLink = container.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')!
    const copyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="copy"]')!
    const liveRegion = container.querySelector('[aria-live="polite"]')!

    expect(nativeBtn).not.toBeNull()
    expect(zaloBtn).not.toBeNull()
    expect(fbLink).not.toBeNull()
    expect(copyBtn).not.toBeNull()

    // 1. Copy Link works directly even when navigator.share is available.
    await act(async () => {
      copyBtn.click()
    })
    expect(shareMock).not.toHaveBeenCalled()
    expect(writeTextMock).toHaveBeenLastCalledWith("https://give.vn/kiem-tra-sao-ke")
    expect(liveRegion.textContent).toBe("Đã chép đường dẫn")
    expect(copyBtn.textContent).toContain("Đã sao chép")

    // 2. Zalo button copies formatted Vietnamese summary + canonical URL and updates polite status.
    await act(async () => {
      zaloBtn.click()
    })
    expect(shareMock).not.toHaveBeenCalled()
    expect(writeTextMock).toHaveBeenLastCalledWith(
      "Kết quả đối soát sao kê MB Bank trên Give\nĐã đối soát cục bộ sao kê MB Bank: 6 giao dịch · 4 mã GV · Khớp số dư liên tục\nhttps://give.vn/kiem-tra-sao-ke"
    )
    expect(liveRegion.textContent).toBe("Đã sao chép để dán Zalo")
    expect(zaloBtn.textContent).toContain("Đã chép Zalo")
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép để dán Zalo",
      tone: "success",
    })

    // 3. Native share includes shareText when provided.
    await act(async () => {
      nativeBtn.click()
    })
    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(shareMock).toHaveBeenCalledWith({
      title: "Kết quả đối soát sao kê MB Bank trên Give",
      text: "Đã đối soát cục bộ sao kê MB Bank: 6 giao dịch · 4 mã GV · Khớp số dư liên tục",
      url: "https://give.vn/kiem-tra-sao-ke",
    })
  })

  it("emits strictly allowlisted zero-PII GA4 share_click events across all 4 channels and suppresses restricted routes (DOS/Give#769)", async () => {
    expect(inferShareSurface("/chien-dich/xay-cau?utm_source=zalo")).toBe("campaign")
    expect(inferShareSurface("/chien-dich/xay-cau/bao-cao")).toBe("report")
    expect(inferShareSurface("/kiem-tra-sao-ke")).toBe("statement_checker")
    expect(inferShareSurface("/trai-nghiem")).toBe("campaign")
    expect(inferShareSurface("/u/quy-ban-may")).toBe("organizer_profile")
    expect(inferShareSurface("/minh-bach")).toBe("other")

    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/chien-dich/xay-cau-0912345678"

    const shareMock = vi.fn().mockResolvedValue(undefined)
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setNavigatorShare(shareMock)
    setClipboardWriteText(writeTextMock)

    renderShareButtons({
      path: "/chien-dich/xay-cau-0912345678",
      title: "Xây cầu cho bà con Nguyễn Văn A 0912345678",
      origin: "https://give.vn",
      shareText: "Ủng hộ 5.000.000 ₫ tới TK 19034567890123",
    })

    const nativeBtn = container.querySelector<HTMLButtonElement>('[data-share-action="share"]')!
    const zaloBtn = container.querySelector<HTMLButtonElement>('[data-share-action="zalo"]')!
    const fbLink = container.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')!
    const copyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="copy"]')!

    await act(async () => {
      nativeBtn.click()
    })
    await act(async () => {
      zaloBtn.click()
    })
    await act(async () => {
      fbLink.addEventListener("click", (event) => event.preventDefault(), { once: true })
      fbLink.click()
    })
    await act(async () => {
      copyBtn.click()
    })

    expect(gtagSpy.mock.calls).toEqual([
      ["event", "share_click", { channel: "native", surface: "campaign" }],
      ["event", "share_click", { channel: "zalo", surface: "campaign" }],
      ["event", "share_click", { channel: "facebook", surface: "campaign" }],
      ["event", "share_click", { channel: "copy", surface: "campaign" }],
    ])

    // Native share fallback to clipboard emits only one "native" event (no duplicate "copy").
    gtagSpy.mockClear()
    setNavigatorShare(undefined)
    await act(async () => {
      nativeBtn.click()
    })
    expect(gtagSpy.mock.calls).toEqual([["event", "share_click", { channel: "native", surface: "campaign" }]])

    const serialized = JSON.stringify(gtagSpy.mock.calls)
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("19034567890123")
    expect(serialized).not.toContain("xay-cau")

    // Restricted routes (/embed/*, /me/*, /admin/*, /auth/*) never fire GA4 events.
    gtagSpy.mockClear()
    window.location.href = "https://give.vn/embed/chien-dich/xay-cau"
    await act(async () => {
      copyBtn.click()
    })
    expect(gtagSpy).not.toHaveBeenCalled()

    // Throwing window.gtag (adblocker) never breaks copy UX.
    window.location.href = "https://give.vn/chien-dich/xay-cau"
    window.gtag = () => {
      throw new Error("Adblocker intercepted gtag")
    }
    await act(async () => {
      copyBtn.click()
    })
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("Đã chép đường dẫn")
  })

  it("prefers active custom host over vercel.app preview alias without hydration mismatch (DOS/Give#799)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    window.location.href = "https://beta.give.vn/u/quy-ban-may"

    expect(buildShareUrl("/u/quy-ban-may", "https://give-git-dev-metados.vercel.app")).toBe(
      "https://beta.give.vn/u/quy-ban-may"
    )

    const betaProps = {
      path: "/u/quy-ban-may",
      title: "Quỹ Bản Mây",
      origin: "https://give-git-dev-metados.vercel.app",
    }
    const betaHost = document.createElement("div")
    betaHost.innerHTML = renderToString(createElement(ShareButtons, betaProps))
    document.body.append(betaHost)

    let betaHydrated: Root | undefined
    await act(async () => {
      betaHydrated = hydrateRoot(betaHost, createElement(ShareButtons, betaProps))
    })

    const fbLink = betaHost.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')!
    expect(fbLink.getAttribute("href")).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://beta.give.vn/u/quy-ban-may")}`
    )
    const copyBtn = betaHost.querySelector<HTMLButtonElement>('[data-share-action="copy"]')!
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith("https://beta.give.vn/u/quy-ban-may")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => betaHydrated?.unmount())
    betaHost.remove()

    window.location.href = "https://give.vn/u/quy-ban-may"
    const prodProps = {
      path: "/u/quy-ban-may",
      title: "Quỹ Bản Mây",
      origin: "https://give.vn",
    }
    const prodHost = document.createElement("div")
    prodHost.innerHTML = renderToString(createElement(ShareButtons, prodProps))
    const prodPreHydrationHtml = prodHost.innerHTML
    document.body.append(prodHost)

    let prodHydrated: Root | undefined
    await act(async () => {
      prodHydrated = hydrateRoot(prodHost, createElement(ShareButtons, prodProps))
    })
    expect(prodHost.innerHTML).toBe(prodPreHydrationHtml)
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => prodHydrated?.unmount())
    prodHost.remove()
  })

  it("guides copying the resolved public url instead of the browser address bar when clipboard fails on receipt or filtered pages (DOS/Give#1162)", async () => {
    vi.useFakeTimers()
    for (const [pageUrl, sharePath] of [
      ["https://give.vn/donations/GVA7K3M9P", "/chien-dich/xay-cau"],
      ["https://give.vn/quan-ly/ung-ho/GVA7K3M9P", "/chien-dich/xay-cau"],
      ["https://give.vn/chien-dich/xay-cau/sao-ke?q=GVA7K3M9P", "/chien-dich/xay-cau/sao-ke"],
    ] as const) {
      clearToasts()
      window.location.href = pageUrl
      const writeTextMock = vi.fn().mockRejectedValue(new Error("Clipboard blocked"))
      setClipboardWriteText(writeTextMock)

      renderShareButtons({
        path: sharePath,
        title: "Xây cầu nông thôn",
        origin: "https://give.vn",
      })

      const copyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="copy"]')!
      const liveRegion = container.querySelector('[aria-live="polite"]')!
      await act(async () => {
        copyBtn.click()
      })

      const expectedPublicUrl = `https://give.vn${sharePath}`
      expect(liveRegion.textContent).toBe(`Không chép được, hãy sao chép thủ công: ${expectedPublicUrl}`)
      expect(liveRegion.textContent).not.toContain("thanh địa chỉ")
      expect(liveRegion.textContent).not.toContain("GVA7K3M9P")

      // Manual-copy fallback stays visible past 3000ms so users on mobile have time to copy.
      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(liveRegion.textContent).toBe(`Không chép được, hãy sao chép thủ công: ${expectedPublicUrl}`)

      const latestToast = getToastsSnapshot().at(-1)
      expect(latestToast).toMatchObject({
        title: "Không sao chép được đường dẫn",
        description: `Hãy sao chép thủ công đường dẫn công khai: ${expectedPublicUrl}`,
        tone: "danger",
        duration: 10_000,
      })
      expect(latestToast?.description).not.toContain("thanh địa chỉ")
    }
  })

  it("renders a secondary 'Chép lời mời Zalo / FB' CopyButton when campaignCaption is provided, copies the 4-line caption, fires zero-PII analytics, and fails closed on invalid slugs (Give v108C, DOS/Give#1470)", async () => {
    const campaignId = "33333333-3333-4333-8333-333333333333"
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    const gtagSpy = vi.fn()
    const sendBeacon = vi.fn().mockReturnValue(true)
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
    setClipboardWriteText(writeTextMock)
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/chien-dich/xay-truong-ban-may"
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    try {
      // 1. Live give campaign
      renderShareButtons({
        path: "/chien-dich/xay-truong-ban-may",
        title: "Xây trường Bản Mây",
        origin: "https://give.vn",
        campaignId,
        campaignCaption: {
          title: "Xây trường Bản Mây",
          slug: "xay-truong-ban-may",
          campaignType: "give",
          isDemo: false,
          goalVnd: 100_000_000,
          raisedVnd: 45_000_000,
        },
      })

      const captionBtn = container.querySelector<HTMLButtonElement>('[data-share-action="campaign-caption"]')!
      expect(captionBtn).not.toBeNull()
      expect(captionBtn.textContent?.trim()).toBe("Chép lời mời Zalo / FB")
      expect(captionBtn.className).toContain("btn-secondary")
      expect(captionBtn.className).not.toContain("btn-primary")
      expect(captionBtn.className).toContain("min-h-11")
      expect(captionBtn.className).toContain("print:hidden")
      expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)

      await act(async () => {
        captionBtn.click()
      })

      expect(writeTextMock).toHaveBeenCalledTimes(1)
      const copiedText = writeTextMock.mock.calls[0][0] as string
      expect(copiedText.split("\n")).toHaveLength(4)
      expect(copiedText).toContain("Xây trường Bản Mây")
      expect(copiedText).toContain("0% phí nền tảng")
      expect(copiedText).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
      expect(copiedText).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
      expect(copiedText).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Đã sao chép lời mời gửi Zalo / Facebook",
        tone: "success",
      })
      expect(sendBeacon).toHaveBeenCalledTimes(1)
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "campaign" })

      // 2. Interactive demo campaign
      writeTextMock.mockClear()
      renderShareButtons({
        path: "/trai-nghiem/nuoc-sach-ban-may",
        title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
        origin: "https://give.vn",
        campaignCaption: {
          title: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
          slug: "nuoc-sach-ban-may",
          campaignType: "give",
          isDemo: true,
          goalVnd: 300_000_000,
          raisedVnd: 300_000_000,
        },
      })

      const demoBtn = container.querySelector<HTMLButtonElement>('[data-share-action="campaign-caption"]')!
      expect(demoBtn).not.toBeNull()
      await act(async () => {
        demoBtn.click()
      })
      const demoCopied = writeTextMock.mock.calls[0][0] as string
      expect(demoCopied.split("\n")).toHaveLength(4)
      expect(demoCopied).toContain("(Dự án mẫu tham khảo)")
      expect(demoCopied).toContain("https://give.vn/trai-nghiem/nuoc-sach-ban-may")
      expect(demoCopied).not.toContain("/chien-dich/")

      // 3. Invalid / PII slug fails closed (omits button cleanly)
      renderShareButtons({
        path: "/chien-dich/xay-truong",
        title: "Xây trường",
        origin: "https://give.vn",
        campaignCaption: {
          title: "Xây trường",
          slug: "ho-tro-0912345678",
          campaignType: "give",
        },
      })
      expect(container.querySelector('[data-share-action="campaign-caption"]')).toBeNull()
    } finally {
      if (originalBeacon) {
        Object.defineProperty(navigator, "sendBeacon", originalBeacon)
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon")
      }
    }
  })

  it("renders a print:hidden secondary 1-click CopyButton for statement & Decree-93 dossier captions, copies verified summary, fires zero-PII analytics, and fails closed on invalid slugs (Give v110B, DOS/Give#1492)", async () => {
    const campaignId = "44444444-4444-4444-8444-444444444444"
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    const gtagSpy = vi.fn()
    const sendBeacon = vi.fn().mockReturnValue(true)
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
    setClipboardWriteText(writeTextMock)
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    try {
      // 1. /sao-ke statement caption
      renderShareButtons({
        path: "/chien-dich/xay-truong-ban-may/sao-ke",
        title: "Sao kê: Xây trường Bản Mây",
        origin: "https://give.vn",
        campaignId,
        statementCaption: {
          title: "Xây trường Bản Mây",
          slug: "xay-truong-ban-may",
          variant: "statement",
          asset: "VND",
          paidVnd: "2500000",
          disbursedVnd: "700000",
          refundedVnd: "100000",
          remainingVnd: "1700000",
          unexplainedOutCount: 1,
          unexplainedOutVnd: "200000",
          explainedPercent: 71,
        },
      })

      const statementBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-caption"]')!
      expect(statementBtn).not.toBeNull()
      expect(statementBtn.textContent?.trim()).toBe("Chép tóm tắt sao kê Zalo / FB")
      expect(statementBtn.className).toContain("btn-secondary")
      expect(statementBtn.className).not.toContain("btn-primary")
      expect(statementBtn.className).toContain("min-h-11")
      expect(statementBtn.className).toContain("print:hidden")

      await act(async () => {
        statementBtn.click()
      })

      expect(writeTextMock).toHaveBeenCalledTimes(1)
      const statementCopied = writeTextMock.mock.calls[0][0] as string
      expect(statementCopied).toContain('Sao kê công khai: "Xây trường Bản Mây" trên Give')
      expect(statementCopied).toContain("Đã nhận: 2.500.000 ₫")
      expect(statementCopied).toContain("Lưu ý: còn 1 khoản chi chưa giải trình (200.000 ₫).")
      expect(statementCopied).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
      expect(statementCopied).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Đã sao chép tóm tắt sao kê gửi Zalo / Facebook",
        tone: "success",
      })
      expect(sendBeacon).toHaveBeenCalledTimes(1)
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "campaign" })

      // 2. /bao-cao Decree-93 dossier caption (interim + unreconciled)
      writeTextMock.mockClear()
      gtagSpy.mockClear()
      window.location.href = "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao"
      renderShareButtons({
        path: "/chien-dich/xay-truong-ban-may/bao-cao",
        title: "Hồ sơ minh bạch: Xây trường Bản Mây",
        origin: "https://give.vn",
        campaignId,
        surface: "report",
        statementCaption: {
          title: "Xây trường Bản Mây",
          slug: "xay-truong-ban-may",
          variant: "dossier",
          asset: "VND",
          paidVnd: "120000000",
          disbursedVnd: "80000000",
          refundedVnd: "2000000",
          remainingVnd: "38000000",
          unexplainedOutCount: 0,
          unexplainedOutVnd: "0",
          explainedPercent: 100,
          isInterim: true,
          isReconciled: false,
        },
      })

      const dossierBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-caption"]')!
      expect(dossierBtn).not.toBeNull()
      expect(dossierBtn.textContent?.trim()).toBe("Chép tóm tắt hồ sơ NĐ 93")
      expect(dossierBtn.className).toContain("print:hidden")

      await act(async () => {
        dossierBtn.click()
      })

      const dossierCopied = writeTextMock.mock.calls[0][0] as string
      expect(dossierCopied).toContain("Hồ sơ minh bạch (đang cập nhật)")
      expect(dossierCopied).toContain("Lưu ý đối chiếu:")
      expect(dossierCopied).toContain("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
      expect(dossierCopied).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Đã sao chép tóm tắt hồ sơ NĐ 93 gửi Zalo / Facebook",
        tone: "success",
      })
      expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "report" })

      // 3. Invalid / PII slug fails closed (omits button cleanly)
      renderShareButtons({
        path: "/chien-dich/xay-truong/sao-ke",
        title: "Sao kê: Xây trường",
        origin: "https://give.vn",
        statementCaption: {
          title: "Xây trường",
          slug: "ho-tro-0912345678",
          variant: "statement",
        },
      })
      expect(container.querySelector('[data-share-action="statement-caption"]')).toBeNull()
    } finally {
      if (originalBeacon) {
        Object.defineProperty(navigator, "sendBeacon", originalBeacon)
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon")
      }
    }
  })

  it("renders a print:hidden secondary 1-click CopyButton for organizer profile & A4 report captions, copies verified summary, fires zero-PII analytics, and fails closed on invalid handles (Give v111B, DOS/Give#1503)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    const gtagSpy = vi.fn()
    setClipboardWriteText(writeTextMock)
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/u/quy-ban-may"

    // 1. /u/[handle] profile variant
    renderShareButtons({
      path: "/u/quy-ban-may",
      title: "Quỹ Bản Mây",
      origin: "https://give.vn",
      surface: "organizer_profile",
      organizerCaption: {
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        isVerified: true,
        publicCampaignCount: 3,
        liveCampaignCount: 1,
        completedCampaignCount: 2,
        publishedImpactReportCount: 2,
        totalVerifiedRaisedVnd: 125_000_000,
        totalDisbursedVnd: 80_000_000,
        totalUnexplainedOutCount: 1,
        totalUnexplainedOutVnd: 10_000_000,
        disbursementsExplainedPercent: 87,
        excludedNonVndCampaignCount: 0,
        isTruncated: false,
        limit: 100,
        variant: "profile",
      },
    })

    const profileBtn = container.querySelector<HTMLButtonElement>('[data-share-action="organizer-caption"]')!
    expect(profileBtn).not.toBeNull()
    expect(profileBtn.textContent?.trim()).toBe("Chép tóm tắt hồ sơ Zalo / FB")
    expect(profileBtn.className).toContain("btn-secondary")
    expect(profileBtn.className).not.toContain("btn-primary")
    expect(profileBtn.className).toContain("min-h-11")
    expect(profileBtn.className).toContain("w-full")
    expect(profileBtn.className).toContain("print:hidden")

    await act(async () => {
      profileBtn.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const profileCopied = writeTextMock.mock.calls[0][0] as string
    expect(profileCopied).toContain('Hồ sơ minh bạch: "Quỹ Bản Mây" (Đã xác minh) trên Give')
    expect(profileCopied).toContain("Tổng nhận qua sao kê: 125.000.000 ₫")
    expect(profileCopied).toContain("Lưu ý: còn 1 khoản chi chưa giải trình (10.000.000 ₫).")
    expect(profileCopied).toContain("https://give.vn/u/quy-ban-may")
    expect(profileCopied).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép tóm tắt hồ sơ gửi Zalo / Facebook",
      tone: "success",
    })
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "organizer_profile" })

    // 2. /u/[handle]/report A4 variant
    writeTextMock.mockClear()
    gtagSpy.mockClear()
    window.location.href = "https://give.vn/u/quy-ban-may/report"
    renderShareButtons({
      path: "/u/quy-ban-may/report",
      title: "Hồ sơ minh bạch: Quỹ Bản Mây",
      origin: "https://give.vn",
      surface: "organizer_profile",
      organizerCaption: {
        displayName: "Quỹ Bản Mây",
        handle: "quy-ban-may",
        isVerified: true,
        publicCampaignCount: 3,
        liveCampaignCount: 1,
        completedCampaignCount: 2,
        publishedImpactReportCount: 2,
        totalVerifiedRaisedVnd: 125_000_000,
        totalDisbursedVnd: 80_000_000,
        totalUnexplainedOutCount: 0,
        totalUnexplainedOutVnd: 0,
        disbursementsExplainedPercent: 100,
        excludedNonVndCampaignCount: 1,
        isTruncated: true,
        limit: 1_000,
        variant: "report",
      },
    })

    const reportBtn = container.querySelector<HTMLButtonElement>('[data-share-action="organizer-caption"]')!
    expect(reportBtn).not.toBeNull()
    expect(reportBtn.textContent?.trim()).toBe("Chép tóm tắt hồ sơ minh bạch A4")
    expect(reportBtn.className).toContain("min-h-11")
    expect(reportBtn.className).toContain("print:hidden")

    await act(async () => {
      reportBtn.click()
    })

    const reportCopied = writeTextMock.mock.calls[0][0] as string
    expect(reportCopied).toContain('Hồ sơ minh bạch A4 (NĐ 93): "Quỹ Bản Mây" (Đã xác minh) trên Give')
    expect(reportCopied).toContain("Lưu ý: tổng số liệu VND chưa gồm 1 chiến dịch dùng đơn vị ngoài VND.")
    expect(reportCopied).toContain("mới tổng hợp 1.000 chiến dịch công khai gần nhất")
    expect(reportCopied).toContain("https://give.vn/u/quy-ban-may/report")
    expect(reportCopied).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép tóm tắt hồ sơ minh bạch A4 gửi Zalo / Facebook",
      tone: "success",
    })
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "organizer_profile" })

    // 3. Invalid / PII handle fails closed (omits button cleanly)
    renderShareButtons({
      path: "/u/quy-0912345678",
      title: "Quỹ Bản Mây",
      origin: "https://give.vn",
      organizerCaption: {
        displayName: "Quỹ Bản Mây",
        handle: "quy-0912345678",
        variant: "profile",
      },
    })
    expect(container.querySelector('[data-share-action="organizer-caption"]')).toBeNull()
  })

  it("renders a print:hidden secondary 1-click CopyButton for /minh-bach platform transparency captions, copies live or static charter summaries, and records zero-PII GA4 share_click analytics (Give v112A, DOS/Give#1513)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    const gtagSpy = vi.fn()
    setClipboardWriteText(writeTextMock)
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/minh-bach"

    // 1. Live platform stats
    renderShareButtons({
      path: "/minh-bach",
      title: "Minh bạch & Sổ cái công khai",
      origin: "https://give.vn",
      surface: "other",
      platformCaption: {
        stats: {
          publicCampaignCount: 12,
          liveCampaignCount: 4,
          totalVerifiedInflowVnd: 450_000_000,
          totalDisbursedVnd: 200_000_000,
          totalExplainedOutVnd: 200_000_000,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: 100,
          totalContributorsCount: 355,
          excludedNonVndCampaignCount: 0,
          isTruncated: false,
        },
        origin: "https://give.vn",
        limit: 5000,
      },
    })

    const platformBtn = container.querySelector<HTMLButtonElement>(
      '[data-share-action="platform-transparency-caption"]'
    )!
    expect(platformBtn).not.toBeNull()
    expect(platformBtn.textContent?.trim()).toBe("Chép tóm tắt minh bạch Give.vn cho Zalo / FB")
    expect(platformBtn.className).toContain("btn-secondary")
    expect(platformBtn.className).not.toContain("btn-primary")
    expect(platformBtn.className).toContain("min-h-11")
    expect(platformBtn.className).toContain("w-full")
    expect(platformBtn.className).toContain("print:hidden")

    await act(async () => {
      platformBtn.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const liveCopied = writeTextMock.mock.calls[0][0] as string
    expect(liveCopied).toContain("Minh bạch & Sổ cái công khai Give.vn")
    expect(liveCopied).toContain("12 chiến dịch công khai (4 đang gây quỹ)")
    expect(liveCopied).toContain("450.000.000 ₫")
    expect(liveCopied).toContain("Chi tiêu đã giải trình: 100%")
    expect(liveCopied).toContain("https://give.vn/minh-bach")
    expect(liveCopied).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép tóm tắt minh bạch Give.vn gửi Zalo / Facebook",
      tone: "success",
    })
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    // 2. DB-unavailable fallback (stats: null) emits static zero-custody charter and still records analytics
    writeTextMock.mockClear()
    gtagSpy.mockClear()
    renderShareButtons({
      path: "/minh-bach",
      title: "Minh bạch & Sổ cái công khai",
      origin: "https://give.vn",
      surface: "other",
      platformCaption: {
        stats: null,
        origin: "https://give.vn",
      },
    })

    const staticBtn = container.querySelector<HTMLButtonElement>('[data-share-action="platform-transparency-caption"]')!
    expect(staticBtn).not.toBeNull()
    await act(async () => {
      staticBtn.click()
    })

    const staticCopied = writeTextMock.mock.calls[0][0] as string
    expect(staticCopied).toContain("Nghị định 93/2021")
    expect(staticCopied).not.toContain("0 ₫")
    expect(gtagSpy).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
  })

  it("builds safe encoded HTTPS share intents for Telegram, Threads, and LinkedIn and rejects unsafe URLs (Give v138D, DOS/Give#1806)", () => {
    const safeUrl = "https://give.vn/chien-dich/xay-cau?utm_source=give&tag=a b"
    const text = "Xây cầu nông thôn"

    expect(sanitizeShareTargetUrl(safeUrl)).toBe(safeUrl)
    expect(buildFacebookShareUrl(safeUrl)).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(safeUrl)}`
    )
    expect(buildTelegramShareUrl(safeUrl, text)).toBe(
      `https://t.me/share/url?url=${encodeURIComponent(safeUrl)}&text=${encodeURIComponent(text)}`
    )
    expect(buildTelegramShareUrl(safeUrl)).toBe(`https://t.me/share/url?url=${encodeURIComponent(safeUrl)}`)
    expect(buildThreadsShareUrl(safeUrl, text)).toBe(
      `https://www.threads.net/intent/post?text=${encodeURIComponent(`${text}\n${safeUrl}`)}`
    )
    expect(buildThreadsShareUrl(safeUrl, `Ủng hộ tại ${safeUrl}`)).toBe(
      `https://www.threads.net/intent/post?text=${encodeURIComponent(`Ủng hộ tại ${safeUrl}`)}`
    )
    expect(buildThreadsShareUrl(safeUrl)).toBe(
      `https://www.threads.net/intent/post?text=${encodeURIComponent(safeUrl)}`
    )
    expect(buildLinkedInShareUrl(safeUrl)).toBe(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(safeUrl)}`
    )

    const unsafeUrls = [
      "",
      "   ",
      "http://give.vn/chien-dich/xay-cau",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example/chien-dich/xay-cau",
      "/chien-dich/xay-cau",
      "give.vn/chien-dich/xay-cau",
      "https://user:pass@give.vn/chien-dich/xay-cau",
      "https://give.vn@evil.example/chien-dich/xay-cau",
      "https://give.vn\\@evil.example/chien-dich/xay-cau",
      "https://give.vn/chien-dich/\nxay-cau",
      "https://give.vn/chien-dich/\txay-cau",
      "https://evil space.example/path",
    ]
    for (const bad of unsafeUrls) {
      expect(sanitizeShareTargetUrl(bad), bad).toBeNull()
      expect(buildFacebookShareUrl(bad), bad).toBeNull()
      expect(buildTelegramShareUrl(bad, text), bad).toBeNull()
      expect(buildThreadsShareUrl(bad, text), bad).toBeNull()
      expect(buildLinkedInShareUrl(bad), bad).toBeNull()
    }
  })

  it("renders Telegram, Threads, and LinkedIn links with distinct aria-labels, min-h-11, safe rel/target, and analytics beacons (Give v138D, DOS/Give#1806)", async () => {
    const campaignId = "55555555-5555-4555-8555-555555555555"
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/chien-dich/xay-cau"
    const sentBodies: string[] = []
    const sendBeacon = vi.fn((_url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) {
        void data.text().then((text) => sentBodies.push(text))
      }
      return true
    })
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    try {
      renderShareButtons({
        path: "/chien-dich/xay-cau",
        title: "Xây cầu nông thôn",
        origin: "https://give.vn",
        campaignId,
        shareText: "Chung tay minh bạch từng đồng",
      })

      const expectedUrl = "https://give.vn/chien-dich/xay-cau"
      const expectedText = "Xây cầu nông thôn\nChung tay minh bạch từng đồng"

      const fbLink = container.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')!
      const telegramLink = container.querySelector<HTMLAnchorElement>('[data-share-action="telegram"]')!
      const threadsLink = container.querySelector<HTMLAnchorElement>('[data-share-action="threads"]')!
      const linkedinLink = container.querySelector<HTMLAnchorElement>('[data-share-action="linkedin"]')!

      expect(telegramLink.getAttribute("href")).toBe(buildTelegramShareUrl(expectedUrl, expectedText))
      expect(threadsLink.getAttribute("href")).toBe(buildThreadsShareUrl(expectedUrl, expectedText))
      expect(linkedinLink.getAttribute("href")).toBe(buildLinkedInShareUrl(expectedUrl))

      const ariaLabels = [fbLink, telegramLink, threadsLink, linkedinLink].map((el) => el.getAttribute("aria-label"))
      expect(new Set(ariaLabels).size).toBe(4)
      expect(ariaLabels).toEqual([
        "Chia sẻ qua Facebook (mở thẻ mới)",
        "Chia sẻ qua Telegram (mở thẻ mới)",
        "Chia sẻ qua Threads (mở thẻ mới)",
        "Chia sẻ qua LinkedIn (mở thẻ mới)",
      ])

      for (const link of [fbLink, telegramLink, threadsLink, linkedinLink]) {
        expect(link.getAttribute("target")).toBe("_blank")
        expect(link.getAttribute("rel")).toBe("noopener noreferrer")
        expect(link.className).toContain("min-h-11")
        expect(link.className).toContain("whitespace-nowrap")
      }

      const extendedRow = container.querySelector<HTMLDivElement>("[data-share-targets-extended]")!
      expect(extendedRow.className).toContain("flex-wrap")
      expect(container.textContent).not.toContain("\u2014")
      expect(container.innerHTML).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
      )

      for (const link of [telegramLink, threadsLink, linkedinLink]) {
        await act(async () => {
          link.addEventListener("click", (event) => event.preventDefault(), { once: true })
          link.click()
        })
      }
      await Promise.resolve()
      expect(sendBeacon).toHaveBeenCalledTimes(3)
      expect(sentBodies.map((body) => JSON.parse(body))).toEqual([
        { campaignId, event: "share_click" },
        { campaignId, event: "share_click" },
        { campaignId, event: "share_click" },
      ])
      expect(gtagSpy.mock.calls).toEqual([
        ["event", "share_click", { channel: "telegram", surface: "campaign" }],
        ["event", "share_click", { channel: "threads", surface: "campaign" }],
        ["event", "share_click", { channel: "linkedin", surface: "campaign" }],
      ])

      // Non-HTTPS origin omits all external share-intent anchors safely.
      renderShareButtons({
        path: "/chien-dich/xay-cau",
        title: "Xây cầu nông thôn",
        origin: "http://localhost:3000",
      })
      expect(container.querySelector('[data-share-action="facebook"]')).toBeNull()
      expect(container.querySelector('[data-share-action="telegram"]')).toBeNull()
      expect(container.querySelector('[data-share-action="threads"]')).toBeNull()
      expect(container.querySelector('[data-share-action="linkedin"]')).toBeNull()
      expect(container.querySelector("[data-share-targets-extended]")).toBeNull()
      expect(container.querySelector('[data-share-action="zalo"]')).not.toBeNull()
      expect(container.querySelector('[data-share-action="copy"]')).not.toBeNull()
    } finally {
      if (originalBeacon) {
        Object.defineProperty(navigator, "sendBeacon", originalBeacon)
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon")
      }
    }
  })
})
