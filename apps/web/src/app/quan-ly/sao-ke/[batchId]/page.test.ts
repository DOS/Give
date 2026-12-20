// @vitest-environment happy-dom
/**
 * Accessibility and responsive table checks for `/quan-ly/sao-ke/[batchId]`
 * (DOS/Give#675).
 */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const VIEWER = "11111111-1111-4111-8111-111111111111"
const ACCOUNT_ID = "bbbbbbbb-0000-4000-8000-000000000001"
const BATCH_ID = "cccccccc-0000-4000-8000-000000000001"

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  redirect: vi.fn(),
  usePathname: () => `/quan-ly/sao-ke/${BATCH_ID}`,
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: VIEWER, email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})) }))
vi.mock("@/lib/campaigns", async (original) => ({
  ...(await original<typeof import("@/lib/campaigns")>()),
  isStaff: vi.fn(async () => false),
}))
vi.mock("@/lib/receiving-accounts", async (original) => ({
  ...(await original<typeof import("@/lib/receiving-accounts")>()),
  getAccount: vi.fn(async () => ({
    id: ACCOUNT_ID,
    owner_user_id: VIEWER,
    bank_bin: "970407",
    account_number: "19000000000001",
    account_name: "NGUYEN VAN A",
    verification_status: "verified",
  })),
}))
vi.mock("@/lib/statement-import", async (original) => ({
  ...(await original<typeof import("@/lib/statement-import")>()),
  getBatch: vi.fn(async () => ({
    id: BATCH_ID,
    receiving_account_id: ACCOUNT_ID,
    batch_no: 4,
    parser: "tcb-business",
    period_from: "2026-11-01",
    period_to: "2026-11-30",
    row_count: 1,
    staged_at: "2026-12-01T08:00:00.000Z",
    imported_at: "2026-12-01T08:01:00.000Z",
  })),
}))
vi.mock("@/lib/statement-batches-workbench", async (original) => ({
  ...(await original<typeof import("@/lib/statement-batches-workbench")>()),
  loadBatchKpiSummary: vi.fn(async () => ({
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
  })),
  listBatchRowsPage: vi.fn(async () => ({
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
  })),
}))

const { default: BatchPage } = await import("./page")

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
