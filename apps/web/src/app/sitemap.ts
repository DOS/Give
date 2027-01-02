import type { MetadataRoute } from "next"

import { siteOrigin } from "@/lib/auth/origin"
import {
  isPublicCampaignVisible,
  isPublicStatus,
  listCampaignOrganizers,
  listCategories,
  PUBLIC_STATUSES,
  type CampaignStatus,
  type Db,
} from "@/lib/campaigns"
import { isValidCategorySlug } from "@/lib/category-hubs"
import { demoCampaignHref, SAMPLE_CAMPAIGN_CARDS } from "@/lib/demo-campaign-cards"
import { isNavigableOrganizerHandle } from "@/lib/organizer-handle"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

/** PostgREST returns at most this many rows per request on Supabase. */
const SITEMAP_PAGE_SIZE = 1000
const SITEMAP_CAMPAIGN_LIMIT = 5000

interface SitemapCampaignRow {
  id: string
  slug: string
  status: CampaignStatus
  prelaunch_public: boolean | null
  starts_at: string | null
  created_at: string
  updated_at: string
}

function parseValidDate(value: string | null | undefined): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

async function listSitemapCampaigns(db: Db): Promise<SitemapCampaignRow[]> {
  const rows: SitemapCampaignRow[] = []
  for (let from = 0; from < SITEMAP_CAMPAIGN_LIMIT; from += SITEMAP_PAGE_SIZE) {
    const to = Math.min(from + SITEMAP_PAGE_SIZE, SITEMAP_CAMPAIGN_LIMIT) - 1
    const { data, error } = await db
      .from("campaigns")
      .select("id, slug, status, prelaunch_public, starts_at, created_at, updated_at")
      .in("status", [...PUBLIC_STATUSES, "approved"])
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to)

    if (error) throw error
    const page = (data ?? []) as SitemapCampaignRow[]
    rows.push(...page)
    if (page.length < SITEMAP_PAGE_SIZE) break
  }
  return rows
}

/**
 * Dynamic sitemap.xml for public Give categories, campaigns, updates, statements,
 * campaign dossiers, and organizer profiles/reports.
 *
 * Security invariants:
 * - Anonymous `dbAs()` only (never `dbService()`).
 * - Active categories only via `listCategories(db)` validated with `isValidCategorySlug`.
 * - Filters publicly visible campaigns via RLS (`campaigns_read`) and double-checks
 *   in TypeScript with `isPublicCampaignVisible`.
 * - Emits `/cap-nhat` for all publicly visible sitemap campaigns, and `/sao-ke` + `/bao-cao`
 *   strictly for `isPublicStatus` (never pre-launch teasers).
 * - Derives unique organizer handles only through chunked `public_campaign_organizers`
 *   RPC calls (never reading `give.organizers` directly) and `isNavigableOrganizerHandle`,
 *   emitting `/u/<handle>/report` strictly for verified organizer handles.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin()
  if (!origin) return []

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${origin}/`,
      changeFrequency: "hourly",
      priority: 1,
    },
    {
      url: `${origin}/chien-dich`,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${origin}/danh-muc`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${origin}/to-chuc`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${origin}/minh-bach`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${origin}/doanh-nghiep`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/don-vi-to-chuc`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/nha-sang-tao`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/trai-nghiem`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    ...SAMPLE_CAMPAIGN_CARDS.map((card) => ({
      url: `${origin}${demoCampaignHref(card.overview.slug)}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    {
      url: `${origin}/kiem-tra-sao-ke`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/nghi-dinh-93`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/huong-dan`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    ...PUBLIC_GUIDES.map((guide) => ({
      url: `${origin}${publicGuideHref(guide.id)}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    {
      url: `${origin}/kiem-tra`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/du-toan`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/du-toan-goi-von`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/de-xuat-csr`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/tro-ly`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/tao-poster-qr`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/gioi-thieu`,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${origin}/lien-he`,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${origin}/dieu-khoan`,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: `${origin}/bao-mat`,
      changeFrequency: "yearly",
      priority: 0.4,
    },
  ]

  try {
    const db = dbAs()
    const [categories, rows] = await Promise.all([
      listCategories(db).catch((error) => {
        console.warn("sitemap: failed to load active categories; omitting category hub entries", error)
        return []
      }),
      listSitemapCampaigns(db),
    ])

    const seenCategorySlugs = new Set<string>()
    const categoryEntries: MetadataRoute.Sitemap = []
    for (const category of categories) {
      if (!isValidCategorySlug(category.slug) || seenCategorySlugs.has(category.slug)) continue
      seenCategorySlugs.add(category.slug)
      categoryEntries.push({
        url: `${origin}/danh-muc/${encodeURIComponent(category.slug)}`,
        changeFrequency: "daily",
        priority: 0.7,
      })
    }

    const now = new Date()
    const seenSlugs = new Set<string>()
    const visibleCampaigns: SitemapCampaignRow[] = []
    for (const row of rows) {
      if (
        typeof row.id !== "string" ||
        !row.id ||
        typeof row.slug !== "string" ||
        row.slug.length === 0 ||
        row.slug.length > 80 ||
        !SLUG_PATTERN.test(row.slug)
      ) {
        continue
      }
      if (!isPublicCampaignVisible(row, now)) continue
      if (seenSlugs.has(row.slug)) continue
      seenSlugs.add(row.slug)
      visibleCampaigns.push(row)
    }

    if (visibleCampaigns.length === 0) return [...staticEntries, ...categoryEntries]

    const organizers = await listCampaignOrganizers(
      db,
      visibleCampaigns.map((c) => c.id)
    )

    const campaignEntries: MetadataRoute.Sitemap = []
    const updateEntries: MetadataRoute.Sitemap = []
    const statementEntries: MetadataRoute.Sitemap = []
    const reportEntries: MetadataRoute.Sitemap = []
    const organizerInfo = new Map<string, { lastModified: Date | undefined; verified: boolean }>()

    for (const campaign of visibleCampaigns) {
      const lastModified = parseValidDate(campaign.updated_at) ?? parseValidDate(campaign.created_at)
      const encodedSlug = encodeURIComponent(campaign.slug)

      campaignEntries.push({
        url: `${origin}/chien-dich/${encodedSlug}`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: campaign.status === "live" ? "hourly" : "daily",
        priority: campaign.status === "live" ? 0.8 : 0.6,
      })

      updateEntries.push({
        url: `${origin}/chien-dich/${encodedSlug}/cap-nhat`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: campaign.status === "live" ? "daily" : "weekly",
        priority: 0.6,
      })

      if (isPublicStatus(campaign.status)) {
        statementEntries.push({
          url: `${origin}/chien-dich/${encodedSlug}/sao-ke`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: campaign.status === "live" ? "hourly" : "weekly",
          priority: 0.5,
        })
        reportEntries.push({
          url: `${origin}/chien-dich/${encodedSlug}/bao-cao`,
          ...(lastModified ? { lastModified } : {}),
          changeFrequency: campaign.status === "live" ? "daily" : "weekly",
          priority: 0.5,
        })
      }

      const organizer = organizers.get(campaign.id)
      if (organizer && isNavigableOrganizerHandle(organizer.handle)) {
        const existing = organizerInfo.get(organizer.handle)
        const isVerified = organizer.verification_status === "verified"
        if (!existing) {
          organizerInfo.set(organizer.handle, { lastModified, verified: isVerified })
        } else {
          const nextLastModified =
            lastModified && (!existing.lastModified || lastModified.getTime() > existing.lastModified.getTime())
              ? lastModified
              : existing.lastModified
          organizerInfo.set(organizer.handle, {
            lastModified: nextLastModified,
            verified: existing.verified || isVerified,
          })
        }
      }
    }

    const organizerEntries: MetadataRoute.Sitemap = []
    const organizerReportEntries: MetadataRoute.Sitemap = []
    for (const [handle, info] of organizerInfo) {
      const encodedHandle = encodeURIComponent(handle)
      organizerEntries.push({
        url: `${origin}/u/${encodedHandle}`,
        ...(info.lastModified ? { lastModified: info.lastModified } : {}),
        changeFrequency: "weekly",
        priority: 0.7,
      })
      if (info.verified) {
        organizerReportEntries.push({
          url: `${origin}/u/${encodedHandle}/report`,
          ...(info.lastModified ? { lastModified: info.lastModified } : {}),
          changeFrequency: "weekly",
          priority: 0.6,
        })
      }
    }

    return [
      ...staticEntries,
      ...categoryEntries,
      ...campaignEntries,
      ...updateEntries,
      ...statementEntries,
      ...reportEntries,
      ...organizerEntries,
      ...organizerReportEntries,
    ]
  } catch (error) {
    console.warn("sitemap: failed to load public campaigns; returning static entries only", error)
    return staticEntries
  }
}
