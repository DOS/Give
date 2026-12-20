import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  buildDecree93ReadinessChecklist,
  DECREE_93_ADVISORY_NOTE,
  type AccountsWorkbenchSummary,
  type ChecklistTone,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
import { BANKS } from "@/lib/banks"
import { normalizePersonName } from "@/lib/receiving-accounts"
import {
  formatVietnameseBankList,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"

const COUNT = new Intl.NumberFormat("vi-VN")

const CHECKLIST_TONE_MAP: Record<ChecklistTone, BadgeTone> = {
  pass: "brand",
  warning: "warning",
  danger: "danger",
  neutral: "neutral",
}

export interface AccountReadinessMetrics {
  /** Total declared receiving accounts (`summary.totalAccounts`). */
  totalAccounts: number
  /** Total verified receiving accounts (`summary.verifiedCount`). */
  verifiedAccounts: number
  /** Verified accounts currently usable (organizer verified & legal-name parity OK). */
  usableVerifiedAccounts: number
  /** Receiving accounts awaiting finance verification (`summary.pendingCount`). */
  pendingAccounts: number
  /** Receiving accounts currently bound to an active campaign (`summary.boundActiveCount`). */
  boundActiveAccounts: number
  /** Usable verified accounts available to bind to a campaign (`summary.readyToBindCount`). */
  readyToBindAccounts: number
  /** Usable verified accounts with an active Tingee realtime link (always 0 in Safe Mode). */
  realtimeLinkedAccounts: number
  /** Usable verified accounts with a pending Tingee bank confirmation (always 0 in Safe Mode). */
  realtimePendingAccounts: number
  /** Usable verified accounts whose bank supports runtime-enabled realtime linking. */
  realtimeEligibleVerifiedAccounts: number
  /** Usable verified bank accounts reconciling via NAPAS CSV/Excel statements. */
  statementOnlyVerifiedAccounts: number
  /** Total campaigns managed by this organizer. */
  campaignCount: number
}

export type ReadinessStepId = "declare_account" | "verify_ownership" | "reconciliation_mode" | "campaign_launch"

export type ReadinessStepStatus = "done" | "current" | "warning" | "danger" | "pending"

export interface ReadinessStep {
  id: ReadinessStepId
  stepNumber: 1 | 2 | 3 | 4
  title: string
  detail: string
  status: ReadinessStepStatus
  statusLabel: string
  badgeTone: BadgeTone
  infoTip?: {
    id: string
    label: string
    text: string
  }
}

export interface ReadinessActionTarget {
  href: string
  label: string
  /** True for in-page hash jumps (`#...`); false/omitted for Next.js route navigation. */
  isHashAnchor?: boolean
}

export interface ReadinessNextAction {
  hint: string
  primary: ReadinessActionTarget
  secondary?: ReadinessActionTarget
}

export interface OrganizerReadinessPlan {
  steps: readonly ReadinessStep[]
  completedSteps: number
  nextAction: ReadinessNextAction
}

/**
 * Builds plain-Vietnamese progressive-disclosure `<InfoTip>` copy for Step 1
 * (first receiving account registration, DOS/Give#969). Clarifies the one-time
 * 3-step organizer guide email from `Give <no-reply@give.vn>` and truthfully
 * cross-references runtime-enabled `<60s` auto-reconcile banks vs. all NAPAS
 * banks via CSV/Excel statement import (Safe-Mode clean, zero hardcoded counts).
 */
export function buildFirstAccountInfoCopy(realtimeSummary: PublicTingeeRealtimeSummary): {
  label: string
  text: string
} {
  const napasBankCount = COUNT.format(BANKS.length)
  const emailSentence =
    "Khai báo tài khoản nhận đầu tiên cũng tự động gửi một lần duy nhất email hướng dẫn 3 bước cho người tổ chức từ Give <no-reply@give.vn> (riêng biệt với email đăng ký tài khoản DOS.ID)."

  if (!realtimeSummary.isRealtimeEnabled) {
    return {
      label: `Giải thích email hướng dẫn 3 bước và ${napasBankCount} ngân hàng NAPAS khi khai báo tài khoản đầu tiên`,
      text: `${emailSentence} Toàn bộ ${napasBankCount} ngân hàng NAPAS đều được hỗ trợ nhận ủng hộ trực tiếp qua VietQR và đối soát minh bạch qua sao kê CSV/Excel.`,
    }
  }

  const totalCount = COUNT.format(realtimeSummary.totalCount)
  if (realtimeSummary.totalCount === 1) {
    return {
      label: `Giải thích email hướng dẫn 3 bước và đối soát tự động dưới 60 giây cho ${realtimeSummary.scopePhrase}`,
      text: `${emailSentence} Bạn có thể chọn ${realtimeSummary.scopePhrase} để bật đối soát tự động dưới 60 giây sau khi xác minh (xem chi tiết ở Bước 3), hoặc dùng bất kỳ ngân hàng nào trong ${napasBankCount} ngân hàng NAPAS qua sao kê CSV/Excel.`,
    }
  }

  return {
    label: `Giải thích email hướng dẫn 3 bước và ${totalCount} ngân hàng đối soát tự động dưới 60 giây`,
    text: `${emailSentence} Bạn có thể chọn một trong ${totalCount} ngân hàng hỗ trợ để bật đối soát tự động dưới 60 giây sau khi xác minh (xem chi tiết ở Bước 3), hoặc dùng bất kỳ ngân hàng nào trong ${napasBankCount} ngân hàng NAPAS qua sao kê CSV/Excel.`,
  }
}

/**
 * Builds plain-Vietnamese progressive-disclosure `<InfoTip>` copy strictly from
 * runtime `PublicTingeeRealtimeSummary` and `BANKS.length` (zero hardcoded bank
 * counts, zero engineering jargon, Safe-Mode clean).
 */
export function buildReconciliationInfoCopy(realtimeSummary: PublicTingeeRealtimeSummary): {
  label: string
  text: string
} {
  const napasBankCount = COUNT.format(BANKS.length)

  if (!realtimeSummary.isRealtimeEnabled) {
    return {
      label: `Giải thích cách đối soát sao kê cho ${napasBankCount} ngân hàng NAPAS`,
      text: `Toàn bộ ${napasBankCount} ngân hàng NAPAS đều hỗ trợ tải sao kê CSV/Excel để đối soát và công khai từng giao dịch ủng hộ. Tiền đi thẳng vào tài khoản ngân hàng của bạn qua VietQR; Give không giữ tiền và 0% phí nền tảng.`,
    }
  }

  const sentences: string[] = []
  const realCount = COUNT.format(realtimeSummary.realAccountCount)
  const vaCount = COUNT.format(realtimeSummary.vaCount)
  const totalCount = COUNT.format(realtimeSummary.totalCount)

  if (realtimeSummary.hasRealAccount && realtimeSummary.hasVa) {
    sentences.push(
      `Hiện hỗ trợ tự động đối soát dưới 60 giây cho ${totalCount} ngân hàng: ${realCount} ngân hàng kết nối trực tiếp tài khoản thực (${realtimeSummary.realAccountLabels.join(", ")}) và ${vaCount} ngân hàng qua số tài khoản định danh do ngân hàng cấp gắn vào tài khoản của bạn (${realtimeSummary.vaLabels.join(", ")}).`
    )
  } else if (realtimeSummary.hasRealAccount) {
    if (realtimeSummary.realAccountCount === 1) {
      sentences.push(
        `Hiện hỗ trợ tự động đối soát dưới 60 giây qua kết nối trực tiếp tài khoản thực cho ${realtimeSummary.realAccountLabels[0]}.`
      )
    } else {
      sentences.push(
        `Hiện hỗ trợ tự động đối soát dưới 60 giây cho ${realCount} ngân hàng kết nối trực tiếp tài khoản thực (${realtimeSummary.realAccountLabels.join(", ")}).`
      )
    }
  } else if (realtimeSummary.hasVa) {
    if (realtimeSummary.vaCount === 1) {
      sentences.push(
        `Hiện hỗ trợ tự động đối soát dưới 60 giây cho ${realtimeSummary.vaLabels[0]} qua số tài khoản định danh do ngân hàng cấp gắn vào tài khoản của bạn.`
      )
    } else {
      sentences.push(
        `Hiện hỗ trợ tự động đối soát dưới 60 giây cho ${vaCount} ngân hàng qua số tài khoản định danh do ngân hàng cấp gắn vào tài khoản của bạn (${realtimeSummary.vaLabels.join(", ")}).`
      )
    }
  }

  sentences.push("Tiền ủng hộ luôn về thẳng tài khoản ngân hàng của bạn ngay lập tức — Give không giữ tiền.")

  if (realtimeSummary.personalOnlyBankNames.length > 0) {
    sentences.push(
      `Riêng ${formatVietnameseBankList(realtimeSummary.personalOnlyBankNames)} hiện chỉ áp dụng đối soát tự động cho tài khoản cá nhân.`
    )
  }

  const notableStatementBanks = formatVietnameseBankList(realtimeSummary.statementOnlyNotableBankNames)
  sentences.push(
    notableStatementBanks !== ""
      ? `Toàn bộ ${napasBankCount} ngân hàng NAPAS (bao gồm ${notableStatementBanks}) đều hỗ trợ tải sao kê CSV/Excel để đối soát minh bạch hoặc đối chiếu chéo.`
      : `Toàn bộ ${napasBankCount} ngân hàng NAPAS đều hỗ trợ tải sao kê CSV/Excel để đối soát minh bạch hoặc đối chiếu chéo.`
  )

  const label =
    realtimeSummary.totalCount === 1
      ? `Giải thích đối soát tự động dưới 60 giây cho ${realtimeSummary.scopePhrase} và sao kê ${napasBankCount} ngân hàng NAPAS`
      : `Giải thích ${totalCount} ngân hàng tự động đối soát dưới 60 giây và sao kê ${napasBankCount} ngân hàng NAPAS`

  return { label, text: sentences.join(" ") }
}

function buildFallbackMetrics(summary: AccountsWorkbenchSummary): AccountReadinessMetrics {
  const usableVerifiedAccounts = Math.max(0, summary.verifiedCount - summary.unusableVerifiedCount)
  return {
    totalAccounts: summary.totalAccounts,
    verifiedAccounts: summary.verifiedCount,
    usableVerifiedAccounts,
    pendingAccounts: summary.pendingCount,
    boundActiveAccounts: summary.boundActiveCount,
    readyToBindAccounts: summary.readyToBindCount,
    realtimeLinkedAccounts: 0,
    realtimePendingAccounts: 0,
    realtimeEligibleVerifiedAccounts: 0,
    statementOnlyVerifiedAccounts: usableVerifiedAccounts,
    campaignCount: summary.boundActiveCount,
  }
}

/**
 * Pure 4-step organizer readiness model for `/quan-ly/tai-khoan` (DOS/Give#915).
 * Derives every status, bank count, reconciliation option, and next-step CTA
 * truthfully from runtime `PublicTingeeRealtimeSummary` + organizer state.
 */
export function buildOrganizerReadinessPlan({
  organizer,
  readiness,
  realtimeSummary,
}: {
  organizer: WorkbenchOrganizer
  readiness: AccountReadinessMetrics
  realtimeSummary: PublicTingeeRealtimeSummary
}): OrganizerReadinessPlan {
  const napasBankCount = COUNT.format(BANKS.length)
  const hasUsableVerified = readiness.usableVerifiedAccounts > 0
  const firstAccountInfoCopy = buildFirstAccountInfoCopy(realtimeSummary)
  const firstAccountInfoTip = {
    id: "readiness-first-account-info",
    label: firstAccountInfoCopy.label,
    text: firstAccountInfoCopy.text,
  }
  const infoCopy = buildReconciliationInfoCopy(realtimeSummary)

  // Step 1: Add a dedicated zero-custody VietQR receiving bank account
  const step1: ReadinessStep =
    readiness.totalAccounts > 0
      ? {
          id: "declare_account",
          stepNumber: 1,
          title: "Thêm tài khoản ngân hàng nhận riêng",
          detail: `Đã khai báo ${COUNT.format(readiness.totalAccounts)} tài khoản nhận riêng — tiền ủng hộ đi thẳng qua VietQR, Give không giữ tiền.`,
          status: "done",
          statusLabel: `${COUNT.format(readiness.totalAccounts)} tài khoản`,
          badgeTone: "brand",
          infoTip: firstAccountInfoTip,
        }
      : {
          id: "declare_account",
          stepNumber: 1,
          title: "Thêm tài khoản ngân hàng nhận riêng",
          detail:
            "Khai báo một tài khoản ngân hàng đứng tên bạn dùng riêng cho gây quỹ — tiền ủng hộ đi thẳng qua VietQR, Give không giữ tiền.",
          status: "current",
          statusLabel: "Cần thực hiện",
          badgeTone: "info",
          infoTip: firstAccountInfoTip,
        }

  // Step 2: Verify ownership of the receiving account
  let step2: ReadinessStep
  if (hasUsableVerified) {
    step2 = {
      id: "verify_ownership",
      stepNumber: 2,
      title: "Xác minh quyền sở hữu tài khoản nhận",
      detail:
        readiness.pendingAccounts > 0
          ? `${COUNT.format(readiness.usableVerifiedAccounts)} tài khoản đã xác minh và sẵn sàng nhận tiền (${COUNT.format(readiness.pendingAccounts)} tài khoản khác đang chờ xác minh).`
          : `${COUNT.format(readiness.usableVerifiedAccounts)} tài khoản đã xác minh quyền sở hữu và khớp tên pháp lý trên Give.`,
      status: "done",
      statusLabel: `${COUNT.format(readiness.usableVerifiedAccounts)} đã xác minh`,
      badgeTone: "brand",
    }
  } else if (readiness.verifiedAccounts > 0) {
    step2 = {
      id: "verify_ownership",
      stepNumber: 2,
      title: "Xác minh quyền sở hữu tài khoản nhận",
      detail:
        organizer.verification_status !== "verified"
          ? "Tài khoản đã xác minh tạm chưa dùng được cho tới khi hồ sơ người tổ chức hoàn tất xác minh."
          : "Tài khoản đã xác minh đang lệch tên pháp lý sau khi cập nhật hồ sơ. Hãy kiểm tra chi tiết bên dưới.",
      status: "warning",
      statusLabel: "Cần xử lý lại",
      badgeTone: "warning",
    }
  } else if (readiness.pendingAccounts > 0) {
    step2 = {
      id: "verify_ownership",
      stepNumber: 2,
      title: "Xác minh quyền sở hữu tài khoản nhận",
      detail:
        organizer.verification_status !== "verified"
          ? "Hoàn tất chuyển khoản xác minh 10.000 ₫ đúng mã và chờ xác minh hồ sơ người tổ chức để tài chính duyệt."
          : "Chuyển khoản 10.000 ₫ kèm đúng mã xác minh ở danh sách bên dưới để bộ phận tài chính đối chiếu chính chủ.",
      status: "warning",
      statusLabel: `${COUNT.format(readiness.pendingAccounts)} chờ xác minh`,
      badgeTone: "warning",
    }
  } else if (readiness.totalAccounts > 0) {
    step2 = {
      id: "verify_ownership",
      stepNumber: 2,
      title: "Xác minh quyền sở hữu tài khoản nhận",
      detail:
        "Tài khoản đã khai báo hiện chưa đạt xác minh hoặc đang tạm khóa. Hãy xem ghi chú bên dưới hoặc khai báo tài khoản khác.",
      status: "danger",
      statusLabel: "Chưa đạt xác minh",
      badgeTone: "danger",
    }
  } else {
    step2 = {
      id: "verify_ownership",
      stepNumber: 2,
      title: "Xác minh quyền sở hữu tài khoản nhận",
      detail:
        "Sau khi khai báo tài khoản, bạn chuyển khoản 10.000 ₫ kèm mã xác minh để bộ phận tài chính đối chiếu chính chủ.",
      status: "pending",
      statusLabel: "Chưa bắt đầu",
      badgeTone: "neutral",
    }
  }

  // Step 3: Safe-Mode-gated <60s auto-reconcile OR 47-bank NAPAS statement import
  let step3: ReadinessStep
  const reconciliationInfoTip = {
    id: "readiness-reconciliation-info",
    label: infoCopy.label,
    text: infoCopy.text,
  }

  if (!realtimeSummary.isRealtimeEnabled) {
    step3 = hasUsableVerified
      ? {
          id: "reconciliation_mode",
          stepNumber: 3,
          title: "Đối soát sao kê ngân hàng minh bạch",
          detail: `Tải sao kê CSV/Excel tại mục Tải sao kê cho toàn bộ ${napasBankCount} ngân hàng NAPAS để công khai giao dịch chiến dịch.`,
          status: "done",
          statusLabel: `Sao kê ${napasBankCount} ngân hàng`,
          badgeTone: "brand",
          infoTip: reconciliationInfoTip,
        }
      : {
          id: "reconciliation_mode",
          stepNumber: 3,
          title: "Đối soát sao kê ngân hàng minh bạch",
          detail: `Hỗ trợ tải sao kê CSV/Excel cho toàn bộ ${napasBankCount} ngân hàng NAPAS sau khi tài khoản được xác minh.`,
          status: "pending",
          statusLabel: "Sẵn sàng sau xác minh",
          badgeTone: "neutral",
          infoTip: reconciliationInfoTip,
        }
  } else if (readiness.realtimeLinkedAccounts > 0) {
    step3 = {
      id: "reconciliation_mode",
      stepNumber: 3,
      title: "Bật đối soát tự động <60 giây hoặc sao kê",
      detail: `Đã bật đối soát tự động <60 giây cho ${COUNT.format(readiness.realtimeLinkedAccounts)} tài khoản. Bạn vẫn có thể tải sao kê CSV/Excel bất cứ lúc nào.`,
      status: "done",
      statusLabel: `${COUNT.format(readiness.realtimeLinkedAccounts)} TK tự động <60 giây`,
      badgeTone: "brand",
      infoTip: reconciliationInfoTip,
    }
  } else if (hasUsableVerified && readiness.realtimePendingAccounts > 0) {
    step3 = {
      id: "reconciliation_mode",
      stepNumber: 3,
      title: "Bật đối soát tự động <60 giây hoặc sao kê",
      detail: `Đang có ${COUNT.format(readiness.realtimePendingAccounts)} tài khoản chờ bạn hoàn tất xác nhận trên trang ngân hàng để bật đối soát <60 giây.`,
      status: "warning",
      statusLabel: "Đang chờ xác nhận ngân hàng",
      badgeTone: "warning",
      infoTip: reconciliationInfoTip,
    }
  } else if (hasUsableVerified && readiness.realtimeEligibleVerifiedAccounts > 0) {
    step3 = {
      id: "reconciliation_mode",
      stepNumber: 3,
      title: "Bật đối soát tự động <60 giây hoặc sao kê",
      detail: `Có ${COUNT.format(readiness.realtimeEligibleVerifiedAccounts)} tài khoản hỗ trợ đối soát tự động <60 giây — bật ở thẻ tài khoản bên dưới hoặc dùng sao kê CSV/Excel.`,
      status: "current",
      statusLabel: "Có thể bật <60 giây",
      badgeTone: "info",
      infoTip: reconciliationInfoTip,
    }
  } else if (hasUsableVerified) {
    step3 = {
      id: "reconciliation_mode",
      stepNumber: 3,
      title: "Bật đối soát tự động <60 giây hoặc sao kê",
      detail: `Tài khoản đã xác minh đối soát qua sao kê CSV/Excel (${napasBankCount} ngân hàng NAPAS); nếu muốn tự động <60 giây, bạn có thể thêm tài khoản thuộc ${realtimeSummary.scopeShort}.`,
      status: "done",
      statusLabel: `Sao kê ${napasBankCount} ngân hàng`,
      badgeTone: "brand",
      infoTip: reconciliationInfoTip,
    }
  } else {
    step3 = {
      id: "reconciliation_mode",
      stepNumber: 3,
      title: "Bật đối soát tự động <60 giây hoặc sao kê",
      detail: `Sau khi xác minh, bật đối soát tự động <60 giây cho ${realtimeSummary.scopeShort} hoặc dùng sao kê CSV/Excel cho toàn bộ ${napasBankCount} ngân hàng NAPAS.`,
      status: "pending",
      statusLabel: "Tùy chọn sau xác minh",
      badgeTone: "neutral",
      infoTip: reconciliationInfoTip,
    }
  }

  // Step 4: Launch or manage campaign once at least one account is verified & usable
  let step4: ReadinessStep
  if (hasUsableVerified && readiness.boundActiveAccounts > 0) {
    step4 = {
      id: "campaign_launch",
      stepNumber: 4,
      title: "Tạo chiến dịch mới hoặc quản lý chiến dịch",
      detail:
        readiness.readyToBindAccounts > 0
          ? `Đang có ${COUNT.format(readiness.boundActiveAccounts)} tài khoản gắn chiến dịch và ${COUNT.format(readiness.readyToBindAccounts)} tài khoản sẵn sàng cho chiến dịch mới.`
          : "Tài khoản đã gắn với chiến dịch đang hoạt động. Bạn có thể quản lý chiến dịch hiện có hoặc khai báo thêm tài khoản cho chiến dịch mới.",
      status: "done",
      statusLabel: `${COUNT.format(readiness.boundActiveAccounts)} đang gắn chiến dịch`,
      badgeTone: "brand",
    }
  } else if (hasUsableVerified) {
    step4 = {
      id: "campaign_launch",
      stepNumber: 4,
      title: "Tạo chiến dịch mới hoặc quản lý chiến dịch",
      detail:
        readiness.campaignCount > 0
          ? "Tài khoản nhận đã sẵn sàng — gắn vào chiến dịch hiện có hoặc tạo chiến dịch mới ngay."
          : "Tài khoản nhận đã sẵn sàng — tạo chiến dịch đầu tiên ngay để bắt đầu gây quỹ minh bạch.",
      status: "current",
      statusLabel: "Sẵn sàng khởi tạo",
      badgeTone: "brand",
    }
  } else {
    step4 = {
      id: "campaign_launch",
      stepNumber: 4,
      title: "Tạo chiến dịch mới hoặc quản lý chiến dịch",
      detail: "Hoàn tất xác minh tối thiểu 1 tài khoản nhận để tạo chiến dịch và nhận ủng hộ công khai.",
      status: "pending",
      statusLabel: "Cần tài khoản đã xác minh",
      badgeTone: "neutral",
    }
  }

  // Contextual next-step CTA
  let nextAction: ReadinessNextAction
  if (hasUsableVerified) {
    if (readiness.campaignCount === 0) {
      nextAction = {
        hint: "Tài khoản đã sẵn sàng nhận ủng hộ — bắt đầu tạo chiến dịch ngay.",
        primary: { href: "/tao-chien-dich", label: "Tạo chiến dịch ngay" },
        secondary: { href: "/quan-ly/chien-dich", label: "Quản lý chiến dịch" },
      }
    } else if (readiness.readyToBindAccounts > 0) {
      nextAction = {
        hint: `Bạn có ${COUNT.format(readiness.readyToBindAccounts)} tài khoản sẵn sàng — tạo chiến dịch mới hoặc gắn vào chiến dịch hiện có.`,
        primary: { href: "/tao-chien-dich", label: "Tạo chiến dịch mới" },
        secondary: {
          href: "/quan-ly/chien-dich",
          label: `Quản lý chiến dịch (${COUNT.format(readiness.campaignCount)})`,
        },
      }
    } else {
      nextAction = {
        hint: "Các tài khoản đã xác minh đang gắn với chiến dịch của bạn.",
        primary: {
          href: "/quan-ly/chien-dich",
          label: `Quản lý chiến dịch (${COUNT.format(readiness.campaignCount)})`,
        },
        secondary: { href: "/tao-chien-dich", label: "Tạo chiến dịch mới" },
      }
    }
  } else if (readiness.totalAccounts === 0) {
    nextAction = {
      hint: "Bước tiếp theo: khai báo tài khoản ngân hàng đầu tiên ở biểu mẫu bên dưới.",
      primary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
      ...(readiness.campaignCount > 0
        ? {
            secondary: {
              href: "/quan-ly/chien-dich",
              label: `Quản lý chiến dịch (${COUNT.format(readiness.campaignCount)})`,
            },
          }
        : {}),
    }
  } else if (readiness.pendingAccounts > 0) {
    nextAction = {
      hint: "Bước tiếp theo: chuyển khoản xác minh 10.000 ₫ kèm mã xác minh ở danh sách tài khoản bên dưới.",
      primary: { href: "#accounts-heading", label: "Xem mã xác minh bên dưới", isHashAnchor: true },
      secondary:
        readiness.campaignCount > 0
          ? { href: "/quan-ly/chien-dich", label: `Quản lý chiến dịch (${COUNT.format(readiness.campaignCount)})` }
          : { href: "/tao-chien-dich", label: "Chuẩn bị bản nháp chiến dịch" },
    }
  } else {
    nextAction = {
      hint: "Bước tiếp theo: kiểm tra trạng thái tài khoản hiện có hoặc khai báo một tài khoản mới.",
      primary: { href: "#accounts-heading", label: "Kiểm tra trạng thái tài khoản", isHashAnchor: true },
      secondary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
    }
  }

  const steps: readonly ReadinessStep[] = [step1, step2, step3, step4]
  const completedSteps = steps.filter((step) => step.status === "done").length

  return { steps, completedSteps, nextAction }
}

function stepMarkerClass(status: ReadinessStepStatus): string {
  switch (status) {
    case "done":
      return "bg-primary-soft text-primary"
    case "warning":
      return "bg-warning-soft text-warning"
    case "danger":
      return "bg-danger-soft text-danger"
    case "current":
      return "bg-primary text-primary-fg"
    case "pending":
      return "bg-surface text-muted"
  }
}

function renderActionTarget(target: ReadinessActionTarget, variant: "primary" | "secondary") {
  if (target.isHashAnchor) {
    return (
      <a href={target.href} className={buttonClass({ variant })}>
        {target.label}
      </a>
    )
  }
  return (
    <ButtonLink href={target.href} variant={variant}>
      {target.label}
    </ButtonLink>
  )
}

/**
 * Organizer receiving-account readiness progression + advisory Decree 93/2021
 * self-check for `/quan-ly/tai-khoan` (DOS/Give#454, DOS/Give#915).
 *
 * - Safe-Mode-gated via runtime `PublicTingeeRealtimeSummary` (omits `<60s`
 *   promises cleanly when `isRealtimeEnabled` is false; zero hardcoded bank counts).
 * - Progressive disclosure: `<InfoTip>` for direct vs VA + 47-bank statement
 *   details, and native `<details>` for the advisory Decree 93 checklist.
 * - Zero nested `.card` surfaces, semantic tokens only, `>= 44px` touch targets.
 */
export function AccountReadinessChecklist({
  organizer,
  summary,
  readiness,
  realtimeSummary = SAFE_MODE_TINGEE_SUMMARY,
}: {
  organizer: WorkbenchOrganizer
  summary: AccountsWorkbenchSummary
  readiness?: AccountReadinessMetrics
  realtimeSummary?: PublicTingeeRealtimeSummary
}) {
  const effectiveReadiness = readiness ?? buildFallbackMetrics(summary)
  const plan = buildOrganizerReadinessPlan({
    organizer,
    readiness: effectiveReadiness,
    realtimeSummary,
  })
  const decreeItems = buildDecree93ReadinessChecklist(organizer, summary)
  const normalizedLegalName = normalizePersonName(organizer.legal_name)
  const passCount = decreeItems.filter((item) => item.tone === "pass").length
  const hasDecreeDanger = decreeItems.some((item) => item.tone === "danger")

  return (
    <section aria-labelledby="readiness-checklist-heading" className="min-w-0 space-y-5 card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className="hidden size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary sm:flex"
          >
            <ShieldIcon width={20} height={20} />
          </span>
          <div className="min-w-0">
            <h2 id="readiness-checklist-heading" className="text-h3 text-balance text-fg">
              Lộ trình sẵn sàng nhận tiền
            </h2>
            <p className="mt-1 text-sm text-muted">
              Tên pháp lý chuẩn hóa để đối chiếu ngân hàng:{" "}
              <span className="font-mono font-semibold text-fg">{normalizedLegalName || "—"}</span>
            </p>
          </div>
        </div>
        <Badge tone={plan.completedSteps === plan.steps.length ? "brand" : "info"}>
          <span className="tabular-nums">
            {plan.completedSteps}/{plan.steps.length} bước hoàn tất
          </span>
        </Badge>
      </div>

      <ol role="list" className="divide-y divide-border border-t border-border">
        {plan.steps.map((step) => (
          <li
            key={step.id}
            className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span
                aria-hidden
                className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded text-sm font-semibold tabular-nums ${stepMarkerClass(step.status)}`}
              >
                {step.status === "done" ? <CheckIcon width={16} height={16} /> : step.stepNumber}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="font-semibold text-fg">
                    <span className="sr-only">Bước {step.stepNumber}: </span>
                    {step.title}
                  </p>
                  {step.infoTip && (
                    <InfoTip id={step.infoTip.id} label={step.infoTip.label}>
                      {step.infoTip.text}
                    </InfoTip>
                  )}
                </div>
                <p className="mt-0.5 max-w-[68ch] text-sm text-muted">{step.detail}</p>
              </div>
            </div>
            <div className="shrink-0 pl-10 sm:pl-0">
              <Badge
                tone={step.badgeTone}
                icon={
                  step.status === "done" ? (
                    <CheckIcon width={14} height={14} />
                  ) : step.status === "danger" || step.status === "warning" ? (
                    <AlertCircleIcon width={14} height={14} />
                  ) : undefined
                }
              >
                <span className="tabular-nums">{step.statusLabel}</span>
              </Badge>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-[68ch] text-sm text-fg">{plan.nextAction.hint}</p>
        <div className="flex flex-wrap items-center gap-3">
          {renderActionTarget(plan.nextAction.primary, "primary")}
          {plan.nextAction.secondary && renderActionTarget(plan.nextAction.secondary, "secondary")}
        </div>
      </div>

      <details open={hasDecreeDanger || undefined} className="group border-t border-border pt-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <span>Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </span>
          <Badge tone={passCount === decreeItems.length ? "brand" : "info"}>
            <span className="tabular-nums">
              {passCount}/{decreeItems.length} mục đạt
            </span>
          </Badge>
        </summary>

        <div className="mt-3 space-y-3">
          <ul className="divide-y divide-border border-t border-border">
            {decreeItems.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-fg">{item.title}</p>
                  <p className="mt-0.5 text-sm text-muted">{item.detail}</p>
                </div>
                <div className="shrink-0">
                  <Badge
                    tone={CHECKLIST_TONE_MAP[item.tone]}
                    icon={
                      item.tone === "pass" ? (
                        <CheckIcon width={14} height={14} />
                      ) : item.tone === "danger" || item.tone === "warning" ? (
                        <AlertCircleIcon width={14} height={14} />
                      ) : undefined
                    }
                  >
                    {item.statusLabel}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>

          <p className="border-t border-border pt-3 text-sm text-muted">{DECREE_93_ADVISORY_NOTE}</p>
        </div>
      </details>
    </section>
  )
}
