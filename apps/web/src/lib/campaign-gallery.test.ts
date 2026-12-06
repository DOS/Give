import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import {
  filterValidGalleryPhotos,
  GALLERY_CAPTION_TOO_LONG,
  listCampaignGallery,
  MAX_GALLERY_CAPTION_LENGTH,
  MAX_GALLERY_PHOTOS,
  moveGalleryOrder,
  sanitizeGalleryCaption,
  sortGalleryPhotos,
} from "@/lib/campaign-gallery"
import { fakeDb, op, type Call } from "@/test/fake-db"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const OTHER_CAMPAIGN = "99999999-9999-4999-8999-999999999999"
const COVER_ID = "11111111-1111-4111-8111-111111111111"
const PHOTO_1 = "33333333-3333-4333-8333-333333333333"
const PHOTO_2 = "44444444-4444-4444-8444-444444444444"
const PHOTO_3 = "55555555-5555-4555-8555-555555555555"

describe("sanitizeGalleryCaption", () => {
  it("trims whitespace, collapses newlines/tabs, and strips ASCII control chars", () => {
    expect(sanitizeGalleryCaption("  Lớp học\n\tmới\r\n   ở Bản Mây\u0000\u001f\u007f  ")).toEqual({
      value: "Lớp học mới ở Bản Mây",
      error: null,
    })
  })

  it("returns null for empty, whitespace-only, or control-only strings", () => {
    expect(sanitizeGalleryCaption("")).toEqual({ value: null, error: null })
    expect(sanitizeGalleryCaption("   \n\t  ")).toEqual({ value: null, error: null })
    expect(sanitizeGalleryCaption("\u0000\u0007\u007f")).toEqual({ value: null, error: null })
  })

  it("accepts captions up to 200 characters and rejects longer ones", () => {
    const exact = "a".repeat(MAX_GALLERY_CAPTION_LENGTH)
    expect(sanitizeGalleryCaption(exact)).toEqual({ value: exact, error: null })

    const over = "a".repeat(MAX_GALLERY_CAPTION_LENGTH + 1)
    expect(sanitizeGalleryCaption(over)).toEqual({ value: null, error: GALLERY_CAPTION_TOO_LONG })
  })
})

describe("sortGalleryPhotos", () => {
  it("orders by sort_order, then created_at, then id", () => {
    const sorted = sortGalleryPhotos([
      { id: "b", sort_order: 2, created_at: "2026-12-01T00:00:00Z" },
      { id: "c", sort_order: 1, created_at: "2026-12-01T00:00:02Z" },
      { id: "a", sort_order: 1, created_at: "2026-12-01T00:00:01Z" },
      { id: "a0", sort_order: 1, created_at: "2026-12-01T00:00:01Z" },
    ])
    expect(sorted.map((p) => p.id)).toEqual(["a", "a0", "c", "b"])
  })
})

describe("filterValidGalleryPhotos", () => {
  it("excludes cover_media_id, sort_order <= 0, external URLs, malformed paths, and cross-campaign paths", () => {
    const rows = [
      // Valid photos
      {
        id: PHOTO_2,
        storage_path: `campaigns/${CAMPAIGN}/${PHOTO_2}.webp`,
        alt: "  Ảnh thứ hai  ",
        sort_order: 2,
        created_at: "2026-12-01T00:00:02Z",
      },
      {
        id: PHOTO_1,
        storage_path: `campaigns/${CAMPAIGN}/${PHOTO_1}.webp`,
        alt: "   ",
        sort_order: 1,
        created_at: "2026-12-01T00:00:01Z",
      },
      // Cover photo (must be excluded even if sort_order >= 1)
      {
        id: COVER_ID,
        storage_path: `campaigns/${CAMPAIGN}/${COVER_ID}.webp`,
        alt: "Ảnh bìa",
        sort_order: 1,
        created_at: "2026-12-01T00:00:00Z",
      },
      // Orphaned cover with sort_order 0
      {
        id: PHOTO_3,
        storage_path: `campaigns/${CAMPAIGN}/${PHOTO_3}.webp`,
        alt: "Orphan",
        sort_order: 0,
        created_at: "2026-12-01T00:00:00Z",
      },
      // External host URL
      {
        id: "66666666-6666-4666-8666-666666666666",
        storage_path: "https://tracker.example/pixel.png",
        alt: "Tracker",
        sort_order: 3,
        created_at: "2026-12-01T00:00:03Z",
      },
      // Path traversal / non-image extension
      {
        id: "77777777-7777-4777-8777-777777777777",
        storage_path: `campaigns/${CAMPAIGN}/../secret.svg`,
        alt: "SVG",
        sort_order: 4,
        created_at: "2026-12-01T00:00:04Z",
      },
      // Cross-campaign storage path
      {
        id: "88888888-8888-4888-8888-888888888888",
        storage_path: `campaigns/${OTHER_CAMPAIGN}/${PHOTO_3}.webp`,
        alt: "Wrong campaign",
        sort_order: 5,
        created_at: "2026-12-01T00:00:05Z",
      },
    ]

    expect(filterValidGalleryPhotos(rows, COVER_ID, CAMPAIGN)).toEqual([
      {
        id: PHOTO_1,
        storage_path: `campaigns/${CAMPAIGN}/${PHOTO_1}.webp`,
        alt: null,
        sort_order: 1,
        created_at: "2026-12-01T00:00:01Z",
      },
      {
        id: PHOTO_2,
        storage_path: `campaigns/${CAMPAIGN}/${PHOTO_2}.webp`,
        alt: "Ảnh thứ hai",
        sort_order: 2,
        created_at: "2026-12-01T00:00:02Z",
      },
    ])
  })
})

describe("moveGalleryOrder", () => {
  const ids = [PHOTO_1, PHOTO_2, PHOTO_3]

  it("moves an item up or down one step and rejects boundary or unknown ids", () => {
    expect(moveGalleryOrder(ids, PHOTO_2, "up")).toEqual([PHOTO_2, PHOTO_1, PHOTO_3])
    expect(moveGalleryOrder(ids, PHOTO_2, "down")).toEqual([PHOTO_1, PHOTO_3, PHOTO_2])
    expect(moveGalleryOrder(ids, PHOTO_1, "up")).toBeNull()
    expect(moveGalleryOrder(ids, PHOTO_3, "down")).toBeNull()
    expect(moveGalleryOrder(ids, COVER_ID, "up")).toBeNull()
  })
})

describe("listCampaignGallery", () => {
  it("queries campaign_media with kind=image and sort_order > 0, and caps at MAX_GALLERY_PHOTOS", async () => {
    const calls: Call[] = []
    const rows = Array.from({ length: MAX_GALLERY_PHOTOS + 2 }, (_, i) => {
      const hex = String(i + 1).padStart(12, "0")
      const id = `33333333-3333-4333-8333-${hex}`
      return {
        id,
        storage_path: `campaigns/${CAMPAIGN}/${id}.webp`,
        alt: `Ảnh ${i + 1}`,
        sort_order: i + 1,
        created_at: `2026-12-01T00:00:0${i}Z`,
      }
    })
    const db = fakeDb(() => ({ data: rows }), calls) as unknown as Db

    const result = await listCampaignGallery(db, CAMPAIGN, COVER_ID)
    expect(result).toHaveLength(MAX_GALLERY_PHOTOS)
    expect(calls[0].target).toBe("campaign_media")
    expect(calls[0].ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    expect(calls[0].ops).toContainEqual(["eq", "kind", "image"])
    expect(calls[0].ops).toContainEqual(["gt", "sort_order", 0])
    expect(op(calls[0], "select")?.[0]).toBe("id, storage_path, alt, sort_order, created_at")
  })
})
