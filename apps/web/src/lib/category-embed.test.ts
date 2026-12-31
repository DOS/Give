import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildCategoryEmbedCampaignOutboundUrl,
  buildCategoryEmbedIframeCode,
  buildCategoryEmbedPath,
  buildCategoryEmbedUrl,
  buildCategoryOutboundUrl,
  CATEGORY_EMBED_DEFAULT_IFRAME_TITLE,
  CATEGORY_EMBED_FALLBACK_CAMPAIGN_TITLE,
  CATEGORY_EMBED_HEIGHT_COMPACT,
  CATEGORY_EMBED_HEIGHT_STANDARD,
  CATEGORY_EMBED_SLUG_MAX_LENGTH,
  categoryEmbedHeight,
  clampNonNegativeInt,
  isValidCategorySlug,
  parseCategoryEmbedOptions,
  resolveCategoryEmbedExplainedPercent,
  sanitizeCategoryEmbedTitle,
} from "./category-embed"
import { CATEGORY_SLUG_MAX_LENGTH, isValidCategorySlug as hubIsValidCategorySlug } from "./category-hubs"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
]

describe("category-embed helpers (Give v114D, DOS/Give#1538)", () => {
  it("validates category slugs in strict parity with category-hubs.ts", () => {
    expect(CATEGORY_EMBED_SLUG_MAX_LENGTH).toBe(CATEGORY_SLUG_MAX_LENGTH)

    const samples: unknown[] = [
      "giao-duc",
      "y-te",
      "moi-truong-2026",
      "a".repeat(60),
      "a".repeat(61),
      "",
      "Giao-Duc",
      "giao_duc",
      "../etc/passwd",
      "giao-duc/sub",
      "__proto__",
      "giao duc",
      "-leading",
      "trailing-",
      null,
      undefined,
      123,
    ]
    for (const sample of samples) {
      expect(isValidCategorySlug(sample)).toBe(hubIsValidCategorySlug(sample))
    }
    expect(isValidCategorySlug("giao-duc")).toBe(true)
    expect(isValidCategorySlug("../etc/passwd")).toBe(false)
    expect(isValidCategorySlug("a".repeat(61))).toBe(false)
  })

  it("parses allowlisted variant (standard|compact) and theme (light|dark|auto) while falling back safely on malformed inputs", () => {
    expect(parseCategoryEmbedOptions()).toEqual({ variant: "standard", theme: "light" })
    expect(parseCategoryEmbedOptions({ variant: "compact", theme: "dark" })).toEqual({
      variant: "compact",
      theme: "dark",
    })
    expect(parseCategoryEmbedOptions({ variant: "standard", theme: "auto" })).toEqual({
      variant: "standard",
      theme: "auto",
    })
    expect(parseCategoryEmbedOptions({ variant: "  COMPACT  ", theme: "  DARK  " })).toEqual({
      variant: "compact",
      theme: "dark",
    })
    expect(parseCategoryEmbedOptions({ variant: ["compact", "standard"], theme: ["auto", "dark"] })).toEqual({
      variant: "compact",
      theme: "auto",
    })

    // Rejects untrusted / XSS / arbitrary values
    expect(
      parseCategoryEmbedOptions({
        variant: 'compact" onclick="alert(1)',
        theme: "neon-evil",
      })
    ).toEqual({ variant: "standard", theme: "light" })
    expect(parseCategoryEmbedOptions({ variant: "mini", theme: "system" })).toEqual({
      variant: "standard",
      theme: "light",
    })

    expect(categoryEmbedHeight("standard")).toBe(CATEGORY_EMBED_HEIGHT_STANDARD)
    expect(categoryEmbedHeight("compact")).toBe(CATEGORY_EMBED_HEIGHT_COMPACT)
  })

  it("builds clean relative paths and strictly sanitized give.vn URLs while returning null for invalid slugs", () => {
    expect(buildCategoryEmbedPath("giao-duc")).toBe("/embed/danh-muc/giao-duc")
    expect(buildCategoryEmbedPath("giao-duc", { variant: "standard", theme: "light" })).toBe("/embed/danh-muc/giao-duc")
    expect(buildCategoryEmbedPath("giao-duc", { variant: "compact" })).toBe("/embed/danh-muc/giao-duc?variant=compact")
    expect(buildCategoryEmbedPath("giao-duc", { theme: "dark" })).toBe("/embed/danh-muc/giao-duc?theme=dark")
    expect(buildCategoryEmbedPath("giao-duc", { variant: "compact", theme: "auto" })).toBe(
      "/embed/danh-muc/giao-duc?variant=compact&theme=auto"
    )

    expect(buildCategoryEmbedPath("../evil")).toBeNull()
    expect(buildCategoryEmbedUrl("../evil")).toBeNull()
    expect(buildCategoryOutboundUrl("BAD_SLUG")).toBeNull()
    expect(buildCategoryEmbedCampaignOutboundUrl("../evil")).toBeNull()
    expect(buildCategoryEmbedCampaignOutboundUrl("a".repeat(81))).toBeNull()

    // Canonical & safe subdomain origins
    expect(buildCategoryEmbedUrl("giao-duc", { origin: "https://give.vn" })).toBe(
      "https://give.vn/embed/danh-muc/giao-duc"
    )
    expect(buildCategoryEmbedUrl("giao-duc", { origin: "https://www.give.vn" })).toBe(
      "https://give.vn/embed/danh-muc/giao-duc"
    )
    expect(
      buildCategoryEmbedUrl("giao-duc", { origin: "https://beta.give.vn", variant: "compact", theme: "dark" })
    ).toBe("https://beta.give.vn/embed/danh-muc/giao-duc?variant=compact&theme=dark")
    expect(buildCategoryOutboundUrl("giao-duc", { origin: "https://beta.give.vn" })).toBe(
      "https://beta.give.vn/danh-muc/giao-duc"
    )
    expect(buildCategoryEmbedCampaignOutboundUrl("xay-truong-ban-may", { origin: "https://beta.give.vn" })).toBe(
      "https://beta.give.vn/chien-dich/xay-truong-ban-may"
    )

    // Untrusted, non-HTTPS, vercel.app, credentialed, or PII origins fall back to https://give.vn
    for (const unsafeOrigin of [
      "javascript:alert(1)",
      "http://give.vn",
      "https://evil.example",
      "https://give.vn.evil.example",
      "https://give-git-dev-metados.vercel.app",
      "https://user:pass@give.vn",
      "https://beta.give.vn:8443",
      "https://0901234567.give.vn",
      "https://gva7k3m9p.give.vn",
      "not-a-url",
      "",
      null,
      undefined,
    ]) {
      expect(buildCategoryEmbedUrl("giao-duc", { origin: unsafeOrigin })).toBe(
        "https://give.vn/embed/danh-muc/giao-duc"
      )
      expect(buildCategoryOutboundUrl("giao-duc", { origin: unsafeOrigin })).toBe("https://give.vn/danh-muc/giao-duc")
    }
  })

  it("scrubs Decree 13 PII, emails, URLs, and GV codes from embed titles while preserving normal Vietnamese text", () => {
    expect(sanitizeCategoryEmbedTitle("Xây điểm trường Bản Mây 2025-2026")).toBe("Xây điểm trường Bản Mây 2025-2026")
    expect(sanitizeCategoryEmbedTitle("Học bổng 100.000.000 ₫ đợt 01/03/2026")).toBe(
      "Học bổng 100.000.000 ₫ đợt 01/03/2026"
    )

    const withPhone = sanitizeCategoryEmbedTitle("Xây trường Bản Mây - LH 0912345678")
    expect(withPhone).toBe("Xây trường Bản Mây")
    expect(detectTextPiiKinds(withPhone)).toEqual([])

    const withEmailAndAccount = sanitizeCategoryEmbedTitle(
      "Học bổng vùng cao STK 19034567890123 mail test@example.vn https://evil.example"
    )
    expect(withEmailAndAccount).not.toContain("19034567890123")
    expect(withEmailAndAccount).not.toContain("test@example.vn")
    expect(withEmailAndAccount).not.toContain("evil.example")
    expect(detectTextPiiKinds(withEmailAndAccount)).toEqual([])

    // Adjacent emails never produce overlapping spans (lastEnd guard, DOS/Give#1647)
    const withAdjacentEmails = sanitizeCategoryEmbedTitle("Ủng hộ a@b.vn,c@d.vn vì trẻ em")
    expect(withAdjacentEmails).not.toContain("a@b.vn")
    expect(withAdjacentEmails).not.toContain("c@d.vn")
    expect(withAdjacentEmails).not.toContain("@")

    const withChainedAt = sanitizeCategoryEmbedTitle("Ủng hộ a@b.vn@c.vn vì trẻ em")
    expect(withChainedAt).toBe("Ủng hộ @c.vn vì trẻ em")
    expect(withChainedAt).not.toContain("a@b.vn")
    expect(detectTextPiiKinds(withChainedAt)).toEqual([])

    // Long valid domain within the 260-char slice bound is scrubbed; >260-char non-DNS tail stays bounded
    const validLongDomain = `user@${"a".repeat(200)}.vn`
    const withValidLongDomain = sanitizeCategoryEmbedTitle(`Ủng hộ ${validLongDomain} vì trẻ em`)
    expect(withValidLongDomain).not.toContain("user@")
    expect(detectTextPiiKinds(withValidLongDomain)).toEqual([])

    const overBoundDomain = `user@${"a".repeat(265)}.vn`
    const withOverBoundDomain = sanitizeCategoryEmbedTitle(`Ủng hộ ${overBoundDomain} vì trẻ em`)
    expect(detectTextPiiKinds(withOverBoundDomain)).toEqual([])

    const withGvCode = sanitizeCategoryEmbedTitle("Ủng hộ mã GVA7K3M9P và GV-DEMO-204")
    expect(containsGvCode(withGvCode)).toBe(false)

    // Typographic-dash, emoji-bridged, and letter-glued +84 phones fail closed or scrub cleanly
    const withGluedIntlPhone = sanitizeCategoryEmbedTitle("Zalo+84 912 345 678")
    expect(detectTextPiiKinds(withGluedIntlPhone)).toEqual([])
    expect(withGluedIntlPhone).not.toContain("912")

    const withTypoDashPhone = sanitizeCategoryEmbedTitle("Liên hệ 0912–345–678")
    expect(detectTextPiiKinds(withTypoDashPhone)).toEqual([])
    expect(withTypoDashPhone).not.toContain("0912")

    const withEmojiPhone = sanitizeCategoryEmbedTitle("Liên hệ 0912🌱345678")
    expect(detectTextPiiKinds(withEmojiPhone)).toEqual([])
    expect(withEmojiPhone).not.toContain("0912")

    // Only PII collapses to fallback
    expect(sanitizeCategoryEmbedTitle("0912345678")).toBe(CATEGORY_EMBED_FALLBACK_CAMPAIGN_TITLE)
    expect(sanitizeCategoryEmbedTitle(null)).toBe(CATEGORY_EMBED_FALLBACK_CAMPAIGN_TITLE)
  })

  it("builds HTML-escaped lazy iframe snippets with strict referrer policy and zero PII/GV leaks", () => {
    const standardSnippet = buildCategoryEmbedIframeCode({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      origin: "https://give.vn",
    })
    expect(standardSnippet).toBe(
      `<iframe src="https://give.vn/embed/danh-muc/giao-duc" title="Danh mục Giáo dục minh bạch · Give.vn" width="100%" height="${CATEGORY_EMBED_HEIGHT_STANDARD}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    )
    expect(detectTextPiiKinds(standardSnippet!)).toEqual([])
    expect(containsGvCode(standardSnippet!)).toBe(false)

    const defaultTitleSnippet = buildCategoryEmbedIframeCode({
      slug: "giao-duc",
      origin: "https://give.vn",
    })
    expect(defaultTitleSnippet).toContain(`title="${CATEGORY_EMBED_DEFAULT_IFRAME_TITLE}"`)

    const compactDarkSnippet = buildCategoryEmbedIframeCode({
      slug: "giao-duc",
      origin: "https://beta.give.vn",
      variant: "compact",
      theme: "dark",
      title: "  Giáo dục \"Give\" & <Trường học> '2026'  ",
    })
    expect(compactDarkSnippet).toContain(
      'src="https://beta.give.vn/embed/danh-muc/giao-duc?variant=compact&amp;theme=dark"'
    )
    expect(compactDarkSnippet).toContain('title="Giáo dục &quot;Give&quot; &amp; &lt;Trường học&gt; &#39;2026&#39;"')
    expect(compactDarkSnippet).toContain(`height="${CATEGORY_EMBED_HEIGHT_COMPACT}"`)
    expect(compactDarkSnippet).not.toContain("<Trường học>")

    expect(buildCategoryEmbedIframeCode({ slug: "../evil" })).toBeNull()
  })

  it("resolves explained percent honestly and caps at <= 99% whenever unexplained outflows exist or ledger totals disagree", () => {
    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 200_000_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(100)

    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 200_000_000,
        totalUnexplainedOutCount: 1,
      })
    ).toBe(99)

    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 99_999_999,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(99)

    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: Number.NaN,
      })
    ).toBe(99)

    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: -1,
      })
    ).toBe(99)

    expect(
      resolveCategoryEmbedExplainedPercent({
        disbursementsExplainedPercent: null,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()

    expect(clampNonNegativeInt(-50)).toBe(0)
    expect(clampNonNegativeInt(Number.NaN)).toBe(0)
    expect(clampNonNegativeInt(Number.POSITIVE_INFINITY)).toBe(0)
    expect(clampNonNegativeInt(42.9)).toBe(42)
  })

  it("stays strictly client-safe with zero server imports, zero banned jargon, zero lookbehinds, zero em-dashes, and #1208 neutrality", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "category-embed.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
    expect(source).not.toMatch(/from\s+["']\.\/(?:category-hubs|open-transparency-ledger)["']/)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
