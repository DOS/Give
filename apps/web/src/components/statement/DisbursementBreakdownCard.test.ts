// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  computeStatementBreakdown,
  type StatementBreakdownMilestone,
  type StatementBreakdownRow,
} from "@/lib/statement-breakdown"

import { DisbursementBreakdownCard } from "./DisbursementBreakdownCard"

const SLUG = "xay-truong-ban-may"
const M1 = "11111111-1111-4111-8111-111111111111"
const M2 = "22222222-2222-4222-8222-222222222222"

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

const MILESTONES: StatementBreakdownMilestone[] = [
  { id: M1, title: "Giai đoạn 1: Xây móng", target_amount: 1_000_000, sort_order: 1 },
  { id: M2, title: "Giai đoạn 2: Lợp mái", target_amount: 500_000, sort_order: 2 },
]

const SAMPLE_ROWS: StatementBreakdownRow[] = [
  {
    id: "t1",
    direction: "out",
    asset: "VND",
    amount: 700_000,
    explained: true,
    category: "goods",
    is_refund: false,
    milestone_id: M1,
  },
  {
    id: "t2",
    direction: "out",
    asset: "VND",
    amount: 100_000,
    explained: true,
    category: "beneficiary",
    is_refund: false,
    milestone_id: null,
  },
  {
    id: "t3",
    direction: "out",
    asset: "VND",
    amount: 200_000,
    explained: false,
    category: null,
    is_refund: false,
    milestone_id: null,
  },
]

describe("DisbursementBreakdownCard (DOS/Give#393)", () => {
  it("renders flat semantic category & milestone bars with >=44px click-to-filter links, tabular figures, and accessible SVG", () => {
    const breakdown = computeStatementBreakdown(SAMPLE_ROWS, MILESTONES)
    const html = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, {
        slug: SLUG,
        breakdown,
        activeFilter: "out",
        activeCategory: "goods",
      })
    )
    const doc = parseDoc(html)
    const text = (doc.body.textContent ?? "").replace(/\u00a0/g, " ")

    // Uses h2 (never h3) to keep page heading hierarchy consistent with MoneyTotals
    expect(doc.querySelector("h2")?.textContent).toBe("Phân bổ giải ngân")
    expect(doc.querySelector("h3")).toBeNull()
    expect(text).toContain("1.000.000 ₫")
    expect(text).toContain("3 khoản chi")

    // Accessible overview SVG bar
    const svg = doc.querySelector('svg[role="img"]')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute("aria-label")).toContain("80% đã giải trình")
    expect(svg?.getAttribute("aria-label")).toContain("20% chưa giải trình")

    // Semantic responsive tables with column headers and row headers
    const tables = [...doc.querySelectorAll('table[data-slot="table"]')]
    expect(tables).toHaveLength(2)
    expect(doc.querySelectorAll('th[scope="col"]').length).toBeGreaterThanOrEqual(6)
    expect(doc.querySelectorAll('th[scope="row"]').length).toBeGreaterThanOrEqual(5)
    expect(doc.querySelectorAll('[data-slot="table-container"][role="region"][tabindex="0"]')).toHaveLength(2)

    // Category click-to-filter links (>= 44px via min-h-11) inside semantic rows
    const goodsRow = doc.querySelector('[data-breakdown-category="goods"]')
    expect(goodsRow?.getAttribute("data-state")).toBe("selected")
    expect(goodsRow?.textContent?.replace(/\u00a0/g, " ")).toContain("700.000 ₫")
    expect(goodsRow?.textContent).toContain("70%")
    const goodsLink = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&category=goods"]`)
    expect(goodsLink).not.toBeNull()
    expect(goodsLink?.className).toContain("min-h-11")
    expect(goodsLink?.getAttribute("aria-current")).toBe("true")
    expect(goodsLink?.textContent?.replace(/\u00a0/g, " ")).toContain("Mua hàng, vật phẩm")

    const beneficiaryLink = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&category=beneficiary"]`)
    expect(beneficiaryLink).not.toBeNull()
    expect(beneficiaryLink?.getAttribute("aria-current")).toBeNull()

    const unexplainedRow = doc.querySelector('[data-breakdown-category="unexplained"]')
    expect(unexplainedRow?.textContent?.replace(/\u00a0/g, " ")).toContain("200.000 ₫")
    expect(unexplainedRow?.textContent).toContain("20%")
    const unexplainedLink = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=unexplained"]`)
    expect(unexplainedLink).not.toBeNull()
    expect(unexplainedLink?.className).toContain("min-h-11")
    expect(unexplainedLink?.textContent?.replace(/\u00a0/g, " ")).toContain("Chưa giải trình")

    // Milestone click-to-filter links (including 0-disbursement M2) + unassigned non-link row
    const m1Link = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&milestone=${M1}"]`)
    expect(m1Link).not.toBeNull()
    expect(m1Link?.className).toContain("min-h-11")
    expect(m1Link?.textContent?.replace(/\u00a0/g, " ")).toContain("Giai đoạn 1: Xây móng")
    expect(m1Link?.textContent?.replace(/\u00a0/g, " ")).toContain("Mục tiêu 1.000.000 ₫ (70%)")

    const m2Link = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&milestone=${M2}"]`)
    expect(m2Link).not.toBeNull()
    expect(m2Link?.textContent).toContain("Chưa có khoản chi gắn mốc này")

    const unassigned = doc.querySelector('[data-breakdown-milestone="unassigned"]')
    expect(unassigned).not.toBeNull()
    expect(unassigned?.querySelector("a")).toBeNull()
    expect(unassigned?.textContent?.replace(/\u00a0/g, " ")).toContain("300.000 ₫")
    expect(unassigned?.textContent).toContain("gồm cả khoản chi chưa giải trình")

    // DESIGN.md: no accent color, no truncation notice when not truncated, print-exact bars
    expect(html).not.toContain("bg-accent")
    expect(html).toContain("tabular-nums")
    expect(html).toContain("[print-color-adjust:exact]")
    expect(doc.querySelector("[data-breakdown-truncated]")).toBeNull()
  })

  it("renders honest truncation warning banner when isTruncated is true", () => {
    const breakdown = computeStatementBreakdown(SAMPLE_ROWS, [], { isTruncated: true, maxRows: 5000 })
    const html = renderToStaticMarkup(createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown }))
    const doc = parseDoc(html)

    const banner = doc.querySelector("[data-breakdown-truncated]")
    expect(banner).not.toBeNull()
    expect(banner?.textContent).toContain("Biểu đồ chưa đầy đủ")
    expect(banner?.textContent).toContain("5.000")
    expect(banner?.textContent).toContain("chưa đại diện cho toàn bộ sao kê")
  })

  it("renders clean zero-disbursement empty state without bars or NaN", () => {
    const emptyNoMilestones = computeStatementBreakdown([], [])
    const html1 = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown: emptyNoMilestones })
    )
    expect(html1).toContain("Chưa có khoản chi nào được ghi nhận")
    expect(html1).not.toContain("NaN")
    expect(html1).not.toContain('role="img"')

    const emptyWithMilestones = computeStatementBreakdown([], MILESTONES)
    const html2 = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown: emptyWithMilestones })
    )
    expect(html2).toContain("Chiến dịch có 2 mốc mục tiêu")
    expect(html2).not.toContain("NaN")
  })

  it("formats tiny non-zero shares as <1% and highlights active milestone or unexplained filters", () => {
    const rows: StatementBreakdownRow[] = [
      {
        id: "t1",
        direction: "out",
        asset: "VND",
        amount: 999_000,
        explained: true,
        category: "goods",
        milestone_id: M1,
      },
      { id: "t2", direction: "out", asset: "VND", amount: 1_000, explained: false, category: null, milestone_id: null },
    ]
    const breakdown = computeStatementBreakdown(rows, MILESTONES)
    const html = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, {
        slug: SLUG,
        breakdown,
        activeFilter: "unexplained",
      })
    )
    const doc = parseDoc(html)

    const goodsRow = doc.querySelector('[data-breakdown-category="goods"]')
    expect(goodsRow?.textContent).toContain("99%")
    expect(goodsRow?.textContent).not.toContain("100%")

    const unexplainedRow = doc.querySelector('[data-breakdown-category="unexplained"]')
    expect(unexplainedRow?.textContent).toContain("<1%")
    const unexplainedLink = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=unexplained"]`)
    expect(unexplainedLink?.getAttribute("aria-current")).toBe("true")
  })

  it("highlights active milestone link with aria-current=true", () => {
    const breakdown = computeStatementBreakdown(SAMPLE_ROWS, MILESTONES)
    const html = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, {
        slug: SLUG,
        breakdown,
        activeFilter: "out",
        activeMilestone: M1,
      })
    )
    const doc = parseDoc(html)
    const m1Link = doc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&milestone=${M1}"]`)
    expect(m1Link?.getAttribute("aria-current")).toBe("true")
  })

  it("renders non-link rows for uncategorized / returned bank fee items and shows non-VND exclusion note", () => {
    const rows: StatementBreakdownRow[] = [
      { id: "t1", direction: "out", asset: "VND", amount: 200_000, explained: true, category: null },
      {
        id: "t2",
        direction: "out",
        asset: "VND",
        amount: 300_000,
        explained: true,
        category: "goods",
        returned_by: "in-1",
        return_bank_fee: 11_000,
      },
      { id: "t3", direction: "out", asset: "USD", amount: 100, explained: true, category: "goods" },
    ]
    const breakdown = computeStatementBreakdown(rows)
    const html = renderToStaticMarkup(createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown }))
    const doc = parseDoc(html)

    const uncat = doc.querySelector('[data-breakdown-category="uncategorized"]')
    expect(uncat?.querySelector("a")).toBeNull()
    expect(uncat?.textContent).toContain("Chưa phân loại")

    const fee = doc.querySelector('[data-breakdown-category="returned_bank_fee"]')
    expect(fee?.querySelector("a")).toBeNull()
    expect(fee?.textContent?.replace(/\u00a0/g, " ")).toContain("11.000 ₫")

    expect(doc.body.textContent).toContain("Chỉ tổng hợp khoản chi bằng VND (1 giao dịch tiền ra dùng đơn vị tiền khác")
  })

  it("highlights active category and milestone on default filter='all' but not on filter='in', and formats sub-1% milestone target as (<1%)", () => {
    const rows: StatementBreakdownRow[] = [
      {
        id: "t1",
        direction: "out",
        asset: "VND",
        amount: 500_000,
        explained: true,
        category: "goods",
        milestone_id: M1,
      },
    ]
    const breakdown = computeStatementBreakdown(rows, [
      { id: M1, title: "Giai đoạn 1: Xây móng", target_amount: 100_000_000, sort_order: 1 },
    ])

    const allHtml = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, {
        slug: SLUG,
        breakdown,
        activeFilter: "all",
        activeCategory: "goods",
        activeMilestone: M1,
      })
    )
    const allDoc = parseDoc(allHtml)
    expect(
      allDoc
        .querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&category=goods"]`)
        ?.getAttribute("aria-current")
    ).toBe("true")
    const m1Link = allDoc.querySelector(`a[href="/campaigns/${SLUG}/statement?filter=out&milestone=${M1}"]`)
    expect(m1Link?.getAttribute("aria-current")).toBe("true")
    expect(m1Link?.textContent?.replace(/\u00a0/g, " ")).toContain("Mục tiêu 100.000.000 ₫ (<1%)")

    const inHtml = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, {
        slug: SLUG,
        breakdown,
        activeFilter: "in",
        activeCategory: "goods",
        activeMilestone: M1,
      })
    )
    const inDoc = parseDoc(inHtml)
    expect(inDoc.querySelector('[aria-current="true"]')).toBeNull()
  })

  it("uses honest empty-state subtitles when totalDisbursedVnd is 0 alongside truncation or non-VND rows", () => {
    const truncatedZero = computeStatementBreakdown(
      [
        {
          id: "t-ref",
          direction: "out",
          asset: "VND",
          amount: 100_000,
          explained: true,
          is_refund: true,
          category: "refund",
        },
      ],
      [],
      { isTruncated: true, maxRows: 5000 }
    )
    const html1 = renderToStaticMarkup(
      createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown: truncatedZero })
    )
    expect(html1).toContain("Không có khoản chi VND nào trong 1 khoản tiền ra gần nhất.")

    const nonVndOnly = computeStatementBreakdown([
      { id: "t-usd", direction: "out", asset: "USD", amount: 50, explained: true, category: "goods" },
    ])
    const html2 = renderToStaticMarkup(createElement(DisbursementBreakdownCard, { slug: SLUG, breakdown: nonVndOnly }))
    expect(html2).toContain("Chưa có khoản chi bằng VND nào được ghi nhận trên sao kê của chiến dịch.")
  })
})
