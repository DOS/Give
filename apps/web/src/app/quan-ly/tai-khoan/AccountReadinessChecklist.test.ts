// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import {
  DECREE_93_ADVISORY_NOTE,
  type AccountsWorkbenchSummary,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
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
  buildMaskedBankAccountToastLabel,
  buildOrganizerNextStep,
  buildReconciliationInfoCopy,
} = await import("./AccountReadinessChecklist")

type Metrics = import("./AccountReadinessChecklist").AccountReadinessMetrics
type PendingPreview = import("./AccountReadinessChecklist").PendingVerificationPreview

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

const BANNED_JARGON = [
  "Virtual Account",
  "Zero-Custody",
  "webhook",
  "Master Merchant",
  "sub-merchant",
  "BIN",
  "1133",
  "Tingee",
  "NAPAS",
  "<60 giây",
  "dưới 60 giây",
  "đối soát tự động",
]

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
  pendingVerification = null,
  hasBindableCampaign,
  bindTargetHref,
  autoNotifyHref,
  showDecreeChecklist = true,
}: {
  organizer?: WorkbenchOrganizer
  summary?: AccountsWorkbenchSummary
  readiness?: Metrics
  realtimeSummary?: PublicTingeeRealtimeSummary
  pendingVerification?: PendingPreview | null
  hasBindableCampaign?: boolean
  bindTargetHref?: string
  autoNotifyHref?: string
  showDecreeChecklist?: boolean
}) {
  const html = renderToStaticMarkup(
    createElement(AccountReadinessChecklist, {
      organizer,
      summary,
      readiness,
      realtimeSummary,
      pendingVerification,
      hasBindableCampaign,
      bindTargetHref,
      autoNotifyHref,
      showDecreeChecklist,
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
  expect(text).not.toMatch(/gộp/i)
}

describe("AccountReadinessChecklist — state-driven Next-Step card (DOS/Give#1033)", () => {
  it("guides an empty organizer cleanly with zero KPI/monospace clutter and zero banned jargon", () => {
    const { doc, text } = renderChecklist({
      summary: makeSummary(),
      readiness: makeMetrics(),
      realtimeSummary: FULL_15_SUMMARY,
    })

    expect(text).toContain("Bước tiếp theo")
    expect(text).toContain("Khai báo tài khoản ngân hàng đầu tiên")
    expect(text).not.toContain("Tên pháp lý chuẩn hóa")

    const addAnchor = doc.querySelector('a[href="#new-account-heading"]')
    expect(addAnchor).not.toBeNull()
    expect(addAnchor?.textContent).toContain("Khai báo tài khoản mới")
    expect(doc.querySelector('a[href="/tao-chien-dich"]')).toBeNull()

    // Zero nested cards & Decree 93 advisory note preserved inside native <details>
    expect(doc.querySelector(".card .card")).toBeNull()
    expect(doc.querySelector("details")).not.toBeNull()
    expect(text).toContain("Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)")
    expect(text).toContain(DECREE_93_ADVISORY_NOTE)
    assertNoBannedJargon(text)
  })

  it("highlights 10.000 đ transfer, copyable RefCode, and clear status when pending verification (verified vs unverified organizer)", () => {
    const preview: PendingPreview = {
      accountId: "44444444-4444-4444-8444-444444444443",
      bankName: "ACB",
      accountNumber: "88881234",
      verificationCode: "GVVER003",
    }

    // Verified organizer -> finance review status
    const verifiedRender = renderChecklist({
      organizer: VERIFIED_ORGANIZER,
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: FULL_15_SUMMARY,
      pendingVerification: preview,
      showDecreeChecklist: false,
    })

    expect(verifiedRender.text).toMatch(/10\.000\s₫/)
    expect(verifiedRender.text).toContain("GVVER003")
    expect(verifiedRender.text).toContain("ACB")
    expect(verifiedRender.text).toContain("88881234")
    expect(verifiedRender.text).toContain("Chờ tài chính duyệt")
    expect(
      Array.from(verifiedRender.doc.querySelectorAll('button[type="button"]')).some((btn) =>
        btn.textContent?.includes("Sao chép")
      )
    ).toBe(true)
    expect(verifiedRender.doc.querySelector("details")).toBeNull()
    expect(verifiedRender.doc.querySelector(".card .card")).toBeNull()
    assertNoBannedJargon(verifiedRender.text)

    // Unverified organizer -> organizer profile verification status clearly differentiated
    const unverifiedRender = renderChecklist({
      organizer: { ...VERIFIED_ORGANIZER, verification_status: "pending" },
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      pendingVerification: preview,
      showDecreeChecklist: false,
    })

    expect(unverifiedRender.text).toContain("Chờ xác minh hồ sơ")
    expect(unverifiedRender.text).toContain("Hồ sơ người tổ chức của bạn đang chờ xác minh")
    expect(unverifiedRender.text).toMatch(/10\.000\s₫/)
    expect(unverifiedRender.text).toContain("GVVER003")
    assertNoBannedJargon(unverifiedRender.text)
  })

  it("shows 1-click 'Gắn tài khoản vào chiến dịch' jump CTA when verified and ready to bind", () => {
    const { doc, text } = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, readyToBindCount: 1 }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        readyToBindAccounts: 1,
        campaignCount: 1,
      }),
      realtimeSummary: FULL_15_SUMMARY,
      hasBindableCampaign: true,
      bindTargetHref: "#bind-account",
      showDecreeChecklist: false,
    })

    expect(text).toContain("Gắn tài khoản vào chiến dịch")
    expect(text).toContain("Sẵn sàng gắn")
    const bindAnchor = doc.querySelector('a[href="#bind-account"]')
    expect(bindAnchor).not.toBeNull()
    expect(bindAnchor?.className).toContain("btn-primary")
    expect(bindAnchor?.textContent).toContain("Gắn tài khoản vào chiến dịch")
    assertNoBannedJargon(text)

    // With 0 campaigns, directs to /tao-chien-dich cleanly with zero dead-end secondary bind CTA
    const noCampaignRender = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, readyToBindCount: 1 }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        readyToBindAccounts: 1,
        campaignCount: 0,
      }),
      realtimeSummary: FULL_15_SUMMARY,
      hasBindableCampaign: false,
      showDecreeChecklist: false,
    })
    const createLink = noCampaignRender.doc.querySelector('a[href="/tao-chien-dich"]')
    expect(createLink).not.toBeNull()
    expect(createLink?.className).toContain("btn-primary")
    expect(noCampaignRender.doc.querySelector('a[href="#accounts-heading"]')).toBeNull()
    assertNoBannedJargon(noCampaignRender.text)
  })

  it("shows calm readiness summary and optional 'Bật báo tiền tự động' prompt when active & bound and eligible", () => {
    // Eligible & unlinked -> shows optional "Bật báo tiền tự động" CTA
    const eligibleRender = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, boundActiveCount: 1 }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        boundActiveAccounts: 1,
        realtimeEligibleVerifiedAccounts: 1,
        realtimeLinkedAccounts: 0,
        campaignCount: 1,
      }),
      realtimeSummary: ACB_PILOT_SUMMARY,
      autoNotifyHref: "#auto-notify",
      showDecreeChecklist: false,
    })

    expect(eligibleRender.text).toContain("Tài khoản đã sẵn sàng nhận ủng hộ")
    const manageLink = eligibleRender.doc.querySelector('a[href="/quan-ly/chien-dich"]')
    expect(manageLink?.className).toContain("btn-primary")
    const autoNotifyAnchor = eligibleRender.doc.querySelector('a[href="#auto-notify"]')
    expect(autoNotifyAnchor).not.toBeNull()
    expect(autoNotifyAnchor?.textContent).toContain("Bật báo tiền tự động")
    assertNoBannedJargon(eligibleRender.text)

    // Already linked -> shows active auto-notify confirmation without prompt to enable again
    const linkedRender = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, boundActiveCount: 1 }),
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 1,
        boundActiveAccounts: 1,
        realtimeEligibleVerifiedAccounts: 1,
        realtimeLinkedAccounts: 1,
        campaignCount: 1,
      }),
      realtimeSummary: FULL_15_SUMMARY,
      showDecreeChecklist: false,
    })
    expect(linkedRender.text).toContain("Đang bật báo tiền tự động")
    expect(linkedRender.doc.querySelector('a[href="/quan-ly/chien-dich"]')?.className).toContain("btn-primary")
    expect(linkedRender.doc.querySelector('a[href="/tao-chien-dich"]')?.className).toContain("btn-secondary")
    assertNoBannedJargon(linkedRender.text)
  })

  it("omits all automatic-notification prompts cleanly in Safe Mode (isRealtimeEnabled: false)", () => {
    const states: Array<{ label: string; metrics: Metrics; summary: AccountsWorkbenchSummary }> = [
      { label: "empty", metrics: makeMetrics(), summary: makeSummary() },
      {
        label: "pending",
        metrics: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
        summary: makeSummary({ totalAccounts: 1, pendingCount: 1 }),
      },
      {
        label: "ready",
        metrics: makeMetrics({
          totalAccounts: 1,
          verifiedAccounts: 1,
          usableVerifiedAccounts: 1,
          readyToBindAccounts: 1,
          statementOnlyVerifiedAccounts: 1,
        }),
        summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, readyToBindCount: 1 }),
      },
      {
        label: "bound",
        metrics: makeMetrics({
          totalAccounts: 1,
          verifiedAccounts: 1,
          usableVerifiedAccounts: 1,
          boundActiveAccounts: 1,
          realtimeEligibleVerifiedAccounts: 1,
          campaignCount: 1,
        }),
        summary: makeSummary({ totalAccounts: 1, verifiedCount: 1, boundActiveCount: 1 }),
      },
    ]

    for (const stateCase of states) {
      const { text } = renderChecklist({
        summary: stateCase.summary,
        readiness: stateCase.metrics,
        realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      })

      expect(text, `Safe Mode (${stateCase.label}) must omit báo tiền tự động`).not.toContain("báo tiền tự động")
      expect(text, `Safe Mode (${stateCase.label}) must omit Báo tiền tự động`).not.toContain("Báo tiền tự động")
      assertNoBannedJargon(text)
    }

    const safeFirstAccount = buildFirstAccountInfoCopy(SAFE_MODE_TINGEE_SUMMARY)
    expect(safeFirstAccount.label.length).toBeGreaterThan(10)
    expect(safeFirstAccount.text).toMatch(/10\.000\s₫/)
    expect(safeFirstAccount.text).not.toContain("báo tiền tự động")
    assertNoBannedJargon(safeFirstAccount.text)

    const fullFirstAccount = buildFirstAccountInfoCopy(FULL_15_SUMMARY)
    const expectedTotal = TINGEE_BANKS.filter((b) => isTingeeLinkableBankBin(b.bankBin)).length
    expect(fullFirstAccount.text).toContain(`${expectedTotal} ngân hàng`)
    expect(fullFirstAccount.text).toContain("báo tiền tự động")
    assertNoBannedJargon(fullFirstAccount.text)

    const pilotReconcile = buildReconciliationInfoCopy(ACB_PILOT_SUMMARY)
    expect(pilotReconcile.text).toContain("ACB")
    expect(pilotReconcile.text).not.toContain("Vietcombank")
    assertNoBannedJargon(pilotReconcile.text)
  })

  it("warns truthfully when verified accounts are unusable and auto-opens Decree 93 details on danger", () => {
    const step = buildOrganizerNextStep({
      organizer: { ...VERIFIED_ORGANIZER, verification_status: "pending" },
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 0,
      }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })

    expect(step.state).toBe("needs_attention")
    expect(step.badgeLabel).toBe("Chờ xác minh hồ sơ")
    expect(step.primary?.href).toBe("#accounts-heading")

    const { doc } = renderChecklist({
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, parityMismatchCount: 1 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      showDecreeChecklist: true,
    })
    expect(doc.querySelector("details")?.hasAttribute("open")).toBe(true)

    // Blocked bound account (e.g. disabled or organizer unverified) must NEVER show green "active_bound"
    const blockedBoundUnverified = buildOrganizerNextStep({
      organizer: { ...VERIFIED_ORGANIZER, verification_status: "pending" },
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 1,
        usableVerifiedAccounts: 0,
        boundActiveAccounts: 1,
        boundBlockedAccounts: 1,
      }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })
    expect(blockedBoundUnverified.state).toBe("needs_attention")
    expect(blockedBoundUnverified.badgeLabel).toBe("Chờ xác minh hồ sơ")
    expect(blockedBoundUnverified.title).not.toContain("sẵn sàng nhận ủng hộ")

    const blockedBoundDisabled = buildOrganizerNextStep({
      organizer: VERIFIED_ORGANIZER,
      readiness: makeMetrics({
        totalAccounts: 1,
        verifiedAccounts: 0,
        usableVerifiedAccounts: 0,
        boundActiveAccounts: 1,
        boundBlockedAccounts: 1,
      }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })
    expect(blockedBoundDisabled.state).toBe("needs_attention")
    expect(blockedBoundDisabled.badgeTone).toBe("danger")
    expect(blockedBoundDisabled.primary?.href).toBe("#accounts-heading")

    // Rejected organizer differentiates from pending ("Cần cập nhật hồ sơ", danger)
    const rejectedOrgPendingAcc = buildOrganizerNextStep({
      organizer: { ...VERIFIED_ORGANIZER, verification_status: "rejected" },
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
    })
    expect(rejectedOrgPendingAcc.state).toBe("verify_pending")
    expect(rejectedOrgPendingAcc.badgeLabel).toBe("Cần cập nhật hồ sơ")
    expect(rejectedOrgPendingAcc.badgeTone).toBe("danger")
  })

  it("renders 1-tap min-h-11 print:hidden bank account CopyButton with masked global toastLabel alongside verificationCode CopyButton and guards null/blank/short account numbers (DOS/Give#1272, DOS/Give#1282)", async () => {
    expect(buildMaskedBankAccountToastLabel("ACB", "  88881234  ")).toBe("số tài khoản ACB (****1234)")
    expect(buildMaskedBankAccountToastLabel("MBBank", "2022")).toBe("số tài khoản MBBank")
    expect(buildMaskedBankAccountToastLabel("ACB", "12345")).toBe("số tài khoản ACB")
    expect(buildMaskedBankAccountToastLabel("ACB", "1234567")).toBe("số tài khoản ACB")
    expect(buildMaskedBankAccountToastLabel("ACB", "123")).toBe("số tài khoản ACB")
    expect(buildMaskedBankAccountToastLabel("", "0011012345678")).toBe("số tài khoản (****5678)")

    const withNumber = renderChecklist({
      organizer: VERIFIED_ORGANIZER,
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      pendingVerification: {
        accountId: "44444444-4444-4444-8444-444444444443",
        bankName: "ACB",
        accountNumber: "  88881234  ",
        verificationCode: "GVVER003",
      },
      showDecreeChecklist: false,
    })

    const buttons = Array.from(withNumber.doc.querySelectorAll('button[type="button"]'))
    const accountCopyBtn = buttons.find((btn) => btn.textContent?.includes("số tài khoản ACB 88881234"))
    const codeCopyBtn = buttons.find((btn) => btn.textContent?.includes("nội dung chuyển khoản xác minh"))

    expect(accountCopyBtn).toBeDefined()
    expect(accountCopyBtn?.textContent).toContain("Sao chép")
    expect(accountCopyBtn?.className).toContain("min-h-11")
    expect(accountCopyBtn?.className).toContain("print:hidden")
    expect(codeCopyBtn).toBeDefined()
    expect(codeCopyBtn?.className).toContain("min-h-11")
    expect(codeCopyBtn?.className).toContain("print:hidden")
    expect(withNumber.doc.querySelector(".card .card")).toBeNull()
    expect(withNumber.html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
    assertNoBannedJargon(withNumber.text)

    // Verify clicking the bank account CopyButton writes the exact trimmed account number to clipboard
    // while publishing ONLY the masked label to global Toast on both success and failure paths.
    const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const writeText = vi.fn(async () => undefined)
    const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    try {
      clearToasts()
      act(() => {
        root.render(
          createElement(AccountReadinessChecklist, {
            organizer: VERIFIED_ORGANIZER,
            summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
            readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
            realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
            pendingVerification: {
              accountId: "44444444-4444-4444-8444-444444444443",
              bankName: "ACB",
              accountNumber: "  88881234  ",
              verificationCode: "GVVER003",
            },
            showDecreeChecklist: false,
          })
        )
      })
      const liveAccountBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button[type="button"]')).find((btn) =>
        btn.textContent?.includes("số tài khoản ACB 88881234")
      )
      expect(liveAccountBtn).toBeDefined()
      await act(async () => {
        liveAccountBtn!.click()
      })
      expect(writeText).toHaveBeenCalledWith("88881234")
      const successToast = getToastsSnapshot().at(-1)
      expect(successToast).toMatchObject({
        title: "Đã sao chép số tài khoản ACB (****1234)",
        tone: "success",
      })
      expect(successToast?.title).not.toContain("88881234")

      clearToasts()
      writeText.mockRejectedValueOnce(new Error("Clipboard denied"))
      await act(async () => {
        liveAccountBtn!.click()
      })
      const dangerToast = getToastsSnapshot().at(-1)
      expect(dangerToast).toMatchObject({
        title: "Không sao chép được số tài khoản ACB (****1234)",
        tone: "danger",
      })
      expect(dangerToast?.title).not.toContain("88881234")

      // 4-digit charity account (e.g. MBBank 4-digit) must NEVER leak its full number into global Toast
      clearToasts()
      writeText.mockClear()
      act(() => {
        root.render(
          createElement(AccountReadinessChecklist, {
            organizer: VERIFIED_ORGANIZER,
            summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
            readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
            realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
            pendingVerification: {
              accountId: "44444444-4444-4444-8444-444444444449",
              bankName: "MBBank",
              accountNumber: "2022",
              verificationCode: "GVVER004",
            },
            showDecreeChecklist: false,
          })
        )
      })
      const shortAccountBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button[type="button"]')).find(
        (btn) => btn.textContent?.includes("số tài khoản MBBank 2022")
      )
      expect(shortAccountBtn).toBeDefined()
      await act(async () => {
        shortAccountBtn!.click()
      })
      expect(writeText).toHaveBeenCalledWith("2022")
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Đã sao chép số tài khoản MBBank",
        tone: "success",
      })
      expect(getToastsSnapshot().at(-1)?.title).not.toContain("2022")

      clearToasts()
      writeText.mockRejectedValueOnce(new Error("Clipboard denied"))
      await act(async () => {
        shortAccountBtn!.click()
      })
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Không sao chép được số tài khoản MBBank",
        tone: "danger",
      })
      expect(getToastsSnapshot().at(-1)?.title).not.toContain("2022")
    } finally {
      act(() => root.unmount())
      host.remove()
      clearToasts()
      if (originalClipboardDescriptor) {
        Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
      ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = prevActEnv
    }

    for (const blankNumber of [null, "", "   "]) {
      const blankRender = renderChecklist({
        organizer: VERIFIED_ORGANIZER,
        summary: makeSummary({ totalAccounts: 1, pendingCount: 1, pendingSlotsRemaining: 2 }),
        readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
        realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
        pendingVerification: {
          accountId: "44444444-4444-4444-8444-444444444443",
          bankName: "ACB",
          accountNumber: blankNumber,
          verificationCode: "GVVER003",
        },
        showDecreeChecklist: false,
      })
      const blankButtons = Array.from(blankRender.doc.querySelectorAll('button[type="button"]'))
      expect(blankButtons.some((btn) => btn.textContent?.includes("số tài khoản"))).toBe(false)
      expect(blankButtons.some((btn) => btn.textContent?.includes("nội dung chuyển khoản xác minh"))).toBe(true)
      expect(blankRender.text).toContain("ACB")
      expect(blankRender.text).not.toContain("ACB ·")
      assertNoBannedJargon(blankRender.text)
    }
  })

  it("wraps next-step status, Decree 93 summary, and checklist item badges inside min-w-0 containers (DOS/Give#1359)", () => {
    const { doc } = renderChecklist({
      organizer: VERIFIED_ORGANIZER,
      summary: makeSummary({ totalAccounts: 1, pendingCount: 1, parityMismatchCount: 1 }),
      readiness: makeMetrics({ totalAccounts: 1, pendingAccounts: 1 }),
      realtimeSummary: SAFE_MODE_TINGEE_SUMMARY,
      showDecreeChecklist: true,
    })

    const badges = Array.from(doc.querySelectorAll("span.rounded.font-semibold"))
    expect(badges.length).toBeGreaterThanOrEqual(3)
    for (const badge of badges) {
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })
})
