import type { CampaignStatus, CampaignType, Category } from "./campaigns"
import type { RewardTierStatus } from "./reward-tiers"
import { MIN_GOAL } from "./validation"

/** Minimum trimmed story length (Unicode code points) required by give.transition_campaign. */
export const MIN_STORY_LENGTH = 100
/** Minimum trimmed title length enforced by campaignContentSchema and DB constraints. */
export const MIN_TITLE_LENGTH = 5
/** Maximum trimmed title length enforced by campaignContentSchema and DB constraints. */
export const MAX_TITLE_LENGTH = 120
/** Maximum funding window (60 days) for `back` campaigns in give.transition_campaign. */
export const MAX_BACK_DURATION_DAYS = 60
const MAX_BACK_DURATION_MS = MAX_BACK_DURATION_DAYS * 24 * 60 * 60 * 1000

export type ReadinessCheckId =
  | "title"
  | "category"
  | "summary"
  | "story"
  | "beneficiary"
  | "goal_and_dates"
  | "reward_tier_dates"
  | "receiving_account"
  | "cover_image"
  | "reward_tiers"

export type ReadinessStageId = "profile_verification" | "vietqr_account" | "content_milestones" | "submit_review"

export type ReadinessStageStatus = "complete" | "current" | "upcoming"

export interface ReadinessStageItem {
  id: ReadinessStageId
  stepNumber: 1 | 2 | 3 | 4
  label: string
  detail: string
  passed: boolean
  status: ReadinessStageStatus
  href: string
}

export interface ReadinessCheckItem {
  id: ReadinessCheckId
  label: string
  detail: string
  passed: boolean
  /** True when enforced by give.transition_campaign / submitForReview; false when recommended only. */
  required: boolean
  /** In-page anchor link to the relevant field or section in `/quan-ly/chien-dich/[id]`. */
  href: string
  /** Short jump-link label displayed when the check is incomplete. */
  actionLabel: string
}

export interface CampaignReadiness {
  items: ReadinessCheckItem[]
  requiredItems: ReadinessCheckItem[]
  recommendedItems: ReadinessCheckItem[]
  requiredPassedCount: number
  requiredTotalCount: number
  isReadyToSubmit: boolean
  stages: ReadinessStageItem[]
}

export interface BuildCampaignReadinessStagesInput {
  items: readonly ReadinessCheckItem[]
  isOwner: boolean
  accounts?: ReadinessAccountsInput | null
  campaignStatus?: CampaignStatus
}

export interface ReadinessCampaignInput {
  type: CampaignType
  title: string
  category_id: string | null
  summary: string | null
  story: string | null
  beneficiary_name: string | null
  goal_amount: number
  min_contribution: number
  stretch_goal_amount: number | null
  starts_at: string | null
  ends_at: string | null
  cover_media_id?: string | null
  cover?: { storage_path: string | null } | null
}

export interface ReadinessAccountsInput {
  bound: { verification_status: string } | null
  boundUnusable: string | null
  submitBlocked: string | null
}

export interface ReadinessTierInput {
  id?: string
  title?: string
  status: RewardTierStatus
  available_until: string | null
}

export interface EvaluateCampaignReadinessInput {
  campaign: ReadinessCampaignInput
  categories?: readonly Pick<Category, "id" | "applies_to">[]
  isOwner: boolean
  /** Owner's receiving-account state from loadEditorAccounts, or null when unavailable / co-organizer view. */
  accounts: ReadinessAccountsInput | null
  /**
   * Reward tiers for `back` campaigns:
   * - `undefined`: not applicable (`give`) or omitted by caller
   * - `null`: failed to load on a `back` campaign (fails closed on Early Bird deadline check)
   */
  tiers?: readonly ReadinessTierInput[] | null
  /** Override current time for deterministic tests. */
  now?: Date
}

/** Counts Unicode code points after trimming, matching PostgreSQL char_length(btrim(...)). */
function trimmedCharLength(value: string | null | undefined): number {
  const trimmed = (value ?? "").trim()
  return trimmed === "" ? 0 : Array.from(trimmed).length
}

function parseTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

/**
 * Evaluates pre-submission launch readiness for an editable campaign
 * (`draft` or `changes_requested`), mirroring the exact submission checks in
 * `apps/web/src/app/me/campaigns/actions.ts` and `give.transition_campaign`
 * (DOS/Give#360).
 *
 * The database remains the authority on submission; this helper surfaces
 * required blockers and clearly separated optional recommendations before
 * the organizer submits for review.
 */
export function evaluateCampaignReadiness({
  campaign,
  categories,
  isOwner,
  accounts,
  tiers,
  now = new Date(),
}: EvaluateCampaignReadinessInput): CampaignReadiness {
  const isGive = campaign.type === "give"
  const nowMs = now.getTime()
  const items: ReadinessCheckItem[] = []

  // 1. Title (5..120 chars)
  const titleLen = trimmedCharLength(campaign.title)
  const titlePassed = titleLen >= MIN_TITLE_LENGTH && titleLen <= MAX_TITLE_LENGTH
  items.push({
    id: "title",
    label: "Tiêu đề chiến dịch",
    detail: titlePassed
      ? "Đã đặt tiêu đề hợp lệ."
      : `Tiêu đề cần từ ${MIN_TITLE_LENGTH} đến ${MAX_TITLE_LENGTH} ký tự.`,
    passed: titlePassed,
    required: true,
    href: "#title",
    actionLabel: "Sửa tiêu đề",
  })

  // 2. Category (required by GIVE_SUBMISSION_INCOMPLETE; type match mirrors GIVE_CATEGORY_TYPE_MISMATCH)
  const categoryId = campaign.category_id?.trim() ?? ""
  const matchedCategory =
    categoryId !== "" && categories && categories.length > 0
      ? categories.find((category) => category.id === categoryId)
      : undefined
  const categoryTypeMismatch =
    matchedCategory !== undefined &&
    matchedCategory.applies_to !== "both" &&
    matchedCategory.applies_to !== campaign.type
  const categoryPassed = categoryId !== "" && !categoryTypeMismatch
  items.push({
    id: "category",
    label: "Danh mục",
    detail: categoryPassed
      ? "Đã chọn danh mục phù hợp."
      : categoryTypeMismatch
        ? "Danh mục đã chọn không phù hợp với loại chiến dịch."
        : "Cần chọn một danh mục trước khi gửi duyệt.",
    passed: categoryPassed,
    required: true,
    href: "#category_id",
    actionLabel: "Chọn danh mục",
  })

  // 3. Summary (non-empty trimmed string, GIVE_SUBMISSION_INCOMPLETE)
  const summaryPassed = trimmedCharLength(campaign.summary) > 0
  items.push({
    id: "summary",
    label: "Tóm tắt",
    detail: summaryPassed ? "Đã có tóm tắt chiến dịch." : "Cần viết tóm tắt ngắn trước khi gửi duyệt.",
    passed: summaryPassed,
    required: true,
    href: "#summary",
    actionLabel: "Viết tóm tắt",
  })

  // 4. Story (>= 100 trimmed characters, GIVE_SUBMISSION_INCOMPLETE)
  const storyLen = trimmedCharLength(campaign.story)
  const storyPassed = storyLen >= MIN_STORY_LENGTH
  items.push({
    id: "story",
    label: `Câu chuyện (ít nhất ${MIN_STORY_LENGTH} ký tự)`,
    detail: storyPassed
      ? `Đã đủ nội dung câu chuyện (${storyLen} ký tự).`
      : storyLen === 0
        ? `Chưa viết câu chuyện (cần ít nhất ${MIN_STORY_LENGTH} ký tự).`
        : `Hiện có ${storyLen}/${MIN_STORY_LENGTH} ký tự — cần thêm ít nhất ${MIN_STORY_LENGTH - storyLen} ký tự.`,
    passed: storyPassed,
    required: true,
    href: "#story",
    actionLabel: "Viết câu chuyện",
  })

  // 5. Beneficiary (give campaigns only, GIVE_BENEFICIARY_REQUIRED)
  if (isGive) {
    const beneficiaryPassed = trimmedCharLength(campaign.beneficiary_name) > 0
    items.push({
      id: "beneficiary",
      label: "Người thụ hưởng",
      detail: beneficiaryPassed ? "Đã ghi tên người thụ hưởng." : "Chiến dịch từ thiện cần ghi tên người thụ hưởng.",
      passed: beneficiaryPassed,
      required: true,
      href: "#beneficiary_name",
      actionLabel: "Bổ sung",
    })
  }

  // 6. Goal & funding dates (campaignContentSchema + GIVE_SUBMISSION_DATES_INVALID + GIVE_BACK_DURATION_TOO_LONG)
  const startsAtMs = parseTimestampMs(campaign.starts_at)
  const endsAtMs = parseTimestampMs(campaign.ends_at)
  const effectiveStartMs = startsAtMs ?? nowMs
  const baseGoalInvalid =
    !Number.isFinite(campaign.goal_amount) ||
    campaign.goal_amount < MIN_GOAL ||
    !Number.isFinite(campaign.min_contribution) ||
    campaign.min_contribution <= 0 ||
    campaign.min_contribution > campaign.goal_amount
  const stretchGoalInvalid =
    !isGive &&
    campaign.stretch_goal_amount !== null &&
    (!Number.isFinite(campaign.stretch_goal_amount) || campaign.stretch_goal_amount <= campaign.goal_amount)

  let goalAndDatesDetail = isGive
    ? "Mục tiêu và ngày kết thúc hợp lệ."
    : `Mục tiêu hợp lệ và thời hạn gây quỹ trong giới hạn ${MAX_BACK_DURATION_DAYS} ngày.`
  let goalAndDatesHref = "#ends_at"
  let goalAndDatesPassed = true

  if (baseGoalInvalid) {
    goalAndDatesPassed = false
    goalAndDatesHref = "#goal_amount"
    goalAndDatesDetail = "Kiểm tra lại mục tiêu (tối thiểu 10.000 ₫) và mức góp tối thiểu."
  } else if (stretchGoalInvalid) {
    goalAndDatesPassed = false
    goalAndDatesHref = "#stretch_goal_amount"
    goalAndDatesDetail = "Mục tiêu mở rộng phải lớn hơn mục tiêu chính."
  } else if (campaign.starts_at !== null && startsAtMs === null) {
    goalAndDatesPassed = false
    goalAndDatesHref = "#starts_at"
    goalAndDatesDetail = "Ngày bắt đầu không hợp lệ."
  } else if (endsAtMs === null) {
    goalAndDatesPassed = false
    goalAndDatesDetail = "Cần đặt ngày kết thúc ở tương lai trước khi gửi duyệt."
  } else if (endsAtMs <= nowMs) {
    goalAndDatesPassed = false
    goalAndDatesDetail = "Ngày kết thúc phải ở tương lai."
  } else if (startsAtMs !== null && endsAtMs <= startsAtMs) {
    goalAndDatesPassed = false
    goalAndDatesDetail = "Ngày kết thúc phải sau ngày bắt đầu."
  } else if (!isGive && endsAtMs - effectiveStartMs > MAX_BACK_DURATION_MS) {
    goalAndDatesPassed = false
    goalAndDatesDetail = `Dự án có quà tặng chỉ được gây quỹ tối đa ${MAX_BACK_DURATION_DAYS} ngày.`
  }

  items.push({
    id: "goal_and_dates",
    label: "Mục tiêu và thời hạn gây quỹ",
    detail: goalAndDatesDetail,
    passed: goalAndDatesPassed,
    required: true,
    href: goalAndDatesHref,
    actionLabel:
      goalAndDatesHref === "#goal_amount" || goalAndDatesHref === "#stretch_goal_amount"
        ? "Sửa mục tiêu"
        : "Cập nhật ngày",
  })

  // 7. Early Bird reward tier deadlines (back campaigns only, GIVE_REWARD_TIER_DATES_INVALID)
  if (!isGive) {
    if (tiers === null) {
      items.push({
        id: "reward_tier_dates",
        label: "Thời hạn ưu đãi phần thưởng (Early Bird)",
        detail: "Không tải được danh sách phần thưởng để kiểm tra thời hạn ưu đãi Early Bird. Hãy tải lại trang.",
        passed: false,
        required: true,
        href: "#reward-tiers",
        actionLabel: "Kiểm tra",
      })
    } else if (tiers !== undefined) {
      const activeEarlyBirdWithDeadline = tiers.filter(
        (tier) => tier.status === "active" && tier.available_until !== null
      )
      if (activeEarlyBirdWithDeadline.length > 0) {
        const invalidCount = activeEarlyBirdWithDeadline.filter((tier) => {
          const untilMs = parseTimestampMs(tier.available_until)
          if (untilMs === null) return true
          if (untilMs <= nowMs) return true
          if (untilMs <= effectiveStartMs) return true
          if (endsAtMs !== null && untilMs > endsAtMs) return true
          return false
        }).length

        const tierDatesPassed = invalidCount === 0
        items.push({
          id: "reward_tier_dates",
          label: "Thời hạn ưu đãi phần thưởng (Early Bird)",
          detail: tierDatesPassed
            ? "Thời hạn ưu đãi Early Bird nằm trong lịch gây quỹ."
            : `${invalidCount} mức ưu đãi Early Bird có thời hạn đã qua hoặc nằm ngoài lịch gây quỹ.`,
          passed: tierDatesPassed,
          required: true,
          href: "#reward-tiers",
          actionLabel: "Kiểm tra phần thưởng",
        })
      }
    }
  }

  // 8. Receiving account & verified organizer (owner-only section; enforced for both give & back)
  if (isOwner) {
    let accountPassed = false
    let accountDetail = ""
    let accountActionLabel = "Gắn tài khoản"

    if (accounts === null) {
      accountPassed = false
      accountDetail = "Không tải được trạng thái tài khoản nhận tiền. Hãy tải lại trang để kiểm tra."
      accountActionLabel = "Kiểm tra"
    } else if (accounts.submitBlocked === null) {
      accountPassed = true
      accountDetail = "Đã gắn tài khoản nhận tiền đã xác minh, trùng tên pháp lý của bạn."
    } else if (!accounts.bound) {
      accountPassed = false
      accountDetail = "Cần gắn một tài khoản nhận tiền đã xác minh, đứng tên pháp lý của bạn."
      accountActionLabel = "Gắn tài khoản"
    } else {
      accountPassed = false
      accountDetail = accounts.boundUnusable ?? "Tài khoản nhận tiền đang gắn chưa dùng được để gửi duyệt."
      accountActionLabel = "Kiểm tra tài khoản"
    }

    items.push({
      id: "receiving_account",
      label: "Tài khoản nhận tiền và xác minh danh tính",
      detail: accountDetail,
      passed: accountPassed,
      required: true,
      href: "#receiving-account",
      actionLabel: accountActionLabel,
    })
  }

  // 9. Cover image (recommended, not required by give.transition_campaign)
  const hasCover = Boolean(campaign.cover_media_id || campaign.cover?.storage_path)
  items.push({
    id: "cover_image",
    label: "Ảnh bìa chiến dịch",
    detail: hasCover
      ? "Đã tải ảnh bìa."
      : "Khuyến nghị tải ảnh bìa tỉ lệ 16:9 để trang chiến dịch rõ ràng và đáng tin cậy hơn.",
    passed: hasCover,
    required: false,
    href: "#cover-image",
    actionLabel: "Tải ảnh bìa",
  })

  // 10. Reward tiers presence for back campaigns (recommended, not required by give.transition_campaign)
  if (!isGive && tiers != null) {
    const activeTierCount = tiers.filter((tier) => tier.status === "active").length
    const hasActiveTiers = activeTierCount > 0
    items.push({
      id: "reward_tiers",
      label: "Các mức phần thưởng",
      detail: hasActiveTiers
        ? `Đã thiết lập ${activeTierCount} mức phần thưởng đang mở.`
        : "Khuyến nghị thêm ít nhất một mức phần thưởng; vẫn có thể gửi duyệt nếu không tặng quà.",
      passed: hasActiveTiers,
      required: false,
      href: "#reward-tiers",
      actionLabel: "Thêm phần thưởng",
    })
  }

  const requiredItems = items.filter((item) => item.required)
  const recommendedItems = items.filter((item) => !item.required)
  const requiredPassedCount = requiredItems.filter((item) => item.passed).length
  const stages = buildCampaignReadinessStages({ items, isOwner, accounts })

  return {
    items,
    requiredItems,
    recommendedItems,
    requiredPassedCount,
    requiredTotalCount: requiredItems.length,
    isReadyToSubmit: requiredPassedCount === requiredItems.length,
    stages,
  }
}

/**
 * Derives the 4 macro launch stages from the campaign readiness items and
 * receiving-account state (DOS/Give#732):
 * 1. Hồ sơ & Xác minh
 * 2. Tài khoản nhận VietQR
 * 3. Nội dung & Mốc
 * 4. Gửi duyệt
 */
export function buildCampaignReadinessStages({
  items,
  isOwner,
  accounts,
  campaignStatus,
}: BuildCampaignReadinessStagesInput): ReadinessStageItem[] {
  const receivingAccountItem = items.find((item) => item.id === "receiving_account")

  let profilePassed = true
  let profileDetail = "Hồ sơ người tổ chức đã sẵn sàng."
  const profileHref = isOwner ? "#receiving-account" : "#content"

  if (!isOwner) {
    profilePassed = true
    profileDetail = "Do người tổ chức chính quản lý."
  } else if (accounts === null) {
    profilePassed = false
    profileDetail = "Không tải được trạng thái hồ sơ người tổ chức."
  } else if (!receivingAccountItem?.passed) {
    const unusableText = accounts?.boundUnusable ?? receivingAccountItem?.detail ?? ""
    if (
      unusableText.includes("Hồ sơ người tổ chức") ||
      unusableText.includes("không trùng tên pháp lý") ||
      unusableText.includes("Không tải được")
    ) {
      profilePassed = false
      profileDetail = unusableText
    }
  }

  let accountPassed = true
  let accountDetail = "Đã gắn tài khoản nhận tiền đã xác minh, trùng tên pháp lý của bạn."
  const accountHref = isOwner ? "#receiving-account" : "#content"

  if (!isOwner) {
    accountPassed = true
    accountDetail = "Do người tổ chức chính gắn tài khoản."
  } else if (receivingAccountItem) {
    accountPassed = receivingAccountItem.passed
    accountDetail = receivingAccountItem.detail
  } else if (accounts !== undefined) {
    accountPassed = accounts !== null && accounts.submitBlocked === null
    if (!accountPassed) {
      accountDetail =
        accounts === null
          ? "Không tải được trạng thái tài khoản nhận tiền."
          : (accounts.boundUnusable ?? "Cần gắn một tài khoản nhận tiền đã xác minh, đứng tên pháp lý của bạn.")
    }
  } else {
    accountPassed = false
    accountDetail = "Cần gắn một tài khoản nhận tiền đã xác minh, đứng tên pháp lý của bạn."
  }

  const requiredContentItems = items.filter((item) => item.required && item.id !== "receiving_account")
  const failedContentItems = requiredContentItems.filter((item) => !item.passed)
  const contentPassed = failedContentItems.length === 0
  const contentDetail = contentPassed
    ? "Đã đủ nội dung và thời hạn bắt buộc."
    : `Còn thiếu ${failedContentItems.length} mục nội dung bắt buộc.`
  const contentHref = contentPassed ? "#content" : (failedContentItems[0]?.href ?? "#content")

  const allPrerequisitesPassed = profilePassed && accountPassed && contentPassed
  const isSubmittedStatus =
    campaignStatus !== undefined && campaignStatus !== "draft" && campaignStatus !== "changes_requested"
  const submitPassed = allPrerequisitesPassed
  const submitDetail =
    allPrerequisitesPassed && isSubmittedStatus
      ? "Đã gửi kiểm duyệt."
      : allPrerequisitesPassed
        ? isOwner
          ? "Sẵn sàng — Đi tới mục Gửi duyệt."
          : "Nội dung đã đủ để người tổ chức chính gửi duyệt."
        : "Hoàn tất các bước trên trước khi gửi duyệt."
  const submitHref = isOwner ? "#status" : "#content"

  const prereqPassed = [profilePassed, accountPassed, contentPassed] as const
  const firstIncompleteIndex = prereqPassed.findIndex((passed) => !passed)
  const stageStatusFor = (index: 0 | 1 | 2): ReadinessStageStatus => {
    if (prereqPassed[index]) return "complete"
    return index === firstIncompleteIndex ? "current" : "upcoming"
  }

  const submitStatus: ReadinessStageStatus =
    allPrerequisitesPassed && isSubmittedStatus ? "complete" : allPrerequisitesPassed ? "current" : "upcoming"

  return [
    {
      id: "profile_verification",
      stepNumber: 1,
      label: "Hồ sơ & Xác minh",
      detail: profileDetail,
      passed: profilePassed,
      status: stageStatusFor(0),
      href: profileHref,
    },
    {
      id: "vietqr_account",
      stepNumber: 2,
      label: "Tài khoản nhận VietQR",
      detail: accountDetail,
      passed: accountPassed,
      status: stageStatusFor(1),
      href: accountHref,
    },
    {
      id: "content_milestones",
      stepNumber: 3,
      label: "Nội dung & Mốc",
      detail: contentDetail,
      passed: contentPassed,
      status: stageStatusFor(2),
      href: contentHref,
    },
    {
      id: "submit_review",
      stepNumber: 4,
      label: isOwner ? "Gửi duyệt" : "Chờ chủ chiến dịch duyệt",
      detail: submitDetail,
      passed: submitPassed,
      status: submitStatus,
      href: submitHref,
    },
  ]
}
