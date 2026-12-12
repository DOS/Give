import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { parseVpbankGrid, VpbankLayoutError } from "./layout"

/** VPBank (Ngân hàng TMCP Việt Nam Thịnh Vượng) six-digit NAPAS BIN. */
export const VPBANK_BIN = "970432"

/**
 * VPBank Neo / VPBank Online statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư`), verified end-to-end from opening balance through closing
 *   balance; supports both oldest-first and newest-first exports and outputs
 *   strictly oldest-first.
 * - `hasStableRowId: false`: VPBank export reference uniqueness across all row
 *   types (including fee/interest entries) is not publicly guaranteed, so
 *   reference numbers (`Số tham chiếu` / `Mã giao dịch`) are preserved in
 *   `raw.ref` while `providerTxId` stays `null`.
 */
export const vpbankParser: StatementParser = {
  name: "vpbank",
  label: "VPBank (CSV / Excel)",
  bankBins: [VPBANK_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseVpbankGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof VpbankLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
