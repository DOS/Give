import { StatementImportError } from "@/server/channels/statement-import/errors"

import { readGrid } from "../sheet/read"
import type { ParsedStatement, StatementParser } from "../types"

import { ALL_VN_BANK_BINS } from "./banks"
import { parseUniversalVnGrid, UniversalVnLayoutError, type UniversalVnParseContext } from "./layout"

export { ALL_VN_BANK_BINS, detectBannerBankBins, VN_BANK_IDENTITY_PATTERNS } from "./banks"
export { parseUniversalVnGrid, UniversalVnLayoutError, type UniversalVnParseContext } from "./layout"
export { redactPiiText, scrubDescription, scrubExplicitAccount, scrubUniversalCells } from "./pii"

/** Maximum statement file size accepted directly by the parser (4 MiB, matching statement-import). */
const MAX_FILE_BYTES = 4 * 1024 * 1024

export const UNIVERSAL_VN_PARSER_NAME = "universal-vn"

export interface UniversalVnStatementParser extends StatementParser {
  parse(file: Uint8Array, context?: UniversalVnParseContext): Promise<ParsedStatement>
}

/**
 * Production 47-bank Vietnamese universal statement parser (DOS/Give#609).
 *
 * Format flags (immutable once imported under `name`):
 * - `name: "universal-vn"` (matches `^[a-z0-9][a-z0-9_.-]{0,59}$`, zero DB migrations).
 * - `hasRunningBalance: true`: every row MUST carry a verified integer VND running
 *   balance (`balanceAfter`), mathematically validated end-to-end with exact `BigInt`.
 * - `hasStableRowId: false`: bank reference numbers are preserved in `raw.ref` while
 *   `providerTxId` stays `null` to match the staging pipeline invariant.
 */
export const universalVnParser: UniversalVnStatementParser = {
  name: UNIVERSAL_VN_PARSER_NAME,
  label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)",
  bankBins: ALL_VN_BANK_BINS,
  hasStableRowId: false,
  hasRunningBalance: true,
  async parse(file, context) {
    if (file.byteLength === 0 || file.byteLength > MAX_FILE_BYTES) {
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
    try {
      return parseUniversalVnGrid(await readGrid(file), context)
    } catch (err) {
      if (err instanceof StatementImportError) throw err
      if (err instanceof UniversalVnLayoutError && err.row !== undefined) {
        throw new StatementImportError("STATEMENT_ROW_INVALID", err.row)
      }
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    }
  },
}
