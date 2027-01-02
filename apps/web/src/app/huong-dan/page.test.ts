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
    expect(String(metadata.title ?? "")).toContain("gọi vốn cộng đồng")
    expect(String(metadata.description ?? "")).toContain("10 hướng dẫn")
    expect(String(metadata.description ?? "")).toContain("gọi vốn cộng đồng")
    expect(String(metadata.description ?? "")).toContain("Nghị định 93/2021")
    expect(metadata.alternates?.canonical).toBe("/huong-dan")
    expect(metadata.alternates?.types?.["application/rss+xml"]).toEqual([
      {
        url: "/huong-dan/feed.xml",
        title: "Hướng dẫn gọi vốn cộng đồng & từ thiện minh bạch · Give.vn",
      },
    ])
    expect(metadata.alternates?.types?.["application/feed+json"]).toEqual([
      {
        url: "/huong-dan/feed.json",
        title: "Hướng dẫn gọi vốn cộng đồng & từ thiện minh bạch · Give.vn",
      },
    ])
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

  it("renders all 10 guides (featuring goi-von-cong-dong and nguoi-ung-ho-goi-von first), quick jump anchors, progressive-disclosure <details>, canonical CTAs, and BreadcrumbList + HowTo + FAQPage JSON-LD", () => {
    const { html, doc } = renderGuideHubPage()

    // Single H1 + sequential headings
    const h1s = doc.querySelectorAll("h1")
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain("Hướng dẫn gọi vốn cộng đồng & thiện nguyện minh bạch")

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

    // Quick jump anchors point to all 8 guide IDs with >= 44px touch targets
    const jumpNav = doc.querySelector('nav[aria-label="Chuyển nhanh tới từng hướng dẫn"]')
    expect(jumpNav).not.toBeNull()
    const jumpLinks = Array.from(jumpNav?.querySelectorAll<HTMLAnchorElement>("a[href^='#']") ?? [])
    expect(jumpLinks.map((a) => a.getAttribute("href"))).toEqual(PUBLIC_GUIDES.map((g) => `#${g.id}`))
    for (const link of jumpLinks) {
      expect(link.className).toContain("min-h-11")
    }

    // Instant Vietnamese search & audience filter controls preserve SSR HTML + 1 .btn-primary
    expect(doc.querySelector('[role="search"][aria-label="Tìm kiếm hướng dẫn"]')).not.toBeNull()
    expect(doc.querySelector("[data-guides-search-input]")).not.toBeNull()
    expect(doc.querySelector('[data-guides-result-count][role="status"][aria-live="polite"]')?.textContent).toBe(
      "Hiển thị 10/10 hướng dẫn"
    )
    expect(doc.querySelectorAll("[data-guide-role-chip]")).toHaveLength(5)
    expect(doc.querySelectorAll("[data-guide-card][hidden]")).toHaveLength(0)

    // 10 guide cards with goi-von-cong-dong and nguoi-ung-ho-goi-von featured first, <details> checklists, dedicated sub-page links, and required target CTAs
    const guideCards = Array.from(doc.querySelectorAll("[data-guide-card]"))
    expect(guideCards).toHaveLength(10)
    expect(guideCards[0]?.getAttribute("data-guide-card")).toBe("goi-von-cong-dong")
    expect(guideCards[0]?.getAttribute("data-guide-featured")).toBe("true")
    expect(guideCards[1]?.getAttribute("data-guide-card")).toBe("nguoi-ung-ho-goi-von")
    expect(guideCards[1]?.getAttribute("data-guide-featured")).toBe("true")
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
      "/du-toan-goi-von",
      "/nha-sang-tao",
      "/trai-nghiem/ky-su-dai-viet",
      "/tao-chien-dich?kind=creative",
      "/kiem-tra",
      "/nghi-dinh-93",
      "/tao-chien-dich",
      "/kiem-tra-sao-ke",
      "/doanh-nghiep",
      "/de-xuat-csr",
      "/chien-dich",
      "/du-toan",
      "/tao-poster-qr",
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

    // Valid @graph JSON-LD with BreadcrumbList + 10 HowTo + FAQPage
    const jsonLdScript = doc.querySelector('script[type="application/ld+json"]')
    expect(jsonLdScript).not.toBeNull()
    const jsonLd = JSON.parse(jsonLdScript!.textContent ?? "{}") as {
      "@context": string
      "@graph": Array<{ "@type": string }>
    }
    expect(jsonLd["@context"]).toBe("https://schema.org")
    expect(jsonLd["@graph"].filter((n) => n["@type"] === "BreadcrumbList")).toHaveLength(1)
    expect(jsonLd["@graph"].filter((n) => n["@type"] === "HowTo")).toHaveLength(10)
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

  it("ensures all 14 contextual internal SEO links on tool/funnel pages point to canonical /huong-dan/<slug> pages covering all 10 guides with print:hidden and zero stale /huong-dan# anchors (Give v109E #1484, v110C #1493, v141B #1835 & v142E #1852)", () => {
    const validGuideIds = new Set<string>(PUBLIC_GUIDES.map((guide) => guide.id))
    const toolGuideLinks: readonly { pageRelPath: string; slug: string }[] = [
      { pageRelPath: "../du-toan-goi-von/page.tsx", slug: "goi-von-cong-dong" },
      { pageRelPath: "../nha-sang-tao/page.tsx", slug: "goi-von-cong-dong" },
      { pageRelPath: "../trai-nghiem/[slug]/page.tsx", slug: "nguoi-ung-ho-goi-von" },
      { pageRelPath: "../kiem-tra/page.tsx", slug: "kiem-tra-tu-thien" },
      { pageRelPath: "../nghi-dinh-93/page.tsx", slug: "gay-quy-nghi-dinh-93" },
      { pageRelPath: "../kiem-tra-sao-ke/page.tsx", slug: "sao-ke-cong-khai" },
      { pageRelPath: "../de-xuat-csr/page.tsx", slug: "tai-tro-doi-ung-csr" },
      { pageRelPath: "../chien-dich/page.tsx", slug: "ung-ho-an-toan" },
      { pageRelPath: "../tao-chien-dich/page.tsx", slug: "tao-chien-dich-minh-bach" },
      { pageRelPath: "../du-toan/page.tsx", slug: "lap-du-toan-giai-ngan" },
      { pageRelPath: "../tao-poster-qr/page.tsx", slug: "tao-poster-vietqr" },
      { pageRelPath: "../doanh-nghiep/page.tsx", slug: "tai-tro-doi-ung-csr" },
      { pageRelPath: "../don-vi-to-chuc/page.tsx", slug: "tao-chien-dich-minh-bach" },
      { pageRelPath: "../minh-bach/page.tsx", slug: "sao-ke-cong-khai" },
    ]

    expect(toolGuideLinks).toHaveLength(14)
    expect(new Set(toolGuideLinks.map((entry) => entry.slug))).toEqual(validGuideIds)

    for (const { pageRelPath, slug } of toolGuideLinks) {
      expect(validGuideIds.has(slug), `slug ${slug} must exist in PUBLIC_GUIDES`).toBe(true)
      const source = readFileSync(resolve(__dirname, pageRelPath), "utf8")
      const canonicalHref = publicGuideHref(slug as (typeof PUBLIC_GUIDES)[number]["id"])
      expect(source, `${pageRelPath} must link to canonical ${canonicalHref}`).toContain(`href="${canonicalHref}"`)
      expect(source, `${pageRelPath} must not contain stale /huong-dan#${slug} anchor`).not.toContain(
        `href="/huong-dan#${slug}"`
      )
      expect(source, `${pageRelPath} must hide contextual guide link in print`).toMatch(
        new RegExp(`href="${canonicalHref}"[\\s\\S]{0,220}print:hidden`)
      )
    }
  })
})
