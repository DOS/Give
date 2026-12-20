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

  it("auto-selects parser='auto' seamlessly for a newly unlocked NAPAS bank like Agribank (DOS/Give#609, #730)", async () => {
    state.accounts = [account(VIEWER, "970405")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const hiddenParser = doc.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser?.value).toBe("auto")
    expect(doc.querySelector("select#parser")).toBeNull()
    expect(doc.querySelector("[data-dropzone]")).not.toBeNull()
    expect(doc.body.textContent).toContain("47 ngân hàng NAPAS")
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

  it("shows Tingee accounts with a Tingee label and pairing hint (DOS/Give#57)", async () => {
    state.accounts = [account(VIEWER, "970436", "tingee")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const option = doc.querySelector("select#account_id option")
    expect(option?.textContent).toContain("· Tingee")
    const hint = doc.querySelector("[data-tingee-upload-hint]")
    expect(hint).not.toBeNull()
    expect(hint?.textContent).toContain("Tài khoản liên kết Tingee")
  })

  it("mounts the DOSafe automatic receipt & bank voucher verifier panel for non-Tingee banks (DOS/Give#985)", async () => {
    state.accounts = [account(VIEWER, "970405", "statement_import")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const verifyPanel = doc.querySelector("section#verify-receipt")
    expect(verifyPanel).not.toBeNull()
    expect(verifyPanel?.textContent).toContain("DOSafe")
    expect(verifyPanel?.textContent).toContain("ngoài 15 ngân hàng Tingee")
    expect(verifyPanel?.querySelector("[data-receipt-forgery-verifier]")).not.toBeNull()
    expect(verifyPanel?.querySelector("#verify-receipt-file")).not.toBeNull()
  })
})
