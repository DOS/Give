import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { AcbLayoutError, parseAcbGrid } from "./layout"

/** ACB (Ngân hàng TMCP Á Châu) six-digit NAPAS BIN. */
export const ACB_BIN = "970416"

/**
 * ACB statement export parser (CSV or XLSX), covering ACB ONE and ACB ONE BIZ
 * tabular exports (docs/research/bank-statements.md §6.1).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: ACB's grid carries `Số dư` on every row along
 *   with `Số dư đầu` above the table and `Số dư cuối` below it. Every file's
 *   running balance chain is verified end-to-end; supports both oldest-first
 *   and newest-first exports and outputs strictly oldest-first.
 * - `hasStableRowId: false`: ACB does not officially guarantee per-row
 *   uniqueness of `Số GD` (research §6.1), so `hasStableRowId` stays `false`,
 *   `providerTxId` stays `null`, and `Số GD` is preserved in `raw.ref`.
 */
export const acbParser: StatementParser = {
  name: "acb",
  label: "ACB (CSV / Excel)",
  bankBins: [ACB_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseAcbGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof AcbLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
