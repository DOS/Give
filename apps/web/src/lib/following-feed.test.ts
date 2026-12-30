import { describe, expect, it, vi } from "vitest"

import type { CampaignStatus, Db } from "@/lib/campaigns"
import {
  CLOSING_SOON_DAYS,
  countFollowingByStatus,
  filterFollowingCampaigns,
  FOLLOWING_UPDATES_CONCURRENCY,
  FOLLOWING_UPDATES_MAX_CAMPAIGNS,
  FOLLOWING_UPDATES_MAX_ITEMS,
  followingHref,
  isClosingSoon,
  loadFollowingImpactReportIds,
  loadFollowingUpdatesStream,
  parseFollowingStatusFilter,
  plainTextExcerpt,
  truncatePlainText,
  safeFollowingUpdateHref,
} from "@/lib/following-feed"
import type { FollowedCampaign } from "@/lib/follows"
import { fakeDb, op, type Call } from "@/test/fake-db"

function uuid(n: number): string {
  const hex = n.toString(16).padStart(12, "0")
  return `11111111-1111-4111-8111-${hex}`
}

function makeCampaign(overrides: Partial<FollowedCampaign> & { campaign_id: string; slug: string }): FollowedCampaign {
  return {
    type: "give",
    title: `Chiến dịch ${overrides.slug}`,
    summary: null,
    status: "live",
    goal_amount: 50_000_000,
    starts_at: "2026-11-01T00:00:00Z",
    ends_at: "2026-12-31T00:00:00Z",
    prelaunch_public: false,
    cover_storage_path: null,
    cover_alt: null,
    organizer_display_name: "Quỹ Bản Mây",
    organizer_handle: "quy-ban-may",
    organizer_verification_status: "verified",
    received_amount: 10_000_000,
    followed_at: "2026-12-01T00:00:00Z",
    has_supported: false,
    ...overrides,
  }
}

describe("URL status filter helpers", () => {
  it("accepts only allowlisted status values and falls back to all for anything else", () => {
    expect(parseFollowingStatusFilter({})).toBe("all")
    expect(parseFollowingStatusFilter({ status: "all" })).toBe("all")
    expect(parseFollowingStatusFilter({ status: "live" })).toBe("live")
    expect(parseFollowingStatusFilter({ status: " prelaunch " })).toBe("prelaunch")
    expect(parseFollowingStatusFilter({ status: ["ended", "live"] })).toBe("ended")

    // Security: reject tampered/open-redirect values
    expect(parseFollowingStatusFilter({ status: "https://evil.test" })).toBe("all")
    expect(parseFollowingStatusFilter({ status: "//evil.test/steal" })).toBe("all")
    expect(parseFollowingStatusFilter({ status: "../admin" })).toBe("all")
    expect(parseFollowingStatusFilter({ status: "draft" })).toBe("all")
    expect(parseFollowingStatusFilter({ status: "__proto__" })).toBe("all")
  })

  it("builds canonical internal /quan-ly/theo-doi URLs safe for requireSession", () => {
    expect(followingHref("all")).toBe("/quan-ly/theo-doi")
    expect(followingHref("live")).toBe("/quan-ly/theo-doi?status=live")
    expect(followingHref("prelaunch")).toBe("/quan-ly/theo-doi?status=prelaunch")
    expect(followingHref("ended")).toBe("/quan-ly/theo-doi?status=ended")
    // Defensive cast check
    expect(followingHref("https://evil.test" as never)).toBe("/quan-ly/theo-doi")
  })
})

describe("campaign status filtering & counting", () => {
  const now = new Date("2026-12-08T00:00:00Z")
  const live = makeCampaign({ campaign_id: uuid(1), slug: "live-1", status: "live" })
  const prelaunchPublic = makeCampaign({
    campaign_id: uuid(2),
    slug: "prelaunch-1",
    status: "approved",
    prelaunch_public: true,
    starts_at: "2026-12-20T00:00:00Z",
  })
  const prelaunchPrivate = makeCampaign({
    campaign_id: uuid(3),
    slug: "prelaunch-2",
    status: "approved",
    prelaunch_public: false,
    starts_at: null,
  })
  const settling = makeCampaign({ campaign_id: uuid(4), slug: "settling-1", status: "settling" })
  const succeeded = makeCampaign({ campaign_id: uuid(5), slug: "succeeded-1", status: "succeeded" })
  const failed = makeCampaign({ campaign_id: uuid(6), slug: "failed-1", status: "failed" })
  const closed = makeCampaign({ campaign_id: uuid(7), slug: "closed-1", status: "closed" })
  const suspended = makeCampaign({ campaign_id: uuid(8), slug: "suspended-1", status: "suspended" })
  const cancelled = makeCampaign({ campaign_id: uuid(9), slug: "cancelled-1", status: "cancelled" })
  const all = [live, prelaunchPublic, prelaunchPrivate, settling, succeeded, failed, closed, suspended, cancelled]

  it("counts and filters live, prelaunch, ended, and all buckets accurately", () => {
    expect(countFollowingByStatus(all, now)).toEqual({
      all: 9,
      live: 1,
      prelaunch: 2,
      ended: 4,
    })

    expect(filterFollowingCampaigns(all, "all", now)).toHaveLength(9)
    expect(filterFollowingCampaigns(all, "live", now).map((c) => c.slug)).toEqual(["live-1"])
    expect(filterFollowingCampaigns(all, "prelaunch", now).map((c) => c.slug)).toEqual(["prelaunch-1", "prelaunch-2"])
    expect(filterFollowingCampaigns(all, "ended", now).map((c) => c.slug)).toEqual([
      "settling-1",
      "succeeded-1",
      "failed-1",
      "closed-1",
    ])
  })
})

describe("isClosingSoon", () => {
  const now = new Date("2026-12-08T12:00:00Z")

  it("returns true only for live campaigns with valid future ends_at within 7 days", () => {
    expect(CLOSING_SOON_DAYS).toBe(7)
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-08T12:00:01Z" }, now)).toBe(true)
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-11T12:00:00Z" }, now)).toBe(true)
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-15T12:00:00Z" }, now)).toBe(true) // exactly 7d
  })

  it("returns false when >7 days away, expired, malformed, or non-live", () => {
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-15T12:00:01Z" }, now)).toBe(false)
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-08T12:00:00Z" }, now)).toBe(false)
    expect(isClosingSoon({ status: "live", ends_at: "2026-12-07T00:00:00Z" }, now)).toBe(false)
    expect(isClosingSoon({ status: "live", ends_at: null }, now)).toBe(false)
    expect(isClosingSoon({ status: "live", ends_at: "not-a-date" }, now)).toBe(false)

    const nonLive: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "settling",
      "succeeded",
      "failed",
      "closed",
      "suspended",
      "cancelled",
    ]
    for (const status of nonLive) {
      expect(isClosingSoon({ status, ends_at: "2026-12-10T12:00:00Z" }, now)).toBe(false)
    }
  })
})

describe("safeFollowingUpdateHref", () => {
  it("validates both slug (SLUG_PATTERN) and update UUID", () => {
    const id = uuid(42)
    expect(safeFollowingUpdateHref("bep-am-vung-cao", id)).toBe(`/chien-dich/bep-am-vung-cao#cap-nhat-${id}`)

    expect(safeFollowingUpdateHref("javascript:alert(1)", id)).toBeNull()
    expect(safeFollowingUpdateHref("../admin", id)).toBeNull()
    expect(safeFollowingUpdateHref("Upper-Case", id)).toBeNull()
    expect(safeFollowingUpdateHref("a".repeat(81), id)).toBeNull()
    expect(safeFollowingUpdateHref("bep-am-vung-cao", "not-a-uuid")).toBeNull()
    expect(safeFollowingUpdateHref("bep-am-vung-cao", `${id}" onclick="alert(1)`)).toBeNull()
  })
})

describe("plainTextExcerpt", () => {
  it("strips Markdown formatting, links, images, and raw HTML safely while preserving Vietnamese text", () => {
    const raw = [
      "# Cập nhật đợt 1",
      "",
      "Chúng tôi đã **trao 100 phần quà** cho *các em nhỏ* tại [Bản Mây](https://example.com)!",
      "![Ảnh ẩn](https://tracker.evil/pixel.png)",
      "> Ghi chú: mã `give_campaign_id` vẫn giữ nguyên.",
      "- Gạo: ~~400kg~~ 500kg",
      "1. Sách giáo khoa: 200 bộ",
      "---",
      '<script>alert("xss")</script><img src=x onerror=alert(1)><b>Cảm ơn mọi người!</b>',
      "```ts\nconst ok = true\n```",
    ].join("\n")

    const excerpt = plainTextExcerpt(raw, 400)
    expect(excerpt).toContain("Cập nhật đợt 1")
    expect(excerpt).toContain("trao 100 phần quà")
    expect(excerpt).toContain("các em nhỏ")
    expect(excerpt).toContain("Bản Mây")
    expect(excerpt).toContain("give_campaign_id")
    expect(excerpt).toContain("Cảm ơn mọi người!")
    expect(excerpt).not.toContain("https://example.com")
    expect(excerpt).not.toContain("tracker.evil")
    expect(excerpt).not.toContain("Ảnh ẩn")
    expect(excerpt).not.toContain("<script")
    expect(excerpt).not.toContain("alert(")
    expect(excerpt).not.toContain("<img")
    expect(excerpt).not.toContain("<b>")
    expect(excerpt).not.toContain("**")
    expect(excerpt).not.toContain("~~")
    expect(excerpt).not.toContain("```")
  })

  it("truncates cleanly at word boundary without splitting emojis", () => {
    const text = "Chiến dịch bếp ấm vùng cao đã hoàn thành giai đoạn một với nhiều yêu thương ❤️❤️❤️ tiếp theo."
    const out = plainTextExcerpt(text, 40)
    expect(Array.from(out).length).toBeLessThanOrEqual(40)
    expect(out.endsWith("…")).toBe(true)
    expect(out).not.toContain("\uFFFD")

    // Exact emoji boundary test
    const emojiHeavy = "🎉".repeat(30)
    const truncatedEmoji = plainTextExcerpt(emojiHeavy, 10)
    expect(Array.from(truncatedEmoji).length).toBe(10)
    expect(truncatedEmoji.endsWith("…")).toBe(true)
    expect(truncatedEmoji).not.toContain("\uFFFD")
  })

  it("returns empty string for null, undefined, or whitespace", () => {
    expect(plainTextExcerpt(null)).toBe("")
    expect(plainTextExcerpt(undefined)).toBe("")
    expect(plainTextExcerpt("   \n\t  ")).toBe("")
  })

  it("handles javascript: links, GFM autolinks, multi-line tags, script whitespace, unclosed comments, and >4000 char bodies", () => {
    const raw = [
      "[Xem sao kê](javascript:alert(1)) tại <https://give.vn>.",
      '<div\n class="x">Nội dung</div>',
      "<script>steal()</script >",
      "<!-- unclosed comment tail should be dropped",
    ].join("\n")
    const out = plainTextExcerpt(raw, 220)
    expect(out).toBe("Xem sao kê tại https://give.vn. Nội dung")

    const huge = `${"Đoạn cập nhật dài ".repeat(300)}END_MARKER`
    expect(huge.length).toBeGreaterThan(4000)
    const truncated = plainTextExcerpt(huge, 80)
    expect(Array.from(truncated).length).toBeLessThanOrEqual(80)
    expect(truncated.endsWith("…")).toBe(true)
    expect(truncated).not.toContain("END_MARKER")

    // ReDoS regression guard: unclosed link/image with 500 chars must finish in linear time
    const start = Date.now()
    const unclosedLink = plainTextExcerpt(`[x](${"a".repeat(500)}`, 60)
    const unclosedImg = plainTextExcerpt(`![x](${"a".repeat(500)}`, 60)
    expect(Date.now() - start).toBeLessThan(200)
    expect(unclosedLink.length).toBeLessThanOrEqual(60)
    expect(unclosedImg.length).toBeLessThanOrEqual(60)
    expect(plainTextExcerpt("[Give](https://en.wikipedia.org/wiki/Give_(charity))", 60)).toBe("Give")
  })

  it.each([
    // PII masks survive, with or without emphasis around them.
    ["Đã che SĐT ****1234 và ****5678", "Đã che SĐT ****1234 và ****5678"],
    ["SĐT 09****678, 0913****456 và 090***45", "SĐT 09****678, 0913****456 và 090***45"],
    ["Người nhận N*** V*** A***, email a***@gmail.com", "Người nhận N*** V*** A***, email a***@gmail.com"],
    ["(****) và SĐT: ****/****", "(****) và SĐT: ****/****"],
    ["**SĐT ****1234** và *TK ****5678*", "SĐT ****1234 và TK ****5678"],
    ["Số TK: ******1234** (đã che)", "Số TK: ****1234 (đã che)"],
    ["Số TK: *****1234*", "Số TK: ****1234"],
    ["**Người nhận: N*** V*** A*****", "Người nhận: N*** V*** A***"],
    ["*Người nhận N*** V****", "Người nhận N*** V***"],
    ["***SĐT ****1234***", "SĐT ****1234"],
    ["STK ***1234 (**đã đối soát**)", "STK ***1234 (đã đối soát)"],
    ['TK ***1234, số tiền "**5.000.000 đ**"', 'TK ***1234, số tiền "5.000.000 đ"'],
    ["TK ***6789 (*xem sao kê*)", "TK ***6789 (xem sao kê)"],
    ["- TK ***1234: 5.000.000 đ\n- Hộ nghèo (**20 hộ**)", "TK ***1234: 5.000.000 đ Hộ nghèo (20 hộ)"],
    ["TK ***1234 và ***5678", "TK ***1234 và ***5678"],
    ["**TK ***1234**", "TK ***1234"],
    ["*****1234**", "***1234"],
    // Emphasis.
    ["***Cảm ơn*** cả nhà, ***100 phần quà***!", "Cảm ơn cả nhà, 100 phần quà!"],
    ["***Nhóm A*** đã nhận", "Nhóm A đã nhận"],
    ["***50 phần***quà", "50 phầnquà"],
    ["*nghiêng **đậm*** và **đậm *nghiêng***", "nghiêng đậm và đậm nghiêng"],
    ["**đậm *nghiêng* đậm** rồi ***đậm** nghiêng*", "đậm nghiêng đậm rồi đậm nghiêng"],
    ["**hai\ndòng** xong", "hai dòng xong"],
    ["**Kích thước 3 * 4 m**", "Kích thước 3 * 4 m"],
    ["**Kinh phí:** 50.000.000 đ", "Kinh phí: 50.000.000 đ"],
    ["Mua 2 * 3 * 4 thùng, 50.000.000 đ, 30/12/2026.", "Mua 2 * 3 * 4 thùng, 50.000.000 đ, 30/12/2026."],
    ["- Gạo*\n- Mì*", "Gạo* Mì*"],
    // Emphasis around images and tags.
    ["**![a](https://x.test/a.png) Lễ trao quà**", "Lễ trao quà"],
    ["**Ảnh ![a](https://x.test/a.png)** xong", "Ảnh xong"],
    ["**[![a](https://x.test/a.png)](https://x.test)** xong", "xong"],
    ["**<u>Chú ý</u>** đã trao quà", "Chú ý đã trao quà"],
    ["![Ảnh [1]](https://x.test/a.png) xong", "xong"],
    ["[[Sao kê] đợt 1](https://give.vn/s)", "[Sao kê] đợt 1"],
    // Escaped punctuation is literal text.
    ["Ghi chú \\*quan trọng\\* và \\*\\*rất gấp\\*\\*", "Ghi chú *quan trọng* và **rất gấp**"],
    ["SĐT \\*\\*\\*\\*1234 và \\*\\*\\*\\*5678", "SĐT ****1234 và ****5678"],
    ["2026\\. Một năm đáng nhớ.", "2026. Một năm đáng nhớ."],
    // Content that only looks like a block marker or a link definition.
    ["**- 5.000.000 đ** phí vận chuyển", "- 5.000.000 đ phí vận chuyển"],
    ["**[Sao kê]**: https://give.vn/s\n\nĐã trao 50 phần quà", "[Sao kê]: https://give.vn/s Đã trao 50 phần quà"],
    ["[Cập nhật]: Đã trao 50 phần quà", "[Cập nhật]: Đã trao 50 phần quà"],
    ["Xem [sao kê][1]\n\n[1]: https://give.vn/sao-ke", "Xem sao kê"],
    ["**Tổng kết**\n[Sao kê]: https://give.vn/s", "Tổng kết [Sao kê]: https://give.vn/s"],
    ["Xem [sao kê][1]\n\n## Nguồn\n[1]: https://give.vn/s", "Xem sao kê Nguồn"],
    ['**"Áo ấm"**<br>Đã trao', '"Áo ấm" Đã trao'],
    ["Bắt đầu từ năm\n2025. Đến nay đã trao", "Bắt đầu từ năm 2025. Đến nay đã trao"],
    ["Liên hệ <hotro@give.vn> để biết thêm", "Liên hệ hotro@give.vn để biết thêm"],
    ["> ```\n> STK 123\n> ```\n\nĐã trao quà", "STK 123 Đã trao quà"],
    ["## 1. Kết quả\n\n1. Gạo", "1. Kết quả Gạo"],
  ])("strips %j to plain text (DOS/Give#1474)", (raw, expected) => {
    expect(plainTextExcerpt(raw, 280)).toBe(expected)
  })

  it("leaves an already truncated text unchanged", () => {
    const once = truncatePlainText(`- 5.000.000 đ *phí* ${"đã trao quà cho các em ".repeat(20)}`.trim(), 280)
    expect(once.startsWith("- 5.000.000 đ *phí* đã trao")).toBe(true)
    expect(once.endsWith("…")).toBe(true)
    expect(truncatePlainText(once, 280)).toBe(once)
  })

  it("never cuts a bare URL in half and drops image-only bodies", () => {
    const url = `https://give.vn/chien-dich/${"a".repeat(80)}`
    expect(plainTextExcerpt(`Xem tại ${url} nhé`, 60)).toBe("Xem tại…")
    expect(plainTextExcerpt(url, 60)).toBe("")
    expect(plainTextExcerpt(`Xem tại ${url} nhé`, 280)).toBe(`Xem tại ${url} nhé`)
    expect(plainTextExcerpt("![Ảnh](https://x.test/a.png)")).toBe("")
    expect(plainTextExcerpt("**![Ảnh](https://x.test/a.png)**")).toBe("")
  })

  it("stays fast on adversarial delimiter runs", () => {
    const start = Date.now()
    for (const unit of ["*", "*a", "**a ", "***a", "*a **b", "[", "_a", "`", "****1", "***123 "]) {
      plainTextExcerpt(unit.repeat(4000), 280)
    }
    expect(Date.now() - start).toBeLessThan(2000)
  })
})

describe("loadFollowingUpdatesStream", () => {
  it("queries only isPublicStatus campaigns, enforces top-20 cap and chunk concurrency <= 5, and isolates failures", async () => {
    const nonPublic: FollowedCampaign[] = [
      makeCampaign({ campaign_id: uuid(901), slug: "prelaunch-a", status: "approved", prelaunch_public: true }),
      makeCampaign({ campaign_id: uuid(902), slug: "draft-a", status: "draft" }),
      makeCampaign({ campaign_id: uuid(903), slug: "suspended-a", status: "suspended" }),
      makeCampaign({ campaign_id: uuid(904), slug: "cancelled-a", status: "cancelled" }),
    ]
    const publicCampaigns: FollowedCampaign[] = Array.from({ length: 24 }, (_, idx) =>
      makeCampaign({
        campaign_id: uuid(idx + 1),
        slug: `pub-${idx + 1}`,
        status: idx % 3 === 0 ? "closed" : "live",
      })
    )
    // Put non-public campaigns first to confirm they are skipped before slicing top 20.
    const allFollowed = [...nonPublic, ...publicCampaigns]

    let inFlight = 0
    let maxInFlight = 0
    const queriedIds: string[] = []
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)

    const db = {
      rpc: vi.fn(async (fn: string, args: { p_campaign_id: string }) => {
        expect(fn).toBe("list_campaign_updates_for_viewer")
        queriedIds.push(args.p_campaign_id)
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((r) => setTimeout(r, 5))
        inFlight -= 1

        // Fail campaign #2 and #7 to verify Promise.allSettled fail-isolation
        if (args.p_campaign_id === uuid(2) || args.p_campaign_id === uuid(7)) {
          return { data: null, error: { code: "57014", message: "statement timeout" } }
        }

        const idx = Number.parseInt(args.p_campaign_id.slice(-12), 16)
        return {
          data: [
            {
              id: uuid(1000 + idx),
              campaign_id: args.p_campaign_id,
              title: `Cập nhật ${idx}`,
              body: `Nội dung **công khai** cho chiến dịch ${idx}.`,
              visibility: "public",
              published_at: `2026-12-${String(Math.min(idx, 28)).padStart(2, "0")}T10:00:00Z`,
              created_at: `2026-12-${String(Math.min(idx, 28)).padStart(2, "0")}T10:00:00Z`,
              locked: false,
            },
          ],
          error: null,
        }
      }),
    } as unknown as Db

    const result = await loadFollowingUpdatesStream(db, allFollowed)
    warnSpy.mockRestore()

    expect(result.totalPublicCampaignCount).toBe(24)
    expect(result.scannedCampaignCount).toBe(FOLLOWING_UPDATES_MAX_CAMPAIGNS)
    expect(result.failedCampaignCount).toBe(2)
    expect(queriedIds).toHaveLength(FOLLOWING_UPDATES_MAX_CAMPAIGNS)
    expect(maxInFlight).toBeLessThanOrEqual(FOLLOWING_UPDATES_CONCURRENCY)
    expect(maxInFlight).toBe(FOLLOWING_UPDATES_CONCURRENCY)

    // Non-public campaigns must NEVER be queried
    for (const c of nonPublic) {
      expect(queriedIds).not.toContain(c.campaign_id)
    }
    // Campaigns beyond top 20 (#21-#24) must NOT be queried
    expect(queriedIds).not.toContain(uuid(21))
    expect(queriedIds).not.toContain(uuid(24))

    // Output capped at 15 newest updates sorted DESC
    expect(result.updates).toHaveLength(FOLLOWING_UPDATES_MAX_ITEMS)
    expect(result.updates[0].title).toBe("Cập nhật 20")
    expect(result.updates[0].excerpt).toBe("Nội dung công khai cho chiến dịch 20.")
    expect(result.updates[0].href).toBe(`/chien-dich/pub-20#cap-nhat-${uuid(1020)}`)
  })

  it("never exposes body text for locked backers-only updates, skips drafts, and sorts ties by id DESC", async () => {
    const campaign = makeCampaign({ campaign_id: uuid(1), slug: "bep-am", status: "live" })
    const calls: Call[] = []
    const idLow = "00000000-0000-4000-8000-000000000001"
    const idHigh = "ffffffff-ffff-4fff-8fff-ffffffffffff"
    const idDraft = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const idUnlocked = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

    const db = fakeDb((call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: idLow,
              campaign_id: campaign.campaign_id,
              title: "Khóa backers (tie low)",
              // Even if body were non-null despite locked: true, defense-in-depth must suppress it.
              body: "TOP_SECRET_MUST_NEVER_APPEAR",
              visibility: "backers",
              published_at: "2026-12-07T10:00:00Z",
              created_at: "2026-12-07T10:00:00Z",
              locked: true,
            },
            {
              id: idHigh,
              campaign_id: campaign.campaign_id,
              title: "Công khai (tie high)",
              body: "Nội dung **công khai**",
              visibility: "public",
              published_at: "2026-12-07T10:00:00Z",
              created_at: "2026-12-07T10:00:00Z",
              locked: false,
            },
            {
              id: idUnlocked,
              campaign_id: campaign.campaign_id,
              title: "Backers đã mở khóa",
              body: "Cảm ơn bạn đã *ủng hộ*!",
              visibility: "backers",
              published_at: "2026-12-08T01:00:00+07:00", // = 2026-12-07T18:00:00Z (newest)
              created_at: "2026-12-08T01:00:00+07:00",
              locked: false,
            },
            {
              id: idDraft,
              campaign_id: campaign.campaign_id,
              title: "Bản nháp chưa đăng",
              body: "DRAFT_LEAK",
              visibility: "public",
              published_at: null,
              created_at: "2026-12-09T00:00:00Z",
              locked: false,
            },
          ],
        }
      }
      return undefined
    }, calls)

    const result = await loadFollowingUpdatesStream(db as unknown as Db, [campaign])
    expect(result.updates.map((u) => u.id)).toEqual([idUnlocked, idHigh, idLow])

    const unlocked = result.updates[0]
    expect(unlocked.visibility).toBe("backers")
    expect(unlocked.locked).toBe(false)
    expect(unlocked.excerpt).toBe("Cảm ơn bạn đã ủng hộ!")

    const locked = result.updates[2]
    expect(locked.visibility).toBe("backers")
    expect(locked.locked).toBe(true)
    expect(locked.excerpt).toBeNull()
    expect(locked.href).toBe(`/chien-dich/bep-am#cap-nhat-${idLow}`)
  })

  it("returns empty stream without calling DB when no public campaigns are followed", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls)
    const prelaunch = makeCampaign({
      campaign_id: uuid(1),
      slug: "sap-mo",
      status: "approved",
      prelaunch_public: true,
    })

    const result = await loadFollowingUpdatesStream(db as unknown as Db, [prelaunch])
    expect(result).toEqual({
      updates: [],
      scannedCampaignCount: 0,
      totalPublicCampaignCount: 0,
      failedCampaignCount: 0,
    })
    expect(calls).toHaveLength(0)
  })

  it("deduplicates duplicate campaigns and update ids, drops mismatched/blank rows, and locks null-body backers updates", async () => {
    const campaign = makeCampaign({ campaign_id: uuid(1), slug: "bep-am", status: "live" })
    const otherCampaignId = uuid(99)
    const validId = uuid(501)
    const nullBackersId = uuid(502)
    const blankTitleId = uuid(503)
    const mismatchedId = uuid(504)
    const calls: Call[] = []

    const db = fakeDb((call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: validId,
              campaign_id: campaign.campaign_id,
              title: "Hợp lệ",
              body: "Nội dung 1",
              visibility: "public",
              published_at: "2026-12-07T10:00:00Z",
              created_at: "2026-12-07T10:00:00Z",
              locked: false,
            },
            {
              // Duplicate update id must be skipped
              id: validId,
              campaign_id: campaign.campaign_id,
              title: "Trùng ID",
              body: "Nội dung trùng",
              visibility: "public",
              published_at: "2026-12-07T10:00:00Z",
              created_at: "2026-12-07T10:00:00Z",
              locked: false,
            },
            {
              // Backers update with locked: false but body: null must still be treated as locked
              id: nullBackersId,
              campaign_id: campaign.campaign_id,
              title: "Backers null body",
              body: null,
              visibility: "backers",
              published_at: "2026-12-06T10:00:00Z",
              created_at: "2026-12-06T10:00:00Z",
              locked: false,
            },
            {
              id: blankTitleId,
              campaign_id: campaign.campaign_id,
              title: "   ",
              body: "Blank title",
              visibility: "public",
              published_at: "2026-12-08T10:00:00Z",
              created_at: "2026-12-08T10:00:00Z",
              locked: false,
            },
            {
              id: mismatchedId,
              campaign_id: otherCampaignId,
              title: "Sai campaign_id",
              body: "Mismatched",
              visibility: "public",
              published_at: "2026-12-08T10:00:00Z",
              created_at: "2026-12-08T10:00:00Z",
              locked: false,
            },
          ],
        }
      }
      return undefined
    }, calls)

    // Duplicate campaign_id passed twice must only be queried once
    const result = await loadFollowingUpdatesStream(db as unknown as Db, [campaign, campaign])
    expect(calls).toHaveLength(1)
    expect(result.scannedCampaignCount).toBe(1)
    expect(result.totalPublicCampaignCount).toBe(1)
    expect(result.updates.map((u) => u.id)).toEqual([validId, nullBackersId])
    expect(result.updates[1].locked).toBe(true)
    expect(result.updates[1].excerpt).toBeNull()
  })

  it.each(["PGRST301", "PGRST303"])(
    "rethrows JWT rejection (%s) and short-circuits remaining fan-out chunks",
    async (code) => {
      const campaigns = Array.from({ length: 8 }, (_, idx) =>
        makeCampaign({ campaign_id: uuid(idx + 1), slug: `pub-${idx + 1}`, status: "live" })
      )
      const calls: Call[] = []
      const db = fakeDb(() => ({ error: { code, message: "JWT expired" } }), calls)

      await expect(loadFollowingUpdatesStream(db as unknown as Db, campaigns)).rejects.toMatchObject({ code })
      // Short-circuits after chunk 1 (5 calls), never issues chunk 2 (remaining 3)
      expect(calls).toHaveLength(FOLLOWING_UPDATES_CONCURRENCY)
    }
  )
})

describe("loadFollowingImpactReportIds", () => {
  it("queries only isPublicStatus campaigns and intersects results with allowed public IDs", async () => {
    const live = makeCampaign({ campaign_id: uuid(1), slug: "live-1", status: "live" })
    const closed = makeCampaign({ campaign_id: uuid(2), slug: "closed-1", status: "closed" })
    const prelaunch = makeCampaign({
      campaign_id: uuid(3),
      slug: "prelaunch-1",
      status: "approved",
      prelaunch_public: true,
    })
    const suspended = makeCampaign({ campaign_id: uuid(4), slug: "suspended-1", status: "suspended" })
    const calls: Call[] = []

    const db = fakeDb((call) => {
      if (call.target === "campaign_impact_reports") {
        return {
          data: [
            { campaign_id: closed.campaign_id },
            // Even if DB/mock returned a non-public ID, it must be stripped.
            { campaign_id: prelaunch.campaign_id },
          ],
        }
      }
      return undefined
    }, calls)

    const ids = await loadFollowingImpactReportIds(db as unknown as Db, [live, closed, prelaunch, suspended])
    expect(ids).toEqual(new Set([closed.campaign_id]))
    expect(calls).toHaveLength(1)
    expect(op(calls[0], "in")).toEqual(["campaign_id", [live.campaign_id, closed.campaign_id]])
  })

  it("skips DB when there are no public followed campaigns and degrades cleanly on query error", async () => {
    const calls: Call[] = []
    const prelaunch = makeCampaign({ campaign_id: uuid(1), slug: "pre-1", status: "approved" })
    const dbEmpty = fakeDb(() => ({ data: [] }), calls)
    expect(await loadFollowingImpactReportIds(dbEmpty as unknown as Db, [prelaunch])).toEqual(new Set())
    expect(calls).toHaveLength(0)

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const closed = makeCampaign({ campaign_id: uuid(2), slug: "closed-1", status: "closed" })
    const dbErr = fakeDb(() => ({ error: { code: "57014", message: "timeout" } }))
    expect(await loadFollowingImpactReportIds(dbErr as unknown as Db, [closed])).toEqual(new Set())
    warnSpy.mockRestore()
  })

  it.each(["PGRST301", "PGRST303"])("rethrows JWT rejection (%s) instead of swallowing it", async (code) => {
    const closed = makeCampaign({ campaign_id: uuid(2), slug: "closed-1", status: "closed" })
    const dbJwt = fakeDb(() => ({ error: { code, message: "JWT expired" } }))
    await expect(loadFollowingImpactReportIds(dbJwt as unknown as Db, [closed])).rejects.toMatchObject({ code })
  })
})
