import Link from "next/link"

import { buttonClass } from "@/components/ui/Button"
import { FlagIcon } from "@/components/ui/icons"
import { statementHref } from "@/lib/statement"

import { reportCampaign } from "./actions"
import { ReportCampaignDisclosure } from "./ReportCampaignDisclosure"

/**
 * Public campaign report disclosure inside the campaign sidebar (DOS/Give#98).
 *
 * - Signed-out visitors (99%+ of public traffic) receive pure zero-JS Server
 *   Component `<details>` HTML with a login link returning here.
 * - Signed-in visitors render a lightweight `<ReportCampaignDisclosure>` trigger
 *   that lazy-loads `ReportCampaignForm` only when expanded (DOS/Give#786).
 */
export function ReportCampaign({
  campaignId,
  slug,
  signedIn,
}: {
  campaignId: string
  slug: string
  signedIn: boolean
}) {
  const outHref = statementHref(slug, "out")

  if (signedIn) {
    return <ReportCampaignDisclosure action={reportCampaign.bind(null, campaignId)} statementOutHref={outHref} />
  }

  const loginHref = `/auth/login?return_path=${encodeURIComponent(`/chien-dich/${slug}`)}`

  return (
    <details className="group">
      <summary className="inline-flex min-h-11 w-full cursor-pointer list-none items-center justify-center gap-2 rounded text-sm text-muted hover:text-fg hover:underline [&::-webkit-details-marker]:hidden">
        <FlagIcon width={16} height={16} />
        Báo cáo chiến dịch
      </summary>
      <div className="mt-4 space-y-4 border-t border-border pt-4">
        <div className="space-y-3">
          <p className="text-sm text-fg">
            Đăng nhập để báo cáo chiến dịch vi phạm quy định. Người tổ chức không biết ai gửi báo cáo.
          </p>
          <a href={loginHref} className={buttonClass({ variant: "secondary", full: true })}>
            Đăng nhập để báo cáo
          </a>
        </div>
        <p className="text-sm text-muted">
          Nếu một ảnh chứng từ khoản chi lộ thông tin cá nhân, hãy báo cáo ảnh đó ngay trên{" "}
          <Link href={outHref} className="link">
            sao kê khoản chi
          </Link>
          .
        </p>
      </div>
    </details>
  )
}
