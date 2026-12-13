// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
    const badFile = new File(["PK\x03\x04"], "sao-ke.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    })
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
    expect(normalizeText(alertBox?.textContent)).toContain(".docx")
  })

  it("displays detected NAPAS bank BIN and mathematical inference badge for cryptic non-top-9 bank CSV", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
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

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).toContain("Agribank")
    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).toContain("970405")
    expect(normalizeText(container.querySelector('[data-detection-method="content-math"]')?.textContent)).toContain(
      "cấu trúc cột bằng toán học"
    )
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    fetchSpy.mockRestore()
  })

  it("keeps 0 automatic fetch calls on unrecognized CSV drop, offers opt-in AI CTA, sends only <= 15 anonymized rows, and reconciles locally", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            provider: "dosclaw",
            confidence: "high",
            layout: {
              bankId: "hdbank",
              bankName: "HDBank",
              bankBin: "970437",
              detectionMethod: "ai-override",
              confidence: "high",
              headerRowIndex: 1,
              columns: {
                date: 0,
                debit: null,
                credit: null,
                amount: 1,
                balance: null,
                ref: 2,
                description: 3,
                counterpartyName: null,
                counterpartyAccount: null,
              },
              headers: ["ColA", "ColB", "ColC", "ColD"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
    )
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(fetchMock as typeof fetch)

    try {
      renderChecker()

      // Clicking sample banks makes ZERO fetch calls
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-sample-bank="vcb"]')?.click()
      })
      expect(fetchMock).not.toHaveBeenCalled()

      // Build a 25-row exotic CSV (no recognizable headers + no balance column -> NO_HEADER_FOUND)
      const dataLines = Array.from({ length: 25 }, (_, idx) => {
        const day = String((idx % 28) + 1).padStart(2, "0")
        const amount = idx % 5 === 0 ? "-500.000" : "+1.000.000"
        const memo =
          idx === 0
            ? "GV-DEMO-701 NGUYEN A 0912345678 CCCD 079123456789 STK 19034567890123 donor@give.vn"
            : idx === 1
              ? "GV-DEMO-702 TRAN B UNG HO"
              : `GIAO DICH DONG ${idx + 1}`
        return `${day}/11/2026,${amount},REF${idx + 1},"${memo}"`
      })
      const exoticCsv = ["", "HDBANK EXPORT", "ColA,ColB,ColC,ColD", ...dataLines].join("\n")

      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
      const exoticFile = new File([exoticCsv], "hdbank-exotic-0912345678.csv", { type: "text/csv" })
      const dt = new DataTransfer()
      dt.items.add(exoticFile)

      await act(async () => {
        Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true })
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
      })

      // NON-NEGOTIABLE: zero fetch calls on drop!
      expect(fetchMock).not.toHaveBeenCalled()

      // Error callout + opt-in AI panel appear
      expect(container.querySelector("[data-checker-error]")).not.toBeNull()
      const aiPanel = container.querySelector("[data-ai-mapper-panel]")
      expect(aiPanel).not.toBeNull()
      const panelText = normalizeText(aiPanel?.textContent)
      expect(panelText).toContain("DOS Claw AI")
      expect(panelText).toContain("100% cục bộ")

      const triggerBtn = container.querySelector<HTMLButtonElement>("[data-ai-map-trigger]")!
      expect(triggerBtn).not.toBeNull()
      expect(normalizeText(triggerBtn.textContent)).toContain("Nhờ AI nhận diện cột (chỉ gửi 3 dòng đầu đã ẩn danh)")

      // User explicitly clicks the opt-in AI button
      await act(async () => {
        triggerBtn.click()
        await new Promise((resolve) => setTimeout(resolve, 20))
      })

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(calledUrl).toBe("/api/statement-checker/ai-map-columns")
      expect(calledInit.method).toBe("POST")

      const sentBody = JSON.parse(String(calledInit.body)) as { filename?: string; rows: string[][] }
      // Sent ONLY preamble + header + 3 sample data rows (5 rows <= 15), NOT all 25 rows!
      expect(sentBody.rows.length).toBeLessThanOrEqual(15)
      expect(sentBody.rows.length).toBe(5)
      for (const row of sentBody.rows) {
        expect(row.length).toBeLessThanOrEqual(16)
      }
      // Raw PII was redacted BEFORE leaving the browser
      const serializedSent = JSON.stringify(sentBody)
      expect(serializedSent).not.toContain("0912345678")
      expect(serializedSent).not.toContain("079123456789")
      expect(serializedSent).not.toContain("19034567890123")
      expect(serializedSent).not.toContain("donor@give.vn")
      expect(serializedSent).toContain("09****678")

      // Full 25-row file reconciled locally in browser memory using overrideLayout
      expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
      expect(container.querySelector("[data-checker-error]")).toBeNull()
      expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(25)
      expect(normalizeText(container.querySelector('[data-detected-bank="hdbank"]')?.textContent)).toContain("HDBank")
      expect(normalizeText(container.querySelector('[data-detected-bank="hdbank"]')?.textContent)).toContain("970437")
      expect(normalizeText(container.querySelector("[data-ai-override-badge]")?.textContent)).toBe(
        "AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ"
      )
      expect(normalizeText(container.querySelector('[data-detection-method="ai-override"]')?.textContent)).toContain(
        "AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ"
      )

      // Strict DESIGN.md & zero-storage invariants still hold
      expect(container.querySelectorAll(".card .card")).toHaveLength(0)
      expect(container.innerHTML).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
      )
      expect(window.localStorage.length).toBe(0)
      expect(window.sessionStorage.length).toBe(0)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("does NOT show opt-in AI panel for foreign-currency or file-too-large errors, and clears panel when switching to a sample bank", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    try {
      renderChecker()
      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!

      // 1. Foreign currency USD CSV -> UNSUPPORTED_FORMAT -> NO AI panel
      const usdCsv = [
        "Currency: USD",
        "Date,Debit (USD),Credit (USD),Balance (USD),Description",
        "01/11/2026,0,100,1000,DONATION",
      ].join("\n")
      const usdFile = new File([usdCsv], "usd-statement.csv", { type: "text/csv" })
      const usdDt = new DataTransfer()
      usdDt.items.add(usdFile)

      await act(async () => {
        Object.defineProperty(fileInput, "files", { value: usdDt.files, configurable: true })
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(container.querySelector("[data-checker-error]")).not.toBeNull()
      expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
      expect(fetchSpy).not.toHaveBeenCalled()

      // 2. Oversized file (> 5 MB) -> FILE_TOO_LARGE -> NO AI panel
      const hugeFile = new File(["a"], "huge.csv", { type: "text/csv" })
      Object.defineProperty(hugeFile, "size", { value: 6 * 1024 * 1024 })
      const hugeDt = new DataTransfer()
      hugeDt.items.add(hugeFile)

      await act(async () => {
        Object.defineProperty(fileInput, "files", { value: hugeDt.files, configurable: true })
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(container.querySelector("[data-checker-error]")).not.toBeNull()
      expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()

      // 3. Unrecognized file shows AI panel, then clicking a sample bank clears it
      const exoticFile = new File(["X,Y,Z\n01/11/2026,100000,NOTE"], "exotic.csv", { type: "text/csv" })
      const exoticDt = new DataTransfer()
      exoticDt.items.add(exoticFile)

      await act(async () => {
        Object.defineProperty(fileInput, "files", { value: exoticDt.files, configurable: true })
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(container.querySelector("[data-ai-mapper-panel]")).not.toBeNull()

      act(() => {
        container.querySelector<HTMLButtonElement>('[data-sample-bank="bidv"]')?.click()
      })
      expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
      expect(container.querySelector("[data-checker-error]")).toBeNull()
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("displays a clear Vietnamese explanation when AI API is unavailable or when AI layout fails local verification", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "ai_unavailable",
            messageVi: "Dịch vụ AI hỗ trợ nhận diện cột hiện chưa sẵn sàng.",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            provider: "ai-gateway",
            confidence: "low",
            layout: {
              bankId: "generic",
              bankName: "Sao kê ngân hàng (Chuẩn chung)",
              bankBin: null,
              detectionMethod: "ai-override",
              confidence: "fallback",
              headerRowIndex: 0,
              columns: {
                date: 0,
                debit: null,
                credit: null,
                amount: 2, // points to text column instead of money -> 0 valid VND rows locally
                balance: null,
                ref: null,
                description: 1,
                counterpartyName: null,
                counterpartyAccount: null,
              },
              headers: ["X", "Y", "Z"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(fetchMock as typeof fetch)

    try {
      renderChecker()
      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
      const exoticFile = new File(["X,Y,Z\n01/11/2026,100000,NOT_A_NUMBER"], "exotic.csv", { type: "text/csv" })
      const dt = new DataTransfer()
      dt.items.add(exoticFile)

      await act(async () => {
        Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true })
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        await Promise.resolve()
        await Promise.resolve()
      })

      const triggerBtn = container.querySelector<HTMLButtonElement>("[data-ai-map-trigger]")!

      // First click: 503 AI unavailable
      await act(async () => {
        triggerBtn.click()
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
      expect(normalizeText(container.querySelector("[data-ai-mapper-error]")?.textContent)).toContain(
        "hiện chưa sẵn sàng"
      )

      // Second click: 200 AI layout fails local verification (0 valid VND rows)
      await act(async () => {
        triggerBtn.click()
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
      expect(normalizeText(container.querySelector("[data-ai-mapper-error]")?.textContent)).toContain(
        "đối soát toán học cục bộ"
      )
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
