// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  BANK_EXPORT_GUIDES,
  BANK_STATEMENT_EXPORT_TIP_VI,
  BankStatementExportGuide,
  resolveInitialBankBin,
  resolveLinkedBankBins,
} from "./BankStatementExportGuide"

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via)-(?:white|black|gray|slate|zinc|neutral|stone|red|green|emerald|blue|yellow|amber|orange|indigo|purple|pink|rose|teal|cyan|lime|sky)-\d{2,3}\b|\b(?:bg|text|border)-(?:white|black)\b/

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
})

describe("BankStatementExportGuide helpers (DOS/Give#1192)", () => {
  it("covers all 9 major Vietnamese mobile banking apps with 3 steps each", () => {
    expect(BANK_EXPORT_GUIDES).toHaveLength(9)
    const bins = BANK_EXPORT_GUIDES.map((g) => g.bin)
    expect(bins).toEqual([
      "970436", // Vietcombank
      "970422", // MB Bank
      "970407", // Techcombank
      "970418", // BIDV
      "970416", // ACB
      "970432", // VPBank
      "970415", // VietinBank
      "970423", // TPBank
      "970403", // Sacombank
    ])
    for (const guide of BANK_EXPORT_GUIDES) {
      expect(guide.steps).toHaveLength(3)
      for (const step of guide.steps) {
        expect(step.trim().length).toBeGreaterThan(10)
      }
    }
  })

  it("normalizes, deduplicates, and filters linked bank BINs to supported guides", () => {
    expect(resolveLinkedBankBins(undefined)).toEqual([])
    expect(resolveLinkedBankBins([null, "", "970405", " 970407 ", "970422", "970407"])).toEqual(["970407", "970422"])
  })

  it("falls back to Vietcombank when no linked BIN matches", () => {
    expect(resolveInitialBankBin([])).toBe("970436")
    expect(resolveInitialBankBin(["970405"])).toBe("970436")
    expect(resolveInitialBankBin(["970416", "970432"])).toBe("970416")
  })
})

describe("BankStatementExportGuide UI (DOS/Give#1192)", () => {
  it("auto-selects and highlights the organizer's linked bank BIN first", () => {
    act(() => {
      root.render(createElement(BankStatementExportGuide, { linkedBankBins: ["970422", "970416"] }))
    })

    const activePanel = container.querySelector("[data-active-bank-bin]")
    expect(activePanel?.getAttribute("data-active-bank-bin")).toBe("970422")
    expect(activePanel?.textContent).toContain("MB Bank")
    expect(activePanel?.textContent).toContain("Tài khoản của bạn")
    expect(activePanel?.querySelectorAll("ol li")).toHaveLength(3)

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-bank-bin]"))
    expect(buttons).toHaveLength(9)
    expect(buttons[0]?.getAttribute("data-bank-bin")).toBe("970422")
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true")
    expect(buttons[0]?.getAttribute("data-bank-linked")).toBe("true")
    expect(buttons[1]?.getAttribute("data-bank-bin")).toBe("970416")
    expect(buttons[1]?.getAttribute("data-bank-linked")).toBe("true")

    for (const button of buttons) {
      expect(button.className).toContain("min-h-11")
    }
  })

  it("switches banks in 1 tap and updates the 3-step instructions", () => {
    act(() => {
      root.render(createElement(BankStatementExportGuide, { linkedBankBins: ["970407"] }))
    })

    expect(container.querySelector("[data-active-bank-bin]")?.getAttribute("data-active-bank-bin")).toBe("970407")
    expect(container.textContent).toContain("Techcombank Mobile")

    const vpbButton = container.querySelector<HTMLButtonElement>('button[data-bank-bin="970432"]')
    expect(vpbButton).not.toBeNull()

    act(() => {
      vpbButton!.click()
    })

    const activePanel = container.querySelector("[data-active-bank-bin]")
    expect(activePanel?.getAttribute("data-active-bank-bin")).toBe("970432")
    expect(activePanel?.textContent).toContain("VPBank NEO")
    expect(activePanel?.textContent).not.toContain("Tài khoản của bạn")
    expect(vpbButton?.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('button[data-bank-bin="970407"]')?.getAttribute("aria-pressed")).toBe("false")
  })

  it("shows the plain-Vietnamese original-file tip and a 1-click link to /kiem-tra-sao-ke", () => {
    act(() => {
      root.render(createElement(BankStatementExportGuide))
    })

    expect(container.textContent).toContain(BANK_STATEMENT_EXPORT_TIP_VI)
    expect(container.textContent).toContain("Tải file PDF/Excel gốc từ app ngân hàng — không chụp ảnh màn hình")

    const link = container.querySelector<HTMLAnchorElement>('a[href="/kiem-tra-sao-ke"]')
    expect(link).not.toBeNull()
    expect(link?.className).toContain("min-h-11")
    expect(link?.textContent).toContain("Kiểm thử file sao kê cục bộ")
  })

  it("supports collapsed-by-default progressive disclosure via defaultOpen=false", () => {
    act(() => {
      root.render(createElement(BankStatementExportGuide, { linkedBankBins: ["970418"], defaultOpen: false }))
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-bank-export-guide-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    expect(details?.querySelector("summary")?.textContent).toContain("BIDV")
  })

  it("uses semantic design tokens exclusively with zero raw Tailwind palette classes or pills", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const sharedSource = readFileSync(join(here, "../../../components/statement/BankStatementExportGuide.tsx"), "utf8")
    expect(sharedSource).not.toMatch(RAW_PALETTE_CLASS)
    expect(sharedSource).not.toContain("rounded-full")
  })
})
