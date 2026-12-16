"use client"

import dynamic from "next/dynamic"
import { useState } from "react"

import { FlagIcon } from "@/components/ui/icons"
import type { ActionResult } from "@/lib/errors"

const LazyReportCampaignForm = dynamic(() => import("./ReportCampaignForm").then((mod) => mod.ReportCampaignForm), {
  ssr: false,
  loading: () => (
    <p data-report-campaign-loading role="status" className="mt-4 border-t border-border pt-4 text-sm text-muted">
      Đang tải biểu mẫu báo cáo…
    </p>
  ),
})

const preloadReportCampaignForm = () => {
  if (typeof window !== "undefined") {
    void import("./ReportCampaignForm")
  }
}

export function ReportCampaignDisclosure({
  action,
  statementOutHref,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
  statementOutHref: string
}) {
  const [hasOpened, setHasOpened] = useState(false)

  return (
    <details
      className="group"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setHasOpened(true)
        }
      }}
    >
      <summary
        onMouseEnter={preloadReportCampaignForm}
        onFocus={preloadReportCampaignForm}
        onClick={() => setHasOpened(true)}
        className="inline-flex min-h-11 w-full cursor-pointer list-none items-center justify-center gap-2 rounded text-sm text-muted hover:text-fg hover:underline [&::-webkit-details-marker]:hidden"
      >
        <FlagIcon width={16} height={16} />
        Báo cáo chiến dịch
      </summary>
      {hasOpened && <LazyReportCampaignForm action={action} statementOutHref={statementOutHref} />}
    </details>
  )
}
