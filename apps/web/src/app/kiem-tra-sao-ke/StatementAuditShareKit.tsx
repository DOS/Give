"use client"

import { useId, useMemo } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { buildStatementAuditCaptions, STATEMENT_AUDIT_SHARE_TABS } from "@/lib/statement-checker/share-kit"
import type { StatementCheckResult } from "@/lib/statement-checker/types"
import { cn } from "@/lib/utils"

export interface StatementAuditShareKitProps {
  readonly result: StatementCheckResult
  readonly sha256Hex?: string | null
  readonly origin?: string | null
  readonly className?: string
}

/**
 * Screen-only (`print:hidden`) 1-click Public Statement Audit Announcement Kit
 * mounted in `/kiem-tra-sao-ke` results panel (Give v113C, DOS/Give#1526).
 *
 * Design, accessibility, privacy & neutrality invariants:
 * - Client-safe imports only (zero `@/server/*`, `@/lib/supabase`, or network
 *   calls; 0 VND Vercel AI Gateway spend).
 * - Renders directly on `bg-bg` so `ClientTabsList` scroll-edge fades blend
 *   seamlessly in light and dark mode on 375px phones, with borderless
 *   `bg-surface` caption preview panels (`rounded-md`, zero nested `.card .card`),
 *   semantic design tokens only (zero raw Tailwind palette classes), secondary
 *   `min-h-11` `CopyButton` controls (preserving single `.btn-primary` in the
 *   workspace), and `print:hidden` so A4 PDF certificate layout stays clean.
 * - Accessible W3C tabbed preview via `ClientTabs` (`role="tablist"`,
 *   `ArrowLeft`/`ArrowRight` keyboard navigation, `h-11` tabs with inside focus
 *   rings and active primary underline).
 * - Strict Decree 13 privacy, zero-`GV…`, non-accusatory balance wording, and
 *   `#1208` neutrality enforced by `buildStatementAuditCaptions`.
 */
export function StatementAuditShareKit({ result, sha256Hex = null, origin, className }: StatementAuditShareKitProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")
  const headingId = `statement-audit-share-kit-heading-${safeBaseId}`
  const infoTipId = `statement-audit-share-kit-tip-${safeBaseId}`

  const captions = useMemo(
    () => buildStatementAuditCaptions(result, { sha256Hex, origin }),
    [result, sha256Hex, origin]
  )

  if (result.rows.length === 0 || !Number.isFinite(result.summary.totalRows) || result.summary.totalRows <= 0) {
    return null
  }

  const trackCopy = () => {
    recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
  }

  return (
    <section
      aria-labelledby={headingId}
      data-statement-audit-share-kit=""
      className={cn("min-w-0 space-y-4 border-t border-border pt-6 print:hidden", className)}
    >
      <div className="flex min-w-0 items-start gap-3">
        <MessageIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-h3 text-fg">
              Bộ mẫu công bố kết quả đối soát
            </h2>
            <InfoTip
              id={infoTipId}
              variant="info"
              label="Giải thích bộ mẫu công bố kết quả đối soát cho Zalo, Facebook và bình luận cộng đồng"
            >
              Ba mẫu công bố được tạo hoàn toàn trên trình duyệt chỉ từ số liệu tổng hợp (tên ngân hàng, số giao dịch,
              tổng thu/chi, trạng thái số dư trung lập và mã vân tay SHA-256 của tệp cục bộ nếu có), ẩn hoàn toàn thông
              tin cá nhân theo Nghị định 13/2023 và không chứa tên tệp hay mã đối chiếu GV. Nội dung chỉ để tham khảo
              minh bạch, không thay thế xác nhận của ngân hàng.
            </InfoTip>
          </div>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">
            Sao chép sẵn mẫu công bố 1 chạm để gửi Zalo, đăng bài Facebook hoặc bình luận trung lập kèm liên kết tự kiểm
            tra độc lập.
          </p>
        </div>
      </div>

      <ClientTabs defaultValue="zalo" className="min-w-0">
        <ClientTabsList aria-label="Chọn kênh công bố kết quả đối soát">
          {STATEMENT_AUDIT_SHARE_TABS.map((tab) => (
            <ClientTabsTrigger key={tab.channel} value={tab.channel} data-audit-share-tab={tab.channel}>
              {tab.tabLabel}
            </ClientTabsTrigger>
          ))}
        </ClientTabsList>

        {STATEMENT_AUDIT_SHARE_TABS.map((tab) => {
          const text = captions[tab.channel]
          return (
            <ClientTabsContent
              key={tab.channel}
              value={tab.channel}
              data-audit-share-panel={tab.channel}
              className="mt-4 space-y-3"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-[68ch] text-sm text-muted">{tab.hint}</p>
                <CopyButton
                  value={text}
                  label={tab.copyLabel}
                  toastLabel={tab.toastLabel}
                  data-share-action={tab.shareAction}
                  onCopy={trackCopy}
                  className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
                />
              </div>

              <pre
                data-audit-share-preview={tab.channel}
                className="overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg tabular-nums"
              >
                {text}
              </pre>
            </ClientTabsContent>
          )
        })}
      </ClientTabs>
    </section>
  )
}
