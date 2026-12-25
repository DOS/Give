// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import { BANKS } from "@/lib/banks"
import { formatVnd } from "@/lib/format"

import { formatFullTransferDetails, formatTransferBankLabel, TransferDetails } from "./TransferDetails"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const BASE_PROPS = {
  svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10" /></svg>',
  filename: "give-GVABCDEFG.png",
  qrCaption: "Mã hiển thị tới 12:00.",
  bankBin: "970422",
  accountNumber: "0123456789",
  accountName: "QUY BUA TRUA CHO EM",
  amount: 250_000,
  reference: "GVABCDEFG",
  footnote: "Giữ nguyên nội dung chuyển khoản.",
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

describe("formatTransferBankLabel (DOS/Give#727, DOS/Give#17, DOS/Give#1049)", () => {
  it("formats known NAPAS bank BINs as friendly Vietnamese bank names without BIN suffix", () => {
    expect(formatTransferBankLabel("970422")).toBe("MBBank")
    expect(formatTransferBankLabel("970407")).toBe("Techcombank")
    expect(formatTransferBankLabel("970436")).toBe("Vietcombank")
    expect(formatTransferBankLabel(" 970422 ")).toBe("MBBank")
  })

  it("supports every bank in the 47-bank NAPAS catalog without exposing BIN jargon", () => {
    for (const bank of BANKS) {
      const formatted = formatTransferBankLabel(bank.bin)
      expect(formatted).toBe(bank.shortName)
      expect(formatted).not.toContain("BIN")
    }
  })

  it("falls back cleanly to the raw BIN for unknown codes and an em dash when blank", () => {
    expect(formatTransferBankLabel("999999")).toBe("999999")
    expect(formatTransferBankLabel(" 999999 ")).toBe("999999")
    expect(formatTransferBankLabel("")).toBe("—")
    expect(formatTransferBankLabel("   ")).toBe("—")
  })
})

describe("TransferDetails (DOS/Give#727, DOS/Give#17, DOS/Give#796, DOS/Give#1049)", () => {
  it("renders friendly bank name with zero BIN jargon, 3-step mobile QR guide, and all 5 copyable transfer rows", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, BASE_PROPS))

    expect(html).toContain(">Ngân hàng</dt>")
    expect(html).not.toContain("Mã ngân hàng (BIN)")
    expect(html).not.toMatch(/\bBIN\b/)
    expect(html).toContain(">MBBank</span>")
    expect(html).toContain("Sao chép đủ thông tin")

    // Compact 3-step mobile guide sits directly beneath the save/share QR action.
    expect(html).toContain("data-mobile-qr-guide")
    expect(html).toContain("Lưu ảnh QR")
    expect(html).toContain("Mở app ngân hàng chọn Quét từ thư viện ảnh")
    expect(html).toContain("Giữ nguyên nội dung")
    const saveButtonIdx = html.indexOf("data-save-qr-download")
    const guideIdx = html.indexOf("data-mobile-qr-guide")
    expect(saveButtonIdx).toBeGreaterThan(-1)
    expect(guideIdx).toBeGreaterThan(saveButtonIdx)

    // Preserves copyable account number, account name, exact formatted VND amount, and reference code.
    expect(html).toContain("0123456789")
    expect(html).toContain("số tài khoản")
    expect(html).toContain("QUY BUA TRUA CHO EM")
    expect(html).toContain(formatVnd(250_000))
    expect(html).toContain("số tiền")
    expect(html).toContain("GVABCDEFG")
    expect(html).toContain("nội dung chuyển khoản")
  })

  it("renders Techcombank for BIN 970407 without BIN suffix", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, { ...BASE_PROPS, bankBin: "970407" }))

    expect(html).toContain(">Techcombank</span>")
    expect(html).not.toMatch(/\bBIN\b/)
  })

  it("falls back to GV… placeholder in the 3-step mobile guide if reference is blank", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, { ...BASE_PROPS, reference: "   " }))

    expect(html).toContain("data-mobile-qr-guide")
    expect(html).toContain("GV…")
  })

  it("falls back gracefully to the raw BIN when the bank BIN is unknown", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, { ...BASE_PROPS, bankBin: "999999" }))

    expect(html).toContain(">Ngân hàng</dt>")
    expect(html).toContain(">999999</span>")
    expect(html).not.toContain("(BIN 999999)")
  })

  it("formats and copies all 5 transfer details in 1 tap with accessible confirmation feedback (DOS/Give#796)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const expectedText = [
      "Ngân hàng: MBBank",
      "Số tài khoản: 0123456789",
      "Chủ tài khoản: QUY BUA TRUA CHO EM",
      `Số tiền: ${formatVnd(250_000)}`,
      "Nội dung chuyển khoản: GVABCDEFG",
    ].join("\n")

    expect(formatFullTransferDetails(BASE_PROPS)).toBe(expectedText)
    expect(expectedText).not.toMatch(/\bBIN\b/)

    const writeText = vi.fn(async (_value: string) => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root!.render(createElement(TransferDetails, BASE_PROPS))
    })

    const copyAllBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("Sao chép đủ thông tin")
    )!
    expect(copyAllBtn).toBeDefined()
    expect(copyAllBtn.className).toContain("btn-secondary")

    await act(async () => {
      copyAllBtn.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(expectedText)
    expect(copyAllBtn.querySelector('[aria-live="polite"]')?.textContent).toBe("Đã chép")
  })

  it("shows a plain-Vietnamese InfoTip with zero jargon when isAutomatedReceivingNumber is true (DOS/Give#863)", () => {
    const standardHtml = renderToStaticMarkup(createElement(TransferDetails, BASE_PROPS))
    expect(standardHtml).not.toContain('data-slot="infotip"')

    const automatedHtml = renderToStaticMarkup(
      createElement(TransferDetails, {
        ...BASE_PROPS,
        accountNumber: "VQR963388001",
        isAutomatedReceivingNumber: true,
      })
    )
    expect(automatedHtml).toContain("VQR963388001")
    expect(automatedHtml).toContain('data-slot="infotip"')
    expect(automatedHtml).toContain("Giải thích số tài khoản nhận xác nhận tự động")
    expect(automatedHtml).toContain("QUY BUA TRUA CHO EM")
    expect(automatedHtml).toContain("Give không giữ tiền")
    for (const banned of ["Virtual Account", "Zero-Custody", "webhook", "1133", "API"]) {
      expect(automatedHtml).not.toContain(banned)
    }
    expect(automatedHtml).not.toMatch(/\bVA\b/)
  })

  it("hides all CopyButtons in print and keeps bank-account copy toasts free of raw account digits (DOS/Give#1311)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async (_value: string) => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    try {
      container = document.createElement("div")
      document.body.append(container)
      root = createRoot(container)
      act(() => {
        root!.render(createElement(TransferDetails, BASE_PROPS))
      })

      const copyButtons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((btn) =>
        btn.textContent?.includes("Sao chép")
      )
      expect(copyButtons).toHaveLength(4)
      for (const btn of copyButtons) {
        expect(btn.className).toContain("print:hidden")
      }

      const accountCopyBtn = copyButtons.find((btn) => btn.textContent?.includes("số tài khoản"))!
      expect(accountCopyBtn).toBeDefined()
      await act(async () => {
        accountCopyBtn.click()
        await Promise.resolve()
      })

      expect(writeText).toHaveBeenCalledWith("0123456789")
      const accountToast = getToastsSnapshot().at(-1)
      expect(accountToast?.title).toBe("Đã sao chép số tài khoản")
      expect(accountToast?.title).not.toContain("0123456789")
      expect(accountToast?.title).not.toContain("6789")

      const copyAllBtn = copyButtons.find((btn) => btn.textContent?.includes("Sao chép đủ thông tin"))!
      expect(copyAllBtn).toBeDefined()
      await act(async () => {
        copyAllBtn.click()
        await Promise.resolve()
      })

      const copyAllToast = getToastsSnapshot().at(-1)
      expect(copyAllToast?.title).toBe("Đã sao chép")
      expect(copyAllToast?.title).not.toContain("0123456789")
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })
})
