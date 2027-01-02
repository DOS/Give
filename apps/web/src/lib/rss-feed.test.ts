import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"
import {
  buildCampaignsRssXml,
  buildGuidesRssXml,
  buildRss20Xml,
  CAMPAIGNS_RSS_CACHE_CONTROL,
  CAMPAIGNS_RSS_HEADERS,
  CAMPAIGNS_RSS_LIMIT,
  CAMPAIGNS_RSS_PATH,
  CAMPAIGNS_RSS_TITLE,
  escapeXml,
  formatRssDate,
  GUIDES_FEED_PUBLISHED_AT,
  GUIDES_RSS_CACHE_CONTROL,
  GUIDES_RSS_HEADERS,
  GUIDES_RSS_PATH,
  GUIDES_RSS_TITLE,
  RSS_ERROR_HEADERS,
  RSS_FEED_CONTENT_TYPE,
  RSS_ROBOTS_TAG,
  sanitizeRssText,
  stripIllegalXmlChars,
} from "@/lib/rss-feed"

const BANNED_VENDOR_AND_JARGON_RE =
  /\b(?:Tingee|DOS\s*Claw|DOSafe|NAPAS|Supabase|Vercel|BIN|AER)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/iu

const FORBIDDEN_TAX_CLAIM_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ|miễn thuế|tiết kiệm thuế/iu

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]

function runtimeImports(source: string): string[] {
  const specifiers: string[] = []
  const statement = /^\s*(import|export)\s+(type\s+)?[\w$*{},\s]*?from\s+["']([^"']+)["']/gm
  for (const match of source.matchAll(statement)) if (!match[2]) specifiers.push(match[3])
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specifiers.push(match[1])
  for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specifiers.push(match[1])
  return specifiers
}

function resolveImport(from: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2))
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier)
  else return null
  for (const extension of ["", ...EXTENSIONS]) {
    const path = base + extension
    if (existsSync(path) && statSync(path).isFile()) return path
  }
  throw new Error(`${relative(SRC, from)}: cannot resolve ${specifier}`)
}

function reachableModules(entry: string): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]])
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      const target = resolveImport(file, specifier)
      if (target && !chains.has(target)) {
        chains.set(target, [...chains.get(file)!, target])
        queue.push(target)
      }
    }
  }
  return chains
}

describe("rss-feed pure XML 2.0 builders (Give v112E, DOS/Give#1517)", () => {
  it("exports canonical RSS 2.0 MIME type, CDN cache headers, nosniff, noindex/follow, and fail-closed error headers", () => {
    expect(RSS_FEED_CONTENT_TYPE).toBe("application/rss+xml; charset=utf-8")
    expect(RSS_ROBOTS_TAG).toBe("noindex, follow")
    expect(CAMPAIGNS_RSS_PATH).toBe("/chien-dich/feed.xml")
    expect(GUIDES_RSS_PATH).toBe("/huong-dan/feed.xml")
    expect(CAMPAIGNS_RSS_LIMIT).toBe(30)
    expect(CAMPAIGNS_RSS_CACHE_CONTROL).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(GUIDES_RSS_CACHE_CONTROL).toBe("public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400")

    expect(CAMPAIGNS_RSS_HEADERS).toEqual({
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(GUIDES_RSS_HEADERS).toEqual({
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(RSS_ERROR_HEADERS).toEqual({
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
  })

  it("escapes all 5 XML entities (& < > \" ') and strips illegal XML 1.0 control chars, noncharacters, and lone surrogates", () => {
    expect(escapeXml(`A & B <script>"hello" 'world'</script>`)).toBe(
      "A &amp; B &lt;script&gt;&quot;hello&quot; &apos;world&apos;&lt;/script&gt;"
    )

    const dirty = "Xin\u0000chào\u0007\u000b\u000c\u001f\u007f\ufffe\uffff\ud800 Việt\udfff Nam\t\n\r"
    expect(stripIllegalXmlChars(dirty)).toBe("Xinchào Việt Nam\t\n\r")
    expect(escapeXml(dirty)).toBe("Xinchào Việt Nam\t\n\r")
  })

  it("formats valid timestamps into RFC 822 UTC strings and rejects invalid or out-of-range values", () => {
    expect(formatRssDate("2026-12-30T18:16:50.000Z")).toBe("Wed, 30 Dec 2026 18:16:50 GMT")
    expect(formatRssDate(new Date("2026-12-30T00:00:00.000Z"))).toBe("Wed, 30 Dec 2026 00:00:00 GMT")
    expect(formatRssDate(Date.UTC(2026, 0, 1, 0, 0, 0))).toBe("Thu, 01 Jan 2026 00:00:00 GMT")

    expect(formatRssDate(null)).toBeNull()
    expect(formatRssDate(undefined)).toBeNull()
    expect(formatRssDate("")).toBeNull()
    expect(formatRssDate("   ")).toBeNull()
    expect(formatRssDate("not-a-date")).toBeNull()
    expect(formatRssDate(Number.NaN)).toBeNull()
    expect(formatRssDate("1960-01-01T00:00:00.000Z")).toBeNull()
  })

  it.each([
    ["plain VN mobile", "Liên hệ 0912345678", ["0912345678", "0912"]],
    ["en-dash phone", "Liên hệ 0912\u2013345\u2013678", ["0912", "345"]],
    ["em-dash phone", "Liên hệ 0912\u2014345\u2014678", ["0912", "345"]],
    ["spaced en-dash phone", "Liên hệ 0912 \u2013 345 \u2013 678", ["0912", "345"]],
    ["spaced ASCII-hyphen phone", "Liên hệ 0912 - 345 - 678", ["0912", "345"]],
    ["typographic-dash CCCD", "CCCD 0012\u20130304\u20135678", ["0012", "0304"]],
    ["fullwidth phone", "Liên hệ ０９１２３４５６７８", ["０９１２", "0912", "345"]],
    ["keycap phone", "Gọi 0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣", ["0912", "0️⃣", "345"]],
    ["emoji-bridged phone", "Gọi 0912 🌱 345 678", ["0912", "345"]],
    ["zero-width phone", "Gọi 0912\u200b345678", ["0912", "345"]],
    ["bracketed mobile", "Gọi (0987) 654 321", ["0987", "654"]],
    ["bracketed mobile with en-dash", "Gọi (0912) 345\u2013678", ["0912", "345"]],
    ["bracketed intl mobile with en-dash", "Gọi (+84) 912\u2013345\u2013678", ["912", "345"]],
    ["bracketed landline", "Máy bàn (028) 3812 3456", ["3812", "028"]],
    ["bracketed landline with en-dash", "Máy bàn (028) 3812\u20133456", ["3812", "028"]],
    ["email", "Gửi tới donor@example.com", ["donor@example.com"]],
    ["dot-grouped CCCD", "Số 0012.0304.5678", ["0012", "0304"]],
    ["dot-grouped 9-digit CMND", "CMND 250.123.456", ["250.123", "250"]],
    ["6-digit labeled bank account", "Chuyển khoản STK 123456", ["123456"]],
    ["typographic-dash labeled bank account", "Chuyển khoản STK: 1234\u20135678", ["1234\u20135678", "1234"]],
    ["dot-grouped labeled bank account", "STK 1903.4567.8901.23", ["1903", "4567", "8901"]],
    ["raw bank account", "STK 19036543210012", ["19036543210012", "1903"]],
    ["GV receipt code", "Biên nhận GVA7K3M9P", ["GVA7K3M9P"]],
    ["GV demo code", "Mã mẫu GV-DEMO-204", ["GV-DEMO-204"]],
  ])("scrubs isolated Decree 13 / receipt-code pattern: %s", (_label, input, forbiddenTokens) => {
    const sanitized = sanitizeRssText(input)
    for (const token of forbiddenTokens) {
      expect(sanitized).not.toContain(token)
    }
    expect(detectTextPiiKinds(sanitized)).toEqual([])
  })

  it("preserves year ranges and dates alongside Pass 2 typographic-dash PII scrubbing and fails closed if residual PII survives Pass 3 (Give v113A, DOS/Give#1524)", () => {
    const scrubbedWithContext = sanitizeRssText(
      "Đợt 01.01\u201315.01.2026 niên khóa 2025\u20132026, liên hệ (0912) 345\u2013678 hoặc STK: 1234\u20135678."
    )
    expect(scrubbedWithContext).toContain("01.01\u201315.01.2026")
    expect(scrubbedWithContext).toContain("2025\u20132026")
    expect(scrubbedWithContext).not.toContain("0912")
    expect(scrubbedWithContext).not.toContain("1234")
    expect(detectTextPiiKinds(scrubbedWithContext)).toEqual([])

    const sixDigit = sanitizeRssText("Ủng hộ qua STK 123456 cho điểm trường.")
    expect(sixDigit).toContain("STK ••••3456")
    expect(sixDigit).not.toContain("123456")
    expect(detectTextPiiKinds(sixDigit)).toEqual([])

    // Dot-grouped VND amounts after account wording must remain intact (never corrupted by 6-7 digit mask).
    const vndAfterAccountLabel = sanitizeRssText("Chuyển vào tài khoản 500.000 ₫ và tài khoản 1.500.000 ₫ hỗ trợ.")
    expect(vndAfterAccountLabel).toContain("tài khoản 500.000 ₫")
    expect(vndAfterAccountLabel).toContain("tài khoản 1.500.000 ₫")
    expect(vndAfterAccountLabel).not.toContain("••••")
    expect(detectTextPiiKinds(vndAfterAccountLabel)).toEqual([])

    // Year-range-shaped labeled account (`STK 2025–2026`) is still flagged by
    // `detectTextPiiKinds` after Pass 3 because year ranges are guarded; the
    // final fail-closed check must return "" rather than leak unmasked digits.
    expect(sanitizeRssText("Ủng hộ STK 2025\u20132026")).toBe("")
    const failClosedXml = buildCampaignsRssXml([
      {
        slug: "fail-closed-item",
        title: "Ủng hộ STK 2025\u20132026",
        summary: "Mô tả an toàn",
        type: "give",
      },
    ])
    expect(failClosedXml).not.toContain("fail-closed-item")
    expect(failClosedXml).not.toContain("<item>")
    expect(detectTextPiiKinds(failClosedXml)).toEqual([])
  })

  it("preserves ordinary dates, date ranges, year ranges, and dot-grouped VND amounts while masking XML item fields", () => {
    const preserved = sanitizeRssText(
      "Đợt tiếp nhận 01.01-15.01.2026, 01.01-15.1.2026 và 01.01\u201315.01.2026 khai giảng 05.09.2026 120 học sinh niên khóa 2025\u20132026 (2025-2026), mục tiêu 125.000.000 ₫."
    )
    expect(preserved).toContain("01.01-15.01.2026")
    expect(preserved).toContain("01.01-15.1.2026")
    expect(preserved).toContain("01.01\u201315.01.2026")
    expect(preserved).toContain("05.09.2026 120 học sinh")
    expect(preserved).toContain("2025\u20132026")
    expect(preserved).toContain("2025-2026")
    expect(preserved).toContain("125.000.000 ₫")

    const xml = buildCampaignsRssXml([
      {
        slug: "xay-truong-ban-may",
        title: "Xây trường <Bản Mây> & gọi 0912345678 - STK 19036543210012 - GVA7K3M9P",
        summary:
          'Đợt 01.01.2026-15.01.2026 <a href="https://evil.example">Bản Mây</a>, gửi về lienhe@example.com hoặc CCCD 0012.0304.5678, CMND 250.123.456, máy bàn (028) 3812 3456, cần 150.000.000 ₫.',
        type: "give",
        goalAmount: 150_000_000,
        publishedAt: "2026-12-29T10:00:00.000Z",
      },
    ])

    expect(xml).toContain("<title>Xây trường &lt;Bản Mây&gt; &amp;")
    // Item `<description>` is HTML-escaped then XML-escaped so HTML-rendering RSS readers never execute markup
    expect(xml).toContain("&amp;lt;a href=&amp;quot;https://evil.example&amp;quot;&amp;gt;Bản Mây&amp;lt;/a&amp;gt;")
    expect(xml).not.toContain('&lt;a href="https://evil.example"&gt;')
    expect(xml).toContain("01.01.2026-15.01.2026")
    expect(xml).not.toContain("0912345678")
    expect(xml).not.toContain("19036543210012")
    expect(xml).not.toContain("GVA7K3M9P")
    expect(xml).not.toContain("lienhe@example.com")
    expect(xml).not.toContain("0012.0304.5678")
    expect(xml).not.toContain("250.123.456")
    expect(xml).not.toContain("3812 3456")
    expect(xml).not.toContain("\u2014")
    expect(xml).toContain("150.000.000 ₫")
    expect(detectTextPiiKinds(xml)).toEqual([])
  })

  it('builds valid RSS 2.0 + atom:link rel="self" for buildCampaignsRssXml, caps at 30, deduplicates, and rejects unsafe slugs', () => {
    const many = Array.from({ length: 35 }, (_, idx) => ({
      slug: `chien-dich-${idx + 1}`,
      title: `Chiến dịch số ${idx + 1}`,
      summary: `Mô tả chiến dịch số ${idx + 1}`,
      type: idx % 2 === 0 ? ("give" as const) : ("back" as const),
      goalAmount: (idx + 1) * 10_000_000,
      publishedAt: new Date(Date.UTC(2026, 11, 30, 0, idx, 0)).toISOString(),
    }))

    const xml = buildCampaignsRssXml([
      { slug: "../admin", title: "Invalid traversal", summary: "Skip", type: "give" },
      { slug: "Upper-Case", title: "Invalid uppercase", summary: "Skip", type: "give" },
      { slug: "", title: "Empty slug", summary: "Skip", type: "give" },
      { slug: "chien-dich-1", title: "Bản đầu tiên", summary: "Giữ bản đầu", type: "give", goalAmount: 50_000_000 },
      ...many,
    ])

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true)
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(xml).toContain(`<title>${escapeXml(CAMPAIGNS_RSS_TITLE)}</title>`)
    expect(xml).toContain("<link>https://give.vn/chien-dich</link>")
    expect(xml).toContain("<language>vi</language>")
    expect(xml).toContain(
      '<atom:link href="https://give.vn/chien-dich/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).toContain("<ttl>5</ttl>")
    expect(xml).toContain("<lastBuildDate>")
    expect(xml).toContain('<guid isPermaLink="true">https://give.vn/chien-dich/chien-dich-1</guid>')
    expect(xml).toContain("<title>Bản đầu tiên</title>")
    expect(xml).not.toContain("Invalid traversal")
    expect(xml).not.toContain("Invalid uppercase")
    expect(xml).not.toContain("chien-dich-31")

    const itemCount = xml.match(/<item>/g)?.length ?? 0
    expect(itemCount).toBe(CAMPAIGNS_RSS_LIMIT)
    expect(xml.endsWith("</channel>\n</rss>\n")).toBe(true)
  })

  it("builds valid empty RSS 2.0 XML without lastBuildDate when there are 0 valid live campaigns, and keeps lastBuildDate >= max(pubDate)", () => {
    const emptyXml = buildCampaignsRssXml([], undefined, "2026-12-30T12:00:00.000Z")
    expect(emptyXml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(emptyXml).toContain(
      '<atom:link href="https://give.vn/chien-dich/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(emptyXml).not.toContain("<item>")
    expect(emptyXml).not.toContain("<lastBuildDate>")

    const emptyTitleOnly = buildCampaignsRssXml(
      [{ slug: "xay-truong", title: "   \u0000  ", type: "give", publishedAt: "2026-12-30T10:00:00.000Z" }],
      undefined,
      "2026-12-30T12:00:00.000Z"
    )
    expect(emptyTitleOnly).not.toContain("<item>")
    expect(emptyTitleOnly).not.toContain("<lastBuildDate>")

    const clampedBuildDate = buildCampaignsRssXml(
      [{ slug: "xay-truong", title: "Xây trường", type: "give", publishedAt: "2026-12-30T18:00:00.000Z" }],
      undefined,
      "2026-12-29T00:00:00.000Z"
    )
    expect(clampedBuildDate).toContain("<lastBuildDate>Wed, 30 Dec 2026 18:00:00 GMT</lastBuildDate>")
  })

  it("builds deterministic static RSS 2.0 XML for all 10 PUBLIC_GUIDES with canonical /huong-dan/[slug] links", () => {
    const xml = buildGuidesRssXml()

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true)
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(GUIDES_RSS_TITLE).toContain("gọi vốn cộng đồng")
    expect(GUIDES_RSS_TITLE).toContain("từ thiện minh bạch")
    expect(GUIDES_RSS_TITLE).not.toContain("\u2014")
    expect(xml).toContain(`<title>${escapeXml(GUIDES_RSS_TITLE)}</title>`)
    expect(xml).toContain("<link>https://give.vn/huong-dan</link>")
    expect(xml).toContain(
      '<atom:link href="https://give.vn/huong-dan/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).toContain(`<lastBuildDate>${formatRssDate(GUIDES_FEED_PUBLISHED_AT)}</lastBuildDate>`)
    expect(xml).toContain("<ttl>60</ttl>")

    expect(PUBLIC_GUIDES).toHaveLength(10)
    expect(xml.match(/<item>/g)?.length).toBe(PUBLIC_GUIDES.length)
    for (const guide of PUBLIC_GUIDES) {
      const canonicalUrl = `https://give.vn${publicGuideHref(guide.id)}`
      expect(xml, guide.id).toContain(`<link>${canonicalUrl}</link>`)
      expect(xml, guide.id).toContain(`<guid isPermaLink="true">${canonicalUrl}</guid>`)
      expect(xml, guide.id).toContain(`<title>${escapeXml(guide.title)}</title>`)
      expect(xml, guide.id).toContain(`<category>${escapeXml(guide.audienceLabel)}</category>`)
    }
    expect(buildGuidesRssXml()).toBe(xml)
  })

  it("sanitizes origin strictly via sanitizeGiveShareOrigin (allows safe *.give.vn, rejects preview/third-party/unsafe origins)", () => {
    const betaCampaigns = buildCampaignsRssXml(
      [{ slug: "xay-truong", title: "Xây trường", type: "give" }],
      "https://beta.give.vn"
    )
    const betaGuides = buildGuidesRssXml("https://beta.give.vn")
    expect(betaCampaigns).toContain('href="https://beta.give.vn/chien-dich/feed.xml"')
    expect(betaCampaigns).toContain("<link>https://beta.give.vn/chien-dich/xay-truong</link>")
    expect(betaGuides).toContain('href="https://beta.give.vn/huong-dan/feed.xml"')
    expect(betaGuides).toContain("<link>https://beta.give.vn/huong-dan/kiem-tra-tu-thien</link>")

    for (const fallbackInput of [
      undefined,
      null,
      "",
      "https://www.give.vn",
      "http://give.vn",
      "http://localhost:3000",
      "https://give-git-feat-metados.vercel.app",
      "https://evil.example",
      "https://give.vn:8443",
      "https://user:pass@beta.give.vn",
      "https://0901234567.give.vn",
      "https://xn--give.give.vn",
      "not-a-url",
    ]) {
      const xml = buildRss20Xml(
        {
          title: "Test",
          linkPath: "/chien-dich",
          selfPath: "/chien-dich/feed.xml",
          description: "Desc",
          items: [{ title: "Item", linkPath: "/chien-dich/xay-truong", description: "Body" }],
        },
        fallbackInput
      )
      expect(xml, String(fallbackInput)).toContain('href="https://give.vn/chien-dich/feed.xml"')
      expect(xml, String(fallbackInput)).toContain("<link>https://give.vn/chien-dich/xay-truong</link>")
      expect(xml).not.toContain("evil.example")
      expect(xml).not.toContain("vercel.app")
      expect(xml).not.toContain("localhost")
      expect(xml).not.toContain("www.give.vn")
    }
  })

  it("contains zero PII (Decree 13), zero banned vendor/fintech jargon, and zero #1208 tax claims across both feeds", () => {
    const outputs = [
      ["guides(default)", buildGuidesRssXml()],
      ["guides(beta)", buildGuidesRssXml("https://beta.give.vn")],
      [
        "campaigns(sample)",
        buildCampaignsRssXml([
          {
            slug: "nuoc-sach-ban-may",
            title: "Nước sạch cho điểm trường Bản Mây",
            summary: "Lắp đặt hệ thống lọc nước sạch cho 120 học sinh vùng cao.",
            type: "give",
            goalAmount: 120_000_000,
            publishedAt: "2026-12-28T08:00:00.000Z",
          },
        ]),
      ],
    ] as const

    for (const [label, xml] of outputs) {
      expect(detectTextPiiKinds(xml), `${label} PII`).toEqual([])
      expect(xml, `${label} jargon`).not.toMatch(BANNED_VENDOR_AND_JARGON_RE)
      expect(xml, `${label} #1208 tax`).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
    }
  })

  it("maintains strict client-safe module boundary (zero server-only, src/server, supabase, node:*, or AI SDK imports)", () => {
    const entry = join(SRC, "lib", "rss-feed.ts")
    const chains = reachableModules(entry)
    const serviceClient = join(SRC, "lib", "supabase.ts")
    const serverDir = join(SRC, "server") + sep

    const offendingFiles = [...chains.entries()]
      .filter(([file]) => file === serviceClient || file.startsWith(serverDir))
      .map(([, chain]) => chain.map((f) => relative(SRC, f)).join(" -> "))
    expect(offendingFiles).toEqual([])

    const offendingPackages = [...chains.keys()].flatMap((file) =>
      runtimeImports(readFileSync(file, "utf8"))
        .filter(
          (specifier) =>
            specifier === "server-only" ||
            specifier.startsWith("node:") ||
            specifier === "ai" ||
            specifier.startsWith("@ai-sdk/")
        )
        .map((specifier) => `${relative(SRC, file)} -> ${specifier}`)
    )
    expect(offendingPackages).toEqual([])
  })
})
