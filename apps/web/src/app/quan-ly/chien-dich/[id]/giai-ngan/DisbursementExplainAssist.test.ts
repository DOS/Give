// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { DISBURSEMENT_CATEGORIES } from "@/lib/statement"

import {
  detectDisbursementPii,
  detectTextPiiKinds,
  DISBURSEMENT_QUICK_TEMPLATES,
  DisbursementExplainAssist,
} from "./DisbursementExplainAssist"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const ID_PREFIX = "tx-33333333-3333-4333-8333-333333333333"

let container: HTMLDivElement
let root: Root

function mountExplainFormFixture() {
  const form = document.createElement("form")

  const purpose = document.createElement("textarea")
  purpose.id = `${ID_PREFIX}-purpose`
  purpose.name = "purpose"

  const category = document.createElement("select")
  category.id = `${ID_PREFIX}-category`
  category.name = "category"
  const emptyOpt = document.createElement("option")
  emptyOpt.value = ""
  category.append(emptyOpt)
  for (const [value, label] of Object.entries(DISBURSEMENT_CATEGORIES)) {
    const opt = document.createElement("option")
    opt.value = value
    opt.textContent = label
    category.append(opt)
  }

  const recipient = document.createElement("input")
  recipient.id = `${ID_PREFIX}-recipient`
  recipient.name = "recipient"

  const assistHost = document.createElement("div")
  form.append(purpose, assistHost, category, recipient)
  container.append(form)

  root = createRoot(assistHost)
  act(() => {
    root.render(createElement(DisbursementExplainAssist, { idPrefix: ID_PREFIX }))
  })

  return { form, purpose, category, recipient, assistHost }
}

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    el.value = value
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  container.remove()
})

describe("detectTextPiiKinds & detectDisbursementPii (Decree 13 browser-local guard)", () => {
  it("flags Vietnamese mobile phones, international +84 phones, and labeled or grouped/bracketed landlines", () => {
    expect(detectTextPiiKinds("Gọi 0912345678 để nhận hàng")).toEqual(["phone"])
    expect(detectTextPiiKinds("Liên hệ 0912.345.678")).toEqual(["phone"])
    expect(detectTextPiiKinds("Hotline +84 912 345 678")).toEqual(["phone"])
    expect(detectTextPiiKinds("SĐT: 02438123456")).toEqual(["phone"])
    expect(detectTextPiiKinds("Gọi 024 3812 3456")).toEqual(["phone"])
    expect(detectTextPiiKinds("Văn phòng (024) 3812 3456")).toEqual(["phone"])
  })

  it("flags 12-digit CCCD, labeled CMND/CCCD, trailing punctuation, and grouped digits", () => {
    expect(detectTextPiiKinds("CCCD 001203045678 của người nhận")).toEqual(["cccd"])
    expect(detectTextPiiKinds("Số 001203045678")).toEqual(["cccd"])
    expect(detectTextPiiKinds("CMND 123456789")).toEqual(["cccd"])
    expect(detectTextPiiKinds("CCCD số 001203045678, xã A")).toEqual(["cccd"])
    expect(detectTextPiiKinds("0012 0304 5678")).toEqual(["cccd"])
  })

  it("flags bank account numbers (including trailing punctuation and grouped digits) and standalone 9-digit CMND", () => {
    expect(detectTextPiiKinds("Chuyển STK 19034567890123")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Tài khoản 19034567890123.")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK 1903 4567 8901 23")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Số 123456789.")).toEqual(["bank_account"])
  })

  it("ships complete Vietnamese quick-fill templates without unfinished ellipsis placeholders", () => {
    for (const template of DISBURSEMENT_QUICK_TEMPLATES) {
      expect(template.purpose).not.toContain("...")
    }
  })

  it("flags email addresses", () => {
    expect(detectTextPiiKinds("Gửi hóa đơn về nguyen.van.a@gmail.com")).toEqual(["email"])
    expect(detectTextPiiKinds("ketoan+give@donvi.vn")).toEqual(["email"])
  })

  it("does not false-positive on safe disbursement notes, VND amounts, dates, GV codes, or already-masked tokens", () => {
    expect(detectTextPiiKinds("Mua 200 bộ sách giáo khoa lớp 3 (1.500.000 đ) ngày 20/12/2026")).toEqual([])
    expect(detectTextPiiKinds("Chi phí vận chuyển đợt 1, hóa đơn 012345, tổng 25,000,000 VND")).toEqual([])
    expect(detectTextPiiKinds("Hoàn tiền mã GV-DEMO-AB12 cho tài khoản ****1234 lúc 14:30")).toEqual([])
    expect(detectTextPiiKinds("Đợt giải ngân 01/11/2026-15/11/2026")).toEqual([])
    expect(detectTextPiiKinds("")).toEqual([])
  })

  it("does not false-positive on unformatted >=100M VND amounts with currency units (DOS/Give#1213)", () => {
    expect(detectTextPiiKinds("Thanh toán 150000000 đ mua vật tư")).toEqual([])
    expect(detectTextPiiKinds("Chi 150000000đ cho đợt 1")).toEqual([])
    expect(detectTextPiiKinds("150000000 VND")).toEqual([])
    expect(detectTextPiiKinds("150000000VND")).toEqual([])
    expect(detectTextPiiKinds("Thanh toán 150000000 vnđ.")).toEqual([])
    expect(detectTextPiiKinds("200000000 đồng")).toEqual([])
    expect(detectTextPiiKinds("150000000 ₫")).toEqual([])
    expect(detectTextPiiKinds("120000000₫")).toEqual([])
    expect(detectTextPiiKinds("Tổng chi (150000000 đ/đợt) từ tài khoản quỹ 200000000 đồng")).toEqual([])
    expect(detectTextPiiKinds("Đợt 01 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Ngày 20/05 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Lúc 14:00 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Phí ngân hàng 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("100\u00a0MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("File 2.5 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Gói 100-200 MB 150000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Giải ngân 84900000000 đ")).toEqual([])
    expect(detectTextPiiKinds("Quỹ 842000000000 VND")).toEqual([])
  })

  it("still flags bare bank-prefixed 9–12 digit numbers followed by currency (DOS/Give#1224, DOS/Give#1236, DOS/Give#1247)", () => {
    expect(detectTextPiiKinds("Vietcombank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("VCB: 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngân hàng BIDV 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Chuyển MB Bank 1023456789 đồng")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("MB Bank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Đợt 2 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Đợt 1\nMB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngày 20/05 MB 1023456789 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK MB 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("VP Bank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Ngan hang ACB: 1023456789₫")).toEqual(["bank_account"])
  })

  it("still flags PII-labeled numbers, leading-zero CCCD/phones, and non-currency suffixes next to >=100M digit runs (DOS/Give#1213)", () => {
    expect(detectTextPiiKinds("STK 150000000 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("TK: 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("số TK 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("tài khoản 150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("ACC 150000000 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("CCCD 001203045678 đ")).toEqual(["cccd"])
    expect(detectTextPiiKinds("CMND 150000000 đ")).toEqual(["cccd"])
    expect(detectTextPiiKinds("SĐT 150000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("ĐT: 150000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("TEL 150000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("PHONE 150000000 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("0912345678 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("001203045678 đ")).toEqual(["cccd"])
    expect(detectTextPiiKinds("+84912345678 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("+84 912345678 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("84912345678 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("842438123456 đ")).toEqual(["phone"])
    expect(detectTextPiiKinds("STK 1903 456789012 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK Vietcombank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK Vietcombank, 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK VCB: 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("TK Vietcombank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("TK: Vietcombank 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Tài khoản VCB: 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Tài khoản: VCB 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Tài khoản ngân hàng 1023456789 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("001 203045678 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Techcombank 19034567890123 VND")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("STK 1903-150000000 đ")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("150000000 địa chỉ xã A")).toEqual(["bank_account"])
    expect(detectTextPiiKinds("Chuyển 150000000 đ cho SĐT 0912345678")).toEqual(["phone"])
  })

  it("reports PII separately per field (purpose and recipient) without leaking already-masked tokens", () => {
    const matches = detectDisbursementPii({
      purpose: "Chuyển TK ****1234 gọi 0912345678",
      recipient: "Anh A (anh.a@example.vn) CCCD 001203045678",
    })
    expect(matches).toEqual([
      { field: "purpose", fieldLabel: "Mục đích", kinds: ["phone"] },
      { field: "recipient", fieldLabel: "Người nhận", kinds: ["cccd", "email"] },
    ])
  })
})

describe("DisbursementExplainAssist DOM interactions & design invariants (DOS/Give#1200)", () => {
  it("renders 4 everyday-Vietnamese quick-fill chips with type='button' and >=44px touch targets", () => {
    const { assistHost } = mountExplainFormFixture()
    const chips = assistHost.querySelectorAll<HTMLButtonElement>("[data-quick-fill-chip]")
    expect(chips.length).toBe(4)
    for (const chip of chips) {
      expect(chip.type).toBe("button")
      expect(chip.className).toContain("min-h-11")
    }
    expect(assistHost.querySelector("[data-disbursement-pii-warning]")).toBeNull()
  })

  it("populates purpose and matching category in 1 click when empty, and allows switching between templates cleanly", () => {
    const { purpose, category, assistHost } = mountExplainFormFixture()

    const suppliesChip = assistHost.querySelector<HTMLButtonElement>('[data-quick-fill-chip="supplies"]')
    act(() => {
      suppliesChip?.click()
    })
    expect(purpose.value).toBe(DISBURSEMENT_QUICK_TEMPLATES[0].purpose)
    expect(category.value).toBe("goods")
    expect(suppliesChip?.getAttribute("aria-pressed")).toBe("true")

    const logisticsChip = assistHost.querySelector<HTMLButtonElement>('[data-quick-fill-chip="logistics"]')
    act(() => {
      logisticsChip?.click()
    })
    expect(purpose.value).toBe(DISBURSEMENT_QUICK_TEMPLATES[2].purpose)
    expect(category.value).toBe("logistics")
    expect(logisticsChip?.getAttribute("aria-pressed")).toBe("true")
  })

  it("preserves manual category selection when switching templates", () => {
    const { category, assistHost } = mountExplainFormFixture()
    act(() => {
      category.value = "other"
      category.dispatchEvent(new Event("change", { bubbles: true }))
    })

    const aidChip = assistHost.querySelector<HTMLButtonElement>('[data-quick-fill-chip="beneficiary_aid"]')
    act(() => {
      aidChip?.click()
    })
    expect(category.value).toBe("other")
  })

  it("does not silently overwrite custom user text in purpose; asks inline confirmation first", () => {
    const { purpose, assistHost } = mountExplainFormFixture()
    const customText = "Mua 50 thùng mì tôm và sữa cho xã A"
    typeInto(purpose, customText)

    const vendorChip = assistHost.querySelector<HTMLButtonElement>('[data-quick-fill-chip="vendor_payment"]')
    act(() => {
      vendorChip?.click()
    })

    // Custom text must remain untouched until confirmed
    expect(purpose.value).toBe(customText)
    expect(assistHost.querySelector('[data-quick-fill-confirm="vendor_payment"]')).not.toBeNull()

    // Cancel keeps custom text and hides confirmation
    const cancelBtn = assistHost.querySelector<HTMLButtonElement>("[data-quick-fill-confirm-cancel]")
    act(() => {
      cancelBtn?.click()
    })
    expect(purpose.value).toBe(customText)
    expect(assistHost.querySelector("[data-quick-fill-confirm]")).toBeNull()

    // Confirm replaces purpose with the selected template
    act(() => {
      vendorChip?.click()
    })
    const applyBtn = assistHost.querySelector<HTMLButtonElement>("[data-quick-fill-confirm-apply]")
    act(() => {
      applyBtn?.click()
    })
    expect(purpose.value).toBe(DISBURSEMENT_QUICK_TEMPLATES[3].purpose)
    expect(assistHost.querySelector("[data-quick-fill-confirm]")).toBeNull()
  })

  it("shows live Decree 13 amber warning (role='alert') when PII is pasted into purpose or recipient and clears when removed", () => {
    const { purpose, recipient, assistHost } = mountExplainFormFixture()

    typeInto(purpose, "Chuyển cho anh A SĐT 0912345678")
    let alert = assistHost.querySelector('[data-disbursement-pii-warning="true"]')
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("role")).toBe("alert")
    expect(alert?.textContent).toContain("Nghị định 13/2023")
    expect(alert?.textContent).toContain("công khai vĩnh viễn")
    expect(alert?.textContent).toContain("không thể chỉnh sửa sau khi gửi")
    expect(alert?.textContent).toContain("Số điện thoại")
    expect(alert?.querySelector('[data-pii-field="purpose"]')).not.toBeNull()

    // Clean purpose, add email to recipient
    typeInto(purpose, "Hỗ trợ viện phí cho gia đình em A")
    expect(assistHost.querySelector('[data-disbursement-pii-warning="true"]')).toBeNull()

    typeInto(recipient, "gia.dinh@example.vn")
    alert = assistHost.querySelector('[data-disbursement-pii-warning="true"]')
    expect(alert).not.toBeNull()
    expect(alert?.querySelector('[data-pii-field="recipient"]')?.textContent).toContain("Địa chỉ email")

    // Remove PII -> warning disappears
    typeInto(recipient, "Gia đình em A")
    expect(assistHost.querySelector('[data-disbursement-pii-warning="true"]')).toBeNull()
  })

  it("uses only Give semantic tokens, zero raw Tailwind palette classes, and zero network/DB/AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./DisbursementExplainAssist.tsx"), "utf8")
    expect(src.startsWith('"use client"')).toBe(true)
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toMatch(RAW_PALETTE_CLASS)
    expect(src).not.toContain("fetch(")
    expect(src).not.toContain("@/lib/supabase")
  })
})
