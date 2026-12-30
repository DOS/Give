// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDE_SLUGS, PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND")
})

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}))

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import PublicGuideDetailErrorPage from "./error"
import PublicGuideDetailLoading from "./loading"
import PublicGuideDetailPage, { dynamicParams, generateMetadata, generateStaticParams } from "./page"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres)\b|DOS\s*Claw|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_CSR_TAX_CLAIMS_REGEX = /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn/i

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  notFoundMock.mockClear()
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("PublicGuideDetailPage (/huong-dan/[slug], Give v106B, DOS/Give#1447)", () => {
  it("exports dynamicParams = false and generateStaticParams() for all 8 canonical slugs", () => {
    expect(dynamicParams).toBe(false)
    expect(generateStaticParams()).toEqual(PUBLIC_GUIDE_SLUGS.map((slug) => ({ slug })))
    expect(generateStaticParams()).toHaveLength(8)
  })

  it("generates canonical Vietnamese metadata with dedicated /huong-dan/[slug]/opengraph-image for each guide and noindex for unknown slugs", async () => {
    for (const guide of PUBLIC_GUIDES) {
      const meta = await generateMetadata({ params: Promise.resolve({ slug: guide.id }) })
      const canonical = publicGuideHref(guide.id)
      const expectedOgImage = `/huong-dan/${guide.id}/opengraph-image`
      expect(meta.title).toBe(guide.seoTitle)
      expect(meta.description).toBe(guide.seoDescription)
      expect(meta.alternates?.canonical).toBe(canonical)
      expect(meta.openGraph).toMatchObject({
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        url: canonical,
        images: [
          {
            url: expectedOgImage,
            width: 1200,
            height: 630,
            alt: `${guide.seoTitle} · Give.vn`,
          },
        ],
      })
      expect(meta.twitter).toMatchObject({
        card: "summary_large_image",
        images: [expectedOgImage],
      })
    }

    const unknownMeta = await generateMetadata({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(unknownMeta.robots).toEqual({ index: false, follow: false })
  })

  it.each(PUBLIC_GUIDES)(
    "renders /huong-dan/$id with breadcrumb, 4 steps, checklist, topic FAQs, single primary tool CTA, 3 related guides, JSON-LD, and DESIGN.md invariants",
    async (guide) => {
      const element = await PublicGuideDetailPage({ params: Promise.resolve({ slug: guide.id }) })
      const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
      const doc = new DOMParser().parseFromString(html, "text/html")

      // Single H1 + sequential headings
      const h1s = doc.querySelectorAll("h1")
      expect(h1s).toHaveLength(1)
      expect(h1s[0].textContent).toBe(guide.title)

      const headingLevels = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
        Number(el.tagName.slice(1))
      )
      expect(headingLevels[0]).toBe(1)
      for (let i = 1; i < headingLevels.length; i += 1) {
        expect(headingLevels[i] - headingLevels[i - 1]).toBeLessThanOrEqual(1)
      }

      // Unique DOM IDs
      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(new Set(ids).size).toBe(ids.length)

      // Breadcrumb: Trang chủ / Hướng dẫn / <Tiêu đề> (print:hidden)
      const breadcrumbNav = doc.querySelector('nav[aria-label="Đường dẫn"]')
      expect(breadcrumbNav).not.toBeNull()
      expect(breadcrumbNav?.className).toContain("print:hidden")
      expect(breadcrumbNav?.querySelector('a[href="/"]')?.textContent).toBe("Trang chủ")
      expect(breadcrumbNav?.querySelector('a[href="/huong-dan"]')?.textContent).toBe("Hướng dẫn")
      expect(breadcrumbNav?.querySelector('[aria-current="page"]')?.textContent).toBe(guide.title)

      // Strictly 1 .btn-primary (size="lg" => min-h-13 >= 44px) pointing directly to the matching Give.vn tool, hidden in print
      const primaryButtons = Array.from(doc.querySelectorAll<HTMLAnchorElement>(".btn-primary"))
      expect(primaryButtons).toHaveLength(1)
      expect(primaryButtons[0].getAttribute("href")).toBe(guide.toolAction.href)
      expect(primaryButtons[0].textContent).toBe(guide.toolAction.label)
      expect(primaryButtons[0].className).toMatch(/\bmin-h-(?:11|13)\b/)
      expect(primaryButtons[0].parentElement?.className).toContain("print:hidden")

      // Print-hidden 1-click ShareButtons bar (Zalo, Facebook, Copy, native Share) with zero PII & zero .btn-primary (Give v109E, DOS/Give#1484)
      const shareSection = doc.querySelector("[data-guide-share]")
      expect(shareSection).not.toBeNull()
      expect(shareSection?.className).toContain("print:hidden")
      expect(shareSection?.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(shareSection?.querySelector("[data-share-buttons]")).not.toBeNull()
      expect(shareSection?.querySelector('[data-share-action="share"]')).not.toBeNull()
      expect(shareSection?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
      expect(shareSection?.querySelector('[data-share-action="copy"]')).not.toBeNull()
      const fbShareLink = shareSection?.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')
      expect(fbShareLink).not.toBeNull()
      expect(fbShareLink?.getAttribute("href")).toContain(encodeURIComponent(publicGuideHref(guide.id)))
      expect(fbShareLink?.getAttribute("target")).toBe("_blank")
      expect(fbShareLink?.getAttribute("rel")).toBe("noopener noreferrer")

      // Route-scoped A4 portrait print stylesheet & print-only canonical source URL (zero globals.css edits)
      const printRoot = doc.querySelector("[data-guide-detail-root]")
      expect(printRoot).not.toBeNull()
      const printStyle = doc.querySelector("style[data-guide-detail-print-css]")
      expect(printStyle).not.toBeNull()
      const printCss = printStyle?.textContent ?? ""
      expect(printCss).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(printCss).toContain("@media print")
      expect(printCss).toContain("[data-guide-detail-root]")
      expect(printCss).toContain("break-after: avoid;")
      expect(printCss).toContain("break-inside: avoid;")
      expect(printCss).toContain("@supports selector(::details-content)")
      expect(printCss).toContain("::details-content")
      expect(printCss).toContain("opacity: 1 !important;")
      expect(printCss).toContain("block-size: auto !important;")
      expect(printCss).toContain("overflow: visible !important;")
      expect(printCss).toContain("contain: none !important;")
      const printSource = doc.querySelector("[data-guide-print-source]")
      expect(printSource).not.toBeNull()
      expect(printSource?.className).toContain("hidden")
      expect(printSource?.className).toContain("print:block")
      expect(printSource?.textContent).toContain(`https://give.vn${publicGuideHref(guide.id)}`)

      // 4 ordered steps with unique IDs and single-column A4 print layout
      const stepsList = doc.querySelector("[data-guide-steps]")
      expect(stepsList?.className).toContain("print:grid-cols-1")
      const steps = doc.querySelectorAll("[data-guide-steps] > li")
      expect(steps).toHaveLength(4)
      for (const step of guide.steps) {
        expect(doc.getElementById(step.id)).not.toBeNull()
        expect(html).toContain(step.title)
        expect(html).toContain(step.summary)
      }

      // Checklist items rendered
      const checklistItems = doc.querySelectorAll("[data-guide-checklist] li")
      expect(checklistItems).toHaveLength(guide.checklistItems.length)

      // 2-3 topic-specific FAQs in native <details> matching JSON-LD
      const faqDetails = doc.querySelectorAll("[data-guide-detail-faq] details[data-faq-item]")
      expect(faqDetails).toHaveLength(guide.faqs.length)
      for (const faq of guide.faqs) {
        expect(html).toContain(faq.question)
        expect(html).toContain(faq.answer)
      }

      // 3 related guide cards pointing to 3 distinct sibling slugs + hub link for all 8 guides (hidden in print)
      const relatedSection = doc.querySelector('section[aria-labelledby="guide-related-heading"]')
      expect(relatedSection?.className).toContain("print:hidden")
      const relatedLinks = Array.from(doc.querySelectorAll<HTMLAnchorElement>("[data-related-guide]"))
      expect(relatedLinks).toHaveLength(3)
      for (const link of relatedLinks) {
        const href = link.getAttribute("href") ?? ""
        expect(href).toMatch(/^\/huong-dan\/[a-z0-9-]+$/)
        expect(href).not.toBe(publicGuideHref(guide.id))
      }
      expect(html).toContain("Xem tất cả 8 hướng dẫn")

      // Valid @graph JSON-LD with BreadcrumbList + HowTo + FAQPage
      const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
      expect(jsonLdScript).not.toBeNull()
      const jsonLd = JSON.parse(jsonLdScript!.textContent ?? "{}") as {
        "@context": string
        "@graph": Array<{ "@type": string }>
      }
      expect(jsonLd["@context"]).toBe("https://schema.org")
      expect(jsonLd["@graph"].filter((n) => n["@type"] === "BreadcrumbList")).toHaveLength(1)
      expect(jsonLd["@graph"].filter((n) => n["@type"] === "HowTo")).toHaveLength(1)
      expect(jsonLd["@graph"].filter((n) => n["@type"] === "FAQPage")).toHaveLength(1)

      // Strict DESIGN.md visual invariants
      expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
      expect(html).not.toContain("rounded-full")
      expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

      // Plain Vietnamese, Decree 13, and #1208 CSR tax neutrality invariants
      const text = doc.body.textContent ?? ""
      expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(text).not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS_REGEX)
      expect(jsonLdScript!.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(jsonLdScript!.textContent ?? "").not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS_REGEX)
      expect(detectTextPiiKinds(text)).toEqual([])
    }
  )

  it("copies plain-Vietnamese #1208-neutral zero-PII Zalo payload and emits allowlisted GA4 surface 'other' from ShareButtons (Give v109E, DOS/Give#1484)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const writeText = vi.fn().mockResolvedValue(undefined)
    const prevClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const gtagMock = vi.fn()
    const prevGtag = window.gtag
    window.gtag = gtagMock
    const prevHref = window.location.href
    window.location.href = "https://give.vn/huong-dan/tai-tro-doi-ung-csr"

    try {
      const guide = PUBLIC_GUIDES.find((g) => g.id === "tai-tro-doi-ung-csr")!
      const element = await PublicGuideDetailPage({ params: Promise.resolve({ slug: guide.id }) })
      act(() => {
        root.render(element)
      })

      const zaloBtn = container.querySelector<HTMLButtonElement>('[data-guide-share] [data-share-action="zalo"]')
      expect(zaloBtn).not.toBeNull()
      await act(async () => {
        zaloBtn?.click()
      })

      expect(writeText).toHaveBeenCalledTimes(1)
      const copied = String(writeText.mock.calls[0]?.[0] ?? "")
      expect(copied).toContain(guide.title)
      expect(copied).toContain(guide.summary)
      expect(copied).toContain("https://give.vn/huong-dan/tai-tro-doi-ung-csr")
      expect(copied).not.toContain("\u2014")
      expect(copied).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(copied).not.toMatch(FORBIDDEN_CSR_TAX_CLAIMS_REGEX)
      expect(detectTextPiiKinds(copied)).toEqual([])
      expect(gtagMock).toHaveBeenCalledWith("event", "share_click", {
        channel: "zalo",
        surface: "other",
      })
    } finally {
      vi.unstubAllEnvs()
      if (prevClipboard) {
        Object.defineProperty(navigator, "clipboard", prevClipboard)
      } else {
        delete (navigator as { clipboard?: unknown }).clipboard
      }
      window.gtag = prevGtag
      window.location.href = prevHref
    }
  })

  it("calls notFound() for unknown slugs", async () => {
    await expect(
      PublicGuideDetailPage({ params: Promise.resolve({ slug: "duong-dan-khong-ton-tai" }) })
    ).rejects.toThrow("NEXT_NOT_FOUND")
    expect(notFoundMock).toHaveBeenCalledTimes(1)
  })

  it("renders fail-closed PII-free error.tsx boundary with retry/reset fallback and Vietnamese escape links", () => {
    const source = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const leakedError = Object.assign(new Error("SENSITIVE_ERROR_0912345678 secret@example.com Supabase 500"), {
      digest: "SECRET_DIGEST_1447",
      stack: "Error: STACK_TRACE_LEAK\n    at internal (/srv/secret.ts:1:1)",
    })

    const retry = vi.fn()
    const reset = vi.fn()
    act(() => {
      root.render(createElement(PublicGuideDetailErrorPage, { error: leakedError, retry, reset }))
    })

    expect(container.querySelector("h1")?.textContent).toBe("Không tải được trang hướng dẫn chi tiết")
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.querySelector('a[href="/"]')?.textContent).toBe("Về trang chủ")
    expect(container.querySelector('a[href="/huong-dan"]')?.textContent).toBe("Về trung tâm hướng dẫn")

    const retryBtn = container.querySelector<HTMLButtonElement>('button[type="button"]')
    expect(retryBtn?.textContent).toBe("Thử tải lại")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

    act(() => {
      retryBtn?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    const resetOnly = vi.fn()
    act(() => {
      root.render(createElement(PublicGuideDetailErrorPage, { error: leakedError, reset: resetOnly }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(resetOnly).toHaveBeenCalledTimes(1)

    const renderedText = container.textContent ?? ""
    expect(renderedText).not.toContain("SENSITIVE_ERROR")
    expect(renderedText).not.toContain("0912345678")
    expect(renderedText).not.toContain("STACK_TRACE_LEAK")
    expect(renderedText).not.toContain("SECRET_DIGEST_1447")
    expect(renderedText).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
  })

  it("renders pure Server Component loading.tsx shimmer skeleton with zero nested borders and semantic tokens only", () => {
    const source = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(source).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(PublicGuideDetailLoading))
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html

    const rootEl = wrapper.firstElementChild as HTMLElement | null
    expect(rootEl?.getAttribute("role")).toBe("status")
    expect(rootEl?.getAttribute("aria-busy")).toBe("true")
    expect(rootEl?.getAttribute("aria-live")).toBe("polite")
    expect(rootEl?.getAttribute("aria-label")).toBe("Đang tải hướng dẫn chi tiết...")
    expect(rootEl?.querySelector(".sr-only")?.textContent).toBe("Đang tải hướng dẫn chi tiết...")

    const blocks = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
    expect(blocks.length).toBeGreaterThanOrEqual(20)
    for (const block of blocks) {
      expect(block.className).toContain("animate-shimmer")
      expect(block.className).toContain("bg-surface")
      expect(block.className).toContain("motion-reduce:animate-none")
      expect(block.className).not.toContain("animate-pulse")
    }

    expect(html).toContain("container-page")
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(wrapper.querySelectorAll(".card .card")).toHaveLength(0)
    expect(wrapper.querySelectorAll(".card .border")).toHaveLength(0)
  })
})
