import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { VerificationBadge } from "@/components/badges"
import { MyAmbassadorLinksSection } from "@/components/me/MyAmbassadorLinksSection"
import { OrganizerTrustBadgeKit } from "@/components/organizer/OrganizerTrustBadgeKit"
import { ButtonLink } from "@/components/ui/Button"
import { Callout, type CalloutTone } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { BellIcon, FlagIcon, HeartIcon, LedgerIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { listMyAmbassadorLinks, type MyAmbassadorLink } from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { getOrganizer, VERIFICATION_LABELS, type VerificationStatus } from "@/lib/campaigns"
import { isNavigableOrganizerHandle, organizerProfileHref } from "@/lib/organizer-handle"
import { ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "./_components/MePage"
import { toggleMyAmbassadorLeaderboard, updateOrganizerPublicProfile } from "./actions"
import { CopyPublicProfileButton, PublicProfileForm } from "./PublicProfileForm"

export const metadata: Metadata = { title: "Hồ sơ người tổ chức", robots: { index: false } }

const VERIFICATION_CALLOUTS: Record<
  Exclude<VerificationStatus, "verified">,
  { tone: CalloutTone; title: string; body: string }
> = {
  unverified: {
    tone: "info",
    title: "Chưa xác minh danh tính",
    body: "Bổ sung thông tin pháp lý và số điện thoại liên hệ khi tạo chiến dịch để đội ngũ Give xét duyệt và gắn huy hiệu Đã xác minh.",
  },
  pending: {
    tone: "warning",
    title: "Hồ sơ đang chờ xét duyệt",
    body: "Đội ngũ Give đang đối chiếu thông tin xác minh của bạn. Trong lúc chờ, bạn vẫn có thể cập nhật đường dẫn và phần giới thiệu công khai.",
  },
  rejected: {
    tone: "danger",
    title: "Hồ sơ xác minh cần bổ sung",
    body: "Thông tin xác minh trước đó chưa đạt yêu cầu. Hãy kiểm tra và cập nhật lại tên pháp lý, tư cách gây quỹ hoặc số điện thoại để gửi duyệt lại.",
  },
}

const QUICK_ACTIONS = [
  { href: "/quan-ly/chien-dich", label: "Chiến dịch của tôi", icon: FlagIcon },
  { href: "/quan-ly/sao-ke", label: "Sao kê & giải ngân", icon: LedgerIcon },
  { href: "/quan-ly/dong-gop", label: "Khoản ủng hộ", icon: HeartIcon },
  { href: "/quan-ly/thong-bao", label: "Thông báo", icon: BellIcon },
] as const

function QuickActionsStrip() {
  return (
    <nav aria-label="Lối tắt quản lý" className="min-w-0">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
          <li key={href} className="min-w-0">
            <Link
              href={href}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-md bg-surface px-3 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Icon width={16} height={16} className="shrink-0 text-primary" />
              <span className="min-w-0 break-words">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export default async function MyProfilePage() {
  const session = await requireSession("/quan-ly")
  const db = dbAs(session.accessToken)

  let organizer
  let ambassadorLinks: MyAmbassadorLink[] = []
  try {
    ;[organizer, ambassadorLinks] = await Promise.all([
      getOrganizer(db, session.user.id),
      listMyAmbassadorLinks(db).catch((error: unknown) => {
        if (isSessionRejected(error)) throw error
        console.error("me: ambassador links lookup failed", error)
        return [] as MyAmbassadorLink[]
      }),
    ])
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent("/quan-ly")}`)
    throw error
  }

  const origin = siteOrigin()

  if (!organizer) {
    return (
      <MePage section="profile">
        <PageHeader title="Hồ sơ người tổ chức">
          Thiết lập trang công khai để người ủng hộ tìm hiểu về bạn và các chiến dịch bạn tổ chức.
        </PageHeader>
        <QuickActionsStrip />
        <EmptyState
          level={2}
          title="Bạn chưa có hồ sơ người tổ chức."
          action={<ButtonLink href="/tao-chien-dich">Tạo hồ sơ người tổ chức</ButtonLink>}
        >
          Tạo hồ sơ người tổ chức trước khi bắt đầu gây quỹ và mở trang hồ sơ công khai trên Give.
        </EmptyState>
        <MyAmbassadorLinksSection
          links={ambassadorLinks}
          origin={origin}
          toggleLeaderboardAction={toggleMyAmbassadorLeaderboard}
        />
      </MePage>
    )
  }

  const publicHref = isNavigableOrganizerHandle(organizer.handle) ? organizerProfileHref(organizer.handle) : null
  const verificationCallout =
    organizer.verification_status === "verified" ? null : VERIFICATION_CALLOUTS[organizer.verification_status]

  return (
    <MePage section="profile">
      <PageHeader
        title="Hồ sơ người tổ chức"
        eyebrow={<VerificationBadge status={organizer.verification_status} />}
        actions={
          publicHref ? (
            <>
              <ButtonLink href={publicHref} variant="secondary" className="min-h-11">
                Xem trang công khai
              </ButtonLink>
              <CopyPublicProfileButton publicHref={publicHref} origin={origin} />
              <ButtonLink href={`${publicHref}/report`} variant="secondary" className="min-h-11">
                <LedgerIcon width={20} height={20} className="shrink-0" />
                <span>Báo cáo minh bạch (A4)</span>
              </ButtonLink>
            </>
          ) : undefined
        }
      >
        Đường dẫn hồ sơ và phần giới thiệu hiển thị công khai trên trang người tổ chức của bạn.
      </PageHeader>

      <QuickActionsStrip />

      <section aria-labelledby="public-profile-heading" className="max-w-160">
        <h2 id="public-profile-heading" className="text-h2">
          Trang hồ sơ công khai
        </h2>
        <div className="mt-6">
          <PublicProfileForm
            initialHandle={organizer.handle ?? null}
            initialBio={organizer.bio ?? null}
            displayName={organizer.display_name}
            organizerKind={organizer.kind}
            verificationStatus={organizer.verification_status}
            origin={origin}
            action={updateOrganizerPublicProfile}
          />
        </div>
        {publicHref && (
          <div className="mt-6">
            <OrganizerTrustBadgeKit
              handle={organizer.handle}
              displayName={organizer.display_name}
              isVerified={organizer.verification_status === "verified"}
              origin={origin}
            />
          </div>
        )}
      </section>

      <section aria-labelledby="identity-heading" className="max-w-160 border-t border-border pt-8">
        <h2 id="identity-heading" className="text-h2">
          Thông tin xác minh
        </h2>
        {verificationCallout && (
          <Callout
            tone={verificationCallout.tone}
            title={verificationCallout.title}
            data-verification-callout={organizer.verification_status}
            className="mt-6 text-sm"
          >
            <p className="max-w-[68ch]">{verificationCallout.body}</p>
          </Callout>
        )}
        <dl className="mt-6 divide-y divide-border card">
          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:justify-between sm:gap-6 sm:px-6">
            <dt className="shrink-0 text-sm text-muted">Tên hiển thị</dt>
            <dd className="min-w-0 font-semibold break-words text-fg sm:text-right">{organizer.display_name}</dd>
          </div>
          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:justify-between sm:gap-6 sm:px-6">
            <dt className="shrink-0 text-sm text-muted">Tư cách gây quỹ</dt>
            <dd className="min-w-0 text-fg sm:text-right">{ORGANIZER_KIND_LABELS[organizer.kind]}</dd>
          </div>
          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:justify-between sm:gap-6 sm:px-6">
            <dt className="shrink-0 text-sm text-muted">Trạng thái xác minh</dt>
            <dd className="min-w-0 text-fg sm:text-right">{VERIFICATION_LABELS[organizer.verification_status]}</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-muted">
          Cần đổi tên hiển thị, tên pháp lý, tư cách gây quỹ hoặc số điện thoại?{" "}
          <Link href="/tao-chien-dich" className="link">
            Cập nhật thông tin xác minh
          </Link>
          .
        </p>
      </section>

      <MyAmbassadorLinksSection
        links={ambassadorLinks}
        origin={origin}
        toggleLeaderboardAction={toggleMyAmbassadorLeaderboard}
      />
    </MePage>
  )
}
