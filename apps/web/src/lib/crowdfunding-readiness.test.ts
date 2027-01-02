import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  calculateCrowdfundingBudget,
  calculateLaunchReadiness,
  DEFAULT_CROWDFUNDING_INPUT,
} from "./crowdfunding-calculator"
import {
  buildPreLaunchTeaserCaption,
  buildPreLaunchTeaserCardModel,
  buildPreLaunchTeaserFilename,
  CROWDFUNDING_VERTICALS,
  DEFAULT_PLANNED_DURATION_DAYS,
  DEFAULT_PRELAUNCH_WINDOW_ID,
  DEFAULT_READINESS_SELF_CHECKS,
  defaultVerticalForPreset,
  evaluateCrowdfundingReadinessChecklist,
  inspectTeaserTextPii,
  PRELAUNCH_WINDOWS,
  READINESS_CHECKLIST_TOTAL,
  READINESS_NEXT_STEP_LINKS,
  scrubTeaserText,
  type ReadinessSelfChecks,
} from "./crowdfunding-readiness"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const ALL_SELF_CHECKS_TRUE: ReadinessSelfChecks = {
  reward_tiers: true,
  production_milestones: true,
  public_ledger_plan: true,
  visual_prototype: true,
  bank_and_decree13: true,
}

describe("crowdfunding-readiness (Give v142B, DOS/Give#1849)", () => {
  it("evaluates default calculator & simulator state as 2/8 (Nên gom danh sách chờ thêm)", () => {
    const calcResult = calculateCrowdfundingBudget(DEFAULT_CROWDFUNDING_INPUT)
    const readinessResult = calculateLaunchReadiness({ goalVnd: calcResult.minimumGoalVnd })

    const checklist = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult,
      plannedDurationDays: DEFAULT_PLANNED_DURATION_DAYS,
      selfChecks: DEFAULT_READINESS_SELF_CHECKS,
    })

    expect(checklist.total).toBe(READINESS_CHECKLIST_TOTAL)
    expect(checklist.score).toBe(2)
    expect(checklist.scorePercent).toBe(25)
    expect(checklist.verdictId).toBe("build_waitlist")
    expect(checklist.verdictLabel).toBe("Nên gom danh sách chờ thêm")
    expect(checklist.verdictTone).toBe("danger")
    expect(checklist.items).toHaveLength(8)

    const byId = Object.fromEntries(checklist.items.map((item) => [item.id, item]))
    expect(byId.waitlist_coverage?.passed).toBe(false)
    expect(byId.waitlist_coverage?.detail).toContain("không phải dự báo thành công")
    expect(byId.campaign_duration?.passed).toBe(true)
    expect(byId.cost_buffers?.passed).toBe(true)
    expect(byId.reward_tiers?.passed).toBe(false)
    expect(byId.bank_and_decree13?.passed).toBe(false)

    // Next-step CTA paths
    expect(checklist.nextSteps.map((step) => step.href)).toEqual([
      "/tao-chien-dich?kind=creative",
      "/nha-sang-tao",
      "/huong-dan/goi-von-cong-dong",
    ])
    expect(READINESS_NEXT_STEP_LINKS).toHaveLength(3)
  })

  it("enforces exact scoring boundaries (0..3 danger, 4..6 warning, 7..8 with waitlist >= 30% ready)", () => {
    const baseCalcResult = calculateCrowdfundingBudget(DEFAULT_CROWDFUNDING_INPUT)
    const calcResult = { ...baseCalcResult, minimumGoalVnd: 100_000_000 }
    const lowWaitlist = calculateLaunchReadiness({
      goalVnd: 100_000_000,
      avgPledgeVnd: 500_000,
      waitlistSize: 1_000,
      conversionRatePercent: 2, // 20 backers * 500k = 10M = 10% (<30%)
    })
    const coveredWaitlist = calculateLaunchReadiness({
      goalVnd: 100_000_000,
      avgPledgeVnd: 500_000,
      waitlistSize: 3_000,
      conversionRatePercent: 2, // 60 backers * 500k = 30M = 30% (exact boundary!)
    })

    // 0/8 when cost buffers missing, duration outside 30-40, waitlist < 30%, no self checks
    const zeroInput = {
      ...DEFAULT_CROWDFUNDING_INPUT,
      packagingCostVnd: 0,
      contingencyPercent: 0,
      innerCityShippingVnd: 0,
      interProvinceShippingVnd: 0,
    }
    const zeroResult = calculateCrowdfundingBudget(zeroInput)
    const zeroScore = evaluateCrowdfundingReadinessChecklist({
      calcInput: zeroInput,
      calcResult: zeroResult,
      readinessResult: lowWaitlist,
      plannedDurationDays: 60,
      selfChecks: DEFAULT_READINESS_SELF_CHECKS,
    })
    expect(zeroScore.score).toBe(0)
    expect(zeroScore.verdictLabel).toBe("Nên gom danh sách chờ thêm")
    expect(zeroScore.items[2]?.detail).toContain("phí ship nội địa")
    expect(zeroScore.items[2]?.detail).toContain("chi phí đóng gói")
    expect(zeroScore.items[2]?.detail).toContain("dự phòng phát sinh")

    // 3/8 stays in danger tier
    const threeScore = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: lowWaitlist,
      plannedDurationDays: 35,
      selfChecks: { ...DEFAULT_READINESS_SELF_CHECKS, reward_tiers: true },
    })
    expect(threeScore.score).toBe(3)
    expect(threeScore.verdictLabel).toBe("Nên gom danh sách chờ thêm")

    // 4/8 moves to warning tier
    const fourScore = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: lowWaitlist,
      plannedDurationDays: 35,
      selfChecks: { ...DEFAULT_READINESS_SELF_CHECKS, reward_tiers: true, production_milestones: true },
    })
    expect(fourScore.score).toBe(4)
    expect(fourScore.verdictLabel).toBe("Cần bổ sung vài điểm")
    expect(fourScore.verdictTone).toBe("warning")

    // 7/8 WITHOUT waitlist coverage >= 30% caps at warning (honest guard!)
    const sevenWithoutWaitlist = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: lowWaitlist,
      plannedDurationDays: 35,
      selfChecks: ALL_SELF_CHECKS_TRUE,
    })
    expect(sevenWithoutWaitlist.score).toBe(7)
    expect(sevenWithoutWaitlist.verdictLabel).toBe("Cần bổ sung vài điểm")
    expect(sevenWithoutWaitlist.verdictTone).toBe("warning")

    // 7/8 WITH waitlist coverage === 30% (exact boundary) unlocks "Sẵn sàng mở quỹ"
    const sevenWithWaitlist = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: coveredWaitlist,
      plannedDurationDays: 30,
      selfChecks: { ...ALL_SELF_CHECKS_TRUE, visual_prototype: false },
    })
    expect(sevenWithWaitlist.score).toBe(7)
    expect(sevenWithWaitlist.verdictId).toBe("ready")
    expect(sevenWithWaitlist.verdictLabel).toBe("Sẵn sàng mở quỹ")
    expect(sevenWithWaitlist.verdictTone).toBe("brand")

    // 8/8 with duration 40 days (upper sweet spot boundary)
    const eightScore = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: coveredWaitlist,
      plannedDurationDays: 40,
      selfChecks: ALL_SELF_CHECKS_TRUE,
    })
    expect(eightScore.score).toBe(8)
    expect(eightScore.scorePercent).toBe(100)
    expect(eightScore.verdictLabel).toBe("Sẵn sàng mở quỹ")
  })

  it("evaluates duration sweet spot boundaries (29 vs 30..40 vs 41)", () => {
    const calcResult = calculateCrowdfundingBudget(DEFAULT_CROWDFUNDING_INPUT)
    const readinessResult = calculateLaunchReadiness({ goalVnd: calcResult.minimumGoalVnd })

    for (const [days, expected] of [
      [21, false],
      [29, false],
      [30, true],
      [35, true],
      [40, true],
      [41, false],
      [60, false],
    ] as const) {
      const out = evaluateCrowdfundingReadinessChecklist({
        calcInput: DEFAULT_CROWDFUNDING_INPUT,
        calcResult,
        readinessResult,
        plannedDurationDays: days,
        selfChecks: DEFAULT_READINESS_SELF_CHECKS,
      })
      expect(out.items[1]?.passed, `days=${days}`).toBe(expected)
    }
  })

  it("detects and blocks Decree 13 PII (phone, CCCD, bank account, email, glued PII, GV code) fail-closed", () => {
    const piiSamples = [
      "Board game LH 0912 345 678",
      "CCCD 079203001234 nhận quà",
      "STK VCB 19034567890123",
      "Liên hệ creator@example.com để đặt trước",
      "Lan0912345678",
      "VCB19034567 890123",
      "Mã đối chiếu GVA7K3M9P",
      "Dự án 0012\u115f03045678",
      "Dự án 0912\u115f345678",
      "Dự án GV\u200bA7K3M9P",
      "Dự án 0792****1234",
      "Dự án 0912🌱345678",
      "0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣",
      "LH 0912,345,678",
      "LH +84,912,345,678",
      "LH +84 912,345,678",
      "CCCD 079,203,001,234",
      "STK 1903,4567,8901,23",
      "VCB 1903,4567,8901,23",
      "STK VCB 1903,4567,8901,23",
      "079,203,001,234",
    ]

    for (const sample of piiSamples) {
      const inspection = inspectTeaserTextPii(sample)
      expect(inspection.hasPii, sample).toBe(true)
      expect(inspection.warningMessage).toContain("Nghị định 13")
      expect(scrubTeaserText(sample, 72), sample).toBe("")

      const model = buildPreLaunchTeaserCardModel({
        title: sample,
        fallbackTitle: "Board game Thăng Long",
        tagline: sample,
        verticalId: "indie_game",
        launchWindowId: DEFAULT_PRELAUNCH_WINDOW_ID,
        goalVnd: 120_000_000,
        plannedDurationDays: 35,
        readinessScore: 6,
        readinessVerdictLabel: "Cần bổ sung vài điểm",
      })
      // Title & tagline fail closed to clean fallback with zero PII / GV leaks
      expect(model.titlePii.hasPii).toBe(true)
      expect(model.taglinePii.hasPii).toBe(true)
      expect(model.title).toBe("Board game Thăng Long")
      expect(detectTextPiiKinds(model.title)).toEqual([])
      expect(detectTextPiiKinds(model.tagline)).toEqual([])
      expect(containsGvCode(model.title)).toBe(false)
      expect(containsGvCode(model.tagline)).toBe(false)

      const caption = buildPreLaunchTeaserCaption({
        title: sample,
        fallbackTitle: "Board game Thăng Long",
        tagline: sample,
        verticalId: "indie_game",
        launchWindowId: DEFAULT_PRELAUNCH_WINDOW_ID,
        goalVnd: 120_000_000,
        plannedDurationDays: 35,
        readinessScore: 6,
        readinessVerdictLabel: "Cần bổ sung vài điểm",
      })
      expect(detectTextPiiKinds(caption)).toEqual([])
      expect(containsGvCode(caption)).toBe(false)
      expect(caption).not.toContain("\u2014")
      expect(caption).toContain("https://give.vn")

      const filename = buildPreLaunchTeaserFilename(sample, "indie_game")
      expect(filename).toBe("give-sap-ra-mat-indie-game.png")
      expect(detectTextPiiKinds(filename)).toEqual([])
    }
  })

  it("formats clean Pre-Launch Teaser caption, card model, and ASCII PNG filename without em-dashes", () => {
    expect(CROWDFUNDING_VERTICALS.map((v) => v.label)).toEqual([
      "Indie Game / Board Game",
      "Sách & Truyện tranh",
      "Sản phẩm sáng tạo",
    ])
    expect(PRELAUNCH_WINDOWS).toHaveLength(4)
    expect(defaultVerticalForPreset("board-game")).toBe("indie_game")
    expect(defaultVerticalForPreset("art-book")).toBe("books_comics")
    expect(defaultVerticalForPreset("handmade-craft")).toBe("creative_product")

    const caption = buildPreLaunchTeaserCaption({
      title: "Hành trình Cổ Loa — Bản hộp gỗ",
      tagline: "Trò chơi chiến thuật lịch sử kèm bộ thẻ Early Bird giới hạn",
      verticalId: "indie_game",
      launchWindowId: "two_weeks",
      goalVnd: 125_631_000,
      plannedDurationDays: 35,
      readinessScore: 8,
      readinessVerdictLabel: "Sẵn sàng mở quỹ",
    })

    expect(caption).toContain("[SẮP RA MẮT · Indie Game / Board Game]")
    expect(caption).toContain("Hành trình Cổ Loa - Bản hộp gỗ")
    expect(caption).toContain("125.631.000 ₫")
    expect(caption).toContain("Dự kiến mở quỹ trong 2 tuần tới")
    expect(caption).toContain("0% phí nền tảng trên Give.vn")
    expect(caption).toContain("https://give.vn/nha-sang-tao")
    expect(caption).not.toContain("\u2014")
    expect(detectTextPiiKinds(caption)).toEqual([])

    expect(buildPreLaunchTeaserFilename("Hành trình Cổ Loa", "indie_game")).toBe(
      "give-sap-ra-mat-hanh-trinh-co-loa.png"
    )
    expect(scrubTeaserText("Truyện tranh https://evil.test <script>alert(1)</script> mới", 80)).toBe(
      "Truyện tranh script alert(1) /script mới"
    )
    // Legitimate Vietnamese product & nickname phrases must never be altered
    expect(scrubTeaserText("Hộp quà 24 lớp thủ công", 80)).toBe("Hộp quà 24 lớp thủ công")
    expect(scrubTeaserText("Balo 4 lớp chống nước", 80)).toBe("Balo 4 lớp chống nước")
    expect(scrubTeaserText("Bé Bin đi học", 80)).toBe("Bé Bin đi học")

    // Benign emojis & comma-separated tier price lists must NOT trigger false PII alerts
    expect(inspectTeaserTextPii("Cờ Đại Việt 🎲").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Ra mắt 20.12.2026 🎲").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Ra mắt 20.12.2026 🎲 2-4 người chơi").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Ra mắt 2027 🎲 1000 bộ").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Gói 15.000.000đ 🎁").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Ngân sách 84,912,345,678đ").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Early Bird 390.000, 590.000, 790.000đ").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Gói 1.000.000, 500.000đ").hasPii).toBe(false)
    expect(inspectTeaserTextPii("Gói 1.090.000, 1.590.000đ").hasPii).toBe(false)
    const emojiCaption = buildPreLaunchTeaserCaption({
      title: "Cờ Đại Việt 🎲",
      tagline: "Ra mắt 20.12.2026 🎲 2-4 người chơi · Gói 15.000.000đ 🎁",
      verticalId: "indie_game",
      launchWindowId: "two_weeks",
      goalVnd: 125_631_000,
      plannedDurationDays: 35,
      readinessScore: 8,
      readinessVerdictLabel: "Sẵn sàng mở quỹ",
    })
    expect(emojiCaption).toContain("Cờ Đại Việt 🎲")
    expect(emojiCaption).toContain("Ra mắt 20.12.2026 🎲 2-4 người chơi")
    expect(emojiCaption).toContain("125.631.000 ₫")

    // Fallback title with PII fails closed to clean vertical default
    const fallbackPiiModel = buildPreLaunchTeaserCardModel({
      title: "",
      fallbackTitle: "Dự án 0912345678",
      tagline: "",
      verticalId: "books_comics",
      launchWindowId: DEFAULT_PRELAUNCH_WINDOW_ID,
      goalVnd: 80_000_000,
      plannedDurationDays: 35,
      readinessScore: 5,
      readinessVerdictLabel: "Cần bổ sung vài điểm",
    })
    expect(fallbackPiiModel.title).toBe("Dự án Sách & Truyện tranh sắp ra mắt")
    expect(detectTextPiiKinds(fallbackPiiModel.title)).toEqual([])

    // Overridden simulator goal never inflates checklist coverage past calculator minimumGoalVnd
    const calcResult = calculateCrowdfundingBudget(DEFAULT_CROWDFUNDING_INPUT)
    const tinyOverrideReadiness = calculateLaunchReadiness({
      goalVnd: 1_000_000,
      avgPledgeVnd: 500_000,
      waitlistSize: 2_000,
      conversionRatePercent: 2,
    })
    const syncedChecklist = evaluateCrowdfundingReadinessChecklist({
      calcInput: DEFAULT_CROWDFUNDING_INPUT,
      calcResult,
      readinessResult: tinyOverrideReadiness,
      plannedDurationDays: 35,
      selfChecks: ALL_SELF_CHECKS_TRUE,
    })
    expect(syncedChecklist.items[0]?.passed).toBe(false)
    expect(syncedChecklist.verdictLabel).toBe("Cần bổ sung vài điểm")
  })

  it("contains zero Safari <16.4 lookbehind regexes and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(resolve(__dirname, "crowdfunding-readiness.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toContain("\u2014")
  })
})
