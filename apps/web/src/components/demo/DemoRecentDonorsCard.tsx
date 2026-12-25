"use client"

import { useEffect, useMemo, useRef, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { SparkIcon, UsersIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import {
  DEMO_SAMPLE_BADGE,
  getDemoRecentDonors,
  getDemoTopDonors,
  type DemoProjectSlug,
  type DemoStatementRow,
} from "@/lib/demo-campaign-shared"
import { formatDate, formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

import { DEMO_SIM_ROWS_EVENT, dispatchDemoSwitchTab, type DemoSimRowsDetail } from "./demo-events"

export interface DemoRecentDonorsCardProps {
  slug: DemoProjectSlug
  projectShortTitle: string
  isBack: boolean
  initialStatementRows: readonly DemoStatementRow[]
}

/**
 * GoFundMe-inspired right-rail compact card displaying the Top Donor highlight
 * and latest inbound contributions derived directly from reconciled
 * `statementRows`, plus quick actions:
 * - "Xem tất cả" -> switches `DemoShowcase` to the `statement` tab and scrolls to `#trai-nghiem`.
 * - "Top ủng hộ" -> opens a Radix `Dialog` showing ranked inbound donors.
 *
 * Syncs live when the visitor runs or resets the client-side contribution simulator.
 */
export function DemoRecentDonorsCard({
  slug,
  projectShortTitle,
  isBack,
  initialStatementRows,
}: DemoRecentDonorsCardProps) {
  const [simOverride, setSimOverride] = useState<{
    slug: DemoProjectSlug
    rows: readonly DemoStatementRow[]
  } | null>(null)
  const [topDialogOpen, setTopDialogOpen] = useState(false)
  const skipCloseFocusRef = useRef(false)

  const statementRows = simOverride?.slug === slug ? simOverride.rows : initialStatementRows

  useEffect(() => {
    const onSimRows = (event: Event) => {
      const customEvent = event as CustomEvent<DemoSimRowsDetail>
      if (customEvent.detail?.slug === slug && Array.isArray(customEvent.detail.statementRows)) {
        setSimOverride({ slug, rows: customEvent.detail.statementRows })
      }
    }
    window.addEventListener(DEMO_SIM_ROWS_EVENT, onSimRows)
    return () => window.removeEventListener(DEMO_SIM_ROWS_EVENT, onSimRows)
  }, [slug])

  const topDonors = useMemo(() => getDemoTopDonors({ statementRows }), [statementRows])
  const recentDonors = useMemo(() => getDemoRecentDonors({ statementRows }), [statementRows])

  const topDonor = topDonors[0] ?? null
  const previewRecent = recentDonors.slice(0, 3)

  function handleViewAllStatement(fromDialog = false) {
    if (fromDialog) {
      skipCloseFocusRef.current = true
      setTopDialogOpen(false)
    }
    dispatchDemoSwitchTab("statement", true)
  }

  return (
    <section
      aria-label={isBack ? "Đồng hành gần đây và Top ủng hộ" : "Ủng hộ gần đây và Top ủng hộ"}
      data-demo-donors-card
      className="mt-4 min-w-0 card p-4 sm:p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
          <UsersIcon width={16} height={16} className={cn("shrink-0", isBack ? "text-accent" : "text-primary")} />
          <span>{isBack ? "Đồng hành gần đây" : "Ủng hộ gần đây"}</span>
        </h2>
        <InfoTip label="Cách tổng hợp danh sách ủng hộ gần đây và Top ủng hộ">
          Mọi khoản tiền và thứ hạng đều lấy trực tiếp từ sổ sao kê công khai bên dưới để đảm bảo số liệu khớp chính xác
          từng đồng ({DEMO_SAMPLE_BADGE.toLowerCase()}).
        </InfoTip>
      </div>

      {topDonor && (
        <div
          data-demo-top-donor-highlight
          className={cn("mt-3 min-w-0 rounded-md p-3", isBack ? "bg-accent-soft" : "bg-primary-soft")}
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <Badge tone={isBack ? "accent" : "brand"} icon={<SparkIcon width={14} height={14} />}>
              Top ủng hộ
            </Badge>
            <span className={cn("text-sm font-bold tabular-nums", isBack ? "text-accent" : "text-primary")}>
              {formatVnd(topDonor.amountVnd)}
            </span>
          </div>
          <p className="mt-2 truncate text-sm font-semibold text-fg">{topDonor.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
            <RefCode size="inline">{topDonor.refCode}</RefCode>
            <span>{formatDate(topDonor.bookedAt)}</span>
          </p>
        </div>
      )}

      <ul data-demo-recent-donors-list className="mt-3 divide-y divide-border">
        {previewRecent.map((donor) => (
          <li key={donor.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{donor.name}</p>
              <p className="text-sm text-muted tabular-nums">
                {formatDate(donor.bookedAt)}
                {donor.isSimulated
                  ? " · Mô phỏng"
                  : donor.category === "sponsor_match"
                    ? " · Đối ứng 1:1"
                    : donor.reconciliationStatus === "needs_review"
                      ? " · Chờ xác nhận"
                      : ""}
              </p>
            </div>
            <span className="shrink-0 text-sm font-bold text-fg tabular-nums">{formatVnd(donor.amountVnd)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="secondary"
          size="md"
          data-demo-donors-view-all
          onClick={() => handleViewAllStatement(false)}
        >
          Xem tất cả
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          data-demo-donors-open-top
          onClick={() => setTopDialogOpen(true)}
        >
          Top ủng hộ
        </Button>
      </div>

      <Dialog open={topDialogOpen} onOpenChange={setTopDialogOpen}>
        <DialogContent
          className="max-w-lg"
          data-demo-top-donors-dialog
          onCloseAutoFocus={(event) => {
            if (skipCloseFocusRef.current) {
              skipCloseFocusRef.current = false
              event.preventDefault()
            }
          }}
        >
          <DialogHeader className="pr-10">
            <DialogTitle>Top ủng hộ · {projectShortTitle}</DialogTitle>
            <DialogDescription>
              Xếp hạng {topDonors.length} khoản tiền vào từ sao kê đối soát công khai ({DEMO_SAMPLE_BADGE}).
            </DialogDescription>
          </DialogHeader>

          <ol className="mt-4 divide-y divide-border">
            {topDonors.map((donor, index) => (
              <li key={`top-${donor.id}`} className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={cn(
                      "inline-flex size-8 shrink-0 items-center justify-center rounded text-sm font-bold tabular-nums",
                      index === 0
                        ? isBack
                          ? "bg-accent-soft text-accent"
                          : "bg-primary-soft text-primary"
                        : "bg-surface text-muted"
                    )}
                  >
                    #{index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg">{donor.name}</p>
                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted">
                      <RefCode size="inline">{donor.refCode}</RefCode>
                      <span className="tabular-nums">{formatDate(donor.bookedAt)}</span>
                      {donor.category === "sponsor_match" && <Badge tone="brand">Đối ứng 1:1</Badge>}
                      {donor.reconciliationStatus === "needs_review" && (
                        <Badge tone="warning" wrap>
                          Chờ xác nhận
                        </Badge>
                      )}
                      {donor.isSimulated && <Badge tone="info">Mô phỏng</Badge>}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-bold text-fg tabular-nums">{formatVnd(donor.amountVnd)}</span>
              </li>
            ))}
          </ol>

          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="secondary" size="md">
                Đóng
              </Button>
            </DialogClose>
            <Button type="button" variant="primary" size="md" onClick={() => handleViewAllStatement(true)}>
              Xem toàn bộ thu chi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
