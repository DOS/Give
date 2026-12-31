// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import type { PlatformStats } from "@/lib/platform-stats"
import { EMBED_HEADER, proxy } from "@/proxy"

import nextConfig from "../../../../next.config"
import EmbedPlatformTransparencyErrorPage from "./error"
import EmbedPlatformTransparencyLoading from "./loading"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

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
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|prisma|graphql|rls)\b/i,
]

const RUNTIME_ERROR_LEAK_REGEX = /\b(?:stack\s?trace|exception|http\s?500|digest)\b/i

const state = vi.hoisted(() => ({
  stats: null as PlatformStats | null,
  loadCalls: 0,
}))

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/minh-bach")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () => {
    throw new Error("embed/minh-bach must NEVER use dbService()")
  },
}))

vi.mock("@/lib/platform-stats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/platform-stats")>()
  return {
    ...actual,
    loadPlatformStats: async () => {
      state.loadCalls += 1
      return state.stats
    },
  }
})

const { default: EmbedPlatformTransparencyPage, metadata } = await import("./page")

function makeLiveStats(overrides: Partial<PlatformStats> = {}): PlatformStats {
  return {
    publicCampaignCount: 18,
    liveCampaignCount: 6,
    giveCampaignCount: 14,
    backCampaignCount: 4,
    totalVerifiedInflowVnd: 620_000_000,
    totalDisbursedVnd: 400_000_000,
    totalExplainedOutVnd: 400_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    totalSupportersCount: 410,
    totalBackersCount: 95,
    totalContributorsCount: 505,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    ...overrides,
  }
}

async function renderPage(searchParams?: Record<string, string | string[] | undefined>) {
  const element = await EmbedPlatformTransparencyPage(
    searchParams ? { searchParams: Promise.resolve(searchParams) } : {}
  )
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  state.stats = makeLiveStats()
  state.loadCalls = 0
  getSessionSpy.mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllEnvs()
})

describe("/embed/minh-bach metadata, proxy & framing headers (Give v113E, DOS/Give#1528)", () => {
  it("sets noindex/nofollow and canonical /minh-bach without banned jargon or #1208 claims", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.alternates?.canonical).toBe("/minh-bach")
    const serialized = JSON.stringify(metadata)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(serialized).not.toMatch(pattern)
    }
    expect(serialized).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })

  it("bypasses auth anonymously in proxy() with zero Set-Cookie, blocks mixed-case /Embed/minh-bach, and preserves frame-ancestors * in next.config.ts", async () => {
    const response = await proxy(
      new NextRequest("https://give.vn/embed/minh-bach?theme=dark&compact=1", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
    expect(response.headers.get(`x-middleware-request-${EMBED_HEADER}`)).toBe("1")

    const mixedCase = await proxy(
      new NextRequest("https://give.vn/Embed/minh-bach", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(mixedCase.status).toBe(404)
    expect(mixedCase.headers.get("x-frame-options")).toBe("DENY")
    expect(mixedCase.headers.get("content-security-policy")).toBe("frame-ancestors 'none'")
    expect(mixedCase.headers.get("x-robots-tag")).toBe("noindex, nofollow")

    const headerRules = (await nextConfig.headers?.()) ?? []
    const embedRule = headerRules.find((r) => r.source === "/embed/:path*")
    expect(embedRule?.headers).toContainEqual({ key: "Content-Security-Policy", value: "frame-ancestors *" })
    expect(embedRule?.headers.some((h) => h.key.toLowerCase() === "x-frame-options")).toBe(false)
  })
})

describe("/embed/minh-bach page rendering & honesty invariants (Give v113E, DOS/Give#1528)", () => {
  it("renders live platform aggregates across light/dark/auto and compact modes with zero forms, zero sessions, zero PII, and safe canonical outbound links", async () => {
    const { html, doc } = await renderPage()
    expect(state.loadCalls).toBe(1)
    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(doc.querySelectorAll("form")).toHaveLength(0)

    const article = doc.querySelector("article[data-embed-platform-counter]")
    expect(article?.getAttribute("data-embed-theme")).toBe("light")
    expect(article?.getAttribute("data-embed-platform-counter")).toBe("live")
    expect(doc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent?.trim()).toBe("18")
    expect(doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe("620.000.000 ₫")
    expect(doc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent?.trim()).toBe("100%")
    expect(doc.querySelector('[data-embed-metric="contributors"]')?.textContent?.trim()).toBe("505")

    const ledgerLink = doc.querySelector<HTMLAnchorElement>("a[data-embed-platform-ledger-link]")
    expect(ledgerLink?.getAttribute("href")).toBe("https://give.vn/minh-bach")
    expect(ledgerLink?.getAttribute("target")).toBe("_blank")
    expect(ledgerLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(ledgerLink?.className).toContain("min-h-11")

    const checkerLink = doc.querySelector<HTMLAnchorElement>("a[data-embed-platform-checker-link]")
    expect(checkerLink?.getAttribute("href")).toBe("https://give.vn/kiem-tra")
    expect(checkerLink?.getAttribute("target")).toBe("_blank")
    expect(checkerLink?.getAttribute("rel")).toBe("noopener noreferrer")

    expect(detectTextPiiKinds(doc.body.textContent ?? "")).toEqual([])
    expect(containsGvCode(html)).toBe(false)
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")

    // Dark + compact mode
    const darkCompact = await renderPage({ theme: "dark", compact: "1" })
    expect(darkCompact.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(darkCompact.doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe(
      "620.000.000 ₫"
    )
    expect(darkCompact.doc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent?.trim()).toBe("18")

    // Auto theme & malformed theme fallback
    const autoRender = await renderPage({ theme: "auto" })
    expect(autoRender.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("auto")
    const malformedRender = await renderPage({ theme: "neon-evil", compact: "yes" })
    expect(malformedRender.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("light")

    // Live compact mode with zero disbursements renders grammatical "chưa có khoản chi" without "giải trình" prefix
    state.stats = makeLiveStats({
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      disbursementsExplainedPercent: null,
    })
    const compactNoDisbursements = await renderPage({ compact: "1" })
    expect(compactNoDisbursements.html).toContain("chưa có khoản chi")
    expect(compactNoDisbursements.html).not.toContain("giải trình Chưa có khoản chi")
    expect(compactNoDisbursements.html).not.toContain("giải trình chưa có khoản chi")
  })

  it("strictly caps explained % at <= 99% and surfaces a neutral warning whenever totalUnexplainedOutCount > 0 (default & compact)", async () => {
    state.stats = makeLiveStats({
      disbursementsExplainedPercent: 100,
      totalDisbursedVnd: 200_000_000,
      totalExplainedOutVnd: 199_900_000,
      totalUnexplainedOutCount: 2,
    })

    const defaultRender = await renderPage()
    expect(defaultRender.doc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent?.trim()).toBe(
      "99%"
    )
    expect(defaultRender.html).not.toContain("100%")
    expect(defaultRender.doc.querySelector("[data-embed-platform-note]")?.textContent).toContain(
      "Còn 2 khoản chi chưa giải trình công khai"
    )

    const compactRender = await renderPage({ theme: "dark", compact: "1" })
    expect(compactRender.doc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent?.trim()).toBe(
      "99%"
    )
    expect(compactRender.html).not.toContain("100%")
    expect(compactRender.doc.querySelector("[data-embed-platform-note]")?.textContent).toContain(
      "Còn 2 khoản chưa giải trình"
    )
  })

  it("discloses combined caveats (unexplained + truncated + non-VND) and ledger delta in both default and compact modes without fabricating 0 ₫ when all public campaigns are non-VND", async () => {
    // 1. Combined unexplained + truncated + mixed non-VND: ALL 3 caveats visible together in default AND compact
    state.stats = makeLiveStats({
      publicCampaignCount: 5000,
      disbursementsExplainedPercent: 100,
      totalDisbursedVnd: 200_000_000,
      totalExplainedOutVnd: 199_900_000,
      totalUnexplainedOutCount: 2,
      excludedNonVndCampaignCount: 3,
      isTruncated: true,
    })
    const combinedDefault = await renderPage()
    expect(combinedDefault.doc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent?.trim()).toBe(
      "5.000+"
    )
    expect(
      combinedDefault.doc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent?.trim()
    ).toBe("99%")
    const combinedDefaultNote = combinedDefault.doc.querySelector("[data-embed-platform-note]")?.textContent ?? ""
    expect(combinedDefaultNote).toContain("Còn 2 khoản chi chưa giải trình công khai")
    expect(combinedDefaultNote).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(combinedDefaultNote).toContain("3 chiến dịch ngoài VND")

    const combinedCompact = await renderPage({ theme: "dark", compact: "1" })
    const combinedCompactNote = combinedCompact.doc.querySelector("[data-embed-platform-note]")?.textContent ?? ""
    expect(combinedCompactNote).toContain("Còn 2 khoản chưa giải trình")
    expect(combinedCompactNote).toContain("5.000 chiến dịch")
    expect(combinedCompactNote).toContain("3 chiến dịch ngoài VND")

    // 2. Ledger delta (explained < disbursed with unexplained count 0) caps at <= 99% and emits neutral warning
    state.stats = makeLiveStats({
      disbursementsExplainedPercent: 100,
      totalDisbursedVnd: 200_000_000,
      totalExplainedOutVnd: 199_900_000,
      totalUnexplainedOutCount: 0,
    })
    const ledgerDeltaDefault = await renderPage()
    expect(
      ledgerDeltaDefault.doc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent?.trim()
    ).toBe("99%")
    expect(ledgerDeltaDefault.doc.querySelector("[data-embed-platform-note]")?.textContent).toContain(
      "Có khoản chi chưa giải trình cần đối chiếu"
    )
    const ledgerDeltaCompact = await renderPage({ compact: "1" })
    expect(ledgerDeltaCompact.doc.querySelector("[data-embed-platform-note]")?.textContent).toContain(
      "Có khoản chi cần đối chiếu"
    )

    // 3. All non-VND campaigns: never fabricates 0 ₫ and avoids empty 4-col grid
    state.stats = makeLiveStats({
      publicCampaignCount: 2,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      disbursementsExplainedPercent: null,
      excludedNonVndCampaignCount: 2,
    })
    const allNonVnd = await renderPage()
    expect(allNonVnd.doc.querySelector('[data-embed-metric="verified-inflow"]')).toBeNull()
    expect(allNonVnd.html).not.toContain("0 ₫")
    expect(allNonVnd.doc.querySelector("dl")?.className).not.toContain("@md/card:grid-cols-4")
    expect(allNonVnd.doc.querySelector("[data-embed-platform-note]")?.textContent).toContain("2 chiến dịch")
  })

  it("clamps negative, NaN, and non-finite totalVerifiedInflowVnd / totalContributorsCount / publicCampaignCount safely (Give v114A)", async () => {
    // Negative inflow & contributors clamp uniformly to 0 in default and compact modes
    state.stats = makeLiveStats({
      totalVerifiedInflowVnd: -250_000,
      totalContributorsCount: -12,
    })
    const negDefault = await renderPage()
    expect(negDefault.doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(negDefault.doc.querySelector('[data-embed-metric="contributors"]')?.textContent?.trim()).toBe("0")
    expect(negDefault.html).not.toContain("-250")
    expect(negDefault.html).not.toContain("-12")

    const negCompact = await renderPage({ compact: "1" })
    expect(negCompact.doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(negCompact.doc.querySelector('[data-embed-metric="contributors"]')?.textContent?.trim()).toBe("0")

    // NaN and Infinity inflow & contributors clamp uniformly to 0 without rendering NaN or ∞
    state.stats = makeLiveStats({
      totalVerifiedInflowVnd: Number.NaN,
      totalContributorsCount: Number.POSITIVE_INFINITY,
    })
    const nonFiniteDefault = await renderPage()
    expect(nonFiniteDefault.doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(nonFiniteDefault.doc.querySelector('[data-embed-metric="contributors"]')?.textContent?.trim()).toBe("0")
    expect(nonFiniteDefault.html).not.toContain("NaN")
    expect(nonFiniteDefault.html).not.toContain("∞")

    const nonFiniteCompact = await renderPage({ compact: "1" })
    expect(nonFiniteCompact.doc.querySelector('[data-embed-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(nonFiniteCompact.doc.querySelector('[data-embed-metric="contributors"]')?.textContent?.trim()).toBe("0")
    expect(nonFiniteCompact.html).not.toContain("NaN")
    expect(nonFiniteCompact.html).not.toContain("∞")

    // Non-finite or sub-unit fractional publicCampaignCount falls back cleanly to static empty charter
    state.stats = makeLiveStats({
      publicCampaignCount: Number.POSITIVE_INFINITY,
    })
    const infiniteCampaigns = await renderPage()
    expect(infiniteCampaigns.doc.querySelector("article")?.getAttribute("data-embed-platform-counter")).toBe("empty")
    expect(infiniteCampaigns.html).not.toContain("∞")

    state.stats = makeLiveStats({
      publicCampaignCount: 0.5,
    })
    const fractionalCampaigns = await renderPage()
    expect(fractionalCampaigns.doc.querySelector("article")?.getAttribute("data-embed-platform-counter")).toBe("empty")
    expect(fractionalCampaigns.html).not.toContain("0 ₫")
  })

  it("fails honestly when stats are unavailable (null) or empty (0 campaigns) by showing static zero-custody / 0% phí charter without fabricating 0 ₫", async () => {
    state.stats = null
    const unavailable = await renderPage({ theme: "dark" })
    expect(unavailable.doc.querySelector("article")?.getAttribute("data-embed-platform-counter")).toBe("unavailable")
    expect(unavailable.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(unavailable.html).toContain("Give.vn không giữ tiền")
    expect(unavailable.html).toContain("0% phí")
    expect(unavailable.html).toContain("Nghị định 93/2021")
    expect(unavailable.html).not.toContain("0 ₫")
    expect(unavailable.html).not.toContain("0 chiến dịch")
    expect(unavailable.doc.querySelector('[data-embed-metric="verified-inflow"]')).toBeNull()

    state.stats = makeLiveStats({
      publicCampaignCount: 0,
      liveCampaignCount: 0,
      totalVerifiedInflowVnd: 0,
      totalDisbursedVnd: 0,
      totalExplainedOutVnd: 0,
      disbursementsExplainedPercent: null,
      totalContributorsCount: 0,
    })
    const empty = await renderPage({ compact: "1" })
    expect(empty.doc.querySelector("article")?.getAttribute("data-embed-platform-counter")).toBe("empty")
    expect(empty.html).toContain("Give.vn không giữ tiền")
    expect(empty.html).toContain("0% phí")
    expect(empty.html).not.toContain("0 ₫")
    expect(empty.html).not.toContain("0 chiến dịch")
  })

  it("renders accessible loading.tsx shimmer and fail-closed error.tsx boundary without leaking error internals", () => {
    const loadingHtml = renderToStaticMarkup(createElement(EmbedPlatformTransparencyLoading))
    const loadingDoc = new DOMParser().parseFromString(loadingHtml, "text/html")
    const statusEl = loadingDoc.querySelector('[role="status"]')
    expect(statusEl).not.toBeNull()
    expect(statusEl?.getAttribute("aria-busy")).toBe("true")
    expect(loadingHtml).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(loadingHtml).not.toContain("rounded-full")

    const retryMock = vi.fn()
    const resetMock = vi.fn()
    const secretError = Object.assign(new Error("INTERNAL_DB_SECRET_STACK_TRACE"), { digest: "DIGEST_999" })

    act(() => {
      root.render(
        createElement(EmbedPlatformTransparencyErrorPage, {
          error: secretError,
          retry: retryMock,
          reset: resetMock,
        })
      )
    })

    const alertEl = container.querySelector('[role="alert"]')
    expect(alertEl).not.toBeNull()
    expect(container.textContent).toContain("Không tải được bảng minh bạch")
    expect(container.textContent).toContain("0% phí")
    expect(container.textContent).not.toContain("INTERNAL_DB_SECRET_STACK_TRACE")
    expect(container.textContent).not.toContain("DIGEST_999")
    expect(container.textContent).not.toMatch(RUNTIME_ERROR_LEAK_REGEX)
    expect(loadingHtml).not.toMatch(RUNTIME_ERROR_LEAK_REGEX)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const retryBtn = container.querySelector<HTMLButtonElement>("button")!
    expect(retryBtn.className).toContain("min-h-11")
    act(() => {
      retryBtn.click()
    })
    expect(retryMock).toHaveBeenCalledTimes(1)
    expect(resetMock).not.toHaveBeenCalled()

    // Fallback to reset() when retry is omitted
    act(() => {
      root.render(
        createElement(EmbedPlatformTransparencyErrorPage, {
          error: secretError,
          reset: resetMock,
        })
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })
    expect(resetMock).toHaveBeenCalledTimes(1)
  })

  it("keeps /embed/minh-bach source files strictly anonymous, semantic-token-only, jargon-free, and #1208-neutral", () => {
    for (const filename of ["page.tsx", "loading.tsx", "error.tsx"]) {
      const source = readFileSync(resolve(__dirname, filename), "utf8")
      expect(source).not.toContain("\u2014")
      const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
      expect(withoutComments).not.toContain("dbService")
      expect(withoutComments).not.toMatch(/from\s+["']next\/headers["']/)
      expect(withoutComments).not.toMatch(/\bcookies\s*\(|\bheaders\s*\(/)
      expect(withoutComments).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(withoutComments).not.toMatch(pattern)
      }
      expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    }
  })
})
