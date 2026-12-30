// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, PUBLIC_GUIDES_FAQS, publicGuideHref } from "@/lib/public-guides"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import PublicGuideHubErrorPage from "./error"
import PublicGuideHubLoading from "./loading"
import PublicGuideHubPage, { metadata } from "./page"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres)\b|DOS\s*Claw|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/i

function renderGuideHubPage() {
  const html = renderToStaticMarkup(createElement(PublicGuideHubPage)).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("PublicGuideHubPage (/huong-dan, Give v104B, DOS/Give#1425)", () => {
  it("exports canonical Vietnamese SEO metadata, OpenGraph image, and Twitter card for /huong-dan", () => {
    expect(String(metadata.title ?? "")).toContain("Hướng dẫn")
    expect(String(metadata.description ?? "")).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/huong-dan")
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      url: "/huong-dan",
      images: [
        {
          url: "/huong-dan/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Hướng dẫn thiện nguyện minh bạch · Give.vn",
        },
      ],
    })
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["/huong-dan/opengraph-image"],
    })
  })

  it("renders all 6 guides, quick jump anchors, progressive-disclosure <details>, canonical CTAs, and BreadcrumbList + HowTo + FAQPage JSON-LD", () => {
    const { html, doc } = renderGuideHubPage()

    // Single H1 + sequential headings
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Hướng dẫn thiện nguyện minh bạch")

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

    // Quick jump anchors point to all 4 guide IDs with >= 44px touch targets
    const jumpNav = doc.querySelector('nav[aria-label="Chuyển nhanh tới từng hướng dẫn"]')
    expect(jumpNav).not.toBeNull()
    const jumpLinks = Array.from(jumpNav?.querySelectorAll<HTMLAnchorElement>("a[href^='#']") ?? [])
    expect(jumpLinks.map((a) => a.getAttribute("href"))).toEqual(PUBLIC_GUIDES.map((g) => `#${g.id}`))
    for (const link of jumpLinks) {
      expect(link.className).toContain("min-h-11")
    }

    // 6 guide cards with <details> checklists, dedicated sub-page links, and required target CTAs
    const guideCards = Array.from(doc.querySelectorAll("[data-guide-card]"))
    expect(guideCards).toHaveLength(6)
    for (const guide of PUBLIC_GUIDES) {
      const card = doc.querySelector(`[data-guide-card="${guide.id}"]`)
      expect(card).not.toBeNull()
      expect(card?.getAttribute("id")).toBe(guide.id)
      expect(card?.querySelector(`details[data-guide-details="${guide.id}"] > summary`)).not.toBeNull()
      expect(card?.querySelector(`a[href="${guide.primaryAction.href}"]`)).not.toBeNull()
      const detailLink = card?.querySelector<HTMLAnchorElement>(`a[data-guide-detail-link="${guide.id}"]`)
      expect(detailLink).not.toBeNull()
      expect(detailLink?.getAttribute("href")).toBe(publicGuideHref(guide.id))
      expect(detailLink?.textContent).toBe("Đọc trang hướng dẫn đầy đủ →")
      expect(detailLink?.getAttribute("aria-label")).toBe(`Đọc trang hướng dẫn đầy đủ → (${guide.shortLabel})`)
      expect(detailLink?.className).toContain("min-h-11")
      for (const secondary of guide.secondaryActions) {
        expect(card?.querySelector(`a[href="${secondary.href}"]`)).not.toBeNull()
      }
    }

    // Required funnel CTAs present
    for (const href of [
      "/kiem-tra",
      "/nghi-dinh-93",
      "/tao-chien-dich",
      "/kiem-tra-sao-ke",
      "/doanh-nghiep",
      "/de-xuat-csr",
      "/chien-dich",
    ]) {
      expect(doc.querySelector(`a[href="${href}"]`), href).not.toBeNull()
    }

    // Progressive disclosure FAQ <details> renders all FAQ questions & answers in SSR HTML
    const faqItems = doc.querySelectorAll("[data-guide-faq] details[data-faq-item]")
    expect(faqItems).toHaveLength(PUBLIC_GUIDES_FAQS.length)
    for (const faq of PUBLIC_GUIDES_FAQS) {
      expect(html).toContain(faq.question)
      expect(html).toContain(faq.answer)
    }

    // Valid @graph JSON-LD with BreadcrumbList + 6 HowTo + FAQPage
    const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
    expect(jsonLdScript).not.toBeNull()
    const jsonLd = JSON.parse(jsonLdScript!.textContent ?? "{}") as {
      "@context": string
      "@graph": Array<{ "@type": string }>
    }
    expect(jsonLd["@context"]).toBe("https://schema.org")
    expect(jsonLd["@graph"].filter((n) => n["@type"] === "BreadcrumbList")).toHaveLength(1)
    expect(jsonLd["@graph"].filter((n) => n["@type"] === "HowTo")).toHaveLength(6)
    expect(jsonLd["@graph"].filter((n) => n["@type"] === "FAQPage")).toHaveLength(1)

    // Strict DESIGN.md visual invariants
    expect(doc.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    // Plain Vietnamese & Decree 13 invariants
    const text = doc.body.textContent ?? ""
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(jsonLdScript!.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(detectTextPiiKinds(text)).toEqual([])
  })

  it("renders fail-closed PII-free error.tsx boundary with retry/reset fallback and Vietnamese escape links", () => {
    const source = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const leakedError = Object.assign(new Error("SENSITIVE_ERROR_0912345678 secret@example.com Supabase 500"), {
      digest: "SECRET_DIGEST_1425",
      stack: "Error: STACK_TRACE_LEAK\n    at internal (/srv/secret.ts:1:1)",
    })

    const retry = vi.fn()
    const reset = vi.fn()
    act(() => {
      root.render(createElement(PublicGuideHubErrorPage, { error: leakedError, retry, reset }))
    })

    expect(container.querySelector("h1")?.textContent).toBe("Không tải được trang hướng dẫn")
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.querySelector('a[href="/"]')?.textContent).toBe("Về trang chủ")
    expect(container.querySelector('a[href="/chien-dich"]')?.textContent).toBe("Khám phá chiến dịch")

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
      root.render(createElement(PublicGuideHubErrorPage, { error: leakedError, reset: resetOnly }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(resetOnly).toHaveBeenCalledTimes(1)

    const renderedText = container.textContent ?? ""
    expect(renderedText).not.toContain("SENSITIVE_ERROR")
    expect(renderedText).not.toContain("0912345678")
    expect(renderedText).not.toContain("STACK_TRACE_LEAK")
    expect(renderedText).not.toContain("SECRET_DIGEST_1425")
    expect(renderedText).not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
  })

  it("renders pure Server Component loading.tsx shimmer skeleton with zero nested borders and semantic tokens only", () => {
    const source = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(source).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(PublicGuideHubLoading))
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html

    const rootEl = wrapper.firstElementChild as HTMLElement | null
    expect(rootEl?.getAttribute("role")).toBe("status")
    expect(rootEl?.getAttribute("aria-busy")).toBe("true")
    expect(rootEl?.getAttribute("aria-live")).toBe("polite")
    expect(rootEl?.getAttribute("aria-label")).toBe("Đang tải trung tâm hướng dẫn...")
    expect(rootEl?.querySelector(".sr-only")?.textContent).toBe("Đang tải trung tâm hướng dẫn...")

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

  it("ensures all 4 contextual internal SEO topic links on tool pages match valid PUBLIC_GUIDES anchor IDs (Give v105B, DOS/Give#1436)", () => {
    const validGuideIds = new Set<string>(PUBLIC_GUIDES.map((guide) => guide.id))
    const toolGuideLinks: readonly { pageRelPath: string; anchorId: string; requiresPrintHidden: boolean }[] = [
      { pageRelPath: "../kiem-tra/page.tsx", anchorId: "kiem-tra-tu-thien", requiresPrintHidden: false },
      { pageRelPath: "../nghi-dinh-93/page.tsx", anchorId: "gay-quy-nghi-dinh-93", requiresPrintHidden: true },
      { pageRelPath: "../kiem-tra-sao-ke/page.tsx", anchorId: "sao-ke-cong-khai", requiresPrintHidden: false },
      { pageRelPath: "../de-xuat-csr/page.tsx", anchorId: "tai-tro-doi-ung-csr", requiresPrintHidden: true },
    ]

    expect(toolGuideLinks).toHaveLength(4)
    for (const { pageRelPath, anchorId, requiresPrintHidden } of toolGuideLinks) {
      expect(validGuideIds.has(anchorId), `anchor #${anchorId} must exist in PUBLIC_GUIDES`).toBe(true)
      const source = readFileSync(resolve(__dirname, pageRelPath), "utf8")
      expect(source, `${pageRelPath} must link to /huong-dan#${anchorId}`).toContain(`href="/huong-dan#${anchorId}"`)
      expect(source, `${pageRelPath} must include plain Vietnamese link copy`).toContain("Xem hướng dẫn chi tiết →")
      if (requiresPrintHidden) {
        expect(source, `${pageRelPath} must hide contextual guide link in print`).toMatch(
          new RegExp(`href="/huong-dan#${anchorId}"[\\s\\S]{0,200}print:hidden`)
        )
      }
    }
  })
})
