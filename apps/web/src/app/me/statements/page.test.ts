// @vitest-environment happy-dom
/**
 * Covers the finance review notice of the `/me/statements` RSC (DOS/Give#57):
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
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn(), usePathname: () => "/me/statements" }))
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
  listBatches: vi.fn(async () => []),
  countWaitingRows: vi.fn(async () => new Map()),
  accountLabels: vi.fn(async () => new Map()),
  getReviewSettings: vi.fn(async () => state.settings),
}))
vi.mock("./actions", () => ({ uploadStatement: vi.fn(async () => null) }))

const { default: StatementsPage } = await import("./page")

function account(owner: string, bankBin = "970407"): UploadAccount {
  return {
    id: "bbbbbbbb-0000-4000-8000-000000000001",
    owner_user_id: owner,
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

  it("auto-selects universal-vn seamlessly for a newly unlocked NAPAS bank like Agribank (DOS/Give#609)", async () => {
    state.accounts = [account(VIEWER, "970405")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const hiddenParser = doc.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser?.value).toBe("universal-vn")
    expect(doc.querySelector("select#parser")).toBeNull()
    expect(doc.body.textContent).toContain("47 ngân hàng NAPAS")
    expect(doc.body.textContent).not.toContain("chưa được hỗ trợ")
  })

  it("prioritizes the dedicated parser first with universal-vn as fallback for a dedicated bank (DOS/Give#609)", async () => {
    state.accounts = [account(VIEWER, "970407")]
    const html = renderToStaticMarkup(await StatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html")

    const parserSelect = doc.querySelector<HTMLSelectElement>("select#parser")
    expect(parserSelect).not.toBeNull()
    const optionValues = [...parserSelect!.querySelectorAll("option")].map((o) => o.getAttribute("value"))
    expect(optionValues).toEqual(["tcb-business", "universal-vn"])
  })
})
