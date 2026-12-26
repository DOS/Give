import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import type { ReactNode } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { PledgeLiveStatus } from "@/components/PledgeLiveStatus"
import { ThankYouCardButton } from "@/components/ThankYouCardButton"
import { TransferDetails } from "@/components/TransferDetails"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout, type CalloutTone } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import { Money } from "@/components/ui/Money"
import { PledgeStatusBadge } from "@/components/ui/PledgeStatusBadge"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { getPublicOrganizer, isPublicStatus, type CampaignStatus } from "@/lib/campaigns"
import { buildPublicStatementVerificationLink } from "@/lib/donation-receipt"
import { formatDateTime, formatVnd } from "@/lib/format"
import { buildPledgeReceiptModel, isPledgeReceiptEligible, resolvePledgeThankYouAmount } from "@/lib/pledge-receipt"
import {
  acceptsPledges,
  awaitsPayment,
  overpaid,
  deliveryMonth,
  paymentWindowClosed,
  fulfillmentLabel,
  paymentView,
  readShippingAddress,
} from "@/lib/pledges"
import { stopHoldsPledge } from "@/lib/payment-requests"
import { dbAs, dbService } from "@/lib/supabase"
import {
  canBackerSubmitSurvey,
  getCampaignSurvey,
  getPledgeSurveyResponse,
  isSurveyFulfillmentLocked,
  SURVEY_TEXT_ANSWER_MAX,
  SURVEY_TEXTAREA_ANSWER_MAX,
  type CampaignSurvey,
  type PledgeSurveyResponse,
} from "@/lib/surveys"
import { isThankYouCardEligible } from "@/lib/viral-sharing"
import { cancelPledge } from "@/app/chien-dich/[slug]/dong-hanh/actions"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"
import { isSessionRejected, paymentCampaign, resolvePayableBankAccount } from "@/server/contributions"
import { getTierTitle, loadPledgeMoney, ownPledgeByCode, type OwnPledge } from "@/server/pledges"
import { buildDonationPayload, isDonationCode, renderVietQrSvg } from "@/server/vietqr"
import { RefCode } from "@/components/ui/RefCode"

import { submitPledgeSurveyResponse } from "./actions"
import { VerifiedPledgeReceiptCard } from "./VerifiedPledgeReceiptCard"

export const metadata: Metadata = { title: "Cam kết ủng hộ", robots: { index: false, follow: false } }

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/ung-ho/[code]` (DOS/Give#1273).
 * Kept local to this route so `globals.css` and sibling pages stay untouched while
 * enforcing A4 portrait margins, crisp dark-on-white ink, full-width print flow,
 * and page-break protection on headings, the verified receipt card, and its QR block.
 */
const PLEDGE_RECEIPT_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-pledge-page-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    max-width: none !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-pledge-page-root]:has([data-verified-receipt]) {",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  [data-pledge-page-root] h1,",
  "  [data-pledge-page-root] h2,",
  "  [data-pledge-page-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-pledge-page-root] [data-verified-receipt],",
  "  [data-pledge-page-root] [data-receipt-verification-qr] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/** The signed-in backer's own pledge; anyone else gets the not-found page. */
async function loadPledge(
  code: string
): Promise<{ pledge: OwnPledge; userId: string; token: string; userName: string | null }> {
  const session = await requireSession(`/quan-ly/ung-ho/${code}`)
  try {
    const pledge = await ownPledgeByCode(dbAs(session.accessToken), session.user.id, code)
    if (!pledge) notFound()
    return { pledge, userId: session.user.id, token: session.accessToken, userName: session.user.name ?? null }
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(`/quan-ly/ung-ho/${code}`)}`)
    throw error
  }
}

const NOTE_TONES: Record<"gray" | "amber" | "green" | "red", CalloutTone> = {
  gray: "neutral",
  amber: "warning",
  green: "success",
  red: "danger",
}

function Note({ tone = "gray", children }: { tone?: "gray" | "amber" | "green" | "red"; children: ReactNode }) {
  return <Callout tone={NOTE_TONES[tone]}>{children}</Callout>
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-fg">{children}</dd>
    </div>
  )
}

/**
 * A backer's pledge (section 4.2): what was chosen and its status. While the
 * campaign is live the pledge can still be changed or cancelled; once the
 * campaign reaches its goal this is the payment page, with a VietQR code to
 * the creator's own account for the amount still due and the reference code
 * as the transfer content. Give holds no money. While a moderator has stopped
 * the campaign's payment requests (DOS/Give#89) the page shows no transfer
 * details. Amounts owed back are net of refunds already made
 * (give.pledge_balance).
 */
export default async function PledgePaymentPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  if (!isDonationCode(code)) notFound()
  const { pledge, userId, token, userName } = await loadPledge(code)

  const service = dbService()
  const userDb = dbAs(token)
  const [campaign, tier] = await Promise.all([
    paymentCampaign(service, pledge.campaign_id),
    pledge.reward_tier_id ? getTierTitle(userDb, pledge.reward_tier_id).catch(() => null) : null,
  ])
  if (!campaign) notFound()
  const origin = siteOrigin()
  const statementLink = buildPublicStatementVerificationLink(campaign, origin)
  const hasSafePublicCampaign = isPublicStatus(campaign.status as CampaignStatus) && statementLink !== null
  const receiptEligible = isPledgeReceiptEligible({
    status: pledge.status,
    receivedAmount: pledge.received_amount,
  })
  // Never asks for the payment details while payment requests are stopped.
  // Public organizer info is fetched strictly through the anonymous client for public campaigns only.
  const canHaveSurvey = pledge.status === "paid" && campaign.type === "back" && campaign.status === "succeeded"
  const shouldCheckRealtime =
    awaitsPayment(pledge.status) &&
    isPublicStatus(campaign.status as CampaignStatus) &&
    !stopHoldsPledge(campaign, pledge) &&
    !paymentWindowClosed(pledge)
  const [{ payment, balance }, survey, organizer, hasRealtimeReconcile] = await Promise.all([
    loadPledgeMoney(service, pledge, campaign, userId),
    canHaveSurvey
      ? getCampaignSurvey(userDb, pledge.campaign_id).catch((error: unknown) => {
          console.error("pledge page: campaign survey lookup failed", (error as { code?: unknown } | null)?.code)
          return null as CampaignSurvey | null
        })
      : Promise.resolve(null as CampaignSurvey | null),
    receiptEligible && hasSafePublicCampaign
      ? getPublicOrganizer(dbAs(), campaign.id).catch(() => null)
      : Promise.resolve(null),
    shouldCheckRealtime ? hasCampaignRealtimeReconcile(service, campaign.id) : Promise.resolve(false),
  ])
  const publishedSurvey = survey?.published_at ? survey : null
  let surveyResponse: PledgeSurveyResponse | null = null
  let surveyResponseFailed = false
  if (publishedSurvey) {
    try {
      surveyResponse = await getPledgeSurveyResponse(userDb, pledge.id)
    } catch (error: unknown) {
      surveyResponseFailed = true
      console.error("pledge page: survey response lookup failed", (error as { code?: unknown } | null)?.code)
    }
  }
  const canEditSurvey = canBackerSubmitSurvey({
    pledgeStatus: pledge.status,
    fulfillmentStatus: pledge.fulfillment_status,
    campaignType: campaign.type,
    campaignStatus: campaign.status,
    survey: publishedSurvey,
  })
  const needsSurveyBanner = canEditSurvey && !surveyResponseFailed && surveyResponse === null
  // Without the balance, amounts that refunds could change are left out.
  const excess = balance ? (pledge.status === "paid" ? balance.refund_owed_amount : 0) : null
  const refunded = balance?.refunded_amount ?? 0
  const shipping = readShippingAddress(pledge.shipping_address)
  const fulfillment = pledge.status === "paid" ? fulfillmentLabel(pledge.fulfillment_status) : null
  const month = deliveryMonth(tier?.estimated_delivery)

  const isOverpaidRefundPending = pledge.status === "paid" && (excess === null ? overpaid(pledge) > 0 : excess > 0)
  const hasUrgentAction =
    awaitsPayment(pledge.status) ||
    Boolean(needsSurveyBanner && publishedSurvey) ||
    pledge.status === "refund_due" ||
    isOverpaidRefundPending

  const now = new Date()
  // Fail closed: only expose a display name when is_anonymous is explicitly false.
  const isAnonymous = pledge.is_anonymous !== false
  const backerNameForReceipt = isAnonymous ? null : pledge.public_name?.trim() || userName
  const receiptBalance = balance
    ? {
        status: balance.status,
        receivedAmount: balance.received_amount,
        refundedAmount: balance.refunded_amount,
        refundOwedAmount: balance.refund_owed_amount,
      }
    : null
  const receiptModel = receiptEligible
    ? buildPledgeReceiptModel({
        status: pledge.status,
        intendedAmount: pledge.intended_amount,
        receivedAmount: pledge.received_amount,
        referenceCode: pledge.reference_code,
        createdAt: pledge.created_at,
        issuedAt: now.toISOString(),
        backerName: backerNameForReceipt,
        isAnonymous,
        hasRewardTier: Boolean(pledge.reward_tier_id),
        rewardTierTitle: tier?.title ?? null,
        estimatedDelivery: tier?.estimated_delivery ?? null,
        balance: receiptBalance,
        campaign: {
          title: campaign.title,
          slug: campaign.slug,
          status: campaign.status,
          type: campaign.type,
        },
        organizer:
          hasSafePublicCampaign && organizer
            ? {
                displayName: organizer.display_name,
                verified: organizer.verification_status === "verified",
              }
            : null,
        origin,
      })
    : null
  const hasReceipt = receiptModel !== null
  const thankYouAmount = receiptModel
    ? resolvePledgeThankYouAmount({
        status: pledge.status,
        intendedAmount: pledge.intended_amount,
        receivedAmount: pledge.received_amount,
        balance: receiptBalance,
      })
    : null
  const thankYouCard =
    receiptModel &&
    receiptModel.isCampaignPublic &&
    thankYouAmount !== null &&
    isThankYouCardEligible({
      kind: "pledge",
      status: pledge.status,
      receivedAmount: thankYouAmount,
      hasPublicCampaign: receiptModel.isCampaignPublic,
    })
      ? {
          kind: "pledge" as const,
          referenceCode: receiptModel.referenceCode,
          amount: thankYouAmount,
          campaignTitle: campaign.title,
          campaignSlug: campaign.slug,
          campaignType: campaign.type,
          donorName: backerNameForReceipt,
          isAnonymous,
          createdAt: pledge.created_at,
          origin,
        }
      : null

  let body: ReactNode = null
  switch (pledge.status) {
    case "pledged":
      body = acceptsPledges(campaign) ? (
        <Note>
          <p>
            Bạn chưa phải chuyển tiền. Khi dự án kết thúc ({formatDateTime(campaign.ends_at)}), nếu tổng cam kết đạt mục
            tiêu, Give báo bạn chuyển khoản; nếu không đạt, cam kết tự hủy.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <ButtonLink href={`/chien-dich/${campaign.slug}/dong-hanh`} variant="secondary">
              Đổi cam kết
            </ButtonLink>
            <ActionForm
              action={cancelPledge.bind(null, pledge.id)}
              confirm="Hủy cam kết này? Suất quà của bạn sẽ được nhả cho người khác."
            >
              <SubmitButton className={buttonClass({ variant: "danger" })}>Hủy cam kết</SubmitButton>
            </ActionForm>
          </div>
        </Note>
      ) : campaign.status === "live" && campaign.ends_at && new Date(campaign.ends_at) <= new Date() ? (
        <Note>Dự án đã hết thời gian nhận cam kết. Give đang chốt kết quả; bạn sẽ nhận thông báo khi có kết quả.</Note>
      ) : (
        <Note tone="amber">
          Dự án đang tạm dừng nên chưa đổi hay hủy được cam kết. Bạn chưa phải chuyển tiền; Give sẽ báo khi dự án tiếp
          tục hoặc có kết quả.
        </Note>
      )
      break
    case "payment_due":
    case "partially_paid": {
      // A pledge overdue before the stop began is not held by it: "closed", and
      // loadPledgeMoney still never asked for the payment details.
      const view = paymentView(stopHoldsPledge(campaign, pledge), paymentWindowClosed(pledge), payment, isDonationCode)
      if (view === "stopped") {
        body = (
          <Note tone="red">
            <p className="font-semibold">
              Give đã tạm dừng yêu cầu thanh toán của dự án này. Đừng chuyển tiền cho cam kết này, kể cả theo thông tin
              chuyển khoản bạn đã nhận trước đó.
            </p>
            {campaign.payments_stopped_note && <p className="whitespace-pre-line">{campaign.payments_stopped_note}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              <span>Give sẽ báo khi yêu cầu thanh toán được mở lại.</span>
              <InfoTip label="Quy định gia hạn thanh toán khi tạm dừng" variant="help">
                Thời gian tạm dừng không tính vào hạn thanh toán: cam kết không hết hiệu lực trong lúc tạm dừng, và khi
                mở lại, hạn được lùi thêm đúng số ngày đã tạm dừng.
              </InfoTip>
            </div>
          </Note>
        )
      } else if (view === "unavailable") {
        body = (
          <Note tone="amber">
            Give chưa hiển thị được thông tin chuyển khoản của cam kết này. Đừng chuyển tiền theo thông tin từ nơi khác;
            hãy tải lại trang sau ít phút. Hạn thanh toán là {formatDateTime(pledge.payment_due_at)}.
          </Note>
        )
      } else if (view === "closed" || !payment) {
        body = (
          <Note tone="amber">
            <div className="flex flex-wrap items-center gap-1.5">
              <span>Đã quá hạn thanh toán của cam kết này. Đừng chuyển thêm tiền.</span>
              <InfoTip label="Nếu bạn đã chuyển khoản trước khi quá hạn" variant="info">
                Nếu bạn đã chuyển khoản trước đó, Give vẫn ghi nhận khi đối soát được khoản này.
              </InfoTip>
            </div>
          </Note>
        )
      } else if (view === "nothing_due") {
        // amount_due is net of refunds, so this is only a pledge Give has not marked paid yet: no QR for 0 đồng.
        body = (
          <Note tone="amber">
            Give ghi nhận cam kết này không còn thiếu tiền, nên không hiển thị mã chuyển khoản. Đừng chuyển thêm; Give
            cập nhật trạng thái khi đối soát sao kê.
          </Note>
        )
      } else if (view === "no_account" || !payment.account) {
        body = (
          <Note tone="amber">
            Dự án đạt mục tiêu nhưng tài khoản nhận của người tạo dự án hiện chưa dùng được, nên Give chưa hiển thị
            thông tin chuyển khoản. Đừng chuyển tiền theo thông tin từ nơi khác. Hãy quay lại sau; hạn thanh toán là{" "}
            {formatDateTime(payment.payment_due_at)}.
          </Note>
        )
      } else {
        const payableAccount = resolvePayableBankAccount(payment.account)
        const svg = renderVietQrSvg(
          buildDonationPayload({
            bankBin: payableAccount.bankBin,
            accountNumber: payableAccount.accountNumber,
            amount: payment.amount_due,
            addInfo: payment.reference_code,
          })
        )
        body = (
          <>
            <PledgeLiveStatus
              code={payment.reference_code}
              initialStatus={pledge.status}
              initialPaidAmountVnd={payment.received_amount}
              active
              hasRealtimeReconcile={hasRealtimeReconcile}
            />
            <Note tone="green">
              <p className="font-semibold">Thanh toán VietQR</p>
              <p>
                Dự án đã đạt mục tiêu. Hãy chuyển {formatVnd(payment.amount_due)} trước{" "}
                <span className="font-semibold">{formatDateTime(payment.payment_due_at)}</span>.
                {payment.received_amount > 0 &&
                  ` Give đã ghi nhận ${formatVnd(payment.received_amount)}${
                    refunded > 0 ? ` và đã hoàn lại ${formatVnd(refunded)}` : ""
                  }.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {hasRealtimeReconcile
                    ? "Khoản chuyển đúng mã đối chiếu được xác nhận tự động dưới 60 giây — nếu bạn đã chuyển khoản, đừng chuyển lại."
                    : "Nếu bạn đã chuyển khoản, đừng chuyển lại: Give cập nhật trạng thái khi đối soát sao kê (có thể mất vài ngày làm việc)."}
                </span>
                <InfoTip label="Quy định hạn thanh toán và hoàn tiền cam kết" variant="help">
                  Quá hạn mà chưa chuyển đủ, cam kết sẽ hết hiệu lực và suất quà được nhả; phần bạn đã chuyển (nếu có)
                  sẽ được người tạo dự án hoàn lại.
                </InfoTip>
              </div>
            </Note>
            <TransferDetails
              svg={svg}
              filename={`give-${payment.reference_code}.png`}
              qrCaption="Mã đã điền sẵn số tiền và nội dung chuyển khoản."
              bankBin={payableAccount.bankBin}
              accountNumber={payableAccount.accountNumber}
              accountName={payableAccount.accountName}
              isAutomatedReceivingNumber={payableAccount.isAutomatedReceivingNumber}
              amount={payment.amount_due}
              reference={payment.reference_code}
              footnote={
                hasRealtimeReconcile ? (
                  <>
                    Giữ nguyên nội dung <RefCode>{payment.reference_code}</RefCode> để Give tự động xác nhận trong vòng
                    60 giây. Tiền đi thẳng vào tài khoản của người tạo dự án; Give không giữ tiền.
                  </>
                ) : (
                  <>
                    Giữ nguyên nội dung <RefCode>{payment.reference_code}</RefCode> để Give khớp khoản thanh toán. Tiền
                    đi thẳng vào tài khoản của người tạo dự án; Give không giữ tiền. Give cập nhật trạng thái khi đối
                    soát sao kê.
                  </>
                )
              }
            />
          </>
        )
      }
      break
    }
    case "paid":
      body = (
        <Note tone="green">
          <p>Bạn đã thanh toán đủ {formatVnd(pledge.intended_amount)}. Cảm ơn bạn đã đồng hành cùng dự án.</p>
          {isOverpaidRefundPending && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span>
                <span className="font-semibold">Theo dõi hoàn tiền thừa:</span> Give ghi nhận bạn đã chuyển{" "}
                {formatVnd(pledge.received_amount)}
                {refunded > 0 ? ` (đã hoàn ${formatVnd(refunded)})` : ""}, còn phải hoàn{" "}
                {excess === null ? "phần chuyển thừa" : formatVnd(excess)}.
              </span>
              <InfoTip label="Chính sách hoàn tiền chuyển thừa" variant="info">
                Người tạo dự án có trách nhiệm hoàn lại phần tiền bạn chuyển vượt mức cam kết. Trang dự án công khai
                khoản hoàn còn nợ cho tới khi hoàn xong.
              </InfoTip>
            </div>
          )}
          {pledge.reward_tier_id && (
            <p>
              Tình trạng giao quà: <span className="font-semibold">{fulfillment}</span>
              {pledge.fulfillment_updated_at && ` (cập nhật ${formatDateTime(pledge.fulfillment_updated_at)})`}
            </p>
          )}
          {pledge.fulfillment_note && <p className="whitespace-pre-line">Ghi chú: {pledge.fulfillment_note}</p>}
          {thankYouCard && (
            <div className="pt-2">
              <ThankYouCardButton card={thankYouCard} label="Tải thẻ “Tôi đã đồng hành”" />
            </div>
          )}
        </Note>
      )
      break
    case "refund_due":
      body = (
        <Note tone="red">
          <p className="font-semibold">
            Theo dõi hoàn tiền: cần hoàn lại {balance ? formatVnd(balance.refund_owed_amount) : "số tiền bạn đã chuyển"}
            {pledge.refund_due_at ? ` trước ${formatDateTime(pledge.refund_due_at)}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span>
              Cam kết đã hết hiệu lực
              {refunded > 0 ? ` · Đã hoàn ${formatVnd(refunded)}, số trên là phần còn lại.` : "."}
            </span>
            <InfoTip label="Lý do hoàn tiền và cách công khai trên trang dự án" variant="info">
              Cam kết hết hiệu lực do chưa được thanh toán đủ trước hạn hoặc tiền đến sau khi cam kết đã hết hiệu lực.
              Trang dự án công khai số tiền hoàn còn nợ cho tới khi người tạo dự án hoàn xong.
            </InfoTip>
          </div>
        </Note>
      )
      break
    case "refunded":
      body = <Note>Khoản bạn đã chuyển cho cam kết này đã được hoàn lại.</Note>
      break
    case "lapsed":
      body = (
        <Note>Cam kết đã quá hạn thanh toán mà chưa có khoản chuyển nào, nên đã hết hiệu lực. Bạn không mất tiền.</Note>
      )
      break
    case "cancelled":
      body = (
        <Note>
          Cam kết này đã được hủy (bạn hủy hoặc đổi sang cam kết khác, hoặc dự án không đạt mục tiêu). Bạn không phải
          trả tiền.{" "}
          <Link href="/quan-ly/dong-gop" className="link">
            Xem các ủng hộ của tôi
          </Link>
        </Note>
      )
      break
  }

  const trimmedReferenceCode = pledge.reference_code.trim()
  const receiptContainerPrintClass = hasReceipt ? " print:p-0" : ""
  const receiptChromePrintClass = hasReceipt ? " print:hidden" : ""
  const receiptGridPrintClass = hasReceipt
    ? " print:mt-0 print:block print:space-y-0"
    : " print:flex print:flex-col print:gap-6"
  const receiptMainPrintClass = hasReceipt ? " print:w-full print:space-y-0" : " print:w-full"

  const pledgeAsidePrintClass = [
    !hasReceipt && hasUrgentAction ? "print:order-first" : "",
    receiptChromePrintClass.trim(),
  ]
    .filter(Boolean)
    .join(" ")

  const pledgeAside = (
    <aside
      aria-label="Cam kết"
      className={[
        "min-w-0 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start print:static",
        pledgeAsidePrintClass,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <dl className="grid gap-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-1">
        <div className="min-w-0">
          <dt className="text-sm text-muted">Số tiền cam kết</dt>
          <dd className="mt-1">
            <Money amount={pledge.intended_amount} size="xl" />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Mã cam kết</dt>
          <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
            <RefCode size="lg">{trimmedReferenceCode || pledge.reference_code}</RefCode>
            {trimmedReferenceCode && (
              <CopyButton
                value={trimmedReferenceCode}
                name={`mã cam kết ${trimmedReferenceCode}`}
                className="min-h-11 print:hidden"
              />
            )}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-2 lg:col-span-1">
          <dt className="text-sm text-muted">Trạng thái</dt>
          <dd className="mt-1">
            <PledgeStatusBadge status={pledge.status} />
          </dd>
        </div>
      </dl>
    </aside>
  )

  const pledgeMain = (
    <div className={`min-w-0 space-y-8 lg:col-span-8 lg:col-start-1 lg:row-start-1${receiptMainPrintClass}`}>
      {needsSurveyBanner && publishedSurvey && (
        <div className={hasReceipt ? "print:hidden" : undefined}>
          <Note tone="amber">
            <p className="font-semibold">Người tạo dự án cần thông tin nhận quà từ bạn.</p>
            <p>Vui lòng điền khảo sát “{publishedSurvey.title}” để dự án chuẩn bị và giao đúng phần quà của bạn.</p>
            <div className="pt-1">
              <a href="#khao-sat" className={buttonClass({ variant: "secondary", size: "md" })}>
                Trả lời khảo sát nhận quà
              </a>
            </div>
          </Note>
        </div>
      )}

      {body && (hasReceipt ? <div className="print:hidden">{body}</div> : body)}

      {receiptModel && <VerifiedPledgeReceiptCard receipt={receiptModel} />}

      {publishedSurvey &&
        (hasReceipt ? (
          <div className="print:hidden">
            <PledgeSurveySection
              pledge={pledge}
              survey={publishedSurvey}
              response={surveyResponse}
              responseFailed={surveyResponseFailed}
              canEdit={canEditSurvey}
            />
          </div>
        ) : (
          <PledgeSurveySection
            pledge={pledge}
            survey={publishedSurvey}
            response={surveyResponse}
            responseFailed={surveyResponseFailed}
            canEdit={canEditSurvey}
          />
        ))}

      <section aria-labelledby="pledge-details" className={hasReceipt ? "print:hidden" : undefined}>
        <h2 id="pledge-details" className="text-h2">
          Chi tiết cam kết
        </h2>
        <dl className="mt-6 divide-y divide-border border-y border-border">
          <Detail label="Phần quà">
            <span className="font-semibold">
              {pledge.reward_tier_id ? (tier?.title ?? "Phần quà của dự án") : "Ủng hộ không nhận quà"}
            </span>
            {month && <span className="text-muted"> · dự kiến giao {month}</span>}
          </Detail>
          {shipping && (
            <Detail label="Giao tới">
              {shipping.recipient} · {shipping.phone}
              <br />
              {shipping.address}
            </Detail>
          )}
          <Detail label="Hiển thị">{isAnonymous ? "Ẩn danh" : (pledge.public_name ?? "—")}</Detail>
          <Detail label="Cam kết lúc">{formatDateTime(pledge.created_at)}</Detail>
        </dl>
      </section>
    </div>
  )

  return (
    <div data-pledge-page-root className={`container-page pt-6 pb-16 sm:pt-8 lg:pb-24${receiptContainerPrintClass}`}>
      <style data-pledge-print-style>{PLEDGE_RECEIPT_A4_PRINT_CSS}</style>
      <header className={`min-w-0${receiptChromePrintClass}`}>
        <p className="text-sm text-muted">Cam kết ủng hộ dự án</p>
        <h1 className="mt-2 text-h1-phone tracking-tight break-words sm:text-h1">
          {hasSafePublicCampaign ? (
            <Link href={`/chien-dich/${campaign.slug}`} className="underline-offset-4 hover:underline">
              {campaign.title}
            </Link>
          ) : (
            campaign.title
          )}
        </h1>
      </header>

      <div
        data-urgent-action-first={hasUrgentAction ? "true" : undefined}
        className={`mt-6 flex flex-col gap-6 sm:mt-8 sm:gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6${receiptGridPrintClass}`}
      >
        {hasUrgentAction ? (
          <>
            {pledgeMain}
            {pledgeAside}
          </>
        ) : (
          <>
            {pledgeAside}
            {pledgeMain}
          </>
        )}
      </div>
    </div>
  )
}

function PledgeSurveySection({
  pledge,
  survey,
  response,
  responseFailed,
  canEdit,
}: {
  pledge: OwnPledge
  survey: CampaignSurvey
  response: PledgeSurveyResponse | null
  responseFailed: boolean
  canEdit: boolean
}) {
  const lockedByFulfillment = isSurveyFulfillmentLocked(pledge.fulfillment_status)
  const closed = Boolean(survey.closed_at)
  const badge = responseFailed
    ? { label: "Chưa tải được phản hồi", tone: "warning" as const }
    : response
      ? { label: "Đã trả lời", tone: "info" as const }
      : lockedByFulfillment
        ? { label: "Đã khóa sau khi gửi quà", tone: "neutral" as const }
        : closed
          ? { label: "Khảo sát đã đóng", tone: "neutral" as const }
          : { label: "Cần trả lời", tone: "warning" as const }

  return (
    <section id="khao-sat" aria-labelledby="pledge-survey-heading" className="space-y-4">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h2 id="pledge-survey-heading" className="text-h2">
          Khảo sát nhận quà
        </h2>
        <Badge tone={badge.tone} wrap>
          {badge.label}
        </Badge>
      </div>

      <div className="space-y-1">
        <p className="font-semibold text-fg">{survey.title}</p>
        {survey.intro && <p className="whitespace-pre-line text-fg">{survey.intro}</p>}
      </div>

      {responseFailed ? (
        <Callout tone="warning">
          Give tạm thời chưa tải được câu trả lời khảo sát trước đó của bạn. Hãy tải lại trang để xem hoặc cập nhật câu
          trả lời nhằm tránh ghi đè dữ liệu đã lưu.
        </Callout>
      ) : canEdit ? (
        <ActionForm
          action={submitPledgeSurveyResponse.bind(null, pledge.id, pledge.reference_code)}
          className="space-y-5 card p-4 sm:p-6"
        >
          {/* Keyed on the saved response timestamp inside the unkeyed ActionForm so RSC
              refreshes sync defaultValue without wiping useActionState confirmation messages. */}
          <div key={response?.updated_at ?? "new"} className="space-y-5">
            {survey.questions.map((q) => {
              const fieldId = `survey-answer-${q.id}`
              const helpId = q.help_text ? `survey-help-${q.id}` : undefined
              const defaultVal = response?.answers[q.id] ?? ""
              return (
                <div key={q.id} className="space-y-1.5">
                  <label htmlFor={fieldId} className="label">
                    {q.label}
                    {q.required ? (
                      <span className="text-danger" aria-label="Bắt buộc">
                        {" "}
                        *
                      </span>
                    ) : (
                      <span className="font-normal text-muted"> (không bắt buộc)</span>
                    )}
                  </label>
                  {q.help_text && (
                    <p id={helpId} className="text-sm text-muted">
                      {q.help_text}
                    </p>
                  )}
                  {q.type === "text" && (
                    <input
                      id={fieldId}
                      name={`answer_${q.id}`}
                      type="text"
                      required={q.required}
                      maxLength={SURVEY_TEXT_ANSWER_MAX}
                      placeholder={q.placeholder}
                      defaultValue={defaultVal}
                      aria-describedby={helpId}
                      className="field"
                    />
                  )}
                  {q.type === "textarea" && (
                    <textarea
                      id={fieldId}
                      name={`answer_${q.id}`}
                      rows={4}
                      required={q.required}
                      maxLength={SURVEY_TEXTAREA_ANSWER_MAX}
                      placeholder={q.placeholder}
                      defaultValue={defaultVal}
                      aria-describedby={helpId}
                      className="field"
                    />
                  )}
                  {q.type === "choice" && (
                    <select
                      id={fieldId}
                      name={`answer_${q.id}`}
                      required={q.required}
                      defaultValue={defaultVal}
                      aria-describedby={helpId}
                      className="field"
                    >
                      <option value="">-- Chọn một phương án --</option>
                      {(q.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}
          </div>

          <div className="space-y-2 pt-2">
            <SubmitButton className={buttonClass()}>
              {response ? "Cập nhật câu trả lời" : "Gửi câu trả lời khảo sát"}
            </SubmitButton>
            <p className="text-sm text-muted">
              {response && `Đã gửi lúc ${formatDateTime(response.updated_at || response.submitted_at)}. `}
              Bạn có thể sửa câu trả lời cho tới khi người tạo dự án đóng khảo sát hoặc chuyển quà sang trạng thái đã
              gửi đi.
            </p>
          </div>
        </ActionForm>
      ) : (
        <div className="space-y-4">
          <Callout>
            {lockedByFulfillment
              ? "Quà của cam kết này đã được gửi đi hoặc đã giao nên câu trả lời khảo sát đã được khóa."
              : "Người tạo dự án đã đóng khảo sát nhận phản hồi nên không thể gửi hoặc chỉnh sửa câu trả lời."}
          </Callout>
          {response ? (
            <div className="card p-4 sm:p-6">
              <p className="text-sm text-muted">
                Câu trả lời đã lưu (cập nhật lúc {formatDateTime(response.updated_at || response.submitted_at)}):
              </p>
              <dl className="mt-3 divide-y divide-border border-t border-border">
                {survey.questions.map((q) => (
                  <Detail key={q.id} label={q.label}>
                    <span className="whitespace-pre-line">{response.answers[q.id] || "—"}</span>
                  </Detail>
                ))}
              </dl>
            </div>
          ) : (
            <p className="text-sm text-muted">Bạn chưa gửi câu trả lời trước khi khảo sát kết thúc.</p>
          )}
        </div>
      )}
    </section>
  )
}
