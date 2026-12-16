import type { Metadata } from "next"
import Link from "next/link"

import { VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Field } from "@/components/ui/Field"
import { CheckIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { getSession } from "@/lib/auth/session"
import { getOrganizer, type Organizer } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { dbAs } from "@/lib/supabase"

import { createCampaign, saveOrganizer } from "./actions"
import { parseLaunchDraftSearchParams } from "./launch-draft"
import { PublicLaunchStepPreview } from "./PublicLaunchStepPreview"
import { StartCampaignForm } from "./StartCampaignForm"

const START_DESCRIPTION =
  "Khởi tạo chiến dịch gây quỹ minh bạch 0% phí nền tảng trên Give.vn — tiền ủng hộ đi thẳng về tài khoản qua VietQR, không giữ hộ tiền và công khai sao kê theo Nghị định 93/2021."
const START_OG_IMAGE = "/don-vi-to-chuc/opengraph-image"

export const metadata: Metadata = {
  title: "Tạo chiến dịch",
  description: START_DESCRIPTION,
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
      infoText:
        "Chọn Từ thiện hoặc Dự án sáng tạo, nhập tiêu đề và mục tiêu dự kiến trước khi đăng nhập — lựa chọn sẽ được tự động giữ lại.",
    },
    {
      stepNumber: 2,
      title: "Đăng nhập & Hồ sơ tổ chức",
      status: "upcoming",
      infoId: "launch_public_step_2_info",
      infoLabel: "Giải thích bước 2: Đăng nhập và hồ sơ người tổ chức",
      infoText:
        "Đăng nhập qua DOS.Me và khai báo tên pháp lý trùng khớp chủ tài khoản ngân hàng nhận tiền để xác minh tự động.",
    },
    {
      stepNumber: 3,
      title: "Gắn tài khoản VietQR & Gửi duyệt",
      status: "upcoming",
      infoId: "launch_public_step_3_info",
      infoLabel: "Giải thích bước 3: Gắn tài khoản VietQR và gửi duyệt",
      infoText:
        "Người ủng hộ chuyển khoản trực tiếp vào tài khoản VietQR đứng tên bạn (Give không giữ hộ tiền) và công khai sao kê theo Nghị định 93/2021/NĐ-CP.",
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
      infoText:
        "Họ tên hoặc tên tổ chức pháp lý phải trùng khớp với tên chủ tài khoản ngân hàng nhận tiền để xác minh tự động.",
    },
    {
      stepNumber: 2,
      title: "Tạo bản nháp chiến dịch",
      status: hasOrganizer ? "current" : "upcoming",
      infoId: "launch_step_2_info",
      infoLabel: "Giải thích bước 2: Tạo bản nháp chiến dịch",
      infoText:
        "Chọn mẫu gợi ý hoặc nhập loại chiến dịch, tiêu đề và mục tiêu. Bạn sẽ bổ sung câu chuyện, các mốc và ảnh bìa ở trình quản lý.",
    },
    {
      stepNumber: 3,
      title: "Gắn tài khoản VietQR & Gửi duyệt",
      status: "upcoming",
      infoId: "launch_step_3_info",
      infoLabel: "Giải thích bước 3: Gắn tài khoản VietQR và gửi duyệt",
      infoText:
        "Người ủng hộ chuyển khoản trực tiếp vào tài khoản VietQR đứng tên bạn (Give không giữ hộ tiền) và công khai sao kê theo Nghị định 93/2021/NĐ-CP.",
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
  const session = await getSession()

  if (!session) {
    const publicSteps = buildPublicLaunchSteps()
    return (
      <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
        <div className="max-w-160 space-y-12">
          <div className="space-y-6">
            <div>
              <h1 className="text-h1-phone tracking-tight sm:text-h1">Tạo chiến dịch</h1>
              <p className="mt-3 max-w-[68ch] text-fg">
                Khởi tạo chiến dịch gây quỹ minh bạch 0% giữ hộ tiền — phác thảo nhanh thông tin cơ bản trước khi đăng
                nhập DOS.Me.
              </p>
              <SupportToolsBar />
            </div>

            <LaunchStepper steps={publicSteps} />
          </div>

          <PublicLaunchStepPreview initialDraft={initialDraft} />
        </div>
      </div>
    )
  }

  const organizer = await getOrganizer(dbAs(session.accessToken), session.user.id)
  const launchSteps = buildGuidedLaunchSteps(organizer !== null)

  return (
    <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
      <div className="max-w-160 space-y-12">
        <div className="space-y-6">
          <div>
            <h1 className="text-h1-phone tracking-tight sm:text-h1">Tạo chiến dịch</h1>
            <p className="mt-3 max-w-[68ch] text-fg">
              {organizer
                ? "Chọn mẫu gợi ý hoặc nhập loại chiến dịch, tiêu đề và mục tiêu — bạn có thể chỉnh sửa chi tiết ở bước sau."
                : "Khai báo thông tin người đứng ra gây quỹ trước khi tạo chiến dịch."}
            </p>
            <SupportToolsBar />
          </div>

          <LaunchStepper steps={launchSteps} />
        </div>

        {organizer ? (
          <>
            <section aria-labelledby="new-campaign-heading">
              <h2 id="new-campaign-heading" className="text-h2">
                Chiến dịch mới
              </h2>
              <StartCampaignForm action={createCampaign} initialDraft={initialDraft} />
            </section>

            <details className="border-t border-border pt-6">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold break-words text-fg">
                Hồ sơ người tổ chức: {organizer.display_name}{" "}
                <VerificationBadge status={organizer.verification_status} />
              </summary>
              <div className="mt-6">
                <OrganizerForm organizer={organizer} />
              </div>
            </details>
          </>
        ) : (
          <section aria-labelledby="organizer-heading" className="space-y-6">
            {initialDraft.hasUserChoices && (
              <div data-preserved-draft-notice className="rounded-md bg-primary-soft p-4 text-sm text-fg">
                <p className="font-semibold text-primary">Đã giữ bản phác thảo Bước 1 của bạn</p>
                <p className="mt-1 tabular-nums">
                  {[
                    initialDraft.kind === "creative" ? "Dự án sáng tạo" : "Từ thiện",
                    initialDraft.title ? `“${initialDraft.title}”` : null,
                    initialDraft.goalVnd !== null ? `Mục tiêu ${formatVnd(initialDraft.goalVnd)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  — hoàn tất hồ sơ người tổ chức bên dưới để chuyển thẳng sang tạo bản nháp.
                </p>
              </div>
            )}
            <h2 id="organizer-heading" className="text-h2">
              Hồ sơ người tổ chức
            </h2>
            <div>
              <OrganizerForm organizer={null} />
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function SupportToolsBar() {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="text-muted">Công cụ hỗ trợ:</span>
      <Link href="/du-toan" className="inline-flex min-h-11 items-center link">
        Lập dự toán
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
        Hỏi Trợ lý AI DOS Claw
      </Link>
      <span aria-hidden className="text-border">
        ·
      </span>
      <Link href="/tao-poster-qr" className="inline-flex min-h-11 items-center link">
        Tạo Poster VietQR
      </Link>
    </div>
  )
}

function OrganizerForm({ organizer }: { organizer: Organizer | null }) {
  const warnsReverify = organizer?.verification_status === "verified" || organizer?.verification_status === "pending"
  return (
    <ActionForm action={saveOrganizer} className="space-y-6">
      <fieldset aria-describedby={warnsReverify ? "organizer_reverify_hint" : undefined}>
        <legend className="label">Bạn gây quỹ với tư cách</legend>
        <div className="flex flex-wrap gap-x-8">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-fg">
            <input
              type="radio"
              name="kind"
              value="individual"
              defaultChecked={organizer?.kind !== "organization"}
              className="size-5 shrink-0 accent-primary"
            />
            Cá nhân
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-fg">
            <input
              type="radio"
              name="kind"
              value="organization"
              defaultChecked={organizer?.kind === "organization"}
              className="size-5 shrink-0 accent-primary"
            />
            Tổ chức
          </label>
        </div>
      </fieldset>
      <Field
        htmlFor="legal_name"
        label="Họ tên hoặc tên tổ chức theo giấy tờ"
        info="Không công khai. Phải khớp tên chủ tài khoản nhận tiền."
        infoId="legal_name_hint"
        infoLabel="Giải thích yêu cầu về họ tên hoặc tên tổ chức theo giấy tờ"
        infoVariant="help"
      >
        <input
          id="legal_name"
          name="legal_name"
          className="field"
          defaultValue={organizer?.legal_name}
          required
          minLength={2}
          maxLength={120}
          aria-describedby={warnsReverify ? "legal_name_hint organizer_reverify_hint" : "legal_name_hint"}
        />
      </Field>
      <Field
        htmlFor="display_name"
        label="Tên hiển thị"
        info="Hiện trên trang chiến dịch."
        infoId="display_name_hint"
        infoLabel="Giải thích nơi hiển thị tên người tổ chức"
      >
        <input
          id="display_name"
          name="display_name"
          className="field"
          defaultValue={organizer?.display_name}
          required
          minLength={2}
          maxLength={80}
          aria-describedby={warnsReverify ? "display_name_hint organizer_reverify_hint" : "display_name_hint"}
        />
      </Field>
      <Field
        htmlFor="phone"
        label="Số điện thoại (không bắt buộc)"
        info="Không công khai. Kiểm duyệt viên dùng để liên hệ khi cần."
        infoId="phone_hint"
        infoLabel="Giải thích mục đích sử dụng số điện thoại người tổ chức"
        infoVariant="help"
      >
        <input
          id="phone"
          name="phone"
          type="tel"
          className="field"
          maxLength={20}
          aria-describedby="phone_hint"
          defaultValue={organizer?.phone ?? ""}
        />
      </Field>
      {warnsReverify && (
        <p id="organizer_reverify_hint" className="text-sm text-warning">
          Đổi tên hoặc loại hồ sơ sẽ cần xác minh lại.
        </p>
      )}
      <SubmitButton>{organizer ? "Lưu hồ sơ" : "Tạo hồ sơ"}</SubmitButton>
    </ActionForm>
  )
}
