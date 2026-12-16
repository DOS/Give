import type { OrganizerKind } from "./campaigns"
import { GIVE_CONTACT_EMAIL } from "./contact"
import { isNavigableOrganizerHandle, safeAvatarUrl } from "./organizer-handle"

/**
 * Serializes a JSON-LD object safely for inline `<script type="application/ld+json">`
 * rendering by escaping `<` and Unicode line/paragraph separators so user-supplied
 * text can never break out of the script element or break JS parsers.
 */
export function safeJsonLd(value: unknown): string {
  const json = JSON.stringify(value) ?? "null"
  return json
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "")
}

/** Schema.org `WebSite` with Sitelinks SearchAction pointing to `/chien-dich?q=`. */
export function buildWebsiteJsonLd(origin: string) {
  const baseUrl = normalizeOrigin(origin)
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Give",
    url: baseUrl,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${baseUrl}/chien-dich?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  }
}

/** Schema.org `Organization` structured data for Give on `/`. */
export function buildOrganizationJsonLd(origin: string) {
  const baseUrl = normalizeOrigin(origin)
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Give",
    url: baseUrl,
    logo: `${baseUrl}/opengraph-image`,
    contactPoint: {
      "@type": "ContactPoint",
      email: GIVE_CONTACT_EMAIL,
      contactType: "customer support",
      availableLanguage: "vi",
    },
  }
}

export interface CampaignJsonLdInput {
  origin?: string
  slug: string
  title: string
  summary?: string | null
  imageUrl?: string | null
  organizer?: {
    displayName: string
    kind?: OrganizerKind
    handle?: string | null
  } | null
}

function resolvePublicImageUrl(imageUrl: string | null | undefined, baseUrl: string, fallbackPath: string): string {
  const toUrl = (path: string) => (baseUrl ? `${baseUrl}${path}` : path)
  const trimmed = imageUrl?.trim()
  if (trimmed) {
    if (
      trimmed.startsWith("/") &&
      !trimmed.startsWith("//") &&
      !trimmed.startsWith("/media/private/") &&
      !/[\u0000-\u001f\u007f]/.test(trimmed)
    ) {
      return toUrl(trimmed)
    }
    const safeExternal = safeAvatarUrl(trimmed)
    if (safeExternal) return safeExternal
  }
  return toUrl(fallbackPath)
}

/**
 * Schema.org `WebPage` + `Project` structured data for `/chien-dich/[slug]`.
 * Includes strictly public fields only (zero PII / Decree 13 safe).
 */
export function buildCampaignJsonLd({ origin, slug, title, summary, imageUrl, organizer }: CampaignJsonLdInput) {
  const baseUrl = origin?.trim() ? normalizeOrigin(origin.trim()) : ""
  const toUrl = (path: string) => (baseUrl ? `${baseUrl}${path}` : path)
  const canonicalPath = `/chien-dich/${encodeURIComponent(slug)}`
  const canonicalUrl = toUrl(canonicalPath)
  const trimmedSummary = summary?.trim()
  const resolvedImage = resolvePublicImageUrl(imageUrl, baseUrl, `${canonicalPath}/opengraph-image`)
  const trimmedOrganizerName = organizer?.displayName?.trim()
  const navigableHandle = organizer?.handle && isNavigableOrganizerHandle(organizer.handle) ? organizer.handle : null
  const organizerEntity = trimmedOrganizerName
    ? {
        "@type": organizer?.kind === "organization" ? "Organization" : "Person",
        name: trimmedOrganizerName,
        ...(navigableHandle ? { url: toUrl(`/u/${encodeURIComponent(navigableHandle)}`) } : {}),
      }
    : undefined

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    ...(trimmedSummary ? { description: trimmedSummary } : {}),
    image: resolvedImage,
    url: canonicalUrl,
    ...(organizerEntity ? { organizer: organizerEntity } : {}),
    mainEntity: {
      "@type": "Project",
      name: title,
      ...(trimmedSummary ? { description: trimmedSummary } : {}),
      image: resolvedImage,
      url: canonicalUrl,
      ...(organizerEntity ? { organizer: organizerEntity } : {}),
    },
  }
}

/** Schema.org `FAQPage` structured data, or `null` when no FAQs exist. */
export function buildFaqPageJsonLd(faqs: readonly { question: string; answer: string }[]) {
  if (faqs.length === 0) return null
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  }
}

export interface ProfilePageJsonLdInput {
  origin: string
  handle: string
  displayName: string
  kind?: OrganizerKind
  bio?: string | null
  avatarUrl?: string | null
  dateCreated?: string | null
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/i

/**
 * Schema.org `ProfilePage` structured data for `/u/[handle]`.
 * Validates `avatarUrl` via `safeAvatarUrl` and includes only public profile fields.
 */
export function buildProfilePageJsonLd({
  origin,
  handle,
  displayName,
  kind,
  bio,
  avatarUrl,
  dateCreated,
}: ProfilePageJsonLdInput) {
  const baseUrl = normalizeOrigin(origin)
  const profileUrl = `${baseUrl}/u/${encodeURIComponent(handle)}`
  const trimmedBio = bio?.trim()
  const safeImage = safeAvatarUrl(avatarUrl)
  const trimmedDateCreated = dateCreated?.trim()
  const validDateCreated =
    trimmedDateCreated && ISO_DATE_PATTERN.test(trimmedDateCreated) && !Number.isNaN(Date.parse(trimmedDateCreated))
      ? trimmedDateCreated
      : undefined

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: profileUrl,
    ...(validDateCreated ? { dateCreated: validDateCreated } : {}),
    mainEntity: {
      "@type": kind === "organization" ? "Organization" : "Person",
      name: displayName,
      alternateName: `@${handle}`,
      url: profileUrl,
      ...(trimmedBio ? { description: trimmedBio } : {}),
      ...(safeImage ? { image: safeImage } : {}),
    },
  }
}
