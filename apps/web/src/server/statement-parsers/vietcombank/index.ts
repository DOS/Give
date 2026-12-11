import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { parseVietcombankGrid, VietcombankLayoutError } from "./layout"

/** Vietcombank (Ngân hàng TMCP Ngoại thương Việt Nam) six-digit NAPAS BIN. */
export const VIETCOMBANK_BIN = "970436"

/**
 * Vietcombank statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasStableRowId: true`: every row MUST carry a non-empty, unique bank
 *   document/reference number (`Số CT / Doc No` / `Số tham chiếu`), emitted as
 *   `providerTxId`. Missing, invalid, or duplicate reference numbers within a
 *   statement fail closed with `STATEMENT_ROW_INVALID`.
 * - `hasRunningBalance: false`: documented Vietcombank statements (see
 *   docs/research/bank-statements.md §2 & §5.2) omit per-row running balances
 *   (or include them optionally in Digibank exports). When a `Số dư / Balance`
 *   column is present, the parser still verifies full running-balance
 *   continuity and populates `balanceAfter`; when absent, it verifies
 *   `openingBalance + sum(signed) === closingBalance` whenever header balances
 *   are stated.
 */
export const vietcombankParser: StatementParser = {
  name: "vietcombank",
  label: "Vietcombank (CSV / Excel)",
  bankBins: [VIETCOMBANK_BIN],
  hasStableRowId: true,
  hasRunningBalance: false,
  async parse(file) {
    try {
      return parseVietcombankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof VietcombankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
