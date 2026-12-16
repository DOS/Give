"use client"

import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { REPORT_DETAILS_MAX, REPORT_REASON_LABELS, REPORT_REASONS } from "@/lib/campaign-reports"
import type { ActionResult } from "@/lib/errors"

export interface ReportCampaignFormProps {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
  statementOutHref: string
}

/**
 * Signed-in campaign report form body (DOS/Give#98, code-split in DOS/Give#786
 * so `ActionForm`, `campaign-reports`, and form fields load only when a
 * signed-in visitor expands `"Báo cáo chiến dịch"`).
 */
export function ReportCampaignForm({ action, statementOutHref }: ReportCampaignFormProps) {
  return (
    <div className="mt-4 space-y-4 border-t border-border pt-4">
      <ActionForm action={action} className="space-y-6" resetOnSuccess>
        <Field htmlFor="report-reason" label="Lý do báo cáo">
          <select id="report-reason" name="reason_code" required defaultValue="" className="field">
            <option value="" disabled>
              Chọn lý do…
            </option>
            {REPORT_REASONS.map((code) => (
              <option key={code} value={code}>
                {REPORT_REASON_LABELS[code]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          htmlFor="report-details"
          hintId="report-details-hint"
          label="Chi tiết (bắt buộc nếu chọn “Lý do khác”)"
          hint="Tối đa 1000 ký tự. Báo cáo được giữ kín; người tổ chức không biết ai báo cáo."
        >
          <textarea
            id="report-details"
            aria-describedby="report-details-hint"
            name="details"
            rows={3}
            maxLength={REPORT_DETAILS_MAX}
            placeholder="Nêu cụ thể dấu hiệu vi phạm hoặc đường dẫn liên quan…"
            className="field"
          />
        </Field>
        <SubmitButton className={buttonClass({ variant: "secondary", full: true })}>Gửi báo cáo</SubmitButton>
      </ActionForm>
      <p className="text-sm text-muted">
        Nếu một ảnh chứng từ khoản chi lộ thông tin cá nhân, hãy báo cáo ảnh đó ngay trên{" "}
        <Link href={statementOutHref} className="link">
          sao kê khoản chi
        </Link>
        .
      </p>
    </div>
  )
}
