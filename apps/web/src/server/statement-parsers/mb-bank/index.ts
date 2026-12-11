import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { MbBankLayoutError, parseMbBankGrid } from "./layout"

/** MB Bank (Ngân hàng TMCP Quân đội) six-digit NAPAS BIN. */
export const MB_BANK_BIN = "970422"

/**
 * MB Bank statement export parser (CSV or XLSX), covering personal, charity
 * (Thiện Nguyện) and BIZ MBBank tabular exports.
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư`), verified end-to-end from opening balance through closing
 *   balance; supports both oldest-first and newest-first exports and outputs
 *   strictly oldest-first.
 * - `hasStableRowId: false`: MB statement exports do not publicly guarantee a
 *   globally unique per-row reference id on every row (see
 *   docs/research/bank-statements.md §2 & §6). Any reference / doc number is
 *   preserved in `raw.ref` while `providerTxId` stays `null` to match the
 *   staging pipeline's `hasStableRowId` invariant.
 */
export const mbBankParser: StatementParser = {
  name: "mb-bank",
  label: "MB Bank (CSV / Excel)",
  bankBins: [MB_BANK_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseMbBankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof MbBankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
