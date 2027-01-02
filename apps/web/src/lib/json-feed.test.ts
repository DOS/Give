import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import {
  buildCampaignsJsonFeed,
  buildCampaignsJsonFeedJson,
  buildGuidesJsonFeed,
  buildGuidesJsonFeedJson,
  buildJsonFeed11,
  CAMPAIGNS_JSON_FEED_CACHE_CONTROL,
  CAMPAIGNS_JSON_FEED_DESCRIPTION,
  CAMPAIGNS_JSON_FEED_HEADERS,
  CAMPAIGNS_JSON_FEED_LIMIT,
  CAMPAIGNS_JSON_FEED_PATH,
  CAMPAIGNS_JSON_FEED_TITLE,
  formatJsonFeedDate,
  GUIDES_JSON_FEED_CACHE_CONTROL,
  GUIDES_JSON_FEED_DESCRIPTION,
  GUIDES_JSON_FEED_HEADERS,
  GUIDES_JSON_FEED_PATH,
  GUIDES_JSON_FEED_TITLE,
  JSON_FEED_CONTENT_TYPE,
  JSON_FEED_ERROR_HEADERS,
  JSON_FEED_ROBOTS_TAG,
  JSON_FEED_VERSION,
  type JsonFeedDocument,
} from "@/lib/json-feed"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"
import { GUIDES_FEED_PUBLISHED_AT } from "@/lib/rss-feed"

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

describe("json-feed pure JSON Feed 1.1 builders (Give v116D, DOS/Give#1558)", () => {
  it("exports canonical JSON Feed 1.1 version, MIME type, CDN cache headers, nosniff, noindex/follow, and fail-closed JSON error headers", () => {
    expect(JSON_FEED_VERSION).toBe("https://jsonfeed.org/version/1.1")
    expect(JSON_FEED_CONTENT_TYPE).toBe("application/feed+json; charset=utf-8")
    expect(JSON_FEED_ROBOTS_TAG).toBe("noindex, follow")
    expect(CAMPAIGNS_JSON_FEED_PATH).toBe("/chien-dich/feed.json")
    expect(GUIDES_JSON_FEED_PATH).toBe("/huong-dan/feed.json")
    expect(CAMPAIGNS_JSON_FEED_LIMIT).toBe(30)
    expect(CAMPAIGNS_JSON_FEED_CACHE_CONTROL).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(GUIDES_JSON_FEED_CACHE_CONTROL).toBe("public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400")

    expect(CAMPAIGNS_JSON_FEED_HEADERS).toEqual({
      "Content-Type": "application/feed+json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(GUIDES_JSON_FEED_HEADERS).toEqual({
      "Content-Type": "application/feed+json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(JSON_FEED_ERROR_HEADERS).toEqual({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
  })

  it("formats valid timestamps into RFC 3339 UTC ISO-8601 strings and rejects invalid or out-of-range inputs", () => {
    expect(formatJsonFeedDate("2026-12-30T18:16:50.000Z")).toBe("2026-12-30T18:16:50.000Z")
    expect(formatJsonFeedDate(new Date("2026-12-30T00:00:00.000Z"))).toBe("2026-12-30T00:00:00.000Z")
    expect(formatJsonFeedDate(Date.UTC(2026, 11, 30, 12, 0, 0))).toBe("2026-12-30T12:00:00.000Z")

    for (const invalid of [
      null,
      undefined,
      "",
      "   ",
      "not-a-date",
      "1969-12-31T23:59:59.000Z",
      "10000-01-01T00:00:00.000Z",
    ]) {
      expect(formatJsonFeedDate(invalid), String(invalid)).toBeNull()
    }
  })

  it("builds valid JSON Feed 1.1 documents with unique IDs, deduplicated tags, date_modified guard, and content_text fallback", () => {
    const doc = buildJsonFeed11(
      {
        title: "Test Feed",
        linkPath: "/chien-dich",
        selfPath: "/chien-dich/feed.json",
        description: "Mô tả ngắn",
        items: [
          {
            title: "Chiến dịch A",
            linkPath: "/chien-dich/chiendich-a",
            contentText: "Nội dung A",
            summary: "Tóm tắt A",
            datePublished: "2026-12-20T00:00:00.000Z",
            dateModified: "2026-12-19T00:00:00.000Z", // older than published -> omitted
            tags: ["Từ thiện", "Từ thiện", "   ", "Giáo dục"],
          },
          {
            title: "Chiến dịch A trùng ID",
            linkPath: "/chien-dich/chiendich-a",
            contentText: "Trùng URL phải bị loại",
          },
          {
            title: "   ", // blank title -> skipped
            linkPath: "/chien-dich/rong",
            contentText: "Không có tiêu đề",
          },
          {
            title: "Chiến dịch B",
            linkPath: "///chien-dich/chiendich-b",
            contentText: "   ", // blank content -> falls back to title
            datePublished: "2026-12-20T00:00:00.000Z",
            dateModified: "2026-12-21T00:00:00.000Z",
          },
        ],
      },
      "https://give.vn"
    )

    expect(doc.version).toBe("https://jsonfeed.org/version/1.1")
    expect(doc.home_page_url).toBe("https://give.vn/chien-dich")
    expect(doc.feed_url).toBe("https://give.vn/chien-dich/feed.json")
    expect(doc.language).toBe("vi")
    expect(doc.items).toHaveLength(2)

    expect(doc.items[0]).toEqual({
      id: "https://give.vn/chien-dich/chiendich-a",
      url: "https://give.vn/chien-dich/chiendich-a",
      title: "Chiến dịch A",
      content_text: "Nội dung A",
      summary: "Tóm tắt A",
      date_published: "2026-12-20T00:00:00.000Z",
      tags: ["Từ thiện", "Giáo dục"],
    })

    expect(doc.items[1]).toEqual({
      id: "https://give.vn/chien-dich/chiendich-b",
      url: "https://give.vn/chien-dich/chiendich-b",
      title: "Chiến dịch B",
      content_text: "Chiến dịch B",
      date_published: "2026-12-20T00:00:00.000Z",
      date_modified: "2026-12-21T00:00:00.000Z",
    })
  })

  it("masks Decree 13 PII and GV codes, validates slugs, deduplicates, and caps campaigns at 30 items", () => {
    const rawCampaigns = [
      {
        slug: "xay-truong-ban-may",
        title: "Xây trường Bản Mây 0912345678 mã GVAB2345",
        summary: "Liên hệ donor@example.com, CCCD 079203001234, STK 19036543210012 hoặc mã GV-DEMO-99.",
        type: "give" as const,
        goalAmount: 125_000_000,
        publishedAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-25T10:30:00.000Z",
      },
      // Duplicate slug must be ignored
      {
        slug: "xay-truong-ban-may",
        title: "Bản trùng slug",
        summary: "Không được xuất hiện",
        type: "give" as const,
      },
      // Invalid slugs must be ignored
      { slug: "../evil", title: "Slug xấu", summary: "Bỏ qua" },
      { slug: "a".repeat(81), title: "Slug quá dài", summary: "Bỏ qua" },
      { slug: "CHU-HOA", title: "Slug chữ hoa", summary: "Bỏ qua" },
      // Campaign without summary/goal still gets safe fallback text
      {
        slug: "thu-vien-cong-dong",
        title: "Thư viện cộng đồng",
        summary: null,
        type: "back" as const,
        goalAmount: null,
        publishedAt: "2026-12-21T08:00:00.000Z",
      },
      ...Array.from({ length: 35 }, (_, idx) => ({
        slug: `chien-dich-${idx + 1}`,
        title: `Chiến dịch ${idx + 1}`,
        summary: "Học bổng vùng cao năm 2026-2027.",
        type: "give" as const,
        goalAmount: 10_000_000,
        publishedAt: "2026-12-10T00:00:00.000Z",
      })),
    ]

    const doc = buildCampaignsJsonFeed(rawCampaigns, "https://give.vn")
    const rawJson = buildCampaignsJsonFeedJson(rawCampaigns, "https://give.vn")

    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(doc.title).toBe(CAMPAIGNS_JSON_FEED_TITLE)
    expect(doc.description).toBe(CAMPAIGNS_JSON_FEED_DESCRIPTION)
    expect(doc.home_page_url).toBe("https://give.vn/chien-dich")
    expect(doc.feed_url).toBe("https://give.vn/chien-dich/feed.json")
    expect(doc.items).toHaveLength(CAMPAIGNS_JSON_FEED_LIMIT)
    expect(rawJson.endsWith("\n")).toBe(true)
    expect(JSON.parse(rawJson) as JsonFeedDocument).toEqual(doc)

    // First campaign preserves VND amount, strips PII and GV codes
    const first = doc.items[0]
    expect(first.url).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(first.content_text).toContain("125.000.000 ₫")
    expect(first.tags).toEqual(["Từ thiện"])
    expect(first.date_published).toBe("2026-12-20T00:00:00.000Z")
    expect(first.date_modified).toBe("2026-12-25T10:30:00.000Z")
    expect(rawJson).not.toContain("0912345678")
    expect(rawJson).not.toContain("donor@example.com")
    expect(rawJson).not.toContain("079203001234")
    expect(rawJson).not.toContain("19036543210012")
    expect(rawJson).not.toContain("GVAB2345")
    expect(rawJson).not.toContain("GV-DEMO-99")
    expect(containsGvCode(rawJson)).toBe(false)
    expect(detectTextPiiKinds(rawJson)).toEqual([])
    expect(rawJson).not.toMatch(BANNED_VENDOR_AND_JARGON_RE)
    expect(rawJson).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
    expect(rawJson).not.toContain("\u2014")
    expect(rawJson).not.toContain("../evil")
    expect(rawJson).not.toContain("Bản trùng slug")

    // Second valid campaign uses back tag
    expect(doc.items[1].tags).toEqual(["Dự án sáng tạo"])
  })

  it("builds static /huong-dan/feed.json covering all 10 PUBLIC_GUIDES with zero PII, jargon, tax claims, GV codes, or em-dashes", () => {
    const doc = buildGuidesJsonFeed("https://give.vn")
    const json = buildGuidesJsonFeedJson("https://give.vn")

    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(GUIDES_JSON_FEED_TITLE).toContain("gọi vốn cộng đồng")
    expect(GUIDES_JSON_FEED_TITLE).toContain("từ thiện minh bạch")
    expect(doc.title).toBe(GUIDES_JSON_FEED_TITLE)
    expect(doc.description).toBe(GUIDES_JSON_FEED_DESCRIPTION)
    expect(doc.home_page_url).toBe("https://give.vn/huong-dan")
    expect(doc.feed_url).toBe("https://give.vn/huong-dan/feed.json")
    expect(doc.items).toHaveLength(PUBLIC_GUIDES.length)
    expect(PUBLIC_GUIDES).toHaveLength(10)
    expect(json.endsWith("\n")).toBe(true)
    expect(JSON.parse(json) as JsonFeedDocument).toEqual(doc)

    const ids = new Set(doc.items.map((item) => item.id))
    expect(ids.size).toBe(PUBLIC_GUIDES.length)

    for (const guide of PUBLIC_GUIDES) {
      const expectedUrl = `https://give.vn${publicGuideHref(guide.id)}`
      const entry = doc.items.find((item) => item.url === expectedUrl)
      expect(entry, guide.id).toBeDefined()
      expect(entry?.id).toBe(expectedUrl)
      expect(entry?.title).toBe(guide.title)
      expect(entry?.date_published).toBe(GUIDES_FEED_PUBLISHED_AT)
      expect(entry?.date_modified).toBe(GUIDES_FEED_PUBLISHED_AT)
      expect(entry?.tags).toEqual([guide.audienceLabel])
    }

    expect(detectTextPiiKinds(json)).toEqual([])
    expect(containsGvCode(json)).toBe(false)
    expect(json).not.toMatch(BANNED_VENDOR_AND_JARGON_RE)
    expect(json).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
    expect(json).not.toContain("\u2014")
  })

  it("sanitizes feed origins strictly via sanitizeGiveShareOrigin", () => {
    const beta = buildGuidesJsonFeed("https://beta.give.vn")
    expect(beta.home_page_url).toBe("https://beta.give.vn/huong-dan")
    expect(beta.feed_url).toBe("https://beta.give.vn/huong-dan/feed.json")
    expect(beta.items[0]?.url.startsWith("https://beta.give.vn/huong-dan/")).toBe(true)

    for (const unsafeOrigin of [
      undefined,
      null,
      "",
      "https://www.give.vn",
      "http://give.vn",
      "http://localhost:3000",
      "https://give-git-feat-metados.vercel.app",
      "https://evil.example",
    ]) {
      const doc = buildGuidesJsonFeed(unsafeOrigin)
      expect(doc.home_page_url, String(unsafeOrigin)).toBe("https://give.vn/huong-dan")
      expect(doc.feed_url, String(unsafeOrigin)).toBe("https://give.vn/huong-dan/feed.json")
    }
  })

  it("keeps lib/json-feed.ts strictly client-safe (zero server-only, src/server, supabase, node:*, ai)", () => {
    const entry = join(SRC, "lib", "json-feed.ts")
    const chains = reachableModules(entry)
    const serviceClient = join(SRC, "lib", "supabase.ts")
    const serverDir = join(SRC, "server") + sep

    for (const [file, chain] of chains.entries()) {
      expect(
        file === serviceClient || file.startsWith(serverDir),
        chain.map((f) => relative(SRC, f)).join(" -> ")
      ).toBe(false)
      for (const spec of runtimeImports(readFileSync(file, "utf8"))) {
        expect(
          spec === "server-only" || spec.startsWith("node:") || spec === "ai" || spec.startsWith("@ai-sdk/"),
          `${relative(SRC, file)} -> ${spec}`
        ).toBe(false)
      }
    }
  })
})
