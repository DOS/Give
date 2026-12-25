// @vitest-environment happy-dom
/**
 * Unit coverage for the final 7 public entry & legal routes' fail-closed
 * `error.tsx` and semantic `<Skeleton>` `loading.tsx` boundaries plus
 * `/tao-chien-dich` canonical metadata (DOS/Give#1347).
 */
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const [
  { default: StartCampaignLoading },
  { default: DemoShowcaseLoading },
  { default: ForOrganizersLoading },
  { default: AboutLoading },
  { default: ContactLoading },
  { default: PrivacyPolicyLoading },
  { default: TermsLoading },
  { default: StartCampaignErrorPage },
  { default: DemoShowcaseErrorPage },
  { default: ForOrganizersErrorPage },
  { default: AboutErrorPage },
  { default: ContactErrorPage },
  { default: PrivacyPolicyErrorPage },
  { default: TermsErrorPage },
  { metadata: startPageMetadata },
] = await Promise.all([
  import("./tao-chien-dich/loading"),
  import("./trai-nghiem/loading"),
  import("./don-vi-to-chuc/loading"),
  import("./gioi-thieu/loading"),
  import("./lien-he/loading"),
  import("./bao-mat/loading"),
  import("./dieu-khoan/loading"),
  import("./tao-chien-dich/error"),
  import("./trai-nghiem/error"),
  import("./don-vi-to-chuc/error"),
  import("./gioi-thieu/error"),
  import("./lien-he/error"),
  import("./bao-mat/error"),
  import("./dieu-khoan/error"),
  import("./tao-chien-dich/page"),
])

const HERE = dirname(fileURLToPath(import.meta.url))

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const VENDOR_OR_TECH_JARGON =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls|napas)\b/i

const LOADING_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: ComponentType
  expectedLabel: string
  minSkeletonBlocks: number
  expectedClasses: readonly string[]
}[] = [
  {
    route: "/tao-chien-dich",
    relPath: "./tao-chien-dich/loading.tsx",
    Component: StartCampaignLoading,
    expectedLabel: "Đang tải trang tạo chiến dịch...",
    minSkeletonBlocks: 24,
    expectedClasses: ["sm:grid-cols-3", "lg:grid-cols-12", "lg:col-span-8", "lg:col-span-4"],
  },
  {
    route: "/trai-nghiem",
    relPath: "./trai-nghiem/loading.tsx",
    Component: DemoShowcaseLoading,
    expectedLabel: "Đang tải trang trải nghiệm...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:col-span-8", "lg:col-span-4", "lg:grid-cols-4"],
  },
  {
    route: "/don-vi-to-chuc",
    relPath: "./don-vi-to-chuc/loading.tsx",
    Component: ForOrganizersLoading,
    expectedLabel: "Đang tải trang dành cho đơn vị tổ chức...",
    minSkeletonBlocks: 24,
    expectedClasses: ["md:grid-cols-3", "md:grid-cols-2"],
  },
  {
    route: "/gioi-thieu",
    relPath: "./gioi-thieu/loading.tsx",
    Component: AboutLoading,
    expectedLabel: "Đang tải trang giới thiệu Give...",
    minSkeletonBlocks: 24,
    expectedClasses: ["md:grid-cols-3", "md:grid-cols-2"],
  },
  {
    route: "/lien-he",
    relPath: "./lien-he/loading.tsx",
    Component: ContactLoading,
    expectedLabel: "Đang tải trang liên hệ và hỗ trợ...",
    minSkeletonBlocks: 24,
    expectedClasses: ["md:grid-cols-3", "md:grid-cols-2"],
  },
  {
    route: "/bao-mat",
    relPath: "./bao-mat/loading.tsx",
    Component: PrivacyPolicyLoading,
    expectedLabel: "Đang tải trang chính sách bảo mật...",
    minSkeletonBlocks: 24,
    expectedClasses: ["max-w-[68ch]", "bg-primary-soft"],
  },
  {
    route: "/dieu-khoan",
    relPath: "./dieu-khoan/loading.tsx",
    Component: TermsLoading,
    expectedLabel: "Đang tải trang điều khoản sử dụng...",
    minSkeletonBlocks: 24,
    expectedClasses: ["max-w-[68ch]", "bg-surface"],
  },
]

type RouteErrorComponent = ComponentType<{
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
}>

const ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: RouteErrorComponent
  expectedHeading: string
  expectedBodyFragment: string
}[] = [
  {
    route: "/tao-chien-dich",
    relPath: "./tao-chien-dich/error.tsx",
    Component: StartCampaignErrorPage,
    expectedHeading: "Không tải được trang tạo chiến dịch",
    expectedBodyFragment: "kiểm tra lại trong mục Quản lý chiến dịch trước khi tạo mới",
  },
  {
    route: "/trai-nghiem",
    relPath: "./trai-nghiem/error.tsx",
    Component: DemoShowcaseErrorPage,
    expectedHeading: "Không tải được trang trải nghiệm chiến dịch mẫu",
    expectedBodyFragment: "không phát sinh giao dịch thật",
  },
  {
    route: "/don-vi-to-chuc",
    relPath: "./don-vi-to-chuc/error.tsx",
    Component: ForOrganizersErrorPage,
    expectedHeading: "Không tải được trang dành cho đơn vị tổ chức",
    expectedBodyFragment: "Các chiến dịch đang gây quỹ vẫn hoạt động bình thường",
  },
  {
    route: "/gioi-thieu",
    relPath: "./gioi-thieu/error.tsx",
    Component: AboutErrorPage,
    expectedHeading: "Không tải được trang giới thiệu Give",
    expectedBodyFragment: "khám phá các chiến dịch đang mở",
  },
  {
    route: "/lien-he",
    relPath: "./lien-he/error.tsx",
    Component: ContactErrorPage,
    expectedHeading: "Không tải được trang liên hệ và hỗ trợ",
    expectedBodyFragment: "chưa hiển thị được kênh hỗ trợ lúc này",
  },
  {
    route: "/bao-mat",
    relPath: "./bao-mat/error.tsx",
    Component: PrivacyPolicyErrorPage,
    expectedHeading: "Không tải được trang chính sách bảo mật",
    expectedBodyFragment: "Dữ liệu cá nhân của bạn không bị ảnh hưởng",
  },
  {
    route: "/dieu-khoan",
    relPath: "./dieu-khoan/error.tsx",
    Component: TermsErrorPage,
    expectedHeading: "Không tải được trang điều khoản sử dụng",
    expectedBodyFragment: "chưa hiển thị được nội dung điều khoản sử dụng lúc này",
  },
]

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

describe("Public entry & legal routes loading.tsx shimmer skeletons (DOS/Give#1347)", () => {
  it("covers all 7 remaining public entry & legal routes", () => {
    expect(LOADING_BOUNDARIES).toHaveLength(7)
  })

  it.each(LOADING_BOUNDARIES)(
    "renders $route loading.tsx as a pure Server Component with aria-busy, Vietnamese label, semantic shimmer, and layout geometry",
    ({ relPath, Component, expectedLabel, minSkeletonBlocks, expectedClasses }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).not.toMatch(/["']use client["']/)

      const html = renderToStaticMarkup(createElement(Component))
      const wrapper = document.createElement("div")
      wrapper.innerHTML = html

      const rootEl = wrapper.firstElementChild as HTMLElement | null
      expect(rootEl).not.toBeNull()
      expect(rootEl?.getAttribute("role")).toBe("status")
      expect(rootEl?.getAttribute("aria-busy")).toBe("true")
      expect(rootEl?.getAttribute("aria-live")).toBe("polite")
      expect(rootEl?.getAttribute("aria-label")).toBe(expectedLabel)
      expect(rootEl?.querySelector(".sr-only")?.textContent).toBe(expectedLabel)

      const blocks = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
      expect(blocks.length).toBeGreaterThanOrEqual(minSkeletonBlocks)
      for (const block of blocks) {
        expect(block.getAttribute("aria-hidden")).toBe("true")
        expect(block.className).toContain("animate-shimmer")
        expect(block.className).toContain("bg-surface")
        expect(block.className).toContain("motion-reduce:animate-none")
        expect(block.className).toContain("print:animate-none")
        expect(block.className).not.toContain("animate-pulse")
      }

      expect(html).toContain("container-page")
      expect(html).not.toMatch(RAW_PALETTE_CLASS)
      expect(html).not.toContain("rounded-full")
      expect(wrapper.querySelectorAll(".card .card")).toHaveLength(0)
      expect(wrapper.querySelectorAll(".card .border")).toHaveLength(0)
      expect(wrapper.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)

      for (const expectedClass of expectedClasses) {
        expect(html).toContain(expectedClass)
      }
    }
  )
})

describe("Public entry & legal routes fail-closed error.tsx boundaries (DOS/Give#1347)", () => {
  it("covers all 7 remaining public entry & legal routes", () => {
    expect(ERROR_BOUNDARIES).toHaveLength(7)
  })

  it.each(ERROR_BOUNDARIES)(
    "renders $route error.tsx fail-closed without leaking error.message, error.stack, or digest, and wires retry/reset + Vietnamese escape links",
    ({ relPath, Component, expectedHeading, expectedBodyFragment }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).toMatch(/^\s*["']use client["']/)
      expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

      const leakedError = Object.assign(
        new Error("SENSITIVE_PII_LEAK_0912345678 donor@example.com CCCD 001204009999 Supabase Postgres 500"),
        {
          digest: "DIGEST_INTERNAL_SECRET_1347",
          stack: "Error: SENSITIVE_STACK_TRACE\n    at secretHandler (/srv/app/internal.ts:42:11)",
        }
      )

      // 1. Next.js 16 runtime passes both retry and reset -> prefers retry()
      const retry = vi.fn()
      const reset = vi.fn()
      act(() => {
        root.render(createElement(Component, { error: leakedError, retry, reset }))
      })

      expect(container.querySelector("h1")?.textContent).toBe(expectedHeading)

      const alert = container.querySelector('[role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain(expectedBodyFragment)

      const campaignsLink = container.querySelector<HTMLAnchorElement>('a[href="/chien-dich"]')
      expect(campaignsLink).not.toBeNull()
      expect(campaignsLink?.textContent).toBe("Khám phá chiến dịch")
      expect(campaignsLink?.className).toContain("btn-secondary")

      const homeLink = container.querySelector<HTMLAnchorElement>('a[href="/"]')
      expect(homeLink).not.toBeNull()
      expect(homeLink?.textContent).toBe("Về trang chủ")
      expect(homeLink?.className).toContain("min-h-11")

      const retryButton = container.querySelector<HTMLButtonElement>('button[type="button"]')
      expect(retryButton).not.toBeNull()
      expect(retryButton?.textContent).toBe("Thử tải lại")
      expect(retryButton?.className).toContain("btn-primary")
      expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
      expect(retry).not.toHaveBeenCalled()
      expect(reset).not.toHaveBeenCalled()

      act(() => {
        retryButton?.click()
      })
      expect(retry).toHaveBeenCalledTimes(1)
      expect(reset).not.toHaveBeenCalled()

      // 2. Fallback when only reset() is provided
      const resetOnly = vi.fn()
      act(() => {
        root.render(createElement(Component, { error: leakedError, reset: resetOnly }))
      })

      act(() => {
        container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
      })
      expect(resetOnly).toHaveBeenCalledTimes(1)

      // 3. Strictly fail-closed & PII-free: zero error.message, stack, digest, vendor jargon, or raw palette classes
      const renderedText = container.textContent ?? ""
      expect(renderedText).not.toMatch(VENDOR_OR_TECH_JARGON)
      expect(renderedText).not.toContain("SENSITIVE_PII_LEAK")
      expect(renderedText).not.toContain("0912345678")
      expect(renderedText).not.toContain("donor@example.com")
      expect(renderedText).not.toContain("SENSITIVE_STACK_TRACE")
      expect(renderedText).not.toContain("secretHandler")
      expect(renderedText).not.toContain("DIGEST_INTERNAL_SECRET_1347")
      expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
      expect(container.innerHTML).toContain("container-page")
    }
  )
})

describe("/tao-chien-dich canonical SEO metadata (DOS/Give#1347)", () => {
  it("declares explicit canonical URL /tao-chien-dich while preserving robots index: false", () => {
    expect(startPageMetadata.alternates).toStrictEqual({ canonical: "/tao-chien-dich" })
    expect(startPageMetadata.robots).toStrictEqual({ index: false })
  })
})
