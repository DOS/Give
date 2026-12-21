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
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getSampleBankPreset } from "@/lib/statement-checker"

import { UploadForm, type UploadChoice } from "./UploadForm"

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
  label: "Vietcombank · ****5678",
  parsers: [
    { name: "vietcombank", label: "Vietcombank (CSV / Excel)" },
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
    expect(container.textContent).toContain("CSV · XLSX · Tối đa 5 MB")

    const fileInput = container.querySelector<HTMLInputElement>("input#file")!
    expect(fileInput.getAttribute("accept")).toBe(".csv,.xlsx")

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
    expect(preview.querySelector("[data-preflight-bank]")?.textContent).toContain("MB")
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
    expect(container.querySelector("[data-resolved-parser='mb-bank']")).not.toBeNull()
  })

  it("shows a non-blocking warning with a link to /kiem-tra-sao-ke for PDF or unrecognized files", async () => {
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

    // Unrecognized CSV header also shows non-blocking warning without disabling the submit button.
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
})
