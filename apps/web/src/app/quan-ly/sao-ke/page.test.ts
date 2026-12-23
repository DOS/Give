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
  countWaitingRows: vi.fn(async () => new Map()),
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
