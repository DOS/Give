import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { StatementParser } from "../types"
import { BidvLayoutError, parseBidvGrid } from "./layout"

/** BIDV (Ngân hàng TMCP Đầu tư và Phát triển Việt Nam) six-digit NAPAS BIN. */
export const BIDV_BIN = "970418"

/**
 * BIDV SmartBanking / iBank statement export parser (CSV or XLSX).
 *
 * Format flags (immutable once imported under `name`):
 * - `hasRunningBalance: true`: every row MUST carry a valid integer VND running
 *   balance (`Số dư`), verified end-to-end from opening balance through closing
 *   balance; supports both oldest-first and newest-first exports and outputs
 *   strictly oldest-first.
 * - `hasStableRowId: false`: BIDV export reference uniqueness is not publicly
 *   guaranteed (see docs/research/bank-statements.md §2). Document/reference
 *   numbers (`Số chứng từ` / `Số tham chiếu`) are preserved in `raw.ref` while
 *   `providerTxId` stays `null` to satisfy the staging pipeline contract.
 */
export const bidvParser: StatementParser = {
  name: "bidv",
  label: "BIDV (CSV / Excel)",
  bankBins: [BIDV_BIN],
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file) {
    try {
      return parseBidvGrid(await readGrid(file))
    } catch (err) {
      if (err instanceof BidvLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
