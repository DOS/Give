import Link from "next/link"

import { SummaryCells } from "@/components/campaign/SummaryCells"
import { OwnTransferNote } from "@/components/OwnTransferNote"
import { PledgeTotals } from "@/components/PledgeTotals"
import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { formatDate, formatVnd } from "@/lib/format"
import {
  counterpartyLabel,
  explainedNotDonation,
  remainingAmount,
  returnBankFee,
  statementHref,
  type MoneyTotals,
  type StatementRow,
} from "@/lib/statement"

/** How many of the newest statement rows the campaign page shows. */
export const PREVIEW_ROWS = 5

function rowText(row: StatementRow): string {
  if (row.own_transfer_label) return row.own_transfer_label
  if (row.direction === "out" && row.explained && row.purpose) return row.purpose
  return counterpartyLabel(row)
}

function RowNote({ row }: { row: StatementRow }) {
  // A transfer between the campaign's own accounts after a swap (DOS/Give#84).
  if (row.own_transfer_label)
    return (
      <Badge tone="info" wrap>
        Chuyển tài khoản
      </Badge>
    )
  if (row.direction === "in") {
    if (!explainedNotDonation(row) && !row.return_of) return null
    // A fee the bank kept on a returned transfer (DOS/Give#195), named once
    // per pair: on the money that came back, not again on the transfer out.
    const fee = row.return_of ? returnBankFee(row, null) : 0
    if (fee === 0) return <Badge wrap>Không phải tiền ủng hộ</Badge>
    return (
      <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-2">
        <Badge wrap>Không phải tiền ủng hộ</Badge>
        <span className="text-sm text-muted tabular-nums">Ngân hàng giữ {formatVnd(fee)} phí</span>
      </span>
    )
  }
  // A transfer out that a bank returned (DOS/Give#72).
  if (row.returned_by)
    return (
      <Badge tone="info" wrap>
        Bị ngân hàng trả lại
      </Badge>
    )
  if (row.is_refund) return <Badge tone="info">Hoàn tiền</Badge>
  return row.explained ? (
    <Badge tone="brand" wrap>
      Đã giải trình
    </Badge>
  ) : (
    <Badge tone="warning" wrap>
      Chưa giải trình
    </Badge>
  )
}

function Amount({ row }: { row: StatementRow }) {
  const incoming = row.direction === "in"
  const donationTone = incoming && !row.own_transfer_label && !row.return_of && !explainedNotDonation(row)
  return (
    <span className={`font-semibold whitespace-nowrap tabular-nums ${donationTone ? "text-primary" : "text-fg"}`}>
      {incoming ? "+" : "−"}
      {formatVnd(row.amount)}
    </span>
  )
}

/**
 * The statement on the campaign page (DESIGN.md 8): the summary figures, the
 * newest rows of the public statement, and a link to all of it. The numbers
 * come from give.public_campaigns and give.public_statement, as on the
 * statement page.
 */
export function StatementPreview({
  slug,
  totals,
  rows,
}: {
  slug: string
  totals: MoneyTotals
  /** The newest rows, or null when they could not be read (the summary still shows). */
  rows: readonly StatementRow[] | null
}) {
  const isBack = totals.type === "back"
  const shown = rows?.slice(0, PREVIEW_ROWS) ?? []

  return (
    <section aria-labelledby="sao-ke-heading" className="scroll-mt-24" id="sao-ke">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="sao-ke-heading" className="text-h2">
          Sao kê
        </h2>
        <Link href={statementHref(slug, "all")} className="hit-area shrink-0 text-sm link">
          Xem toàn bộ sao kê
        </Link>
      </div>
      <p className="mt-2 text-sm text-muted">Đối chiếu với sao kê ngân hàng của tài khoản nhận.</p>

      <div className="mt-6 space-y-4">
        {isBack ? (
          <PledgeTotals totals={totals} />
        ) : (
          <SummaryCells
            label="Số liệu sao kê"
            cells={[
              { label: "Đã nhận", amount: totals.paid_amount, figure: "paid" },
              { label: "Đã hoàn lại", amount: totals.refunded_amount, figure: "refunded" },
              { label: "Đã chi", amount: totals.disbursed_amount, figure: "disbursed" },
              { label: "Còn lại", amount: remainingAmount(totals), figure: "remaining", tone: "primary" },
            ]}
          />
        )}
        {!isBack && totals.other_in_amount > 0 && (
          <p className="text-sm text-muted tabular-nums">
            Trong đó {formatVnd(totals.other_in_amount)} không phải tiền ủng hộ (người tổ chức nạp thêm, ngân hàng hoàn
            phí hoặc trả lãi), đã được Give giải trình trên sao kê.
          </p>
        )}
        {totals.own_transfer_amount > 0 && <OwnTransferNote amount={totals.own_transfer_amount} />}
        {totals.unexplained_out_count > 0 && (
          <Callout tone="warning">
            <p className="tabular-nums">
              {totals.unexplained_out_count} khoản chi, tổng {formatVnd(totals.unexplained_out_amount)}, chưa được người
              tổ chức giải trình.
            </p>
          </Callout>
        )}
      </div>

      {rows !== null &&
        (shown.length === 0 ? (
          <p className="mt-4 text-sm text-muted">Chưa có giao dịch nào trong sao kê.</p>
        ) : (
          <>
            <Table
              regionLabelledBy="statement-preview-caption"
              wrapperClassName="mt-4 hidden sm:block"
              className="border-collapse"
            >
              <TableCaption id="statement-preview-caption" className="sr-only">
                Giao dịch mới nhất
              </TableCaption>
              <TableHeader className="bg-bg">
                <TableRow className="hover:bg-bg">
                  <TableHead className="w-28 px-0 py-2">Ngày</TableHead>
                  <TableHead className="px-0 py-2">Nội dung</TableHead>
                  <TableHead numeric className="px-0 py-2">
                    Số tiền
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((row) => (
                  <TableRow key={row.id} className="last:border-b">
                    <TableCell className="px-0 py-3 text-muted tabular-nums">{formatDate(row.booked_at)}</TableCell>
                    <TableCell className="px-0 py-3 pr-4">
                      <span className="break-words">{rowText(row)}</span> <RowNote row={row} />
                    </TableCell>
                    <TableCell numeric className="px-0 py-3">
                      <Amount row={row} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <ul className="mt-2 sm:hidden" aria-label="Giao dịch mới nhất">
              {shown.map((row) => (
                <li key={row.id} className="flex min-w-0 gap-3 border-b border-border py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="break-words">{rowText(row)}</p>
                    <p className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-muted tabular-nums">
                      {formatDate(row.booked_at)} <RowNote row={row} />
                    </p>
                  </div>
                  <Amount row={row} />
                </li>
              ))}
            </ul>
          </>
        ))}
    </section>
  )
}
