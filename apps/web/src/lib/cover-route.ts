import type { Db } from "@/lib/campaigns"
import { parseMediaPath } from "@/lib/media"

export const PUBLIC_COVER_CACHE = "public, max-age=300, s-maxage=300"
export const PRIVATE_COVER_CACHE = "private, no-store"

function status(code: number): Response {
  return new Response(null, { status: code, headers: { "Cache-Control": "no-store" } })
}

interface MediaCampaignRef {
  cover_media_id: string | null
}

interface ServableMediaRow {
  id: string
  sort_order?: number | null
  campaign?: MediaCampaignRef | MediaCampaignRef[] | null
}

function isServableCampaignImage(row: ServableMediaRow): boolean {
  const campaigns = Array.isArray(row.campaign) ? row.campaign : row.campaign ? [row.campaign] : []
  if (campaigns.length === 0) return false
  // Active cover image (cover_media_id references this row).
  if (campaigns.some((c) => c?.cover_media_id === row.id)) return true
  // Active gallery photo (sort_order >= 1, distinct from orphaned sort_order=0 draft covers; DOS/Give#356).
  return typeof row.sort_order === "number" && Number.isInteger(row.sort_order) && row.sort_order >= 1
}

/**
 * Serves a campaign image (active cover or active gallery photo) from the
 * private give-media bucket. `viewer` runs under RLS, which shows a
 * campaign_media row and its referencing campaign only for a public campaign,
 * its organizer, accepted co-organizer editors, and staff. Only when the viewer
 * sees the row as either the campaign's active `cover_media_id` or a gallery
 * photo (`sort_order >= 1`) does the service role fetch the object. Superseded
 * or orphaned draft covers (`sort_order = 0`, not `cover_media_id`) and
 * anything hidden by RLS return a plain 404.
 */
export async function coverResponse(
  segments: readonly string[],
  viewer: Db | null,
  service: Db | (() => Db),
  bucket: string,
  cacheControl: string
): Promise<Response> {
  const media = parseMediaPath(segments)
  if (!media || !viewer) return status(404)
  const campaignId = segments[1]!

  const { data, error } = await viewer
    .from("campaign_media")
    .select("id, sort_order, campaign:campaigns!campaign_id!inner(cover_media_id)")
    .eq("campaign_id", campaignId)
    .eq("storage_path", media.path)
    .eq("kind", "image")
    .limit(1)
  // A rejected or expired token (PGRST30x) is treated like no access.
  if (error) return status(error.code?.startsWith("PGRST30") ? 404 : 502)
  const rows = (data ?? []) as unknown as ServableMediaRow[]
  if (!rows.some(isServableCampaignImage)) return status(404)

  const svc = typeof service === "function" ? service() : service
  const file = await svc.storage.from(bucket).download(media.path)
  if (file.error || !file.data) return status(404)
  const headers: Record<string, string> = {
    "Content-Type": media.mime,
    "Cache-Control": cacheControl,
    "Content-Security-Policy": "default-src 'none'",
    "X-Content-Type-Options": "nosniff",
  }
  if (cacheControl === PRIVATE_COVER_CACHE) {
    headers["X-Robots-Tag"] = "noindex, noimageindex"
  }
  return new Response(file.data, { headers })
}
