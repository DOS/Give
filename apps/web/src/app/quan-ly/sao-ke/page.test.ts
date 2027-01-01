// @vitest-environment happy-dom
/**
 * Covers the finance review notice of the `/quan-ly/sao-ke` RSC (DOS/Give#57):
 * shown with the threshold to a user uploading for an account they own,
 * hidden from staff uploading only for other people's accounts, and hidden
 * when the threshold cannot be read.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { UploadAccount } from "@/lib/statement-import"

const VIEWER = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"

const state = vi.hoisted(() => ({
  settings: { thresholdVnd: 20000000, dailyLimitVnd: 100000000 } as {
    thresholdVnd: number
    dailyLimitVnd: number
  } | null,
  accounts: [] as unknown[],
  batches: [] as unknown[],
  waiting: new Map<string, number>(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn(), usePathname: () => "/quan-ly/sao-ke" }))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: VIEWER, email: null, name: null }, accessToken: "token" })),
  getSession: vi.fn(async () => null),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})) }))
vi.mock("@/lib/campaigns", async (original) => ({
  ...(await original<typeof import("@/lib/campaigns")>()),
  isStaff: vi.fn(async () => false),
}))
vi.mock("@/lib/statement-import", async (original) => ({
  ...(await original<typeof import("@/lib/statement-import")>()),
  listUploadAccounts: vi.fn(async () => state.accounts),
  listBatches: vi.fn(async () => state.batches),
  countWaitingRows: vi.fn(async () => state.waiting),
  accountLabels: vi.fn(async () => new Map()),
  getReviewSettings: vi.fn(async () => state.settings),
}))
vi.mock("./actions", () => ({ uploadStatement: vi.fn(async () => null) }))

const { default: StatementsPage } = await import("./page")

function account(
  owner: string,
  bankBin = "970407",
  channel: UploadAccount["channel"] = "statement_import"
): UploadAccount {
  return {
    id: "bbbbbbbb-0000-4000-8000-000000000001",
    owner_user_id: owner,
    channel,
    bank_bin: bankBin,
    account_number: "19000000000001",
    account_name: "NGUYEN VAN A",
    verification_status: "verified",
  }
}

async function text(): Promise<string> {
  const html = renderToStaticMarkup(await StatementsPage())
  return new DOMParser().parseFromString(html, "text/html").body.textContent ?? ""
}

beforeEach(() => {
  state.settings = { thresholdVnd: 20000000, dailyLimitVnd: 100000000 }
  state.accounts = [account(VIEWER)]
  state.batches = []
  state.waiting = new Map()
})

describe("StatementsPage finance review notice (DOS/Give#57)", () => {
  it("tells an account owner which uploads wait for finance, with the threshold", async () => {
    const page = await text()
    expect(page).toContain("chỉ được ghi khi đội tài chính của Give đã đối chiếu")
    expect(page).toContain("20.000.000")
    expect(page).toContain("100.000.000")
  })

  it("is not shown to staff uploading only for other people's accounts", async () => {
    state.accounts = [account(OTHER)]
    expect(await text()).not.toContain("đội tài chính của Give đã đối chiếu")
  })

  it("is not shown when the threshold cannot be read", async () => {
    state.settings = null
    expect(await text()).not.toContain("đội tài chính của Give đã đối chiếu")
  })

  it("offers a subtle local statement checker helper link before uploading (DOS/Give#529)", async () => {
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")
    const uploadPanel = doc.querySelector("section#upload")
    expect(uploadPanel).not.toBeNull()

    const checkerLink = uploadPanel?.querySelector('a[href="/kiem-tra-sao-ke"]')
    expect(checkerLink).not.toBeNull()
    expect(checkerLink?.textContent).toContain("Kiểm thử file sao kê cục bộ")
    expect(checkerLink?.className).toContain("min-h-11")
    expect(checkerLink?.className).not.toContain("btn-primary")
  })

  it("auto-selects parser='auto' seamlessly for a newly unlocked bank like Agribank with plain Vietnamese labels (DOS/Give#609, #730, #1050)", async () => {
    state.accounts = [account(VIEWER, "970405")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const hiddenParser = doc.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser?.value).toBe("auto")
    expect(doc.querySelector("select#parser")).toBeNull()
    expect(doc.querySelector("[data-dropzone]")).not.toBeNull()
    expect(doc.body.textContent).toContain("ngân hàng Việt Nam")
    expect(doc.body.textContent).not.toContain("NAPAS")
    expect(doc.body.textContent).not.toContain("Tingee")
    expect(doc.body.textContent).not.toContain("DOSafe")
    expect(doc.body.textContent).not.toContain("chưa được hỗ trợ")
  })

  it("hides select#parser by default and uses parser='auto' for a dedicated bank (DOS/Give#730)", async () => {
    state.accounts = [account(VIEWER, "970407")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const hiddenParser = doc.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser?.value).toBe("auto")
    expect(doc.querySelector("select#parser")).toBeNull()
    expect(doc.querySelector("[data-parser-override-toggle]")).not.toBeNull()
    expect(doc.body.textContent).toContain("Techcombank Business")
  })

  it("renders recent statement batches inside an accessible responsive Table with tabular-nums counts (DOS/Give#675)", async () => {
    state.batches = [
      {
        id: "cccccccc-0000-4000-8000-000000000001",
        receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
        batch_no: 7,
        parser: "tcb-business",
        period_from: "2026-11-01",
        period_to: "2026-11-30",
        row_count: 142,
        staged_at: "2026-12-01T08:00:00.000Z",
        imported_at: "2026-12-01T08:01:00.000Z",
      },
    ]

    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")
    const container = doc.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(container).not.toBeNull()
    expect(container.getAttribute("role")).toBe("region")
    expect(container.getAttribute("tabindex")).toBe("0")
    expect(container.getAttribute("aria-label")).toBe("Bảng các lần tải sao kê ngân hàng")
    expect(container.className).toContain("overflow-x-auto")
    expect(container.className).toContain("print:overflow-visible")
    expect(container.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()

    const countHeader = doc.querySelectorAll('thead th[data-slot="table-head"]')[3]!
    expect(countHeader.className).toContain("text-right")
    expect(countHeader.className).toContain("tabular-nums")
    const countCell = doc.querySelectorAll('tbody td[data-slot="table-cell"]')[3]!
    expect(countCell.className).toContain("text-right")
    expect(countCell.className).toContain("tabular-nums")
    expect(countCell.textContent).toBe("142")
  })

  it("shows automatic-notification accounts with plain Vietnamese label and pairing hint (DOS/Give#57, #1050)", async () => {
    state.accounts = [account(VIEWER, "970436", "tingee")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const option = doc.querySelector("select#account_id option")
    expect(option?.textContent).toContain("· Tự động <60 giây")
    expect(option?.textContent).not.toContain("Tingee")
    const hint = doc.querySelector("[data-tingee-upload-hint]")
    expect(hint).not.toBeNull()
    expect(hint?.textContent).toContain("Tài khoản bật báo tiền tự động")
    expect(doc.body.textContent).not.toMatch(/\b(NAPAS|Tingee|DOSafe)\b/i)
  })

  it("collapses ReceiptForgeryVerifier inside a native <details> disclosure with plain Vietnamese copy (DOS/Give#985, #1050)", async () => {
    state.accounts = [account(VIEWER, "970405", "statement_import")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const verifySection = doc.querySelector("section#verify-receipt")
    expect(verifySection).not.toBeNull()
    const disclosure = verifySection?.querySelector("details[data-verify-receipt-disclosure]")
    expect(disclosure).not.toBeNull()
    expect(disclosure?.hasAttribute("open")).toBe(false)
    expect(disclosure?.querySelector("summary")?.textContent).toContain("Kiểm tra thêm ảnh chứng từ / biên lai")
    expect(verifySection?.textContent).not.toContain("DOSafe")
    expect(verifySection?.textContent).not.toContain("Tingee")
    expect(verifySection?.querySelector("[data-receipt-forgery-verifier]")).not.toBeNull()
    expect(verifySection?.querySelector("#verify-receipt-file")).not.toBeNull()
  })

  it("collapses batch filter bar into <details> when batch count <= 3 and no URL filters, and expands when > 3 or filtered (DOS/Give#1050)", async () => {
    const makeBatch = (n: number) => ({
      id: `cccccccc-0000-4000-8000-00000000000${n}`,
      receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
      batch_no: n,
      parser: "tcb-business",
      period_from: "2026-11-01",
      period_to: "2026-11-30",
      row_count: 10 * n,
      staged_at: `2026-12-0${n}T08:00:00.000Z`,
      imported_at: `2026-12-0${n}T08:01:00.000Z`,
    })

    // 3 batches, no filters -> collapsed inside <details>
    state.batches = [makeBatch(1), makeBatch(2), makeBatch(3)]
    const collapsedDoc = new DOMParser().parseFromString(renderToStaticMarkup(await StatementsPage()), "text/html")
    const filterDisclosure = collapsedDoc.querySelector("details[data-batches-filter-disclosure]")
    expect(filterDisclosure).not.toBeNull()
    expect(filterDisclosure?.hasAttribute("open")).toBe(false)
    expect(filterDisclosure?.querySelector("summary")?.textContent).toContain("Lọc lịch sử tải sao kê")
    expect(filterDisclosure?.querySelector("form")).not.toBeNull()

    // 3 batches WITH active URL filter -> expanded outside <details>
    const filteredDoc = new DOMParser().parseFromString(
      renderToStaticMarkup(await StatementsPage({ searchParams: Promise.resolve({ state: "imported" }) })),
      "text/html"
    )
    expect(filteredDoc.querySelector("details[data-batches-filter-disclosure]")).toBeNull()
    expect(filteredDoc.querySelector('form[aria-label="Lọc danh sách các lần tải sao kê"]')).not.toBeNull()

    // 4 batches, no filters -> expanded outside <details>
    state.batches = [makeBatch(1), makeBatch(2), makeBatch(3), makeBatch(4)]
    const expandedDoc = new DOMParser().parseFromString(renderToStaticMarkup(await StatementsPage()), "text/html")
    expect(expandedDoc.querySelector("details[data-batches-filter-disclosure]")).toBeNull()
    expect(expandedDoc.querySelector('form[aria-label="Lọc danh sách các lần tải sao kê"]')).not.toBeNull()
  })

  it("mounts BankStatementExportGuide pre-selected to the organizer's own bank BIN and collapses when batches exist (DOS/Give#1192)", async () => {
    state.accounts = [account(OTHER, "970436"), account(VIEWER, "970422")]
    state.batches = []

    const firstTimeDoc = new DOMParser().parseFromString(renderToStaticMarkup(await StatementsPage()), "text/html")
    const guide = firstTimeDoc.querySelector("[data-bank-export-guide]")
    expect(guide).not.toBeNull()
    const disclosure = guide?.querySelector("details[data-bank-export-guide-disclosure]")
    expect(disclosure?.hasAttribute("open")).toBe(true)
    expect(guide?.querySelector("[data-active-bank-bin]")?.getAttribute("data-active-bank-bin")).toBe("970422")
    expect(guide?.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()

    state.batches = [
      {
        id: "cccccccc-0000-4000-8000-000000000001",
        receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
        batch_no: 1,
        parser: "mb-bank",
        period_from: "2026-11-01",
        period_to: "2026-11-30",
        row_count: 10,
        staged_at: "2026-12-01T08:00:00.000Z",
        imported_at: "2026-12-01T08:01:00.000Z",
      },
    ]
    const returningDoc = new DOMParser().parseFromString(renderToStaticMarkup(await StatementsPage()), "text/html")
    const returningDisclosure = returningDoc.querySelector("details[data-bank-export-guide-disclosure]")
    expect(returningDisclosure?.hasAttribute("open")).toBe(false)

    // Staff viewer with only other organizers' accounts does not label their bank as "Tài khoản của bạn"
    state.accounts = [account(OTHER, "970422")]
    state.batches = []
    const staffDoc = new DOMParser().parseFromString(renderToStaticMarkup(await StatementsPage()), "text/html")
    const staffGuide = staffDoc.querySelector("[data-bank-export-guide]")
    expect(staffGuide?.querySelector("[data-active-bank-bin]")?.getAttribute("data-active-bank-bin")).toBe("970436")
    expect(staffGuide?.textContent).not.toContain("Tài khoản của bạn")
  })
})

describe("StatementsPage Give v95E route-scoped A4 @page print CSS & print:hidden controls (DOS/Give#1313)", () => {
  const RAW_PALETTE_CLASS =
    /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

  it("emits static A4 @page print CSS with repeating thead, overflow-visible table container, and print:hidden upload/guide/verifier/filter chrome across populated and empty states", async () => {
    state.accounts = [account(VIEWER, "970407")]
    state.batches = [1, 2, 3, 4].map((n) => ({
      id: `cccccccc-0000-4000-8000-00000000000${n}`,
      receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
      batch_no: n,
      parser: "tcb-business",
      period_from: "2026-11-01",
      period_to: "2026-11-30",
      row_count: 25 * n,
      staged_at: `2026-12-0${n}T08:00:00.000Z`,
      imported_at: `2026-12-0${n}T08:01:00.000Z`,
    }))

    const html = renderToStaticMarkup(await StatementsPage({ searchParams: Promise.resolve({ state: "imported" }) }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const root = doc.querySelector("[data-statement-hub-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-statement-hub-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-statement-hub-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(".container-page:has([data-statement-hub-root])")
    expect(css).not.toContain("> div:not(:has(")
    expect(css).toContain('[data-statement-hub-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain('[data-statement-hub-root] [data-slot="table-container"]')
    expect(css).toContain("[data-statement-hub-root] [data-freshness-strip],")
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("[data-freshness-account]")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Upload panel, bank export guide wrapper, forgery verifier, and filter chips/form carry print:hidden
    expect(doc.querySelector("section#upload")?.className).toContain("print:hidden")
    expect(doc.querySelector("[data-bank-export-guide]")?.parentElement?.className).toContain("print:hidden")
    expect(doc.querySelector("section#verify-receipt")?.className).toContain("print:hidden")
    expect(doc.querySelector('[aria-label="Lọc nhanh theo trạng thái"]')?.className).toContain("print:hidden")
    expect(doc.querySelector('form[aria-label="Lọc danh sách các lần tải sao kê"]')?.className).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')?.className).toContain("print:hidden")
    expect(doc.querySelector("[data-freshness-account] a")?.className).toContain("print:hidden")

    // Table container preserves print:overflow-visible
    expect(doc.querySelector('[data-slot="table-container"]')?.className).toContain("print:overflow-visible")

    // Active filter summary is printed via hidden print:block (DOS/Give#1680)
    const printFilterNote = doc.querySelector("[data-statement-hub-print-filters]")
    expect(printFilterNote).not.toBeNull()
    expect(printFilterNote?.className).toContain("hidden")
    expect(printFilterNote?.className).toContain("print:block")
    expect(printFilterNote?.textContent).toContain("Trạng thái: Đã nhập")

    // Collapsed filter <details> (<= 3 batches, no filters) also carries print:hidden
    state.batches = state.batches.slice(0, 2)
    const collapsedHtml = renderToStaticMarkup(await StatementsPage())
    const collapsedDoc = new DOMParser().parseFromString(collapsedHtml, "text/html")
    expect(collapsedDoc.querySelector("details[data-batches-filter-disclosure]")?.className).toContain("print:hidden")

    // Empty state still emits static A4 @page print CSS cleanly
    state.accounts = []
    state.batches = []
    const emptyHtml = renderToStaticMarkup(await StatementsPage())
    const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html")
    expect(emptyDoc.querySelector("[data-statement-hub-root]")).not.toBeNull()
    expect(emptyDoc.querySelector("style[data-statement-hub-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(emptyHtml).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("mounts the 1-tap 'In / Lưu PDF' PrintStatementsButton in PageHeader for populated and empty states (DOS/Give#1680)", async () => {
    state.accounts = [account(VIEWER, "970407")]
    state.batches = [
      {
        id: "cccccccc-0000-4000-8000-000000000001",
        receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
        batch_no: 1,
        parser: "tcb-business",
        period_from: "2026-11-01",
        period_to: "2026-11-30",
        row_count: 10,
        staged_at: "2026-12-01T08:00:00.000Z",
        imported_at: "2026-12-01T08:01:00.000Z",
      },
    ]

    for (const empty of [false, true]) {
      if (empty) {
        state.accounts = []
        state.batches = []
      }
      const html = renderToStaticMarkup(await StatementsPage())
      const doc = new DOMParser().parseFromString(html, "text/html")
      const header = doc.querySelector("[data-statement-hub-root] > header")
      const printBtn = [...(header?.querySelectorAll('button[type="button"]') ?? [])].find((btn) =>
        btn.textContent?.includes("In / Lưu PDF")
      )
      expect(printBtn).toBeDefined()
      expect(printBtn?.className).toContain("btn-secondary")
      expect(printBtn?.className).toContain("min-h-11")
      expect(printBtn?.className).toContain("print:hidden")
      expect(printBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
      expect(printBtn?.textContent).not.toContain("\u2014")
    }
  })

  it("wraps multi-word statement status, freshness, and optional badges inside min-w-0 rows while keeping numeric count badge crisp (DOS/Give#1359)", async () => {
    state.accounts = [account(VIEWER, "970407")]
    state.batches = [
      {
        id: "cccccccc-0000-4000-8000-000000000001",
        receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
        batch_no: 1,
        parser: "tcb-business",
        period_from: "2026-11-01",
        period_to: "2026-11-30",
        row_count: 15,
        staged_at: "2026-12-01T08:00:00.000Z",
        imported_at: "2026-12-01T08:01:00.000Z",
      },
      {
        id: "cccccccc-0000-4000-8000-000000000002",
        receiving_account_id: "bbbbbbbb-0000-4000-8000-000000000001",
        batch_no: 2,
        parser: "tcb-business",
        period_from: "2026-12-01",
        period_to: "2026-12-05",
        row_count: 10,
        staged_at: "2026-12-05T08:00:00.000Z",
        imported_at: null,
      },
    ]
    state.waiting = new Map([["cccccccc-0000-4000-8000-000000000001", 3]])

    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const countBadge = doc.querySelector("#batches-heading span.rounded.font-semibold")
    expect(countBadge?.textContent?.trim()).toBe("2")
    expect(countBadge?.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(doc.querySelector("#batches-heading")?.className.split(/\s+/)).toContain("min-w-0")

    for (const label of ["Tùy chọn", "3 dòng chờ nhân viên tài chính", "Đang xử lý"]) {
      const badge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    }

    const freshnessBadge = doc.querySelector("[data-freshness-account] span.rounded.font-semibold")
    expect(freshnessBadge).not.toBeNull()
    expect(freshnessBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(freshnessBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
