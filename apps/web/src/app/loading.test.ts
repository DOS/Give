// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { createElement, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import CampaignsDiscoveryLoading from "./chien-dich/CampaignsDiscoveryLoading"
import HomeLoading from "./HomeLoading"
import StatementCheckerLoading from "./kiem-tra-sao-ke/loading"
import CreatorWorkspaceLoading from "./quan-ly/loading"

const HERE = dirname(fileURLToPath(import.meta.url))

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const ROUTE_SKELETONS: readonly {
  route: string
  relPath: string
  Component: ComponentType
  expectedLabel: string
  minSkeletonBlocks: number
}[] = [
  {
    route: "/",
    relPath: "./HomeLoading.tsx",
    Component: HomeLoading,
    expectedLabel: "Đang tải trang chủ...",
    minSkeletonBlocks: 20,
  },
  {
    route: "/chien-dich",
    relPath: "./chien-dich/CampaignsDiscoveryLoading.tsx",
    Component: CampaignsDiscoveryLoading,
    expectedLabel: "Đang tải danh sách chiến dịch...",
    minSkeletonBlocks: 40,
  },
  {
    route: "/kiem-tra-sao-ke",
    relPath: "./kiem-tra-sao-ke/loading.tsx",
    Component: StatementCheckerLoading,
    expectedLabel: "Đang tải công cụ kiểm tra sao kê...",
    minSkeletonBlocks: 18,
  },
  {
    route: "/quan-ly",
    relPath: "./quan-ly/loading.tsx",
    Component: CreatorWorkspaceLoading,
    expectedLabel: "Đang tải không gian người tổ chức...",
    minSkeletonBlocks: 20,
  },
]

const REMOVED_BLOCKING_LOADING_FILES = [
  "./loading.tsx",
  "./chien-dich/loading.tsx",
  "./trai-nghiem/loading.tsx",
  "./huong-dan/loading.tsx",
  "./chien-dich/[slug]/loading.tsx",
  "./chien-dich/[slug]/ap-phich/loading.tsx",
  "./chien-dich/[slug]/bao-cao/loading.tsx",
  "./chien-dich/[slug]/cap-nhat/loading.tsx",
  "./chien-dich/[slug]/doi-ung/loading.tsx",
  "./chien-dich/[slug]/dong-hanh/loading.tsx",
  "./chien-dich/[slug]/sao-ke/loading.tsx",
  "./danh-muc/[slug]/loading.tsx",
  "./u/[handle]/loading.tsx",
  "./u/[handle]/report/loading.tsx",
  "./trai-nghiem/[slug]/loading.tsx",
  "./huong-dan/[slug]/loading.tsx",
] as const

function renderDom(Component: ComponentType) {
  const html = renderToStaticMarkup(createElement(Component))
  const wrapper = document.createElement("div")
  wrapper.innerHTML = html
  return { html, wrapper }
}

describe("Route-level shimmer loading skeletons (DOS/Give#754)", () => {
  it.each(ROUTE_SKELETONS)(
    "renders $route loading.tsx as a pure Server Component with aria-busy, Vietnamese label, semantic shimmer, and zero raw palette or nested cards",
    ({ relPath, Component, expectedLabel, minSkeletonBlocks }) => {
      const source = readFileSync(resolve(HERE, relPath), "utf8")
      expect(source).not.toMatch(/["']use client["']/)

      const { html, wrapper } = renderDom(Component)
      const root = wrapper.firstElementChild as HTMLElement | null
      expect(root).not.toBeNull()
      expect(root?.getAttribute("role")).toBe("status")
      expect(root?.getAttribute("aria-busy")).toBe("true")
      expect(root?.getAttribute("aria-live")).toBe("polite")
      expect(root?.getAttribute("aria-label")).toBe(expectedLabel)
      expect(root?.querySelector(".sr-only")?.textContent).toBe(expectedLabel)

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

      // DESIGN.md v2 hygiene: zero raw palette classes, zero pills, zero nested .card inside .card
      expect(html).not.toMatch(RAW_PALETTE_CLASS)
      expect(html).not.toContain("rounded-full")
      expect(wrapper.querySelectorAll(".card .card")).toHaveLength(0)
      expect(html).toContain("container-page")
    }
  )

  it("matches core route layout geometry to minimize CLS across public and creator screens", () => {
    const home = renderDom(HomeLoading)
    expect(home.html).toContain("grid-page")
    expect(home.html).toContain("lg:col-span-8")
    expect(home.html).toContain("lg:col-span-4")
    expect(home.html).toContain("lg:grid-cols-3")

    const explore = renderDom(CampaignsDiscoveryLoading)
    expect(explore.wrapper.querySelectorAll(".card")).toHaveLength(6)
    expect(explore.html).toContain("lg:grid-cols-3")

    const checker = renderDom(StatementCheckerLoading)
    expect(checker.wrapper.querySelectorAll(".h-9.w-28")).toHaveLength(9)
    expect(checker.html).toContain("h-32 w-full rounded-md")

    const creator = renderDom(CreatorWorkspaceLoading)
    expect(creator.html).toContain("lg:col-span-3")
    expect(creator.html).toContain("lg:col-span-9")
    expect(creator.html).toContain("sm:grid-cols-3")
  })

  it("keeps root, parent, and 404-capable dynamic public loading.tsx files removed so notFound() returns true HTTP 404 (DOS/Give#1547)", () => {
    for (const relPath of REMOVED_BLOCKING_LOADING_FILES) {
      expect(existsSync(resolve(HERE, relPath)), `expected removed: ${relPath}`).toBe(false)
    }
  })
})
