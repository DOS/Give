// @vitest-environment happy-dom
/**
 * Accessibility and responsive table checks for `/quan-ly/sao-ke/[batchId]`
 * (DOS/Give#675).
 */
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const VIEWER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_ID = "bbbbbbbb-0000-4000-8000-000000000001"
const BATCH_ID = "cccccccc-0000-4000-8000-000000000001"

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  })
)
const isStaffMock = vi.hoisted(() => vi.fn(async () => false))
const getAccountMock = vi.hoisted(() =>
  vi.fn(async () => ({
    id: ACCOUNT_ID,
    owner_user_id: VIEWER,
    bank_bin: "970407",
    account_number: "19000000000001",
    account_name: "NGUYEN VAN A",
    verification_status: "verified",
  }))
)
const getBatchMock = vi.hoisted(() =>
  vi.fn(async () => ({
    id: BATCH_ID,
    receiving_account_id: ACCOUNT_ID,
    batch_no: 4,
    parser: "tcb-business",
    period_from: "2026-11-01",
    period_to: "2026-11-30",
    row_count: 1,
    staged_at: "2026-12-01T08:00:00.000Z",
    imported_at: "2026-12-01T08:01:00.000Z",
  }))
)
const loadBatchKpiSummaryMock = vi.hoisted(() =>
  vi.fn(async () => ({
    totalRows: 1,
    inCount: 1,
    inAmountVnd: 500000,
    outCount: 0,
    outAmountVnd: 0,
    netAmountVnd: 500000,
    importedCount: 1,
    importedInVnd: 500000,
    importedOutVnd: 0,
    ambiguousCount: 0,
    ambiguousAmountVnd: 0,
    duplicateCount: 0,
    notATransactionCount: 0,
    readyCount: 0,
    statusCounts: { imported: 1, ambiguous: 0, duplicate: 0, not_a_transaction: 0, ready: 0 },
    isTruncated: false,
  }))
)

const listBatchRowsPageMock = vi.hoisted(() =>
  vi.fn(async () => ({
    rows: [
      {
        id: "dddddddd-0000-4000-8000-000000000001",
        row_no: 1,
        booked_at: "2026-11-15T09:30:00.000Z",
        booked_date_only: false,
        direction: "in",
        amount: 500000,
        asset: "VND",
        description: "GV123456 ung ho" as string | null,
        counterparty_name: "TRAN THI B" as string | null,
        provider_tx_id: "FT2631900001" as string | null,
        balance_after: 12500000,
        status: "imported",
        ambiguous_reason: null as string | null,
        resolution: null as string | null,
        resolution_note: null as string | null,
        resolved_at: null as string | null,
      },
    ],
    total: 1,
    page: 1,
    pageSize: 50,
    totalPages: 1,
    isOutOfRange: false,
  }))
)

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: vi.fn(),
  usePathname: () => `/quan-ly/sao-ke/${BATCH_ID}`,
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: VIEWER, email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})) }))
vi.mock("@/lib/campaigns", async (original) => ({
  ...(await original<typeof import("@/lib/campaigns")>()),
  isStaff: isStaffMock,
}))
vi.mock("@/lib/receiving-accounts", async (original) => ({
  ...(await original<typeof import("@/lib/receiving-accounts")>()),
  getAccount: getAccountMock,
}))
vi.mock("@/lib/statement-import", async (original) => ({
  ...(await original<typeof import("@/lib/statement-import")>()),
  getBatch: getBatchMock,
}))
vi.mock("@/lib/statement-batches-workbench", async (original) => ({
  ...(await original<typeof import("@/lib/statement-batches-workbench")>()),
  loadBatchKpiSummary: loadBatchKpiSummaryMock,
  listBatchRowsPage: listBatchRowsPageMock,
}))

const { default: BatchPage } = await import("./page")

beforeEach(() => {
  notFoundMock.mockClear()
  isStaffMock.mockReset().mockResolvedValue(false)
  getAccountMock.mockReset().mockResolvedValue({
    id: ACCOUNT_ID,
    owner_user_id: VIEWER,
    bank_bin: "970407",
    account_number: "19000000000001",
    account_name: "NGUYEN VAN A",
    verification_status: "verified",
  })
  getBatchMock.mockReset().mockResolvedValue({
    id: BATCH_ID,
    receiving_account_id: ACCOUNT_ID,
    batch_no: 4,
    parser: "tcb-business",
    period_from: "2026-11-01",
    period_to: "2026-11-30",
    row_count: 1,
    staged_at: "2026-12-01T08:00:00.000Z",
    imported_at: "2026-12-01T08:01:00.000Z",
  })
  loadBatchKpiSummaryMock.mockReset().mockResolvedValue({
    totalRows: 1,
    inCount: 1,
    inAmountVnd: 500000,
    outCount: 0,
    outAmountVnd: 0,
    netAmountVnd: 500000,
    importedCount: 1,
    importedInVnd: 500000,
    importedOutVnd: 0,
    ambiguousCount: 0,
    ambiguousAmountVnd: 0,
    duplicateCount: 0,
    notATransactionCount: 0,
    readyCount: 0,
    statusCounts: { imported: 1, ambiguous: 0, duplicate: 0, not_a_transaction: 0, ready: 0 },
    isTruncated: false,
  })
  listBatchRowsPageMock.mockReset().mockResolvedValue({
    rows: [
      {
        id: "dddddddd-0000-4000-8000-000000000001",
        row_no: 1,
        booked_at: "2026-11-15T09:30:00.000Z",
        booked_date_only: false,
        direction: "in",
        amount: 500000,
        asset: "VND",
        description: "GV123456 ung ho",
        counterparty_name: "TRAN THI B",
        provider_tx_id: "FT2631900001",
        balance_after: 12500000,
        status: "imported",
        ambiguous_reason: null,
        resolution: null,
        resolution_note: null,
        resolved_at: null,
      },
    ],
    total: 1,
    page: 1,
    pageSize: 50,
    totalPages: 1,
    isOutOfRange: false,
  })
})

describe("Statement BatchPage responsive rows table (DOS/Give#675)", () => {
  it("renders batch transaction rows inside an accessible Table region with tabular-nums amount & balance", async () => {
    const html = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const container = doc.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(container).not.toBeNull()
    expect(container.getAttribute("role")).toBe("region")
    expect(container.getAttribute("tabindex")).toBe("0")
    expect(container.getAttribute("aria-label")).toBe("Bảng chi tiết các dòng giao dịch sao kê")
    expect(container.className).toContain("overflow-x-auto")
    expect(container.className).toContain("print:overflow-visible")
    expect(container.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()

    const headers = [...container.querySelectorAll('thead th[data-slot="table-head"]')]
    expect(headers[2]!.className).toContain("text-right")
    expect(headers[2]!.className).toContain("tabular-nums")
    expect(headers[4]!.className).toContain("text-right")
    expect(headers[4]!.className).toContain("tabular-nums")

    const cells = [...container.querySelectorAll('tbody td[data-slot="table-cell"]')]
    expect(cells[2]!.className).toContain("text-right")
    expect(cells[2]!.className).toContain("tabular-nums")
    expect(cells[4]!.className).toContain("text-right")
    expect(cells[4]!.className).toContain("tabular-nums")
  })
})

describe("Statement BatchPage UX Wave 7D plain-Vietnamese outcome card & humanized parser (DOS/Give#1098)", () => {
  it("renders plain-Vietnamese 'Đã vào sổ cái' outcome card, humanizes batch.parser into InfoTip, and uses gap-x-2 gap-y-4 on wrapped filter chips", async () => {
    const html = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const outcome = doc.querySelector<HTMLElement>('[data-batch-outcome-card="imported"]')
    expect(outcome).not.toBeNull()
    expect(outcome!.textContent).toContain("Đã vào sổ cái")
    expect(outcome!.textContent).toContain("Bước tiếp theo")

    // Humanized parser label inline; raw parser ID tucked inside InfoTip popover.
    expect(html).toContain("Techcombank")
    const infotipPopover = doc.querySelector<HTMLElement>('[data-slot="infotip-popover"]')
    expect(infotipPopover).not.toBeNull()
    expect(infotipPopover!.textContent).toContain("tcb-business")

    // Wrapped TagLink filter groups keep non-overlapping 44px touch spacing on mobile.
    const statusFilterGroup = doc.querySelector<HTMLElement>('[aria-label="Lọc nhanh theo trạng thái dòng"]')
    expect(statusFilterGroup?.className).toContain("gap-x-2")
    expect(statusFilterGroup?.className).toContain("gap-y-4")

    // CSV audit export link preserved.
    expect(html).toContain("Tải CSV kiểm toán")
    expect(html).toContain(`/quan-ly/sao-ke/${BATCH_ID}/export`)
  })

  it("renders 'Chờ đội ngũ Give đối chiếu' outcome card and shows /admin/statements only to finance staff", async () => {
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 3,
      inCount: 3,
      inAmountVnd: 1500000,
      outCount: 0,
      outAmountVnd: 0,
      netAmountVnd: 1500000,
      importedCount: 2,
      importedInVnd: 1000000,
      importedOutVnd: 0,
      ambiguousCount: 1,
      ambiguousAmountVnd: 500000,
      duplicateCount: 0,
      notATransactionCount: 0,
      readyCount: 0,
      statusCounts: { imported: 2, ambiguous: 1, duplicate: 0, not_a_transaction: 0, ready: 0 },
      isTruncated: false,
    })

    const ownerHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    expect(ownerHtml).toContain('data-batch-outcome-card="waiting"')
    expect(ownerHtml).toContain("Chờ đội ngũ Give đối chiếu")
    expect(ownerHtml).not.toContain("/admin/statements")

    isStaffMock.mockResolvedValue(true)
    const staffHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    expect(staffHtml).toContain('data-batch-outcome-card="waiting"')
    expect(staffHtml).toContain("/admin/statements")
  })

  it("shows honest truncated copy with + counts and drops 'đầy đủ' claim when kpis.isTruncated is true (DOS/Give#1105)", async () => {
    // Case 1: truncated batch with imported rows (no ambiguous/ready in first 5,000 rows)
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 5000,
      inCount: 4200,
      inAmountVnd: 210_000_000,
      outCount: 800,
      outAmountVnd: 80_000_000,
      netAmountVnd: 130_000_000,
      importedCount: 4950,
      importedInVnd: 205_000_000,
      importedOutVnd: 80_000_000,
      ambiguousCount: 0,
      ambiguousAmountVnd: 0,
      duplicateCount: 30,
      notATransactionCount: 20,
      readyCount: 0,
      statusCounts: { imported: 4950, ambiguous: 0, duplicate: 30, not_a_transaction: 20, ready: 0 },
      isTruncated: true,
    })

    const importedHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const importedDoc = new DOMParser().parseFromString(importedHtml, "text/html")
    const importedCard = importedDoc.querySelector<HTMLElement>('[data-batch-outcome-card="truncated"]')
    expect(importedCard).not.toBeNull()
    expect(importedCard!.textContent).toContain("Đã kiểm tra 5.000+ dòng đầu")
    expect(importedCard!.textContent).toContain("4.950+")
    expect(importedCard!.textContent).toContain("30+ dòng trùng")
    expect(importedCard!.textContent).toContain("20+ dòng bỏ qua")
    expect(importedCard!.textContent).not.toContain("đầy đủ")
    // Truncated batches keep zero-count status chips (e.g. ambiguous) visible so rows past 5,000 remain filterable.
    expect(importedDoc.querySelector(`a[href="/quan-ly/sao-ke/${BATCH_ID}?status=ambiguous"]`)).not.toBeNull()
    expect(importedDoc.querySelector('[data-kpi="batch-ambiguous"]')?.textContent).toContain(
      "Chưa thấy dòng chờ duyệt trong phần đầu file"
    )

    // Case 2: truncated batch with zero new imports in first 5,000 rows — must not claim "đầy đủ"
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 5000,
      inCount: 5000,
      inAmountVnd: 250_000_000,
      outCount: 0,
      outAmountVnd: 0,
      netAmountVnd: 250_000_000,
      importedCount: 0,
      importedInVnd: 0,
      importedOutVnd: 0,
      ambiguousCount: 0,
      ambiguousAmountVnd: 0,
      duplicateCount: 5000,
      notATransactionCount: 0,
      readyCount: 0,
      statusCounts: { imported: 0, ambiguous: 0, duplicate: 5000, not_a_transaction: 0, ready: 0 },
      isTruncated: true,
    })

    const noNewHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const noNewDoc = new DOMParser().parseFromString(noNewHtml, "text/html")
    const noNewCard = noNewDoc.querySelector<HTMLElement>('[data-batch-outcome-card="truncated"]')
    expect(noNewCard).not.toBeNull()
    expect(noNewCard!.textContent).toContain("Đã kiểm tra 5.000+ dòng đầu")
    expect(noNewCard!.textContent).not.toContain("đầy đủ")
    expect(noNewCard!.textContent).not.toContain("Tất cả 5.000 dòng")

    // Case 3: truncated batch with ambiguous rows — keeps warning tone and adds + to counts
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 5000,
      inCount: 5000,
      inAmountVnd: 250_000_000,
      outCount: 0,
      outAmountVnd: 0,
      netAmountVnd: 250_000_000,
      importedCount: 4990,
      importedInVnd: 245_000_000,
      importedOutVnd: 0,
      ambiguousCount: 10,
      ambiguousAmountVnd: 5_000_000,
      duplicateCount: 0,
      notATransactionCount: 0,
      readyCount: 0,
      statusCounts: { imported: 4990, ambiguous: 10, duplicate: 0, not_a_transaction: 0, ready: 0 },
      isTruncated: true,
    })

    const waitingHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const waitingDoc = new DOMParser().parseFromString(waitingHtml, "text/html")
    const waitingCard = waitingDoc.querySelector<HTMLElement>('[data-batch-outcome-card="waiting"]')
    expect(waitingCard).not.toBeNull()
    expect(waitingCard!.textContent).toContain("Đã kiểm tra 5.000+ dòng đầu")
    expect(waitingCard!.textContent).toContain("4.990+")
    expect(waitingCard!.textContent).toContain("10+")
    expect(waitingCard!.textContent).not.toContain("đầy đủ")
  })

  it("enforces owner/staff RBAC fail-closed with notFound() for non-owners who are not finance staff", async () => {
    getAccountMock.mockResolvedValue({
      id: ACCOUNT_ID,
      owner_user_id: OTHER_USER,
      bank_bin: "970407",
      account_number: "19000000000001",
      account_name: "OTHER USER",
      verification_status: "verified",
    })
    isStaffMock.mockResolvedValue(false)

    await expect(BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) })).rejects.toThrow("NEXT_NOT_FOUND")
    expect(notFoundMock).toHaveBeenCalledTimes(1)
  })
})

describe("Statement BatchPage 1-tap CopyButton on provider_tx_id (DOS/Give#1264)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  it("renders 1-tap CopyButton beside MachineId for non-empty provider_tx_id (including ambiguous rows) and omits it when null or blank", async () => {
    listBatchRowsPageMock.mockResolvedValue({
      rows: [
        {
          id: "dddddddd-0000-4000-8000-000000000001",
          row_no: 1,
          booked_at: "2026-11-15T09:30:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 500000,
          asset: "VND",
          description: "GV123456 ung ho",
          counterparty_name: "TRAN THI B",
          provider_tx_id: "FT2631900001",
          balance_after: 12500000,
          status: "imported",
          ambiguous_reason: null,
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
        {
          id: "dddddddd-0000-4000-8000-000000000002",
          row_no: 2,
          booked_at: "2026-11-15T10:00:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 300000,
          asset: "VND",
          description: "CHUYEN KHOAN",
          counterparty_name: "LE VAN C",
          provider_tx_id: "  FT2631900002  ",
          balance_after: 12800000,
          status: "ambiguous",
          ambiguous_reason: "multiple_candidates",
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
        {
          id: "dddddddd-0000-4000-8000-000000000003",
          row_no: 3,
          booked_at: "2026-11-15T10:15:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 100000,
          asset: "VND",
          description: "NO REF ROW",
          counterparty_name: null,
          provider_tx_id: null,
          balance_after: 12900000,
          status: "imported",
          ambiguous_reason: null,
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
        {
          id: "dddddddd-0000-4000-8000-000000000004",
          row_no: 4,
          booked_at: "2026-11-15T10:30:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 50000,
          asset: "VND",
          description: "BLANK REF ROW",
          counterparty_name: null,
          provider_tx_id: "   ",
          balance_after: 12950000,
          status: "imported",
          ambiguous_reason: null,
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
      ],
      total: 4,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      isOutOfRange: false,
    })

    const html = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")
    const rows = [...doc.querySelectorAll("tbody tr")]
    expect(rows).toHaveLength(4)

    // Row 1 (imported with provider_tx_id)
    const row1Btn = rows[0]!.querySelector<HTMLButtonElement>('button[type="button"]')
    expect(row1Btn).not.toBeNull()
    expect(row1Btn!.className).toContain("min-h-11")
    expect(row1Btn!.className).toContain("print:hidden")
    expect(row1Btn!.textContent).toContain("Sao chép")
    expect(row1Btn!.textContent).toContain("mã giao dịch FT2631900001")

    // Row 2 (ambiguous with padded provider_tx_id)
    const row2Btn = rows[1]!.querySelector<HTMLButtonElement>('button[type="button"]')
    expect(row2Btn).not.toBeNull()
    expect(row2Btn!.className).toContain("min-h-11")
    expect(row2Btn!.textContent).toContain("mã giao dịch FT2631900002")

    // Row 3 (null provider_tx_id) and Row 4 (blank provider_tx_id): no CopyButton
    expect(rows[2]!.querySelector('button[type="button"]')).toBeNull()
    expect(rows[3]!.querySelector('button[type="button"]')).toBeNull()

    // Zero raw Tailwind palette classes
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })
})

describe("Statement BatchPage Give v94E route-scoped A4 @page print CSS & print:hidden controls (DOS/Give#1299)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  it("emits static A4 @page print CSS, repeating thead, overflow-visible table container, and print:hidden filter/pagination/export controls while preserving CopyButton print:hidden", async () => {
    listBatchRowsPageMock.mockResolvedValue({
      rows: [
        {
          id: "dddddddd-0000-4000-8000-000000000001",
          row_no: 1,
          booked_at: "2026-11-15T09:30:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 500000,
          asset: "VND",
          description: "GV123456 ung ho",
          counterparty_name: "TRAN THI B",
          provider_tx_id: "FT2631900001",
          balance_after: 12500000,
          status: "imported",
          ambiguous_reason: null,
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
      ],
      total: 80,
      page: 1,
      pageSize: 50,
      totalPages: 2,
      isOutOfRange: false,
    })

    const html = renderToStaticMarkup(
      await BatchPage({
        params: Promise.resolve({ batchId: BATCH_ID }),
        searchParams: Promise.resolve({ status: "imported", direction: "in" }),
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    const root = doc.querySelector("[data-statement-batch-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-statement-batch-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-statement-batch-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain('[data-statement-batch-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain('[data-statement-batch-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("[data-batch-metadata]")
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Preserves print:overflow-visible on table container & print:hidden on CopyButton
    const tableContainer = doc.querySelector<HTMLElement>('[data-slot="table-container"]')
    expect(tableContainer?.className).toContain("print:overflow-visible")
    const copyBtn = doc.querySelector<HTMLButtonElement>('tbody tr button[type="button"]')
    expect(copyBtn?.className).toContain("print:hidden")

    // Export button, filter controls container, KPI quick-filter links, and pagination carry print:hidden
    expect(doc.querySelector(`a[href="/quan-ly/sao-ke/${BATCH_ID}/export"]`)?.getAttribute("class")).toContain(
      "print:hidden"
    )
    const statusFilterWrapper = doc.querySelector('[aria-label="Lọc nhanh theo trạng thái dòng"]')?.parentElement
    expect(statusFilterWrapper?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Phân trang dòng sao kê"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('[data-kpi="batch-in"] a')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('[data-kpi="batch-imported"] a')?.getAttribute("class")).toContain("print:hidden")

    // Active filter & multi-page print honesty notes render hidden print:block (DOS/Give#1680)
    const printNotes = doc.querySelector("[data-statement-batch-print-notes]")
    expect(printNotes).not.toBeNull()
    expect(printNotes?.className).toContain("hidden")
    expect(printNotes?.className).toContain("print:block")
    expect(printNotes?.textContent).toContain("Trạng thái: Đã nhập")
    expect(printNotes?.textContent).toContain("Chiều: Tiền vào")
    expect(printNotes?.textContent).toContain("Bản in chỉ gồm trang 1 / 2")
    expect(printNotes?.textContent).toContain("tải CSV kiểm toán để có đầy đủ các dòng.")

    // Truncated multi-page batch (> 5,000 rows) must never claim the CSV export is complete (DOS/Give#1680)
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 5000,
      inCount: 5000,
      inAmountVnd: 250_000_000,
      outCount: 0,
      outAmountVnd: 0,
      netAmountVnd: 250_000_000,
      importedCount: 5000,
      importedInVnd: 250_000_000,
      importedOutVnd: 0,
      ambiguousCount: 0,
      ambiguousAmountVnd: 0,
      duplicateCount: 0,
      notATransactionCount: 0,
      readyCount: 0,
      statusCounts: { imported: 5000, ambiguous: 0, duplicate: 0, not_a_transaction: 0, ready: 0 },
      isTruncated: true,
    })
    const truncatedHtml = renderToStaticMarkup(
      await BatchPage({
        params: Promise.resolve({ batchId: BATCH_ID }),
        searchParams: Promise.resolve({ status: "imported" }),
      })
    )
    const truncatedDoc = new DOMParser().parseFromString(truncatedHtml, "text/html")
    const truncatedNotes = truncatedDoc.querySelector("[data-statement-batch-print-notes]")
    expect(truncatedNotes?.textContent).toContain("5.000+ dòng đầu")
    expect(truncatedNotes?.textContent).not.toContain("toàn bộ file sao kê")
    expect(truncatedNotes?.textContent).toContain("CSV kiểm toán chỉ gồm 5.000 dòng đầu")
    expect(truncatedNotes?.textContent).not.toContain("đầy đủ các dòng")

    // Empty state also emits static A4 print CSS cleanly
    loadBatchKpiSummaryMock.mockResolvedValue({
      totalRows: 0,
      inCount: 0,
      inAmountVnd: 0,
      outCount: 0,
      outAmountVnd: 0,
      netAmountVnd: 0,
      importedCount: 0,
      importedInVnd: 0,
      importedOutVnd: 0,
      ambiguousCount: 0,
      ambiguousAmountVnd: 0,
      duplicateCount: 0,
      notATransactionCount: 0,
      readyCount: 0,
      statusCounts: { imported: 0, ambiguous: 0, duplicate: 0, not_a_transaction: 0, ready: 0 },
      isTruncated: false,
    })
    listBatchRowsPageMock.mockResolvedValue({
      rows: [],
      total: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      isOutOfRange: false,
    })
    const emptyHtml = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html")
    expect(emptyDoc.querySelector("[data-statement-batch-root]")).not.toBeNull()
    expect(emptyDoc.querySelector("style[data-statement-batch-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("mounts the 1-tap 'In / Lưu PDF' PrintStatementsButton beside CSV export in PageHeader for populated and empty states (DOS/Give#1680)", async () => {
    for (const empty of [false, true]) {
      if (empty) {
        loadBatchKpiSummaryMock.mockResolvedValue({
          totalRows: 0,
          inCount: 0,
          inAmountVnd: 0,
          outCount: 0,
          outAmountVnd: 0,
          netAmountVnd: 0,
          importedCount: 0,
          importedInVnd: 0,
          importedOutVnd: 0,
          ambiguousCount: 0,
          ambiguousAmountVnd: 0,
          duplicateCount: 0,
          notATransactionCount: 0,
          readyCount: 0,
          statusCounts: { imported: 0, ambiguous: 0, duplicate: 0, not_a_transaction: 0, ready: 0 },
          isTruncated: false,
        })
        listBatchRowsPageMock.mockResolvedValue({
          rows: [],
          total: 0,
          page: 1,
          pageSize: 50,
          totalPages: 1,
          isOutOfRange: false,
        })
      }

      const html = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
      const doc = new DOMParser().parseFromString(html, "text/html")
      const header = doc.querySelector("[data-statement-batch-root] > header")
      const printBtn = [...(header?.querySelectorAll('button[type="button"]') ?? [])].find((btn) =>
        btn.textContent?.includes("In / Lưu PDF")
      )
      expect(printBtn).toBeDefined()
      expect(printBtn?.className).toContain("btn-secondary")
      expect(printBtn?.className).toContain("min-h-11")
      expect(printBtn?.className).toContain("print:hidden")
      expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
      expect(printBtn?.textContent).not.toContain("\u2014")
      expect(header?.querySelector(`a[href="/quan-ly/sao-ke/${BATCH_ID}/export"]`)).not.toBeNull()
    }
  })

  it("wraps row status badges while keeping numeric rows count badge crisp inside a min-w-0 heading (DOS/Give#1359)", async () => {
    listBatchRowsPageMock.mockResolvedValue({
      rows: [
        {
          id: "dddddddd-0000-4000-8000-000000000002",
          row_no: 2,
          booked_at: "2026-11-15T10:00:00.000Z",
          booked_date_only: false,
          direction: "in",
          amount: 300000,
          asset: "VND",
          description: "CHUYEN KHOAN",
          counterparty_name: "LE VAN C",
          provider_tx_id: "FT2631900002",
          balance_after: 12800000,
          status: "ambiguous",
          ambiguous_reason: "multiple_candidates",
          resolution: null,
          resolution_note: null,
          resolved_at: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      isOutOfRange: false,
    })

    const html = renderToStaticMarkup(await BatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const heading = doc.querySelector("#rows-heading")
    expect(heading?.className.split(/\s+/)).toContain("min-w-0")
    expect(heading?.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    const countBadge = heading?.querySelector("span.rounded.font-semibold")
    expect(countBadge?.className.split(/\s+/)).toContain("whitespace-nowrap")

    const rowBadge = doc.querySelector("tbody tr span.rounded.font-semibold")
    expect(rowBadge).not.toBeNull()
    expect(rowBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(rowBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })
})
