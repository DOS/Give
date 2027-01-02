import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildCampaignUpdatesJsonFeed,
  buildCampaignUpdatesJsonFeedJson,
  buildCampaignUpdatesRssXml,
  CAMPAIGN_UPDATES_FEED_CACHE_CONTROL,
  CAMPAIGN_UPDATES_FEED_LIMIT,
  CAMPAIGN_UPDATES_JSON_FEED_CONTENT_TYPE,
  CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS,
  CAMPAIGN_UPDATES_JSON_FEED_HEADERS,
  CAMPAIGN_UPDATES_RSS_CONTENT_TYPE,
  CAMPAIGN_UPDATES_RSS_ERROR_HEADERS,
  CAMPAIGN_UPDATES_RSS_HEADERS,
  campaignUpdatesFeedDescription,
  campaignUpdatesFeedTitle,
  campaignUpdatesJsonFeedPath,
  campaignUpdatesRssFeedPath,
  isValidCampaignFeedSlug,
  selectPublicUpdatesForFeed,
  type CampaignUpdateFeedItem,
  type CampaignUpdatesFeedMeta,
} from "@/lib/campaign-updates-feeds"
import { containsGvCode } from "@/lib/give-share-origin"
import { JSON_FEED_VERSION, type JsonFeedDocument } from "@/lib/json-feed"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")

const SAMPLE_CAMPAIGN: CampaignUpdatesFeedMeta = {
  id: "camp-1111",
  slug: "xay-truong-ban-may",
  title: "Xây trường Bản Mây",
  summary: "Dựng lớp học kiên cố cho học sinh vùng cao minh bạch từng đồng.",
  type: "give",
}

describe("campaign-updates-feeds pure RSS 2.0 & JSON Feed 1.1 builders (Give v138A, DOS/Give#1803)", () => {
  it("exposes strict CDN-cached and fail-closed no-store headers matching global feeds", () => {
    expect(CAMPAIGN_UPDATES_FEED_LIMIT).toBe(30)
    expect(CAMPAIGN_UPDATES_FEED_CACHE_CONTROL).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(CAMPAIGN_UPDATES_RSS_CONTENT_TYPE).toBe("application/rss+xml; charset=utf-8")
    expect(CAMPAIGN_UPDATES_JSON_FEED_CONTENT_TYPE).toBe("application/feed+json; charset=utf-8")

    expect(CAMPAIGN_UPDATES_RSS_HEADERS).toStrictEqual({
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(CAMPAIGN_UPDATES_JSON_FEED_HEADERS).toStrictEqual({
      "Content-Type": "application/feed+json; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, follow",
    })
    expect(CAMPAIGN_UPDATES_RSS_ERROR_HEADERS["Cache-Control"]).toBe("no-store")
    expect(CAMPAIGN_UPDATES_RSS_ERROR_HEADERS["X-Content-Type-Options"]).toBe("nosniff")
    expect(CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS["Cache-Control"]).toBe("no-store")
    expect(CAMPAIGN_UPDATES_JSON_FEED_ERROR_HEADERS["X-Content-Type-Options"]).toBe("nosniff")
  })

  it("validates campaign slugs strictly when building paths and documents", () => {
    expect(isValidCampaignFeedSlug("xay-truong-ban-may")).toBe(true)
    expect(campaignUpdatesRssFeedPath("xay-truong-ban-may")).toBe("/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml")
    expect(campaignUpdatesJsonFeedPath("xay-truong-ban-may")).toBe("/chien-dich/xay-truong-ban-may/cap-nhat/feed.json")

    for (const badSlug of ["", "UpperCase", "bad--slug", "-leading", "../admin", "a".repeat(81), "slug/extra"]) {
      expect(isValidCampaignFeedSlug(badSlug), badSlug).toBe(false)
      expect(campaignUpdatesRssFeedPath(badSlug), badSlug).toBeNull()
      expect(campaignUpdatesJsonFeedPath(badSlug), badSlug).toBeNull()
      expect(() => buildCampaignUpdatesRssXml({ slug: badSlug, title: "X" }, [], "https://give.vn")).toThrow(
        /Invalid campaign slug/
      )
      expect(() => buildCampaignUpdatesJsonFeed({ slug: badSlug, title: "X" }, [], "https://give.vn")).toThrow(
        /Invalid campaign slug/
      )
    }
  })

  it("generates neutral, Decree-13-safe titles and descriptions with zero U+2014 em-dashes", () => {
    const title = campaignUpdatesFeedTitle("Xây trường gọi 0912345678 mã GVAB2345")
    expect(title).toContain("Xây trường")
    expect(title).not.toContain("0912345678")
    expect(title).not.toContain("\u2014")
    expect(containsGvCode(title)).toBe(false)
    expect(detectTextPiiKinds(title)).toEqual([])

    const fallbackDesc = campaignUpdatesFeedDescription({ title: "Xây trường Bản Mây", summary: null })
    expect(fallbackDesc).toContain("Xây trường Bản Mây")
    expect(fallbackDesc).toContain("0% phí nền tảng")
    expect(fallbackDesc).not.toContain("\u2014")

    const scrubbedDesc = campaignUpdatesFeedDescription({
      title: "Xây trường Bản Mây",
      summary: "Liên hệ donor@example.com hoặc STK 19036543210012 CCCD 001234567890 GVCD6789",
    })
    expect(scrubbedDesc).not.toContain("donor@example.com")
    expect(scrubbedDesc).not.toContain("19036543210012")
    expect(scrubbedDesc).not.toContain("001234567890")
    expect(containsGvCode(scrubbedDesc)).toBe(false)
    expect(detectTextPiiKinds(scrubbedDesc)).toEqual([])
  })

  it("strictly filters out backers-only, locked, redacted, unpublished, duplicate, invalid-ID, and cross-campaign updates", () => {
    const updates: CampaignUpdateFeedItem[] = [
      {
        id: "upd-public-1",
        campaign_id: "camp-1111",
        title: "Công khai cũ",
        body: "Nội dung 1",
        visibility: "public",
        published_at: "2026-12-01T00:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
        locked: false,
      },
      {
        id: "upd-public-2",
        campaign_id: "camp-1111",
        title: "Công khai mới",
        body: "Nội dung 2",
        visibility: "public",
        published_at: "2026-12-10T00:00:00.000Z",
        created_at: "2026-12-10T00:00:00.000Z",
        locked: false,
      },
      // Duplicate ID must be dropped
      {
        id: "upd-public-2",
        campaign_id: "camp-1111",
        title: "Trùng lặp",
        body: "Không được xuất hiện",
        visibility: "public",
        published_at: "2026-12-20T00:00:00.000Z",
      },
      // Backers-only (even if unlocked/with body!) must be excluded
      {
        id: "upd-backers-1",
        campaign_id: "camp-1111",
        title: "Bí mật người ủng hộ",
        body: "Nội dung nội bộ không được công khai",
        visibility: "backers",
        published_at: "2026-12-15T00:00:00.000Z",
        locked: false,
      },
      // Locked public flag anomaly must fail closed
      {
        id: "upd-locked-anomaly",
        campaign_id: "camp-1111",
        title: "Đang khóa",
        body: "Không được lộ",
        visibility: "public",
        published_at: "2026-12-15T00:00:00.000Z",
        locked: true,
      },
      // Redacted null body must fail closed
      {
        id: "upd-null-body",
        campaign_id: "camp-1111",
        title: "Body null",
        body: null,
        visibility: "public",
        published_at: "2026-12-15T00:00:00.000Z",
        locked: false,
      },
      // Unpublished draft must be dropped
      {
        id: "upd-draft",
        campaign_id: "camp-1111",
        title: "Nháp",
        body: "Chưa đăng",
        visibility: "public",
        published_at: null,
        locked: false,
      },
      // Invalid update ID must be dropped
      {
        id: "../evil#frag",
        campaign_id: "camp-1111",
        title: "ID độc hại",
        body: "Bỏ qua",
        visibility: "public",
        published_at: "2026-12-15T00:00:00.000Z",
        locked: false,
      },
      // Cross-campaign row must be dropped
      {
        id: "upd-other-campaign",
        campaign_id: "camp-9999",
        title: "Chiến dịch khác",
        body: "Không được lộ",
        visibility: "public",
        published_at: "2026-12-15T00:00:00.000Z",
        locked: false,
      },
    ]

    const selected = selectPublicUpdatesForFeed(updates, { campaignId: "camp-1111" })
    expect(selected.map((u) => u.id)).toEqual(["upd-public-2", "upd-public-1"])
  })

  it("builds valid RSS 2.0 XML with atom:self, double-escaped HTML, Decree 13 masking, origin sanitization, and 30-item cap", () => {
    const updates: CampaignUpdateFeedItem[] = [
      {
        id: "upd-1",
        campaign_id: "camp-1111",
        title: "Cập nhật <tiến độ> & gọi 0912345678 mã GVAB2345\u0000",
        body: "<b>Đã nhận</b> 125.000.000 ₫ qua donor@example.com, STK 19036543210012, CCCD 001234567890.",
        visibility: "public",
        published_at: "2026-12-20T09:00:00.000Z",
        created_at: "2026-12-20T08:00:00.000Z",
        locked: false,
      },
      {
        id: "upd-backers-secret",
        campaign_id: "camp-1111",
        title: "Nội bộ nhà hảo tâm",
        body: "Tuyệt mật",
        visibility: "backers",
        published_at: "2026-12-21T09:00:00.000Z",
        locked: true,
      },
      ...Array.from({ length: 35 }, (_, idx) => ({
        id: `upd-bulk-${idx + 1}`,
        campaign_id: "camp-1111",
        title: `Nhật ký ngày ${idx + 1}`,
        body: `Đã hoàn thiện hạng mục ${idx + 1}.`,
        visibility: "public" as const,
        published_at: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
        locked: false,
      })),
    ]

    const xml = buildCampaignUpdatesRssXml(SAMPLE_CAMPAIGN, updates, "https://evil.example/steal")

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">')
    expect(xml).toContain("<link>https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat</link>")
    expect(xml).toContain(
      '<atom:link href="https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).toContain(
      '<guid isPermaLink="true">https://give.vn/chien-dich/xay-truong-ban-may#cap-nhat-upd-1</guid>'
    )
    expect(xml).toContain(
      '<guid isPermaLink="true">https://give.vn/chien-dich/xay-truong-ban-may#cap-nhat-upd-bulk-15</guid>'
    )
    expect(xml).not.toContain("evil.example")
    expect(xml).not.toContain("\u0000")
    expect(xml).not.toContain("\u2014")
    expect(xml).not.toContain("Nội bộ nhà hảo tâm")
    expect(xml).not.toContain("Tuyệt mật")
    expect(xml).not.toContain("0912345678")
    expect(xml).not.toContain("donor@example.com")
    expect(xml).not.toContain("19036543210012")
    expect(xml).not.toContain("001234567890")
    expect(containsGvCode(xml)).toBe(false)
    expect(detectTextPiiKinds(xml)).toEqual([])
    // Preserves grouped VND amount
    expect(xml).toContain("125.000.000 ₫")
    // HTML inside <description> is double-escaped
    expect(xml).toContain("&amp;lt;b&amp;gt;Đã nhận&amp;lt;/b&amp;gt;")
    expect(xml).toContain("<category>Cập nhật tiến độ</category>")
    expect(xml).toContain("<category>Từ thiện</category>")
    expect((xml.match(/<item>/g) ?? []).length).toBe(30)
    expect(xml.endsWith("</channel>\n</rss>\n")).toBe(true)
  })

  it("omits lastBuildDate when there are zero public updates", () => {
    const xml = buildCampaignUpdatesRssXml(SAMPLE_CAMPAIGN, [], "https://give.vn")
    expect(xml).not.toContain("<item>")
    expect(xml).not.toContain("<lastBuildDate>")
    expect(xml).toContain("<title>Cập nhật: Xây trường Bản Mây · Give.vn</title>")
  })

  it("builds valid JSON Feed 1.1 with RFC 3339 timestamps, origin sanitization, Decree 13 masking, and 30-item cap", () => {
    const updates: CampaignUpdateFeedItem[] = [
      {
        id: "upd-1",
        campaign_id: "camp-1111",
        title: "Hoàn thành móng & gọi 0912345678 mã GVCD6789",
        body: "Chi 125.000.000 ₫. Liên hệ email donor@example.com hoặc STK 19036543210012 CCCD 001234567890.",
        visibility: "public",
        published_at: "2026-12-20T09:00:00.000Z",
        created_at: "2026-12-20T08:00:00.000Z",
        locked: false,
      },
      {
        id: "upd-backers-1",
        campaign_id: "camp-1111",
        title: "Riêng tư",
        body: "Không công khai",
        visibility: "backers",
        published_at: "2026-12-25T09:00:00.000Z",
        locked: true,
      },
      ...Array.from({ length: 35 }, (_, idx) => ({
        id: `upd-bulk-${idx + 1}`,
        campaign_id: "camp-1111",
        title: `Tiến độ đợt ${idx + 1}`,
        body: `Hoàn tất bước ${idx + 1}.`,
        visibility: "public" as const,
        published_at: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
        locked: false,
      })),
    ]

    const rawJson = buildCampaignUpdatesJsonFeedJson(
      { ...SAMPLE_CAMPAIGN, type: "back" },
      updates,
      "javascript:alert(1)"
    )
    expect(rawJson.endsWith("\n")).toBe(true)
    const doc = JSON.parse(rawJson) as JsonFeedDocument

    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(doc.home_page_url).toBe("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat")
    expect(doc.feed_url).toBe("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat/feed.json")
    expect(doc.language).toBe("vi")
    expect(doc.items).toHaveLength(30)

    const first = doc.items[0]
    expect(first.id).toBe("https://give.vn/chien-dich/xay-truong-ban-may#cap-nhat-upd-1")
    expect(first.url).toBe("https://give.vn/chien-dich/xay-truong-ban-may#cap-nhat-upd-1")
    expect(doc.items[15].url).toContain("https://give.vn/chien-dich/xay-truong-ban-may#cap-nhat-upd-bulk-")
    expect(first.date_published).toBe("2026-12-20T09:00:00.000Z")
    expect(first.tags).toEqual(["Cập nhật tiến độ", "Dự án sáng tạo"])
    expect(first.content_text).toContain("125.000.000 ₫")
    expect(rawJson).not.toContain("Riêng tư")
    expect(rawJson).not.toContain("0912345678")
    expect(rawJson).not.toContain("donor@example.com")
    expect(rawJson).not.toContain("19036543210012")
    expect(rawJson).not.toContain("001234567890")
    expect(rawJson).not.toContain("\u2014")
    expect(containsGvCode(rawJson)).toBe(false)
    expect(detectTextPiiKinds(first.title)).toEqual([])
    expect(detectTextPiiKinds(first.content_text)).toEqual([])
  })

  it("stays 100% pure client-safe with zero server/DB/AI imports, zero U+2014, and zero regex lookbehinds", () => {
    const source = readFileSync(join(SRC, "lib", "campaign-updates-feeds.ts"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toContain("server-only")
    expect(codeOnly).not.toContain("@/server/")
    expect(codeOnly).not.toContain("node:")
    expect(codeOnly).not.toContain("@/lib/supabase")
    expect(codeOnly).not.toContain("@ai-sdk/")
    expect(codeOnly).not.toContain('from "ai"')
    expect(codeOnly).not.toContain("\u2014")
    expect(codeOnly).not.toMatch(/\(\?<[=!]/)
  })
})
