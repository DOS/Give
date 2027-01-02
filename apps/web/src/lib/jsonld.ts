import { maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"

import type { CampaignType, OrganizerKind } from "./campaigns"
import { GIVE_CONTACT_EMAIL } from "./contact"
import { replaceGvCodes, sanitizeGiveShareOrigin } from "./give-share-origin"
import { isNavigableOrganizerHandle, safeAvatarUrl } from "./organizer-handle"

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]+/g

/**
 * Normalizes and Decree-13-masks user-supplied text for public Schema.org JSON-LD:
 * strips ASCII control characters, collapses whitespace, and scrubs accidental
 * emails, Vietnamese phone numbers, CMND/CCCD, and raw bank account numbers.
 */
function sanitizePublicJsonLdText(value: string | null | undefined): string {
  if (typeof value !== "string") return ""
  const collapsed = value.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim()
  if (!collapsed) return ""
  return maskDecree13Text(collapsed).trim()
}

function resolveOrigin(origin: string | null | undefined): string {
  const trimmed = origin?.trim()
  if (!trimmed) return ""
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return ""
    if (parsed.origin === "null") return ""
    return normalizeOrigin(parsed.origin)
  } catch {
    return ""
  }
}

function toJsonLdUrl(path: string, baseUrl: string): string {
  const cleaned = path.replace(CONTROL_CHARS_RE, "").trim()
  const normalizedPath = `/${cleaned.replace(/^\/+/, "")}`
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath
}

function validIsoDate(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  return ISO_DATE_PATTERN.test(trimmed) && !Number.isNaN(Date.parse(trimmed)) ? trimmed : undefined
}

function buildGivePublisher(baseUrl: string) {
  return {
    "@type": "Organization" as const,
    name: "Give",
    ...(baseUrl ? { url: baseUrl } : {}),
  }
}

export interface JsonLdOrganizerInput {
  displayName: string
  kind?: OrganizerKind
  handle?: string | null
}

function buildPublicOrganizerEntity(organizer: JsonLdOrganizerInput | null | undefined, baseUrl: string) {
  const safeName = sanitizePublicJsonLdText(organizer?.displayName)
  if (!safeName) return undefined
  const navigableHandle = organizer?.handle && isNavigableOrganizerHandle(organizer.handle) ? organizer.handle : null
  return {
    "@type": organizer?.kind === "organization" ? ("Organization" as const) : ("Person" as const),
    name: safeName,
    ...(navigableHandle ? { url: toJsonLdUrl(`/u/${encodeURIComponent(navigableHandle)}`, baseUrl) } : {}),
  }
}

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

function sanitizeCampaignJsonLdText(value: string | null | undefined): string {
  if (typeof value !== "string") return ""
  const collapsed = value.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim()
  if (!collapsed) return ""
  return maskDecree13Text(replaceGvCodes(collapsed, "[đã ẩn mã]")).trim()
}

function buildCampaignOrganizerEntity(organizer: JsonLdOrganizerInput | null | undefined, baseUrl: string) {
  const safeName = sanitizeCampaignJsonLdText(organizer?.displayName)
  if (!safeName) return undefined
  const navigableHandle = organizer?.handle && isNavigableOrganizerHandle(organizer.handle) ? organizer.handle : null
  return {
    "@type": organizer?.kind === "organization" ? ("Organization" as const) : ("Person" as const),
    name: safeName,
    ...(navigableHandle ? { url: toJsonLdUrl(`/u/${encodeURIComponent(navigableHandle)}`, baseUrl) } : {}),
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
  campaignType?: CampaignType
  startsAt?: string | null
  endsAt?: string | null
  goalAmount?: number | null
  asset?: "VND" | null
  acceptsActions?: boolean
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
 * Includes strictly public fields only (Decree 13 zero-PII, `GV…` codes
 * scrubbed, `#1208` legal/tax neutrality, zero fake ratings/reviews):
 * - `potentialAction`: `DonateAction` with a canonical HTTPS `EntryPoint`
 *   target pointing at the campaign URL (omitted when `acceptsActions` is
 *   `false` or no valid origin is configured).
 * - Public ISO-8601 `startDate` / `endDate` and `funding` (`MonetaryGrant`
 *   goal in `VND`) when available.
 */
export function buildCampaignJsonLd({
  origin,
  slug,
  title,
  summary,
  imageUrl,
  organizer,
  campaignType,
  startsAt,
  endsAt,
  goalAmount,
  asset,
  acceptsActions,
}: CampaignJsonLdInput) {
  const baseUrl = origin?.trim() ? normalizeOrigin(origin.trim()) : ""
  const safeHttpsOrigin = canonicalJsonLdOrigin(origin)
  const toUrl = (path: string) => (baseUrl ? `${baseUrl}${path}` : path)
  const canonicalPath = `/chien-dich/${encodeURIComponent(slug)}`
  const canonicalUrl = toUrl(canonicalPath)
  const safeTitle = sanitizeCampaignJsonLdText(title)
  const safeSummary = sanitizeCampaignJsonLdText(summary)
  const resolvedImage = resolvePublicImageUrl(imageUrl, baseUrl, `${canonicalPath}/opengraph-image`)
  const organizerEntity = buildCampaignOrganizerEntity(organizer, baseUrl)
  const actionOrganizerEntity = safeHttpsOrigin ? buildCampaignOrganizerEntity(organizer, safeHttpsOrigin) : undefined
  const validStartDate = validIsoDate(startsAt)
  const validEndDate = validIsoDate(endsAt)
  const currency = asset === undefined || asset === null || asset === "VND" ? "VND" : undefined
  const hasValidGoal =
    currency === "VND" && typeof goalAmount === "number" && Number.isSafeInteger(goalAmount) && goalAmount > 0
  const funding = hasValidGoal
    ? {
        "@type": "MonetaryGrant" as const,
        name: "Mục tiêu gây quỹ",
        amount: {
          "@type": "MonetaryAmount" as const,
          currency: "VND" as const,
          value: goalAmount,
        },
      }
    : undefined
  const canEmitDonateAction = campaignType !== "back" && acceptsActions !== false && Boolean(safeHttpsOrigin)
  const donateAction = canEmitDonateAction
    ? {
        "@type": "DonateAction" as const,
        target: {
          "@type": "EntryPoint" as const,
          urlTemplate: `${safeHttpsOrigin}${canonicalPath}`,
          inLanguage: "vi",
          actionPlatform: ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"],
        },
        ...(validStartDate ? { startTime: validStartDate } : {}),
        ...(validEndDate ? { endTime: validEndDate } : {}),
        ...(currency ? { priceCurrency: currency } : {}),
        ...(actionOrganizerEntity ? { recipient: actionOrganizerEntity } : {}),
      }
    : undefined

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: safeTitle,
    ...(safeSummary ? { description: safeSummary } : {}),
    image: resolvedImage,
    url: canonicalUrl,
    ...(organizerEntity ? { organizer: organizerEntity } : {}),
    ...(donateAction ? { potentialAction: donateAction } : {}),
    mainEntity: {
      "@type": "Project",
      name: safeTitle,
      ...(safeSummary ? { description: safeSummary } : {}),
      image: resolvedImage,
      url: canonicalUrl,
      ...(validStartDate ? { startDate: validStartDate } : {}),
      ...(validEndDate ? { endDate: validEndDate } : {}),
      ...(funding ? { funding } : {}),
      ...(organizerEntity ? { organizer: organizerEntity } : {}),
      ...(donateAction ? { potentialAction: donateAction } : {}),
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
 * Locks origin via `canonicalJsonLdOrigin`, Decree-13-masks `displayName` and
 * `bio`, validates `avatarUrl` via `safeAvatarUrl`, and includes only public
 * profile fields.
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
  const baseUrl = canonicalJsonLdOrigin(origin) ?? ""
  const cleanedHandle = typeof handle === "string" ? handle.replace(CONTROL_CHARS_RE, "").trim() : ""
  const profileUrl = cleanedHandle ? toJsonLdUrl(`/u/${encodeURIComponent(cleanedHandle)}`, baseUrl) : undefined
  const safeHandle = sanitizePublicJsonLdText(handle)
  const safeAlternateName = safeHandle ? `@${safeHandle}` : undefined
  const safeDisplayName = sanitizePublicJsonLdText(displayName) || safeAlternateName || ""
  const safeBio = sanitizePublicJsonLdText(bio)
  const safeImage = safeAvatarUrl(avatarUrl)
  const validDateCreated = validIsoDate(dateCreated)

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    ...(profileUrl ? { url: profileUrl } : {}),
    ...(validDateCreated ? { dateCreated: validDateCreated } : {}),
    mainEntity: {
      "@type": kind === "organization" ? "Organization" : "Person",
      name: safeDisplayName,
      ...(safeAlternateName ? { alternateName: safeAlternateName } : {}),
      ...(profileUrl ? { url: profileUrl } : {}),
      ...(safeBio ? { description: safeBio } : {}),
      ...(safeImage ? { image: safeImage } : {}),
    },
  }
}

export interface BreadcrumbJsonLdItem {
  name: string
  path: string
}

/**
 * Reusable Schema.org `BreadcrumbList` JSON-LD builder.
 * Masks every label via Decree-13 `maskDecree13Text` and drops empty entries.
 */
export function buildBreadcrumbListJsonLd(origin: string | undefined, items: readonly BreadcrumbJsonLdItem[]) {
  const baseUrl = resolveOrigin(origin)
  const validItems: { name: string; path: string }[] = []
  for (const item of items) {
    const safeName = sanitizePublicJsonLdText(item.name)
    const trimmedPath = item.path.trim()
    if (!safeName || !trimmedPath) continue
    validItems.push({ name: safeName, path: trimmedPath })
  }
  if (validItems.length === 0) return null

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: validItems.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: toJsonLdUrl(item.path, baseUrl),
    })),
  }
}

export interface DemoCampaignJsonLdInput {
  origin?: string
  slug: string
  title: string
  summary?: string | null
  organizerName?: string | null
  organizerKind?: OrganizerKind
  imageUrl?: string | null
}

/**
 * Schema.org `WebPage` + `Project` structured data for `/trai-nghiem/[slug]`.
 * Pure in-memory showcase metadata with Decree-13 masking and zero bank/donor PII.
 */
export function buildDemoCampaignJsonLd({
  origin,
  slug,
  title,
  summary,
  organizerName,
  organizerKind,
  imageUrl,
}: DemoCampaignJsonLdInput) {
  const baseUrl = resolveOrigin(origin)
  const canonicalPath = `/trai-nghiem/${encodeURIComponent(slug)}`
  const canonicalUrl = toJsonLdUrl(canonicalPath, baseUrl)
  const safeTitle = sanitizePublicJsonLdText(title) || "Dự án mẫu trên Give"
  const safeSummary = sanitizePublicJsonLdText(summary)
  const safeOrganizerName = sanitizePublicJsonLdText(organizerName)
  const resolvedImage = resolvePublicImageUrl(imageUrl, baseUrl, `${canonicalPath}/opengraph-image`)
  const organizerEntity = safeOrganizerName
    ? {
        "@type": organizerKind === "organization" ? ("Organization" as const) : ("Person" as const),
        name: safeOrganizerName,
      }
    : undefined

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: safeTitle,
    ...(safeSummary ? { description: safeSummary } : {}),
    inLanguage: "vi",
    image: resolvedImage,
    url: canonicalUrl,
    mainEntity: {
      "@type": "Project",
      name: safeTitle,
      ...(safeSummary ? { description: safeSummary } : {}),
      image: resolvedImage,
      url: canonicalUrl,
      ...(organizerEntity ? { organizer: organizerEntity } : {}),
    },
  }
}

export interface StatementDatasetJsonLdInput {
  origin?: string
  slug: string
  title: string
  description?: string | null
  organizer?: JsonLdOrganizerInput | null
  dateModified?: string | null
  exportPath?: string | null
}

/**
 * Schema.org `Dataset` structured data for `/chien-dich/[slug]/sao-ke`.
 * Describes the public bank statement ledger strictly without donor PII or bank account numbers.
 */
export function buildStatementDatasetJsonLd({
  origin,
  slug,
  title,
  description,
  organizer,
  dateModified,
  exportPath,
}: StatementDatasetJsonLdInput) {
  const baseUrl = resolveOrigin(origin)
  const encodedSlug = encodeURIComponent(slug)
  const campaignPath = `/chien-dich/${encodedSlug}`
  const canonicalPath = `${campaignPath}/sao-ke`
  const safeTitle = sanitizePublicJsonLdText(title) || "Chiến dịch trên Give"
  const safeDescription =
    sanitizePublicJsonLdText(description) ||
    "Mọi khoản tiền vào và ra của tài khoản nhận, kèm giải trình chi của người tổ chức."
  const creator = buildPublicOrganizerEntity(organizer, baseUrl)
  const validModified = validIsoDate(dateModified)
  const csvPath = exportPath?.trim() || `${canonicalPath}/export`

  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `Sao kê: ${safeTitle}`,
    description: safeDescription,
    url: toJsonLdUrl(canonicalPath, baseUrl),
    inLanguage: "vi",
    isAccessibleForFree: true,
    ...(validModified ? { dateModified: validModified } : {}),
    ...(creator ? { creator } : {}),
    publisher: buildGivePublisher(baseUrl),
    isPartOf: {
      "@type": "WebPage",
      name: safeTitle,
      url: toJsonLdUrl(campaignPath, baseUrl),
    },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "text/csv",
        contentUrl: toJsonLdUrl(csvPath, baseUrl),
      },
    ],
  }
}

export interface CampaignReportJsonLdInput {
  origin?: string
  slug: string
  title: string
  documentTitle?: string | null
  description?: string | null
  organizer?: JsonLdOrganizerInput | null
  datePublished?: string | null
  dateModified?: string | null
  imageUrl?: string | null
}

/**
 * Schema.org `Report` structured data for `/chien-dich/[slug]/bao-cao`
 * (Decree 93/2021 public transparency & closing dossier, zero PII).
 */
export function buildCampaignReportJsonLd({
  origin,
  slug,
  title,
  documentTitle,
  description,
  organizer,
  datePublished,
  dateModified,
  imageUrl,
}: CampaignReportJsonLdInput) {
  const baseUrl = resolveOrigin(origin)
  const encodedSlug = encodeURIComponent(slug)
  const campaignPath = `/chien-dich/${encodedSlug}`
  const canonicalPath = `${campaignPath}/bao-cao`
  const safeTitle = sanitizePublicJsonLdText(title) || "Chiến dịch trên Give"
  const safeDocTitle = sanitizePublicJsonLdText(documentTitle) || "Hồ sơ minh bạch"
  const safeDescription =
    sanitizePublicJsonLdText(description) ||
    "Hồ sơ minh bạch tài chính và quyết toán công khai theo tinh thần Nghị định 93/2021/NĐ-CP."
  const resolvedImage = resolvePublicImageUrl(imageUrl, baseUrl, `${canonicalPath}/opengraph-image`)
  const author = buildPublicOrganizerEntity(organizer, baseUrl)
  const validPublished = validIsoDate(datePublished)
  const validModified = validIsoDate(dateModified)

  return {
    "@context": "https://schema.org",
    "@type": "Report",
    name: `${safeDocTitle}: ${safeTitle}`,
    description: safeDescription,
    url: toJsonLdUrl(canonicalPath, baseUrl),
    image: resolvedImage,
    inLanguage: "vi",
    ...(validPublished ? { datePublished: validPublished } : {}),
    ...(validModified ? { dateModified: validModified } : {}),
    ...(author ? { author } : {}),
    publisher: buildGivePublisher(baseUrl),
    about: {
      "@type": "Project",
      name: safeTitle,
      url: toJsonLdUrl(campaignPath, baseUrl),
    },
  }
}

export interface OrganizerReportJsonLdInput {
  origin?: string
  handle: string
  displayName: string
  kind?: OrganizerKind
  description?: string | null
  dateModified?: string | null
  imageUrl?: string | null
}

/**
 * Schema.org `Report` structured data for `/u/[handle]/report`
 * (organizer transparency portfolio dossier, Decree-13 masked, zero PII).
 */
export function buildOrganizerReportJsonLd({
  origin,
  handle,
  displayName,
  kind,
  description,
  dateModified,
  imageUrl,
}: OrganizerReportJsonLdInput) {
  const baseUrl = resolveOrigin(origin)
  const encodedHandle = encodeURIComponent(handle)
  const profilePath = `/u/${encodedHandle}`
  const canonicalPath = `${profilePath}/report`
  const safeName = sanitizePublicJsonLdText(displayName) || `@${handle}`
  const safeDescription = sanitizePublicJsonLdText(description)
  const resolvedImage = resolvePublicImageUrl(imageUrl, baseUrl, `${canonicalPath}/opengraph-image`)
  const validModified = validIsoDate(dateModified)

  return {
    "@context": "https://schema.org",
    "@type": "Report",
    name: `Hồ sơ minh bạch: ${safeName}`,
    ...(safeDescription ? { description: safeDescription } : {}),
    url: toJsonLdUrl(canonicalPath, baseUrl),
    image: resolvedImage,
    inLanguage: "vi",
    ...(validModified ? { dateModified: validModified } : {}),
    about: {
      "@type": kind === "organization" ? ("Organization" as const) : ("Person" as const),
      name: safeName,
      alternateName: `@${handle}`,
      url: toJsonLdUrl(profilePath, baseUrl),
    },
    publisher: buildGivePublisher(baseUrl),
  }
}

export interface WebApplicationJsonLdInput {
  origin?: string | null
  path: string
  name: string
  alternateName?: string | null
  description?: string | null
  applicationCategory?: string | null
}

/**
 * Schema.org `WebApplication` structured data for Give.vn's free public tools.
 * Sanitizes all text fields via Decree-13 `sanitizePublicJsonLdText` and locks
 * the canonical origin via `sanitizeGiveShareOrigin` (defaulting to `https://give.vn`).
 */
export function buildWebApplicationJsonLd({
  origin,
  path,
  name,
  alternateName,
  description,
  applicationCategory,
}: WebApplicationJsonLdInput) {
  const baseUrl = sanitizeGiveShareOrigin(origin)
  const rawPath = path.replace(CONTROL_CHARS_RE, "").split(/[?#]/)[0]?.trim() ?? ""
  const strippedPath = rawPath.replace(/^\/+/, "").replace(/\/+$/, "")
  const canonicalPath = strippedPath ? `/${strippedPath}` : "/"
  const pageUrl = `${baseUrl}${canonicalPath}`
  const safeName = sanitizePublicJsonLdText(name) || "Công cụ miễn phí trên Give.vn"
  const safeAlternateName = sanitizePublicJsonLdText(alternateName)
  const safeDescription = sanitizePublicJsonLdText(description)
  const safeCategory = sanitizePublicJsonLdText(applicationCategory) || "UtilitiesApplication"

  return {
    "@context": "https://schema.org",
    "@type": "WebApplication" as const,
    "@id": `${pageUrl}#webapp`,
    name: safeName,
    ...(safeAlternateName ? { alternateName: safeAlternateName } : {}),
    url: pageUrl,
    applicationCategory: safeCategory,
    operatingSystem: "Any",
    inLanguage: "vi",
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer" as const,
      price: "0",
      priceCurrency: "VND",
    },
    ...(safeDescription ? { description: safeDescription } : {}),
    publisher: buildGivePublisher(baseUrl),
  }
}

/**
 * Canonical Give origin for page-level JSON-LD, or `undefined` when the
 * configured origin is unset or not an http(s) URL, so callers can omit the
 * markup. Any other origin is locked to `https://give.vn` or a safe
 * `https://<subdomain>.give.vn` by `sanitizeGiveShareOrigin`.
 */
export function canonicalJsonLdOrigin(origin: string | null | undefined): string | undefined {
  const resolved = resolveOrigin(origin)
  return resolved ? sanitizeGiveShareOrigin(resolved) : undefined
}

export interface StaticWebPageJsonLdInput {
  origin: string | null | undefined
  type?: "WebPage" | "AboutPage" | "ContactPage"
  path: string
  name: string
  description?: string | null
}

/**
 * Schema.org `WebPage`, `AboutPage`, or `ContactPage` structured data for a
 * static public page. Text is Decree-13 masked. Returns `null` when the origin
 * is unset or invalid, or when the name is empty.
 */
export function buildStaticWebPageJsonLd({
  origin,
  type = "WebPage",
  path,
  name,
  description,
}: StaticWebPageJsonLdInput) {
  const baseUrl = canonicalJsonLdOrigin(origin)
  const safeName = sanitizePublicJsonLdText(name)
  if (!baseUrl || !safeName) return null
  const safeDescription = sanitizePublicJsonLdText(description)

  return {
    "@context": "https://schema.org",
    "@type": type,
    name: safeName,
    ...(safeDescription ? { description: safeDescription } : {}),
    url: toJsonLdUrl(path, baseUrl),
    inLanguage: "vi",
    isPartOf: {
      "@type": "WebSite" as const,
      name: "Give",
      url: baseUrl,
    },
    publisher: buildGivePublisher(baseUrl),
  }
}
