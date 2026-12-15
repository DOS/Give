import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { BANKS } from "@/lib/banks"
import { formatVnd } from "@/lib/format"

import { formatTransferBankLabel, TransferDetails } from "./TransferDetails"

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

describe("formatTransferBankLabel (DOS/Give#727, DOS/Give#17)", () => {
  it("formats known NAPAS bank BINs with human-readable short name and BIN", () => {
    expect(formatTransferBankLabel("970422")).toBe("MBBank (BIN 970422)")
    expect(formatTransferBankLabel("970407")).toBe("Techcombank (BIN 970407)")
    expect(formatTransferBankLabel("970436")).toBe("Vietcombank (BIN 970436)")
    expect(formatTransferBankLabel(" 970422 ")).toBe("MBBank (BIN 970422)")
  })

  it("supports every bank in the 47-bank NAPAS catalog", () => {
    for (const bank of BANKS) {
      expect(formatTransferBankLabel(bank.bin)).toBe(`${bank.shortName} (BIN ${bank.bin})`)
    }
  })

  it("falls back cleanly to the raw BIN for unknown codes and an em dash when blank", () => {
    expect(formatTransferBankLabel("999999")).toBe("999999")
    expect(formatTransferBankLabel(" 999999 ")).toBe("999999")
    expect(formatTransferBankLabel("")).toBe("—")
    expect(formatTransferBankLabel("   ")).toBe("—")
  })
})

describe("TransferDetails (DOS/Give#727, DOS/Give#17)", () => {
  it("renders human-readable bank name alongside BIN and preserves copyable transfer rows", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, BASE_PROPS))

    expect(html).toContain(">Ngân hàng</dt>")
    expect(html).not.toContain("Mã ngân hàng (BIN)")
    expect(html).toContain("MBBank (BIN 970422)")

    // Preserves copyable account number, account name, exact formatted VND amount, and reference code.
    expect(html).toContain("0123456789")
    expect(html).toContain("số tài khoản")
    expect(html).toContain("QUY BUA TRUA CHO EM")
    expect(html).toContain(formatVnd(250_000))
    expect(html).toContain("số tiền")
    expect(html).toContain("GVABCDEFG")
    expect(html).toContain("nội dung chuyển khoản")
  })

  it("renders Techcombank for BIN 970407", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, { ...BASE_PROPS, bankBin: "970407" }))

    expect(html).toContain("Techcombank (BIN 970407)")
  })

  it("falls back gracefully to the raw BIN when the bank BIN is unknown", () => {
    const html = renderToStaticMarkup(createElement(TransferDetails, { ...BASE_PROPS, bankBin: "999999" }))

    expect(html).toContain(">Ngân hàng</dt>")
    expect(html).toContain(">999999</span>")
    expect(html).not.toContain("(BIN 999999)")
  })
})
