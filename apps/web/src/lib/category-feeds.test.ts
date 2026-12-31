import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildCategoryJsonFeed,
  buildCategoryJsonFeedJson,
  buildCategoryRssXml,
  CATEGORY_FEED_CACHE_CONTROL,
  CATEGORY_FEED_LIMIT,
  CATEGORY_JSON_FEED_CONTENT_TYPE,
  CATEGORY_JSON_FEED_ERROR_HEADERS,
  CATEGORY_JSON_FEED_HEADERS,
  CATEGORY_RSS_CONTENT_TYPE,
  CATEGORY_RSS_ERROR_HEADERS,
  CATEGORY_RSS_HEADERS,
  categoryFeedDescription,
  categoryFeedTitle,
  categoryJsonFeedPath,
  categoryRssFeedPath,
  type CategoryCampaignFeedInput,
  type CategoryFeedMeta,
} from "@/lib/category-feeds"
import { containsGvCode } from "@/lib/give-share-origin"
import { JSON_FEED_VERSION, type JsonFeedDocument } from "@/lib/json-feed"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const EDUCATION_CATEGORY: CategoryFeedMeta = {
  slug: "giao-duc",
  name: "Giáo dục",
  description: "Hỗ trợ học bổng và xây dựng trường học vùng cao minh bạch từng đồng.",
}

describe("category-feeds pure RSS 2.0 & JSON Feed 1.1 builders (Give v122B, DOS/Give#1626)", () => {
  it("exposes strict CDN-cached and fail-closed no-store headers matching global feeds", () => {
    expect(CATEGORY_FEED_LIMIT).toBe(30)
    expect(CATEGORY_FEED_CACHE_CONTROL).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(CATEGORY_RSS_CONTENT_TYPE).toBe("application/rss+xml; charset=utf-8")
    expect(CATEGORY_JSON_FEED_CONTENT_TYPE).toBe("application/feed+json; charset=utf-8")

    expect(CATEGORY_RSS_HEADERS).toStrictEqual({
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(CATEGORY_JSON_FEED_HEADERS).toStrictEqual({
      "Content-Type": "application/feed+json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(CATEGORY_RSS_ERROR_HEADERS["Cache-Control"]).toBe("no-store")
    expect(CATEGORY_RSS_ERROR_HEADERS["X-Content-Type-Options"]).toBe("nosniff")
    expect(CATEGORY_JSON_FEED_ERROR_HEADERS["Cache-Control"]).toBe("no-store")
    expect(CATEGORY_JSON_FEED_ERROR_HEADERS["X-Content-Type-Options"]).toBe("nosniff")
  })

  it("validates category slugs strictly when building feed paths and builders", () => {
    expect(categoryRssFeedPath("giao-duc")).toBe("/danh-muc/giao-duc/feed.xml")
    expect(categoryJsonFeedPath("giao-duc")).toBe("/danh-muc/giao-duc/feed.json")

    for (const badSlug of ["", "Giao-Duc", "giao--duc", "-giao-duc", "../admin", "a".repeat(61), "y-te/*"]) {
      expect(categoryRssFeedPath(badSlug), badSlug).toBeNull()
      expect(categoryJsonFeedPath(badSlug), badSlug).toBeNull()
      expect(() => buildCategoryRssXml({ slug: badSlug, name: "X" }, [], "https://give.vn")).toThrow(
        /Invalid category slug/
      )
      expect(() => buildCategoryJsonFeed({ slug: badSlug, name: "X" }, [], "https://give.vn")).toThrow(
        /Invalid category slug/
      )
    }
  })

  it("generates neutral, Decree-13-safe titles and descriptions without U+2014 em-dashes", () => {
    const title = categoryFeedTitle("Giáo dục liên hệ 0912345678")
    expect(title).toContain("Giáo dục")
    expect(title).not.toContain("0912345678")
    expect(title).not.toContain("\u2014")
    expect(detectTextPiiKinds(title)).toEqual([])

    const fallbackDesc = categoryFeedDescription({ name: "Giáo dục", description: null })
    expect(fallbackDesc).toContain("Giáo dục")
    expect(fallbackDesc).toContain("0% phí nền tảng")
    expect(fallbackDesc).not.toContain("\u2014")

    const scrubbedDesc = categoryFeedDescription({
      name: "Giáo dục",
      description: "Gửi về email test@example.com hoặc mã GVAB2345 STK 19036543210012",
    })
    expect(scrubbedDesc).not.toContain("test@example.com")
    expect(scrubbedDesc).not.toContain("19036543210012")
    expect(containsGvCode(scrubbedDesc)).toBe(false)
    expect(detectTextPiiKinds(scrubbedDesc)).toEqual([])
  })

  it("builds valid RSS 2.0 XML with atom:self, double-escaped description, origin sanitization, Decree 13 masking, dedupe, and 30-item cap", () => {
    const items: CategoryCampaignFeedInput[] = [
      {
        slug: "xay-truong-ban-may",
        title: "Xây trường <Bản Mây> & gọi 0912345678 mã GVAB2345\u0000",
        summary: "<b>Hỗ trợ</b> qua donor@example.com hoặc STK 19036543210012 cho 120 học sinh.",
        type: "give",
        goalAmount: 120_000_000,
        publishedAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-29T12:00:00.000Z",
      },
      // Duplicate slug ignored
      {
        slug: "xay-truong-ban-may",
        title: "Trùng lặp",
        type: "give",
        publishedAt: "2026-12-21T00:00:00.000Z",
      },
      // Invalid slug ignored
      {
        slug: "INVALID_SLUG",
        title: "Slug sai",
        type: "back",
      },
      // Evil origin ignored via sanitizeGiveShareOrigin below
      ...Array.from({ length: 35 }, (_, idx) => ({
        slug: `hoc-bong-${idx + 1}`,
        title: `Học bổng số ${idx + 1}`,
        type: idx % 2 === 0 ? ("give" as const) : ("back" as const),
        goalAmount: 10_000_000,
        publishedAt: "2026-12-10T00:00:00.000Z",
      })),
    ]

    const xml = buildCategoryRssXml(EDUCATION_CATEGORY, items, "https://evil.example/steal", "2026-12-29T12:00:00.000Z")

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(xml).toContain("<link>https://give.vn/danh-muc/giao-duc</link>")
    expect(xml).toContain(
      '<atom:link href="https://give.vn/danh-muc/giao-duc/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).not.toContain("evil.example")
    expect(xml).not.toContain("\u0000")
    expect(xml).not.toContain("\u2014")
    expect(xml).not.toContain("0912345678")
    expect(xml).not.toContain("donor@example.com")
    expect(xml).not.toContain("19036543210012")
    expect(containsGvCode(xml)).toBe(false)
    expect(xml).not.toContain("INVALID_SLUG")
    expect(xml).not.toContain("Trùng lặp")
    // HTML inside <description> is double-escaped so RSS readers never render raw markup
    expect(xml).toContain("&amp;lt;b&amp;gt;Hỗ trợ&amp;lt;/b&amp;gt;")
    expect(xml).toContain("<category>Giáo dục</category>")
    expect(xml).toContain("<category>Từ thiện</category>")
    expect((xml.match(/<item>/g) ?? []).length).toBe(30)
    expect(xml.endsWith("</channel>\n</rss>\n")).toBe(true)
  })

  it("builds valid JSON Feed 1.1 with RFC 3339 timestamps, origin sanitization, Decree 13 masking, dedupe, and 30-item cap", () => {
    const items: CategoryCampaignFeedInput[] = [
      {
        slug: "xay-truong-ban-may",
        title: "Xây trường Bản Mây & gọi 0912345678 mã GVCD6789",
        summary: "Gửi email donor@example.com hoặc STK 19036543210012 cho 120 học sinh.",
        type: "give",
        goalAmount: 120_000_000,
        publishedAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-29T12:00:00.000Z",
      },
      {
        slug: "xay-truong-ban-may",
        title: "Trùng lặp",
        type: "give",
      },
      ...Array.from({ length: 35 }, (_, idx) => ({
        slug: `sach-vung-cao-${idx + 1}`,
        title: `Tủ sách vùng cao ${idx + 1}`,
        type: "back" as const,
        goalAmount: 25_000_000,
        publishedAt: "2026-12-15T00:00:00.000Z",
      })),
    ]

    const rawJson = buildCategoryJsonFeedJson(EDUCATION_CATEGORY, items, "javascript:alert(1)")
    expect(rawJson.endsWith("\n")).toBe(true)
    const doc = JSON.parse(rawJson) as JsonFeedDocument

    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(doc.home_page_url).toBe("https://give.vn/danh-muc/giao-duc")
    expect(doc.feed_url).toBe("https://give.vn/danh-muc/giao-duc/feed.json")
    expect(doc.language).toBe("vi")
    expect(doc.items).toHaveLength(30)

    const first = doc.items[0]
    expect(first.id).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(first.url).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(first.date_published).toBe("2026-12-20T00:00:00.000Z")
    expect(first.date_modified).toBe("2026-12-29T12:00:00.000Z")
    expect(first.tags).toEqual(["Giáo dục", "Từ thiện"])
    expect(first.title).not.toContain("0912345678")
    expect(containsGvCode(JSON.stringify(doc))).toBe(false)
    expect(JSON.stringify(doc)).not.toContain("donor@example.com")
    expect(JSON.stringify(doc)).not.toContain("19036543210012")
    expect(JSON.stringify(doc)).not.toContain("\u2014")
    expect(detectTextPiiKinds(first.title)).toEqual([])
    expect(detectTextPiiKinds(first.content_text)).toEqual([])
  })

  it("stays 100% pure client-safe with zero server/DB/AI imports", () => {
    const source = readFileSync(join(SRC, "lib", "category-feeds.ts"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toContain("server-only")
    expect(codeOnly).not.toContain("@/server/")
    expect(codeOnly).not.toContain("node:")
    expect(codeOnly).not.toContain("@/lib/supabase")
    expect(codeOnly).not.toContain("@/lib/category-hubs")
    expect(codeOnly).not.toContain("@ai-sdk/")
    expect(codeOnly).not.toContain('from "ai"')
    expect(codeOnly).not.toContain("\u2014")
  })
})
