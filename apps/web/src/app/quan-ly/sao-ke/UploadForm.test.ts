// @vitest-environment happy-dom
/**
 * UploadForm auto-detect 47-bank dropzone & inline preflight preview tests (DOS/Give#609, DOS/Give#730):
 * - All 47 NAPAS banks (both the 38 universal banks and the 9 dedicated banks) default to
 *   zero-friction hidden `parser="auto"` with `select#parser` hidden by default.
 * - Optional manual parser override disclosure (`[data-parser-override-toggle]`) lets advanced
 *   users pick an explicit parser when needed and switch back to `auto`.
 * - Accessible drag-and-drop + click dropzone (`accept=".csv,.xlsx"`, max 5 MB badge, semantic tokens).
 * - Advisory client-side preflight preview strip shows detected bank, row count, running-balance
 *   continuity, and `GV…` count on valid CSV/XLSX, or a non-blocking warning + `/kiem-tra-sao-ke`
 *   link on PDF / unrecognized headers without ever blocking submission.
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getSampleBankPreset, StatementCheckerError } from "@/lib/statement-checker"

import { UploadForm, type UploadChoice } from "./UploadForm"

const extractPdfMock = vi.hoisted(() => vi.fn())
vi.mock("@/lib/statement-checker/pdf-parser", () => ({
  extractPdfStatementGrid: extractPdfMock,
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

const AGRIBANK_ACCOUNT: UploadChoice = {
  id: "11111111-1111-4111-8111-111111111111",
  label: "Agribank · ****1234",
  parsers: [{ name: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" }],
}

const VCB_ACCOUNT: UploadChoice = {
  id: "22222222-2222-4222-8222-222222222222",
  bankBin: "970436",
  label: "Vietcombank · ****5678",
  parsers: [
    { name: "vietcombank", label: "Vietcombank (CSV / Excel)" },
    { name: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" },
  ],
}

const TCB_ACCOUNT: UploadChoice = {
  id: "44444444-4444-4444-8444-444444444444",
  bankBin: "970407",
  label: "Techcombank · ****9012",
  parsers: [
    { name: "tcb-business", label: "Techcombank Business (CSV / Excel)" },
    { name: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" },
  ],
}

function setSelectValue(select: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value)
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  extractPdfMock.mockReset()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
})

describe("UploadForm auto-detect dropzone & inline preflight preview (DOS/Give#730)", () => {
  it("defaults to hidden parser='auto' and hides select#parser for both 38-bank and 9-bank accounts", () => {
    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [AGRIBANK_ACCOUNT, VCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const hiddenParser = container.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser).not.toBeNull()
    expect(hiddenParser?.value).toBe("auto")
    expect(container.querySelector("select#parser")).toBeNull()
    expect(container.textContent).toContain("Tự động nhận diện · ngân hàng Việt Nam")
    expect(container.textContent).not.toMatch(/\b(NAPAS|Tingee|DOSafe)\b/i)
    const autoParserBadge = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Tự động nhận diện · ngân hàng Việt Nam"
    )
    expect(autoParserBadge).toBeDefined()
    expect(autoParserBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(autoParserBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(autoParserBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Switching to Vietcombank (9-bank dedicated account) also keeps hidden parser="auto" by default.
    const accountSelect = container.querySelector<HTMLSelectElement>("select#account_id")!
    setSelectValue(accountSelect, VCB_ACCOUNT.id)
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')?.value).toBe("auto")
    expect(container.querySelector("select#parser")).toBeNull()
    expect(container.textContent).toContain("Vietcombank (CSV / Excel)")
  })

  it("supports optional manual parser override disclosure for banks with a dedicated parser", () => {
    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [VCB_ACCOUNT, AGRIBANK_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const toggle = container.querySelector<HTMLButtonElement>("[data-parser-override-toggle]")
    expect(toggle).not.toBeNull()

    act(() => {
      toggle!.click()
    })

    const select = container.querySelector<HTMLSelectElement>("select#parser")
    expect(select).not.toBeNull()
    expect(select?.value).toBe("vietcombank")
    expect(container.querySelector('input[type="hidden"][name="parser"]')).toBeNull()

    setSelectValue(select!, "universal-vn")
    expect(select?.value).toBe("universal-vn")

    // Closing the manual override restores hidden parser="auto".
    const closeBtn = container.querySelector<HTMLButtonElement>("[data-parser-override-toggle]")!
    act(() => {
      closeBtn.click()
    })
    expect(container.querySelector("select#parser")).toBeNull()
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')?.value).toBe("auto")

    // Re-opening manual override on VCB and switching to Agribank (single parser) resets to auto mode.
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-parser-override-toggle]")!.click()
    })
    expect(container.querySelector("select#parser")).not.toBeNull()
    const accountSelect = container.querySelector<HTMLSelectElement>("select#account_id")!
    setSelectValue(accountSelect, AGRIBANK_ACCOUNT.id)
    expect(container.querySelector("select#parser")).toBeNull()
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')?.value).toBe("auto")
  })

  it("renders an accessible drag-and-drop dropzone with semantic drag-over highlight and max 5 MB badge", () => {
    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [VCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const dropzone = container.querySelector<HTMLElement>("[data-dropzone]")!
    expect(dropzone).not.toBeNull()
    expect(dropzone.getAttribute("data-dragging")).toBe("false")
    expect(dropzone.className).toContain("bg-surface")
    expect(container.textContent).toContain("CSV · XLSX (5 MB) · PDF (15 MB)")
    const formatBadge = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "CSV · XLSX (5 MB) · PDF (15 MB)"
    )
    expect(formatBadge).toBeDefined()
    expect(formatBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(formatBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(formatBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const fileInput = container.querySelector<HTMLInputElement>("input#file")!
    expect(fileInput.getAttribute("accept")).toBe(".csv,.xlsx,.pdf")

    act(() => {
      dropzone.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }))
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("true")
    expect(dropzone.className).toContain("bg-primary-soft")

    act(() => {
      dropzone.dispatchEvent(new Event("dragleave", { bubbles: true, cancelable: true }))
    })
    expect(dropzone.getAttribute("data-dragging")).toBe("false")
    expect(dropzone.className).toContain("bg-surface")
  })

  it("runs client-side preflight on file drop, renders inline preview badges, and submits the file", async () => {
    const submittedForm: FormData[] = []
    const action = vi.fn(async (_state, form: FormData) => {
      submittedForm.push(form)
      return {
        ok: true as const,
        message: "Đã nhập sao kê: 4 giao dịch được ghi, 0 dòng trùng đã bỏ qua.",
        parser: "mb-bank",
      }
    })

    act(() => {
      root.render(
        createElement(UploadForm, {
          action,
          accounts: [VCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const preset = getSampleBankPreset("mb")
    const staleFile = new File(["col_a,col_b\n1,2"], "stale-picker.csv", { type: "text/csv" })
    const sampleFile = new File([preset.csv], "mb-saoke.csv", { type: "text/csv" })
    const fileInput = container.querySelector<HTMLInputElement>("input#file")!
    // Simulate a browser where <input type="file">.files still holds a previously picked file.
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      get: () => [staleFile] as unknown as FileList,
      set: () => {
        throw new Error("read-only FileList")
      },
    })
    const dropzone = container.querySelector<HTMLElement>("[data-dropzone]")!

    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { files: File[] }
      }
      dropEvent.dataTransfer = { files: [sampleFile] }
      dropzone.dispatchEvent(dropEvent)
    })

    await flushAsync()

    const preview = container.querySelector<HTMLElement>("[data-preflight-preview]")!
    expect(preview).not.toBeNull()
    expect(preview.getAttribute("data-preflight-status")).toBe("ready")
    const bankBadge = preview.querySelector("[data-preflight-bank]")!
    expect(bankBadge.textContent).toContain("MB")
    expect(bankBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(bankBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(bankBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(preview.querySelector("[data-preflight-rows]")?.textContent).toContain("giao dịch")
    expect(preview.querySelector("[data-preflight-balance]")?.textContent).toBe("Số dư liên tục")
    expect(preview.querySelector("[data-preflight-gv]")?.textContent).toContain("mã GV…")

    // Submitting after drop sends parser="auto" and the dropped file, and displays the resolved parser badge.
    const formEl = container.querySelector<HTMLFormElement>("form")!
    act(() => {
      formEl.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushAsync()

    expect(action).toHaveBeenCalledTimes(1)
    expect(submittedForm[0]?.get("parser")).toBe("auto")
    expect((submittedForm[0]?.get("file") as File | null)?.name).toBe("mb-saoke.csv")
    const resolvedParserBadge = container.querySelector("[data-resolved-parser='mb-bank']")!
    expect(resolvedParserBadge).not.toBeNull()
    expect(resolvedParserBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(resolvedParserBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(resolvedParserBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })

  it("shows a warning with a link to /kiem-tra-sao-ke for unreadable PDF or unrecognized CSV files", async () => {
    extractPdfMock.mockRejectedValueOnce(
      new StatementCheckerError(
        "PDF_SCANNED_NO_TEXT",
        "Tệp PDF này là bản scan hoặc ảnh chụp nên không có lớp chữ kỹ thuật số."
      )
    )

    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [AGRIBANK_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const dropzone = container.querySelector<HTMLElement>("[data-dropzone]")!
    const pdfFile = new File(["%PDF-1.4"], "saoke.pdf", { type: "application/pdf" })

    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { files: File[] }
      }
      dropEvent.dataTransfer = { files: [pdfFile] }
      dropzone.dispatchEvent(dropEvent)
    })

    await flushAsync()

    const preview = container.querySelector<HTMLElement>("[data-preflight-preview]")!
    expect(preview).not.toBeNull()
    expect(preview.getAttribute("data-preflight-status")).toBe("warning")
    expect(preview.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()
    // Raw unconvertible PDF must not be submitted to the server.
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)

    // Unrecognized CSV header still shows non-blocking warning without disabling the submit button.
    const unknownCsv = new File(["col_a,col_b\n1,2"], "custom.csv", { type: "text/csv" })
    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { files: File[] }
      }
      dropEvent.dataTransfer = { files: [unknownCsv] }
      dropzone.dispatchEvent(dropEvent)
    })

    await flushAsync()

    const warnPreview = container.querySelector<HTMLElement>("[data-preflight-preview]")!
    expect(warnPreview.getAttribute("data-preflight-status")).toBe("warning")
    expect(warnPreview.querySelector('a[href="/kiem-tra-sao-ke"]')).not.toBeNull()
    const submitBtn = container.querySelector<HTMLButtonElement>('button[type="submit"]')!
    expect(submitBtn.disabled).toBe(false)
  })

  it("parses mobile-bank PDF locally, blocks on bank mismatch, and submits converted RFC-4180 CSV File (DOS/Give#1173)", async () => {
    extractPdfMock.mockResolvedValueOnce({
      grid: [
        ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM - TECHCOMBANK"],
        ["Từ ngày 15/11/2026 đến ngày 16/11/2026"],
        ["Số dư đầu kỳ:", "1,000,000"],
        ["Ngày giao dịch", "Số tham chiếu", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư"],
        ["15/11/2026 08:15:00", "FT26319001", "Ung ho mua lu GV234567Q", "", "500,000", "1,500,000"],
        ["16/11/2026 09:00:00", "FT26320002", "Giai ngan mua gao", "200,000", "", "1,300,000"],
        ["Số dư cuối kỳ:", "1,300,000"],
      ],
      truncatedByParser: false,
      pdfMeta: { totalPages: 1, processedPages: 1, truncatedByPages: false },
    })

    const submittedForm: FormData[] = []
    const action = vi.fn(async (_state, form: FormData) => {
      submittedForm.push(form)
      return {
        ok: true as const,
        message: "Đã nhập sao kê: 2 giao dịch được ghi, 0 dòng trùng đã bỏ qua.",
        parser: "universal-vn",
      }
    })

    act(() => {
      root.render(
        createElement(UploadForm, {
          action,
          accounts: [VCB_ACCOUNT, TCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const dropzone = container.querySelector<HTMLElement>("[data-dropzone]")!
    const pdfFile = new File(["%PDF-1.4 mock"], "techcombank-t11.pdf", { type: "application/pdf" })

    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { files: File[] }
      }
      dropEvent.dataTransfer = { files: [pdfFile] }
      dropzone.dispatchEvent(dropEvent)
    })

    await flushAsync()

    expect(extractPdfMock).toHaveBeenCalledTimes(1)
    const preview = container.querySelector<HTMLElement>("[data-preflight-preview]")!
    expect(preview).not.toBeNull()
    expect(preview.getAttribute("data-preflight-status")).toBe("pdf_ready")
    const pdfBankBadge = preview.querySelector("[data-preflight-bank]")!
    expect(pdfBankBadge.textContent).toContain("Techcombank")
    expect(pdfBankBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(pdfBankBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(pdfBankBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(preview.querySelector("[data-preflight-rows]")?.textContent).toContain("2 giao dịch")
    expect(preview.querySelector("[data-preflight-balance]")?.textContent).toBe("Số dư liên tục")
    expect(preview.querySelector("[data-preflight-pdf-badge]")?.textContent).toContain("Chuyển sang CSV cục bộ")
    for (const selector of [
      "[data-preflight-rows]",
      "[data-preflight-balance]",
      "[data-preflight-gv]",
      "[data-preflight-pdf-badge]",
    ]) {
      const badge = preview.querySelector(selector)!
      expect(badge, `missing ${selector}`).not.toBeNull()
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
    expect(preview.querySelector("[data-download-bridge-csv]")).not.toBeNull()

    // Bank mismatch warning appears AND blocks submit while Vietcombank is selected.
    const mismatchBanner = preview.querySelector("[data-preflight-bank-mismatch]")
    expect(mismatchBanner).not.toBeNull()
    expect(mismatchBanner?.textContent).toContain("Techcombank")
    expect(mismatchBanner?.textContent).toContain("Vietcombank")
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)

    // Switching to Techcombank clears mismatch and enables submit.
    const accountSelect = container.querySelector<HTMLSelectElement>("select#account_id")!
    setSelectValue(accountSelect, TCB_ACCOUNT.id)
    expect(container.querySelector("[data-preflight-bank-mismatch]")).toBeNull()
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false)

    // Even if manual override is opened, PDF-bridged CSV forces parser="universal-vn".
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-parser-override-toggle]")?.click()
    })

    const formEl = container.querySelector<HTMLFormElement>("form")!
    act(() => {
      formEl.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushAsync()

    expect(action).toHaveBeenCalledTimes(1)
    expect(submittedForm[0]?.get("parser")).toBe("universal-vn")
    const uploaded = submittedForm[0]?.get("file") as File | null
    expect(uploaded).toBeInstanceOf(File)
    expect(uploaded?.name).toBe("techcombank-t11-chuyen-doi.csv")
    expect(uploaded?.type).toContain("text/csv")
  })

  it("blocks submission and warns loudly when a PDF is truncated or missing its stated period", async () => {
    extractPdfMock.mockResolvedValueOnce({
      grid: [
        ["NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM - TECHCOMBANK"],
        ["Ngày giao dịch", "Số tham chiếu", "Diễn giải", "Phát sinh nợ", "Phát sinh có", "Số dư"],
        ["15/11/2026 08:15:00", "FT26319001", "Ung ho", "", "500,000", "1,500,000"],
        ["16/11/2026 09:00:00", "FT26320002", "Giai ngan", "200,000", "", "1,300,000"],
      ],
      truncatedByParser: true,
      pdfMeta: { totalPages: 200, processedPages: 150, truncatedByPages: true },
    })

    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [TCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const dropzone = container.querySelector<HTMLElement>("[data-dropzone]")!
    const pdfFile = new File(["%PDF-1.4 big"], "tcb-big.pdf", { type: "application/pdf" })

    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { files: File[] }
      }
      dropEvent.dataTransfer = { files: [pdfFile] }
      dropzone.dispatchEvent(dropEvent)
    })

    await flushAsync()

    expect(container.querySelector("[data-preflight-truncated]")).not.toBeNull()
    expect(container.querySelector("[data-preflight-missing-period]")).not.toBeNull()
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  })

  it("shows the automatic-notification pairing hint and InfoTip only when a tingee account is selected (DOS/Give#57, #1050)", () => {
    const tingeeAccount: UploadChoice = {
      ...VCB_ACCOUNT,
      id: "33333333-3333-4333-8333-333333333333",
      channel: "tingee",
      label: "Vietcombank · ****5678 · Tự động <60 giây",
    }
    const statementAccount: UploadChoice = {
      ...AGRIBANK_ACCOUNT,
      channel: "statement_import",
    }

    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [tingeeAccount, statementAccount],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const hint = container.querySelector("[data-tingee-upload-hint]")
    expect(hint).not.toBeNull()
    expect(hint?.textContent).toContain("bổ sung giao dịch chi ra và số dư chạy")
    expect(hint?.textContent).not.toMatch(/\b(Tingee|NAPAS|DOSafe)\b/i)
    expect(hint?.querySelector('[data-slot="infotip"]')).not.toBeNull()

    const accountSelect = container.querySelector<HTMLSelectElement>("select#account_id")!
    setSelectValue(accountSelect, statementAccount.id)
    expect(container.querySelector("[data-tingee-upload-hint]")).toBeNull()
  })

  it("imports statement-checker primitives strictly from @/lib/statement-checker/core so samples.ts stays out of the client bundle (DOS/Give#1188)", () => {
    const source = readFileSync(resolve(import.meta.dirname, "UploadForm.tsx"), "utf8")
    expect(source).toContain('from "@/lib/statement-checker/core"')
    expect(source).not.toMatch(/from\s+["']@\/lib\/statement-checker["']/)
    expect(source).not.toMatch(/from\s+["']@\/lib\/statement-checker\/samples["']/)
  })
})
