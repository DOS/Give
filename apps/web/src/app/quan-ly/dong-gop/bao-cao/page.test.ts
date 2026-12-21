// @vitest-environment happy-dom
/**
 * Accessibility, print-safety, and responsive table checks for
 * `/quan-ly/dong-gop/bao-cao` (DOS/Give#675).
 */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const VIEWER = "11111111-1111-4111-8111-111111111111"

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({
    user: { id: VIEWER, email: "donor@example.com", name: "Nguyễn Văn A" },
    accessToken: "token",
  })),
}))
vi.mock("@/lib/auth/origin", () => ({ siteOrigin: vi.fn(() => "https://give.vn") }))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})) }))
vi.mock("@/lib/annual-giving-report", async (original) => ({
  ...(await original<typeof import("@/lib/annual-giving-report")>()),
  fetchAnnualReportRows: vi.fn(async () => ({
    rows: [
      {
        id: "eeeeeeee-0000-4000-8000-000000000001",
        kind: "donation",
        campaign_id: "ffffffff-0000-4000-8000-000000000001",
        reference_code: "GV900001",
        intended_amount: 500000,
        received_amount: 500000,
        status: "received",
        created_at: "2026-06-15T03:00:00.000Z",
        campaign: { slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "live" },
      },
    ],
    scannedRows: 1,
    isTruncated: false,
    maxRows: 5000,
  })),
}))

const { default: AnnualGivingReportPage } = await import("./page")

describe("AnnualGivingReportPage responsive printable tables (DOS/Give#675)", () => {
  it("renders both campaign summary and appendix tables as accessible print-safe Table regions", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const containers = [...doc.querySelectorAll<HTMLElement>('[data-slot="table-container"]')]
    expect(containers).toHaveLength(2)

    const labels = containers.map((el) => el.getAttribute("aria-label"))
    expect(labels).toEqual([
      "Bảng tổng hợp ủng hộ đã xác nhận theo chiến dịch và dự án",
      "Phụ lục chi tiết các lượt ủng hộ đã xác nhận",
    ])

    for (const container of containers) {
      expect(container.getAttribute("role")).toBe("region")
      expect(container.getAttribute("tabindex")).toBe("0")
      expect(container.className).toContain("overflow-x-auto")
      expect(container.className).toContain("print:overflow-visible")
      expect(container.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()
    }

    const campaignSummaryCells = [...containers[0]!.querySelectorAll('tbody tr:first-child td[data-slot="table-cell"]')]
    expect(campaignSummaryCells[2]!.className).toContain("text-right")
    expect(campaignSummaryCells[2]!.className).toContain("tabular-nums")
    expect(campaignSummaryCells[3]!.className).toContain("text-right")
    expect(campaignSummaryCells[3]!.className).toContain("tabular-nums")
    expect(campaignSummaryCells[4]!.className).toContain("text-right")
    expect(campaignSummaryCells[4]!.className).toContain("tabular-nums")

    const appendixAmountCell = containers[1]!.querySelectorAll('tbody tr:first-child td[data-slot="table-cell"]')[5]!
    expect(appendixAmountCell.className).toContain("text-right")
    expect(appendixAmountCell.className).toContain("tabular-nums")
  })

  it("renders 1-tap year switcher links (min-h-11, print:hidden) instead of a select+submit form while preserving A4 print CSS and legal disclaimer (DOS/Give#1098)", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    // 2-step <select> + "Xem năm" submit form is gone.
    expect(doc.querySelector("select#annual-report-year")).toBeNull()
    expect(html).not.toContain("Xem năm")

    // 1-tap year switcher links with min-h-11 and print:hidden.
    const switcher = doc.querySelector<HTMLElement>("[data-annual-report-year-switcher]")
    expect(switcher).not.toBeNull()
    expect(switcher!.className).toContain("print:hidden")

    const links = [...switcher!.querySelectorAll("a")]
    expect(links.length).toBeGreaterThanOrEqual(2)
    for (const link of links) {
      expect(link.className).toContain("min-h-11")
      expect(link.getAttribute("href")).toMatch(/^\/quan-ly\/dong-gop\/bao-cao\?year=\d{4}$/)
    }
    const activeLink = links.find((a) => a.getAttribute("aria-current") === "page")
    expect(activeLink?.textContent).toContain("2026")

    // A4 print CSS and NON_TAX_INVOICE_DISCLAIMER preserved.
    expect(html).toContain("size: A4 portrait")
    expect(doc.querySelector("[data-annual-report-non-tax-disclaimer]")?.textContent).toContain(
      "không phải hóa đơn tài chính"
    )
  })
})
