// @vitest-environment happy-dom
/** Unit tests for DraftCampaignCardPreview (DOS/Give#1191). */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  DRAFT_TITLE_FALLBACKS,
  DraftCampaignCardPreview,
  draftCategoryLabelFromSlug,
  type DraftCampaignCardPreviewProps,
} from "./DraftCampaignCardPreview"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function renderPreview(props: DraftCampaignCardPreviewProps) {
  act(() => {
    root.render(createElement(DraftCampaignCardPreview, props))
  })
}

function normalizeSpaces(value: string | null | undefined): string {
  return (value ?? "").replace(/\u00a0/g, " ").trim()
}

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

describe("DraftCampaignCardPreview (DOS/Give#1191)", () => {
  it("renders give defaults with Vietnamese fallback title, 0% progress, unset goal, trust strip, and responsive mobile/desktop wrappers", () => {
    renderPreview({
      type: "give",
      title: "",
      goalVnd: null,
    })

    const mobileDetails = container.querySelector<HTMLDetailsElement>("[data-draft-preview-mobile]")
    expect(mobileDetails).not.toBeNull()
    expect(mobileDetails?.hasAttribute("open")).toBe(false)
    expect(mobileDetails?.className).toContain("lg:hidden")
    expect(mobileDetails?.querySelector("summary")?.textContent).toContain("Xem trước thẻ chiến dịch")

    const desktopAside = container.querySelector<HTMLElement>("[data-draft-preview-desktop]")
    expect(desktopAside).not.toBeNull()
    expect(desktopAside?.className).toContain("hidden")
    expect(desktopAside?.className).toContain("lg:block")
    expect(desktopAside?.getAttribute("aria-label")).toBe("Xem trước thẻ chiến dịch")

    const desktopCard = desktopAside?.querySelector("[data-draft-preview-card]")
    expect(desktopCard).not.toBeNull()
    expect(desktopCard?.textContent).toContain("Từ thiện")
    expect(desktopCard?.querySelector("[data-draft-preview-title]")?.textContent).toBe(DRAFT_TITLE_FALLBACKS.give)
    expect(desktopCard?.querySelector("[data-draft-preview-title]")?.className).toContain("text-muted")
    expect(desktopCard?.querySelector("[data-draft-preview-category]")).toBeNull()
    expect(desktopCard?.querySelector("[data-draft-preview-organizer]")).toBeNull()
    expect(normalizeSpaces(desktopCard?.querySelector("[data-draft-preview-goal]")?.textContent)).toBe(
      "0 ₫ / Mục tiêu chưa đặt"
    )
    expect(desktopCard?.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("0")
    expect(desktopCard?.querySelector("[data-draft-preview-trust]")?.textContent).toContain("0% phí · VietQR trực tiếp")

    // Unique DOM IDs and semantic tokens only
    const ids = Array.from(container.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })

  it("live-updates title, back badge, formatted VND goal, category label, and verified organizer", () => {
    renderPreview({
      type: "back",
      title: "   Kỳ Sử Đại Việt — Boardgame lịch sử   ",
      goalVnd: 80_000_000,
      categoryLabel: "Công nghệ",
      organizerName: "Nhóm Sáng Tạo Việt",
      organizerVerified: true,
    })

    const desktopCard = container.querySelector("[data-draft-preview-desktop] [data-draft-preview-card]")
    expect(desktopCard).not.toBeNull()
    expect(desktopCard?.textContent).toContain("Dự án sáng tạo")
    expect(desktopCard?.querySelector("[data-draft-preview-category]")?.textContent).toBe("Công nghệ")
    expect(desktopCard?.querySelector("[data-draft-preview-title]")?.textContent).toBe(
      "Kỳ Sử Đại Việt — Boardgame lịch sử"
    )
    expect(desktopCard?.querySelector("[data-draft-preview-title]")?.className).toContain("text-fg")
    expect(desktopCard?.querySelector("[data-draft-preview-organizer]")?.textContent).toContain("Nhóm Sáng Tạo Việt")
    expect(desktopCard?.querySelector('[aria-label="Đã xác minh"]')).not.toBeNull()
    expect(normalizeSpaces(desktopCard?.querySelector("[data-draft-preview-goal]")?.textContent)).toBe(
      "0 ₫ / Mục tiêu 80.000.000 ₫"
    )

    // Switches back to fallback when title is cleared and handles invalid/zero goals safely
    renderPreview({
      type: "back",
      title: "   ",
      goalVnd: 0,
      categoryLabel: "  ",
      organizerName: null,
    })
    expect(desktopCard?.querySelector("[data-draft-preview-title]")?.textContent).toBe(DRAFT_TITLE_FALLBACKS.back)
    expect(desktopCard?.querySelector("[data-draft-preview-category]")).toBeNull()
    expect(normalizeSpaces(desktopCard?.querySelector("[data-draft-preview-goal]")?.textContent)).toBe(
      "0 ₫ / Mục tiêu chưa đặt"
    )
  })

  it("maps curated template category slugs to Vietnamese labels", () => {
    expect(draftCategoryLabelFromSlug("healthcare")).toBe("Y tế")
    expect(draftCategoryLabelFromSlug("education-charity")).toBe("Giáo dục")
    expect(draftCategoryLabelFromSlug("disaster-relief")).toBe("Cứu trợ thiên tai")
    expect(draftCategoryLabelFromSlug("technology")).toBe("Công nghệ")
    expect(draftCategoryLabelFromSlug("unknown")).toBeNull()
    expect(draftCategoryLabelFromSlug(null)).toBeNull()
    expect(draftCategoryLabelFromSlug(undefined)).toBeNull()
  })

  it("keeps zero zod imports in DraftCampaignCardPreview, PublicLaunchStepPreview, and StartCampaignForm (preserving #1177 bundle diet)", () => {
    const dir = resolve(process.cwd(), "src/app/tao-chien-dich")
    for (const file of ["DraftCampaignCardPreview.tsx", "PublicLaunchStepPreview.tsx", "StartCampaignForm.tsx"]) {
      const source = readFileSync(resolve(dir, file), "utf8")
      expect(source, `${file} must not import zod`).not.toMatch(/from\s+["']zod["']/)
    }
  })
})
