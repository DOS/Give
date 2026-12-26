// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ usePathname: () => "/quan-ly/theo-doi" }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { SiteHeader } = await import("./SiteHeader")

describe("SiteHeader account navigation (DOS/Give#337)", () => {
  it("shows 'Đang theo dõi' -> /quan-ly/theo-doi in desktop and mobile menus when signed in, and hides it when signed out", () => {
    const signedInHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        session: { user: { id: "u-1", email: "user@dos.me", name: "An" }, accessToken: "jwt" },
        unread: null,
      })
    )
    const signedInDoc = new Window().document
    signedInDoc.body.innerHTML = signedInHtml
    const followingLinks = [...signedInDoc.querySelectorAll('a[href="/quan-ly/theo-doi"]')]
    expect(followingLinks).toHaveLength(2)
    for (const link of followingLinks) {
      expect(link.textContent).toBe("Đang theo dõi")
    }

    const signedOutHtml = renderToStaticMarkup(createElement(SiteHeader, { session: null, unread: null }))
    expect(signedOutHtml).not.toContain("/quan-ly/theo-doi")
  })

  it("uses plain 'Đăng nhập' on mobile and orders desktop + mobile account menus donor-first before organizer links (DOS/Give#1027)", () => {
    const signedOutHtml = renderToStaticMarkup(createElement(SiteHeader, { session: null, unread: null }))
    expect(signedOutHtml).not.toContain("Đăng nhập bằng DOS.Me")
    const signedOutDoc = new Window().document
    signedOutDoc.body.innerHTML = signedOutHtml
    const loginLinks = [...signedOutDoc.querySelectorAll('a[href="/auth/login"]')]
    expect(loginLinks).toHaveLength(2)
    for (const link of loginLinks) {
      expect(link.textContent.trim()).toBe("Đăng nhập")
    }

    const signedInHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        session: { user: { id: "u-1", email: "user@dos.me", name: "An" }, accessToken: "jwt" },
        unread: null,
      })
    )
    const signedInDoc = new Window().document
    signedInDoc.body.innerHTML = signedInHtml

    const expectedOrder = [
      { href: "/quan-ly/dong-gop", label: "Ủng hộ của tôi" },
      { href: "/quan-ly/theo-doi", label: "Đang theo dõi" },
      { href: "/quan-ly/chien-dich", label: "Chiến dịch của tôi" },
      { href: "/quan-ly/tai-khoan", label: "Tài khoản nhận tiền" },
      { href: "/quan-ly", label: "Hồ sơ người tổ chức" },
    ]

    const desktopActions = [...signedInDoc.querySelector('nav[aria-label="Chính"]')!.children].find((el) =>
      el.className.includes("lg:flex")
    )!
    const desktopAccountLinks = [...desktopActions.querySelectorAll('a[href^="/quan-ly"]')]
      .filter((a) => a.getAttribute("href") !== "/quan-ly/thong-bao")
      .map((a) => ({ href: a.getAttribute("href"), label: a.textContent.trim() }))
    expect(desktopAccountLinks).toEqual(expectedOrder)
    // Visual divider sits strictly between donor links ("Đang theo dõi") and organizer links ("Chiến dịch của tôi").
    const desktopMenuChildren = [...desktopActions.querySelector("hr")!.parentElement!.children].map((el) =>
      el.tagName === "HR" ? "HR" : (el.getAttribute("href") ?? el.tagName)
    )
    expect(desktopMenuChildren.slice(0, 6)).toEqual([
      "/quan-ly/dong-gop",
      "/quan-ly/theo-doi",
      "HR",
      "/quan-ly/chien-dich",
      "/quan-ly/tai-khoan",
      "/quan-ly",
    ])

    const mobileActions = [...signedInDoc.querySelector('nav[aria-label="Chính"]')!.children].find((el) =>
      el.className.includes("lg:hidden")
    )!
    const mobileAccountLinks = [...mobileActions.querySelectorAll('a[href^="/quan-ly"]')]
      .filter((a) => a.getAttribute("href") !== "/quan-ly/thong-bao")
      .map((a) => ({ href: a.getAttribute("href"), label: a.textContent.trim() }))
    expect(mobileAccountLinks).toEqual(expectedOrder)
    const mobileListItems = [...mobileActions.querySelectorAll("ul > li")].map((li) =>
      li.getAttribute("aria-hidden") === "true" ? "SEP" : li.querySelector("a")?.getAttribute("href")
    )
    expect(mobileListItems).toEqual([
      "/chien-dich",
      "/kiem-tra",
      "/tao-chien-dich",
      "/quan-ly/dong-gop",
      "/quan-ly/theo-doi",
      "SEP",
      "/quan-ly/chien-dich",
      "/quan-ly/tai-khoan",
      "/quan-ly",
      "/quan-ly/thong-bao",
    ])
  })
})

describe("SiteHeader viewport width & sticky layout contract (DOS/Give#535)", () => {
  it("renders a full-width sticky header with balanced flex shrinking and nowrap desktop actions", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader, { session: null, unread: null }))
    const doc = new Window().document
    doc.body.innerHTML = html

    const header = doc.querySelector("header[data-site-header]")
    expect(header).not.toBeNull()
    const headerClasses = header!.className.split(/\s+/)
    expect(headerClasses).toEqual(expect.arrayContaining(["sticky", "top-0", "w-full"]))

    const nav = header!.querySelector('nav[aria-label="Chính"]')
    expect(nav).not.toBeNull()
    expect(nav!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["container-page", "flex", "gap-4", "lg:gap-6", "xl:gap-8"])
    )

    const searchForm = nav!.querySelector('form[role="search"]')
    expect(searchForm).not.toBeNull()
    expect(searchForm!.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]))

    const searchInput = searchForm!.querySelector('input[type="search"]')
    expect(searchInput).not.toBeNull()
    expect(searchInput!.className.split(/\s+/)).toContain("min-w-0")

    const desktopActions = [...nav!.children].find((el) => el.className.includes("lg:flex"))
    const mobileActions = [...nav!.children].find((el) => el.className.includes("lg:hidden"))
    expect(desktopActions).toBeDefined()
    expect(mobileActions).toBeDefined()
    expect(desktopActions!.className.split(/\s+/)).toContain("shrink-0")
    expect(mobileActions!.className.split(/\s+/)).toContain("shrink-0")

    const exploreLink = desktopActions!.querySelector('a[href="/chien-dich"]')
    const trustCheckLink = desktopActions!.querySelector('a[href="/kiem-tra"]')
    const startLink = desktopActions!.querySelector('a[href="/tao-chien-dich"]')
    const loginLink = desktopActions!.querySelector('a[href="/auth/login"]')
    expect(exploreLink?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(trustCheckLink?.textContent.trim()).toBe("Kiểm tra tin cậy")
    expect(trustCheckLink?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(startLink?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(loginLink?.className.split(/\s+/)).toContain("whitespace-nowrap")

    // Mobile drawer also exposes the 1-tap "Kiểm tra tin cậy" -> /kiem-tra link with >=44px touch target.
    const mobileTrustCheckLink = mobileActions!.querySelector('a[href="/kiem-tra"]')
    expect(mobileTrustCheckLink?.textContent.trim()).toBe("Kiểm tra tin cậy")
    expect(mobileTrustCheckLink?.className.split(/\s+/)).toContain("min-h-11")

    // Preserve 44px touch targets on mobile header controls.
    const menuTrigger = mobileActions!.querySelector('button[aria-label="Mở menu"]')
    expect(menuTrigger?.className.split(/\s+/)).toEqual(expect.arrayContaining(["size-11", "shrink-0"]))
    const searchTrigger = mobileActions!.querySelector('button[aria-label="Tìm kiếm"]')
    expect(searchTrigger?.className.split(/\s+/)).toEqual(expect.arrayContaining(["size-11", "shrink-0"]))
  })
})

describe("SiteHeader mobile menu & mobile search opaque drawers and scrim (DOS/Give#751)", () => {
  afterEach(() => {
    document.body.style.overflow = ""
  })

  it("renders opaque bg-bg surfaces with backdrop-blur-xl, border-b, shadow-float, bg-scrim backdrops, and locks scroll while open", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)

    try {
      act(() => {
        root.render(createElement(SiteHeader, { session: null, unread: null }))
      })

      const searchTrigger = host.querySelector<HTMLButtonElement>('button[aria-label="Tìm kiếm"]')!
      const menuTrigger = host.querySelector<HTMLButtonElement>('button[aria-label="Mở menu"]')!
      const searchPanel = document.getElementById(searchTrigger.getAttribute("aria-controls")!) as HTMLDivElement
      const menuPanel = document.getElementById(menuTrigger.getAttribute("aria-controls")!) as HTMLDivElement
      const backdrops = [...host.querySelectorAll<HTMLDivElement>("[data-disclosure-backdrop]")]
      expect(backdrops).toHaveLength(2)

      for (const panel of [searchPanel, menuPanel]) {
        const tokens = panel.className.split(/\s+/)
        expect(tokens).toEqual(
          expect.arrayContaining([
            "fixed",
            "inset-x-0",
            "top-16",
            "z-50",
            "border-b",
            "border-border",
            "bg-bg",
            "shadow-float",
            "backdrop-blur-xl",
            "starting:opacity-100",
          ])
        )
      }
      expect(menuPanel.className.split(/\s+/)).toContain("max-h-[calc(100dvh-4rem)]")
      for (const backdrop of backdrops) {
        expect(backdrop.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["fixed", "inset-x-0", "top-16", "bottom-0", "z-40", "bg-scrim"])
        )
      }

      // Open mobile search -> locks scroll, shows scrim, focuses #sheet-search
      act(() => {
        searchTrigger.click()
      })
      expect(searchPanel.hidden).toBe(false)
      expect(backdrops[0].hidden).toBe(false)
      expect(document.body.style.overflow).toBe("hidden")
      expect(document.activeElement?.id).toBe("sheet-search")

      // Close mobile search via backdrop tap -> unlocks scroll
      act(() => {
        backdrops[0].click()
      })
      expect(searchPanel.hidden).toBe(true)
      expect(document.body.style.overflow).toBe("")

      // Open mobile menu -> locks scroll, closes on Escape and returns focus to menuTrigger
      act(() => {
        menuTrigger.click()
      })
      expect(menuPanel.hidden).toBe(false)
      expect(backdrops[1].hidden).toBe(false)
      expect(document.body.style.overflow).toBe("hidden")

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      expect(menuPanel.hidden).toBe(true)
      expect(backdrops[1].hidden).toBe(true)
      expect(document.body.style.overflow).toBe("")
      expect(document.activeElement).toBe(menuTrigger)

      // Open mobile menu, then hide the lg:hidden mobileActions ancestor across breakpoint resize
      act(() => {
        menuTrigger.click()
      })
      expect(menuPanel.hidden).toBe(false)
      expect(document.body.style.overflow).toBe("hidden")

      const mobileActions = menuTrigger.parentElement!.parentElement as HTMLElement
      mobileActions.style.display = "none"
      expect(getComputedStyle(menuTrigger).display).not.toBe("none")
      act(() => {
        window.dispatchEvent(new Event("resize"))
      })
      expect(menuPanel.hidden).toBe(true)
      expect(document.body.style.overflow).toBe("")
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })

  it("pairs focus-visible:outline-solid with focus-visible:outline-2 and strips it on bellButton", () => {
    const html = renderToStaticMarkup(
      createElement(SiteHeader, {
        session: { user: { id: "u-1", email: "user@dos.me", name: "An" }, accessToken: "jwt" },
        unread: "3",
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const searchTrigger = doc.querySelector('button[aria-label="Tìm kiếm"]')!
    const menuTrigger = doc.querySelector('button[aria-label="Mở menu"]')!
    const accountTrigger = doc.querySelector('button[aria-label="Tài khoản: An"]')!
    const followingLink = doc.querySelector('a[href="/quan-ly/theo-doi"]')!
    const logoutBtn = doc.querySelector('form[action="/auth/logout"] button[type="submit"]')!

    for (const el of [searchTrigger, menuTrigger, accountTrigger, followingLink, logoutBtn]) {
      expect(el.className.split(/\s+/)).toEqual(
        expect.arrayContaining([
          "outline-none",
          "focus:outline-none",
          "focus-visible:outline-solid",
          "focus-visible:outline-2",
        ])
      )
    }

    // Bell icon links draw their ring on ::after above the unread badge; cn() strips focus-visible:outline-solid.
    const bellLinks = [...doc.querySelectorAll('a[href="/quan-ly/thong-bao"][aria-label]')]
    expect(bellLinks).toHaveLength(2)
    for (const bell of bellLinks) {
      const tokens = bell.className.split(/\s+/)
      expect(tokens).toEqual(
        expect.arrayContaining([
          "focus-visible:outline-none",
          "focus-visible:after:outline-solid",
          "focus-visible:after:outline-2",
        ])
      )
      expect(tokens).not.toContain("focus-visible:outline-solid")
    }
  })
})

describe("SiteHeader translucent glass, scroll-driven elevation & ReadingProgress hairline (DOS/Give#759)", () => {
  it("renders inner translucent glass backdrop and ReadingProgress hairline without placing backdrop-filter on <header>", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader, { session: null, unread: null }))
    const doc = new Window().document
    doc.body.innerHTML = html

    const header = doc.querySelector("header[data-site-header]")!
    const headerTokens = header.className.split(/\s+/)
    expect(headerTokens).toEqual(
      expect.arrayContaining([
        "site-header-scroll",
        "sticky",
        "top-0",
        "z-40",
        "w-full",
        "border-b",
        "border-border",
        "bg-bg",
        "supports-[backdrop-filter]:bg-transparent",
      ])
    )
    // <header> itself must not carry backdrop-blur-* so fixed mobile drawers remain viewport-positioned.
    expect(headerTokens.some((token) => token.includes("backdrop-blur"))).toBe(false)

    const glass = header.querySelector("[data-site-header-glass]")!
    expect(glass).not.toBeNull()
    expect(glass.getAttribute("aria-hidden")).toBe("true")
    expect(glass.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "pointer-events-none",
        "absolute",
        "inset-0",
        "-z-10",
        "bg-bg/88",
        "backdrop-blur-md",
        "supports-[backdrop-filter]:bg-bg/85",
        "print:hidden",
      ])
    )

    const readingProgress = header.querySelector("[data-reading-progress]")!
    expect(readingProgress).not.toBeNull()
    expect(readingProgress.getAttribute("aria-hidden")).toBe("true")
    expect(readingProgress.className.split(/\s+/)).toEqual(expect.arrayContaining(["h-0.5", "print:hidden"]))
    const readingBar = readingProgress.querySelector("[data-reading-progress-bar]")!
    expect(readingBar).not.toBeNull()
    expect(readingBar.className.split(/\s+/)).toEqual(expect.arrayContaining(["reading-progress-bar", "bg-primary"]))
  })
})
