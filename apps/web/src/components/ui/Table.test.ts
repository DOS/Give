// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "./Table"

function parseHtml(html: string): Document {
  const container = document.createElement("div")
  container.innerHTML = html
  const doc = document.implementation.createHTMLDocument()
  doc.body.innerHTML = container.innerHTML
  return doc
}

describe("Table (shadcn/ui + modern-web-guidance responsive-table)", () => {
  it("renders semantic table parts, accessible scrollable region, tabular-nums numeric columns, and Give tokens", () => {
    const html = renderToStaticMarkup(
      createElement(
        Table,
        { regionLabel: "Sao kê công khai", wrapperClassName: "card" },
        createElement(TableCaption, null, "Giao dịch mới nhất"),
        createElement(
          TableHeader,
          null,
          createElement(
            TableRow,
            null,
            createElement(TableHead, null, "Ngày"),
            createElement(TableHead, null, "Nội dung"),
            createElement(TableHead, { numeric: true }, "Số tiền")
          )
        ),
        createElement(
          TableBody,
          null,
          createElement(
            TableRow,
            { "data-state": "selected" },
            createElement(TableHead, { scope: "row" }, "10/12/2026"),
            createElement(TableCell, null, "Ủng hộ chiến dịch"),
            createElement(TableCell, { numeric: true }, "500.000 ₫")
          )
        ),
        createElement(
          TableFooter,
          null,
          createElement(
            TableRow,
            null,
            createElement(TableCell, { colSpan: 2 }, "Tổng"),
            createElement(TableCell, { numeric: true }, "500.000 ₫")
          )
        )
      )
    )

    const doc = parseHtml(html)
    const wrapper = doc.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(wrapper.getAttribute("role")).toBe("region")
    expect(wrapper.getAttribute("aria-label")).toBe("Sao kê công khai")
    expect(wrapper.getAttribute("tabindex")).toBe("0")
    expect(wrapper.className).toContain("overflow-x-auto")
    expect(wrapper.className).toContain("overscroll-x-contain")
    expect(wrapper.className).toContain("card")
    expect(wrapper.className).toContain("focus-visible:-outline-offset-2")

    const table = doc.querySelector<HTMLTableElement>('table[data-slot="table"]')!
    expect(table.querySelector('caption[data-slot="table-caption"]')?.textContent).toBe("Giao dịch mới nhất")

    const colHeaders = [...table.querySelectorAll('thead th[data-slot="table-head"]')]
    expect(colHeaders).toHaveLength(3)
    expect(colHeaders.every((th) => th.getAttribute("scope") === "col")).toBe(true)
    expect(colHeaders[2].className).toContain("text-right")
    expect(colHeaders[2].className).toContain("tabular-nums")

    const rowHeader = table.querySelector('tbody th[data-slot="table-head"]')!
    expect(rowHeader.getAttribute("scope")).toBe("row")

    const selectedRow = table.querySelector('tbody tr[data-state="selected"]')!
    expect(selectedRow.className).toContain("data-[state=selected]:bg-primary-soft")
    expect(selectedRow.className).toContain("motion-reduce:transition-none")

    const amountCell = table.querySelectorAll('tbody td[data-slot="table-cell"]')[1]!
    expect(amountCell.className).toContain("text-right")
    expect(amountCell.className).toContain("tabular-nums")

    const footer = table.querySelector('tfoot[data-slot="table-footer"]')!
    expect(footer.className).toContain("bg-surface")
    expect(footer.className).toContain("border-border")
  })

  it("supports regionLabelledBy and omits unnamed region/tabIndex when no region name is provided", () => {
    const labelled = parseHtml(
      renderToStaticMarkup(
        createElement(
          Table,
          { regionLabelledBy: "cap-1" },
          createElement(TableCaption, { id: "cap-1" }, "Bảng đối soát")
        )
      )
    )
    const namedWrapper = labelled.querySelector('[data-slot="table-container"]')!
    expect(namedWrapper.getAttribute("role")).toBe("region")
    expect(namedWrapper.getAttribute("aria-labelledby")).toBe("cap-1")
    expect(namedWrapper.getAttribute("tabindex")).toBe("0")

    const unnamed = parseHtml(renderToStaticMarkup(createElement(Table, null, createElement(TableBody, null))))
    const plainWrapper = unnamed.querySelector('[data-slot="table-container"]')!
    expect(plainWrapper.getAttribute("role")).toBeNull()
    expect(plainWrapper.getAttribute("tabindex")).toBeNull()
  })

  it("supports stickyHeader on Table and sticky on TableHeader", () => {
    const html = renderToStaticMarkup(
      createElement(
        Table,
        { stickyHeader: true },
        createElement(
          TableHeader,
          { sticky: true },
          createElement(TableRow, null, createElement(TableHead, null, "Cột"))
        )
      )
    )
    const doc = parseHtml(html)
    const table = doc.querySelector("table")!
    expect(table.getAttribute("data-sticky-header")).toBe("true")
    expect(table.className).toContain("border-separate")
    expect(table.className).toContain("[&_thead]:sticky")

    const thead = doc.querySelector("thead")!
    expect(thead.className).toContain("sticky")
    expect(thead.className).toContain("top-0")
    expect(thead.className).toContain("z-10")
    expect(thead.className).toContain("bg-surface")
  })

  it("supports print:overflow-visible, pure-CSS scroll-edge cues, and optional mobile scrollHint (DOS/Give#675)", () => {
    const html = renderToStaticMarkup(
      createElement(
        Table,
        { regionLabel: "Bảng đối soát", scrollHint: true },
        createElement(
          TableHeader,
          null,
          createElement(TableRow, null, createElement(TableHead, { numeric: true }, "Số tiền"))
        ),
        createElement(
          TableBody,
          null,
          createElement(TableRow, null, createElement(TableCell, { numeric: true }, "100.000 ₫"))
        )
      )
    )

    const doc = parseHtml(html)
    const wrapper = doc.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(wrapper.getAttribute("data-scroll-cue")).toBe("true")
    expect(wrapper.className).toContain("min-w-0")
    expect(wrapper.className).toContain("overflow-x-auto print:overflow-visible")
    expect(wrapper.className).toContain("print:[background-image:none]")

    const hint = doc.querySelector<HTMLElement>('[data-slot="table-scroll-hint"]')!
    expect(hint).not.toBeNull()
    expect(hint.getAttribute("aria-hidden")).toBe("true")
    expect(hint.className).toContain("md:hidden")
    expect(hint.className).toContain("print:hidden")
    expect(hint.className).toContain("sticky")
    expect(hint.textContent).toContain("Kéo ngang để xem đầy đủ")

    const table = doc.querySelector("table")!
    expect(table.parentElement).toBe(wrapper)

    const customHintHtml = renderToStaticMarkup(
      createElement(Table, { regionLabel: "Bảng", scrollHint: "Vuốt ngang xem cột" }, createElement(TableBody, null))
    )
    const customDoc = parseHtml(customHintHtml)
    expect(customDoc.querySelector('[data-slot="table-scroll-hint"]')?.textContent).toContain("Vuốt ngang xem cột")

    const noHintHtml = renderToStaticMarkup(
      createElement(Table, { regionLabel: "Bảng" }, createElement(TableBody, null))
    )
    const noHintDoc = parseHtml(noHintHtml)
    expect(noHintDoc.querySelector('[data-slot="table-scroll-hint"]')).toBeNull()
  })
})
