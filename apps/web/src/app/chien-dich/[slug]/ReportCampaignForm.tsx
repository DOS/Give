"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { mergeAriaDescribedBy } from "@/components/PublicPiiGuardedTextarea"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { REPORT_DETAILS_MAX, REPORT_REASON_LABELS, REPORT_REASONS } from "@/lib/campaign-reports"
import type { ActionResult } from "@/lib/errors"
import { detectTextPiiKinds, formatPiiKindLabels } from "@/lib/pii-guard"

const REPORT_DETAILS_HINT_ID = "report-details-hint"
const REPORT_DETAILS_PII_WARNING_ID = "report-details-pii-warning"

export interface ReportCampaignFormProps {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
  statementOutHref: string
}

/**
 * Signed-in campaign report form body (DOS/Give#98, code-split in DOS/Give#786
 * so `ActionForm`, `campaign-reports`, and form fields load only when a
 * signed-in visitor expands `"Báo cáo chiến dịch"`).
 *
 * Includes a 100% browser-local Decree 13/2023/NĐ-CP PII guard on the report
 * description textarea (Give v97D, DOS/Give#1326): politely reminds reporters
 * not to paste third-party phone numbers, CCCD/CMND, bank accounts, or email
 * addresses unnecessarily without setting `aria-invalid`, echoing raw PII, or
 * blocking submission.
 */
export function ReportCampaignForm({ action, statementOutHref }: ReportCampaignFormProps) {
  const [detailsText, setDetailsText] = useState("")
  const [textareaEl, setTextareaEl] = useState<HTMLTextAreaElement | null>(null)

  const setTextareaRef = useCallback((node: HTMLTextAreaElement | null) => {
    setTextareaEl(node)
    if (node) {
      const domVal = node.value
      setDetailsText((prev) => (prev === domVal ? prev : domVal))
    }
  }, [])

  useEffect(() => {
    if (!textareaEl) return

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const form = textareaEl.form
    const handleReset = () => {
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      // Wait for native form.reset() (ActionForm resetOnSuccess) to clear DOM value.
      resetTimer = setTimeout(() => {
        if (!cancelled) {
          setDetailsText(textareaEl.value)
        }
      }, 0)
    }

    form?.addEventListener("reset", handleReset)
    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      form?.removeEventListener("reset", handleReset)
    }
  }, [textareaEl])

  const piiKinds = useMemo(() => detectTextPiiKinds(detailsText), [detailsText])
  const hasPii = piiKinds.length > 0
  const describedBy = mergeAriaDescribedBy(REPORT_DETAILS_HINT_ID, hasPii ? REPORT_DETAILS_PII_WARNING_ID : undefined)

  function handleDetailsChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setDetailsText(event.currentTarget.value)
  }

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
        <div>
          <Field
            htmlFor="report-details"
            hintId={REPORT_DETAILS_HINT_ID}
            label="Chi tiết (bắt buộc nếu chọn “Lý do khác”)"
            hint="Tối đa 1000 ký tự. Báo cáo được giữ kín; người tổ chức không biết ai báo cáo."
          >
            <textarea
              ref={setTextareaRef}
              id="report-details"
              aria-describedby={describedBy}
              name="details"
              rows={3}
              maxLength={REPORT_DETAILS_MAX}
              placeholder="Nêu cụ thể dấu hiệu vi phạm hoặc đường dẫn liên quan…"
              onChange={handleDetailsChange}
              className="field"
            />
          </Field>
          <div role="status" aria-live="polite" data-report-pii-status className="print:hidden">
            {hasPii && (
              <Callout
                id={REPORT_DETAILS_PII_WARNING_ID}
                tone="warning"
                title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(piiKinds)}`}
                data-public-pii-warning="true"
                className="mt-3 text-sm"
              >
                <p className="max-w-[68ch]">
                  Báo cáo được gửi kín tới đội kiểm duyệt Give. Để bảo vệ dữ liệu cá nhân của bên thứ ba theo Nghị định
                  13/2023/NĐ-CP, vui lòng hạn chế dán SĐT, số CCCD/CMND, số tài khoản ngân hàng hoặc email không thật sự
                  cần thiết. Bạn vẫn có thể gửi báo cáo nếu thông tin đó cần cho việc xác minh.
                </p>
              </Callout>
            )}
          </div>
        </div>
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
