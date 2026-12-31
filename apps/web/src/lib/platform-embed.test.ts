import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildPlatformEmbedIframeCode,
  buildPlatformEmbedPath,
  buildPlatformEmbedUrl,
  buildPlatformOutboundUrl,
  parsePlatformEmbedOptions,
  PLATFORM_EMBED_DEFAULT_TITLE,
  PLATFORM_EMBED_HEIGHT_COMPACT,
  PLATFORM_EMBED_HEIGHT_DEFAULT,
  resolvePlatformEmbedExplainedPercent,
} from "./platform-embed"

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

describe("platform-embed helpers (Give v113E, DOS/Give#1528)", () => {
  it("parses allowlisted theme (light|dark|auto) and compact=1 while falling back safely on malformed inputs", () => {
    expect(parsePlatformEmbedOptions()).toEqual({ theme: "light", compact: false })
    expect(parsePlatformEmbedOptions({ theme: "dark", compact: "1" })).toEqual({ theme: "dark", compact: true })
    expect(parsePlatformEmbedOptions({ theme: "auto", compact: "0" })).toEqual({ theme: "auto", compact: false })
    expect(parsePlatformEmbedOptions({ theme: "  DARK  ", compact: " 1 " })).toEqual({ theme: "dark", compact: true })
    expect(parsePlatformEmbedOptions({ theme: ["auto", "dark"], compact: ["1", "0"] })).toEqual({
      theme: "auto",
      compact: true,
    })

    // Rejects untrusted / XSS / arbitrary values
    expect(
      parsePlatformEmbedOptions({
        theme: 'dark" onclick="alert(1)',
        compact: "true",
      })
    ).toEqual({ theme: "light", compact: false })
    expect(parsePlatformEmbedOptions({ theme: "system", compact: "yes" })).toEqual({
      theme: "light",
      compact: false,
    })
  })

  it("builds clean relative paths and strictly sanitized give.vn URLs", () => {
    expect(buildPlatformEmbedPath()).toBe("/embed/minh-bach")
    expect(buildPlatformEmbedPath({ theme: "light", compact: false })).toBe("/embed/minh-bach")
    expect(buildPlatformEmbedPath({ theme: "dark" })).toBe("/embed/minh-bach?theme=dark")
    expect(buildPlatformEmbedPath({ theme: "auto", compact: true })).toBe("/embed/minh-bach?theme=auto&compact=1")
    expect(buildPlatformEmbedPath({ compact: true })).toBe("/embed/minh-bach?compact=1")

    // Canonical & safe subdomain origins
    expect(buildPlatformEmbedUrl({ origin: "https://give.vn" })).toBe("https://give.vn/embed/minh-bach")
    expect(buildPlatformEmbedUrl({ origin: "https://www.give.vn" })).toBe("https://give.vn/embed/minh-bach")
    expect(buildPlatformEmbedUrl({ origin: "https://beta.give.vn", theme: "dark", compact: true })).toBe(
      "https://beta.give.vn/embed/minh-bach?theme=dark&compact=1"
    )
    expect(buildPlatformOutboundUrl({ origin: "https://beta.give.vn" })).toBe("https://beta.give.vn/minh-bach")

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
      expect(buildPlatformEmbedUrl({ origin: unsafeOrigin })).toBe("https://give.vn/embed/minh-bach")
      expect(buildPlatformOutboundUrl({ origin: unsafeOrigin })).toBe("https://give.vn/minh-bach")
    }
  })

  it("builds HTML-escaped lazy iframe snippets with strict referrer policy and zero PII/GV leaks", () => {
    const defaultSnippet = buildPlatformEmbedIframeCode({ origin: "https://give.vn" })
    expect(defaultSnippet).toBe(
      `<iframe src="https://give.vn/embed/minh-bach" title="${PLATFORM_EMBED_DEFAULT_TITLE}" width="100%" height="${PLATFORM_EMBED_HEIGHT_DEFAULT}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    )
    expect(detectTextPiiKinds(defaultSnippet)).toEqual([])
    expect(containsGvCode(defaultSnippet)).toBe(false)

    const compactDarkSnippet = buildPlatformEmbedIframeCode({
      origin: "https://beta.give.vn",
      theme: "dark",
      compact: true,
      title: "  Minh bạch \"Give\" & <Báo chí> '2026'  ",
    })
    expect(compactDarkSnippet).toContain('src="https://beta.give.vn/embed/minh-bach?theme=dark&amp;compact=1"')
    expect(compactDarkSnippet).toContain('title="Minh bạch &quot;Give&quot; &amp; &lt;Báo chí&gt; &#39;2026&#39;"')
    expect(compactDarkSnippet).toContain(`height="${PLATFORM_EMBED_HEIGHT_COMPACT}"`)
    expect(compactDarkSnippet).not.toContain('title="Minh bạch "Give"')
    expect(compactDarkSnippet).not.toContain("<Báo chí>")
  })

  it("resolves explained percent honestly and caps at <= 99% whenever unexplained outflows exist or ledger totals disagree", () => {
    // 100% only when fully explained and 0 unexplained outflows
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 200_000_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(100)

    // Capped at 99% even when caller reports 100% if totalUnexplainedOutCount > 0
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 200_000_000,
        totalUnexplainedOutCount: 1,
      })
    ).toBe(99)

    // Capped at 99% when totalExplainedOutVnd < totalDisbursedVnd even if count is 0
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 99_999_999,
        totalUnexplainedOutCount: 0,
      })
    ).toBe(99)

    // Capped at 99% when unexplained count is malformed (NaN or negative)
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: Number.NaN,
      })
    ).toBe(99)
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: -1,
      })
    ).toBe(99)

    // Preserves lower floored percentage
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 85,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 170_000_000,
        totalUnexplainedOutCount: 3,
      })
    ).toBe(85)

    // Returns null when no disbursements, explicit null, or malformed disbursementsExplainedPercent
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: null,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: 100,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: Number.NaN,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()
    expect(
      resolvePlatformEmbedExplainedPercent({
        disbursementsExplainedPercent: -10,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: 0,
      })
    ).toBeNull()
  })

  it("stays strictly client-safe with zero server imports, zero banned jargon, and #1208 neutrality", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "platform-embed.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
