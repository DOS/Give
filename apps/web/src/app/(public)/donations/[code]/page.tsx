import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { CopyButton } from "@/components/CopyButton"
import { DonationStatus } from "@/components/DonationStatus"
import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { TransferDetails } from "@/components/TransferDetails"
import { Callout } from "@/components/ui/Callout"
import { Money } from "@/components/ui/Money"
import { RefCode } from "@/components/ui/RefCode"
import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import { getPublicOrganizer, isPublicStatus, type CampaignStatus } from "@/lib/campaigns"
import { donationTrackingPath, qrExpiresAt } from "@/lib/contributions"
import { isDonationReceiptEligible } from "@/lib/donation-receipt"
import { NEW_CODE_EVERY_MONTH, periodEnd, periodLabel, planDonationPayable, planQrUntil } from "@/lib/plans"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs, dbService } from "@/lib/supabase"
import { isTingeeConfigured } from "@/server/channels/tingee/config"
import { hasCampaignRealtimeReconcile } from "@/server/channels/tingee/public-status"
import {
  acceptsDonations,
  donationCookieToken,
  guestContribution,
  hostnameFrom,
  isSessionRejected,
  ownContribution,
  paymentAccount,
  paymentCampaign,
  resolvePayableBankAccount,
  type PaymentContribution,
} from "@/server/contributions"
import { buildDonationPayload, isDonationCode, renderVietQrSvg } from "@/server/vietqr"

import { TrackingLinkButton } from "./TrackingLinkButton"

export const metadata: Metadata = { title: "Chuyển khoản ủng hộ", robots: { index: false, follow: false } }

/**
 * Route-scoped A4 portrait print stylesheet for `/donations/[code]` (DOS/Give#1273).
 * Kept local to this route so `globals.css` and sibling pages stay untouched while
 * enforcing A4 portrait margins, crisp dark-on-white ink, full-width print flow,
 * and page-break protection on headings, the verified receipt card, and its QR block.
 */
const DONATION_RECEIPT_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-donation-page-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    max-width: none !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  [data-donation-page-root]:has([data-verified-receipt]) {",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  [data-donation-page-root] h1,",
  "  [data-donation-page-root] h2,",
  "  [data-donation-page-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-donation-page-root] [data-verified-receipt],",
  "  [data-donation-page-root] [data-receipt-verification-qr] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const timeFormat = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
})

const dayFormat = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
})

/**
 * "Mã hiển thị tới …" for a plan donation: to the end of its month ("hết ngày
 * 30/11/2026"), or to the campaign's end when that comes first.
 */
function planQrCaption(until: Date, period: string): string {
  const monthEnd = periodEnd(period)
  if (monthEnd && until.getTime() === monthEnd.getTime()) {
    return `Mã hiển thị tới hết ngày ${dayFormat.format(new Date(until.getTime() - 1))}.`
  }
  return `Mã hiển thị tới ${timeFormat.format(until)}.`
}

/**
 * The donation, if the visitor may see it: a signed-in donor's own one, or a
 * guest's whose status token cookie (set by the donate action or a saved
 * tracking link) matches. A donor whose session ended is sent to sign in and
 * back; anyone else gets the not-found page, which explains where the page
 * can be opened.
 */
async function loadDonation(
  code: string
): Promise<{ donation: PaymentContribution; guestToken: string | null; donorDisplayName: string | null }> {
  const session = await getSession()
  let sessionRejected = false
  if (session) {
    try {
      const own = await ownContribution(dbAs(session.accessToken), session.user.id, code)
      if (own) return { donation: own, guestToken: null, donorDisplayName: session.user.name ?? null }
    } catch (error) {
      if (!isSessionRejected(error)) throw error
      sessionRejected = true
    }
  }
  const token = donationCookieToken(await cookies(), code, hostnameFrom((await headers()).get("host")))
  const guest = token ? await guestContribution(dbService(), code, token) : null
  if (guest && token) return { donation: guest, guestToken: token, donorDisplayName: null }
  if (sessionRejected) redirect(`/auth/login?return_path=${encodeURIComponent(`/donations/${code}`)}`)
  notFound()
}

export default async function DonationPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  if (!isDonationCode(code)) notFound()
  const { donation, guestToken, donorDisplayName } = await loadDonation(code)

  const service = dbService()
  const campaign = await paymentCampaign(service, donation.campaign_id)
  if (!campaign) notFound()

  const now = new Date()
  // A monthly plan's donation (DOS/Give#276) shows its QR for its month, not for 24 hours.
  const planPeriod = donation.plan_id ? donation.plan_period : null
  const expiresAt = planPeriod ? planQrUntil(planPeriod, campaign.ends_at) : qrExpiresAt(donation.created_at)
  const open = acceptsDonations(campaign, now)
  const received = donation.status === "received"
  const qrExpired = donation.status === "expired" || !expiresAt || expiresAt <= now
  const payable = planPeriod
    ? planDonationPayable({ status: donation.status, plan_period: planPeriod, campaign }, now)
    : true
  const isPublicCampaign = isPublicStatus(campaign.status as CampaignStatus)
  // A received donation, or one on a closed campaign, shows no payment details,
  // so its page does not depend on the account lookup. Public organizer info
  // is fetched strictly through the anonymous client for public campaigns only.
  // Safe-Mode-gated realtime (<60s) reconciliation check runs only when the
  // campaign is public and either still accepting donations or already received,
  // failing closed to false.
  const [account, organizer, isRealtimeReconciled] = await Promise.all([
    !received && open ? paymentAccount(service, donation.campaign_id) : Promise.resolve(null),
    isPublicCampaign ? getPublicOrganizer(dbAs(), campaign.id).catch(() => null) : Promise.resolve(null),
    isTingeeConfigured() && isPublicCampaign && (open || received)
      ? hasCampaignRealtimeReconcile(service, campaign.id).catch(() => false)
      : Promise.resolve(false),
  ])
  const publicStatementHref =
    isPublicCampaign && campaign.slug.length <= 80 && SLUG_PATTERN.test(campaign.slug)
      ? `/chien-dich/${encodeURIComponent(campaign.slug)}/sao-ke?q=${encodeURIComponent(donation.reference_code)}`
      : null

  const closedNote = (
    <Callout tone="warning" title="Chiến dịch hiện không nhận chuyển khoản">
      <p>
        Vì vậy Give không hiển thị thông tin thanh toán. Đừng chuyển thêm tiền cho khoản này. Nếu bạn đã chuyển trước
        đó, tiền nằm trong tài khoản nhận của chiến dịch và Give vẫn ghi nhận khi đối soát được khoản này.
      </p>
    </Callout>
  )
  const expiredNote =
    planPeriod && open && account ? (
      <Callout title={`Tháng ${periodLabel(planPeriod)} đã qua nên Give không còn hiển thị mã QR của khoản này`}>
        <p>
          Nếu bạn đã chuyển khoản với nội dung <RefCode>{donation.reference_code}</RefCode>, Give vẫn ghi nhận khi tiền
          về. Nếu kế hoạch ủng hộ hằng tháng của bạn còn hoạt động, mã của tháng mới có trong mục Ủng hộ của tôi.
        </p>
        <p>
          <Link href="/quan-ly/dong-gop" className="inline-flex min-h-11 items-center link">
            Xem ủng hộ hằng tháng
          </Link>
        </p>
      </Callout>
    ) : open && account ? (
      <Callout title="Mã QR của khoản này đã hết hạn hiển thị">
        <p>
          Nếu bạn đã chuyển khoản với nội dung <RefCode>{donation.reference_code}</RefCode>, Give vẫn ghi nhận khi tiền
          về.
        </p>
        <p>
          <Link href={`/chien-dich/${campaign.slug}`} className="inline-flex min-h-11 items-center link">
            Ủng hộ khoản mới
          </Link>
        </p>
      </Callout>
    ) : (
      closedNote
    )

  let instructions = null
  // The server decides expiry too, so the QR is never sent once its 24 hours
  // (a plan donation: its month) have passed.
  if (!received && !qrExpired && payable && expiresAt && open && account) {
    const payableAccount = resolvePayableBankAccount(account)
    const svg = renderVietQrSvg(
      buildDonationPayload({
        bankBin: payableAccount.bankBin,
        accountNumber: payableAccount.accountNumber,
        amount: donation.intended_amount,
        addInfo: donation.reference_code,
      })
    )
    instructions = (
      <TransferDetails
        svg={svg}
        filename={`give-${donation.reference_code}.png`}
        qrCaption={
          planPeriod ? planQrCaption(expiresAt, planPeriod) : `Mã hiển thị tới ${timeFormat.format(expiresAt)}.`
        }
        bankBin={payableAccount.bankBin}
        accountNumber={payableAccount.accountNumber}
        accountName={payableAccount.accountName}
        isAutomatedReceivingNumber={payableAccount.isAutomatedReceivingNumber}
        amount={donation.intended_amount}
        reference={donation.reference_code}
        footnote={
          <>
            Giữ nguyên nội dung <RefCode>{donation.reference_code}</RefCode> để Give khớp khoản ủng hộ. Tiền đi thẳng
            vào tài khoản của chiến dịch; Give không giữ tiền.
          </>
        }
      />
    )
  } else if (!received && !qrExpired) {
    instructions = closedNote
  }

  const origin = siteOrigin()
  // Fail closed: guests never pass donor PII; signed-in donors only expose a name when is_anonymous is explicitly false.
  const isAnonymousForViewer = guestToken ? false : donation.is_anonymous !== false
  const donorNameForViewer =
    guestToken || donation.is_anonymous !== false ? null : donation.public_name?.trim() || donorDisplayName
  const thankYou = isPublicCampaign
    ? {
        kind: "donation" as const,
        campaignTitle: campaign.title,
        campaignSlug: campaign.slug,
        campaignType: campaign.type,
        // Guest tracking views never expose donor PII; signed-in owners respect anonymity.
        donorName: donorNameForViewer,
        isAnonymous: isAnonymousForViewer,
        createdAt: donation.created_at,
        origin,
      }
    : null
  const hasInitialReceipt = isDonationReceiptEligible({
    status: donation.status,
    receivedAmount: donation.received_amount,
  })
  const receipt = {
    referenceCode: donation.reference_code,
    createdAt: donation.created_at,
    issuedAt: hasInitialReceipt ? now.toISOString() : null,
    planPeriod,
    // Strict guest/donor boundary: guests never pass or display donor name or PII.
    viewerKind: guestToken ? ("guest" as const) : ("donor" as const),
    donorName: donorNameForViewer,
    isAnonymous: isAnonymousForViewer,
    campaign: {
      title: campaign.title,
      slug: campaign.slug,
      status: campaign.status,
      type: campaign.type,
    },
    organizer:
      isPublicCampaign && organizer
        ? {
            displayName: organizer.display_name,
            verified: organizer.verification_status === "verified",
          }
        : null,
    origin,
  }
  const trimmedReferenceCode = donation.reference_code.trim()
  const receiptContainerPrintClass = hasInitialReceipt ? "print:p-0" : "has-[[data-verified-receipt]]:print:p-0"
  const receiptChromePrintClass = hasInitialReceipt
    ? "print:hidden"
    : "group-has-[[data-verified-receipt]]/donation:print:hidden"
  const receiptGridPrintClass = hasInitialReceipt
    ? "print:mt-0 print:block print:space-y-0"
    : "print:block print:space-y-6 group-has-[[data-verified-receipt]]/donation:print:mt-0 group-has-[[data-verified-receipt]]/donation:print:space-y-0"

  return (
    <div
      data-donation-page-root
      className={`group/donation container-page pt-6 pb-16 sm:pt-8 lg:pb-24 ${receiptContainerPrintClass}`}
    >
      <style data-donation-print-style>{DONATION_RECEIPT_A4_PRINT_CSS}</style>
      <header className={`min-w-0 ${receiptChromePrintClass}`}>
        <p className="text-sm text-muted">
          {planPeriod ? `Ủng hộ hằng tháng · tháng ${periodLabel(planPeriod)}` : "Ủng hộ chiến dịch"}
        </p>
        <h1 className="mt-2 text-h1-phone tracking-tight break-words sm:text-h1">
          {isPublicCampaign ? (
            <Link
              href={`/chien-dich/${campaign.slug}`}
              className="inline-flex max-w-full items-center underline-offset-4 hover:underline max-sm:min-h-11"
            >
              <span className="min-w-0 break-words">{campaign.title}</span>
            </Link>
          ) : (
            campaign.title
          )}
        </h1>
      </header>
      <div className={`mt-8 flex flex-col gap-8 lg:grid lg:grid-cols-12 lg:gap-x-6 ${receiptGridPrintClass}`}>
        <div className="order-1 min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-1 print:w-full">
          {isRealtimeReconciled && (
            <div className="mb-3 print:hidden">
              <RealtimeReconcileBadge showInfoTip />
            </div>
          )}
          <DonationStatus
            code={donation.reference_code}
            initial={{ status: donation.status, received_amount: Number(donation.received_amount) }}
            qrExpired={qrExpired}
            qrMsLeft={expiresAt ? Math.max(0, expiresAt.getTime() - now.getTime()) : 0}
            expiredNote={expiredNote}
            thankYou={thankYou}
            receipt={receipt}
            isRealtimeReconciled={isRealtimeReconciled}
            publicStatementHref={publicStatementHref}
          >
            {instructions}
          </DonationStatus>
        </div>
        <aside
          aria-label="Khoản ủng hộ"
          className={`order-2 min-w-0 lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-start print:static ${receiptChromePrintClass}`}
        >
          <dl className="grid gap-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-1">
            <div className="min-w-0">
              <dt className="text-sm text-muted">Số tiền ủng hộ</dt>
              <dd className="mt-1">
                <Money amount={donation.intended_amount} size="xl" />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted">Mã ủng hộ</dt>
              <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                <RefCode size="lg">{trimmedReferenceCode || donation.reference_code}</RefCode>
                {trimmedReferenceCode && (
                  <CopyButton
                    value={trimmedReferenceCode}
                    name={`mã ủng hộ ${trimmedReferenceCode}`}
                    className="min-h-11 print:hidden"
                  />
                )}
              </dd>
            </div>
          </dl>
          {planPeriod && (
            <div className="mt-4 space-y-2 text-sm">
              <p className="max-w-[68ch] text-fg">{NEW_CODE_EVERY_MONTH}</p>
              <p>
                <Link href="/quan-ly/dong-gop" className="link">
                  Sửa hoặc dừng ủng hộ hằng tháng
                </Link>
              </p>
            </div>
          )}
          {guestToken && (
            <div className="mt-4 space-y-3 print:hidden">
              <p className="max-w-[68ch] text-sm text-fg">
                Lưu đường dẫn theo dõi để xem trạng thái khoản ủng hộ này trên thiết bị khác trong 7 ngày. Đường dẫn
                không chứa thông tin cá nhân.
              </p>
              <TrackingLinkButton path={donationTrackingPath(donation.reference_code, guestToken)} origin={origin} />
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
