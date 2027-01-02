import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const permanentRedirectMock = vi.fn((url: string): never => {
  throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`)
})

vi.mock("next/navigation", () => ({
  permanentRedirect: permanentRedirectMock,
}))

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    fill: _fill,
    priority: _priority,
    unoptimized: _unoptimized,
    ...rest
  }: {
    src: string
    alt: string
    fill?: boolean
    priority?: boolean
    unoptimized?: boolean
  }) => createElement("img", { src, alt, ...rest }),
}))

import { buildCreateFromDemoHref } from "@/lib/campaign-starter-templates"

const { default: DemoHubPage, metadata } = await import("./page")

beforeEach(() => {
  permanentRedirectMock.mockClear()
})

describe("DemoHubPage (/trai-nghiem HTTP 200 hub, DOS/Give#1809)", () => {
  it("exports canonical /trai-nghiem metadata and OpenGraph image", () => {
    expect(metadata.alternates?.canonical).toBe("/trai-nghiem")
    expect(metadata.openGraph?.url).toBe("/trai-nghiem")
  })

  it("permanently redirects valid ?du-an=<slug> query links to clean /trai-nghiem/<slug> URLs", async () => {
    await expect(DemoHubPage({ searchParams: Promise.resolve({ "du-an": "bua-com-vung-cao" }) })).rejects.toThrow(
      "NEXT_PERMANENT_REDIRECT:/trai-nghiem/bua-com-vung-cao"
    )
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/bua-com-vung-cao")
  })

  it("permanently redirects legacy alias ?du-an=nuoc-sach-vung-cao-ban-may-demo to /trai-nghiem/nuoc-sach-ban-may", async () => {
    await expect(
      DemoHubPage({ searchParams: Promise.resolve({ "du-an": "nuoc-sach-vung-cao-ban-may-demo" }) })
    ).rejects.toThrow("NEXT_PERMANENT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")
  })

  it("renders a true HTTP 200 hub page on bare /trai-nghiem with crowdfunding demo FIRST and charity demo alongside", async () => {
    const element = await DemoHubPage()
    const html = renderToStaticMarkup(element)

    expect(permanentRedirectMock).not.toHaveBeenCalled()
    expect(html).toContain("data-hub-flagship-back")
    expect(html).toContain("data-hub-flagship-give")

    const backPos = html.indexOf("data-hub-flagship-back")
    const givePos = html.indexOf("data-hub-flagship-give")
    expect(backPos).toBeGreaterThan(-1)
    expect(givePos).toBeGreaterThan(backPos)

    expect(html).toContain('href="/trai-nghiem/ky-su-dai-viet"')
    expect(html).toContain(`href="${buildCreateFromDemoHref("ky-su-dai-viet")}"`)
    expect(html).toContain('href="/trai-nghiem/nuoc-sach-ban-may"')
    expect(html).toContain("Lộ trình sản xuất &amp; giao hàng")
    expect(html).toContain("Cam kết &amp; Minh bạch sản xuất")
    expect(html).toContain("Đã vượt mục tiêu mở rộng")
    expect(html).toContain("Early Bird")

    // Gallery renders back projects first, give projects second
    const cardSlugs = [...html.matchAll(/data-sample-card="([^"]+)"/g)].map((m) => m[1])
    expect(cardSlugs).toEqual([
      "ky-su-dai-viet",
      "lang-gom-cham",
      "nuoc-sach-ban-may",
      "bua-com-vung-cao",
      "nhip-cau-dan-sinh",
      "anh-sang-hoc-duong",
    ])
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders the HTTP 200 hub safely for unknown ?du-an= slugs without redirecting", async () => {
    const element = await DemoHubPage({ searchParams: Promise.resolve({ "du-an": "khong-ton-tai" }) })
    const html = renderToStaticMarkup(element)

    expect(permanentRedirectMock).not.toHaveBeenCalled()
    expect(html).toContain("data-hub-flagship-back")
    expect(html).toContain("data-hub-flagship-give")
  })
})
