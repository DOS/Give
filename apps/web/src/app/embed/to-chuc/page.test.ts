// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { EMBED_HEADER, proxy } from "@/proxy"

import nextConfig from "../../../../next.config"
import EmbedOrganizersDirectoryErrorPage from "./error"
import EmbedOrganizersDirectoryLoading from "./loading"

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
  snapshot: null as OrganizerDirectorySnapshot | null,
  loadCalls: 0,
}))

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/to-chuc")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () => {
    throw new Error("/embed/to-chuc must NEVER use dbService()")
  },
}))

vi.mock("@/lib/organizer-directory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/organizer-directory")>()
  return {
    ...actual,
    loadOrganizerDirectory: async () => {
      state.loadCalls += 1
      return state.snapshot
    },
  }
})

const pageModule = await import("./page")
const { default: EmbedOrganizersDirectoryPage, metadata } = pageModule

function makeEntry(overrides: Partial<OrganizerDirectoryEntry> = {}): OrganizerDirectoryEntry {
  return {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    giveCampaignCount: 3,
    backCampaignCount: 0,
    totalVerifiedRaisedVnd: 150_000_000,
    totalDisbursedVnd: 120_000_000,
    totalExplainedOutVnd: 120_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    totalContributorsCount: 85,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

async function renderPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = await EmbedOrganizersDirectoryPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new window.DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  state.loadCalls = 0
  state.snapshot = null
  getSessionSpy.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("EmbedOrganizersDirectoryPage (/embed/to-chuc, Give v116C, DOS/Give#1557)", () => {
  it("exports dynamic force-dynamic and noindex metadata with canonical /to-chuc", () => {
    expect(pageModule.dynamic).toBe("force-dynamic")
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.alternates?.canonical).toBe("/to-chuc")
  })

  it("renders top 5 organizers in standard mode and top 3 in compact=1 mode, with safe outbound links", async () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      makeEntry({
        handle: `org-${i + 1}`,
        displayName: `Tổ chức ${i + 1}`,
        totalVerifiedRaisedVnd: (7 - i) * 10_000_000,
      })
    )
    state.snapshot = {
      organizers: entries,
      scannedCampaignCount: 20,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const standard = await renderPage()
    expect(state.loadCalls).toBe(1)
    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(standard.doc.querySelector('[data-embed-organizers-widget="live"]')).toBeTruthy()
    expect(standard.doc.querySelectorAll("[data-embed-organizer-link]")).toHaveLength(5)
    expect(standard.doc.querySelector("[data-embed-organizers-note]")?.textContent).toContain("Hiển thị 5 / 7")

    for (const anchor of Array.from(standard.doc.querySelectorAll("a"))) {
      expect(anchor.getAttribute("target")).toBe("_blank")
      expect(anchor.getAttribute("rel")).toBe("noopener noreferrer")
    }

    const compactDark = await renderPage({ theme: "dark", compact: "1" })
    const rootArticle = compactDark.doc.querySelector("article")
    expect(rootArticle?.getAttribute("data-embed-theme")).toBe("dark")
    expect(rootArticle?.getAttribute("data-embed-organizers-variant")).toBe("compact")
    expect(compactDark.doc.querySelectorAll("[data-embed-organizer-link]")).toHaveLength(3)
    expect(compactDark.html).toContain("Đã xác minh")
  })

  it("applies verified=1 and kind=organization|individual filters and preserves them on outbound CTA", async () => {
    state.snapshot = {
      organizers: [
        makeEntry({
          handle: "verified-org",
          displayName: "Quỹ Xác Minh",
          kind: "organization",
          verificationStatus: "verified",
        }),
        makeEntry({
          handle: "unverified-org",
          displayName: "Nhóm Chưa Xác Minh",
          kind: "organization",
          verificationStatus: "unverified",
        }),
        makeEntry({
          handle: "verified-ind",
          displayName: "Minh Anh",
          kind: "individual",
          verificationStatus: "verified",
        }),
      ],
      scannedCampaignCount: 9,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const orgOnly = await renderPage({ verified: "1", kind: "organization", theme: "auto" })
    expect(orgOnly.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("auto")
    const links = orgOnly.doc.querySelectorAll("[data-embed-organizer-link]")
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute("data-embed-organizer-link")).toBe("verified-org")
    expect(orgOnly.doc.querySelector("[data-embed-organizers-directory-link]")?.getAttribute("href")).toBe(
      "https://give.vn/to-chuc?kind=organization&verified=1"
    )

    const indOnly = await renderPage({ kind: "individual" })
    expect(indOnly.doc.querySelectorAll("[data-embed-organizer-link]")).toHaveLength(1)
    expect(indOnly.doc.querySelector("[data-embed-organizer-link]")?.getAttribute("data-embed-organizer-link")).toBe(
      "verified-ind"
    )
  })

  it("fails closed honestly when snapshot is null (never fabricates 0 orgs or 0 VND)", async () => {
    state.snapshot = null
    const { doc, html } = await renderPage()
    expect(doc.querySelector('[data-embed-organizers-widget="unavailable"]')).toBeTruthy()
    expect(doc.querySelector("[data-embed-organizers-unavailable]")).toBeTruthy()
    expect(html).toContain("Tạm thời chưa tải được danh bạ người tổ chức")
    expect(html).not.toContain("0 ₫")
    expect(html).not.toContain("0 người tổ chức")
    expect(doc.querySelectorAll("[data-embed-organizer-link]")).toHaveLength(0)
  })

  it("renders empty state, caps unexplained percent at <= 99%, scrubs PII/GV codes, and avoids 0 VND for all-non-VND orgs", async () => {
    state.snapshot = { organizers: [], scannedCampaignCount: 0, excludedNonVndCampaignCount: 0, isTruncated: false }
    const empty = await renderPage({ verified: "1" })
    expect(empty.doc.querySelector('[data-embed-organizers-widget="empty"]')).toBeTruthy()
    expect(empty.html).toContain("Chưa có người tổ chức nào khớp bộ lọc đang chọn.")

    state.snapshot = {
      organizers: [
        makeEntry({
          handle: "org-pii",
          displayName: "Quỹ Minh Bạch 0901234567 test@example.com GVABC234",
          disbursementsExplainedPercent: 100,
          totalUnexplainedOutCount: 2,
          totalDisbursedVnd: 10_000_000,
          totalExplainedOutVnd: 10_000_000,
        }),
        makeEntry({
          handle: "org-usd",
          displayName: "Global Grant",
          publicCampaignCount: 1,
          excludedNonVndCampaignCount: 1,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          disbursementsExplainedPercent: null,
        }),
      ],
      scannedCampaignCount: 4,
      excludedNonVndCampaignCount: 1,
      isTruncated: true,
    }

    const live = await renderPage()
    expect(detectTextPiiKinds(live.html)).toEqual([])
    expect(containsGvCode(live.html)).toBe(false)
    const orgPiiLink = live.doc.querySelector('[data-embed-organizer-link="org-pii"]')!
    expect(orgPiiLink.querySelector('[data-embed-organizer-metric="disbursements-explained"]')?.textContent).toContain(
      "99%"
    )
    const orgUsdLink = live.doc.querySelector('[data-embed-organizer-link="org-usd"]')!
    expect(orgUsdLink.querySelector('[data-embed-organizer-metric="verified-raised"]')?.textContent?.trim()).toBe(
      "Ngoài VND"
    )
    expect(orgUsdLink.querySelector('[data-embed-organizer-metric="disbursements-explained"]')).toBeNull()
    expect(live.html).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(live.html).toContain("1 chiến dịch ngoài VND")

    // Drops PII-bearing / GV-code / reserved handles and strips spoofed "Đã xác minh" claims
    state.snapshot = {
      organizers: [
        makeEntry({ handle: "0901234567", displayName: "Số điện thoại" }),
        makeEntry({ handle: "quy-0901-234-567", displayName: "Nhóm grouped" }),
        makeEntry({ handle: "gvabc234", displayName: "Nhóm mã GV" }),
        makeEntry({ handle: "admin", displayName: "Reserved" }),
        makeEntry({
          handle: "unverified-spoof",
          displayName: "Quỹ ABC (Đã xác minh)",
          verificationStatus: "unverified",
          totalDisbursedVnd: 5_000_000,
          totalExplainedOutVnd: 4_000_000,
          totalUnexplainedOutCount: 1,
          disbursementsExplainedPercent: null,
        }),
        makeEntry({
          handle: "non-vnd-nan",
          displayName: "Quỹ USD",
          publicCampaignCount: 1,
          excludedNonVndCampaignCount: 1,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: Number.NaN,
          disbursementsExplainedPercent: null,
        }),
      ],
      scannedCampaignCount: 6,
      excludedNonVndCampaignCount: 1,
      isTruncated: false,
    }

    const hardened = await renderPage()
    const renderedHandles = Array.from(hardened.doc.querySelectorAll("[data-embed-organizer-link]")).map((el) =>
      el.getAttribute("data-embed-organizer-link")
    )
    expect(renderedHandles).toEqual(["non-vnd-nan", "unverified-spoof"])
    expect(hardened.html).not.toContain("0901234567")
    expect(hardened.html).not.toContain("quy-0901-234-567")
    expect(hardened.html).not.toContain("gvabc234")
    const spoofRow = hardened.doc.querySelector('[data-embed-organizer-link="unverified-spoof"]')!
    expect(spoofRow.textContent).not.toMatch(/đã xác minh/i)
    expect(spoofRow.querySelector('[data-embed-organizer-metric="disbursements-explained"]')?.textContent).toBe(
      "Đang đối chiếu"
    )

    // Compact mode surfaces unexplained caveat matching warning styling
    const compactWarning = await renderPage({ compact: "1" })
    const compactNote = compactWarning.doc.querySelector("[data-embed-organizers-note]")!
    expect(compactNote.textContent).toContain("Có khoản chi chưa giải trình")
    expect(compactNote.className).toContain("text-warning")

    // All-non-VND row with malformed unexplained count never triggers false warning
    state.snapshot = {
      organizers: [
        makeEntry({
          handle: "only-usd",
          displayName: "Quỹ USD",
          publicCampaignCount: 1,
          excludedNonVndCampaignCount: 1,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: Number.NaN,
          disbursementsExplainedPercent: null,
        }),
      ],
      scannedCampaignCount: 1,
      excludedNonVndCampaignCount: 1,
      isTruncated: false,
    }
    const onlyUsd = await renderPage({ compact: "1" })
    expect(onlyUsd.doc.querySelector("[data-embed-organizers-note]")?.className).not.toContain("text-warning")
  })

  it("is covered anonymously by proxy.ts (zero Set-Cookie) and frame-ancestors * in next.config.ts", async () => {
    const req = new NextRequest("https://give.vn/embed/to-chuc?theme=dark")
    const res = await proxy(req)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(res.headers.get("x-middleware-request-x-give-embed")).toBe("1")
    expect(EMBED_HEADER).toBe("x-give-embed")

    const headersList = await nextConfig.headers?.()
    const embedHeaders = headersList?.find((entry) => entry.source === "/embed/:path*")
    expect(embedHeaders).toBeDefined()
    const csp = embedHeaders?.headers.find((h) => h.key.toLowerCase() === "content-security-policy")
    expect(csp?.value).toContain("frame-ancestors *")
  })

  it("renders safe error.tsx without leaking error.message/stack/digest and accessible loading.tsx", () => {
    const resetSpy = vi.fn()
    const host = document.createElement("div")
    document.body.append(host)
    let root: Root | undefined
    const secretError = Object.assign(new Error("SECRET_DB_PASSWORD_LEAK"), {
      digest: "DIGEST_SECRET_99",
      stack: "stack trace line 1",
    })

    act(() => {
      root = createRoot(host)
      root.render(createElement(EmbedOrganizersDirectoryErrorPage, { error: secretError, reset: resetSpy }))
    })

    expect(host.textContent).not.toContain("SECRET_DB_PASSWORD_LEAK")
    expect(host.textContent).not.toContain("DIGEST_SECRET_99")
    expect(host.textContent).not.toMatch(RUNTIME_ERROR_LEAK_REGEX)
    const retryBtn = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Thử tải lại")
    )!
    act(() => retryBtn.click())
    expect(resetSpy).toHaveBeenCalledTimes(1)

    act(() => root?.unmount())
    host.remove()

    const loadingHtml = renderToStaticMarkup(createElement(EmbedOrganizersDirectoryLoading))
    expect(loadingHtml).toContain('role="status"')
    expect(loadingHtml).toContain('aria-busy="true"')
  })

  it("obeys semantic-token-only, zero-em-dash, jargon-free, and #1208 neutrality rules across route files", () => {
    for (const rel of ["page.tsx", "error.tsx", "loading.tsx"]) {
      const source = readFileSync(resolve(process.cwd(), "src/app/embed/to-chuc", rel), "utf8")
      expect(source).not.toContain("\u2014")
      expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
      expect(source).not.toMatch(/getSession|dbService|cookies\(|headers\(/)
      const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(withoutComments).not.toMatch(pattern)
      }
      expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    }

    const errorSource = readFileSync(resolve(process.cwd(), "src/app/embed/to-chuc/error.tsx"), "utf8")
    expect(errorSource).toMatch(/^"use client"/m)
    expect(errorSource).not.toMatch(/error\.message|error\.stack|error\.digest/)
  })
})
