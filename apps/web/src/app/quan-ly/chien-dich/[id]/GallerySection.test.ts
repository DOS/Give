// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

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

  describe("Decree 13 PII guard on gallery photo caption inputs (Give v95D, DOS/Give#1312)", () => {
    function setInputValue(input: HTMLInputElement, value: string) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
      if (setter) {
        setter.call(input, value)
      } else {
        input.value = value
      }
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    }

    it("flags prefilled PII in SSR across edit caption inputs with unique warning IDs and keeps live campaigns read-only without warnings", () => {
      const photo1 = photoFixture(1, "Ảnh điểm trường - gọi 0912345678")
      const photo2 = photoFixture(2, "Liên hệ gallery@example.com")

      const html = renderToStaticMarkup(
        createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos: [photo1, photo2] })
      )
      const doc = document.createElement("div")
      doc.innerHTML = html

      const editCap1 = doc.querySelector<HTMLInputElement>(`#gallery_caption_${photo1.id}[name="caption"]`)!
      expect(editCap1).not.toBeNull()
      expect(editCap1.hasAttribute("aria-invalid")).toBe(false)
      expect(editCap1.getAttribute("aria-describedby")).toBe(`gallery_caption_${photo1.id}_pii_warning`)

      const warning1 = doc.querySelector(`#gallery_caption_${photo1.id}_pii_warning`)!
      expect(warning1).not.toBeNull()
      expect(warning1.parentElement?.getAttribute("role")).toBe("status")
      expect(warning1.parentElement?.getAttribute("aria-live")).toBe("polite")
      expect(warning1.textContent).toContain("Số điện thoại")
      expect(warning1.textContent).toContain("chú thích ảnh công khai trong thư viện chiến dịch")
      expect(warning1.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warning1.textContent).not.toContain("0912345678")

      const editCap2 = doc.querySelector<HTMLInputElement>(`#gallery_caption_${photo2.id}[name="caption"]`)!
      expect(editCap2.getAttribute("aria-describedby")).toBe(`gallery_caption_${photo2.id}_pii_warning`)
      const warning2 = doc.querySelector(`#gallery_caption_${photo2.id}_pii_warning`)!
      expect(warning2).not.toBeNull()
      expect(warning2.textContent).toContain("Địa chỉ email")
      expect(warning2.textContent).not.toContain("gallery@example.com")

      // New upload caption starts clean while keeping gallery_caption_hint
      const newCap = doc.querySelector<HTMLInputElement>('#gallery_caption[name="caption"]')!
      expect(newCap).not.toBeNull()
      expect(newCap.getAttribute("aria-describedby")).toBe("gallery_caption_hint")
      expect(doc.querySelector("#gallery_caption_pii_warning")).toBeNull()

      // Non-editable live status shows plain caption text with zero PII warning callouts
      const liveHtml = renderToStaticMarkup(
        createElement(GallerySection, { campaignId: CAMPAIGN, status: "live", photos: [photo1] })
      )
      expect(liveHtml).not.toContain("data-public-pii-warning")
      expect(liveHtml).not.toContain(`gallery_caption_${photo1.id}_pii_warning`)
    })

    it("warns live on phone, email, CCCD, and bank account in both edit and upload caption inputs without blocking FormData submission", () => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const photo1 = photoFixture(1, "Lớp học trước sửa chữa")
      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)

      try {
        act(() => {
          root.render(createElement(GallerySection, { campaignId: CAMPAIGN, status: "draft", photos: [photo1] }))
        })

        // 1. Edit caption input
        const editInput = container.querySelector<HTMLInputElement>(`#gallery_caption_${photo1.id}[name="caption"]`)!
        const editForm = editInput.closest("form")!
        expect(container.querySelector(`#gallery_caption_${photo1.id}_pii_warning`)).toBeNull()

        act(() => {
          setInputValue(editInput, "Phụ trách CCCD 001203045678")
        })
        const editWarning = container.querySelector(`#gallery_caption_${photo1.id}_pii_warning`)!
        expect(editWarning).not.toBeNull()
        expect(editWarning.textContent).toContain("Số CCCD / CMND")
        expect(editWarning.textContent).not.toContain("001203045678")
        expect(editInput.hasAttribute("aria-invalid")).toBe(false)
        expect(editInput.getAttribute("aria-describedby")).toBe(`gallery_caption_${photo1.id}_pii_warning`)
        expect(new FormData(editForm).get("caption")).toBe("Phụ trách CCCD 001203045678")

        act(() => {
          setInputValue(editInput, "Lớp học đã lợp mái mới")
        })
        expect(container.querySelector(`#gallery_caption_${photo1.id}_pii_warning`)).toBeNull()
        expect(editInput.getAttribute("aria-describedby")).toBeNull()

        // 2. New upload caption input (preserves gallery_caption_hint in aria-describedby)
        const uploadInput = container.querySelector<HTMLInputElement>('#gallery_caption[name="caption"]')!
        const uploadForm = uploadInput.closest("form")!
        expect(uploadInput.getAttribute("aria-describedby")).toBe("gallery_caption_hint")

        for (const [sample, rawToken, expectedLabel] of [
          ["Gọi 0987654321 để gửi thêm ảnh", "0987654321", "Số điện thoại"],
          ["Chuyển STK 19034567890123", "19034567890123", "Số tài khoản ngân hàng"],
          ["Gửi về media@example.vn", "media@example.vn", "Địa chỉ email"],
        ] as const) {
          act(() => {
            setInputValue(uploadInput, sample)
          })
          const warning = container.querySelector("#gallery_caption_pii_warning")!
          expect(warning).not.toBeNull()
          expect(warning.textContent).toContain(expectedLabel)
          expect(warning.textContent).not.toContain(rawToken)
          expect(uploadInput.hasAttribute("aria-invalid")).toBe(false)
          expect(uploadInput.getAttribute("aria-describedby")).toBe("gallery_caption_hint gallery_caption_pii_warning")
          expect(new FormData(uploadForm).get("caption")).toBe(sample)
        }

        act(() => {
          setInputValue(uploadInput, "Điểm trường bản Mây tháng 12/2026")
        })
        expect(container.querySelector("#gallery_caption_pii_warning")).toBeNull()
        expect(uploadInput.getAttribute("aria-describedby")).toBe("gallery_caption_hint")
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    })
  })
})
