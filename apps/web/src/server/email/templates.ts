import { donationTrackingPath } from "@/lib/contributions"
import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import { formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import {
  describeNotice,
  planCampaign,
  planEndedParagraphs,
  swapDateLabel,
  swappedNewAccountLine,
  swappedOldAccountTarget,
} from "@/lib/notices"
import { NEW_CODE_EVERY_MONTH, periodLabel, planStopOneClickPath, planStopPath } from "@/lib/plans"
import { SLUG_PATTERN } from "@/lib/slug"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"

/**
 * Vietnamese emails of the outbox (DOS/Give#254). Plain HTML with inline
 * styles and a text part; no images, no tracking pixels, no remote content.
 * Everything that comes from a payload (organizer-written titles above all)
 * is escaped. Pledge emails reuse the in-app notice wording (lib/notices).
 *
 * A campaign title appears in a subject only once it passed review: an
 * organizer can edit the title only in draft or changes_requested
 * (give.is_editable_status), so from approval on it is the approved one.
 *
 * Monthly plan emails (DOS/Give#276, design 4.3.4): a month's code
 * (plan_reminder, plan_followup) and the end of a plan (plan_ended). Nothing
 * is ever charged and a month without a transfer is not a debt, so no copy
 * says "quá hạn", "nợ" or "còn thiếu". A reminder carries the plan's stop
 * link, signed by the sender (server/plans/stop-link) and passed in already
 * signed, so this module stays pure.
 */

export const EMAIL_KINDS = [
  "donation_received",
  "pledge_payment_due",
  "pledge_payment_reminder",
  "pledge_lapsed",
  "campaign_approved",
  "campaign_changes_requested",
  "campaign_suspended",
  "campaign_ended",
  "plan_reminder",
  "plan_followup",
  "plan_ended",
  "plan_account_swapped",
  "pledge_account_swapped",
  "give_welcome",
  "organizer_welcome",
] as const
export type EmailKind = (typeof EMAIL_KINDS)[number]

export function isEmailKind(value: unknown): value is EmailKind {
  return typeof value === "string" && (EMAIL_KINDS as readonly string[]).includes(value)
}

/** One leased outbox row, as give.claim_outbox returns it. */
export interface OutboxEmail {
  id: string
  kind: string
  category: "transactional" | "notification"
  to_email: string
  payload: Record<string, unknown> | null
  attempt: number
  idempotency_key: string
  unsubscribe_token: string | null
  reference_code: string | null
  tracking_token: string | null
  /** The plan's stop token (64 hex), minted by claim_outbox for plan reminders and swap notices. */
  stop_token: string | null
}

/** Kinds whose email carries the plan's stop link and must not go out without it. */
export const STOP_LINK_KINDS: readonly EmailKind[] = ["plan_reminder", "plan_followup", "plan_account_swapped"]

export function carriesStopLink(kind: string): boolean {
  return (STOP_LINK_KINDS as readonly string[]).includes(kind)
}

export interface RenderOptions {
  /** The stop token already signed (`<token>.<signature>`, server/plans/stop-link), for plan reminders. */
  signedStopToken?: string | null
  /**
   * Live Tingee realtime-reconciliation summary for onboarding bank copy.
   * Defaults to `SAFE_MODE_TINGEE_SUMMARY` (fail-closed, 47 NAPAS statement-only)
   * when omitted so pure unit tests and unconfigured runtimes never claim live realtime banks.
   */
  realtimeSummary?: PublicTingeeRealtimeSummary
}

export interface RenderedEmail {
  subject: string
  text: string
  html: string
  /** Absolute unsubscribe page URL, linked in the body (notification emails only). */
  unsubscribeUrl: string | null
  /** Absolute one-click endpoint (RFC 8058) for the List-Unsubscribe header. */
  oneClickUnsubscribeUrl: string | null
}

/** Thrown when a row cannot become an email; the sender marks it dead at once. */
export class EmailRenderError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = "EmailRenderError"
  }
}

interface SummaryFact {
  label: string
  value: string
  /** Render reference codes (`GV...`) in monospace (>= 16px per DESIGN.md) for easy visual scanning. */
  mono?: boolean
}

interface HighlightItem {
  metric: string
  label: string
}

interface StepItem {
  number: string
  title: string
  detail: string
}

interface Content {
  subject: string
  /** Hidden inbox preview text shown in Gmail / Apple Mail before the email body. */
  preheader?: string
  /** Subtle green-soft contextual category tag in the branded header bar. */
  eyebrow?: string
  heading: string
  /** Compact tinted summary callout block for key facts. */
  summary?: SummaryFact[]
  paragraphs: string[]
  /** 3-column scannable metric strip (stacks cleanly on narrow phones). */
  highlights?: HighlightItem[]
  /** Clean numbered step rows (`01`, `02`, `03`) with subtle green badges. */
  steps?: StepItem[]
  /** Concise closing trust note shown after structured blocks and before the primary CTA. */
  closingNote?: string
  link: { href: string; label: string } | null
  secondaryLinks?: Array<{ href: string; label: string }>
  note?: string
  /** Replaces the default footer line (why the recipient gets this email). */
  footer?: string
}

const EMAIL_EYEBROWS: Readonly<Record<EmailKind, string>> = {
  donation_received: "Xác nhận ủng hộ",
  pledge_payment_due: "Thanh toán cam kết",
  pledge_payment_reminder: "Nhắc thanh toán",
  pledge_lapsed: "Trạng thái cam kết",
  campaign_approved: "Cập nhật chiến dịch",
  campaign_changes_requested: "Cần chỉnh sửa",
  campaign_suspended: "Thông báo chiến dịch",
  campaign_ended: "Tổng kết chiến dịch",
  plan_reminder: "Ủng hộ định kỳ",
  plan_followup: "Nhắc ủng hộ định kỳ",
  plan_ended: "Ủng hộ định kỳ",
  plan_account_swapped: "Đổi tài khoản nhận",
  pledge_account_swapped: "Đổi tài khoản nhận",
  give_welcome: "Chào mừng · 0% phí",
  organizer_welcome: "Hướng dẫn tổ chức",
}

function text(payload: OutboxEmail["payload"], key: string): string | null {
  const value = payload?.[key]
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

function amount(payload: OutboxEmail["payload"], key: string): number | null {
  const value = payload?.[key]
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null
}

function quoted(payload: OutboxEmail["payload"], noun: string): string {
  const title = text(payload, "campaign_title")
  return title ? `${noun} “${title}”` : `${noun} của bạn`
}

function campaignPath(payload: OutboxEmail["payload"]): string | null {
  const slug = text(payload, "campaign_slug")
  return slug && SLUG_PATTERN.test(slug) ? `/chien-dich/${slug}` : null
}

function organizerPath(payload: OutboxEmail["payload"]): string {
  const id = text(payload, "campaign_id")
  return id && isUuid(id) ? `/quan-ly/chien-dich/${id}` : "/quan-ly/chien-dich"
}

function isBack(payload: OutboxEmail["payload"]): boolean {
  return text(payload, "campaign_type") === "back"
}

const DONATION_CODE = /^GV[0-9A-Z]{6,7}$/

function donationReceived(email: OutboxEmail): Content {
  const p = email.payload
  // The amount is shown only for a transfer in đồng; any other asset (closed
  // for now, design G2) gets the generic wording rather than a wrong unit.
  const received = text(p, "asset") === "VND" ? amount(p, "received_amount") : null
  const code = email.reference_code ?? text(p, "reference_code")
  const title = text(p, "campaign_title")
  const guest = p?.guest === true
  const summary: SummaryFact[] = []
  if (title) summary.push({ label: "Chiến dịch", value: title })
  if (received !== null) summary.push({ label: "Số tiền", value: formatVnd(received) })
  if (code) summary.push({ label: "Mã ủng hộ", value: code, mono: true })

  const preheader =
    received !== null
      ? `Đã ghi nhận ${formatVnd(received)}${code ? ` (mã ${code})` : ""} cho ${quoted(p, "chiến dịch")}.`
      : `Đã ghi nhận khoản ủng hộ${code ? ` (mã ${code})` : ""} cho ${quoted(p, "chiến dịch")}.`

  const paragraphs = [
    `Cảm ơn bạn đã ủng hộ ${quoted(p, "chiến dịch")}. Give đã ghi nhận ${received !== null ? formatVnd(received) : "khoản chuyển của bạn"}${code ? ` (mã ${code})` : ""} vào tài khoản nhận của chiến dịch.`,
    "Tiền đi thẳng vào tài khoản người tổ chức — Give không giữ tiền, và mọi khoản thu chi đều công khai trên sao kê.",
  ]
  let link: Content["link"] = null
  let note: string | undefined
  if (guest) {
    if (code && DONATION_CODE.test(code) && email.tracking_token && /^[0-9a-f]{64}$/.test(email.tracking_token)) {
      link = { href: donationTrackingPath(code, email.tracking_token), label: "Xem khoản ủng hộ" }
      note = "Liên kết này dành riêng cho bạn và hết hạn sau 7 ngày — đừng chuyển tiếp email này."
    } else {
      const path = campaignPath(p)
      link = path ? { href: `${path}/sao-ke`, label: "Xem sao kê công khai" } : null
    }
  } else {
    link = { href: "/quan-ly/dong-gop", label: "Xem các khoản ủng hộ của bạn" }
  }
  return {
    subject: `Give đã nhận khoản ủng hộ của bạn cho ${quoted(p, "chiến dịch")}`,
    preheader,
    heading: "Give đã nhận khoản ủng hộ của bạn",
    summary,
    paragraphs,
    closingNote: "Email này xác nhận Give đã ghi nhận khoản chuyển, không phải hóa đơn hay chứng từ thuế.",
    link,
    note,
  }
}

const NOTICE_KIND: Record<string, string> = {
  pledge_payment_due: "payment_due",
  pledge_payment_reminder: "payment_reminder",
  pledge_lapsed: "pledge_lapsed",
}

function pledgeEmail(email: OutboxEmail): Content {
  const view = describeNotice({
    id: email.id,
    kind: NOTICE_KIND[email.kind],
    campaign_id: text(email.payload, "campaign_id"),
    payload: email.payload,
    created_at: new Date().toISOString(),
    read_at: null,
  })
  return {
    subject: view.title,
    heading: view.title,
    paragraphs: [view.body],
    link: view.href && view.linkLabel ? { href: view.href, label: view.linkLabel } : null,
  }
}

function campaignEnded(email: OutboxEmail): Content {
  const p = email.payload
  const title = text(p, "campaign_title")
  const goal = amount(p, "goal_amount")
  const raised = amount(p, "raised_amount")
  const pledged = amount(p, "pledged_amount")
  const supporters = amount(p, "supporter_count")
  const toStatus = text(p, "to_status")
  const link = { href: organizerPath(p), label: "Mở trang quản lý chiến dịch" }
  if (isBack(p)) {
    const backSummary: SummaryFact[] = []
    if (title) backSummary.push({ label: "Chiến dịch", value: title })
    backSummary.push({
      label: "Kết quả",
      value: toStatus === "succeeded" ? "Đã đạt mục tiêu" : "Chưa đạt mục tiêu",
    })
    if (pledged !== null) backSummary.push({ label: "Tổng cam kết", value: formatVnd(pledged) })
    if (goal !== null) backSummary.push({ label: "Mục tiêu", value: formatVnd(goal) })

    if (toStatus === "succeeded") {
      const lead = `${capitalize(quoted(p, "dự án"))} đã đạt mục tiêu${pledged !== null ? ` với ${formatVnd(pledged)} cam kết` : ""}.`
      return {
        subject: `${capitalize(quoted(p, "dự án"))} đã đạt mục tiêu`,
        preheader: lead,
        heading: "Dự án đã đạt mục tiêu",
        summary: backSummary,
        paragraphs: [
          lead,
          "Give đã gửi yêu cầu thanh toán tới người ủng hộ. Tiền đi thẳng vào tài khoản nhận của bạn — hãy theo dõi các khoản đã nhận và giao quà đúng hẹn.",
        ],
        link,
      }
    }
    const failedLead =
      `${capitalize(quoted(p, "dự án"))} đã kết thúc` +
      (pledged !== null ? ` với ${formatVnd(pledged)} cam kết` : "") +
      ", chưa đạt mục tiêu."
    return {
      subject: `${capitalize(quoted(p, "dự án"))} đã kết thúc và không đạt mục tiêu`,
      preheader: failedLead,
      heading: "Dự án không đạt mục tiêu",
      summary: backSummary,
      paragraphs: [failedLead, "Mọi cam kết đã được hủy và người ủng hộ không phải thanh toán."],
      link,
    }
  }
  const giveSummary: SummaryFact[] = []
  if (title) giveSummary.push({ label: "Chiến dịch", value: title })
  if (raised !== null) giveSummary.push({ label: "Số tiền", value: formatVnd(raised) })
  if (supporters) giveSummary.push({ label: "Người ủng hộ", value: String(supporters) })
  if (goal !== null) giveSummary.push({ label: "Mục tiêu", value: formatVnd(goal) })

  let lead = `${capitalize(quoted(p, "chiến dịch"))} đã kết thúc`
  if (raised !== null) {
    lead += `, nhận được ${formatVnd(raised)}`
    if (supporters) lead += ` từ ${supporters} người ủng hộ`
  }
  return {
    subject: `${capitalize(quoted(p, "chiến dịch"))} đã kết thúc`,
    preheader: `${lead}.`,
    heading: "Chiến dịch đã kết thúc",
    summary: giveSummary,
    paragraphs: [`${lead}.`, "Hãy tiếp tục giải trình các khoản chi để người ủng hộ theo dõi tiến độ sử dụng tiền."],
    link,
  }
}

function capitalize(sentence: string): string {
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

const PLAN_PERIOD = /^\d{4}-\d{2}-01$/
const PLAN_FOOTER = "Bạn nhận email này vì bạn đã đăng ký ủng hộ hằng tháng trên Give."

function planMonth(payload: OutboxEmail["payload"]): string | null {
  const period = text(payload, "plan_period")
  return period && PLAN_PERIOD.test(period) ? periodLabel(period) : null
}

/** plan_reminder (first: the donation issued at sign-up) and plan_followup. */
function planReminder(email: OutboxEmail): Content {
  const p = email.payload
  const followup = email.kind === "plan_followup"
  const first = !followup && p?.first === true
  const title = text(p, "campaign_title")
  const month = planMonth(p)
  const monthly = amount(p, "amount")
  const due = amount(p, "intended_amount") ?? monthly
  const rawCode = email.reference_code ?? text(p, "reference_code")
  const code = rawCode && DONATION_CODE.test(rawCode) ? rawCode : null
  const campaign = planCampaign(p)
  const thisMonth = month ? `tháng ${month}` : "tháng này"

  const summary: SummaryFact[] = []
  if (title) summary.push({ label: "Chiến dịch", value: title })
  if (month) summary.push({ label: "Kỳ ủng hộ", value: `Tháng ${month}` })
  if (due !== null) summary.push({ label: "Số tiền", value: formatVnd(due) })
  if (code) summary.push({ label: "Mã ủng hộ", value: code, mono: true })

  const preheader = code
    ? `Mã ủng hộ ${thisMonth}: ${code}${due !== null ? ` (${formatVnd(due)})` : ""} cho ${campaign}.`
    : `Mã ủng hộ ${thisMonth} cho ${campaign} đã sẵn sàng trên Give.`

  const lead = first
    ? `Cảm ơn bạn đã đăng ký ủng hộ ${monthly !== null ? `${formatVnd(monthly)} ` : ""}mỗi tháng cho ${campaign}.${code ? ` Mã kỳ này là ${code} — mở nút bên dưới để lấy mã QR.` : " Mở nút bên dưới để lấy mã ủng hộ và mã QR."}`
    : followup
      ? `Nhắc nhẹ mã ủng hộ ${thisMonth} cho ${campaign}${code ? ` (${code})` : ""}. Mở nút bên dưới để lấy mã QR.`
      : `Mã ủng hộ ${thisMonth} cho ${campaign}${code ? ` (${code})` : ""} đã sẵn sàng. Mở nút bên dưới để lấy mã QR.`
  const closingNote = followup
    ? "Tiền đi thẳng vào tài khoản của người tổ chức — Give không giữ tiền và không tự trừ tiền; ủng hộ tháng nào tùy bạn chọn. Nếu bạn đã chuyển thì bỏ qua email này — Give có thể đang cập nhật sao kê."
    : "Tiền đi thẳng vào tài khoản của người tổ chức — Give không giữ tiền và không tự trừ tiền; ủng hộ tháng nào tùy bạn chọn. Nếu bạn đã chuyển thì bỏ qua email này."
  const subject = first
    ? `Bạn đã bắt đầu ủng hộ hằng tháng cho ${campaign}`
    : followup
      ? `Nhắc lại: mã ủng hộ ${thisMonth} cho ${campaign}`
      : `Mã ủng hộ ${thisMonth} cho ${campaign}`
  return {
    subject,
    preheader,
    heading: first
      ? "Kế hoạch ủng hộ hằng tháng đã bắt đầu"
      : followup
        ? `Nhắc lại mã ủng hộ ${thisMonth}`
        : `Mã ủng hộ ${thisMonth}`,
    summary,
    paragraphs: [lead, NEW_CODE_EVERY_MONTH],
    closingNote,
    link: { href: "/quan-ly/dong-gop", label: "Xem mã QR tháng này" },
    footer: PLAN_FOOTER,
  }
}

function planEnded(email: OutboxEmail): Content {
  const p = email.payload
  const title = text(p, "campaign_title")
  const monthly = amount(p, "amount")
  const path = campaignPath(p)
  const [stopped, noMoreReminders, templateWarning] = planEndedParagraphs(p)
  const summary: SummaryFact[] = []
  if (title) summary.push({ label: "Chiến dịch", value: title })
  if (monthly !== null && monthly > 0) summary.push({ label: "Mức hằng tháng", value: formatVnd(monthly) })
  return {
    subject: `Kế hoạch ủng hộ hằng tháng cho ${planCampaign(p)} đã dừng`,
    preheader: stopped,
    heading: "Kế hoạch ủng hộ hằng tháng đã dừng",
    summary,
    paragraphs: [`${stopped} ${noMoreReminders}`],
    closingNote: templateWarning,
    link: path
      ? { href: path, label: "Xem trang chiến dịch" }
      : { href: "/quan-ly/dong-gop", label: "Xem các khoản ủng hộ của bạn" },
    footer: PLAN_FOOTER,
  }
}

/** Receiving-account swap notice for active monthly plan donors (DOS/Give#291). */
function planAccountSwapped(email: OutboxEmail): Content {
  const p = email.payload
  const title = text(p, "campaign_title")
  const campaign = planCampaign(p)
  const path = campaignPath(p)
  const date = swapDateLabel(p)
  const newAccountLine = swappedNewAccountLine(p, "Bạn có thể xem thông tin tài khoản nhận mới trên trang chiến dịch.")
  const oldTarget = swappedOldAccountTarget(p, "chiến dịch")

  const summary: SummaryFact[] = []
  if (title) summary.push({ label: "Chiến dịch", value: title })
  if (date) summary.push({ label: "Ngày áp dụng", value: date })

  return {
    subject: `Tài khoản nhận của ${campaign} đã thay đổi`,
    preheader: `${date ? `Ngày ${date}: ` : ""}Tài khoản nhận của ${campaign} đã đổi — email này không yêu cầu chuyển tiền.`,
    heading: "Tài khoản nhận của chiến dịch đã thay đổi",
    summary,
    paragraphs: [
      `${date ? `Ngày ${date}, Give đã duyệt thay đổi tài khoản nhận cho ${campaign}.` : `Give đã duyệt thay đổi tài khoản nhận cho ${campaign}.`} ${newAccountLine}`,
      `Đừng chuyển tiền vào ${oldTarget} và hãy xóa mẫu chuyển cũ trong app ngân hàng nếu đã lưu: tiền gửi vào tài khoản cũ sau ngày đổi sẽ không được ghi nhận cho chiến dịch.`,
    ],
    closingNote:
      "Email này chỉ thông báo, không yêu cầu bạn chuyển tiền — các kỳ nhắc tới sẽ tự hiển thị mã QR mới. Tiền đi thẳng vào tài khoản người tổ chức; Give không giữ tiền và không tự trừ tiền.",
    link: path
      ? { href: path, label: "Xem trang chiến dịch" }
      : { href: "/quan-ly/dong-gop", label: "Xem các khoản ủng hộ của bạn" },
    footer: PLAN_FOOTER,
  }
}

/** Receiving-account swap notice for backers with pledges still awaiting payment (DOS/Give#92). */
function pledgeAccountSwapped(email: OutboxEmail): Content {
  const p = email.payload
  const title = text(p, "campaign_title")
  const project = quoted(p, "dự án")
  const date = swapDateLabel(p)
  const rawCode = email.reference_code ?? text(p, "reference_code")
  const code = rawCode && DONATION_CODE.test(rawCode) ? rawCode : null
  const intended = amount(p, "intended_amount")
  const received = amount(p, "received_amount") ?? 0
  const refunded = amount(p, "refunded_amount") ?? 0
  const due =
    amount(p, "amount_due") ?? (intended !== null ? Math.max(0, intended - Math.max(0, received - refunded)) : null)
  const rawDueAt = text(p, "payment_due_at")
  const dueAt = rawDueAt && !Number.isNaN(Date.parse(rawDueAt)) ? formatDateTime(rawDueAt) : null
  const publicNote = text(p, "public_note")
  const newAccountLine = swappedNewAccountLine(
    p,
    "Bạn có thể xem thông tin tài khoản nhận mới và mã VietQR trên trang cam kết."
  )
  const oldTarget = swappedOldAccountTarget(p, "dự án")

  const summary: SummaryFact[] = []
  if (title) summary.push({ label: "Chiến dịch", value: title })
  if (code) summary.push({ label: "Mã ủng hộ", value: code, mono: true })
  if (due !== null && due > 0) summary.push({ label: "Số tiền", value: formatVnd(due) })
  if (dueAt) summary.push({ label: "Hạn thanh toán", value: dueAt })

  const preheader =
    `Tài khoản nhận mới cho ${project}` +
    (due ? ` — thanh toán ${formatVnd(due)}` : "") +
    (dueAt ? ` trước ${dueAt}` : "") +
    (code ? ` (mã ${code}).` : ".")

  const paymentLine =
    `Hãy thanh toán${due ? ` ${formatVnd(due)}` : ""} vào tài khoản nhận mới${dueAt ? ` trước ${dueAt}` : ""}` +
    (code ? ` (giữ nguyên mã ${code}).` : ".") +
    " Mở nút bên dưới để lấy số tài khoản đầy đủ và mã VietQR mới."

  const paragraphs = [
    `${date ? `Ngày ${date}, Give đã duyệt đổi tài khoản nhận cho ${project}.` : `Give đã duyệt đổi tài khoản nhận cho ${project}.`} ${newAccountLine}`,
    ...(publicNote ? [`Ghi chú công khai: ${publicNote}`] : []),
    paymentLine,
    `Đừng chuyển tiền vào ${oldTarget}: tiền gửi vào tài khoản cũ sau ngày đổi sẽ không được ghi nhận cho cam kết của bạn.`,
  ]

  return {
    subject: `Tài khoản nhận thanh toán của ${project} đã thay đổi`,
    preheader,
    heading: "Tài khoản nhận thanh toán đã thay đổi",
    summary,
    paragraphs,
    closingNote:
      "Tiền đi thẳng vào tài khoản người tổ chức — Give không giữ tiền. Nếu bạn đã chuyển trước khi đổi tài khoản, đừng chuyển lại: Give vẫn ghi nhận theo thời điểm ngân hàng hạch toán.",
    link: code
      ? { href: `/quan-ly/ung-ho/${code}`, label: "Xem thông tin thanh toán mới" }
      : { href: "/quan-ly/dong-gop", label: "Xem các khoản ủng hộ của bạn" },
  }
}

/** One-time onboarding email on a user's first Give.vn sign-in (DOS/Give#962, DOS/Give#1117, DOS/Give#1320). */
function giveWelcome(realtime: PublicTingeeRealtimeSummary): Content {
  const reconciliationHighlight: HighlightItem = realtime.isRealtimeEnabled
    ? { metric: "< 60 giây", label: `Đối chiếu tự động (${realtime.scopePhrase})` }
    : { metric: "47 ngân hàng", label: "Đối chiếu sao kê tự kiểm chứng" }

  return {
    subject: "Chào mừng bạn đến với Give.vn",
    preheader: "0% phí nền tảng, tiền ủng hộ đi thẳng vào tài khoản người tổ chức và sao kê thu chi công khai.",
    heading: "Chào mừng bạn đến với Give.vn",
    paragraphs: [
      "Tài khoản của bạn đã sẵn sàng. Mọi khoản ủng hộ trên Give đều đi thẳng vào tài khoản người tổ chức và công khai sao kê.",
    ],
    highlights: [
      { metric: "0% phí", label: "Tiền đi thẳng, Give không giữ tiền" },
      reconciliationHighlight,
      { metric: "100% công khai", label: "Sao kê thu chi rõ từng giao dịch" },
    ],
    link: { href: "/chien-dich", label: "Khám phá chiến dịch" },
    secondaryLinks: [
      { href: "/tao-chien-dich", label: "Tạo chiến dịch" },
      { href: "/minh-bach", label: "Bảng minh bạch" },
    ],
    footer: "Bạn nhận email này một lần duy nhất vì bạn vừa đăng nhập lần đầu vào Give.vn.",
  }
}

/** One-time 3-step onboarding guide when a user starts organizing on Give.vn (DOS/Give#962, DOS/Give#1117, DOS/Give#1320). */
function organizerWelcome(email: OutboxEmail, realtime: PublicTingeeRealtimeSummary): Content {
  const rawDisplayName = text(email.payload, "display_name")
  const displayName = rawDisplayName ? headerSafe(rawDisplayName) : null
  const greeting = displayName
    ? `Xin chào ${displayName}, dưới đây là 3 bước để chiến dịch của bạn sớm ra mắt trên Give.vn:`
    : "Cảm ơn bạn đã bắt đầu tổ chức chiến dịch trên Give.vn. Dưới đây là 3 bước để chiến dịch sớm ra mắt:"

  const stepOneDetail = realtime.isRealtimeEnabled
    ? `Khai báo và xác minh tài khoản ngân hàng đứng tên bạn, bật đối chiếu tự động < 60 giây tại ${realtime.scopePhrase} hoặc tải sao kê từ 47 ngân hàng Việt Nam.`
    : "Khai báo và xác minh tài khoản ngân hàng đứng tên bạn để tải sao kê từ 47 ngân hàng Việt Nam."

  return {
    subject: "Hướng dẫn bắt đầu tổ chức chiến dịch trên Give.vn",
    preheader: "3 bước ra mắt chiến dịch minh bạch trên Give.vn với bộ VietQR, hồ sơ Nghị định 93 và 0% phí nền tảng.",
    heading: "Bắt đầu tổ chức chiến dịch trên Give.vn",
    paragraphs: [greeting],
    steps: [
      { number: "01", title: "Gắn tài khoản nhận tiền", detail: stepOneDetail },
      {
        number: "02",
        title: "Hoàn thiện & gửi duyệt",
        detail: "Điền câu chuyện, mục tiêu, mốc chi tiêu rồi gửi đội ngũ Give kiểm duyệt.",
      },
      {
        number: "03",
        title: "Ra mắt với bộ VietQR & NĐ 93",
        detail: "Chia sẻ mã VietQR cho người ủng hộ và xuất hồ sơ minh bạch theo Nghị định 93 bất cứ lúc nào.",
      },
    ],
    closingNote: "Mọi khoản ủng hộ đi thẳng vào tài khoản của bạn với 0% phí nền tảng — Give không giữ tiền.",
    link: { href: "/quan-ly/chien-dich", label: "Mở bàn làm việc chiến dịch" },
    secondaryLinks: [{ href: "/quan-ly/tai-khoan", label: "Quản lý tài khoản nhận tiền" }],
    footer: "Bạn nhận email này một lần duy nhất vì bạn vừa bắt đầu tổ chức chiến dịch trên Give.vn.",
  }
}

function content(email: OutboxEmail, realtime: PublicTingeeRealtimeSummary): Content {
  const p = email.payload
  switch (email.kind) {
    case "donation_received":
      return donationReceived(email)
    case "pledge_payment_due":
    case "pledge_payment_reminder":
    case "pledge_lapsed":
      return pledgeEmail(email)
    case "campaign_approved": {
      const noun = isBack(p) ? "dự án" : "chiến dịch"
      return {
        subject: `${capitalize(quoted(p, noun))} đã được duyệt`,
        preheader: `${capitalize(quoted(p, noun))} đã được duyệt và sẵn sàng mở công khai trên Give.vn.`,
        heading: `${capitalize(noun)} đã được duyệt`,
        paragraphs: [
          `Đội ngũ Give đã duyệt ${quoted(p, noun)}. ${capitalize(noun)} sẽ mở công khai đúng lịch bạn đặt, hoặc sau vài phút nếu mở ngay.`,
        ],
        link: { href: organizerPath(p), label: "Mở trang quản lý" },
      }
    }
    case "campaign_changes_requested": {
      const noun = isBack(p) ? "dự án" : "chiến dịch"
      // The title has not passed review yet (that is what this email is
      // about), so it stays out of the subject Give signs.
      return {
        subject: `${capitalize(noun)} của bạn cần chỉnh sửa trước khi được duyệt`,
        preheader: "Xem ghi chú kiểm duyệt trên Give.vn, chỉnh sửa rồi gửi duyệt lại.",
        heading: "Cần chỉnh sửa trước khi duyệt",
        paragraphs: [
          `Đội ngũ Give cần bạn chỉnh sửa ${quoted(p, noun)} trước khi mở công khai. Hãy xem ghi chú kiểm duyệt, cập nhật rồi gửi duyệt lại.`,
        ],
        link: { href: organizerPath(p), label: "Xem ghi chú và chỉnh sửa" },
      }
    }
    case "campaign_suspended": {
      const noun = isBack(p) ? "dự án" : "chiến dịch"
      return {
        subject: `${capitalize(quoted(p, noun))} đang bị tạm dừng`,
        preheader: `${capitalize(quoted(p, noun))} đang bị tạm dừng — mở trang quản lý để xem chi tiết.`,
        heading: `${capitalize(noun)} đang bị tạm dừng`,
        paragraphs: [
          `Give đã tạm dừng ${quoted(p, noun)}. Hãy mở trang quản lý để xem chi tiết và các bước tiếp theo, hoặc phản hồi qua ${GIVE_CONTACT_EMAIL} nếu cần trao đổi.`,
        ],
        link: { href: organizerPath(p), label: "Mở trang quản lý" },
      }
    }
    case "campaign_ended":
      return campaignEnded(email)
    case "plan_reminder":
    case "plan_followup":
      return planReminder(email)
    case "plan_ended":
      return planEnded(email)
    case "plan_account_swapped":
      return planAccountSwapped(email)
    case "pledge_account_swapped":
      return pledgeAccountSwapped(email)
    case "give_welcome":
      return giveWelcome(realtime)
    case "organizer_welcome":
      return organizerWelcome(email, realtime)
    default:
      throw new EmailRenderError(`unknown_kind:${String(email.kind).slice(0, 40)}`)
  }
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c])
}

/** Removes characters a mail header must not carry (CR, LF and other controls). */
function headerSafe(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
}

function absolute(origin: string, path: string): string {
  return new URL(path, origin).toString()
}

/** The page a person opens from the email body; it asks before unsubscribing. */
export function unsubscribePath(token: string): string {
  return `/email/unsubscribe?t=${encodeURIComponent(token)}`
}

/** The endpoint mail clients POST to for one-click unsubscribe (RFC 8058). */
export function oneClickUnsubscribePath(token: string): string {
  return `/api/email/unsubscribe?t=${encodeURIComponent(token)}`
}

/** A signed stop token as server/plans/stop-link makes it: `<64 hex>.<22 base64url>`. */
const SIGNED_STOP_TOKEN = /^[0-9a-f]{64}\.[A-Za-z0-9_-]{22}$/

/** Zero-width padding after hidden preheader text so inbox previews do not pull body text in. */
const PREHEADER_FILLER = "&zwnj;&nbsp;".repeat(24)

const SANS_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
const MONO_FONT = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"

/**
 * Responsive + restrained dark-mode styles for modern email clients
 * (Apple Mail macOS/iOS, Gmail mobile/web). Inline styles carry full light-mode
 * fallback for clients that strip `<style>`. Zero remote assets or `url()`.
 */
const EMAIL_HEAD_STYLE =
  "<style>" +
  "@media only screen and (max-width:600px){" +
  ".email-outer{padding:20px 12px!important}" +
  ".email-header-cell{padding:16px 20px!important}" +
  ".email-card-cell{padding:24px 20px!important}" +
  ".email-heading{font-size:20px!important;line-height:28px!important}" +
  "}" +
  "@media only screen and (max-width:520px){" +
  ".email-highlights-table{table-layout:auto!important}" +
  ".email-highlight-col{display:block!important;width:100%!important;padding:0 0 8px!important;box-sizing:border-box!important}" +
  ".email-highlight-col-last{padding-bottom:0!important}" +
  ".email-cta-table{width:100%!important}" +
  ".email-primary-btn{display:block!important;text-align:center!important;box-sizing:border-box!important}" +
  ".email-secondary-table{width:100%!important}" +
  ".email-secondary-cell{display:block!important;width:100%!important;padding:0 0 8px!important;box-sizing:border-box!important}" +
  ".email-secondary-cell-last{padding-bottom:0!important}" +
  ".email-secondary-btn{display:block!important;text-align:center!important}" +
  "}" +
  "</style>" +
  "<style>" +
  ":root{color-scheme:light dark;supported-color-schemes:light dark}" +
  "@media (prefers-color-scheme:dark){" +
  ".email-body{background-color:#0f1115!important;color:#f2f4f7!important}" +
  ".email-card{background-color:#1e222a!important;border-color:#2a2f38!important;border-top-color:#34d399!important}" +
  ".email-card-header{border-bottom-color:#2a2f38!important}" +
  ".email-brand{color:#34d399!important}" +
  ".email-eyebrow{background-color:#0b2a21!important;color:#34d399!important}" +
  ".email-heading,.email-text,.email-step-title,.email-summary-val{color:#f2f4f7!important}" +
  ".email-muted,.email-footer-text,.email-footer-link{color:#a3aab8!important}" +
  ".email-surface{background-color:#171a20!important}" +
  ".email-highlight-metric{color:#34d399!important}" +
  ".email-step-num{background-color:#0b2a21!important}" +
  ".email-step-num-text{color:#34d399!important}" +
  ".email-summary{background-color:#0b2a21!important;border-left-color:#34d399!important}" +
  ".email-summary-label{color:#6ee7b7!important}" +
  ".email-primary-btn{background-color:#047857!important;border-color:#047857!important;color:#ffffff!important}" +
  ".email-secondary-btn{background-color:#171a20!important;border-color:#2a2f38!important;color:#f2f4f7!important}" +
  ".email-divider{border-top-color:#2a2f38!important}" +
  "}" +
  "</style>"

function renderSummaryHtml(facts: readonly SummaryFact[]): string {
  if (facts.length === 0) return ""
  const rows = facts
    .map((fact, idx) => {
      const pad = idx === facts.length - 1 ? "padding:4px 0 0" : "padding:4px 0 8px"
      const valueStyle = fact.mono
        ? `${pad};font-size:16px;line-height:22px;font-weight:700;color:#111318;font-family:${MONO_FONT};letter-spacing:0.025em;font-variant-numeric:tabular-nums;text-align:right;vertical-align:top`
        : `${pad};font-size:14px;line-height:22px;font-weight:600;color:#111318;font-variant-numeric:tabular-nums;text-align:right;vertical-align:top`
      return (
        `<tr>` +
        `<td class="email-summary-label" style="${pad};padding-right:12px;font-size:13px;line-height:22px;font-weight:500;color:#065f46;vertical-align:top;white-space:nowrap">${escapeHtml(fact.label)}</td>` +
        `<td class="email-summary-val" style="${valueStyle}">${escapeHtml(fact.value)}</td>` +
        `</tr>`
      )
    })
    .join("")
  return (
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-summary" style="width:100%;margin:0 0 20px;background-color:#ecfdf5;border-left:3px solid #047857;border-radius:0 6px 6px 0;border-collapse:separate;border-spacing:0">` +
    `<tr><td style="padding:14px 16px">` +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">${rows}</table>` +
    `</td></tr></table>`
  )
}

function renderHighlightsHtml(items: readonly HighlightItem[]): string {
  if (items.length === 0) return ""
  const widthPct = `${(100 / items.length).toFixed(2)}%`
  const cols = items
    .map((item, idx) => {
      const isLast = idx === items.length - 1
      const colPad =
        items.length === 1
          ? "padding:0"
          : idx === 0
            ? "padding:0 6px 0 0"
            : isLast
              ? "padding:0 0 0 6px"
              : "padding:0 3px"
      const cls = isLast ? "email-highlight-col email-highlight-col-last" : "email-highlight-col"
      return (
        `<td width="${widthPct}" valign="top" class="${cls}" style="${colPad};vertical-align:top">` +
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-surface" style="width:100%;height:100%;border-collapse:separate;border-spacing:0;background-color:#f7f8fa;border-radius:6px">` +
        `<tr><td valign="top" style="padding:14px 12px;font-family:${SANS_FONT}">` +
        `<p class="email-highlight-metric" style="margin:0 0 4px;font-size:16px;line-height:22px;font-weight:700;letter-spacing:-0.01em;color:#047857;font-variant-numeric:tabular-nums">${escapeHtml(item.metric)}</p>` +
        `<p class="email-muted" style="margin:0;font-size:13px;line-height:18px;color:#5b6270">${escapeHtml(item.label)}</p>` +
        `</td></tr></table></td>`
      )
    })
    .join("")
  return (
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-highlights-table" style="width:100%;table-layout:fixed;border-collapse:collapse;margin:4px 0 24px">` +
    `<tr>${cols}</tr></table>`
  )
}

function renderStepsHtml(steps: readonly StepItem[]): string {
  if (steps.length === 0) return ""
  const rows = steps
    .map((step, idx) => {
      const padBottom = idx === steps.length - 1 ? "0" : "14px"
      return (
        `<tr>` +
        `<td width="40" valign="top" style="width:40px;padding:0 0 ${padBottom};vertical-align:top">` +
        `<table role="presentation" width="28" cellspacing="0" cellpadding="0" border="0" class="email-step-num" style="width:28px;height:28px;background-color:#ecfdf5;border-radius:4px;border-collapse:separate;border-spacing:0">` +
        `<tr><td align="center" valign="middle" class="email-step-num-text" style="height:28px;font-family:${MONO_FONT};font-size:13px;line-height:28px;font-weight:700;color:#047857;font-variant-numeric:tabular-nums">${escapeHtml(step.number)}</td></tr>` +
        `</table></td>` +
        `<td valign="top" style="padding:0 0 ${padBottom};vertical-align:top;font-family:${SANS_FONT}">` +
        `<p class="email-step-title" style="margin:0 0 2px;font-size:15px;line-height:22px;font-weight:700;color:#111318">${escapeHtml(step.title)}</p>` +
        `<p class="email-muted" style="margin:0;font-size:14px;line-height:21px;color:#5b6270">${escapeHtml(step.detail)}</p>` +
        `</td></tr>`
      )
    })
    .join("")
  return (
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;margin:4px 0 20px">` +
    `${rows}</table>`
  )
}

function renderSecondaryButtonsHtml(links: readonly { href: string; label: string }[]): string {
  if (links.length === 0) return ""
  const cells = links
    .map((item, idx) => {
      const isLast = idx === links.length - 1
      const cls = isLast ? "email-secondary-cell email-secondary-cell-last" : "email-secondary-cell"
      const pad = isLast ? "padding:0" : "padding:0 8px 0 0"
      return (
        `<td class="${cls}" style="${pad};vertical-align:middle">` +
        `<a href="${escapeHtml(item.href)}" class="email-secondary-btn" style="display:inline-block;padding:9px 14px;border-radius:6px;border:1px solid #d0d5dd;background-color:#ffffff;color:#111318;font-family:${SANS_FONT};font-size:14px;line-height:20px;font-weight:600;text-decoration:none">${escapeHtml(item.label)}</a>` +
        `</td>`
      )
    })
    .join("")
  return (
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="email-secondary-table" style="border-collapse:collapse;margin:12px 0 0">` +
    `<tr>${cells}</tr></table>`
  )
}

/**
 * Subject, text and HTML of one outbox row. `origin` is the site origin the
 * links point to (https://give.vn in Production). A plan reminder needs
 * `options.signedStopToken`; without a well-formed one it is refused
 * (stop_token_missing), so no reminder goes out without its stop link.
 */
export function renderEmail(email: OutboxEmail, origin: string, options: RenderOptions = {}): RenderedEmail {
  if (!isEmailKind(email.kind)) throw new EmailRenderError(`unknown_kind:${String(email.kind).slice(0, 40)}`)
  let stopUrl: string | null = null
  let stopOneClickUrl: string | null = null
  if (carriesStopLink(email.kind)) {
    const signed = options.signedStopToken
    if (!signed || !SIGNED_STOP_TOKEN.test(signed)) throw new EmailRenderError("stop_token_missing")
    stopUrl = absolute(origin, planStopPath(signed))
    stopOneClickUrl = absolute(origin, planStopOneClickPath(signed))
  }
  const realtimeSummary = options.realtimeSummary ?? SAFE_MODE_TINGEE_SUMMARY
  const c = content(email, realtimeSummary)
  const subject = headerSafe(c.subject).slice(0, 200)
  const eyebrow = c.eyebrow ?? EMAIL_EYEBROWS[email.kind]
  const summaryFacts = c.summary ?? []
  const highlights = c.highlights ?? []
  const steps = c.steps ?? []
  const preheader = headerSafe(c.preheader ?? c.paragraphs[0] ?? c.heading).slice(0, 160)
  const link = c.link ? { href: absolute(origin, c.link.href), label: c.link.label } : null
  const secondaryLinks = (c.secondaryLinks ?? []).map((item) => ({
    href: absolute(origin, item.href),
    label: item.label,
  }))
  const unsubscribeUrl =
    email.category === "notification" && email.unsubscribe_token && isUuid(email.unsubscribe_token)
      ? absolute(origin, unsubscribePath(email.unsubscribe_token))
      : null
  if (email.category === "notification" && !unsubscribeUrl) throw new EmailRenderError("unsubscribe_token_missing")

  const footer =
    c.footer ??
    (email.category === "notification"
      ? "Bạn nhận email này vì bạn tổ chức một chiến dịch trên Give."
      : "Email giao dịch gửi tự động từ Give.")
  const help = `Cần hỗ trợ: ${GIVE_CONTACT_EMAIL}.`

  const unsubscribePrompt =
    email.kind === "campaign_ended"
      ? "Không muốn nhận email tổng kết như thế này?"
      : "Không muốn nhận các email thông báo như thế này?"

  const textParts = [c.heading, ""]
  if (summaryFacts.length > 0) {
    textParts.push(...summaryFacts.map((fact) => `${fact.label}: ${fact.value}`), "")
  }
  textParts.push(...c.paragraphs.flatMap((p) => [p, ""]))
  if (highlights.length > 0) {
    textParts.push(...highlights.map((item) => `- ${item.metric} — ${item.label}`), "")
  }
  if (steps.length > 0) {
    textParts.push(...steps.map((step) => `${step.number}. ${step.title}: ${step.detail}`), "")
  }
  if (c.closingNote) textParts.push(c.closingNote, "")
  if (link) textParts.push(`${link.label}: ${link.href}`, "")
  if (secondaryLinks.length > 0) {
    textParts.push(...secondaryLinks.map((item) => `${item.label}: ${item.href}`), "")
  }
  if (c.note) textParts.push(c.note, "")
  textParts.push("--", `${footer} ${help}`)
  if (unsubscribeUrl) textParts.push(`${unsubscribePrompt} Hủy đăng ký: ${unsubscribeUrl}`)
  if (stopUrl) textParts.push(`Không muốn nhận lời nhắc nữa? Dừng ủng hộ hằng tháng: ${stopUrl}`)

  const hasAfterParagraphs =
    highlights.length > 0 ||
    steps.length > 0 ||
    Boolean(c.closingNote) ||
    Boolean(link) ||
    secondaryLinks.length > 0 ||
    Boolean(c.note)

  const paragraphHtml = c.paragraphs
    .map((body, idx) => {
      const isLast = idx === c.paragraphs.length - 1
      const marginBottom = isLast && !hasAfterParagraphs ? "0" : "16px"
      return `<p class="email-text" style="margin:0 0 ${marginBottom};font-family:${SANS_FONT};font-size:15px;line-height:24px;color:#111318">${escapeHtml(body)}</p>`
    })
    .join("")

  const closingHtml = c.closingNote
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-surface" style="width:100%;margin:0 0 20px;background-color:#f7f8fa;border-radius:6px;overflow:hidden;border-collapse:separate;border-spacing:0">` +
      `<tr><td class="email-text" style="padding:12px 14px;font-family:${SANS_FONT};font-size:14px;line-height:21px;color:#111318">${escapeHtml(c.closingNote)}</td></tr></table>`
    : ""

  const ctaMarginTop = highlights.length > 0 || steps.length > 0 || c.closingNote ? "4px" : "8px"
  const primaryCtaHtml = link
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="email-cta-table" style="border-collapse:collapse;margin:${ctaMarginTop} 0 0">` +
      `<tr><td>` +
      `<a href="${escapeHtml(link.href)}" class="email-primary-btn" style="display:inline-block;background-color:#047857;border-top:13px solid #047857;border-bottom:13px solid #047857;border-left:22px solid #047857;border-right:22px solid #047857;border-radius:6px;color:#ffffff;font-family:${SANS_FONT};font-size:15px;line-height:20px;font-weight:700;text-decoration:none">${escapeHtml(link.label)}</a>` +
      `</td></tr></table>`
    : ""

  const noteHtml = c.note
    ? `<p class="email-muted" style="margin:16px 0 0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(c.note)}</p>`
    : ""

  const footerLinkStyle = "color:#5b6270;text-decoration:underline;text-underline-offset:0.2em"
  const unsubscribeHtml = unsubscribeUrl
    ? `<p class="email-footer-text" style="margin:8px 0 0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(unsubscribePrompt)} <a href="${escapeHtml(unsubscribeUrl)}" class="email-footer-link" style="${footerLinkStyle}">Hủy đăng ký</a>.</p>`
    : ""
  const stopHtml = stopUrl
    ? `<p class="email-footer-text" style="margin:8px 0 0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">Không muốn nhận lời nhắc nữa? <a href="${escapeHtml(stopUrl)}" class="email-footer-link" style="${footerLinkStyle}">Dừng ủng hộ hằng tháng</a>.</p>`
    : ""

  const html = [
    "<!DOCTYPE html>",
    '<html lang="vi"><head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(subject)}</title>`,
    EMAIL_HEAD_STYLE,
    "</head>",
    `<body class="email-body" style="margin:0;padding:0;background-color:#f7f8fa;color:#111318;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">`,
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f7f8fa;mso-hide:all">${escapeHtml(preheader)}${PREHEADER_FILLER}</div>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-body" style="width:100%;border-collapse:collapse;background-color:#f7f8fa;margin:0;padding:0">`,
    `<tr><td align="center" class="email-outer" style="padding:32px 16px;font-family:${SANS_FONT}">`,
    `<!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-shell" style="max-width:560px;width:100%;margin:0 auto;border-collapse:collapse;text-align:left">`,
    `<tr><td>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-card" style="width:100%;border-collapse:separate;border-spacing:0;background-color:#ffffff;border:1px solid #e6e8ec;border-top:3px solid #047857;border-radius:6px;overflow:hidden">`,
    `<tr><td class="email-header-cell email-card-header" style="padding:18px 28px;border-bottom:1px solid #e6e8ec">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse"><tr>`,
    `<td style="vertical-align:middle;font-family:${SANS_FONT}"><span class="email-brand" style="font-size:20px;line-height:24px;font-weight:700;letter-spacing:-0.02em;color:#047857">Give.vn</span></td>`,
    `<td align="right" style="vertical-align:middle;font-family:${SANS_FONT}"><span class="email-eyebrow" style="display:inline-block;padding:4px 10px;border-radius:4px;background-color:#ecfdf5;color:#047857;font-size:12px;line-height:16px;font-weight:600;white-space:nowrap">${escapeHtml(eyebrow)}</span></td>`,
    `</tr></table>`,
    `</td></tr>`,
    `<tr><td class="email-card-cell" style="padding:32px 28px;font-family:${SANS_FONT}">`,
    `<h1 class="email-heading" style="margin:0 0 16px;font-family:${SANS_FONT};font-size:22px;line-height:30px;font-weight:700;letter-spacing:-0.015em;color:#111318">${escapeHtml(c.heading)}</h1>`,
    renderSummaryHtml(summaryFacts),
    paragraphHtml,
    renderHighlightsHtml(highlights),
    renderStepsHtml(steps),
    closingHtml,
    primaryCtaHtml,
    renderSecondaryButtonsHtml(secondaryLinks),
    noteHtml,
    `</td></tr></table>`,
    `</td></tr>`,
    `<tr><td style="padding:20px 4px 0;font-family:${SANS_FONT}">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">`,
    `<tr><td class="email-divider" style="border-top:1px solid #e6e8ec;padding-top:16px">`,
    `<p class="email-footer-text" style="margin:0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(footer)} Cần hỗ trợ: <a href="mailto:${escapeHtml(GIVE_CONTACT_EMAIL)}" class="email-footer-link" style="${footerLinkStyle}">${escapeHtml(GIVE_CONTACT_EMAIL)}</a>.</p>`,
    unsubscribeHtml,
    stopHtml,
    `</td></tr></table>`,
    `</td></tr></table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table></body></html>`,
  ].join("")

  // A plan reminder's one-click target stops the plan (RFC 8058, the same
  // signed token as the link in the body).
  const oneClickUnsubscribeUrl =
    stopOneClickUrl ??
    (unsubscribeUrl && email.unsubscribe_token
      ? absolute(origin, oneClickUnsubscribePath(email.unsubscribe_token))
      : null)
  return {
    subject,
    text: textParts.join("\n"),
    html,
    unsubscribeUrl,
    oneClickUnsubscribeUrl,
  }
}
