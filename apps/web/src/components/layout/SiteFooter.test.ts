import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { SiteFooter } from "./SiteFooter"

const html = renderToStaticMarkup(createElement(SiteFooter))

describe("SiteFooter", () => {
  it("links Give's contact address under the brand line (DOS/Give#205)", () => {
    const row = html.match(/<p class="([^"]*)"><a href="mailto:hi@give\.vn" class="([^"]*)">([^<]*)<\/a><\/p>/)
    expect(row).not.toBeNull()
    expect(row?.[3]).toBe("Liên hệ: hi@give.vn")
    // The same 28px box in a 36px row as the sitemap links (DESIGN.md 6, Focus ring; 7).
    expect(row?.[1].split(" ")).toEqual(expect.arrayContaining(["mt-1", "relative", "min-h-9", "w-fit"]))
    expect(row?.[2].split(" ")).toEqual(expect.arrayContaining(["min-h-7", "text-muted", "before:absolute"]))
    expect(html.indexOf("Give không giữ tiền.")).toBeLessThan(html.indexOf("mailto:hi@give.vn"))
  })

  it("keeps the sitemap links in the same rows", () => {
    expect(html).toMatch(
      /<li class="relative flex min-h-9 w-fit items-center"><a class="[^"]*min-h-7[^"]*" href="\/chien-dich">Khám phá chiến dịch<\/a><\/li>/
    )
  })

  it("links /minh-bach under the Minh bạch column (DOS/Give#376)", () => {
    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      /<li class="relative flex min-h-9 w-fit items-center"><a class="[^"]*min-h-7[^"]*" href="\/minh-bach">Cam kết minh bạch &amp; sổ cái<\/a><\/li>/
    )
  })

  it("links /don-vi-to-chuc and /doanh-nghiep cleanly inside the existing 4-column footer (DOS/Give#513)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const gayQuyNav = html.match(/<nav aria-label="Gây quỹ"[^>]*>([\s\S]*?)<\/nav>/)
    expect(gayQuyNav).not.toBeNull()
    expect(gayQuyNav?.[1]).toMatch(
      /<li class="relative flex min-h-9 w-fit items-center"><a class="[^"]*min-h-7[^"]*" href="\/don-vi-to-chuc">Dành cho tổ chức gây quỹ<\/a><\/li>/
    )

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      /<li class="relative flex min-h-9 w-fit items-center"><a class="[^"]*min-h-7[^"]*" href="\/doanh-nghiep">Tài trợ đối ứng CSR<\/a><\/li>/
    )
  })

  it("links /trai-nghiem under the Minh bạch column while keeping exact 3 <nav> columns (DOS/Give#521)", () => {
    // Strictly 3 <nav> columns plus the brand column = 4-column footer (DESIGN.md 7).
    expect(html.match(/<nav\b/g)).toHaveLength(3)

    const minhBachNav = html.match(/<nav aria-label="Minh bạch"[^>]*>([\s\S]*?)<\/nav>/)
    expect(minhBachNav).not.toBeNull()
    expect(minhBachNav?.[1]).toMatch(
      /<li class="relative flex min-h-9 w-fit items-center"><a class="[^"]*min-h-7[^"]*" href="\/trai-nghiem">Trải nghiệm thử \(Demo 60s\)<\/a><\/li>/
    )
  })
})
