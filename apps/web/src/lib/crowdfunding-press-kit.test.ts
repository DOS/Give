import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildCrowdfundingPressKit,
  buildCrowdfundingPressKitBundle,
  buildCrowdfundingPressKitFilename,
  selectPressKitHighlightTiers,
  selectPressKitMilestones,
  type CrowdfundingPressKitInput,
  type CrowdfundingPressKitRawTierInput,
} from "./crowdfunding-press-kit"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const NOW = new Date("2026-12-16T10:00:00.000Z")

function sampleBackInput(overrides: Partial<CrowdfundingPressKitInput> = {}): CrowdfundingPressKitInput {
  return {
    title: "Kỳ Sử Đại Việt — Boardgame lịch sử thời Trần",
    slug: "ky-su-dai-viet-2027",
    type: "back",
    status: "live",
    summary: "Bộ boardgame chiến thuật tái hiện hào khí Đông A với 120 lá bài vẽ tay và sách khảo cứu lịch sử.",
    categoryLabel: "Trò chơi & Văn hóa",
    goalVnd: 120_000_000,
    stretchGoalVnd: 180_000_000,
    raisedVnd: 72_000_000,
    backersCount: 95,
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2027-01-15T00:00:00.000Z",
    hasActiveTiers: true,
    earlyBirdAvailable: true,
    rewardTiers: [
      {
        title: "Gói Early Bird — Bản Đặc biệt",
        amountVnd: 850_000,
        isEarlyBird: true,
        deliveryLabel: "Dự kiến giao 03/2027",
        remainingSlots: 18,
      },
      {
        title: "Gói Tiêu chuẩn",
        amountVnd: 490_000,
        isEarlyBird: false,
        deliveryLabel: "Dự kiến giao 03/2027",
        remainingSlots: null,
      },
    ],
    milestones: [
      {
        title: "Hoàn thiện 120 tranh minh họa",
        dateLabel: "Mốc 40.000.000 ₫",
        detail: "Chốt bản vẽ cổ phục và in thử 20 bộ mẫu.",
      },
      {
        title: "In xưởng đợt 1 (500 bộ)",
        dateLabel: "Mốc 120.000.000 ₫",
        detail: "Kiểm màu bản in và đóng gói hộp cứng.",
      },
    ],
    origin: "https://give.vn",
    now: NOW,
    ...overrides,
  }
}

describe("crowdfunding-press-kit (Give v142F, DOS/Give#1853)", () => {
  it("generates all 4 Vietnam-native outreach templates deterministically with canonical give.vn URLs and zero em-dashes", () => {
    const model = buildCrowdfundingPressKit(sampleBackInput())
    expect(model).not.toBeNull()
    expect(model!.defaultChannel).toBe("facebook_group")
    expect(model!.origin).toBe("https://give.vn")
    expect(model!.campaignUrl).toBe("https://give.vn/chien-dich/ky-su-dai-viet-2027")
    expect(model!.statementUrl).toBe("https://give.vn/chien-dich/ky-su-dai-viet-2027/sao-ke")
    expect(model!.channels).toHaveLength(4)
    expect(model!.channels.map((c) => c.id)).toEqual([
      "facebook_group",
      "discord_reddit",
      "tiktok_script_45s",
      "kol_reviewer_dm",
    ])

    const [fb, discord, tiktok, kol] = model!.channels

    // 1. Facebook Group: story-first, anti-spam, transparent ledger + canonical URL
    expect(fb.body).toContain("Chào cả nhà trong group")
    expect(fb.body).toContain("Kỳ Sử Đại Việt - Boardgame lịch sử thời Trần")
    expect(fb.body).toContain("120.000.000 ₫")
    expect(fb.body).toContain("45 ngày")
    expect(fb.body).toContain("Gói Early Bird - Bản Đặc biệt: 850.000 ₫")
    expect(fb.body).toContain("https://give.vn/chien-dich/ky-su-dai-viet-2027")
    expect(fb.body).toContain("https://give.vn/chien-dich/ky-su-dai-viet-2027/sao-ke")
    expect(fb.body).not.toMatch(/MUA NGAY|GIẢM GIÁ SỐC|IB ĐẶT HÀNG/i)

    // 2. Discord / Reddit: structured Markdown specs, tiers, milestones, ledger proof
    expect(discord.body).toContain("[Showcase | Trò chơi & Văn hóa]")
    expect(discord.body).toContain("**1. Tổng quan dự án**")
    expect(discord.body).toContain("Stretch Goal: 180.000.000 ₫")
    expect(discord.body).toContain("Các gói quà tri ân nổi bật")
    expect(discord.body).toContain("Lộ trình sản xuất & triển khai")
    expect(discord.body).toContain("Hoàn thiện 120 tranh minh họa")
    expect(discord.body).toContain("0% phí nền tảng")
    expect(discord.body).toContain("All-or-Nothing")

    // 3. TikTok / Reels 45s script: 4 explicit time beats (0-3s, 3-20s, 20-35s, 35-45s)
    expect(tiktok.body).toContain("[0-3 giây - Hook mở đầu]")
    expect(tiktok.body).toContain("[3-20 giây - Demo sản phẩm & câu chuyện]")
    expect(tiktok.body).toContain("[20-35 giây - Gói Early Bird dành cho người đồng hành sớm]")
    expect(tiktok.body).toContain("còn 18 suất giới hạn")
    expect(tiktok.body).toContain("[35-45 giây - Cam kết sao kê công khai & CTA]")

    // 4. KOL / Reviewer DM: concise, respectful, zero broken placeholders, verification link
    expect(kol.body).toContain("Chào anh/chị,")
    expect(kol.body).toContain("gửi tặng một bản mẫu trải nghiệm")
    expect(kol.body).toContain("hoàn toàn không ràng buộc kịch bản khen ngợi")
    expect(kol.body).toContain("https://give.vn/chien-dich/ky-su-dai-viet-2027")

    // Global invariants across all 4 channels
    for (const channel of model!.channels) {
      expect(channel.body).not.toContain("\u2014")
      expect(channel.title).not.toContain("\u2014")
      expect(channel.hint).not.toContain("\u2014")
      expect(channel.body).not.toMatch(/\{\{.+?\}\}|\[Tên\b|TBD|undefined|null|NaN/)
      const masked = channel.body
        .replaceAll(model!.statementUrl!, "https://give.vn")
        .replaceAll(model!.campaignUrl, "https://give.vn")
      expect(detectTextPiiKinds(masked)).toEqual([])
      expect(containsGvCode(masked)).toBe(false)
    }
  })

  it("returns null for give campaigns and inactive/ended/halted back campaigns, while supporting approved pre-launch", () => {
    expect(buildCrowdfundingPressKit(sampleBackInput({ type: "give" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "draft" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "in_review" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "settling" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "succeeded" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "failed" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "closed" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ status: "suspended" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ paymentsStoppedAt: "2026-12-15T00:00:00.000Z" }))).toBeNull()
    expect(buildCrowdfundingPressKit(sampleBackInput({ endsAt: "2026-12-10T00:00:00.000Z" }))).toBeNull()

    // Approved pre-launch back campaign is eligible, omits /sao-ke URL, and uses future-tense copy across all 4 channels
    const prelaunch = buildCrowdfundingPressKit(
      sampleBackInput({
        status: "approved",
        startsAt: "2027-01-10T00:00:00.000Z",
        endsAt: "2027-02-10T00:00:00.000Z",
        raisedVnd: null,
        backersCount: null,
      })
    )
    expect(prelaunch).not.toBeNull()
    expect(prelaunch!.statementUrl).toBeNull()
    expect(prelaunch!.channels[0].body).toContain("Sắp ra mắt")
    expect(prelaunch!.channels[1].body).toContain("Sắp ra mắt")
    expect(prelaunch!.channels[2].body).toContain("sẽ mở gói")
    expect(prelaunch!.channels[3].body).toContain("Các mức tri ân dự kiến từ")
    for (const channel of prelaunch!.channels) {
      expect(channel.body).not.toContain("/sao-ke")
      expect(channel.body).not.toContain("đang mở gói")
      expect(channel.body).not.toContain("hiện đang mở")
      expect(channel.body).not.toContain("Hiện còn")
      expect(channel.body).not.toContain("tri ân đang mở")
    }
  })

  it("omits Early Bird, reward-tier, stretch goal, summary, and duration lines cleanly when absent (zero broken placeholders)", () => {
    const minimal = buildCrowdfundingPressKit({
      title: "Sách ảnh Hà Nội 2027",
      slug: "sach-anh-ha-noi-2027",
      type: "back",
      status: "live",
      goalVnd: 80_000_000,
      stretchGoalVnd: null,
      summary: null,
      categoryLabel: null,
      startsAt: null,
      endsAt: null,
      durationDays: null,
      periodLabel: null,
      hasActiveTiers: false,
      earlyBirdAvailable: false,
      rewardTiers: [],
      milestones: [],
      origin: "https://give.vn",
      now: NOW,
    })

    expect(minimal).not.toBeNull()
    expect(minimal!.highlightTiers).toEqual([])
    expect(minimal!.earlyBirdAvailable).toBe(false)
    expect(minimal!.durationLabel).toBeNull()

    const [fb, discord, tiktok, kol] = minimal!.channels
    expect(fb.body).not.toContain("Early Bird")
    expect(fb.body).not.toContain("gói quà tri ân")
    expect(fb.body).not.toContain("Stretch Goal")
    expect(discord.body).not.toContain("Các gói quà tri ân nổi bật")
    expect(discord.body).not.toContain("Stretch Goal")
    expect(tiktok.body).not.toContain("Early Bird")
    expect(tiktok.body).toContain("[20-35 giây - Đồng hành cùng dự án từ đợt đầu]")
    expect(kol.body).not.toContain("Các mức tri ân")

    for (const channel of minimal!.channels) {
      expect(channel.body).not.toMatch(/\{\{.+?\}\}|\[Tên\b|TBD|N\/A|undefined|null|NaN|\u2014/)
    }

    // Active regular tiers WITHOUT Early Bird must never falsely claim Early Bird
    const regularTiers = buildCrowdfundingPressKit(
      sampleBackInput({
        earlyBirdAvailable: false,
        rewardTiers: [{ title: "Gói Đồng hành", amountVnd: 350_000, isEarlyBird: false }],
      })
    )
    expect(regularTiers!.earlyBirdAvailable).toBe(false)
    for (const channel of regularTiers!.channels) {
      expect(channel.body).not.toContain("Early Bird")
    }
    expect(regularTiers!.channels[2].body).toContain("[20-35 giây - Các gói quà tri ân đồng hành]")

    // Sold-out tiers (remainingSlots: 0) must be skipped and must NOT falsely enable Early Bird
    const soldOutOnly = buildCrowdfundingPressKit(
      sampleBackInput({
        earlyBirdAvailable: false,
        hasActiveTiers: false,
        summary: "Tóm tắt không có dấu chấm cuối câu",
        rewardTiers: [{ title: "Gói Early Bird hết suất", amountVnd: 500_000, isEarlyBird: true, remainingSlots: 0 }],
      })
    )
    expect(soldOutOnly!.highlightTiers).toEqual([])
    expect(soldOutOnly!.earlyBirdAvailable).toBe(false)
    expect(soldOutOnly!.channels[2].body).toContain("Tóm tắt không có dấu chấm cuối câu. Mục tiêu đợt gọi vốn")
    expect(soldOutOnly!.channels[2].body).not.toContain("Early Bird")
  })

  it("enforces strict HTTPS give.vn URL allowlist and Decree 13 zero-PII scrubbing across all fields", () => {
    const hostile = buildCrowdfundingPressKit(
      sampleBackInput({
        title: "Boardgame Việt — LH 0912345678 / creator@gmail.com / STK 19034567890123 GVA7K3M9P https://evil.vn",
        slug: "boardgame-0912345678",
        summary:
          "Gọi 0987.654.321 hoặc +84 912-345-678, email team@example.com, CCCD 079095012345, chuyển qua Tingee NAPAS PayOS www.spam.vn Link:www.bypass.vn w\u200bww.zwsp.vn ｗｗｗ.fullwidth.vn — 0% giữ hộ tiền.",
        categoryLabel: "Indie Game 0909123456",
        origin: "https://give-git-dev-metados.vercel.app",
        rewardTiers: [
          {
            title: "Gói VIP LH 0912345678 mail@abc.vn",
            amountVnd: 500_000,
            isEarlyBird: true,
            deliveryLabel: "Giao 03/2027 - SĐT 0988112233",
          },
        ],
        milestones: [
          {
            title: "Xưởng in — VCB 0011001234567",
            dateLabel: "02/2027",
            detail: "Liên hệ boss@studio.vn hoặc https://phishing.test",
          },
        ],
      })
    )

    expect(hostile).not.toBeNull()
    expect(hostile!.origin).toBe("https://give.vn")
    expect(hostile!.safeSlug).toBeNull()
    expect(hostile!.campaignUrl).toBe("https://give.vn")
    expect(hostile!.statementUrl).toBeNull()

    const combined = [
      ...hostile!.channels.map((c) => c.body),
      buildCrowdfundingPressKitBundle(hostile!, "md").content,
      buildCrowdfundingPressKitBundle(hostile!, "txt").content,
    ].join("\n")

    for (const forbidden of [
      "0912345678",
      "0987.654.321",
      "912-345-678",
      "0909123456",
      "0988112233",
      "creator@gmail.com",
      "team@example.com",
      "mail@abc.vn",
      "boss@studio.vn",
      "19034567890123",
      "079095012345",
      "0011001234567",
      "GVA7K3M9P",
      "evil.vn",
      "spam.vn",
      "bypass.vn",
      "zwsp.vn",
      "fullwidth.vn",
      "phishing.test",
      "vercel.app",
      "Tingee",
      "NAPAS",
      "PayOS",
      "0% giữ hộ tiền",
      "\u2014",
    ]) {
      expect(combined).not.toContain(forbidden)
    }

    const masked = combined.replaceAll("https://give.vn", "")
    expect(detectTextPiiKinds(masked)).toEqual([])
    expect(containsGvCode(masked)).toBe(false)

    // beta.give.vn and www.give.vn canonicalization
    const beta = buildCrowdfundingPressKit(sampleBackInput({ origin: "https://beta.give.vn" }))
    expect(beta!.campaignUrl).toBe("https://beta.give.vn/chien-dich/ky-su-dai-viet-2027")
    const www = buildCrowdfundingPressKit(sampleBackInput({ origin: "https://www.give.vn" }))
    expect(www!.campaignUrl).toBe("https://give.vn/chien-dich/ky-su-dai-viet-2027")
    const httpDowngrade = buildCrowdfundingPressKit(sampleBackInput({ origin: "http://give.vn" }))
    expect(httpDowngrade!.campaignUrl).toBe("https://give.vn/chien-dich/ky-su-dai-viet-2027")
  })

  it("supports isDemo mode for /trai-nghiem/[slug] back samples with honest framing and /trai-nghiem URL", () => {
    const demo = buildCrowdfundingPressKit(
      sampleBackInput({
        slug: "ky-su-dai-viet",
        isDemo: true,
        startsAt: null,
        endsAt: null,
        periodLabel: "05/10/2026 – 10/12/2026",
        origin: "https://give.vn",
      })
    )
    expect(demo).not.toBeNull()
    expect(demo!.isDemo).toBe(true)
    expect(demo!.campaignUrl).toBe("https://give.vn/trai-nghiem/ky-su-dai-viet")
    expect(demo!.statementUrl).toBeNull()
    expect(demo!.channels[0].body).toContain("Nội dung mẫu minh họa")
    expect(demo!.channels[1].body).toContain("dữ liệu dự án mẫu minh họa")
    expect(demo!.channels[2].body).toContain("[Kịch bản mẫu minh họa - TikTok / Reels 45 giây]")
    expect(demo!.channels[2].body).toContain("trang dự án mẫu minh họa")
    expect(demo!.channels[2].body).not.toContain("Hiện còn")
    expect(demo!.channels[3].body).toContain("tin nhắn mẫu minh họa")
    expect(demo!.channels[3].body).toContain("Các mức tri ân minh họa từ")
    expect(demo!.channels[3].body).not.toContain("tri ân đang mở")
  })

  it("selects active highlight tiers (Early Bird first, skipping retired/sold-out/expired) and milestones", () => {
    const rawTiers: CrowdfundingPressKitRawTierInput[] = [
      {
        id: "t-retired",
        title: "Gói cũ",
        min_amount: 100_000,
        quantity_limit: 10,
        quantity_claimed: 0,
        estimated_delivery: "2027-02-01",
        status: "retired",
        sort_order: 0,
        is_early_bird: true,
        available_until: null,
      },
      {
        id: "t-soldout",
        title: "Gói hết suất",
        min_amount: 200_000,
        quantity_limit: 5,
        quantity_claimed: 5,
        estimated_delivery: "2027-02-01",
        status: "active",
        sort_order: 1,
        is_early_bird: true,
        available_until: null,
      },
      {
        id: "t-expired",
        title: "Gói hết hạn",
        min_amount: 250_000,
        quantity_limit: 10,
        quantity_claimed: 1,
        estimated_delivery: "2027-02-01",
        status: "active",
        sort_order: 2,
        is_early_bird: true,
        available_until: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "t-std",
        title: "Gói Tiêu chuẩn",
        min_amount: 490_000,
        quantity_limit: null,
        quantity_claimed: 12,
        estimated_delivery: "2027-03-01",
        status: "active",
        sort_order: 3,
        is_early_bird: false,
        available_until: null,
      },
      {
        id: "t-eb",
        title: "Gói Early Bird",
        min_amount: 790_000,
        quantity_limit: 50,
        quantity_claimed: 20,
        estimated_delivery: "2027-03-01",
        status: "active",
        sort_order: 4,
        is_early_bird: true,
        available_until: "2027-01-01T00:00:00.000Z",
      },
    ]

    const selected = selectPressKitHighlightTiers(rawTiers, NOW)
    expect(selected).toHaveLength(2)
    expect(selected[0]).toMatchObject({
      title: "Gói Early Bird",
      amountVnd: 790_000,
      isEarlyBird: true,
      deliveryLabel: "Dự kiến giao 03/2027",
      remainingSlots: 30,
    })
    expect(selected[1]).toMatchObject({
      title: "Gói Tiêu chuẩn",
      amountVnd: 490_000,
      isEarlyBird: false,
      deliveryLabel: "Dự kiến giao 03/2027",
      remainingSlots: null,
    })

    const ms = selectPressKitMilestones([
      { title: "Mốc B", target_amount: 100_000_000, unlock_note: "In xưởng", sort_order: 2 },
      { title: "Mốc A", target_amount: 50_000_000, unlock_note: "Bản mẫu", sort_order: 1 },
    ])
    expect(ms.map((m) => m.title)).toEqual(["Mốc A", "Mốc B"])
    expect(ms[0].dateLabel).toBe("Mốc 50.000.000 ₫")
  })

  it("exports sanitized ASCII filenames and clean .md / .txt Press Kit bundles", () => {
    expect(buildCrowdfundingPressKitFilename("ky-su-dai-viet", "md")).toBe("give-press-kit-ky-su-dai-viet.md")
    expect(buildCrowdfundingPressKitFilename("ky-su-dai-viet", "txt")).toBe("give-press-kit-ky-su-dai-viet.txt")
    expect(buildCrowdfundingPressKitFilename("../etc/passwd", "md")).toBe("give-press-kit-du-an.md")
    expect(buildCrowdfundingPressKitFilename("du-an-0912345678", "txt")).toBe("give-press-kit-du-an.txt")

    const model = buildCrowdfundingPressKit(sampleBackInput())!
    const md = buildCrowdfundingPressKitBundle(model, "md")
    const txt = buildCrowdfundingPressKitBundle(model, "txt")

    expect(md.filename).toBe("give-press-kit-ky-su-dai-viet-2027.md")
    expect(md.mimeType).toBe("text/markdown;charset=utf-8")
    expect(md.content).toContain("# Bộ Press Kit & Kênh cộng đồng VN - ")
    expect(md.content).toContain("## 1. Bài chia sẻ cộng đồng Facebook Group")
    expect(md.content).toContain("## 2. Bài giới thiệu Discord / Reddit cộng đồng")
    expect(md.content).toContain("## 3. Kịch bản video ngắn TikTok / Reels (45 giây)")
    expect(md.content).toContain("## 4. Tin nhắn mời KOL / Reviewer trải nghiệm bản mẫu")
    expect(md.content).toContain("0 đồng chi phí AI")
    expect(md.content).not.toContain("\u2014")

    expect(txt.filename).toBe("give-press-kit-ky-su-dai-viet-2027.txt")
    expect(txt.mimeType).toBe("text/plain;charset=utf-8")
    expect(txt.content).toContain("BỘ PRESS KIT & KÊNH CỘNG ĐỒNG VN")
    expect(txt.content).toContain("1. Bài chia sẻ cộng đồng Facebook Group")
    expect(txt.content).toContain("4. Tin nhắn mời KOL / Reviewer trải nghiệm bản mẫu")
    expect(txt.content).not.toContain("\u2014")
  })

  it("stays Safari < 16.4 lookbehind-free and free of server/DB/AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./crowdfunding-press-kit.ts"), "utf8")
    expect(src).not.toMatch(/\(\?<[=!]/)
    expect(src).not.toMatch(/import\s+["']server-only["']/)
    expect(src).not.toMatch(/from\s+["'](?:server-only|@\/lib\/supabase|@\/server\/|@google\/|openai|@anthropic-ai\/)/)
    expect(src).not.toContain("\u2014")
  })
})
