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

describe("StatementCheckerClient interactive flow (DOS/Give#528)", () => {
  it("preloads MB Bank sample in 0 clicks and switches cleanly across all 5 bank presets", () => {
    renderChecker()

    const mbButton = container.querySelector<HTMLButtonElement>('[data-sample-bank="mb"]')!
    expect(mbButton.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[data-detected-bank="mb"]')).not.toBeNull()
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-statement-row]").length).toBe(7)

    // Switch through VCB, BIDV, ACB, Techcombank
    for (const [bankId, expectedName] of [
      ["vcb", "Vietcombank"],
      ["bidv", "BIDV"],
      ["acb", "ACB"],
      ["tcb", "Techcombank"],
    ] as const) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-sample-bank="${bankId}"]`)!
      act(() => {
        btn.click()
      })
      expect(btn.getAttribute("aria-pressed")).toBe("true")
      expect(normalizeText(container.querySelector(`[data-detected-bank="${bankId}"]`)?.textContent)).toContain(
        expectedName
      )
      expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
      expect(normalizeText(container.querySelector("[data-checker-live]")?.textContent)).toContain(expectedName)
    }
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
})
