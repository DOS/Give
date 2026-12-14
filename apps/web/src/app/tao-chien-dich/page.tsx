import type { Metadata } from "next"
import Link from "next/link"

import { VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Field } from "@/components/ui/Field"
import { requireSession } from "@/lib/auth/session"
import { getOrganizer, type Organizer } from "@/lib/campaigns"
import { dbAs } from "@/lib/supabase"

import { createCampaign, saveOrganizer } from "./actions"
import { StartCampaignForm } from "./StartCampaignForm"

export const metadata: Metadata = { title: "Tạo chiến dịch", robots: { index: false } }

export default async function StartPage() {
  const session = await requireSession("/tao-chien-dich")
  const organizer = await getOrganizer(dbAs(session.accessToken), session.user.id)

  return (
    <div className="container-page pt-8 pb-16 sm:pt-12 lg:pb-24">
      <div className="max-w-160 space-y-12">
        <div>
          <h1 className="text-h1-phone tracking-tight sm:text-h1">Tạo chiến dịch</h1>
          <p className="mt-3 max-w-[68ch] text-fg">
            {organizer
              ? "Chọn mẫu gợi ý hoặc nhập loại chiến dịch, tiêu đề và mục tiêu — bạn có thể chỉnh sửa chi tiết ở bước sau."
              : "Khai báo thông tin người đứng ra gây quỹ trước khi tạo chiến dịch."}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="text-muted">Công cụ hỗ trợ:</span>
            <Link href="/du-toan" className="inline-flex min-h-11 items-center link">
              Lập dự toán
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
        </div>

        {organizer ? (
          <>
            <section aria-labelledby="new-campaign-heading">
              <h2 id="new-campaign-heading" className="text-h2">
                Chiến dịch mới
              </h2>
              <StartCampaignForm action={createCampaign} />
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
          <section aria-labelledby="organizer-heading">
            <h2 id="organizer-heading" className="text-h2">
              Hồ sơ người tổ chức
            </h2>
            <div className="mt-6">
              <OrganizerForm organizer={null} />
            </div>
          </section>
        )}
      </div>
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
