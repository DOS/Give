import { CopyButton } from "@/components/CopyButton"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import {
  buildDecree93ReadinessChecklist,
  DECREE_93_ADVISORY_NOTE,
  type AccountsWorkbenchSummary,
  type ChecklistTone,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
import { formatVnd } from "@/lib/format"
import { VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"
import {
  formatVietnameseBankList,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Builds a masked global-toast target label for bank account copy buttons on
 * `/quan-ly/tai-khoan` so full bank account numbers (and short 4–7 digit
 * charity/vanity numbers where fewer than 4 leading characters would be hidden)
 * never enter the global root `<Toaster />` across navigation (DOS/Give#1282).
 */
export function buildMaskedBankAccountToastLabel(bankName: string, accountNumber: string): string {
  const trimmedBank = bankName.trim()
  const trimmedNumber = accountNumber.trim()
  const base = trimmedBank ? `số tài khoản ${trimmedBank}` : "số tài khoản"
  return trimmedNumber.length >= 8 ? `${base} (****${trimmedNumber.slice(-4)})` : base
}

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
  /** Bound accounts currently blocked/unusable (`summary.boundBlockedCount`). */
  boundBlockedAccounts?: number
  /** Usable verified accounts available to bind to a campaign (`summary.readyToBindCount`). */
  readyToBindAccounts: number
  /** Usable verified accounts with an active automatic bank-notification link (always 0 in Safe Mode). */
  realtimeLinkedAccounts: number
  /** Usable verified accounts with a pending bank confirmation (always 0 in Safe Mode). */
  realtimePendingAccounts: number
  /** Usable verified accounts whose bank supports runtime-enabled automatic notifications. */
  realtimeEligibleVerifiedAccounts: number
  /** Usable verified bank accounts updating via bank statement import. */
  statementOnlyVerifiedAccounts: number
  /** Total campaigns managed by this organizer. */
  campaignCount: number
}

export interface PendingVerificationPreview {
  accountId: string
  bankName: string
  accountNumber: string | null
  verificationCode: string
}

export type NextStepStateId =
  "declare_account" | "verify_pending" | "ready_to_bind" | "active_bound" | "needs_attention"

export interface ReadinessActionTarget {
  href: string
  label: string
  /** True for in-page hash jumps (`#...`); false/omitted for Next.js route navigation. */
  isHashAnchor?: boolean
}

export interface OrganizerNextStep {
  state: NextStepStateId
  eyebrow: string
  title: string
  detail: string
  badgeLabel: string
  badgeTone: BadgeTone
  infoTip?: {
    id: string
    label: string
    text: string
  }
  primary?: ReadinessActionTarget
  secondary?: ReadinessActionTarget
}

/**
 * Builds plain-Vietnamese progressive-disclosure `<InfoTip>` copy for first-time
 * account registration (Safe-Mode truthful, zero hardcoded counts or vendor jargon).
 */
export function buildFirstAccountInfoCopy(realtimeSummary: PublicTingeeRealtimeSummary): {
  label: string
  text: string
} {
  const emailNote = "Lần khai báo đầu tiên cũng gửi một email hướng dẫn nhanh."

  if (!realtimeSummary.isRealtimeEnabled) {
    return {
      label: "Giải thích quy trình xác minh sau khi khai báo tài khoản",
      text: `Sau khi khai báo, bạn chuyển khoản ${formatVnd(VERIFICATION_TRANSFER_AMOUNT)} kèm mã xác minh để Give xác nhận chính chủ, rồi tải sao kê ngân hàng để công khai giao dịch. ${emailNote}`,
    }
  }

  const totalCount = COUNT.format(realtimeSummary.totalCount)
  if (realtimeSummary.totalCount === 1) {
    return {
      label: `Giải thích quy trình xác minh và báo tiền tự động cho ${realtimeSummary.scopePhrase}`,
      text: `Sau khi xác minh, bạn có thể bật báo tiền tự động với ${realtimeSummary.scopePhrase} hoặc tải sao kê với mọi ngân hàng khác. ${emailNote}`,
    }
  }

  return {
    label: `Giải thích quy trình xác minh và ${totalCount} ngân hàng hỗ trợ báo tiền tự động`,
    text: `Sau khi xác minh, bạn có thể bật báo tiền tự động cho ${totalCount} ngân hàng hỗ trợ hoặc tải sao kê với mọi ngân hàng khác. ${emailNote}`,
  }
}

/**
 * Builds plain-Vietnamese progressive-disclosure `<InfoTip>` copy explaining
 * automatic notifications vs bank statement uploads (Safe-Mode clean).
 */
export function buildReconciliationInfoCopy(realtimeSummary: PublicTingeeRealtimeSummary): {
  label: string
  text: string
} {
  if (!realtimeSummary.isRealtimeEnabled) {
    return {
      label: "Giải thích cách cập nhật giao dịch bằng sao kê ngân hàng",
      text: "Bạn có thể tải sao kê từ ngân hàng để cập nhật và công khai từng giao dịch ủng hộ. Tiền đi thẳng vào tài khoản ngân hàng của bạn; Give không giữ tiền và 0% phí nền tảng.",
    }
  }

  const sentences: string[] = []
  const totalCount = COUNT.format(realtimeSummary.totalCount)
  const bankNames = [...realtimeSummary.realAccountLabels, ...realtimeSummary.vaLabels]

  if (realtimeSummary.totalCount === 1 && bankNames.length > 0) {
    sentences.push(`Hiện hỗ trợ bật báo tiền tự động cho ${bankNames[0]}.`)
  } else if (bankNames.length > 0) {
    sentences.push(`Hiện hỗ trợ bật báo tiền tự động cho ${totalCount} ngân hàng (${bankNames.join(", ")}).`)
  }

  sentences.push("Tiền ủng hộ luôn về thẳng tài khoản ngân hàng của bạn ngay lập tức — Give không giữ tiền.")

  if (realtimeSummary.personalOnlyBankNames.length > 0) {
    sentences.push(
      `Riêng ${formatVietnameseBankList(realtimeSummary.personalOnlyBankNames)} hiện chỉ hỗ trợ tài khoản cá nhân khi bật báo tiền tự động.`
    )
  }

  sentences.push("Các ngân hàng khác vẫn cập nhật đầy đủ và minh bạch bằng cách tải sao kê ngân hàng.")

  const label =
    realtimeSummary.totalCount === 1
      ? `Giải thích báo tiền tự động cho ${realtimeSummary.scopePhrase} và tải sao kê ngân hàng`
      : `Giải thích ${totalCount} ngân hàng hỗ trợ báo tiền tự động và tải sao kê ngân hàng`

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
    boundBlockedAccounts: summary.boundBlockedCount,
    readyToBindAccounts: summary.readyToBindCount,
    realtimeLinkedAccounts: 0,
    realtimePendingAccounts: 0,
    realtimeEligibleVerifiedAccounts: 0,
    statementOnlyVerifiedAccounts: usableVerifiedAccounts,
    campaignCount: summary.boundActiveCount,
  }
}

/**
 * Pure state-driven "Bước tiếp theo" model for `/quan-ly/tai-khoan` (DOS/Give#1033).
 * Produces 1 clear plain-Vietnamese next action driven by organizer + account state,
 * strictly Safe-Mode clean (omits automatic-notification prompts when disabled).
 */
export function buildOrganizerNextStep({
  organizer,
  readiness,
  realtimeSummary,
  hasPendingPreview = false,
  hasBindableCampaign,
  bindTargetHref = "#accounts-heading",
  autoNotifyHref = "#accounts-heading",
}: {
  organizer: WorkbenchOrganizer
  readiness: AccountReadinessMetrics
  realtimeSummary: PublicTingeeRealtimeSummary
  hasPendingPreview?: boolean
  hasBindableCampaign?: boolean
  bindTargetHref?: string
  autoNotifyHref?: string
}): OrganizerNextStep {
  const canJumpToBind = hasBindableCampaign ?? readiness.campaignCount > 0
  const boundBlockedAccounts = readiness.boundBlockedAccounts ?? 0
  const usableBoundActiveAccounts =
    readiness.usableVerifiedAccounts > 0 ? Math.max(0, readiness.boundActiveAccounts - boundBlockedAccounts) : 0
  const isOrganizerRejected = organizer.verification_status === "rejected"
  const manageCampaignsTarget: ReadinessActionTarget = {
    href: "/quan-ly/chien-dich",
    label:
      readiness.campaignCount > 0
        ? `Quản lý chiến dịch (${COUNT.format(readiness.campaignCount)})`
        : "Quản lý chiến dịch",
  }

  // 0. Any bound account currently blocked/disabled/unusable -> never show green "ready" state
  if (boundBlockedAccounts > 0 || (readiness.boundActiveAccounts > 0 && readiness.usableVerifiedAccounts === 0)) {
    if (isOrganizerRejected) {
      return {
        state: "needs_attention",
        eyebrow: "Cần xử lý",
        title: "Cập nhật hồ sơ người tổ chức",
        detail:
          "Hồ sơ người tổ chức chưa đạt xác minh nên tài khoản đang gắn chiến dịch tạm không nhận được tiền ủng hộ.",
        badgeLabel: "Cần cập nhật hồ sơ",
        badgeTone: "danger",
        primary: { href: "/tao-chien-dich", label: "Cập nhật hồ sơ" },
        secondary: { href: "#accounts-heading", label: "Xem chi tiết bên dưới", isHashAnchor: true },
      }
    }

    if (organizer.verification_status !== "verified") {
      return {
        state: "needs_attention",
        eyebrow: "Cần lưu ý",
        title: "Chờ xác minh hồ sơ người tổ chức",
        detail:
          "Tài khoản đang gắn chiến dịch tạm không nhận được tiền ủng hộ cho tới khi hồ sơ người tổ chức được duyệt lại.",
        badgeLabel: "Chờ xác minh hồ sơ",
        badgeTone: "warning",
        primary: { href: "#accounts-heading", label: "Xem chi tiết bên dưới", isHashAnchor: true },
      }
    }

    return {
      state: "needs_attention",
      eyebrow: "Cần xử lý",
      title: "Tài khoản đang gắn chiến dịch cần kiểm tra",
      detail:
        "Tài khoản đang gắn chiến dịch hiện tạm khóa hoặc chưa khớp tên pháp lý nên không nhận được tiền ủng hộ. Hãy kiểm tra chi tiết bên dưới.",
      badgeLabel: "Cần xử lý lại",
      badgeTone: "danger",
      primary: { href: "#accounts-heading", label: "Xem chi tiết bên dưới", isHashAnchor: true },
      secondary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
    }
  }

  // 1. No accounts declared yet
  if (readiness.totalAccounts === 0) {
    return {
      state: "declare_account",
      eyebrow: "Bước tiếp theo",
      title: "Khai báo tài khoản ngân hàng đầu tiên",
      detail:
        "Thêm tài khoản đứng tên bạn dùng riêng cho chiến dịch. Tiền ủng hộ đi thẳng vào tài khoản này; Give không giữ tiền.",
      badgeLabel: "Chưa có tài khoản",
      badgeTone: "info",
      primary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
      ...(readiness.campaignCount > 0 ? { secondary: manageCampaignsTarget } : {}),
    }
  }

  // 2. Pending verification with no usable verified account yet
  if (readiness.pendingAccounts > 0 && readiness.usableVerifiedAccounts === 0) {
    const waitingOrganizerProfile = organizer.verification_status !== "verified"
    const secondaryAction: ReadinessActionTarget = isOrganizerRejected
      ? { href: "/tao-chien-dich", label: "Cập nhật hồ sơ" }
      : readiness.campaignCount > 0
        ? manageCampaignsTarget
        : { href: "/tao-chien-dich", label: "Chuẩn bị bản nháp chiến dịch" }

    return {
      state: "verify_pending",
      eyebrow: "Bước tiếp theo",
      title: `Chuyển khoản ${formatVnd(VERIFICATION_TRANSFER_AMOUNT)} để xác minh tài khoản`,
      detail: isOrganizerRejected
        ? `Hồ sơ người tổ chức cần được cập nhật trước khi Give duyệt tài khoản. Bạn vẫn có thể chuyển trước ${formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ tài khoản vừa khai báo tới một tài khoản khác của bạn kèm đúng mã bên dưới.`
        : waitingOrganizerProfile
          ? `Hồ sơ người tổ chức của bạn đang chờ xác minh. Bạn vẫn có thể chuyển trước ${formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ tài khoản vừa khai báo tới một tài khoản khác của bạn kèm đúng mã bên dưới để Give duyệt ngay khi hồ sơ hoàn tất.`
          : `Từ chính tài khoản vừa khai báo, chuyển ${formatVnd(VERIFICATION_TRANSFER_AMOUNT)} tới một tài khoản khác của bạn kèm đúng nội dung bên dưới để bộ phận tài chính xác nhận chính chủ.`,
      badgeLabel: isOrganizerRejected
        ? "Cần cập nhật hồ sơ"
        : waitingOrganizerProfile
          ? "Chờ xác minh hồ sơ"
          : "Chờ tài chính duyệt",
      badgeTone: isOrganizerRejected ? "danger" : "warning",
      infoTip: {
        id: "next-step-verify-info",
        label: "Giải thích cách Give xác minh chuyển khoản 10.000 đồng",
        text: "Give kiểm tra giao dịch trên sao kê của tài khoản (hoặc trang sao kê công khai nếu có) rồi xác minh. Nếu cần, đội ngũ Give sẽ liên hệ để xem biên lai.",
      },
      ...(hasPendingPreview
        ? { secondary: secondaryAction }
        : {
            primary: { href: "#accounts-heading", label: "Xem mã xác minh bên dưới", isHashAnchor: true },
            secondary: secondaryAction,
          }),
    }
  }

  // 3. Verified & ready to bind, with no active bound account yet
  if (readiness.usableVerifiedAccounts > 0 && usableBoundActiveAccounts === 0) {
    if (canJumpToBind) {
      return {
        state: "ready_to_bind",
        eyebrow: "Bước tiếp theo",
        title: "Gắn tài khoản vào chiến dịch",
        detail: "Tài khoản đã được xác minh. Chọn chiến dịch ở bên dưới để gắn và bắt đầu nhận ủng hộ.",
        badgeLabel: "Sẵn sàng gắn",
        badgeTone: "brand",
        primary: { href: bindTargetHref, label: "Gắn tài khoản vào chiến dịch", isHashAnchor: true },
        secondary: { href: "/tao-chien-dich", label: "Tạo chiến dịch mới" },
      }
    }

    return {
      state: "ready_to_bind",
      eyebrow: "Bước tiếp theo",
      title: "Gắn tài khoản vào chiến dịch",
      detail:
        "Tài khoản đã được xác minh và sẵn sàng nhận tiền. Tạo chiến dịch để gắn tài khoản này và bắt đầu gây quỹ.",
      badgeLabel: "Sẵn sàng gắn",
      badgeTone: "brand",
      primary: {
        href: "/tao-chien-dich",
        label: readiness.campaignCount === 0 ? "Tạo chiến dịch ngay" : "Tạo chiến dịch mới",
      },
      ...(readiness.campaignCount > 0 ? { secondary: manageCampaignsTarget } : {}),
    }
  }

  // 4. Active & bound to a campaign (usable verified accounts only)
  if (usableBoundActiveAccounts > 0) {
    const hasPendingAutoNotify = realtimeSummary.isRealtimeEnabled && readiness.realtimePendingAccounts > 0
    const hasUnlinkedAutoNotify =
      realtimeSummary.isRealtimeEnabled &&
      readiness.realtimeEligibleVerifiedAccounts > readiness.realtimeLinkedAccounts &&
      !hasPendingAutoNotify
    const hasActiveAutoNotify = realtimeSummary.isRealtimeEnabled && readiness.realtimeLinkedAccounts > 0
    const reconciliationTip = buildReconciliationInfoCopy(realtimeSummary)

    let detail: string
    if (hasPendingAutoNotify) {
      detail = "Tài khoản đã gắn chiến dịch. Hoàn tất bước xác nhận trên trang ngân hàng để bật báo tiền tự động."
    } else if (hasUnlinkedAutoNotify) {
      detail =
        "Tài khoản đã gắn chiến dịch và sẵn sàng nhận ủng hộ. Bạn có thể bật báo tiền tự động để giao dịch tự cập nhật."
    } else if (hasActiveAutoNotify) {
      detail = "Tiền ủng hộ đi thẳng vào tài khoản đã gắn chiến dịch và tự cập nhật qua báo tiền tự động."
    } else {
      detail =
        "Tiền ủng hộ đi thẳng vào tài khoản đã gắn chiến dịch. Bạn có thể tải sao kê ngân hàng để công khai giao dịch."
    }

    let secondary: ReadinessActionTarget
    if (hasUnlinkedAutoNotify) {
      secondary = { href: autoNotifyHref, label: "Bật báo tiền tự động", isHashAnchor: true }
    } else if (hasPendingAutoNotify) {
      secondary = { href: autoNotifyHref, label: "Hoàn tất báo tiền tự động", isHashAnchor: true }
    } else if (readiness.readyToBindAccounts > 0 && canJumpToBind) {
      secondary = { href: bindTargetHref, label: "Gắn tài khoản vào chiến dịch", isHashAnchor: true }
    } else {
      secondary = { href: "/tao-chien-dich", label: "Tạo chiến dịch mới" }
    }

    return {
      state: "active_bound",
      eyebrow: "Sẵn sàng nhận tiền",
      title: "Tài khoản đã sẵn sàng nhận ủng hộ",
      detail,
      badgeLabel: hasActiveAutoNotify ? "Đang bật báo tiền tự động" : "Đang hoạt động",
      badgeTone: "brand",
      ...(realtimeSummary.isRealtimeEnabled && (hasUnlinkedAutoNotify || hasPendingAutoNotify || hasActiveAutoNotify)
        ? {
            infoTip: {
              id: "next-step-auto-notify-info",
              label: reconciliationTip.label,
              text: reconciliationTip.text,
            },
          }
        : {}),
      primary: manageCampaignsTarget,
      secondary,
    }
  }

  // 5. Fallback: declared accounts exist, none pending and none usable verified
  if (readiness.verifiedAccounts > 0) {
    if (isOrganizerRejected) {
      return {
        state: "needs_attention",
        eyebrow: "Cần xử lý",
        title: "Cập nhật hồ sơ người tổ chức",
        detail: "Hồ sơ người tổ chức cần được cập nhật trước khi tài khoản đã xác minh có thể sử dụng để nhận ủng hộ.",
        badgeLabel: "Cần cập nhật hồ sơ",
        badgeTone: "danger",
        primary: { href: "/tao-chien-dich", label: "Cập nhật hồ sơ" },
        secondary: { href: "#accounts-heading", label: "Xem trạng thái tài khoản", isHashAnchor: true },
      }
    }

    if (organizer.verification_status !== "verified") {
      return {
        state: "needs_attention",
        eyebrow: "Bước tiếp theo",
        title: "Chờ xác minh hồ sơ người tổ chức",
        detail: "Tài khoản đã xác minh sẽ sẵn sàng nhận tiền ngay sau khi hồ sơ người tổ chức của bạn được duyệt.",
        badgeLabel: "Chờ xác minh hồ sơ",
        badgeTone: "warning",
        primary: { href: "#accounts-heading", label: "Xem trạng thái tài khoản", isHashAnchor: true },
      }
    }

    return {
      state: "needs_attention",
      eyebrow: "Cần kiểm tra",
      title: "Kiểm tra tên chủ tài khoản",
      detail:
        "Tên chủ tài khoản đang lệch với tên pháp lý trên hồ sơ. Xem chi tiết bên dưới hoặc khai báo tài khoản khớp tên.",
      badgeLabel: "Cần xử lý lại",
      badgeTone: "warning",
      primary: { href: "#accounts-heading", label: "Xem chi tiết bên dưới", isHashAnchor: true },
      secondary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
    }
  }

  return {
    state: "needs_attention",
    eyebrow: "Bước tiếp theo",
    title: "Khai báo tài khoản nhận tiền mới",
    detail:
      "Tài khoản trước đây chưa đạt xác minh hoặc đang tạm khóa. Xem lý do bên dưới hoặc khai báo tài khoản khác.",
    badgeLabel: "Chưa đạt xác minh",
    badgeTone: "danger",
    primary: { href: "#new-account-heading", label: "Khai báo tài khoản mới", isHashAnchor: true },
    secondary: { href: "#accounts-heading", label: "Xem lý do bên dưới", isHashAnchor: true },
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

/** Shared Decree 93 readiness checklist list + advisory note (reused in both Next-Step card and Advanced disclosure). */
export function Decree93ChecklistBody({
  decreeItems,
}: {
  decreeItems: ReturnType<typeof buildDecree93ReadinessChecklist>
}) {
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border border-t border-border">
        {decreeItems.map((item) => (
          <li
            key={item.id}
            className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-fg">{item.title}</p>
              <p className="mt-0.5 text-sm text-muted">{item.detail}</p>
            </div>
            <div className="min-w-0 sm:shrink-0">
              <Badge
                tone={CHECKLIST_TONE_MAP[item.tone]}
                wrap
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
  )
}

/**
 * State-driven "Bước tiếp theo" card for `/quan-ly/tai-khoan` (DOS/Give#1033).
 *
 * - Surfaces 1 calm, plain-Vietnamese next action right below the header.
 * - Safe-Mode-gated via runtime `PublicTingeeRealtimeSummary` (omits automatic
 *   notification prompts when disabled; zero vendor names or NAPAS jargon).
 * - Zero nested `.card` surfaces, semantic tokens only, `>= 44px` touch targets.
 */
export function AccountReadinessChecklist({
  organizer,
  summary,
  readiness,
  realtimeSummary = SAFE_MODE_TINGEE_SUMMARY,
  pendingVerification = null,
  hasBindableCampaign,
  bindTargetHref = "#accounts-heading",
  autoNotifyHref = "#accounts-heading",
  showDecreeChecklist = true,
}: {
  organizer: WorkbenchOrganizer
  summary: AccountsWorkbenchSummary
  readiness?: AccountReadinessMetrics
  realtimeSummary?: PublicTingeeRealtimeSummary
  pendingVerification?: PendingVerificationPreview | null
  hasBindableCampaign?: boolean
  bindTargetHref?: string
  autoNotifyHref?: string
  showDecreeChecklist?: boolean
}) {
  const effectiveReadiness = readiness ?? buildFallbackMetrics(summary)
  const hasPendingPreview =
    effectiveReadiness.pendingAccounts > 0 &&
    effectiveReadiness.usableVerifiedAccounts === 0 &&
    pendingVerification !== null
  const nextStep = buildOrganizerNextStep({
    organizer,
    readiness: effectiveReadiness,
    realtimeSummary,
    hasPendingPreview,
    hasBindableCampaign,
    bindTargetHref,
    autoNotifyHref,
  })
  const decreeItems = showDecreeChecklist ? buildDecree93ReadinessChecklist(organizer, summary) : []
  const passCount = decreeItems.filter((item) => item.tone === "pass").length
  const hasDecreeDanger = decreeItems.some((item) => item.tone === "danger")
  const trimmedPendingAccountNumber = pendingVerification?.accountNumber?.trim() ?? ""

  return (
    <section aria-labelledby="readiness-checklist-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden
            className={`hidden size-10 shrink-0 items-center justify-center rounded sm:flex ${
              nextStep.badgeTone === "warning"
                ? "bg-warning-soft text-warning"
                : nextStep.badgeTone === "danger"
                  ? "bg-danger-soft text-danger"
                  : "bg-primary-soft text-primary"
            }`}
          >
            {nextStep.badgeTone === "warning" || nextStep.badgeTone === "danger" ? (
              <AlertCircleIcon width={20} height={20} />
            ) : (
              <ShieldIcon width={20} height={20} />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-muted">{nextStep.eyebrow}</p>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <h2 id="readiness-checklist-heading" className="text-h3 text-balance text-fg">
                {nextStep.title}
              </h2>
              {nextStep.infoTip && (
                <InfoTip id={nextStep.infoTip.id} label={nextStep.infoTip.label}>
                  {nextStep.infoTip.text}
                </InfoTip>
              )}
            </div>
            <p className="max-w-[68ch] text-sm text-muted">{nextStep.detail}</p>
          </div>
        </div>
        <Badge
          tone={nextStep.badgeTone}
          wrap
          icon={
            nextStep.badgeTone === "brand" ? (
              <CheckIcon width={14} height={14} />
            ) : nextStep.badgeTone === "warning" || nextStep.badgeTone === "danger" ? (
              <AlertCircleIcon width={14} height={14} />
            ) : undefined
          }
        >
          {nextStep.badgeLabel}
        </Badge>
      </div>

      {hasPendingPreview && pendingVerification && (
        <div className="space-y-3 rounded-md bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-sm font-medium break-words text-fg">
              {pendingVerification.bankName}
              {trimmedPendingAccountNumber.length > 0 ? (
                <>
                  {" "}
                  · <span className="tabular-nums">{trimmedPendingAccountNumber}</span>
                </>
              ) : null}
            </p>
            {trimmedPendingAccountNumber.length > 0 && (
              <CopyButton
                value={trimmedPendingAccountNumber}
                name={`số tài khoản ${pendingVerification.bankName} ${trimmedPendingAccountNumber}`}
                toastLabel={buildMaskedBankAccountToastLabel(pendingVerification.bankName, trimmedPendingAccountNumber)}
                className="min-h-11 px-3 text-sm print:hidden"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RefCode size="lg">{pendingVerification.verificationCode}</RefCode>
            <CopyButton
              value={pendingVerification.verificationCode}
              name="nội dung chuyển khoản xác minh"
              className="min-h-11 print:hidden"
            />
          </div>
          {effectiveReadiness.pendingAccounts > 1 && (
            <p className="text-sm text-muted">
              Còn {COUNT.format(effectiveReadiness.pendingAccounts - 1)} tài khoản khác đang chờ xác minh bên dưới.
            </p>
          )}
        </div>
      )}

      {(nextStep.primary || nextStep.secondary) && (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {nextStep.primary && renderActionTarget(nextStep.primary, "primary")}
          {nextStep.secondary && renderActionTarget(nextStep.secondary, "secondary")}
        </div>
      )}

      {showDecreeChecklist && (
        <details open={hasDecreeDanger || undefined} className="group border-t border-border pt-3">
          <summary className="flex min-h-11 min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span>Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)</span>
                <span data-closed-details-print-note="" className="hidden text-xs font-normal text-muted print:inline">
                  (mở mục này trước khi in để xem đầy đủ)
                </span>
              </span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </span>
            <Badge tone={passCount === decreeItems.length ? "brand" : "info"} wrap>
              <span className="tabular-nums">
                {passCount}/{decreeItems.length} mục đạt
              </span>
            </Badge>
          </summary>

          <div className="mt-3">
            <Decree93ChecklistBody decreeItems={decreeItems} />
          </div>
        </details>
      )}
    </section>
  )
}
