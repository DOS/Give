// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildCsrExecutiveBrief, CSR_EXECUTIVE_BRIEF_COPY_LABEL } from "@/lib/csr-executive-brief"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CsrExecutiveBriefCard } from "./CsrExecutiveBriefCard"
import { CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL } from "./CsrExecutiveCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel|RAM)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|zero-custody|append-only|all-or-nothing/i

const FORBIDDEN_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu\s*trừ\s*thuế|giảm\s*thuế|miễn\s*thuế|ưu\s*đãi\s*thuế/i

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url))

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  window.history.replaceState({}, "", "/doanh-nghiep")
  delete window.gtag
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete window.gtag
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("CsrExecutiveBriefCard (Give v112C, DOS/Give#1515)", () => {
  it("keeps strict client boundary with zero server-only, Node, Supabase, or AI imports", () => {
    const source = readFileSync(join(CURRENT_DIR, "CsrExecutiveBriefCard.tsx"), "utf8")
    expect(source.trimStart().startsWith('"use client"')).toBe(true)

    const imports = [
      ...source.matchAll(/^\s*(?:import|export)\s+(?!type\b)[\w$*{},\s]*?from\s+["']([^"']+)["']/gm),
    ].map((m) => m[1])
    for (const specifier of imports) {
      expect(specifier).not.toBe("server-only")
      expect(specifier).not.toBe("ai")
      expect(specifier.startsWith("node:")).toBe(false)
      expect(specifier).not.toContain("/server/")
      expect(specifier).not.toContain("supabase")
    }

    // Also audit full component source (including closed InfoTip body text) for banned jargon & forbidden tax claims
    const withoutCommentsOrImports = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/^\s*(?:import|export)\s+.*from\s+["'][^"']+["']\s*$/gm, "")
    expect(withoutCommentsOrImports).not.toMatch(BANNED_JARGON)
    expect(withoutCommentsOrImports).not.toMatch(FORBIDDEN_TAX_CLAIMS)
  })

  it("renders a print:hidden borderless bg-surface strip with secondary min-h-11 CopyButton, InfoTip, collapsed <details> with focus-visible:outline-primary, zero .btn-primary, zero nested cards, and semantic tokens only", () => {
    act(() => {
      root.render(createElement(CsrExecutiveBriefCard, { origin: "https://give.vn" }))
    })

    const panel = container.querySelector<HTMLDivElement>("[data-csr-executive-brief]")
    expect(panel).not.toBeNull()
    expect(panel?.className).toContain("print:hidden")
    expect(panel?.className).toContain("bg-surface")
    expect(panel?.className).toContain("rounded-md")

    const copyButton = container.querySelector<HTMLButtonElement>('[data-share-action="csr-executive-brief"]')
    expect(copyButton).not.toBeNull()
    expect(copyButton?.closest("[data-csr-executive-brief-copy-wrap]")).not.toBeNull()
    expect(copyButton?.textContent?.trim()).toBe(CSR_EXECUTIVE_BRIEF_COPY_LABEL)
    expect(copyButton?.className).toContain("btn-secondary")
    expect(copyButton?.className).toContain("min-h-11")

    const exportButton = container.querySelector<HTMLButtonElement>("[data-export-csr-executive-card]")
    expect(exportButton).not.toBeNull()
    expect(exportButton?.closest("[data-csr-executive-card-export-wrap]")).not.toBeNull()
    expect(exportButton?.textContent?.trim()).toBe(CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL)
    expect(exportButton?.className).toContain("btn-secondary")
    expect(exportButton?.className).toContain("min-h-11")
    expect(exportButton?.className).toContain("print:hidden")

    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()
    expect(container.textContent ?? "").not.toContain(String.fromCharCode(0x2014))

    const details = container.querySelector<HTMLDetailsElement>("details[data-csr-executive-brief-details]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)

    const summary = details?.querySelector("summary")
    expect(summary).not.toBeNull()
    expect(summary?.className).toContain("min-h-11")
    expect(summary?.className).toContain("focus-visible:outline-primary")
    expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(summary?.querySelector("a, button")).toBeNull()
    expect(summary?.querySelector("svg")?.hasAttribute("aria-hidden")).toBe(true)

    const preview = details?.querySelector<HTMLPreElement>("[data-csr-executive-brief-preview]")
    expect(preview).not.toBeNull()
    const expectedBrief = buildCsrExecutiveBrief({ origin: "https://give.vn" })
    expect(preview?.textContent).toBe(expectedBrief)
    expect(preview?.textContent?.split("\n")).toHaveLength(6)

    const infoTrigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
    expect(infoTrigger).not.toBeNull()
    expect((infoTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)

    const visibleText = container.textContent ?? ""
    expect(detectTextPiiKinds(visibleText)).toEqual([])
    expect(containsGvCode(visibleText)).toBe(false)
    expect(visibleText).not.toMatch(BANNED_JARGON)
    expect(visibleText).not.toMatch(FORBIDDEN_TAX_CLAIMS)
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("copies the exact 6-line live-stats executive brief on 1 click and records GA4 share_click telemetry", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const gtag = vi.fn()
    window.gtag = gtag

    const stats = {
      matchedCampaignCount: 2,
      activeCampaignCount: 1,
      distinctSponsorCount: 2,
      totalMatchCapVnd: 90_000_000,
      totalVerifiedMatchedVnd: 35_000_000,
      isTruncated: false,
    }

    act(() => {
      root.render(createElement(CsrExecutiveBriefCard, { origin: "https://beta.give.vn", stats }))
    })

    const copyButton = container.querySelector<HTMLButtonElement>('[data-share-action="csr-executive-brief"]')
    expect(copyButton).not.toBeNull()

    await act(async () => {
      copyButton?.click()
    })

    const expectedBrief = buildCsrExecutiveBrief({ origin: "https://beta.give.vn", stats })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(expectedBrief)
    expect(copyButton?.textContent).toContain("Đã chép")
    expect(gtag).toHaveBeenCalledTimes(1)
    expect(gtag).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })
  })

  it("sanitizes unsafe origins to https://give.vn and respects defaultOpen", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(CsrExecutiveBriefCard, {
          origin: "https://0901234567.give.vn",
          stats: null,
          defaultOpen: true,
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-csr-executive-brief-details]")
    expect(details?.open).toBe(true)

    const previewText = container.querySelector("[data-csr-executive-brief-preview]")?.textContent ?? ""
    expect(previewText).not.toContain("0901234567")
    expect(previewText).toContain("https://give.vn/doanh-nghiep")
    expect(previewText).toContain("https://give.vn/de-xuat-csr")
    expect(detectTextPiiKinds(previewText)).toEqual([])
    expect(previewText).not.toMatch(FORBIDDEN_TAX_CLAIMS)

    const copyButton = container.querySelector<HTMLButtonElement>("[data-csr-executive-brief-copy-wrap] button")
    await act(async () => {
      copyButton?.click()
    })

    expect(writeText).toHaveBeenCalledWith(previewText)
  })
})
