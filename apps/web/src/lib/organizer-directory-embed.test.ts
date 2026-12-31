import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import {
  buildOrganizerDirectoryEmbedIframeCode,
  buildOrganizerDirectoryEmbedPath,
  buildOrganizerDirectoryEmbedTitle,
  buildOrganizerDirectoryEmbedUrl,
  buildOrganizerDirectoryOutboundUrl,
  buildOrganizerProfileOutboundUrl,
  clampNonNegativeInt,
  ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME,
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT,
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD,
  ORGANIZER_DIRECTORY_EMBED_LIMIT_COMPACT,
  ORGANIZER_DIRECTORY_EMBED_LIMIT_STANDARD,
  organizerDirectoryEmbedHeight,
  organizerDirectoryEmbedLimit,
  parseOrganizerDirectoryEmbedOptions,
  resolveOrganizerEmbedExplainedPercent,
  sanitizeOrganizerEmbedDisplayName,
  sanitizeOrganizerEmbedHandle,
} from "@/lib/organizer-directory-embed"
import { detectTextPiiKinds } from "@/lib/pii-guard"

describe("organizer-directory-embed (Give v116C, DOS/Give#1557)", () => {
  it("parses strictly allowlisted query parameters and rejects unknown/malformed inputs", () => {
    expect(parseOrganizerDirectoryEmbedOptions({})).toEqual({
      theme: "light",
      compact: false,
      verified: false,
      kind: null,
    })

    expect(
      parseOrganizerDirectoryEmbedOptions({
        theme: "DARK",
        compact: "1",
        verified: "1",
        kind: "ORGANIZATION",
        evil: "<script>alert(1)</script>",
      })
    ).toEqual({
      theme: "dark",
      compact: true,
      verified: true,
      kind: "organization",
    })

    expect(
      parseOrganizerDirectoryEmbedOptions({
        theme: ["auto", "dark"],
        compact: "true",
        verified: "yes",
        kind: "charity",
      })
    ).toEqual({
      theme: "auto",
      compact: false,
      verified: false,
      kind: null,
    })

    expect(
      parseOrganizerDirectoryEmbedOptions({
        theme: "neon",
        compact: "2",
        verified: "0",
        kind: "individual",
      })
    ).toEqual({
      theme: "light",
      compact: false,
      verified: false,
      kind: "individual",
    })
  })

  it("maps compact flag to top 3 / 400px and standard to top 5 / 600px", () => {
    expect(organizerDirectoryEmbedLimit(false)).toBe(ORGANIZER_DIRECTORY_EMBED_LIMIT_STANDARD)
    expect(organizerDirectoryEmbedLimit(true)).toBe(ORGANIZER_DIRECTORY_EMBED_LIMIT_COMPACT)
    expect(ORGANIZER_DIRECTORY_EMBED_LIMIT_STANDARD).toBe(5)
    expect(ORGANIZER_DIRECTORY_EMBED_LIMIT_COMPACT).toBe(3)

    expect(organizerDirectoryEmbedHeight(false)).toBe(ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD)
    expect(organizerDirectoryEmbedHeight(true)).toBe(ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT)
    expect(ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD).toBe(600)
    expect(ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT).toBe(400)
  })

  it("builds clean relative paths, canonical origins, and safe outbound links", () => {
    expect(buildOrganizerDirectoryEmbedPath()).toBe("/embed/to-chuc")
    expect(buildOrganizerDirectoryEmbedPath({ theme: "light", compact: false, verified: false, kind: null })).toBe(
      "/embed/to-chuc"
    )
    expect(
      buildOrganizerDirectoryEmbedPath({ theme: "dark", compact: true, verified: true, kind: "organization" })
    ).toBe("/embed/to-chuc?theme=dark&compact=1&verified=1&kind=organization")

    expect(buildOrganizerDirectoryEmbedUrl({ origin: "https://www.give.vn", theme: "auto" })).toBe(
      "https://give.vn/embed/to-chuc?theme=auto"
    )
    expect(buildOrganizerDirectoryEmbedUrl({ origin: "https://beta.give.vn", verified: true })).toBe(
      "https://beta.give.vn/embed/to-chuc?verified=1"
    )
    expect(buildOrganizerDirectoryEmbedUrl({ origin: "javascript:alert(1)" })).toBe("https://give.vn/embed/to-chuc")
    expect(buildOrganizerDirectoryEmbedUrl({ origin: "https://evil.example" })).toBe("https://give.vn/embed/to-chuc")

    expect(buildOrganizerDirectoryOutboundUrl({ origin: "https://give.vn" })).toBe("https://give.vn/to-chuc")
    expect(buildOrganizerDirectoryOutboundUrl({ origin: "https://give.vn", kind: "individual", verified: true })).toBe(
      "https://give.vn/to-chuc?kind=individual&verified=1"
    )

    expect(buildOrganizerProfileOutboundUrl("quy-ban-may", { origin: "https://give.vn" })).toBe(
      "https://give.vn/u/quy-ban-may"
    )
    expect(sanitizeOrganizerEmbedHandle("quy-ban-may")).toBe("quy-ban-may")
    expect(sanitizeOrganizerEmbedHandle("0901234567")).toBeNull()
    expect(sanitizeOrganizerEmbedHandle("quy-0901-234-567")).toBeNull()
    expect(sanitizeOrganizerEmbedHandle("gvabc234")).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("0901234567", { origin: "https://give.vn" })).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("quy-0901-234-567", { origin: "https://give.vn" })).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("gvabc234", { origin: "https://give.vn" })).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("admin", { origin: "https://give.vn" })).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("../evil", { origin: "https://give.vn" })).toBeNull()
    expect(buildOrganizerProfileOutboundUrl("INVALID_HANDLE", { origin: "https://give.vn" })).toBeNull()
  })

  it("escapes all HTML attributes in generated iframe snippets", () => {
    const snippet = buildOrganizerDirectoryEmbedIframeCode({
      origin: "https://give.vn",
      theme: "dark",
      compact: true,
      verified: true,
      kind: "organization",
      title: `Quỹ "A" & <B> 'C'`,
    })

    expect(snippet).toContain(
      'src="https://give.vn/embed/to-chuc?theme=dark&amp;compact=1&amp;verified=1&amp;kind=organization"'
    )
    expect(snippet).toContain('title="Quỹ &quot;A&quot; &amp; &lt;B&gt; &#39;C&#39;"')
    expect(snippet).toContain(`height="${ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT}"`)
    expect(snippet).toContain('loading="lazy"')
    expect(snippet).toContain('referrerpolicy="strict-origin-when-cross-origin"')
    expect(snippet).not.toContain("<B>")

    expect(buildOrganizerDirectoryEmbedTitle({ kind: "organization", verified: true })).toBe(
      "Tổ chức đã xác minh minh bạch · Give.vn"
    )
    expect(buildOrganizerDirectoryEmbedTitle({ kind: "individual", verified: false })).toBe(
      "Cá nhân minh bạch · Give.vn"
    )
  })

  it("scrubs Decree 13 PII, GV codes, and spoofed verified claims from display names", () => {
    const cleaned = sanitizeOrganizerEmbedDisplayName("Quỹ Ánh Sáng 0901234567 a@example.com GVABC234", {
      isVerified: true,
    })
    expect(detectTextPiiKinds(cleaned)).toEqual([])
    expect(containsGvCode(cleaned)).toBe(false)
    expect(cleaned).toContain("Quỹ Ánh Sáng")

    const unverifiedSpoof = sanitizeOrganizerEmbedDisplayName("Quỹ ABC (Đã xác minh)", { isVerified: false })
    expect(unverifiedSpoof).not.toMatch(/đã xác minh/i)
    expect(unverifiedSpoof).toContain("Quỹ ABC")

    expect(sanitizeOrganizerEmbedDisplayName("   ")).toBe(ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME)
    expect(sanitizeOrganizerEmbedDisplayName(null)).toBe(ORGANIZER_DIRECTORY_EMBED_FALLBACK_NAME)
  })

  it("caps explained percentage at <= 99% whenever unexplained outflows or ledger deltas exist", () => {
    expect(
      resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 10_000_000,
        totalExplainedOutVnd: 10_000_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(100)

    expect(
      resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 10_000_000,
        totalExplainedOutVnd: 10_000_000,
        totalUnexplainedOutCount: 1,
      })
    ).toBe(99)

    expect(
      resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 10_000_000,
        totalExplainedOutVnd: 9_990_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(99)

    expect(
      resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 10_000_000,
        totalExplainedOutVnd: 10_000_000,
        totalUnexplainedOutCount: Number.NaN,
      })
    ).toBe(99)

    expect(
      resolveOrganizerEmbedExplainedPercent({
        disbursementsExplainedPercent: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()
  })

  it("clamps non-negative integers safely and stays strictly client-safe", () => {
    expect(clampNonNegativeInt(-5)).toBe(0)
    expect(clampNonNegativeInt(Number.NaN)).toBe(0)
    expect(clampNonNegativeInt(Number.POSITIVE_INFINITY)).toBe(0)
    expect(clampNonNegativeInt(123.9)).toBe(123)

    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "organizer-directory-embed.ts"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
  })
})
