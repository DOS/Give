// @vitest-environment happy-dom
/**
 * Unit coverage for donor money-path & public transparency portal boundaries
 * (DOS/Give#1164): verifies all 6 new `loading.tsx` shimmer skeletons and
 * 5 `"use client"` `error.tsx` recovery boundaries for accessibility semantics,
 * DESIGN.md v2 token hygiene, layout geometry, retry wiring, and calm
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
  { default: DonationDetailLoading },
  { default: TransparencyLoading },
  { default: ForSponsorsLoading },
  { default: PledgePageLoading },
  { default: CsrImpactCertificateLoading },
  { default: CampaignPosterLoading },
  { default: DonationDetailErrorPage },
  { default: TransparencyErrorPage },
  { default: ForSponsorsErrorPage },
  { default: PledgeErrorPage },
  { default: CampaignPosterErrorPage },
] = await Promise.all([
  import("./(public)/donations/[code]/loading"),
  import("./minh-bach/loading"),
  import("./doanh-nghiep/loading"),
  import("./chien-dich/[slug]/dong-hanh/loading"),
  import("./chien-dich/[slug]/doi-ung/loading"),
  import("./chien-dich/[slug]/ap-phich/loading"),
  import("./(public)/donations/[code]/error"),
  import("./minh-bach/error"),
  import("./doanh-nghiep/error"),
  import("./chien-dich/[slug]/dong-hanh/error"),
  import("./chien-dich/[slug]/ap-phich/error"),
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
    route: "/donations/[code]",
    relPath: "./(public)/donations/[code]/loading.tsx",
    Component: DonationDetailLoading,
    expectedLabel: "Đang tải thông tin khoản ủng hộ...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:col-span-8", "lg:col-span-4", "size-48"],
  },
  {
    route: "/minh-bach",
    relPath: "./minh-bach/loading.tsx",
    Component: TransparencyLoading,
    expectedLabel: "Đang tải trang minh bạch công khai...",
    minSkeletonBlocks: 24,
    expectedClasses: ["lg:grid-cols-4", "md:grid-cols-2"],
  },
  {
    route: "/doanh-nghiep",
    relPath: "./doanh-nghiep/loading.tsx",
    Component: ForSponsorsLoading,
    expectedLabel: "Đang tải trang tài trợ đối ứng doanh nghiệp...",
    minSkeletonBlocks: 24,
    expectedClasses: ["sm:grid-cols-2", "xl:grid-cols-3", "lg:grid-cols-3", "md:grid-cols-3"],
  },
  {
    route: "/chien-dich/[slug]/dong-hanh",
    relPath: "./chien-dich/[slug]/dong-hanh/loading.tsx",
    Component: PledgePageLoading,
    expectedLabel: "Đang tải trang đồng hành dự án...",
    minSkeletonBlocks: 20,
    expectedClasses: ["lg:col-span-8", "lg:col-span-4", "max-w-160"],
  },
  {
    route: "/chien-dich/[slug]/doi-ung",
    relPath: "./chien-dich/[slug]/doi-ung/loading.tsx",
    Component: CsrImpactCertificateLoading,
    expectedLabel: "Đang tải chứng nhận tài trợ đối ứng...",
    minSkeletonBlocks: 24,
    expectedClasses: ["sm:grid-cols-3", "sm:grid-cols-2"],
  },
  {
    route: "/chien-dich/[slug]/ap-phich",
    relPath: "./chien-dich/[slug]/ap-phich/loading.tsx",
    Component: CampaignPosterLoading,
    expectedLabel: "Đang tải bản in áp phích chiến dịch...",
    minSkeletonBlocks: 20,
    expectedClasses: ["max-w-[794px]", "sm:grid-cols-2", "size-44"],
  },
]

type RouteErrorComponent = ComponentType<{ error: Error & { digest?: string }; retry: () => void }>

const ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: RouteErrorComponent
  expectedHeading: string
  expectedBodyFragment: string
  expectedBackHref: string
  expectedBackLabel: string
}[] = [
  {
    route: "/donations/[code]",
    relPath: "./(public)/donations/[code]/error.tsx",
    Component: DonationDetailErrorPage,
    expectedHeading: "Không tải được thông tin khoản ủng hộ",
    expectedBodyFragment: "Mã ủng hộ và giao dịch của bạn vẫn an toàn — hãy thử tải lại trang",
    expectedBackHref: "/chien-dich",
    expectedBackLabel: "Khám phá chiến dịch",
  },
  {
    route: "/minh-bach",
    relPath: "./minh-bach/error.tsx",
    Component: TransparencyErrorPage,
    expectedHeading: "Không tải được trang minh bạch công khai",
    expectedBodyFragment: "Toàn bộ dữ liệu sổ cái vẫn được lưu giữ nguyên vẹn",
    expectedBackHref: "/chien-dich",
    expectedBackLabel: "Khám phá chiến dịch",
  },
  {
    route: "/doanh-nghiep",
    relPath: "./doanh-nghiep/error.tsx",
    Component: ForSponsorsErrorPage,
    expectedHeading: "Không tải được trang tài trợ đối ứng doanh nghiệp",
    expectedBodyFragment: "Các chiến dịch và số liệu công khai không bị ảnh hưởng",
    expectedBackHref: "/minh-bach",
    expectedBackLabel: "Xem trang minh bạch",
  },
  {
    route: "/chien-dich/[slug]/dong-hanh",
    relPath: "./chien-dich/[slug]/dong-hanh/error.tsx",
    Component: PledgeErrorPage,
    expectedHeading: "Không tải được trang đồng hành dự án",
    expectedBodyFragment: "không làm phát sinh khoản thu nào và không ảnh hưởng đến cam kết của bạn",
    expectedBackHref: "/chien-dich",
    expectedBackLabel: "Khám phá chiến dịch",
  },
  {
    route: "/chien-dich/[slug]/ap-phich",
    relPath: "./chien-dich/[slug]/ap-phich/error.tsx",
    Component: CampaignPosterErrorPage,
    expectedHeading: "Không tải được bản in áp phích chiến dịch",
    expectedBodyFragment: "áp phích và mã QR của chiến dịch này",
    expectedBackHref: "/chien-dich",
    expectedBackLabel: "Khám phá chiến dịch",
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

describe("Public money-path & portal loading.tsx shimmer skeletons (DOS/Give#1164)", () => {
  it("covers all 6 new donor money-path and public portal loading skeletons", () => {
    expect(LOADING_BOUNDARIES).toHaveLength(6)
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

describe("Public money-path & portal error.tsx recovery boundaries (DOS/Give#1164)", () => {
  it("covers all 5 new public money-path and portal error boundaries", () => {
    expect(ERROR_BOUNDARIES).toHaveLength(5)
  })

  it.each(ERROR_BOUNDARIES)(
    "renders $route error.tsx with calm Vietnamese copy, accessible alert, navigation fallback, and Next.js 16 retry action",
    ({ relPath, Component, expectedHeading, expectedBodyFragment, expectedBackHref, expectedBackLabel }) => {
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

      const backLink = container.querySelector<HTMLAnchorElement>(`a[href="${expectedBackHref}"]`)
      expect(backLink).not.toBeNull()
      expect(backLink?.textContent).toBe(expectedBackLabel)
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
      expect(renderedText).not.toContain(leakedError.message)
      expect(renderedText).not.toContain("DIGEST_INTERNAL_999")
      expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
      expect(container.innerHTML).toContain("container-page")
    }
  )
})
