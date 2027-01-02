import type { Metadata } from "next"
import Link from "next/link"

import { VerificationBadge } from "@/components/badges"
import { CheckIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { getSession } from "@/lib/auth/session"
import { parseStarterTemplateParam } from "@/lib/campaign-starter-templates"
import { getOrganizer } from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"

import { createCampaign, saveOrganizer } from "./actions"
import { parseLaunchDraftSearchParams } from "./launch-draft"
import { OrganizerProfileForm } from "./OrganizerProfileForm"
import { PreservedLaunchDraftNotice, PublicLaunchStepPreview } from "./PublicLaunchStepPreview"
import { StartCampaignForm } from "./StartCampaignForm"

const START_DESCRIPTION =
  "Khởi tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng trên Give.vn — tiền ủng hộ đi thẳng về tài khoản qua VietQR, không giữ hộ tiền và công khai sao kê theo Nghị định 93/2021."
const START_OG_IMAGE = "/tao-chien-dich/opengraph-image"

export const metadata: Metadata = {
  title: "Tạo chiến dịch",
  description: START_DESCRIPTION,
  alternates: { canonical: "/tao-chien-dich" },
  robots: { index: false },
  openGraph: {
    type: "website",
    siteName: "Give",
    locale: "vi_VN",
    title: "Tạo chiến dịch · Give",
    description: START_DESCRIPTION,
    url: "/tao-chien-dich",
    images: [
      {
        url: START_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng · Give",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Tạo chiến dịch · Give",
    description: START_DESCRIPTION,
    images: [START_OG_IMAGE],
  },
}

export type LaunchStepStatus = "complete" | "current" | "upcoming"

export interface GuidedLaunchStep {
  stepNumber: 1 | 2 | 3
  title: string
  status: LaunchStepStatus
  infoId: string
  infoLabel: string
  infoText: string
}

export function buildPublicLaunchSteps(): GuidedLaunchStep[] {
  return [
    {
      stepNumber: 1,
      title: "Phác thảo chiến dịch",
      status: "current",
      infoId: "launch_public_step_1_info",
      infoLabel: "Giải thích bước 1: Phác thảo chiến dịch",
      infoText: "Chọn hình thức, đặt tiêu đề và mục tiêu dự kiến — mọi lựa chọn được tự động giữ lại khi đăng nhập.",
    },
    {
      stepNumber: 2,
      title: "Đăng nhập & Hồ sơ tổ chức",
      status: "upcoming",
      infoId: "launch_public_step_2_info",
      infoLabel: "Giải thích bước 2: Đăng nhập và hồ sơ người tổ chức",
      infoText: "Đăng nhập và khai báo tên pháp lý trùng khớp với tên chủ tài khoản ngân hàng nhận tiền.",
    },
    {
      stepNumber: 3,
      title: "Gắn tài khoản VietQR & Gửi duyệt",
      status: "upcoming",
      infoId: "launch_public_step_3_info",
      infoLabel: "Giải thích bước 3: Gắn tài khoản VietQR và gửi duyệt",
      infoText: "Gắn tài khoản nhận tiền đứng tên bạn để tạo mã VietQR và gửi duyệt chiến dịch.",
    },
  ]
}

export function buildGuidedLaunchSteps(hasOrganizer: boolean): GuidedLaunchStep[] {
  return [
    {
      stepNumber: 1,
      title: "Hồ sơ người tổ chức",
      status: hasOrganizer ? "complete" : "current",
      infoId: "launch_step_1_info",
      infoLabel: "Giải thích bước 1: Hồ sơ người tổ chức",
      infoText: "Tên pháp lý cần trùng khớp với tên chủ tài khoản ngân hàng nhận tiền.",
    },
    {
      stepNumber: 2,
      title: "Tạo bản nháp chiến dịch",
      status: hasOrganizer ? "current" : "upcoming",
      infoId: "launch_step_2_info",
      infoLabel: "Giải thích bước 2: Tạo bản nháp chiến dịch",
      infoText: "Nhập loại chiến dịch, tiêu đề và mục tiêu; bạn có thể bổ sung câu chuyện và ảnh bìa ở bước sau.",
    },
    {
      stepNumber: 3,
      title: "Gắn tài khoản VietQR & Gửi duyệt",
      status: "upcoming",
      infoId: "launch_step_3_info",
      infoLabel: "Giải thích bước 3: Gắn tài khoản VietQR và gửi duyệt",
      infoText: "Gắn tài khoản nhận tiền đứng tên bạn để tạo mã VietQR và gửi duyệt chiến dịch.",
    },
  ]
}

function LaunchStepper({ steps }: { steps: readonly GuidedLaunchStep[] }) {
  return (
    <ol
      data-launch-stepper
      aria-label="Lộ trình khởi tạo chiến dịch"
      className="grid gap-3 sm:grid-cols-3 [&>*]:min-w-0"
    >
      {steps.map((step) => {
        const isCurrent = step.status === "current"
        const isComplete = step.status === "complete"
        const statusText = isComplete ? "Đã hoàn tất" : isCurrent ? "Bước hiện tại" : "Bước tiếp theo"
        return (
          <li
            key={step.stepNumber}
            data-launch-step={step.stepNumber}
            data-step-status={step.status}
            aria-current={isCurrent ? "step" : undefined}
            className={
              isCurrent
                ? "flex items-start justify-between gap-2 rounded-md border border-primary bg-primary-soft p-3"
                : "flex items-start justify-between gap-2 rounded-md border border-border bg-surface p-3"
            }
          >
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden
                className={
                  isComplete
                    ? "mt-0 flex size-6 shrink-0 items-center justify-center rounded bg-primary-soft text-primary"
                    : isCurrent
                      ? "mt-0 flex size-6 shrink-0 items-center justify-center rounded bg-primary text-sm font-semibold text-primary-fg tabular-nums"
                      : "mt-0 flex size-6 shrink-0 items-center justify-center rounded bg-raised text-sm font-semibold text-muted tabular-nums"
                }
              >
                {isComplete ? <CheckIcon width={16} height={16} /> : step.stepNumber}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-muted">
                  Bước {step.stepNumber}
                  <span className="sr-only"> ({statusText})</span>
                </p>
                <p className="text-sm font-semibold break-words text-fg">{step.title}</p>
              </div>
            </div>
            <InfoTip id={step.infoId} label={step.infoLabel} variant="info" className="shrink-0">
              {step.infoText}
            </InfoTip>
          </li>
        )
      })}
    </ol>
  )
}

export default async function StartPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolvedParams = searchParams ? await searchParams : undefined
  const initialDraft = parseLaunchDraftSearchParams(resolvedParams)
  const initialTemplateId = parseStarterTemplateParam(resolvedParams?.template)
  const session = await getSession()

  if (!session) {
    const publicSteps = buildPublicLaunchSteps()
    return (
      <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
        <div className="space-y-12">
          <div className="max-w-160 space-y-6">
            <div>
              <h1 className="text-h1-phone tracking-tight sm:text-h1">Tạo chiến dịch</h1>
              <p className="mt-3 max-w-[68ch] text-fg">
                0% phí nền tảng · Tiền về thẳng tài khoản của bạn — phác thảo nhanh thông tin cơ bản trước khi đăng
                nhập.
              </p>
            </div>

            <LaunchStepper steps={publicSteps} />
          </div>

          <PublicLaunchStepPreview initialDraft={initialDraft} initialTemplateId={initialTemplateId} />

          <div className="max-w-160">
            <SupportToolsSection />
          </div>
        </div>
      </div>
    )
  }

  const organizer = await getOrganizer(dbAs(session.accessToken), session.user.id)
  const launchSteps = buildGuidedLaunchSteps(organizer !== null)

  return (
    <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
      <div className={organizer ? "space-y-12" : "max-w-160 space-y-12"}>
        <div className="max-w-160 space-y-6">
          <div>
            <h1 className="text-h1-phone tracking-tight sm:text-h1">Tạo chiến dịch</h1>
            <p className="mt-3 max-w-[68ch] text-fg">
              {organizer
                ? "Chọn mẫu gợi ý hoặc nhập loại chiến dịch, tiêu đề và mục tiêu — bạn có thể chỉnh sửa chi tiết ở bước sau."
                : "Khai báo thông tin người đứng ra gây quỹ trước khi tạo chiến dịch."}
            </p>
          </div>

          <LaunchStepper steps={launchSteps} />
        </div>

        {organizer ? (
          <>
            <section aria-labelledby="new-campaign-heading">
              <h2 id="new-campaign-heading" className="text-h2">
                Chiến dịch mới
              </h2>
              <StartCampaignForm
                action={createCampaign}
                initialDraft={initialDraft}
                initialTemplateId={initialTemplateId}
                organizerName={organizer.display_name}
                organizerVerified={organizer.verification_status === "verified"}
              />
            </section>

            <details data-organizer-profile-details className="max-w-160 border-t border-border pt-6">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold break-words text-fg">
                Hồ sơ người tổ chức: {organizer.display_name}{" "}
                <VerificationBadge status={organizer.verification_status} />
              </summary>
              <div className="mt-6">
                <OrganizerProfileForm organizer={organizer} action={saveOrganizer} />
              </div>
            </details>
          </>
        ) : (
          <section aria-labelledby="organizer-heading" className="space-y-6">
            <PreservedLaunchDraftNotice initialDraft={initialDraft} initialTemplateId={initialTemplateId} />
            <h2 id="organizer-heading" className="text-h2">
              Hồ sơ người tổ chức
            </h2>
            <div>
              <OrganizerProfileForm organizer={null} action={saveOrganizer} />
            </div>
          </section>
        )}

        <div className="max-w-160">
          <SupportToolsSection />
        </div>
      </div>
    </div>
  )
}

function SupportToolsSection() {
  return (
    <aside
      aria-labelledby="support-tools-heading"
      data-support-tools
      className="border-t border-border pt-6 print:hidden"
    >
      <h2 id="support-tools-heading" className="text-sm font-medium text-muted">
        Cần hỗ trợ thêm?
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Link href="/du-toan" className="inline-flex min-h-11 items-center link">
          Lập dự toán
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link href="/du-toan-goi-von" className="inline-flex min-h-11 items-center link">
          Dự toán gọi vốn
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link href="/nha-sang-tao" className="inline-flex min-h-11 items-center link">
          Nhà sáng tạo tiên phong
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center link">
          Checklist Nghị định 93
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link href="/tro-ly" className="inline-flex min-h-11 items-center link">
          Hỏi Trợ lý AI Give
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center link">
          Tạo Poster VietQR
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <Link
          href="/huong-dan/tao-chien-dich-minh-bach"
          data-guide-deep-link="tao-chien-dich-minh-bach"
          className="inline-flex min-h-11 items-center link print:hidden"
        >
          Hướng dẫn tạo chiến dịch trong 5 phút →
        </Link>
      </div>
    </aside>
  )
}
