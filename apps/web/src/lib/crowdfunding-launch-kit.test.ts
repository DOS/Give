import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildCrowdfundingLaunchKit,
  CROWDFUNDING_FALLBACK_TITLE,
  CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN,
  resolveCrowdfundingLaunchUrl,
  sanitizeCrowdfundingOrigin,
  sanitizeCrowdfundingSlug,
  scrubCrowdfundingTitle,
  selectDefaultCrowdfundingMilestone,
  summarizeCrowdfundingTierAvailability,
  type CrowdfundingLaunchKitInput,
} from "./crowdfunding-launch-kit"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const NOW = new Date("2027-01-02T10:00:00.000Z")

function sampleInput(overrides: Partial<CrowdfundingLaunchKitInput> = {}): CrowdfundingLaunchKitInput {
  return {
    title: "Bàn phím cơ thuần Việt Lạc Hồng 2027",
    slug: "ban-phim-co-lac-hong-2027",
    type: "back",
    status: "live",
    goalVnd: 200_000_000,
    stretchGoalVnd: 300_000_000,
    hasActiveTiers: true,
    earlyBirdAvailable: true,
    raisedVnd: 45_000_000,
    backersCount: 68,
    startsAt: "2027-01-01T00:00:00.000Z",
    endsAt: "2027-01-30T00:00:00.000Z",
    origin: "https://give.vn",
    now: NOW,
    ...overrides,
  }
}

describe("crowdfunding-launch-kit (Give v141D, DOS/Give#1837)", () => {
  it("returns null for give charity campaigns and builds all 5 milestones for back campaigns", () => {
    expect(buildCrowdfundingLaunchKit(sampleInput({ type: "give" }))).toBeNull()

    const kit = buildCrowdfundingLaunchKit(sampleInput())
    expect(kit).not.toBeNull()
    expect(kit!.milestones).toHaveLength(5)
    expect(kit!.milestones.map((m) => m.id)).toEqual([
      "prelaunch_waitlist",
      "countdown_24h",
      "launch_day",
      "milestone_stretch",
      "last_call_48h",
    ])
    expect(kit!.milestones.map((m) => m.stepNumber)).toEqual([1, 2, 3, 4, 5])

    expect(kit!.milestones[0].title).toBe("Mở trang Sắp ra mắt (Pre-Launch VIP Waitlist)")
    expect(kit!.milestones[1].title).toBe("Đếm ngược 24 giờ trước giờ G")
    expect(kit!.milestones[2].title).toBe("Ngày ra mắt (Mở suất Early Bird)")
    expect(kit!.milestones[3].title).toBe("Đạt mốc 50% / 100% & Mở khóa Stretch Goal")
    expect(kit!.milestones[4].title).toBe("48 giờ cuối (Last Call trước khi đóng gọi vốn)")

    for (const milestone of kit!.milestones) {
      expect(milestone.body).toContain("Bàn phím cơ thuần Việt Lạc Hồng 2027")
      expect(milestone.body).toContain("https://give.vn/chien-dich/ban-phim-co-lac-hong-2027")
      expect(milestone.body).toContain("0% phí nền tảng")
      expect(milestone.body).not.toContain("\u2014")
      expect(milestone.title).not.toContain("\u2014")
      expect(milestone.tabLabel).not.toContain("\u2014")
      expect(milestone.hint).not.toContain("\u2014")
      expect(milestone.copyLabel).not.toContain("\u2014")
      expect(milestone.copyName).not.toContain("\u2014")
      expect(containsGvCode(milestone.body)).toBe(false)
      expect(detectTextPiiKinds(milestone.body)).toEqual([])
    }

    // Live public status includes /sao-ke link on live/milestone/last-call templates
    expect(kit!.statementUrl).toBe("https://give.vn/chien-dich/ban-phim-co-lac-hong-2027/sao-ke")
    expect(kit!.milestones[2].body).toContain("https://give.vn/chien-dich/ban-phim-co-lac-hong-2027/sao-ke")
    expect(kit!.milestones[3].body).toContain("https://give.vn/chien-dich/ban-phim-co-lac-hong-2027/sao-ke")
    expect(kit!.milestones[4].body).toContain("https://give.vn/chien-dich/ban-phim-co-lac-hong-2027/sao-ke")

    // Pre-launch approved campaign omits /sao-ke URL so no 404 link is generated
    const approvedKit = buildCrowdfundingLaunchKit(
      sampleInput({
        status: "approved",
        raisedVnd: null,
        backersCount: null,
        startsAt: "2027-01-15T00:00:00.000Z",
      })
    )!
    expect(approvedKit.statementUrl).toBeNull()
    for (const milestone of approvedKit.milestones) {
      expect(milestone.body).not.toContain("/sao-ke")
    }
    expect(approvedKit.milestones[0].body).toContain("15/01/2027")
    expect(approvedKit.milestones[0].body).toContain("VIP Waitlist")
  })

  it("auto-selects the default milestone tab based on campaign status, timing, and progress", () => {
    // approved (> 24h before launch or without startsAt) -> Pre-Launch VIP Waitlist
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "approved",
        startsAt: "2027-01-10T10:00:00.000Z",
        now: NOW,
      })
    ).toBe("prelaunch_waitlist")
    expect(selectDefaultCrowdfundingMilestone({ status: "approved", startsAt: null, now: NOW })).toBe(
      "prelaunch_waitlist"
    )

    // approved within 24h before startsAt -> Countdown 24h
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "approved",
        startsAt: "2027-01-03T06:00:00.000Z",
        now: NOW,
      })
    ).toBe("countdown_24h")

    // live (< 50% funded, > 48h left) -> Launch Day (Early Bird)
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "live",
        goalVnd: 200_000_000,
        raisedVnd: 45_000_000,
        endsAt: "2027-01-30T00:00:00.000Z",
        now: NOW,
      })
    ).toBe("launch_day")

    // live without totals (e.g. #264 co-organizer) -> Launch Day
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "live",
        goalVnd: 200_000_000,
        raisedVnd: null,
        endsAt: "2027-01-30T00:00:00.000Z",
        now: NOW,
      })
    ).toBe("launch_day")

    // live (>= 50% funded, > 48h left) -> Milestone 50%/100% & Stretch Goal
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "live",
        goalVnd: 200_000_000,
        raisedVnd: 120_000_000,
        endsAt: "2027-01-30T00:00:00.000Z",
        now: NOW,
      })
    ).toBe("milestone_stretch")

    // live (within final 48h before endsAt) -> 48h Last Call
    expect(
      selectDefaultCrowdfundingMilestone({
        status: "live",
        goalVnd: 200_000_000,
        raisedVnd: 160_000_000,
        endsAt: "2027-01-03T18:00:00.000Z",
        now: NOW,
      })
    ).toBe("last_call_48h")
  })

  it("returns null for halted, expired, and post-live back campaigns so closed campaigns never receive active fundraising CTAs", () => {
    expect(
      buildCrowdfundingLaunchKit(sampleInput({ status: "live", paymentsStoppedAt: "2027-01-01T12:00:00.000Z" }))
    ).toBeNull()
    expect(buildCrowdfundingLaunchKit(sampleInput({ status: "live", endsAt: "2027-01-01T23:59:59.000Z" }))).toBeNull()

    for (const status of ["settling", "succeeded", "failed", "closed", "suspended", "cancelled"] as const) {
      expect(buildCrowdfundingLaunchKit(sampleInput({ status }))).toBeNull()
    }
  })

  it("tailors Milestone 4 honestly for stretch_goal_amount presence and <50%, 50%-99%, and >=100% without fabricating totals or stretch goals", () => {
    const under50 = buildCrowdfundingLaunchKit(
      sampleInput({ raisedVnd: 50_000_000, goalVnd: 200_000_000, stretchGoalVnd: 300_000_000 })
    )!
    expect(under50.milestones[3].title).toBe("Đạt mốc 50% / 100% & Mở khóa Stretch Goal")
    expect(under50.milestones[3].body).toContain("[Cập nhật cột mốc 50% / 100% & Stretch Goal]")
    expect(under50.milestones[3].body).toContain("25%")
    expect(under50.milestones[3].body).toContain("300.000.000 ₫")

    const over50 = buildCrowdfundingLaunchKit(
      sampleInput({ raisedVnd: 130_000_000, goalVnd: 200_000_000, stretchGoalVnd: 300_000_000 })
    )!
    expect(over50.defaultMilestone).toBe("milestone_stretch")
    expect(over50.milestones[3].body).toContain("[Vượt mốc 65% - Hướng tới 100% & Stretch Goal]")

    const reached100WithStretch = buildCrowdfundingLaunchKit(
      sampleInput({ raisedVnd: 240_000_000, goalVnd: 200_000_000, stretchGoalVnd: 300_000_000 })
    )!
    expect(reached100WithStretch.milestones[3].body).toContain("[Đạt 100% mục tiêu - Mở khóa Stretch Goal]")
    expect(reached100WithStretch.milestones[3].body).toContain("chặng Stretch Goal")
    expect(reached100WithStretch.milestones[3].body).toContain("300.000.000 ₫")

    // When raisedVnd >= stretchGoalVnd, Milestone 4 celebrates having reached the Stretch Goal rather than activating it
    const reachedStretch = buildCrowdfundingLaunchKit(
      sampleInput({ raisedVnd: 350_000_000, goalVnd: 200_000_000, stretchGoalVnd: 300_000_000 })
    )!
    expect(reachedStretch.milestones[3].body).toContain("[Đã đạt Stretch Goal]")
    expect(reachedStretch.milestones[3].body).toContain("Mục tiêu mở rộng (Stretch Goal) đã đạt: 300.000.000 ₫.")
    expect(reachedStretch.milestones[3].body).not.toContain("chính thức kích hoạt chặng Stretch Goal")

    // Without a valid stretch goal (> goalVnd), Milestone 4 NEVER fabricates a Stretch Goal commitment
    for (const stretchGoalVnd of [null, undefined, 0, 200_000_000]) {
      const noStretch100 = buildCrowdfundingLaunchKit(
        sampleInput({ raisedVnd: 200_000_000, goalVnd: 200_000_000, stretchGoalVnd })
      )!
      expect(noStretch100.milestones[3].title).toBe("Đạt mốc 50% / 100% mục tiêu")
      expect(noStretch100.milestones[3].body).toContain("[Đạt 100% mục tiêu]")
      expect(noStretch100.milestones[3].body).not.toContain("Stretch Goal")
      expect(noStretch100.milestones[3].hint).not.toContain("Stretch Goal")
    }

    const noTotals = buildCrowdfundingLaunchKit(
      sampleInput({ raisedVnd: null, backersCount: null, stretchGoalVnd: null })
    )!
    expect(noTotals.milestones[3].body).toContain("Mục tiêu gọi vốn: 200.000.000 ₫")
    expect(noTotals.milestones[3].body).not.toContain("Tiến độ hiện tại:")
    expect(noTotals.milestones[3].body).not.toContain("Stretch Goal")
  })

  it("gates Early Bird and reward-tier promises honestly via summarizeCrowdfundingTierAvailability", () => {
    // Null / empty tiers -> fail closed (no tiers, no Early Bird)
    expect(summarizeCrowdfundingTierAvailability(null, NOW)).toEqual({
      hasActiveTiers: false,
      earlyBirdAvailable: false,
    })
    expect(summarizeCrowdfundingTierAvailability([], NOW)).toEqual({
      hasActiveTiers: false,
      earlyBirdAvailable: false,
    })

    // Sold-out, expired, and retired Early Bird tiers are excluded
    expect(
      summarizeCrowdfundingTierAvailability(
        [
          {
            status: "active",
            quantity_limit: 10,
            quantity_claimed: 10,
            is_early_bird: true,
            available_until: "2027-01-20T00:00:00.000Z",
          },
          {
            status: "active",
            quantity_limit: 50,
            quantity_claimed: 5,
            is_early_bird: true,
            available_until: "2027-01-02T09:00:00.000Z",
          },
          {
            status: "retired",
            quantity_limit: null,
            quantity_claimed: 0,
            is_early_bird: true,
            available_until: null,
          },
        ],
        NOW
      )
    ).toEqual({ hasActiveTiers: false, earlyBirdAvailable: false })

    // Standard active tier without Early Bird
    expect(
      summarizeCrowdfundingTierAvailability(
        [
          {
            status: "active",
            quantity_limit: null,
            quantity_claimed: 12,
            is_early_bird: false,
            available_until: null,
          },
        ],
        NOW
      )
    ).toEqual({ hasActiveTiers: true, earlyBirdAvailable: false })

    // Active, non-sold-out, non-expired Early Bird tier
    expect(
      summarizeCrowdfundingTierAvailability(
        [
          {
            status: "active",
            quantity_limit: 20,
            quantity_claimed: 5,
            is_early_bird: true,
            available_until: "2027-01-10T00:00:00.000Z",
          },
        ],
        NOW
      )
    ).toEqual({ hasActiveTiers: true, earlyBirdAvailable: true })

    // No active tiers: ZERO Early Bird and ZERO reward-tier claims across all 5 milestones
    const noTiersKit = buildCrowdfundingLaunchKit(
      sampleInput({
        hasActiveTiers: false,
        earlyBirdAvailable: false,
        stretchGoalVnd: null,
        raisedVnd: 200_000_000,
      })
    )!
    expect(noTiersKit.milestones[2].title).toBe("Ngày ra mắt (Chính thức mở gọi vốn)")
    for (const milestone of noTiersKit.milestones) {
      expect(milestone.title).not.toContain("Early Bird")
      expect(milestone.hint).not.toContain("Early Bird")
      expect(milestone.body).not.toContain("Early Bird")
      expect(milestone.body).not.toContain("quà tri ân")
      expect(milestone.hint).not.toContain("quà tri ân")
    }

    // Active standard tiers (no Early Bird): mentions reward tiers, NEVER promises Early Bird
    const standardTiersKit = buildCrowdfundingLaunchKit(
      sampleInput({ hasActiveTiers: true, earlyBirdAvailable: false })
    )!
    expect(standardTiersKit.milestones[2].title).toBe("Ngày ra mắt (Chính thức mở gọi vốn)")
    expect(standardTiersKit.milestones[2].body).toContain("gói quà tri ân")
    expect(standardTiersKit.milestones[4].body).toContain("gói quà tri ân")
    for (const milestone of standardTiersKit.milestones) {
      expect(milestone.title).not.toContain("Early Bird")
      expect(milestone.hint).not.toContain("Early Bird")
      expect(milestone.body).not.toContain("Early Bird")
    }
  })

  it("scrubs Decree-13 PII, GV codes, U+2014 em-dashes, URLs, and vendor jargon from titles", () => {
    const adversarialTitles = [
      "Boardgame Việt — liên hệ 0912 345 678 hoặc creator@example.com (STK VCB 19034567890123)",
      "Dự án phim (+84) 912.345.678 CCCD 001203045678 mã GVA7K3M9P GV-DEMO-204",
      "Dự án GV—DEMO—204 và liên hệ 0912——345——678",
      "Sách ảnh +84.912.345.678 https://evil.example/phish qua Tingee & PayOS",
      "Đèn gốm 0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣ và 0912 🌱 345 678",
    ]

    for (const rawTitle of adversarialTitles) {
      const kit = buildCrowdfundingLaunchKit(sampleInput({ title: rawTitle }))!
      expect(kit.cleanTitle).not.toContain("\u2014")
      expect(containsGvCode(kit.cleanTitle)).toBe(false)
      expect(detectTextPiiKinds(kit.cleanTitle)).toEqual([])
      expect(kit.cleanTitle).not.toMatch(
        /0912|19034567890123|001203045678|example\.com|GVA7K3M9P|GV[\s-]*DEMO|Tingee|PayOS/i
      )

      for (const milestone of kit.milestones) {
        expect(milestone.body).not.toContain("\u2014")
        expect(containsGvCode(milestone.body)).toBe(false)
        expect(detectTextPiiKinds(milestone.body)).toEqual([])
        expect(milestone.body).not.toContain("evil.example")
        expect(milestone.body).not.toContain("0912")
        expect(milestone.body).not.toContain("GVA7K3M9P")
        expect(milestone.body).not.toMatch(/GV[\s-]*DEMO/i)
      }
    }

    // Pure-PII title falls back cleanly to generic Vietnamese title
    const purePiiKit = buildCrowdfundingLaunchKit(sampleInput({ title: "STK 19034567890123 0912345678 GVA7K3M9P" }))!
    expect(purePiiKit.cleanTitle).toBe(CROWDFUNDING_FALLBACK_TITLE)
    expect(detectTextPiiKinds(purePiiKit.milestones[0].body)).toEqual([])

    // Benign dates, year ranges (including em-dash normalized to ASCII hyphen), and formatted VND amounts survive
    expect(scrubCrowdfundingTitle("Sách nghệ thuật 2026-2027 (mục tiêu 150.000.000 ₫)")).toBe(
      "Sách nghệ thuật 2026-2027 (mục tiêu 150.000.000 ₫)"
    )
    expect(scrubCrowdfundingTitle("Dự án 2025—2026")).toBe("Dự án 2025 - 2026")
  })

  it("enforces strict canonical HTTPS URL allowlisting and safe fallback for unsafe origins or slugs", () => {
    // Canonical valid origins
    expect(sanitizeCrowdfundingOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeCrowdfundingOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeCrowdfundingOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")

    // Unsafe origins all fall back to https://give.vn
    for (const unsafeOrigin of [
      "http://give.vn",
      "https://evil.example",
      "javascript:alert(1)",
      "https://give-git-feat-1837-metados.vercel.app",
      "http://localhost:3000",
      "https://user:pass@give.vn",
      "https://give.vn:8443",
      "https://0912345678.give.vn",
      "https://gva7k3m9p.give.vn",
      "not-a-url",
      "",
      null,
    ]) {
      expect(sanitizeCrowdfundingOrigin(unsafeOrigin)).toBe(CROWDFUNDING_LAUNCH_KIT_CANONICAL_ORIGIN)
    }

    // Unsafe or PII/GV slugs (including partial-substring VND bypass attempts) reject cleanly and fall back to https://give.vn root
    for (const unsafeSlug of [
      "",
      "../admin",
      "javascript:alert(1)",
      "du-an-0912345678",
      "du-an-0912-345-678",
      "du-an-0-912-000-000",
      "du-an-84-912-000-000",
      "du-an-01-912-000-000-1",
      "du-an-912-000-000-1234",
      "du-an-0-912000000-vnd",
      "du-an-gva7k3m9p",
      "du-an-gv-demo-204",
      "UpperCase-Slug",
      "a".repeat(81),
    ]) {
      expect(sanitizeCrowdfundingSlug(unsafeSlug)).toBeNull()
      const resolved = resolveCrowdfundingLaunchUrl(unsafeSlug, "https://evil.example")
      expect(resolved.campaignUrl).toBe("https://give.vn")
      expect(resolved.hasCanonicalCampaignUrl).toBe(false)

      const kit = buildCrowdfundingLaunchKit(sampleInput({ slug: unsafeSlug, origin: "http://evil.example" }))!
      expect(kit.campaignUrl).toBe("https://give.vn")
      expect(kit.statementUrl).toBeNull()
      for (const milestone of kit.milestones) {
        expect(milestone.body).toContain("https://give.vn")
        expect(milestone.body).not.toContain("evil.example")
        expect(milestone.body).not.toContain("javascript:")
        expect(containsGvCode(milestone.body)).toBe(false)
        expect(detectTextPiiKinds(milestone.body)).toEqual([])
      }
    }

    // Benign dated slug survives cleanly
    expect(sanitizeCrowdfundingSlug("du-an-sach-2026-2027")).toBe("du-an-sach-2026-2027")
    const betaKit = buildCrowdfundingLaunchKit(
      sampleInput({ slug: "du-an-sach-2026-2027", origin: "https://beta.give.vn" })
    )!
    expect(betaKit.campaignUrl).toBe("https://beta.give.vn/chien-dich/du-an-sach-2026-2027")
  })

  it("contains zero Safari < 16.4 lookbehind regexes and zero U+2014 em-dashes in source", () => {
    const src = readFileSync(resolve(__dirname, "./crowdfunding-launch-kit.ts"), "utf8")
    expect(src).not.toMatch(/\(\?<[=!]/)
    expect(src).not.toContain("\u2014")
  })
})
