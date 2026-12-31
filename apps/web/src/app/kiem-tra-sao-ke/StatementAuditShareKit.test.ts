// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { analyzeStatementCsv, makeReferenceCode } from "@/lib/statement-checker/core"
import { buildStatementAuditCaptions } from "@/lib/statement-checker/share-kit"
import type { StatementCheckResult } from "@/lib/statement-checker/types"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { StatementAuditShareKit } from "./StatementAuditShareKit"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])/iu,
  /zero-PII|Web\s*Crypto|UTF-8\s*BOM|64\s*ký\s*tự\s*hex|byte\s*gốc/iu,
]

const VALID_SHA256 = "f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f"
const VALID_GV = makeReferenceCode("7K2M9Q")

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function makeLocalResult(): StatementCheckResult {
  const csv = [
    "NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK",
    "Ngày giao dịch,Số bút toán,Phát sinh nợ,Phát sinh có,Số dư,Nội dung giao dịch,Tài khoản đối ứng",
    `01/11/2026,VCB01,0,5.000.000,15.000.000,"${VALID_GV} NGUYEN MINH ANH SDT 0912345678 CCCD 001203045678",19034567890123`,
    `02/11/2026,VCB02,2.000.000,0,13.000.000,"CHI VAT TU",19039999888877`,
  ].join("\n")

  return analyzeStatementCsv(csv, {
    sourceKind: "local_file",
    sourceLabel: "Tệp từ máy của bạn (chỉ xử lý cục bộ)",
    fileName: "sao-ke-bi-mat-0912345678.pdf",
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  window.history.replaceState({}, "", "/kiem-tra-sao-ke")
  delete window.gtag
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete window.gtag
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("StatementAuditShareKit (Give v113C, DOS/Give#1526)", () => {
  it("renders a screen-only borderless bg-surface tabbed kit with W3C ClientTabs, InfoTip, min-h-11 secondary CopyButton, semantic tokens only, and zero PII/GV leaks", () => {
    const result = makeLocalResult()
    act(() => {
      root.render(
        createElement(StatementAuditShareKit, {
          result,
          sha256Hex: VALID_SHA256,
          origin: "https://give.vn",
        })
      )
    })

    const section = container.querySelector<HTMLElement>("section[data-statement-audit-share-kit]")
    expect(section).not.toBeNull()
    expect(section?.className).toContain("print:hidden")
    expect(section?.className).toContain("border-t")
    expect(section?.className).not.toContain("bg-surface")

    // Zero .btn-primary, zero nested .card .card, zero rounded-full, zero raw Tailwind palette classes, zero em-dash
    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()
    expect(container.innerHTML).not.toContain("rounded-full")
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
    expect(section?.textContent ?? "").not.toContain("\u2014")

    // InfoTip with descriptive aria-label and never nested inside <p>
    const infoTrigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
    expect(infoTrigger).not.toBeNull()
    expect((infoTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(container.querySelectorAll('p [data-slot="infotip"]')).toHaveLength(0)

    // W3C tablist with 3 channels
    const tablist = container.querySelector<HTMLElement>('[role="tablist"]')
    expect(tablist).not.toBeNull()
    expect(tablist?.getAttribute("aria-label")).toBe("Chọn kênh công bố kết quả đối soát")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs[0].getAttribute("data-audit-share-tab")).toBe("zalo")
    expect(tabs[1].getAttribute("data-audit-share-tab")).toBe("facebook")
    expect(tabs[2].getAttribute("data-audit-share-tab")).toBe("comment")
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    for (const tab of tabs) {
      expect(tab.className).toContain("h-11")
    }

    const expected = buildStatementAuditCaptions(result, {
      sha256Hex: VALID_SHA256,
      origin: "https://give.vn",
    })
    const zaloPreview = container.querySelector<HTMLPreElement>('[data-audit-share-preview="zalo"]')
    expect(zaloPreview?.className).toContain("bg-surface")
    expect(zaloPreview?.textContent).toBe(expected.zalo)
    expect(detectTextPiiKinds(zaloPreview?.textContent ?? "")).toEqual([])
    expect(containsGvCode(zaloPreview?.textContent ?? "")).toBe(false)

    const copyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-audit-zalo"]')
    expect(copyBtn).not.toBeNull()
    expect(copyBtn?.className).toContain("btn-secondary")
    expect(copyBtn?.className).toContain("min-h-11")
  })

  it("supports keyboard ArrowRight/ArrowLeft tab navigation, copies each channel's caption on 1 click, and records zero-PII GA4 share_click events", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const gtag = vi.fn()
    window.gtag = gtag

    const result = makeLocalResult()
    const expected = buildStatementAuditCaptions(result, {
      sha256Hex: VALID_SHA256,
      origin: "https://beta.give.vn",
    })

    act(() => {
      root.render(
        createElement(StatementAuditShareKit, {
          result,
          sha256Hex: VALID_SHA256,
          origin: "https://beta.give.vn",
        })
      )
    })

    // 1. Copy Zalo (default tab)
    const zaloCopyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-audit-zalo"]')!
    await act(async () => {
      zaloCopyBtn.click()
    })
    expect(writeText).toHaveBeenNthCalledWith(1, expected.zalo)
    expect(gtag).toHaveBeenNthCalledWith(1, "event", "share_click", { channel: "copy", surface: "other" })

    // 2. Navigate via ArrowRight to Facebook tab and copy
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    await act(async () => {
      tabs[0].focus()
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.activeElement).toBe(tabs[1])
    expect(tabs[1].getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector('[data-audit-share-preview="facebook"]')?.textContent).toBe(expected.facebook)

    const fbCopyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-audit-facebook"]')!
    await act(async () => {
      fbCopyBtn.click()
    })
    expect(writeText).toHaveBeenNthCalledWith(2, expected.facebook)
    expect(gtag).toHaveBeenNthCalledWith(2, "event", "share_click", { channel: "copy", surface: "other" })

    // 3. Navigate via ArrowRight to Community Comment tab and copy
    await act(async () => {
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector('[data-audit-share-preview="comment"]')?.textContent).toBe(expected.comment)

    const commentCopyBtn = container.querySelector<HTMLButtonElement>('[data-share-action="statement-audit-comment"]')!
    await act(async () => {
      commentCopyBtn.click()
    })
    expect(writeText).toHaveBeenNthCalledWith(3, expected.comment)
    expect(gtag).toHaveBeenNthCalledWith(3, "event", "share_click", { channel: "copy", surface: "other" })
    expect(gtag).toHaveBeenCalledTimes(3)
  })

  it("renders null when statement result has zero parsed rows or non-positive/NaN totalRows", () => {
    const emptyResult: StatementCheckResult = {
      ...makeLocalResult(),
      rows: [],
      summary: {
        ...makeLocalResult().summary,
        totalRows: 0,
      },
    }

    act(() => {
      root.render(createElement(StatementAuditShareKit, { result: emptyResult }))
    })
    expect(container.querySelector("[data-statement-audit-share-kit]")).toBeNull()

    const nanTotalResult: StatementCheckResult = {
      ...makeLocalResult(),
      summary: {
        ...makeLocalResult().summary,
        totalRows: Number.NaN,
      },
    }

    act(() => {
      root.render(createElement(StatementAuditShareKit, { result: nanTotalResult }))
    })
    expect(container.querySelector("[data-statement-audit-share-kit]")).toBeNull()
  })

  it("keeps StatementAuditShareKit.tsx free of server imports, banned jargon, and #1208 tax claims", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "StatementAuditShareKit.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
