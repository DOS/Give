import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { parseVietinbankGrid, VietinbankLayoutError } from "./layout"

/** VietinBank (Ngân hàng TMCP Công thương Việt Nam) six-digit NAPAS BIN. */
export const VIETINBANK_BIN = "970415"

/**
 * VietinBank iPay / eFAST statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư`), verified end-to-end from opening balance through closing
 *   balance; supports both oldest-first and newest-first exports and outputs
 *   strictly oldest-first.
 * - `hasStableRowId: false`: VietinBank export entry/document number uniqueness
 *   is not publicly guaranteed across all export types (see
 *   docs/research/bank-statements.md §2), so `Số bút toán` / `Số chứng từ` is
 *   preserved in `raw.ref` while `providerTxId` stays `null`.
 */
export const vietinbankParser: StatementParser = {
  name: "vietinbank",
  label: "VietinBank (CSV / Excel)",
  bankBins: [VIETINBANK_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseVietinbankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof VietinbankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
