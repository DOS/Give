import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { DEMO_CAMPAIGN, demoCampaignHref } from "@/lib/demo-campaign"
import { formatVnd, progressPercent } from "@/lib/format"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { SampleFeaturedReceipt } = await import("./SampleFeaturedReceipt")

const parser = new new Window().DOMParser()
const norm = (s: string) => s.replace(/\u00a0/g, " ")

describe("SampleFeaturedReceipt (DOS/Give#1027)", () => {
  it("renders simplified 2-row summary (Đã nhận, Đã chi), progress bar, and 1 clear CTA link", () => {
    const html = norm(renderToStaticMarkup(createElement(SampleFeaturedReceipt, { dataset: DEMO_CAMPAIGN })))
    const doc = parser.parseFromString(html, "text/html")
    const { overview } = DEMO_CAMPAIGN
    const expectedHref = demoCampaignHref(overview.slug)
    const expectedPercent = progressPercent(overview.totalResourcesVnd, overview.goalVnd)

    expect(doc.querySelector("[data-sample-featured-receipt]")).not.toBeNull()
    expect(html).toContain("Theo sao kê tài khoản nhận")
    expect(html).not.toContain("Đối ứng CSR 1:1")
    expect(html).not.toContain("Tồn quỹ minh bạch")

    const rows = Array.from(doc.querySelectorAll("dl > div")).map((row) => [
      row.querySelector("dt")?.textContent.trim(),
      row.querySelector("dd")?.textContent.trim(),
    ])
    expect(rows).toEqual([
      ["Đã nhận", norm(formatVnd(overview.totalResourcesVnd))],
      ["Đã chi", norm(formatVnd(overview.disbursedVnd))],
    ])

    expect(doc.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe(String(expectedPercent))
    expect(html).toContain(`${expectedPercent}% mục tiêu`)

    // Strictly 2 links total: heading link + 1 clear footer CTA link (zero competing "Xem sao kê" link).
    const links = Array.from(doc.querySelectorAll("a")).map((a) => ({
      label: a.textContent.trim(),
      href: a.getAttribute("href"),
      className: a.getAttribute("class") ?? "",
    }))
    expect(links).toHaveLength(2)
    expect(links[0]).toMatchObject({ label: overview.shortTitle, href: expectedHref })
    expect(links[1]).toMatchObject({ label: "Xem chiến dịch & sao kê →", href: expectedHref })
    expect(links[1].className).toContain("btn-secondary")
    expect(links[1].className).not.toContain("btn-primary")
    expect(html).not.toContain("#sao-ke")

    const overlayBadge = Array.from(doc.querySelectorAll("[data-sample-featured-media] span")).find(
      (el) => el.textContent?.trim() === "Tài khoản riêng xác minh"
    )!
    expect(overlayBadge).toBeDefined()
    expect(overlayBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(overlayBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(overlayBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })
})
