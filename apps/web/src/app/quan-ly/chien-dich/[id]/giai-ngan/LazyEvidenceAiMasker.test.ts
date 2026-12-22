// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { EvidenceAiMaskerErrorBoundary, LazyEvidenceAiMasker, preloadEvidenceAiMasker } from "./LazyEvidenceAiMasker"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const TX_ID = "33333333-3333-4333-8333-333333333333"

afterEach(() => {
  document.body.innerHTML = ""
})

describe("LazyEvidenceAiMasker code-splitting & semantic skeleton fallback (DOS/Give#1155)", () => {
  it("keeps giai-ngan/page.tsx free of static runtime DisbursementEvidenceAiMasker imports", () => {
    const pageSrc = readFileSync(resolve(__dirname, "./page.tsx"), "utf8")
    const lazySrc = readFileSync(resolve(__dirname, "./LazyEvidenceAiMasker.tsx"), "utf8")

    expect(pageSrc).not.toContain("@/components/disbursements/DisbursementEvidenceAiMasker")
    expect(pageSrc).toContain('from "./LazyEvidenceAiMasker"')

    expect(lazySrc.startsWith('"use client"')).toBe(true)
    expect(lazySrc).toContain('import dynamic from "next/dynamic"')
    expect(lazySrc).toContain("ssr: false")
    expect(lazySrc).toContain('import("@/components/disbursements/DisbursementEvidenceAiMasker")')
    expect(lazySrc).toContain(".catch(() => {})")
    expect(lazySrc).toContain("<EvidenceAiMaskerErrorBoundary>")
    expect(lazySrc).not.toMatch(/^import\s+\{\s*DisbursementEvidenceAiMasker\b/m)
  })

  it("isolates dynamic chunk errors in a local error boundary without wiping sibling form state (DOS/Give#1162)", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    function ThrowingChunk(): never {
      throw new Error("ChunkLoadError: Loading chunk failed")
    }

    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    try {
      act(() => {
        root.render(
          createElement(
            "div",
            null,
            createElement("input", { "data-sibling-field": "true", defaultValue: "Ghi chú giải ngân đã nhập" }),
            createElement(EvidenceAiMaskerErrorBoundary, null, createElement(ThrowingChunk))
          )
        )
      })

      const alert = container.querySelector("[data-evidence-ai-masker-error]")
      expect(alert).not.toBeNull()
      expect(alert?.getAttribute("role")).toBe("alert")
      expect(alert?.textContent).toContain("Công cụ tạm thời chưa tải được — hãy tải lại trang.")
      const siblingInput = container.querySelector<HTMLInputElement>("[data-sibling-field]")
      expect(siblingInput?.value).toBe("Ghi chú giải ngân đã nhập")
    } finally {
      act(() => root.unmount())
      container.remove()
      consoleErrorSpy.mockRestore()
    }
  })

  it("renders a semantic <Skeleton> fallback during SSR while preserving data hooks and resolves the masker on the client", async () => {
    for (const mode of ["explain", "evidence_only"] as const) {
      const idPrefix = mode === "explain" ? `tx-${TX_ID}` : `add-${TX_ID}`
      const html = renderToStaticMarkup(
        createElement(LazyEvidenceAiMasker, {
          idPrefix,
          campaignId: CAMPAIGN_ID,
          transactionId: TX_ID,
          txAsset: "VND",
          mode,
        })
      )

      const doc = new Window().document
      doc.body.innerHTML = html

      const wrapper = doc.querySelector(`[data-disbursement-ai-masker="true"][data-mode="${mode}"]`)
      expect(wrapper).not.toBeNull()
      expect(wrapper?.getAttribute("data-id-prefix")).toBe(idPrefix)

      const loadingBox = wrapper?.querySelector("[data-evidence-ai-masker-loading]")
      expect(loadingBox).not.toBeNull()
      expect(loadingBox?.getAttribute("role")).toBe("status")
      expect(loadingBox?.getAttribute("aria-busy")).toBe("true")
      expect(loadingBox?.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(3)
      expect(loadingBox?.textContent).toContain("Đang tải công cụ che thông tin cá nhân")
      expect(loadingBox?.textContent).not.toMatch(/\b(?:PII|Canvas|DOSafe|BigInt)\b/i)

      // DESIGN.md v2 invariants: zero .card, zero .btn-primary, zero raw palette classes
      expect(html).not.toContain("btn-primary")
      expect(html).not.toContain("rounded-full")
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
      )
    }

    await preloadEvidenceAiMasker()

    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(
          createElement(LazyEvidenceAiMasker, {
            idPrefix: `tx-${TX_ID}`,
            campaignId: CAMPAIGN_ID,
            transactionId: TX_ID,
            txAsset: "VND",
            mode: "explain",
          })
        )
      })

      expect(container.querySelector("[data-masker-empty-hint]")).not.toBeNull()
      expect(container.textContent).toContain("Công cụ che thông tin cá nhân (NĐ 13)")
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })
})
