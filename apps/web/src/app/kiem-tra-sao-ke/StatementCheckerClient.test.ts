// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { StatementCheckerClient } from "./StatementCheckerClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
})

function renderChecker() {
  act(() => {
    root.render(createElement(StatementCheckerClient))
  })
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

describe("StatementCheckerClient interactive flow (DOS/Give#528, DOS/Give#594, DOS/Give#607)", () => {
  it("renders dropzone-first layout above sample strip with zero Bước 1/Bước 2 labels and detection summary", () => {
    renderChecker()

    const textOnLoad = normalizeText(container.textContent)
    // Zero "Bước 1" / "Bước 2" friction copy
    expect(textOnLoad).not.toContain("Bước 1")
    expect(textOnLoad).not.toContain("Bước 2")

    // Dropzone appears BEFORE the secondary sample strip in DOM order
    const dropzone = container.querySelector("[data-dropzone]")!
    const sampleStrip = container.querySelector("[data-sample-strip]")!
    const firstSampleBtn = container.querySelector("[data-sample-bank]")!
    expect(dropzone).not.toBeNull()
    expect(sampleStrip).not.toBeNull()
    expect(dropzone.compareDocumentPosition(sampleStrip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dropzone.compareDocumentPosition(firstSampleBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Clear 47-bank auto-detection messaging & reassuring detection summary on preloaded MB Bank
    expect(textOnLoad).toContain("47 ngân hàng NAPAS")
    expect(textOnLoad).toContain("Chưa có tệp sẵn? Xem nhanh sao kê mẫu (9 ngân hàng):")
    expect(normalizeText(container.querySelector('[data-detected-bank="mb"]')?.textContent)).toContain("970422")
    expect(normalizeText(container.querySelector('[data-detection-method="dedicated"]')?.textContent)).toContain(
      "Tự động nhận diện chuẩn MB Bank"
    )
  })

  it("preloads MB Bank sample in 0 clicks and switches cleanly across all 9 bank presets with masked PII", () => {
    renderChecker()

    const presetButtons = container.querySelectorAll<HTMLButtonElement>("[data-sample-bank]")
    expect(presetButtons).toHaveLength(9)
    for (const button of presetButtons) {
      expect(button.className).toContain("min-h-11")
    }

    // All 9 sample bank labels appear in the secondary strip
    const textOnLoad = normalizeText(container.textContent)
    for (const bankName of [
      "MB Bank",
      "Vietcombank",
      "BIDV",
      "ACB",
      "Techcombank",
      "VPBank",
      "TPBank",
      "VietinBank",
      "Sacombank",
    ]) {
      expect(textOnLoad).toContain(bankName)
    }

    const mbButton = container.querySelector<HTMLButtonElement>('[data-sample-bank="mb"]')!
    expect(mbButton.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[data-detected-bank="mb"]')).not.toBeNull()
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-statement-row]").length).toBe(7)

    // Switch through all remaining 8 banks (VCB, BIDV, ACB, TCB, VPBank, TPBank, VietinBank, Sacombank)
    const bankChecks = [
      { id: "vcb", name: "Vietcombank", maskedToken: "09****456", rawToken: "0900000456" },
      { id: "bidv", name: "BIDV", maskedToken: "0012****9876", rawToken: "001200009876" },
      { id: "acb", name: "ACB", maskedToken: "09****123", rawToken: "0900000123" },
      { id: "tcb", name: "Techcombank", maskedToken: "09****123", rawToken: "+84 900 000 123" },
      { id: "vpbank", name: "VPBank", maskedToken: "09****789", rawToken: "0900000789" },
      { id: "tpbank", name: "TPBank", maskedToken: "0012****4321", rawToken: "001200004321" },
      { id: "vietinbank", name: "VietinBank", maskedToken: "09****654", rawToken: "0900000654" },
      { id: "sacombank", name: "Sacombank", maskedToken: "0012****6789", rawToken: "001200006789" },
    ] as const

    for (const check of bankChecks) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-sample-bank="${check.id}"]`)!
      act(() => {
        btn.click()
      })
      expect(btn.getAttribute("aria-pressed")).toBe("true")
      expect(normalizeText(container.querySelector(`[data-detected-bank="${check.id}"]`)?.textContent)).toContain(
        check.name
      )
      expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
      expect(normalizeText(container.querySelector("[data-checker-live]")?.textContent)).toContain(check.name)

      const rendered = normalizeText(container.textContent)
      expect(rendered).toContain(check.maskedToken)
      expect(rendered).not.toContain(check.rawToken)
      expect(container.querySelectorAll('[data-match-status="matched_gv"]').length).toBeGreaterThanOrEqual(2)
      expect(container.querySelectorAll('[data-match-status="unmatched_in"]').length).toBeGreaterThanOrEqual(1)
      expect(container.querySelectorAll('[data-match-status="outbound"]').length).toBeGreaterThanOrEqual(1)
    }

    // Strict design & privacy invariants: zero nested cards, zero raw palette classes, zero browser storage writes
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("filters rows by reconciliation status and toggles PII masking on/off", () => {
    renderChecker()

    // PII masking defaults to ON: synthetic phone 0900000123 is masked to 09****123
    const piiToggle = container.querySelector<HTMLButtonElement>("[data-pii-toggle]")!
    expect(piiToggle.getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.textContent)).toContain("09****123")
    expect(normalizeText(container.textContent)).not.toContain("0900000123")

    // Toggle PII masking OFF -> raw description becomes visible locally
    act(() => {
      piiToggle.click()
    })
    expect(piiToggle.getAttribute("aria-pressed")).toBe("false")
    expect(normalizeText(container.textContent)).toContain("0900000123")

    // Toggle back ON
    act(() => {
      piiToggle.click()
    })
    expect(piiToggle.getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.textContent)).not.toContain("0900000123")

    // Filter to matched_gv (5 rows in MB Bank sample)
    const matchedBtn = container.querySelector<HTMLButtonElement>('[data-filter="matched_gv"]')!
    act(() => {
      matchedBtn.click()
    })
    expect(matchedBtn.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(5)

    // Filter to unmatched_in (1 row)
    const unmatchedBtn = container.querySelector<HTMLButtonElement>('[data-filter="unmatched_in"]')!
    act(() => {
      unmatchedBtn.click()
    })
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(1)

    // Filter to outbound (1 row)
    const outboundBtn = container.querySelector<HTMLButtonElement>('[data-filter="outbound"]')!
    act(() => {
      outboundBtn.click()
    })
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(1)
  })

  it("reads a local CSV file completely in-browser, flags balance discrepancy, and reports unsupported format errors", async () => {
    renderChecker()

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const tamperedCsv = [
      "Ngày GD,Số CT,Ghi nợ,Ghi có,Số dư,Nội dung chi tiết",
      '01/11/2026,CT01,0,2.000.000,12.000.000,"GV-DEMO-901 NGUYEN A 0900000999"',
      '02/11/2026,CT02,0,3.000.000,14.500.000,"UNG HO LECH SO DU"',
    ].join("\n")

    const localFile = new File([tamperedCsv], "sao-ke-thuc-te.csv", { type: "text/csv" })
    const dt = new DataTransfer()
    dt.items.add(localFile)

    await act(async () => {
      Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true })
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.querySelector('[data-source-badge="local_file"]')?.textContent).toContain(
      "Tệp từ máy của bạn (chỉ xử lý cục bộ)"
    )
    expect(container.querySelector("[data-local-file-name]")?.textContent).toContain("sao-ke-thuc-te.csv")
    expect(container.querySelector('[data-balance-status="discrepancy"]')).not.toBeNull()
    expect(container.querySelector("[data-balance-discrepancy-callout]")).not.toBeNull()
    expect(normalizeText(container.textContent)).toContain("09****999")
    expect(normalizeText(container.textContent)).not.toContain("0900000999")

    // Unsupported format triggers accessible role="alert" error Callout
    const badFile = new File(["%PDF-1.4"], "sao-ke.pdf", { type: "application/pdf" })
    const badDt = new DataTransfer()
    badDt.items.add(badFile)

    await act(async () => {
      Object.defineProperty(fileInput, "files", { value: badDt.files, configurable: true })
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    const alertBox = container.querySelector('[data-checker-error][role="alert"]')
    expect(alertBox).not.toBeNull()
    expect(normalizeText(alertBox?.textContent)).toContain(".pdf")
  })

  it("displays detected NAPAS bank BIN and mathematical inference badge for cryptic non-top-9 bank CSV", async () => {
    renderChecker()

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const crypticAgribankCsv = [
      "AGRIBANK - SAO KE TAI KHOAN",
      "D,Ref,Dr,Cr,Bal,Txt",
      '01/11/2026,AG01,0,2.000.000,12.000.000,"GV-DEMO-911 NGUYEN A 0900000123"',
      '02/11/2026,AG02,0,3.000.000,15.000.000,"GV-DEMO-912 TRAN B"',
      '03/11/2026,AG03,4.000.000,0,11.000.000,"CHI VAT TU"',
      '04/11/2026,AG04,0,1.000.000,12.000.000,"UNG HO THEM"',
    ].join("\n")

    const localFile = new File([crypticAgribankCsv], "agribank-custom.csv", { type: "text/csv" })
    const dt = new DataTransfer()
    dt.items.add(localFile)

    await act(async () => {
      Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true })
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).toContain("Agribank")
    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).toContain("970405")
    expect(normalizeText(container.querySelector('[data-detection-method="content-math"]')?.textContent)).toContain(
      "cấu trúc cột bằng toán học"
    )
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
  })
})
