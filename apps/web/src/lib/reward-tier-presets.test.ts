import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import type { CampaignStatus } from "./campaigns"
import { detectTextPiiKinds } from "./pii-guard"
import {
  ALL_REWARD_TIER_PRESETS,
  buildPresetFormDraft,
  canShowRewardTierPresets,
  findMatchingPreset,
  findUneditedTierPresetPlaceholders,
  formatUneditedTierPresetPlaceholderMessage,
  getRewardTierPresetById,
  getRewardTierVerticalFamily,
  hasCustomTierFormInput,
  isBlankTierFormDraft,
  REWARD_TIER_PRESET_PLACEHOLDERS,
  REWARD_TIER_VERTICAL_FAMILIES,
  resolvePresetMinAmount,
  type RewardTierFormDraft,
} from "./reward-tier-presets"
import { canEditTiers } from "./reward-tiers"
import { rewardTierSchema } from "./validation"

const ALL_STATUSES: readonly CampaignStatus[] = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "live",
  "settling",
  "succeeded",
  "failed",
  "closed",
  "suspended",
  "cancelled",
]

describe("reward-tier-presets (Give v141C, DOS/Give#1836)", () => {
  it("defines all 3 Vietnam creator vertical families with expected tiers and shipping/early-bird flags", () => {
    expect(REWARD_TIER_VERTICAL_FAMILIES.map((f) => f.id)).toEqual([
      "boardgame_book",
      "indie_software",
      "craft_hardware_ocop",
    ])

    const boardgame = getRewardTierVerticalFamily("boardgame_book")
    expect(boardgame.label).toBe("Board Game / Sách & Truyện tranh")
    expect(boardgame.presets.map((p) => p.chipLabel)).toEqual([
      "Early Bird",
      "Bản tiêu chuẩn",
      "Bản đặc biệt ký tên",
      "Combo 2 bạn",
      "Combo 5 nhóm",
    ])
    const bgEarlyBird = getRewardTierPresetById("boardgame_early_bird")!
    expect(bgEarlyBird.is_early_bird).toBe(true)
    expect(bgEarlyBird.quantity_limit).toBeGreaterThan(0)
    expect(bgEarlyBird.requires_shipping).toBe(true)

    const indie = getRewardTierVerticalFamily("indie_software")
    expect(indie.label).toBe("Indie Game / Phần mềm số")
    expect(indie.presets.map((p) => p.chipLabel)).toEqual([
      "Early Access",
      "Bản chuẩn + Tên trong Credits",
      "Hộp sưu tầm",
    ])
    const indieEarlyAccess = getRewardTierPresetById("indie_early_access")!
    expect(indieEarlyAccess.requires_shipping).toBe(false)
    expect(indieEarlyAccess.is_early_bird).toBe(true)
    expect(indieEarlyAccess.quantity_limit).toBeGreaterThan(0)

    const indieStandard = getRewardTierPresetById("indie_standard_credits")!
    expect(indieStandard.requires_shipping).toBe(false)
    expect(indieStandard.is_early_bird).toBe(false)

    const indieCollector = getRewardTierPresetById("indie_collector_box")!
    expect(indieCollector.requires_shipping).toBe(true)

    const craft = getRewardTierVerticalFamily("craft_hardware_ocop")
    expect(craft.label).toBe("Thủ công / Phần cứng / Đặc sản OCOP")
    expect(craft.presets.map((p) => p.chipLabel)).toEqual([
      "Super Early Bird",
      "Bản tiêu chuẩn",
      "Combo gia đình / Quà tặng",
    ])
    const craftSuperEarlyBird = getRewardTierPresetById("craft_super_early_bird")!
    expect(craftSuperEarlyBird.is_early_bird).toBe(true)
    expect(craftSuperEarlyBird.quantity_limit).toBeGreaterThan(0)
    expect(craftSuperEarlyBird.requires_shipping).toBe(true)
  })

  it("uses unique IDs, whole-VND positive defaults, bracketed placeholders, zero PII, zero U+2014 em-dashes, and passes rewardTierSchema", () => {
    const ids = new Set(ALL_REWARD_TIER_PRESETS.map((p) => p.id))
    expect(ids.size).toBe(ALL_REWARD_TIER_PRESETS.length)

    for (const preset of ALL_REWARD_TIER_PRESETS) {
      expect(Number.isInteger(preset.min_amount)).toBe(true)
      expect(preset.min_amount).toBeGreaterThanOrEqual(50_000)
      expect(preset.title).toMatch(/\[[^\]]+\]/)
      expect(preset.description).toMatch(/\[[^\]]+\]/)

      for (const text of [preset.chipLabel, preset.title, preset.description, preset.shipping_note]) {
        expect(text).not.toContain("\u2014")
        expect(detectTextPiiKinds(text)).toEqual([])
      }

      if (!preset.requires_shipping) {
        expect(preset.shipping_note).toBe("")
      }

      const draft = buildPresetFormDraft(preset, 50_000)
      const parsed = rewardTierSchema.safeParse({
        title: draft.title,
        min_amount: draft.min_amount,
        description: draft.description,
        quantity_limit: draft.quantity_limit,
        estimated_delivery: "",
        requires_shipping: draft.requires_shipping ? "on" : "",
        shipping_note: draft.shipping_note,
        is_early_bird: draft.is_early_bird ? "on" : "",
        available_until: "",
      })
      expect(parsed.success, `preset ${preset.id} failed validation`).toBe(true)
    }
  })

  it("clamps preset min_amount to campaign minContribution when campaign floor is higher", () => {
    const earlyAccess = getRewardTierPresetById("indie_early_access")!
    expect(resolvePresetMinAmount(earlyAccess, 50_000)).toBe(149_000)
    expect(resolvePresetMinAmount(earlyAccess, 300_000)).toBe(300_000)
    expect(resolvePresetMinAmount(earlyAccess, -100)).toBe(149_000)
    expect(resolvePresetMinAmount(earlyAccess, Number.NaN)).toBe(149_000)

    const draft = buildPresetFormDraft(earlyAccess, 300_000)
    expect(draft.min_amount).toBe("300000")
  })

  it("gates visibility strictly to type === 'back' and canEditTiers(status)", () => {
    for (const status of ALL_STATUSES) {
      expect(canShowRewardTierPresets("back", status)).toBe(canEditTiers(status))
      expect(canShowRewardTierPresets("give", status)).toBe(false)
    }
  })

  it("distinguishes blank forms, unmodified presets, and custom typed input", () => {
    const blank: RewardTierFormDraft = {
      title: "",
      min_amount: "",
      quantity_limit: "",
      description: "",
      is_early_bird: false,
      requires_shipping: false,
      shipping_note: "",
      available_until: "",
    }
    expect(isBlankTierFormDraft(blank)).toBe(true)
    expect(hasCustomTierFormInput(blank, 50_000)).toBe(false)

    const preset = getRewardTierPresetById("boardgame_early_bird")!
    const presetDraft = buildPresetFormDraft(preset, 50_000)
    expect(isBlankTierFormDraft(presetDraft)).toBe(false)
    expect(findMatchingPreset(presetDraft, 50_000)?.id).toBe("boardgame_early_bird")
    expect(hasCustomTierFormInput(presetDraft, 50_000)).toBe(false)

    // Editing title, amount, checkbox, or deadline marks input as custom.
    expect(hasCustomTierFormInput({ ...presetDraft, title: "Early Bird - Cờ Gánh" }, 50_000)).toBe(true)
    expect(hasCustomTierFormInput({ ...presetDraft, min_amount: "275000" }, 50_000)).toBe(true)
    expect(hasCustomTierFormInput({ ...presetDraft, requires_shipping: false }, 50_000)).toBe(true)
    expect(hasCustomTierFormInput({ ...presetDraft, available_until: "2027-05-01T20:00" }, 50_000)).toBe(true)
    expect(hasCustomTierFormInput({ ...blank, title: "Gói tự tạo" }, 50_000)).toBe(true)
    expect(hasCustomTierFormInput({ ...blank, is_early_bird: true }, 50_000)).toBe(true)
  })

  it("detects unedited 1-tap preset placeholders accurately without false positives on custom creator brackets (DOS/Give#1848)", () => {
    expect(REWARD_TIER_PRESET_PLACEHOLDERS.length).toBeGreaterThanOrEqual(10)

    // Every unmodified preset must be flagged until edited.
    for (const preset of ALL_REWARD_TIER_PRESETS) {
      const found = findUneditedTierPresetPlaceholders({
        title: preset.title,
        description: preset.description,
        shipping_note: preset.shipping_note,
        requires_shipping: preset.requires_shipping,
      })
      expect(found.length, `preset ${preset.id}`).toBeGreaterThan(0)
    }

    // Matches case/whitespace variants and generic [Tên dự án] / [Tên gói].
    expect(
      findUneditedTierPresetPlaceholders({
        title: "Early Bird - [  tên   sản phẩm ]",
        description: "Gồm quà từ [Tên dự án] và [Tên gói]",
      })
    ).toEqual(["[tên sản phẩm]", "[Tên dự án]", "[Tên gói]"])

    // Ignores shipping_note when requires_shipping is false.
    expect(
      findUneditedTierPresetPlaceholders({
        title: "Early Access - Lạc Việt Quest",
        description: "Mã bản quyền số trên Steam.",
        shipping_note: "Phí vận chuyển [đã bao gồm / thanh toán khi nhận hàng].",
        requires_shipping: false,
      })
    ).toEqual([])
    expect(
      findUneditedTierPresetPlaceholders({
        title: "Bản tiêu chuẩn - Lạc Việt Quest",
        description: "Hộp board game bản in đợt 1.",
        shipping_note: "Phí vận chuyển [đã bao gồm / thanh toán khi nhận hàng].",
        requires_shipping: true,
      })
    ).toEqual(["[đã bao gồm / thanh toán khi nhận hàng]"])

    // Legitimate custom creator brackets are never blocked.
    expect(
      findUneditedTierPresetPlaceholders({
        title: "Gói Sưu Tầm [Bản Giới Hạn 2027]",
        description: "Tặng kèm [Artbook PDF] và huy hiệu đồng.",
        shipping_note: "Giao qua [GHTK / GHN] toàn quốc.",
        requires_shipping: true,
      })
    ).toEqual([])

    const msg = formatUneditedTierPresetPlaceholderMessage(["[Tên sản phẩm]", "[nếu có]", "[30]"])
    expect(msg).toContain("[Tên sản phẩm], [nếu có]")
    expect(msg).toContain("và 1 mục khác")
    expect(msg).not.toContain("\u2014")
  })

  it("keeps the module pure client-safe with zero U+2014 em-dashes and zero Safari < 16.4 lookbehinds", () => {
    const source = readFileSync(resolve(__dirname, "reward-tier-presets.ts"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toMatch(/from\s+["'](?:node:|next\/|@supabase\/)/)
  })
})
