import { describe, expect, it } from "vitest"

import {
  buildCampaignReadinessStages,
  evaluateCampaignReadiness,
  MAX_BACK_DURATION_DAYS,
  MIN_STORY_LENGTH,
  type ReadinessAccountsInput,
  type ReadinessCampaignInput,
} from "./campaign-readiness"

const NOW = new Date("2026-12-01T00:00:00.000Z")
const FUTURE_START = "2026-12-05T00:00:00.000Z"
const FUTURE_END = "2026-12-30T00:00:00.000Z"
const VALID_STORY = "A".repeat(MIN_STORY_LENGTH)

const USABLE_ACCOUNTS: ReadinessAccountsInput = {
  bound: { verification_status: "verified" },
  boundUnusable: null,
  submitBlocked: null,
}

function validCampaign(overrides: Partial<ReadinessCampaignInput> = {}): ReadinessCampaignInput {
  return {
    type: "give",
    title: "Xây thư viện cho điểm trường vùng cao",
    category_id: "cat-edu",
    summary: "Trang bị tủ sách và bàn ghế đọc sách cho 120 học sinh.",
    story: VALID_STORY,
    beneficiary_name: "Điểm trường Bản Lác",
    goal_amount: 50_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    starts_at: null,
    ends_at: FUTURE_END,
    cover_media_id: "media-1",
    cover: { storage_path: "campaigns/c1/cover.webp" },
    ...overrides,
  }
}

describe("evaluateCampaignReadiness (DOS/Give#360)", () => {
  it("marks a complete give campaign ready to submit with all required and recommended items passed", () => {
    const result = evaluateCampaignReadiness({
      campaign: validCampaign(),
      categories: [{ id: "cat-edu", applies_to: "give" }],
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })

    expect(result.isReadyToSubmit).toBe(true)
    expect(result.requiredPassedCount).toBe(result.requiredTotalCount)
    expect(result.requiredItems.map((i) => i.id)).toEqual([
      "title",
      "category",
      "summary",
      "story",
      "beneficiary",
      "goal_and_dates",
      "receiving_account",
    ])
    expect(result.recommendedItems.map((i) => i.id)).toEqual(["cover_image"])
    expect(result.recommendedItems[0].passed).toBe(true)
  })

  it("keeps cover image and reward tier presence as recommended (non-blocking)", () => {
    const result = evaluateCampaignReadiness({
      campaign: validCampaign({
        type: "back",
        beneficiary_name: null,
        cover_media_id: null,
        cover: null,
      }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [],
      now: NOW,
    })

    expect(result.isReadyToSubmit).toBe(true)
    expect(result.items.find((i) => i.id === "beneficiary")).toBeUndefined()
    const cover = result.recommendedItems.find((i) => i.id === "cover_image")
    const tiers = result.recommendedItems.find((i) => i.id === "reward_tiers")
    expect(cover).toMatchObject({ passed: false, required: false, href: "#cover-image" })
    expect(tiers).toMatchObject({ passed: false, required: false, href: "#reward-tiers" })
  })

  it("flags missing title, category, summary, short story, and missing beneficiary for give campaigns", () => {
    const result = evaluateCampaignReadiness({
      campaign: validCampaign({
        title: "Ngắn",
        category_id: null,
        summary: "   ",
        story: "Câu chuyện quá ngắn.",
        beneficiary_name: "   ",
      }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })

    expect(result.isReadyToSubmit).toBe(false)
    const byId = new Map(result.items.map((item) => [item.id, item]))
    expect(byId.get("title")).toMatchObject({ passed: false, href: "#title" })
    expect(byId.get("category")).toMatchObject({ passed: false, href: "#category_id" })
    expect(byId.get("summary")).toMatchObject({ passed: false, href: "#summary" })
    expect(byId.get("story")).toMatchObject({ passed: false, href: "#story" })
    expect(byId.get("story")?.detail).toContain("/100 ký tự")
    expect(byId.get("beneficiary")).toMatchObject({ passed: false, href: "#beneficiary_name" })

    // Title > 120 Unicode code points also fails
    const longTitle = evaluateCampaignReadiness({
      campaign: validCampaign({ title: "A".repeat(121) }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(longTitle.items.find((i) => i.id === "title")).toMatchObject({
      passed: false,
      href: "#title",
    })
  })

  it("counts Unicode code points for story length to match PostgreSQL char_length", () => {
    // 50 surrogate-pair emoji = 50 code points (100 UTF-16 code units) -> must fail < 100.
    const fiftyEmoji = "🎉".repeat(50)
    expect(fiftyEmoji.length).toBe(100)
    const tooShort = evaluateCampaignReadiness({
      campaign: validCampaign({ story: fiftyEmoji }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(tooShort.items.find((i) => i.id === "story")?.passed).toBe(false)
    expect(tooShort.items.find((i) => i.id === "story")?.detail).toContain("50/100 ký tự")

    const hundredEmoji = "🎉".repeat(100)
    const enough = evaluateCampaignReadiness({
      campaign: validCampaign({ story: hundredEmoji }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(enough.items.find((i) => i.id === "story")?.passed).toBe(true)
  })

  it("flags category type mismatch when categories metadata is provided", () => {
    const result = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", category_id: "cat-give-only" }),
      categories: [{ id: "cat-give-only", applies_to: "give" }],
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })

    expect(result.isReadyToSubmit).toBe(false)
    expect(result.items.find((i) => i.id === "category")).toMatchObject({
      passed: false,
      detail: "Danh mục đã chọn không phù hợp với loại chiến dịch.",
    })
  })

  it("enforces ends_at in the future, after starts_at, and <= 60 days for back campaigns", () => {
    // Missing ends_at
    const noEnd = evaluateCampaignReadiness({
      campaign: validCampaign({ ends_at: null }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(noEnd.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      href: "#ends_at",
    })

    // ends_at === now (fails <= now)
    const pastEnd = evaluateCampaignReadiness({
      campaign: validCampaign({ ends_at: NOW.toISOString() }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(pastEnd.items.find((i) => i.id === "goal_and_dates")?.passed).toBe(false)

    // ends_at <= starts_at
    const invertedDates = evaluateCampaignReadiness({
      campaign: validCampaign({ starts_at: "2026-12-20T00:00:00.000Z", ends_at: "2026-12-20T00:00:00.000Z" }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(invertedDates.items.find((i) => i.id === "goal_and_dates")?.detail).toContain("sau ngày bắt đầu")

    // Exactly 60 days from starts_at for back campaign -> valid
    const exact60DaysEnd = new Date(Date.parse(FUTURE_START) + MAX_BACK_DURATION_DAYS * 86_400_000).toISOString()
    const exactBack = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: exact60DaysEnd }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(exactBack.items.find((i) => i.id === "goal_and_dates")?.passed).toBe(true)

    // 60 days + 1 second -> fails for back, passes for give
    const over60DaysEnd = new Date(Date.parse(FUTURE_START) + MAX_BACK_DURATION_DAYS * 86_400_000 + 1000).toISOString()
    const overBack = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: over60DaysEnd }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(overBack.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      detail: "Dự án có quà tặng chỉ được gây quỹ tối đa 60 ngày.",
    })

    const overGive = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "give", starts_at: FUTURE_START, ends_at: over60DaysEnd }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(overGive.items.find((i) => i.id === "goal_and_dates")?.passed).toBe(true)

    // Back campaign with starts_at: null measures 60-day cap from now
    const over60FromNow = new Date(NOW.getTime() + MAX_BACK_DURATION_DAYS * 86_400_000 + 1000).toISOString()
    const overBackFromNow = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: null, ends_at: over60FromNow }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(overBackFromNow.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      detail: "Dự án có quà tặng chỉ được gây quỹ tối đa 60 ngày.",
    })
  })

  it("flags invalid goal_amount, min_contribution, or stretch_goal_amount with matching anchor links", () => {
    const lowGoal = evaluateCampaignReadiness({
      campaign: validCampaign({ goal_amount: 5_000, min_contribution: 5_000 }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(lowGoal.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      href: "#goal_amount",
    })

    const minExceedsGoal = evaluateCampaignReadiness({
      campaign: validCampaign({ goal_amount: 50_000, min_contribution: 60_000 }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(minExceedsGoal.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      href: "#goal_amount",
    })

    const badStretch = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", goal_amount: 50_000_000, stretch_goal_amount: 50_000_000 }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(badStretch.items.find((i) => i.id === "goal_and_dates")).toMatchObject({
      passed: false,
      href: "#stretch_goal_amount",
      detail: "Mục tiêu mở rộng phải lớn hơn mục tiêu chính.",
    })
  })

  it("mirrors GIVE_REWARD_TIER_DATES_INVALID for active Early Bird tiers on back campaigns", () => {
    // Active tier with available_until <= starts_at -> fails
    const earlyFail = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [{ status: "active", available_until: FUTURE_START }],
      now: NOW,
    })
    expect(earlyFail.isReadyToSubmit).toBe(false)
    expect(earlyFail.items.find((i) => i.id === "reward_tier_dates")).toMatchObject({
      passed: false,
      required: true,
      href: "#reward-tiers",
    })

    // Active tier with available_until > ends_at -> fails
    const afterEndFail = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [{ status: "active", available_until: "2026-12-31T00:00:00.000Z" }],
      now: NOW,
    })
    expect(afterEndFail.items.find((i) => i.id === "reward_tier_dates")?.passed).toBe(false)

    // Active tier with available_until === ends_at -> passes, and retired invalid tiers are ignored
    const validAndRetired = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [
        { status: "active", available_until: FUTURE_END },
        { status: "retired", available_until: "2020-01-01T00:00:00.000Z" },
      ],
      now: NOW,
    })
    expect(validAndRetired.isReadyToSubmit).toBe(true)
    expect(validAndRetired.items.find((i) => i.id === "reward_tier_dates")?.passed).toBe(true)

    // Active tier with available_until <= now when starts_at is null or in the past -> fails
    const pastEarlyBirdNoStart = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: null, ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [{ status: "active", available_until: NOW.toISOString() }],
      now: NOW,
    })
    expect(pastEarlyBirdNoStart.items.find((i) => i.id === "reward_tier_dates")?.passed).toBe(false)

    const pastEarlyBirdPastStart = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: "2026-11-15T00:00:00.000Z", ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: [{ status: "active", available_until: "2026-11-30T00:00:00.000Z" }],
      now: NOW,
    })
    expect(pastEarlyBirdPastStart.items.find((i) => i.id === "reward_tier_dates")?.passed).toBe(false)

    // Failed tier load (tiers: null) on a back campaign fails closed rather than falsely passing
    const failedTiersLoad = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back", starts_at: FUTURE_START, ends_at: FUTURE_END }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      tiers: null,
      now: NOW,
    })
    expect(failedTiersLoad.isReadyToSubmit).toBe(false)
    expect(failedTiersLoad.items.find((i) => i.id === "reward_tier_dates")).toMatchObject({
      passed: false,
      required: true,
      href: "#reward-tiers",
    })
    expect(failedTiersLoad.items.find((i) => i.id === "reward_tier_dates")?.detail).toContain("Không tải được")
  })

  it("checks bound receiving account and verified organizer for both give and back owners", () => {
    // No bound account
    const unbound = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "back" }),
      isOwner: true,
      accounts: { bound: null, boundUnusable: null, submitBlocked: "Chưa gửi duyệt được..." },
      now: NOW,
    })
    expect(unbound.isReadyToSubmit).toBe(false)
    expect(unbound.items.find((i) => i.id === "receiving_account")).toMatchObject({
      passed: false,
      href: "#receiving-account",
      actionLabel: "Gắn tài khoản",
    })

    // Bound account unusable because organizer profile is not verified
    const unverifiedOrganizer = evaluateCampaignReadiness({
      campaign: validCampaign({ type: "give" }),
      isOwner: true,
      accounts: {
        bound: { verification_status: "verified" },
        boundUnusable: "Hồ sơ người tổ chức chưa được xác minh (hoặc cần xác minh lại sau khi đổi thông tin).",
        submitBlocked: "Chưa gửi duyệt được...",
      },
      now: NOW,
    })
    expect(unverifiedOrganizer.isReadyToSubmit).toBe(false)
    expect(unverifiedOrganizer.items.find((i) => i.id === "receiving_account")?.detail).toContain(
      "Hồ sơ người tổ chức chưa được xác minh"
    )

    // Owner failed to load accounts -> fails safely rather than falsely passing
    const failedLoad = evaluateCampaignReadiness({
      campaign: validCampaign(),
      isOwner: true,
      accounts: null,
      now: NOW,
    })
    expect(failedLoad.isReadyToSubmit).toBe(false)
    expect(failedLoad.items.find((i) => i.id === "receiving_account")?.detail).toContain("Không tải được")
  })

  it("omits the owner-only receiving_account item for co-organizer editors", () => {
    const result = evaluateCampaignReadiness({
      campaign: validCampaign(),
      isOwner: false,
      accounts: null,
      now: NOW,
    })

    expect(result.isReadyToSubmit).toBe(true)
    expect(result.items.find((i) => i.id === "receiving_account")).toBeUndefined()
  })

  it("derives the 4 macro launch stages across profile, VietQR account, content, and submit transitions (DOS/Give#732)", () => {
    // 1. Organizer profile unverified -> Stage 1 is current, Stage 2 is upcoming, Stage 3 is complete, Stage 4 is upcoming
    const unverifiedProfile = evaluateCampaignReadiness({
      campaign: validCampaign(),
      isOwner: true,
      accounts: {
        bound: { verification_status: "verified" },
        boundUnusable: "Hồ sơ người tổ chức chưa được xác minh (hoặc cần xác minh lại sau khi đổi thông tin).",
        submitBlocked: "Chưa gửi duyệt được...",
      },
      now: NOW,
    })
    expect(unverifiedProfile.stages.map((s) => ({ id: s.id, passed: s.passed, status: s.status }))).toEqual([
      { id: "profile_verification", passed: false, status: "current" },
      { id: "vietqr_account", passed: false, status: "upcoming" },
      { id: "content_milestones", passed: true, status: "complete" },
      { id: "submit_review", passed: false, status: "upcoming" },
    ])

    // 2. Organizer profile ready, no VietQR account bound, content incomplete -> Stage 1 complete, Stage 2 current, Stage 3 upcoming, Stage 4 upcoming
    const unboundAndIncomplete = evaluateCampaignReadiness({
      campaign: validCampaign({ category_id: null, story: "Ngắn" }),
      isOwner: true,
      accounts: { bound: null, boundUnusable: null, submitBlocked: "Chưa gửi duyệt được..." },
      now: NOW,
    })
    expect(
      unboundAndIncomplete.stages.map((s) => ({ id: s.id, passed: s.passed, status: s.status, href: s.href }))
    ).toEqual([
      { id: "profile_verification", passed: true, status: "complete", href: "#receiving-account" },
      { id: "vietqr_account", passed: false, status: "current", href: "#receiving-account" },
      { id: "content_milestones", passed: false, status: "upcoming", href: "#category_id" },
      { id: "submit_review", passed: false, status: "upcoming", href: "#status" },
    ])

    // 3. VietQR account bound, content still missing -> Stage 1 & 2 complete, Stage 3 current, Stage 4 upcoming
    const missingContentOnly = evaluateCampaignReadiness({
      campaign: validCampaign({ story: "Ngắn", ends_at: null }),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(
      missingContentOnly.stages.map((s) => ({ id: s.id, passed: s.passed, status: s.status, href: s.href }))
    ).toEqual([
      { id: "profile_verification", passed: true, status: "complete", href: "#receiving-account" },
      { id: "vietqr_account", passed: true, status: "complete", href: "#receiving-account" },
      { id: "content_milestones", passed: false, status: "current", href: "#story" },
      { id: "submit_review", passed: false, status: "upcoming", href: "#status" },
    ])
    expect(missingContentOnly.stages[2].detail).toContain("Còn thiếu 2 mục nội dung bắt buộc.")

    // 4. All required checks pass on draft -> Stages 1..3 complete, Stage 4 current & ready to submit
    const readyDraft = evaluateCampaignReadiness({
      campaign: validCampaign(),
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      now: NOW,
    })
    expect(readyDraft.stages.map((s) => ({ id: s.id, passed: s.passed, status: s.status, href: s.href }))).toEqual([
      { id: "profile_verification", passed: true, status: "complete", href: "#receiving-account" },
      { id: "vietqr_account", passed: true, status: "complete", href: "#receiving-account" },
      { id: "content_milestones", passed: true, status: "complete", href: "#content" },
      { id: "submit_review", passed: true, status: "current", href: "#status" },
    ])

    // 5. Submitted campaign status marks Stage 4 complete
    const submittedStages = buildCampaignReadinessStages({
      items: readyDraft.items,
      isOwner: true,
      accounts: USABLE_ACCOUNTS,
      campaignStatus: "in_review",
    })
    expect(submittedStages[3]).toMatchObject({
      id: "submit_review",
      passed: true,
      status: "complete",
      detail: "Đã gửi kiểm duyệt.",
    })

    // 6. Co-organizer editor stages never point to owner-only #receiving-account or #status
    const editorReady = evaluateCampaignReadiness({
      campaign: validCampaign(),
      isOwner: false,
      accounts: null,
      now: NOW,
    })
    expect(editorReady.stages.every((s) => s.href === "#content")).toBe(true)
    expect(editorReady.stages.map((s) => s.status)).toEqual(["complete", "complete", "complete", "current"])
  })
})
