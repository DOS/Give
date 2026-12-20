// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import {
  DECREE_93_ADVISORY_NOTE,
  type AccountsWorkbenchSummary,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
import { BANKS } from "@/lib/banks"
import { isTingeeLinkableBankBin, TINGEE_BANKS } from "@/lib/tingee-banks"
import {
  ALL_LINKABLE_TINGEE_BANK_BINS,
  buildPublicTingeeRealtimeSummary,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const {
  AccountReadinessChecklist,
  buildFirstAccountInfoCopy,
  buildOrganizerReadinessPlan,
  buildReconciliationInfoCopy,
} = await import("./AccountReadinessChecklist")

type Metrics = import("./AccountReadinessChecklist").AccountReadinessMetrics

const VERIFIED_ORGANIZER: WorkbenchOrganizer = {
  user_id: "11111111-1111-4111-8111-111111111111",
  kind: "individual",
  legal_name: "Nguyễn Thị Đào",
  display_name: "Quỹ Đào",
  verification_status: "verified",
  verified_at: "2026-10-01T00:00:00.000Z",
  created_at: "2026-09-15T00:00:00.000Z",
}

const FULL_15_SUMMARY = buildPublicTingeeRealtimeSummary({
  configured: true,
  enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS,
})

const ACB_PILOT_SUMMARY = buildPublicTingeeRealtimeSummary({
  configured: true,
  enabledBankBins: ["970416"],
})

const VA_ONLY_SUMMARY = buildPublicTingeeRealtimeSummary({
  configured: true,
  enabledBankBins: ["970422", "970436"],
})

const BANNED_JARGON = ["Virtual Account", "Zero-Custody", "webhook", "Master Merchant", "sub-merchant", "BIN", "1133"]

function makeSummary(overrides: Partial<AccountsWorkbenchSummary> = {}): AccountsWorkbenchSummary {
  return {
    totalAccounts: 0,
    verifiedCount: 0,
    pendingCount: 0,
    rejectedCount: 0,
    disabledCount: 0,
    boundActiveCount: 0,
    boundBlockedCount: 0,
    readyToBindCount: 0,
    releasedHistoryAccountCount: 0,
    unusableVerifiedCount: 0,
    parityMismatchCount: 0,
    transparentCharityCount: 0,
    publicStatementUrlCount: 0,
    distinctBankCount: 0,
    pendingSlotsRemaining: 3,
    totalActiveBindings: 0,
    totalReleasedBindings: 0,
    pendingSwapCount: 0,
    approvedSwapCount: 0,
    rejectedSwapCount: 0,
    totalSwapCount: 0,
    bankOptions: [],
    ...overrides,
  }
}

function makeMetrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    totalAccounts: 0,
    verifiedAccounts: 0,
    usableVerifiedAccounts: 0,
    pendingAccounts: 0,
    boundActiveAccounts: 0,
    readyToBindAccounts: 0,
    realtimeLinkedAccounts: 0,
    realtimePendingAccounts: 0,
    realtimeEligibleVerifiedAccounts: 0,
    statementOnlyVerifiedAccounts: 0,
    campaignCount: 0,
    ...overrides,
  }
}

function renderChecklist({
  organizer = VERIFIED_ORGANIZER,
  summary = makeSummary(),
  readiness = makeMetrics(),
  realtimeSummary = SAFE_MODE_TINGEE_SUMMARY,
}: {
  organizer?: WorkbenchOrganizer
  summary?: AccountsWorkbenchSummary
  readiness?: Metrics
  realtimeSummary?: PublicTingeeRealtimeSummary
}) {
  const html = renderToStaticMarkup(
    createElement(AccountReadinessChecklist, {
      organizer,
      summary,
      readiness,
      realtimeSummary,
    })
  )
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document, text: win.document.body.textContent ?? "" }
}

function assertNoBannedJargon(text: string) {
  for (const banned of BANNED_JARGON) {
    expect(text).not.toContain(banned)
  }
  expect(text).not.toMatch(/\bVA\b/)
}

describe("AccountReadinessChecklist (DOS/Give#915)", () => {
  it("guides an empty organizer in M2 full 15-bank mode with dynamic runtime counts and zero banned jargon", () => {
    const expectedDirect = TINGEE_BANKS.filter(
      (b) => isTingeeLinkableBankBin(b.bankBin) && b.linkMode === "real_account"
    ).length
    const expectedVa = TINGEE_BANKS.filter((b) => isTingeeLinkableBankBin(b.bankBin) && b.linkMode === "va").length
    const expectedTotal = expectedDirect + expectedVa

    const { doc, text } = renderChecklist({
      summary: makeSummary(),
      readiness: makeMetrics(),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(text).toContain("0/4 bước hoàn tất")
    expect(text).toContain("Thêm tài khoản ngân hàng nhận riêng")
    expect(text).toContain("Xác minh quyền sở hữu tài khoản nhận")
    expect(text).toContain("Bật đối soát tự động <60 giây hoặc sao kê")
    expect(text).toContain("Tạo chiến dịch mới hoặc quản lý chiến dịch")
    expect(text).toContain(`${expectedTotal} ngân hàng`)
    expect(text).toContain(`${BANKS.length} ngân hàng NAPAS`)

    // Primary CTA jumps to new account form; no premature launch CTA
    const addAnchor = doc.querySelector('a[href="#new-account-heading"]')
    expect(addAnchor).not.toBeNull()
    expect(addAnchor?.textContent).toContain("Khai báo tài khoản mới")
    expect(doc.querySelector('a[href="/tao-chien-dich"]')).toBeNull()

    // Progressive-disclosure InfoTip on Step 1 explains one-time Give <no-reply@give.vn> 3-step guide + 15-bank cross-reference (#969)
    const firstAccountTrigger = doc.querySelector(
      '[data-slot="infotip-trigger"][popovertarget="readiness-first-account-info"]'
    )
    expect(firstAccountTrigger).not.toBeNull()
    expect((firstAccountTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    const firstAccountPopover = doc.querySelector("#readiness-first-account-info")
    const firstAccountText = firstAccountPopover?.textContent ?? ""
    expect(firstAccountText).toContain("Give <no-reply@give.vn>")
    expect(firstAccountText).toContain("3 bước")
    expect(firstAccountText).toContain("một lần duy nhất")
    expect(firstAccountText).toContain("DOS.ID")
    expect(firstAccountText).toContain(`${expectedTotal} ngân hàng`)
    expect(firstAccountText).toContain("dưới 60 giây")
    expect(firstAccountText).toContain(`${BANKS.length} ngân hàng NAPAS`)
    expect(firstAccountText).toContain("CSV/Excel")
    expect(text).not.toMatch(/gộp/i)

    // Progressive-disclosure InfoTip dynamically lists direct + VA breakdown + 47-bank fallback
    const infoTrigger = doc.querySelector(
      '[data-slot="infotip-trigger"][popovertarget="readiness-reconciliation-info"]'
    )
    expect(infoTrigger).not.toBeNull()
    expect((infoTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)

    const infoPopover = doc.querySelector("#readiness-reconciliation-info")
    const infoText = infoPopover?.textContent ?? ""
    expect(infoText).toContain(`${expectedTotal} ngân hàng`)
    expect(infoText).toContain(`${expectedDirect} ngân hàng kết nối trực tiếp tài khoản thực`)
    expect(infoText).toContain(`${expectedVa} ngân hàng qua số tài khoản định danh`)
    expect(infoText).toContain(`${BANKS.length} ngân hàng NAPAS`)
    expect(infoText).toContain("VPBank và Vietcombank")
    expect(infoText).toContain("Give không giữ tiền")
    assertNoBannedJargon(text)

    // Zero nested cards & Decree 93 advisory note preserved inside native <details>
    expect(doc.querySelector(".card .card")).toBeNull()
    expect(doc.querySelector("details")).not.toBeNull()
    expect(text).toContain("Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)")
    expect(text).toContain(DECREE_93_ADVISORY_NOTE)
  })

  it("guides a pending-verification organizer to complete the 10.000 đ transfer while keeping Step 1 done", () => {
    const plan = buildOrganizerReadinessPlan({
      organizer: VERIFIED_ORGANIZER,
      readiness: makeMetrics({
        totalAccounts: 1,
        pendingAccounts: 1,
        campaignCount: 0,
      }),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(plan.completedSteps).toBe(1)
    expect(plan.steps[0].status).toBe("done")
    expect(plan.steps[1].status).toBe("warning")
    expect(plan.steps[1].statusLabel).toBe("1 chờ xác minh")
    expect(plan.steps[2].status).toBe("pending")
    expect(plan.steps[3].status).toBe("pending")
    expect(plan.nextAction.primary).toEqual({
      href: "#accounts-heading",
      label: "Xem mã xác minh bên dưới",
      isHashAnchor: true,
    })
    expect(plan.nextAction.secondary).toEqual({
      href: "/tao-chien-dich",
      label: "Chuẩn bị bản nháp chiến dịch",
    })

    const { doc, text } = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(text).toContain("1/4 bước hoàn tất")
    expect(text).toContain("10.000 ₫")
    expect(doc.querySelector('a[href="#accounts-heading"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/tao-chien-dich"]')).not.toBeNull()
    assertNoBannedJargon(text)
  })

  it("reassures a verified M1-only (statement-import) organizer and surfaces /tao-chien-dich + /quan-ly/chien-dich CTAs", () => {
    const { doc, text } = renderChecklist({
      summary: makeSummary({
        totalAccounts: 1,
        verifiedCount: 1,
        readyToBindCount: 1,
        distinctBankCount: 1,
      }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        readyToBindAccounts: 1,
        statementOnlyVerifiedAccounts: 1,
        campaignCount: 0,
      }),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(text).toContain("3/4 bước hoàn tất")
    expect(text).toContain(`Sao kê ${BANKS.length} ngân hàng`)
    expect(text).toContain("Sẵn sàng khởi tạo")

    const createLink = doc.querySelector('a[href="/tao-chien-dich"]')
    const manageLink = doc.querySelector('a[href="/quan-ly/chien-dich"]')
    expect(createLink).not.toBeNull()
    expect(createLink?.textContent).toContain("Tạo chiến dịch ngay")
    expect(createLink?.className).toContain("btn-primary")
    expect(manageLink).not.toBeNull()
    expect(manageLink?.textContent).toContain("Quản lý chiến dịch")
    expect(manageLink?.className).toContain("btn-secondary")
    assertNoBannedJargon(text)
  })

  it("prompts a verified M2-eligible unlinked organizer to enable <60s while still unlocking campaign launch", () => {
    const plan = buildOrganizerReadinessPlan({
      organizer: VERIFIED_ORGANIZER,
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        readyToBindAccounts: 1,
        realtimeEligibleVerifiedAccounts: 1,
        campaignCount: 2,
      }),
      realtimeSummary: ACB_PILOT_SUMMARY,
    })

    expect(plan.completedSteps).toBe(2)
    expect(plan.steps[2].status).toBe("current")
    expect(plan.steps[2].statusLabel).toBe("Có thể bật <60 giây")
    expect(plan.steps[3].status).toBe("current")
    expect(plan.nextAction.primary.href).toBe("/tao-chien-dich")
    expect(plan.nextAction.secondary?.href).toBe("/quan-ly/chien-dich")
    expect(plan.nextAction.secondary?.label).toBe("Quản lý chiến dịch (2)")

    // 1-bank ACB pilot InfoTips omit VA language and never hardcode 15/4/11
    const firstAccountCopy = buildFirstAccountInfoCopy(ACB_PILOT_SUMMARY)
    expect(firstAccountCopy.text).toContain("Give <no-reply@give.vn>")
    expect(firstAccountCopy.text).toContain("ngân hàng ACB")
    expect(firstAccountCopy.text).toContain("dưới 60 giây")
    expect(firstAccountCopy.text).toContain(`${BANKS.length} ngân hàng NAPAS`)
    expect(firstAccountCopy.text).not.toContain("15 ngân hàng")
    expect(firstAccountCopy.text).not.toContain("Vietcombank")
    expect(firstAccountCopy.text).not.toMatch(/gộp/i)
    assertNoBannedJargon(firstAccountCopy.text)

    const infoCopy = buildReconciliationInfoCopy(ACB_PILOT_SUMMARY)
    expect(infoCopy.text).toContain("ACB")
    expect(infoCopy.text).not.toContain("tài khoản định danh")
    expect(infoCopy.text).not.toContain("15 ngân hàng")
    expect(infoCopy.text).not.toContain("Vietcombank")
    assertNoBannedJargon(infoCopy.text)
  })

  it("marks all 4 steps complete for a verified, Tingee-linked organizer bound to a campaign", () => {
    const { doc, text } = renderChecklist({
      summary: makeSummary({
        totalAccounts: 1,
        verifiedCount: 1,
        boundActiveCount: 1,
        totalActiveBindings: 1,
        distinctBankCount: 1,
      }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        boundActiveAccounts: 1,
        readyToBindAccounts: 0,
        realtimeLinkedAccounts: 1,
        realtimeEligibleVerifiedAccounts: 1,
        campaignCount: 1,
      }),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(text).toContain("4/4 bước hoàn tất")
    expect(text).toContain("1 TK tự động <60 giây")
    expect(text).toContain("1 đang gắn chiến dịch")

    // When all verified accounts are bound, primary CTA prioritizes /quan-ly/chien-dich
    const manageLink = doc.querySelector('a[href="/quan-ly/chien-dich"]')
    const createLink = doc.querySelector('a[href="/tao-chien-dich"]')
    expect(manageLink?.className).toContain("btn-primary")
    expect(manageLink?.textContent).toContain("Quản lý chiến dịch (1)")
    expect(createLink?.className).toContain("btn-secondary")
    assertNoBannedJargon(text)
  })

  it("omits all <60s and Tingee promises cleanly in Safe Mode (isRealtimeEnabled: false)", () => {
    const states: Array<{ label: string; metrics: Metrics; summary: AccountsWorkbenchSummary }> = [
      {
        label: "empty",
        metrics: makeMetrics(),
        summary: makeSummary(),
      },
      {
        label: "pending",
        metrics: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
        summary: makeSummary({ totalAccounts: 1, pendingCount: 1 }),
      },
      {
        label: "verified",
        metrics: makeMetrics({
          totalAccounts: 1,
          verifiedAccounts: 1,
          usableVerifiedAccounts: 1,
          readyToBindAccounts: 1,
          statementOnlyVerifiedAccounts: 1,
        }),
        summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, readyToBindCount: 1 }),
      },
    ]

    for (const stateCase of states) {
      const { text } = renderChecklist({
        summary: stateCase.summary,
        readiness: stateCase.metrics,
        realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      })

      expect(text, `Safe Mode (${stateCase.label}) must omit <60s`).not.toContain("<60")
      expect(text, `Safe Mode (${stateCase.label}) must omit 60 giây`).not.toContain("60 giây")
      expect(text, `Safe Mode (${stateCase.label}) must omit Tingee`).not.toContain("Tingee")
      expect(text, `Safe Mode (${stateCase.label}) must omit tài khoản định danh`).not.toContain("tài khoản định danh")
      expect(text).toContain(`${BANKS.length} ngân hàng NAPAS`)
      expect(text).toContain("CSV/Excel")
      expect(text).toContain("Give <no-reply@give.vn>")
      expect(text).not.toMatch(/gộp/i)
      assertNoBannedJargon(text)
    }

    const safeFirstAccount = buildFirstAccountInfoCopy(SAFE_MODE_TINGEE_SUMMARY)
    expect(safeFirstAccount.label.length).toBeGreaterThan(10)
    expect(safeFirstAccount.text).toContain("Give <no-reply@give.vn>")
    expect(safeFirstAccount.text).toContain("3 bước")
    expect(safeFirstAccount.text).toContain(`${BANKS.length} ngân hàng NAPAS`)
    expect(safeFirstAccount.text).not.toContain("<60")
    expect(safeFirstAccount.text).not.toContain("60 giây")
    expect(safeFirstAccount.text).not.toContain("Tingee")
    expect(safeFirstAccount.text).not.toContain("15 ngân hàng")
    expect(safeFirstAccount.text).not.toMatch(/gộp/i)
    assertNoBannedJargon(safeFirstAccount.text)
  })

  it("handles VA-only runtime configs cleanly without mentioning direct real-account banks", () => {
    const infoCopy = buildReconciliationInfoCopy(VA_ONLY_SUMMARY)
    expect(infoCopy.text).toContain("2 ngân hàng qua số tài khoản định danh")
    expect(infoCopy.text).toContain("MBBank")
    expect(infoCopy.text).toContain("Vietcombank (cá nhân)")
    expect(infoCopy.text).not.toContain("tài khoản thực")
    assertNoBannedJargon(infoCopy.text)
  })

  it("warns truthfully when verified accounts are temporarily unusable due to unverified organizer or legal-name drift", () => {
    const plan = buildOrganizerReadinessPlan({
      organizer: { ...VERIFIED_ORGANIZER, verification_status: "pending" },
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 0,
      }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })

    expect(plan.steps[1].status).toBe("warning")
    expect(plan.steps[1].statusLabel).toBe("Cần xử lý lại")
    expect(plan.steps[3].status).toBe("pending")
    expect(plan.nextAction.primary.href).toBe("#accounts-heading")

    // Auto-opens Decree 93 details when there is a danger item (e.g. parity mismatch)
    const { doc } = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, parityMismatchCount: 1 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })
    expect(doc.querySelector("details")?.hasAttribute("open")).toBe(true)
  })
})
