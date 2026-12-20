"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"

import { getSession, type Session } from "@/lib/auth/session"
import { MAX_GALLERY_PHOTOS, moveGalleryOrder, sanitizeGalleryCaption, sortGalleryPhotos } from "@/lib/campaign-gallery"
import { getMyCampaignRole } from "@/lib/campaign-members"
import { isEditableStatus, type CampaignStatus, type CampaignType } from "@/lib/campaigns"
import { dbErrorMessage, done, fail, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { detectImageType, MAX_COVER_BYTES, mediaPath, parseMediaPath, reencodeCover } from "@/lib/media"
import { dbAs, dbService, MEDIA_BUCKET } from "@/lib/supabase"

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const NOT_FOUND = "Không tìm thấy chiến dịch của bạn."
const NOT_EDITABLE = "Chỉ sửa được thư viện ảnh khi chiến dịch đang là bản nháp hoặc cần chỉnh sửa."
const GALLERY_LIMIT_REACHED = `Mỗi chiến dịch chỉ đăng tối đa ${MAX_GALLERY_PHOTOS} ảnh trong thư viện. Hãy xóa bớt ảnh trước khi tải thêm.`
const GALLERY_PHOTO_NOT_FOUND = "Không tìm thấy ảnh này trong thư viện. Hãy tải lại trang."
const GALLERY_REORDER_INVALID = "Không thể đổi thứ tự ảnh này."

interface EditableGalleryCampaign {
  id: string
  slug: string
  type: CampaignType
  status: CampaignStatus
  organizer_id: string
  cover_media_id: string | null
}

interface GalleryOrderRow {
  id: string
  sort_order: number
  created_at: string
}

async function editableGalleryCampaign(
  session: Session,
  campaignId: string
): Promise<{ campaign: EditableGalleryCampaign; error: null } | { campaign: null; error: string }> {
  if (!isUuid(campaignId)) return { campaign: null, error: NOT_FOUND }
  const db = dbAs(session.accessToken)
  const { data, error } = await db
    .rpc("managed_campaigns", { p_campaign_id: campaignId })
    .select("id, slug, type, status, organizer_id, cover_media_id")
    .maybeSingle()
  if (error) return { campaign: null, error: dbErrorMessage(error) }
  const campaign = data as EditableGalleryCampaign | null
  if (!campaign) return { campaign: null, error: NOT_FOUND }
  if (campaign.organizer_id === session.user.id) return { campaign, error: null }
  try {
    const role = await getMyCampaignRole(db, campaign.id)
    if (role === "editor") return { campaign, error: null }
  } catch (roleError) {
    return { campaign: null, error: dbErrorMessage(roleError as DbErrorLike) }
  }
  return { campaign: null, error: NOT_FOUND }
}

function refreshGallery(campaign: Pick<EditableGalleryCampaign, "id" | "slug">) {
  revalidatePath(`/quan-ly/chien-dich/${campaign.id}`)
  revalidatePath("/quan-ly/chien-dich")
  revalidatePath(`/chien-dich/${campaign.slug}`)
}

async function loadServiceGalleryRows(
  service: ReturnType<typeof dbService>,
  campaignId: string,
  coverMediaId: string | null
): Promise<{ rows: GalleryOrderRow[]; error: null } | { rows: null; error: string }> {
  const { data, error } = await service
    .from("campaign_media")
    .select("id, sort_order, created_at")
    .eq("campaign_id", campaignId)
    .eq("kind", "image")
    .gt("sort_order", 0)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
  if (error) return { rows: null, error: dbErrorMessage(error) }
  const raw = ((data ?? []) as GalleryOrderRow[]).filter(
    (row) => typeof row.id === "string" && row.id !== coverMediaId && typeof row.sort_order === "number"
  )
  return { rows: sortGalleryPhotos(raw), error: null }
}

/**
 * Uploads one photo into a campaign's multi-photo gallery (max 8 photos,
 * separate from cover image; DOS/Give#356). Re-encodes to EXIF-stripped WebP,
 * stores under campaigns/<campaignId>/<mediaId>.webp in give-media, and rolls
 * back both DB row and storage object on failure or concurrent cap overshoot.
 */
export async function uploadGalleryPhoto(
  campaignId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const { campaign, error: loadError } = await editableGalleryCampaign(session, campaignId)
  if (!campaign) return fail(loadError)
  if (!isEditableStatus(campaign.status)) return fail(NOT_EDITABLE)

  const file = form.get("photo")
  if (!(file instanceof File) || file.size === 0) return fail("Chọn một ảnh.")
  if (file.size > MAX_COVER_BYTES) return fail("Ảnh tối đa 4 MB.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!detectImageType(bytes)) return fail("Chỉ nhận ảnh JPEG, PNG hoặc WebP.")

  const captionCheck = sanitizeGalleryCaption(String(form.get("caption") ?? form.get("alt") ?? ""))
  if (captionCheck.error) return fail(captionCheck.error)
  const caption = captionCheck.value

  const service = dbService()
  const existing = await loadServiceGalleryRows(service, campaign.id, campaign.cover_media_id)
  if (!existing.rows) return fail(existing.error)
  if (existing.rows.length >= MAX_GALLERY_PHOTOS) return fail(GALLERY_LIMIT_REACHED)

  let encoded: Uint8Array
  try {
    encoded = await reencodeCover(bytes)
  } catch {
    return fail("Không đọc được ảnh này. Hãy thử ảnh khác.")
  }

  const maxSortOrder = existing.rows.reduce((max, row) => Math.max(max, row.sort_order), 0)
  const nextSortOrder = Math.max(1, maxSortOrder + 1)
  const mediaId = randomUUID()
  const path = mediaPath(campaign.id, mediaId, "webp")
  const storage = service.storage.from(MEDIA_BUCKET)

  const uploaded = await storage.upload(path, encoded, {
    contentType: "image/webp",
    cacheControl: "31536000",
    upsert: false,
  })
  if (uploaded.error) return fail("Không tải được ảnh lên. Hãy thử lại.")

  const rollbackStorage = async () => {
    try {
      await storage.remove([path])
    } catch {
      // Best-effort rollback cleanup.
    }
  }

  const inserted = await service.from("campaign_media").insert({
    id: mediaId,
    campaign_id: campaign.id,
    kind: "image",
    storage_path: path,
    alt: caption,
    sort_order: nextSortOrder,
  })
  if (inserted.error) {
    await rollbackStorage()
    return fail(dbErrorMessage(inserted.error))
  }

  const rollbackRowAndStorage = async () => {
    try {
      await service
        .from("campaign_media")
        .delete()
        .eq("id", mediaId)
        .eq("campaign_id", campaign.id)
        .eq("kind", "image")
        .gt("sort_order", 0)
    } catch {
      // Best-effort rollback cleanup.
    }
    await rollbackStorage()
  }

  // Re-verify campaign editability and total gallery count after insert so
  // concurrent uploads or a concurrent submit cannot leave >8 photos or edit
  // a submitted campaign.
  const reloaded = await editableGalleryCampaign(session, campaign.id)
  if (!reloaded.campaign || !isEditableStatus(reloaded.campaign.status)) {
    await rollbackRowAndStorage()
    return fail(reloaded.campaign ? NOT_EDITABLE : reloaded.error)
  }

  const afterInsert = await loadServiceGalleryRows(service, campaign.id, reloaded.campaign.cover_media_id)
  if (!afterInsert.rows) {
    await rollbackRowAndStorage()
    return fail(afterInsert.error)
  }
  if (afterInsert.rows.length > MAX_GALLERY_PHOTOS) {
    const position = afterInsert.rows.findIndex((row) => row.id === mediaId)
    if (position === -1 || position >= MAX_GALLERY_PHOTOS) {
      await rollbackRowAndStorage()
      return fail(GALLERY_LIMIT_REACHED)
    }
  }

  refreshGallery(reloaded.campaign)
  return done("Đã thêm ảnh vào thư viện.")
}

/** Updates or removes (blank) the caption of an existing gallery photo (DOS/Give#356). */
export async function updateGalleryPhotoCaption(
  campaignId: string,
  mediaId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId) || !isUuid(mediaId)) return fail(NOT_FOUND)
  const { campaign, error: loadError } = await editableGalleryCampaign(session, campaignId)
  if (!campaign) return fail(loadError)
  if (!isEditableStatus(campaign.status)) return fail(NOT_EDITABLE)
  if (campaign.cover_media_id === mediaId) return fail(GALLERY_PHOTO_NOT_FOUND)

  const captionCheck = sanitizeGalleryCaption(String(form.get("caption") ?? form.get("alt") ?? ""))
  if (captionCheck.error) return fail(captionCheck.error)
  const caption = captionCheck.value

  const { data, error } = await dbService()
    .from("campaign_media")
    .update({ alt: caption })
    .eq("id", mediaId)
    .eq("campaign_id", campaign.id)
    .eq("kind", "image")
    .gt("sort_order", 0)
    .select("id")
  if (error) return fail(dbErrorMessage(error))
  if (!data?.length) return fail(GALLERY_PHOTO_NOT_FOUND)

  refreshGallery(campaign)
  return done(caption ? "Đã lưu chú thích ảnh." : "Đã xóa chú thích ảnh.")
}

/** Moves a gallery photo one position up or down and normalizes sort_order to 1..N (DOS/Give#356). */
export async function moveGalleryPhoto(
  campaignId: string,
  mediaId: string,
  direction: "up" | "down",
  _state: ActionResult = null,
  _form?: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId) || !isUuid(mediaId)) return fail(NOT_FOUND)
  if (direction !== "up" && direction !== "down") return fail(GALLERY_REORDER_INVALID)

  const { campaign, error: loadError } = await editableGalleryCampaign(session, campaignId)
  if (!campaign) return fail(loadError)
  if (!isEditableStatus(campaign.status)) return fail(NOT_EDITABLE)
  if (campaign.cover_media_id === mediaId) return fail(GALLERY_PHOTO_NOT_FOUND)

  const service = dbService()
  const loaded = await loadServiceGalleryRows(service, campaign.id, campaign.cover_media_id)
  if (!loaded.rows) return fail(loaded.error)

  const currentOrder = loaded.rows.map((row) => row.id)
  const nextOrder = moveGalleryOrder(currentOrder, mediaId, direction)
  if (!nextOrder) return fail(GALLERY_REORDER_INVALID)

  const currentSortById = new Map(loaded.rows.map((row) => [row.id, row.sort_order]))
  let updatedAny = false
  for (let index = 0; index < nextOrder.length; index++) {
    const id = nextOrder[index]!
    const targetSortOrder = index + 1
    if (currentSortById.get(id) === targetSortOrder) continue
    const updated = await service
      .from("campaign_media")
      .update({ sort_order: targetSortOrder })
      .eq("id", id)
      .eq("campaign_id", campaign.id)
      .eq("kind", "image")
      .gt("sort_order", 0)
      .select("id")
    if (updated.error) {
      if (updatedAny) refreshGallery(campaign)
      return fail(dbErrorMessage(updated.error))
    }
    updatedAny = true
  }

  refreshGallery(campaign)
  return done("Đã đổi thứ tự ảnh.")
}

/** Deletes a gallery photo from campaign_media and removes its Storage object (DOS/Give#356). */
export async function deleteGalleryPhoto(
  campaignId: string,
  mediaId: string,
  _state: ActionResult = null,
  _form?: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId) || !isUuid(mediaId)) return fail(NOT_FOUND)
  const { campaign, error: loadError } = await editableGalleryCampaign(session, campaignId)
  if (!campaign) return fail(loadError)
  if (!isEditableStatus(campaign.status)) return fail(NOT_EDITABLE)
  if (campaign.cover_media_id === mediaId) return fail(GALLERY_PHOTO_NOT_FOUND)

  const service = dbService()
  const deleted = await service
    .from("campaign_media")
    .delete()
    .eq("id", mediaId)
    .eq("campaign_id", campaign.id)
    .eq("kind", "image")
    .gt("sort_order", 0)
    .select("id, storage_path")
  if (deleted.error) return fail(dbErrorMessage(deleted.error))
  const deletedRows = (deleted.data ?? []) as { id: string; storage_path: string | null }[]
  if (deletedRows.length === 0) return fail(GALLERY_PHOTO_NOT_FOUND)

  const pathsToRemove = deletedRows
    .map((row) => row.storage_path)
    .filter((storagePath): storagePath is string => {
      if (!storagePath) return false
      const segments = storagePath.split("/")
      return parseMediaPath(segments) !== null && segments[1] === campaign.id
    })

  if (pathsToRemove.length > 0) {
    try {
      const removed = await service.storage.from(MEDIA_BUCKET).remove(pathsToRemove)
      if (removed.error) {
        console.error("deleteGalleryPhoto storage cleanup failed", removed.error)
      }
    } catch (error) {
      console.error("deleteGalleryPhoto storage cleanup failed", error)
    }
  }

  refreshGallery(campaign)
  return done("Đã xóa ảnh khỏi thư viện.")
}
