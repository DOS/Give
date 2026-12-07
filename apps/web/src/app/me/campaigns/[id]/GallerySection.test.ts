import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { MAX_GALLERY_PHOTOS, type CampaignGalleryPhoto } from "@/lib/campaign-gallery"
import { privateCoverUrl } from "@/lib/cover-urls"

vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    unoptimized,
    ...rest
  }: {
    src: string
    alt: string
    fill?: boolean
    unoptimized?: boolean
  }) => createElement("img", { ...rest, "data-unoptimized": String(Boolean(unoptimized)) }),
}))
vi.mock("../gallery-actions", () => ({
  uploadGalleryPhoto: vi.fn(async () => null),
  updateGalleryPhotoCaption: vi.fn(async () => null),
  moveGalleryPhoto: vi.fn(async () => null),
  deleteGalleryPhoto: vi.fn(async () => null),
}))

const { GallerySection } = await import("./GallerySection")

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

function photoFixture(index: number, alt: string | null = `Ảnh minh họa ${index}`): CampaignGalleryPhoto {
  const hex = String(index).padStart(12, "0")
  const id = `33333333-3333-4333-8333-${hex}`
  return {
    id,
    storage_path: `campaigns/${CAMPAIGN}/${id}.webp`,
    alt,
    sort_order: index,
    created_at: `2026-12-01T00:00:0${index}Z`,
  }
}

describe("GallerySection (DOS/Give#356)", () => {
  it("renders error callout when gallery photos failed to load", () => {
    const html = renderToStaticMarkup(
      createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos: null })
    )
    expect(html).toContain("Không tải được thư viện ảnh. Hãy tải lại trang.")
    expect(html).not.toContain("Thêm ảnh vào thư viện")
  })

  it("renders empty state and upload form in draft status", () => {
    const html = renderToStaticMarkup(
      createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos: [] })
    )
    expect(html).toContain("Chưa có ảnh nào trong thư viện")
    expect(html).toContain("(0/8)")
    expect(html).toContain("Thêm ảnh vào thư viện")
  })

  it("renders editable controls (caption, reorder up/down, delete, upload) and uses private unoptimized URLs", () => {
    const photos = [photoFixture(1, "Trước khi xây"), photoFixture(2, null)]
    const html = renderToStaticMarkup(createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos }))

    expect(html).toContain(`src="${privateCoverUrl(photos[0]!.storage_path)}"`)
    expect(html).toContain(`src="${privateCoverUrl(photos[1]!.storage_path)}"`)
    expect(html).toContain('data-unoptimized="true"')
    expect(html).not.toContain("/media/public/")
    expect(html).toContain("Lưu chú thích")
    expect(html).toContain("↑ Lên")
    expect(html).toContain("↓ Xuống")
    expect(html).toContain("Xóa")
    expect(html).toContain("(2/8)")
  })

  it("hides upload form and shows limit notice once 8 photos exist", () => {
    const eight = Array.from({ length: MAX_GALLERY_PHOTOS }, (_, i) => photoFixture(i + 1))
    const html = renderToStaticMarkup(
      createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos: eight })
    )
    expect(html).toContain("Đã đạt giới hạn tối đa 8 ảnh trong thư viện")
    expect(html).not.toContain("Thêm ảnh vào thư viện")
  })

  it("renders read-only view on live campaigns without upload, caption edit, reorder, or delete controls", () => {
    const photos = [photoFixture(1, "Ảnh công khai"), photoFixture(2, null)]
    const html = renderToStaticMarkup(createElement(GallerySection, { campaignId: CAMPAIGN, status: "live", photos }))
    expect(html).toContain("Ảnh công khai")
    expect(html).toContain("Không có chú thích.")
    expect(html).not.toContain("Thêm ảnh vào thư viện")
    expect(html).not.toContain("Lưu chú thích")
    expect(html).not.toContain("↑ Lên")
    expect(html).not.toContain("↓ Xuống")
  })
})
