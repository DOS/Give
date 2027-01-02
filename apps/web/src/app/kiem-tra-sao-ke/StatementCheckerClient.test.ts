// @vitest-environment happy-dom
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OBJECT_URL_REVOKE_DELAY_MS } from "@/lib/client-download"
import {
  analyzeSampleBank,
  makeReferenceCode,
  MAX_PARSED_ROWS,
  STATEMENT_SAMPLE_CHIPS,
  STATEMENT_SAMPLE_PRESETS,
  StatementCheckerError,
  type PdfExtractionProgress,
} from "@/lib/statement-checker"
import { REDACTED_STATEMENT_CSV_HEADERS } from "@/lib/statement-checker/export"
import { createEncryptedPdfStub, createScannedImageOnlyPdf, createVietnameseBankStatementPdf } from "@/test/pdf-file"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

const extractGridOverride = vi.hoisted(() => ({
  impl: null as
    | null
    | ((
        file: File,
        options?: { signal?: AbortSignal; onProgress?: (progress: PdfExtractionProgress) => void }
      ) => Promise<unknown>),
  callCount: 0,
}))

vi.mock("@/lib/statement-checker/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/statement-checker/core")>()
  return {
    ...actual,
    extractLocalStatementGrid: (
      file: File,
      options?: { signal?: AbortSignal; onProgress?: (progress: PdfExtractionProgress) => void }
    ) => {
      extractGridOverride.callCount += 1
      if (extractGridOverride.impl) {
        return extractGridOverride.impl(file, options) as ReturnType<typeof actual.extractLocalStatementGrid>
      }
      return actual.extractLocalStatementGrid(file, options)
    },
  }
})

vi.mock("@/lib/statement-checker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/statement-checker")>()
  return {
    ...actual,
    extractLocalStatementGrid: (
      file: File,
      options?: { signal?: AbortSignal; onProgress?: (progress: PdfExtractionProgress) => void }
    ) => {
      extractGridOverride.callCount += 1
      if (extractGridOverride.impl) {
        return extractGridOverride.impl(file, options) as ReturnType<typeof actual.extractLocalStatementGrid>
      }
      return actual.extractLocalStatementGrid(file, options)
    },
  }
})

import {
  buildStatementCheckerShareSummary,
  resolveStatementCheckerFileKind,
  StatementCheckerClient,
} from "./StatementCheckerClient"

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
  extractGridOverride.impl = null
  extractGridOverride.callCount = 0
  window.location.href = "https://give.vn/"
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  vi.unstubAllGlobals()
})

function renderChecker() {
  act(() => {
    root.render(createElement(StatementCheckerClient))
  })
}

async function selectFile(fileInput: HTMLInputElement, file: File) {
  const dt = new DataTransfer()
  dt.items.add(file)
  await act(async () => {
    Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true })
    fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for condition after ${timeoutMs}ms`)
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
    })
  }
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

describe("StatementCheckerClient interactive flow (DOS/Give#528, DOS/Give#594, DOS/Give#607, DOS/Give#755)", () => {
  it("renders tactile dashed dropzone above 9-bank ScrollRow strip with zero nested input card, tabular-nums KPIs, and single bottom result share bar", () => {
    renderChecker()

    const textOnLoad = normalizeText(container.textContent)
    // Zero "Bước 1" / "Bước 2" friction copy and zero redundant pre-dropzone card headings
    expect(textOnLoad).not.toContain("Bước 1")
    expect(textOnLoad).not.toContain("Bước 2")
    expect(textOnLoad).not.toContain("Kiểm tra sao kê ngân hàng tự động")
    expect(textOnLoad).not.toContain("Kiểm tra tệp sao kê từ máy bạn")

    // Dropzone sits directly at the top with no outer .card wrapper, preceding the 9-bank quick-chip strip
    const inputWrapper = container.querySelector("[data-statement-input-card]")!
    expect(inputWrapper.className).not.toContain("card")
    const dropzone = container.querySelector("[data-dropzone]")!
    const sampleStrip = container.querySelector("[data-sample-strip]")!
    const firstSampleBtn = container.querySelector("[data-sample-bank]")!
    expect(dropzone).not.toBeNull()
    expect(dropzone.getAttribute("data-dragging")).toBe("false")
    expect(dropzone.className).toContain("border-dashed")
    expect(dropzone.className).toContain("border-border")
    expect(dropzone.className).toContain("bg-surface")
    expect(sampleStrip).not.toBeNull()
    expect(sampleStrip.querySelector("[data-scroll-row]")).not.toBeNull()
    expect(dropzone.compareDocumentPosition(sampleStrip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dropzone.compareDocumentPosition(firstSampleBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Dropzone input accepts .pdf alongside CSV/TSV/TXT/XLSX and states concise size/row limits
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(fileInput.getAttribute("accept")).toBe(".csv,.tsv,.txt,.xlsx,.pdf")
    expect(textOnLoad).toContain("PDF gốc")
    expect(textOnLoad).toContain("15 MB")
    expect(textOnLoad).toContain("150 trang")
    expect(textOnLoad).toContain("5 MB")
    expect(textOnLoad).toContain("5.000 dòng")
    expect(textOnLoad).toContain("0 tải lên máy chủ")

    // 1-tap sample prompt & reassuring detection summary on preloaded MB Bank
    expect(textOnLoad).toContain("Thử ngay sao kê mẫu 1 chạm (9 ngân hàng):")
    expect(normalizeText(container.querySelector('[data-detected-bank="mb"]')?.textContent)).toBe("Nhận diện: MB Bank")
    expect(normalizeText(container.querySelector('[data-detected-bank="mb"]')?.textContent)).not.toMatch(
      /\bBIN\b|970422/
    )
    expect(normalizeText(container.querySelector('[data-detection-method="dedicated"]')?.textContent)).toContain(
      "Tự động nhận diện chuẩn MB Bank"
    )

    // Tabular figures on all 4 KPI totals & counts + swipeable filter chip ScrollRow
    for (const kpiSelector of [
      "[data-kpi-total]",
      "[data-kpi-matched]",
      "[data-kpi-unmatched]",
      "[data-kpi-outbound]",
    ]) {
      const kpiBox = container.querySelector(kpiSelector)!
      expect(kpiBox).not.toBeNull()
      expect(kpiBox.querySelector("dd")?.className).toContain("tabular-nums")
      expect(kpiBox.querySelector("p")?.className).toContain("tabular-nums")
    }
    expect(container.querySelector('[role="search"] [data-scroll-row]')).not.toBeNull()

    // Contextual result share bar sits cleanly AFTER the ledger table (not mid-workspace inside KPI card)
    const kpiCard = container.querySelector("[data-statement-kpi-card]")!
    const ledgerCard = container.querySelector("[data-statement-ledger-card]")!
    const resultShareBar = container.querySelector("[data-statement-result-share]")!
    expect(kpiCard.querySelector("[data-statement-result-share]")).toBeNull()
    expect(ledgerCard.compareDocumentPosition(resultShareBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("highlights dashed dropzone on dragenter/dragover, ignores child dragleave, resets on outer dragleave, and parses dropped CSV locally", async () => {
    renderChecker()

    const dropzone = container.querySelector<HTMLDivElement>("[data-dropzone]")!
    const innerChild = dropzone.querySelector("p")!
    expect(dropzone.getAttribute("data-dragging")).toBe("false")

    // Drag enter highlights the dropzone with primary border + soft primary surface
    act(() => {
      const dragEnter = new Event("dragenter", { bubbles: true, cancelable: true })
      dropzone.dispatchEvent(dragEnter)
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("true")
    expect(dropzone.className).toContain("border-primary")
    expect(dropzone.className).toContain("bg-primary-soft")
    expect(normalizeText(dropzone.textContent)).toContain(
      "Thả tệp sao kê vào đây để tự động nhận diện và đối soát ngay"
    )

    // Drag leave into an inner child element must NOT flicker off data-dragging
    act(() => {
      const childLeave = new MouseEvent("dragleave", {
        bubbles: true,
        cancelable: true,
        relatedTarget: innerChild,
      })
      dropzone.dispatchEvent(childLeave)
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("true")

    // Drag leave outside the dropzone resets resting state
    act(() => {
      const outerLeave = new MouseEvent("dragleave", {
        bubbles: true,
        cancelable: true,
        relatedTarget: document.body,
      })
      dropzone.dispatchEvent(outerLeave)
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("false")
    expect(dropzone.className).toContain("border-border")
    expect(dropzone.className).toContain("bg-surface")

    // Drag over + drop parses the dropped statement file 100% locally
    act(() => {
      dropzone.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }))
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("true")

    const droppedCsv = [
      "Ngày GD,Số CT,Ghi nợ,Ghi có,Số dư,Nội dung chi tiết",
      '03/11/2026,CT88,0,1.500.000,11.500.000,"GV-DEMO-755 LE VAN C 0900000888"',
    ].join("\n")
    const droppedFile = new File([droppedCsv], "keo-tha-sao-ke.csv", { type: "text/csv" })
    const dt = new DataTransfer()
    dt.items.add(droppedFile)

    await act(async () => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true })
      Object.defineProperty(dropEvent, "dataTransfer", { value: dt, configurable: true })
      dropzone.dispatchEvent(dropEvent)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(dropzone.getAttribute("data-dragging")).toBe("false")
    expect(container.querySelector('[data-source-badge="local_file"]')).not.toBeNull()
    expect(container.querySelector("[data-local-file-name]")?.textContent).toContain("keo-tha-sao-ke.csv")
    expect(normalizeText(container.textContent)).toContain("09****888")
    expect(normalizeText(container.textContent)).not.toContain("0900000888")
  })

  it("imports lightweight statement-checker/core, keeps chip metadata in parity with samples.ts, and defers samples.ts via dynamic import (DOS/Give#1177)", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "StatementCheckerClient.tsx"), "utf8")
    expect(src).toContain('from "@/lib/statement-checker/core"')
    expect(src).not.toMatch(/from\s+["']@\/lib\/statement-checker["']/)
    expect(src).not.toMatch(/^import\s+.*from\s+["']@\/lib\/statement-checker\/samples["']/m)
    expect(src).toContain('import("@/lib/statement-checker/samples")')
    expect(STATEMENT_SAMPLE_CHIPS).toEqual(STATEMENT_SAMPLE_PRESETS.map(({ csv: _csv, ...meta }) => meta))
  })

  it("preloads MB Bank sample in 0 clicks and switches cleanly across all 9 bank presets with masked PII", async () => {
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
      await act(async () => {
        btn.click()
      })
      await waitForCondition(() => container.querySelector(`[data-detected-bank="${check.id}"]`) !== null)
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

  it("displays detected bank badge without raw BIN and mathematical inference badge for cryptic non-top-9 bank CSV", async () => {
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
    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).toBe(
      "Nhận diện: Agribank"
    )
    expect(normalizeText(container.querySelector('[data-detected-bank="agribank"]')?.textContent)).not.toMatch(
      /\bBIN\b|970405/
    )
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
      expect(panelText).toContain("Trợ lý AI Give")
      expect(panelText).not.toMatch(/DOS\s*Claw/i)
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
      expect(normalizeText(container.querySelector('[data-detected-bank="hdbank"]')?.textContent)).toBe(
        "Nhận diện: HDBank"
      )
      expect(normalizeText(container.querySelector('[data-detected-bank="hdbank"]')?.textContent)).not.toMatch(
        /\bBIN\b|970437/
      )
      const aiOverrideBadge = container.querySelector("[data-ai-override-badge]")!
      expect(normalizeText(aiOverrideBadge.textContent)).toBe("AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ")
      expect(aiOverrideBadge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(aiOverrideBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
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

  it("reads a real synthetic multi-page Vietnamese bank PDF locally with 0 fetch calls, pdfMeta badge, continuous balance, and Decree 13 PII masking", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("Zero network requests allowed for local PDF parsing")
    })
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!

    const gvCode = makeReferenceCode("4N8M2K")
    const pdfBytes = createVietnameseBankStatementPdf({
      preambleLines: ["NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK", "SAO KÊ TÀI KHOẢN THANH TOÁN"],
      columns: [
        { label: "Ngày giao dịch", x: 36 },
        { label: "Số bút toán", x: 130 },
        { label: "Phát sinh nợ", x: 295, align: "right" },
        { label: "Phát sinh có", x: 395, align: "right" },
        { label: "Số dư", x: 505, align: "right" },
        { label: "Nội dung giao dịch", x: 525 },
      ],
      rows: [
        ["05/11/2026", "FT26309MB01", "0", "3.000.000", "13.000.000", `${gvCode} NGUYEN VAN A 0900000123 ủng hộ`],
        ["06/11/2026", "FT26310MB02", "1.000.000", "0", "12.000.000", "Chi mua sách vở cho học sinh"],
        ["07/11/2026", "FT26311MB03", "0", "500.000", "12.500.000", "Ủng hộ nước sạch miền Trung"],
      ],
      rowsPerPage: 2,
    })

    const pdfFile = new File([Buffer.from(pdfBytes)], "saoke-mbbank-2trang.pdf", { type: "application/pdf" })
    await selectFile(fileInput, pdfFile)
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("saoke-mbbank-2trang.pdf"))
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.querySelector('[data-source-badge="local_file"]')).not.toBeNull()
    const pdfMetaBadge = container.querySelector("[data-pdf-meta-badge]")!
    expect(normalizeText(pdfMetaBadge.textContent)).toBe("PDF · 2 trang · xử lý cục bộ")
    expect(pdfMetaBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(pdfMetaBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(container.querySelector('[data-detected-bank="mb"]')).not.toBeNull()
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(3)
    expect(container.querySelector("[data-pdf-truncated-callout]")).toBeNull()

    const renderedText = normalizeText(container.textContent)
    expect(renderedText).toContain(gvCode)
    expect(renderedText).toContain("09****123")
    expect(renderedText).not.toContain("0900000123")

    // Strict DESIGN.md & zero-storage invariants
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("renders accessible page-by-page PDF progress bar and cancels cleanly with zero error flash", async () => {
    let capturedOnProgress: ((p: PdfExtractionProgress) => void) | undefined
    let capturedSignal: AbortSignal | undefined
    let rejectPending: ((err: unknown) => void) | undefined

    extractGridOverride.impl = (_file, options) => {
      capturedOnProgress = options?.onProgress
      capturedSignal = options?.signal
      return new Promise((_resolve, reject) => {
        rejectPending = reject
        options?.signal?.addEventListener("abort", () => {
          reject(new StatementCheckerError("ABORTED", "Đã hủy thao tác đọc tệp PDF."))
        })
      })
    }

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const pdfFile = new File(["%PDF-1.4\n"], "sao-ke-12-trang.pdf", { type: "application/pdf" })

    await selectFile(fileInput, pdfFile)

    // Initial opening state before page 1 arrives
    const progressPanel = container.querySelector("[data-pdf-progress-panel]")
    expect(progressPanel).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-pdf-progress-text]")?.textContent)).toBe(
      "Đang mở tệp PDF cục bộ..."
    )
    const initialBar = progressPanel?.querySelector<HTMLElement>('[role="progressbar"]')
    expect(initialBar?.getAttribute("aria-label")).toBe("Tiến trình đọc sao kê PDF cục bộ")

    // Emit page-by-page progress
    act(() => {
      capturedOnProgress?.({ currentPage: 4, totalPages: 12 })
    })

    const progressText = container.querySelector("[data-pdf-progress-text]")!
    expect(progressText.className).toContain("tabular-nums")
    expect(normalizeText(progressText.textContent)).toBe("Đang đọc PDF cục bộ: trang 4 / 12...")

    const bar = container.querySelector<HTMLElement>('[data-pdf-progress-panel] [role="progressbar"]')!
    expect(bar.getAttribute("aria-valuemin")).toBe("0")
    expect(bar.getAttribute("aria-valuemax")).toBe("12")
    expect(bar.getAttribute("aria-valuenow")).toBe("4")
    expect(bar.getAttribute("aria-label")).toBe("Tiến trình đọc sao kê PDF cục bộ")

    // Click Hủy -> aborts AbortSignal, clears progress panel, ZERO error callouts
    const cancelBtn = container.querySelector<HTMLButtonElement>("[data-pdf-cancel-btn]")!
    expect(cancelBtn).not.toBeNull()
    expect(cancelBtn.type).toBe("button")
    expect(cancelBtn.className).toContain("min-h-11")
    expect(normalizeText(cancelBtn.textContent)).toBe("Hủy")

    await act(async () => {
      cancelBtn.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(capturedSignal?.aborted).toBe(true)
    expect(rejectPending).toBeDefined()
    expect(container.querySelector("[data-pdf-progress-panel]")).toBeNull()
    expect(container.querySelector("[data-checker-error]")).toBeNull()
    expect(container.querySelector("[data-pdf-scanned-callout]")).toBeNull()
    expect(container.querySelector("[data-pdf-encrypted-callout]")).toBeNull()

    // Starting a second PDF read and switching to a sample bank aborts the in-flight signal cleanly
    await selectFile(fileInput, new File(["%PDF-1.4\n"], "sao-ke-2.pdf", { type: "application/pdf" }))
    const sampleSwitchSignal = capturedSignal
    expect(sampleSwitchSignal?.aborted).toBe(false)
    expect(container.querySelector("[data-pdf-progress-panel]")).not.toBeNull()

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="vcb"]')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(sampleSwitchSignal?.aborted).toBe(true)
    expect(container.querySelector("[data-pdf-progress-panel]")).toBeNull()
    expect(container.querySelector('[data-detected-bank="vcb"]')).not.toBeNull()

    // Unmounting while a PDF extraction is in flight aborts cleanly
    await selectFile(fileInput, new File(["%PDF-1.4\n"], "sao-ke-3.pdf", { type: "application/pdf" }))
    const unmountSignal = capturedSignal
    expect(unmountSignal?.aborted).toBe(false)
    act(() => {
      root.unmount()
    })
    expect(unmountSignal?.aborted).toBe(true)
  })

  it("renders calm info callout and processed/total badge when PDF exceeds the 150-page browser cap", async () => {
    extractGridOverride.impl = async () => ({
      grid: [
        ["NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK"],
        ["Ngày giao dịch", "Số bút toán", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung giao dịch"],
        ["01/11/2026", "FT01", "0", "2.000.000", "12.000.000", "GV-DEMO-101 Ủng hộ đợt 1"],
        ["02/11/2026", "FT02", "500.000", "0", "11.500.000", "Chi hỗ trợ khẩn cấp"],
      ],
      truncatedByParser: true,
      pdfMeta: {
        totalPages: 210,
        processedPages: 150,
        truncatedByPages: true,
      },
    })

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const pdfFile = new File(["%PDF-1.4\n"], "saoke-ca-nam-210trang.pdf", { type: "application/pdf" })

    await selectFile(fileInput, pdfFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-pdf-truncated-callout]")))

    expect(normalizeText(container.querySelector("[data-pdf-meta-badge]")?.textContent)).toBe(
      "PDF · 150/210 trang · xử lý cục bộ"
    )
    const truncatedCallout = container.querySelector("[data-pdf-truncated-callout]")!
    const calloutText = normalizeText(truncatedCallout.textContent)
    expect(calloutText).toContain("150")
    expect(calloutText).toContain("210")
    expect(calloutText).toContain("CSV / Excel (.xlsx)")
    // Should NOT falsely show the 5,000-row cap callout when only 2 rows were read
    expect(container.querySelector("[data-truncated-callout]")).toBeNull()
  })

  it("renders dedicated warning callout with /kiem-tra CTA for scanned PDFs and never shows opt-in AI column mapper", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("Zero network requests allowed for scanned PDFs")
    })
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const scannedBytes = createScannedImageOnlyPdf(2)
    const scannedFile = new File([Buffer.from(scannedBytes)], "sao-ke-scan.pdf", { type: "application/pdf" })

    await selectFile(fileInput, scannedFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-pdf-scanned-callout]")))

    expect(fetchMock).not.toHaveBeenCalled()
    const scannedCallout = container.querySelector('[data-pdf-scanned-callout][role="alert"]')!
    expect(scannedCallout).not.toBeNull()
    expect(normalizeText(scannedCallout.textContent)).toContain("scan")
    expect(normalizeText(scannedCallout.textContent)).toContain("Excel (.xlsx)")

    const aiImageLink = scannedCallout.querySelector<HTMLAnchorElement>('a[href="/kiem-tra"]')!
    expect(aiImageLink).not.toBeNull()
    expect(normalizeText(aiImageLink.textContent)).toContain("Chụp ảnh trang (JPEG/PNG/WebP)")
    expect(normalizeText(aiImageLink.textContent)).toMatch(/\/kiem-tra(?![a-z0-9-])/)
    expect(aiImageLink.className).toContain("btn-secondary")
    expect(aiImageLink.className).not.toContain("btn-primary")

    // CRITICAL: never show generic error or opt-in AI column mapper for scanned PDFs
    expect(container.querySelector("[data-checker-error]")).toBeNull()
    expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
  })

  it("renders dedicated callout for password-protected PDFs and never shows opt-in AI column mapper", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("Zero network requests allowed for encrypted PDFs")
    })
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const encryptedBytes = createEncryptedPdfStub()
    const encryptedFile = new File([Buffer.from(encryptedBytes)], "sao-ke-mat-khau.pdf", {
      type: "application/pdf",
    })

    await selectFile(fileInput, encryptedFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-pdf-encrypted-callout]")))

    expect(fetchMock).not.toHaveBeenCalled()
    const encryptedCallout = container.querySelector('[data-pdf-encrypted-callout][role="alert"]')!
    expect(encryptedCallout).not.toBeNull()
    expect(normalizeText(encryptedCallout.textContent)).toContain("mật khẩu")
    expect(normalizeText(encryptedCallout.textContent)).toContain("Excel (.xlsx)")

    // CRITICAL: never show generic error or opt-in AI column mapper for encrypted PDFs
    expect(container.querySelector("[data-checker-error]")).toBeNull()
    expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
  })

  it("supports opt-in AI column mapping for exotic-header PDFs without re-parsing, sends only <= 15 PII-masked rows (never PDF bytes), preserves pdfMeta, and handles 429 cleanly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "rate_limited",
            messageVi:
              "Bạn đã dùng quá giới hạn nhận diện cột bằng AI (5 lần mỗi 15 phút). Vui lòng thử lại sau 60 giây.",
          }),
          { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "60" } }
        )
      )
      .mockResolvedValueOnce(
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
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!

    const gvCode = makeReferenceCode("7K2P9V")
    // 18 rows across 2 pages with unrecognized headers & no balance column -> NO_HEADER_FOUND
    const rows = Array.from({ length: 18 }, (_, idx) => {
      const day = String((idx % 28) + 1).padStart(2, "0")
      const amount = idx % 6 === 0 ? "-500.000" : "+1.000.000"
      const memo =
        idx === 0
          ? `${gvCode} NGUYEN A 0912345678 CCCD 079123456789 STK 19034567890123 donor@give.vn`
          : `Giao dich ung ho dong ${idx + 1}`
      return [`${day}/11/2026`, amount, `HDREF${idx + 1}`, memo]
    })

    const exoticPdfBytes = createVietnameseBankStatementPdf({
      preambleLines: ["HDBANK CUSTOM EXPORT"],
      columns: [
        { label: "ColA", x: 36 },
        { label: "ColB", x: 210, align: "right" },
        { label: "ColC", x: 240 },
        { label: "ColD", x: 350 },
      ],
      rows,
      rowsPerPage: 9,
      repeatBannerOnPages: false,
    })

    const exoticPdfFile = new File([Buffer.from(exoticPdfBytes)], "hdbank-exotic-0912345678.pdf", {
      type: "application/pdf",
    })
    await selectFile(fileInput, exoticPdfFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-ai-mapper-panel]")))

    // Step 1: 0 network calls on initial PDF drop, parsed exactly once
    expect(fetchMock).not.toHaveBeenCalled()
    expect(extractGridOverride.callCount).toBe(1)

    const triggerBtn = container.querySelector<HTMLButtonElement>("[data-ai-map-trigger]")!
    expect(triggerBtn).not.toBeNull()

    // Step 2: Rate-limited (429) shows clear Vietnamese message
    await act(async () => {
      triggerBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(normalizeText(container.querySelector("[data-ai-mapper-error]")?.textContent)).toContain("quá giới hạn")

    // Step 3: User retries -> succeeds with 200, reconciles locally without re-parsing PDF, preserves pdfMeta!
    await act(async () => {
      triggerBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    // ZERO duplicate PDF parsing: extractLocalStatementGrid was still called ONLY once!
    expect(extractGridOverride.callCount).toBe(1)

    const [calledUrl, calledInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit]
    expect(calledUrl).toBe("/api/statement-checker/ai-map-columns")
    expect(calledInit.method).toBe("POST")
    expect(calledInit.signal).toBeInstanceOf(AbortSignal)

    const serializedSent = String(calledInit.body)
    expect(new TextEncoder().encode(serializedSent).byteLength).toBeLessThanOrEqual(8 * 1024)
    expect(serializedSent).not.toContain("%PDF-")
    expect(serializedSent).not.toContain("0912345678")
    expect(serializedSent).not.toContain("079123456789")
    expect(serializedSent).not.toContain("19034567890123")
    expect(serializedSent).not.toContain("donor@give.vn")
    expect(serializedSent).toContain("09****678")

    const sentBody = JSON.parse(serializedSent) as { filename?: string; rows: string[][] }
    expect(sentBody.rows.length).toBeLessThanOrEqual(15)
    expect(sentBody.rows.length).toBe(5)

    // Full 18-row 2-page PDF reconciled locally with pdfMeta preserved!
    expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
    expect(container.querySelector("[data-checker-error]")).toBeNull()
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(18)
    const firstRowDesc = normalizeText(container.querySelector("[data-row-description]")?.textContent)
    expect(firstRowDesc).toContain(gvCode)
    expect(firstRowDesc).toContain("09****678")
    expect(firstRowDesc).not.toContain("0912345678")
    expect(firstRowDesc).not.toContain("079123456789")
    expect(firstRowDesc).not.toContain("19034567890123")
    const pdfMetaBadge = container.querySelector("[data-pdf-meta-badge]")!
    expect(normalizeText(pdfMetaBadge.textContent)).toBe("PDF · 2 trang · xử lý cục bộ")
    expect(pdfMetaBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(pdfMetaBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(normalizeText(container.querySelector('[data-detected-bank="hdbank"]')?.textContent)).toContain("HDBank")
    expect(normalizeText(container.querySelector("[data-ai-override-badge]")?.textContent)).toBe(
      "AI hỗ trợ nhận diện cột · Toán học đối soát chạy cục bộ"
    )
  })

  it("aborts in-flight PDF A when CSV B is dropped so stale PDF A never overwrites CSV B or flashes errors, and resets input.value for re-selecting the same file", async () => {
    let stalePdfSignal: AbortSignal | undefined
    let resolveStalePdf!: (value: unknown) => void
    let callIdx = 0

    extractGridOverride.impl = (file, options) => {
      callIdx += 1
      if (callIdx === 1) {
        stalePdfSignal = options?.signal
        return new Promise((resolve) => {
          resolveStalePdf = resolve
        })
      }
      return Promise.resolve({
        grid: [
          ["Ngày GD", "Số CT", "Ghi nợ", "Ghi có", "Số dư", "Nội dung chi tiết"],
          ["01/11/2026", "CSV01", "0", "2.000.000", "12.000.000", "GV-DEMO-201 CSV B thắng cuộc"],
        ],
        truncatedByParser: false,
      })
    }

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!

    // Start in-flight PDF A
    await selectFile(fileInput, new File(["%PDF-1.4\n"], "slow-pdf-a.pdf", { type: "application/pdf" }))
    expect(fileInput.value).toBe("")
    expect(container.querySelector("[data-pdf-progress-panel]")).not.toBeNull()
    expect(stalePdfSignal?.aborted).toBe(false)

    // Drop CSV B while PDF A is still running -> PDF A is aborted and CSV B takes over cleanly
    const csvB = new File(["dummy"], "fast-csv-b.csv", { type: "text/csv" })
    await selectFile(fileInput, csvB)
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("fast-csv-b.csv"))
    )

    expect(stalePdfSignal?.aborted).toBe(true)
    expect(fileInput.value).toBe("")
    expect(container.querySelector("[data-pdf-progress-panel]")).toBeNull()

    // Even if stale PDF A resolves later with different data, CSV B stays intact with zero error flash
    await act(async () => {
      resolveStalePdf({
        grid: [
          ["Ngày giao dịch", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung"],
          ["09/11/2026", "0", "9.000.000", "9.000.000", "STALE PDF A SHOULD NEVER APPEAR"],
        ],
        pdfMeta: { totalPages: 3, processedPages: 3, truncatedByPages: false },
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.querySelector("[data-local-file-name]")?.textContent).toContain("fast-csv-b.csv")
    expect(normalizeText(container.textContent)).toContain("CSV B thắng cuộc")
    expect(normalizeText(container.textContent)).not.toContain("STALE PDF A")
    expect(container.querySelector("[data-checker-error]")).toBeNull()

    // Re-selecting the exact same filename triggers onChange again because input.value was reset to ""
    await selectFile(fileInput, new File(["dummy-v2"], "fast-csv-b.csv", { type: "text/csv" }))
    expect(callIdx).toBe(3)
    expect(fileInput.value).toBe("")
  })

  it("ignores stale opt-in AI response.json() resolution after user switches to a sample bank", async () => {
    let resolveJson!: (value: unknown) => void
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: false,
          status: 503,
          json: () =>
            new Promise((resolve) => {
              resolveJson = resolve
            }),
        }) as unknown as Response
    )
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const exoticFile = new File(["ColA,ColB,ColC\n01/11/2026,100000,NOTE"], "exotic-race.csv", { type: "text/csv" })
    await selectFile(fileInput, exoticFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-ai-map-trigger]")))

    // Start opt-in AI call (stalls inside response.json())
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-ai-map-trigger]")!.click()
    })
    await waitForCondition(() => Boolean(resolveJson))

    // User switches to VCB sample bank while response.json() is still pending
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="vcb"]')!.click()
    })
    const liveBefore = normalizeText(container.querySelector("[data-checker-live]")?.textContent)
    expect(liveBefore).toContain("Vietcombank")

    // Now the stale response.json() resolves with an error payload — must NOT leak error or overwrite live announcement
    await act(async () => {
      resolveJson({ error: "ai_unavailable", messageVi: "LỖI CŨ KHÔNG ĐƯỢC HIỆN" })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()
    expect(container.querySelector("[data-ai-mapper-error]")).toBeNull()
    expect(normalizeText(container.querySelector("[data-checker-live]")?.textContent)).toBe(liveBefore)
  })

  it("strictly enforces <= 8,192 UTF-8 bytes when sending wide 15x16 Vietnamese previews to opt-in AI mapper", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "ai_unavailable",
            messageVi: "Tạm ngưng.",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        )
    )
    vi.stubGlobal("fetch", fetchMock)

    // 11 preamble rows (2 dense Vietnamese cells) + 4 tabular rows (16 dense Vietnamese cells) = 15 preview rows (> 15 KB raw UTF-8)
    const denseVi = "ƯớcNguyệnThiệnNguyệnMiềnTrungỦngHộ".repeat(6)
    const wideGrid: string[][] = [
      ...Array.from({ length: 11 }, (_, r) => [`TiêuĐềPhụ${r + 1}${denseVi}`, denseVi]),
      ...Array.from({ length: 4 }, (_, r) =>
        Array.from({ length: 16 }, (_, c) => (r === 0 ? `CộtTiếngViệt${c + 1}${denseVi}` : denseVi))
      ),
    ]

    extractGridOverride.impl = async () => ({
      grid: wideGrid,
      truncatedByParser: false,
      pdfMeta: { totalPages: 1, processedPages: 1, truncatedByPages: false },
    })

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const longName = `${"sao-ke-tieng-viet-rat-dai-".repeat(6)}.pdf`
    await selectFile(fileInput, new File(["%PDF-1.4\n"], longName, { type: "application/pdf" }))
    await waitForCondition(() => Boolean(container.querySelector("[data-ai-map-trigger]")))

    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-ai-map-trigger]")!.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const bodyText = String(init.body)
    const byteLength = new TextEncoder().encode(bodyText).byteLength
    expect(byteLength).toBeLessThanOrEqual(8192)

    const parsed = JSON.parse(bodyText) as { rows: string[][] }
    expect(parsed.rows.length).toBeGreaterThanOrEqual(2)
    expect(parsed.rows.length).toBeLessThanOrEqual(15)
  })

  it("renders BOTH 150-page PDF truncation callout and 5,000-row cap callout when a PDF hits both limits", async () => {
    const header = ["Ngày giao dịch", "Số bút toán", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung giao dịch"]
    const dataRows = Array.from({ length: MAX_PARSED_ROWS }, (_, idx) => [
      "01/11/2026",
      `FT${idx + 1}`,
      "0",
      "1.000",
      String((idx + 1) * 1000),
      `Ủng hộ dòng ${idx + 1}`,
    ])

    extractGridOverride.impl = async () => ({
      grid: [["NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK"], header, ...dataRows],
      truncatedByParser: true,
      pdfMeta: {
        totalPages: 220,
        processedPages: 150,
        truncatedByPages: true,
      },
    })

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File(["%PDF-1.4\n"], "saoke-lon-220trang.pdf", { type: "application/pdf" }))
    await waitForCondition(() => Boolean(container.querySelector("[data-pdf-truncated-callout]")))

    expect(container.querySelector("[data-pdf-truncated-callout]")).not.toBeNull()
    expect(container.querySelector("[data-truncated-callout]")).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-pdf-meta-badge]")?.textContent)).toBe(
      "PDF · 150/220 trang · xử lý cục bộ"
    )
  })

  it("shares a strictly PII-free reconciliation summary via Zalo and Copy Link buttons without leaking account numbers, names, memos, or filenames (DOS/Give#731)", async () => {
    const sampleResult = analyzeSampleBank("mb")
    const summaryText = buildStatementCheckerShareSummary(sampleResult)
    expect(summaryText).toContain("MB Bank")
    expect(summaryText).toContain(`${sampleResult.summary.totalRows} giao dịch`)
    expect(summaryText).toContain(`${sampleResult.summary.matchedGvCount} giao dịch khớp mã GV`)
    expect(summaryText).toContain("Khớp số dư liên tục")
    expect(summaryText).toContain("https://give.vn/kiem-tra-sao-ke")

    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    })

    const gvCode = makeReferenceCode("9X8Y7Z")
    extractGridOverride.impl = async () => ({
      grid: [
        ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK"],
        ["Ngày giao dịch", "Số tham chiếu", "Ghi nợ", "Ghi có", "Số dư", "Nội dung giao dịch"],
        [
          "05/11/2026",
          "VCB-SECRET-REF-001",
          "0",
          "2.500.000",
          "12.500.000",
          `${gvCode} NGUYEN VAN BI MAT 0912345678 CCCD 079123456789 STK 19034567890123`,
        ],
      ],
      truncatedByParser: false,
    })

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File(["dummy"], "sao-ke-rieng-tu-0912345678.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("sao-ke-rieng-tu"))
    )

    const resultShareBar = container.querySelector("[data-statement-result-share]")!
    expect(resultShareBar).not.toBeNull()
    const zaloBtn = resultShareBar.querySelector<HTMLButtonElement>('[data-share-action="zalo"]')!
    expect(zaloBtn).not.toBeNull()

    await act(async () => {
      zaloBtn.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const copiedPayload = String(writeTextMock.mock.calls[0]?.[0] ?? "")
    expect(copiedPayload).toContain("Vietcombank")
    expect(copiedPayload).toContain("1 giao dịch")
    expect(copiedPayload).toContain("1 giao dịch khớp mã GV")
    expect(copiedPayload).toContain("https://give.vn/kiem-tra-sao-ke")
    // Strictly ZERO PII, zero raw/masked memo text, zero reference codes, zero local filename
    expect(copiedPayload).not.toContain("NGUYEN VAN BI MAT")
    expect(copiedPayload).not.toContain("0912345678")
    expect(copiedPayload).not.toContain("09****678")
    expect(copiedPayload).not.toContain("079123456789")
    expect(copiedPayload).not.toContain("19034567890123")
    expect(copiedPayload).not.toContain("VCB-SECRET-REF-001")
    expect(copiedPayload).not.toContain(gvCode)
    expect(copiedPayload).not.toContain("sao-ke-rieng-tu")
  })

  it("supports 1-click AI statement summary sending strictly zero-PII aggregate metrics (never rows, descriptions, or filenames) and resets when switching sample banks (DOS/Give#738)", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          summary: {
            headlineVi:
              "Sao kê Vietcombank (1 giao dịch) ghi nhận tổng thu 2.500.000 ₫ (1 GD khớp mã GV) và khớp số dư liên tục 100%.",
            inflowOutflowDigestVi:
              "Tổng tiền vào: 2.500.000 ₫ qua 1 giao dịch. Tổng tiền ra: 0 ₫. Trạng thái số dư: Khớp số dư liên tục 100%.",
            transparencyHighlightsVi: [
              "Đối soát 1 dòng giao dịch ngân hàng Vietcombank.",
              "Đã tự động che 3 thông tin cá nhân ngay trên trình duyệt.",
            ],
            watchoutsVi: [],
            decree93NoteVi:
              "Đối soát theo tiêu chuẩn minh bạch Nghị định 93/2021/NĐ-CP và bảo vệ dữ liệu cá nhân Nghị định 13/2023/NĐ-CP (0 byte PII).",
            shareableSummaryVi:
              "[Give.vn · Tóm tắt kiểm tra sao kê Vietcombank] 1 giao dịch · Tổng thu: 2.500.000 ₫. Kiểm tra tại https://give.vn/kiem-tra-sao-ke",
            provider: "deterministic",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
    vi.stubGlobal("fetch", fetchMock)

    const gvCode = makeReferenceCode("4M8N2P")
    extractGridOverride.impl = async () => ({
      grid: [
        ["NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK"],
        ["Ngày giao dịch", "Số tham chiếu", "Ghi nợ", "Ghi có", "Số dư", "Nội dung giao dịch"],
        [
          "05/11/2026",
          "VCB-SECRET-REF-738",
          "0",
          "2.500.000",
          "12.500.000",
          `${gvCode} NGUYEN VAN BI MAT 0912345678 CCCD 079123456789 STK 19034567890123`,
        ],
      ],
      truncatedByParser: false,
    })

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File(["dummy"], "sao-ke-bi-mat-0912345678.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("sao-ke-bi-mat"))
    )

    // 0 network calls until the user explicitly clicks the 1-click AI summary button
    expect(fetchMock).not.toHaveBeenCalled()

    const summaryCard = container.querySelector("[data-statement-ai-summary]")!
    expect(summaryCard).not.toBeNull()
    const triggerBtn = summaryCard.querySelector<HTMLButtonElement>("[data-ai-summary-trigger]")!
    expect(triggerBtn).not.toBeNull()

    await act(async () => {
      triggerBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(calledUrl).toBe("/api/statement-checker/ai-summary")
    const serializedSent = String(calledInit.body)
    expect(serializedSent).toContain('"mode":"local_checker"')
    expect(serializedSent).toContain('"bankName":"Vietcombank"')
    expect(serializedSent).not.toContain("NGUYEN VAN BI MAT")
    expect(serializedSent).not.toContain("0912345678")
    expect(serializedSent).not.toContain("079123456789")
    expect(serializedSent).not.toContain("19034567890123")
    expect(serializedSent).not.toContain("VCB-SECRET-REF-738")
    expect(serializedSent).not.toContain(gvCode)
    expect(serializedSent).not.toContain("sao-ke-bi-mat")

    expect(summaryCard.querySelector('[data-ai-summary-provider="deterministic"]')?.textContent).toContain(
      "Tóm tắt chuẩn tự động"
    )
    expect(summaryCard.querySelector("[data-ai-summary-headline]")?.textContent).toContain("2.500.000 ₫")

    // Switching sample bank resets the previous summary
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="tcb"]')!.click()
    })
    expect(summaryCard.querySelector("[data-ai-summary-result]")).toBeNull()
  })

  it("emits strictly allowlisted zero-PII GA4 events for sample banks, local file kinds, and 1-click AI summary without leaking filenames or PII (DOS/Give#769)", async () => {
    expect(resolveStatementCheckerFileKind("sao-ke-nguyen-van-a-0912345678.PDF")).toBe("pdf")
    expect(resolveStatementCheckerFileKind("vcb-19034567890123.csv")).toBe("csv")
    expect(resolveStatementCheckerFileKind("bidv.TSV")).toBe("tsv")
    expect(resolveStatementCheckerFileKind("mb-bank.xlsx")).toBe("xlsx")
    expect(resolveStatementCheckerFileKind("export.txt")).toBe("other")
    expect(resolveStatementCheckerFileKind("scan.docx")).toBe("other")
    expect(resolveStatementCheckerFileKind("no-extension")).toBe("other")

    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/kiem-tra-sao-ke"

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          summary: {
            headlineVi: "Tóm tắt đối soát chuẩn.",
            inflowOutflowDigestVi: "Tổng thu 1.000.000 ₫.",
            transparencyHighlightsVi: ["Khớp số dư liên tục."],
            watchoutsVi: [],
            decree93NoteVi: "0 byte PII.",
            shareableSummaryVi: "[Give.vn] 0 byte PII.",
            provider: "deterministic",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
    vi.stubGlobal("fetch", fetchMock)

    renderChecker()
    // 0 GA4 events emitted on initial 0-click sample preload.
    expect(gtagSpy).not.toHaveBeenCalled()

    // 1. Sample bank click -> uppercase bank_code only
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="vcb"]')!.click()
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_checker_sample", {
      bank_code: "VCB",
    })

    // 2. 1-click AI summary while viewing sample -> source: "sample"
    const aiSummaryTrigger = container.querySelector<HTMLButtonElement>(
      "[data-statement-ai-summary] [data-ai-summary-trigger]"
    )!
    await act(async () => {
      aiSummaryTrigger.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_ai_summary_click", {
      source: "sample",
    })

    // Clicking copy summary button inside StatementAiSummaryCard must NOT re-fire statement_ai_summary_click.
    const countAfterSampleAi = gtagSpy.mock.calls.length
    const copySummaryBtn = container.querySelector<HTMLButtonElement>("[data-ai-summary-copy]")!
    await act(async () => {
      copySummaryBtn.click()
    })
    expect(gtagSpy).toHaveBeenCalledTimes(countAfterSampleAi)

    // 3. Local file select/drop -> extension enum ONLY (zero filename, size, phone, CCCD, or account number!)
    extractGridOverride.impl = async () => ({
      grid: [
        ["NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK"],
        ["Ngày giao dịch", "Số bút toán", "Phát sinh nợ", "Phát sinh có", "Số dư", "Nội dung giao dịch"],
        [
          "05/11/2026",
          "FT-SECRET-769",
          "0",
          "1.000.000",
          "11.000.000",
          "NGUYEN VAN BI MAT 0912345678 CCCD 079123456789 STK 19034567890123",
        ],
      ],
      truncatedByParser: false,
      pdfMeta: { totalPages: 1, processedPages: 1, truncatedByPages: false },
    })

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(
      fileInput,
      new File(["%PDF-1.4\n"], "sao-ke-nguyen-van-bi-mat-0912345678-19034567890123.pdf", {
        type: "application/pdf",
      })
    )
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("sao-ke-nguyen-van-bi-mat"))
    )

    expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_checker_file", {
      file_kind: "pdf",
    })

    // 4. 1-click AI summary while viewing local file -> source: "local_file"
    const localAiTrigger = container.querySelector<HTMLButtonElement>(
      "[data-statement-ai-summary] [data-ai-summary-trigger]"
    )!
    await act(async () => {
      localAiTrigger.click()
      await new Promise((resolve) => setTimeout(resolve, 25))
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "statement_ai_summary_click", {
      source: "local_file",
    })

    const serializedCalls = JSON.stringify(gtagSpy.mock.calls)
    expect(serializedCalls).not.toContain("sao-ke-nguyen-van-bi-mat")
    expect(serializedCalls).not.toContain("0912345678")
    expect(serializedCalls).not.toContain("079123456789")
    expect(serializedCalls).not.toContain("19034567890123")
    expect(serializedCalls).not.toContain("NGUYEN VAN BI MAT")
    expect(serializedCalls).not.toContain("FT-SECRET-769")

    // 5. Restricted route suppression & throwing gtag resilience
    gtagSpy.mockClear()
    window.location.href = "https://give.vn/embed/kiem-tra-sao-ke"
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="bidv"]')!.click()
    })
    expect(gtagSpy).not.toHaveBeenCalled()

    window.location.href = "https://give.vn/kiem-tra-sao-ke"
    window.gtag = () => {
      throw new Error("Adblocker")
    }
    expect(() => {
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-sample-bank="acb"]')!.click()
      })
    }).not.toThrow()
    expect(container.querySelector('[data-detected-bank="acb"]')).not.toBeNull()
  })

  it("computes offline Web Crypto SHA-256 fingerprint for local files, supports accessible copy button, omits on samples, and degrades gracefully when subtle is absent (DOS/Give#797)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    })

    renderChecker()
    // Omitted on synthetic sample presets
    expect(container.querySelector("[data-file-sha256-row]")).toBeNull()

    const csvPayload = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
      '10/12/2026,VCB797,0,2.000.000,12.000.000,"GV-DEMO-797 UNG HO MIEN TRUNG"',
    ].join("\n")
    const expectedSha256 = createHash("sha256").update(Buffer.from(csvPayload, "utf8")).digest("hex")

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const localFile = new File([csvPayload], "vcb-local-797.csv", { type: "text/csv" })
    await selectFile(fileInput, localFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-row]")))

    const shaRow = container.querySelector("[data-file-sha256-row]")!
    expect(normalizeText(shaRow.querySelector("[data-file-sha256-value]")?.textContent)).toBe(expectedSha256)
    expect(
      shaRow.querySelector(
        '[data-slot="infotip-trigger"][aria-label="Ý nghĩa mã vân tay tệp gốc SHA-256 khi đối chiếu sao kê"]'
      )
    ).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-print-sha256]")?.textContent)).toBe(expectedSha256)

    // Copy button swaps text without ever setting disabled (keeps keyboard focus) and alternates live announcement
    const copyBtn = shaRow.querySelector<HTMLButtonElement>("[data-copy-sha256]")!
    expect(copyBtn.disabled).toBe(false)
    expect(normalizeText(copyBtn.textContent)).toBe("Sao chép mã băm")

    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })
    expect(writeTextMock).toHaveBeenCalledWith(expectedSha256)
    expect(copyBtn.disabled).toBe(false)
    expect(normalizeText(copyBtn.textContent)).toBe("Đã sao chép")
    const firstLiveRaw = container.querySelector("[data-checker-live]")?.textContent ?? ""

    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })
    const secondLiveRaw = container.querySelector("[data-checker-live]")?.textContent ?? ""
    expect(secondLiveRaw).not.toBe(firstLiveRaw)

    // Switching back to sample preset clears SHA-256 row
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sample-bank="vcb"]')!.click()
    })
    expect(container.querySelector("[data-file-sha256-row]")).toBeNull()
    expect(normalizeText(container.querySelector("[data-print-sha256]")?.textContent)).toContain("Không áp dụng")

    // Graceful degradation when crypto.subtle is unavailable
    vi.stubGlobal("crypto", { subtle: undefined })
    await selectFile(fileInput, new File([csvPayload], "vcb-no-subtle.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("vcb-no-subtle.csv"))
    )
    expect(container.querySelector('[data-source-badge="local_file"]')).not.toBeNull()
    expect(container.querySelector("[data-file-sha256-row]")).toBeNull()
    expect(container.querySelector("[data-checker-error]")).toBeNull()
  })

  it("exports UTF-8 BOM Decree 13 PII-redacted CSV with formula neutralization even when raw PII preview is toggled ON on screen (DOS/Give#797)", async () => {
    const gvCode = makeReferenceCode("6T3W9K")
    const sensitiveCsv = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Tên người chuyển,Tài khoản đối ứng,Nội dung giao dịch",
      `12/12/2026,VCB01,0,4.500.000,14.500.000,"CONG TY DOI UNG BI MAT",19034567890123,"${gvCode} NGUYEN VAN BI MAT 0912345678 CCCD 079123456789 STK 19034567890123 donor@give.vn"`,
      '13/12/2026,VCB02,500.000,0,14.000.000,"NHA CUNG CAP",0071009876543,"=SUM(A1:A2) +84 987 654 321"',
    ].join("\n")

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const secretFile = new File([sensitiveCsv], "sao-ke-bi-mat-0912345678-19034567890123.csv", { type: "text/csv" })
    await selectFile(fileInput, secretFile)
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("sao-ke-bi-mat"))
    )

    // Toggle raw PII preview ON on screen (maskPii === false)
    const piiToggle = container.querySelector<HTMLButtonElement>("[data-pii-toggle]")!
    act(() => {
      piiToggle.click()
    })
    expect(piiToggle.getAttribute("aria-pressed")).toBe("false")
    expect(normalizeText(container.querySelector("[data-statement-ledger-card]")?.textContent)).toContain("0912345678")

    let capturedBlob: Blob | null = null
    let capturedDownloadName = ""
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlob = obj as Blob
      return "blob:https://give.vn/redacted-797"
    })
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    function captureAnchorDownload(this: HTMLAnchorElement) {
      capturedDownloadName = this.download
    }
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(captureAnchorDownload)

    try {
      const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")!
      expect(exportBtn.disabled).toBe(false)
      act(() => {
        exportBtn.click()
      })

      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(capturedBlob).not.toBeNull()
      expect(capturedDownloadName).toMatch(/^sao-ke-da-che-pii-vietcombank-\d{4}-\d{2}-\d{2}\.csv$/)

      const exportedBytes = new Uint8Array(await capturedBlob!.arrayBuffer())
      expect(Array.from(exportedBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
      const exportedCsv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(exportedBytes)
      expect(exportedCsv.startsWith("\uFEFF")).toBe(true)
      expect(exportedCsv).toContain(REDACTED_STATEMENT_CSV_HEADERS.join(","))

      // HARD DECREE 13 INVARIANT: ZERO raw PII or raw filename despite maskPii === false on screen!
      const combined = `${capturedDownloadName}\n${exportedCsv}`
      expect(combined).not.toContain("0912345678")
      expect(combined).not.toContain("987 654 321")
      expect(combined).not.toContain("079123456789")
      expect(combined).not.toContain("19034567890123")
      expect(combined).not.toContain("0071009876543")
      expect(combined).not.toContain("donor@give.vn")
      expect(combined).not.toContain("CONG TY DOI UNG BI MAT")
      expect(combined).not.toContain("sao-ke-bi-mat")

      // Masked PII, GV code, and Excel formula neutralization ('=CMD...) ARE present
      expect(exportedCsv).toContain(gvCode)
      expect(exportedCsv).toContain("09****678")
      expect(exportedCsv).toContain("09****321")
      expect(exportedCsv).toContain("0791****6789")
      expect(exportedCsv).toContain("****0123")
      expect(exportedCsv).toContain("****6543")
      expect(exportedCsv).toContain("[đã ẩn email]")
      expect(exportedCsv).toContain("'=SUM(A1:A2) 09****321")
    } finally {
      createObjectUrlSpy.mockRestore()
      revokeObjectUrlSpy.mockRestore()
      anchorClickSpy.mockRestore()
    }
  })

  it("triggers window.print() and renders monochrome-friendly A4 reconciliation report with top-20 discrepancy cap, SHA-256, GMT+7 timestamp, and VerificationQrCard (DOS/Give#797)", async () => {
    const gvCode = makeReferenceCode("9M4N7R")
    const csvLines = [
      "NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK",
      "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch",
    ]
    // 24 rows -> 23 tampered balance transitions (> 20 cap)
    for (let idx = 0; idx < 24; idx += 1) {
      const day = String((idx % 24) + 1).padStart(2, "0")
      const tamperedBalance = 20_000_000 + idx * 333_000
      const memo = idx === 0 ? `${gvCode} NGUYEN BI MAT 0912345678` : `Giao dịch kiểm tra #${idx + 1}`
      csvLines.push(`${day}/11/2026,FT${idx + 1},0,1.000.000,${tamperedBalance},"${memo}"`)
    }
    const payload = csvLines.join("\n")
    const expectedSha256 = createHash("sha256").update(Buffer.from(payload, "utf8")).digest("hex")

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([payload], "mb-tampered-0912345678.csv", { type: "text/csv" }))
    await waitForCondition(() => Boolean(container.querySelector('[data-balance-status="discrepancy"]')))
    await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-row]")))

    // Toggle raw PII ON on screen and verify print report STILL leaks zero raw PII or filename
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-pii-toggle]")!.click()
    })

    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })
    try {
      const printBtn = container.querySelector<HTMLButtonElement>("[data-print-reconciliation-report]")!
      expect(printBtn.disabled).toBe(false)
      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Reflect.deleteProperty(window, "print")
    }

    // Screen-only chrome carries print:hidden
    for (const selector of [
      "[data-statement-input-card]",
      "[data-statement-kpi-card]",
      '[role="search"]',
      "[data-statement-ledger-card]",
      "[data-statement-result-share]",
    ]) {
      expect(container.querySelector(selector)?.className).toContain("print:hidden")
    }

    const printReport = container.querySelector("[data-statement-print-report]")!
    expect(printReport.className).toContain("decree93-report-root")
    expect(printReport.className).toContain("hidden")
    expect(printReport.className).toContain("print:block")

    const discrepancyTableWrap = printReport.querySelector("[data-print-discrepancy-table]")?.parentElement
    expect(discrepancyTableWrap?.className).toContain("print:overflow-visible")

    const reportText = normalizeText(printReport.textContent)
    expect(reportText).toContain("MB Bank (BIN 970422)")
    expect(reportText).toContain("01/11/2026 – 24/11/2026")
    expect(reportText).toContain("24 giao dịch")
    expect(reportText).toContain("1 giao dịch")
    expect(reportText).toContain("(GMT+7)")
    expect(reportText).toContain(expectedSha256)
    expect(reportText).not.toContain("0912345678")
    expect(reportText).not.toContain("NGUYEN BI MAT")
    expect(reportText).not.toContain("mb-tampered")

    expect(printReport.querySelector('[data-print-balance-verdict="discrepancy"]')).not.toBeNull()
    expect(printReport.querySelectorAll("[data-print-discrepancy-row]")).toHaveLength(20)
    expect(normalizeText(printReport.querySelector("[data-print-discrepancy-omitted]")?.textContent)).toContain(
      "còn 3 vị trí lệch khác trên tổng 23 vị trí"
    )

    const qrCard = printReport.querySelector("[data-verification-qr-card]")!
    expect(qrCard).not.toBeNull()
    expect(qrCard.querySelector('[data-verification-qr="report"]')).toBeNull()
    expect(normalizeText(qrCard.querySelector('[data-verification-qr="statement"]')?.textContent)).toContain(
      "Công cụ kiểm tra sao kê độc lập (give.vn/kiem-tra-sao-ke)"
    )
    expect(qrCard.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/kiem-tra-sao-ke"
    )
    expect(normalizeText(qrCard.querySelector("[data-verification-qr-non-payment]")?.textContent)).toContain("SHA-256")

    // Strict DESIGN.md semantic token & zero-nested-card invariants
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
  })

  it("toggles Strict Zero-Memo CSV export mode to replace all free-text memos with canonical GV or unmatched placeholders (DOS/Give#807)", async () => {
    const gvCode = makeReferenceCode("3P8T5X")
    const csvPayload = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
      `12/12/2026,VCB01,0,2.500.000,12.500.000,"MBVCB SDT0912345678 ${gvCode} NGUYEN VAN BI MAT UNG HO"`,
      '13/12/2026,VCB02,0,500.000,13.000.000,"TRAN THI AN DANH CHUYEN KHOAN"',
      '14/12/2026,VCB03,300.000,0,12.700.000,"CHI MUA THUOC MEN CONG TY Y TE"',
    ].join("\n")

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([csvPayload], "zero-memo-check.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("zero-memo-check.csv"))
    )

    const zeroMemoCheckbox = container.querySelector<HTMLButtonElement>("[data-zero-memo-csv-toggle]")!
    expect(zeroMemoCheckbox).not.toBeNull()
    expect(zeroMemoCheckbox.getAttribute("aria-checked")).toBe("false")
    const hintId = zeroMemoCheckbox.getAttribute("aria-describedby") ?? ""
    expect(document.getElementById(hintId)?.getAttribute("role")).toBe("tooltip")

    act(() => {
      zeroMemoCheckbox.click()
    })
    expect(zeroMemoCheckbox.getAttribute("aria-checked")).toBe("true")

    const capturedBlobs: Blob[] = []
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlobs.push(obj as Blob)
      return `blob:https://give.vn/zero-memo-${capturedBlobs.length}`
    })
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})

    try {
      const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")!
      act(() => {
        exportBtn.click()
      })
      expect(capturedBlobs).toHaveLength(1)
      const zeroMemoCsvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[0].arrayBuffer())
      )
      expect(zeroMemoCsvText).toContain(`[Đã ẩn lời nhắn — Mã đối soát: ${gvCode}]`)
      expect(zeroMemoCsvText).toContain("[Đã ẩn lời nhắn tự do]")
      expect(zeroMemoCsvText).not.toContain("NGUYEN VAN BI MAT")
      expect(zeroMemoCsvText).not.toContain("TRAN THI AN DANH")
      expect(zeroMemoCsvText).not.toContain("CONG TY Y TE")
      expect(zeroMemoCsvText).not.toContain("0912345678")

      // Toggling back OFF restores normal PII-masked memo export (with glued SDT0912345678 masked!)
      act(() => {
        zeroMemoCheckbox.click()
      })
      expect(zeroMemoCheckbox.getAttribute("aria-checked")).toBe("false")
      act(() => {
        exportBtn.click()
      })
      expect(capturedBlobs).toHaveLength(2)
      const standardCsvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[1].arrayBuffer())
      )
      expect(standardCsvText).toContain("SDT09****678")
      expect(standardCsvText).not.toContain("0912345678")
      expect(standardCsvText).not.toContain("[Đã ẩn lời nhắn tự do]")
    } finally {
      createObjectUrlSpy.mockRestore()
      revokeObjectUrlSpy.mockRestore()
      anchorClickSpy.mockRestore()
    }
  })

  it("flushes live explicitPrintedAt synchronously before window.print() and on browser beforeprint events (DOS/Give#807)", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      vi.setSystemTime(new Date("2026-12-16T01:00:00.000Z")) // 08:00 16/12/2026 GMT+7
      renderChecker()
      expect(normalizeText(container.querySelector("[data-print-timestamp]")?.textContent)).toContain(
        "08:00 16/12/2026 (GMT+7)"
      )

      // Advance clock by 5h45m and assert DOM is updated SYNCHRONOUSLY inside window.print()
      vi.setSystemTime(new Date("2026-12-16T06:45:00.000Z")) // 13:45 16/12/2026 GMT+7
      let timestampSeenInsidePrint = ""
      let qrTimestampSeenInsidePrint = ""
      const printSpy = vi.fn(() => {
        timestampSeenInsidePrint = normalizeText(container.querySelector("[data-print-timestamp]")?.textContent)
        qrTimestampSeenInsidePrint = normalizeText(
          container.querySelector("[data-verification-qr-timestamp]")?.textContent
        )
      })
      Object.defineProperty(window, "print", { value: printSpy, configurable: true })

      act(() => {
        container.querySelector<HTMLButtonElement>("[data-print-reconciliation-report]")!.click()
      })

      expect(printSpy).toHaveBeenCalledTimes(1)
      expect(timestampSeenInsidePrint).toContain("13:45 16/12/2026 (GMT+7)")
      expect(qrTimestampSeenInsidePrint).toContain("Thời điểm in: 13:45 16/12/2026 (+07:00)")

      // Advance clock again and fire native beforeprint (e.g. Cmd+P / Ctrl+P)
      vi.setSystemTime(new Date("2026-12-16T09:20:00.000Z")) // 16:20 16/12/2026 GMT+7
      act(() => {
        window.dispatchEvent(new Event("beforeprint"))
      })
      expect(normalizeText(container.querySelector("[data-print-timestamp]")?.textContent)).toContain(
        "16:20 16/12/2026 (GMT+7)"
      )
      expect(normalizeText(container.querySelector("[data-verification-qr-timestamp]")?.textContent)).toContain(
        "Thời điểm in: 16:20 16/12/2026 (+07:00)"
      )
    } finally {
      Reflect.deleteProperty(window, "print")
      vi.useRealTimers()
    }
  })

  it("preserves active fileSha256 fingerprint when a subsequent second file fails local parsing (DOS/Give#807)", async () => {
    const gvCode = makeReferenceCode("7M2R9V")
    const validCsv = [
      "NGÂN HÀNG TMCP QUÂN ĐỘI - MB BANK",
      "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch",
      `15/12/2026,FT01,0,2.000.000,12.000.000,"${gvCode} UNG HO DONG BAO"`,
      '16/12/2026,FT02,500.000,0,11.500.000,"CHI MUA NHU YEU PHAM"',
    ].join("\n")
    const expectedShaA = createHash("sha256").update(Buffer.from(validCsv, "utf8")).digest("hex")

    renderChecker()
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([validCsv], "file-a-valid.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-file-sha256-value]")?.textContent?.includes(expectedShaA))
    )

    // Attempt to upload a broken CSV (NO_HEADER_FOUND) and an encrypted PDF (PDF_ENCRYPTED)
    await selectFile(
      fileInput,
      new File(["Tệp văn bản không phải bảng sao kê\nKhông có cột số tiền nào"], "file-b-broken.csv", {
        type: "text/csv",
      })
    )
    await waitForCondition(() => Boolean(container.querySelector("[data-checker-error]")))

    expect(normalizeText(container.querySelector("[data-local-file-name]")?.textContent)).toContain("file-a-valid.csv")
    expect(normalizeText(container.querySelector("[data-file-sha256-value]")?.textContent)).toBe(expectedShaA)
    expect(normalizeText(container.querySelector("[data-print-sha256]")?.textContent)).toBe(expectedShaA)

    const encryptedFile = new File([Buffer.from(createEncryptedPdfStub())], "file-c-locked.pdf", {
      type: "application/pdf",
    })
    await selectFile(fileInput, encryptedFile)
    await waitForCondition(() => Boolean(container.querySelector("[data-pdf-encrypted-callout]")))

    expect(normalizeText(container.querySelector("[data-local-file-name]")?.textContent)).toContain("file-a-valid.csv")
    expect(normalizeText(container.querySelector("[data-file-sha256-value]")?.textContent)).toBe(expectedShaA)
    expect(normalizeText(container.querySelector("[data-print-sha256]")?.textContent)).toBe(expectedShaA)
  })

  it("uses Firefox-safe triggerBlobDownload, honest Zero-Memo copy, local Zero-Memo GV-DEMO rejection, and conditional A4 QR copy without SHA-256 on sample presets (DOS/Give#818)", async () => {
    renderChecker()

    // 1. Initial built-in sample preset (!printModel.sha256Hex): A4 VerificationQrCard describes sample dataset honestly
    const sampleQrCard = container.querySelector("[data-statement-print-report] [data-verification-qr-card]")!
    expect(sampleQrCard).not.toBeNull()
    const sampleQrText = normalizeText(sampleQrCard.textContent)
    expect(sampleQrText).toContain(
      "Bản in này được xuất từ bộ dữ liệu mẫu minh họa dựng sẵn trên Give.vn (không có tệp gốc cục bộ hay mã băm SHA-256)."
    )
    const sampleNote = normalizeText(sampleQrCard.querySelector("[data-verification-qr-non-payment]")?.textContent)
    expect(sampleNote).not.toContain("SHA-256")

    // 2. Honest Zero-Memo checkbox label, InfoTip, and aria-live announcement
    const zeroMemoLabel = normalizeText(container.querySelector("[data-zero-memo-csv-label]")?.textContent)
    expect(zeroMemoLabel).toContain("Ẩn toàn bộ lời nhắn tự do (giữ ngày, loại GD, số tiền, số dư, TK đã che & mã GV)")
    const zeroMemoToggle = container.querySelector<HTMLButtonElement>("[data-zero-memo-csv-toggle]")!
    const zeroMemoTooltipId = zeroMemoToggle.getAttribute("aria-describedby") ?? ""
    const zeroMemoTooltipText = normalizeText(document.getElementById(zeroMemoTooltipId)?.textContent)
    expect(zeroMemoTooltipText).toContain("vẫn giữ nguyên ngày giao dịch, loại thu/chi, số tiền, số dư sau GD")
    expect(zeroMemoTooltipText).toContain("tài khoản đối ứng đã che và mã đối soát GV hợp lệ")

    act(() => {
      zeroMemoToggle.click()
    })
    const liveAnnouncement = normalizeText(container.querySelector("[data-checker-live]")?.textContent)
    expect(liveAnnouncement).toContain(
      "giữ ngày, loại giao dịch, số tiền, số dư, tài khoản đối ứng đã che và mã đối soát GV hợp lệ"
    )

    // 3. Built-in sample Zero-Memo CSV download preserves GV-DEMO-* and uses Firefox-safe triggerBlobDownload
    const capturedBlobs: Blob[] = []
    let anchorWasInBodyOnClick = false
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      capturedBlobs.push(obj as Blob)
      return `blob:https://give.vn/dl-818-${capturedBlobs.length}`
    })
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    function captureAnchorBody(this: HTMLAnchorElement) {
      anchorWasInBodyOnClick = document.body.contains(this)
    }
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(captureAnchorBody)

    try {
      vi.useFakeTimers()
      try {
        const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")!
        act(() => {
          exportBtn.click()
        })
        expect(anchorWasInBodyOnClick).toBe(true)
        expect(document.body.querySelector('a[href^="blob:https://give.vn/dl-818-"]')).toBeNull()
        expect(revokeObjectUrlSpy).not.toHaveBeenCalled()

        // triggerBlobDownload defers URL.revokeObjectURL by OBJECT_URL_REVOKE_DELAY_MS (10s), not 1s
        vi.advanceTimersByTime(1_000)
        expect(revokeObjectUrlSpy).not.toHaveBeenCalled()
        vi.advanceTimersByTime(OBJECT_URL_REVOKE_DELAY_MS - 1_000)
        expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:https://give.vn/dl-818-1")
      } finally {
        vi.useRealTimers()
      }

      const sampleZeroMemoCsv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[0].arrayBuffer())
      )
      expect(sampleZeroMemoCsv).toContain("GV-DEMO-204")

      // 4. Local-file Strict Zero-Memo CSV rejects GV-DEMO-* tokens while keeping checksum-valid GV codes,
      //    and A4 VerificationQrCard upgrades to SHA-256 local-file verification copy once fileSha256 resolves
      const validGv = makeReferenceCode("5M8P2W")
      const localCsvWithDemo = [
        "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
        "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
        `12/12/2026,VCB01,0,2.500.000,12.500.000,"${validGv} GV-DEMO-999 NGUYEN BI MAT"`,
        '13/12/2026,VCB02,0,500.000,13.000.000,"GV-DEMO-LEAK01 TRAN THI AN DANH"',
        '14/12/2026,VCB03,0,700.000,13.700.000,"GV-DEMO-0912345678 -GV-DEMO-0987654321 HÀGV-DEMO-0901234567 GV-DEMO-TK123456"',
      ].join("\n")

      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
      await selectFile(fileInput, new File([localCsvWithDemo], "local-818.csv", { type: "text/csv" }))
      await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-value]")))

      // Screen <RefCode> and masked ledger cells NEVER leak raw PII disguised inside GV-DEMO-* tokens
      const ledgerText = normalizeText(container.querySelector("[data-statement-ledger-card]")?.textContent)
      expect(ledgerText).not.toContain("0912345678")
      expect(ledgerText).not.toContain("0987654321")
      expect(ledgerText).not.toContain("0901234567")
      expect(ledgerText).not.toContain("TK123456")

      const localQrCard = container.querySelector("[data-statement-print-report] [data-verification-qr-card]")!
      expect(normalizeText(localQrCard.textContent)).toContain(
        "thả lại tệp gốc trên trình duyệt và đối chiếu khớp mã băm SHA-256 cùng chuỗi số dư liên tục chính xác tuyệt đối"
      )

      const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")!
      act(() => {
        exportBtn.click()
      })
      expect(capturedBlobs).toHaveLength(2)
      const localZeroMemoCsv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[1].arrayBuffer())
      )
      expect(localZeroMemoCsv).toContain(`[Đã ẩn lời nhắn — Mã đối soát: ${validGv}]`)
      expect(localZeroMemoCsv).not.toContain("GV-DEMO-999")
      expect(localZeroMemoCsv).not.toContain("GV-DEMO-LEAK01")
      expect(localZeroMemoCsv).not.toContain("0912345678")
      expect(localZeroMemoCsv).not.toContain("TK123456")

      // Standard CSV (zeroMemo: false) also leaks zero PII and omits GV-DEMO-* from Column 5 on local files
      act(() => {
        zeroMemoToggle.click()
      })
      act(() => {
        exportBtn.click()
      })
      expect(capturedBlobs).toHaveLength(3)
      const localStandardCsv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[2].arrayBuffer())
      )
      expect(localStandardCsv).toContain(`,${validGv},${validGv} GV-DEMO-999 NGUYEN BI MAT,`)
      expect(localStandardCsv).toContain(",,GV-DEMO-LEAK01 TRAN THI AN DANH,")
      expect(localStandardCsv).not.toContain("0912345678")
      expect(localStandardCsv).not.toContain("0987654321")
      expect(localStandardCsv).not.toContain("0901234567")
      expect(localStandardCsv).not.toContain("TK123456")
    } finally {
      createObjectUrlSpy.mockRestore()
      revokeObjectUrlSpy.mockRestore()
      anchorClickSpy.mockRestore()
    }
  })

  it("keeps rendered copy, InfoTips, aria-labels, live announcements, exported CSV, and A4 print report free of BigInt, RAM, PII, Web Crypto, and UTF-8 BOM jargon directly from export.ts (DOS/Give#828, DOS/Give#839)", async () => {
    const jargonPattern =
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM|64\s*ký\s*tự\s*hex|byte\s*gốc/iu
    const clientSource = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "StatementCheckerClient.tsx"),
      "utf8"
    )
    expect(clientSource).not.toContain("toPlainVietnamesePrintModel")

    const collectUserFacingCopy = () => {
      const textParts: string[] = []
      const collectTextNodes = (node: Node) => {
        if (node.nodeType === 3) {
          const value = node.nodeValue?.trim()
          if (value) textParts.push(value)
          return
        }
        for (const child of Array.from(node.childNodes)) {
          collectTextNodes(child)
        }
      }
      collectTextNodes(container)
      const labels = Array.from(container.querySelectorAll("[aria-label], [placeholder], [title], [alt]"))
        .flatMap((el) => [
          el.getAttribute("aria-label") ?? "",
          el.getAttribute("placeholder") ?? "",
          el.getAttribute("title") ?? "",
          el.getAttribute("alt") ?? "",
        ])
        .filter(Boolean)
      return normalizeText([...textParts, ...labels].join(" "))
    }

    // 1. Preloaded 0-click sample state (including hidden A4 print report)
    renderChecker()
    expect(collectUserFacingCopy()).not.toMatch(jargonPattern)

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!

    // 2. Unrecognized header state mounting [data-ai-mapper-panel]
    await selectFile(
      fileInput,
      new File(["ColA,ColB,ColC\n01/11/2026,100000,NOTE"], "exotic-828.csv", { type: "text/csv" })
    )
    await waitForCondition(() => Boolean(container.querySelector("[data-ai-mapper-panel]")))
    expect(collectUserFacingCopy()).not.toMatch(jargonPattern)

    // 3. Local cryptic bank CSV (content-math detection, 0 redacted items, SHA-256 row + InfoTip + A4 QR)
    const crypticZeroPersonalCsv = [
      "AGRIBANK - SAO KE TAI KHOAN",
      "D,Ref,Dr,Cr,Bal,Txt",
      '01/11/2026,AG01,0,2.000.000,12.000.000,"UNG HO DOT 1"',
      '02/11/2026,AG02,0,3.000.000,15.000.000,"UNG HO DOT 2"',
      '03/11/2026,AG03,4.000.000,0,11.000.000,"CHI VAT TU"',
      '04/11/2026,AG04,0,1.000.000,12.000.000,"UNG HO DOT 3"',
    ].join("\n")
    await selectFile(fileInput, new File([crypticZeroPersonalCsv], "agribank-828.csv", { type: "text/csv" }))
    await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-row]")))
    expect(collectUserFacingCopy()).not.toMatch(jargonPattern)
    expect(normalizeText(container.querySelector("[data-file-sha256-row]")?.textContent)).toContain(
      "ngay trên trình duyệt của bạn"
    )

    // 4. Redacted CSV export keeps canonical sao-ke-da-che-pii-* filename while CSV header/cells and live announcement stay jargon-free
    let capturedDownloadName = ""
    const capturedBlobs: Blob[] = []
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      if (obj instanceof Blob) capturedBlobs.push(obj)
      return "blob:https://give.vn/redacted-828"
    })
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    function captureDownloadName(this: HTMLAnchorElement) {
      capturedDownloadName = this.download
    }
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(captureDownloadName)
    try {
      act(() => {
        container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")!.click()
      })
      expect(capturedDownloadName).toMatch(/^sao-ke-da-che-pii-agribank-\d{4}-\d{2}-\d{2}\.csv$/)
      expect(capturedBlobs).toHaveLength(1)
      const downloadedCsv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
        new Uint8Array(await capturedBlobs[0].arrayBuffer())
      )
      expect(downloadedCsv.split("\r\n")[0]).toContain("Nội dung đã che dữ liệu cá nhân")
      expect(downloadedCsv).not.toMatch(jargonPattern)
      expect(collectUserFacingCopy()).not.toMatch(jargonPattern)
    } finally {
      createObjectUrlSpy.mockRestore()
      revokeObjectUrlSpy.mockRestore()
      anchorClickSpy.mockRestore()
    }

    // 5. Fallback local-file state when crypto.subtle is unavailable (zero "Web Crypto" or "BigInt" in A4 report)
    vi.stubGlobal("crypto", { subtle: undefined })
    await selectFile(fileInput, new File([crypticZeroPersonalCsv], "agribank-no-crypto-828.csv", { type: "text/csv" }))
    await waitForCondition(() =>
      Boolean(container.querySelector("[data-local-file-name]")?.textContent?.includes("agribank-no-crypto-828.csv"))
    )
    expect(container.querySelector("[data-file-sha256-row]")).toBeNull()
    expect(collectUserFacingCopy()).not.toMatch(jargonPattern)
  })

  it("wraps reconciliation KPI status badges cleanly via Badge wrap prop inside a min-w-0 header row (DOS/Give#1324)", async () => {
    renderChecker()

    const assertSmWrappedBadge = (badge: Element | null, label: string) => {
      expect(badge, label).not.toBeNull()
      const classes = badge!.className.split(/\s+/)
      expect(classes, label).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes, label).not.toContain("h-6")
      expect(classes, label).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/), `${label} parent`).toContain("min-w-0")
    }

    assertSmWrappedBadge(container.querySelector('[data-source-badge="sample"]'), "sample source badge")
    assertSmWrappedBadge(container.querySelector('[data-detected-bank="mb"]'), "detected bank badge")
    assertSmWrappedBadge(container.querySelector('[data-balance-status="continuous"]'), "balance status badge")
    expect(container.querySelector('[data-balance-status="continuous"]')?.className.split(/\s+/)).toContain(
      "tabular-nums"
    )

    const localCsv = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
      '12/12/2026,VCB01,0,2.500.000,12.500.000,"UNG HO"',
    ].join("\n")
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([localCsv], "vcb-wrap-1324.csv", { type: "text/csv" }))
    await waitForCondition(() => container.querySelector('[data-source-badge="local_file"]') !== null)

    assertSmWrappedBadge(container.querySelector('[data-source-badge="local_file"]'), "local file source badge")
  })

  it("mounts print:hidden StatementAuditShareKit in the results panel and updates captions live with SHA-256 when a local statement is analyzed (Give v113C, DOS/Give#1526)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const gtag = vi.fn()
    window.gtag = gtag
    window.history.replaceState({}, "", "/kiem-tra-sao-ke")

    renderChecker()

    const shareKit = container.querySelector<HTMLElement>("[data-statement-audit-share-kit]")!
    expect(shareKit).not.toBeNull()
    expect(shareKit.className).toContain("print:hidden")
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    const initialZalo = shareKit.querySelector('[data-audit-share-preview="zalo"]')?.textContent ?? ""
    expect(initialZalo).toContain("MB Bank")
    expect(initialZalo).toContain("Dữ liệu mẫu minh họa")
    expect(initialZalo).toContain("https://give.vn/kiem-tra-sao-ke")
    expect(initialZalo).not.toContain("SHA-256")
    expect(initialZalo).not.toContain("0900000123")
    expect(initialZalo).not.toContain("GV-DEMO-204")

    const validGv = makeReferenceCode("5M8P2W")
    const localCsv = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
      `12/12/2026,VCB01,0,2.500.000,12.500.000,"${validGv} NGUYEN VAN AN SDT 0912345678 UNG HO",19034567890123`,
      '13/12/2026,VCB02,1.000.000,0,11.500.000,"CHI VAT TU",19039999888877',
    ].join("\n")

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([localCsv], "sao-ke-rieng-tu-0912345678.csv", { type: "text/csv" }))
    await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-value]")))

    const fullSha = container.querySelector("[data-file-sha256-value]")?.textContent?.trim() ?? ""
    expect(fullSha).toMatch(/^[a-f0-9]{64}$/)
    const sha12 = fullSha.slice(0, 12)

    const updatedZalo = container.querySelector('[data-audit-share-preview="zalo"]')?.textContent ?? ""
    expect(updatedZalo).toContain("Vietcombank")
    expect(updatedZalo).not.toContain("Dữ liệu mẫu minh họa")
    expect(updatedZalo).toContain("2 giao dịch")
    expect(updatedZalo).toContain("2.500.000 ₫")
    expect(updatedZalo).toContain(sha12)
    expect(updatedZalo).not.toContain(fullSha)
    expect(updatedZalo).not.toContain("0912345678")
    expect(updatedZalo).not.toContain("19034567890123")
    expect(updatedZalo).not.toContain("NGUYEN VAN AN")
    expect(updatedZalo).not.toContain("sao-ke-rieng-tu")
    expect(updatedZalo).not.toContain(validGv)

    // Switch to Community Comment tab and copy with GA4 telemetry
    const commentTab = container.querySelector<HTMLButtonElement>('[data-audit-share-tab="comment"]')!
    act(() => {
      commentTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      commentTab.click()
    })
    const commentPreview = container.querySelector('[data-audit-share-preview="comment"]')?.textContent ?? ""
    expect(commentPreview).toContain("Vietcombank")
    expect(commentPreview).toContain(sha12)

    const copyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-audit-comment"]')!
    await act(async () => {
      copyBtn.click()
    })
    expect(writeText).toHaveBeenCalledWith(commentPreview)
    expect(gtag).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
  })

  it("mounts print:hidden StatementAuditCardExportButton inside export actions alongside CSV and A4 PDF buttons (Give v115C, DOS/Give#1548)", () => {
    renderChecker()

    const exportActions = container.querySelector<HTMLElement>("[data-statement-export-actions]")!
    const cardButton = exportActions.querySelector<HTMLButtonElement>("[data-export-statement-audit-card]")!
    const statusRegion = exportActions.querySelector<HTMLElement>("[data-statement-audit-card-status]")!

    expect(cardButton).not.toBeNull()
    expect(cardButton.textContent).toContain("Tải thẻ ảnh PNG (Zalo / FB)")
    expect(cardButton.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(statusRegion.getAttribute("aria-live")).toBe("polite")
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("supports direct paste-from-Excel/Sheets/Zalo (TSV/CSV) 100% locally with zero network requests, bounds, error states, and 1-tap clear (Give v138B, DOS/Give#1804)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    renderChecker()

    const switchTab = (tab: "file" | "paste") => {
      const btn = container.querySelector<HTMLButtonElement>(`[data-input-tab="${tab}"]`)!
      act(() => {
        btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        btn.click()
      })
    }

    const setTextareaValue = (textarea: HTMLTextAreaElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
      act(() => {
        setter?.call(textarea, value)
        textarea.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }

    // 1. Switch to paste tab; verify initial accessibility & zero U+2014 em-dashes in new UI copy
    switchTab("paste")
    const pastePanel = container.querySelector<HTMLFormElement>("[data-paste-panel]")!
    const textarea = pastePanel.querySelector<HTMLTextAreaElement>("[data-paste-textarea]")!
    const submitBtn = pastePanel.querySelector<HTMLButtonElement>("[data-paste-submit]")!
    const clearBtn = pastePanel.querySelector<HTMLButtonElement>("[data-paste-clear]")!

    expect(pastePanel.textContent).not.toContain("\u2014")
    expect(textarea.className).toContain("[field-sizing:fixed]")
    expect(textarea.getAttribute("aria-invalid")).toBe("false")
    expect(submitBtn.className.split(/\s+/)).toContain("min-h-11")
    expect(clearBtn.className.split(/\s+/)).toContain("min-h-11")
    expect(clearBtn.disabled).toBe(true)

    // 2. Empty paste submit shows Vietnamese error, links aria-describedby, focuses textarea
    act(() => {
      submitBtn.click()
    })
    const emptyError = container.querySelector("[data-paste-error]")!
    expect(emptyError).not.toBeNull()
    expect(emptyError.textContent).not.toContain("\u2014")
    expect(textarea.getAttribute("aria-invalid")).toBe("true")
    expect(textarea.getAttribute("aria-describedby")).toContain(emptyError.id)
    expect(document.activeElement).toBe(textarea)
    expect(fetchSpy).not.toHaveBeenCalled()

    // 3. Invalid non-tabular Zalo message shows clear Vietnamese error without AI mapper
    setTextareaValue(textarea, "Xin chào anh chị, em gửi tạm danh sách nha")
    expect(container.querySelector("[data-paste-error]")).toBeNull()
    act(() => {
      submitBtn.click()
    })
    const invalidError = container.querySelector("[data-paste-error]")!
    expect(invalidError.textContent).toContain("Chưa nhận diện được các cột sao kê")
    expect(invalidError.textContent).not.toContain("\u2014")
    expect(container.querySelector("[data-ai-mapper-panel]")).toBeNull()

    // 4. Oversized clipboard paste (> 5 MB) is prevented immediately with alert
    const oversizedPaste = "a".repeat(5 * 1024 * 1024 + 10)
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { getData: (type: string) => (type === "text" ? oversizedPaste : "") },
    })
    act(() => {
      textarea.dispatchEvent(pasteEvent)
    })
    expect(pasteEvent.defaultPrevented).toBe(true)
    expect(container.querySelector("[data-paste-error]")?.textContent).toContain("5 MB")
    expect(textarea.value).not.toBe(oversizedPaste)

    // 5. Valid Excel/Sheets TSV paste runs full local audit with zero network requests & PII masking
    const gvCode = makeReferenceCode("5M7K2P")
    const tsvStatement = [
      "NGAN HANG TMCP QUAN DOI - MB BANK",
      "Ngày giao dịch\tSố bút toán\tPhát sinh nợ\tPhát sinh có\tSố dư\tNội dung giao dịch\tTài khoản đối ứng",
      `01/11/2026\tFT001\t0\t1.000.000\t11.000.000\t${gvCode} NGUYEN A SDT 0909123456\t190011223344`,
      "02/11/2026\tFT002\t0\t2.000.000\t13.000.000\tUNG HO NUOC SACH\t190055667788",
    ].join("\n")

    setTextareaValue(textarea, tsvStatement)
    act(() => {
      submitBtn.click()
    })

    expect(container.querySelector("[data-paste-error]")).toBeNull()
    expect(container.querySelector("[data-paste-active-note]")?.textContent).toContain("TSV (dấu Tab)")
    expect(container.querySelector('[data-source-badge="local_file"]')?.textContent).toContain(
      "Dữ liệu dán trực tiếp (chỉ xử lý cục bộ)"
    )
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    expect(container.querySelector("[data-kpi-total]")?.textContent).toContain("2 giao dịch")
    expect(container.querySelector("[data-kpi-matched]")?.textContent).toContain("1 giao dịch")
    expect(container.querySelector("[data-file-sha256-row]")).toBeNull()
    expect(container.querySelector("[data-statement-ledger-card]")?.textContent).not.toContain("0909123456")
    expect(container.querySelector("[data-statement-ledger-card]")?.textContent).toContain("09****456")
    expect(container.querySelector("[data-statement-ledger-card]")?.textContent).toContain("****3344")
    expect(container.querySelector("[data-statement-print-report]")?.textContent).not.toContain("0909123456")
    const printReport = container.querySelector("[data-statement-print-report]")!
    expect(printReport.querySelector("[data-print-source]")?.textContent).toContain("Dữ liệu dán trực tiếp (TSV)")
    expect(printReport.querySelector("[data-print-source]")?.textContent).not.toContain("Tệp TSV")
    expect(printReport.querySelector("[data-print-sha256]")?.textContent).toContain(
      "Không áp dụng (dữ liệu dán trực tiếp, không có tệp gốc)"
    )
    expect(printReport.querySelector("[data-print-sha256]")?.textContent).not.toContain("trình duyệt chưa hỗ trợ")
    expect(printReport.textContent).not.toContain("chưa tạo được mã băm SHA-256")
    expect(fetchSpy).not.toHaveBeenCalled()

    // 6. Ctrl+Enter submits quoted CSV paste cleanly (and skips IME composition)
    const csvStatement = [
      "Ngày giao dịch,Phát sinh nợ,Phát sinh có,Số dư,Nội dung",
      '03/11/2026,0,500.000,10.500.000,"Ủng hộ đợt 1, nước sạch"',
      '04/11/2026,200.000,0,10.300.000,"Chi vận chuyển"',
    ].join("\n")
    setTextareaValue(textarea, csvStatement)

    const composingEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(composingEnter, "isComposing", { value: true })
    act(() => {
      textarea.dispatchEvent(composingEnter)
    })
    // Still showing previous TSV note because IME composition was active
    expect(container.querySelector("[data-paste-active-note]")?.textContent).toContain("TSV (dấu Tab)")

    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })
      )
    })
    expect(container.querySelector("[data-paste-active-note]")?.textContent).toContain("CSV (dấu phẩy)")
    expect(container.querySelector('[data-balance-status="continuous"]')).not.toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()

    // 7. 1-tap clear empties textarea, resets error, and returns focus to textarea
    act(() => {
      clearBtn.click()
    })
    expect(textarea.value).toBe("")
    expect(clearBtn.disabled).toBe(true)
    expect(document.activeElement).toBe(textarea)

    // 8. File upload dropzone mode remains intact when switching back
    switchTab("file")
    expect(container.querySelector("[data-dropzone]")).not.toBeNull()
    expect(container.querySelector<HTMLInputElement>('input[type="file"]')?.getAttribute("accept")).toBe(
      ".csv,.tsv,.txt,.xlsx,.pdf"
    )
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("preserves File-tab pending AI mapper state when Paste tab submits empty/invalid text (Give v138B, DOS/Give#1804)", async () => {
    renderChecker()

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(
      fileInput,
      new File(["ColA,ColB,ColC\n01/11/2026,100000,NOTE"], "exotic-paste-preserve.csv", { type: "text/csv" })
    )
    await waitForCondition(() => Boolean(container.querySelector("[data-ai-mapper-panel]")))

    const pasteTab = container.querySelector<HTMLButtonElement>('[data-input-tab="paste"]')!
    act(() => {
      pasteTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      pasteTab.click()
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-paste-submit]")!.click()
    })
    expect(container.querySelector("[data-paste-error]")).not.toBeNull()

    const fileTab = container.querySelector<HTMLButtonElement>('[data-input-tab="file"]')!
    act(() => {
      fileTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      fileTab.click()
    })
    expect(container.querySelector("[data-ai-mapper-panel]")).not.toBeNull()
  })

  it("avoids false Sacombank attribution on generic CSV/TSV pastes, clears all stale paste results on Xóa nội dung, and keeps second paste isolated (DOS/Give#1846)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    })

    renderChecker()

    const switchTab = (tab: "file" | "paste") => {
      const btn = container.querySelector<HTMLButtonElement>(`[data-input-tab="${tab}"]`)!
      act(() => {
        btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        btn.click()
      })
    }

    const setTextareaValue = (textarea: HTMLTextAreaElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
      act(() => {
        setter?.call(textarea, value)
        textarea.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }

    switchTab("paste")
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-paste-textarea]")!
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-paste-submit]")!
    const clearBtn = container.querySelector<HTMLButtonElement>("[data-paste-clear]")!

    const variants = [
      {
        label: "CSV",
        delimiterLabel: "CSV (dấu phẩy)",
        firstPaste: ["Ngày,Mô tả,Thu,Chi", "02/01/2027,DEMO-THU,100000,0", "02/01/2027,DEMO-CHI,0,20000"].join("\n"),
        secondPaste: ["Ngày,Mô tả,Thu,Chi", "03/01/2027,SECOND-ONLY-CSV,50000,0"].join("\n"),
        secondMarker: "SECOND-ONLY-CSV",
      },
      {
        label: "TSV",
        delimiterLabel: "TSV (dấu Tab)",
        firstPaste: ["Ngày\tMô tả\tThu\tChi", "02/01/2027\tDEMO-THU\t100000\t0", "02/01/2027\tDEMO-CHI\t0\t20000"].join(
          "\n"
        ),
        secondPaste: ["Ngày\tMô tả\tThu\tChi", "03/01/2027\tSECOND-ONLY-TSV\t50000\t0"].join("\n"),
        secondMarker: "SECOND-ONLY-TSV",
      },
    ] as const

    for (const variant of variants) {
      writeTextMock.mockClear()

      // 1. Paste generic Thu/Chi fixture without bank information
      setTextareaValue(textarea, variant.firstPaste)
      act(() => {
        submitBtn.click()
      })

      expect(container.querySelector("[data-paste-error]")).toBeNull()
      expect(container.querySelector("[data-paste-active-note]")?.textContent).toContain(variant.delimiterLabel)
      expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(2)

      // Totals are accurate: 100.000 ₫ in, 20.000 ₫ out (net 80.000 ₫)
      expect(normalizeText(container.querySelector("[data-kpi-total]")?.textContent)).toContain("2 giao dịch")
      expect(normalizeText(container.querySelector("[data-kpi-total]")?.textContent)).toContain("100.000 ₫")
      expect(normalizeText(container.querySelector("[data-kpi-outbound]")?.textContent)).toContain("20.000 ₫")

      // Badge explicitly says "Chưa xác định ngân hàng" — NEVER Sacombank anywhere in UI, share kit, bottom share, or print report
      const bankBadge = container.querySelector('[data-detected-bank="generic"]')
      expect(bankBadge, `${variant.label} generic bank badge`).not.toBeNull()
      expect(normalizeText(bankBadge?.textContent)).toBe("Chưa xác định ngân hàng")
      expect(normalizeText(container.querySelector("[data-statement-kpi-card]")?.textContent)).not.toMatch(/sacombank/i)
      expect(normalizeText(container.querySelector("[data-statement-print-report]")?.textContent)).toContain(
        "Chưa xác định ngân hàng"
      )
      expect(normalizeText(container.querySelector("[data-statement-print-report]")?.textContent)).not.toMatch(
        /sacombank/i
      )

      const zaloPreview = container.querySelector('[data-audit-share-preview="zalo"]')?.textContent ?? ""
      expect(zaloPreview).toContain("100.000 ₫")
      expect(zaloPreview).toContain("20.000 ₫")
      expect(zaloPreview).not.toMatch(/sacombank/i)
      expect(zaloPreview).not.toContain("\u2014")

      // Bottom contextual Zalo share text omits bank name cleanly and has zero U+2014 em-dashes
      const bottomZaloBtn = container.querySelector<HTMLButtonElement>(
        '[data-statement-result-share] [data-share-action="zalo"]'
      )!
      await act(async () => {
        bottomZaloBtn.click()
      })
      const copiedShare = String(writeTextMock.mock.calls[0]?.[0] ?? "")
      expect(copiedShare).toContain("Đã đối soát cục bộ sao kê:")
      expect(copiedShare).not.toMatch(/sacombank/i)
      expect(copiedShare).not.toContain("\u2014")

      // 2. Click Xóa nội dung -> clears textarea AND all paste-originated rows, totals, share text, and exports
      expect(clearBtn.disabled).toBe(false)
      act(() => {
        clearBtn.click()
      })

      expect(textarea.value).toBe("")
      expect(clearBtn.disabled).toBe(true)
      expect(document.activeElement).toBe(textarea)
      expect(container.querySelector("[data-paste-active-note]")).toBeNull()
      expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(0)
      expect(container.querySelector("[data-statement-kpi-card]")).toBeNull()
      expect(container.querySelector("[data-statement-ledger-card]")).toBeNull()
      expect(container.querySelector("[data-statement-audit-share-kit]")).toBeNull()
      expect(container.querySelector("[data-statement-result-share]")).toBeNull()
      expect(container.querySelector("[data-statement-ai-summary]")).toBeNull()
      expect(container.querySelector("[data-statement-print-report]")).toBeNull()
      expect(container.querySelector("[data-export-redacted-csv]")).toBeNull()
      expect(container.querySelector("[data-print-reconciliation-report]")).toBeNull()
      expect(container.querySelector("[data-export-statement-audit-card]")).toBeNull()

      const clearedState = container.querySelector("[data-statement-cleared-state]")
      expect(clearedState).not.toBeNull()
      expect(clearedState?.textContent ?? "").not.toContain("\u2014")
      expect(container.textContent ?? "").not.toContain("DEMO-THU")
      expect(container.textContent ?? "").not.toContain("DEMO-CHI")
      expect(container.textContent ?? "").not.toContain("100.000")
      expect(container.textContent ?? "").not.toContain("20.000")
      expect(container.innerHTML).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
      )

      // 3. Second paste after clearing contains ONLY the new rows
      setTextareaValue(textarea, variant.secondPaste)
      act(() => {
        submitBtn.click()
      })
      expect(container.querySelector("[data-statement-cleared-state]")).toBeNull()
      expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(1)
      expect(normalizeText(container.querySelector("[data-kpi-total]")?.textContent)).toContain("1 giao dịch")
      expect(normalizeText(container.querySelector("[data-kpi-total]")?.textContent)).toContain("50.000 ₫")
      expect(normalizeText(container.querySelector("[data-kpi-outbound]")?.textContent)).toContain("0 ₫")
      const ledgerText = normalizeText(container.querySelector("[data-statement-ledger-card]")?.textContent)
      expect(ledgerText).toContain(variant.secondMarker)
      expect(ledgerText).not.toContain("DEMO-THU")
      expect(ledgerText).not.toContain("DEMO-CHI")
      expect(container.querySelector('[data-detected-bank="generic"]')).not.toBeNull()

      // 4. Even if user manually clears textarea text via Backspace, Xóa nội dung stays enabled while paste result is active
      setTextareaValue(textarea, "")
      expect(clearBtn.disabled).toBe(false)
      act(() => {
        clearBtn.click()
      })
      expect(container.querySelector("[data-statement-cleared-state]")).not.toBeNull()
      expect(clearBtn.disabled).toBe(true)
    }

    // Genuine Sacombank statement pasted directly still detects Sacombank accurately
    const genuineSacombankPaste = [
      "NGAN HANG TMCP SAI GON THUONG TIN - SACOMBANK",
      "Ngày chứng từ\tSố chứng từ\tRút tiền (VND)\tNộp tiền (VND)\tSố dư cuối\tChi tiết giao dịch",
      "02/01/2027\tSTB001\t0\t100.000\t1.100.000\tUNG HO NUOC SACH",
    ].join("\n")
    setTextareaValue(textarea, genuineSacombankPaste)
    act(() => {
      submitBtn.click()
    })
    expect(normalizeText(container.querySelector('[data-detected-bank="sacombank"]')?.textContent)).toBe(
      "Nhận diện: Sacombank"
    )
    expect(container.querySelector('[data-audit-share-preview="zalo"]')?.textContent ?? "").toContain("Sacombank")
  })

  it("does NOT clear an unrelated active local file-upload result when clicking Xóa nội dung on the Paste tab (DOS/Give#1846)", async () => {
    renderChecker()

    const localCsv = [
      "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM - VIETCOMBANK",
      "Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung giao dịch",
      '02/01/2027,VCB-FILE-01,0,3.000.000,13.000.000,"FILE-UPLOAD-ROW-ALPHA"',
      '03/01/2027,VCB-FILE-02,500.000,0,12.500.000,"FILE-UPLOAD-ROW-BETA"',
    ].join("\n")

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    await selectFile(fileInput, new File([localCsv], "vcb-active-upload.csv", { type: "text/csv" }))
    await waitForCondition(() => Boolean(container.querySelector("[data-file-sha256-value]")))
    const expectedSha = container.querySelector("[data-file-sha256-value]")?.textContent?.trim() ?? ""
    expect(expectedSha).toMatch(/^[a-f0-9]{64}$/)

    // Switch to Paste tab, type draft text, and trigger an invalid submit error
    const pasteTab = container.querySelector<HTMLButtonElement>('[data-input-tab="paste"]')!
    act(() => {
      pasteTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      pasteTab.click()
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("[data-paste-textarea]")!
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-paste-submit]")!
    const clearBtn = container.querySelector<HTMLButtonElement>("[data-paste-clear]")!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    act(() => {
      setter?.call(textarea, "Tin nhắn Zalo không phải bảng sao kê")
      textarea.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => {
      submitBtn.click()
    })
    expect(container.querySelector("[data-paste-error]")).not.toBeNull()

    // Click Xóa nội dung -> clears textarea & paste error, but preserves the active file-upload result completely!
    act(() => {
      clearBtn.click()
    })

    expect(textarea.value).toBe("")
    expect(container.querySelector("[data-paste-error]")).toBeNull()
    expect(container.querySelector("[data-statement-cleared-state]")).toBeNull()
    expect(container.querySelector('[data-detected-bank="vcb"]')).not.toBeNull()
    expect(container.querySelector("[data-file-sha256-value]")?.textContent?.trim()).toBe(expectedSha)
    expect(container.querySelectorAll("[data-statement-row]")).toHaveLength(2)
    expect(normalizeText(container.querySelector("[data-statement-ledger-card]")?.textContent)).toContain(
      "FILE-UPLOAD-ROW-ALPHA"
    )
    expect(container.querySelector<HTMLButtonElement>("[data-export-redacted-csv]")?.disabled).toBe(false)
    expect(container.querySelector('[data-audit-share-preview="zalo"]')?.textContent ?? "").toContain("Vietcombank")

    // Switching back to File tab still shows the active uploaded filename
    const fileTab = container.querySelector<HTMLButtonElement>('[data-input-tab="file"]')!
    act(() => {
      fileTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      fileTab.click()
    })
    expect(container.querySelector("[data-local-file-name]")?.textContent).toContain("vcb-active-upload.csv")
  })
})
