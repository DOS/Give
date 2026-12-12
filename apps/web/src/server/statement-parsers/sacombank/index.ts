import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { parseSacombankGrid, SacombankLayoutError } from "./layout"

/** Sacombank (Ngân hàng TMCP Sài Gòn Thương Tín) six-digit NAPAS BIN. */
export const SACOMBANK_BIN = "970403"

/**
 * Sacombank Pay / iBanking statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư`), verified end-to-end from opening balance through closing
 *   balance; supports both oldest-first and newest-first exports and outputs
 *   strictly oldest-first.
 * - `hasStableRowId: false`: Sacombank export document/reference number
 *   uniqueness across all row types is not publicly guaranteed, so
 *   `Số chứng từ` / `Số tham chiếu` is preserved in `raw.ref` while
 *   `providerTxId` stays `null`.
 */
export const sacombankParser: StatementParser = {
  name: "sacombank",
  label: "Sacombank (CSV / Excel)",
  bankBins: [SACOMBANK_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseSacombankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof SacombankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
