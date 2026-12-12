import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { parseTpbankGrid, TpbankLayoutError } from "./layout"

/** TPBank (Ngân hàng TMCP Tiên Phong) six-digit NAPAS BIN. */
export const TPBANK_BIN = "970423"

/**
 * TPBank eBank / Biz statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư` / `Balance`), verified end-to-end from opening balance
 *   through closing balance; supports both oldest-first and newest-first
 *   exports and outputs strictly oldest-first.
 * - `hasStableRowId: false`: TPBank export transaction ID uniqueness across all
 *   row types is not publicly guaranteed, so `Mã giao dịch` / `Số bút toán` is
 *   preserved in `raw.ref` while `providerTxId` stays `null`.
 */
export const tpbankParser: StatementParser = {
  name: "tpbank",
  label: "TPBank (CSV / Excel)",
  bankBins: [TPBANK_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseTpbankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof TpbankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
