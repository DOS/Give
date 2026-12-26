// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ActionResult } from "@/lib/errors"
import type { OrganizerTingeeLink, TingeeUiConfig } from "@/lib/tingee-links"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { TingeeLinkPanel, type TingeeLinkPanelProps } from "./TingeeLinkPanel"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SAFE_MODE_CONFIG: TingeeUiConfig = { configured: false, enabledBankBins: [] }
const ENABLED_CONFIG: TingeeUiConfig = { configured: true, enabledBankBins: ["970416"] }

function makeLink(status: OrganizerTingeeLink["status"]): OrganizerTingeeLink {
  return {
    id: "77777777-7777-4777-8777-777777777771",
    receiving_account_id: "44444444-4444-4444-8444-444444444441",
    bank_bin: "970416",
    account_number: "11223344",
    va_account_number: "",
    link_mode: "real_account",
    notifies_debit: true,
    status,
    linked_at: status === "active" ? "2026-12-17T08:00:00.000Z" : null,
    unlinked_at: status === "unlinked" ? "2026-12-17T09:00:00.000Z" : null,
    created_at: "2026-12-17T07:55:00.000Z",
  }
}

function makeProps(overrides: Partial<TingeeLinkPanelProps> = {}): TingeeLinkPanelProps {
  return {
    bankBin: "970416",
    bankName: "ACB",
    isCrypto: false,
    isVerifiedAndUsable: true,
    link: null,
    tingeeUiConfig: SAFE_MODE_CONFIG,
    startAction: vi.fn(async () => ({ ok: false as const, message: "disabled" })),
    unlinkAction: vi.fn(async () => ({ ok: true as const, message: "Đã ngắt kết nối tự động." })),
    ...overrides,
  }
}

describe("TingeeLinkPanel Safe Mode behavior (DOS/Give#25)", () => {
  let container: HTMLDivElement | null = null
  let root: Root | null = null
  let restorePolyfills: (() => void) | null = null

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
  })

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount()
      })
      root = null
    }
    container?.remove()
    container = null
    restorePolyfills?.()
    restorePolyfills = null
    globalThis.IS_REACT_ACT_ENVIRONMENT = false
  })

  it("returns null when !configured and there is no active or pending link", () => {
    for (const props of [
      makeProps({ isVerifiedAndUsable: true, link: null }),
      makeProps({ isVerifiedAndUsable: false, link: null }),
      makeProps({ isVerifiedAndUsable: true, link: makeLink("failed") }),
      makeProps({ isVerifiedAndUsable: true, link: makeLink("unlinked") }),
    ]) {
      expect(renderToStaticMarkup(createElement(TingeeLinkPanel, props))).toBe("")
    }
  })

  it("still renders unlink control when !configured with an active link", () => {
    const html = renderToStaticMarkup(createElement(TingeeLinkPanel, makeProps({ link: makeLink("active") })))
    expect(html).toContain("Báo tiền tự động")
    expect(html).not.toContain("(Tingee)")
    expect(html).toContain("Đã bật báo tiền tự động")
    expect(html).toContain("Ngắt kết nối tự động")
  })

  it("still renders cancel control without restart button when !configured with a pending link", () => {
    const html = renderToStaticMarkup(createElement(TingeeLinkPanel, makeProps({ link: makeLink("pending") })))
    expect(html).toContain("Báo tiền tự động")
    expect(html).not.toContain("(Tingee)")
    expect(html).toContain("Đang chờ xác nhận ngân hàng")
    expect(html).toContain("Hủy kết nối đang chờ")
    expect(html).not.toContain("Mở lại trang xác nhận ngân hàng")
  })

  it("keeps unlink confirmation notice visible after unlinking an active link in Safe Mode", async () => {
    restorePolyfills = installRadixDomPolyfills()
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)

    const unlinkMessage = "Đã ngắt kết nối tự động. Tài khoản tiếp tục dùng hình thức tải sao kê ngân hàng."
    const unlinkAction = vi.fn<(_: ActionResult, __: FormData) => Promise<ActionResult>>(async () => ({
      ok: true,
      message: unlinkMessage,
    }))
    const baseProps = makeProps({
      isVerifiedAndUsable: false,
      link: makeLink("active"),
      unlinkAction,
    })

    await act(async () => {
      root!.render(createElement(TingeeLinkPanel, baseProps))
    })

    const openModalButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Ngắt kết nối tự động")
    )
    expect(openModalButton).toBeDefined()

    await act(async () => {
      openModalButton!.click()
    })

    const submitButton = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button[type="submit"]')).find(
      (btn) => btn.textContent?.includes("Ngắt kết nối tự động")
    )
    expect(submitButton).toBeDefined()

    await act(async () => {
      submitButton!.click()
    })

    expect(unlinkAction).toHaveBeenCalledTimes(1)

    // Re-render with link=null as happens after revalidatePath("/quan-ly/tai-khoan").
    await act(async () => {
      root!.render(createElement(TingeeLinkPanel, { ...baseProps, link: null }))
    })

    expect(container.textContent).toContain(unlinkMessage)
    expect(container.textContent).toContain("Tính năng báo tiền tự động hiện chưa bật")
    expect(container.textContent).not.toContain("Sau khi tài khoản và hồ sơ người tổ chức được xác minh")
  })

  it("renders onboarding prompt normally when configured is true", () => {
    const html = renderToStaticMarkup(
      createElement(TingeeLinkPanel, makeProps({ tingeeUiConfig: ENABLED_CONFIG, link: null }))
    )
    expect(html).toContain("Báo tiền tự động")
    expect(html).not.toContain("(Tingee)")
    expect(html).not.toContain("Tingee")
  })

  it("renders plain-Vietnamese phone guidance with link to /tao-chien-dich when needsValidPhone is true (DOS/Give#862)", () => {
    const html = renderToStaticMarkup(
      createElement(
        TingeeLinkPanel,
        makeProps({
          tingeeUiConfig: { ...ENABLED_CONFIG, needsValidPhone: true },
          link: null,
        })
      )
    )
    expect(html).toContain("Cần thêm số điện thoại")
    expect(html).toContain("số điện thoại di động Việt Nam hợp lệ")
    expect(html).toContain('href="/tao-chien-dich"')
    expect(html).not.toContain(">Bật báo tiền tự động<")
  })

  it("renders dynamic enabled-bank copy, VA receiving-number InfoTip, and personal-only guards for VCB/VPBank with zero jargon (DOS/Give#863)", () => {
    const multiConfig: TingeeUiConfig = {
      configured: true,
      enabledBankBins: ["970422", "970418", "970436", "970432"],
    }

    // Non-enabled bank (Techcombank) dynamically lists the enabled bank names (no hardcoded ACB)
    const tcbHtml = renderToStaticMarkup(
      createElement(
        TingeeLinkPanel,
        makeProps({
          bankBin: "970407",
          bankName: "Techcombank",
          tingeeUiConfig: multiConfig,
          link: null,
        })
      )
    )
    expect(tcbHtml).toContain("MBBank, BIDV, Vietcombank, VPBank")
    expect(tcbHtml).not.toContain("ACB")

    // VCB disables business & HKD options and renders plain-Vietnamese personal-only + VA InfoTips
    const vcbHtml = renderToStaticMarkup(
      createElement(
        TingeeLinkPanel,
        makeProps({
          bankBin: "970436",
          bankName: "Vietcombank",
          tingeeUiConfig: multiConfig,
          link: null,
        })
      )
    )
    expect(vcbHtml).toContain("Bật báo tiền tự động")
    expect(vcbHtml).toContain('value="business-account" disabled=""')
    expect(vcbHtml).toContain('value="business-household-account" disabled=""')
    expect(vcbHtml).toContain("Với Vietcombank, báo tiền tự động hiện chỉ hỗ trợ tài khoản cá nhân.")
    expect(vcbHtml).toContain("ngân hàng sẽ cấp một số tài khoản nhận riêng")
    expect(vcbHtml).toContain("Give không giữ tiền")

    // Active VA link displays automated receiving number with InfoTip
    const activeVaLink: OrganizerTingeeLink = {
      ...makeLink("active"),
      bank_bin: "970422",
      account_number: "0123456789",
      va_account_number: "VQR963388007",
      link_mode: "va",
      notifies_debit: false,
    }
    const activeVaHtml = renderToStaticMarkup(
      createElement(
        TingeeLinkPanel,
        makeProps({
          bankBin: "970422",
          bankName: "MBBank",
          tingeeUiConfig: multiConfig,
          link: activeVaLink,
        })
      )
    )
    expect(activeVaHtml).toContain("Số nhận tự động:")
    expect(activeVaHtml).toContain("VQR963388007")
    expect(activeVaHtml).toContain("Giải thích số tài khoản nhận xác nhận tự động")

    for (const html of [tcbHtml, vcbHtml, activeVaHtml]) {
      for (const banned of [
        "Virtual Account",
        "Zero-Custody",
        "webhook",
        "1133",
        "API",
        "Master Merchant",
        "Tingee",
        "NAPAS",
      ]) {
        expect(html).not.toContain(banned)
      }
      expect(html).not.toMatch(/\bVA\b/)
    }
  })

  it("wraps long pending, failed, and ACB debit badges cleanly on narrow cards (DOS/Give#1325)", () => {
    const parseHtml = (html: string) => {
      const host = document.createElement("div")
      host.innerHTML = html
      return host
    }

    const assertWraps = (badge: Element | undefined) => {
      expect(badge).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
    }

    const pendingRoot = parseHtml(
      renderToStaticMarkup(createElement(TingeeLinkPanel, makeProps({ link: makeLink("pending") })))
    )
    const pendingBadge = Array.from(pendingRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Đang chờ xác nhận ngân hàng"
    )
    assertWraps(pendingBadge)
    expect(pendingBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const failedRoot = parseHtml(
      renderToStaticMarkup(
        createElement(TingeeLinkPanel, makeProps({ tingeeUiConfig: ENABLED_CONFIG, link: makeLink("failed") }))
      )
    )
    const failedBadge = Array.from(failedRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Kết nối không khớp — cần thử lại"
    )
    assertWraps(failedBadge)
    expect(failedBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const activeRoot = parseHtml(
      renderToStaticMarkup(createElement(TingeeLinkPanel, makeProps({ link: makeLink("active") })))
    )
    const acbDebitBadge = Array.from(activeRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Tự động ghi nhận cả tiền ra (ACB)"
    )
    assertWraps(acbDebitBadge)
    expect(acbDebitBadge!.className.split(/\s+/)).toContain("min-w-0")
    expect(acbDebitBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["min-w-0", "max-w-full"])
    )
    expect(acbDebitBadge!.parentElement?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // Remaining active, fallback, phone-required, and inactive multi-word badges also wrap cleanly (DOS/Give#1359)
    const activeStatusBadge = Array.from(activeRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Đã bật báo tiền tự động"
    )
    assertWraps(activeStatusBadge)
    expect(activeStatusBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const phoneRoot = parseHtml(
      renderToStaticMarkup(
        createElement(
          TingeeLinkPanel,
          makeProps({
            tingeeUiConfig: { ...ENABLED_CONFIG, needsValidPhone: true },
          })
        )
      )
    )
    const phoneBadge = Array.from(phoneRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Cần thêm số điện thoại"
    )
    assertWraps(phoneBadge)
    expect(phoneBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const statementOnlyRoot = parseHtml(
      renderToStaticMarkup(
        createElement(
          TingeeLinkPanel,
          makeProps({ bankBin: "970407", bankName: "Techcombank", tingeeUiConfig: ENABLED_CONFIG })
        )
      )
    )
    const statementBadge = Array.from(statementOnlyRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Dùng tải sao kê"
    )
    assertWraps(statementBadge)
    expect(statementBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const inactiveRoot = parseHtml(
      renderToStaticMarkup(createElement(TingeeLinkPanel, makeProps({ tingeeUiConfig: ENABLED_CONFIG })))
    )
    const inactiveBadge = Array.from(inactiveRoot.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Chưa bật"
    )
    assertWraps(inactiveBadge)
    expect(inactiveBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
  })
})
