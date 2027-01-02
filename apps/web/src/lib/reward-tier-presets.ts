import type { CampaignStatus, CampaignType } from "./campaigns"

/**
 * Pure client-safe Vietnamese crowdfunding reward tier presets for the
 * organizer editor (`/quan-ly/chien-dich/[id]`, DOS/Give#1836, Give v141C).
 *
 * Zero DB calls, 0 VND AI spend, zero PII (Decree 13/2023 compliant), whole-VND
 * defaults, bracketed editable placeholders, zero U+2014 em-dashes, and zero
 * Safari < 16.4 lookbehind regexes.
 */

export type RewardTierVerticalId = "boardgame_book" | "indie_software" | "craft_hardware_ocop"

export interface RewardTierPreset {
  readonly id: string
  readonly verticalId: RewardTierVerticalId
  /** Short Vietnamese label rendered on the 1-tap preset chip. */
  readonly chipLabel: string
  /** Prefilled tier title with bracketed editable placeholders. */
  readonly title: string
  /** Prefilled tier description with bracketed editable placeholders. */
  readonly description: string
  /** Whole-VND sensible default minimum pledge amount. */
  readonly min_amount: number
  /** Limited slot cap, or null for unlimited. */
  readonly quantity_limit: number | null
  /** Whether backers provide a shipping address at pledge time. */
  readonly requires_shipping: boolean
  /** Marks the tier as Early Bird (must pair with quantity_limit or available_until). */
  readonly is_early_bird: boolean
  /** Optional prefilled shipping note when requires_shipping is true (empty when digital). */
  readonly shipping_note: string
}

export interface RewardTierVerticalFamily {
  readonly id: RewardTierVerticalId
  readonly label: string
  readonly presets: readonly RewardTierPreset[]
}

export interface RewardTierFormDraft {
  readonly title: string
  readonly min_amount: string
  readonly quantity_limit: string
  readonly description: string
  readonly is_early_bird: boolean
  readonly requires_shipping: boolean
  readonly shipping_note: string
  readonly available_until?: string
}

export const REWARD_TIER_VERTICAL_FAMILIES: readonly RewardTierVerticalFamily[] = [
  {
    id: "boardgame_book",
    label: "Board Game / Sách & Truyện tranh",
    presets: [
      {
        id: "boardgame_early_bird",
        verticalId: "boardgame_book",
        chipLabel: "Early Bird",
        title: "Early Bird - [Tên sản phẩm]",
        description:
          "Ưu đãi đặt sớm giới hạn suất dành cho người ủng hộ đầu tiên. Bao gồm 01 [Tên bộ Board Game / cuốn sách] bản tiêu chuẩn kèm [quà tặng đặt sớm, ví dụ: bookmark / thẻ bài promo].",
        min_amount: 249_000,
        quantity_limit: 50,
        requires_shipping: true,
        is_early_bird: true,
        shipping_note: "Giao hàng toàn quốc. Phí vận chuyển [đã bao gồm / thanh toán khi nhận hàng].",
      },
      {
        id: "boardgame_standard",
        verticalId: "boardgame_book",
        chipLabel: "Bản tiêu chuẩn",
        title: "Bản tiêu chuẩn - [Tên sản phẩm]",
        description:
          "Bao gồm 01 [Tên bộ Board Game / cuốn sách] bản in tiêu chuẩn đầy đủ phụ kiện đi kèm và ghi tên bạn trong mục cảm ơn [nếu có].",
        min_amount: 299_000,
        quantity_limit: null,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Giao hàng toàn quốc. Phí vận chuyển [đã bao gồm / thanh toán khi nhận hàng].",
      },
      {
        id: "boardgame_signed_special",
        verticalId: "boardgame_book",
        chipLabel: "Bản đặc biệt ký tên",
        title: "Bản đặc biệt ký tên - [Tên sản phẩm]",
        description:
          "Bao gồm 01 [Tên sản phẩm] phiên bản đặc biệt [bìa cứng / hộp nâng cấp] có chữ ký trực tiếp của [Tên tác giả / nhóm sáng tạo], kèm [bộ postcard / artbook mini / phụ kiện độc quyền].",
        min_amount: 499_000,
        quantity_limit: 100,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Đóng gói chống sốc cẩn thận, giao hàng toàn quốc.",
      },
      {
        id: "boardgame_combo_2",
        verticalId: "boardgame_book",
        chipLabel: "Combo 2 bạn",
        title: "Combo 2 bạn - 2 bộ [Tên sản phẩm]",
        description:
          "Tiết kiệm hơn khi rủ bạn cùng đặt: gồm 02 [Tên bộ Board Game / cuốn sách] bản tiêu chuẩn và toàn bộ quà mở khóa mốc [nếu có], giao chung về 01 địa chỉ.",
        min_amount: 550_000,
        quantity_limit: null,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Giao chung 01 kiện toàn quốc để tối ưu phí vận chuyển.",
      },
      {
        id: "boardgame_combo_5",
        verticalId: "boardgame_book",
        chipLabel: "Combo 5 nhóm",
        title: "Combo 5 nhóm - 5 bộ [Tên sản phẩm]",
        description:
          "Gói ưu đãi dành cho nhóm bạn, câu lạc bộ hoặc tiệm board game: gồm 05 [Tên bộ Board Game / cuốn sách] bản tiêu chuẩn kèm [quà tặng thêm cho nhóm], giao chung 01 địa chỉ.",
        min_amount: 1_250_000,
        quantity_limit: 20,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Đóng thùng carton gia cố, giao chung 01 địa chỉ toàn quốc.",
      },
    ],
  },
  {
    id: "indie_software",
    label: "Indie Game / Phần mềm số",
    presets: [
      {
        id: "indie_early_access",
        verticalId: "indie_software",
        chipLabel: "Early Access",
        title: "Early Access - [Tên game / phần mềm]",
        description:
          "Nhận 01 mã bản quyền số trên [Steam / nền tảng phát hành] và quyền trải nghiệm sớm bản Early Access trước ngày ra mắt chính thức, kèm nhật ký phát triển định kỳ.",
        min_amount: 149_000,
        quantity_limit: 100,
        requires_shipping: false,
        is_early_bird: true,
        shipping_note: "",
      },
      {
        id: "indie_standard_credits",
        verticalId: "indie_software",
        chipLabel: "Bản chuẩn + Tên trong Credits",
        title: "Bản chuẩn + Tên trong Credits - [Tên game / phần mềm]",
        description:
          "Nhận 01 bản quyền đầy đủ khi phát hành chính thức, [nhạc nền số / artbook PDF nếu có] và ghi danh biệt danh của bạn trong mục Credits tri ân người ủng hộ.",
        min_amount: 249_000,
        quantity_limit: null,
        requires_shipping: false,
        is_early_bird: false,
        shipping_note: "",
      },
      {
        id: "indie_collector_box",
        verticalId: "indie_software",
        chipLabel: "Hộp sưu tầm",
        title: "Hộp sưu tầm - [Tên game / phần mềm]",
        description:
          "Bao gồm 01 mã bản quyền đầy đủ, tên trong Credits và hộp sưu tầm vật lý giới hạn gồm [sách artbook in màu / huy hiệu / móc khóa / poster].",
        min_amount: 699_000,
        quantity_limit: 50,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Giao hộp vật lý toàn quốc. Mã bản quyền số gửi riêng sau khi phát hành.",
      },
    ],
  },
  {
    id: "craft_hardware_ocop",
    label: "Thủ công / Phần cứng / Đặc sản OCOP",
    presets: [
      {
        id: "craft_super_early_bird",
        verticalId: "craft_hardware_ocop",
        chipLabel: "Super Early Bird",
        title: "Super Early Bird - [Tên sản phẩm]",
        description:
          "Mức giá ưu đãi tốt nhất dành cho [30] người ủng hộ đầu tiên. Bao gồm 01 [Tên sản phẩm thủ công / thiết bị / hộp đặc sản OCOP] đợt sản xuất đầu tiên kèm [thẻ cảm ơn / phụ kiện tặng kèm].",
        min_amount: 299_000,
        quantity_limit: 30,
        requires_shipping: true,
        is_early_bird: true,
        shipping_note: "Đóng gói bảo vệ theo tiêu chuẩn sản phẩm, giao hàng toàn quốc.",
      },
      {
        id: "craft_standard",
        verticalId: "craft_hardware_ocop",
        chipLabel: "Bản tiêu chuẩn",
        title: "Bản tiêu chuẩn - [Tên sản phẩm]",
        description:
          "Bao gồm 01 [Tên sản phẩm thủ công / thiết bị / hộp đặc sản OCOP] hoàn chỉnh với [định lượng / thông số chính, ví dụ: hộp 500g hoặc bảo hành 12 tháng] và hướng dẫn sử dụng.",
        min_amount: 399_000,
        quantity_limit: null,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Giao hàng toàn quốc. Phí vận chuyển [đã bao gồm / thanh toán khi nhận hàng].",
      },
      {
        id: "craft_family_gift",
        verticalId: "craft_hardware_ocop",
        chipLabel: "Combo gia đình / Quà tặng",
        title: "Combo gia đình / Quà tặng - [Tên sản phẩm]",
        description:
          "Bộ [3] [Tên sản phẩm] đóng gói trong hộp quà tặng trang trọng kèm [thiệp chúc mừng / túi giấy], phù hợp dùng cho gia đình hoặc làm quà biếu đối tác, người thân.",
        min_amount: 899_000,
        quantity_limit: 50,
        requires_shipping: true,
        is_early_bird: false,
        shipping_note: "Hộp quà cứng chống sốc, giao hàng toàn quốc.",
      },
    ],
  },
] as const

export const ALL_REWARD_TIER_PRESETS: readonly RewardTierPreset[] = REWARD_TIER_VERTICAL_FAMILIES.flatMap(
  (family) => family.presets
)

export function getRewardTierVerticalFamily(id: RewardTierVerticalId): RewardTierVerticalFamily {
  return REWARD_TIER_VERTICAL_FAMILIES.find((family) => family.id === id) ?? REWARD_TIER_VERTICAL_FAMILIES[0]
}

export function getRewardTierPresetById(id: string): RewardTierPreset | undefined {
  return ALL_REWARD_TIER_PRESETS.find((preset) => preset.id === id)
}

/**
 * Visibility gate for reward tier presets: visible ONLY for `back` campaigns
 * whose tiers are still editable (`draft` or `changes_requested`, mirroring
 * `canEditTiers(status)` without pulling server/Supabase code into client bundles).
 */
export function canShowRewardTierPresets(campaignType: CampaignType, status: CampaignStatus): boolean {
  return campaignType === "back" && (status === "draft" || status === "changes_requested")
}

/**
 * Resolves a preset's prefilled whole-VND amount so it is never below the
 * campaign's `min_contribution`.
 */
export function resolvePresetMinAmount(preset: Pick<RewardTierPreset, "min_amount">, minContribution = 0): number {
  const safeMin = Number.isFinite(minContribution) && minContribution > 0 ? Math.trunc(minContribution) : 0
  return Math.max(preset.min_amount, safeMin)
}

/** Converts a preset into exact editable form values ready to populate inputs. */
export function buildPresetFormDraft(preset: RewardTierPreset, minContribution = 0): RewardTierFormDraft {
  return {
    title: preset.title,
    min_amount: String(resolvePresetMinAmount(preset, minContribution)),
    quantity_limit: preset.quantity_limit === null ? "" : String(preset.quantity_limit),
    description: preset.description,
    is_early_bird: preset.is_early_bird,
    requires_shipping: preset.requires_shipping,
    shipping_note: preset.requires_shipping ? preset.shipping_note : "",
    available_until: "",
  }
}

export function isBlankTierFormDraft(draft: RewardTierFormDraft): boolean {
  return (
    draft.title.trim() === "" &&
    draft.min_amount.trim() === "" &&
    draft.quantity_limit.trim() === "" &&
    draft.description.trim() === "" &&
    draft.shipping_note.trim() === "" &&
    (draft.available_until ?? "").trim() === "" &&
    !draft.is_early_bird &&
    !draft.requires_shipping
  )
}

function draftsMatch(a: RewardTierFormDraft, b: RewardTierFormDraft): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.min_amount.trim() === b.min_amount.trim() &&
    a.quantity_limit.trim() === b.quantity_limit.trim() &&
    a.description.trim() === b.description.trim() &&
    a.shipping_note.trim() === b.shipping_note.trim() &&
    (a.available_until ?? "").trim() === (b.available_until ?? "").trim() &&
    a.is_early_bird === b.is_early_bird &&
    a.requires_shipping === b.requires_shipping
  )
}

export function findMatchingPreset(draft: RewardTierFormDraft, minContribution = 0): RewardTierPreset | null {
  for (const preset of ALL_REWARD_TIER_PRESETS) {
    if (draftsMatch(draft, buildPresetFormDraft(preset, minContribution))) {
      return preset
    }
  }
  return null
}

/**
 * Returns `true` when the creator has typed or toggled custom values that
 * differ from both a blank form and an unmodified preset snapshot, so clicking
 * another preset chip asks before overwriting.
 */
export function hasCustomTierFormInput(draft: RewardTierFormDraft, minContribution = 0): boolean {
  if (isBlankTierFormDraft(draft)) return false
  if (findMatchingPreset(draft, minContribution) !== null) return false
  return true
}

const BRACKET_TOKEN_RE = /\[[^[\]]+\]/g

function normalizePlaceholderInner(token: string): string {
  return token.slice(1, -1).replace(/\s+/g, " ").trim().toLocaleLowerCase("vi-VN")
}

function formatNormalizedPlaceholder(token: string): string {
  return `[${token.slice(1, -1).replace(/\s+/g, " ").trim()}]`
}

const EXTRA_GENERIC_PRESET_PLACEHOLDERS = ["[Tên dự án]", "[Tên gói]"] as const

function collectPresetPlaceholders(): readonly string[] {
  const seen = new Set<string>()
  const collected: string[] = []
  const addFromText = (text: string) => {
    const matches = text.match(BRACKET_TOKEN_RE)
    if (!matches) return
    for (const raw of matches) {
      const normalized = normalizePlaceholderInner(raw)
      if (!seen.has(normalized)) {
        seen.add(normalized)
        collected.push(formatNormalizedPlaceholder(raw))
      }
    }
  }
  for (const preset of ALL_REWARD_TIER_PRESETS) {
    addFromText(preset.title)
    addFromText(preset.description)
    addFromText(preset.shipping_note)
  }
  for (const extra of EXTRA_GENERIC_PRESET_PLACEHOLDERS) {
    addFromText(extra)
  }
  return collected
}

/** Canonical bracketed placeholders shipped inside the 1-tap reward tier presets. */
export const REWARD_TIER_PRESET_PLACEHOLDERS: readonly string[] = collectPresetPlaceholders()

const PRESET_PLACEHOLDER_LOOKUP = new Set(REWARD_TIER_PRESET_PLACEHOLDERS.map(normalizePlaceholderInner))

export interface RewardTierPlaceholderFields {
  readonly title?: string | null
  readonly description?: string | null
  readonly shipping_note?: string | null
  readonly requires_shipping?: boolean
}

/**
 * Finds unedited 1-tap preset bracketed placeholders remaining in tier fields
 * so creators do not accidentally publish placeholder tokens like
 * `[Tên sản phẩm]` or `[Tên game / phần mềm]`.
 *
 * Matches strictly against known preset placeholder tokens (normalized for
 * case and whitespace) so legitimate custom creator brackets such as
 * `[Bản giới hạn]` or `[PDF]` are never false-positived. Ignores `shipping_note`
 * when `requires_shipping === false`.
 */
export function findUneditedTierPresetPlaceholders(fields: RewardTierPlaceholderFields): string[] {
  const texts: string[] = []
  if (typeof fields.title === "string") texts.push(fields.title)
  if (typeof fields.description === "string") texts.push(fields.description)
  if (fields.requires_shipping !== false && typeof fields.shipping_note === "string") {
    texts.push(fields.shipping_note)
  }

  const found: string[] = []
  const seen = new Set<string>()
  for (const text of texts) {
    const matches = text.match(BRACKET_TOKEN_RE)
    if (!matches) continue
    for (const raw of matches) {
      const normalized = normalizePlaceholderInner(raw)
      if (PRESET_PLACEHOLDER_LOOKUP.has(normalized) && !seen.has(normalized)) {
        seen.add(normalized)
        found.push(formatNormalizedPlaceholder(raw))
      }
    }
  }
  return found
}

/** Builds a plain-Vietnamese validation error message naming unedited preset placeholders. */
export function formatUneditedTierPresetPlaceholderMessage(placeholders: readonly string[]): string {
  const sample = placeholders.slice(0, 2).join(", ")
  const extra = placeholders.length > 2 ? ` và ${placeholders.length - 2} mục khác` : ""
  return `Vui lòng thay thế phần gợi ý trong ngoặc vuông (${sample}${extra}) bằng thông tin thực tế của dự án trước khi lưu.`
}
