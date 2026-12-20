import { revalidatePath } from "next/cache"
import sharp from "sharp"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getSession } from "@/lib/auth/session"
import { MAX_GALLERY_CAPTION_LENGTH, MAX_GALLERY_PHOTOS } from "@/lib/campaign-gallery"
import type { CampaignStatus } from "@/lib/campaigns"
import { MAX_COVER_BYTES } from "@/lib/media"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const EDITOR = "22222222-2222-4222-8222-222222222222"
const OUTSIDER = "33333333-3333-4333-8333-333333333333"
const CAMPAIGN = "44444444-4444-4444-8444-444444444444"
const COVER_ID = "55555555-5555-4555-8555-555555555555"
const PHOTO_1 = "66666666-6666-4666-8666-666666666666"
const PHOTO_2 = "77777777-7777-4777-8777-777777777777"
const PHOTO_3 = "88888888-8888-4888-8888-888888888888"

const state = vi.hoisted(() => ({
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/supabase", () => ({
  MEDIA_BUCKET: "give-media",
  dbAs: () => fakeDb((call) => state.userHandler(call), state.userCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { deleteGalleryPhoto, moveGalleryPhoto, updateGalleryPhotoCaption, uploadGalleryPhoto } =
  await import("./gallery-actions")

const validPngBytes = await sharp({
  create: { width: 64, height: 36, channels: 3, background: "#047857" },
})
  .png()
  .toBuffer()

function makePhotoFile(bytes: Uint8Array = new Uint8Array(validPngBytes), name = "photo.png", type = "image/png") {
  return new File([new Uint8Array(bytes)], name, { type })
}

function makeUploadForm(file?: File, caption?: string) {
  const form = new FormData()
  if (file) form.set("photo", file)
  if (caption !== undefined) form.set("caption", caption)
  return form
}

function campaignRow(status: CampaignStatus = "draft", organizerId = OWNER, coverMediaId: string | null = COVER_ID) {
  return {
    id: CAMPAIGN,
    slug: "xay-truong-ban-may",
    type: "give",
    status,
    organizer_id: organizerId,
    cover_media_id: coverMediaId,
  }
}

function galleryRow(id: string, sortOrder: number, createdAt = `2026-12-01T00:00:0${sortOrder}Z`) {
  return {
    id,
    storage_path: `campaigns/${CAMPAIGN}/${id}.webp`,
    alt: `Chú thích ${sortOrder}`,
    sort_order: sortOrder,
    created_at: createdAt,
  }
}

function makeGalleryRows(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const hex = String(i + 1).padStart(12, "0")
    return galleryRow(`99999999-9999-4999-8999-${hex}`, i + 1)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  vi.mocked(getSession).mockResolvedValue({ user: { id: OWNER, email: null, name: null }, accessToken: "jwt" })
  state.userHandler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", OWNER) }
    return undefined
  }
  state.serviceHandler = (call) => {
    if (
      call.target === "campaign_media" &&
      op(call, "select") &&
      !op(call, "insert") &&
      !op(call, "update") &&
      !op(call, "delete")
    ) {
      return { data: [] }
    }
    return { data: null, error: null }
  }
})

describe("uploadGalleryPhoto (DOS/Give#356)", () => {
  it("refuses signed-out users, invalid campaign ids, outsiders, and non-editable statuses", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null)
    expect(await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile()))).toEqual({
      ok: false,
      message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    })

    expect(await uploadGalleryPhoto("not-a-uuid", null, makeUploadForm(makePhotoFile()))).toEqual({
      ok: false,
      message: "Không tìm thấy chiến dịch của bạn.",
    })

    // Signed-in outsider / staff who is neither owner nor editor
    vi.mocked(getSession).mockResolvedValueOnce({ user: { id: OUTSIDER, email: null, name: null }, accessToken: "jwt" })
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("draft", OWNER) }
      if (call.target === "rpc:my_campaign_roles") return { data: [] }
      return undefined
    }
    expect(await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile()))).toEqual({
      ok: false,
      message: "Không tìm thấy chiến dịch của bạn.",
    })

    // Live / in_review campaigns cannot edit gallery
    for (const lockedStatus of [
      "in_review",
      "approved",
      "live",
      "closed",
      "suspended",
      "cancelled",
    ] as CampaignStatus[]) {
      state.userHandler = (call) =>
        call.target === "rpc:managed_campaigns" ? { data: campaignRow(lockedStatus, OWNER) } : undefined
      const res = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile()))
      expect(res).toEqual({
        ok: false,
        message: "Chỉ sửa được thư viện ảnh khi chiến dịch đang là bản nháp hoặc cần chỉnh sửa.",
      })
    }
    expect(state.serviceCalls).toEqual([])
  })

  it("allows an accepted co-organizer editor to upload a gallery photo with sanitized caption", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: EDITOR, email: null, name: null },
      accessToken: "editor-jwt",
    })
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: campaignRow("changes_requested", OWNER) }
      if (call.target === "rpc:my_campaign_roles") return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      return undefined
    }

    let insertedRow: Record<string, unknown> | null = null
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "insert")) {
        insertedRow = op(call, "insert")?.[0] as Record<string, unknown>
        return { data: null, error: null }
      }
      if (call.target === "campaign_media" && op(call, "select")) {
        return {
          data: insertedRow
            ? [
                galleryRow(PHOTO_1, 1),
                {
                  id: insertedRow.id,
                  sort_order: insertedRow.sort_order,
                  created_at: "2026-12-01T00:00:02Z",
                },
              ]
            : [galleryRow(PHOTO_1, 1)],
        }
      }
      return { data: null, error: null }
    }

    const res = await uploadGalleryPhoto(
      CAMPAIGN,
      null,
      makeUploadForm(makePhotoFile(), "  Điểm trường\n\tBản Mây\u0000  ")
    )
    expect(res).toEqual({ ok: true, message: "Đã thêm ảnh vào thư viện." })

    const uploadCall = state.serviceCalls.find((c) => c.target === "storage:give-media" && op(c, "upload"))
    expect(uploadCall).toBeDefined()
    const [uploadedPath, uploadedBytes, uploadOpts] = op(uploadCall!, "upload")!
    expect(String(uploadedPath)).toMatch(new RegExp(`^campaigns/${CAMPAIGN}/[0-9a-f-]{36}\\.webp$`))
    expect(uploadedBytes).toBeInstanceOf(Uint8Array)
    expect(uploadOpts).toEqual({ contentType: "image/webp", cacheControl: "31536000", upsert: false })

    expect(insertedRow).toMatchObject({
      campaign_id: CAMPAIGN,
      kind: "image",
      storage_path: uploadedPath,
      alt: "Điểm trường Bản Mây",
      sort_order: 2,
    })
    expect(revalidatePath).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}`)
    expect(revalidatePath).toHaveBeenCalledWith("/chien-dich/xay-truong-ban-may")
  })

  it("rejects empty files, oversized files (>4 MB), spoofed MIME / SVG / GIF magic bytes, and corrupt images", async () => {
    expect(await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm())).toEqual({ ok: false, message: "Chọn một ảnh." })

    const empty = makePhotoFile(new Uint8Array(0))
    expect(await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(empty))).toEqual({
      ok: false,
      message: "Chọn một ảnh.",
    })

    const huge = makePhotoFile(new Uint8Array(MAX_COVER_BYTES + 1))
    expect(await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(huge))).toEqual({
      ok: false,
      message: "Ảnh tối đa 4 MB.",
    })

    // SVG pretending to be image/png
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    expect(
      await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(svgBytes, "x.png", "image/png")))
    ).toEqual({
      ok: false,
      message: "Chỉ nhận ảnh JPEG, PNG hoặc WebP.",
    })

    // GIF pretending to be image/webp
    const gifBytes = new TextEncoder().encode("GIF89a1234567890")
    expect(
      await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(gifBytes, "x.webp", "image/webp")))
    ).toEqual({
      ok: false,
      message: "Chỉ nhận ảnh JPEG, PNG hoặc WebP.",
    })

    // JPEG magic bytes followed by garbage (sharp fails to decode)
    const corruptJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03])
    expect(
      await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(corruptJpeg, "bad.jpg", "image/jpeg")))
    ).toEqual({
      ok: false,
      message: "Không đọc được ảnh này. Hãy thử ảnh khác.",
    })

    // Storage was never touched on any validation failure
    expect(state.serviceCalls.some((c) => c.target === "storage:give-media")).toBe(false)
  })

  it("rejects captions exceeding 200 characters before touching Storage", async () => {
    const tooLong = "a".repeat(MAX_GALLERY_CAPTION_LENGTH + 1)
    const res = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(), tooLong))
    expect(res).toEqual({ ok: false, message: "Chú thích ảnh tối đa 200 ký tự." })
    expect(state.serviceCalls).toEqual([])
  })

  it("allows uploading the 8th photo (separate from cover image) and rejects the 9th with a clear Vietnamese message", async () => {
    // 7 existing gallery photos + a cover image set on campaign -> 8th upload succeeds
    const sevenPhotos = makeGalleryRows(MAX_GALLERY_PHOTOS - 1)
    let insertedId: string | null = null
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "insert")) {
        const row = op(call, "insert")?.[0] as { id: string; sort_order: number }
        insertedId = row.id
        return { data: null, error: null }
      }
      if (call.target === "campaign_media" && op(call, "select")) {
        return {
          data: insertedId ? [...sevenPhotos, galleryRow(insertedId, MAX_GALLERY_PHOTOS)] : sevenPhotos,
        }
      }
      return { data: null, error: null }
    }
    const eighth = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(), "Ảnh thứ 8"))
    expect(eighth).toEqual({ ok: true, message: "Đã thêm ảnh vào thư viện." })

    // 8 existing gallery photos -> 9th upload rejected before touching Storage
    state.serviceCalls.length = 0
    const eightPhotos = makeGalleryRows(MAX_GALLERY_PHOTOS)
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "select")) return { data: eightPhotos }
      return { data: null, error: null }
    }
    const ninth = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile(), "Ảnh thứ 9"))
    expect(ninth).toEqual({
      ok: false,
      message: "Mỗi chiến dịch chỉ đăng tối đa 8 ảnh trong thư viện. Hãy xóa bớt ảnh trước khi tải thêm.",
    })
    expect(state.serviceCalls.some((c) => c.target === "storage:give-media")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "campaign_media" && op(c, "insert"))).toBe(false)
  })

  it("removes the uploaded Storage object when DB insert fails", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "select")) return { data: [] }
      if (call.target === "campaign_media" && op(call, "insert")) {
        return { error: { code: "23514", message: "constraint failed" } }
      }
      return { data: null, error: null }
    }

    const res = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile()))
    expect(res?.ok).toBe(false)

    const uploadCall = state.serviceCalls.find((c) => c.target === "storage:give-media" && op(c, "upload"))
    const removeCall = state.serviceCalls.find((c) => c.target === "storage:give-media" && op(c, "remove"))
    expect(uploadCall).toBeDefined()
    expect(removeCall).toBeDefined()
    expect(op(removeCall!, "remove")?.[0]).toEqual([op(uploadCall!, "upload")?.[0]])
  })

  it("rolls back both DB row and Storage object when a concurrent upload pushes count past 8", async () => {
    const sevenPhotos = makeGalleryRows(MAX_GALLERY_PHOTOS - 1)
    let insertedId: string | null = null
    let selectCount = 0
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "insert")) {
        insertedId = (op(call, "insert")?.[0] as { id: string }).id
        return { data: null, error: null }
      }
      if (call.target === "campaign_media" && op(call, "select")) {
        selectCount++
        if (selectCount === 1) return { data: sevenPhotos }
        // Another upload landed first at sort_order 8, pushing ours to index 8 (9th)
        return {
          data: [
            ...sevenPhotos,
            galleryRow("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", 8, "2026-12-01T00:00:08Z"),
            galleryRow(insertedId!, 8, "2026-12-01T00:00:09Z"),
          ],
        }
      }
      return { data: null, error: null }
    }

    const res = await uploadGalleryPhoto(CAMPAIGN, null, makeUploadForm(makePhotoFile()))
    expect(res).toEqual({
      ok: false,
      message: "Mỗi chiến dịch chỉ đăng tối đa 8 ảnh trong thư viện. Hãy xóa bớt ảnh trước khi tải thêm.",
    })
    expect(state.serviceCalls.some((c) => c.target === "campaign_media" && op(c, "delete"))).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "storage:give-media" && op(c, "remove"))).toBe(true)
  })
})

describe("updateGalleryPhotoCaption (DOS/Give#356)", () => {
  it("updates and removes captions with sanitization, and refuses cover_media_id or >200 chars", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "update")) return { data: [{ id: PHOTO_1 }] }
      return { data: null, error: null }
    }

    const updateForm = new FormData()
    updateForm.set("caption", "  Mái trường\tmới \n 2026 ")
    expect(await updateGalleryPhotoCaption(CAMPAIGN, PHOTO_1, null, updateForm)).toEqual({
      ok: true,
      message: "Đã lưu chú thích ảnh.",
    })
    const updateCall = state.serviceCalls.find((c) => c.target === "campaign_media" && op(c, "update"))
    expect(op(updateCall!, "update")?.[0]).toEqual({ alt: "Mái trường mới 2026" })
    expect(updateCall!.ops).toContainEqual(["gt", "sort_order", 0])

    // Blank clears caption
    state.serviceCalls.length = 0
    const clearForm = new FormData()
    clearForm.set("caption", "   ")
    expect(await updateGalleryPhotoCaption(CAMPAIGN, PHOTO_1, null, clearForm)).toEqual({
      ok: true,
      message: "Đã xóa chú thích ảnh.",
    })
    const clearCall = state.serviceCalls.find((c) => c.target === "campaign_media" && op(c, "update"))
    expect(op(clearCall!, "update")?.[0]).toEqual({ alt: null })

    // > 200 chars refused
    const longForm = new FormData()
    longForm.set("caption", "x".repeat(MAX_GALLERY_CAPTION_LENGTH + 1))
    expect(await updateGalleryPhotoCaption(CAMPAIGN, PHOTO_1, null, longForm)).toEqual({
      ok: false,
      message: "Chú thích ảnh tối đa 200 ký tự.",
    })

    // Refuses editing cover image via gallery endpoint
    expect(await updateGalleryPhotoCaption(CAMPAIGN, COVER_ID, null, updateForm)).toEqual({
      ok: false,
      message: "Không tìm thấy ảnh này trong thư viện. Hãy tải lại trang.",
    })
  })
})

describe("moveGalleryPhoto (DOS/Give#356)", () => {
  it("reorders gallery photos up/down and normalizes sort_order to 1..N", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "select") && !op(call, "update")) {
        return { data: [galleryRow(PHOTO_1, 1), galleryRow(PHOTO_2, 2), galleryRow(PHOTO_3, 5)] }
      }
      if (call.target === "campaign_media" && op(call, "update")) {
        return { data: [{ id: PHOTO_2 }] }
      }
      return { data: null, error: null }
    }

    const res = await moveGalleryPhoto(CAMPAIGN, PHOTO_2, "up")
    expect(res).toEqual({ ok: true, message: "Đã đổi thứ tự ảnh." })

    const updates = state.serviceCalls.filter((c) => c.target === "campaign_media" && op(c, "update"))
    // New order: PHOTO_2 (1), PHOTO_1 (2), PHOTO_3 (3) — all three changed from [1, 2, 5]
    expect(
      updates.map((c) => ({
        id: c.ops.find(([name, col]) => name === "eq" && col === "id")?.[2],
        sort_order: (op(c, "update")?.[0] as { sort_order: number }).sort_order,
      }))
    ).toEqual([
      { id: PHOTO_2, sort_order: 1 },
      { id: PHOTO_1, sort_order: 2 },
      { id: PHOTO_3, sort_order: 3 },
    ])
  })

  it("refuses boundary moves and cover_media_id", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "select")) {
        return { data: [galleryRow(PHOTO_1, 1), galleryRow(PHOTO_2, 2)] }
      }
      return { data: null, error: null }
    }

    expect(await moveGalleryPhoto(CAMPAIGN, PHOTO_1, "up")).toEqual({
      ok: false,
      message: "Không thể đổi thứ tự ảnh này.",
    })
    expect(await moveGalleryPhoto(CAMPAIGN, PHOTO_2, "down")).toEqual({
      ok: false,
      message: "Không thể đổi thứ tự ảnh này.",
    })
    expect(await moveGalleryPhoto(CAMPAIGN, COVER_ID, "down")).toEqual({
      ok: false,
      message: "Không tìm thấy ảnh này trong thư viện. Hãy tải lại trang.",
    })
  })
})

describe("deleteGalleryPhoto (DOS/Give#356)", () => {
  it("deletes the gallery row and removes its Storage object", async () => {
    const storagePath = `campaigns/${CAMPAIGN}/${PHOTO_1}.webp`
    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "delete")) {
        return { data: [{ id: PHOTO_1, storage_path: storagePath }] }
      }
      return { data: null, error: null }
    }

    const res = await deleteGalleryPhoto(CAMPAIGN, PHOTO_1)
    expect(res).toEqual({ ok: true, message: "Đã xóa ảnh khỏi thư viện." })

    const deleteCall = state.serviceCalls.find((c) => c.target === "campaign_media" && op(c, "delete"))
    expect(deleteCall).toBeDefined()
    expect(deleteCall!.ops).toContainEqual(["eq", "id", PHOTO_1])
    expect(deleteCall!.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    expect(deleteCall!.ops).toContainEqual(["eq", "kind", "image"])
    expect(deleteCall!.ops).toContainEqual(["gt", "sort_order", 0])

    const removeCall = state.serviceCalls.find((c) => c.target === "storage:give-media" && op(c, "remove"))
    expect(removeCall).toBeDefined()
    expect(op(removeCall!, "remove")?.[0]).toEqual([storagePath])
    expect(revalidatePath).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}`)
    expect(revalidatePath).toHaveBeenCalledWith("/chien-dich/xay-truong-ban-may")
  })

  it("refuses deleting cover_media_id or a missing gallery photo without touching Storage", async () => {
    expect(await deleteGalleryPhoto(CAMPAIGN, COVER_ID)).toEqual({
      ok: false,
      message: "Không tìm thấy ảnh này trong thư viện. Hãy tải lại trang.",
    })

    state.serviceHandler = (call) => {
      if (call.target === "campaign_media" && op(call, "delete")) return { data: [] }
      return { data: null, error: null }
    }
    expect(await deleteGalleryPhoto(CAMPAIGN, PHOTO_1)).toEqual({
      ok: false,
      message: "Không tìm thấy ảnh này trong thư viện. Hãy tải lại trang.",
    })
    expect(state.serviceCalls.some((c) => c.target === "storage:give-media")).toBe(false)
  })
})
