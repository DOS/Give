import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ usePathname: () => "/me/following" }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { SiteHeader } = await import("./SiteHeader")

describe("SiteHeader account navigation (DOS/Give#337)", () => {
  it("shows 'Đang theo dõi' -> /me/following in desktop and mobile menus when signed in, and hides it when signed out", () => {
    const signedInHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        session: { user: { id: "u-1", email: "user@dos.me", name: "An" }, accessToken: "jwt" },
        unread: null,
      })
    )
    const signedInDoc = new Window().document
    signedInDoc.body.innerHTML = signedInHtml
    const followingLinks = [...signedInDoc.querySelectorAll('a[href="/me/following"]')]
    expect(followingLinks).toHaveLength(2)
    for (const link of followingLinks) {
      expect(link.textContent).toBe("Đang theo dõi")
    }

    const signedOutHtml = renderToStaticMarkup(createElement(SiteHeader, { session: null, unread: null }))
    expect(signedOutHtml).not.toContain("/me/following")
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
    expect(nav!.className.split(/\s+/)).toEqual(expect.arrayContaining(["container-page", "flex"]))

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
    const startLink = desktopActions!.querySelector('a[href="/tao-chien-dich"]')
    const loginLink = desktopActions!.querySelector('a[href="/auth/login"]')
    expect(exploreLink?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(startLink?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(loginLink?.className.split(/\s+/)).toContain("whitespace-nowrap")

    // Preserve 44px touch targets on mobile header controls.
    const menuTrigger = mobileActions!.querySelector('button[aria-label="Mở menu"]')
    expect(menuTrigger?.className.split(/\s+/)).toEqual(expect.arrayContaining(["size-11", "shrink-0"]))
  })
})
