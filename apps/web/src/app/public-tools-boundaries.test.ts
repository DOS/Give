// @vitest-environment happy-dom
/**
 * Unit coverage for all 7 interactive public tool route boundaries
 * (DOS/Give#1346 — Give v99B): verifies all 7 `"use client"` fail-closed
 * Vietnamese `error.tsx` recovery boundaries and all 7 semantic `<Skeleton>`
 * `loading.tsx` shells (6 new + existing `/kiem-tra-sao-ke/loading.tsx`) for
 * accessibility semantics, DESIGN.md v2 token hygiene, zero raw Tailwind
 * palette classes, zero PII/error.message/stack leakage, `reset()`/`retry()`
 * recovery wiring, and calm Vietnamese copy.
 */
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const [
  { default: AiCheckerLoading },
  { default: StatementCheckerLoading },
  { default: CsrProposalLoading },
  { default: BudgetPlannerLoading },
  { default: Decree93ChecklistLoading },
  { default: VietQrPosterStudioLoading },
  { default: PublicAssistantLoading },
  { default: AiCheckerErrorPage },
  { default: StatementCheckerErrorPage },
  { default: CsrProposalErrorPage },
  { default: BudgetPlannerErrorPage },
  { default: Decree93ChecklistErrorPage },
  { default: VietQrPosterStudioErrorPage },
  { default: PublicAssistantErrorPage },
] = await Promise.all([
  import("./kiem-tra-ai/loading"),
  import("./kiem-tra-sao-ke/loading"),
  import("./de-xuat-csr/loading"),
  import("./du-toan/loading"),
  import("./nghi-dinh-93/loading"),
  import("./tao-poster-qr/loading"),
  import("./tro-ly/loading"),
  import("./kiem-tra-ai/error"),
  import("./kiem-tra-sao-ke/error"),
  import("./de-xuat-csr/error"),
  import("./du-toan/error"),
  import("./nghi-dinh-93/error"),
  import("./tao-poster-qr/error"),
  import("./tro-ly/error"),
])

const HERE = dirname(fileURLToPath(import.meta.url))

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const VENDOR_OR_TECH_JARGON =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls)\b/i

const LOADING_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: ComponentType
  expectedLabel: string
  minSkeletonBlocks: number
  expectedClasses: readonly string[]
}[] = [
  {
    route: "/kiem-tra-ai",
    relPath: "./kiem-tra-ai/loading.tsx",
    Component: AiCheckerLoading,
    expectedLabel: "Đang tải công cụ kiểm tra độ tin cậy...",
    minSkeletonBlocks: 24,
    expectedClasses: ["sm:grid-cols-2", "h-24 w-full rounded-md"],
  },
  {
    route: "/kiem-tra-sao-ke",
    relPath: "./kiem-tra-sao-ke/loading.tsx",
    Component: StatementCheckerLoading,
    expectedLabel: "Đang tải công cụ kiểm tra sao kê...",
    minSkeletonBlocks: 18,
    expectedClasses: ["h-32 w-full rounded-md", "h-9 w-28"],
  },
  {
    route: "/de-xuat-csr",
    relPath: "./de-xuat-csr/loading.tsx",
    Component: CsrProposalLoading,
    expectedLabel: "Đang tải trình tạo đề xuất tài trợ CSR 1:1...",
    minSkeletonBlocks: 36,
    expectedClasses: ["lg:grid-cols-12", "lg:col-span-5", "lg:col-span-7", "md:grid-cols-3"],
  },
  {
    route: "/du-toan",
    relPath: "./du-toan/loading.tsx",
    Component: BudgetPlannerLoading,
    expectedLabel: "Đang tải công cụ lập dự toán chiến dịch...",
    minSkeletonBlocks: 36,
    expectedClasses: ["sm:grid-cols-3", "sm:grid-cols-12", "md:grid-cols-3"],
  },
  {
    route: "/nghi-dinh-93",
    relPath: "./nghi-dinh-93/loading.tsx",
    Component: Decree93ChecklistLoading,
    expectedLabel: "Đang tải bảng tự kiểm tra Nghị định 93...",
    minSkeletonBlocks: 36,
    expectedClasses: ["divide-y divide-border card", "md:grid-cols-3"],
  },
  {
    route: "/tao-poster-qr",
    relPath: "./tao-poster-qr/loading.tsx",
    Component: VietQrPosterStudioLoading,
    expectedLabel: "Đang tải studio tạo Poster VietQR...",
    minSkeletonBlocks: 34,
    expectedClasses: ["lg:grid-cols-12", "lg:col-span-7", "lg:col-span-5", "size-44", "md:grid-cols-3"],
  },
  {
    route: "/tro-ly",
    relPath: "./tro-ly/loading.tsx",
    Component: PublicAssistantLoading,
    expectedLabel: "Đang tải Trợ lý AI Give...",
    minSkeletonBlocks: 28,
    expectedClasses: ["md:grid-cols-3", "border-t border-border"],
  },
]

type ToolErrorComponent = ComponentType<{
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}>

const ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: ToolErrorComponent
  expectedHeading: string
  expectedBodyFragment: string
}[] = [
  {
    route: "/kiem-tra-ai",
    relPath: "./kiem-tra-ai/error.tsx",
    Component: AiCheckerErrorPage,
    expectedHeading: "Không tải được công cụ kiểm tra độ tin cậy",
    expectedBodyFragment: "Thông tin bạn nhập không bị lưu lại",
  },
  {
    route: "/kiem-tra-sao-ke",
    relPath: "./kiem-tra-sao-ke/error.tsx",
    Component: StatementCheckerErrorPage,
    expectedHeading: "Không tải được công cụ kiểm tra sao kê",
    expectedBodyFragment: "chỉ xử lý cục bộ và không được gửi lên máy chủ",
  },
  {
    route: "/de-xuat-csr",
    relPath: "./de-xuat-csr/error.tsx",
    Component: CsrProposalErrorPage,
    expectedHeading: "Không tải được trình tạo đề xuất CSR 1:1",
    expectedBodyFragment: "Dữ liệu bạn soạn trên trình duyệt không gửi lên máy chủ",
  },
  {
    route: "/du-toan",
    relPath: "./du-toan/error.tsx",
    Component: BudgetPlannerErrorPage,
    expectedHeading: "Không tải được công cụ lập dự toán chiến dịch",
    expectedBodyFragment: "Dữ liệu tính toán chỉ xử lý ngay trên trình duyệt",
  },
  {
    route: "/nghi-dinh-93",
    relPath: "./nghi-dinh-93/error.tsx",
    Component: Decree93ChecklistErrorPage,
    expectedHeading: "Không tải được bảng tự kiểm tra Nghị định 93",
    expectedBodyFragment: "Thông tin bạn điền không gửi lên máy chủ",
  },
  {
    route: "/tao-poster-qr",
    relPath: "./tao-poster-qr/error.tsx",
    Component: VietQrPosterStudioErrorPage,
    expectedHeading: "Không tải được studio tạo Poster VietQR",
    expectedBodyFragment: "Số tài khoản bạn nhập không lưu trên máy chủ",
  },
  {
    route: "/tro-ly",
    relPath: "./tro-ly/error.tsx",
    Component: PublicAssistantErrorPage,
    expectedHeading: "Không tải được Trợ lý AI Give",
    expectedBodyFragment: "Hội thoại chỉ lưu tạm trong phiên hiện tại",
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

describe("Interactive public tools loading.tsx shimmer skeletons (DOS/Give#1346)", () => {
  it("covers all 7 interactive public tool routes", () => {
    expect(LOADING_BOUNDARIES).toHaveLength(7)
  })

  it.each(LOADING_BOUNDARIES)(
    "renders $route loading.tsx as a pure Server Component with aria-busy, Vietnamese label, semantic shimmer, and layout geometry",
    ({ relPath, Component, expectedLabel, minSkeletonBlocks, expectedClasses }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).not.toMatch(/["']use client["']/)
      expect(source).not.toMatch(RAW_PALETTE_CLASS)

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
      expect(wrapper.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)

      for (const expectedClass of expectedClasses) {
        expect(html).toContain(expectedClass)
      }
    }
  )
})

describe("Interactive public tools fail-closed error.tsx boundaries (DOS/Give#1346)", () => {
  it("covers all 7 interactive public tool routes", () => {
    expect(ERROR_BOUNDARIES).toHaveLength(7)
  })

  it.each(ERROR_BOUNDARIES)(
    "renders $route error.tsx fail-closed with zero PII/error leakage, clean escape links, and reset()/retry() wiring",
    ({ relPath, Component, expectedHeading, expectedBodyFragment }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).toMatch(/^\s*["']use client["']/)
      expect(source).not.toMatch(RAW_PALETTE_CLASS)
      // Static fail-closed audit: never touch error.message, error.stack, error.digest, or console.*
      expect(source).not.toMatch(/error\.(?:message|stack|digest)/)
      expect(source).not.toMatch(/\bconsole\./)

      const reset = vi.fn()
      const sensitiveError = Object.assign(
        new Error("PII_LEAK_0912345678_CCCD_001099012345_Postgres_500_secret_token"),
        {
          digest: "INTERNAL_DIGEST_SECRET_99B",
          stack: "Error: boom\n    at /Users/secret/src/server/db.ts:42:13",
        }
      )

      act(() => {
        root.render(createElement(Component, { error: sensitiveError, reset }))
      })

      expect(container.querySelector("h1")?.textContent).toBe(expectedHeading)

      const alert = container.querySelector('[role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain(expectedBodyFragment)

      const homeLink = container.querySelector<HTMLAnchorElement>('a[href="/"]')
      expect(homeLink).not.toBeNull()
      expect(homeLink?.textContent).toBe("Về trang chủ")
      expect(homeLink?.className).toContain("btn-ghost")

      const campaignsLink = container.querySelector<HTMLAnchorElement>('a[href="/chien-dich"]')
      expect(campaignsLink).not.toBeNull()
      expect(campaignsLink?.textContent).toBe("Khám phá chiến dịch")
      expect(campaignsLink?.className).toContain("btn-secondary")

      const primaryButtons = container.querySelectorAll<HTMLButtonElement>(".btn-primary")
      expect(primaryButtons).toHaveLength(1)

      const retryButton = container.querySelector<HTMLButtonElement>('button[type="button"]')
      expect(retryButton).not.toBeNull()
      expect(retryButton?.textContent).toBe("Thử tải lại")
      expect(retryButton?.className).toContain("btn-primary")

      // DESIGN.md Section 6: secondary escape links precede the single primary action button
      const actionGroup = retryButton?.parentElement
      expect(actionGroup).not.toBeNull()
      expect([...(actionGroup?.children ?? [])]).toEqual([homeLink, campaignsLink, retryButton])

      expect(reset).not.toHaveBeenCalled()
      act(() => {
        retryButton?.click()
      })
      expect(reset).toHaveBeenCalledTimes(1)

      // Strict fail-closed PII & jargon assertions against both textContent and full innerHTML
      const renderedText = container.textContent ?? ""
      const renderedHtml = container.innerHTML
      expect(renderedText).not.toMatch(VENDOR_OR_TECH_JARGON)
      expect(renderedText).not.toContain(sensitiveError.message)
      expect(renderedText).not.toContain("PII_LEAK_0912345678")
      expect(renderedText).not.toContain("INTERNAL_DIGEST_SECRET_99B")
      expect(renderedText).not.toContain("/Users/secret/src/server/db.ts")
      expect(renderedHtml).not.toContain(sensitiveError.message)
      expect(renderedHtml).not.toContain("INTERNAL_DIGEST_SECRET_99B")
      expect(renderedHtml).not.toContain("db.ts:42:13")
      expect(renderedHtml).not.toMatch(RAW_PALETTE_CLASS)
      expect(renderedHtml).not.toContain("rounded-full")
      expect(container.querySelectorAll(".card .card")).toHaveLength(0)
      expect(renderedHtml).toContain("container-page")

      // Next.js 16 runtime passes both `retry` and `reset`: verify `retry()` takes precedence
      const nextRetry = vi.fn()
      const nextReset = vi.fn()
      act(() => {
        root.render(createElement(Component, { error: sensitiveError, reset: nextReset, retry: nextRetry }))
      })
      act(() => {
        container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
      })
      expect(nextRetry).toHaveBeenCalledTimes(1)
      expect(nextReset).not.toHaveBeenCalled()

      // Defensive click safety when neither callback is provided
      act(() => {
        root.render(createElement(Component, { error: sensitiveError }))
      })
      expect(() => {
        act(() => {
          container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
        })
      }).not.toThrow()
    }
  )
})
