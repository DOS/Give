// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import { ReportToolbar } from "./ReportToolbar"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

const DEFAULT_PROPS = {
  slug: "xay-truong-ban-may",
  dossierZipFilename: "ho-so-nd93-xay-truong-ban-may-2026-12-13.zip",
  canonicalReportUrl: "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao",
  statementUrl: "/chien-dich/xay-truong-ban-may/sao-ke",
  csvDownloadUrl: "/chien-dich/xay-truong-ban-may/sao-ke/export",
  csvFilename: "sao-ke-xay-truong-ban-may.csv",
  summaryExportJson: JSON.stringify({ schemaVersion: "give.decree93.v1", paidVnd: "120000000" }, null, 2),
  jsonFilename: "bao-cao-nd93-xay-truong-ban-may-2026-12-13.json",
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderToolbar(overrides: Partial<typeof DEFAULT_PROPS> = {}) {
  act(() => {
    root.render(createElement(ReportToolbar, { ...DEFAULT_PROPS, ...overrides }))
  })
}

describe("ReportToolbar (DOS/Give#648, #1106)", () => {
  it("renders 3 primary everyday controls plus a closed advanced-export <details> disclosure with min-h-11 targets and triggers window.print()", () => {
    const printSpy = vi.fn()
    const origPrint = window.print
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    try {
      renderToolbar()

      const wrapper = container.querySelector("[data-report-toolbar]")
      expect(wrapper?.className).toContain("print:hidden")

      const primaryGroup = container.querySelector('[role="group"][aria-label*="Công cụ"]')
      expect(primaryGroup).not.toBeNull()

      const primaryActions = Array.from(primaryGroup!.querySelectorAll("[data-report-action]")).map((el) =>
        el.getAttribute("data-report-action")
      )
      expect(primaryActions).toEqual(["print", "copy", "statement"])

      const advancedDetails = container.querySelector<HTMLDetailsElement>("details[data-report-advanced-exports]")
      expect(advancedDetails).not.toBeNull()
      expect(advancedDetails?.open).toBe(false)
      expect(advancedDetails?.className).toContain("print:hidden")

      const summary = advancedDetails?.querySelector("summary")
      expect(summary?.textContent).toContain("Tải dữ liệu kiểm chứng nâng cao (CSV, JSON, .zip)")
      expect(summary?.className).toContain("min-h-11")

      const advancedActions = Array.from(advancedDetails!.querySelectorAll("[data-report-action]")).map((el) =>
        el.getAttribute("data-report-action")
      )
      expect(advancedActions).toEqual(["csv", "json", "dossier-zip"])

      const printBtn = container.querySelector<HTMLButtonElement>('[data-report-action="print"]')!
      const zipLink = container.querySelector<HTMLAnchorElement>('[data-report-action="dossier-zip"]')!
      const csvLink = container.querySelector<HTMLAnchorElement>('[data-report-action="csv"]')!
      const jsonBtn = container.querySelector<HTMLButtonElement>('[data-report-action="json"]')!
      const copyBtn = container.querySelector<HTMLButtonElement>('[data-report-action="copy"]')!
      const statementLink = container.querySelector<HTMLAnchorElement>('[data-report-action="statement"]')!

      expect(printBtn.type).toBe("button")
      expect(printBtn.className).toContain("btn-primary")
      expect(printBtn.textContent).toContain("In / Lưu PDF")
      expect(copyBtn.textContent).toContain("Sao chép liên kết")
      expect(statementLink.textContent).toContain("Xem sao kê gốc")
      expect(zipLink.getAttribute("href")).toBe(`/chien-dich/${DEFAULT_PROPS.slug}/bao-cao/export`)
      expect(zipLink.getAttribute("download")).toBe(DEFAULT_PROPS.dossierZipFilename)
      expect(zipLink.className).toContain("btn-secondary")
      expect(zipLink.className).toContain("print:hidden")
      expect(zipLink.textContent).toContain("Tải trọn bộ hồ sơ (.zip)")
      expect(csvLink.getAttribute("href")).toBe(DEFAULT_PROPS.csvDownloadUrl)
      expect(csvLink.getAttribute("download")).toBe(DEFAULT_PROPS.csvFilename)
      expect(statementLink.getAttribute("href")).toBe(DEFAULT_PROPS.statementUrl)

      for (const control of [printBtn, zipLink, csvLink, jsonBtn, copyBtn, statementLink]) {
        expect(control.className).toContain("min-h-11")
      }

      const infoTipTrigger = advancedDetails!.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
      expect(infoTipTrigger).not.toBeNull()
      expect(infoTipTrigger?.getAttribute("aria-label")).toContain(".zip")
      const infoTipPopover = advancedDetails!.querySelector('[data-slot="infotip-popover"]')
      expect(infoTipPopover?.textContent).toContain("/minh-bach#kiem-chung-ho-so")
      expect(container.textContent).not.toContain("shasum -a 256 -c MANIFEST.txt")

      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "print", { value: origPrint, configurable: true, writable: true })
    }
  })

  it("announces a graceful fallback message when window.print is unavailable", () => {
    const origPrint = window.print
    Object.defineProperty(window, "print", { value: undefined, configurable: true, writable: true })

    try {
      renderToolbar()
      const printBtn = container.querySelector<HTMLButtonElement>('[data-report-action="print"]')!
      act(() => {
        printBtn.click()
      })
      const status = container.querySelector('[data-report-toolbar-status][aria-live="polite"]')
      expect(status?.textContent).toContain("Ctrl+P")
    } finally {
      Object.defineProperty(window, "print", { value: origPrint, configurable: true, writable: true })
    }
  })

  it("downloads zero-PII Decree 93 JSON locally via Blob + URL.createObjectURL and revokes object URL cleanly", () => {
    vi.useFakeTimers()
    const createdBlobs: Blob[] = []
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      if (obj instanceof Blob) createdBlobs.push(obj)
      return "blob:decree93-summary-test"
    })
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clicked: { download: string; href: string }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href })
    })

    renderToolbar()

    const jsonBtn = container.querySelector<HTMLButtonElement>('[data-report-action="json"]')!
    act(() => {
      jsonBtn.click()
    })

    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(createdBlobs).toHaveLength(1)
    expect(createdBlobs[0].type).toContain("application/json")
    expect(clicked).toEqual([{ download: DEFAULT_PROPS.jsonFilename, href: "blob:decree93-summary-test" }])

    const status = container.querySelector("[data-report-toolbar-status]")
    expect(status?.textContent).toContain(DEFAULT_PROPS.jsonFilename)

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:decree93-summary-test")
  })

  it("copies canonical report URL via Clipboard API with polite live status and degrades gracefully on failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const origClipboard = navigator.clipboard
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
      writable: true,
    })

    try {
      renderToolbar()
      const copyBtn = container.querySelector<HTMLButtonElement>('[data-report-action="copy"]')!
      const status = container.querySelector('[data-report-toolbar-status][role="status"][aria-live="polite"]')!

      await act(async () => {
        copyBtn.click()
        await Promise.resolve()
      })

      expect(writeText).toHaveBeenCalledWith(DEFAULT_PROPS.canonicalReportUrl)
      expect(copyBtn.disabled).toBe(false)
      expect(copyBtn.hasAttribute("data-copied")).toBe(true)
      expect(status.textContent).toContain("Đã sao chép liên kết")

      // Simulate clipboard rejection -> polite fallback notice with canonical URL
      writeText.mockRejectedValueOnce(new Error("permission denied"))
      await act(async () => {
        copyBtn.click()
        await Promise.resolve()
      })

      expect(copyBtn.hasAttribute("data-failed")).toBe(true)
      expect(status.textContent).toContain(DEFAULT_PROPS.canonicalReportUrl)
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
        writable: true,
      })
    }
  })
})
