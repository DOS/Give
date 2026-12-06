import type { Db } from "@/lib/campaigns"
import { parseMediaPath } from "@/lib/media"

/** Maximum number of gallery photos per campaign (separate from cover image; DOS/Give#356). */
export const MAX_GALLERY_PHOTOS = 8

/** Maximum caption length matching give.campaign_media.alt CHECK (char_length(alt) <= 200). */
export const MAX_GALLERY_CAPTION_LENGTH = 200

export const GALLERY_CAPTION_TOO_LONG = `Chú thích ảnh tối đa ${MAX_GALLERY_CAPTION_LENGTH} ký tự.`

export interface CampaignGalleryPhoto {
  id: string
  storage_path: string
  alt: string | null
  sort_order: number
  created_at: string
}

interface RawGalleryMediaRow {
  id?: unknown
  storage_path?: unknown
  alt?: unknown
  sort_order?: unknown
  created_at?: unknown
}

/**
 * Normalizes a gallery photo caption: strips ASCII control characters, collapses
 * newlines/tabs/extra whitespace to single spaces, trims, and enforces the
 * 200-character database limit. Blank input clears the caption (`value: null`).
 */
export function sanitizeGalleryCaption(raw: string): { value: string | null; error: string | null } {
  const cleaned = raw
    .replace(/[\r\n\t]+/g, " ")
    // Strip remaining ASCII control chars (0x00-0x1F, 0x7F) to keep captions single-line plain text.
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/ {2,}/g, " ")
    .trim()
  if (cleaned === "") return { value: null, error: null }
  if (cleaned.length > MAX_GALLERY_CAPTION_LENGTH) {
    return { value: null, error: GALLERY_CAPTION_TOO_LONG }
  }
  return { value: cleaned, error: null }
}

/** Deterministic gallery ordering: sort_order ASC, created_at ASC, id ASC. */
export function sortGalleryPhotos<T extends Pick<CampaignGalleryPhoto, "id" | "sort_order" | "created_at">>(
  photos: readonly T[]
): T[] {
  return [...photos].sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/**
 * Filters raw `campaign_media` rows down to valid, first-party gallery photos:
 * - excludes the campaign's cover image (`coverMediaId`),
 * - requires `sort_order >= 1` (excludes orphaned `sort_order = 0` cover rows),
 * - requires a valid first-party `campaigns/<uuid>/<uuid>.<ext>` storage path
 *   matching `campaignId` when provided.
 */
export function filterValidGalleryPhotos(
  rows: readonly RawGalleryMediaRow[],
  coverMediaId: string | null,
  campaignId?: string
): CampaignGalleryPhoto[] {
  const valid: CampaignGalleryPhoto[] = []
  for (const row of rows) {
    if (typeof row.id !== "string" || row.id === "") continue
    if (coverMediaId !== null && row.id === coverMediaId) continue
    if (typeof row.sort_order !== "number" || !Number.isInteger(row.sort_order) || row.sort_order < 1) continue
    if (typeof row.storage_path !== "string") continue
    const segments = row.storage_path.split("/")
    const parsed = parseMediaPath(segments)
    if (!parsed) continue
    if (campaignId && segments[1] !== campaignId) continue
    valid.push({
      id: row.id,
      storage_path: parsed.path,
      alt: typeof row.alt === "string" && row.alt.trim() !== "" ? row.alt.trim() : null,
      sort_order: row.sort_order,
      created_at: typeof row.created_at === "string" ? row.created_at : "",
    })
  }
  return sortGalleryPhotos(valid)
}

/**
 * Moves a gallery photo ID one step up or down in an ordered ID list.
 * Returns null if the photo is missing or already at the boundary.
 */
export function moveGalleryOrder(ids: readonly string[], targetId: string, direction: "up" | "down"): string[] | null {
  const index = ids.indexOf(targetId)
  if (index === -1) return null
  const nextIndex = direction === "up" ? index - 1 : index + 1
  if (nextIndex < 0 || nextIndex >= ids.length) return null
  const reordered = [...ids]
  const [moved] = reordered.splice(index, 1)
  reordered.splice(nextIndex, 0, moved!)
  return reordered
}

/**
 * Loads the ordered gallery photos of a campaign under the caller's RLS client.
 * Never returns the cover image or orphaned `sort_order = 0` cover rows.
 */
export async function listCampaignGallery(
  db: Db,
  campaignId: string,
  coverMediaId: string | null
): Promise<CampaignGalleryPhoto[]> {
  const { data, error } = await db
    .from("campaign_media")
    .select("id, storage_path, alt, sort_order, created_at")
    .eq("campaign_id", campaignId)
    .eq("kind", "image")
    .gt("sort_order", 0)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(MAX_GALLERY_PHOTOS + 4)
  if (error) throw error
  return filterValidGalleryPhotos((data ?? []) as RawGalleryMediaRow[], coverMediaId, campaignId).slice(
    0,
    MAX_GALLERY_PHOTOS
  )
}
