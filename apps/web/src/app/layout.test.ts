import { readFileSync } from "node:fs"

import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { EMBED_HEADER } from "@/lib/embed"
import { THEME_STORAGE_KEY } from "@/lib/theme"

const state = vi.hoisted(() => ({
  headers: new Headers(),
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
}))

vi.mock("next/font/google", () => ({
  Be_Vietnam_Pro: () => ({ variable: "--font-be-vietnam-pro" }),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => state.headers),
}))

const getSessionMock = vi.fn(async () => state.session)
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionMock,
}))

const countUnreadNoticesMock = vi.fn(async () => 3)
vi.mock("@/lib/notices", () => ({
  countUnreadNotices: countUnreadNoticesMock,
  unreadBadge: (n: number) => (n > 0 ? String(n) : null),
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => ({})),
}))

vi.mock("@/components/layout/SiteHeader", () => ({
  SiteHeader: ({ session, unread }: { session: unknown; unread: string | null }) =>
    createElement("header", { "data-site-header": true }, session ? `SignedIn(${unread})` : "SignedOut"),
}))

vi.mock("@/components/layout/SiteFooter", () => ({
  SiteFooter: () => createElement("footer", null, "SiteFooter"),
}))

vi.mock("@/components/layout/RingBoxScroll", () => ({
  RingBoxScroll: () => createElement("div", { "data-testid": "ring-box-scroll" }),
}))

const { default: RootLayout } = await import("./layout")

describe("RootLayout chrome & session isolation (DOS/Give#335)", () => {
  beforeEach(() => {
    state.headers = new Headers()
    state.session = {
      user: { id: "user-1", email: "user@dos.me", name: "Nguyễn An" },
      accessToken: "jwt-token",
    }
    getSessionMock.mockClear()
    countUnreadNoticesMock.mockClear()
  })

  it("renders SiteHeader, SiteFooter, and RingBoxScroll with session on normal routes", async () => {
    const html = renderToStaticMarkup(await RootLayout({ children: createElement("div", null, "Page") as ReactNode }))
    expect(getSessionMock).toHaveBeenCalledTimes(1)
    expect(countUnreadNoticesMock).toHaveBeenCalledTimes(1)
    expect(html).toContain("SignedIn(3)")
    expect(html).toContain("SiteFooter")
    expect(html).toContain("ring-box-scroll")
    expect(html).toContain("Page")
  })

  it("emits zero inline <script type='speculationrules'> tags and zero literal /* wildcard strings on both normal and embed layouts (DOS/Give#1045)", async () => {
    const normalHtml = renderToStaticMarkup(
      await RootLayout({ children: createElement("div", null, "Page") as ReactNode })
    )
    const normalDoc = new Window().document
    normalDoc.documentElement.innerHTML = normalHtml
    expect(normalDoc.querySelector('script[type="speculationrules"]')).toBeNull()
    expect(normalHtml).not.toContain("speculationrules")
    expect(normalHtml).not.toContain("/chien-dich/*")
    expect(normalHtml).not.toContain("/danh-muc/*")
    expect(normalHtml).not.toContain("/u/*")

    state.headers = new Headers({ [EMBED_HEADER]: "1" })
    const embedHtml = renderToStaticMarkup(
      await RootLayout({ children: createElement("div", null, "Embed") as ReactNode })
    )
    const embedDoc = new Window().document
    embedDoc.documentElement.innerHTML = embedHtml
    expect(embedDoc.querySelector('script[type="speculationrules"]')).toBeNull()
    expect(embedHtml).not.toContain("speculationrules")
  })

  it("exits before getSession()/unreadNotices() and omits all site chrome when x-give-embed is 1", async () => {
    state.headers = new Headers({ [EMBED_HEADER]: "1" })

    const html = renderToStaticMarkup(await RootLayout({ children: createElement("div", null, "Embed") as ReactNode }))
    expect(getSessionMock).not.toHaveBeenCalled()
    expect(countUnreadNoticesMock).not.toHaveBeenCalled()
    expect(html).not.toContain("SignedIn")
    expect(html).not.toContain("SignedOut")
    expect(html).not.toContain("SiteFooter")
    expect(html).not.toContain("ring-box-scroll")
    expect(html).toContain("Embed")
  })

  it("renders OpenSearch discovery link and preserves THEME_INIT_SCRIPT on normal routes only (DOS/Give#1590)", async () => {
    const normalElement = await RootLayout({ children: createElement("div", null, "Page") as ReactNode })
    expect(normalElement.props.suppressHydrationWarning).toBe(true)

    const normalHtml = renderToStaticMarkup(normalElement)
    const normalDoc = new Window().document
    normalDoc.documentElement.innerHTML = normalHtml
    const searchLink = normalDoc.querySelector('link[rel="search"]')
    expect(searchLink).not.toBeNull()
    expect(searchLink!.getAttribute("type")).toBe("application/opensearchdescription+xml")
    expect(searchLink!.getAttribute("href")).toBe("/opensearch.xml")
    expect(searchLink!.getAttribute("title")).toBe("Give")
    expect(normalHtml).toContain(THEME_STORAGE_KEY)

    state.headers = new Headers({ [EMBED_HEADER]: "1" })
    const embedHtml = renderToStaticMarkup(
      await RootLayout({ children: createElement("div", null, "Embed") as ReactNode })
    )
    const embedDoc = new Window().document
    embedDoc.documentElement.innerHTML = embedHtml
    expect(embedDoc.querySelector('link[rel="search"]')).toBeNull()
  })
})

describe("RootLayout horizontal overflow & container-page contract (DOS/Give#535)", () => {
  beforeEach(() => {
    state.headers = new Headers()
    state.session = null
    getSessionMock.mockClear()
    countUnreadNoticesMock.mockClear()
  })

  it("applies overflow-x-clip on body and w-full min-w-0 on main for normal routes without overflow-x-hidden", async () => {
    const html = renderToStaticMarkup(await RootLayout({ children: createElement("div", null, "Page") as ReactNode }))
    const doc = new Window().document
    doc.documentElement.innerHTML = html

    const body = doc.querySelector("body")
    const main = doc.querySelector("main#main")
    expect(body).not.toBeNull()
    expect(main).not.toBeNull()

    const bodyClasses = body!.className.split(/\s+/)
    expect(bodyClasses).toContain("min-h-dvh")
    expect(bodyClasses).not.toContain("min-h-screen")
    expect(bodyClasses).toContain("overflow-x-clip")
    expect(bodyClasses).not.toContain("overflow-x-hidden")
    expect(bodyClasses).not.toContain("overflow-hidden")

    const mainClasses = main!.className.split(/\s+/)
    expect(mainClasses).toEqual(expect.arrayContaining(["w-full", "min-w-0", "flex-1"]))
  })

  it("applies overflow-x-clip on body and w-full min-w-0 on main for embed routes", async () => {
    state.headers = new Headers({ [EMBED_HEADER]: "1" })
    const html = renderToStaticMarkup(await RootLayout({ children: createElement("div", null, "Embed") as ReactNode }))
    const doc = new Window().document
    doc.documentElement.innerHTML = html

    const bodyClasses = doc.querySelector("body")!.className.split(/\s+/)
    expect(bodyClasses).toContain("min-h-dvh")
    expect(bodyClasses).not.toContain("min-h-screen")
    expect(bodyClasses).toContain("overflow-x-clip")
    expect(bodyClasses).not.toContain("overflow-x-hidden")

    const mainClasses = doc.querySelector("main#main")!.className.split(/\s+/)
    expect(mainClasses).toEqual(expect.arrayContaining(["w-full", "min-w-0", "flex-1"]))
  })

  it("declares box-sizing: border-box and min-width: 0 on @utility container-page and overflow-x: clip on html/body", () => {
    const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8")

    const containerMatch = css.match(/@utility\s+container-page\s*\{([\s\S]*?)\}/)
    expect(containerMatch).not.toBeNull()
    const containerBody = containerMatch![1]
    expect(containerBody).toContain("box-sizing: border-box;")
    expect(containerBody).toContain("margin-inline: auto;")
    expect(containerBody).toContain("width: 100%;")
    expect(containerBody).toContain("min-width: 0;")
    expect(containerBody).toContain("padding-inline: var(--gutter);")

    const htmlMatch = css.match(/@layer\s+base\s*\{[\s\S]*?html\s*\{([\s\S]*?)\}/)
    expect(htmlMatch).not.toBeNull()
    expect(htmlMatch![1]).toContain("overflow-x: clip;")
    expect(htmlMatch![1]).not.toContain("overflow-x: hidden")

    const bodyMatch = css.match(/@layer\s+base\s*\{[\s\S]*?\bbody\s*\{([\s\S]*?)\}/)
    expect(bodyMatch).not.toBeNull()
    expect(bodyMatch![1]).toContain("overflow-x: clip;")
    expect(bodyMatch![1]).not.toContain("overflow-x: hidden")
  })
})
