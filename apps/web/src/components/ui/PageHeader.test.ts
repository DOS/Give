import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { PageHeader } = await import("./PageHeader")

const parser = new new Window().DOMParser()

function renderHeader(props: Parameters<typeof PageHeader>[0]) {
  const html = renderToStaticMarkup(createElement(PageHeader, props))
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

describe("PageHeader (DESIGN.md 2.3 & 8)", () => {
  it("applies text-balance to the shared H1 heading so Vietnamese titles wrap symmetrically", () => {
    const { doc } = renderHeader({
      title: "Gây quỹ minh bạch cho cộng đồng vùng cao",
      back: { href: "/chien-dich", label: "Khám phá" },
      eyebrow: createElement("span", null, "Từ thiện"),
      actions: createElement("button", { type: "button" }, "Chia sẻ"),
      children: createElement("p", null, "Mọi giao dịch đều công khai sao kê."),
    })

    const h1 = doc.querySelector("h1")
    expect(h1?.textContent).toBe("Gây quỹ minh bạch cho cộng đồng vùng cao")
    expect(h1?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["text-h1-phone", "sm:text-h1", "text-balance", "break-words"])
    )
    expect(doc.querySelector('a[href="/chien-dich"]')?.textContent).toContain("Khám phá")
    expect(doc.querySelector("button")?.textContent).toBe("Chia sẻ")
    expect(doc.body.textContent).toContain("Mọi giao dịch đều công khai sao kê.")
  })
})
