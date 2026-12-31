// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildCsrCertificateCaption,
  CSR_CERTIFICATE_LINKEDIN_COPY_LABEL,
  CSR_CERTIFICATE_SOCIAL_COPY_LABEL,
} from "@/lib/csr-certificate-caption"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CsrCertificateShareKit, type CsrCertificateShareKitProps } from "./CsrCertificateShareKit"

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
]

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function defaultProps(overrides: Partial<CsrCertificateShareKitProps> = {}): CsrCertificateShareKitProps {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    sponsorNames: ["Tập đoàn Mùa Xuân", "Công ty Cổ phần Ánh Dương"],
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    sharedRatioLabel: null,
    roundCount: 2,
    settledCount: 1,
    openAccruingCount: 0,
    scheduledCount: 0,
    awaitingTransferCount: 1,
    verifiedSettledVnd: "22000000",
    pendingCommitmentVnd: "18000000",
    totalCapVnd: "65000000",
    serverOrigin: "https://give.vn",
    fallbackOrigin: "https://give.vn",
    ...overrides,
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  window.history.replaceState({}, "", "/chien-dich/xay-truong-ban-may/doi-ung")
  delete window.gtag
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete window.gtag
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("CsrCertificateShareKit (Give v112B, DOS/Give#1514)", () => {
  it("renders a screen-only borderless bg-surface kit with two secondary min-h-11 CopyButtons, InfoTip, collapsed <details> preview, zero .btn-primary, and semantic tokens only", () => {
    act(() => {
      root.render(createElement(CsrCertificateShareKit, defaultProps()))
    })

    const section = container.querySelector<HTMLElement>("section[data-csr-certificate-share-kit]")
    expect(section).not.toBeNull()
    expect(section?.className).toContain("print:hidden")
    expect(section?.className).toContain("bg-surface")
    expect(section?.className).toContain("rounded-md")
    expect(section?.className).not.toContain("border-border")

    // Zero .btn-primary and zero nested cards
    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()

    // Secondary PNG export button + two secondary CopyButton controls with >= 44px touch targets
    const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-csr-certificate-card]")
    const socialBtn = container.querySelector<HTMLButtonElement>('[data-share-action="csr-certificate-social"]')
    const linkedinBtn = container.querySelector<HTMLButtonElement>('[data-share-action="csr-certificate-linkedin"]')
    expect(exportBtn).not.toBeNull()
    expect(exportBtn?.className).toContain("btn-secondary")
    expect(exportBtn?.className).toContain("min-h-11")
    expect(exportBtn?.className).toContain("print:hidden")
    expect(socialBtn).not.toBeNull()
    expect(linkedinBtn).not.toBeNull()
    expect(socialBtn?.textContent?.trim()).toBe(CSR_CERTIFICATE_SOCIAL_COPY_LABEL)
    expect(linkedinBtn?.textContent?.trim()).toBe(CSR_CERTIFICATE_LINKEDIN_COPY_LABEL)
    for (const btn of [exportBtn!, socialBtn!, linkedinBtn!]) {
      expect(btn.className).toContain("btn-secondary")
      expect(btn.className).toContain("min-h-11")
    }

    // InfoTip trigger with descriptive accessible label, never nested inside <p>
    const infoTrigger = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
    expect(infoTrigger).not.toBeNull()
    expect((infoTrigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(container.querySelectorAll('p [data-slot="infotip"]')).toHaveLength(0)

    // Collapsed-by-default native <details> preview with zero headings/buttons in <summary>
    const details = container.querySelector<HTMLDetailsElement>("details[data-csr-share-kit-details]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)

    const summary = details?.querySelector("summary")
    expect(summary).not.toBeNull()
    expect(summary?.className).toContain("min-h-11")
    expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(summary?.querySelector("a, button")).toBeNull()
    expect(summary?.querySelector("svg")?.hasAttribute("aria-hidden")).toBe(true)

    const socialPreview = details?.querySelector<HTMLPreElement>('[data-csr-share-preview="social"]')?.textContent ?? ""
    const linkedinPreview =
      details?.querySelector<HTMLPreElement>('[data-csr-share-preview="linkedin"]')?.textContent ?? ""

    expect(socialPreview).toBe(
      buildCsrCertificateCaption({
        ...defaultProps(),
        variant: "social",
        origin: "https://give.vn",
      })
    )
    expect(linkedinPreview).toBe(
      buildCsrCertificateCaption({
        ...defaultProps(),
        variant: "linkedin",
        origin: "https://give.vn",
      })
    )

    for (const text of [socialPreview, linkedinPreview]) {
      expect(detectTextPiiKinds(text)).toEqual([])
      expect(containsGvCode(text)).toBe(false)
      expect(text).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    }

    // Semantic tokens only (zero raw Tailwind palette classes)
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("copies exact Facebook/Zalo and LinkedIn/ESG captions on 1 click and records zero-PII GA4 share_click events", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const gtag = vi.fn()
    window.gtag = gtag

    act(() => {
      root.render(
        createElement(
          CsrCertificateShareKit,
          defaultProps({
            serverOrigin: "https://beta.give.vn",
            fallbackOrigin: "https://give.vn",
            defaultOpen: true,
          })
        )
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-csr-share-kit-details]")
    expect(details?.open).toBe(true)

    const socialBtn = container.querySelector<HTMLButtonElement>('[data-share-action="csr-certificate-social"]')!
    const linkedinBtn = container.querySelector<HTMLButtonElement>('[data-share-action="csr-certificate-linkedin"]')!

    await act(async () => {
      socialBtn.click()
    })

    const expectedSocial = buildCsrCertificateCaption({
      ...defaultProps(),
      variant: "social",
      origin: "https://beta.give.vn",
    })
    expect(writeText).toHaveBeenNthCalledWith(1, expectedSocial)
    expect(socialBtn.textContent).toContain("Đã chép")

    await act(async () => {
      linkedinBtn.click()
    })

    const expectedLinkedin = buildCsrCertificateCaption({
      ...defaultProps(),
      variant: "linkedin",
      origin: "https://beta.give.vn",
    })
    expect(writeText).toHaveBeenNthCalledWith(2, expectedLinkedin)
    expect(linkedinBtn.textContent).toContain("Đã chép")

    expect(gtag).toHaveBeenCalledTimes(2)
    expect(gtag).toHaveBeenNthCalledWith(1, "event", "share_click", { channel: "copy", surface: "report" })
    expect(gtag).toHaveBeenNthCalledWith(2, "event", "share_click", { channel: "copy", surface: "report" })
  })

  it("sanitizes unsafe origins to https://give.vn and fails closed (renders null) on contradictory money/count props", () => {
    act(() => {
      root.render(
        createElement(
          CsrCertificateShareKit,
          defaultProps({
            serverOrigin: "https://0901234567.give.vn",
            fallbackOrigin: "https://give.vn",
          })
        )
      )
    })

    const preview = container.querySelector('[data-csr-share-preview="social"]')?.textContent ?? ""
    expect(preview).toContain("https://give.vn/chien-dich/xay-truong-ban-may/doi-ung")
    expect(preview).not.toContain("0901234567")
    expect(detectTextPiiKinds(preview)).toEqual([])

    act(() => {
      root.render(
        createElement(
          CsrCertificateShareKit,
          defaultProps({
            settledCount: 0,
            verifiedSettledVnd: "5000000", // contradictory: 0 settled rounds with non-zero settled VND
          })
        )
      )
    })

    expect(container.querySelector("[data-csr-certificate-share-kit]")).toBeNull()
  })

  it("keeps CsrCertificateShareKit.tsx free of server imports, banned vendor jargon, and #1208 tax claims", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "CsrCertificateShareKit.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["'])/)
    expect(source).not.toContain("\u2014")

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
