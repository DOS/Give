import { permanentRedirect, redirect } from "next/navigation"

import { DEMO_CAMPAIGN, demoCampaignHref, resolveDemoCampaignSlug } from "@/lib/demo-campaign"

/**
 * Clean redirector for `/trai-nghiem` (DOS/Give#984):
 * - Legacy `?du-an=<valid-slug-or-alias>` links receive a 308 `permanentRedirect`
 *   to `/trai-nghiem/<canonical-slug>` so search engines & bookmarks consolidate cleanly.
 * - Bare `/trai-nghiem` or unknown `?du-an=` redirects to the flagship demo campaign
 *   `/trai-nghiem/nuoc-sach-ban-may`.
 */
export default async function DemoIndexRedirectPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolved = searchParams ? await searchParams : {}
  const rawSlug = Array.isArray(resolved["du-an"]) ? resolved["du-an"][0] : resolved["du-an"]
  const canonicalSlug = resolveDemoCampaignSlug(rawSlug)

  if (canonicalSlug) {
    permanentRedirect(demoCampaignHref(canonicalSlug))
  }

  redirect(demoCampaignHref(DEMO_CAMPAIGN.overview.slug))
}
