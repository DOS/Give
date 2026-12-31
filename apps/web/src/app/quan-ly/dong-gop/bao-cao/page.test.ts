// @vitest-environment happy-dom
/**
 * Accessibility, print-safety, and responsive table checks for
 * `/quan-ly/dong-gop/bao-cao` (DOS/Give#675).
 */
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const VIEWER = "11111111-1111-4111-8111-111111111111"

const defaultRows = [
  {
    id: "eeeeeeee-0000-4000-8000-000000000001",
    kind: "donation" as const,
    campaign_id: "ffffffff-0000-4000-8000-000000000001",
    reference_code: "GV923456",
    intended_amount: 500000,
    received_amount: 500000,
    status: "received",
    created_at: "2026-06-15T03:00:00.000Z",
    campaign: { slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "live" as const },
  },
  {
    id: "eeeeeeee-0000-4000-8000-000000000002",
    kind: "pledge" as const,
    campaign_id: "ffffffff-0000-4000-8000-000000000002",
    reference_code: "GV923457",
    intended_amount: 300000,
    received_amount: 300000,
    status: "paid",
    created_at: "2026-07-15T03:00:00.000Z",
    campaign: { slug: "phim-tai-lieu", title: "Phim tài liệu", status: "succeeded" as const },
  },
  {
    id: "eeeeeeee-0000-4000-8000-000000000003",
    kind: "donation" as const,
    campaign_id: "ffffffff-0000-4000-8000-000000000003",
    reference_code: "GV923458",
    intended_amount: 200000,
    received_amount: 200000,
    status: "received",
    created_at: "2026-08-15T03:00:00.000Z",
    campaign: { slug: "tam-dung", title: "Chiến dịch tạm dừng", status: "suspended" as const },
  },
]

const fetchAnnualReportRowsMock = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({
    user: { id: VIEWER, email: "donor@example.com", name: "Nguyễn Văn A" },
    accessToken: "token",
  })),
}))
vi.mock("@/lib/auth/origin", async (original) => ({
  ...(await original<typeof import("@/lib/auth/origin")>()),
  siteOrigin: vi.fn(() => "https://give.vn"),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})) }))
vi.mock("@/lib/annual-giving-report", async (original) => ({
  ...(await original<typeof import("@/lib/annual-giving-report")>()),
  fetchAnnualReportRows: fetchAnnualReportRowsMock,
}))

const { default: AnnualGivingReportPage } = await import("./page")

beforeEach(() => {
  fetchAnnualReportRowsMock.mockReset()
  fetchAnnualReportRowsMock.mockResolvedValue({
    rows: defaultRows,
    scannedRows: defaultRows.length,
    isTruncated: false,
    maxRows: 5000,
  })
})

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

  it("renders plain Vietnamese with zero raw SQL identifiers and provides screen-only 1-tap receipt & ?q= statement deep-links (DOS/Give#1226)", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    // Zero raw SQL column/table identifiers anywhere in rendered HTML.
    expect(html).not.toContain("received_amount")
    expect(html).not.toContain("pledge_balances")

    // Section 1 moves supplemental methodology detail into a print:hidden InfoTip.
    const summarySection = doc.querySelector<HTMLElement>('section[aria-labelledby="annual-report-summary-heading"]')
    expect(summarySection).not.toBeNull()
    const infoTip = summarySection!.querySelector<HTMLElement>('[data-slot="infotip"]')
    expect(infoTip).not.toBeNull()
    expect(infoTip!.className).toContain("print:hidden")

    // Section 3 appendix rows render screen-only (print:hidden, min-h-11) receipt & ?q= statement links,
    // while keeping the <RefCode> cell uncluttered for A4 print.
    const appendixSection = doc.querySelector<HTMLElement>("[data-annual-report-appendix]")
    expect(appendixSection).not.toBeNull()

    const appendixRows = [...appendixSection!.querySelectorAll("tbody tr")]
    // 3 data rows + 1 total row
    expect(appendixRows).toHaveLength(4)

    // Row 1: public donation -> /donations/GV923456 + /chien-dich/lop-hoc-vung-cao/sao-ke?q=GV923456 + print:hidden CopyButton
    const row1Cells = [...appendixRows[0]!.querySelectorAll('td[data-slot="table-cell"]')]
    expect(row1Cells[2]!.textContent?.trim()).toContain("GV923456")
    expect(row1Cells[2]!.querySelector("a")).toBeNull()
    const row1Copy = row1Cells[2]!.querySelector<HTMLButtonElement>("button")
    expect(row1Copy).not.toBeNull()
    expect(row1Copy!.className).toContain("print:hidden")
    expect(row1Copy!.className).toContain("min-h-11")
    expect(row1Copy!.textContent).toContain("GV923456")
    expect(row1Cells[6]!.className).toContain("print:hidden")
    const row1Receipt = row1Cells[6]!.querySelector<HTMLAnchorElement>('a[href="/donations/GV923456"]')
    const row1Verify = row1Cells[6]!.querySelector<HTMLAnchorElement>(
      'a[href="/chien-dich/lop-hoc-vung-cao/sao-ke?q=GV923456"]'
    )
    expect(row1Receipt?.textContent).toBe("Biên nhận")
    expect(row1Receipt?.className).toContain("min-h-11")
    expect(row1Verify?.textContent).toBe("Đối chiếu")
    expect(row1Verify?.className).toContain("min-h-11")

    // Row 2: public pledge -> /quan-ly/ung-ho/GV923457 + /chien-dich/phim-tai-lieu/sao-ke?q=GV923457 + print:hidden CopyButton
    const row2Cells = [...appendixRows[1]!.querySelectorAll('td[data-slot="table-cell"]')]
    expect(row2Cells[2]!.textContent?.trim()).toContain("GV923457")
    const row2Copy = row2Cells[2]!.querySelector<HTMLButtonElement>("button")
    expect(row2Copy).not.toBeNull()
    expect(row2Copy!.className).toContain("print:hidden")
    expect(row2Copy!.textContent).toContain("GV923457")
    expect(row2Cells[6]!.className).toContain("print:hidden")
    const row2Receipt = row2Cells[6]!.querySelector<HTMLAnchorElement>('a[href="/quan-ly/ung-ho/GV923457"]')
    const row2Verify = row2Cells[6]!.querySelector<HTMLAnchorElement>(
      'a[href="/chien-dich/phim-tai-lieu/sao-ke?q=GV923457"]'
    )
    expect(row2Receipt?.textContent).toBe("Biên nhận")
    expect(row2Receipt?.className).toContain("min-h-11")
    expect(row2Verify?.textContent).toBe("Đối chiếu")
    expect(row2Verify?.className).toContain("min-h-11")

    // Row 3: non-public (suspended) donation -> receipt link kept, ?q= statement deep-link omitted (fail-closed), print:hidden CopyButton kept
    const row3Cells = [...appendixRows[2]!.querySelectorAll('td[data-slot="table-cell"]')]
    expect(row3Cells[2]!.textContent?.trim()).toContain("GV923458")
    const row3Copy = row3Cells[2]!.querySelector<HTMLButtonElement>("button")
    expect(row3Copy).not.toBeNull()
    expect(row3Copy!.className).toContain("print:hidden")
    expect(row3Copy!.textContent).toContain("GV923458")
    expect(row3Cells[6]!.className).toContain("print:hidden")
    expect(row3Cells[6]!.querySelector('a[href="/donations/GV923458"]')?.textContent).toBe("Biên nhận")
    expect(row3Cells[6]!.querySelector('a[href*="/sao-ke"]')).toBeNull()
  })

  it("renders dual SSR VerificationQrCard pointing strictly to public URLs when year has contributions (DOS/Give#1251)", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const qrCard = doc.querySelector<HTMLElement>("[data-verification-qr-card]")
    expect(qrCard).not.toBeNull()
    expect(qrCard!.className).toContain("print:break-inside-avoid")

    const statementSvg = qrCard!.querySelector('[data-verification-qr="statement"] svg')
    const checkerSvg = qrCard!.querySelector('[data-verification-qr="report"] svg')
    expect(statementSvg).not.toBeNull()
    expect(checkerSvg).not.toBeNull()
    expect(statementSvg!.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(statementSvg!.querySelector('path[fill="#111318"]')).not.toBeNull()
    expect(checkerSvg!.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(checkerSvg!.querySelector('path[fill="#111318"]')).not.toBeNull()

    const statementUrl = qrCard!.querySelector('[data-verification-qr-url="statement"]')?.textContent?.trim()
    const checkerUrl = qrCard!.querySelector('[data-verification-qr-url="report"]')?.textContent?.trim()
    expect(statementUrl).toBe("https://give.vn/chien-dich/lop-hoc-vung-cao/sao-ke")
    expect(checkerUrl).toBe("https://give.vn/kiem-tra-sao-ke")
    expect(statementUrl).not.toContain("/quan-ly/")
    expect(statementUrl).not.toContain("?q=")
    expect(checkerUrl).not.toContain("/quan-ly/")
    expect(checkerUrl).not.toContain("?q=")

    expect(qrCard!.querySelector("[data-verification-qr-non-payment]")?.textContent).toContain(
      "không phải mã QR chuyển tiền"
    )
  })

  it("falls back primary QR to public /minh-bach when no confirmed campaign is public (DOS/Give#1251)", async () => {
    fetchAnnualReportRowsMock.mockResolvedValueOnce({
      rows: [defaultRows[2]!],
      scannedRows: 1,
      isTruncated: false,
      maxRows: 5000,
    })

    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const qrCard = doc.querySelector<HTMLElement>("[data-verification-qr-card]")
    expect(qrCard).not.toBeNull()
    const statementUrl = qrCard!.querySelector('[data-verification-qr-url="statement"]')?.textContent?.trim()
    const checkerUrl = qrCard!.querySelector('[data-verification-qr-url="report"]')?.textContent?.trim()
    expect(statementUrl).toBe("https://give.vn/minh-bach")
    expect(checkerUrl).toBe("https://give.vn/kiem-tra-sao-ke")
    expect(statementUrl).not.toContain("tam-dung")
    expect(statementUrl).not.toContain("/quan-ly/")
  })

  it("omits VerificationQrCard when the selected year has zero confirmed contributions (DOS/Give#1251)", async () => {
    fetchAnnualReportRowsMock.mockResolvedValueOnce({
      rows: [],
      scannedRows: 0,
      isTruncated: false,
      maxRows: 5000,
    })

    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    expect(doc.querySelector("[data-verification-qr-card]")).toBeNull()
    expect(doc.querySelector("[data-verification-qr]")).toBeNull()
    expect(doc.querySelector("[data-export-annual-giving-card]")).toBeNull()
  })

  it("renders the print:hidden 1-tap Thẻ hành trình sẻ chia button when year has confirmed contributions (DOS/Give#1649)", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const exportBtn = doc.querySelector<HTMLButtonElement>("[data-export-annual-giving-card]")
    expect(exportBtn).not.toBeNull()
    expect(exportBtn!.className).toContain("min-h-11")
    expect(exportBtn!.className).toContain("print:hidden")
    expect(exportBtn!.textContent).toContain("Thẻ hành trình năm 2026")
  })

  it("wraps header summary and campaign type badges inside min-w-0 containers (DOS/Give#1359)", async () => {
    const html = renderToStaticMarkup(await AnnualGivingReportPage({ searchParams: Promise.resolve({ year: "2026" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    for (const label of ["Hồ sơ năm 2026", "Chỉ gồm khoản đã xác nhận"]) {
      const badge = [...doc.querySelectorAll("header span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped header badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    const typeBadges = [...doc.querySelectorAll("[data-annual-report-campaigns] tbody span.rounded.font-semibold")]
    expect(typeBadges.length).toBeGreaterThan(0)
    for (const badge of typeBadges) {
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    }
  })
})
