import Image from "next/image"

import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { buttonClass } from "@/components/ui/Button"
import type { ActionResult } from "@/lib/errors"
import { formatDate } from "@/lib/format"
import { EVIDENCE_KINDS, publicEvidenceUrl, type PublicEvidence } from "@/lib/statement"

type ReportAction = (evidenceId: string, state: ActionResult, form: FormData) => Promise<ActionResult>

/**
 * The public evidence images of one disbursement, each with a way to report
 * it when it exposes someone's personal data (owner decision on DOS/Give#58).
 * Signed-out visitors get a sign-in link instead of the form.
 */
export function PublicEvidenceList({
  evidence,
  report,
  loginHref,
}: {
  evidence: PublicEvidence[]
  /** null when the visitor is not signed in. */
  report: ReportAction | null
  loginHref: string
}) {
  if (evidence.length === 0) return null
  return (
    <ul className="mt-2 flex flex-wrap gap-3" aria-label="Ảnh chứng từ">
      {evidence.map((e) => {
        const kind = EVIDENCE_KINDS[e.kind] ?? e.kind
        return (
          <li key={e.id} className="w-28 text-sm text-muted">
            <a href={publicEvidenceUrl(e.storage_path)} target="_blank" rel="noopener noreferrer" className="block">
              <Image
                src={publicEvidenceUrl(e.storage_path)}
                alt={`${kind}, tải lên ngày ${formatDate(e.created_at)}`}
                width={112}
                height={112}
                unoptimized
                className="h-28 w-28 rounded border border-border bg-surface object-cover"
              />
            </a>
            <p className="mt-1">{kind}</p>
            <details className="mt-1 print:hidden">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted hover:text-fg">
                Báo cáo ảnh
              </summary>
              {report ? (
                // Wider than the thumbnail, but never past the screen edge on a phone.
                <ActionForm
                  action={report.bind(null, e.id)}
                  className="mt-2 w-64 max-w-[calc(100vw-4rem)] space-y-2"
                  resetOnSuccess
                >
                  <div>
                    <label htmlFor={`report-${e.id}`} className="mb-2 block text-fg">
                      Ảnh lộ thông tin cá nhân (số CCCD, số điện thoại, địa chỉ…)? Ghi ngắn lý do (không bắt buộc).
                    </label>
                    <PublicPiiGuardedTextarea
                      id={`report-${e.id}`}
                      warningId={`report-${e.id}-pii-warning`}
                      warningMessage="Báo cáo ảnh chứng từ được gửi kín tới đội kiểm duyệt Give, không hiển thị công khai. Để bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, vui lòng hạn chế dán thêm SĐT, số tài khoản, CCCD/CMND hoặc email không cần thiết. Bạn vẫn có thể gửi báo cáo nếu thông tin đó cần cho việc xác minh."
                      name="reason"
                      maxLength={500}
                      rows={2}
                      className="field"
                    />
                  </div>
                  <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>Gửi báo cáo</SubmitButton>
                </ActionForm>
              ) : (
                <a href={loginHref} className="mt-1 block link">
                  Đăng nhập để báo cáo
                </a>
              )}
            </details>
          </li>
        )
      })}
    </ul>
  )
}
