// @vitest-environment happy-dom
/**
 * Unit coverage for `/quan-ly/*` organizer & donor workspace boundaries
 * (DOS/Give#1154): verifies all 13 new `loading.tsx` shimmer skeletons and
 * 4 nested `error.tsx` recovery boundaries for accessibility semantics,
 * DESIGN.md v2 token hygiene, layout geometry, retry wiring, and plain
 * Vietnamese copy free of vendor or technical jargon.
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
  { default: MyAccountsLoading },
  { default: MyCampaignsLoading },
  { default: StatementsHubLoading },
  { default: MyContributionsLoading },
  { default: MyPledgesLoading },
  { default: MonthlyPlansLoading },
  { default: FollowingLoading },
  { default: NoticesLoading },
  { default: AmbassadorHubLoading },
  { default: DisbursementsLoading },
  { default: UnmatchedTransactionsLoading },
  { default: SupportersLoading },
  { default: FulfillmentLoading },
  { default: DisbursementsErrorPage },
  { default: UnmatchedTransactionsErrorPage },
  { default: SupportersErrorPage },
  { default: FulfillmentErrorPage },
] = await Promise.all([
  import("./tai-khoan/loading"),
  import("./chien-dich/loading"),
  import("./sao-ke/loading"),
  import("./dong-gop/loading"),
  import("./ung-ho/loading"),
  import("./dinh-ky/loading"),
  import("./theo-doi/loading"),
  import("./thong-bao/loading"),
  import("./dai-su/loading"),
  import("./chien-dich/[id]/giai-ngan/loading"),
  import("./chien-dich/[id]/chua-khop/loading"),
  import("./chien-dich/[id]/nguoi-ung-ho/loading"),
  import("./chien-dich/[id]/giao-qua/loading"),
  import("./chien-dich/[id]/giai-ngan/error"),
  import("./chien-dich/[id]/chua-khop/error"),
  import("./chien-dich/[id]/nguoi-ung-ho/error"),
  import("./chien-dich/[id]/giao-qua/error"),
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
    route: "/quan-ly/tai-khoan",
    relPath: "./tai-khoan/loading.tsx",
    Component: MyAccountsLoading,
    expectedLabel: "Đang tải danh sách tài khoản nhận tiền...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9"],
  },
  {
    route: "/quan-ly/chien-dich",
    relPath: "./chien-dich/loading.tsx",
    Component: MyCampaignsLoading,
    expectedLabel: "Đang tải danh sách chiến dịch của tôi...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/sao-ke",
    relPath: "./sao-ke/loading.tsx",
    Component: StatementsHubLoading,
    expectedLabel: "Đang tải trung tâm sao kê...",
    minSkeletonBlocks: 20,
    expectedClasses: ["sm:grid-cols-3", "max-w-160"],
  },
  {
    route: "/quan-ly/dong-gop",
    relPath: "./dong-gop/loading.tsx",
    Component: MyContributionsLoading,
    expectedLabel: "Đang tải lịch sử ủng hộ của tôi...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/ung-ho",
    relPath: "./ung-ho/loading.tsx",
    Component: MyPledgesLoading,
    expectedLabel: "Đang tải danh sách cam kết và phần quà...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "lg:grid-cols-4"],
  },
  {
    route: "/quan-ly/dinh-ky",
    relPath: "./dinh-ky/loading.tsx",
    Component: MonthlyPlansLoading,
    expectedLabel: "Đang tải kế hoạch ủng hộ hằng tháng...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/theo-doi",
    relPath: "./theo-doi/loading.tsx",
    Component: FollowingLoading,
    expectedLabel: "Đang tải danh sách đang theo dõi...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/thong-bao",
    relPath: "./thong-bao/loading.tsx",
    Component: NoticesLoading,
    expectedLabel: "Đang tải danh sách thông báo...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:col-span-3", "lg:col-span-9", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/dai-su",
    relPath: "./dai-su/loading.tsx",
    Component: AmbassadorHubLoading,
    expectedLabel: "Đang tải trung tâm đại sứ lan tỏa...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:grid-cols-4", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/chien-dich/[id]/giai-ngan",
    relPath: "./chien-dich/[id]/giai-ngan/loading.tsx",
    Component: DisbursementsLoading,
    expectedLabel: "Đang tải trang giải trình khoản chi...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:grid-cols-3", "lg:col-span-8"],
  },
  {
    route: "/quan-ly/chien-dich/[id]/chua-khop",
    relPath: "./chien-dich/[id]/chua-khop/loading.tsx",
    Component: UnmatchedTransactionsLoading,
    expectedLabel: "Đang tải trang giao dịch chưa khớp...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:grid-cols-4", "lg:col-span-8"],
  },
  {
    route: "/quan-ly/chien-dich/[id]/nguoi-ung-ho",
    relPath: "./chien-dich/[id]/nguoi-ung-ho/loading.tsx",
    Component: SupportersLoading,
    expectedLabel: "Đang tải danh sách người ủng hộ...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:grid-cols-4", "sm:grid-cols-3"],
  },
  {
    route: "/quan-ly/chien-dich/[id]/giao-qua",
    relPath: "./chien-dich/[id]/giao-qua/loading.tsx",
    Component: FulfillmentLoading,
    expectedLabel: "Đang tải trang giao quà cho người ủng hộ...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:grid-cols-3", "lg:grid-cols-[minmax(0,1fr)_24rem]"],
  },
]

type RouteErrorComponent = ComponentType<{ error: Error & { digest?: string }; retry: () => void }>

const ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: RouteErrorComponent
  expectedHeading: string
  expectedBodyFragment: string
}[] = [
  {
    route: "/quan-ly/chien-dich/[id]/giai-ngan",
    relPath: "./chien-dich/[id]/giai-ngan/error.tsx",
    Component: DisbursementsErrorPage,
    expectedHeading: "Không tải được trang giải trình khoản chi",
    expectedBodyFragment: "Dữ liệu khoản chi và chứng từ của bạn không bị ảnh hưởng",
  },
  {
    route: "/quan-ly/chien-dich/[id]/chua-khop",
    relPath: "./chien-dich/[id]/chua-khop/error.tsx",
    Component: UnmatchedTransactionsErrorPage,
    expectedHeading: "Không tải được trang giao dịch chưa khớp",
    expectedBodyFragment: "Dữ liệu đối soát giao dịch của bạn không bị ảnh hưởng",
  },
  {
    route: "/quan-ly/chien-dich/[id]/nguoi-ung-ho",
    relPath: "./chien-dich/[id]/nguoi-ung-ho/error.tsx",
    Component: SupportersErrorPage,
    expectedHeading: "Không tải được danh sách người ủng hộ",
    expectedBodyFragment: "Danh sách lượt ủng hộ và cam kết của chiến dịch không bị ảnh hưởng",
  },
  {
    route: "/quan-ly/chien-dich/[id]/giao-qua",
    relPath: "./chien-dich/[id]/giao-qua/error.tsx",
    Component: FulfillmentErrorPage,
    expectedHeading: "Không tải được trang giao quà cho người ủng hộ",
    expectedBodyFragment: "Trạng thái giao quà và khảo sát của người ủng hộ không bị ảnh hưởng",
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

describe("Workspace loading.tsx shimmer skeletons (DOS/Give#1154)", () => {
  it("covers all 13 new /quan-ly/* loading skeletons", () => {
    expect(LOADING_BOUNDARIES).toHaveLength(13)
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
      expect(wrapper.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)

      for (const expectedClass of expectedClasses) {
        expect(html).toContain(expectedClass)
      }
    }
  )
})

describe("Nested campaign error.tsx recovery boundaries (DOS/Give#1154)", () => {
  it("covers all 4 critical nested /quan-ly/chien-dich/[id]/* error boundaries", () => {
    expect(ERROR_BOUNDARIES).toHaveLength(4)
  })

  it.each(ERROR_BOUNDARIES)(
    "renders $route error.tsx with plain Vietnamese copy, accessible alert, navigation fallback, and Next.js 16 retry action",
    ({ relPath, Component, expectedHeading, expectedBodyFragment }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).toMatch(/^\s*["']use client["']/)

      const retry = vi.fn()
      const leakedError = Object.assign(new Error("Supabase Postgres 500 internal digest secret"), {
        digest: "DIGEST_INTERNAL_999",
      })

      act(() => {
        root.render(createElement(Component, { error: leakedError, retry }))
      })

      expect(container.querySelector("h1")?.textContent).toBe(expectedHeading)

      const alert = container.querySelector('[role="alert"]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain(expectedBodyFragment)

      const backLink = container.querySelector<HTMLAnchorElement>('a[href="/quan-ly/chien-dich"]')
      expect(backLink).not.toBeNull()
      expect(backLink?.textContent).toBe("Về Chiến dịch của tôi")
      expect(backLink?.className).toContain("btn-secondary")

      const retryButton = container.querySelector<HTMLButtonElement>('button[type="button"]')
      expect(retryButton).not.toBeNull()
      expect(retryButton?.textContent).toBe("Thử lại")
      expect(retryButton?.className).toContain("btn-primary")
      expect(retry).not.toHaveBeenCalled()

      act(() => {
        retryButton?.click()
      })
      expect(retry).toHaveBeenCalledTimes(1)

      // Plain Vietnamese copy: zero vendor jargon, zero raw error leakage, zero raw palette classes
      const renderedText = container.textContent ?? ""
      expect(renderedText).not.toMatch(VENDOR_OR_TECH_JARGON)
      expect(renderedText).not.toContain("DIGEST_INTERNAL_999")
      expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
      expect(container.innerHTML).toContain("container-page")
    }
  )
})
