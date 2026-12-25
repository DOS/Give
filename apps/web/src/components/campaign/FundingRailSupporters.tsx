"use client"

import clsx from "clsx"
import Link from "next/link"
import { useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { HeartIcon } from "@/components/ui/icons"
import { formatDate, formatVnd } from "@/lib/format"
import { counterpartyLabel, statementHref, type StatementRow } from "@/lib/statement"

/** Maximum recent reconciled donations shown inline in the right funding rail. */
export const FUNDING_RAIL_RECENT_LIMIT = 4
/** Maximum top recent reconciled donations listed inside the "Top ủng hộ gần đây" dialog. */
export const FUNDING_RAIL_TOP_LIMIT = 10

const COUNT_FORMAT = new Intl.NumberFormat("vi-VN")
const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
const RELATIVE_WINDOW_DAYS = 7

export interface FundingRailSupporterEntry {
  id: string
  displayName: string
  amount: number
  bookedAt: string
  bookedDateOnly: boolean
}

/**
 * True only for incoming public statement rows matched to a donation —
 * excluding outgoing transfers, unmatched deposits, non-donation explanations,
 * account-swap own transfers, and bank-returned transfers.
 */
export function isPublicReconciledDonation(row: StatementRow): boolean {
  return row.direction === "in" && row.matched && !row.own_transfer_label && !row.return_of && !row.in_explanation
}

/**
 * Strips any hidden donor name before crossing a Server -> Client boundary,
 * reinforcing `counterpartyLabel` anonymity guarantees in depth.
 */
export function sanitizePublicDonationRows(rows: readonly StatementRow[]): StatementRow[] {
  return rows.filter(isPublicReconciledDonation).map((row) => ({
    ...row,
    donor_name: row.donor_anonymous ? null : row.donor_name,
  }))
}

/**
 * Formats a reconciled donation timestamp concisely: relative Vietnamese labels
 * ("Vừa xong", "X phút/giờ/ngày trước") within 7 days when exact time and a
 * deterministic `nowIso` reference are available, falling back to `DD/MM/YYYY`.
 */
export function formatSupporterTimestamp(iso: string, bookedDateOnly: boolean, nowIso?: string): string {
  if (bookedDateOnly || !nowIso) return formatDate(iso)
  const bookedMs = new Date(iso).getTime()
  const nowMs = new Date(nowIso).getTime()
  if (Number.isNaN(bookedMs) || Number.isNaN(nowMs)) return formatDate(iso)

  const diffMs = nowMs - bookedMs
  if (diffMs < 0 || diffMs >= RELATIVE_WINDOW_DAYS * DAY_MS) return formatDate(iso)
  if (diffMs < MINUTE_MS) return "Vừa xong"
  if (diffMs < HOUR_MS) return `${Math.floor(diffMs / MINUTE_MS)} phút trước`
  if (diffMs < DAY_MS) return `${Math.floor(diffMs / HOUR_MS)} giờ trước`
  return `${Math.floor(diffMs / DAY_MS)} ngày trước`
}

/**
 * Derives recent (newest-first) and top (highest-amount-first) reconciled
 * supporter slices from public statement rows, strictly honoring anonymity via
 * `counterpartyLabel`.
 */
export function selectFundingRailSupporters(rows: readonly StatementRow[]): {
  recent: FundingRailSupporterEntry[]
  top: FundingRailSupporterEntry[]
  topHighlight: FundingRailSupporterEntry | null
} {
  const entries: FundingRailSupporterEntry[] = rows.filter(isPublicReconciledDonation).map((row) => ({
    id: row.id,
    displayName: counterpartyLabel(row),
    amount: row.amount,
    bookedAt: row.booked_at,
    bookedDateOnly: row.booked_date_only,
  }))

  const recent = entries.slice(0, FUNDING_RAIL_RECENT_LIMIT)
  const top = [...entries]
    .sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount
      const timeDiff = new Date(b.bookedAt).getTime() - new Date(a.bookedAt).getTime()
      if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff
      return b.id.localeCompare(a.id)
    })
    .slice(0, FUNDING_RAIL_TOP_LIMIT)

  return {
    recent,
    top,
    topHighlight: top[0] ?? null,
  }
}

export interface FundingRailSupportersProps {
  slug: string
  rows: readonly StatementRow[]
  /** Total public supporters count when shown; omitted or null hides the count badge. */
  count?: number | null
  /** Deterministic reference ISO timestamp from the server to keep SSR and hydration identical. */
  nowIso?: string
}

/**
 * GoFundMe-style Recent & Top Supporters momentum card inside the right sticky
 * funding rail on `/chien-dich/[slug]` (DOS/Give#986). Renders only when the
 * campaign has at least one public reconciled donation.
 */
export function FundingRailSupporters({ slug, rows, count, nowIso }: FundingRailSupportersProps) {
  const [topDialogOpen, setTopDialogOpen] = useState(false)
  const { recent, top, topHighlight } = selectFundingRailSupporters(rows)

  if (recent.length === 0) return null

  const allSupportersHref = statementHref(slug, "in")

  return (
    <section
      aria-labelledby="recent-supporters-heading"
      data-slot="funding-rail-supporters"
      className="min-w-0 card p-4 sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="recent-supporters-heading" className="text-h3">
          Ủng hộ gần đây
        </h2>
        {count != null && count > 0 && (
          <span className="shrink-0 text-sm font-medium text-muted tabular-nums">
            {COUNT_FORMAT.format(count)} lượt
          </span>
        )}
      </div>

      {topHighlight && (
        <div
          data-slot="top-supporter-highlight"
          className="mt-3 flex min-w-0 items-center justify-between gap-3 rounded-md bg-primary-soft p-3"
        >
          <div className="min-w-0">
            <Badge tone="brand" wrap>
              Lớn nhất gần đây
            </Badge>
            <p className="mt-1.5 font-semibold break-words text-fg">{topHighlight.displayName}</p>
            <p className="text-sm text-muted">
              {formatSupporterTimestamp(topHighlight.bookedAt, topHighlight.bookedDateOnly, nowIso)}
            </p>
          </div>
          <p className="shrink-0 font-bold whitespace-nowrap text-primary tabular-nums">
            {formatVnd(topHighlight.amount)}
          </p>
        </div>
      )}

      <ul className="mt-3 divide-y divide-border">
        {recent.map((entry) => (
          <li key={entry.id} className="flex items-center justify-between gap-3 py-3 text-sm first:pt-2 last:pb-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="inline-flex size-8 shrink-0 items-center justify-center rounded bg-surface text-muted"
                aria-hidden
              >
                <HeartIcon width={16} height={16} />
              </span>
              <div className="min-w-0">
                <p className="font-semibold break-words text-fg">{entry.displayName}</p>
                <p className="text-sm text-muted">
                  {formatSupporterTimestamp(entry.bookedAt, entry.bookedDateOnly, nowIso)}
                </p>
              </div>
            </div>
            <p className="shrink-0 font-semibold whitespace-nowrap text-fg tabular-nums">{formatVnd(entry.amount)}</p>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href={allSupportersHref}
          className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 w-full" })}
        >
          Xem tất cả
        </Link>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11 w-full"
          onClick={() => setTopDialogOpen(true)}
        >
          Top ủng hộ
        </Button>
      </div>

      <Dialog open={topDialogOpen} onOpenChange={setTopDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader className="pr-10">
            <DialogTitle>Top ủng hộ gần đây</DialogTitle>
            <DialogDescription>Xếp hạng theo các lượt ủng hộ đối soát gần đây trên sao kê công khai.</DialogDescription>
          </DialogHeader>

          <ol className="mt-4 divide-y divide-border">
            {top.map((entry, index) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={clsx(
                      "inline-flex size-8 shrink-0 items-center justify-center rounded text-sm font-bold tabular-nums",
                      index === 0 ? "bg-primary-soft text-primary" : "bg-surface text-muted"
                    )}
                    aria-hidden
                  >
                    #{index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold break-words text-fg">{entry.displayName}</p>
                    <p className="text-sm text-muted">
                      {formatSupporterTimestamp(entry.bookedAt, entry.bookedDateOnly, nowIso)}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 font-bold whitespace-nowrap text-fg tabular-nums">{formatVnd(entry.amount)}</p>
              </li>
            ))}
          </ol>

          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Đóng
              </Button>
            </DialogClose>
            <Link
              href={allSupportersHref}
              onClick={() => setTopDialogOpen(false)}
              className={buttonClass({ variant: "secondary", size: "md" })}
            >
              Xem toàn bộ sao kê
            </Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
