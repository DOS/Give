// @vitest-environment happy-dom
/**
 * Unit and interaction tests for AccountGovernanceCard (DOS/Give#466, #1026, #1311):
 * trimmed <RefCode> + screen-only min-h-11 px-3 text-sm print:hidden <CopyButton>
 * beside account.verification_code (XM…), masked verification toast label, blank
 * code guard, and preserved four-eyes / moderation boundaries.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import { buildAdminAccountWorkbenchItem } from "@/lib/admin-accounts-workbench"
import type { AccountForReview } from "@/lib/receiving-accounts"

import { AccountGovernanceCard } from "./AccountGovernanceCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const ORG_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_ID = "55555555-5555-4555-8555-555555555555"

function makeAccount(overrides: Partial<AccountForReview> = {}): AccountForReview {
  return {
    id: ACCOUNT_ID,
    owner_user_id: ORG_ID,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: null,
    verification_status: "pending",
    verification_code: "XM-READY-1234",
    review_note: null,
    verified_at: null,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
    bindings: [],
    organizer: {
      user_id: ORG_ID,
      kind: "individual",
      legal_name: "Nguyễn Thị Đào",
      display_name: "Quỹ Ánh Sáng",
      phone: "0909111222",
      verification_status: "verified",
    },
    ...overrides,
  }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
  clearToasts()
})

describe("AccountGovernanceCard (DOS/Give#466, #1311)", () => {
  it("renders trimmed XM RefCode + min-h-11 px-3 text-sm print:hidden CopyButton, copies trimmed code, and keeps toast masked", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async (_value: string) => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    const item = buildAdminAccountWorkbenchItem(
      makeAccount({ verification_code: "  XM-READY-1234  " }),
      new Map(),
      FINANCE_ID,
      Date.parse("2026-12-05T10:00:00.000Z")
    )

    try {
      container = document.createElement("div")
      document.body.append(container)
      root = createRoot(container)
      act(() => {
        root!.render(createElement(AccountGovernanceCard, { item }))
      })

      const checklist = container.querySelector("[data-verification-checklist]")!
      expect(checklist).not.toBeNull()

      const refCode = checklist.querySelector('span[translate="no"]')
      expect(refCode?.textContent).toBe("XM-READY-1234")

      const copyBtn = checklist.querySelector<HTMLButtonElement>('button[type="button"]')!
      expect(copyBtn).not.toBeNull()
      for (const token of ["min-h-11", "px-3", "text-sm", "print:hidden"]) {
        expect(copyBtn.className).toContain(token)
      }
      expect(copyBtn.parentElement?.className).toContain("min-w-0")
      expect(copyBtn.querySelector(".sr-only")?.textContent).toBe(" mã xác minh XM-READY-1234")

      await act(async () => {
        copyBtn.click()
        await Promise.resolve()
      })

      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText).toHaveBeenCalledWith("XM-READY-1234")
      const latestToast = getToastsSnapshot().at(-1)
      expect(latestToast?.title).toBe("Đã sao chép mã xác minh")
      expect(latestToast?.title).not.toContain("XM-READY-1234")
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })

  it("omits RefCode and CopyButton cleanly when verification_code is blank without leaving duplicate separators", () => {
    const item = buildAdminAccountWorkbenchItem(
      makeAccount({ verification_code: "   " }),
      new Map(),
      FINANCE_ID,
      Date.parse("2026-12-05T10:00:00.000Z")
    )
    const html = renderToStaticMarkup(createElement(AccountGovernanceCard, { item }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const checklist = doc.querySelector("[data-verification-checklist]")!
    expect(checklist).not.toBeNull()
    expect(checklist.querySelector('span[translate="no"]')).toBeNull()
    expect(checklist.querySelector("button")).toBeNull()
    expect(checklist.textContent).toContain("10.000")
    expect(checklist.textContent).toContain("Khớp tên")
    expect(checklist.textContent).not.toContain("Mã")
    const separators = [...checklist.children].filter((el) => el.textContent?.trim() === "·")
    expect(separators).toHaveLength(1)
  })

  it("omits the pending verification checklist and CopyButton for already-verified accounts and preserves four-eyes guard", () => {
    const verifiedItem = buildAdminAccountWorkbenchItem(
      makeAccount({ verification_status: "verified", verified_at: "2026-12-03T10:00:00.000Z" }),
      new Map(),
      FINANCE_ID,
      Date.parse("2026-12-05T10:00:00.000Z")
    )
    const verifiedHtml = renderToStaticMarkup(createElement(AccountGovernanceCard, { item: verifiedItem }))
    const verifiedDoc = new DOMParser().parseFromString(verifiedHtml, "text/html")
    expect(verifiedDoc.querySelector("[data-verification-checklist]")).toBeNull()

    const ownPendingItem = buildAdminAccountWorkbenchItem(
      makeAccount({ owner_user_id: FINANCE_ID, verification_code: "XM-OWN-9999" }),
      new Map(),
      FINANCE_ID,
      Date.parse("2026-12-05T10:00:00.000Z")
    )
    const ownHtml = renderToStaticMarkup(createElement(AccountGovernanceCard, { item: ownPendingItem }))
    expect(ownHtml).toContain("Đây là tài khoản của bạn; một nhân viên khác cần xử lý.")
    expect(ownHtml).toContain("XM-OWN-9999")
    expect(ownHtml).toContain("print:hidden")
  })

  it("wraps pending wait, legal-name mismatch, and statement hostname badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", () => {
    const item = buildAdminAccountWorkbenchItem(
      makeAccount({
        account_name: "TRAN VAN KHAC",
        public_statement_url: "https://saoke.nganhang-mau.example.vn/tai-khoan",
        created_at: "2026-12-01T10:00:00.000Z",
      }),
      new Map(),
      FINANCE_ID,
      Date.parse("2026-12-06T10:00:00.000Z")
    )
    const html = renderToStaticMarkup(createElement(AccountGovernanceCard, { item }))
    const doc = new DOMParser().parseFromString(html, "text/html")
    const spans = Array.from(doc.querySelectorAll("span"))

    for (const label of ["Chờ 5 ngày", "Không khớp tên pháp lý", "saoke.nganhang-mau.example.vn"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })
})
