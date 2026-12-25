"use client"

import { useId, useState } from "react"

import { buildLaunchReturnPath } from "@/app/tao-chien-dich/launch-draft"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { BankIcon, ShieldIcon } from "@/components/ui/icons"
import { Separator } from "@/components/ui/Separator"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { formatVnd } from "@/lib/format"
import {
  computeOrganizerFeeComparison,
  DEFAULT_ORGANIZER_GOAL_VND,
  ORGANIZER_FEE_TRANSPARENCY_NOTE,
  ORGANIZER_GOAL_PRESETS,
  type OrganizerGoalPreset,
} from "@/lib/partner-calculators"
import { cn } from "@/lib/utils"

export interface OrganizerFeeComparisonProps {
  id?: string
  className?: string
  defaultGoalVnd?: OrganizerGoalPreset
}

/**
 * Builds the validated `/tao-chien-dich` launch href carrying the selected
 * charity fundraising goal (`DOS/Give#809`).
 */
export function buildOrganizerFeeLaunchHref(goalVnd: number): string {
  return buildLaunchReturnPath({
    kind: "charity",
    goal: goalVnd,
  })
}

/**
 * Interactive 0% Platform Fee & Direct-to-Bank Transparency Comparator for
 * `/don-vi-to-chuc` (DOS/Give#512).
 *
 * Uses Give v15's unified responsive `Table` primitive (`regionLabelledBy` +
 * `TableCaption`, semantic `scope="col"` / `scope="row"`, `tabular-nums` on
 * every VND cell) inside a single `Card` with zero nested bordered cards.
 */
export function OrganizerFeeComparison({
  id = "so-sanh-phi-nen-tang",
  className,
  defaultGoalVnd = DEFAULT_ORGANIZER_GOAL_VND,
}: OrganizerFeeComparisonProps = {}) {
  const [selectedGoal, setSelectedGoal] = useState<number>(defaultGoalVnd)

  const uid = useId()
  const goalGroupLabelId = `${uid}-goal-label`
  const tableCaptionId = `${uid}-table-caption`

  const comparison = computeOrganizerFeeComparison(selectedGoal)
  const launchHref = buildOrganizerFeeLaunchHref(comparison.goalVnd)

  return (
    <Card id={id} data-organizer-fee-comparison className={cn("scroll-mt-24", className)}>
      <CardHeader>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone="brand" wrap icon={<BankIcon width={14} height={14} />}>
            0% phí nền tảng · Tiền về thẳng ngân hàng
          </Badge>
        </div>
        <CardTitle as="h2">So sánh số tiền thực nhận cho người thụ hưởng</CardTitle>
        <CardDescription className="max-w-[68ch]">
          Chọn mục tiêu gây quỹ dự kiến để thấy rõ số tiền giữ lại được khi quyên góp đi thẳng vào tài khoản ngân hàng
          của tổ chức qua VietQR trên Give.vn thay vì qua nền tảng giữ tiền thu phí 5%–8%.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <div>
          <p id={goalGroupLabelId} className="text-sm font-medium text-fg">
            Mục tiêu gây quỹ của chiến dịch
          </p>
          <div role="group" aria-labelledby={goalGroupLabelId} className="mt-2 flex flex-wrap gap-2">
            {ORGANIZER_GOAL_PRESETS.map((preset) => {
              const active = selectedGoal === preset
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={active}
                  data-goal-preset={preset}
                  onClick={() => setSelectedGoal(preset)}
                  className={cn(
                    "min-h-11 cursor-pointer rounded border px-3 py-2 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                    active
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border bg-surface text-fg hover:border-muted"
                  )}
                >
                  {formatVnd(preset)}
                </button>
              )
            })}
          </div>
        </div>

        <div className="sr-only" aria-live="polite" aria-atomic="true" data-fee-live-summary>
          Với mục tiêu {formatVnd(comparison.goalVnd)}, Give.vn giữ lại thêm {formatVnd(comparison.minSavedVnd)} đến{" "}
          {formatVnd(comparison.maxSavedVnd)} cho người thụ hưởng và chuyển đủ {formatVnd(comparison.goalVnd)} về tài
          khoản tổ chức.
        </div>

        <div className="grid gap-4 rounded-md bg-primary-soft p-4 md:grid-cols-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">Giữ lại thêm cho người thụ hưởng</p>
            <p data-fee-saved-range className="mt-1 text-h2 font-bold text-primary tabular-nums sm:text-figure">
              <span className="whitespace-nowrap">{formatVnd(comparison.minSavedVnd)}</span> –{" "}
              <span className="whitespace-nowrap">{formatVnd(comparison.maxSavedVnd)}</span>
            </p>
            <p className="mt-1 text-sm text-fg">So với mức phí tham chiếu 5%–8% trên các nền tảng thu hộ trung gian.</p>
          </div>

          <div className="min-w-0">
            <p className="text-sm font-medium text-fg">Thực nhận về tài khoản tổ chức trên Give.vn</p>
            <p data-fee-give-net className="mt-1 text-h2 font-bold text-fg tabular-nums sm:text-figure">
              <span className="whitespace-nowrap">{formatVnd(comparison.goalVnd)}</span>
            </p>
            <p className="mt-1 text-sm text-muted">
              100% mục tiêu về thẳng tài khoản ngân hàng của bạn, tự động đối soát sao kê và xuất Hồ sơ Nghị định 93.
            </p>
          </div>
        </div>

        <Separator />

        <Table regionLabelledBy={tableCaptionId} className="min-w-[600px]">
          <TableCaption id={tableCaptionId} className="sr-only">
            Bảng so sánh phí nền tảng và số tiền thực nhận cho mục tiêu {formatVnd(comparison.goalVnd)}
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Nền tảng</TableHead>
              <TableHead numeric>Phí nền tảng</TableHead>
              <TableHead numeric>Thực nhận cho người thụ hưởng</TableHead>
              <TableHead>Dòng tiền &amp; minh bạch</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {comparison.rows.map((row) => (
              <TableRow key={row.id} data-fee-row={row.id} data-state={row.isGive ? "selected" : undefined}>
                <TableHead scope="row" className="font-semibold text-fg">
                  <div className="flex flex-col items-start gap-1">
                    <span>{row.name}</span>
                    {row.badgeLabel ? (
                      <Badge tone="brand">{row.badgeLabel}</Badge>
                    ) : (
                      <span className="text-sm font-normal text-muted">{row.feeRateLabel}</span>
                    )}
                  </div>
                </TableHead>

                <TableCell
                  numeric
                  data-fee-amount={row.id}
                  className={cn("font-semibold whitespace-nowrap", row.isGive ? "text-primary" : "text-danger")}
                >
                  {row.platformFeeVnd === 0 ? formatVnd(0) : `−${formatVnd(row.platformFeeVnd)}`}
                </TableCell>

                <TableCell
                  numeric
                  data-net-amount={row.id}
                  className={cn("font-bold whitespace-nowrap", row.isGive ? "text-primary" : "text-fg")}
                >
                  {formatVnd(row.netToBeneficiaryVnd)}
                </TableCell>

                <TableCell className="max-w-[40ch] text-fg">
                  <p>{row.fundFlowSummary}</p>
                  {!row.isGive && (
                    <p className="mt-1 text-sm text-muted tabular-nums">
                      Giữ lại thêm <strong className="font-semibold text-fg">{formatVnd(row.savedWithGiveVnd)}</strong>{" "}
                      khi chuyển sang Give.vn.
                    </p>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div
          role="note"
          data-fee-transparency-note
          className="flex items-start gap-3 rounded-md bg-surface p-4 text-sm text-muted"
        >
          <ShieldIcon width={16} height={16} className="mt-1 shrink-0 text-primary" />
          <p className="max-w-[68ch] text-fg">{ORGANIZER_FEE_TRANSPARENCY_NOTE}</p>
        </div>

        <div
          data-fee-launch-bridge
          className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center print:hidden"
        >
          <ButtonLink href={launchHref} variant="primary" data-fee-launch-cta className="tabular-nums max-sm:w-full">
            Tạo chiến dịch với mục tiêu {formatVnd(comparison.goalVnd)} →
          </ButtonLink>
          <ButtonLink href="/du-toan" variant="secondary" data-fee-budget-cta className="max-sm:w-full">
            Lập dự toán &amp; mốc giải ngân →
          </ButtonLink>
        </div>
      </CardContent>
    </Card>
  )
}
